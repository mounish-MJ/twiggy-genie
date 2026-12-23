import { deviceLocation } from './location.js'
import { warmIntent, intentHint } from './intent.js'
import { nearbyRequest, restaurantRequest } from '../src/locations.js'
import { conversation } from './voice.js'
import { speakLine } from './playback.js'
import {
  createIcons,
  MapPin,
  ChevronDown,
  ReceiptText,
  ShoppingBag,
  UserRound,
  Sparkles,
  AudioLines,
  Languages,
  History,
  MessageCircle,
  SquarePen,
  ArrowUpRight,
  ArrowUp,
  ShieldCheck,
  X,
  SlidersHorizontal,
  Pencil,
  Leaf,
  IndianRupee,
  ShieldAlert,
  Minus,
  Plus,
  Utensils,
  Clock3,
} from 'lucide'
const icons = () =>
  createIcons({
    icons: {
      MapPin,
      ChevronDown,
      ReceiptText,
      ShoppingBag,
      UserRound,
      Sparkles,
      AudioLines,
      Languages,
      History,
      MessageCircle,
      SquarePen,
      ArrowUpRight,
      ArrowUp,
      ShieldCheck,
      X,
      SlidersHorizontal,
      Pencil,
      Leaf,
      IndianRupee,
      ShieldAlert,
      Minus,
      Plus,
      Utensils,
      Clock3,
    },
  })
const $ = (s) => document.querySelector(s)
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const icon = (name) => '<i data-lucide="' + name + '"></i>'
const diet = { veg: 'Vegetarian', jain: 'Jain', nonveg: 'Non-veg', eggetarian: 'Eggetarian' }
const cities = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']
const allergies = ['peanut', 'tree_nut', 'dairy', 'egg', 'soy', 'gluten', 'shellfish', 'fish']
let turn = null,
  state,
  token = localStorage.twiggy,
  busy = false,
  timer,
  watching,
  exploring
const modal = $('dialog'),
  body = $('#modalBody'),
  input = $('#input'),
  msgs = $('#messages')
