import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { api, start } from './http.js'
import { spokenReply } from '../web/spoken.js'
import { replyLanguage } from '../web/playback.js'
const { base, close } = await start()
after(close)
const guest = async (p = {}) =>
  api(base, (await api(base)('eval/token', { diet: 'nonveg', ...p })).token)
test('add-on consent is separate from checkout in every city', async () => {
  for (const city of ['Chennai', 'Delhi', 'Bengaluru', 'Pune', 'Hyderabad', 'Mumbai']) {
    const run = await guest({ city })
    const offer = await run('chat', { message: 'எனக்கு ஒரு ஃப்ரைட் சிக்கன் வேண்டும்' })
    assert.equal(offer.type, 'offer', city + ' ' + offer.text)
    assert.equal(offer.cart.total, 249)
    assert.equal(offer.extra.price, 35)
    assert.match(spokenReply(offer, 'mixed'), /35 ரூபாய்/)
    const restored = await run('me')
    assert.equal(restored.turn, offer.turn)
    const preview = await run('chat', { message: 'Yes, add the dip.', turn: restored.turn })
    assert.equal(preview.type, 'preview')
    assert.equal(preview.cart.total, 284)
    assert.equal(preview.state.orders.length, 0)
    assert.equal((await run('chat', { message: 'yes', turn: preview.turn })).type, 'placed')
  }
})
test('declined, unaffordable, excluded and stale offers never add a dip', async () => {
  for (const p of [{ budget: 270 }, { allergens: ['dairy'] }, {}]) {
    const run = await guest(p)
    const res = await run('chat', { message: 'order fried chicken' })
    const cart = Object.keys(p).length
      ? res
      : await run('chat', { message: 'No, thanks!', turn: res.turn })
    assert.equal(cart.type, 'preview', cart.text)
    assert.equal(cart.cart.total, 249)
  }
  for (const p of [{ diet: 'veg' }, { allergens: ['egg'] }]) {
    const run = await guest(p)
    assert.equal((await run('chat', { message: 'fried chicken' })).state.cart.items.length, 0)
  }
  const run = await guest()
  const offer = await run('chat', { message: 'order fried chicken' })
  await run('add_to_cart', { operation: 'clear' })
  const stale = await run('chat', { message: 'yes', turn: offer.turn })
  assert.equal(stale.state.cart.items.length, 0)
  assert.equal(stale.state.orders.length, 0)
})
test('conversation and taste memory stay private across chat resets', async () => {
  const run = await guest(),
    other = await guest()
  const message = 'I prefer spicy food'
  await run('chat', { message })
  assert.equal((await run('me')).history[0].message, message)
  await run('new_chat', {})
  assert.equal((await run('conversations'))[0][0].message, message)
  assert.deepEqual(await other('conversations'), [])
  assert.deepEqual((await other('me')).history, [])
  const res = await run('chat', { message: 'recommend something' })
  assert.equal(res.type, 'suggestions', res.text)
  assert.ok(res.options.every((x) => x.spice_level >= 4))
  assert.equal(res.state.cart.items.length, 0)
  const sad = await other('chat', { message: 'I had a rough day' })
  assert.match(sad.text, /tough day/)
  assert.equal(sad.state.cart.items.length, 0)
})
test('spoken reply follows each turn without a language selector', () => {
  assert.deepEqual(['enakku dosa venum', 'ரெண்டு ஆக்கு', 'make it one'].map(replyLanguage), [
    'mixed',
    'ta',
    'en',
  ])
})
test('a question about the dip cannot accept it or place an order', async () => {
  const run = await guest()
  const first = await run('chat', { message: 'order fried chicken' })
  const clarify = await run('chat', { message: 'How much is it?', turn: first.turn })
  assert.match(clarify.text, /dairy.*35/)
  assert.equal(clarify.state.cart.total, 249)
  const added = await run('chat', { message: 'sure', turn: clarify.turn })
  const removed = await run('chat', { message: 'remove the dip', turn: added.turn })
  assert.equal(removed.state.cart.total, 249)
  assert.equal(removed.state.orders.length, 0)
})
