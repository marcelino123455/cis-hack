import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Message, MessageStreamParams, RawMessageStreamEvent, ToolUseBlock } from '@anthropic-ai/sdk/resources/messages/messages'
import type { UiAction, VoiceCard } from '../../shared/types.js'
import { EXPLAIN_SIMPLER } from '../../shared/chatPrompts.js'
import { reasoningParams, type LiveClient } from '../src/agent/live.js'
import { systemBlocks } from '../src/agent/prompt.js'
import { toolsForMode, type ToolName } from '../src/agent/tools.js'
import { createApp } from '../src/app.js'
import { createSpendTracker } from '../src/spend.js'
import { createVoiceBudget } from '../src/voice/limits.js'
import { createVoiceService } from '../src/voice/sol.js'
import { chatRequest, decodeEvents, loadSample, post } from './support.js'

function modelStream(events: RawMessageStreamEvent[], message: Pick<Message, 'content' | 'stop_reason'>) {
  return {
    async *[Symbol.asyncIterator]() { yield* events },
    async finalMessage() { return message },
  }
}

function fakeModel(toolCall?: ToolUseBlock) {
  const calls: MessageStreamParams[] = []
  const client: LiveClient = { messages: { stream(params) {
    calls.push(params)
    if (toolCall && calls.length === 1) {
      return modelStream([
        { type: 'content_block_start', index: 0, content_block: { ...toolCall, input: {} } },
        { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(toolCall.input) } },
      ], { content: [toolCall], stop_reason: 'tool_use' })
    }
    const text = 'Aquí tienes la información.'
    return modelStream([{ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }], {
      content: [{ type: 'text', text, citations: null }], stop_reason: 'end_turn',
    })
  } } }
  return { client, calls }
}

function chatApp(liveClient: LiveClient) {
  return createApp({
    loadDataset: loadSample,
    liveClient,
    spend: createSpendTracker({ file: null }),
    voiceBudget: createVoiceBudget({ file: null }),
    voice: createVoiceService({ apiKey: 'test-key', disabled: true, async fetch() {
      throw new Error('El chat simulado no requiere peticiones a Sol.')
    } }),
  })
}

test('los dos modos anuncian esquemas de objeto y caché al final, y solo voz anuncia show_figures', () => {
  for (const voice of [true, false]) {
    const tools = toolsForMode(voice)
    const names = tools.map(({ name }) => name)
    for (const name of ['go_to_zone', 'show_overview', 'set_view', 'play_clock', 'set_month', 'get_month_facts', 'get_profile', 'list_sites', 'open_site', 'show_portfolio']) assert.ok(names.includes(name), name)
    assert.equal(names.includes('show_figures'), voice)
    for (const tool of tools) assert.equal(tool.input_schema.type, 'object', tool.name)
    assert.deepEqual(tools.at(-1)?.cache_control, { type: 'ephemeral' })
  }
})

test('el prompt de voz añade la regla de oro, el catálogo de equipos y su marcador de caché', () => {
  const equipment = [
    { id: 'chiller-1', name: 'Chiller 1', zone: 'roof' },
    { id: 'luces-1', name: 'Iluminación 1', zone: 'floor-1' },
  ]
  const plain = systemBlocks(false)
  const voice = systemBlocks(true, equipment)
  assert.equal(plain.length, 1)
  assert.equal(voice.length, 2)
  assert.deepEqual(voice[0], plain[0])
  assert.match(voice[1].text, /REGLA DE ORO:[^\n]+ANTES de llamar a cualquier herramienta/)
  assert.match(voice[1].text, /Equipos \(id · nombre · zona\):\nchiller-1 · Chiller 1 · roof\nluces-1 · Iluminación 1 · floor-1/)
  assert.deepEqual(voice[1].cache_control, { type: 'ephemeral' })
})

