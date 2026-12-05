import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX, KeyboardEvent } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowUp,
  ArrowUpRight,
  CircleAlert,
  LoaderCircle,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { useUI } from '../../store'
import { selectMonth, useDataset } from '../../data/useDataset'
import { monthLongLabel } from '@shared/months'
import { EXPLAIN_SIMPLER } from '@shared/chatPrompts'
import { findingTitle } from '@shared/findingCopy'
import { Chip, Disclosure } from '../hud/kit'
import { plainShort } from '../plainNames'
import { useChatStore } from './chatStore'
import { useVoice } from '../../voice/voiceStore'
import type { ChatMessage, ChatToolChip } from './chatStore'
import { abortChat, chatBusy, sendChat } from './session'
import { ChatChart } from './ChatChart'
import { ChatMarkdown } from './markdown'

const STARTER_QUESTIONS_SITE: readonly string[] = [
  '¿Dónde gastamos más?',
  '¿Y si enciendo el aire más tarde?',
  '¿Qué hago primero?',
]

const STARTER_QUESTIONS_MAP: readonly string[] = [
  '¿Qué tienda pierde más?',
  'Ver recomendaciones de Jockey Plaza',
  '¿Cuánto podemos ahorrar en total?',
]

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

function VatioAvatar(): JSX.Element {
  return (
    <div
      className="relative grid h-7 w-7 shrink-0 place-items-center rounded-[9px] border border-volt/35 bg-volt-fill/20"
      aria-hidden="true"
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
        <path
          d="M9.4 1.8 3.6 8.9h3.9l-.9 5.3 5.8-7.1H8.5l.9-5.3Z"
          fill="var(--color-volt)"
          stroke="var(--color-volt)"
          strokeWidth="0.6"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  )
}

/** Línea única y discreta del estado de consulta de datos, sin nombres técnicos de herramientas. */
function ToolStatusLine({ tools }: { tools: ChatToolChip[] }): JSX.Element | null {
  const running = tools.some((t) => t.status === 'running')
  const hasError = tools.length > 0 && tools.every((t) => t.status === 'error')
  if (!running && !hasError) return null

  return (
    <div role="status" className="inline-flex items-center gap-2 text-[14px] leading-snug text-ink-2">
      {running ? (
        <>
          <LoaderCircle size={15} className="shrink-0 animate-spin text-volt" aria-hidden="true" />
          <span>Consultando datos…</span>
        </>
      ) : (
        <>
          <CircleAlert size={15} className="shrink-0 text-warn" aria-hidden="true" />
          <span>No se pudieron leer los datos.</span>
        </>
      )}
    </div>
  )
}

/** Etiqueta del gráfico. Acepta también las variantes que a veces escribe el modelo: [[grafico:id]] o [grafico:id]. */
const CHART_TAG = /<grafico\s+id="([^"]+)"\s*\/?>|\[\[?\s*grafico\s*[:=]\s*"?([\w-]+)"?\s*\]\]?/gi

