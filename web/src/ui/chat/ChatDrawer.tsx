import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX, KeyboardEvent } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  CircleAlert,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import type { ChatEvent, ChatRequest, UiAction } from '@shared/types'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { fmtHour } from '../../theme'
import { useChatStore } from './chatStore'
import type { ChatMessage, ChatToolChip } from './chatStore'
import { ChatClientError, isMockChatEnabled, streamChat } from './client'
import { ChatMarkdown } from './markdown'

const STARTER_QUESTIONS: readonly string[] = [
  '¿Dónde se me va más plata?',
  '¿Qué pasa en mi tienda de noche?',
  '¿Cuál es el ahorro más fácil de conseguir?',
  'Explícame el Chiller 1 como si no supiera de electricidad',
]

function applyUiAction(action: UiAction): void {
  const ui = useUI.getState()
  switch (action.type) {
    case 'focus':
      ui.flyTo(action.equipmentId)
      ui.select(action.equipmentId)
      return
    case 'highlight':
      ui.highlight(action.equipmentIds, action.label ?? null)
      return
    case 'clear_highlight':
      ui.clearHighlight()
      return
    case 'open_finding':
      ui.openFinding(action.findingId)
      return
    case 'set_hour':
      ui.setHour(action.hour)
      return
    case 'set_view':
      ui.setView(action.view)
      return
    default: {
      const exhaustive: never = action
      void exhaustive
    }
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

function VatioAvatar(): JSX.Element {
  return (
    <div
      className="relative grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-volt/35 bg-volt/12 shadow-[0_0_20px_-6px_rgba(200,243,60,0.55)]"
      aria-hidden="true"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path
          d="M9.4 1.8 3.6 8.9h3.9l-.9 5.3 5.8-7.1H8.5l.9-5.3Z"
          fill="#c8f33c"
          stroke="#c8f33c"
          strokeWidth="0.6"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  )
}

function ToolChipPill({ tool }: { tool: ChatToolChip }): JSX.Element {
  return (
    <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-[11.5px] leading-tight text-ink-2">
      {tool.status === 'running' && (
        <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-volt" aria-hidden="true" />
      )}
      {tool.status === 'ok' && (
        <Check className="h-3.5 w-3.5 shrink-0 text-save" aria-hidden="true" />
      )}
      {tool.status === 'error' && (
        <CircleAlert className="h-3.5 w-3.5 shrink-0 text-warn" aria-hidden="true" />
      )}
      <span className="truncate">{tool.label}</span>
    </div>
  )
}

interface MessageItemProps {
  message: ChatMessage
  isLast: boolean
  streamingGlobal: boolean
  onSuggestionClick: (question: string) => void
  onRetry: (failedAssistantId: string) => void
}

function MessageItem({
  message,
  isLast,
  streamingGlobal,
  onSuggestionClick,
  onRetry,
}: MessageItemProps): JSX.Element {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[84%] rounded-2xl rounded-br-[6px] border border-white/[0.11] bg-white/[0.08] px-3.5 py-2.5 text-[13.5px] leading-[1.5] text-ink">
          {message.content}
        </div>
      </div>
    )
  }

  const showThinking =
    Boolean(message.streaming) &&
    message.content.length === 0 &&
    message.tools.length === 0 &&
    !message.error

  return (
    <div className="space-y-2.5">
      {message.tools.length > 0 && (
        <div className="flex flex-col items-start gap-1.5">
          {message.tools.map((tool) => (
            <ToolChipPill key={tool.id} tool={tool} />
          ))}
        </div>
      )}

      {showThinking && (
        <div className="inline-flex items-center gap-2 text-[12.5px] text-ink-3">
          <LoaderCircle className="h-3.5 w-3.5 animate-spin text-volt" aria-hidden="true" />
          <span>Analizando los datos de la tienda…</span>
        </div>
      )}

      {(message.content.length > 0 || (message.streaming && !showThinking)) && (
        <ChatMarkdown content={message.content} streaming={Boolean(message.streaming)} />
      )}

      {message.error && (
        <div
          role="alert"
          className="rounded-xl border border-hot/25 bg-hot/10 p-3 text-[12.5px] leading-[1.5] text-ink"
        >
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-hot" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-ink/95">{message.error}</p>
              <button
                type="button"
                disabled={streamingGlobal}
                onClick={() => onRetry(message.id)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-white/[0.07] px-2.5 py-1 text-[12px] font-medium text-ink transition-colors hover:border-volt/50 hover:text-volt focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reintentar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {isLast && !message.streaming && message.suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {message.suggestions.map((item) => (
            <button
              key={item}
              type="button"
              disabled={streamingGlobal}
              onClick={() => onSuggestionClick(item)}
              className="group inline-flex cursor-pointer items-center gap-1 rounded-full border border-line-strong bg-white/[0.04] px-3 py-1.5 text-left text-[12px] leading-snug text-ink-2 transition-colors hover:border-volt/45 hover:bg-volt/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt disabled:cursor-not-allowed disabled:opacity-50"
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
  const chatOpen = useUI((s) => s.chatOpen)
  const setChatOpen = useUI((s) => s.setChatOpen)
  const selectedId = useUI((s) => s.selectedId)
  const activeFindingId = useUI((s) => s.activeFindingId)
  const hour = useUI((s) => s.hour)

  const llm = useDataset((s) => s.llm)
  const byId = useDataset((s) => s.byId)
  const findings = useDataset((s) => s.findings)

  const messages = useChatStore((s) => s.messages)
  const streaming = useChatStore((s) => s.streaming)
  const clearMessages = useChatStore((s) => s.clear)

  const [draft, setDraft] = useState('')
  const [mockMode] = useState<boolean>(() => isMockChatEnabled())

  const abortRef = useRef<AbortController | null>(null)
  const sendMessageRef = useRef<((text: string) => Promise<void>) | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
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
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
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
    if (!chatOpen) return
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus()
    }, 80)
    return () => window.clearTimeout(timer)
  }, [chatOpen])

  // Los botones «Preguntar a Vatio» del HUD dejan una pregunta lista en el store: se precarga y se enfoca el campo.
  const chatDraft = useUI((s) => s.chatDraft)
  useEffect(() => {
    if (chatDraft == null) return
    setDraft(chatDraft)
    useUI.getState().setChatDraft(null)
    // Sin limpieza a propósito: al poner chatDraft en null este efecto se repite y cancelaría el enfoque.
    window.setTimeout(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 120)
  }, [chatDraft])

  // Cancelar cualquier stream activo si el componente se desmonta
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
      useChatStore.getState().setStreaming(false)
    }
  }, [])

  // Auto-ajuste de altura del textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [draft, chatOpen])

  // Scroll automático mientras llegan mensajes o deltas (si el usuario sigue abajo)
  useEffect(() => {
    const el = listRef.current
    if (!el || !stickToBottomRef.current) return
    el.scrollTop = el.scrollHeight
  }, [messages, chatOpen])

  // Pregunta desde fuera del cajón (?ask=… para capturas y el modo demo): se abre el chat y se envía como si la escribiera la persona.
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

  const stopStreaming = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    const store = useChatStore.getState()
    const lastMsg = store.messages[store.messages.length - 1]
    if (lastMsg && lastMsg.role === 'assistant' && lastMsg.streaming) {
      store.finishAssistantMessage(lastMsg.id)
    } else {
      store.setStreaming(false)
    }
  }, [])

  const sendMessage = useCallback(async (rawText: string, options?: { skipUserAdd?: boolean }) => {
    const content = rawText.trim()
    if (!content) return

    const store = useChatStore.getState()
    if (store.streaming) return

    stickToBottomRef.current = true
    if (!options?.skipUserAdd) {
      store.addUserMessage(content)
    }

    const historyForApi: ChatRequest['messages'] = useChatStore
      .getState()
      .messages.filter((m) => m.content.trim().length > 0 && !m.error)
      .map((m) => ({ role: m.role, content: m.content }))

    const ui = useUI.getState()
    const request: ChatRequest = {
      messages: historyForApi,
      context: {
        selectedId: ui.selectedId,
        activeFindingId: ui.activeFindingId,
        hour: ui.hour,
      },
    }

    const assistantId = store.startAssistantMessage()
    const controller = new AbortController()
    abortRef.current = controller

    let finished = false
    const handleEvent = (event: ChatEvent) => {
      const s = useChatStore.getState()
      switch (event.type) {
        case 'text':
          s.appendDelta(assistantId, event.delta)
          break
        case 'tool_start':
          s.upsertToolStart(assistantId, {
            id: event.id,
            name: event.name,
            label: event.label,
          })
          break
        case 'tool_end':
          s.finishTool(assistantId, event.id, event.ok)
          break
        case 'ui':
          applyUiAction(event.action)
          break
        case 'suggestions':
          s.setSuggestions(assistantId, event.items)
          break
        case 'error':
          finished = true
          s.setMessageError(assistantId, event.message)
          break
        case 'done':
          finished = true
          s.finishAssistantMessage(assistantId)
          break
        default: {
          const exhaustive: never = event
          void exhaustive
        }
      }
    }

    try {
      await streamChat({
        request,
        signal: controller.signal,
        onEvent: handleEvent,
      })
      if (!finished) {
        useChatStore.getState().finishAssistantMessage(assistantId)
      }
    } catch (err) {
      if (controller.signal.aborted) {
        useChatStore.getState().finishAssistantMessage(assistantId)
      } else {
        const message =
          err instanceof ChatClientError
            ? err.message
            : 'No pudimos obtener respuesta de Vatio en este momento. Intenta nuevamente.'
        useChatStore.getState().setMessageError(assistantId, message)
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
    }
  }, [])
  sendMessageRef.current = (text: string) => sendMessage(text)

  const handleSubmit = useCallback(() => {
    if (!draft.trim() || streaming) return
    const text = draft
    setDraft('')
    void sendMessage(text)
  }, [draft, streaming, sendMessage])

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
      const prompt = store.lastPrompt
      if (!prompt || store.streaming) return
      store.removeMessage(failedAssistantId)
      void sendMessage(prompt, { skipUserAdd: true })
    },
    [sendMessage],
  )

  const isLive = llm === 'anthropic'
  const selectedEquipment = selectedId ? byId[selectedId] : undefined
  const activeFinding = activeFindingId
    ? findings.find((f) => f.id === activeFindingId)
    : undefined

  return (
    <AnimatePresence>
      {chatOpen && (
        <motion.aside
          key="vatio-chat-drawer"
          aria-label="Asesor de energía Vatio"
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 32, scale: 0.99 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 28, scale: 0.99 }}
          transition={{ duration: reducedMotion ? 0.12 : 0.24, ease: [0.22, 1, 0.36, 1] as const }}
          className="glass pointer-events-auto absolute top-4 right-4 bottom-[112px] z-30 flex w-[min(420px,calc(100vw-32px))] flex-col overflow-hidden"
        >
          {/* Línea sutil de marca en el borde superior */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-volt/45 to-transparent"
          />

          {/* Encabezado */}
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <VatioAvatar />
              <div className="min-w-0">
                <h2 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-ink">
                  Vatio · asesor de energía
                </h2>
                <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-ink-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={
                        isLive
                          ? 'h-1.5 w-1.5 rounded-full bg-save shadow-[0_0_8px_#3ee08f]'
                          : 'h-1.5 w-1.5 rounded-full bg-warn/85'
                      }
                    />
                    <span className={isLive ? 'text-ink-2' : 'text-ink-3'}>
                      {isLive ? 'IA en vivo' : 'Modo sin conexión'}
                    </span>
                  </span>
                  {mockMode && (
                    <span className="rounded-full border border-volt/30 bg-volt/10 px-1.5 py-[1px] font-mono text-[10px] text-volt">
                      demo local
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {messages.length > 0 && !streaming && (
                <button
                  type="button"
                  onClick={clearMessages}
                  title="Nueva conversación"
                  aria-label="Nueva conversación"
                  className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                title="Cerrar chat"
                aria-label="Cerrar chat"
                className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Lista de mensajes */}
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto px-4 py-4"
            aria-live="polite"
          >
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-between gap-6 py-2">
                <div className="space-y-2.5 pt-2">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-volt/25 bg-volt/10 px-2.5 py-1 text-[11px] font-medium text-volt">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>Respuestas con datos reales · sin jerga</span>
                  </div>
                  <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">
                    Hola, soy Vatio.
                  </h3>
                  <p className="text-[13.5px] leading-[1.55] text-ink-2">
                    Leí el plano eléctrico, el consumo minuto a minuto y los recibos de tu tienda.
                    Pregúntame en lenguaje simple y te muestro en el edificio dónde se va la plata.
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-medium tracking-[0.04em] text-ink-3 uppercase">
                    Para empezar
                  </p>
                  <div className="grid gap-2">
                    {STARTER_QUESTIONS.map((question) => (
                      <button
                        key={question}
                        type="button"
                        onClick={() => void sendMessage(question)}
                        className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.03] px-3.5 py-2.5 text-left text-[13px] leading-snug text-ink-2 transition-colors hover:border-volt/40 hover:bg-volt/[0.07] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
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
              </div>
            ) : (
              <div className="space-y-5">
                {messages.map((msg, idx) => (
                  <MessageItem
                    key={msg.id}
                    message={msg}
                    isLast={idx === messages.length - 1}
                    streamingGlobal={streaming}
                    onSuggestionClick={(q) => void sendMessage(q)}
                    onRetry={handleRetry}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Área de entrada */}
          <footer className="shrink-0 border-t border-line bg-bg/35 p-3">
            {/* Píldora discreta de contexto activo */}
            {(selectedEquipment || activeFinding) && (
              <div className="mb-2 flex items-center gap-1.5 truncate px-1 text-[11px] text-ink-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-volt/80" aria-hidden="true" />
                <span className="truncate">
                  Viendo:{' '}
                  <span className="text-ink-2">
                    {selectedEquipment
                      ? selectedEquipment.short
                      : activeFinding
                        ? activeFinding.title
                        : ''}
                  </span>
                  {' · '}
                  <span className="num font-mono">{fmtHour(hour)}</span>
                </span>
              </div>
            )}

            <div className="flex items-end gap-2 rounded-[14px] border border-line-strong bg-white/[0.04] p-1.5 pl-3 transition-colors focus-within:border-volt/50 focus-within:bg-white/[0.06]">
              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Pregúntale a Vatio… (pulsa /)"
                aria-label="Escribe tu pregunta para Vatio"
                className="max-h-[120px] min-h-[34px] flex-1 resize-none bg-transparent py-1.5 text-[13.5px] leading-[1.45] text-ink placeholder:text-ink-3 focus:outline-none"
              />

              {streaming ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  title="Detener respuesta"
                  aria-label="Detener respuesta"
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] border border-hot/35 bg-hot/15 px-2.5 text-[12px] font-medium text-hot transition-colors hover:bg-hot/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
                >
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Detener</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!draft.trim()}
                  title="Enviar pregunta (Enter)"
                  aria-label="Enviar pregunta"
                  className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-[10px] bg-volt text-bg transition-all hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt disabled:cursor-not-allowed disabled:bg-white/[0.08] disabled:text-ink-3"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.25]" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="mt-1.5 flex items-center justify-between px-1 text-[10.5px] text-ink-3">
              <span>Enter envía · Shift+Enter nueva línea</span>
              <span className="num font-mono">
                <kbd className="rounded border border-line bg-white/[0.05] px-1 py-[0.5px] text-[10px] text-ink-2">
                  /
                </kbd>{' '}
                enfocar
              </span>
            </div>
          </footer>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
