/** Intérprete con IA: Claude (API directa o Amazon Bedrock) elige los parámetros del gráfico con una herramienta.
 *  La IA nunca escribe código ni consultas: solo llena un BiChartSpec que el servidor valida con zod. */
import Anthropic from '@anthropic-ai/sdk'
import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk'
import type { Tool } from '@anthropic-ai/sdk/resources/messages/messages'
import { z } from 'zod'
import type { BiChartSpec } from '../../../shared/bi.js'
import type { Dataset } from '../dataset.js'
import { biSpecSchema, dataRange } from './charts.js'

/** Lo mínimo que usa el BI de un cliente de Anthropic (inyectable en tests). */
export interface BiClient {
  messages: {
    create(body: Anthropic.MessageCreateParamsNonStreaming, options?: { signal?: AbortSignal }): Promise<{ content: Anthropic.ContentBlock[]; usage?: unknown }>
  }
}

const TIMEOUT_MS = 20_000

/** Mismas variables que el servidor: VATIO_PROVIDER=bedrock + AWS_BEARER_TOKEN_BEDROCK, o ANTHROPIC_API_KEY. */
export function biClientFromEnv(): { client: BiClient; model: string } | null {
  if (process.env.VATIO_OFFLINE === '1') return null
  const bedrock = process.env.VATIO_PROVIDER?.trim().toLowerCase() === 'bedrock'
  const key = (bedrock ? process.env.AWS_BEARER_TOKEN_BEDROCK : process.env.ANTHROPIC_API_KEY)?.trim()
  if (!key) return null
  const model = process.env.VATIO_BI_MODEL || process.env.VATIO_MODEL || (bedrock ? 'us.anthropic.claude-haiku-4-5-20251001-v1:0' : 'claude-haiku-5-5')
  const client = bedrock
    ? new AnthropicBedrock({ apiKey: key, awsRegion: process.env.AWS_REGION || 'us-east-1', maxRetries: 0, timeout: TIMEOUT_MS })
    : new Anthropic({ apiKey: key, maxRetries: 0, timeout: TIMEOUT_MS })
  return { client: client as unknown as BiClient, model }
}

const { $schema: _s, ...schemaJson } = z.toJSONSchema(biSpecSchema) as Record<string, unknown>
const tool: Tool = {
  name: 'crear_grafico',
  description: 'Crea un gráfico del tablero de energía de la tienda con los parámetros indicados.',
  input_schema: {
    ...schemaJson, type: 'object',
    properties: { ...(schemaJson.properties as object), respuesta: { type: 'string', description: 'Una frase corta (máx. 25 palabras) que responde al pedido diciendo qué muestra el gráfico y qué mirar. Sin inventar cifras.' } },
    required: [...((schemaJson.required as string[]) ?? []), 'respuesta'],
  } as Tool.InputSchema,
}

function systemPrompt(data: Dataset) {
  const { start, end } = dataRange(data)
  const equipos = data.catalog.equipment.filter((e) => data.hourly.kw[e.id])
    .map((e) => `- ${e.id}: ${e.name} (${e.group}${e.parentId ? `, cuelga de ${e.parentId}` : ''})`).join('\n')
  return `Eres el asistente de BI de Vatio, para la gerencia de una tienda por departamento. Convierte el pedido en UN gráfico llamando a la herramienta crear_grafico. No respondas sin llamarla.

Datos: mediciones por hora desde ${start} hasta ${end} (hora de Lima). Equipos medidos:
${equipos}

Reglas:
- Un tablero (tg-tr1 iluminación, tg-tr2 aire acondicionado, tge emergencia) ya incluye a sus hijos: no los mezcles con sus hijos si piden totales.
- Si piden "la tienda" o "todo el edificio", usa tg-tr2, tg-tr1 y tge.
- metric: kwh para consumo/energía, kw para potencia/demanda/picos, pen para soles/costo/plata.
- pen muestra el costo estimado de la energía medida de los equipos. Reserva «importe del recibo» para el total facturado, que este gráfico no muestra.
- groupBy: month para tendencias de meses, day para días, hour solo para periodos cortos (≤ 2 semanas), hourOfDay para "a qué hora"/perfil/día típico, equipment para rankings o "cuál consume más".
- toHour es EXCLUIDA: «de 20 a 22 horas» o «hasta las 22» incluye la hora 22 → fromHour 20, toHour 23. Un perfil por hora (hourOfDay) necesita al menos 2 horas.
- Si el gráfico actual ya muestra lo pedido, conserva sus equipos y métrica; cambia solo lo que se pide.
- Hora punta = fromHour 18, toHour 23. Noche/tienda cerrada = fromHour 0, toHour 7. Las fechas deben estar dentro del rango.
- «Gasta/consume más energía», «cuál consume más» → metric kwh (no kw). kw solo si piden potencia, demanda o picos.
- title: corto, claro, sin jerga y SIEMPRE coherente con el gráfico final: si cambias la métrica, la agrupación o el periodo, reescribe el título (no dejes «día típico» si ahora es por mes, ni «potencia» si ahora es energía).
- respuesta: una frase que conteste lo que pidió la persona (no repitas el título).`
}

export async function planWithLlm(client: BiClient, model: string, data: Dataset, prompt: string, signal?: AbortSignal,
  onUsage?: (usage: unknown) => void, base?: BiChartSpec, month?: string | null): Promise<{ spec: BiChartSpec; explanation?: string }> {
  const content = base
    ? `Gráfico actual (JSON): ${JSON.stringify(base)}\nPedido: ${prompt}\nSi el pedido es un ajuste, modifica SOLO lo que menciona y conserva el resto. Si pide algo distinto, crea un gráfico nuevo.`
    : prompt
  const msg = await client.messages.create({
    model,
    max_tokens: 700,
    system: systemPrompt(data),
    tools: [tool],
    tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content: month ? `${content}\nMes seleccionado: ${month}. Usa ese mes si el pedido no indica otro periodo y el gráfico no agrupa por mes. Para tendencias mensuales conserva el periodo completo, salvo que el pedido indique otro.` : content }],
  }, { signal })
  onUsage?.(msg.usage)   // se cuenta el gasto aunque la respuesta luego no sirva
  const call =msg.content.find((b) => b.type === 'tool_use' && b.name === tool.name)
  if (!call || call.type !== 'tool_use') throw new Error('La IA no eligió un gráfico.')
  const { respuesta, ...input } = call.input as { respuesta?: unknown }
  const spec = biSpecSchema.parse(input) as BiChartSpec
  const text = typeof respuesta === 'string' ? respuesta.trim() : msg.content.filter((b) => b.type === 'text').map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim()
  return { spec, explanation: text || undefined }
}
