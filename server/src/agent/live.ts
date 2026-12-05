import type {
  Message, MessageParam, MessageStreamParams, RawMessageStreamEvent, ToolResultBlockParam,
} from '@anthropic-ai/sdk/resources/messages/messages'
import type { ChatRequest } from '../../../shared/types.js'
import { siteById } from '../../../shared/sites.js'
import { monthLongLabel } from '../../../shared/months.js'
import type { Dataset } from '../dataset.js'
import { suggestionsFor } from './offline.js'
import { FOLLOWUP_MARKER, simplificationInstruction, systemBlocks } from './prompt.js'
import { createToolRunner, toolsForMode, type Emit } from './tools.js'

type MessageStream = AsyncIterable<RawMessageStreamEvent> & {
  finalMessage(): Promise<Pick<Message, 'content' | 'stop_reason'>>
}

export interface LiveClient {
  messages: {
    stream(params: MessageStreamParams, options: { signal: AbortSignal }): MessageStream
  }
}

/**
 * Los modelos de la familia 5 (Haiku, Sonnet, Opus, Fable…) piensan por defecto y ese pensamiento gasta tokens de salida.
 * Con el esfuerzo por defecto, Haiku 5.5 llegó a gastar los 1000 tokens enteros pensando tras leer una herramienta:
 * `stop_reason: max_tokens` sin una sola palabra de respuesta, el servidor lo tomó por un fallo y pasó 30 s al modo sin conexión
 * (que contesta siempre lo mismo). Las respuestas son de ~40 palabras: esfuerzo bajo. Los modelos 4.x no aceptan `effort`.
 */
export function reasoningParams(model: string) {
  return /(?:haiku|sonnet|opus|fable|mythos)-5/.test(model) ? { output_config: { effort: 'low' as const } } : {}
}

/**
 * Las cifras que cita el agente salen de las herramientas: sin azar al redactar se evita que redondee o intercambie
 * valores entre turnos. Los modelos de la familia 5 piensan por defecto y no se tocan (ver reasoningParams).
 */
export function samplingParams(model: string) {
  return /(?:haiku|sonnet|opus|fable|mythos)-5/.test(model) ? {} : { temperature: 0 }
}

/** Techo de tokens de salida: holgado a propósito (solo se paga lo que se usa) para que pensar nunca deje la respuesta sin texto. */
const MAX_OUTPUT_TOKENS = 4000

/**
 * Rondas máximas por respuesta (cada ronda = una llamada al modelo). En voz, «anomalías» pide un gráfico por hallazgo
 * «de a uno» (list_findings + un show_chart por ronda + la respuesta final): con 6–7 hallazgos eso ya gasta las 8 rondas
 * de antes y cualquier consulta extra rompía la respuesta con «límite de consultas». El tope solo corta bucles sin fin.
 */
export const MAX_AGENT_TURNS = 14

function buildHistory(request: ChatRequest, source: 'processed' | 'sample'): MessageParam[] {
  const recent = request.messages.slice(-40)
  const firstUser = recent.findIndex(({ role }) => role === 'user')
  const messages: MessageParam[] = recent.slice(firstUser).map(({ role, content }) => ({ role, content }))
  const last = messages.at(-1)!
  const simplification = simplificationInstruction(String(last.content), request.voice)
  const month = request.context?.month
  const period = month ? `${monthLongLabel(month)} (${month})` : 'todo el periodo'
  const site = siteById(request.context?.siteId)
  const location = request.context?.view === 'map' ? 'El mapa muestra la cadena completa.'
    : site ? `Tienda abierta: ${site.name} (${site.connected ? 'piloto con datos conectados' : 'cifras de demostración y maqueta de la piloto'}).` : ''
  last.content = [
    { type: 'text', text: String(last.content) },
    { type: 'text', text: `Contexto de la maqueta: ${JSON.stringify(request.context ?? {})}. La persona está viendo ${period}. Conjunto de datos: ${source === 'sample' ? 'muestra' : 'procesado'}. ${location}${
      request.voice ? ` La persona te habla por voz.${request.userName ? ` Se llama ${request.userName}.` : ''}` : ''}` },
    ...(simplification ? [{ type: 'text' as const, text: simplification }] : []),
  ]
  return messages
}

/** Retiene únicamente el sufijo que podría pertenecer a un marcador partido entre dos eventos. */
function holdMarkerPrefix(buffer: string) {
  for (let size = Math.min(FOLLOWUP_MARKER.length - 1, buffer.length); size > 0; size--) {
    if (FOLLOWUP_MARKER.startsWith(buffer.slice(-size))) return size
  }
  return 0
}

/**
 * `gap`: ya salió texto en una ronda anterior (antes de consultar herramientas). El texto de la ronda nueva se pega justo
 * detrás («…más tarde.Ahora…»), así que se le antepone un espacio.
 */
