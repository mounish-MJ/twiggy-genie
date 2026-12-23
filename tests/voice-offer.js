// The speech adapters are simulated. The app, saved account, menu and
// cart approval flow run over HTTP in a fresh browser session.
import { chromium } from 'playwright'
import { start, api } from './http.js'
import assert from 'node:assert/strict'
const { base, close } = await start()
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
try {
  const { token } = await api(base)('eval/token', { diet: 'nonveg', city: 'Chennai', budget: 350 })
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  p.on('pageerror', console.error)
  await p.addInitScript((token) => {
    localStorage.twiggy = token
    const replies = ['Enakku oru fried chicken venum', 'How much does it cost?', 'ஆமாம்', 'No']
    window.spoken = []
    const create = AudioContext.prototype.createBufferSource
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this)
      node.start = () => {
        window.spoken.push({ duration: node.buffer.duration })
        setTimeout(() => node.onended?.(), 25)
      }
      node.stop = () => {}
      return node
    }
    window.Worker = class {
      postMessage() {}
      terminate() {}
    }
    window.SpeechRecognition = class {
      start() {
        const transcript = replies.shift()
        if (transcript) this.onresult({ results: [Object.assign([{ transcript }], { isFinal: true })] })
      }
      abort() {}
    }
    window.Audio = class {
      constructor(src) {
        this.src = src
      }
      play() {
        window.spoken.push(this.src)
        setTimeout(() => this.onended(), 25)
        return Promise.resolve()
      }
      pause() {}
    }
    window.speechSynthesis.getVoices = () => [{ lang: 'ta-IN', name: 'Vani' }]
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text
      }
    }
    window.speechSynthesis.speak = (line) => {
      window.spoken.push(line.text)
      setTimeout(() => line.onend(), 25)
    }
  }, token)
  await p.goto(base)
  await p.waitForSelector('#settings b', { state: 'attached' })
  await p.click('#mic')
  await p.waitForFunction(() => window.spoken.length === 5, null, { timeout: 19000 })
  const lines = await p.evaluate(() => window.spoken)
  assert.equal(lines[1], '/voice/dip.wav')
  assert.equal(lines[2], '/voice/details.wav')
  assert.ok(lines[3].duration > 4)
  assert.equal(lines[4], '/voice/pause.wav')
  await p.click('#endVoice')
  const state = await api(base, token)('me')
  assert.equal(state.cart.total, 284)
  assert.equal(state.orders.length, 0)
  assert.deepEqual(
    state.history.map((h) => h.type),
    ['offer', 'offer', 'preview', 'paused'],
  )
  console.log('Tanglish → English → Tamil → English, dip consent and checkout refusal passed')
} finally {
  await browser.close()
  close()
}
