import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import type {
  Message, MessageStreamParams, RawMessageStreamEvent, ToolUseBlock,
} from '@anthropic-ai/sdk/resources/messages/messages'
import { createApp } from '../src/app.js'
import { MAX_AGENT_TURNS, type LiveClient } from '../src/agent/live.js'
import { chatRequest, decodeEvents, loadSample, post } from './support.js'

const textDelta = (text: string): RawMessageStreamEvent =>
  ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })

const toolUse = (id: string, name: string, input: unknown): ToolUseBlock =>
  ({ type: 'tool_use', id, name, input, caller: { type: 'direct' } })

function streamOf(events: RawMessageStreamEvent[], message: Pick<Message, 'content' | 'stop_reason'>) {
  return {
    async *[Symbol.asyncIterator]() { yield* events },
    async finalMessage() { return message },
  }
}

test('Anthropic encadena tool_use, tool_result y texto final que se traduce a SSE', async () => {
  const calls: MessageStreamParams[] = []
  const tools = [
    toolUse('tool-01', 'get_equipment', { equipmentId: 'chiller-1' }),
    toolUse('tool-02', 'focus_equipment', { equipmentId: 'chiller-1' }),
    toolUse('tool-03', 'set_hour', { hour: 27 }),
  ]
  const reply = 'El Chiller 1 enfría el agua de la tienda.'
  const client: LiveClient = { messages: { stream(params, { signal }) {
    assert.equal(signal.aborted, false)
    calls.push(params)
    if (calls.length === 1) return streamOf(
      [{ type: 'content_block_start', index: 0, content_block: { ...tools[0], input: {} } },
        { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"equipmentId":"chiller-1"}' } }],
      { content: tools, stop_reason: 'tool_use' },
    )
    const full = reply + '\n[[SEGUIMIENTO]]\n¿Cómo es su perfil?\n¿Dónde está?'
    return streamOf([textDelta(reply + '\n[[SEGU'), textDelta('IMIENTO]]\n¿Cómo es su perfil?\n¿Dónde está?')], {
      content: [{ type: 'text', text: full, citations: null }], stop_reason: 'end_turn',
    })
  } } }
  const app = createApp({ loadDataset: loadSample, liveClient: client })
  const response = await app.request('/api/chat', post(chatRequest('Explícame el Chiller 1')))
  const events = decodeEvents(await response.text())
  assert.equal(calls.length, 2)
  assert.ok(Array.isArray(calls[0].system))
  assert.equal(calls[0].system[0].cache_control?.type, 'ephemeral')
  assert.equal(calls[0].tools?.at(-1)?.cache_control?.type, 'ephemeral')
  assert.equal(calls[1].messages.at(-2)?.role, 'assistant')
  assert.deepEqual(calls[1].messages.at(-2)?.content, tools)
  const followup = calls[1].messages.at(-1)
  assert.equal(followup?.role, 'user')
  assert.ok(Array.isArray(followup?.content))
  const results = followup.content.filter((block) => block.type === 'tool_result')
  assert.deepEqual(results.map(({ tool_use_id, is_error }) => [tool_use_id, is_error]),
    [['tool-01', false], ['tool-02', false], ['tool-03', true]])
  assert.ok(typeof results[0].content === 'string')
  const data = JSON.parse(results[0].content)
  assert.equal(data.id, 'chiller-1')
  assert.equal(data.csvPoint, undefined)
  assert.ok(data.periodKwh > 0)
  assert.deepEqual(events[0], { type: 'tool_start', id: 'tool-01', name: 'get_equipment', label: 'Revisando el consumo del equipo de aire acondicionado 1', source: 'Medidor del aire acondicionado 1' })
  const camera = events.find((event) => event.type === 'tool_start' && event.name === 'focus_equipment')
  assert.ok(camera && !('source' in camera))
  assert.ok(events.some((event) => event.type === 'tool_end' && event.id === 'tool-03' && !event.ok))
  assert.ok(events.some((event) => event.type === 'ui' && event.action.type === 'focus'))
  assert.equal(events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('').trimEnd(), reply)
  assert.deepEqual(events.at(-2), { type: 'suggestions', items: ['¿Cómo es su perfil?', '¿Dónde está?'] })
  assert.deepEqual(events.at(-1), { type: 'done' })
})

test('si la API falla antes del texto, esa pregunta se responde localmente; solo tras dos fallos seguidos salud informa offline', async () => {
  const client: LiveClient = { messages: { stream() { throw new Error('Error del proveedor simulado') } } }
  const app = createApp({ loadDataset: loadSample, liveClient: client, offlinePace: 0 })
  const response = await app.request('/api/chat', post(chatRequest('¿Cuánto cubren las mediciones?')))
  const events = decodeEvents(await response.text())
  assert.equal(events[0].type, 'tool_start')
  assert.equal(events.some((event) => event.type === 'error'), false)
  assert.deepEqual(events.at(-1), { type: 'done' })
  // Un fallo aislado (un timeout, un 5xx) no tumba el chat en vivo para las preguntas siguientes…
  assert.notEqual((await (await app.request('/api/health')).json()).llm, 'offline')
  // …pero dos seguidos sí lo dejan descansar un rato.
  await (await app.request('/api/chat', post(chatRequest('¿Y el mes de mayor consumo?')))).text()
  assert.equal((await (await app.request('/api/health')).json()).llm, 'offline')
})

test('un fallo aislado no impide que la pregunta siguiente use el modelo', async () => {
  let calls = 0
  const client: LiveClient = { messages: { stream(): ReturnType<LiveClient['messages']['stream']> {
    calls += 1
    if (calls === 1) throw new Error('Tiempo de espera simulado')
    return {
      async *[Symbol.asyncIterator]() { yield textDelta('Respuesta del modelo.') },
      async finalMessage() { return { content: [{ type: 'text', text: 'Respuesta del modelo.', citations: null }], stop_reason: 'end_turn' } as never },
    }
  } } }
  const app = createApp({ loadDataset: loadSample, liveClient: client, offlinePace: 0 })
  await (await app.request('/api/chat', post(chatRequest('Primera pregunta')))).text()
  const second = decodeEvents(await (await app.request('/api/chat', post(chatRequest('Segunda pregunta')))).text())
  assert.equal(calls, 2)
  assert.ok(second.some((event) => event.type === 'text' && event.delta.includes('Respuesta del modelo.')))
})

test('una caída tras recibir texto emite un error legible y un cierre', async () => {
  const client: LiveClient = { messages: { stream() {
    return {
      async *[Symbol.asyncIterator]() {
        yield textDelta('Respuesta parcial.')
        throw new Error('Detalle privado del proveedor')
      },
      async finalMessage() { throw new Error('Flujo incompleto') },
    }
  } } }
  const app = createApp({ loadDataset: loadSample, liveClient: client })
  const response = await app.request('/api/chat', post(chatRequest('Hola')))
  const events = decodeEvents(await response.text())
  assert.deepEqual(events, [
    { type: 'text', delta: 'Respuesta parcial.' },
    { type: 'error', message: 'La respuesta se interrumpió. Puedes volver a preguntar.' },
    { type: 'done' },
  ])
})

test('cerrar el flujo del cliente cancela la solicitud del SDK', { timeout: 2_000 }, async () => {
  let finish!: () => void
  const stopped = new Promise<void>((resolve) => { finish = resolve })
  let aborted = false
  let attempts = 0
  const client: LiveClient = { messages: { stream(_params, { signal }) {
    attempts++
    return {
      async *[Symbol.asyncIterator]() {
        try {
          yield textDelta('Comienzo de respuesta.')
          await setTimeout(60_000, undefined, { signal, ref: false })
        } finally {
          aborted = signal.aborted
          finish()
        }
      },
      async finalMessage() { throw new Error('Se esperaba cancelar antes del final.') },
    }
  } } }
  const app = createApp({ loadDataset: loadSample, liveClient: client })
  const response = await app.request('/api/chat', post(chatRequest('Hola')))
  const reader = response.body!.getReader()
  assert.equal((await reader.read()).done, false)
  await reader.cancel()
  await stopped
  assert.equal(aborted, true)
  assert.equal(attempts, 1)
  const health = await app.request('/api/health')
  assert.equal((await health.json()).llm, 'anthropic')
})

/** Cliente de prueba: pide una herramienta distinta en cada ronda (`rounds` veces) y luego responde con texto. */
function chartRoundsClient(rounds: number, calls: { count: number }): LiveClient {
  return { messages: { stream() {
    const round = calls.count++
    if (round < rounds) {
      const block = toolUse(`tool-${round}`, 'get_equipment', { equipmentId: 'chiller-1' })
      return streamOf([{ type: 'content_block_start', index: 0, content_block: { ...block, input: {} } }],
        { content: [block], stop_reason: 'tool_use' })
    }
    return streamOf([textDelta('Listo, ya te mostré todo.')], {
      content: [{ type: 'text', text: 'Listo, ya te mostré todo.', citations: null }], stop_reason: 'end_turn',
    })
  } } }
}

test('una respuesta de voz con muchas rondas de herramientas (un gráfico por hallazgo) llega al texto final', async () => {
  const calls = { count: 0 }
  const app = createApp({ loadDataset: loadSample, liveClient: chartRoundsClient(10, calls) })
  const response = await app.request('/api/chat', post({ ...chatRequest('¿Qué anomalías detectaste?'), voice: true }))
  const events = decodeEvents(await response.text())
  assert.equal(calls.count, 11)   // 10 rondas de herramientas + la respuesta final
  assert.ok(!events.some((event) => event.type === 'error'), 'no debe fallar por el límite de rondas')
  assert.equal(events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('').trim(), 'Listo, ya te mostré todo.')
  assert.deepEqual(events.at(-1), { type: 'done' })
})

test('un agente que nunca termina se corta en el tope de rondas y la pregunta se responde localmente', async () => {
  const calls = { count: 0 }
  const app = createApp({ loadDataset: loadSample, liveClient: chartRoundsClient(Infinity, calls) })
  const response = await app.request('/api/chat', post(chatRequest('Dame todo')))
  const events = decodeEvents(await response.text())
  assert.equal(calls.count, MAX_AGENT_TURNS)
  assert.ok(events.some((event) => event.type === 'text'), 'el modo sin conexión contesta en lugar de dejar la pregunta sin respuesta')
  assert.deepEqual(events.at(-1), { type: 'done' })
})
