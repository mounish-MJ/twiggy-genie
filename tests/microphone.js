// Feed an existing 48 kHz mono WAV to Chrome's virtual microphone. The Web Audio
// capture, VAD, local Whisper worker, HTTP server and commerce planner are real.
import { chromium } from 'playwright'
import { start } from './http.js'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const [file, lang = 'en', expected = 'dosa'] = process.argv.slice(2)
if (!file) throw Error('Provide a WAV path followed by en, ta or mixed and the expected dish keyword.')
const { base, close } = await start()
const browser = await chromium.launch({
  channel: process.env.HEADLESS_SHELL === '1' ? undefined : 'chrome',
  headless: true,
  timeout: 180000,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + resolve(file),
  ],
})
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  p.on('crash', () => console.error('Renderer crashed'))
  p.on('requestfailed', (r) => console.error(new URL(r.url()).pathname, r.failure()))
  if (process.env.DEBUG_VOICE) {
    p.on('requestfinished', (r) => console.log(Date.now(), new URL(r.url()).pathname))
    p.on('response', (r) => console.log(r.status(), new URL(r.url()).pathname))
    browser.on('disconnected', () => console.log(Date.now(), 'browser disconnected'))
    p.on('close', () => console.log(Date.now(), 'page closed'))
    await p.addInitScript(() => {
      setInterval(() => console.log(Date.now(), document.querySelector('#voiceLabel')?.innerText), 4000)
    })
  }
  p.on('pageerror', console.error)
  p.on('console', (m) => {
    if (m.type() !== 'debug') console.log(m.text().slice(0, 140))
  })
  if (process.env.TEST_FALLBACK === '1') {
    await p.addInitScript(() => {
      window.Audio = class {
        play() {
          setTimeout(() => this.onended(), 20)
          return Promise.resolve()
        }
        pause() {}
      }
    })
  }
  await p.addInitScript((fallback) => {
    if (!fallback) {
      const pause = HTMLMediaElement.prototype.pause
      HTMLMediaElement.prototype.pause = function () {
        if (this.currentTime > 0 && !this.ended && !this.paused) window.interruptedAt = this.currentTime
        return pause.call(this)
      }
    }
    localStorage.removeItem('twiggySpeech')
    localStorage.twiggyLocal = String(!fallback)
  }, process.env.TEST_FALLBACK === '1')
  if (process.env.TEST_FALLBACK === '1') {
    await p.addInitScript(() => {
      window.SpeechRecognition = class {
        start() {
          window.nativeFailed = true
          this.onerror({ error: 'network' })
        }
        abort() {}
      }
    })
  }
  await p.goto(base)
  await p.waitForSelector('#settings b', { state: 'attached' })
  await p.click('#mic')
  assert.equal(await p.locator('select#speechLanguage').count(), 0)
  await p.waitForSelector('#messages .mine, #voiceError:not([hidden])', { timeout: 140000 })
  if (process.env.TEST_FALLBACK === '1') assert.ok(await p.evaluate(() => window.nativeFailed))
  console.log('Captured:', await p.innerText('#messages'), await p.innerText('#voiceError'))
  await p.waitForSelector('.actions .primary', { timeout: 12000 })
  if (process.env.CHECK_INTERRUPT) {
    const time = await p.evaluate(() => window.interruptedAt)
    console.log('Interrupted greeting at', time)
    assert.ok(time > 0)
  }
  console.log('Language:', await p.innerText('#speechLanguage'))
  assert.match(await p.innerText('#speechLanguage'), lang === 'en' ? /English/ : /தமிழ்|Tanglish/)
  assert.match(await p.innerText('#voiceReplyText'), new RegExp(expected, 'i'))
  assert.equal(await p.isVisible('#voiceApproval'), true)
  await p.click('#endVoice')
  const answer = await p.innerText('#messages .answer')
  console.log(answer)
  assert.match(answer, new RegExp(expected, 'i'))
  assert.match(answer, /Place this order/)
  assert.equal(await p.locator('.order').count(), 0)
} finally {
  await browser.close()
  close()
}