for (const mode of ['voz', 'texto'] as const) {
  test(`POST /api/chat configura el modelo para el modo ${mode}`, async () => {
    const { client, calls } = fakeModel()
    const voice = mode === 'voz'
    const request = { ...chatRequest('Muéstrame la tienda', { month: '2026-07' }), userName: 'Diego', ...(voice ? { voice: true } : {}) }
    const response = await chatApp(client).request('/api/chat', post(request))
    const events = decodeEvents(await response.text())
    assert.equal(response.status, 200)
    assert.deepEqual(events.at(-1), { type: 'done' })
    assert.equal(calls.length, 1)
    const [params] = calls
    assert.equal(params.max_tokens, 4000)   // holgado: si el modelo piensa, nunca debe quedarse sin texto
    assert.deepEqual(params.output_config, { effort: 'low' })   // el modelo por defecto (Sonnet 5.5) acepta esfuerzo bajo
    assert.ok(Array.isArray(params.system))
    assert.equal(params.system.length, 2)   // reglas + (voz: reglas de voz y equipos | texto: índice del catálogo)
    assert.ok(params.tools)
    assert.equal(params.tools.some((tool) => 'name' in tool && tool.name === 'show_figures'), voice)

    const last = params.messages.at(-1)
    assert.equal(last?.role, 'user')
    assert.ok(Array.isArray(last?.content))
    const text = last.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('\n')
    assert.equal(text.includes('te habla por voz'), voice)
    assert.equal(text.includes('Diego'), voice)
    assert.match(text, /La persona está viendo Julio \(2026-07\)/)
  })

  test(`el modo ${mode} transmite las fuentes de los recibos`, async () => {
    const { client } = fakeModel({
      type: 'tool_use', id: 'recibo', caller: { type: 'direct' },
      name: 'get_month_facts', input: { month: '2026-09' },
    })
    const request = { ...chatRequest('¿Por qué cambió el recibo?'), voice: mode === 'voz' }
    const response = await chatApp(client).request('/api/chat', post(request))
    const source = decodeEvents(await response.text())
      .flatMap((event) => event.type === 'tool_start' && event.source ? [event.source] : [])
    assert.deepEqual(source, ['Recibos de luz de abril y setiembre'])
  })

  test(`el modo ${mode} reconoce el pedido de simplificar y conserva la respuesta anterior`, async () => {
    const { client, calls } = fakeModel()
    const request = {
      voice: mode === 'voz',
      messages: [
        { role: 'user', content: '¿Por qué cambió el recibo?' },
        { role: 'assistant', content: 'Subió el precio de la energía.' },
        { role: 'user', content: EXPLAIN_SIMPLER },
      ],
    }
    const response = await chatApp(client).request('/api/chat', post(request))
    await response.text()
    assert.deepEqual(calls[0].messages.at(-2), request.messages.at(-2))
    const last = JSON.stringify(calls[0].messages.at(-1))
    assert.ok(last.includes(EXPLAIN_SIMPLER))
    assert.match(last, /analogía cotidiana/)
    assert.ok(last.includes(`Máximo ${request.voice ? 20 : 30} palabras`))
    assert.match(last, /solo cifras ya mencionadas/)
  })
}

test('los modelos 5.x piensan poco (esfuerzo bajo) y los 4.x no reciben `effort`, que no aceptan', () => {
  for (const model of ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2', 'us.anthropic.claude-haiku-5-5']) {
    assert.deepEqual(reasoningParams(model), { output_config: { effort: 'low' } }, model)
  }
  for (const model of ['us.anthropic.claude-haiku-4-5-20251001-v1:0', 'claude-haiku-4-5', 'claude-opus-4-8', 'claude-sonnet-4-6']) {
    assert.deepEqual(reasoningParams(model), {}, model)
  }
})

test('POST /api/chat rechaza nombres con etiquetas, saltos internos o más de 30 caracteres', async () => {
  const { client, calls } = fakeModel()
  const app = chatApp(client)
  for (const userName of ['<script>', 'Diego\nPérez', 'A'.repeat(31)]) {
    const response = await app.request('/api/chat', post({ ...chatRequest('Hola'), voice: true, userName }))
    assert.equal(response.status, 400, JSON.stringify(userName))
    assert.deepEqual(await response.json(), { error: 'Envía una pregunta válida para empezar.' })
  }
  assert.equal(calls.length, 0)
})

test('POST /api/chat recorta los espacios y saltos de línea de los bordes del nombre', async () => {
  const { client, calls } = fakeModel()
  const response = await chatApp(client).request('/api/chat', post({ ...chatRequest('Hola'), voice: true, userName: ' Diego\n' }))
  await response.text()
  assert.equal(response.status, 200)
  assert.match(JSON.stringify(calls[0].messages.at(-1)), /Se llama Diego\./)
})

type ToolCase = { title: string; name: ToolName; input: unknown; action?: UiAction }

