import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  AlertCircle,
  ArrowUp,
  Keyboard,
  Mic,
  MicOff,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import type { VoiceCard } from '@shared/types'
import type { VoiceStatus } from '@shared/voice'
import { useUI } from '../store'
import { useHud } from '../ui/hud/layout'
import { CHAT_W, EDGE, LEFT_W } from '../ui/hud/model'
import { EQUIP_PANEL_W } from '../ui/hud/EquipmentPanel'
import { cx, useViewport } from '../ui/hud/kit'
import { Mascot } from './Mascot'
import { interrupt, sendTyped, setMicOn, setMuted, stopVoice } from './engine'
import { useVoice, voiceLevel, type VoiceMood, type VoicePhase } from './voiceStore'
import './voice.css'

const INITIAL_SUGGESTIONS: readonly string[] = [
  '¿Cuánto consume el chiller?',
  '¿Dónde se va la plata?',
  '¿Qué debería hacer primero?',
]

const MAP_SUGGESTIONS: readonly string[] = [
  '¿Qué tienda pierde más?',
  'Muéstrame las recomendaciones de Jockey Plaza',
  '¿Cuánto podemos ahorrar en total?',
]

const DEMO_CARD: VoiceCard = {
  title: 'Enfriador principal (Chiller 1)',
  items: [
    { label: 'Consume ahora', value: '89 kW', tone: 'info' },
    { label: 'Costo por hora', value: 'S/ 42', tone: 'warn' },
    { label: 'Ahorro posible', value: 'S/ 17 900', tone: 'save' },
  ],
  note: 'Ahorro anual estimado encendiéndolo 1 hora más tarde cada mañana.',
}

const DEMO_CARD_LONG: VoiceCard = {
  title: 'Consumo fuera de horario',
  items: [
    { label: 'Participación total', value: '33 % de lo medido', tone: 'info' },
    { label: 'Gasto anual estimado', value: 'S/ 121 mil', tone: 'warn' },
    { label: 'Ahorro posible al año', value: 'S/ 24 600 al año', tone: 'save' },
  ],
  note: 'Corresponde a las horas con la tienda cerrada (22:00 a 10:00).',
}

const DEMO_CARD_MIXED: VoiceCard = {
  title: 'Aire acondicionado',
  items: [
    { label: 'Peso en recibo', value: '33 % de lo medido', tone: 'info' },
    { label: 'Pico diario', value: 'S/ 121 mil', tone: 'warn' },
    { label: 'Ahora', value: '89 kW', tone: 'save' },
  ],
}

const DEMO_FOLLOWUPS: string[] = [
  '¿Y si lo prendo más tarde?',
  '¿Qué otro equipo gasta más?',
  '¿Qué debería hacer primero?',
]

const DEMO_VOICES: VoiceStatus = {
  enabled: true,
  tts: true,
  stt: true,
  sampleRate: 24000,
  voice: { id: 'sofia-pe', name: 'Sofía', country: 'PE', gender: 'female', ageGroup: 'adult' },
  voices: [
    { id: 'sofia-pe', name: 'Sofía', country: 'PE', gender: 'female', ageGroup: 'adult' },
    { id: 'mateo-pe', name: 'Mateo', country: 'PE', gender: 'male', ageGroup: 'adult' },
    { id: 'camila-pe', name: 'Camila', country: 'PE', gender: 'female', ageGroup: 'young' },
  ],
}

const DEMO_LISTENING_WORDS = ['quiero', 'saber', 'cuánto', 'consume', 'el', 'chiller']

type DemoPhaseParam = VoicePhase | 'happy'
type DemoCardMode = 'normal' | 'long' | 'mixed'

function parseDemoParams(): {
  enabled: boolean
  fixedPhase: DemoPhaseParam | null
  fixedMood: VoiceMood | null
  cardMode: DemoCardMode
  micErr: boolean
} {
  if (typeof window === 'undefined') {
    return { enabled: false, fixedPhase: null, fixedMood: null, cardMode: 'normal', micErr: false }
  }
  const q = new URLSearchParams(window.location.search)
  const enabled = q.get('voicedemo') === '1'
  const rawPhase = q.get('phase')
  const fixedPhase: DemoPhaseParam | null =
    rawPhase === 'idle' || rawPhase === 'listening' || rawPhase === 'thinking' || rawPhase === 'speaking' || rawPhase === 'happy'
      ? rawPhase
      : null
  const rawMood = q.get('mood')
  const fixedMood: VoiceMood | null =
    rawMood === 'neutral' || rawMood === 'happy' || rawMood === 'curious' || rawMood === 'concerned'
      ? rawMood
      : null
  const rawCard = q.get('card')
  const cardMode: DemoCardMode = rawCard === 'long' ? 'long' : rawCard === 'mixed' ? 'mixed' : 'normal'
  const micErr = q.get('mic') === 'err'
  return { enabled, fixedPhase, fixedMood, cardMode, micErr }
}