function notify(message) {
  if (modal.open && $('.error')) {
    $('.error').textContent = message
    return
  }
  $('#toast').hidden = false
  $('#toast').textContent = message
  clearTimeout(timer)
  timer = setTimeout(() => ($('#toast').hidden = true), 4400)
}
async function http(path, body, method = body ? 'POST' : 'GET', events, signal) {
  const response = await fetch('/api/' + path, {
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: method === 'GET' ? undefined : JSON.stringify(body),
    method,
    signal,
  })
  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    throw Object.assign(new Error(err.error || 'Request failed. Try again.'), { code: response.status })
  }
  if (!events) return response.json()
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const parts = (pending + value).split('\n\n')
    pending = parts.pop()
    for (const part of parts) {
      const [event, line] = part.split('\n')
      const data = JSON.parse(line.slice(6))
      if (event === 'event: failure') throw Error(data)
      events(event.slice(7), data)
    }
  }
}
function dialog(title, html) {
  talk.stop()
  $('#modalTitle').textContent = title
  body.innerHTML = html + '<p class="error"></p>'
  if (!modal.open) modal.showModal()
  icons()
}
function lock(value) {
  busy = value
  for (const el of document.querySelectorAll(
    '#composer button, #messages button, #picks button, #nearby, #basket button, #reset',
  ))
    el.disabled = value
}
function render() {
  const { cart, profile: p, email } = state
  const count = cart.items.reduce((n, d) => n + d.quantity, 0)
  $('#city').textContent = exploring?.area
    ? exploring.area + ', ' + exploring.city
    : exploring?.city || p.city
  $('#location').title = exploring
    ? 'Exploring ' +
      [exploring.area, exploring.city].filter(Boolean).join(', ') +
      ' · Delivery preferences: ' +
      p.city
    : 'Location and delivery preferences'
  $('#badge').textContent = count + ' item' + (count === 1 ? '' : 's')
  $('#count').textContent = count
  $('#login span').textContent = email ? 'Account' : 'Sign in'
  $('#login').ariaLabel = email ? 'Account' : 'Sign in'
  $('#orders').ariaLabel = 'Orders'
  $('#settings').innerHTML =
    '<div class="row">' +
    icon('utensils') +
    'Diet<b class="tag">' +
    (p.diet === 'nonveg' ? '' : icon('leaf')) +
    diet[p.diet] +
    '</b></div><div class="row">' +
    icon('shield-alert') +
    'Allergens<b>' +
    esc(p.allergens.join(', ').replaceAll('_', ' ') || 'None') +
    '</b></div><div class="row">' +
    icon('indian-rupee') +
    'Budget<b>₹' +
    p.budget +
    '</b></div>'
  $('#basket').innerHTML = !count
    ? '<div class="empty"><img src="/bag.svg" alt=""><h3>Your cart is empty</h3><p>Chat with Genie to find dishes and add them here.</p></div>'
    : '<strong class="shop">' +
      esc(cart.restaurant) +
      '</strong><p class="tiny">' +
      cart.eta_minutes +
      ' min delivery · ' +
      esc(p.address || p.city) +
      '</p>' +
      cart.items
        .map(
          (i) =>
            '<div class="line"><b>' +
            esc(i.name) +
            '</b><p>' +
            i.veg_type +
            ' · Spice ' +
            i.spice_level +
            '/5' +
            (i.allergens.length ? ' · ' + esc(i.allergens.join(', ')) : '') +
            '</p><div class="row"><div class="stepper"><button aria-label="Decrease quantity" data-change="' +
            i.id +
            '" data-n="' +
            (i.quantity - 1) +
            '">' +
            icon('minus') +
            '</button>' +
            i.quantity +
            '<button aria-label="Increase quantity" data-change="' +
            i.id +
            '" data-n="' +
            (i.quantity + 1) +
            '">' +
            icon('plus') +
            '</button></div><b>₹' +
            i.quantity * i.price +
            '</b></div></div>',
        )
        .join('') +
      '<div class="buy"><div class="row">Total<b>₹' +
      cart.total +
      '</b></div><button class="primary" data-send="Review cart">Review order</button><button class="plain tiny" data-send="Clear cart">Clear cart</button></div>'
  if (count)
    document
      .querySelector('.buy')
      .insertAdjacentHTML(
        'beforeend',
        '<button id="share" class="outline">' +
          (state.sharing ? 'Manage group link' : 'Start group order') +
          '</button>',
      )
  if (count) $('#share').onclick = share
  icons()
  lock(busy)
}
const scroll = () => ($('#feed').scrollTop = $('#feed').scrollHeight)
function append(className, text = '') {
  $('#welcome').hidden = true
  const el = document.createElement('div')
  el.className = className
  el.textContent = text
  msgs.append(el)
  scroll()
  return el
}
function reset() {
  talk.stop()
  turn = null
  exploring = null
  msgs.replaceChildren()
  $('#welcome').hidden = false
  input.value = ''
  input.style.height = ''
  window.speechSynthesis?.cancel()
}
function decisionButtons(type) {
  const offer = type === 'offer'
  const label = offer ? 'Add dip' : type === 'second' ? 'Confirm again' : 'Yes, place order'
  return (
    '<button class="primary" data-send="Yes">' +
    label +
    '</button><button class="outline" data-send="No">' +
    (offer ? 'Skip dip' : 'Not now') +
    '</button>'
  )
}
function externalLink(url) {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' &&
      [
        'www.swiggy.com',
        'magicpin.in',
        'www.openstreetmap.org',
        'www.zomato.com',
        'www.google.com',
      ].includes(parsed.hostname)
      ? parsed.href
      : ''
  } catch {
    return ''
  }
}
function discoveryPanel(result) {
  const places = result.places ?? (result.place ? [result.place] : [])
  const loc = result.location || exploring
  const title = loc ? [loc.area, loc.city].filter(Boolean).join(', ') : 'Nearby restaurants'
  const panel = document.createElement('section')
  panel.className = 'explore-panel'
  panel.setAttribute('aria-label', 'Restaurant search results')
  const q = encodeURIComponent('restaurants in ' + title)
  panel.innerHTML =
    '<div class="explore-head"><strong>' +
    esc(title) +
    '</strong><span>' +
    places.length +
    ' found</span></div>' +
    places
      .map((p, index) => {
        const link = externalLink(p.url)
        const name = esc(p.name)
        const map =
          'https://www.google.com/maps/search/?api=1&query=' +
          encodeURIComponent(p.name + ' ' + p.area + ' ' + (p.city || loc?.city || ''))
        return (
          '<article class="restaurant-card"><div class="restaurant-mark">' +
          icon('utensils') +
          '</div><div>' +
          '<div class="restaurant-title"><strong>' +
          name +
          '</strong>' +
          (p.rating ? '<span class="restaurant-rating">★ ' + esc(p.rating) + '</span>' : '') +
          '</div>' +
          '<p class="restaurant-meta">' +
          esc(
            [p.area, p.cuisine, p.distance != null ? p.distance + ' km away' : '']
              .filter(Boolean)
              .join(' · '),
          ) +
          '</p>' +
          (p.dishes?.length
            ? '<div class="restaurant-dishes">' +
              p.dishes
                .map(
                  (d) =>
                    '<div><span>' +
                    esc(d.name) +
                    (d.popular ? ' <small>Popular</small>' : '') +
                    '</span><b>₹' +
                    esc(d.price) +
                    '</b></div>',
                )
                .join('') +
              '</div>'
            : '') +
          '<div class="restaurant-links">' +
          (link
            ? '<a href="' +
              esc(link) +
              '" target="_blank" rel="noopener noreferrer">View ' +
              esc(p.source || 'listing') +
              ' ↗</a>'
            : '') +
          '<a href="' +
          esc(map) +
          '" target="_blank" rel="noopener noreferrer">Directions ↗</a>' +
          (places.length > 1
            ? '<button class="plain" data-send="Show restaurant ' +
              (index + 1) +
              '">Explore menu</button>'
            : '') +
          '</div>' +
          '<p class="restaurant-note">' +
          esc(
            p.asOf
              ? 'Public listing checked ' + p.asOf + '. Verify current price and availability.'
              : p.source === 'OpenStreetMap'
                ? '© OpenStreetMap contributors · cuisine may be incomplete'
                : 'External menu · verify availability',
          ) +
          (p.strict ? ' · Diet and allergen details unverified.' : '') +
          '</p></div></article>'
        )
      })
      .join('') +
    '<div class="restaurant-links"><a href="https://www.swiggy.com/search?query=' +
    q +
    '" target="_blank" rel="noopener noreferrer">Search Swiggy ↗</a>' +
    '<a href="https://www.zomato.com/search?q=' +
    q +
    '" target="_blank" rel="noopener noreferrer">Search Zomato ↗</a>' +
    '<a href="https://www.google.com/maps/search/?api=1&query=' +
    q +
    '" target="_blank" rel="noopener noreferrer">See map ↗</a></div>'
  return panel
}
function restoreConversation() {
  const history = state.history || []
  for (const item of history) {
    append('bubble mine', item.message)
    const response = append('answer')
    response.innerHTML =
      '<img src="/genie.png" alt="Genie"><div class="output"><div class="bubble"></div></div>'
    response.querySelector('.bubble').textContent = item.text
    if (item.type === 'discovery' && (item.places || item.location))
      response.querySelector('.output').append(discoveryPanel(item))
  }
  turn = state.turn ?? null
  if (turn && history.length) {
    const actions = document.createElement('div')
    actions.className = 'actions'
    actions.innerHTML = decisionButtons(history.at(-1).type)
    msgs.lastElementChild.querySelector('.output').append(actions)
  }
  scroll()
}
$('#history').onclick = async () => {
  try {
    const past = await http('conversations')
    dialog(
      'Past conversations',
      past.length
        ? past
            .reverse()
            .map(
              (thread) =>
                '<details class="past"><summary>' +
                esc(thread[0].message) +
                '</summary>' +
                thread
                  .map(
                    (row) =>
                      '<p><b>You</b> ' +
                      esc(row.message) +
                      '</p><p><b>Genie</b> ' +
                      esc(row.text) +
                      '</p>',
                  )
                  .join('') +
                '</details>',
            )
            .join('')
        : '<p>Start a new chat to save this conversation here.</p>',
    )
  } catch (err) {
    notify(err.message)
  }
}
function orderHTML(o) {
  return (
    '<div class="order"><b>' +
    esc(o.restaurant) +
    ' · ₹' +
    o.total +
    '</b><p>' +
    o.items.map((i) => i.quantity + ' × ' + esc(i.name)).join(', ') +
    '</p><span class="status">' +
    esc(o.status.replaceAll('_', ' ')) +
    '</span> · ' +
    new Date(o.placed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) +
    '</div>'
  )
}
async function watch(order) {
  watching?.abort()
  const controller = (watching = new AbortController())
  let last = order.status
  try {
    while (!controller.signal.aborted && !['DELIVERED', 'CANCELLED'].includes(last)) {
      await http(
        'events/' + order.order_id,
        null,
        'GET',
        (event, o) => {
          if (last === o.status) return
          last = o.status
          state.orders = state.orders.map((x) => (x.order_id === o.order_id ? o : x))
          append('status tiny', o.restaurant + ' · ' + last.replaceAll('_', ' '))
          if (modal.open && $('#modalTitle').textContent === 'Orders') orders()
        },
        controller.signal,
      )
    }
  } catch (err) {
    if (!controller.signal.aborted) notify('Live updates paused. Open Orders to refresh.')
  }
}
async function send(message, spoken = false) {
  if (!message.trim() || busy || !state) return
  if (talk.active && !spoken) talk.pause()
  $('aside').classList.remove('open')
  modal.close()
  document.querySelectorAll('.actions').forEach((e) => e.remove())
  append('bubble mine', message)
  input.value = ''
  input.style.height = ''
  lock(true)
  const answer = append('answer')
  answer.innerHTML =
    '<img src="/genie.png" alt="Genie"><div class="output"><details hidden><summary></summary></details><div class="bubble">Thinking…</div></div>'
  const trace = answer.querySelector('details'),
    bubble = answer.querySelector('.bubble')
  let n = 0,
    text = '',
    complete = false,
    discovery = false
  try {
    const intent = await intentHint(message).catch(() => undefined)
    let location
    if (nearbyRequest(message) && (restaurantRequest(message) || intent === 'discovery')) {
      bubble.textContent = 'Finding your location…'
      location = await deviceLocation().catch(() => undefined)
      if (location) exploring = location
    }
    await http(
      'chat',
      { message, turn, spoken: spoken || talk.active, intent: intent || undefined, location },
      'POST',
      (event, data) => {
        if (event === 'tool') {
          trace.hidden = false
          trace.querySelector('summary').textContent = ++n + ' tool call' + (n === 1 ? '' : 's')
          const item = document.createElement('div')
          item.textContent =
            (data.ok ? '✓ ' : '× ') + data.name.replaceAll('_', ' ') + ' · ' + data.summary
          trace.append(item)
        } else if (event === 'delta') bubble.textContent = text += data
        else if (event === 'done') {
          turn = data.turn ?? null
          complete = true
          state = data.state
          bubble.textContent = data.text
          const actions = document.createElement('div')
          actions.className = 'actions'
          if (['preview', 'second', 'offer'].includes(data.type))
            actions.innerHTML = decisionButtons(data.type)
          if (data.options)
            actions.innerHTML = data.options
              .map(
                (d, i) =>
                  '<button class="outline" data-send="Option ' +
                  (i + 1) +
                  '">' +
                  esc(d.name) +
                  ' · ₹' +
                  d.price +
                  ' · ' +
                  d.eta_minutes +
                  ' min</button>',
              )
              .join('')
          if (data.type === 'discovery') {
            discovery = true
            if (data.location) exploring = data.location
            bubble.after(discoveryPanel(data))
            const local = document.createElement('button')
            local.className = 'outline'
            local.dataset.send = 'Show Twiggy options'
            local.textContent = 'Show Twiggy options'
            actions.append(local)
          } else if (data.type === 'preview' || data.type === 'offer' || data.type === 'placed') {
            exploring = null
          }
          if (data.order) {
            actions.innerHTML = orderHTML(data.order)
            if (['PLACED', 'ACCEPTED'].includes(data.order.status))
              actions.innerHTML +=
                '<button data-send="Cancel order" class="outline">Cancel order</button>'
            watch(data.order)
          }
          answer.querySelector('.output').append(actions)
          render()
          icons()
          if (talk.active) talk.reply(data)
          if (
            spoken &&
            (['preview', 'offer', 'second'].includes(data.type) ||
              /\b(?:show|view|review|open|see) (?:my |the )?(?:cart|basket)\b/i.test(message)) &&
            matchMedia('(max-width:760px)').matches
          )
            $('aside').classList.add('open')
        }
        scroll()
      },
    )
    if (!complete) throw Error('Connection lost. Review your cart and orders before retrying.')
  } catch (e) {
    if (talk.active) talk.recover(e.message)
    bubble.textContent = e.message
  } finally {
    lock(false)
    if (discovery)
      answer.querySelector('.explore-panel')?.scrollIntoView({ block: 'start', behavior: 'instant' })
    else scroll()
  }
}
function preferences() {
  const p = state.profile
  dialog(
    'Preferences',
    '<form><button type="button" id="useLocation" class="outline">Use my current location</button><label>City<select name="city">' +
      cities.map((c) => '<option ' + (c === p.city ? 'selected' : '') + '>' + c + '</option>').join('') +
      '</select></label><label>Delivery address<input name="address" placeholder="House, street and area" maxlength="180" value="' +
      esc(p.address) +
      '"></label><label>Diet<select name="diet">' +
      Object.entries(diet)
        .map(
          ([k, v]) =>
            '<option value="' + k + '" ' + (k === p.diet ? 'selected' : '') + '>' + v + '</option>',
        )
        .join('') +
      '</select></label><label>Budget per order (₹)<input type="number" name="budget" required min="1" max="100000" value="' +
      p.budget +
      '"></label><fieldset><legend>Allergens to avoid</legend>' +
      allergies
        .map(
          (a) =>
            '<label><input type="checkbox" name="allergens" value="' +
            a +
            '" ' +
            (p.allergens.includes(a) ? 'checked' : '') +
            '>' +
            a.replace('_', ' ') +
            '</label>',
        )
        .join('') +
      '</fieldset><p class="tiny">Changing preferences clears incompatible carts. ETA uses your city centre unless you add coordinates.</p><details><summary>Delivery coordinates</summary><label>Latitude<input type="number" step="any" name="lat" value="' +
      esc(p.lat) +
      '"></label><label>Longitude<input type="number" step="any" name="lng" value="' +
      esc(p.lng) +
      '"></label></details><button class="primary">Save preferences</button></form>',
  )
  $('#useLocation').onclick = async () => {
    const button = $('#useLocation')
    button.disabled = true
    button.textContent = 'Locating…'
    try {
      const loc = await deviceLocation()
      if (!loc) throw Error('Location unavailable. Enter your city manually.')
      exploring = loc
      render()
      const city = loc.city === 'Bangalore' ? 'Bengaluru' : loc.city === 'New Delhi' ? 'Delhi' : loc.city
      if (!cities.includes(city))
        throw Error(
          'You can explore ' + loc.city + ', but Twiggy delivery is limited to its six cities.',
        )
      const form = body.querySelector('form')
      form.elements.city.value = city
      form.elements.lat.value = loc.lat
      form.elements.lng.value = loc.lng
      button.textContent = 'Location found · Save preferences'
    } catch (e) {
      notify(e.message)
      button.textContent = 'Use my current location'
    } finally {
      button.disabled = false
    }
  }
  body.querySelector('form').onsubmit = async (e) => {
    e.preventDefault()
    const fd = new FormData(e.target),
      data = Object.fromEntries(fd)
    data.budget = +data.budget
    data.allergens = fd.getAll('allergens')
    for (const k of ['lat', 'lng']) {
      if (data[k] === '') delete data[k]
      else data[k] = +data[k]
    }
    try {
      state = await http('profile', data, 'PUT')
      render()
      reset()
      modal.close()
      notify('Preferences saved')
    } catch (err) {
      notify(err.message)
    }
  }
}
let stopGuide
modal.addEventListener('close', () => {
  if (!modal.open) {
    stopGuide?.()
    stopGuide = null
  }
})
function account(signup = false, language = 'en', manual = false) {
  stopGuide?.()
  if (state.email) {
    dialog(
      'Account',
      '<p>' +
        esc(state.email) +
        '</p><div class="actions"><button class="outline" id="edit">Preferences</button><button class="outline" id="out">Sign out</button></div>',
    )
    $('#edit').onclick = preferences
    $('#out').onclick = async () => {
      await http('logout', {})
      localStorage.removeItem('twiggy')
      location.reload()
    }
    return
  }
  dialog(
    signup ? 'Create account' : 'Sign in',
    '<div class="login-guide"><img alt="" src="/genie.png"><div><strong>Hi, I’m Genie.</strong><p id="guideLine"></p>' +
      '<button id="askLogin" class="edit">Talk to Genie</button><button id="manualLogin">Fill manually</button></div></div>' +
      '<form><label>Email<input type="email" name="email" autocomplete="email" required></label><label>Password<input type="password" name="password" autocomplete="' +
      (signup ? 'new' : 'current') +
      '-password" placeholder="At least 10 characters" minlength="10" maxlength="128" required></label><p class="tiny">Signing in opens your account cart. Guest orders stay in this guest session.</p><button class="primary">' +
      (signup ? 'Create account' : 'Sign in') +
      '</button><button type="button" id="switch" class="edit">' +
      (signup ? 'Already a member? Sign in' : 'New to Twiggy? Create account') +
      '</button></form>',
  )
  const tamil = language !== 'en' && window.speechSynthesis?.getVoices().some((v) => /^ta/i.test(v.lang))
  const instruction = tamil
    ? signup
      ? 'மின்னஞ்சல் முகவரியை உள்ளிட்டு பத்து எழுத்துகளுக்கு மேல் கடவுச்சொல்லை அமைக்கவும்.'
      : 'உங்கள் மின்னஞ்சல் மற்றும் கடவுச்சொல்லை தனிப்பட்ட முறையில் உள்ளிடுங்கள்.'
    : signup
      ? 'Enter your email and choose a password with at least 10 characters.'
      : 'Enter your email, then type your password privately and tap Sign in.'
  $('#guideLine').textContent = instruction
  if (!manual)
    stopGuide = speakLine(instruction, tamil ? undefined : signup ? 'register' : 'returning', () => {})
  $('#manualLogin').onclick = () => {
    manual = true
    stopGuide?.()
    $('.login-guide').hidden = true
    body.querySelector('[name=email]').focus()
  }
  if (manual) $('#manualLogin').click()
  $('#askLogin').onclick = () => {
    stopGuide?.()
    modal.close()
    talk.guide()
  }
  $('#switch').onclick = () => account(!signup, language, manual)
  body.querySelector('form').onsubmit = async (e) => {
    e.preventDefault()
    try {
      const data = Object.fromEntries(new FormData(e.target))
      if (signup) data.profile = state.profile
      localStorage.twiggy = (await http(signup ? 'signup' : 'login', data)).token
      location.reload()
    } catch (err) {
      notify(err.message)
    }
  }
}
function orders() {
  dialog(
    'Orders',
    state.orders.length
      ? state.orders.map(orderHTML).join('') +
          '<div class="actions"><button class="outline" data-send="Track order">Track latest</button><button class="primary" data-send="My usual">Order my usual</button></div>'
      : '<p>No orders yet. Your confirmed orders will appear here.</p>',
  )
}
$('#close').onclick = () => modal.close()
$('#preferences').onclick = $('#location').onclick = () => state && preferences()
$('#login').onclick = () => state && account()
$('#orders').onclick = async () => {
  try {
    state = await http('me')
    orders()
    render()
  } catch (e) {
    notify(e.message)
  }
}
$('#mobileCart').onclick = () => {
  $('aside').classList.add('open')
}
$('#closeCart').onclick = () => $('aside').classList.remove('open')
$('#nearby').onclick = () => send('Best restaurants near me')
$('#reset').onclick = async () => {
  talk.stop()
  try {
    state = await http('new_chat', {})
    reset()
    render()
  } catch (e) {
    notify(e.message)
  }
}
$('#composer').onsubmit = (e) => {
  e.preventDefault()
  send(input.value)
}
input.oninput = () => {
  input.style.height = 'auto'
  input.style.height = input.scrollHeight + 'px'
}
input.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send(input.value)
  }
}
document.onclick = async (e) => {
  const b = e.target.closest('button')
  if (!b) return
  const { pick, send: phrase, change, n } = b.dataset
  if (pick || phrase) send(pick || phrase)
  if (change && !busy) {
    lock(true)
    try {
      turn = null
      state.cart = await http('add_to_cart', {
        dish_id: change,
        operation: n === '0' ? 'remove' : 'set',
        ...(n === '0' ? {} : { quantity: +n }),
      })
      document.querySelectorAll('.actions').forEach((el) => el.remove())
      render()
    } catch (e) {
      notify(e.message)
    } finally {
      lock(false)
    }
  }
}
const talk = conversation({
  button: $('#mic'),
  bar: $('#voiceBar'),
  label: $('#voiceLabel'),
  input,
  send,
  notify,
  canStart: () => !!state && !busy && !modal.open,
  openAccount: account,
  greeting: () =>
    turn
      ? 'Hi! How can I help you today? ' +
        (msgs.querySelector('.answer:last-child .bubble')?.textContent ||
          'Would you like to review your cart?')
      : 'Hi! How can I help you today?',
})
const h = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit' }).format(
  new Date(),
)
const meal = h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 19 ? 'Snack' : 'Dinner'
$('#meal').textContent = meal + ' ideas'
$('#meal').parentElement.dataset.pick = 'Find me a light ' + meal.toLowerCase()
icons()
async function init() {
  lock(true)
  try {
    if (token)
      try {
        state = await http('me')
      } catch (e) {
        if (e.code !== 401) throw e
      }
    if (!state) {
      token = localStorage.twiggy = (await http('eval/token', {})).token
      state = await http('me')
    }
    exploring = state.searchLocation
    render()
    restoreConversation()
    setTimeout(warmIntent, 5000)
    if (state.orders.length) watch(state.orders[0])
    if (location.hash.startsWith('#join=')) await join(location.hash.slice(6))
  } catch (e) {
    notify(e.message)
  } finally {
    lock(false)
  }
}
init()