const figures: VoiceCard['items'] = [
  { label: 'Hoy', value: '5 kW', tone: 'info' },
  { label: 'Gasto', value: 'S/ 200', tone: 'warn' },
  { label: 'Ahorro', value: 'S/ 60', tone: 'save' },
]
const toolCases: ToolCase[] = [
  { title: 'abre Jockey Plaza', name: 'open_site', input: { site: 'la de jockey' }, action: { type: 'open_site', siteId: 'jockey-plaza' } },
  { title: 'resalta Cajamarca en el mapa', name: 'show_portfolio', input: { siteIds: ['cajamarca'] }, action: { type: 'show_portfolio', siteIds: ['cajamarca'] } },
  { title: 'rechaza una tienda desconocida', name: 'open_site', input: { site: 'Atlantis' } },
  { title: 'va a la azotea', name: 'go_to_zone', input: { zone: 'roof' }, action: { type: 'zone', zone: 'roof' } },
  { title: 'rechaza una zona inválida', name: 'go_to_zone', input: { zone: 'floor-99' } },
  { title: 'vuelve a la vista general', name: 'show_overview', input: {}, action: { type: 'overview' } },
  { title: 'abre el unifilar', name: 'set_view', input: { view: 'unifilar' }, action: { type: 'set_view', view: 'unifilar' } },
  { title: 'selecciona julio', name: 'set_month', input: { month: '2026-07' }, action: { type: 'set_month', month: '2026-07' } },
  { title: 'muestra todo el periodo', name: 'set_month', input: { month: null }, action: { type: 'set_month', month: null } },
  { title: 'rechaza campos adicionales', name: 'set_month', input: { month: '2026-07', year: 2026 } },
  {
    title: 'inicia el reloj a las 07:30', name: 'play_clock', input: { playing: true, fromHour: 7.5 },
    action: { type: 'play', playing: true, fromHour: 7.5 },
  },
  { title: 'rechaza la hora 24', name: 'play_clock', input: { playing: true, fromHour: 24 } },
  { title: 'rechaza cuatro cifras', name: 'show_figures', input: { title: 'Consumo', items: [...figures, figures[0]] } },
  { title: 'rechaza una cifra vacía', name: 'show_figures', input: { title: 'Consumo', items: [{ label: 'Hoy', value: '' }] } },
  { title: 'rechaza un tono inválido', name: 'show_figures', input: { title: 'Consumo', items: [{ ...figures[0], tone: 'rojo' }] } },
]
for (const count of [1, 2, 3]) {
  const card = { title: 'Cifras clave', items: figures.slice(0, count), note: 'Estimación sin IGV' }
  toolCases.push({ title: `muestra ${count} en la tarjeta de cifras`, name: 'show_figures', input: card, action: { type: 'card', card } })
}

for (const { title, name, input, action } of toolCases) {
  test(`${name} ${title} al recibir tool_use`, async () => {
    const id = 'herramienta-1'
    const { client, calls } = fakeModel({ type: 'tool_use', id, name, input, caller: { type: 'direct' } })
    const response = await chatApp(client).request('/api/chat', post({ ...chatRequest('Muéstramelo'), voice: true }))
    const events = decodeEvents(await response.text())
    assert.equal(response.status, 200)
    assert.deepEqual(events.filter((event) => event.type === 'ui' || event.type === 'tool_end'), [
      ...(action ? [{ type: 'ui', action }] : []),
      { type: 'tool_end', id, ok: Boolean(action) },
    ])
    assert.equal(calls.length, 2)
    const result = calls[1].messages.at(-1)?.content
    assert.ok(Array.isArray(result) && result[0]?.type === 'tool_result')
    assert.equal(result[0].tool_use_id, id)
    assert.equal(result[0].is_error, !action)
    assert.deepEqual(events.at(-1), { type: 'done' })
  })
}

test('el texto de dos rondas del modelo no se pega: la segunda empieza con un espacio', async () => {
  const calls: MessageStreamParams[] = []
  const client: LiveClient = { messages: { stream(params) {
    calls.push(params)
    if (calls.length === 1) {
      const call: ToolUseBlock = { type: 'tool_use', id: 'enfoque-1', name: 'show_overview', input: {}, caller: { type: 'direct' } }
      const text = 'Claro, vamos a ver.'
      return modelStream([
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
        { type: 'content_block_start', index: 1, content_block: { ...call, input: {} } },
        { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{}' } },
      ], { content: [{ type: 'text', text, citations: null }, call], stop_reason: 'tool_use' })
    }
    const text = 'Ya estamos en la vista general.'
    return modelStream([{ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }], {
      content: [{ type: 'text', text, citations: null }], stop_reason: 'end_turn',
    })
  } } }
  const response = await chatApp(client).request('/api/chat', post({ ...chatRequest('Muéstrame todo'), voice: true }))
  const events = decodeEvents(await response.text())
  const deltas = events.flatMap((event) => event.type === 'text' ? [event.delta] : [])
  assert.deepEqual(deltas, ['Claro, vamos a ver.', ' Ya estamos en la vista general.'])
  assert.equal(calls.length, 2)
})

test('list_sites en voz devuelve el orden de las tiendas y el origen de las cifras', async () => {
  const { client, calls } = fakeModel({
    type: 'tool_use', id: 'tiendas-1', name: 'list_sites', input: { limit: 3 }, caller: { type: 'direct' },
  })
  const response = await chatApp(client).request('/api/chat', post({
    ...chatRequest('¿Qué tienda pierde más?', { view: 'map' }), voice: true,
  }))
  const events = decodeEvents(await response.text())
  assert.ok(events.some((event) => event.type === 'tool_end' && event.ok))
  assert.match(JSON.stringify(calls[0].messages.at(-1)), /El mapa muestra la cadena completa/)
  const blocks = calls[1].messages.at(-1)?.content
  assert.ok(Array.isArray(blocks) && blocks[0]?.type === 'tool_result' && typeof blocks[0].content === 'string')
  const result = JSON.parse(blocks[0].content)
  assert.equal(result.sites.length, 3)
  assert.ok(result.sites[0].avoidableMonthlyPEN >= result.sites[2].avoidableMonthlyPEN)
  assert.match(result.nota, /demostración/)
})
