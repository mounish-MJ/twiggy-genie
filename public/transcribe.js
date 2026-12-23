// A dedicated worker keeps inference off the UI thread. No audio upload.
import { env, pipeline } from './speech/transformers.min.js'
env.allowLocalModels = true
env.allowRemoteModels = false
env.localModelPath = self.location.origin + '/models/'
env.backends.onnx.wasm.wasmPaths = self.location.origin + '/speech/'
env.backends.onnx.wasm.numThreads = 1
env.backends.onnx.wasm.proxy = false

// Large transfers can stall on mobile connections. Fetch bounded ranges of the
// two pinned weights on the first use. Save individual chunks so a reload or
// interrupted network does not discard all completed downloads.
const weights = new Map(
  [
    ['encoder_model_quantized.onnx', 23201314],
    ['decoder_model_merged_quantized.onnx', 53693315],
  ].map(([name, size]) => [env.localModelPath + 'whisper-base/onnx/' + name, size]),
)
const total = [...weights.values()].reduce((a, b) => a + b)
let loaded = 0
let current
const rangeCache = self.caches?.open('twiggy-whisper-ranges-v1').catch(() => null)
function progress(bytes) {
  loaded += bytes
  postMessage({ id: current, progress: Math.floor((100 * loaded) / total) })
}
class RangeUnavailable extends Error {}
async function fetchRange(url, start, end, size, cacheStore) {
  const key = url + '?chunk=' + start + '-' + end
  const cached = await cacheStore?.match(key)
  if (cached) {
    const data = new Uint8Array(await cached.arrayBuffer())
    if (data.length === end - start + 1) return data
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const part = await fetch(url, {
        headers: { Range: 'bytes=' + start + '-' + end },
        signal: AbortSignal.timeout(30000),
      })
      if (part.status === 200) {
        await part.body?.cancel()
        throw new RangeUnavailable('Byte ranges unavailable')
      }
      if (
        part.status !== 206 ||
        part.headers.get('Content-Range') !== 'bytes ' + start + '-' + end + '/' + size
      ) {
        await part.body?.cancel()
        throw Error('Invalid partial response')
      }
      const data = new Uint8Array(await part.arrayBuffer())
      if (data.length !== end - start + 1) throw Error('Incomplete model download')
      await cacheStore?.put(key, new Response(data)).catch(() => {})
      return data
    } catch (error) {
      if (error instanceof RangeUnavailable || attempt === 2) throw error
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
    }
  }
}
async function downloadWeights(url, size, store) {
  const chunk = 4 * 1024 * 1024
  const bytes = new Uint8Array(size)
  const partials = await rangeCache
  const keys = []
  let offset = 0
  async function read() {
    while (offset < size) {
      const start = offset
      offset += chunk
      const end = Math.min(offset, size) - 1
      const data = await fetchRange(url, start, end, size, partials)
      keys.push(url + '?chunk=' + start + '-' + end)
      bytes.set(data, start)
      progress(data.length)
    }
  }
  await Promise.all([read(), read(), read()])
  const response = new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })
  if (store) {
    try {
      await store.put(url, response.clone())
      await Promise.all(keys.map((key) => partials?.delete(key)))
    } catch {}
  }
  return response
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
    try {
      return await downloadWeights(url, size, store)
    } catch (error) {
      if (error instanceof RangeUnavailable) return undefined
      throw error
    }
  },
  async put(url, response) {
    return (await cache)?.put(url, response)
  },
}
// The bundled runtime defaults to English when language is omitted.
// Let Whisper choose between the supported language tokens, then constrain
// the task to transcription. Reuse the encoder pass for the actual words.
function multilingual(model) {
  const config = model.model.generation_config
  const english = config.lang_to_id['<|en|>']
  const tamil = config.lang_to_id['<|ta|>']
  function prefix(ids, scores) {
    const position = ids[0].length
    if (position > 3) return scores
    const values = scores.data
    const selected =
      position === 1
        ? values[tamil] > values[english]
          ? tamil
          : english
        : position === 2
          ? config.task_to_id.transcribe
          : config.no_timestamps_token_id
    values.fill(-Infinity)
    values[selected] = 0
    return scores
  }
  return { decoder_input_ids: [config.decoder_start_token_id], logits_processor: [prefix] }
}
let recognizer
self.onmessage = async ({ data: { audio, language, id } }) => {
  try {
    current = id
    // Warming the model and sending the first recording can overlap.
    // Share the loading promise so both messages use one model.
    recognizer ??= pipeline('automatic-speech-recognition', 'whisper-base', {
      device: 'wasm',
      dtype: 'q8',
      local_files_only: true,
      // Without a progress callback the runtime uses response.arrayBuffer().
      // Streaming CDN responses can omit Content-Length, making per-chunk
      // progress reallocate the entire model on every read.
    }).catch((error) => {
      recognizer = undefined
      throw error
    })
    const model = await recognizer
    postMessage({ id, ready: true })
    if (!audio) return
    const { text } = await model(audio, {
      ...(language === 'auto' ? multilingual(model) : { language }),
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
