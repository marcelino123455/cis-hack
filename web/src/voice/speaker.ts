/**
 * Voz de Vatio: pide cada frase a /api/voice/speak (PCM en streaming) y la reproduce con WebAudio, sin esperar al archivo
 * completo y sin huecos entre frases. También mide el volumen de salida para mover la boca de la mascota.
 */
import { audioContext } from './audio'
import { voiceLevel } from './voiceStore'

export class SpeechError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'SpeechError'
    this.status = status
  }
}

/** Una frase en camino: se va llenando de trozos PCM mientras Sol la sintetiza. */
export interface Utterance {
  readonly text: string
  /** Trozos PCM16 (little-endian, mono) en orden. Termina cuando la frase está completa o lanza SpeechError. */
  chunks(): AsyncGenerator<Uint8Array>
  sampleRate(): Promise<number>
  abort(): void
}

/** Hasta 3 frases se piden a la vez; el resto espera (cuida los créditos y el límite por minuto). */
let inflight = 0
const waiting: (() => void)[] = []
async function slot(signal: AbortSignal) {
  while (inflight >= 3) {
    await new Promise<void>((resolve) => waiting.push(resolve))
    if (signal.aborted) { waiting.shift()?.(); signal.throwIfAborted() }   // pasa el turno al siguiente
  }
  inflight++
  return () => { inflight--; waiting.shift()?.() }
}

export function fetchUtterance(text: string, voiceId: string | null, parent?: AbortSignal): Utterance {
  const controller = new AbortController()
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal
  const queue: Uint8Array[] = []
  let finished = false
  let failure: Error | null = null
  let wake: (() => void) | null = null
  let resolveRate!: (rate: number) => void
  let rejectRate!: (error: Error) => void
  const rate = new Promise<number>((resolve, reject) => { resolveRate = resolve; rejectRate = reject })
  rate.catch(() => undefined)
  const notify = () => { wake?.(); wake = null }

  void (async () => {
    let release: (() => void) | null = null
    try {
      release = await slot(signal)
      const response = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, voiceId }),
        signal,
      })
      if (!response.ok) {
        const detail = await response.json().catch(() => null) as { error?: string } | null
        throw new SpeechError(detail?.error ?? 'La voz no está disponible en este momento.', response.status)
      }
      if (!response.body) throw new SpeechError('La voz llegó sin audio.', 502)
      resolveRate(Number(response.headers.get('x-sample-rate')) || 24_000)
      const reader = response.body.getReader()
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        if (value?.length) { queue.push(value); notify() }
      }
    } catch (error) {
      if (!signal.aborted) failure = error instanceof Error ? error : new Error('La voz se interrumpió.')
      rejectRate(failure ?? new Error('cancelado'))
    } finally {
      release?.()
      finished = true
      notify()
    }
  })()

  return {
    text,
    sampleRate: () => rate,
    abort: () => controller.abort(),
    async *chunks() {
      for (;;) {
        while (queue.length) yield queue.shift()!
        if (failure) throw failure
        if (finished || signal.aborted) return
        await new Promise<void>((resolve) => { wake = resolve })
      }
    },
  }
}

/* ───────── Reproducción ───────── */

const MIN_CHUNK_SECONDS = 0.18   // se juntan trozos pequeños de red para no crear cientos de fuentes de audio
const LEAD_SECONDS = 0.06        // colchón antes del primer sonido

let gain: GainNode | null = null
let analyser: AnalyserNode | null = null
let levelRaf = 0
let playHead = 0
const sources = new Set<AudioBufferSourceNode>()

function graph() {
  const ctx = audioContext()
  if (!gain || !analyser) {
    gain = ctx.createGain()
    analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    gain.connect(analyser)
    analyser.connect(ctx.destination)
  }
  return { ctx, gain, analyser }
}

function startLevelLoop() {
  if (levelRaf) return
  const samples = new Float32Array(512)
  const tick = () => {
    if (!analyser) { levelRaf = 0; return }
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
    voiceLevel.out = Math.min(1, Math.sqrt(sum / samples.length) * 5)
    if (sources.size === 0 && voiceLevel.out < 0.01) { voiceLevel.out = 0; levelRaf = 0; return }
    levelRaf = requestAnimationFrame(tick)
  }
  levelRaf = requestAnimationFrame(tick)
}

