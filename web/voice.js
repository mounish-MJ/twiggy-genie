import { spokenReply } from './spoken.js'
// The microphone is acquired on the button gesture. Only feed audio to the
// transcriber while listening, never during playback or an order request.
export function conversation({ button, bar, label, input, send, notify, canStart, greeting }) {
  const Native = window.SpeechRecognition || window.webkitSpeechRecognition
  const synth = window.speechSynthesis
  const language = document.querySelector('#speechLanguage')
  const meter = document.querySelector('#micLevel')
  const action = document.querySelector('#voiceAction')
  const end = document.querySelector('#endVoice')
  const error = document.querySelector('#voiceError')
  const offline = document.querySelector('#deviceOnly')
  let stream, context, capture, session, worker, utterance, timer, stall
  let active = false,
    epoch = 0,
    quiet = 0,
    useDevice = false
  const tamil = () => language.value !== 'en'
  const tamilVoice = () => tamil() && synth?.getVoices?.().find((v) => /^ta(-|_|$)/i.test(v.lang))
  const setMode = () => {
    document.querySelector('#voiceHint').hidden = !offline.checked && !tamil()
  }
  language.value = localStorage.getItem('twiggySpeech') || 'en'
  offline.checked = localStorage.getItem('twiggyLocal') === 'true'
  setMode()
  language.onchange = () => {
    localStorage.twiggySpeech = language.value
    stop()
    setMode()
  }
  offline.onchange = () => {
    localStorage.twiggyLocal = String(offline.checked)
    stop()
    setMode()
  }
  function next() {
    ++epoch
    clearTimeout(timer)
    clearTimeout(stall)
    if (capture) capture.port.onmessage = null
    if (stream) for (const t of stream.getAudioTracks()) t.enabled = false
    const previous = session
    session = null
    previous?.abort()
    utterance = null
    meter.value = 0
    action.hidden = true
    return epoch
  }
  function stop(reason = '') {
    if (!active) return
    active = false
    next()
    synth?.cancel()
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    context?.close().catch(() => {})
    context = capture = null
    worker?.terminate()
    worker = null
    button.ariaPressed = 'false'
    button.classList.remove('active')
    bar.hidden = true
    if (reason) {
      error.hidden = false
      error.textContent = reason
    }
  }
  function retry() {
    if (++quiet >= 2)
      return stop('No speech detected. Check your microphone input and tap Talk to retry.')
    speak(
      tamilVoice()
        ? 'சரியாகக் கேட்கவில்லை. மறுபடியும் சொல்ல முடியுமா?'
        : 'I missed that. Could you say it once more?',
    )
  }
  function deliver(text) {
    text = text.trim()
    if (!text || /^[(\[]|^(thank you for watching|thanks for watching|music|subtitles)/i.test(text))
      return retry()
    if (/^(?:stop|end voice chat|stop listening|goodbye|bye|நிறுத்து|நிறுத்துங்க|போதும்)[.!?]*$/i.test(text))
      return stop()
    quiet = 0
    next()
    label.textContent = 'Genie is checking…'
    send(text, true)
  }
  function speak(text, finish = false) {
    if (!active) return
    const id = next()
    synth?.cancel()
    label.textContent = 'Genie is speaking'
    const resume = () => {
      if (id !== epoch) return
      clearTimeout(stall)
      if (finish) return stop()
      timer = setTimeout(() => listen(id), 300)
    }
    if (!synth || !window.SpeechSynthesisUtterance) return resume()
    const line = (utterance = new SpeechSynthesisUtterance(
      text
        .replace(/\b1 × /g, 'One portion of ')
        .replace(/₹([\d,]+)/g, '$1 rupees')
        .replace(/ × /g, ' portions of ')
        .replace(/ · /g, ', ')
        .replace(/\bmin\b/g, 'minutes'),
    ))
    line.lang = /[\u0B80-\u0BFF]/.test(text) ? 'ta-IN' : 'en-IN'
    if (line.lang === 'ta-IN' && tamilVoice()) line.voice = tamilVoice()
    line.onend = resume
    line.onerror = resume
    if (!finish) {
      action.hidden = false
      action.textContent = 'Listen now'
      action.onclick = () => {
        if (id === epoch) {
          synth.cancel()
          listen(id)
        }
      }
    }
    // Some engines never emit onend if playback is interrupted.
    stall = setTimeout(
      () => {
        if (epoch === id) {
          synth.cancel()
          resume()
        }
      },
      Math.max(7000, text.length * 100 + 2500),
    )
    synth.resume?.()
    synth.speak(utterance)
  }
  function transcribe(frames) {
    const id = next()
    if (!frames.length) return retry()
    const samples = new Float32Array(frames.length * 2048)
    frames.forEach((x, i) => samples.set(x, i * 2048))
    const ratio = context.sampleRate / 16000
    const audio = new Float32Array(Math.floor(samples.length / ratio))
    for (let i = 0; i < audio.length; i++) {
      const start = Math.floor(i * ratio),
        end = Math.max(start + 1, Math.floor((i + 1) * ratio))
      let sum = 0
      for (let j = start; j < end; j++) sum += samples[j]
      audio[i] = sum / (end - start)
    }
    label.textContent = 'Loading speech model · up to 100 MB…'
    worker ??= new Worker('/transcribe.js', { type: 'module' })
    worker.onerror = () => {
      if (id === epoch) stop('The speech model could not start. Reload and try again.')
    }
    worker.onmessage = ({ data }) => {
      if (data.id !== epoch) return
      if (data.error) return stop(data.error)
      if (data.progress != null)
        label.textContent =
          data.progress >= 100
            ? 'Starting speech model…'
            : 'Loading speech model · ' + data.progress + '%'
      if (data.ready) label.textContent = 'Transcribing on device…'
      if (typeof data.text === 'string') deliver(data.text)
    }
    stall = setTimeout(() => {
      if (id === epoch) stop('Speech model timed out. Check your connection, then retry.')
    }, 120000)
    worker.postMessage({ id, audio, language: tamil() ? 'tamil' : 'english' }, [audio.buffer])
  }
  function listen(previous) {
    if (!active || previous !== epoch) return
    if (document.hidden) return stop()
    if (!canStart()) {
      timer = setTimeout(() => listen(previous), 150)
      return
    }
    const id = next()
    if (!stream?.getAudioTracks().some((t) => t.readyState === 'live'))
      return stop('Microphone disconnected. Reconnect it and tap Talk.')
    stream.getAudioTracks().forEach((t) => (t.enabled = true))
    context.resume().catch(() => {})
    let frames = [],
      started = false,
      voiced = 0,
      silence = 0,
      finished = false,
      heard = ''
    const valid = () => id === epoch && active
    const fallback = () => {
      if (!valid()) return
      useDevice = true
      if (finished) return voiced >= 0.16 ? transcribe(frames) : retry()
      label.textContent = started ? 'Hearing you…' : 'Listening on device…'
    }
    const finish = () => {
      if (!valid() || finished) return
      finished = true
      capture.port.onmessage = null
      action.hidden = true
      meter.value = 0
      clearTimeout(timer)
      if (useDevice || !session) return voiced >= 0.16 ? transcribe(frames) : retry()
      label.textContent = 'Transcribing…'
      try {
        session.stop()
      } catch {
        session = null
        fallback()
        return
      }
      timer = setTimeout(() => {
        if (valid()) voiced >= 0.16 ? transcribe(frames) : retry()
      }, 1700)
    }
    label.textContent = 'Listening…'
    action.hidden = false
    action.textContent = 'Done'
    action.onclick = finish
    capture.port.onmessage = ({ data }) => {
      if (!valid() || finished) return
      frames.push(data)
      let energy = 0
      for (const x of data) energy += x * x
      const rms = Math.sqrt(energy / data.length)
      meter.value = Math.min(1, rms * 12)
      const dt = data.length / context.sampleRate
      if (rms > 0.009) {
        voiced += dt
        silence = 0
      } else silence += dt
      if (voiced >= 0.1 && !started) {
        started = true
        if (!heard) label.textContent = 'Hearing you…'
      }
      if (!started && frames.length > 1 / dt) frames.shift()
      if (started && silence >= 1.2) finish()
    }
    timer = setTimeout(finish, 15000)
    if (!useDevice) {
      let mic
      try {
        mic = session = new Native()
      } catch {
        return fallback()
      }
      mic.lang = tamil() ? 'ta-IN' : 'en-IN'
      mic.onstart = () => {
        if (valid()) label.textContent = 'Listening…'
      }
      mic.interimResults = true
      mic.continuous = false
      mic.onresult = (e) => {
        if (!valid() || session !== mic) return
        const results = Array.from(e.results)
        heard = results
          .map((r) => r[0].transcript)
          .join(' ')
          .trim()
        if (heard) label.textContent = heard
        if (results.length && results.every((r) => r.isFinal) && heard) deliver(heard)
      }
      mic.onerror = () => {
        if (valid() && session === mic) {
          session = null
          fallback()
        }
      }
      mic.onend = () => {
        if (!valid() || session !== mic) return
        session = null
        // An interim transcript is only for display. Recheck buffered audio on device.
        fallback()
      }
      try {
        mic.start()
      } catch {
        session = null
        fallback()
      }
    }
  }
  button.onclick = async () => {
    if (active) return stop()
    if (!canStart()) return notify('Wait for Genie to finish, then tap Talk.')
    if (input.value.trim()) return notify('Send or clear your draft before starting voice chat.')
    error.hidden = true
    active = true
    quiet = 0
    useDevice = offline.checked || !Native
    bar.hidden = false
    button.ariaPressed = 'true'
    button.classList.add('active')
    label.textContent = 'Allow microphone access…'
    const id = next()
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        return stop('Use an HTTPS tab in Chrome or Safari to enable the microphone.')
      const audio = (context = new AudioContext())
      const unlocked = audio.resume()
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (id !== epoch) {
        mic.getTracks().forEach((t) => t.stop())
        return
      }
      stream = mic
      stream.getTracks().forEach((t) => {
        t.enabled = false
        t.onended = () => {
          if (stream === mic) stop('Microphone disconnected. Tap Talk to reconnect.')
        }
      })
      await unlocked
      await audio.audioWorklet.addModule('/capture.js')
      if (id !== epoch) return
      const source = audio.createMediaStreamSource(mic)
      capture = new AudioWorkletNode(audio, 'voice-capture')
      source.connect(capture)
      capture.connect(audio.destination)
      const intro = greeting()
      speak(
        tamilVoice() && intro.startsWith('Hi,')
          ? language.value === 'mixed'
            ? 'வணக்கம்! நான் Genie. நீங்க பேசுவது தானாக அனுப்பப்படும். என்ன order பண்ணலாம்?'
            : 'வணக்கம்! நான் ஜீனி. நீங்கள் பேசுவது தானாக அனுப்பப்படும். என்ன சாப்பிட விரும்புகிறீர்கள்?'
          : intro,
      )
    } catch (e) {
      if (id !== epoch) return
      stop(
        e.name === 'NotAllowedError'
          ? 'Microphone blocked. Allow microphone access in the site and device settings, then tap Talk.'
          : e.name === 'NotFoundError'
            ? 'No microphone found. Connect an input device and try again.'
            : 'Microphone unavailable. Close other calls and try again in Chrome.',
      )
    }
  }
  end.onclick = () => stop()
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
    reply(result) {
      speak(
        spokenReply(result, tamilVoice() ? language.value : 'en'),
        ['placed', 'cancelled', 'paused'].includes(result.type),
      )
    },
    get active() {
      return active
    },
  }
}
