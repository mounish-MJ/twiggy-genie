class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frames = new Float32Array(2048)
    this.index = 0
    this.port.onmessage = ({ data }) => {
      if (data === 'reset') this.index = 0
    }
  }
  process(inputs) {
    const channel = inputs[0]?.[0]
    if (channel)
      for (const sample of channel) {
        this.frames[this.index++] = sample
        if (this.index === this.frames.length) {
          this.port.postMessage(this.frames)
          this.index = 0
        }
      }
    return true
  }
}
registerProcessor('voice-capture', VoiceCapture)