/** Convierte PCM16 little-endian a un AudioBuffer mono y lo programa justo después de lo que ya suena. */
export function schedulePcm(pcm: Uint8Array, sampleRate: number): { startAt: number; endAt: number } {
  const { ctx, gain: out } = graph()
  const frames = Math.floor(pcm.length / 2)
  const view = new DataView(pcm.buffer, pcm.byteOffset, frames * 2)
  const buffer = ctx.createBuffer(1, frames, sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < frames; i++) data[i] = view.getInt16(i * 2, true) / 32768
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(out)
  const startAt = Math.max(playHead, ctx.currentTime + LEAD_SECONDS)
  source.start(startAt)
  playHead = startAt + buffer.duration
  sources.add(source)
  source.onended = () => { sources.delete(source); source.disconnect() }
  startLevelLoop()
  return { startAt, endAt: playHead }
}

/** Junta los bytes de una frase en trozos de ≥180 ms (sin cortar muestras a la mitad) y los programa. */
export async function playUtterance(utterance: Utterance, onStart: (startAt: number) => void): Promise<{ startAt: number; endAt: number } | null> {
  const rate = await utterance.sampleRate()
  const minBytes = Math.round(rate * MIN_CHUNK_SECONDS) * 2
  let pending: Uint8Array = new Uint8Array(0)
  let first: number | null = null
  let end = 0
  const flush = (bytes: Uint8Array) => {
    const { startAt, endAt } = schedulePcm(bytes, rate)
    if (first === null) { first = startAt; onStart(startAt) }
    end = endAt
  }
  const take = (bytes: Uint8Array) => {
    const merged = new Uint8Array(pending.length + bytes.length)
    merged.set(pending); merged.set(bytes, pending.length)
    pending = merged
    if (pending.length >= minBytes) {
      const usable = pending.length - (pending.length % 2)
      flush(pending.slice(0, usable))
      pending = pending.slice(usable)
    }
  }
  for await (const chunk of utterance.chunks()) take(chunk)
  if (pending.length >= 2) flush(pending.slice(0, pending.length - (pending.length % 2)))
  return first === null ? null : { startAt: first, endAt: end }
}

/** Instante (reloj de audio) en que termina todo lo programado. */
export const speechEndsAt = () => playHead

/** Corta de golpe todo lo que suena o está programado. */
export function stopSpeaking() {
  for (const source of sources) { try { source.stop() } catch { /* ya terminó */ } source.disconnect() }
  sources.clear()
  playHead = 0
  voiceLevel.out = 0
}

export function setSpeakerMuted(muted: boolean) {
  const { ctx, gain: out } = graph()
  out.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.02)
}

/** Reserva `seconds` en la línea de tiempo sin sonido (voz silenciada o con fallo): mantiene el ritmo de subtítulos y acciones. */
export function reserveSilence(seconds: number): { startAt: number; endAt: number } {
  const ctx = audioContext()
  const startAt = Math.max(playHead, ctx.currentTime + 0.02)
  playHead = startAt + seconds
  return { startAt, endAt: playHead }
}

/** Espera a tener la frase completa y la devuelve como un único bloque PCM (para guardarla y reproducirla al instante). */
export async function drainUtterance(utterance: Utterance): Promise<{ pcm: Uint8Array; rate: number }> {
  const rate = await utterance.sampleRate()
  const parts: Uint8Array[] = []
  let total = 0
  for await (const chunk of utterance.chunks()) { parts.push(chunk); total += chunk.length }
  const pcm = new Uint8Array(total - (total % 2))
  let offset = 0
  for (const part of parts) {
    const room = pcm.length - offset
    if (room <= 0) break
    pcm.set(part.length > room ? part.subarray(0, room) : part, offset)
    offset += Math.min(part.length, room)
  }
  return { pcm, rate }
}
