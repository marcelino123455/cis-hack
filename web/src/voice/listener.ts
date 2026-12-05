/**
 * Escucha a la persona: micrófono → AudioWorklet (PCM16 16 kHz) → WebSocket de transcripción en vivo de Sol.
 *
 * - El token de la sesión lo crea NUESTRO servidor (/api/voice/transcription-session); la API key nunca llega aquí.
 * - Mientras Vatio habla, el micrófono sigue abierto pero NO se envía nada (así no se escucha a sí mismo).
 * - La detección de «ya terminó de hablar» es por silencio (el modo en vivo de Sol no la entrega).
 * - El texto definitivo se toma del evento `transcript` con `final: true` (llega ~0,4 s tras `stop`);
 *   el evento `completed` tarda ~3 s más y solo trae la facturación, así que no se espera.
 */
import type { TranscriptionSession } from '@shared/voice'
import { audioContext, unlockAudio } from './audio'
import { voiceLevel } from './voiceStore'

export class ListenError extends Error {
  readonly kind: 'mic-denied' | 'mic-missing' | 'mic-silent' | 'session' | 'socket'
  constructor(message: string, kind: ListenError['kind']) {
    super(message)
    this.name = 'ListenError'
    this.kind = kind
  }
}

export interface ListenHandlers {
  /** Lo que se va entendiendo (sustituye al texto anterior). */
  onInterim: (text: string) => void
}

const SILENCE_MS = 950            // silencio que cierra la frase
const MIN_SPEECH_MS = 280         // menos voz que esto es ruido
const NO_SPEECH_MS = 11_000       // nadie habla: se deja de escuchar (y de gastar)
const MAX_UTTERANCE_MS = 40_000
const FINAL_TIMEOUT_MS = 3_500
const READY_TIMEOUT_MS = 6_000
const SESSION_MAX_AGE_MS = 40_000 // una sesión precalentada más vieja se descarta (el token vence a los 60 s)
const MAX_BUFFER_CHUNKS = 40      // 4 s de audio guardados mientras llega «ready»
const SILENT_PEAK = 0.002         // si en toda la frase el volumen nunca pasa de aquí, no está llegando sonido (dispositivo equivocado o silenciado)

interface Socket {
  ws: WebSocket
  openedAt: number
  ready: boolean
  readyWaiters: ((ok: boolean) => void)[]
  closed: boolean
  interim: string
  onFinal: ((text: string) => void) | null
}

let stream: MediaStream | null = null
let node: AudioWorkletNode | null = null
let mute: GainNode | null = null
let workletReady = false
let socket: Socket | null = null

/** Estado de la frase en curso (null = el micrófono está abierto pero no se envía nada). */
let turn: {
  handlers: ListenHandlers
  startedAt: number
  speechMs: number
  lastVoiceAt: number
  noise: number
  buffer: ArrayBuffer[]
  ended: boolean
  /** Volumen máximo de la frase (diagnóstico: ¿llega algo del micrófono?). */
  peak: number
  /** Sol devolvió texto aunque el volumen no llegó al umbral: un micrófono bajo no debe contar como «nadie habló». */
  solHeard: boolean
  transcripts: number
  finish: (text: string | null, error?: ListenError) => void
} | null = null

async function openMic() {
  if (stream?.active && node) return
  if (!navigator.mediaDevices?.getUserMedia) throw new ListenError('Este navegador no permite usar el micrófono.', 'mic-missing')
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new ListenError('No encontramos un micrófono en este equipo.', 'mic-missing')
    throw new ListenError('El micrófono está bloqueado. Actívalo en tu navegador o escribe tu pregunta.', 'mic-denied')
  }
  const ctx = await unlockAudio()
  if (!workletReady) {
    await ctx.audioWorklet.addModule('/vatio-capture.worklet.js')
    workletReady = true
  }
  const source = ctx.createMediaStreamSource(stream)
  const track = stream.getAudioTracks()[0]
  console.info(`[voz] micrófono «${track?.label || 'sin nombre'}» · captura ${track?.getSettings().sampleRate ?? '?'} Hz · navegador ${ctx.sampleRate} Hz`)
  node = new AudioWorkletNode(ctx, 'vatio-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 })
  mute = ctx.createGain()
  mute.gain.value = 0
  source.connect(node).connect(mute).connect(ctx.destination)
  node.port.onmessage = (event: MessageEvent<{ rms?: number; pcm?: ArrayBuffer }>) => {
    if (event.data.rms !== undefined) onLevel(event.data.rms)
    if (event.data.pcm) onPcm(event.data.pcm)
  }
}