/**
 * Mide la altura real del Dock (reloj inferior) en el DOM mediante ResizeObserver
 * para apoyar el escenario de voz exactamente 12 px por encima sin solaparlo nunca.
 */
function useDockHeight(advanced: boolean, onMap: boolean): number {
  const [height, setHeight] = useState<number>(() => (onMap ? 0 : advanced ? 102 : 58))

  useLayoutEffect(() => {
    if (onMap) { setHeight(0); return }
    const dockEl = document.querySelector<HTMLElement>('[aria-label="Reloj del día y mes"], [aria-label="Reloj del día"]')
    if (!dockEl) { setHeight(0); return }

    const update = () => {
      const h = Math.round(dockEl.getBoundingClientRect().height)
      setHeight(h > 0 ? h : 0)
    }

    update()
    const ro = new ResizeObserver(update)
    ro.observe(dockEl)
    return () => ro.disconnect()
  }, [advanced, onMap])

  return height
}

/**
 * Modo demo (`?voicedemo=1` y opcional `&phase=speaking&mood=happy&card=long&mic=err`)
 * para revisar toda la experiencia visual sin necesidad del motor de audio real.
 */
function useVoiceDemo() {
  const active = useVoice((s) => s.active)
  const startedRef = useRef(false)

  useEffect(() => {
    const { enabled, fixedPhase, fixedMood, cardMode, micErr } = parseDemoParams()
    if (!enabled) return

    const demoCard = cardMode === 'long' ? DEMO_CARD_LONG : cardMode === 'mixed' ? DEMO_CARD_MIXED : DEMO_CARD

    const store = useVoice.getState()
    if (!startedRef.current) {
      startedRef.current = true
      store.set({
        active: true,
        status: store.status ?? DEMO_VOICES,
      })
    }

    if (!useVoice.getState().active) return

    if (micErr) {
      useVoice.getState().set({
        phase: 'idle',
        mood: fixedMood ?? 'neutral',
        micOn: false,
        error: 'El micrófono está bloqueado. Actívalo en tu navegador o escribe tu pregunta.',
        caption: '',
        interim: '',
        card: null,
        suggestions: INITIAL_SUGGESTIONS.slice(),
      })
      return
    }

    let stepTimer = 0
    let wordTimer = 0
    let levelRaf = 0

    const applyStep = (step: DemoPhaseParam, moodOverride: VoiceMood | null) => {
      window.clearInterval(wordTimer)
      const s = useVoice.getState()
      if (!s.active) return

      if (step === 'idle') {
        s.set({
          phase: 'idle',
          mood: moodOverride ?? 'neutral',
          micOn: true,
          interim: '',
          heard: '',
          caption: '',
          card: null,
          error: null,
          suggestions: [],
        })
      } else if (step === 'listening') {
        if (fixedPhase) {
          s.set({
            phase: 'listening',
            mood: moodOverride ?? 'curious',
            micOn: true,
            interim: DEMO_LISTENING_WORDS.join(' '),
            caption: '',
            card: null,
            error: null,
          })
        } else {
          let count = 1
          s.set({
            phase: 'listening',
            mood: moodOverride ?? 'curious',
            micOn: true,
            interim: DEMO_LISTENING_WORDS[0],
            caption: '',
            card: null,
            error: null,
          })
          wordTimer = window.setInterval(() => {
            count += 1
            if (count > DEMO_LISTENING_WORDS.length) {
              window.clearInterval(wordTimer)
              return
            }
            useVoice.getState().set({ interim: DEMO_LISTENING_WORDS.slice(0, count).join(' ') })
          }, 460)
        }
      } else if (step === 'thinking') {
        s.set({
          phase: 'thinking',
          mood: moodOverride ?? 'neutral',
          micOn: true,
          heard: DEMO_LISTENING_WORDS.join(' '),
          interim: '',
          caption: '',
          card: null,
          error: null,
        })
      } else if (step === 'speaking') {
        s.set({
          phase: 'speaking',
          mood: moodOverride ?? 'neutral',
          micOn: true,
          heard: DEMO_LISTENING_WORDS.join(' '),
          interim: '',
          caption: 'Claro, vamos al chiller. Consume unos 89 kilovatios ahora.',
          card: demoCard,
          suggestions: DEMO_FOLLOWUPS,
          error: null,
        })
      } else {
        s.set({
          phase: 'speaking',
          mood: moodOverride ?? 'happy',
          micOn: true,
          heard: DEMO_LISTENING_WORDS.join(' '),
          interim: '',
          caption: 'Si lo enciendes una hora más tarde podrías ahorrar S/ 17 900 al año.',
          card: demoCard,
          suggestions: DEMO_FOLLOWUPS,
          error: null,
        })
      }
    }

    const sequence: DemoPhaseParam[] = ['idle', 'listening', 'thinking', 'speaking', 'happy']
    let idx = 0

    if (fixedPhase) {
      applyStep(fixedPhase, fixedMood)
    } else {
      applyStep(sequence[idx], fixedMood)
      stepTimer = window.setInterval(() => {
        if (!useVoice.getState().active) {
          window.clearInterval(stepTimer)
          return
        }
        idx = (idx + 1) % sequence.length
        applyStep(sequence[idx], fixedMood)
      }, 3500)
    }

    // Senoidal irregular para simular voiceLevel.mic / voiceLevel.out
    const startT = performance.now()
    const animateLevel = (now: number) => {
      const t = (now - startT) / 1000
      const phase = useVoice.getState().phase
      if (phase === 'listening') {
        const wave = 0.36 + 0.3 * Math.sin(t * 5.2) + 0.2 * Math.sin(t * 11.7) + 0.14 * Math.cos(t * 2.9)
        voiceLevel.mic = Math.max(0.05, Math.min(1, wave))
        voiceLevel.out = 0
      } else if (phase === 'speaking') {
        const syllabic = Math.max(0, Math.sin(t * 7.8) * 0.5 + Math.sin(t * 13.4 + 0.8) * 0.32 + 0.44)
        const pauseGate = Math.sin(t * 1.9) > -0.68 ? 1 : 0.12
        voiceLevel.out = Math.max(0.04, Math.min(1, syllabic * pauseGate))
        voiceLevel.mic = 0
      } else {
        voiceLevel.mic = 0
        voiceLevel.out = 0
      }
      levelRaf = requestAnimationFrame(animateLevel)
    }
    levelRaf = requestAnimationFrame(animateLevel)

    return () => {
      window.clearInterval(stepTimer)
      window.clearInterval(wordTimer)
      cancelAnimationFrame(levelRaf)
      voiceLevel.mic = 0
      voiceLevel.out = 0
    }
  }, [active])
}

