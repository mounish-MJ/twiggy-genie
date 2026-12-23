import { normalizeSpeech } from './tanglish.js'
import { restaurants, catalogue as menu, normalize } from './commerce.js'
import { explore, resolveExploreLocation, findNamedPlace, refreshNamedPlace } from './explore.js'
import { restaurantRequest, searchLocation, nearbyRequest } from './locations.js'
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
const yes =
  /^(yes( please| go ahead| book it| place it)?|yeah|yep|yup|confirm( order)?|place (it|order|the order)|book (it|the order)|go ahead|haan|ha|han|kar do)$/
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
    /(tree nuts?|peanuts?|nuts?|cashews?|almonds?|milk|dairy|soy|gluten|eggs?|shellfish|fish|lactose|sesame)[ -](?:free|allergy|nahi)/g,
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
  if (/\bfried chicken\b/.test(clean)) f.query = 'fried chicken'
  else if (/\bdip\b/.test(clean) && !general && !/\b(no|without|skip|avoid|don't|do not)\b/.test(clean))
    f.query = 'dip'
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
function webAdvice(p, places = [p], location) {
  const what = p.rating
    ? ' It has a ' +
      p.rating +
      ' rating on ' +
      (p.source?.startsWith('http') ? 'magicpin' : p.source || 'the listing') +
      '.'
    : ''
  const dishes = p.dishes?.length
    ? ' The listed menu includes ' +
      p.dishes
        .slice(0, 2)
        .map((d) => d.name + ' for ₹' + d.price)
        .join(' and ') +
      '.'
    : ''
  return reply(
    'discovery',
    'I found ' +
      places.length +
      ' ' +
      (places.length === 1 ? 'restaurant' : 'restaurants') +
      '. ' +
      p.name +
      ' is one option.' +
      what +
      dishes +
      (p.strict ? ' I can’t verify your diet or allergies there.' : '') +
      ' I’ve opened the results. Which restaurant would you like to explore?',
    { place: p, places, location },
  )
}
async function turn(u, s, call, trace, context = {}) {
  const ctx = u.chat
  const pending = ctx.pending
  delete ctx.pending
  const extra = ctx.extra
  delete ctx.extra
  const review = async () => {
    const { confirmation_id, expires_at, requires_second_confirmation, ...cart } =
      await call('preview_order')
    ctx.pending = confirmation_id
    return reply(
      'preview',
      (cart.external_demo
        ? 'This is a simulated booking using a public menu. No food will be dispatched. '
        : '') +
        summary(cart) +
        '. ' +
        (requires_second_confirmation ? 'This is above ₹2,000 and needs two approvals. ' : '') +
        'Place this order?',
      { cart, expires_at },
    )
  }
  // An offer consumes its own turn. It never creates a checkout confirmation.
  async function afterAdd(cart) {
    const main = cart.items.find((i) => i.name === 'Crispy Fried Chicken')
    if (
      !main ||
      cart.items.length !== 1 ||
      /\b(?:no|without|skip) (?:the |any )?(?:dip|extras?)\b/.test(s)
    )
      return review()
    const remaining = Math.min(ctx.limit ?? Infinity, cart.budget) - cart.total
    if (remaining <= 0) return review()
    const { dishes } = await call('get_menu', {
      restaurant_id: main.restaurant_id,
      query: 'dip',
      max_price: remaining,
      exclude_allergens: ctx.exclude || [],
      diet: ctx.diet,
      max_eta_minutes: ctx.eta,
    })
    const dip = dishes.find((d) => d.name === 'Garlic Yogurt Dip')
    if (!dip) return review()
    ctx.extra = { id: dip.id, expires: Date.now() + 300000 }
    return reply(
      'offer',
      summary(cart) +
        '. Would you like a ' +
        dip.name +
        ' for ₹' +
        dip.price +
        ' extra? That would bring the total to ₹' +
        (cart.total + dip.price) +
        '.',
      { cart, extra: dip },
    )
  }
  // A question about a pending checkout is never approval. Refresh the
  // preview from commerce, even if the customer asked for just the total.
  if (
    pending &&
    /^(?:how much(?: is (?:it|that)| does it cost)?|what.s (?:my |the )?total|how long(?: will it take)?|when will it arrive)$/.test(
      s,
    )
  )
    return review()
  if (extra) {
    const accept =
      /^(?:yes(?:,? (?:please|add (?:it|the dip)))?|yeah|sure|add (?:it|one|the dip)|haan|ok(?:ay)?|go ahead)$/.test(
        s,
      )
    const decline =
      /^(?:no(?:,? (?:thanks|thank you|dip|just (?:the )?chicken))?|skip(?: it| the dip)?|(?:without|remove|skip|don't add) (?:the )?dip|just (?:the )?(?:fried )?chicken|not now|nope)$/.test(
        s,
      )
    if (accept || decline) {
      if (Date.now() >= extra.expires) return ask('That offer expired. Shall we review your cart?')
      if (accept) await call('add_to_cart', { dish_id: extra.id, quantity: 1 })
      return review()
    }
    if (
      /^(?:how much|how expensive|what.s (?:the )?(?:cost|price)|what is (?:it|that|the dip)|what.s in|what does it cost|does it contain|is it|tell me about)/.test(
        s,
      )
    ) {
      if (extra.expires <= Date.now()) return ask('That offer expired. Shall we review your cart?')
      const dip = menu.get(extra.id)
      const cart = await call('view_cart')
      ctx.extra = extra
      return reply(
        'offer',
        'The ' +
          dip.name +
          ' lists dairy and costs ₹' +
          dip.price +
          '. Your cart is still ₹' +
          cart.total +
          '. Would you like to add the dip?',
        { cart, extra: dip, details: true },
      )
    }
  }
  if (
    /^(?:what (?:did we discuss|was i ordering|did i ask for)|remember (?:me|our chat)|where were we|continue|resume|last conversation)(?: last time)?$/.test(
      s,
    )
  ) {
    const current = await call('view_cart')
    if (current.items.length) return review()
    const last = u.history?.at(-1) ?? u.archives?.at(-1)?.at(-1)
    return ask(
      last
        ? 'Last time you said “' + last.message + '”. What would you like to pick up from there?'
        : 'This is our first chat. What would you like to eat?',
    )
  }
  if (/^(?:wait|hold on|one moment|stop talking|pause|just a second)$/.test(s))
    return ask('Of course. What would you like to change?')
  if (/^(?:i (?:like|love|prefer)|remember (?:that )?i (?:like|love|prefer)) /.test(s)) {
    const preference = parse(s)
    if (preference.query || preference.cuisine || preference.max_spice || preference.min_spice) {
      delete ctx.options
      u.taste = {
        query: preference.query,
        cuisine: preference.cuisine,
        min_spice: preference.min_spice,
        max_spice: preference.max_spice,
      }
      return ask('I’ll remember that. Would you like to see some options now?')
    }
  }
  if (/^(?:forget my (?:food )?preferences|forget my tastes)$/.test(s)) {
    delete u.taste
    return ask('I’ve cleared your taste preferences. What sounds good today?')
  }
  if (
    u.taste &&
    (/^(?:recommend something|suggest something|what would i like|something i like|surprise me)$/.test(
      s,
    ) ||
      (yes.test(s) && u.history?.at(-1)?.text.includes('I’ll remember that')))
  ) {
    s = [
      'show me',
      u.taste.query,
      u.taste.cuisine,
      u.taste.max_spice ? 'mild' : '',
      u.taste.min_spice ? 'spicy' : '',
    ]
      .filter(Boolean)
      .join(' ')
  }
  const deliveryCity = s.match(
    /^(?:please )?(?:change|set|switch|update) (?:my |the )?(?:delivery )?(?:city|location) (?:to|as) (bengaluru|bangalore|chennai|hyderabad|delhi|new delhi|mumbai|pune)$/,
  )
  if (deliveryCity) {
    const city =
      { bangalore: 'Bengaluru', 'new delhi': 'Delhi' }[deliveryCity[1]] ||
      deliveryCity[1][0].toUpperCase() + deliveryCity[1].slice(1)
    const current = await call('view_cart')
    if (current.items.length)
      return ask('Your cart has items. Clear it before changing your delivery city.')
    u.profile = { ...u.profile, city, address: '' }
    delete u.profile.lat
    delete u.profile.lng
    delete u.preview
    delete u.share
    delete ctx.pending
    return ask('Your delivery city is now ' + city + '. Tell me which restaurant or dish you’d like.')
  }
  if (/^(?:can you hear me|are you there|are you listening|hello can you hear me)$/.test(s))
    return ask('Yes, I can hear you. What would you like to eat?')
  if (
    /^(?:who are you|what can you do|what can you help me with|what is your name|help|help me)$/.test(s)
  )
    return ask(
      'I’m Genie, your food assistant. I can suggest a dish, build your cart, or track your order. What would you like to do?',
    )
  if (/^(?:hi |hey |hello )?how(?: are you|.s it going)(?: doing| today)?$/.test(s))
    return ask('I’m doing well, thanks! Have you got anything in mind for lunch or dinner?')
  if (/^(?:thanks|thank you)(?: so much| genie)?$/.test(s))
    return ask('Anytime! Is there anything else you need?')
  if (
    /^(?:what (?:do|would) you (?:suggest|recommend)|what.s good|what should i eat|any suggestions)$/.test(
      s,
    )
  )
    s = 'suggest a meal'
  // The learned intent head can route uncertain read-only requests. All
  // mutations and confirmations still require the original explicit wording.
  if (
    !pending &&
    !extra &&
    !ctx.followup &&
    !ctx.options?.length &&
    !Object.keys(parse(s)).length &&
    !/\b(?:yes|confirm|no|order|buy|add|remove|swap|change|cancel|allerg|budget|under|without)\b/.test(s)
  ) {
    if (context.intent === 'suggest') s = 'suggest a meal'
    if (context.intent === 'tracking') s = 'track order'
    if (context.intent === 'cart') s = 'view cart'
    if (context.intent === 'help')
      return ask(
        'I’m Genie, your food assistant. I can find restaurants, suggest dishes, and track your delivery. How can I help?',
      )
  }
  const previous = ctx.followup
  delete ctx.followup
  // Keep a restaurant entity separate from geography. A named or spoken
  // ordinal selection opens its own menu, even after a prior failed search.
  const requestedFilters = parse(s)
  const namedPlace = findNamedPlace(
    s,
    u.profile,
    [ctx.place, ...(ctx.places || [])].filter(Boolean),
    requestedFilters,
  )
  const ordinal = s.match(
    /^(?:(?:show|open|tell me about|look at|choose|select|order|add|give me|i.ll take) (?:the )?)?(?:restaurant |option |dish )?(first|second|third|fourth|fifth|[1-5])(?: one)?(?: please)?$/,
  )
  const index = ordinal
    ? ({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5 }[ordinal[1]] || Number(ordinal[1])) - 1
    : -1
  const explicitRestaurant = !!namedPlace || (/\brestaurant\b/.test(s) && index >= 0)
  const restaurantChoice =
    namedPlace ||
    ((!ctx.menuSelected || explicitRestaurant) && previous === 'online' && index >= 0
      ? ctx.places?.[index]
      : null)
  const chosenPlace = restaurantChoice || (previous === 'online' && ctx.menuSelected ? ctx.place : null)
  const isReadOnly =
    /\b(?:what|which|show|menu|available|price|cost|how much|recommend|suggest|best|tell me|open|list|see|explore)\b/.test(
      s,
    ) && !/\b(?:order|add|buy|book|take|give me|want|get me)\b/.test(s)
  const negativeSelection =
    /\b(?:do not|don.t|never|don’t|no (?:more|thanks|please)|without ordering)\b/.test(s) ||
    /^(?:no|not)\b/.test(s)
  const moreMenu =
    /^(?:more|more options|more dishes|what else|anything else|next|read more|show more)$/.test(s)
  const changesCart =
    /\b(?:order|add|buy|book|take|give me|want|get me)\b/.test(s) &&
    !/\b(?:do not|don.t|never|without ordering|what can|can i see)\b/.test(s)
  const selectionOnly = index >= 0 && !explicitRestaurant
  const oldPlace = chosenPlace && !restaurantChoice
  const newLocation = searchLocation(s, u.profile.city, context.location)
  const canUseSelection =
    chosenPlace &&
    (!oldPlace ||
      (!nearbyRequest(s) &&
        (!restaurantRequest(s) || !newLocation || newLocation.area === chosenPlace.area?.toLowerCase())))
  if (
    canUseSelection &&
    (!pending || changesCart) &&
    !extra &&
    !/^(?:yes|yes please|no|no thanks|cancel|stop|clear cart|show twiggy options|twiggy|view cart|review cart|track order|cancel my order)$/.test(
      s,
    )
  ) {
    const filters = {
      ...ctx.webFilters,
      ...requestedFilters,
      diet: requestedFilters.diet || ctx.diet,
      exclude_allergens: [
        ...new Set([...(ctx.exclude || []), ...(requestedFilters.exclude_allergens || [])]),
      ],
    }
    delete filters.query
    const p = refreshNamedPlace(chosenPlace, u.profile, filters)
    const location = {
      city: p.city || ctx.webLocation?.city || u.profile.city,
      area: p.area || ctx.webLocation?.area || '',
    }
    const isKnownDish = p.dishes
      ?.filter((d) => {
        const phrase = (x) =>
          x
            .toLowerCase()
            .replace(/idly/g, 'idli')
            .replace(/[^a-z0-9 ]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        return (
          (' ' + phrase(s) + ' ').includes(' ' + phrase(d.name) + ' ') ||
          (requestedFilters.query &&
            phrase(d.name).startsWith(phrase(requestedFilters.query)) &&
            !restaurantChoice)
        )
      })
      .sort((a, b) => b.name.length - a.name.length)
    const item = selectionOnly
      ? p.dishes?.[(ctx.menuOffset || 0) + index]
      : isKnownDish?.[0] ||
        (/^(?:order|add|book|take|give me) (?:it|that|that one)$/.test(s)
          ? p.dishes?.find((d) => d.dish_id === ctx.recommendedExternal)
          : undefined)
    const orderIntent =
      !negativeSelection &&
      (changesCart || (!restaurantChoice && !isReadOnly && (selectionOnly || !!item)))
    if (negativeSelection && (restaurantChoice || item)) {
      ctx.followup = 'online'
      ctx.place = p
      ctx.menuSelected = true
      return reply('paused', 'Okay, I have not added that dish.')
    }

    // Do not capture unrelated follow-ups to a previously viewed menu.
    if (restaurantChoice || isReadOnly || orderIntent || moreMenu) {
      ctx.place = p
      ctx.webLocation = location
      ctx.menuSelected = true
      if (restaurantChoice) ctx.menuOffset = 0
      ctx.followup = 'online'
      ctx.places = ctx.places?.length ? ctx.places : [p]
      if (orderIntent && item) {
        if (!item.dish_id || !p.restaurant_id)
          return refuse(
            'I can show this external menu, but live provider checkout requires an authorized integration. Would you like a different restaurant with a demo booking available?',
          )
        if (p.city !== u.profile.city)
          return ask(
            'This restaurant is in ' +
              p.city +
              '. Your delivery profile is in ' +
              u.profile.city +
              '. Say change my delivery city to ' +
              p.city +
              ' if that is where you want delivery.',
          )
        if (
          filters.exclude_allergens?.length ||
          u.profile.allergens.length ||
          filters.diet === 'jain' ||
          u.profile.diet === 'jain'
        )
          return refuse(
            'The published menu does not verify your allergen or Jain requirements. I cannot safely book from this restaurant.',
          )
        if (
          filters.max_eta_minutes !== undefined ||
          filters.min_spice !== undefined ||
          filters.max_spice !== undefined ||
          ctx.eta !== undefined
        )
          return refuse(
            'The public menu does not verify delivery time or spice level. Would you like a dish with these details from Twiggy?',
          )
        const quantity = count(s) || 1
        const limit = Math.min(u.profile.budget, ctx.limit ?? Infinity, filters.max_price ?? Infinity)
        const current = await call('view_cart')
        if (current.items.length && current.items[0].restaurant_id !== p.restaurant_id)
          return ask('Your cart is from another restaurant. Please clear it first, or keep those items.')
        if (current.total + quantity * item.price > limit)
          return refuse('That would exceed your ₹' + limit + ' budget. Would you like fewer portions?')
        // The same MCP guardrails validate the published demo item and cart.
        const { dishes } = await call('get_menu', {
          restaurant_id: p.restaurant_id,
          diet: filters.diet,
          exclude_allergens: filters.exclude_allergens,
          max_price: Math.floor((limit - current.total) / quantity),
        })
        if (!dishes.some((d) => d.id === item.dish_id))
          return refuse(
            'That dish does not fit your current preferences or budget. Shall I show the menu again?',
          )
        await call('add_to_cart', { dish_id: item.dish_id, quantity, restaurant_id: p.restaurant_id })
        ctx.limit = limit
        return review()
      }
      if (orderIntent && !item && !restaurantChoice && requestedFilters.query)
        return ask(
          'I couldn’t find that dish on ' +
            p.name +
            '’s published menu. Which of the listed dishes would you like?',
        )
      const options = p.dishes || []
      let spokenItems = options.slice(0, 3)
      let detail = ''
      if (isReadOnly && item) {
        spokenItems = [item]
        ctx.recommendedExternal = item.dish_id
        detail = 'The listed ' + item.name + ' costs ₹' + item.price + '. '
      } else if (/\b(?:recommend|suggest|best|popular|famous)\b/.test(s) && options.length) {
        const pick = options.find((d) => d.popular) || options[0]
        ctx.recommendedExternal = pick.dish_id
        spokenItems = [pick]
        detail = 'I’d suggest ' + pick.name + ' for ₹' + pick.price + '. '
      } else if (moreMenu && options.length) {
        ctx.menuOffset = (ctx.menuOffset || 0) + 3
        if (ctx.menuOffset >= options.length) ctx.menuOffset = 0
        spokenItems = options.slice(ctx.menuOffset, ctx.menuOffset + 3)
      } else ctx.menuOffset = 0
      const short = spokenItems.map((d) => d.name + ' for ₹' + d.price).join(', ')
      const text = options.length
        ? (detail ||
            p.name +
              ' lists ' +
              short +
              (options.length > spokenItems.length ? ' and more dishes on the screen. ' : '. ')) +
          (options.some((d) => d.dish_id)
            ? 'Which dish would you like to add for a simulated booking?'
            : 'Which dish would you like to know more about?')
        : p.name +
          ' is listed in ' +
          location.area +
          '. I couldn’t verify matching dishes and prices for your preferences. Would you like me to check another restaurant?'
      return reply('discovery', text, { place: p, places: [p], location, selected: true, spokenItems })
    }
  }
  const requestedLocation = searchLocation(s, u.profile.city, context.location, previous === 'area')
  const moved =
    previous === 'online' &&
    requestedLocation &&
    (!requestedLocation.inferCity || /\b(?:in|near|around)\b/.test(s)) &&
    !/\b(?:order|add|remove|swap|cancel)\b/.test(s)
  const wantsAdvice =
    (moved ||
      restaurantRequest(s) ||
      (context.intent === 'discovery' &&
        !pending &&
        !extra &&
        !ctx.options?.length &&
        !/\b(?:yes|no|confirm|add|buy|remove|swap|cancel)\b/.test(s))) &&
    !parse(s).restaurant_id &&
    !/\btwiggy\b/.test(s)
  const changingLocation = !!requestedLocation && (wantsAdvice || previous === 'area')
  const wantsLocal =
    previous === 'online' && !pending && /^(twiggy|try twiggy|show twiggy options)$/.test(s)
  if (previous === 'online' && !changingLocation && ctx.places?.length) {
    const selected = s.match(
      /^(?:show|open|tell me about|look at) (?:the )?(?:restaurant )?(first|second|third|fourth|fifth|[1-5])(?: one)?$/,
    )
    const index = selected
      ? ({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5 }[selected[1]] || Number(selected[1])) - 1
      : -1
    const found = ctx.places[index] || ctx.places.find((p) => s.includes(p.name.toLowerCase()))
    if (found) {
      ctx.place = found
      ctx.followup = 'online'
      return webAdvice(found, [found], ctx.webLocation)
    }
  }
  if (
    previous === 'online' &&
    ctx.place &&
    !changingLocation &&
    !wantsLocal &&
    /what (?:is|can|should|do|food)|menu|best dish|famous|popular|what.s good/.test(s)
  ) {
    ctx.followup = 'online'
    const p = ctx.place
    if (!p.dishes.length) return webAdvice(p, ctx.places, ctx.webLocation)
    const options = p.dishes.map((d) => d.name + ' for ₹' + d.price)
    return reply(
      'discovery',
      p.name +
        ' lists ' +
        options.join(', ') +
        '. ' +
        (p.dishes[0].popular ? 'The first is on their popular menu. ' : '') +
        'Would you like to compare Twiggy options?',
      { place: p, places: ctx.places || [p], location: ctx.webLocation },
    )
  }
  if (
    previous === 'online' &&
    !wantsLocal &&
    /^(?:order (?:it|that|there|from there)|add (?:it|that)|the first one|option \d)$/.test(s)
  ) {
    ctx.followup = 'online'
    return ask(
      'That restaurant is outside Twiggy. Would you like to compare dishes available for delivery here?',
    )
  }
  if (wantsLocal) {
    delete ctx.menuSelected
    const cuisine = ctx.place?.cuisine || ''
    const match = cuisines.find((c) => cuisine.toLowerCase().includes(c))
    s = 'show me ' + (match || 'lunch') + ' options'
  }
  if (!wantsLocal && previous === 'online' && ctx.place && s.includes(ctx.place.name.toLowerCase())) {
    ctx.followup = 'online'
    return webAdvice(ctx.place, ctx.places, ctx.webLocation)
  }
  if (
    !wantsLocal &&
    !/^(no|stop|cancel|never mind|no thanks|nahi|clear cart)$/.test(s) &&
    (wantsAdvice || (previous === 'area' && !/\b(order|twiggy|cart|track|cancel)\b/.test(s)))
  ) {
    const filters = wantsAdvice && (!moved || restaurantRequest(s)) ? parse(s) : ctx.webFilters || {}
    if (filters.exclude_allergens)
      ctx.exclude = [...new Set([...(ctx.exclude || []), ...filters.exclude_allergens])]
    if (filters.diet && ctx.diet !== 'jain') ctx.diet = filters.diet
    if (filters.max_price) ctx.limit = Math.min(ctx.limit ?? Infinity, filters.max_price)
    filters.exclude_allergens = ctx.exclude || []
    filters.diet = ctx.diet
    filters.max_price = ctx.limit
    ctx.webFilters = filters
    const searched = requestedLocation || (nearbyRequest(s) ? null : ctx.webLocation)
    const location = searched ? await resolveExploreLocation(searched) : null
    if (!location) {
      ctx.webFilters = filters
      ctx.followup = 'area'
      return ask('Which city or neighbourhood should I check? You can also use your current location.')
    }
    delete ctx.options
    delete ctx.place
    delete ctx.menuSelected
    delete ctx.menuOffset
    delete ctx.recommendedExternal
    ctx.webLocation = location
    const places = await explore(location, u.profile, filters).catch(() => [])
    trace({
      name: 'check_local_menus',
      args: {},
      ok: places.length > 0,
      summary: places.length
        ? places.length +
          ' restaurant results for ' +
          [location.area, location.city].filter(Boolean).join(', ')
        : 'No verified results',
    })
    ctx.followup = 'online'
    ctx.places = places
    if (!places.length)
      return reply(
        'discovery',
        'I couldn’t retrieve restaurant listings there just now for ' +
          [location.area, location.city].filter(Boolean).join(', ') +
          '. Shall I look in a nearby neighbourhood or suggest a dish from Twiggy?',
        { places, location },
      )
    ctx.place = places[0]
    return webAdvice(ctx.place, places, location)
  }
  if (
    previous === 'preference' &&
    /^(?:any restaurant|pick a restaurant|choose a restaurant)$/.test(s)
  ) {
    ctx.followup = 'area'
    return ask('Which neighbourhood in ' + u.profile.city + ' should I check online?')
  }
  if (
    !ctx.options &&
    (/^(?:hi|hello|hey|hi genie|hey genie|hello genie|good morning|good afternoon|good evening)$/.test(
      s,
    ) ||
      (/\b(?:order|hungry|eat|food delivery|bhook)\b/.test(s) &&
        !Object.keys(parse(s)).length &&
        !/\b(cancel|track|status|my usual|again|last|clear|show|view|preview|review|place|confirm|order now|reorder|breakfast|dinner|lunch|snack|surprise|recommend|from|anything|don't|not|never)\b/.test(
          s,
        )))
  ) {
    ctx.followup = 'preference'
    return ask(
      'Let’s find you something good. Do you have a restaurant in mind, or a dish you’re craving?',
    )
  }
  if (
    previous === 'preference' &&
    /^(?:no|no preference|anything|you (?:pick|choose|decide)|suggest something|not sure|any|whatever|surprise me|no idea)$/.test(
      s,
    )
  ) {
    ctx.followup = 'flavour'
    return ask(
      'I can narrow it down. Would you prefer something spicy, something light, or a sweet treat?',
    )
  }
  if (
    ctx.options?.length &&
    /^(?:order|add|give me|i.ll take) (?:the )?(?:first|second|third|fourth|option [1-4])(?: one)?(?: please)?$/.test(
      s,
    )
  )
    s = s.replace(/^(?:order|add|give me|i.ll take) /, '')
  if (yes.test(s) && !pending && ctx.options?.length === 1) s = 'option 1'
  if (yes.test(s) && !pending && ctx.options?.length) {
    return ask('Which option should I add, the first or the second?')
  }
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
      (result.order.external_demo ? 'Simulated order booked at ' : 'Order placed at ') +
        result.order.restaurant +
        (result.order.external_demo
          ? '. No payment or restaurant dispatch. I’ll keep you updated here.'
          : '! I’ll keep you updated here.'),
      { order: result.order },
    )
  }
  if (
    /^(no|no thanks|no thanks you|no thank you|not now|no not now|nahi|stop|never mind|nevermind|cancel)$/.test(
      s,
    )
  ) {
    delete u.preview
    delete ctx.options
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
      (result.order.external_demo ? 'Your simulated booking is ' : 'Your latest order is ') +
        result.order.status.toLowerCase().replaceAll('_', ' ') +
        '.',
      result,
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
    s.match(
      /^(?:(?:i.ll (?:take|have)|add|choose|order|give me) )?(?:option |number )?([1-4])(?: please)?$/,
    )?.[1] ||
    { one: 1, two: 2, three: 3, four: 4 }[
      s.replace(/^(?:option|number) /, '').replace(/ please$/, '')
    ] ||
    { first: 1, second: 2, third: 3, fourth: 4 }[
      s
        .replace(/^(?:(?:i.ll (?:take|have)|add|choose|order|give me) )?(?:the )?/, '')
        .replace(/ please$/, '')
        .replace(/ one$/, '')
    ]
  if (selected && ctx.options) {
    const id = ctx.options[selected - 1]
    if (!id) return ask('Which listed dish would you like?')
    const added = await call('add_to_cart', { dish_id: id, quantity: ctx.optionCount })
    delete ctx.options
    return afterAdd(added)
  }
  const browse = !!ctx.options && /what else|other options|more options/.test(s)
  if (browse) s = 'show meal options'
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
      .some((w) => (w.length > 3 || w === 'dip') && s.includes(w)),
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
  if (/\ballerg(?:y|ies|ic)\b/.test(s) && !f.exclude_allergens)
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
      r.dishes.filter(matching).map((d) => ({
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
  if (
    previous === 'preference' ||
    previous === 'flavour' ||
    wantsLocal ||
    (/\b(?:show|list|options|suggest|browse|menu|find|recommend|best|what.s good|what can i|what should i|popular)\b/.test(
      s,
    ) &&
      !s.includes('reorder') &&
      !s.includes('order from')) ||
    (f.restaurant_id && !f.query && !s.includes('order'))
  ) {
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
    const first = options[0],
      second = options[1]
    const shop = data.restaurants.find((r) => r.id === first.restaurant_id)
    const lead =
      'I’d try ' +
      first.name +
      ' from ' +
      first.shop +
      '. It’s ₹' +
      first.price +
      ' and about ' +
      first.eta_minutes +
      ' minutes away. They serve ' +
      shop.cuisine +
      (first.rating
        ? ' food, and this dish is rated ' + first.rating + ' out of 5. '
        : ' food. This is a new special. ')
    const next = second
      ? 'Or try ' +
        second.name +
        ' at ₹' +
        second.price +
        '. Which sounds better, the first or the second?'
      : 'Shall I add this dish?'
    return reply('suggestions', lead + next, { options })
  }
  const pick = choices[0]
  const added = await call('add_to_cart', {
    dish_id: pick.id,
    quantity,
    ...(change ? { replace_dish_id: target.id } : {}),
  })
  Object.assign(ctx, { limit, exclude: f.exclude_allergens, diet: f.diet, eta: f.max_eta_minutes })
  return afterAdd(added)
}
export async function respond(user, message, trace, context = {}) {
  const backup = structuredClone(user)
  let s = normalizeSpeech(message)
    .trim()
    .toLowerCase()
    .replace(/\b(mujhe|mere liye|please get me)\b/g, '')
    .trim()
    .replace(/[.?!,]+$/, '')
    .replace(/\s+/g, ' ')
  s = s
    .replace(/^(?:(?:hey|hello|hi|okay|ok)[ ,]+)?(?:genie|jeannie|geni)[ ,]+/, '')
    .replace(/^yes, please$/, 'yes please')
  s = s
    .replace(/\b(?:show me some|find me some) eateries\b/, 'show restaurants')
    .replace(
      /\b(?:restaurants near my location|restaurants around my location)\b/,
      'restaurants near me',
    )
  const comfort = /\b(?:stressed|exhausted|tired|sad|rough day|bad day|feeling low|upset)\b/.test(s)
  const rush = /\b(?:starving|in a hurry|rushed|in a rush)\b/.test(s)
  const celebrate = /\b(?:celebrating|birthday|celebrate)\b/.test(s)
  if (
    (comfort || rush || celebrate) &&
    !parse(s).query &&
    !/\b(?:cancel|clear|remove|don't|never|do not|no food)\b/.test(s)
  )
    s = 'suggest ' + (rush ? 'fastest' : celebrate ? 'sweet' : 'mild') + ' meal ' + s
  try {
    const result = await withTools(user, trace, (call) => turn(user, s, call, trace, context))
    if (result.type === 'suggestions' || result.type === 'preview')
      result.text =
        (rush
          ? 'Let’s get you fed quickly. '
          : comfort
            ? 'Sounds like a tough day. Let’s keep this easy. '
            : celebrate
              ? 'That calls for a treat! '
              : '') + result.text
    return result
  } catch (e) {
    if (!(e instanceof Fault)) throw e
    Object.assign(user, backup)
    delete user.chat.pending
    delete user.chat.extra
    delete user.preview
    return refuse(e.message)
  }
}