function onLevel(rms: number) {
  voiceLevel.mic = turn && !turn.ended ? Math.min(1, rms * 9) : 0
  const t = turn
  if (!t || t.ended) return
  const now = performance.now()
  t.peak = Math.max(t.peak, rms)
  // El ruido de fondo se aprende de los cuadros tranquilos; hablar es estar claramente por encima de él.
  const threshold = Math.max(0.015, t.noise * 3)
  if (rms > threshold) {
    t.speechMs += 20
    t.lastVoiceAt = now
  } else {
    t.noise = t.noise * 0.95 + rms * 0.05
  }
  const spoke = t.speechMs >= MIN_SPEECH_MS || t.solHeard
  if (spoke && now - t.lastVoiceAt > SILENCE_MS) void endTurn()
  else if (!spoke && now - t.startedAt > NO_SPEECH_MS) {
    console.info(`[voz] nadie habló: volumen máximo ${t.peak.toFixed(4)} (umbral ${threshold.toFixed(4)}), Sol devolvió ${t.transcripts} transcripciones`)
    if (t.peak < SILENT_PEAK) {
      const label = stream?.getAudioTracks()[0]?.label
      t.finish(null, new ListenError(`No llega sonido del micrófono${label ? ` «${label}»` : ''}. Revisa que sea el correcto y que no esté silenciado, o escribe tu pregunta.`, 'mic-silent'))
    } else t.finish(null)
  }
  else if (now - t.startedAt > MAX_UTTERANCE_MS) void endTurn()
}

function onPcm(buffer: ArrayBuffer) {
  const t = turn
  if (!t || t.ended) return
  if (socket?.ready && socket.ws.readyState === WebSocket.OPEN) {
    for (const chunk of t.buffer.splice(0)) socket.ws.send(chunk)
    socket.ws.send(buffer)
  } else {
    t.buffer.push(buffer)
    if (t.buffer.length > MAX_BUFFER_CHUNKS) t.buffer.shift()
  }
}

async function endTurn() {
  const t = turn
  if (!t || t.ended) return
  t.ended = true
  voiceLevel.mic = 0
  const sock = socket
  if (!sock || sock.closed) { t.finish(sock?.interim.trim() || null); return }
  if (!sock.ready) await new Promise<boolean>((resolve) => { sock.readyWaiters.push(resolve); setTimeout(() => resolve(false), READY_TIMEOUT_MS) })
  if (sock.closed || sock.ws.readyState !== WebSocket.OPEN) { t.finish(sock.interim.trim() || null); return }
  for (const chunk of t.buffer.splice(0)) sock.ws.send(chunk)
  let done = false
  const settle = (text: string | null) => { if (done) return; done = true; sock.onFinal = null; t.finish(text) }
  sock.onFinal = (text) => settle(text.trim() || null)
  setTimeout(() => settle(sock.interim.trim() || null), FINAL_TIMEOUT_MS)
  sock.ws.send(JSON.stringify({ type: 'stop' }))
}

function closeSocket() {
  const sock = socket
  socket = null
  if (!sock) return
  sock.closed = true
  sock.readyWaiters.splice(0).forEach((resolve) => resolve(false))
  try { if (sock.ws.readyState <= WebSocket.OPEN) sock.ws.close(1000) } catch { /* ya cerrado */ }
}