/** Colores sobrios por tono: info (defecto) = azul frío, save = volt/verde, warn = ámbar SOLO en el valor. */
const CARD_TONE_CLASS: Record<'save' | 'warn' | 'info', string> = {
  info: 'text-cool',
  save: 'text-volt',
  warn: 'text-warn',
}

/** Tipografía por tramos según la longitud de la cifra (sin recortes ni «…»). */
function valueSizeClass(value: string, vertical: boolean): string {
  const len = value.trim().length
  if (len <= 8) return vertical ? 'text-[17px] leading-[1.15]' : 'text-[18.5px] sm:text-[20px] leading-[1.12]'
  if (len <= 14) return vertical ? 'text-[15px] leading-[1.2]' : 'text-[15px] sm:text-[16px] leading-[1.18]'
  return 'text-[13px] sm:text-[13.5px] leading-[1.28]'
}

function CardPanel({
  card,
  stacked,
  compact,
  onClose,
}: {
  card: VoiceCard
  stacked: boolean
  compact: boolean
  onClose: () => void
}) {
  const reduced = useReducedMotion()
  const items = card.items.slice(0, 3)
  const hasSave = items.some((it) => it.tone === 'save')

  const lengths = items.map((it) => it.value.trim().length)
  const longCount = lengths.filter((n) => n >= 10).length
  const veryLongCount = lengths.filter((n) => n > 14).length
  const totalChars = lengths.reduce((a, b) => a + b, 0)

  // Con 3 celdas muy largas (o espacio angosto con 3 cifras), pasa a lista vertical:
  // etiqueta a la izquierda, valor a la derecha, sin recortar ni usar «…».
  const useVerticalList =
    items.length >= 3 &&
    (veryLongCount >= 2 ||
      (veryLongCount >= 1 && (longCount >= 2 || totalChars >= 30 || stacked || compact)) ||
      (longCount >= 3 && totalChars >= 32) ||
      (compact && totalChars >= 18) ||
      (stacked && totalChars >= 24))

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      data-save={hasSave ? 'true' : 'false'}
      className="vatio-card-surface pointer-events-auto min-h-[104px] w-full px-3.5 py-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 break-words text-[12.5px] font-medium leading-snug tracking-[-0.005em] text-ink-2">
          {card.title}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar tarjeta de cifras"
          title="Cerrar tarjeta"
          className="grid h-6 w-6 shrink-0 place-items-center rounded-[8px] text-ink-3 transition-colors hover:bg-white/[0.08] hover:text-ink"
        >
          <X size={13} />
        </button>
      </div>

      {useVerticalList ? (
        <div className="mt-2 flex flex-col gap-1.5">
          {items.map((item, index) => (
            <motion.div
              key={`${item.label}-${item.value}`}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: reduced ? 0 : index * 0.04, ease: [0.22, 1, 0.36, 1] }}
              className="flex min-w-0 items-baseline justify-between gap-3 rounded-[10px] bg-white/[0.035] px-3 py-2 shadow-[0_0_0_1px_rgba(255,255,255,0.055)_inset]"
            >
              <div className="min-w-0 flex-1 text-[12px] leading-snug text-ink-2 [overflow-wrap:anywhere]">
                {item.label}
              </div>
              <div
                className={cx(
                  'num min-w-0 max-w-[60%] text-right font-semibold tracking-[-0.025em] [overflow-wrap:anywhere]',
                  valueSizeClass(item.value, true),
                  CARD_TONE_CLASS[item.tone ?? 'info'],
                )}
              >
                {item.value}
              </div>
            </motion.div>
          ))}
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {items.map((item, index) => {
            const len = item.value.trim().length
            return (
              <motion.div
                key={`${item.label}-${item.value}`}
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: reduced ? 0 : index * 0.05, ease: [0.22, 1, 0.36, 1] }}
                className={cx(
                  'flex min-w-0 flex-col justify-between rounded-[11px] bg-white/[0.035] px-2.5 py-2 shadow-[0_0_0_1px_rgba(255,255,255,0.055)_inset]',
                  len > 14 ? 'flex-[1.45_1_130px]' : 'flex-[1_1_96px]',
                )}
              >
                <div className="min-w-0 text-[11.5px] leading-snug text-ink-2 [overflow-wrap:anywhere]">
                  {item.label}
                </div>
                <div
                  className={cx(
                    'num mt-1.5 min-w-0 font-semibold tracking-[-0.03em] [overflow-wrap:anywhere]',
                    valueSizeClass(item.value, false),
                    CARD_TONE_CLASS[item.tone ?? 'info'],
                  )}
                >
                  {item.value}
                </div>
              </motion.div>
            )
          })}
        </div>
      )}

      {card.note && <p className="mt-2 text-[12px] leading-snug text-ink-2/90">{card.note}</p>}
    </motion.div>
  )
}

