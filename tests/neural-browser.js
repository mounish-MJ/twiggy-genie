// Real browser inference, with no microphone or speech service mocking.
// node tests/neural-browser.js tts
// node tests/neural-browser.js asr /tmp/genie-wav/mixed.wav
import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { start } from './http.js'
const [kind = 'tts', file] = process.argv.slice(2)
const { base, close } = await start()
const b = await chromium.launch({ channel: 'chrome' })
try {
  const p = await b.newPage()
  p.on('console', (m) => console.log(m.text().slice(0, 400)))
  p.on('pageerror', console.error)
  await p.goto(base, { waitUntil: 'domcontentloaded' })
  if (kind === 'tts') {
    const answer = await p.evaluate(async () => {
      const w = new Worker('/tts.js', { type: 'module' })
      return new Promise((resolve, reject) => {
        w.onerror = reject
        w.onmessage = ({ data }) => {
          resolve({
            samples: data.audio ? Array.from(data.audio) : null,
            rate: data.rate,
            error: data.error,
          })
          w.terminate()
        }
        w.postMessage({
          id: 1,
          text: 'Sree Krishna Kafe has masala dosa for 145 rupees. Which dish would you like?',
        })
      })
    })
    assert.ok(answer.samples?.length > 24000)
    assert.equal(answer.rate, 24000)
    console.log(
      'Kokoro generated ' +
        (answer.samples.length / answer.rate).toFixed(2) +
        ' seconds of speech at 24 kHz',
    )
    if (process.env.SAVE_SAMPLE) {
      const wav = Buffer.alloc(44 + 2 * answer.samples.length)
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
      answer.samples.forEach((x, i) =>
        wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + 2 * i),
      )
      writeFileSync(process.env.SAVE_SAMPLE, wav)
    }
  } else {
    const data = readFileSync(file).toString('base64')
    const result = await p.evaluate(async (data) => {
      const ctx = new AudioContext({ sampleRate: 16000 })
      const wav = await ctx.decodeAudioData(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer)
      const w = new Worker('/transcribe.js', { type: 'module' })
      return new Promise((resolve, reject) => {
        w.onerror = reject
        w.onmessage = ({ data }) => {
          if (data.error || 'text' in data) {
            resolve(data)
            w.terminate()
          }
        }
        w.postMessage({
          id: 1,
          language: 'auto',
          audio: wav.getChannelData(0),
          quality: 'small',
          hints: ['Sree Krishna Kafe', 'Masala Dosa', 'Rava Dosa', 'Cafe Amudham'],
        })
      })
    }, data)
    console.log(result)
    assert.equal(result.model, 'whisper-small')
    assert.ok(result.text?.length > 2)
  }
} finally {
  await b.close()
  close()
}
