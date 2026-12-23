import { z } from 'zod'
import raw from '../data/restaurants.json' with { type: 'json' }
import dishes from '../data/dishes.json' with { type: 'json' }
import { externalShops, externalDishes } from './external-catalogue.js'
import { check, random } from './store.js'

// Allowlist only fields used for commerce. Free-form descriptions never enter a tool response.
export const restaurants = raw.map(
  ({ id, name, cuisine, city, rating, lat, lng, is_open, price_band, open_hours }) => ({
    id,
    name,
    cuisine,
    city,
    rating,
    lat,
    lng,
    is_open,
    price_band,
    open_hours,
  }),
)
export const menu = new Map(dishes.map((d) => [d.id, d]))
const shops = new Map([...restaurants, ...externalShops].map((r) => [r.id, r]))
// Optional demo specials. Keep the supplied 3,000 records intact. One open
// chicken kitchen in each city has this pairing. IDs and prices are stable.
const specials = ['R037', 'R008', 'R021', 'R010', 'R005', 'R120'].flatMap((restaurant_id, i) => {
  const base = { restaurant_id, jain_friendly: false, rating: 0 }
  return [
    {
      ...base,
      id: 'D' + (8000 + i * 2),
      name: 'Crispy Fried Chicken',
      veg_type: 'nonveg',
      allergens: ['gluten', 'egg'],
      price: 249,
      prep_minutes: 15,
      spice_level: 3,
    },
    {
      ...base,
      id: 'D' + (8001 + i * 2),
      name: 'Garlic Yogurt Dip',
      veg_type: 'veg',
      allergens: ['dairy'],
      price: 35,
      prep_minutes: 2,
      spice_level: 1,
    },
  ]
})
export const catalogue = new Map([
  ...menu,
  ...specials.map((d) => [d.id, d]),
  ...externalDishes.map((d) => [d.id, d]),
])
const byShop = Map.groupBy([...catalogue.values()], (d) => d.restaurant_id)
const centres = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
}
export const allergies = ['peanut', 'tree_nut', 'dairy', 'egg', 'soy', 'gluten', 'shellfish', 'fish']
const aliases = {
  milk: 'dairy',
  lactose: 'dairy',
  wheat: 'gluten',
  soya: 'soy',
  groundnut: 'peanut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  pistachio: 'tree_nut',
  walnut: 'tree_nut',
  treenut: 'tree_nut',
  prawn: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
}
export function normalize(list) {
  return [
    ...new Set(
      list.flatMap((a) => {
        const key = a.trim().toLowerCase().replace(/[ -]+/g, '_').replace(/s$/, '')
        return key === 'nut'
          ? ['tree_nut', 'peanut']
          : key === 'seafood'
            ? ['shellfish', 'fish']
            : [aliases[key] || key]
      }),
    ),
  ]
}
const diet = z.enum(['veg', 'nonveg', 'eggetarian', 'jain'])
const money = z.number().int().min(1).max(100000)
const allergens = z.array(z.string().trim().min(1).max(40)).max(30)
export const profile = z
  .object({
    city: z
      .string()
      .trim()
      .transform(
        (s) =>
          Object.keys(centres).find((c) => c.toLowerCase() === s.toLowerCase()) ||
          { bangalore: 'Bengaluru', 'new delhi': 'Delhi' }[s.toLowerCase()],
      )
      .pipe(z.enum(Object.keys(centres)))
      .default('Bengaluru'),
    diet: diet.default('veg'),
    allergens: allergens.default([]).transform(normalize),
    budget: money.default(500),
    address: z.string().trim().max(180).default(''),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine((p) => (p.lat == null) === (p.lng == null), 'Supply both latitude and longitude')
export function allowed(d, p) {
  return (
    !(d.external_demo && (p.allergens.length || p.diet === 'jain')) &&
    (p.diet === 'nonveg' ||
      (p.diet === 'jain'
        ? d.jain_friendly && d.veg_type === 'veg'
        : d.veg_type === 'veg' || (p.diet === 'eggetarian' && d.veg_type === 'egg'))) &&
    !p.allergens.some(
      (a) => !allergies.includes(a) || d.allergens.includes(a) || (a === 'fish' && /fish/i.test(d.name)),
    )
  )
}
function delivery(r, p) {
  const [lat, lng] = p.lat == null ? centres[p.city] : [p.lat, p.lng]
  const rad = Math.PI / 180
  const h =
    Math.sin(((lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(r.lat * rad) * Math.sin(((lng - r.lng) * rad) / 2) ** 2
  const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
  return { distance_km: +km.toFixed(2), travel_minutes: Math.ceil((km * 60) / 25) }
}
const text = z.string(),
  price = z.number(),
  flag = z.boolean(),
  int = z.number().int(),
  stars = price.min(0).max(5)
const rid = text.regex(/^R\d{3}$/),
  did = text.regex(/^D\d{4}$/),
  qty = int.min(1).max(50),
  uuid = text.min(1).max(100)
const dish = z.object({
  id: did,
  restaurant_id: rid,
  name: text,
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: flag,
  allergens,
  price,
  prep_minutes: int,
  spice_level: int,
  rating: stars,
  eta_minutes: int,
  external_demo: flag.optional(),
  allergens_verified: flag.optional(),
})
const shop = z.object({
  id: rid,
  name: text,
  city: text,
  cuisine: text,
  rating: stars,
  is_open: flag,
  lat: price,
  lng: price,
  price_band: int,
  open_hours: text,
  travel_minutes: int,
  distance_km: price,
  external_demo: flag.optional(),
  source: text.optional(),
  source_checked_at: text.optional(),
})
const listing = shop.extend({ dishes: z.array(dish) })
const line = dish.extend({ quantity: qty })
const cartSchema = z.object({
  items: z.array(line),
  restaurant: text.nullable(),
  total: int,
  eta_minutes: int,
  budget: int,
  city: text,
  address: text,
  external_demo: flag.optional(),
  source: text.optional(),
  source_checked_at: text.optional(),
})
const orderSchema = cartSchema.extend({
  order_id: text,
  placed_at: int,
  status: z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
})
const filters = {
  query: text.max(100).optional().describe('Dish or restaurant name'),
  cuisine: text.max(50).optional(),
  veg: flag.optional(),
  diet: diet.optional(),
  exclude_allergens: allergens.optional(),
  min_price: price.optional(),
  max_price: price.optional(),
  min_rating: stars.optional().describe('Minimum restaurant rating'),
  min_dish_rating: stars.optional(),
  max_eta_minutes: int.optional(),
  min_spice: stars.optional(),
  max_spice: stars.optional(),
}
const contains = (a, b) => a.toLowerCase().includes(b.toLowerCase())
function listingFor(r, p, f, fullMenu = false) {
  const extra = {
    diet: f.veg && f.diet !== 'jain' ? 'veg' : f.diet || p.diet,
    allergens: normalize(f.exclude_allergens || []),
  }
  const trip = delivery(r, p)
  const items = byShop
    .get(r.id)
    .map((d) => ({ ...d, eta_minutes: d.prep_minutes + trip.travel_minutes }))
    .filter(
      (d) =>
        (fullMenu || r.external_demo || menu.has(d.id) || (f.query && contains(d.name, f.query))) &&
        (!d.external_demo ||
          (f.min_spice === undefined && f.max_spice === undefined && f.max_eta_minutes === undefined)) &&
        allowed(d, p) &&
        allowed(d, extra) &&
        d.price <= Math.min(f.max_price ?? Infinity, p.budget) &&
        d.price >= (f.min_price ?? 0) &&
        d.rating >= (f.min_dish_rating ?? 0) &&
        d.spice_level >= (f.min_spice ?? 0) &&
        d.spice_level <= (f.max_spice ?? 5) &&
        d.eta_minutes <= (f.max_eta_minutes ?? Infinity) &&
        (!f.query || [r.name, d.name, r.cuisine].some((n) => contains(n, f.query))),
    )
  return {
    ...r,
    ...trip,
    dishes: items.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes),
  }
}
function search({ profile: p }, f) {
  const results = (f.restaurant_id ? [...restaurants, ...externalShops] : restaurants)
    .filter(
      (r) =>
        r.city === p.city &&
        (r.is_open || f.include_closed) &&
        r.rating >= (f.min_rating ?? 0) &&
        contains(r.cuisine, f.cuisine || '') &&
        (!f.restaurant_id || f.restaurant_id === r.id),
    )
    .map((r) => listingFor(r, p, f))
    .filter((r) => r.dishes.length)
    .sort((a, b) => b.rating - a.rating)
  return {
    restaurants: results.map((r) => ({
      ...r,
      dishes: r.dishes.slice(0, f.per_restaurant ?? 3),
      eta_minutes: Math.min(...r.dishes.map((d) => d.eta_minutes)),
      min_price: Math.min(...r.dishes.map((d) => d.price)),
    })),
    city: p.city,
  }
}
export function cart(u, lines = u.cart) {
  const p = u.profile
  let r,
    total = 0,
    eta_minutes = 0
  const items = lines.map(({ dish_id, quantity }) => {
    const d = catalogue.get(dish_id)
    check(d, 'Dish not found')
    check(!r || r.id === d.restaurant_id, 'Choose items from one restaurant or clear the cart first.')
    r = shops.get(d.restaurant_id)
    check(r.city === p.city, 'Restaurant is outside your city.')
    check(r.is_open, 'Restaurant is closed.')
    check(allowed(d, p), 'This dish conflicts with your diet or allergens.')
    const eta = d.prep_minutes + delivery(r, p).travel_minutes
    eta_minutes = Math.max(eta_minutes, eta)
    total += quantity * d.price
    return { ...d, quantity, eta_minutes: eta }
  })
  check(
    total <= p.budget,
    '₹' + total + ' exceeds your ₹' + p.budget + ' budget. Reduce the quantity or edit your budget.',
  )
  return {
    items,
    restaurant: r?.name ?? null,
    total,
    eta_minutes,
    budget: p.budget,
    city: p.city,
    address: p.address,
    ...(r?.external_demo
      ? { external_demo: true, source: r.source, source_checked_at: r.source_checked_at }
      : {}),
  }
}
function edit(u, { dish_id, quantity = 1, operation = 'add', restaurant_id, replace_dish_id }) {
  let next = structuredClone(u.cart)
  if (operation === 'clear') next = []
  else {
    check(dish_id && catalogue.has(dish_id), 'Provide a valid dish_id.')
    check(
      !restaurant_id || restaurant_id === catalogue.get(dish_id).restaurant_id,
      'Dish does not belong to this restaurant.',
    )
    if (replace_dish_id) {
      check(
        next.some((i) => i.dish_id === replace_dish_id),
        'Item to replace not found.',
      )
      next = next.filter((i) => i.dish_id !== replace_dish_id)
    }
    const item = next.find((i) => i.dish_id === dish_id)
    if (operation === 'remove') {
      check(item, 'Item not in cart.')
      next = next.filter((i) => i !== item)
    } else if (item) {
      item.quantity = operation === 'set' ? quantity : item.quantity + quantity
      check(item.quantity <= 50, 'Maximum 50 per dish.')
    } else next.push({ dish_id, quantity })
  }
  const result = cart(u, next)
  if (u.share && result.items[0]?.restaurant_id !== u.share.restaurant_id) delete u.share
  u.cart = next
  delete u.preview
  if (!next.length) u.chat = {}
  delete u.chat.pending
  delete u.chat.extra
  return result
}
function preview(u) {
  const summary = cart(u)
  check(summary.items.length, 'Your cart is empty.')
  u.preview = {
    confirmation_id: random(),
    expires_at: Date.now() + 300000,
    requires_second_confirmation: summary.total > 2000,
    summary,
  }
  const { confirmation_id, expires_at, requires_second_confirmation } = u.preview
  return { ...summary, confirmation_id, expires_at, requires_second_confirmation }
}
const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
export function status(order, now = Date.now()) {
  if (order.status === 'CANCELLED') return order
  const step = Math.max(0, Math.min(4, Math.floor((now - order.placed_at) / 15000)))
  return { ...order, status: stages[step] }
}
function place(u, { confirmation_id }) {
  const p = u.preview
  check(
    p && p.confirmation_id === confirmation_id && p.expires_at > Date.now(),
    'Invalid or expired confirmation. Preview the cart again.',
  )
  const summary = cart(u)
  check(
    summary.items.length && JSON.stringify(summary) === JSON.stringify(p.summary),
    'Cart changed. Preview again.',
  )
  if (p.requires_second_confirmation) {
    p.confirmation_id = random()
    p.requires_second_confirmation = false
    return {
      requires_second_confirmation: true,
      confirmation_id: p.confirmation_id,
      total: summary.total,
      message: 'Above ₹2,000. Ask the user again before calling place_order with the new ID.',
    }
  }
  const order = { ...summary, order_id: random().slice(0, 16), placed_at: Date.now(), status: 'PLACED' }
  u.orders.unshift(order)
  edit(u, { operation: 'clear' })
  return { order, requires_second_confirmation: false }
}
function track(u, { order_id }, cancel = false) {
  const o = order_id ? u.orders.find((o) => o.order_id === order_id) : u.orders[0]
  check(o, 'Order not found.', 404)
  if (cancel) {
    check(
      ['PLACED', 'ACCEPTED'].includes(status(o).status),
      'Cancellation is only available before preparation.',
    )
    o.status = 'CANCELLED'
  }
  return { order: status(o) }
}
const tool = (description, input, output, run, write = false) => ({
  description,
  input: z.object(input).strict(),
  output: z.object(output),
  run,
  write,
})
export const tools = {
  search_restaurants: tool(
    'Search your city for matching dishes within profile limits. Default 3 dishes per restaurant. ETA in minutes, price in rupees.',
    {
      ...filters,
      restaurant_id: rid.optional(),
      include_closed: flag.optional(),
      per_restaurant: int.min(1).max(25).optional(),
    },
    { city: text, restaurants: z.array(listing.extend({ eta_minutes: int, min_price: int })) },
    search,
  ),
  get_menu: tool(
    'List eligible menu items at one restaurant in your city.',
    { restaurant_id: rid, ...filters },
    { restaurant: shop, dishes: z.array(dish) },
    ({ profile: p }, f) => {
      const r = shops.get(f.restaurant_id)
      check(r?.city === p.city, 'Restaurant not found in your city.')
      const { dishes, ...restaurant } = listingFor(r, p, f, true)
      return {
        restaurant,
        dishes: r.rating >= (f.min_rating ?? 0) && contains(r.cuisine, f.cuisine || '') ? dishes : [],
      }
    },
  ),
  add_to_cart: tool(
    'Add a dish, set quantity, remove, clear, or atomically replace an item using replace_dish_id. One restaurant per cart.',
    {
      dish_id: did.optional(),
      restaurant_id: rid.optional(),
      quantity: qty.optional(),
      operation: z.enum(['add', 'set', 'remove', 'clear']).optional(),
      replace_dish_id: did.optional(),
    },
    cartSchema.shape,
    edit,
    true,
  ),
  view_cart: tool('Read cart and total.', {}, cartSchema.shape, (u) => cart(u)),
  preview_order: tool(
    'Show summary and ask for explicit approval before placement. Expires after five minutes.',
    {},
    { ...cartSchema.shape, confirmation_id: text, expires_at: int, requires_second_confirmation: flag },
    preview,
    true,
  ),
  place_order: tool(
    'Only after explicit user approval. If prompted above ₹2000, obtain a second approval and use the rotated ID.',
    { confirmation_id: uuid },
    {
      order: orderSchema.optional(),
      requires_second_confirmation: flag,
      confirmation_id: text.optional(),
      total: int.optional(),
      message: text.optional(),
    },
    place,
    true,
  ),
  track_order: tool(
    'Track your latest order or supply its ID.',
    { order_id: uuid.optional() },
    { order: orderSchema },
    track,
  ),
  cancel_order: tool(
    'Cancel your order before preparation starts.',
    { order_id: uuid },
    { order: orderSchema },
    (u, f) => track(u, f, true),
    true,
  ),
}
