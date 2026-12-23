import { env, StyleTextToSpeech2Model, AutoTokenizer, Tensor } from './speech/transformers.min.js'
import { phonemize } from './speech/phonemizer.js'
env.allowLocalModels = true
env.allowRemoteModels = false
env.localModelPath = self.location.origin + '/models/'
env.backends.onnx.wasm.wasmPaths = self.location.origin + '/speech/'
env.backends.onnx.wasm.numThreads = 1
env.backends.onnx.wasm.proxy = false
let loading
const pronunciation = (text) =>
  text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/₹([\d,]+)/g, '$1 rupees')
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/\b1 × /g, 'one portion of ')
    .replace(/ × /g, ' portions of ')
    .replace(/ · /g, ', ')
    .replace(/\bmin\b/g, 'minutes')
    .replace(/\bSree\b/gi, 'Shree')
    .replace(/\bKafe\b/gi, 'Cafe')
    .replace(/\bDosa\b/gi, 'doh sah')
    .replace(/\bPaneer\b/gi, 'puh neer')
    .replace(/\bIdli\b/gi, 'id lee')
    .replace(/\bBiryani\b/gi, 'bir yaani')
    .replace(/\bVeg\b/gi, 'vej')
async function generate(text, model, tokenizer, voice) {
  const parts = pronunciation(text).match(/[^;:,.!?—…]+|[;:,.!?—…]+/g) || []
  let phones = ''
  for (const part of parts) {
    phones += /^[;:,.!?—…]+$/.test(part) ? part + ' ' : (await phonemize(part, 'en-us')).join(' ') + ' '
  }
  phones = phones.replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l').trim()
  const { input_ids } = tokenizer(phones, { truncation: true })
  const offset = 256 * Math.min(Math.max(input_ids.dims.at(-1) - 2, 0), 509)
  const { waveform } = await model({
    input_ids,
    style: new Tensor('float32', voice.slice(offset, offset + 256), [1, 256]),
    speed: new Tensor('float32', [1.065], [1]),
  })
  return waveform.data
}
// Serialize inference; late or cancelled responses are ignored in playback.
let queue = Promise.resolve()
const cancelled = new Set()
self.onmessage = ({ data }) => {
  if (data.cancel !== undefined) {
    cancelled.add(data.cancel)
    return
  }
  loading ??= Promise.all([
    StyleTextToSpeech2Model.from_pretrained('kokoro', {
      dtype: 'q8',
      device: 'wasm',
      local_files_only: true,
    }),
    AutoTokenizer.from_pretrained('kokoro', { local_files_only: true }),
    fetch('/models/kokoro/voices/af_kore.bin')
      .then((r) => {
        if (!r.ok) throw Error('Voice profile unavailable')
        return r.arrayBuffer()
      })
      .then((b) => new Float32Array(b)),
  ]).catch((e) => {
    loading = null
    throw e
  })
  const modelPromise = loading
  queue = queue
    .catch(() => {})
    .then(async () => {
      try {
        const [model, tokenizer, voice] = await modelPromise
        if (cancelled.has(data.id)) {
          cancelled.delete(data.id)
          return
        }
        if (data.id === 'warm') {
          postMessage({ id: data.id, ready: true })
          return
        }
        const sentences = data.text.match(/[^.!?]+[.!?]?/g) || [data.text]
        const chunks = []
        for (const sentence of sentences) {
          if (cancelled.has(data.id)) {
            cancelled.delete(data.id)
            return
          }
          if (sentence.trim()) chunks.push(await generate(sentence, model, tokenizer, voice))
        }
        const size = chunks.reduce((n, a) => n + a.length + 1440, 0)
        const audio = new Float32Array(size)
        let offset = 0
        for (const chunk of chunks) {
          audio.set(chunk, offset)
          offset += chunk.length + 1440
        }
        if (cancelled.has(data.id)) {
          cancelled.delete(data.id)
          return
        }
        postMessage({ id: data.id, audio, rate: 24000 }, [audio.buffer])
      } catch (error) {
        console.warn('Kokoro synthesis failed', error.message)
        postMessage({ id: data.id, error: true })
      }
    })
}
