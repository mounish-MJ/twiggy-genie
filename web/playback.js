// Short, locally generated Kokoro clips start immediately. Menu-dependent
// speech uses an installed voice so it can include the precise dish and price.
export function speakLine(text, clip, done) {
  const synth = window.speechSynthesis
  let player,
    line,
    timer,
    watchdog,
    stopped = false
  function cancel() {
    stopped = true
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
    if (stopped || line) return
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
  if (clip) {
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

export function audioClip(result) {
  if (result.type === 'offer' && !result.details && result.extra?.price === 35) return 'dip'
  if (result.type === 'paused' && result.text.startsWith('No order placed')) return 'pause'
  if (result.type !== 'clarify') return
  if (result.text.includes('restaurant in mind')) return 'choose'
  if (result.text.includes('something light, or a sweet treat')) return 'flavour'
}
