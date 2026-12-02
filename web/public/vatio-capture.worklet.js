/**
 * AudioWorklet de captura de Vatio: micrófono → PCM16 little-endian, mono, 16 kHz (lo que pide la transcripción en vivo de Sol).
 * Remuestrea promediando (filtro de caja) desde la frecuencia real del navegador (44,1 / 48 kHz…).
 * Cada 100 ms envía { pcm: ArrayBuffer(3200 bytes) } y cada ~20 ms envía { rms } para detectar cuándo la persona calla.
 */
class VatioCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ratio = sampleRate / 16000
    this.acc = 0          // suma de muestras de la ventana actual
    this.accN = 0         // cuántas muestras lleva la ventana
    this.next = this.ratio // fin de la ventana actual (en muestras de entrada)
    this.pos = 0          // muestras de entrada consumidas
    this.out = new Int16Array(1600)
    this.outN = 0
    this.rmsSum = 0
    this.rmsN = 0
    this.rmsEvery = Math.round(sampleRate * 0.02)
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (!channel) return true
    for (let i = 0; i < channel.length; i++) {
      const x = channel[i]
      this.rmsSum += x * x
      if (++this.rmsN >= this.rmsEvery) {
        this.port.postMessage({ rms: Math.sqrt(this.rmsSum / this.rmsN) })
        this.rmsSum = 0
        this.rmsN = 0
      }
      this.acc += x
      this.accN++
      this.pos++
      if (this.pos >= this.next) {
        const v = Math.max(-1, Math.min(1, this.acc / this.accN))
        this.out[this.outN++] = v < 0 ? v * 0x8000 : v * 0x7fff
        this.acc = 0
        this.accN = 0
        this.next += this.ratio
        if (this.outN === this.out.length) {
          const buffer = this.out.buffer
          this.port.postMessage({ pcm: buffer }, [buffer])
          this.out = new Int16Array(1600)
          this.outN = 0
        }
      }
    }
    return true
  }
}
registerProcessor('vatio-capture', VatioCapture)
