// Pin the browser-only runtime and Whisper weights. No native inference dependency on the server.
import { mkdir, writeFile, readFile, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
const revision = '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c'
const directory = 'public/models/whisper-base/'
const files = {
  'config.json': 'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b',
  'generation_config.json': '61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0',
  'preprocessor_config.json': 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d',
  'tokenizer.json': '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566',
  'tokenizer_config.json': '2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573',
  'onnx/encoder_model_quantized.onnx':
    '5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46',
  'onnx/decoder_model_merged_quantized.onnx':
    'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b',
}
const hash = (data) => createHash('sha256').update(data).digest('hex')
async function download(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(240000) })
      if (!r.ok) throw Error('Speech assets unavailable. HTTP ' + r.status)
      return Buffer.from(await r.arrayBuffer())
    } catch (error) {
      if (i === 2) throw error
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)))
    }
  }
}
async function runtime() {
  const assets = [
    'transformers.min.js',
    'ort-wasm-simd-threaded.jsep.mjs',
    'ort-wasm-simd-threaded.jsep.wasm',
  ]
  const dir = 'public/speech/'
  await mkdir(dir, { recursive: true })
  if ((await readFile(dir + 'version', 'utf8').catch(() => null)) === '3.8.1') return
  const bytes = await download(
    'https://registry.npmjs.org/@huggingface/transformers/-/transformers-3.8.1.tgz',
  )
  if (
    createHash('sha512').update(bytes).digest('base64') !==
    'tsTk4zVjImqdqjS8/AOZg2yNLd1z9S5v+7oUPpXaasDRwEDhB+xnglK1k5cad26lL5/ZIaeREgWWy0bs9y9pPA=='
  )
    throw Error('Unexpected runtime package')
  execFileSync(
    'tar',
    ['-xf', '-', '-C', dir, '--strip-components=2', ...assets.map((name) => 'package/dist/' + name)],
    { input: gunzipSync(bytes) },
  )
  await writeFile(dir + 'version', '3.8.1')
}
await mkdir(directory + 'onnx', { recursive: true })
await Promise.all([
  runtime(),
  ...Object.entries(files).map(async ([file, expected]) => {
    const dest = directory + file
    const existing = await readFile(dest).catch(() => null)
    if (existing && hash(existing) === expected) return
    const data = await download(
      'https://huggingface.co/onnx-community/whisper-base/resolve/' + revision + '/' + file,
    )
    if (hash(data) !== expected) throw Error('Unexpected weights for ' + file)
    await writeFile(dest + '.tmp', data)
    await rename(dest + '.tmp', dest)
  }),
])

// Small semantic encoder for the locally trained intent head.
const intentDir = 'public/models/genie-intent/'
const intentRevision = '751bff37182d3f1213fa05d7196b954e230abad9'
const intentFiles = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'special_tokens_map.json': 'b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
}
await mkdir(intentDir + 'onnx', { recursive: true })
await Promise.all(
  Object.entries(intentFiles).map(async ([file, expected]) => {
    const dest = intentDir + file
    const existing = await readFile(dest).catch(() => null)
    if (existing && hash(existing) === expected) return
    const data = await download(
      'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/' + intentRevision + '/' + file,
    )
    if (hash(data) !== expected) throw Error('Unexpected intent model asset ' + file)
    await writeFile(dest + '.tmp', data)
    await rename(dest + '.tmp', dest)
  }),
)

