// Public, dated listings support an explicitly simulated checkout. They
// are separate from the supplied catalogue and have no provider order IDs.
import snapshots from '../data/external-restaurants.json' with { type: 'json' }

const areaCentres = {
  'Chennai/Adyar': [13.006, 80.257],
  'Bengaluru/Koramangala': [12.935, 77.614],
  'Delhi/Connaught Place': [28.632, 77.22],
  'Mumbai/Bandra West': [19.059, 72.835],
  'Pune/Viman Nagar': [18.567, 73.915],
  'Hyderabad/Madhapur': [17.448, 78.391],
}
export const externalPlaces = snapshots.map((p, i) => ({
  ...p,
  restaurant_id: 'R' + (901 + i),
  dishes: p.dishes.map((d, j) => ({ ...d, dish_id: 'D' + (9000 + i * 40 + j) })),
}))
export const externalShops = externalPlaces.flatMap((p) => {
  const coordinates = areaCentres[p.city + '/' + p.area]
  if (!coordinates || !p.dishes.length) return []
  return [
    {
      id: p.restaurant_id,
      name: p.name,
      city: p.city,
      cuisine: p.cuisine.split(',')[0],
      rating: p.rating || 0,
      lat: coordinates[0],
      lng: coordinates[1],
      is_open: true,
      price_band: 2,
      open_hours: 'Simulation only',
      external_demo: true,
      source: p.source,
      source_checked_at: p.asOf,
    },
  ]
})
export const externalDishes = externalPlaces
  .filter((p) => externalShops.some((r) => r.id === p.restaurant_id))
  .flatMap((p) =>
    p.dishes.map((d) => ({
      id: d.dish_id,
      restaurant_id: p.restaurant_id,
      name: d.name,
      price: d.price,
      veg_type: d.veg ? 'veg' : 'nonveg',
      jain_friendly: false,
      allergens: [],
      allergens_verified: false,
      rating: 0,
      spice_level: 0,
      prep_minutes: 20,
      external_demo: true,
    })),
  )
