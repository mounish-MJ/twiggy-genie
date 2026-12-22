import test from 'node:test'
import assert from 'node:assert/strict'
import { discover, parseSchema, pitch } from '../src/discovery.js'
import { respond } from '../src/genie.js'
import { profile } from '../src/commerce.js'
const user = () => ({ profile: profile.parse({}), cart: [], chat: {}, orders: [] })
const item = {
  name: 'Test Cafe',
  starRating: '4.6',
  address: 'Koramangala, Bangalore',
  identifier: 'https://magicpin.in/Bangalore/Koramangala/Restaurant/Test-Cafe/store/abc/',
}
const dish = {
  name: 'Plain Dosa',
  suitableForDiet: 'https://schema.org/VegetarianDiet',
  offers: { price: 110, priceCurrency: 'INR', availability: 'https://schema.org/InStock' },
}
const page = (x) => parseSchema('<script type="application/ld+json">' + JSON.stringify(x) + '</script>')
const mock = async (url) =>
  url.endsWith('menu')
    ? page([
        { '@type': 'Restaurant', servesCuisine: ['South Indian'], description: 'Not part of the menu' },
        {
          '@type': 'Menu',
          hasMenuSection: [
            {
              name: 'Popular',
              hasMenuItem: [{ ...dish, name: 'Chicken curry', suitableForDiet: null }, dish],
            },
          ],
        },
      ])
    : page({
        '@type': 'ItemList',
        itemListElement: [
          { item: { ...item, identifier: 'https://example.org/', starRating: 5 } },
          { item: { ...item, address: 'Whitefield, Bangalore', starRating: 5 } },
          { item },
        ],
      })
test('local advice checks neighbourhood, site, diet and structured menu, excluding descriptions', async () => {
  const result = await discover('Koramangala', user().profile, {}, mock)
  assert.equal(result.name, 'Test Cafe')
  assert.equal(result.dishes.length, 1)
  assert.match(pitch(result), /Plain Dosa at ₹110/)
  assert.doesNotMatch(pitch(result), /Not part|Chicken/)
  const sensitive = await discover('Koramangala', profile.parse({ allergens: ['peanut'] }), {}, mock)
  assert.equal(sensitive.dishes.length, 0)
  assert.match(pitch(sensitive), /can’t verify/)
})
test('asks for the area or a preference, keeps recommendations out of checkout', async () => {
  const u = user()
  const chat = (s) => respond(u, s, () => {})
  assert.match((await chat('best restaurants near me')).text, /neighbourhood/)
  await chat('cancel')
  assert.match((await chat('I want to order food')).text, /restaurant in mind/)
  assert.equal((await chat('you choose')).type, 'clarify')
  const choices = await chat('spicy')
  assert.equal(choices.type, 'suggestions')
  assert.ok(choices.text.includes(choices.options[0].shop))
  assert.equal(u.cart.length, 0)
  assert.equal((await chat('the first one')).type, 'preview')
  assert.equal(u.orders.length, 0)
  assert.equal((await chat('yes')).type, 'placed')
})