function textStream(rawEmit: Emit, suggestionsFallback: string[], gap = false) {
  let pending = ''
  let followups: string | undefined
  let emitted = false
  let needsGap = gap
  const emit: Emit = async (event) => {
    if (event.type === 'text' && event.delta) {
      emitted = true
      if (needsGap) {
        needsGap = false
        if (!/^\s/.test(event.delta)) return rawEmit({ ...event, delta: ` ${event.delta}` })
      }
    }
    return rawEmit(event)
  }
  return {
    get emitted() { return emitted },
    async push(delta: string) {
      if (followups !== undefined) {
        followups += delta
        return
      }
      pending += delta
      const marker = pending.indexOf(FOLLOWUP_MARKER)
      if (marker >= 0) {
        const body = pending.slice(0, marker)
        if (body) await emit({ type: 'text', delta: body })
        followups = pending.slice(marker + FOLLOWUP_MARKER.length)
        pending = ''
        return
      }
      const end = pending.length - holdMarkerPrefix(pending)
      if (end) await emit({ type: 'text', delta: pending.slice(0, end) })
      pending = pending.slice(end)
    },
    finish() {
      // Un marcador truncado no debe aparecer como parte de la respuesta.
      const suggestions = (followups ?? '').split(/\r?\n/)
        .map((line) => line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, ''))
        .filter((line) => line.endsWith('?') && line.length <= 160 && !/\b(?:kW|kWh|MWh|kVArh?|HP|HFP|AHU|chillers?|factor de potencia|demanda máxima|peaje)\b/i.test(line))
      const unique = [...new Set(suggestions)]
      return unique.length >= 2 ? unique.slice(0, 3) : [...new Set([...unique, ...suggestionsFallback])].slice(0, 2)
    },
  }
}

export async function streamLive(
  client: LiveClient,
  model: string,
  data: Dataset,
  source: 'processed' | 'sample',
  request: ChatRequest,
  emit: Emit,
  signal: AbortSignal,
  /** Opcional: se llama con el `usage` de cada respuesta (tope de gasto, ver spend.ts). */
  onUsage?: (usage: unknown) => void,
  /** ¿Ya se alcanzó el tope de gasto? Se consulta entre rondas: una respuesta de hasta 14 rondas no puede pasarse del tope. */
  overBudget?: () => boolean,
) {
  const messages = buildHistory(request, source)
  let visibleView = request.context?.view
  const tools = createToolRunner(data, (event) => {
    if (event.type === 'ui') {
      if (event.action.type === 'show_portfolio') visibleView = 'map'
      if (event.action.type === 'open_site') visibleView = 'building'
    }
    return emit(event)
  }, signal)
  let spoke = false   // ¿alguna ronda anterior ya escribió texto?
  for (let turn = 0; turn < MAX_AGENT_TURNS; turn++) {
    signal.throwIfAborted()
    const stream = client.messages.stream({
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      ...reasoningParams(model),
      ...samplingParams(model),
      system: systemBlocks(request.voice, data.catalog.equipment),
      tools: toolsForMode(request.voice),
      messages: [...messages],
    }, { signal })
    const response = textStream(emit, suggestionsFor(visibleView), spoke)

    for await (const event of stream) {
      signal.throwIfAborted()
      if (event.type === 'content_block_start' && event.content_block.type === 'text' && event.content_block.text) {
        await response.push(event.content_block.text)
      } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        await response.push(event.delta.text)
      }
    }

    signal.throwIfAborted()
    spoke ||= response.emitted
    const message = await stream.finalMessage()
    onUsage?.((message as { usage?: unknown }).usage)
    if (overBudget?.()) throw new Error('Se alcanzó el tope de gasto de IA durante la respuesta.')
    if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
      throw new Error(`La respuesta en línea quedó incompleta (${message.stop_reason}).`)
    }
    const calls = message.content.filter((block) => block.type === 'tool_use')
    if (!calls.length) {
      if (!message.content.some((block) => block.type === 'text' && block.text.trim())) {
        throw new Error('El agente en línea devolvió una respuesta vacía.')
      }
      await emit({ type: 'suggestions', items: response.finish() })
      return
    }

    messages.push({ role: 'assistant', content: message.content })
    const results: ToolResultBlockParam[] = []
    for (const { id, name, input } of calls) {
      const result = await tools.invoke(name, input, id)
      results.push({
        type: 'tool_result',
        tool_use_id: id,
        content: result.ok ? JSON.stringify(result.value) : result.error,
        is_error: !result.ok,
      })
    }
    messages.push({ role: 'user', content: results })
  }
  throw new Error('Se alcanzó el límite de consultas del agente.')
}
