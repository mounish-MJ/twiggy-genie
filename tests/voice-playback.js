// Exercise the actual WAV greeting, Web Audio assembly and natural return
// to listening. Supply a quiet input and one simulated recognition result.
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { start } from './http.js'
import assert from 'node:assert/strict'
const { base, close } = await start()
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(20000)
  page.on('pageerror', console.error)
  page.on('response', (res) => {
    if (res.status() >= 400) console.log(res.status(), res.url())
  })
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = (window.testInput = new AudioContext())
      return audio.createMediaStreamDestination().stream
    }
    window.Worker = class {
      postMessage() {}
      terminate() {}
    }
    window.turns = 0
    window.SpeechRecognition = class {
      start() {
        this.onstart()
        if (++window.turns === 1)
          this.onresult({
            results: [
              Object.assign([{ transcript: 'Hey Genie, order a Mysore masala dosa' }], {
                isFinal: true,
              }),
            ],
          })
      }
      abort() {}
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.previewAudio = this.buffer
      return start.apply(this, args)
    }
  })
  await page.goto(base)
  await page.waitForSelector('#settings b', { state: 'attached' })
  await page.click('#mic')
  await page.waitForFunction(() => window.turns === 2)
  const reply = await page.locator('#messages .answer .bubble').last().innerText()
  console.log(reply)
  assert.match(reply, /Mysore Masala Dosa/i)
  assert.match(reply, /Place this order/)
  assert.equal(await page.locator('.order').count(), 0)
  const duration = await page.evaluate(() => window.previewAudio?.duration)
  assert.ok(duration > 4 && duration < 14, 'Expected a decoded menu preview, got ' + duration)
  console.log('Speech played and listening resumed, preview duration', duration)
  if (process.env.SAVE_SAMPLE) {
    const sample = await page.evaluate(async () => {
      const ctx = new OfflineAudioContext(1, 1, 24000)
      const hello = await ctx.decodeAudioData(await (await fetch('/voice/hello.wav')).arrayBuffer())
      const renderer = new OfflineAudioContext(
        1,
        Math.ceil((hello.duration + 0.55 + previewAudio.duration) * 24000),
        24000,
      )
      for (const [buffer, offset] of [
        [hello, 0],
        [previewAudio, hello.duration + 0.55],
      ]) {
        const node = renderer.createBufferSource()
        node.buffer = buffer
        node.connect(renderer.destination)
        node.start(offset)
      }
      const samples = (await renderer.startRendering()).getChannelData(0)
      return Array.from(samples, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767))
    })
    const wav = Buffer.alloc(44 + 2 * sample.length)
    wav.write('RIFF')
    wav.writeUInt32LE(wav.length - 8, 4)
    wav.write('WAVEfmt ', 8)
    wav.writeUInt32LE(16, 16)
    wav.writeUInt16LE(1, 20)
    wav.writeUInt16LE(1, 22)
    wav.writeUInt32LE(24000, 24)
    wav.writeUInt32LE(48000, 28)
    wav.writeUInt16LE(2, 32)
    wav.writeUInt16LE(16, 34)
    wav.write('data', 36)
    wav.writeUInt32LE(wav.length - 44, 40)
    sample.forEach((x, i) => wav.writeInt16LE(x, 44 + i * 2))
    writeFileSync(process.env.SAVE_SAMPLE, wav)
  }
  await page.click('#endVoice')
} finally {
  await browser.close()
  close()
}