function ControlButton({
  label,
  title,
  onClick,
  active,
  pressed,
  disabled,
  danger,
  pulse,
  children,
}: {
  label: string
  title?: string
  onClick: () => void
  active?: boolean
  pressed?: boolean
  disabled?: boolean
  danger?: boolean
  pulse?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={title ?? label}
      className={cx(
        'grid h-8 w-8 shrink-0 place-items-center rounded-[10px] transition-colors duration-150',
        disabled
          ? 'cursor-not-allowed text-ink-3/50'
          : danger
            ? 'text-ink-2 hover:bg-hot/15 hover:text-hot active:scale-95'
            : pulse
              ? 'vatio-mic-invite bg-volt/16 text-volt active:scale-95'
              : active
                ? 'bg-volt/16 text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.36)_inset] active:scale-95'
                : 'text-ink-2 hover:bg-white/[0.08] hover:text-ink active:scale-95',
      )}
    >
      {children}
    </button>
  )
}

export function VoiceStage() {
  useVoiceDemo()
  const active = useVoice((s) => s.active)

  return (
    <AnimatePresence>
      {active && <VoiceStageContent key="voice-stage" />}
    </AnimatePresence>
  )
}

function VoiceStageContent() {
  const phase = useVoice((s) => s.phase)
  const mood = useVoice((s) => s.mood)
  const status = useVoice((s) => s.status)
  const interim = useVoice((s) => s.interim)
  const heard = useVoice((s) => s.heard)
  const caption = useVoice((s) => s.caption)
  const card = useVoice((s) => s.card)
  const micOn = useVoice((s) => s.micOn)
  const error = useVoice((s) => s.error)
  const suggestions = useVoice((s) => s.suggestions)
  const userName = useVoice((s) => s.userName)
  const voiceId = useVoice((s) => s.voiceId)
  const muted = useVoice((s) => s.muted)
  const setVoice = useVoice((s) => s.set)
  const saveVoice = useVoice((s) => s.save)

  const { w } = useViewport()
  const screen = useUI((s) => s.screen)
  const onMap = screen === 'map'
  const leftOpen = useHud((s) => s.leftOpen)
  const advanced = useHud((s) => s.advanced)
  const chatOpen = useUI((s) => s.chatOpen)
  const selectedId = useUI((s) => s.selectedId)
  const reduced = useReducedMotion()
  const dockH = useDockHeight(advanced, onMap)

  const [typingManual, setTypingManual] = useState(false)
  const [draft, setDraft] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [expiredHappyCard, setExpiredHappyCard] = useState<VoiceCard | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const settingsRef = useRef<HTMLDivElement>(null)

  const voiceDisabled = status !== null && status.enabled === false
  const micUnavailable = Boolean(error && !micOn) || voiceDisabled
  const typingOpen = typingManual || !micOn || micUnavailable

  // Estado de reposo tras 2 intentos sin voz (`phase === 'idle'` con `micOn`):
  // la mascota invita («Toca para hablar») y el micrófono de la barra pulsa suave.
  const isRestingMic = status !== null && phase === 'idle' && micOn && !voiceDisabled && !error

  // Si falla el micrófono (`error` + `micOn: false`), enfoca automáticamente el campo de texto
  useEffect(() => {
    if (!micUnavailable) return
    const t = window.setTimeout(() => inputRef.current?.focus(), 60)
    return () => window.clearTimeout(t)
  }, [micUnavailable, error])

  // Sonrisa breve automática cuando aparece una tarjeta con ahorro y el mood es neutro
  const hasSaveCard = Boolean(card?.items.some((i) => i.tone === 'save'))
  const autoHappy = hasSaveCard && card !== expiredHappyCard
  useEffect(() => {
    if (!card || !hasSaveCard) return
    const t = window.setTimeout(() => setExpiredHappyCard(card), 3200)
    return () => window.clearTimeout(t)
  }, [card, hasSaveCard])

  // Cierra popover de ajustes al tocar fuera
  useEffect(() => {
    if (!settingsOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [settingsOpen])

  const effectiveMood: VoiceMood = mood !== 'neutral' ? mood : autoHappy ? 'happy' : 'neutral'

  const visibleSuggestions = useMemo(() => {
    if (phase === 'speaking') return []
    if (suggestions.length > 0) return suggestions.slice(0, 3)
    if (phase === 'idle' && !caption && !heard) return onMap ? MAP_SUGGESTIONS : INITIAL_SUGGESTIONS
    return []
  }, [phase, suggestions, caption, heard, onMap])

  // Posicionamiento centrado en el espacio LIBRE entre paneles abiertos, justo encima del Dock (o al borde en el mapa)
  const rawLeft = !onMap && leftOpen ? EDGE + LEFT_W + EDGE : EDGE
  const rawRight = chatOpen ? CHAT_W + EDGE * 2 : !onMap && selectedId ? EQUIP_PANEL_W + EDGE * 2 : EDGE
  const rawFreeW = w - rawLeft - rawRight
  // En pantallas muy pequeñas donde un panel lateral ocupa casi todo el ancho, evita colapsar el escenario
  const stageLeft = rawFreeW >= 260 ? rawLeft : EDGE
  const stageRight = rawFreeW >= 260 ? rawRight : EDGE
  const freeW = Math.max(260, w - stageLeft - stageRight)
  const stageBottom = dockH > 0 ? EDGE + dockH + 12 : EDGE

  // Si el espacio libre es < 420 px (pantallas angostas o móvil), se apila
  const stacked = freeW < 420
  const compactCard = !stacked && freeW < 480

  // Mascota más grande y con presencia: 92–104 px en escritorio, 72 px en <1100 px, 56 px en móvil/apilado
  const mascotSize = stacked ? 56 : w < 1100 || freeW < 520 ? 72 : 100

  const handleMascotClick = () => {
    if (voiceDisabled) {
      setTypingManual(true)
      window.setTimeout(() => inputRef.current?.focus(), 40)
      return
    }
    if (phase === 'speaking') {
      interrupt()
    } else if (phase === 'idle' || !micOn) {
      setMicOn(true)
    }
  }

  const handleMicButtonClick = () => {
    if (isRestingMic) {
      // En reposo con micOn=true, tocar el micrófono reanuda la escucha de inmediato
      setMicOn(true)
      return
    }
    setMicOn(!micOn)
  }

  const mascotLabel = voiceDisabled
    ? 'Vatio en modo escritura'
    : phase === 'speaking'
      ? 'Interrumpir a Vatio'
      : phase === 'listening'
        ? 'Vatio te está escuchando'
        : phase === 'thinking'
          ? 'Vatio está revisando los datos'
          : 'Toca para hablar con Vatio'

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const clean = draft.trim()
    if (!clean) return
    sendTyped(clean)
    setDraft('')
  }

  const handleStageKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (settingsOpen) setSettingsOpen(false)
      else stopVoice()
    }
  }

  const openKeyboardAndFocus = () => {
    setTypingManual(true)
    window.setTimeout(() => inputRef.current?.focus(), 40)
  }

  const idlePrompt = userName.trim()
    ? `${userName.trim()}, pregúntame lo que quieras de tu tienda`
    : 'Pregúntame lo que quieras de tu tienda'

  const noticeText = voiceDisabled
    ? status?.reason?.trim() || 'La voz no está disponible ahora. Puedes escribir tu pregunta.'
    : error

  const voices = status?.voices ?? []
  const selectedVoiceId = voiceId ?? status?.voice?.id ?? ''

  // Subtítulo activo con clave estable para transición suave sin parpadeo
  const subtitleKey =
    phase === 'speaking'
      ? `speak-${caption}`
      : phase === 'listening'
        ? 'listen'
        : phase === 'thinking'
          ? 'think'
          : `idle-${caption || 'prompt'}`

  const controlsBar = (
    <div className="relative flex items-center justify-between gap-1 border-t border-white/[0.07] pt-2">
      <div className="flex items-center gap-1">
        <ControlButton
          label={
            isRestingMic
              ? 'Toca para volver a escuchar'
              : micOn
                ? 'Apagar micrófono'
                : 'Encender micrófono'
          }
          title={
            voiceDisabled
              ? status?.reason ?? 'Micrófono no disponible'
              : isRestingMic
                ? 'Toca para hablar de nuevo'
                : micOn
                  ? 'Apagar micrófono'
                  : 'Encender micrófono'
          }
          active={micOn && !voiceDisabled && phase === 'listening'}
          pulse={isRestingMic}
          pressed={micOn && !voiceDisabled}
          disabled={voiceDisabled}
          onClick={handleMicButtonClick}
        >
          {micOn && !voiceDisabled ? <Mic size={15} /> : <MicOff size={15} />}
        </ControlButton>

        <ControlButton
          label={muted ? 'Activar voz de Vatio' : 'Silenciar voz de Vatio'}
          title={muted ? 'Activar voz de Vatio' : 'Silenciar voz (los subtítulos siguen)'}
          active={muted}
          pressed={muted}
          onClick={() => setMuted(!muted)}
        >
          {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </ControlButton>

        <ControlButton
          label={typingOpen ? 'Ocultar campo de texto' : 'Escribir pregunta'}
          title="Escribir tu pregunta"
          active={typingOpen}
          pressed={typingOpen}
          onClick={() => {
            if (typingOpen && micOn && !micUnavailable) {
              setTypingManual(false)
            } else {
              openKeyboardAndFocus()
            }
          }}
        >
          <Keyboard size={15} />
        </ControlButton>

        <div ref={settingsRef} className="relative">
          <ControlButton
            label="Ajustes de voz"
            title="Tu nombre y voz de Vatio"
            active={settingsOpen}
            pressed={settingsOpen}
            onClick={() => setSettingsOpen((o) => !o)}
          >
            <SlidersHorizontal size={15} />
          </ControlButton>

          <AnimatePresence>
            {settingsOpen && (
              <motion.div
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                role="dialog"
                aria-label="Ajustes de conversación"
                className="hud-panel absolute bottom-full left-0 z-40 mb-2.5 w-[252px] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-ink">Ajustes</span>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    aria-label="Cerrar ajustes"
                    className="grid h-6 w-6 place-items-center rounded-[7px] text-ink-3 hover:bg-white/[0.08] hover:text-ink"
                  >
                    <X size={13} />
                  </button>
                </div>

                <label className="mt-3 block">
                  <span className="block text-[12px] text-ink-2">Tu nombre (opcional)</span>
                  <input
                    type="text"
                    value={userName}
                    maxLength={30}
                    placeholder="Ej. Ana"
                    onChange={(e) => saveVoice({ userName: e.target.value.slice(0, 30) })}
                    className="mt-1.5 h-9 w-full rounded-[10px] bg-white/[0.05] px-2.5 text-[13px] text-ink placeholder:text-ink-3 shadow-[0_0_0_1px_rgba(255,255,255,0.09)_inset] focus:bg-white/[0.08]"
                  />
                </label>

                <div className="mt-3">
                  <span className="block text-[12px] text-ink-2">Voz de Vatio</span>
                  {voices.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Elegir voz de Vatio">
                      {voices.map((v) => {
                        const chosen = v.id === selectedVoiceId
                        return (
                          <button
                            key={v.id}
                            type="button"
                            role="radio"
                            aria-checked={chosen}
                            onClick={() => saveVoice({ voiceId: v.id })}
                            className={cx(
                              'inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-medium transition-colors',
                              chosen
                                ? 'bg-volt/16 text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.4)_inset]'
                                : 'bg-white/[0.045] text-ink-2 shadow-[0_0_0_1px_rgba(255,255,255,0.07)_inset] hover:bg-white/[0.08] hover:text-ink',
                            )}
                          >
                            <span>{v.name}</span>
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="mt-1 text-[12px] text-ink-3">Se usará la voz predeterminada.</p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <ControlButton label="Cerrar modo voz" title="Cerrar (Esc)" danger onClick={stopVoice}>
        <X size={15} />
      </ControlButton>
    </div>
  )

  const bubbleContent = (
    <div
      data-phase={phase}
      className="vatio-bubble-surface pointer-events-auto flex w-full flex-col gap-2.5 px-4 pb-2.5 pt-3.5"
    >
      {/* Área de subtítulos: 14.5–15 px, interlineado cómodo, altura estable, transición sin parpadeo */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="relative flex min-h-[48px] items-center text-[14.5px] leading-[1.5] sm:text-[15px]"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {phase === 'speaking' ? (
            <motion.p
              key={subtitleKey}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="clamp-3 w-full font-medium tracking-[-0.01em] text-ink"
            >
              {caption || '…'}
            </motion.p>
          ) : phase === 'listening' ? (
            <motion.p
              key={subtitleKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="w-full text-ink-2"
            >
              {interim ? (
                <>
                  <span className="text-ink">{interim}</span>
                  <span aria-hidden="true" className="vatio-cursor" />
                </>
              ) : (
                <>
                  <span>Te escucho…</span>
                  <span aria-hidden="true" className="vatio-cursor" />
                </>
              )}
            </motion.p>
          ) : phase === 'thinking' ? (
            <motion.div
              key={subtitleKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="flex w-full items-center gap-2 text-ink-2"
            >
              <span>Déjame ver</span>
              <span aria-hidden="true" className="vatio-think-dots inline-flex items-center gap-1 pt-0.5">
                <span />
                <span />
                <span />
              </span>
            </motion.div>
          ) : (
            <motion.p
              key={subtitleKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className={cx('w-full', caption ? 'clamp-2 text-ink' : 'text-ink-2')}
            >
              {caption || idlePrompt}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {/* Aviso discreto integrado si falló el micrófono o la voz */}
      <AnimatePresence initial={false}>
        {noticeText && (
          <motion.div
            key="notice"
            initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-[10px] bg-white/[0.04] px-2.5 py-1.5 text-[12px] leading-snug text-ink-2 shadow-[0_0_0_1px_rgba(255,255,255,0.06)_inset]"
            >
              <span className="flex min-w-0 items-center gap-2">
                {micUnavailable ? (
                  <MicOff size={13} className="shrink-0 text-warn/85" aria-hidden="true" />
                ) : (
                  <AlertCircle size={13} className="shrink-0 text-warn/85" aria-hidden="true" />
                )}
                <span className="min-w-0">{noticeText}</span>
              </span>
              {!typingOpen && (
                <button
                  type="button"
                  onClick={openKeyboardAndFocus}
                  className="shrink-0 rounded-[7px] bg-white/[0.08] px-2 py-0.5 text-[11.5px] font-medium text-ink transition-colors hover:bg-white/[0.14]"
                >
                  Escribir
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Campo de texto cuando el teclado está abierto, mic apagado, error de mic o voz deshabilitada */}
      <AnimatePresence initial={false}>
        {typingOpen && (
          <motion.form
            key="typed-form"
            initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onSubmit={handleSubmit}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-1.5 rounded-[12px] bg-white/[0.055] p-1 pl-3 shadow-[0_0_0_1px_rgba(255,255,255,0.09)_inset] focus-within:shadow-[0_0_0_1.5px_rgba(200,243,60,0.48)_inset]">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Escribe tu pregunta"
                aria-label="Escribe tu pregunta para Vatio"
                className="h-8 min-w-0 flex-1 bg-transparent text-[13.5px] text-ink placeholder:text-ink-3 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Enviar pregunta"
                title="Enviar (Enter)"
                className={cx(
                  'grid h-7 w-7 shrink-0 place-items-center rounded-[9px] transition-all',
                  draft.trim()
                    ? 'bg-volt text-[#0b1104] hover:brightness-105 active:scale-95'
                    : 'cursor-not-allowed bg-white/[0.06] text-ink-3',
                )}
              >
                <ArrowUp size={14} strokeWidth={2.4} />
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Barra mínima de controles */}
      {controlsBar}
    </div>
  )

  const suggestionChips =
    visibleSuggestions.length > 0 ? (
      <motion.div
        layout="position"
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
        transition={{ duration: 0.2 }}
        className="pointer-events-auto flex flex-wrap gap-1.5"
        aria-label="Preguntas sugeridas"
      >
        {visibleSuggestions.map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => sendTyped(text)}
            className="hud-pill max-w-full truncate px-3 py-1.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-white/[0.1] hover:text-ink active:scale-[0.98]"
          >
            {text}
          </button>
        ))}
      </motion.div>
    ) : null

  const mascotButton = (
    <motion.button
      type="button"
      onClick={handleMascotClick}
      aria-label={mascotLabel}
      title={mascotLabel}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 26, scale: 0.78 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.84 }}
      transition={reduced ? { duration: 0.16 } : { type: 'spring', stiffness: 400, damping: 26, mass: 0.85 }}
      whileTap={reduced ? undefined : { scale: 0.94 }}
      className="group pointer-events-auto relative flex shrink-0 flex-col items-center rounded-2xl p-0.5 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
    >
      <Mascot size={mascotSize} phase={phase} mood={effectiveMood} inviting={isRestingMic} />
      <AnimatePresence>
        {isRestingMic && !stacked && (
          <motion.span
            key="invite-pill"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
            transition={{ duration: 0.18 }}
            className="mt-1 whitespace-nowrap rounded-full bg-[#090d14]/92 px-2.5 py-0.5 text-[11px] font-medium text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.42)_inset,0_8px_18px_-8px_rgba(0,0,0,0.9)] transition-colors group-hover:bg-volt/16"
          >
            Toca para hablar
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  )

  return (
    <motion.section
      aria-label="Conversación por voz con Vatio"
      onKeyDown={handleStageKeyDown}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="pointer-events-none absolute z-30 flex justify-center transition-[left,right,bottom] duration-300 ease-out"
      style={{ left: stageLeft, right: stageRight, bottom: stageBottom }}
    >
      <div className="w-full max-w-[640px]">
        {stacked ? (
          /* Espacio libre < 420 px (móvil o pantalla angosta): mascota pequeña arriba a la izquierda de la burbuja */
          <div className="flex flex-col gap-2">
            <AnimatePresence mode="wait">
              {card && <CardPanel key={`card-m-${card.title}`} card={card} stacked compact={false} onClose={() => setVoice({ card: null })} />}
            </AnimatePresence>
            <div className="flex items-end gap-2.5">
              {mascotButton}
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                {isRestingMic && (
                  <button
                    type="button"
                    onClick={() => setMicOn(true)}
                    className="pointer-events-auto self-start rounded-full bg-[#090d14]/92 px-2.5 py-1 text-[11.5px] font-medium text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.42)_inset,0_8px_18px_-8px_rgba(0,0,0,0.9)]"
                  >
                    Toca para hablar
                  </button>
                )}
                <AnimatePresence>{suggestionChips}</AnimatePresence>
              </div>
            </div>
            {bubbleContent}
          </div>
        ) : (
          /* Escritorio (espacio libre ≥ 420 px): mascota a la izquierda alineada abajo; tarjeta y sugerencias encima de la burbuja */
          <div className="flex items-end gap-3.5">
            {mascotButton}
            <motion.div
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
              transition={{ duration: 0.24, delay: reduced ? 0 : 0.04, ease: [0.22, 1, 0.36, 1] }}
              className="flex min-w-0 flex-1 flex-col gap-2"
            >
              <AnimatePresence mode="wait">
                {card && <CardPanel key={`card-d-${card.title}`} card={card} stacked={false} compact={compactCard} onClose={() => setVoice({ card: null })} />}
              </AnimatePresence>
              <AnimatePresence>{suggestionChips}</AnimatePresence>
              {bubbleContent}
            </motion.div>
          </div>
        )}
      </div>
    </motion.section>
  )
}
