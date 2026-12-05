import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bridgeSentence, buildBillBridge } from '../../shared/billBridge.js'
import { EXPLAIN_SIMPLER } from '../../shared/chatPrompts.js'
import { monthFacts } from '../../shared/months.js'
import type { ChatEvent, UiAction } from '../../shared/types.js'
import { createApp } from '../src/app.js'
import { streamOffline } from '../src/agent/offline.js'
import { number, soles, sum } from '../src/series.js'
import { simulate } from '../src/simulate.js'
import { chatRequest, decodeEvents, loadSample, post } from './support.js'

const { data } = loadSample()
const best = [...data.findings].sort((a, b) => a.rank - b.rank)[0]
const bills = [...data.bills].sort((a, b) => a.month.localeCompare(b.month))
const latest = bills.at(-1)!
const facts = monthFacts(bills, data.summary.money.fxPENperUSD)
const coverage = number(data.summary.energy.coverageVsBillPct, 1)
const comparison = (from: string, to: string) => bridgeSentence(buildBillBridge(data.bills, from, to, data.summary.money.fxPENperUSD)!)

const intents: { question: string; tool?: string; expected: string; action?: UiAction['type'] }[] = [
  { question: '¿Dónde se va la plata?', tool: 'get_summary', expected: soles(data.summary.money.avgMonthlyBillPEN), action: 'highlight' },
  { question: '¿Qué consume más?', tool: 'get_summary', expected: soles(data.summary.topEquipment[0].costPEN), action: 'focus' },
  { question: '¿Qué pasa de noche?', tool: 'get_profile', expected: number(data.summary.energy.closedHoursPct, 1) + ' %', action: 'set_hour' },
  { question: '¿Cómo ahorro más rápido?', tool: 'list_findings', expected: best.title, action: 'open_finding' },
  { question: '¿Qué debería hacer primero?', tool: 'list_findings', expected: best.title, action: 'open_finding' },
  { question: 'Explícame el Chiller 1', tool: 'get_equipment', expected: 'Equipo de aire acondicionado 1', action: 'focus' },
  { question: '¿Cómo es el perfil del Chiller 1 el sábado a las 8 p. m.?', tool: 'get_profile', expected: 'A las 20:00', action: 'set_hour' },
  { question: 'Compara el Chiller 1 y el Chiller 2', tool: 'compare_equipment', expected: 'el mayor gasto estimado', action: 'highlight' },
  { question: '¿Qué es la hora punta?', tool: 'get_summary', expected: 'momento de mayor uso de luz', action: 'set_hour' },
  { question: '¿Y si prendo los chillers 1,5 horas más tarde?', tool: 'simulate_saving', expected: soles(simulate(data, { action: 'chiller_late_start', params: { hours: 1.5 } }).annualPEN), action: 'highlight' },
  { question: '¿Cuánto margen queda en el contrato?', tool: 'get_summary', expected: 'límite contratado' },
  { question: '¿Cuánto cubren las mediciones?', tool: 'get_summary', expected: coverage + ' %' },
  { question: '¿Qué dice el último recibo?', tool: 'get_bill', expected: soles(facts.find((fact) => fact.month === latest.month)!.billPEN) },
  { question: `¿Cuánto fue el recibo de ${bills[0].month}?`, tool: 'get_bill', expected: soles(facts[0].billPEN) },
  { question: '¿Por qué me cobran por energía reactiva?', tool: 'simulate_saving', expected: soles(sum(bills.map(({ reactiveExcessPEN }) => reactiveExcessPEN)) * 12 / bills.length) },
  { question: 'Muéstrame el unifilar', tool: 'get_installation', expected: 'cómo se reparte a los equipos', action: 'set_view' },
  { question: `¿Cuánto consumió el Chiller 1 el ${data.summary.site.periodStart}?`, tool: 'query_period', expected: 'gasto estimado', action: 'focus' },
  { question: `Muéstrame el hallazgo #${best.rank}`, tool: 'get_finding', expected: best.title, action: 'open_finding' },
  { question: '¿Qué tiempo hará mañana?', expected: 'Soy Vatio' },
]

for (const { question, tool, expected, action } of intents) {
  test(question, async () => {
    const events: ChatEvent[] = []
    await streamOffline(data, chatRequest(question), (event) => { events.push(event) }, new AbortController().signal, 0)
    const text = events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('')
    assert.ok(text.includes(expected), text)
    assert.ok(events.filter((event) => event.type === 'text').length > 1)
    if (tool) {
      const start = events.find((event) => event.type === 'tool_start' && event.name === tool)
      assert.ok(start?.type === 'tool_start', `Herramienta esperada: ${tool}`)
      assert.ok(events.some((event) => event.type === 'tool_end' && event.ok && event.id === start.id))
    } else assert.ok(!events.some((event) => event.type === 'tool_start'))
    if (action) assert.ok(events.some((event) => event.type === 'ui' && event.action.type === action))
    const suggestions = events.at(-1)
    assert.ok(suggestions?.type === 'suggestions' && suggestions.items.length >= 2 && suggestions.items.length <= 3)
  })
}

test('el SSE offline emite cámara, texto, seguimientos y done para la interfaz', async () => {
  const app = createApp({ loadDataset: loadSample, liveClient: null, offlinePace: 0 })
  const response = await app.request('/api/chat', post(chatRequest('Explícame el Chiller 1')))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Content-Type'), 'text/event-stream')
  const events = decodeEvents(await response.text())
  assert.deepEqual(events[0], { type: 'tool_start', id: 'vatio-1', name: 'get_equipment', label: 'Revisando el consumo del equipo de aire acondicionado 1', source: 'Medidor del aire acondicionado 1' })
  assert.ok(events.some((event) => event.type === 'ui' && event.action.type === 'focus' && event.action.equipmentId === 'chiller-1'))
  assert.ok(events.some((event) => event.type === 'text'))
  assert.equal(events.at(-2)?.type, 'suggestions')
  assert.deepEqual(events.at(-1), { type: 'done' })
})

