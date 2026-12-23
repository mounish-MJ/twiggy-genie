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
      const r = await fetch(url, { signal: AbortSignal.timeout(150000) })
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
