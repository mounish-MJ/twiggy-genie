// Decode the complete sentence before starting. A missing/unsupported
// recording must never produce a partial price or a partial approval prompt.
async function sentence(context, keys, signal) {
  const parts = await Promise.all(
    keys.map(async (key) => {
      const ext = key.startsWith('menu/') ? '.m4a' : '.wav'
      const response = await fetch('/voice/' + key + ext, { signal, priority: 'high' })
      if (!response.ok) throw Error('Missing phrase')
      const buffer = await context.decodeAudioData(await response.arrayBuffer())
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
  const synth = window.speechSynthesis
  const controller = new AbortController()
  let source,
    player,
    line,
    timer,
    watchdog,
    stopped = false
  function cancel() {
    if (stopped) return
    stopped = true
    controller.abort()
    if (source) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    clearTimeout(timer)
    clearInterval(watchdog)
    if (player) player.pause()
    if (line) synth.cancel()
  }
  function finish(failed = false) {
    if (stopped) return
    cancel()
    done(failed)
  }
  function dynamic() {
    if (stopped || line || source) return
    controller.abort()
    clearTimeout(timer)
    if (player) player.pause()
    if (!synth || !window.SpeechSynthesisUtterance) return finish(true)
    const tamil = /[\u0B80-\u0BFF]/.test(text)
    line = new SpeechSynthesisUtterance(
      text
        .replace(/\b1 × /g, 'One portion of ')
        .replace(/₹([\d,]+)/g, tamil ? '$1 ரூபாய்' : '$1 rupees')
        .replace(/ × /g, ' portions of ')
        .replace(/ · /g, ', ')
        .replace(/\bmin\b/g, 'minutes'),
    )
    line.lang = tamil ? 'ta-IN' : 'en-IN'
    const rank = (v) =>
      (/natural|neural|enhanced|premium/i.test(v.name) ? 8 : 0) +
      (v.lang === line.lang ? 4 : 0) +
      (/Google|Samantha|Aman|Vani/i.test(v.name) ? 2 : 0)
    const voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith(tamil ? 'ta' : 'en'))
    if (voices.length) line.voice = voices.sort((a, b) => rank(b) - rank(a))[0]
    line.rate = 1.01
    line.onend = () => finish()
    line.onerror = () => finish(true)
    const start = Date.now()
    let playing = false
    watchdog = setInterval(() => {
      if (synth.speaking) playing = true
      else if (playing || Date.now() - start > 3000) finish(!playing)
    }, 250)
    timer = setTimeout(() => finish(true), Math.max(6500, text.length * 110 + 2000))
    try {
      synth.resume?.()
      synth.speak(line)
    } catch {
      finish(true)
    }
  }
  if (Array.isArray(clip) && context?.state === 'running') {
    timer = setTimeout(dynamic, 2300)
    sentence(context, clip, controller.signal)
      .then((buffer) => {
        if (stopped || line || controller.signal.aborted) return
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
      if (line || stopped) return player.pause()
      clearTimeout(timer)
      timer = setTimeout(() => finish(true), 16000)
    }
    timer = setTimeout(dynamic, 2300)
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