const monthlyCases = [
  { question: '¿Por qué subió el recibo en julio?', month: '2026-07', explainsPrice: true },
  { question: '¿Por qué subió el recibo en agosto?', month: '2026-08', explainsPrice: true },
  { question: '¿Por qué subió el recibo en septiembre?', month: '2026-09', explainsPrice: true },
  { question: 'Compara abril con setiembre', month: '2026-09', explainsPrice: true },
  { question: 'Compara el aire en abril con setiembre', month: '2026-09', comparesAir: true },
  { question: 'Muéstrame julio', month: '2026-07' },
]

for (const { question, month, explainsPrice, comparesAir } of monthlyCases) {
  test(`chat sin conexión por mes · ${question}`, async () => {
    const app = createApp({ loadDataset: loadSample, liveClient: null, offlinePace: 0 })
    const response = await app.request('/api/chat', post(chatRequest(question, { month: null })))
    assert.equal(response.status, 200)
    const events = decodeEvents(await response.text())
    const text = events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('')
    const amount = facts.find((fact) => fact.month === month)!.billPEN
    if (explainsPrice) {
      assert.ok(text.startsWith(comparison(bills[0].month, month)), text)
      assert.match(text, /El recibo no indica por qué cambió el precio/)
      assert.match(text, /Pide a Compras/)
    } else {
      assert.ok(text.includes(soles(amount)), text)
      assert.equal(text.match(/S\//g)?.length, 1)
    }
    assert.ok(text.split(/\s+/).length <= 75, text)
    assert.ok(events.some((event) => event.type === 'ui' && event.action.type === 'set_month' && event.action.month === month))
    assert.ok(!events.some((event) => event.type === 'error'))
    if (comparesAir) {
      assert.equal(events.filter((event) => event.type === 'tool_start' && event.name === 'get_profile').length, 2)
      assert.ok(events.some((event) => event.type === 'ui' && event.action.type === 'highlight'
        && event.action.equipmentIds.includes('chiller-1')))
    }
  })
}

test('el chat sin conexión usa el mes que se ve y respeta la selección al explicar su recibo', async () => {
  const app = createApp({ loadDataset: loadSample, liveClient: null, offlinePace: 0 })
  const response = await app.request('/api/chat', post(chatRequest('¿Por qué subió el recibo?', { month: '2026-07' })))
  const events = decodeEvents(await response.text())
  const text = events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('')
  assert.ok(text.startsWith(comparison('2026-04', '2026-07')), text)
  assert.ok(!events.some((event) => event.type === 'ui' && event.action.type === 'set_month'))
  assert.equal((await app.request('/api/chat', post(chatRequest('Hola', { month: '2026-13' })))).status, 400)
})

test('sin un mes visible explica el último recibo frente al primero sin cambiar la vista Todo', async () => {
  const app = createApp({ loadDataset: loadSample, liveClient: null, offlinePace: 0 })
  const response = await app.request('/api/chat', post(chatRequest('¿Por qué cambió el recibo?', { month: null })))
  const events = decodeEvents(await response.text())
  const text = events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('')
  assert.ok(text.startsWith(comparison('2026-04', '2026-09')), text)
  const sources = events.flatMap((event) => event.type === 'tool_start' && event.source ? [event.source] : [])
  assert.deepEqual(sources, ['Recibos de luz de abril y setiembre'])
  assert.ok(!events.some((event) => event.type === 'ui' && event.action.type === 'set_month'))
})

test('una comparación explícita del recibo toma el mes de referencia pedido', async () => {
  const events: ChatEvent[] = []
  const request = chatRequest('¿Por qué subió el recibo en setiembre respecto a julio?', { month: '2026-09' })
  await streamOffline(data, request, (event) => { events.push(event) }, new AbortController().signal, 0)
  const text = events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('')
  assert.ok(text.startsWith(comparison('2026-07', '2026-09')), text)
})

test('el pedido de simplificar ofrece una pregunta guía sin inventar una reformulación ni consultar fuentes', async () => {
  const events: ChatEvent[] = []
  const request = chatRequest(EXPLAIN_SIMPLER, { view: 'building' })
  request.messages.unshift({ role: 'assistant', content: 'Subió el precio.' })
  await streamOffline(data, request, (event) => { events.push(event) }, new AbortController().signal, 0)
  const text = events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('')
  assert.match(text, /^Sin conexión no puedo reformular la respuesta/)
  const suggestions = events.at(-1)
  assert.ok(suggestions?.type === 'suggestions' && text.includes(suggestions.items[0]))
  assert.ok(!events.some((event) => event.type === 'tool_start'))
  assert.ok(text.split(/\s+/).length <= 20)
})

test('el aire de noche usa el perfil del mes visible y resalta los chillers', async () => {
  const events: ChatEvent[] = []
  await streamOffline(data, chatRequest('¿Qué pasó con el aire de noche?', { month: '2026-09' }), (event) => { events.push(event) }, new AbortController().signal, 0)
  const text = events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join('')
  assert.match(text, /día típico de setiembre, el aire acondicionado/)
  assert.ok(events.some((event) => event.type === 'ui' && event.action.type === 'highlight' && event.action.equipmentIds.includes('chiller-1')))
  assert.ok(!events.some((event) => event.type === 'ui' && event.action.type === 'set_month'))
})
