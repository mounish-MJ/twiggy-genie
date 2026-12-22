// A dedicated worker keeps inference off the UI thread. No audio upload.
import { env, pipeline } from './speech/transformers.min.js'
env.allowLocalModels = true
env.allowRemoteModels = false
env.localModelPath = self.location.origin + '/models/'
env.backends.onnx.wasm.wasmPaths = self.location.origin + '/speech/'
env.backends.onnx.wasm.numThreads = 1
env.backends.onnx.wasm.proxy = false

// Large transfers can stall on mobile connections. Fetch bounded ranges of the
// two pinned weights on the first use. Cache complete responses only. A cache
// miss on a host without Range support falls back to the normal fetch path.
const weights = new Map(
  [
    ['encoder_model_quantized.onnx', 23201314],
    ['decoder_model_merged_quantized.onnx', 53693315],
  ].map(([name, size]) => [env.localModelPath + 'whisper-base/onnx/' + name, size]),
)
const total = [...weights.values()].reduce((a, b) => a + b)
let loaded = 0
let current
function progress(bytes) {
  loaded += bytes
  postMessage({ id: current, progress: Math.floor((100 * loaded) / total) })
}
async function downloadWeights(url, size) {
  const chunk = 4 * 1024 * 1024
  const bytes = new Uint8Array(size)
  let offset = 0
  async function read() {
    while (offset < size) {
      const start = offset
      offset += chunk
      const end = Math.min(offset, size) - 1
      const part = await fetch(url, {
        headers: { Range: 'bytes=' + start + '-' + end },
        signal: AbortSignal.timeout(30000),
      })
      if (
        part.status !== 206 ||
        part.headers.get('Content-Range') !== 'bytes ' + start + '-' + end + '/' + size
      ) {
        await part.body?.cancel()
        throw Error('Byte ranges unavailable')
      }
      const data = new Uint8Array(await part.arrayBuffer())
      if (data.length !== end - start + 1) throw Error('Incomplete model download')
      bytes.set(data, start)
      progress(data.length)
    }
  }
  await Promise.all([read(), read(), read()])
  return new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })
}
const cache = self.caches?.open('transformers-cache').catch(() => null)
env.useCustomCache = true
env.customCache = {
  async match(url) {
    const store = await cache
    const hit = await store?.match(url)
    const size = weights.get(url)
    if (!size) return hit
    if (hit) {
      progress(size)
      return hit
    }
    const file = await downloadWeights(url, size).catch(() => undefined)
    if (file && store) await store.put(url, file.clone()).catch(() => {})
    return file
  },
  async put(url, response) {
    return (await cache)?.put(url, response)
  },
}
let recognizer
self.onmessage = async ({ data: { audio, language, id } }) => {
  try {
    current = id
    recognizer ??= await pipeline('automatic-speech-recognition', 'whisper-base', {
      device: 'wasm',
      dtype: 'q8',
      local_files_only: true,
      // Without a progress callback the runtime uses response.arrayBuffer().
      // Streaming CDN responses can omit Content-Length, making per-chunk
      // progress reallocate the entire model on every read.
    })
    postMessage({ id, ready: true })
    if (!audio) return
    const { text } = await recognizer(audio, {
      language,
      task: 'transcribe',
      max_new_tokens: 72,
      num_beams: 1,
      do_sample: false,
    })
    postMessage({ id, text: text.trim() })
  } catch (e) {
    console.warn('Speech model failed', e.name, e.message)
    postMessage({ id, error: 'Could not load speech recognition. Retry on a stable connection.' })
  }
}
