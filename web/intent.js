let worker,
  ready = false,
  next = 0
const pending = new Map()
export function warmIntent() {
  if (worker || !window.Worker) return
  worker = new Worker('/intent-worker.js', { type: 'module' })
  worker.onmessage = ({ data }) => {
    if (data.id === 'warm') {
      ready = !!data.ready
      if (data.error) {
        worker.terminate()
        worker = null
      }
      return
    }
    pending.get(data.id)?.(data.intent)
  }
  worker.onerror = () => {
    ready = false
    worker?.terminate()
    worker = null
  }
  worker.postMessage({ id: 'warm' })
}
export async function intentHint(message) {
  if (!ready) {
    warmIntent()
    return
  }
  if (
    message.split(/\s+/).length < 4 ||
    /\b(?:order|buy|add|remove|cancel|swap|confirm|yes|no|allerg|without|under|budget)\b/i.test(message)
  )
    return
  const id = ++next
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      resolve()
    }, 650)
    pending.set(id, (value) => {
      clearTimeout(timer)
      pending.delete(id)
      resolve(value)
    })
    worker.postMessage({ id, message })
  })
}
