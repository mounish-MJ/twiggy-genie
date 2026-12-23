let worker,
  ready = false,
  warming,
  next = 0
const pending = new Map()
export function warmIntent() {
  if (ready) return Promise.resolve(true)
  if (warming) return warming
  if (!window.Worker) return Promise.resolve(false)
  warming = new Promise((resolve) => {
    worker = new Worker('/intent-worker.js', { type: 'module' })
    worker.onmessage = ({ data }) => {
      if (data.id === 'warm') {
        ready = !!data.ready
        if (!ready) {
          worker.terminate()
          worker = null
        }
        warming = null
        resolve(ready)
        return
      }
      pending.get(data.id)?.(data.intent)
    }
    worker.onerror = () => {
      ready = false
      worker?.terminate()
      worker = null
      warming = null
      resolve(false)
    }
    worker.postMessage({ id: 'warm' })
  })
  return warming
}
export async function intentHint(message) {
  const model = warmIntent()
  // Explicit actions, short replies and clear restaurant queries go
  // directly through the deterministic planner.
  if (
    message.split(/\s+/).length < 4 ||
    /\b(?:order|buy|add|remove|cancel|swap|confirm|yes|no|allerg|without|under|budget|restaurants?|near me|nearby|suggest|recommend)\b/i.test(
      message,
    )
  )
    return
  if (!ready) {
    // The first unfamiliar request can wait briefly for the semantic
    // model without blocking chat on slow first-time downloads.
    const available = await Promise.race([
      model,
      new Promise((resolve) => setTimeout(() => resolve(false), 1800)),
    ])
    if (!available) return
  }
  const id = ++next
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      resolve()
    }, 700)
    pending.set(id, (value) => {
      clearTimeout(timer)
      pending.delete(id)
      resolve(value)
    })
    worker?.postMessage({ id, message })
  })
}
