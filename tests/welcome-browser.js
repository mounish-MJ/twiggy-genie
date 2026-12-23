import { chromium } from 'playwright'
import { start } from './http.js'
import assert from 'node:assert/strict'
const { base, close } = await start()
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  p.setDefaultTimeout(8500)
  p.on('pageerror', console.error)
  await p.addInitScript(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (options) => (window.mic = await capture(options))
    window.SpeechRecognition = class {
      start() {
        this.onresult({
          results: [Object.assign([{ transcript: 'Create an account' }], { isFinal: true })],
        })
      }
      abort() {}
    }
    window.Audio = class {
      constructor(src) {
        window.lastPrompt = src
      }
      play() {
        setTimeout(() => this.onended(), 20)
        return Promise.resolve()
      }
      pause() {}
    }
    window.Worker = class {
      postMessage() {}
      terminate() {}
    }
  })
  await p.goto(base)
  await p.waitForSelector('#settings b', { state: 'attached' })
  await p.click('#login')
  await p.waitForSelector('#manualLogin')
  await p.screenshot({ path: '/tmp/genie-login.png' })
  assert.equal(await p.evaluate(() => window.lastPrompt), '/voice/returning.wav')
  await p.click('#askLogin')
  await p.waitForSelector('[autocomplete="new-password"]')
  assert.equal(await p.evaluate(() => window.mic.getTracks()[0].readyState), 'ended')
  assert.equal(await p.evaluate(() => window.lastPrompt), '/voice/register.wav')
  await p.click('#manualLogin')
  await p.click('#switch')
  assert.ok(!(await p.isVisible('#askLogin')))
  await p.click('#close')
  await p.fill('#input', 'I love dosa')
  await p.press('#input', 'Enter')
  await p.getByText(/I’ll remember that/).waitFor()
  await p.reload()
  await p.getByText(/I’ll remember that/).waitFor()
  await p.click('#reset')
  await p.waitForSelector('#welcome')
  await p.click('#history')
  await p.click('.past summary')
  assert.match(await p.innerText('.past'), /I love dosa/)
  console.log('Voice signup, microphone release, manual login, saved conversation and history passed')
} finally {
  await browser.close()
  close()
}
