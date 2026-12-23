import { chromium } from 'playwright'
import { start } from './http.js'
import assert from 'node:assert/strict'
const { base, close } = await start()
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    geolocation: { latitude: 12.935, longitude: 77.61 },
    permissions: ['geolocation'],
  })
  p.setDefaultTimeout(20000)
  p.on('pageerror', console.error)
  await p.route('https://api.bigdatacloud.net/**', (r) =>
    r.fulfill({ json: { countryCode: 'IN', city: 'Bangalore', locality: 'Koramangala' } }),
  )
  await p.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        this.onstart?.()
        if (!window.didTalk) {
          window.didTalk = true
          this.onresult?.({
            results: [Object.assign([{ transcript: 'Show restaurants near me' }], { isFinal: true })],
          })
        }
      }
      abort() {}
    }
    window.Audio = class {
      play() {
        setTimeout(() => this.onended?.(), 30)
        return Promise.resolve()
      }
      pause() {}
    }
    speechSynthesis.speak = (u) => setTimeout(() => u.onend?.(), 30)
    window.Worker = class {
      postMessage() {}
      terminate() {}
    }
  })
  await p.goto(base)
  await p.waitForSelector('#settings b', { state: 'attached' })
  await p.click('#mic')
  await p.waitForSelector('.restaurant-card')
  assert.equal(await p.locator('.restaurant-card').count(), 3)
  assert.match(await p.innerText('#city'), /Koramangala/)
  assert.ok(await p.isVisible('#voiceBar'))
  assert.equal(await p.locator('#speechLanguage,#deviceOnly,dialog#voiceBar').count(), 0)
  const bounds = await p.locator('#voiceBar').boundingBox()
  assert.ok(bounds.height < 100 && bounds.y > 580)
  await p.locator('#voiceBar[data-state="listening"]').waitFor()
  await p.screenshot({ path: process.env.VOICE_SCREENSHOT || '/tmp/genie-explore.png' })
  await p.fill('#input', 'Show restaurants in Adyar Chennai')
  await p.press('#input', 'Enter')
  await p.getByText('Adyar Sree Bhavan', { exact: true }).waitFor()
  assert.match(await p.innerText('#city'), /Chennai/)
  assert.ok(await p.isVisible('#voiceBar'))
  await p.click('#endVoice')
  assert.ok(!(await p.isVisible('#voiceBar')))
  console.log(
    'GPS, regional results, source links, persistent compact orb and destination switch passed',
  )
} finally {
  await browser.close()
  close()
}
