// Half-duplex conversation. An utterance must finish before we listen again.
export function conversation({ button, bar, label, input, send, notify, canStart, greeting }) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  const synth = window.speechSynthesis
  let active = false,
    session,
    timer,
    generation = 0,
    silent = 0
  function stop(reason) {
    if (!active) return
    active = false
    generation++
    clearTimeout(timer)
    const previous = session
    session = null
    previous?.abort()
    synth.cancel()
    button.ariaPressed = 'false'
    button.classList.remove('active')
    bar.hidden = true
    if (reason) notify(reason)
  }
  function speak(text, finish = false) {
    if (!active) return
    const id = ++generation
    clearTimeout(timer)
    session?.abort()
    session = null
    synth.cancel()
    label.textContent = 'Genie is speaking'
    const line = new SpeechSynthesisUtterance(
      text
        .replace(/\b1 × /g, 'One portion of ')
        .replace(/₹([\d,]+)/g, '$1 rupees')
        .replace(/ × /g, ' portions of ')
        .replace(/ · /g, ', ')
        .replace(/\bmin\b/g, 'minutes'),
    )
    line.lang = 'en-IN'
    line.onend = () => {
      if (id !== generation) return
      if (finish) return stop()
      timer = setTimeout(() => listen(id), 350)
    }
    line.onerror = () => {
      if (id === generation) stop('Voice playback stopped. You can continue in chat.')
    }
    synth.speak(line)
  }
  function listen(id) {
    if (id !== generation || !active) return
    if (!canStart() || document.hidden) return stop()
    const mic = (session = new Recognition())
    mic.lang = 'en-IN'
    mic.interimResults = true
    mic.continuous = false
    let final = ''
    const current = () => id === generation && session === mic && active
    mic.onstart = () => {
      if (current()) label.textContent = 'Listening…'
    }
    mic.onresult = (e) => {
      if (!current()) return
      const result = e.results[e.resultIndex]
      label.textContent = result[0].transcript
      if (result.isFinal) final = result[0].transcript.trim()
    }
    mic.onerror = (e) => {
      if (!current() || e.error === 'no-speech') return
      stop(
        e.error === 'not-allowed'
          ? 'Allow microphone access to talk with Genie.'
          : 'Voice input stopped. Check your microphone or connection.',
      )
    }
    mic.onend = () => {
      if (!current()) return
      session = null
      if (!final) {
        if (++silent >= 2) return stop('Voice chat paused. Tap Talk to resume.')
        return speak('I missed that. What would you like?')
      }
      silent = 0
      if (/^(?:stop|end voice chat|stop listening|goodbye|bye)[.!?]*$/i.test(final)) return stop()
      label.textContent = 'Genie is checking…'
      send(final, true)
    }
    try {
      mic.start()
    } catch {
      stop('Couldn’t start the microphone. Try again.')
    }
  }
  button.onclick = () => {
    if (active) return stop()
    if (!Recognition || !synth)
      return notify('Voice chat needs speech recognition and playback. Try Chrome.')
    if (!canStart()) return notify('Wait for Genie to finish, then tap Talk.')
    if (input.value.trim()) return notify('Send or clear your draft before starting voice chat.')
    active = true
    silent = 0
    button.ariaPressed = 'true'
    button.classList.add('active')
    bar.hidden = false
    speak(greeting())
  }
  bar.querySelector('button').onclick = () => stop()
  input.addEventListener('input', () => stop())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  window.addEventListener('pagehide', () => stop())
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') stop()
  })
  return {
    stop,
    speak,
    get active() {
      return active
    },
  }
}
