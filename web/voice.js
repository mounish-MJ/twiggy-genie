import { speakLine, replyLanguage, audioClip } from './playback.js'
import { warmVoice } from './neural-voice.js'
import { spokenReply } from './spoken.js'

export function conversation({
  button,
  bar,
  label,
  input,
  send,
  notify,
  canStart,
  greeting,
  openAccount,
}) {
  const Native = window.SpeechRecognition || window.webkitSpeechRecognition
  const meter = document.querySelector('#micLevel')
  const stage = document.querySelector('.voice-stage')
  const action = document.querySelector('#voiceAction')
  const end = document.querySelector('#endVoice')
  const error = document.querySelector('#voiceError')
  const hint = document.querySelector('#voiceHint')
  let mode = 'en',
    cancelSpeech,
    loginGuide = false,
    speakingText = '',
    interrupted = false,
    lastLine,
    introText,
    vocabulary = []

  let stream, context, capture, onFrame, session, worker
  let timer, stall, recognitionWatch
  let active = false,
    epoch = 0,
    quiet = 0,
    useDevice = false,
    modelReady = false
  let playbackUnavailable = false

  function setState(state, title, detail = '') {
    bar.dataset.state = state
    if (label.textContent !== title) label.textContent = title
    if (hint.textContent !== detail) hint.textContent = detail
  }
  function level(value) {
    meter.value = value
    stage.style.setProperty('--level', value.toFixed(2))
  }
  function setAction(text, handler) {
    action.hidden = !handler
    action.textContent = text || ''
    action.onclick = handler || null
  }
  function abortRecognition() {
    const previous = session
    session = null
    try {
      previous?.abort()
    } catch {}
  }
  // Invalidate callbacks from an earlier turn before muting capture or cancelling playback.
  function next() {
    ++epoch
    clearTimeout(timer)
    clearTimeout(stall)
    clearTimeout(recognitionWatch)
    cancelSpeech?.()
    cancelSpeech = null
    onFrame = null
    if (stream) for (const t of stream.getAudioTracks()) t.enabled = false
    abortRecognition()
    level(0)
    setAction()
    return epoch
  }
  function release() {
    active = false
    next()
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    capture?.disconnect()
    context?.close().catch(() => {})
    context = capture = null
    worker?.terminate()
    worker = null
    modelReady = false
    button.ariaPressed = 'false'
    button.classList.remove('active')
  }
  function stop(reason = '') {
    if (active) release()
    if (reason && !bar.hidden) {
      error.textContent = reason
      error.hidden = false
      setState('error', 'Let’s try again', 'Check microphone access and your connection.')
      setAction('Try again', () => start(loginGuide))
      return
    }
    bar.hidden = true
  }

  function retry() {
    // Keep listening after quiet time or an empty transcription.
    if (++quiet % 3 === 1) return speak('I missed that. Could you say it again?', false, 'repeat')
    listen(next())
  }
  function deliver(text) {
    if (!active) return
    if (!canStart()) {
      const id = epoch
      timer = setTimeout(() => {
        if (id === epoch) deliver(text)
      }, 120)
      return
    }
    text = text.trim()
    const clean = (phrase) =>
      phrase
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\d ]/gu, '')
        .trim()
    // A customer may repeat a phrase from our options. Only suppress a
    // near-complete replay recorded over our own speech.
    const phrase = clean(text)
    const spoken = clean(speakingText)
    if (interrupted && phrase.length >= Math.max(12, spoken.length * 0.75) && spoken.includes(phrase))
      return retry()
    if (!text || /^[(\[]|^(thank you for watching|thanks for watching|music|subtitles)/i.test(text))
      return retry()
    if (/^(?:stop|end voice chat|stop listening|goodbye|bye|நிறுத்து|நிறுத்துங்க|போதும்)[.!?]*$/i.test(text))
      return stop()
    if (
      lastLine &&
      /^(?:(?:can|could) you )?(?:please )?(?:repeat(?: that)?|say that again|one more time|thirumba sollunga|மறுபடியும் சொல்லுங்க)$/.test(
        phrase,
      )
    ) {
      quiet = 0
      return speak(lastLine.text, false, lastLine.clip)
    }
    mode = replyLanguage(text)
    if (
      loginGuide ||
      /\b(sign (?:me )?in|log (?:me )?in|login|sign up|register|create (?:an? )?account)\b|உள்நுழை|பதிவு செய்/i.test(
        text,
      )
    ) {
      const signup =
        /sign up|register|create|new account|don.t have|no account|^no[.!]?$|பதிவு செய்|புதிய|இல்லை/i.test(
          text,
        )
      if (loginGuide && /guest|skip|later|விருந்தினர்|பிறகு/i.test(text)) {
        loginGuide = false
        return speak('Hi! How can I help you today?', false, 'hello')
      }
      stop()
      return openAccount(signup, mode)
    }
    quiet = 0
    next()
    setState('thinking', 'Checking for you…', 'Genie is working on your request.')
    send(text, true)
  }
  function speak(text, finish = false, clip) {
    if (!active) return
    const id = next()
    speakingText = text
    if (clip !== 'repeat') lastLine = { text, clip }
    playbackUnavailable = false
    setState('speaking', 'Genie is speaking', 'Speak any time to interrupt.')
    // Keep a short pre-roll on the same echo-cancelled stream so the opening
    // syllables of a correction survive the transition out of playback.
    const frames = []
    let voiced = 0
    for (const t of stream.getAudioTracks()) t.enabled = true
    onFrame = (data) => {
      if (epoch !== id) return
      const dt = data.length / context.sampleRate
      frames.push(data)
      if (frames.length * dt > 0.55) frames.shift()
      const rms = energy(data)
      level(Math.min(1, rms * 9))
      voiced = rms > 0.014 ? voiced + dt : Math.max(0, voiced - dt * 2)
      if (voiced >= 0.16) {
        cancelSpeech?.()
        onFrame = null
        listen(id, frames)
      }
    }
    cancelSpeech = speakLine(
      text,
      clip,
      (failed) => {
        if (id !== epoch) return
        playbackUnavailable = failed
        onFrame = null
        timer = setTimeout(() => listen(id), 55)
      },
      context,
    )
  }

  function energy(samples) {
    let sum = 0
    for (const x of samples) sum += x * x
    return Math.sqrt(sum / samples.length)
  }

  function ensureWorker() {
    if (worker) return worker
    worker = new Worker('/transcribe.js', { type: 'module' })
    worker.onerror = () => {
      if (!active) return
      worker?.terminate()
      worker = null
      modelReady = false
      if (bar.dataset.state === 'loading') {
        useDevice = !Native
        retry()
      }
    }
    worker.onmessage = ({ data }) => {
      if (!active || (data.id !== 'warm' && data.id !== epoch)) return
      if (data.ready) modelReady = true
      if (data.id === 'warm') {
        if (bar.dataset.state === 'listening' && data.progress != null)
          hint.textContent = 'Getting ready to listen…'
        return
      }
      if (data.error) {
        worker?.terminate()
        worker = null
        modelReady = false
        useDevice = !Native
        return retry()
      }
      if (data.progress != null)
        setState(
          'loading',
          'Preparing speech · ' + Math.min(100, data.progress) + '%',
          'Getting speech ready.',
        )
      if (data.ready) setState('loading', 'Understanding your words…', 'Understanding your request.')
      if (typeof data.text === 'string') deliver(data.text)
    }
    return worker
  }
  function warmModel() {
    if (worker) return
    try {
      ensureWorker().postMessage({
        id: 'warm',
        upgrade:
          !/Mobi|Android|iPhone|iPad/.test(navigator.userAgent) &&
          navigator.hardwareConcurrency >= 6 &&
          (navigator.maxTouchPoints || 0) < 2 &&
          (navigator.deviceMemory ?? 8) >= 4 &&
          navigator.connection?.saveData !== true,
      })
    } catch {}
  }

  function transcribe(frames) {
    const id = next()
    if (!frames.length) return retry()
    const length = frames.reduce((n, frame) => n + frame.length, 0)
    const samples = new Float32Array(length)
    let offset = 0
    for (const frame of frames) {
      samples.set(frame, offset)
      offset += frame.length
    }
    const ratio = context.sampleRate / 16000
    const audio = new Float32Array(Math.floor(samples.length / ratio))
    for (let i = 0; i < audio.length; i++) {
      const start = Math.floor(i * ratio)
      const end = Math.max(start + 1, Math.floor((i + 1) * ratio))
      let sum = 0
      for (let j = start; j < end; j++) sum += samples[j]
      audio[i] = sum / (end - start)
    }
    setState(
      'loading',
      modelReady ? 'Understanding your words…' : 'Preparing speech…',
      modelReady ? 'Understanding your request.' : 'Getting speech ready.',
    )
    try {
      ensureWorker().postMessage({ id, audio, language: 'auto', hints: vocabulary }, [audio.buffer])
    } catch {
      return stop('Speech recognition is unavailable. Tap Try again.')
    }
    stall = setTimeout(() => {
      if (id === epoch)
        stop('Speech recognition timed out. Try a stable connection or browser recognition.')
    }, 180000)
  }

  function listen(previous, interruption = null, intro = false) {
    if (!active || previous !== epoch) return
    if (document.hidden) return
    if (!canStart()) {
      timer = setTimeout(() => listen(previous, interruption, intro), 50)
      return
    }
    if (context.state !== 'running') {
      const id = next()
      const audio = context
      setState('connecting', 'Microphone ready', 'Tap Start listening to activate your microphone.')
      const activate = () => {
        audio
          .resume()
          .then(() => {
            if (id === epoch && audio.state === 'running') listen(id, interruption, intro)
          })
          .catch(() => {})
      }
      setAction('Start listening', () => {
        activate()
        clearTimeout(stall)
        stall = setTimeout(() => {
          if (id === epoch)
            stop('Your device has paused microphone audio. Close other calls and try again.')
        }, 4000)
      })
      activate()
      return
    }
    if (intro) {
      const greetingText = introText
      warmModel()
      return speak(
        greetingText,
        false,
        loginGuide ? 'login' : greetingText === 'Hi! How can I help you today?' ? 'hello' : undefined,
      )
    }
    interrupted = !!interruption
    const id = next()
    const track = stream?.getAudioTracks().find((t) => t.readyState === 'live')
    if (!track) return stop('Microphone disconnected. Reconnect it and try again.')
    track.enabled = true
    context.resume().catch(() => {})
    capture?.port?.postMessage('reset')
    let frames = interruption || [],
      started = !!interruption,
      voiced = interruption ? 0.16 : 0,
      silence = 0,
      noise = 0.0015
    let finished = false,
      heard = ''
    const local = useDevice || !!interruption || modelReady
    const valid = () => id === epoch && active

    function listeningTitle() {
      setState(
        'listening',
        'Listening…',
        playbackUnavailable
          ? 'The spoken reply could not play. Read it below, then speak again.'
          : useDevice && !modelReady
            ? 'Speak now.'
            : 'Pause briefly when you’re finished.',
      )
    }
    const fallback = () => {
      if (!valid()) return
      clearTimeout(recognitionWatch)
      abortRecognition()
      useDevice = true
      if (finished) return voiced >= 0.16 ? transcribe(frames) : retry()
      warmModel()
      if (!started) listeningTitle()
    }
    const finish = () => {
      if (!valid() || finished) return
      finished = true
      onFrame = null
      setAction()
      level(0)
      clearTimeout(timer)
      clearTimeout(recognitionWatch)
      if (!started && !heard) return listen(id)
      if (useDevice || !session) return voiced >= 0.16 ? transcribe(frames) : retry()
      setState('loading', 'Understanding your words…', 'Waiting for the final transcript.')
      try {
        session.stop()
      } catch {
        return fallback()
      }
      timer = setTimeout(() => {
        if (valid()) voiced >= 0.16 ? transcribe(frames) : retry()
      }, 2200)
    }
    listeningTitle()
    if (interruption) setState('listening', 'I’m listening…', 'Go ahead, I stopped speaking.')
    warmModel()
    onFrame = (data) => {
      if (!valid() || finished) return
      frames.push(data)
      const rms = energy(data)
      level(Math.min(1, Math.sqrt(rms) * 3))
      const dt = data.length / context.sampleRate
      if (rms > Math.max(0.004, noise * 3)) {
        voiced += dt
        silence = 0
      } else {
        silence += dt
        if (!started) noise = Math.min(0.012, noise * 0.96 + rms * 0.04)
      }
      if (voiced >= 0.12 && !started) {
        started = true
        clearTimeout(timer)
        timer = setTimeout(finish, 25000)
        setState('listening', 'Hearing you…', 'Pause when you’re finished.')
      }
      if (!started && frames.length > 1.2 / dt) frames.shift()
      if (started && silence >= 1.2) finish()
    }
    timer = setTimeout(finish, 22000)
    if (!local) {
      let mic
      try {
        mic = session = new Native()
      } catch {
        return fallback()
      }
      mic.lang = mode !== 'en' ? 'ta-IN' : 'en-IN'
      mic.interimResults = true
      mic.continuous = false
      mic.onstart = () => {
        if (valid()) clearTimeout(recognitionWatch)
      }
      mic.onaudiostart = mic.onstart
      mic.onresult = (e) => {
        if (!valid() || session !== mic) return
        clearTimeout(recognitionWatch)
        const results = Array.from(e.results)
        heard = results
          .map((r) => r[0].transcript)
          .join(' ')
          .trim()
        if (results.length && results.every((r) => r.isFinal) && heard) {
          // Recheck uncertain native transcripts in both supported languages.
          if (
            voiced >= 0.16 &&
            (results[0][0].confidence < 0.78 || (modelReady && replyLanguage(heard) !== 'en'))
          )
            return transcribe(frames)
          deliver(heard)
        }
      }
      mic.onerror = mic.onend = () => {
        if (valid() && session === mic) fallback()
      }
      recognitionWatch = setTimeout(() => {
        if (valid() && session === mic) fallback()
      }, 3500)
      try {
        // Chromium can recognize the same track used by Web Audio, avoiding a competing capture.
        // Earlier implementations accept no argument.
        try {
          mic.start(track)
        } catch (e) {
          if (!(e instanceof TypeError)) throw e
          mic.start()
        }
      } catch {
        fallback()
      }
    }
  }

  async function attachCapture(audio, mic) {
    const source = audio.createMediaStreamSource(mic)
    if (audio.audioWorklet && window.AudioWorkletNode) {
      try {
        await audio.audioWorklet.addModule('/capture.js')
        const node = new AudioWorkletNode(audio, 'voice-capture')
        node.port.onmessage = ({ data }) => onFrame?.(data)
        source.connect(node)
        node.connect(audio.destination)
        return node
      } catch {
        // A legacy Safari audio engine can still supply capture frames.
      }
    }
    const node = audio.createScriptProcessor(2048, 1, 1)
    node.onaudioprocess = (e) => onFrame?.(new Float32Array(e.inputBuffer.getChannelData(0)))
    source.connect(node)
    node.connect(audio.destination)
    return node
  }

  async function start(guide = false) {
    loginGuide = guide
    if (!canStart()) return notify('Wait for Genie to finish, then tap Talk.')
    if (active) release()
    if (bar.hidden || bar.dataset.state === 'error') {
      introText = loginGuide
        ? 'Hi, I’m Genie. Do you have an account, or would you like to create one?'
        : greeting()
      bar.hidden = false
    }
    error.hidden = true
    active = true
    quiet = 0
    playbackUnavailable = false
    useDevice = !Native || localStorage.getItem('twiggyLocal') === 'true'
    button.ariaPressed = 'true'
    button.classList.add('active')
    const id = next()
    setState('connecting', 'Connecting microphone…', 'Allow microphone access if your browser asks.')
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        return stop('Open the app in a secure Chrome or Safari tab to enable the microphone.')
      const Audio = window.AudioContext || window.webkitAudioContext
      if (!Audio) return stop('This browser does not support microphone audio capture.')
      const audio = (context = new Audio())
      const unlocked = audio.resume().catch(() => {})
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (id !== epoch) {
        mic.getTracks().forEach((t) => t.stop())
        return
      }
      stream = mic
      stream.getAudioTracks().forEach((t) => {
        t.enabled = false
        t.onended = () => {
          if (stream === mic) stop('Microphone disconnected. Reconnect and try again.')
        }
      })
      await Promise.race([unlocked, new Promise((resolve) => setTimeout(resolve, 1500))])
      if (id !== epoch) return
      const node = await attachCapture(audio, mic)
      if (id !== epoch) {
        node.disconnect()
        return
      }
      capture = node
      mode = 'en'
      listen(id, null, true)
    } catch (e) {
      if (id !== epoch) return
      stop(
        e.name === 'NotAllowedError'
          ? 'Microphone access is blocked. Allow the microphone in your browser and device settings.'
          : e.name === 'NotFoundError'
            ? 'No microphone found. Connect an input device and try again.'
            : 'Microphone unavailable. Check your input device, close other calls and try again.',
      )
    }
  }

  button.onclick = () => (active ? stop() : start())
  end.onclick = () => stop()
  document.addEventListener('keydown', (e) => {
    if (active && e.key === 'Escape') stop()
  })
  document.addEventListener('visibilitychange', () => {
    if (!active) return
    if (document.hidden) {
      next()
      setState('connecting', 'Paused')
    } else listen(epoch)
  })
  window.addEventListener('pagehide', () => stop())
  return {
    stop,
    recover: (message) => {
      if (active) {
        notify(message)
        speak('Something went wrong. Could you try again?', false)
      }
    },
    pause: () => {
      if (active) {
        next()
        setState('thinking', 'Working…')
      }
    },
    guide: () => start(true),
    reply(result) {
      warmVoice()
      vocabulary = [
        ...new Set(
          [
            ...(result.places || []).map((p) => p.name),
            result.place?.name,
            ...(result.place?.dishes || []).map((d) => d.name),
            ...(result.options || []).map((d) => d.name),
            ...(result.cart?.items || []).map((d) => d.name),
          ].filter(Boolean),
        ),
      ].slice(0, 12)
      speak(spokenReply(result, 'en'), false, audioClip(result))
    },
    get active() {
      return active
    },
  }
}
