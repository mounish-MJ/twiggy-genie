// Drive real browser UI + HTTP turns with deterministic microphone and speaker shims.
// No recording or system audio needed. This test cannot check a device's speech quality.
import { chromium } from 'playwright'
import { start } from './http.js'
import assert from 'node:assert/strict'
const { base, close } = await start()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await p.addInitScript(() => {
    window.answers = ['I want to order food', 'you choose', 'something spicy', 'the first one', 'yes']
    window.lines = []
    window.SpeechRecognition = class {
      start() {
        if (window.playing) throw Error('Feedback loop')
        this.onstart()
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
  await p.waitForSelector('.order', { timeout: 40000 })
  await p.waitForSelector('#voiceBar', { state: 'hidden' })
  const lines = await p.evaluate(() => window.lines)
  console.log(lines)
  assert.equal(lines.length, 6)
  assert.match(lines[3], /rupees/)
  assert.match(lines[4], /Place this order/)
  assert.match(lines[5], /Order placed/)
  await p.click('#mic')
  await p.click('#voiceBar button')
  assert.equal(await p.isVisible('#voiceBar'), false)
} finally {
  await browser.close()
  close()
}
