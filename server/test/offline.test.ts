import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChatEvent, UiAction } from '../../shared/types.js'
import { createApp } from '../src/app.js'
import { streamOffline } from '../src/agent/offline.js'
import { energy, number, power, soles, sum } from '../src/series.js'
import { simulate } from '../src/simulate.js'
import { chatRequest, decodeEvents, loadSample, post } from './support.js'

const { data } = loadSample()
const best = [...data.findings].sort((a, b) => a.rank - b.rank)[0]
const bills = [...data.bills].sort((a, b) => a.month.localeCompare(b.month))
const latest = bills.at(-1)!
const coverage = number(data.summary.energy.coverageVsBillPct, 1)
const demand = Math.max(data.summary.demand.maxHpKw, data.summary.demand.maxHfpKw)

const intents: { question: string; tool?: string; expected: string; action?: UiAction['type'] }[] = [
  { question: '¿Dónde se va la plata?', tool: 'get_summary', expected: soles(data.summary.money.avgMonthlyBillPEN), action: 'highlight' },
  { question: '¿Qué consume más?', tool: 'get_summary', expected: energy(data.summary.topEquipment[0].kwh), action: 'focus' },
  { question: '¿Qué pasa de noche?', tool: 'get_profile', expected: number(data.summary.energy.closedHoursPct, 1) + ' %', action: 'set_hour' },
  { question: '¿Cómo ahorro más rápido?', tool: 'list_findings', expected: best.title.toLowerCase(), action: 'open_finding' },
  { question: '¿Qué debería hacer primero?', tool: 'list_findings', expected: best.title.toLowerCase(), action: 'open_finding' },
  { question: 'Explícame el Chiller 1', tool: 'get_equipment', expected: energy(sum(data.monthly.points['chiller-1'].kwh)), action: 'focus' },
  { question: '¿Cómo es el perfil del Chiller 1 el sábado a las 8 p. m.?', tool: 'get_profile', expected: power(data.profiles['chiller-1'].weekend[20]), action: 'set_hour' },
  { question: 'Compara el Chiller 1 y el Chiller 2', tool: 'compare_equipment', expected: energy(sum(data.monthly.points['chiller-2'].kwh)), action: 'highlight' },
  { question: '¿Qué es la hora punta?', tool: 'get_summary', expected: power(data.summary.demand.maxHpKw), action: 'set_hour' },
  { question: '¿Y si prendo los chillers 1,5 horas más tarde?', tool: 'simulate_saving', expected: soles(simulate(data, { action: 'chiller_late_start', params: { hours: 1.5 } }).annualPEN), action: 'highlight' },
  { question: '¿Cuánto margen queda en el contrato?', tool: 'get_summary', expected: power(demand) },
  { question: '¿Cuánto cubren las mediciones?', tool: 'get_summary', expected: coverage + ' %' },
  { question: '¿Qué dice el último recibo?', tool: 'get_bill', expected: soles(latest.totalAllInPEN) },
  { question: `¿Cuánto fue el recibo de ${bills[0].month}?`, tool: 'get_bill', expected: soles(bills[0].totalAllInPEN) },
  { question: '¿Por qué me cobran por energía reactiva?', tool: 'simulate_saving', expected: soles(sum(bills.map(({ reactiveExcessPEN }) => reactiveExcessPEN)) * 12 / bills.length) },
  { question: 'Muéstrame el unifilar', tool: 'get_installation', expected: 'Transformador TR-2', action: 'set_view' },
  { question: `¿Cuánto consumió el Chiller 1 el ${data.summary.site.periodStart}?`, tool: 'query_period', expected: energy(sum(data.hourly.kw['chiller-1'].slice(0, 24).filter((kw) => kw !== null))), action: 'focus' },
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
  assert.deepEqual(events[0], { type: 'tool_start', id: 'vatio-1', name: 'get_equipment', label: 'Revisando el consumo del Chiller 1' })
  assert.ok(events.some((event) => event.type === 'ui' && event.action.type === 'focus' && event.action.equipmentId === 'chiller-1'))
  assert.ok(events.some((event) => event.type === 'text'))
  assert.equal(events.at(-2)?.type, 'suggestions')
  assert.deepEqual(events.at(-1), { type: 'done' })
})
