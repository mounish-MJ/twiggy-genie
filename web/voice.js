import { spokenReply } from './spoken.js'

export function conversation({ button, bar, label, input, send, notify, canStart, greeting }) {
  const Native = window.SpeechRecognition || window.webkitSpeechRecognition
  const synth = window.speechSynthesis
  const language = document.querySelector('#speechLanguage')
  const offline = document.querySelector('#deviceOnly')
  const meter = document.querySelector('#micLevel')
  const stage = document.querySelector('.voice-stage')
  const action = document.querySelector('#voiceAction')
  const end = document.querySelector('#endVoice')
  const back = document.querySelector('#voiceBack')
  const error = document.querySelector('#voiceError')
  const hint = document.querySelector('#voiceHint')
  const transcript = document.querySelector('#voiceTranscript')
  const replyText = document.querySelector('#voiceReplyText')
  const approval = document.querySelector('#voiceApproval')
  const approve = document.querySelector('#voiceApprove')
  const decline = document.querySelector('#voiceDecline')
  const tamil = () => language.value !== 'en'
  const tamilVoice = () => tamil() && synth?.getVoices?.().find((v) => /^ta(-|_|$)/i.test(v.lang))

  let stream, context, capture, onFrame, session, worker, utterance
  let timer, stall, recognitionWatch, playbackWatch
  let active = false,
    epoch = 0,
    quiet = 0,
    useDevice = false,
    modelReady = false
  let approvalMessage,
    playbackUnavailable = false

  language.value = localStorage.getItem('twiggySpeech') || 'en'
  offline.checked = localStorage.getItem('twiggyLocal') === 'true'

  function setState(state, title, detail = '') {
    bar.dataset.state = state
    if (label.textContent !== title) label.textContent = title
    if (hint.textContent !== detail) hint.textContent = detail
    const locked = ['connecting', 'thinking', 'loading', 'speaking'].includes(state)
    language.disabled = offline.disabled = locked
    approve.disabled = decline.disabled = ['connecting', 'thinking', 'loading'].includes(state)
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
  function clearApproval() {
    approvalMessage = null
    approval.hidden = true
  }
  function showTranscript(text) {
    transcript.hidden = !text
    transcript.textContent = text ? 'You · ' + text : ''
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
    clearInterval(playbackWatch)
    onFrame = null
    if (stream) for (const t of stream.getAudioTracks()) t.enabled = false
    abortRecognition()
    utterance = null
    level(0)
    setAction()
    return epoch
  }
  function release() {
    active = false
    next()
    synth?.cancel()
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
    if (reason && bar.open) {
      clearApproval()
      error.textContent = reason
      error.hidden = false
      setState('error', 'Let’s try again', 'Check your input device or switch recognition mode.')
      setAction('Try again', start)
      return
    }
    if (bar.open) bar.close()
  }

  function retry() {
    if (++quiet >= 2)
      return stop('I couldn’t hear speech. Check your microphone and try speaking closer to it.')
    next()
    const id = epoch
    setState('listening', 'I’m listening', 'I missed that. Try saying it again, or tap Done.')
    timer = setTimeout(() => listen(id), 300)
  }
  function deliver(text) {
    if (!active || !canStart()) return
    text = text.trim()
    if (!text || /^[(\[]|^(thank you for watching|thanks for watching|music|subtitles)/i.test(text))
      return retry()
    if (/^(?:stop|end voice chat|stop listening|goodbye|bye|நிறுத்து|நிறுத்துங்க|போதும்)[.!?]*$/i.test(text))
      return stop()
    quiet = 0
    next()
    synth?.cancel()
    clearApproval()
    showTranscript(text)
    replyText.textContent = ''
    setState('thinking', 'Checking for you…', 'Genie is working on your request.')
    send(text, true)
  }
  approve.onclick = () => {
    if (approvalMessage && canStart()) deliver('Yes')
  }
  decline.onclick = () => {
    if (approvalMessage && canStart()) deliver('No')
  }

  function speak(text, finish = false) {
    if (!active) return
    const id = next()
    synth?.cancel()
    playbackUnavailable = false
    setState(
      'speaking',
      'Genie is speaking',
      finish ? 'Review the details in your chat.' : 'I’ll listen again when I finish.',
    )
    let completed = false
    function resume() {
      if (id !== epoch || completed) return
      completed = true
      clearTimeout(stall)
      clearInterval(playbackWatch)
      if (finish) return stop()
      timer = setTimeout(() => listen(id), 250)
    }
    if (!synth || !window.SpeechSynthesisUtterance) {
      playbackUnavailable = true
      return resume()
    }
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
    line.onerror = () => {
      if (id !== epoch) return
      playbackUnavailable = true
      resume()
    }
    if (!finish) {
      setAction('Listen now', () => {
        if (id === epoch) {
          // Advance the epoch before cancelling so onend cannot restart an old turn.
          const fresh = next()
          synth.cancel()
          listen(fresh)
        }
      })
    }
    // Safari and some mobile speech engines omit end events or silently fail to start.
    const startedAt = Date.now()
    let playing = false
    playbackWatch = setInterval(() => {
      if (id !== epoch) return
      if (synth.speaking) playing = true
      else if (playing || Date.now() - startedAt > 2200) {
        playbackUnavailable = !playing
        resume()
      }
    }, 250)
    stall = setTimeout(
      () => {
        if (id === epoch) {
          synth.cancel()
          resume()
        }
      },
      Math.max(5500, Math.min(45000, text.length * 85 + 2000)),
    )
    try {
      synth.resume?.()
      synth.speak(line)
    } catch {
      playbackUnavailable = true
      resume()
    }
  }

  function ensureWorker() {
    if (worker) return worker
    worker = new Worker('/transcribe.js', { type: 'module' })
    worker.onerror = () => {
      if (!active) return
      worker?.terminate()
      worker = null
      modelReady = false
      if (bar.dataset.state === 'loading')
        stop('The speech model could not start. Try browser recognition or reload and retry.')
    }
    worker.onmessage = ({ data }) => {
      if (!active || (data.id !== 'warm' && data.id !== epoch)) return
      if (data.ready) modelReady = true
      if (data.id === 'warm') {
        if (bar.dataset.state === 'listening' && data.progress != null)
          hint.textContent = 'Preparing on-device recognition · ' + Math.min(100, data.progress) + '%'
        return
      }
      if (data.error) return stop(data.error)
      if (data.progress != null)
        setState(
          'loading',
          'Preparing speech · ' + Math.min(100, data.progress) + '%',
          'First-use download. Your audio is ready.',
        )
      if (data.ready) setState('loading', 'Understanding your words…', 'Transcribing on this device.')
      if (typeof data.text === 'string') deliver(data.text)
    }
    return worker
  }
  function warmModel() {
    if (worker) return
    try {
      ensureWorker().postMessage({ id: 'warm' })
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
      modelReady
        ? 'Transcribing on this device.'
        : 'The first download may take a minute (about 100 MB).',
    )
    try {
      ensureWorker().postMessage({ id, audio, language: tamil() ? 'tamil' : 'english' }, [audio.buffer])
    } catch {
      return stop('On-device recognition is unavailable. Try browser recognition.')
    }
    stall = setTimeout(() => {
      if (id === epoch)
        stop('Speech recognition timed out. Try a stable connection or browser recognition.')
    }, 180000)
  }

  function listen(previous) {
    if (!active || previous !== epoch) return
    if (document.hidden) return stop()
    if (!canStart()) {
      timer = setTimeout(() => listen(previous), 150)
      return
    }
    if (context.state !== 'running') {
      const id = next()
      const audio = context
      setState('connecting', 'Microphone ready', 'Tap Start listening to activate audio on this device.')
      const activate = () => {
        audio
          .resume()
          .then(() => {
            if (id === epoch && audio.state === 'running') listen(id)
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
    const id = next()
    const track = stream?.getAudioTracks().find((t) => t.readyState === 'live')
    if (!track) return stop('Microphone disconnected. Reconnect it and try again.')
    track.enabled = true
    context.resume().catch(() => {})
    capture?.port?.postMessage('reset')
    let frames = [],
      started = false,
      voiced = 0,
      silence = 0,
      noise = 0.0015
    let finished = false,
      heard = ''
    const valid = () => id === epoch && active

    function listeningTitle() {
      setState(
        'listening',
        'Listening…',
        playbackUnavailable
          ? 'The spoken reply could not play. Read it below, then speak again.'
          : useDevice && !modelReady
            ? 'Speak now. On-device recognition will prepare in the background.'
            : 'Speak naturally, then pause or tap Done.',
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
    setAction('Done', finish)
    if (useDevice) warmModel()
    onFrame = (data) => {
      if (!valid() || finished) return
      frames.push(data)
      let energy = 0
      for (const x of data) energy += x * x
      const rms = Math.sqrt(energy / data.length)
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
      if (started && silence >= 1.5) finish()
    }
    timer = setTimeout(finish, 22000)
    if (!useDevice) {
      let mic
      try {
        mic = session = new Native()
      } catch {
        return fallback()
      }
      mic.lang = tamil() ? 'ta-IN' : 'en-IN'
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
        if (heard) showTranscript(heard)
        if (results.length && results.every((r) => r.isFinal) && heard) deliver(heard)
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

  async function start() {
    if (!canStart()) return notify('Wait for Genie to finish, then tap Talk.')
    if (input.value.trim()) return notify('Send or clear your draft before starting voice chat.')
    if (active) release()
    if (!bar.open) {
      showTranscript('')
      replyText.textContent = greeting()
      clearApproval()
      bar.showModal()
    }
    error.hidden = true
    active = true
    quiet = 0
    playbackUnavailable = false
    useDevice = offline.checked || !Native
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
      // Open directly into a listening turn. Playback is reserved for responses.
      listen(id)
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

  function changeMode() {
    localStorage.twiggySpeech = language.value
    localStorage.twiggyLocal = String(offline.checked)
    if (!active) return
    quiet = 0
    useDevice = offline.checked || !Native
    showTranscript('')
    listen(next())
  }
  language.onchange = offline.onchange = changeMode
  button.onclick = () => (active ? stop() : start())
  end.onclick = back.onclick = () => stop()
  bar.addEventListener('cancel', (e) => {
    e.preventDefault()
    stop()
  })
  bar.addEventListener('close', () => {
    if (active && !bar.open) release()
  })
  input.addEventListener('input', () => stop())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  window.addEventListener('pagehide', () => stop())
  return {
    stop,
    reply(result) {
      replyText.textContent = result.text
      if (['preview', 'second'].includes(result.type)) {
        approvalMessage = result.type
        approve.textContent = result.type === 'second' ? 'Confirm again' : 'Yes, place order'
        approval.hidden = false
      } else clearApproval()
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
