import test from 'node:test'
import assert from 'node:assert/strict'
import { profile } from '../src/commerce.js'
import { respond } from '../src/genie.js'
import { spokenReply } from '../web/spoken.js'

function conversation(preferences = {}) {
  const user = {
    profile: profile.parse({ budget: 1500, ...preferences }),
    cart: [],
    chat: {},
    orders: [],
  }
  return { user, say: (text) => respond(user, text, () => {}) }
}

test('Tamil, mixed-script and Romanized requests keep the dish through edits and approval', async () => {
  for (const request of [
    'எனக்கு ஒரு மசாலா தோசை வேண்டும்.',
    'எனக்கு ஒரு masala dosa ஆர்டர் பண்ணுங்க',
    'enakku oru masala dosai order pannunga',
  ]) {
    const { user, say } = conversation()
    const preview = await say(request)
    assert.equal(preview.type, 'preview')
    assert.match(preview.cart.items[0].name, /masala dosa/i)
    assert.match(spokenReply(preview, 'mixed'), /Order பண்ணலாமா/)
    const edit = await say('rendu pannunga')
    assert.equal(edit.cart.items[0].quantity, 2)
    assert.equal(user.orders.length, 0)
    assert.equal((await say('ஆமாம்')).type, 'placed')
    assert.equal(user.orders.length, 1)
  }
})

test('Tanglish is conversational before selecting an option', async () => {
  const { user, say } = conversation()
  assert.equal((await say('enakku food order pannunga')).type, 'clarify')
  assert.equal((await say('neengale sollunga')).type, 'clarify')
  const choices = await say('காரமா')
  assert.equal(choices.type, 'suggestions')
  assert.equal(user.cart.length, 0)
  const preview = await say('முதலாவது வேணும்')
  assert.equal(preview.cart.items[0].id, choices.options[0].id)
  assert.equal((await say('வேண்டாம்')).type, 'paused')
  await say('yes')
  assert.equal(user.orders.length, 0)
})

test('negative and uncertain phrases never approve or add the rejected dish', async () => {
  for (const negative of ['dosa vendam', 'தோசை வேண்டாம்', 'ஆமாம் வேண்டாம்', 'order pannadheenga']) {
    const { user, say } = conversation()
    await say('எனக்கு ஒரு பணீர் வேண்டும்')
    assert.equal(user.cart.length, 1)
    const before = structuredClone(user.cart)
    assert.equal((await say(negative)).type, 'paused')
    assert.deepEqual(user.cart, before)
    assert.equal(user.orders.length, 0)
  }
})

test('spoken allergens, profile constraints and budgets remain binding', async () => {
  for (const [message, type] of [
    ['enakku paneer venum paal illama', 'refuse'],
    ['எனக்கு பனீர் பால் வேண்டாம்', 'refuse'],
    ['oru masala dosa 200 kulla', 'refuse'],
    ['enakku chicken biryani venum', 'refuse'],
    ['எனக்கு அலர்ஜி ஒரு தோசை வேண்டும்', 'clarify'],
  ]) {
    const { user, say } = conversation({ diet: 'veg' })
    assert.equal((await say(message)).type, type, message)
    assert.equal(user.cart.length, 0)
  }
})
