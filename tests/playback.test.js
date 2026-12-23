import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { audioClip } from '../web/playback.js'
import { spokenReply } from '../web/spoken.js'
import { catalogue, profile } from '../src/commerce.js'
import { respond } from '../src/genie.js'
test('all menu variants point to real recordings for one and two portions', () => {
  const files = new Set(readdirSync('public/voice/menu').map((n) => 'menu/' + n))
  const covered = new Set()
  const check = (parts) => {
    assert.ok(Array.isArray(parts))
    for (const clip of parts) {
      if (!clip.startsWith('menu/')) continue
      assert.ok(files.has(clip + '.m4a'), clip)
      covered.add(clip)
    }
  }
  const dishes = Array.from(catalogue.values()).filter((d) => !d.external_demo)
  for (const [index, dish] of dishes.entries()) {
    check(
      audioClip({ type: 'suggestions', text: '', options: [dish, dishes[(index + 1) % dishes.length]] }),
    )
    for (const quantity of [1, 2]) {
      const cart = {
        total: dish.price * quantity,
        eta_minutes: 6 + (index % 53),
        items: [{ ...dish, quantity }],
      }
      const clips = audioClip({ type: 'preview', cart })
      assert.equal(clips[1], 'menu/p' + cart.total)
      assert.equal(clips[2], 'menu/t' + cart.eta_minutes)
      check(clips)
    }
  }
  assert.ok(covered.size > 490)
})
test('complex and high value carts speak their actual total and retain the warning', () => {
  const result = {
    type: 'preview',
    cart: { items: [{ name: 'Dosa', quantity: 6 }], total: 2058, eta_minutes: 26 },
  }
  assert.equal(audioClip(result), undefined)
  assert.match(spokenReply(result, 'en'), /2058.*26 minutes.*confirm twice/)
})
test('an assistant greeting and a follow-up price question cannot authorize checkout', async () => {
  const u = { profile: profile.parse({}), chat: {}, cart: [], orders: [] }
  const say = (m) => respond(u, m, () => {})
  assert.equal(audioClip(await say('Hey Genie, can you hear me?')), 'hear')
  assert.equal((await say('Genie, order a masala dosa')).type, 'preview')
  const price = await say('How much is that?')
  assert.equal(price.type, 'preview')
  assert.equal(u.orders.length, 0)
  assert.equal((await say('No')).type, 'paused')
})

test('external spoken booking filenames are case exact for Linux hosting', () => {
  const names = readdirSync('public/voice/external')
  assert.equal(new Set(names.map((s) => s.toLowerCase())).size, names.length)
  for (const key of [
    'test-booked',
    'test-PLACED',
    'test-ACCEPTED',
    'test-PREPARING',
    'test-OUT_FOR_DELIVERY',
    'test-DELIVERED',
    'test-CANCELLED',
    'test-intro',
    'test-confirm',
  ]) {
    assert.ok(names.includes(key + '.wav'), key)
  }
  assert.equal(audioClip({ type: 'placed', order: { external_demo: true } }), 'external/test-booked')
  assert.equal(
    audioClip({ type: 'tracking', order: { external_demo: true, status: 'PLACED' } }),
    'external/test-PLACED',
  )
})
