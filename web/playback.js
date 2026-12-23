import { synthesize } from './neural-voice.js'
const recordedAudio = new Map()
async function clipBytes(url, signal) {
  const cached = recordedAudio.get(url)
  if (cached) return cached.slice(0)
  const response = await fetch(url, { signal, priority: 'high' })
  if (!response.ok || response.headers.get('content-type')?.includes('text/html'))
    throw Error('Missing audio phrase')
  const data = await response.arrayBuffer()
  if (recordedAudio.size >= 48) recordedAudio.delete(recordedAudio.keys().next().value)
  recordedAudio.set(url, data)
  return data.slice(0)
}
// Decode the complete sentence before starting. A missing/unsupported
// recording must never produce a partial price or a partial approval prompt.
async function sentence(context, keys, signal) {
  const parts = await Promise.all(
    keys.map(async (key) => {
      const ext = key.startsWith('menu/') ? '.m4a' : '.wav'
      const buffer = await context.decodeAudioData(await clipBytes('/voice/' + key + ext, signal))
      // Trim AAC priming and padding but leave room for natural consonants.
      const samples = buffer.getChannelData(0)
      let start = 0,
        end = samples.length
      while (start < end && Math.abs(samples[start]) < 0.005) start++
      while (end > start && Math.abs(samples[end - 1]) < 0.005) end--
      if (end - start < context.sampleRate * 0.15) throw Error('Silent phrase')
      return samples.subarray(
        Math.max(0, start - Math.round(context.sampleRate * 0.052)),
        Math.min(samples.length, end + Math.round(context.sampleRate * 0.092)),
      )
    }),
  )
  const gap = Math.round(context.sampleRate * 0.062)
  const length = parts.reduce((len, p) => len + p.length + gap, -gap)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  let at = 0
  for (const part of parts) {
    buffer.copyToChannel(part, 0, at)
    at += part.length + gap
  }
  return buffer
}

export function speakLine(text, clip, done, context) {
  const controller = new AbortController()
  let source,
    player,
    timer,
    stopped = false
  function cancel() {
    if (stopped) return
    stopped = true
    controller.abort()
    if (source) {
      source.onended = null
      try {
        source.stop()
      } catch {}
      source.disconnect()
    }
    clearTimeout(timer)
    if (player) player.pause()
  }
  function finish(failed = false) {
    if (stopped) return
    cancel()
    done(failed)
  }
  let generating = false,
    failedPlayback = false
  function dynamic() {
    if (stopped || source || generating) return
    generating = true
    clearTimeout(timer)
    if (player) {
      player.onended = null
      player.pause()
    }
    // Use the very same Kokoro speaker as the recorded greeting.
    // If synthesis is unavailable, show an honest, matching-voice retry
    // prompt. Never switch to a system speaker or invent a spoken total.
    if (!context || context.state !== 'running') return unavailable()
    timer = setTimeout(unavailable, 35000)
    synthesize(text, controller.signal)
      .then(({ audio, rate }) => {
        if (stopped || controller.signal.aborted || source) return
        clearTimeout(timer)
        const buffer = context.createBuffer(1, audio.length, rate)
        buffer.copyToChannel(audio, 0)
        source = context.createBufferSource()
        source.buffer = buffer
        source.connect(context.destination)
        source.onended = () => finish()
        source.start()
        timer = setTimeout(() => finish(true), buffer.duration * 1000 + 1800)
      })
      .catch(() => {
        if (!stopped) unavailable()
      })
  }
  function unavailable() {
    if (stopped || failedPlayback) return
    failedPlayback = true
    controller.abort()
    clearTimeout(timer)
    if (player) {
      player.onended = null
      player.pause()
    }
    player = new Audio('/voice/voice-delay.wav')
    player.onended = () => finish(true)
    player.onerror = () => finish(true)
    player.play().catch(() => finish(true))
    timer = setTimeout(() => finish(true), 12000)
  }
  if (Array.isArray(clip) && context?.state === 'running') {
    timer = setTimeout(dynamic, 11000)
    sentence(context, clip, controller.signal)
      .then((buffer) => {
        if (stopped || generating || controller.signal.aborted) return
        clearTimeout(timer)
        if (context.state !== 'running') return dynamic()
        const node = context.createBufferSource()
        node.buffer = buffer
        node.connect(context.destination)
        node.onended = () => finish()
        node.start()
        source = node
        timer = setTimeout(() => finish(true), buffer.duration * 1000 + 1800)
      })
      .catch(dynamic)
  } else if (typeof clip === 'string') {
    player = new Audio('/voice/' + clip + '.wav')
    player.onended = () => finish()
    player.onplaying = () => {
      if (generating || stopped) return player.pause()
      clearTimeout(timer)
      timer = setTimeout(() => finish(true), 16000)
    }
    timer = setTimeout(dynamic, 11000)
    player.play().catch(dynamic)
  } else dynamic()
  return cancel
}