async function share() {
  lock(true)
  try {
    let invite = sessionStorage.invite
    if (!invite || !state.sharing) {
      invite = sessionStorage.invite = (await http('share', {})).invite
      state.sharing = true
      render()
    }
    dialog(
      'Group order',
      '<p>Anyone with the link can add dishes from ' +
        esc(state.cart.restaurant) +
        ' for 30 minutes. Only you can place the order.</p><div class="actions"><button id="copy" class="primary">Copy invite link</button><button class="outline" id="revoke">Close group</button></div>',
    )
    $('#copy').onclick = async () => {
      const url = location.origin + '/#join=' + invite
      try {
        await navigator.clipboard.writeText(url)
        $('#copy').textContent = 'Copied!'
      } catch {
        body.insertAdjacentHTML('beforeend', '<input readonly value="' + esc(url) + '">')
      }
    }
    $('#revoke').onclick = async () => {
      try {
        await http('share', undefined, 'DELETE')
        state.sharing = false
        render()
        modal.close()
      } catch (e) {
        notify(e.message)
      }
    }
  } catch (e) {
    notify(e.message)
  } finally {
    lock(false)
  }
}
async function join(invite) {
  const result = await http('group', { invite })
  dialog(
    'Join group order',
    '<p>' +
      esc(result.name) +
      ' · ' +
      esc(result.city) +
      '</p><p class="tiny">Check your preferences before adding a dish. The host reviews and places the order.</p><div class="actions"><button class="outline" id="groupPrefs">Edit preferences</button></div>' +
      (result.dishes
        .map(
          (d) =>
            '<div class="line"><b>' +
            esc(d.name) +
            ' · ₹' +
            d.price +
            '</b><p>' +
            d.veg_type +
            ' · ' +
            (d.allergens.join(', ') || 'No listed allergens') +
            '</p><button class="edit" data-group="' +
            d.id +
            '">Add to group</button></div>',
        )
        .join('') || '<p>No dishes fit both profiles and the remaining budget.</p>'),
  )
  $('#groupPrefs').onclick = () => {
    preferences()
    const form = body.querySelector('form')
    const submit = form.onsubmit
    form.onsubmit = async (e) => {
      await submit(e)
      if (!modal.open) await join(invite)
    }
  }
  body.querySelectorAll('[data-group]').forEach(
    (button) =>
      (button.onclick = async () => {
        button.disabled = true
        try {
          await http('group', { invite, dish_id: button.dataset.group })
          button.textContent = 'Added to group ✓'
        } catch (e) {
          button.textContent = e.message
        }
      }),
  )
}
setInterval(async () => {
  if (!state?.sharing || busy || document.hidden) return
  try {
    const fresh = await http('me')
    if (!busy && (JSON.stringify(fresh.cart) !== JSON.stringify(state.cart) || !fresh.sharing)) {
      state = fresh
      render()
      msgs.querySelectorAll('.actions').forEach((e) => e.remove())
      notify('Group cart updated. Review it before ordering.')
    }
  } catch {}
}, 8000)