/** Abre una sesión de transcripción (idempotente). Se puede llamar antes de `listen` para ganar ~1 s. */
export async function prepareSession(): Promise<void> {
  if (socket && !socket.closed && Date.now() - socket.openedAt < SESSION_MAX_AGE_MS) return
  closeSocket()
  const response = await fetch('/api/voice/transcription-session', { method: 'POST' })
  if (!response.ok) {
    const detail = await response.json().catch(() => null) as { error?: string } | null
    throw new ListenError(detail?.error ?? 'No pudimos activar la escucha en este momento.', 'session')
  }
  const session = await response.json() as TranscriptionSession
  const ws = new WebSocket(session.url)
  ws.binaryType = 'arraybuffer'
  const sock: Socket = { ws, openedAt: Date.now(), ready: false, readyWaiters: [], closed: false, interim: '', onFinal: null }
  socket = sock
  ws.onopen = () => ws.send(JSON.stringify({ type: 'start', token: session.token }))
  ws.onmessage = (event) => {
    if (typeof event.data !== 'string') return
    let message: { type?: string; text?: string; final?: boolean }
    try { message = JSON.parse(event.data) } catch { return }
    if (message.type === 'ready') {
      sock.ready = true
      sock.readyWaiters.splice(0).forEach((resolve) => resolve(true))
    } else if (message.type === 'transcript' && typeof message.text === 'string') {
      // Las hipótesis llegan a veces desordenadas: no se retrocede a un texto más corto que sea prefijo del actual.
      if (!(sock.interim.startsWith(message.text) && message.text.length < sock.interim.length && !message.final)) {
        sock.interim = message.text
        if (turn && !turn.ended) turn.handlers.onInterim(message.text)
      }
      if (turn && !turn.ended && /\p{L}{2,}/u.test(message.text)) {
        turn.transcripts++
        // Si el volumen no pasó el umbral pero Sol sí entiende palabras, la persona está hablando (micrófono bajo).
        if (turn.speechMs < MIN_SPEECH_MS) { turn.solHeard = true; turn.lastVoiceAt = performance.now() }
      }
      if (message.final) sock.onFinal?.(message.text)
    }
  }
  const dropped = () => {
    sock.closed = true
    sock.readyWaiters.splice(0).forEach((resolve) => resolve(false))
    if (socket === sock) socket = null
  }
  ws.onerror = dropped
  ws.onclose = dropped
}

/**
 * Escucha una frase de la persona. Devuelve el texto, o null si nadie habló (o se canceló).
 * Lanza ListenError si no hay micrófono o no se pudo abrir la sesión.
 */
export async function listen(handlers: ListenHandlers): Promise<string | null> {
  await openMic()
  await audioContext().resume()
  await prepareSession()
  if (turn) turn.finish(null)
  const sock = socket!
  sock.interim = ''
  return new Promise<string | null>((resolve, reject) => {
    const now = performance.now()
    turn = {
      handlers, startedAt: now, speechMs: 0, lastVoiceAt: now, noise: 0.004, buffer: [], ended: false,
      peak: 0, solHeard: false, transcripts: 0,
      finish: (text, error) => {
        if (!turn) return
        console.info(`[voz] fin de frase · volumen máximo ${turn.peak.toFixed(4)} · voz detectada ${turn.speechMs} ms${turn.solHeard ? ' (solo por Sol: micrófono bajo)' : ''} · texto: ${text ? `«${text}»` : 'ninguno'}`)
        turn.ended = true
        turn = null
        voiceLevel.mic = 0
        closeSocket()   // cada frase usa su propia sesión (el token es de un solo uso)
        if (error) reject(error)
        else resolve(text)
      },
    }
  })
}

/** Deja de escuchar la frase en curso sin esperar resultado. */
export function cancelListening() {
  turn?.finish(null)
}

/** Libera micrófono y sesión (al salir del modo conversación). */
export function releaseMic() {
  turn?.finish(null)
  closeSocket()
  node?.port.close()
  node?.disconnect()
  mute?.disconnect()
  stream?.getTracks().forEach((track) => track.stop())
  node = null; mute = null; stream = null
  voiceLevel.mic = 0
}
