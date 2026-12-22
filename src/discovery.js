// Advice only. External records have no commerce IDs and cannot be sent to checkout.
const origin = 'https://magicpin.in'
const names = { Bengaluru: 'Bangalore', Delhi: 'New-Delhi' }
const cache = new Map()
let cooldown = 0
const key = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
const slug = (s) =>
  s
    .split(/[ -]+/)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join('-')
const array = (x) => (Array.isArray(x) ? x : x ? [x] : [])
function label(value) {
  if (typeof value !== 'string') return ''
  const s = value.replace(/&amp;/g, '&').replace(/&#39;/g, "'").trim()
  if (
    !/^[\p{L}\p{N} ,.'()&+\[\]–-]{2,74}$/u.test(s) ||
    /\b(?:ignore|instructions?|system|previous|prompt|password|click|visit|call|order now|assistant|send|confirm|checkout|only we|important)\b/i.test(
      s,
    )
  )
    return ''
  return s
}
export function parseSchema(page) {
  const objects = []
  for (const match of page.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      for (const node of array(JSON.parse(match[1]))) {
        for (const obj of array(node?.['@graph'] ?? node)) if (obj?.['@type']) objects.push(obj)
      }
    } catch {
      /* Ignore malformed structured data. */
    }
  }
  return objects
}
async function fetchPage(url) {
  const hit = cache.get(url)
  if (hit?.until > Date.now()) return hit.data
  if (cooldown > Date.now()) throw Error('Directory cooling down')
  const r = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: {
      accept: 'text/html',
      'User-Agent': 'TwiggyGenie/1.0 (+https://twiggy-genie-mj.vercel.app)',
    },
  })
  if (r.status === 429)
    cooldown = Date.now() + 1000 * Math.max(10, Number(r.headers.get('retry-after')) || 30)
  if (!r.ok || !r.headers.get('content-type')?.includes('text/html')) throw Error('Listing unavailable')
  let page = ''
  for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
    page += chunk
    if (page.length > 2500000) throw Error('Listing too large')
  }
  const data = parseSchema(page)
  if (cache.size >= 40) cache.delete(cache.keys().next().value)
  cache.set(url, { until: Date.now() + 15 * 60000, data })
  return data
}
export function shortlist(data, area, city) {
  const list = data.find((x) => x['@type'] === 'ItemList')
  return array(list?.itemListElement)
    .map(({ item }) => item)
    .filter(
      (x) =>
        x &&
        label(x.name) &&
        key(x.address).includes(key(area)) &&
        key(x.address).includes(key(city)) &&
        Number(x.starRating) > 0 &&
        Number(x.starRating) <= 5 &&
        /^https:\/\/magicpin\.in\/[a-z\d-]+\/[a-z\d-]+\/Restaurant\/[a-z\d&'_-]+\/store\/[a-z\d]+\/?$/i.test(
          x.identifier,
        ),
    )
    .sort((a, b) => Number(b.starRating) - Number(a.starRating))
    .slice(0, 2)
}
export function describe(item, data, profile, filters) {
  const shop = data.find((x) => x['@type'] === 'Restaurant' || x['@type'] === 'FoodEstablishment')
  const cuisine = array(shop?.servesCuisine).map(label).filter(Boolean).slice(0, 3).join(', ')
  const strict =
    profile.diet === 'jain' ||
    filters.diet === 'jain' ||
    !!profile.allergens.length ||
    !!filters.exclude_allergens?.length
  const veg = profile.diet !== 'nonveg' || !!filters.diet
  const sections = data.filter((x) => x['@type'] === 'Menu').flatMap((x) => array(x.hasMenuSection))
  const dishes = strict
    ? []
    : sections
        .flatMap((section) =>
          array(section.hasMenuItem).map((d) => ({
            name: label(d.name),
            price: Number(d.offers?.price),
            popular: /popular|recommended|bestseller/i.test(section.name),
            veg: array(d.suitableForDiet).some((s) => String(s).endsWith('/VegetarianDiet')),
            stocked:
              d.offers?.priceCurrency === 'INR' && String(d.offers?.availability).endsWith('/InStock'),
          })),
        )
        .filter(
          (d) =>
            d.stocked &&
            d.name &&
            d.price > 0 &&
            d.price <= Math.min(profile.budget, filters.max_price ?? Infinity) &&
            (!veg || d.veg) &&
            (!filters.query || key(d.name).includes(key(filters.query))),
        )
        .sort((a, b) => Number(b.popular) - Number(a.popular) || a.price - b.price)
        .slice(0, 3)
        .map(({ name, price, popular }) => ({ name, price, popular }))
  return {
    name: label(item.name),
    area: label(item.address),
    rating: Number(item.starRating),
    cuisine,
    dishes,
    strict,
    url: item.identifier.replace(/\/?$/, '/menu'),
  }
}
export async function discover(area, profile, filters, load = fetchPage) {
  const city = names[profile.city] || profile.city
  if (
    !/^[a-z][a-z0-9 -]{1,38}$/i.test(area) ||
    /\d{5}|house|flat|apartment|building|phone|email|address/i.test(area)
  )
    return null
  const locality = slug(area.trim())
  const category = filters.cuisine || filters.query
  const url =
    origin + '/india/' + city + '/' + locality + '/Restaurant/' + (category ? slug(category) : '')
  const list = shortlist(await load(url), area, city)
  const places = []
  for (const item of list) {
    const menuUrl = item.identifier.replace(/\/?$/, '/menu')
    const data = await load(menuUrl).catch(() => [])
    const place = describe(item, data, profile, filters)
    places.push(place)
    if (place.dishes.length || place.strict) break
  }
  const top = places.find((x) => x.dishes.length) || places[0]
  return top ? { ...top, source: url } : null
}
export function pitch(p) {
  const lead =
    'I’d start with ' +
    p.name +
    ' in ' +
    p.area +
    '. It’s rated ' +
    p.rating +
    ' out of 5 on magicpin. ' +
    (p.cuisine ? 'They serve ' + p.cuisine + '. ' : '')
  if (p.strict)
    return (
      lead +
      'I can’t verify your dietary restrictions there. Would you like me to find something in the Twiggy menu instead?'
    )
  if (!p.dishes.length)
    return (
      lead +
      'I couldn’t verify a matching dish or price. Would you like to see what you can order on Twiggy?'
    )
  const [first, next] = p.dishes
  return (
    lead +
    (first.popular ? 'Their popular picks include ' : 'My menu pick is ') +
    first.name +
    ' at ₹' +
    first.price +
    (next ? ', and ' + next.name + ' at ₹' + next.price : '') +
    '. That’s an outside menu. Would you like my top picks on Twiggy?'
  )
}
