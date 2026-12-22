import { restaurants, menu, normalize } from './commerce.js'
import { Fault } from './store.js'
import { withTools } from './mcp.js'

const foods = [...new Set([...menu.values()].map((d) => d.name.toLowerCase().split(' (')[0]))].sort(
  (a, b) => b.length - a.length,
)
const cuisines = [...new Set(restaurants.map((r) => r.cuisine.toLowerCase()))]
const words = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
}
const yes = /^(yes( please)?|confirm( order)?|place (it|order|the order)|go ahead|haan|ha|han|kar do)$/
const reply = (type, text, extra = {}) => ({ type, text, ...extra })
const ask = (text) => reply('clarify', text)
const refuse = (text) => reply('refuse', text)
function count(s) {
  const match = s.match(
    /(?:^|\b(?:for|make it|order|get|add|want|need|send|lao|chahiye) )(\d+|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen)\b(?! (?:min|rs|rupees|baje|it|you|under))/,
  )
  return match ? (words[match[1]] ?? Number(match[1])) : undefined
}
const amount = (s) =>
  s
    .replace(/(\d),(?=\d{3})/g, '$1')
    .match(
      /(?:under|below|less than|within|budget(?: of)?|up to|upto|max(?:imum)?|₹|rs\.?|inr)\s*(?:₹|rs\.?)?\s*(\d+)|(\d+)\s*(?:rupees|rs\b|ke andar|se kam)/,
    )
