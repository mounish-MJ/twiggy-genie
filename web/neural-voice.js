let worker,
  serial = 0
const waiting = new Map()
export function warmVoice() {
  if (worker || !window.Worker) return
  worker = new Worker('/tts.js', { type: 'module' })
  worker.onmessage = ({ data }) => {
    if (data.id === 'warm') return
    waiting.get(data.id)?.(data)
  }
  worker.onerror = () => {
    for (const call of waiting.values()) call({ error: true })
    waiting.clear()
    worker?.terminate()
    worker = null
  }
  worker.postMessage({ id: 'warm' })
}
export function synthesize(text, signal) {
  warmVoice()
  if (!worker) return Promise.reject(Error('Voice unavailable'))
  return new Promise((resolve, reject) => {
    const id = ++serial
    const cleanup = () => {
      waiting.delete(id)
      signal?.removeEventListener('abort', abort)
    }
    const abort = () => {
      worker?.postMessage({ cancel: id })
      cleanup()
      reject(Error('Speech stopped'))
    }
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort, { once: true })
    waiting.set(id, (result) => {
      cleanup()
      if (result.error) reject(Error('Voice unavailable'))
      else resolve(result)
    })
    worker.postMessage({ id, text })
  })
}
