// Optional fast-path clips generated with the same Kokoro af_kore speaker.
import { externalPlaces } from '../src/external-catalogue.js'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
const { KokoroTTS } = await import(
  pathToFileURL(
    createRequire(import.meta.url).resolve('kokoro-js', {
      paths: [process.env.VOICE_TOOLS || process.cwd()],
    }),
  )
)
const tts = await KokoroTTS.from_pretrained(process.env.KOKORO_MODEL, { dtype: 'q8', device: 'cpu' })
const texts = {
  'external/found': 'I found these restaurants.',
  'external/choose-restaurant': 'Which restaurant would you like to explore?',
  'external/choose-dish': 'Which dish would you like for a test booking?',
  'external/test-intro': 'This is a simulated booking. No food will be dispatched or charged.',
  'external/test-confirm': 'Should I book this test order?',
  'external/test-placed': 'Your simulated booking is placed. No food will be dispatched.',
  'external/test-PLACED': 'The simulated booking is placed.',
  'external/test-ACCEPTED': 'In the simulator, the restaurant has accepted the test order.',
  'external/test-PREPARING': 'In the simulator, your order is being prepared.',
  'external/test-OUT_FOR_DELIVERY': 'In the simulator, your order is out for delivery.',
  'external/test-DELIVERED': 'Your simulated order is marked delivered.',
  'external/test-CANCELLED': 'The simulated booking has been cancelled.',
}
const pronounce = (s) =>
  s
    .replace(/\bSree\b/gi, 'Shree')
    .replace(/Kafe/gi, 'Cafe')
    .replace(/Dosa/gi, 'doh sah')
    .replace(/Idli/gi, 'id lee')
    .replace(/Paneer/gi, 'puh neer')
    .replace(/Biryani/gi, 'bir yaani')
    .replace(/\(2 pcs\)/, 'two pieces')
for (const p of externalPlaces) {
  texts['external/' + p.restaurant_id] = pronounce(p.name) + '.'
  for (const d of p.dishes) {
    const name = pronounce(d.name)
    texts['external/' + d.dish_id] = name + ' for ' + d.price + ' rupees.'
    texts['external/one-' + d.dish_id] = 'One ' + name + ' for ' + d.price + ' rupees.'
    texts['external/two-' + d.dish_id] = 'Two portions of ' + name + ' for ' + 2 * d.price + ' rupees.'
  }
}
mkdirSync('public/voice/external', { recursive: true })
const [part = 0, count = 1] = process.argv.slice(2).map(Number)
for (const [i, [key, text]] of Object.entries(texts).entries()) {
  if (i % count !== part) continue
  const dest = 'public/voice/' + key + '.wav'
  if (existsSync(dest)) continue
  const { audio } = await tts.generate(text, { voice: 'af_kore', speed: 1.065 })
  const rate = 24000
  let start = 0,
    end = audio.length,
    peak = 0
  while (start < end && Math.abs(audio[start]) < 0.007) start++
  while (end > start && Math.abs(audio[end - 1]) < 0.007) end--
  start = Math.max(0, start - 1440)
  end = Math.min(audio.length, end + 2400)
  for (let j = start; j < end; j++) peak = Math.max(peak, Math.abs(audio[j]))
  if (end - start < 7000) throw Error('Silent audio ' + key)
  const wav = Buffer.alloc(44 + (end - start) * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  for (let j = start; j < end; j++)
    wav.writeInt16LE(
      Math.round(
        audio[j] * Math.min(1.5, 0.94 / peak) * 32767 * Math.min(1, (j - start) / 200, (end - j) / 200),
      ),
      44 + (j - start) * 2,
    )
  writeFileSync(dest, wav)
  console.log(i, key, (end - start) / rate)
}
