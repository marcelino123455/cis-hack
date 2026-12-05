import { create } from 'zustand'
import type { VoiceCard } from '@shared/types'
import type { BiChart } from '@shared/bi'
import type { VoiceStatus } from '@shared/voice'

/** Qué está haciendo Vatio ahora mismo. La mascota y el escenario de voz se dibujan a partir de esto. */
export type VoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking'
export type VoiceMood = 'neutral' | 'happy' | 'curious' | 'concerned'

const KEY = 'vatio-voz'
interface Saved { userName: string; voiceId: string | null; muted: boolean }
function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>
    return {
      userName: typeof raw.userName === 'string' ? raw.userName.slice(0, 30) : '',
      voiceId: typeof raw.voiceId === 'string' ? raw.voiceId : null,
      muted: raw.muted === true,
    }
  } catch { return { userName: '', voiceId: null, muted: false } }
}

export interface VoiceState extends Saved {
  /** Modo conversación activo: la mascota está en pantalla. */
  active: boolean
  phase: VoicePhase
  mood: VoiceMood
  /** Respuesta de /api/voice/status (null mientras carga). */
  status: VoiceStatus | null
  /** Lo que se va entendiendo mientras la persona habla (cambia sin parar). */
  interim: string
  /** Última frase completa de la persona. */
  heard: string
  /** Frase que Vatio está diciendo ahora (subtítulo). */
  caption: string
  /** Tarjeta con cifras clave que acompaña lo que dice Vatio. */
  card: VoiceCard | null
  /** Gráficos que Vatio mostró en esta respuesta (diapositivas) y cuál se ve. */
  charts: BiChart[]
  chartIndex: number
  /** Micrófono abierto (false = la persona escribe en vez de hablar). */
  micOn: boolean
  /** Mensaje en lenguaje llano (micrófono bloqueado, voz no disponible…). */
  error: string | null
  /** Preguntas de seguimiento sugeridas tras la última respuesta (máx. 3). */
  suggestions: string[]
  set: (patch: Partial<Omit<VoiceState, 'set' | 'save'>>) => void
  /** Guarda en este navegador el nombre, la voz elegida y si está silenciada. */
  save: (patch: Partial<Saved>) => void
}

export const useVoice = create<VoiceState>((set, get) => ({
  ...load(),
  active: false,
  phase: 'idle',
  mood: 'neutral',
  status: null,
  interim: '',
  heard: '',
  caption: '',
  card: null,
  charts: [],
  chartIndex: 0,
  micOn: true,
  error: null,
  suggestions: [],
  set: (patch) => set(patch),
  save: (patch) => {
    set(patch)
    const { userName, voiceId, muted } = get()
    try { localStorage.setItem(KEY, JSON.stringify({ userName, voiceId, muted })) } catch { /* sin almacenamiento: no pasa nada */ }
  },
}))

/**
 * Niveles de audio 0..1 que el motor actualiza ~60 veces por segundo.
 * `mic`: volumen del micrófono (la persona habla). `out`: volumen de la voz de Vatio (mueve la boca).
 * Se leen dentro de un requestAnimationFrame; NO los metas en estado de React (re-renderizaría 60 veces por segundo).
 */
export const voiceLevel = { mic: 0, out: 0 }
