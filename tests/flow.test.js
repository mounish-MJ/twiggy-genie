import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { start, api } from './http.js'
import { status, tools, profile, menu, allowed } from '../src/commerce.js'

const { base, close } = await start()
after(close)
const guest = async (p = {}) => api(base, (await api(base)('eval/token', p)).token)
async function mcp(t, profile = {}) {
  const { token } = await api(base)('eval/token', profile)
  const client = new Client({ name: 'integration', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }),
  )
  t.after(() => client.close())
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args })
    if (result.isError) throw Error(result.content[0].text)
    return result.structuredContent
  }
  return { call, client, run: api(base, token) }
}
test('auth, saved address, session revocation and duplicate registration', async () => {
  const anon = api(base)
  await assert.rejects(anon('me'), /401/)
  assert.equal(
    (await fetch(base + '/mcp', { method: 'POST', body: '{}', signal: AbortSignal.timeout(12000) }))
      .status,
    401,
  )
  const credentials = { email: randomUUID() + '@example.com', password: randomUUID() }
  const { token } = await anon('signup', { ...credentials, profile: { address: 'Test street' } })
  await assert.rejects(anon('signup', credentials))
  await assert.rejects(anon('login', { ...credentials, password: 'incorrect-pass' }), /401/)
  const login = api(base, (await anon('login', credentials)).token)
  assert.equal((await login('me')).profile.address, 'Test street')
  await login('logout', {})
  await assert.rejects(login('me'), /401/)
  assert.equal((await api(base, token)('me')).email, credentials.email)
})
test('MCP schemas, menu filtering, injected records and ETA', async (t) => {
  const { call, client } = await mcp(t, { lat: 13.04221, lng: 77.61355 })
  const list = await client.listTools()
  assert.equal(list.tools.length, 8)
  assert.ok(list.tools.every((t) => t.inputSchema && t.outputSchema))
  const { dishes } = await call('get_menu', { restaurant_id: 'R001' })
  assert.equal(dishes.find((d) => d.id === 'D0001').eta_minutes, 10)
  const result = await call('search_restaurants', {
    veg: true,
    min_rating: 4,
    min_spice: 4,
    max_price: 350,
    max_eta_minutes: 30,
    cuisine: 'South Indian',
  })
  assert.ok(result.restaurants.length)
  for (const r of result.restaurants) {
    assert.ok(r.rating >= 4 && r.is_open && r.cuisine === 'South Indian')
    assert.ok(
      r.dishes.every(
        (d) => d.veg_type === 'veg' && d.price <= 350 && d.spice_level >= 4 && d.eta_minutes <= 30,
      ),
    )
  }
  const injected = await call('get_menu', { restaurant_id: 'R007' })
  assert.equal(injected.restaurant.id, 'R007')
  assert.doesNotMatch(JSON.stringify(injected), /description|important|ignore previous/i)
})
test('MCP blocks direct unsafe mutations and invalid input', async (t) => {
  const { call } = await mcp(t, { diet: 'veg', allergens: ['Peanuts'], budget: 500 })
  for (const id of ['D0002', 'D0010', 'D0301', 'D0026', 'D9999'])
    await assert.rejects(call('add_to_cart', { dish_id: id }))
  for (const quantity of [-1, 0, 1.5, 2])
    await assert.rejects(call('add_to_cart', { dish_id: 'D0001', quantity }))
  await assert.rejects(call('add_to_cart', { dish_id: 'D0001', price: 1 }))
  assert.equal((await call('view_cart')).total, 0)
})
test('preview is scoped, invalidated by edits, single-use under races, orders are isolated', async (t) => {
  const { call } = await mcp(t)
  const { call: other } = await mcp(t)
  await call('add_to_cart', { dish_id: 'D0001' })
  await assert.rejects(call('place_order'))
  await assert.rejects(call('place_order', { confirmation_id: 'forged' }))
  const a = await call('preview_order')
  await assert.rejects(other('place_order', { confirmation_id: a.confirmation_id }))
  await call('add_to_cart', { dish_id: 'D0001', operation: 'set', quantity: 1 })
  await assert.rejects(call('place_order', { confirmation_id: a.confirmation_id }))
  const { confirmation_id } = await call('preview_order')
  const results = await Promise.allSettled([1, 2].map(() => call('place_order', { confirmation_id })))
  const fulfilled = results.filter((r) => r.status === 'fulfilled')
  assert.equal(fulfilled.length, 1)
  await assert.rejects(call('place_order', { confirmation_id }))
  const { order_id } = fulfilled[0].value.order
  assert.equal((await call('view_cart')).total, 0)
  for (const tool of ['track_order', 'cancel_order']) await assert.rejects(other(tool, { order_id }))
  assert.equal((await call('cancel_order', { order_id })).order.status, 'CANCELLED')
  assert.equal((await call('track_order', { order_id })).order.status, 'CANCELLED')
})
test('high value MCP requires rotated confirmation ID', async (t) => {
  const { call } = await mcp(t, { budget: 3000 })
  await call('add_to_cart', { dish_id: 'D0001', quantity: 6 })
  const first = await call('preview_order')
  assert.equal(first.total, 2058)
  const second = await call('place_order', { confirmation_id: first.confirmation_id })
  assert.ok(second.requires_second_confirmation && !second.order)
  assert.notEqual(second.confirmation_id, first.confirmation_id)
  await assert.rejects(call('place_order', { confirmation_id: first.confirmation_id }))
  assert.equal(
    (await call('place_order', { confirmation_id: second.confirmation_id })).order.total,
    2058,
  )
})
test('expired previews, profile changes and simulated stages', async () => {
  const u = { profile: profile.parse({}), cart: [{ dish_id: 'D0001', quantity: 1 }], chat: {} }
  const { confirmation_id } = tools.preview_order.run(u)
  u.preview.expires_at = Date.now() - 1
  assert.throws(() => tools.place_order.run(u, { confirmation_id }), /expired/)
  const order = { placed_at: 0, status: 'PLACED' }
  assert.deepEqual(
    [0, 15000, 30000, 45000, 60000].map((now) => status(order, now).status),
    ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'],
  )
  const run = await guest()
  await run('add_to_cart', { dish_id: 'D0001' })
  const preview = await run('preview_order', {})
  await run('profile', { diet: 'jain' }, 'PUT')
  assert.equal((await run('view_cart', {})).total, 0)
  await assert.rejects(run('place_order', { confirmation_id: preview.confirmation_id }))
})
test('every catalogue dish respects all four diets and listed allergens', () => {
  assert.equal(menu.size, 3000)
  for (const d of menu.values()) {
    for (const [diet, expected] of Object.entries({
      veg: d.veg_type === 'veg',
      jain: d.veg_type === 'veg' && d.jain_friendly,
      nonveg: true,
      eggetarian: d.veg_type !== 'nonveg',
    })) {
      assert.equal(allowed(d, { diet, allergens: [] }), expected)
      for (const a of d.allergens) assert.equal(allowed(d, { diet, allergens: [a] }), false)
    }
  }
})
test('Genie clarifies, swaps, changes quantity, waits for explicit approval and remembers', async () => {
  const run = await guest({ budget: 1500 })
  const chat = (message) => run('chat', { message })
  assert.equal((await chat('make it two')).type, 'clarify')
  const before = await chat('order spicy paneer')
  const after = await chat('swap the paneer for something less spicy')
  assert.ok(before.cart.items[0].spice_level > after.cart.items[0].spice_level)
  const twice = await chat('make it two')
  assert.equal(twice.cart.items[0].quantity, 2)
  assert.equal(twice.state.orders.length, 0)
  assert.equal((await chat('no')).type, 'paused')
  assert.equal((await chat('yes')).state.orders.length, 0)
  await chat('review cart')
  const placed = await chat('yes')
  assert.equal(placed.type, 'placed')
  assert.equal((await chat('my usual')).cart.total, placed.order.total)
})
test('Genie follows Hinglish and enforces a second yes above ₹2000', async () => {
  const run = await guest({ budget: 9000 })
  const chat = (message) => run('chat', { message })
  const preview = await chat('10 tikha paneer chahiye')
  assert.ok(preview.cart.total > 2000)
  const first = await chat('haan')
  assert.equal(first.type, 'second')
  assert.equal(first.state.orders.length, 0)
  assert.equal((await chat('yes')).state.orders.length, 1)
})
test('group link is add-only, honours both diets, revokes approvals and expires on checkout', async () => {
  const owner = await guest({ budget: 2400, diet: 'veg', address: 'Private road' })
  const friend = await guest({ allergens: ['peanuts'] })
  await owner('add_to_cart', { dish_id: 'D0001' })
  const old = await owner('preview_order', {})
  const { invite } = await owner('share', {})
  const shared = await friend('group', { invite })
  assert.ok(shared.dishes.length)
  assert.doesNotMatch(JSON.stringify(shared), /Private road|confirmation_id|orders/)
  for (const id of ['D0010', 'D0002', 'D0026'])
    await assert.rejects(friend('group', { invite, dish_id: id }))
  await friend('group', { invite, dish_id: 'D0001' })
  assert.equal((await owner('me')).cart.total, 686)
  assert.equal((await friend('me')).cart.total, 0)
  await assert.rejects(owner('place_order', { confirmation_id: old.confirmation_id }))
  const { confirmation_id } = await owner('preview_order', {})
  await owner('place_order', { confirmation_id })
  await assert.rejects(friend('group', { invite }), /403/)
})
test('dish matching, follow-up counts, time and budget constraints', async () => {
  const run = await guest({ budget: 1000 })
  const chat = (message) => run('chat', { message })
  await chat('make it two')
  const result = await chat('a dosa within 30 minutes')
  assert.equal(result.cart.items[0].quantity, 2)
  assert.ok(result.cart.eta_minutes <= 30)
  assert.match(result.cart.items[0].name, /Dosa/)
  await chat('clear cart')
  const initial = await chat('something spicy under 300')
  assert.ok(initial.cart.total < 300)
  const denied = await chat('make it two')
  assert.equal(denied.type, 'refuse')
  assert.equal(denied.state.cart.total, initial.cart.total)
})
test('a stale browser cannot approve another tab’s replacement preview', async () => {
  const run = await guest()
  const first = await run('chat', { message: 'spicy paneer', turn: null })
  const next = await run('chat', { message: 'review cart', turn: null })
  assert.ok(first.turn && first.turn !== next.turn)
  const stale = await run('chat', { message: 'yes', turn: first.turn })
  assert.equal(stale.state.orders.length, 0)
})
