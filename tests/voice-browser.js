// Drive real browser UI + HTTP turns with deterministic microphone and speaker shims.
// No recording or system audio needed. This test cannot check a device's speech quality.
import { chromium } from 'playwright'
import { start } from './http.js'
import assert from 'node:assert/strict'
const { base, close } = await start()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  p.on('pageerror', (e) => console.log(e.message))
  p.on('console', (m) => console.log(m.text().slice(0, 200)))
  await p.addInitScript(() => {
    window.answers = [
      'I want to order food',
      'you choose',
      'something spicy',
      'say that again',
      'the first one',
      'yes',
    ]
    window.lines = []
    // Keep the real request, AAC decoder and phrase assembly. Advance only
    // the clock of the final buffer so the conversational test stays fast.
    const create = AudioContext.prototype.createBufferSource
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this)
      node.start = () => {
        window.lines.push({ duration: node.buffer.duration })
        setTimeout(() => node.onended?.(), 25)
      }
      node.stop = () => {}
      return node
    }
    window.Worker = class {
      postMessage() {}
      terminate() {}
    }
    window.Audio = class {
      constructor(url) {
        this.url = url
      }
      play() {
        window.playing = true
        window.lines.push(this.url)
        setTimeout(() => {
          window.playing = false
          this.onended()
        }, 20)
        return Promise.resolve()
      }
      pause() {
        window.playing = false
      }
    }
    window.SpeechRecognition = class {
      start() {
        if (window.playing) throw Error('Feedback loop')
        this.onstart?.()
        const transcript = window.answers.shift()
        if (!transcript) return
        const result = Object.assign([{ transcript }], { isFinal: true })
        this.onresult({ results: [result], resultIndex: 0 })
        this.onend?.()
      }
      abort() {}
    }
    window.speechSynthesis.speak = (u) => {
      window.playing = true
      window.lines.push(u.text)
      setTimeout(() => {
        window.playing = false
        u.onend()
      }, 20)
    }
  })
  await p.goto(base)
  await p.waitForSelector('#settings b', { state: 'attached' })
  await p.click('#mic')
  await p.waitForSelector('.order, #voiceError:not([hidden])', { timeout: 14000 }).catch(async () => {
    console.log(await p.innerText('body'))
  })
  console.log(await p.innerText('#voiceError'))
  await p.locator('#voiceBar[data-state="listening"]').waitFor()
  assert.equal(await p.isVisible('#voiceBar'), true)
  await p.click('#endVoice')
  const lines = await p.evaluate(() => window.lines)
  console.log(lines)
  assert.equal(lines.length, 7)
  assert.equal(lines[0], '/voice/hello.wav')
  assert.ok(lines[3].duration > 4)
  assert.deepEqual(lines[4], lines[3])
  assert.ok(lines[5].duration > 3)
  assert.equal(lines[6], '/voice/placed.wav')
  // The greeting starts a conversation. A missed playback end event
  // must not stop follow-ups, and closing the dialog releases capture.
  await p.evaluate(() => {
    window.speechSynthesis.speak = () => {}
    window.answers = ['I want to order food']
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (options) => {
      window.micOpens = (window.micOpens || 0) + 1
      window.testStream = await open(options)
      return window.testStream
    }
  })
  await p.click('#mic')
  assert.equal(await p.isVisible('#voiceBar'), true)
  assert.equal(await p.getByRole('button', { name: 'Listen now' }).count(), 0)
  await p.locator('#voiceBar[data-state="listening"]').waitFor()
  assert.equal(await p.locator('#voiceBar').getAttribute('data-state'), 'listening')
  assert.equal(await p.locator('#voiceWave b').count(), 7)
  if (process.env.VOICE_SCREENSHOT) await p.screenshot({ path: process.env.VOICE_SCREENSHOT })
  assert.equal(await p.locator('select#speechLanguage').count(), 0)
  assert.equal(await p.evaluate(() => window.micOpens), 1)

  assert.equal(await p.evaluate(() => window.testStream.getAudioTracks()[0].enabled), true)
  await p.click('#endVoice')
  assert.equal(await p.isVisible('#voiceBar'), false)
  assert.equal(await p.evaluate(() => window.testStream.getAudioTracks()[0].readyState), 'ended')
  await p.setViewportSize({ width: 1440, height: 900 })
  await p.click('#reset')
  await p.waitForSelector('#welcome')
  await p.evaluate(() => {
    window.answers = ['I want a masala dosa']
  })
  await p.click('#mic')
  await p.getByRole('button', { name: 'Yes, place order', exact: true }).last().waitFor()
  assert.equal(await p.isVisible('#voiceBar'), true)
  await p.locator('#voiceBar[data-state="listening"]').waitFor({ timeout: 6000 })
  if (process.env.VOICE_DESKTOP) await p.screenshot({ path: process.env.VOICE_DESKTOP })
  await p.getByRole('button', { name: 'Yes, place order', exact: true }).last().click()
  await p.waitForSelector('.order')
  await p.locator('#voiceBar[data-state="listening"]').waitFor()
  await p.click('#endVoice')
  assert.equal(await p.locator('.order').count(), 1)
  await p.evaluate(() => {
    window.restoreMicrophone = navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    }
  })
  await p.click('#mic')
  await p.waitForSelector('#voiceError:not([hidden])')
  assert.match(await p.innerText('#voiceError'), /Microphone access is blocked/)
  assert.equal(await p.isVisible('#voiceBar'), true)
  await p.getByRole('button', { name: 'Try again' }).waitFor()
  await p.click('#endVoice')
  assert.equal(await p.isVisible('#voiceBar'), false)
  assert.equal(await p.locator('.online, #sound').count(), 0)
  // Mobile audio engines can remain suspended after granting permission.
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = window.restoreMicrophone
    const Original = window.AudioContext
    window.AudioContext = class extends Original {
      get state() {
        return window.audioActivated ? super.state : 'suspended'
      }
      resume() {
        return window.audioActivated ? super.resume() : new Promise(() => {})
      }
    }
  })
  await p.click('#mic')
  await p.getByRole('button', { name: 'Start listening' }).waitFor()
  await p.evaluate(() => {
    window.audioActivated = true
  })
  await p.getByRole('button', { name: 'Start listening' }).click()
  await p.locator('#voiceBar[data-state="listening"]').waitFor()
  await p.click('#endVoice')
  assert.equal(await p.evaluate(() => window.testStream.getAudioTracks()[0].readyState), 'ended')
} finally {
  await browser.close()
  close()
}
