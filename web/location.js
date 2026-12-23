export async function deviceLocation() {
  if (!navigator.geolocation) return
  const position = await new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), 8500)
    const complete = (value) => {
      clearTimeout(timeout)
      resolve(value)
    }
    navigator.geolocation.getCurrentPosition(complete, () => complete(null), {
      timeout: 7000,
      maximumAge: 120000,
      enableHighAccuracy: false,
    })
  })
  if (!position) return
  const { latitude, longitude } = position.coords
  const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client')
  url.search = new URLSearchParams({ latitude, longitude, localityLanguage: 'en' }).toString()
  const response = await fetch(url, { signal: AbortSignal.timeout(4500) })
  if (!response.ok) return
  const data = await response.json()
  if (data.countryCode !== 'IN') return
  const city = data.city || data.locality
  const area = data.locality || city
  if (!city || !area) return
  return {
    city,
    area,
    lat: Math.round(latitude * 1000) / 1000,
    lng: Math.round(longitude * 1000) / 1000,
  }
}
