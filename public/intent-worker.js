import { env, pipeline } from './speech/transformers.min.js'
env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = self.location.origin + '/models/'
env.backends.onnx.wasm.wasmPaths = self.location.origin + '/speech/'
env.backends.onnx.wasm.numThreads = 1
env.backends.onnx.wasm.proxy = false
let loading
self.onmessage = async ({ data }) => {
  try {
    loading ??= Promise.all([
      pipeline('feature-extraction', 'genie-intent', { dtype: 'q8', device: 'wasm' }),
      fetch('/intent-head.json').then((r) => r.json()),
    ])
    const [encode, head] = await loading
    if (data.id === 'warm') {
      postMessage({ id: 'warm', ready: true })
      return
    }
    const { data: vector } = await encode(data.message, { pooling: 'mean', normalize: true })
    const scores = head.weights.map((row, k) => row.reduce((a, w, i) => a + w * vector[i], head.bias[k]))
    const max = Math.max(...scores)
    const exp = scores.map((s) => Math.exp(s - max))
    const confidence = 1 / exp.reduce((a, b) => a + b, 0)
    postMessage({
      id: data.id,
      intent: confidence >= 0.74 ? head.labels[scores.indexOf(max)] : null,
      confidence,
    })
  } catch (error) {
    console.warn('Intent model unavailable', error.message)
    loading = undefined
    postMessage({ id: data.id, error: true })
  }
}
