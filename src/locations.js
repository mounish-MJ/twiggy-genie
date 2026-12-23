const aliases = {
  bangalore: 'Bengaluru',
  bengaluru: 'Bengaluru',
  chennai: 'Chennai',
  madras: 'Chennai',
  mumbai: 'Mumbai',
  bombay: 'Mumbai',
  delhi: 'Delhi',
  'new delhi': 'Delhi',
  hyderabad: 'Hyderabad',
  pune: 'Pune',
  coimbatore: 'Coimbatore',
  madurai: 'Madurai',
  trichy: 'Tiruchirappalli',
  tiruchirappalli: 'Tiruchirappalli',
  salem: 'Salem',
  kochi: 'Kochi',
  ernakulam: 'Kochi',
  kolkata: 'Kolkata',
  calcutta: 'Kolkata',
  jaipur: 'Jaipur',
  lucknow: 'Lucknow',
  ahmedabad: 'Ahmedabad',
  gurgaon: 'Gurugram',
  gurugram: 'Gurugram',
  noida: 'Noida',
  mysore: 'Mysuru',
  mysuru: 'Mysuru',
  pondicherry: 'Puducherry',
  puducherry: 'Puducherry',
  vellore: 'Vellore',
  tiruppur: 'Tiruppur',
  vizag: 'Visakhapatnam',
  visakhapatnam: 'Visakhapatnam',
  chandigarh: 'Chandigarh',
  indore: 'Indore',
}
const neighbourhoods = {
  koramangala: 'Bengaluru',
  indiranagar: 'Bengaluru',
  whitefield: 'Bengaluru',
  'hsr layout': 'Bengaluru',
  'electronic city': 'Bengaluru',
  jayanagar: 'Bengaluru',
  adyar: 'Chennai',
  't nagar': 'Chennai',
  'anna nagar': 'Chennai',
  velachery: 'Chennai',
  tambaram: 'Chennai',
  mylapore: 'Chennai',
  guindy: 'Chennai',
  'bandra west': 'Mumbai',
  bandra: 'Mumbai',
  andheri: 'Mumbai',
  'connaught place': 'Delhi',
  'karol bagh': 'Delhi',
  madhapur: 'Hyderabad',
  'hitech city': 'Hyderabad',
  gachibowli: 'Hyderabad',
  'viman nagar': 'Pune',
  hinjewadi: 'Pune',
  kothrud: 'Pune',
}
const clean = (s) =>
  String(s || '')
    .trim()
    .replace(/\s+/g, ' ')
export function canonicalCity(value) {
  const name = clean(value)
  return aliases[name.toLowerCase()] || name
}
export function locationLabel(value) {
  const name = clean(value)
  return /^[\p{L}\p{N}][\p{L}\p{N} .'-]{1,59}$/u.test(name) &&
    !/\b(?:house|flat|apartment|building|password|email|address)\b|\d{5}/i.test(name)
    ? name
    : ''
}
export function nearbyRequest(s) {
  return /\b(?:near me|around me|close by|nearby|my (?:area|locality|location|neighbou?rhood)|current location|around here|close to me)\b|என் அருகில்|பக்கத்தில்|en area|pakkathula/i.test(
    s,
  )
}
export function restaurantRequest(s) {
  return /\b(?:restaurants?|hotels?|dhabas?|cafes?|eateries|dining spots?|food spots?|food outlets?|places? to eat|where (?:should|can) (?:i|we) (?:eat|go|have)|best places? to eat|where to eat|near me|dine out)\b|உணவக|ஹோட்டல்|ரெஸ்டாரண்ட்|ரெஸ்டாரன்ட்/i.test(
    s,
  )
}
export function searchLocation(message, defaultCity, device, followup = false) {
  const s = clean(message)
    .toLowerCase()
    .replace(/[?!.,]+$/, '')
  const cityKey = Object.keys(aliases)
    .sort((a, b) => b.length - a.length)
    .find((x) => new RegExp('\\b' + x + '\\b', 'i').test(s))
  const city = cityKey ? aliases[cityKey] : null
  const knownArea = Object.keys(neighbourhoods)
    .sort((a, b) => b.length - a.length)
    .find((x) => new RegExp('\\b' + x + '\\b', 'i').test(s))
  let area = knownArea
  if (!area) {
    const match = s.match(
      /\b(?:in|around|near|at|from) (.+?)(?:,| for | serving | with | under | please|$)/,
    )
    area = match?.[1] || (followup ? s.replace(/^(?:it.s |i.m in |my area is )/, '') : '')
    if (cityKey) area = area.replace(new RegExp('(?:[, ]+)?\\b' + cityKey + '\\b', 'g'), '').trim()
  }
  if (nearbyRequest(s) && !city && !knownArea) {
    if (device?.city && device.area)
      return { city: canonicalCity(device.city), area: device.area, lat: device.lat, lng: device.lng }
    return null
  }
  if (
    !locationLabel(area) ||
    /^(?:here|me|my area|my locality|my neighbou?rhood|the area|my location|my place|my city|yes|nearby)$/.test(
      area,
    )
  )
    area = ''
  if (!area && !city) return null
  return {
    city: city || neighbourhoods[area] || canonicalCity(defaultCity),
    area,
    ...(area && !city && !neighbourhoods[area] ? { inferCity: true } : {}),
  }
}
