import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { start } from './http.js'
const { base, close } = await start()
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const p = await browser.newPage()
  p.on('pageerror', console.error)
  p.on('console', (m) => console.log(m.text().slice(0, 250)))
  p.on('response', (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url())
  })
  await p.addInitScript(() => {
    const OriginalWorker = window.Worker
    window.Worker = class extends OriginalWorker {
      constructor(url, options) {
        super(url, options)
        if (String(url).endsWith('/intent-worker.js'))
          this.addEventListener('message', ({ data }) => {
            if (data.id === 'warm' && data.ready) window.intentReady = true
          })
      }
    }
  })
  await p.goto(base)
  const results = await p.evaluate(async () => {
    const worker = new Worker('/intent-worker.js', { type: 'module' })
    const task = (id, message) =>
      new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => {
          if (data.id === id) resolve(data)
        }
        worker.onerror = reject
        worker.postMessage({ id, message })
      })
    const warm = await task('warm')
    const a = await task(1, 'I could use some dinner inspiration')
    const b = await task(2, 'find a nice dining spot around me')
    worker.terminate()
    return [warm, a, b]
  })
  console.log(results)
  assert.ok(results[0].ready)
  assert.equal(results[1].intent, 'suggest')
  assert.equal(results[2].intent, 'discovery')
  await p.waitForFunction(() => window.intentReady, {}, { timeout: 25000 })
  const req = p.waitForRequest((r) => r.url().endsWith('/api/chat') && r.method() === 'POST')
  await p.fill('#input', 'I could use some dinner inspiration')
  await p.press('#input', 'Enter')
  assert.equal((await req).postDataJSON().intent, 'suggest')
  await p.waitForSelector('#messages .actions .outline')
  assert.match(await p.innerText('#badge'), /0 items/)
  console.log(
    'The live interface sent the learned intent and displayed suggestions without adding anything.',
  )
} finally {
  await browser.close()
  close()
}
