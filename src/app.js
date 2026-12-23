import { groups } from './groups.js'
import express from 'express'
import { z } from 'zod'
import { profile, tools, cart, status } from './commerce.js'
import { random, create, login, authenticate, save, check, Fault } from './store.js'
import { locationLabel } from './locations.js'
import { respond } from './genie.js'
import { remote } from './mcp.js'

export const app = express()
app.disable('x-powered-by')
app.use(
  (req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' https://api.bigdatacloud.net; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    )
    if (req.path.startsWith('/api/') || req.path === '/mcp')
      res.set('Cache-Control', 'private, no-store')
    next()
  },
  express.json({ limit: '16kb' }),
)
app.use(express.static('public'))
const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10).max(128),
})
const attempts = new Map()
app.post(['/api/signup', '/api/login', '/api/eval/token'], async (req, res) => {
  const key = req.ip + Math.floor(Date.now() / 60000)
  if (attempts.size > 5000) attempts.clear()
  attempts.set(key, (attempts.get(key) || 0) + 1)
  check(attempts.get(key) <= (req.path === '/api/eval/token' ? 150 : 30), 'Try again in a minute', 429)
  if (req.path === '/api/eval/token') return res.json({ token: await create(profile.parse(req.body)) })
  const { email, password } = credentials.parse(req.body)
  const token =
    req.path === '/api/signup'
      ? await create(profile.parse(req.body.profile || {}), email, password)
      : await login(email, password)
  res.json({ token })
})
app.use(['/api', '/mcp'], async (req, res, next) => {
  req.account = await authenticate(req.get('authorization'))
  next()
})
groups(app)
app.post('/mcp', remote)
app.all('/mcp', (_, res) => res.set('Allow', 'POST').sendStatus(405))
function state(u) {
  return {
    sharing: !!(u.share?.until > Date.now()),
    profile: u.profile,
    email: u.email,
    cart: cart(u),
    orders: u.orders.map((o) => status(o)),
  }
}
app.get('/api/me', (req, res) => {
  const u = req.account.user
  const valid =
    (u.chat.pending &&
      u.chat.pending === u.preview?.confirmation_id &&
      u.preview.expires_at > Date.now()) ||
    u.chat.extra?.expires > Date.now()
  res.json({
    ...state(u),
    history: u.history || [],
    turn: valid ? u.chat.turn : null,
    previous: u.archives?.length || 0,
    searchLocation: u.chat.webLocation
      ? { city: u.chat.webLocation.city, area: u.chat.webLocation.area }
      : undefined,
  })
})
app.get('/api/conversations', (req, res) => res.json(req.account.user.archives || []))
function archive(u) {
  if (u.history?.length) u.archives = [...(u.archives || []), u.history].slice(-5)
  u.history = []
  u.chat = {}
  delete u.preview
}
app.post('/api/new_chat', async (req, res) => {
  const u = req.account.user
  archive(u)
  await save(req.account)
  res.json(state(u))
})
app.post('/api/logout', async (req, res) => {
  const { user, hash } = req.account
  user.sessions = user.sessions.filter((s) => s.hash !== hash)
  await save(req.account)
  res.json({ ok: true })
})
app.put('/api/profile', async (req, res) => {
  const u = req.account.user
  u.profile = profile.parse(req.body)
  delete u.share
  try {
    cart(u)
  } catch (e) {
    if (!(e instanceof Fault)) throw e
    u.cart = []
  }
  archive(u)
  await save(req.account)
  res.json(state(u))
})
for (const [name, t] of Object.entries(tools)) {
  app.post('/api/' + name, async (req, res) => {
    const output = t.output.parse(t.run(req.account.user, t.input.parse(req.body || {})))
    if (t.write) await save(req.account)
    res.json(output)
  })
}
function stream(res) {
  res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
  res.flushHeaders()
  return (event, payload) => res.write('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n')
}
app.post('/api/chat', async (req, res) => {
  const { message, location, intent } = z
    .object({
      message: z.string().trim().min(1).max(600),
      location: z
        .object({
          city: z.string().max(60),
          area: z.string().max(60),
          lat: z.number().min(-90).max(90).optional(),
          lng: z.number().min(-180).max(180).optional(),
        })
        .optional(),
      intent: z.enum(['discovery', 'suggest', 'tracking', 'cart', 'help', 'other']).optional(),
    })
    .parse(req.body)
  const context = {
    intent,
    location:
      location && locationLabel(location.city) && locationLabel(location.area) ? location : undefined,
  }
  const u = req.account.user
  const send = stream(res)
  // Bind a browser's approval to the turn displayed in that tab.
  if ('turn' in req.body && req.body.turn !== u.chat.turn) {
    delete u.chat.pending
    delete u.chat.extra
  }
  const result = await respond(u, message, (t) => send('tool', t), context)
  if (u.chat.pending || u.chat.extra) result.turn = u.chat.turn = random()
  else delete u.chat.turn
  const { text, type } = result
  u.history = [
    ...(u.history || []),
    {
      message,
      text,
      type,
      time: Date.now(),
      ...(result.type === 'discovery'
        ? {
            places: result.places ?? (result.place ? [result.place] : []),
            location: result.location,
            selected: result.selected,
          }
        : {}),
    },
  ].slice(-30)
  await save(req.account)
  for (const part of result.text.match(/\S+\s*/g) || []) {
    send('delta', part)
    if (req.body.spoken !== true && process.env.FAST_CHAT !== '1')
      await new Promise((resolve) => setTimeout(resolve, 20))
  }
  send('done', { ...result, state: state(u) })
  res.end()
})
app.get('/api/events/:id', async (req, res) => {
  const find = (account) => account.user.orders.find((o) => o.order_id === req.params.id)
  let order = find(req.account)
  check(order, 'Order not found', 404)
  const send = stream(res)
  let closed = false
  res.on('close', () => {
    closed = true
  })
  let last
  for (let i = 0; i < 12 && !closed; i++) {
    if (i > 0) order = find(await authenticate(req.get('authorization')))
    const current = status(order)
    if (last !== current.status) send('status', current)
    last = current.status
    if (['CANCELLED', 'DELIVERED'].includes(last)) break
    await new Promise((r) => setTimeout(r, 4000))
  }
  res.end()
})
app.use((error, req, res, next) => {
  const validation = error instanceof z.ZodError
  const code = validation ? 400 : error.status || 500
  const message = validation
    ? error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ')
    : error instanceof Fault
      ? error.message
      : 'Could not complete request.'
  if (code >= 500) console.error('Request failed', req.path, error.name, error.message?.slice(0, 140))
  if (res.headersSent) return res.end('event: failure\ndata: ' + JSON.stringify(message) + '\n\n')
  if (code === 401) res.set('WWW-Authenticate', 'Bearer')
  res.status(code).json({ error: message })
})
