import { externalPlaces as snapshots } from './external-catalogue.js'
import { discover } from './discovery.js'
import { canonicalCity } from './locations.js'

const key = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
const cache = new Map()
let mapCooldown = 0
const strict = (profile, filters) =>
  profile.diet === 'jain' ||
  filters.diet === 'jain' ||
  profile.allergens.length > 0 ||
  !!filters.exclude_allergens?.length
function safeDishes(dishes, profile, filters) {
  if (strict(profile, filters)) return []
  return dishes
    .filter(
      (d) =>
        d.price <= Math.min(profile.budget, filters.max_price ?? Infinity) &&
        ((profile.diet === 'nonveg' && !filters.diet) || d.veg) &&
        (!filters.query || key(d.name).includes(key(filters.query))),
    )
    .map(({ name, price, popular, dish_id }) => ({ name, price, popular: !!popular, dish_id }))
}
export function savedPlaces(location, profile, filters) {
  return snapshots
    .filter(
      (p) =>
        key(p.city) === key(canonicalCity(location.city)) &&
        (!location.area || key(p.area) === key(location.area)) &&
        (!filters.cuisine || key(p.cuisine).includes(key(filters.cuisine))) &&
        (!filters.query || p.dishes.some((d) => key(d.name).includes(key(filters.query)))),
    )
    .map((p) => ({
      ...p,
      strict: strict(profile, filters),
      dishes: safeDishes(p.dishes, profile, filters),
    }))
    .sort(
      (a, b) =>
        Number(!!b.dishes.length) - Number(!!a.dishes.length) || (b.rating || 0) - (a.rating || 0),
    )
    .slice(0, 4)
}
// Match known restaurant names before attempting geographic interpretation.
const speechName = (value) =>
  ' ' +
  String(value || '')
    .toLowerCase()
    .replace(/\b(?:sree|shree|sri|shri)\b/g, 'sri')
    .replace(/\b(?:cafe|kafe|caffee|café)\b/g, 'cafe')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() +
  ' '
