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
const smallEncoder = env.localModelPath + 'whisper-small/onnx/encoder_model_quantized.onnx'
const smallDecoder = env.localModelPath + 'whisper-small/onnx/decoder_model_merged_quantized.onnx'
const smallDecoderSize = 156750845
const smallPartSize = 8 * 1024 * 1024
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
      if (weights.has(url)) progress(data.length)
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
async function decoderParts(url, store) {
  const count = Math.ceil(smallDecoderSize / smallPartSize)
  const bytes = new Uint8Array(smallDecoderSize)
  let cursor = 0
  async function read() {
    while (cursor < count) {
      const index = cursor++
      const response = await fetch(url + '.part-' + index, { signal: AbortSignal.timeout(45000) })
      if (!response.ok) throw Error('Whisper Small decoder unavailable')
      const part = new Uint8Array(await response.arrayBuffer())
      if (part.length !== Math.min(smallPartSize, smallDecoderSize - index * smallPartSize))
        throw Error('Incomplete decoder chunk')
      bytes.set(part, index * smallPartSize)
    }
  }
  await Promise.all([read(), read(), read()])
  const response = new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })
  if (store) await store.put(url, response.clone()).catch(() => {})
  return response
}
env.useCustomCache = true
env.customCache = {
  async match(url) {
    const store = await cache
    const hit = await store?.match(url)
    if (url === smallDecoder) return hit || decoderParts(url, store)
    const size = weights.get(url) || (url === smallEncoder ? 92326160 : 0)
    if (!size) return hit
    if (hit) {
      if (weights.has(url)) progress(size)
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
function multilingual(model, hints = []) {
  const config = model.model.generation_config
  const english = config.lang_to_id['<|en|>'],
    tamil = config.lang_to_id['<|ta|>']
  // A modest name bias helps recognize menu and restaurant names from the
  // current conversation. It never biases approval words or quantities.
  const names = hints
    .slice(0, 12)
    .filter((h) => typeof h === 'string' && h.length < 70 && /^[a-zA-Z][a-zA-Z .'-]+$/.test(h))
  const tokens = names
    .flatMap((h) => [' ' + h, h].map((t) => model.tokenizer.encode(t, { add_special_tokens: false })))
    .filter((ids) => ids.length >= 2 && ids.length <= 12)
  function prefix(ids, scores) {
    const position = ids[0].length,
      values = scores.data
    if (position <= 3) {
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
    } else {
      const generated = ids[0].slice(4).map(Number)
      for (const sequence of tokens) {
        for (let n = Math.min(generated.length, sequence.length - 1); n >= 1; n--) {
          if (sequence.slice(0, n).every((id, i) => id === generated[generated.length - n + i])) {
            values[sequence[n]] += 0.75
            break
          }
        }
      }
    }
    return scores
  }
  return { decoder_input_ids: [config.decoder_start_token_id], logits_processor: [prefix] }
}
let recognizer,
  smallPrepared = false,
  prefetchStarted = false,
  currentModel = 'whisper-base'
const options = { device: 'wasm', dtype: 'q8', local_files_only: true }
async function prepareSmall() {
  if (prefetchStarted) return
  prefetchStarted = true
  try {
    const store = await cache
    if (!store) return
    // Persist both reconstructed weights before promoting the model.
    await Promise.all([smallEncoder, smallDecoder].map((url) => env.customCache.match(url)))
    smallPrepared = !!(await store.match(smallEncoder)) && !!(await store.match(smallDecoder))
    if (smallPrepared) postMessage({ id: 'warm', qualityReady: true })
  } catch (error) {
    console.warn('Higher quality speech assets unavailable', error.message)
  }
}
let processing = Promise.resolve()
self.onmessage = ({ data }) => {
  processing = processing
    .catch(() => {})
    .then(async () => {
      const { audio, language, id, hints = [], upgrade = false, quality } = data
      try {
        current = id
        const forceSmall = quality === 'small'
        if (forceSmall || smallPrepared) {
          if (currentModel !== 'whisper-small') {
            try {
              const improved = await pipeline('automatic-speech-recognition', 'whisper-small', options)
              if (recognizer) (await recognizer).dispose?.()
              recognizer = Promise.resolve(improved)
              currentModel = 'whisper-small'
            } catch {
              smallPrepared = false
              if (forceSmall) throw Error('Higher quality model unavailable')
            }
          }
        }
        recognizer ??= pipeline('automatic-speech-recognition', 'whisper-base', options).catch(
          (error) => {
            recognizer = undefined
            throw error
          },
        )
        const model = await recognizer
        postMessage({ id, ready: true, model: currentModel })
        if (!audio) {
          if (upgrade && !prefetchStarted) setTimeout(prepareSmall, 12000)
          return
        }
        const { text } = await model(audio, {
          ...(language === 'auto' ? multilingual(model, hints) : { language }),
          task: 'transcribe',
          max_new_tokens: 96,
          num_beams: 1,
          do_sample: false,
        })
        postMessage({ id, text: text.trim(), model: currentModel })
      } catch (error) {
        console.warn('Speech model failed', error.message)
        postMessage({ id, error: 'Could not understand your recording. Try speaking again.' })
      }
    })
}