// La frase compartida conserva todo el cálculo en el historial. En el chat se pliegan los importes de partida y llegada.
function billAnswerDetails(content: string) {
  const amounts = content.match(/(\bel recibo (?:subió|bajó) S\/[^\n(]+) \((S\/[^()]+ → S\/[^()]+)\)/)
  if (!amounts || (content.match(/S\//g)?.length ?? 0) <= 3) return { text: content }
  const summary = content.replace(amounts[0], amounts[1])
  const mixed = summary.match(/(Mezcla de causas: [^\n.]+), potencia ([^\n.]+) y otros cargos ([^\n.]+)\./)
  return {
    text: mixed ? summary.replace(mixed[0], `${mixed[1]}.`) : summary,
    totals: amounts[2],
    otherChanges: mixed ? `Cargo por potencia ${mixed[2]}. Peajes y otros cargos ${mixed[3]}.` : undefined,
  }
}

/** Texto del asistente con los gráficos en su lugar: cada <grafico id="REF"/> se reemplaza por su gráfico.
 *  Los gráficos que el texto no ubica van al final. Mientras llega el texto, se oculta una etiqueta a medio escribir. */
function MessageBody({ message }: { message: ChatMessage }): JSX.Element {
  const streaming = Boolean(message.streaming)
  const charts = message.charts ?? []
  const { text, totals, otherChanges } = billAnswerDetails(streaming ? message.content.replace(/(<g[^>]*|\[\[?\s*g[^\]]*)$/i, '') : message.content)
  const parts: (string | { ref: string })[] = []
  const placed = new Set<string>()
  let last = 0
  for (const m of text.matchAll(CHART_TAG)) {
    parts.push(text.slice(last, m.index))
    const ref = m[1] ?? m[2]
    if (charts.some((c) => c.ref === ref) && !placed.has(ref)) { parts.push({ ref }); placed.add(ref) }
    last = (m.index ?? 0) + m[0].length
  }
  parts.push(text.slice(last))
  // Mientras se escribe, un gráfico espera a que llegue su etiqueta en el texto (así nunca aparece antes que su párrafo).
  const leftovers = streaming ? [] : charts.filter((c) => !c.ref || !placed.has(c.ref))
  return (
    <>
      {parts.map((part, i) => typeof part === 'string'
        ? part.trim() && <ChatMarkdown key={i} content={part} streaming={streaming && i === parts.length - 1} />
        : <ChatChart key={part.ref} chart={charts.find((c) => c.ref === part.ref)!.chart} />)}
      {leftovers.map((c, i) => <ChatChart key={c.ref ?? `extra-${i}`} chart={c.chart} />)}
      {totals && !streaming && (
        <Disclosure label="Ver más detalle">
          <p>Importe del recibo de cada mes</p>
          <ChatMarkdown content={[totals, otherChanges].filter(Boolean).join('\n')} />
        </Disclosure>
      )}
    </>
  )
}

interface MessageItemProps {
  message: ChatMessage
  isLast: boolean
  isLatestCompleted: boolean
  streamingGlobal: boolean
  onSuggestionClick: (question: string) => void
  onRetry: (failedAssistantId: string) => void
}

function MessageItem({
  message,
  isLast,
  isLatestCompleted,
  streamingGlobal,
  onSuggestionClick,
  onRetry,
}: MessageItemProps): JSX.Element {
  const offlineMode = useDataset((s) => s.llm === 'offline')
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[84%] rounded-2xl rounded-br-[6px] [background:var(--gradient-zeia)] px-3.5 py-2 text-[15px] leading-[1.48] text-[#0f171b]">
          <span className="sr-only">Tú. </span>{message.content}
        </div>
      </div>
    )
  }

  // Mientras no llega texto y no hay una consulta en curso, se avisa qué está haciendo Vatio
  // (antes de consultar: pensando; después de consultar: analizando lo que leyó). Evita la burbuja vacía.
  const toolRunning = message.tools.some((t) => t.status === 'running')
  const showThinking =
    Boolean(message.streaming) &&
    message.content.length === 0 &&
    !toolRunning &&
    !message.error
  const thinkingLabel = message.tools.length === 0 ? 'Vatio está pensando…' : 'Vatio está analizando los datos…'

  const suggestions = message.suggestions.slice(0, 3)
  const stopped = !message.streaming && !message.completed && !message.error
  const sources = message.completed && !message.error ? [
    ...new Set(message.tools.flatMap(({ source, status }) => status === 'ok' && source ? [source] : [])),
  ] : []

  return (
    <div className="mr-3 space-y-2 rounded-2xl rounded-bl-[6px] border border-line bg-panel-solid px-3.5 py-2.5">
      <span className="sr-only">Vatio. </span>
      <ToolStatusLine tools={message.tools} />

      {showThinking && (
        <div role="status" className="inline-flex items-center gap-1.5 text-[14px] text-ink-3">
          <LoaderCircle className="h-3 w-3 animate-spin text-volt" aria-hidden="true" />
          <span>{thinkingLabel}</span>
        </div>
      )}

      {(message.content.length > 0 || (message.streaming && !showThinking)) && (
        <MessageBody message={message} />
      )}

      {message.error && (
        <div
          role="alert"
          className="rounded-xl border border-warn/25 bg-warn/10 p-3 text-[14px] leading-[1.5] text-ink"
        >
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-ink/95">{message.error}</p>
              <button
                type="button"
                disabled={streamingGlobal}
                onClick={() => onRetry(message.id)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-ink/8 px-2.5 py-1 text-[14px] font-medium text-ink transition-colors hover:border-volt/50 hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reintentar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {stopped && (
        <p className="text-[14px] text-ink-2">
          Respuesta detenida.
          {' '}
          <button type="button" className="min-h-11 underline" disabled={streamingGlobal} onClick={() => onRetry(message.id)}>Reintentar</button>
        </p>
      )}

      {sources.length > 0 && (
        <Disclosure label={`Ver fuentes (${sources.length})`}>
          <ul className="list-disc space-y-1 pl-4 [overflow-wrap:anywhere]">
            {sources.map((source) => <li key={source}>{source}</li>)}
          </ul>
          <p className="mt-2">
            {sources.every((source) => /^(?:Recibos? de luz|Medidores? )/.test(source))
              ? 'Las cifras salen de los recibos y medidores de tu tienda.'
              : 'Estas son las fuentes que consultó Vatio para responder.'}
          </p>
        </Disclosure>
      )}

      {/* Sin modelo (modo local) no puede reformular: ofrecerlo sería prometer algo que no ocurre. */}
      {isLatestCompleted && !offlineMode && (
        <button
          type="button"
          disabled={streamingGlobal}
          onClick={() => onSuggestionClick(EXPLAIN_SIMPLER)}
          className="inline-flex min-h-11 max-w-full cursor-pointer items-center rounded-full px-2.5 py-1 text-left text-[13px] leading-snug text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt disabled:cursor-not-allowed disabled:opacity-50"
        >
          {EXPLAIN_SIMPLER}
        </button>
      )}

      {isLast && message.completed && suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {suggestions.map((item) => (
            <button
              key={item}
              type="button"
              disabled={streamingGlobal}
              onClick={() => onSuggestionClick(item)}
              className="group inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full border border-line-strong bg-ink/5 px-2.5 py-1 text-left text-[14px] leading-snug text-ink-2 transition-colors hover:border-volt/45 hover:bg-volt-fill/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{item}</span>
              <ArrowUpRight
                className="h-3 w-3 shrink-0 text-ink-3 transition-transform group-hover:translate-x-[1px] group-hover:-translate-y-[1px] group-hover:text-volt"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ChatDrawer(): JSX.Element {
  const reducedMotion = useReducedMotion()
  const screen = useUI((s) => s.screen)
  const chatOpen = useUI((s) => s.chatOpen)
  // En modo voz el chat escrito se oculta: su columna la usan los gráficos que Vatio va explicando.
  const voiceActive = useVoice((s) => s.active)
  const setChatOpen = useUI((s) => s.setChatOpen)
  const selectedId = useUI((s) => s.selectedId)
  const activeFindingId = useUI((s) => s.activeFindingId)
  const month = useUI((s) => s.month)

  const llm = useDataset((s) => s.llm)
  const status = useDataset((s) => s.status)
  const byId = useDataset((s) => s.byId)
  const findings = useDataset((s) => s.findings)

  const messages = useChatStore((s) => s.messages)
  const streaming = useChatStore((s) => s.streaming)
  const clearMessages = useChatStore((s) => s.clear)

  const [draft, setDraft] = useState('')
  const visible = chatOpen && !voiceActive
  const onMap = screen === 'map'
  const waitingForSite = !onMap && (status === 'idle' || status === 'loading')

  const sendMessageRef = useRef<((text: string) => Promise<void>) | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const stickToBottomRef = useRef(true)

  // Abre el cajón automáticamente si ?chat=1 está en la URL (depuración)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (params.get('chat') === '1') {
      useUI.getState().setChatOpen(true)
    }
  }, [])

  // Atajo global "/": abre el cajón y enfoca el campo de texto
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || useVoice.getState().active) return
      if (isEditableTarget(e.target)) return
      e.preventDefault()
      useUI.getState().setChatOpen(true)
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus()
      })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Enfocar el textarea al abrir el cajón
  useEffect(() => {
    if (!visible) return
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
      returnFocusRef.current = document.activeElement
    }
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus()
    }, 80)
    return () => window.clearTimeout(timer)
  }, [visible])

  const closeChat = () => {
    setChatOpen(false)
    requestAnimationFrame(() => {
      const trigger = returnFocusRef.current
      if (trigger?.isConnected && trigger.getClientRects().length && !trigger.closest('[inert]')) trigger.focus()
      else document.querySelector<HTMLElement>('[data-vatio-chat-toggle]')?.focus()
      returnFocusRef.current = null
    })
  }

  // Los botones «Preguntar a Vatio» del HUD dejan una pregunta lista en el store: se precarga y se enfoca el campo.
  const chatDraft = useUI((s) => s.chatDraft)
  useEffect(() => {
    if (chatDraft == null) return
    setDraft(chatDraft)
    useUI.getState().setChatDraft(null)
    window.setTimeout(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 120)
  }, [chatDraft])

  // Auto-ajuste de altura del textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [draft, visible])

  // Scroll automático mientras llegan mensajes o deltas (si el usuario sigue abajo)
  useEffect(() => {
    const el = listRef.current
    if (!el || !stickToBottomRef.current) return
    el.scrollTop = el.scrollHeight
  }, [messages, visible])

  // Pregunta desde fuera del cajón (vatio:ask usado por demo.tsx y ?ask=…)
  useEffect(() => {
    const onAsk = (e: Event) => {
      const question = (e as CustomEvent<string>).detail
      if (typeof question !== 'string' || !question.trim()) return
      useUI.getState().setChatOpen(true)
      void sendMessageRef.current?.(question)
    }
    window.addEventListener('vatio:ask', onAsk)
    const ask = new URLSearchParams(window.location.search).get('ask')
    const timer = ask ? window.setTimeout(() => window.dispatchEvent(new CustomEvent('vatio:ask', { detail: ask })), 900) : 0
    return () => {
      window.removeEventListener('vatio:ask', onAsk)
      if (timer) window.clearTimeout(timer)
    }
  }, [])

  const handleScroll = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    stickToBottomRef.current = distanceFromBottom < 48
  }, [])

  const stopStreaming = () => {
    abortChat()
    textareaRef.current?.focus()
  }

  const sendMessage = useCallback(async (rawText: string, options?: { skipUserAdd?: boolean }) => {
    if (!rawText.trim() || chatBusy()) return
    stickToBottomRef.current = true
    await sendChat(rawText, options)
  }, [])
  sendMessageRef.current = (text: string) => sendMessage(text)

  const handleSubmit = useCallback(() => {
    if (!draft.trim() || chatBusy() || waitingForSite) return
    const text = draft
    setDraft('')
    void sendMessage(text)
  }, [draft, waitingForSite, sendMessage])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault()
        handleSubmit()
      }
    },
    [handleSubmit],
  )

  const handleRetry = useCallback(
    (failedAssistantId: string) => {
      const store = useChatStore.getState()
      const question = store.getRetryQuestion(failedAssistantId)
      if (!question || store.streaming) return
      if (question.latest) store.removeMessage(failedAssistantId)
      textareaRef.current?.focus()
      void sendMessage(question.text, { skipUserAdd: question.latest })
    },
    [sendMessage],
  )

  const lastMessage = messages.at(-1)
  const periodLabel = month ? `Mostrando ${monthLongLabel(month).toLowerCase()}` : 'Todo el periodo'
  const latestCompletedId = messages.findLast(({ completed, error, content }) => completed && !error && content.trim())?.id
  const starterQuestions = onMap ? STARTER_QUESTIONS_MAP : STARTER_QUESTIONS_SITE
  const selectedEquipment = !onMap && selectedId ? byId[selectedId] : undefined
  const activeFinding = !onMap && activeFindingId
    ? findings.find((f) => f.id === activeFindingId)
    : undefined

  return (
    <AnimatePresence>
      {visible && (
        <motion.aside
          key="vatio-chat-drawer"
          id="vatio-chat-drawer"
          aria-label="Asesor de energía Vatio"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing
              && !(event.target instanceof Element && event.target.closest('[aria-modal="true"]'))) {
              event.preventDefault()
              event.stopPropagation()
              closeChat()
            } else if (event.key === ' ' && event.target instanceof HTMLButtonElement) event.stopPropagation()
          }}
          onKeyUp={(event) => {
            if (event.key === ' ' && event.target instanceof HTMLButtonElement) event.stopPropagation()
          }}
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 28, scale: 0.99 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.99 }}
          transition={{ duration: reducedMotion ? 0.12 : 0.24, ease: [0.22, 1, 0.36, 1] as const }}
          className="glass pointer-events-auto bg-panel-solid absolute top-4 right-4 bottom-4 z-30 flex w-[min(420px,calc(100vw-32px))] flex-col overflow-hidden"
        >
          {/* Línea sutil superior */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-volt/45 to-transparent"
          />

          {/* Cabecera simple */}
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <VatioAvatar />
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-[16px] font-semibold tracking-[-0.015em] text-ink">
                  Vatio
                </h2>
                {llm === 'offline' && <span className="text-[13px] text-ink-2" title="Vatio puede responder preguntas básicas con los datos disponibles">Respuestas básicas</span>}
              </div>
            </div>

            <div className="flex items-center gap-1">
              {messages.length > 0 && !streaming && (
                <button
                  type="button"
                  onClick={() => { clearMessages(); textareaRef.current?.focus() }}
                  title="Nueva conversación"
                  aria-label="Borrar mensajes y empezar una conversación nueva"
                  className="grid size-11 cursor-pointer place-items-center rounded-lg text-ink-3 transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={closeChat}
                title="Cerrar chat (Esc)"
                aria-label="Cerrar chat"
                aria-keyshortcuts="Escape"
                className="grid size-11 cursor-pointer place-items-center rounded-lg text-ink-3 transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {!onMap && (
            <div id="vatio-chat-period" className="flex min-h-11 shrink-0 items-center px-4">
              {waitingForSite ? (
                <span role="status" className="text-[13px] text-ink-2">Cargando los datos de la tienda…</span>
              ) : month ? (
                  <button type="button" className="hud-pressable min-h-11 rounded-full" disabled={streaming}
                    aria-label={`${periodLabel}. Mostrar todo el periodo`} title="Mostrar todo el periodo"
                    onClick={() => { selectMonth(null); textareaRef.current?.focus() }}>
                    <Chip>{periodLabel}<X size={15} aria-hidden="true" /></Chip>
                  </button>
                ) : <Chip>{periodLabel}</Chip>}
            </div>
          )}

          <span role="status" className="sr-only">
            {lastMessage?.completed ? 'Vatio respondió. Puedes leer la respuesta en la conversación.'
              : lastMessage?.role === 'assistant' && !lastMessage.streaming && !lastMessage.error ? 'Respuesta detenida.' : ''}
          </span>

          {/* Lista de mensajes o estado vacío mínimo */}
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="hud-scroll flex-1 bg-bg px-4 py-4"
            role="log"
            aria-label="Conversación con Vatio"
            aria-live="off"
            tabIndex={messages.length > 0 ? 0 : undefined}
          >
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-center gap-4 pb-6">
                <p className="px-0.5 text-[15px] font-medium tracking-[-0.015em] text-ink">
                  {onMap ? '¿Qué quieres saber de tus tiendas?' : '¿Qué quieres saber de tu tienda?'}
                </p>
                <div className="grid gap-2">
                  {starterQuestions.map((question) => (
                    <button
                      key={question}
                      type="button"
                      disabled={waitingForSite}
                      onClick={() => void sendMessage(question)}
                      className="hud-pressable group flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-ink/5 px-3.5 py-2.5 text-left text-[14px] leading-snug text-ink-2 hover:border-volt/40 hover:bg-volt-fill/[0.07] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt disabled:opacity-50"
                    >
                      <span>{question}</span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0 text-ink-3 transition-transform group-hover:translate-x-[1px] group-hover:-translate-y-[1px] group-hover:text-volt"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {messages.map((msg, idx) => (
                  <MessageItem
                    key={msg.id}
                    message={msg}
                    isLast={idx === messages.length - 1}
                    isLatestCompleted={msg.id === latestCompletedId}
                    streamingGlobal={streaming}
                    onSuggestionClick={(q) => void sendMessage(q)}
                    onRetry={handleRetry}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Área de entrada */}
          <footer className="shrink-0 border-t border-line bg-panel-solid p-3">
            {(selectedEquipment || activeFinding) && (
              <p className="mb-2 truncate px-1 text-[13px] text-ink-2">
                {selectedEquipment
                  ? plainShort(selectedEquipment)
                  : activeFinding && (findingTitle(activeFinding.id) ?? activeFinding.title)}
              </p>
            )}

            <div className="flex items-end gap-2 rounded-[14px] border border-line-strong bg-panel-solid p-1.5 pl-3 transition-colors focus-within:border-volt">
              <textarea
                ref={textareaRef}
                rows={1}
                maxLength={8000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Pregúntale a Vatio…"
                aria-label="Escribe tu pregunta para Vatio"
                aria-describedby={onMap ? undefined : 'vatio-chat-period'}
                className="max-h-[120px] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-[1.45] text-ink placeholder:text-ink-3 focus:outline-none"
              />

              {streaming ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  title="Detener respuesta"
                  aria-label="Detener respuesta"
                  className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] border border-line-strong bg-ink/8 px-2.5 text-[14px] font-medium text-ink transition-colors hover:bg-ink/8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
                >
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Detener</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!draft.trim() || waitingForSite}
                  title="Enviar pregunta"
                  aria-label="Enviar pregunta"
                  className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl [background:var(--gradient-zeia)] text-[#0f171b] transition-[transform,filter,background-color] duration-150 hover:brightness-110 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt disabled:cursor-not-allowed disabled:[background:var(--color-bg-2)] disabled:text-ink-3"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.25]" aria-hidden="true" />
                </button>
              )}
            </div>
          </footer>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
