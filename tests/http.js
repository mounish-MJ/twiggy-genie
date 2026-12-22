import { once } from 'node:events'
export async function start() {
  if (process.env.BASE_URL) return { base: process.env.BASE_URL, close() {} }
  process.env.DB_FILE = ':memory:'
  process.env.FAST_CHAT = '1'
  const { app } = await import('../src/app.js')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { base: 'http://127.0.0.1:' + server.address().port, close: () => server.close() }
}
export function api(base, token) {
  return async (path, body, method = body ? 'POST' : 'GET') => {
    const res = await fetch(base + '/api/' + path, {
      method,
      signal: AbortSignal.timeout(20000),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(res.status + ' ' + (await res.text()))
    if (path !== 'chat') return res.json()
    const frames = (await res.text())
      .trim()
      .split('\n\n')
      .map((x) => x.split('\n'))
    const result = JSON.parse(frames.at(-1)[1].slice(6))
    if (!result.state) throw Error(String(result))
    return { ...result, calls: frames.filter((f) => f[0] === 'event: tool').length }
  }
}
