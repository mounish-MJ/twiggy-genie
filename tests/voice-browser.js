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
    window.answers = ['I want to order food', 'you choose', 'something spicy', 'the first one', 'yes']
    window.lines = []
    window.SpeechRecognition = class {
      start() {
        if (window.playing) throw Error('Feedback loop')
        this.onstart?.()
        const transcript = window.answers.shift()
        if (!transcript) return
        const result = Object.assign([{ transcript }], { isFinal: true })
        this.onresult({ results: [result], resultIndex: 0 })
        this.onend()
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
  await p.waitForSelector('#voiceBar', { state: 'hidden' })
  const lines = await p.evaluate(() => window.lines)
  console.log(lines)
  assert.equal(lines.length, 6)
  assert.match(lines[3], /rupees/)
  assert.match(lines[4], /Place this order/)
  assert.match(lines[5], /Order placed/)
  // Some browser engines never signal the end of the greeting. The manual
  // handoff must still start recognition, and End must release the microphone.
  await p.evaluate(() => {
    window.speechSynthesis.speak = () => {}
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (options) => {
      window.testStream = await open(options)
      return window.testStream
    }
  })
  await p.click('#mic')
  await p.getByRole('button', { name: 'Listen now' }).click()
  await p.getByRole('button', { name: 'Done', exact: true }).waitFor()
  assert.equal(await p.evaluate(() => window.testStream.getAudioTracks()[0].enabled), true)
  await p.click('#endVoice')
  assert.equal(await p.isVisible('#voiceBar'), false)
  assert.equal(await p.evaluate(() => window.testStream.getAudioTracks()[0].readyState), 'ended')
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    }
  })
  await p.click('#mic')
  await p.waitForSelector('#voiceError:not([hidden])')
  assert.match(await p.innerText('#voiceError'), /Microphone blocked/)
  assert.equal(await p.isVisible('#voiceBar'), false)
} finally {
  await browser.close()
  close()
}