export function replyLanguage(text) {
  const tamil = /[\u0B80-\u0BFF]/.test(text)
  if (tamil && !/[a-z]/i.test(text)) return 'ta'
  if (
    tamil ||
    /\b(enakku|enaku|venum|vendam|pannunga|sapadu|saapadu|kaaram|rendu|aama|seri|illama|sollunga|oru|vaenum|vendum|vanakkam|pasikuthu|eppadi)\b/i.test(
      text,
    )
  )
    return 'mixed'
  return 'en'
}

const slug = (name) => name.toLowerCase().replace(/[()]/g, '').replaceAll(' ', '-')
const base = (name) => slug(name.split(' (')[0])

export function audioClip(result) {
  const { type, text, cart, options } = result
  if (type === 'discovery' && result.places?.length && result.places.every((p) => p.restaurant_id)) {
    if (result.selected && result.place?.dishes?.length && result.spokenItems?.every((d) => d.dish_id)) {
      return [
        'external/' + result.place.restaurant_id,
        ...result.spokenItems.map((d) => 'external/' + d.dish_id),
        'external/choose-dish',
      ]
    }
    if (!result.selected)
      return [
        'external/found',
        ...result.places.slice(0, 4).map((p) => 'external/' + p.restaurant_id),
        'external/choose-restaurant',
      ]
    return
  }
  if (cart?.external_demo) {
    const item = cart.items?.[0]
    if (
      type === 'preview' &&
      cart.items?.length === 1 &&
      [1, 2].includes(item.quantity) &&
      cart.total <= 2000
    )
      return [
        'external/test-intro',
        'external/' + (item.quantity === 1 ? 'one-' : 'two-') + item.id,
        'external/test-confirm',
      ]
    return
  }
  if (result.order?.external_demo) {
    if (type === 'placed') return 'external/test-booked'
    if (type === 'tracking' || type === 'cancelled') return 'external/test-' + result.order.status
    return
  }
  if (options?.some((d) => d.external_demo)) return

  if (type === 'offer' && result.extra?.price === 35 && result.extra.name === 'Garlic Yogurt Dip')
    return result.details ? 'details' : 'dip'
  if (type === 'paused' && text.startsWith('No order placed') && result.state?.cart?.items.length)
    return 'pause'
  if (['placed', 'cleared', 'cancelled'].includes(type)) return type
  if (
    type === 'tracking' &&
    /^(?:PLACED|ACCEPTED|PREPARING|OUT_FOR_DELIVERY|DELIVERED|CANCELLED)$/.test(result.order?.status)
  )
    return (
      { PLACED: 'status_PLACED', CANCELLED: 'cancelled' }[result.order.status] || result.order.status
    )
  if (type === 'suggestions' && options?.length) {
    const [a, b] = options
    // When recommendations differ only in size, say the full variant.
    if (b && base(a.name) === base(b.name))
      return [
        'try',
        'menu/one-' + slug(a.name),
        'menu/p' + a.price,
        'menu/one-' + slug(b.name),
        'menu/p' + b.price,
        'which',
      ]
    const parts = []
    if (text.startsWith('Sounds like')) parts.push('comfort')
    else if (text.startsWith('Let’s get')) parts.push('rush')
    else if (text.startsWith('That calls')) parts.push('celebrate')
    parts.push('menu/' + base(a.name), 'menu/p' + a.price)
    if (b) parts.push('menu/or-' + base(b.name), 'menu/p' + b.price, 'which')
    else parts.push('add')
    return parts
  }
  if (type === 'preview' && cart.total <= 2000 && cart.eta_minutes >= 6 && cart.eta_minutes <= 58) {
    const parts = []
    for (const item of cart.items) {
      if (item.quantity === 1) parts.push('menu/one-' + slug(item.name))
      else if (item.quantity === 2) parts.push('menu/two-' + base(item.name))
      else return
    }
    // Price clips are generated for one or two portions and the dip pairing.
    if (cart.items.length !== 1 && !(cart.items.length === 2 && cart.total === 284)) return
    return [...parts, 'menu/p' + cart.total, 'menu/t' + cart.eta_minutes]
  }
  if (type === 'refuse') {
    if (text.startsWith('I couldn’t find a match') && !text.includes('Even at the lowest'))
      return 'nomatch'
    if (text.startsWith('That quantity would exceed')) return 'limit'
    if (text.startsWith('Your saved diet excludes')) return 'diet'
  }
  if (type !== 'clarify') return
  if (text.startsWith('Which allergen')) return 'askAllergen'
  if (text.startsWith('Which of those options')) return 'unsure'
  if (text.startsWith('I don’t have a past order')) return 'usual'
  if (text.startsWith('What would you like to review')) return 'review'
  if (text.startsWith('I’m Genie,')) return 'intro'
  if (text.startsWith('Yes, I can hear')) return 'hear'
  if (text.startsWith('I’m doing well')) return 'well'
  if (text.startsWith('Anytime!')) return 'thanks'
  if (text.includes('restaurant in mind')) return 'choose'
  if (text.includes('something light, or a sweet treat')) return 'flavour'
  if (text.includes('Which option should I add')) return 'pick'
  if (text.includes('What are you in the mood for')) return 'preference'
  if (text.includes('I’ll remember that')) return 'remember'
  if (text.includes('Which neighbourhood')) return 'area'
  if (text.includes('What would you like to change')) return 'change'
}