export function findNamedPlace(message, profile, candidates = [], filters = {}) {
  const spoken = speechName(message)
  const local = snapshots.filter((p) => p.city === profile.city)
  const places = [...candidates, ...local, ...snapshots].filter(Boolean)
  const found =
    places.find((p) => spoken.includes(speechName(p.name))) ||
    places.find((p) => {
      const tokens = speechName(p.name)
        .trim()
        .split(' ')
        .filter((t) => !['the', 'sri', 'cafe', 'restaurant', 'and', 'food'].includes(t))
      return (
        tokens.length >= 1 &&
        tokens.every((t) => spoken.includes(' ' + t + ' ')) &&
        /\b(?:restaurant|cafe|kafe|menu|dishes|food|krishna|amudham)\b/.test(spoken)
      )
    })
  if (!found) return null
  const saved = snapshots.find(
    (p) =>
      p.restaurant_id === found.restaurant_id ||
      (p.name === found.name && p.city === (found.city || profile.city)),
  )
  if (saved)
    return {
      ...saved,
      strict: strict(profile, filters),
      dishes: safeDishes(saved.dishes, profile, filters),
    }
  return found
}
export function refreshNamedPlace(place, profile, filters = {}) {
  const saved = snapshots.find(
    (p) =>
      p.restaurant_id === place?.restaurant_id ||
      (p.name === place?.name && p.city === (place?.city || profile.city)),
  )
  return saved
    ? { ...saved, strict: strict(profile, filters), dishes: safeDishes(saved.dishes, profile, filters) }
    : place
      ? {
          ...place,
          strict: strict(profile, filters),
          dishes: strict(profile, filters)
            ? []
            : (place.dishes || []).filter(
                (d) => d.price <= Math.min(profile.budget, filters.max_price ?? Infinity),
              ),
        }
      : place
}
async function json(url, timeout = 7000) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    headers: { 'User-Agent': 'TwiggyGenie/1.0 (+https://twiggy-genie-mj.vercel.app)' },
  })
  if (!response.ok) throw Error('Directory unavailable')
  return response.json()
}
export async function resolveExploreLocation(location) {
  if (!location.inferCity) return location
  // A search with a destination is independent of the device's current city.
  const data = await json(
    'https://photon.komoot.io/api/?limit=6&q=' + encodeURIComponent(location.area + ', India'),
    5000,
  ).catch(() => null)
  const query = key(location.area)
  const matches =
    data?.features?.filter((f) => {
      const p = f.properties
      return (
        p.countrycode === 'IN' &&
        ['city', 'town', 'village', 'district', 'locality', 'suburb', 'hamlet'].includes(p.type) &&
        key(p.name) === query
      )
    }) || []
  const match =
    matches.find((f) => key(canonicalCity(f.properties.city || '')) === key(location.city)) || matches[0]
  if (!match) return location
  const p = match.properties
  const [lng, lat] = match.geometry.coordinates
  const isCity = ['city', 'town', 'village'].includes(p.type)
  return {
    city: canonicalCity(isCity ? p.name : p.city || p.county || location.city),
    area: isCity ? '' : location.area,
    lat,
    lng,
  }
}
async function coordinates(loc) {
  if (Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) return [loc.lat, loc.lng]
  const q = [loc.area, loc.city, 'India'].filter(Boolean).join(', ')
  const data = await json('https://photon.komoot.io/api/?limit=5&q=' + encodeURIComponent(q))
  const query = key(loc.area || loc.city)
  const feature = data.features?.find(
    (f) =>
      f.properties?.countrycode === 'IN' &&
      ['name', 'city', 'district', 'locality', 'county'].some((k) => key(f.properties[k]) === query),
  )
  if (!feature) return null
  const [lng, lat] = feature.geometry.coordinates
  return [lat, lng]
}
async function mapPlaces(loc, profile, filters) {
  if (mapCooldown > Date.now()) return []
  const coords = await coordinates(loc)
  if (!coords) return []
  const [lat, lng] = coords
  const query =
    '[out:json][timeout:8];nwr["amenity"="restaurant"]["name"](around:1800,' +
    lat.toFixed(5) +
    ',' +
    lng.toFixed(5) +
    ');out center 30;'
  const result = await json(
    (process.env.OVERPASS_URL || 'https://overpass.private.coffee/api/interpreter') +
      '?data=' +
      encodeURIComponent(query),
    11000,
  ).catch(() => {
    mapCooldown = Date.now() + 60000
    return { elements: [] }
  })
  const valid = (s) =>
    typeof s === 'string' &&
    s.length <= 95 &&
    /^[\p{L}\p{N} ,.'()&+-]+$/u.test(s) &&
    !/\b(ignore|instructions?|system|prompt|assistant|password|confirm|checkout)\b/i.test(s)
  return (result.elements || [])
    .flatMap((el) => {
      const tags = el.tags || {}
      const a = el.lat ?? el.center?.lat,
        b = el.lon ?? el.center?.lon
      if (!valid(tags.name) || !Number.isFinite(a) || !Number.isFinite(b)) return []
      const cuisine = String(tags.cuisine || '')
        .replaceAll('_', ' ')
        .replaceAll(';', ', ')
      if (filters.cuisine && !key(cuisine).includes(key(filters.cuisine))) return []
      if (filters.query && !key(tags.name + ' ' + cuisine).includes(key(filters.query))) return []
      if (!['node', 'way', 'relation'].includes(el.type) || !Number.isSafeInteger(el.id)) return []
      return [
        {
          name: tags.name,
          area: loc.area || loc.city,
          city: loc.city,
          cuisine: valid(cuisine) ? cuisine : '',
          rating: null,
          distance:
            Math.round(1000 * 111 * Math.hypot(a - lat, (b - lng) * Math.cos((lat * Math.PI) / 180))) /
            1000,
          url: 'https://www.openstreetmap.org/' + el.type + '/' + el.id,
          source: 'OpenStreetMap',
          dishes: [],
          strict: strict(profile, filters),
        },
      ]
    })
    .sort((a, b) => a.distance - b.distance)
    .filter((p, i, all) => all.findIndex((a) => a.name === p.name) === i)
    .slice(0, 5)
}
export async function explore(location, profile, filters) {
  const cacheKey = JSON.stringify([
    location.city,
    location.area,
    location.lat?.toFixed(2),
    location.lng?.toFixed(2),
    profile.diet,
    profile.allergens,
    profile.budget,
    filters,
  ])
  const saved = savedPlaces(location, profile, filters)
  // Indexed public listings provide immediate results for supported areas.
  if (saved.length) return saved
  const hit = cache.get(cacheKey)
  if (hit?.until > Date.now()) return hit.places
  const live = await discover(
    location.area || location.city,
    { ...profile, city: location.city },
    filters,
  ).catch(() => null)
  const places = live
    ? [{ ...live, city: location.city, source: 'magicpin', listing: live.source }]
    : await mapPlaces(location, profile, filters).catch(() => [])
  if (cache.size >= 100) cache.delete(cache.keys().next().value)
  cache.set(cacheKey, { until: Date.now() + (places.length ? 900000 : 60000), places })
  return places
}
