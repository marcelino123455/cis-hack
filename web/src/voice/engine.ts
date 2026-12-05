/**
 * Motor del modo conversación. API pública que usa la interfaz (VoiceStage, VoiceButton):
 *   initVoice · startVoice · stopVoice · interrupt · setMicOn · setMuted · sendTyped
 *
 * Ciclo de una conversación (todo gira en `loop`):
 *   escuchar (micrófono → Sol) → pensar (el agente consulta datos) → hablar (voz + cámara + cifras) → escuchar…
 * Sin voz disponible (sin clave, sin saldo, sin micrófono) la conversación sigue por escrito, con subtítulos y la misma
 * coreografía en pantalla.
 */
import type { VoiceStatus } from '@shared/voice'
import { abortChat, chatBusy, sendChat } from '../ui/chat/session'
import { applyUiAction } from '../ui/uiActions'
import { unlockAudio } from './audio'
import { createConductor, type Conductor } from './conductor'
import { cancelListening, listen, ListenError, prepareSession, releaseMic } from './listener'
import { drainUtterance, fetchUtterance, schedulePcm, setSpeakerMuted, stopSpeaking } from './speaker'
import { useVoice } from './voiceStore'
import { useUI } from '../store'

const get = () => useVoice.getState()
const set = (patch: Parameters<ReturnType<typeof get>['set']>[0]) => get().set(patch)

let epoch = 0                 // sube al salir del modo: invalida cualquier ciclo anterior
let loopEpoch: number | null = null   // época del ciclo que está corriendo (null = ninguno)
const loopRunning = () => loopEpoch === epoch
let conductor: Conductor | null = null
let pendingTyped: string | null = null
let greeted = false
let statusPromise: Promise<VoiceStatus> | null = null

const isLive = (token: number) => token === epoch && get().active
const takeTyped = () => { const text = pendingTyped; pendingTyped = null; return text }
const hasLetters = (text: string) => /\p{L}{2,}/u.test(text)

/* ───────── Estado del servicio de voz ───────── */

export function initVoice(): Promise<VoiceStatus> {
  statusPromise ??= fetch('/api/voice/status')
    .then((response) => (response.ok ? response.json() as Promise<VoiceStatus> : Promise.reject(new Error(String(response.status)))))
    .catch((): VoiceStatus => ({
      enabled: false, tts: false, stt: false, voice: null, voices: [], sampleRate: 24_000,
      reason: 'No pudimos consultar el servicio de voz. Puedes seguir escribiendo.',
    }))
    .then((status) => { set({ status }); return status })
  return statusPromise
}

/** ¿Vatio habla en voz alta? (voz disponible y no silenciada). */
const speaks = () => Boolean(get().status?.tts) && !get().muted

/* ───────── Muletillas: cubren los primeros segundos mientras el agente consulta los datos ───────── */

const FILLERS = ['A ver.', 'Veamos.', 'Déjame ver.']
const FILLER_AFTER_MS = 1_300   // si en ese tiempo Vatio aún no habla, suena una muletilla
let fillers: { voiceId: string | null; clips: { pcm: Uint8Array; rate: number }[] } | null = null
let lastFiller = -1

/** Pide una vez las muletillas (≈ 35 caracteres) para tenerlas listas en memoria. */
function warmFillers() {
  if (!speaks()) return
  const voiceId = get().voiceId ?? get().status?.voice?.id ?? null
  if (fillers?.voiceId === voiceId) return
  const cache = { voiceId, clips: [] as { pcm: Uint8Array; rate: number }[] }
  fillers = cache
  for (const phrase of FILLERS) {
    drainUtterance(fetchUtterance(phrase, voiceId))
      .then((clip) => { if (fillers === cache && clip.pcm.length) cache.clips.push(clip) })
      .catch(() => undefined)
  }
}

function playFiller() {
  const clips = fillers?.clips ?? []
  if (!clips.length || !speaks()) return
  let pick = Math.floor(Math.random() * clips.length)
  if (clips.length > 1 && pick === lastFiller) pick = (pick + 1) % clips.length
  lastFiller = pick
  schedulePcm(clips[pick].pcm, clips[pick].rate)
}

/* ───────── Un turno hablado ───────── */

function newConductor() {
  const voiceId = get().voiceId ?? get().status?.voice?.id ?? null
  const c = createConductor({
    voiceId,
    muted: () => !speaks(),
    onCaption: (caption) => set({ caption }),
    onFirstSpeech: () => set({ phase: 'speaking' }),
    onAction: (action) => {
      if (action.type !== 'chart') { applyUiAction(action); return }
      // Nueva diapositiva: se agrega (o reemplaza si ya estaba) y pasa a verse mientras Vatio la explica.
      const charts = get().charts.filter((c) => c.spec.title !== action.chart.spec.title)
      charts.push(action.chart)
      set({ charts, chartIndex: charts.length - 1 })
      // Reserva la columna derecha (la cámara y la burbuja de voz se corren a la izquierda).
      if (!useUI.getState().chatOpen) useUI.getState().setChatOpen(true)
    },
    // Si la voz falla a mitad de respuesta, no se muestra error: el texto sigue en subtítulos y la próxima respuesta vuelve a intentar con voz.
    onVoiceError: (message) => { console.warn('[voz]', message) },
  })
  conductor = c
  return c
}

/** Vatio dice un texto fijo (saludo): misma coreografía, sin pasar por el agente. */
async function say(text: string) {
  const c = newConductor()
  c.text(text)
  c.close()
  await c.finished
  if (conductor === c) conductor = null
}

