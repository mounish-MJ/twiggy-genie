import test from 'node:test'
import assert from 'node:assert/strict'
import { profile } from '../src/commerce.js'
import { respond } from '../src/genie.js'
import { searchLocation } from '../src/locations.js'
import { savedPlaces } from '../src/explore.js'
const user = () => ({ profile: profile.parse({ city: 'Bengaluru' }), cart: [], orders: [], chat: {} })
test('explicit destination wins over device position and delivery profile', async () => {
  const u = user()
  const gps = { city: 'Bengaluru', area: 'Koramangala', lat: 12.935, lng: 77.61 }
  const r = await respond(u, 'find restaurants in Adyar Chennai', () => {}, { location: gps })
  assert.equal(r.type, 'discovery')
  assert.equal(r.location.city, 'Chennai')
  assert.ok(r.places.some((p) => p.name.includes('Adyar')))
  assert.ok(r.places.every((p) => p.source === 'Swiggy'))
  assert.equal(u.profile.city, 'Bengaluru')
  assert.deepEqual(u.cart, [])
  const next = await respond(u, 'show restaurant 2', () => {})
  assert.equal(next.places.length, 1)
  assert.equal(next.location.city, 'Chennai')
  const near = await respond(u, 'restaurants near me', () => {}, { location: gps })
  assert.equal(near.location.city, 'Bengaluru')
  assert.equal(near.places.length, 3)
})
test('city destination and GPS mapping are independent', () => {
  assert.deepEqual(searchLocation('best restaurants in Delhi', 'Chennai'), { city: 'Delhi', area: '' })
  assert.equal(
    searchLocation('best eateries close by', 'Chennai', { city: 'Bangalore', area: 'Koramangala' }).city,
    'Bengaluru',
  )
  const options = savedPlaces(
    { city: 'Bengaluru', area: 'Koramangala' },
    profile.parse({ allergens: ['peanut'] }),
    {},
  )
  assert.equal(options.length, 3)
  assert.ok(options.every((p) => p.strict && p.dishes.length === 0))
})
test('learned routing cannot approve or add food', async () => {
  const u = user()
  const r = await respond(u, 'I could use some dinner inspiration', () => {}, { intent: 'suggest' })
  assert.equal(r.type, 'suggestions')
  assert.equal(u.cart.length, 0)
  const help = await respond(user(), 'what kinds of things are you able to help with', () => {}, {
    intent: 'help',
  })
  assert.match(help.text, /food assistant/)
})

test('spoken restaurant alias opens its own menu and books only a simulated order after approval', async () => {
  const u = user()
  const loc = { city: 'Bengaluru', area: 'Koramangala' }
  const turn = (text) => respond(u, text, () => {}, { location: loc })
  await turn('Best restaurants near me')
  const menu = await turn('What are the dishes which are available in Sri Krishna Cafe?')
  assert.equal(menu.place.name, 'Sree Krishna Kafe')
  assert.equal(menu.location.area, 'Koramangala')
  assert.ok(menu.place.dishes.length >= 12)
  assert.equal(u.cart.length, 0)
  const query = await turn('How much is masala dosa?')
  assert.match(query.text, /145/)
  assert.equal(u.cart.length, 0)
  const negative = await turn('Do not order masala dosa')
  assert.equal(negative.type, 'paused')
  assert.equal(u.cart.length, 0)
  const chosen = await turn('Order two masala dosa')
  assert.equal(chosen.type, 'preview', chosen.text)
  assert.equal(chosen.cart.restaurant, 'Sree Krishna Kafe')
  assert.equal(chosen.cart.total, 290)
  assert.equal(chosen.cart.external_demo, true)
  assert.match(chosen.text, /simulated booking/)
  assert.equal(u.orders.length, 0)
  const placed = await turn('yes')
  assert.equal(placed.order.external_demo, true)
  assert.match(placed.text, /No payment or restaurant dispatch/)
  assert.equal(u.orders.length, 1)
})
test('external public menu cannot bypass allergy and locality constraints', async () => {
  for (const prefs of [{ allergens: ['peanut'] }, { diet: 'jain' }, { city: 'Chennai' }]) {
    const u = { profile: profile.parse(prefs), cart: [], orders: [], chat: {} }
    const r = await respond(u, 'Order masala dosa from Sri Krishna Cafe', () => {})
    assert.equal(u.cart.length, 0)
    assert.equal(u.orders.length, 0)
    assert.notEqual(r.type, 'preview')
  }
})
