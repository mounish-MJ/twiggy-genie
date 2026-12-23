// Simulated microphone turns with the real app, menu, cart and AAC/WAV decoding.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { start, api } from './http.js'
const { base, close } = await start()
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const { token } = await api(base)('eval/token', { city: 'Bengaluru', diet: 'veg', budget: 500 })
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    geolocation: { latitude: 12.935, longitude: 77.61 },
    permissions: ['geolocation'],
  })
  p.setDefaultTimeout(26000)
  p.on('pageerror', console.error)
  await p.route('https://api.bigdatacloud.net/**', (r) =>
    r.fulfill({ json: { countryCode: 'IN', city: 'Bangalore', locality: 'Koramangala' } }),
  )
  await p.addInitScript((token) => {
    localStorage.twiggy = token
    window.replies = [
      'Best restaurants near me',
      'What are the dishes which are available in Sri Krishna Cafe?',
      'Order two masala dosa',
      'yes',
      'track order',
    ]
    window.playbacks = []
    navigator.mediaDevices.getUserMedia = async () => {
      const c = (window.micContext = new AudioContext())
      return c.createMediaStreamDestination().stream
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
        window.playbacks.push(this.url)
        setTimeout(() => this.onended?.(), 25)
        return Promise.resolve()
      }
      pause() {}
    }
    const create = AudioContext.prototype.createBufferSource
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this)
      node.start = () => {
        window.playbacks.push(node.buffer.duration)
        setTimeout(() => node.onended?.(), 25)
      }
      node.stop = () => {}
      return node
    }
    window.SpeechRecognition = class {
      start() {
        this.onstart?.()
        const transcript = window.replies.shift()
        if (transcript)
          this.onresult?.({ results: [Object.assign([{ transcript }], { isFinal: true })] })
      }
      abort() {}
    }
    speechSynthesis.speak = () => {
      throw Error('Voice switched to system synthesis')
    }
  }, token)
  await p.goto(base, { waitUntil: 'domcontentloaded' })
  await p.waitForSelector('#settings b', { state: 'attached' })
  await p.click('#mic')
  await p.waitForFunction(() => window.playbacks.length >= 6)
  const state = await api(base, token)('me')
  assert.equal(state.orders.length, 1)
  assert.equal(state.orders[0].restaurant, 'Sree Krishna Kafe')
  assert.equal(state.orders[0].total, 290)
  assert.equal(state.orders[0].external_demo, true)
  assert.equal(await p.locator('.explore-panel a').count(), 0)
  assert.match(await p.innerText('#messages'), /Simulated order booked at Sree Krishna Kafe/)
  const lines = await p.evaluate(() => window.playbacks)
  assert.equal(lines[0], '/voice/hello.wav')
  assert.ok(
    lines.slice(1, 4).every((t) => typeof t === 'number' && t > 1),
    JSON.stringify(lines),
  )
  assert.equal(lines[4], '/voice/external/test-booked.wav')
  assert.match(lines[5], /^\/voice\/external\/test-[A-Z_]+\.wav$/)
  assert.ok(await p.isVisible('#voiceBar'))
  await p.click('#endVoice')
  console.log(
    'Hands-free discovery, alias menu, test booking, tracking and consistent Kokoro playback passed:',
    lines,
  )
  if (process.env.VOICE_SCREENSHOT) await p.screenshot({ path: process.env.VOICE_SCREENSHOT })
} finally {
  await browser.close()
  close()
}