// Dynamic Kokoro uses the same voice checkpoint as the existing recordings.
const kokoroFiles = {
  'config.json': 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f',
  'tokenizer.json': '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34',
  'tokenizer_config.json': 'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20',
  'onnx/model_quantized.onnx': 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478',
  'voices/af_kore.bin': '9be5221b6a941c04b561959b8ff0b06e809444dcc4ab7e75a7b23606f691819e',
}
async function pinned(repo, revision, dir, files) {
  await mkdir(dir + 'onnx', { recursive: true })
  if (Object.keys(files).some((f) => f.startsWith('voices/')))
    await mkdir(dir + 'voices', { recursive: true })
  await Promise.all(
    Object.entries(files).map(async ([file, expected]) => {
      const dest = dir + file
      const existing = await readFile(dest).catch(() => null)
      if (existing && hash(existing) === expected) return
      const data = await download('https://huggingface.co/' + repo + '/resolve/' + revision + '/' + file)
      if (hash(data) !== expected) throw Error('Unexpected asset ' + file)
      await writeFile(dest + '.tmp', data)
      await rename(dest + '.tmp', dest)
    }),
  )
}
async function phonemizer() {
  const dest = 'public/speech/phonemizer.js'
  const expected = '193481f474f7c1ea81df3195d18b45df8ef7254dbdccb3f193d60215c4897bec'
  const existing = await readFile(dest).catch(() => null)
  if (existing && hash(existing) === expected) return
  const tar = await download('https://registry.npmjs.org/phonemizer/-/phonemizer-1.2.1.tgz')
  const data = execFileSync('tar', ['-xOf', '-', 'package/dist/phonemizer.js'], {
    input: gunzipSync(tar),
    maxBuffer: 5 * 1024 * 1024,
  })
  if (hash(data) !== expected) throw Error('Unexpected phonemizer asset')
  await writeFile(dest, data)
}
const smallDir = 'public/models/whisper-small/'
const smallRevision = '36050c46d777d46dc4b5f43f6d90574fc38f8732'
const smallFiles = {
  'config.json': '457854d452f17661e197d74aee12b8e74fb75ba30ebfaa7426d0d61ea1e08a18',
  'generation_config.json': 'f538b28220c6a6d6f1af1458d4141cacb4ef4963df3de98a19490440c412ddf0',
  'preprocessor_config.json': 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d',
  'tokenizer.json': '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566',
  'tokenizer_config.json': '2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce',
  'onnx/encoder_model_quantized.onnx':
    'a43a83f3c5361cd591cfa7c36f14b43cf7cb22f47a415cc14a8d557be800fa92',
}
const smallDecoder = 'onnx/decoder_model_merged_quantized.onnx'
const smallDecoderHash = 'ec07c3cbb64172c39791e26ee870a65ac22b458c36722bfe2776b3dbf741e0c9'
const partSize = 8 * 1024 * 1024
const partCount = Math.ceil(156750845 / partSize)
async function splitDecoder() {
  await mkdir(smallDir + 'onnx', { recursive: true })
  const dest = smallDir + smallDecoder
  const names = Array.from({ length: partCount }, (_, i) => dest + '.part-' + i)
  const existing = await Promise.all(names.map((f) => readFile(f).catch(() => null)))
  if (existing.every(Boolean) && hash(Buffer.concat(existing)) === smallDecoderHash) return
  let data = await readFile(dest).catch(() => null)
  if (!data || hash(data) !== smallDecoderHash)
    data = await download(
      'https://huggingface.co/onnx-community/whisper-small/resolve/' +
        smallRevision +
        '/' +
        smallDecoder,
    )
  if (hash(data) !== smallDecoderHash) throw Error('Unexpected Whisper Small decoder')
  await Promise.all(names.map((f, i) => writeFile(f, data.subarray(i * partSize, (i + 1) * partSize))))
  // The build serves the decoder in smaller static assets. No oversized
  // file is needed once all verified chunks have been written.
  if (await readFile(dest).catch(() => null)) {
    const { unlink } = await import('node:fs/promises')
    await unlink(dest)
  }
}
await Promise.all([
  pinned(
    'onnx-community/Kokoro-82M-v1.0-ONNX',
    '1939ad2a8e416c0acfeecc08a694d14ef25f2231',
    'public/models/kokoro/',
    kokoroFiles,
  ),
  phonemizer(),
  pinned('onnx-community/whisper-small', smallRevision, smallDir, smallFiles),
  splitDecoder(),
])
