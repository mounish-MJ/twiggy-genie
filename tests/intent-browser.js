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
} finally {
  await browser.close()
  close()
}
