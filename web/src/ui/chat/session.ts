import type { ChatEvent, ChatRequest, UiAction } from '@shared/types'
import { useUI } from '../../store'
import { applyUiAction } from '../uiActions'
import { useChatStore } from './chatStore'
import { ChatClientError, streamChat } from './client'

/**
 * Un turno de conversación con el agente (compartido por el chat escrito y el modo voz).
 * Todo lo que llega se refleja en el historial del chat; los `hooks` dejan que la voz participe en el mismo flujo.
 */
export interface TurnHooks {
  /** Modo conversación por voz: el servidor responde en frases cortas y habladas. */
  voice?: { userName?: string }
  onText?: (delta: string) => void
  /** El agente empezó a consultar una herramienta (terminó una tanda de texto). */
  onTool?: () => void
  /** Devuelve true si la acción ya quedó en manos de otro (p. ej. la línea de tiempo de la voz); si no, se aplica al instante. */
  onUi?: (action: UiAction) => boolean
  onSuggestions?: (items: string[]) => void
  onEnd?: (outcome: 'done' | 'error' | 'aborted', message?: string) => void
}

let controller: AbortController | null = null

export const chatBusy = () => useChatStore.getState().streaming

/** Corta la respuesta en curso (botón «Detener» o interrupción por voz). */
export function abortChat() {
  controller?.abort()
  controller = null
  const store = useChatStore.getState()
  const last = store.messages[store.messages.length - 1]
  if (last && last.role === 'assistant' && last.streaming) store.finishAssistantMessage(last.id)
  else store.setStreaming(false)
}

export async function sendChat(rawText: string, options: { skipUserAdd?: boolean; hooks?: TurnHooks } = {}): Promise<void> {
  const content = rawText.trim()
  if (!content) return
  const store = useChatStore.getState()
  if (store.streaming) return
  const hooks = options.hooks

  if (!options.skipUserAdd) store.addUserMessage(content)
  const history: ChatRequest['messages'] = useChatStore.getState().messages
    .filter((m) => m.content.trim().length > 0 && (m.role === 'user' || m.completed))
    .map((m) => ({ role: m.role, content: m.content }))
  const ui = useUI.getState()
  const request: ChatRequest = {
    messages: history,
    context: {
      selectedId: ui.screen === 'site' ? ui.selectedId : null,
      activeFindingId: ui.screen === 'site' ? ui.activeFindingId : null,
      hour: ui.hour,
      view: ui.screen === 'map' ? 'map' : ui.view,
      month: ui.month,
      siteId: ui.siteId,
    },
    ...(hooks?.voice ? { voice: true, ...(hooks.voice.userName ? { userName: hooks.voice.userName } : {}) } : {}),
  }

  const assistantId = store.startAssistantMessage()
  const current = new AbortController()
  controller = current

  let finished = false
  const handleEvent = (event: ChatEvent) => {
    if (current.signal.aborted) return
    const s = useChatStore.getState()
    switch (event.type) {
      case 'text':
        s.appendDelta(assistantId, event.delta)
        hooks?.onText?.(event.delta)
        break
      case 'tool_start':
        s.upsertToolStart(assistantId, { id: event.id, name: event.name, label: event.label, source: event.source })
        hooks?.onTool?.()
        break
      case 'tool_end':
        s.finishTool(assistantId, event.id, event.ok)
        break
      case 'ui':
        // Los gráficos se quedan en la respuesta del chat; el resto mueve la interfaz.
        // En voz, además, el gráfico pasa al escenario (diapositivas) a su turno.
        if (event.action.type === 'chart') { s.addChart(assistantId, event.action.chart, event.action.ref); hooks?.onUi?.(event.action) }
        else if (!hooks?.onUi?.(event.action)) applyUiAction(event.action)
        break
      case 'suggestions':
        s.setSuggestions(assistantId, event.items)
        hooks?.onSuggestions?.(event.items)
        break
      case 'error':
        finished = true
        s.setMessageError(assistantId, event.message)
        hooks?.onEnd?.('error', event.message)
        break
      case 'done':
        if (finished) break
        finished = true
        s.finishAssistantMessage(assistantId, true)
        hooks?.onEnd?.('done')
        break
      default: {
        const exhaustive: never = event
        void exhaustive
      }
    }
  }

  try {
    await streamChat({ request, signal: current.signal, onEvent: handleEvent })
    if (!finished) {
      if (controller === current) useChatStore.getState().finishAssistantMessage(assistantId)
      hooks?.onEnd?.('aborted')
    }
  } catch (err) {
    if (current.signal.aborted) {
      hooks?.onEnd?.('aborted')
    } else {
      const message = err instanceof ChatClientError
        ? err.message
        : 'No pudimos obtener respuesta de Vatio en este momento. Intenta nuevamente.'
      useChatStore.getState().setMessageError(assistantId, message)
      hooks?.onEnd?.('error', message)
    }
  } finally {
    if (controller === current) controller = null
  }
}