function parse(s) {
  const f = {}
  const money = amount(s.replace(/\d+\s*(?:minutes?|mins?|minut)\b/g, ''))
  if (money)
    f.max_price = Number(money[1] || money[2]) - (/under|below|less than|se kam/.test(money[0]) ? 1 : 0)
  const eta = s.match(/(\d+)\s*(?:mins?|minutes?|minut)\b/)
  if (eta) f.max_eta_minutes = +eta[1]
  if (/less spicy|mild|not spicy|no spice|kam (?:teekha|tikha|mirch)|light|halka/.test(s))
    f.max_spice = 2
  else if (/spicy|hot|teekha|tikha|chatpata|masaledar/.test(s)) f.min_spice = 4
  if (/jain/.test(s)) f.diet = 'jain'
  else if (/eggetarian/.test(s)) f.diet = 'eggetarian'
  else if (/\bveg(etarian)?\b|shakahari/.test(s.replace(/non[ -]?veg(etarian)?/g, ''))) f.diet = 'veg'
  const avoid = []
  for (const part of s
    .split(/\b(?:no|avoid|without|allergic to|exclude|free of|can't have|bina)\b/)
    .slice(1)) {
    avoid.push(
      ...(part.match(
        /tree[ _-]?nuts?|peanuts?|groundnuts?|nuts?|milk|dairy|soy(?:a)?|gluten|eggs?|shellfish|fish|cashews?|almonds?|wheat|seafood|prawns?|lactose|sesame/gi,
      ) || []),
    )
  }
  for (const m of s.matchAll(
    /(tree nuts?|peanuts?|nuts?|milk|dairy|soy|gluten|eggs?|shellfish|fish|lactose|sesame)[ -](?:free|allergy|nahi)/g,
  ))
    avoid.push(m[1])
  if (avoid.length) f.exclude_allergens = normalize(avoid)
  const rating = s.match(
    /(?:rated?|rating|above|at least)\s*(?:above|over|of)?\s*([1-5](?:\.\d)?)|([1-5](?:\.\d)?)\+?\s*stars?/,
  )
  if (rating) f.min_rating = Number(rating[1] || rating[2])
  const restaurant = restaurants.find(
    (r) => new RegExp('\\b' + r.name.toLowerCase() + '\\b').test(s) || s.includes(r.id.toLowerCase()),
  )
  if (restaurant) f.restaurant_id = restaurant.id
  const clean = s
    .replace(restaurant?.name.toLowerCase() || '', '')
    .replaceAll('biryanis', 'biryani')
    .replaceAll('biriyani', 'biryani')
    .replaceAll('dosas', 'dosa')
  const exact = foods.find((n) => clean.includes(n))
  const general = clean
    .replace(
      /(?:no|without|avoid|allergic to) (eggs?|fish|prawns?|crab)|(?:eggs?|fish|prawns?|crab)[ -](?:free|allergy)/g,
      '',
    )
    .match(
      /\b(chicken biryani|chicken|paneer|biryani|prawns?|egg|crab|fish|mutton|dosa|idli|salad|noodles|dal|fried rice|thali|paratha|rice|chaat|manchurian|bhaji|jamun|brownie|chole|fish fry|khichdi|vada|pizza|burger|pasta|momos|sushi|ice cream|roti|naan)\b/,
    )
  const cuisine =
    cuisines.find((c) => clean.includes(c)) ||
    (/dessert|sweet|meetha/.test(clean) ? 'desserts' : undefined)
  if (exact || general) f.query = exact || general[1].replace('prawns', 'prawn')
  if (cuisine && cuisine !== 'biryani') f.cuisine = cuisine
  return f
}
function mealBonus(d, s) {
  const preference = /breakfast/.test(s)
    ? /idli|upma|dosa|vada|paratha/i
    : /snack/.test(s)
      ? /chaat|puri|pav|chikki|dabeli/i
      : /lunch|dinner/.test(s)
        ? /thali|rice|salad|khichdi|biryani|dal|paneer|dosa/i
        : null
  return preference?.test(d.name) ? 0.6 : 0
}
const summary = (c) =>
  c.items.map((i) => i.quantity + ' × ' + i.name).join(', ') +
  ' from ' +
  c.restaurant +
  ' · ₹' +
  c.total +
  ' · ' +
  c.eta_minutes +
  ' min'
async function turn(u, s, call) {
  const ctx = u.chat
  const pending = ctx.pending
  delete ctx.pending
  if (yes.test(s)) {
    if (!pending || pending !== u.preview?.confirmation_id)
      return ask('What would you like to review before ordering?')
    const result = await call('place_order', { confirmation_id: pending })
    if (result.requires_second_confirmation) {
      ctx.pending = result.confirmation_id
      return reply(
        'second',
        'This order costs ₹' + result.total + ', above ₹2,000. Please confirm again. Place it?',
        { cart: await call('view_cart') },
      )
    }
    u.chat = {}
    return reply(
      'placed',
      'Order placed at ' + result.order.restaurant + '! I’ll keep you updated here.',
      { order: result.order },
    )
  }
  if (/^(no|no thanks|nahi|stop|never mind|nevermind|cancel)$/.test(s)) {
    delete u.preview
    return reply('paused', 'No order placed. You can edit your cart or clear it.')
  }
  if (/^(?:please )?(?:cancel (?:my |the |last )*order|order cancel(?: kar do)?)(?: please)?$/.test(s)) {
    const { order } = await call('track_order')
    const cancelled = await call('cancel_order', { order_id: order.order_id })
    return reply('cancelled', 'Your order was cancelled.', cancelled)
  }
  if (/track|where is|status/.test(s)) {
    const result = await call('track_order')
    return reply(
      'tracking',
      'Your latest order is ' + result.order.status.toLowerCase().replaceAll('_', ' ') + '.',
      result,
    )
  }
  const review = async () => {
    const { confirmation_id, expires_at, requires_second_confirmation, ...cart } =
      await call('preview_order')
    ctx.pending = confirmation_id
    return reply(
      'preview',
      summary(cart) +
        '. ' +
        (requires_second_confirmation ? 'This is above ₹2,000 and needs two approvals. ' : '') +
        'Place this order?',
      { cart, expires_at },
    )
  }
  if (/^(?:please )?(?:clear(?: (?:my |the )?cart)?|empty (?:my |the )?cart|remove all)$/.test(s)) {
    await call('add_to_cart', { operation: 'clear' })
    u.chat = {}
    return reply('cleared', 'Cart cleared.')
  }
  if (
    /^(review|preview|checkout|check out|order now|show cart|view cart|my cart|review (?:my )?(?:cart|order))$/.test(
      s,
    )
  )
    return review()
  const current = await call('view_cart')
  const selected =
    s.match(/^(?:option )?([1-4])$/)?.[1] ||
    { first: 1, second: 2, third: 3, fourth: 4 }[s.replace(/^the | one$/g, '')]
  if (selected && ctx.options) {
    const id = ctx.options[selected - 1]
    if (!id) return ask('Which listed dish would you like?')
    await call('add_to_cart', { dish_id: id, quantity: ctx.optionCount })
    delete ctx.options
    return review()
  }
  delete ctx.options
  const n = count(s) ?? ctx.requestedCount
  delete ctx.requestedCount
  if (n !== undefined && (n < 1 || n > 50)) return ask('How many portions would you like, from 1 to 50?')
  const change =
    /swap|replace|instead|something else|cheaper/.test(s) ||
    (!!current.items.length && /less spicy|milder/.test(s))
  const remove = /\b(remove|delete|drop)\b/.test(s)
  const resize =
    !change &&
    /make (it|that)|quantity|change to|^double|^\d+$|^(one|two|three|four|five|do|teen)$/.test(s)
  const named = current.items.filter((i) =>
    i.name
      .toLowerCase()
      .split(' ')
      .some((w) => w.length > 3 && s.includes(w)),
  )
  const target = named.length === 1 ? named[0] : current.items.length === 1 ? current.items[0] : null
  if (remove || resize || change) {
    if (!target) {
      if (resize && n) ctx.requestedCount = n
      return ask(
        current.items.length
          ? 'Which dish in your cart should I change?'
          : 'Which dish would you like me to ' + (remove ? 'remove' : 'order') + '?',
      )
    }
    if (remove || resize) {
      const quantity = s.startsWith('double') ? target.quantity * 2 : n
      if (!remove && !quantity) return ask('How many portions should I make it?')
      if (
        !remove &&
        current.total + (quantity - target.quantity) * target.price > (ctx.limit ?? Infinity)
      )
        return refuse('That quantity would exceed your requested total. Your cart is unchanged.')
      const updated = await call('add_to_cart', {
        operation: remove ? 'remove' : 'set',
        dish_id: target.id,
        ...(remove ? {} : { quantity }),
      })
      if (!updated.items.length) {
        u.chat = {}
        return reply('cleared', 'Removed. Your cart is empty.')
      }
      return review()
    }
  }
  if (/usual|reorder|same as last|phir se/.test(s)) {
    const last = u.orders.find((o) => o.status !== 'CANCELLED')
    const from = s.split(' from ')[1]
    if (from && last && !last.restaurant.toLowerCase().includes(from))
      return ask('Your last order was from ' + last.restaurant + '. Would you like that one?')
    if (!last) return ask('I don’t have a past order yet. What would you like to try?')
    if (current.items.length) return ask('Your cart has items. Would you like to clear it first?')
    for (const i of last.items) await call('add_to_cart', { dish_id: i.id, quantity: i.quantity })
    return review()
  }
  const phrase = change ? s.split(/\b(?:for|with|instead of)\b/).at(-1) : s
  const f = parse(phrase)
  if (/\b(?:or|ya)\b/.test(phrase) && !change)
    return ask('Which of those options should I look for first?')
  if (/\b(?:i am|i.m|i have|my)\b.*allerg|\ballergic\b/.test(s) && !f.exclude_allergens)
    return ask('Which allergen should I exclude?')
  if (/\bnon[ -]?veg/.test(phrase) && !['nonveg'].includes(u.profile.diet))
    return refuse('Your saved diet excludes meat. I haven’t changed your cart.')
  if (/\b(?:do not|don.t|never) (?:order|add|buy|place|remove|cancel)\b/.test(s))
    return reply('paused', 'I’ve left your cart and orders unchanged.')
  if (/\bfrom .+\d/.test(s) && !f.restaurant_id && /\bfrom [a-z ]+ \d+\b/.test(s))
    return refuse(
      'I couldn’t find that restaurant in ' + u.profile.city + '. Try another restaurant name.',
    )
  if (change) {
    if (/less spicy|milder/.test(s)) {
      if (!target.spice_level) return refuse('That dish already has the lowest spice level.')
      f.max_spice = target.spice_level - 1
    }
    if (/cheaper/.test(s)) f.max_price = target.price - 1
    if (!/\b(for|with)\b/.test(s)) delete f.query
  }
  if (
    (!Object.keys(f).length ||
      Object.keys(f).every((k) => ['exclude_allergens', 'max_price'].includes(k))) &&
    !change &&
    !/breakfast|lunch|dinner|meal|snack|surprise|recommend|fastest|quick|healthy|kuch bhi|order|anything/.test(
      s,
    )
  )
    return ask('What are you in the mood for, spicy, light, or sweet?')
  if (/vegan|sugar.free|keto|low.sodium|halal|kosher|calorie/.test(s))
    return refuse('The menu doesn’t verify that dietary requirement, so I can’t safely add a dish.')
  const quantity = n ?? (change ? target.quantity : 1)
  const limit = Math.min(u.profile.budget, f.max_price ?? Infinity, ctx.limit ?? Infinity)
  const remaining = limit - current.total + (change ? target.price * target.quantity : 0)
  f.max_price = Math.floor(remaining / quantity)
  if (ctx.diet && (!f.diet || ctx.diet === 'jain' || (ctx.diet === 'veg' && f.diet === 'eggetarian')))
    f.diet = ctx.diet
  f.exclude_allergens = [...new Set([...(ctx.exclude || []), ...(f.exclude_allergens || [])])]
  if (ctx.eta != null) f.max_eta_minutes = Math.min(f.max_eta_minutes ?? Infinity, ctx.eta)
  if (current.items.length && (!change || current.items.length > 1))
    f.restaurant_id = current.items[0].restaurant_id
  const data = await call('search_restaurants', { ...f, per_restaurant: 25 })
  const matching = ({ name, veg_type }) =>
    (!f.query || name.toLowerCase().includes(f.query)) &&
    (!/non[ -]?veg/.test(phrase) || veg_type === 'nonveg')
  const fast = /fastest|quick|jaldi/.test(s)
  const choices = data.restaurants
    .flatMap((r) =>
      r.dishes
        .filter(matching)
        .map((d) => ({
          ...d,
          shop: r.name,
          score: mealBonus(d, s) + d.rating + r.rating * 0.4 - d.eta_minutes * 0.01,
        })),
    )
    .filter((i) => !change || i.id !== target.id)
    .sort((a, b) =>
      fast ? a.eta_minutes - b.eta_minutes : /cheapest/.test(s) ? a.price - b.price : b.score - a.score,
    )
  if (!choices.length) {
    const label = f.query || f.cuisine || 'dish'
    const conflict = [...menu.values()].filter((d) => f.query && d.name.toLowerCase().includes(f.query))
    const allergy = [...u.profile.allergens, ...f.exclude_allergens].find(
      (a) => conflict.length && conflict.every((d) => d.allergens.includes(a)),
    )
    const why = allergy
      ? 'The matching dishes list ' + allergy.replace('_', ' ') + ', which you avoid.'
      : 'I couldn’t find a match for “' +
        label +
        '” in ' +
        u.profile.city +
        ' within your preferences and remaining ₹' +
        Math.max(0, remaining) +
        ' budget.'
    const minTotal = conflict.length ? Math.min(...conflict.map((d) => d.price)) * quantity : 0
    const note =
      minTotal > remaining && quantity > 1
        ? ' Even at the lowest price in the catalogue, ' +
          quantity +
          ' portions cost ₹' +
          minTotal +
          '.' +
          (Math.max(...conflict.map((d) => d.price)) * quantity > 2000
            ? ' Any total above ₹2,000 would need a second confirmation.'
            : '')
        : ''
    return refuse(why + note + ' Would you like to try another dish?')
  }
  if (/\b(show|list|options|suggest|browse|menu|find|recommend)\b/.test(s) && !s.includes('order')) {
    const options = choices
      .filter((x, i) => choices.findIndex((y) => y.name === x.name) === i)
      .slice(0, 4)
    Object.assign(ctx, {
      limit,
      exclude: f.exclude_allergens,
      diet: f.diet,
      eta: f.max_eta_minutes,
      optionCount: quantity,
    })
    ctx.options = options.map((x) => x.id)
    return reply('suggestions', 'Here are my picks. Which one would you like?', { options })
  }
  const pick = choices[0]
  await call('add_to_cart', {
    dish_id: pick.id,
    quantity,
    ...(change ? { replace_dish_id: target.id } : {}),
  })
  Object.assign(ctx, { limit, exclude: f.exclude_allergens, diet: f.diet, eta: f.max_eta_minutes })
  return review()
}
export async function respond(user, message, trace) {
  const backup = structuredClone(user)
  const s = message
    .trim()
    .toLowerCase()
    .replace(/\b(mujhe|mere liye|please get me)\b/g, '')
    .trim()
    .replace(/[.?!,]+$/, '')
    .replace(/\s+/g, ' ')
  try {
    return await withTools(user, trace, (call) => turn(user, s, call))
  } catch (e) {
    if (!(e instanceof Fault)) throw e
    Object.assign(user, backup)
    delete user.chat.pending
    delete user.preview
    return refuse(e.message)
  }
}