/** Envía la pregunta al agente y devuelve cuando Vatio terminó de hablar. */
async function converse(text: string) {
  set({ heard: text, interim: '', phase: 'thinking', caption: '', suggestions: [], mood: 'curious', error: null, charts: [], chartIndex: 0 })
  if (chatBusy()) abortChat()   // si el chat escrito estaba respondiendo, la voz toma el turno
  const c = newConductor()
  const fillerTimer = setTimeout(() => { if (!c.cancelled && !c.spoken) playFiller() }, FILLER_AFTER_MS)
  await sendChat(text, {
    hooks: {
      voice: { userName: get().userName.trim() || undefined },
      onText: (delta) => c.text(delta),
      onTool: () => c.boundary(),
      onUi: (action) => { c.action(action); return true },
      onSuggestions: (items) => set({ suggestions: items.slice(0, 3) }),
      onEnd: (outcome, message) => {
        if (outcome === 'error' && message) set({ caption: message })
        c.close()
      },
    },
  })
  c.close()
  clearTimeout(fillerTimer)
  // Con todo el texto recibido se abre ya la escucha siguiente: estará lista cuando termine de sonar lo último.
  if (get().micOn && get().status?.stt && !c.cancelled) void prepareSession().catch(() => undefined)
  await c.finished
  if (conductor === c) conductor = null
  if (!c.cancelled) set({ mood: 'neutral' })
}

/* ───────── Ciclo principal ───────── */

async function loop(token: number) {
  if (loopEpoch === token) return
  loopEpoch = token
  let misses = 0
  try {
    while (isLive(token)) {
      let text = takeTyped()
      if (!text) {
        if (!get().micOn || !get().status?.stt) break
        set({ phase: 'listening', interim: '', mood: 'neutral' })
        try {
          text = await listen({ onInterim: (interim) => set({ interim }) })
        } catch (error) {
          if (!isLive(token)) break
          const message = error instanceof ListenError ? error.message : 'No pudimos usar el micrófono. Escribe tu pregunta.'
          set({ micOn: false, error: message, phase: 'idle', interim: '' })
          text = takeTyped()
          if (!text) break
        }
        if (!isLive(token)) break
        text = takeTyped() ?? text   // lo escrito mientras escuchaba tiene prioridad
        set({ interim: '' })
        if (!text || !hasLetters(text)) {
          if (++misses >= 2) {          // nadie habló: se descansa (y se deja de gastar) hasta que la persona toque la mascota
            releaseMic()
            break
          }
          continue
        }
      }
      misses = 0
      await converse(text)
    }
  } finally {
    if (loopEpoch === token) loopEpoch = null
    if (isLive(token) && get().phase !== 'speaking' && get().phase !== 'thinking') set({ phase: 'idle', interim: '' })
  }
}

/* ───────── API pública ───────── */

/** Activa el modo conversación. Debe llamarse desde un clic (los navegadores no dejan sonar ni grabar antes). */
export async function startVoice(): Promise<void> {
  if (get().active) return
  const token = ++epoch
  set({ active: true, phase: 'idle', error: null, caption: '', interim: '', heard: '', card: null, mood: 'neutral', suggestions: [], micOn: true })
  await unlockAudio().catch(() => undefined)
  const status = await initVoice()
  if (!isLive(token)) return
  if (!status.enabled) set({ micOn: false, error: status.reason ?? 'La voz no está disponible. Puedes escribir tu pregunta.' })
  else if (!status.stt) set({ micOn: false, error: status.reason ?? 'No podemos escucharte ahora. Puedes escribir tu pregunta.' })
  setSpeakerMuted(get().muted)
  warmFillers()
  if (!greeted && !pendingTyped) {
    greeted = true
    const name = get().userName.trim()
    set({ phase: 'speaking' })
    await say(`Hola${name ? `, ${name}` : ''}. Soy Vatio. Pregúntame lo que quieras de tu tienda y te la voy mostrando.`)
    if (!isLive(token)) return
  }
  void loop(token)
}

/** Sale del modo conversación: corta la voz, cierra el micrófono y libera todo. */
export function stopVoice(): void {
  epoch++
  pendingTyped = null
  conductor?.cancel()
  conductor = null
  abortChat()
  cancelListening()
  releaseMic()
  stopSpeaking()
  set({ active: false, phase: 'idle', caption: '', interim: '', card: null, mood: 'neutral', error: null, suggestions: [] })
}

/** Corta lo que Vatio está diciendo (y su respuesta) y vuelve a escuchar. */
export function interrupt(): void {
  if (!get().active) return
  conductor?.cancel()
  abortChat()
  cancelListening()
  set({ phase: 'idle', caption: '', mood: 'neutral' })
  // Si el ciclo estaba esperando la respuesta, ahora continúa y vuelve a escuchar; si estaba descansando, se reactiva.
  if (!loopRunning()) void loop(epoch)
}

/** Abre o cierra el micrófono (cerrado = la persona escribe). */
export function setMicOn(on: boolean): void {
  set({ micOn: on, ...(on ? { error: null } : {}) })
  if (!get().active) return
  if (on) {
    if (!loopRunning()) void loop(epoch)
  } else {
    cancelListening()
    releaseMic()
    if (get().phase === 'listening') set({ phase: 'idle', interim: '' })
  }
}

/** Silencia la voz de Vatio (los subtítulos y la pantalla siguen igual). */
export function setMuted(muted: boolean): void {
  get().save({ muted })
  setSpeakerMuted(muted)
}

/** Pregunta escrita (o sugerencia tocada) dentro del modo conversación. */
export function sendTyped(text: string): void {
  const question = text.trim()
  if (!question) return
  if (!get().active) {
    pendingTyped = question
    void startVoice()
    return
  }
  pendingTyped = question
  conductor?.cancel()
  abortChat()
  cancelListening()
  if (!loopRunning()) void loop(epoch)
}
