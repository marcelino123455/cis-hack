import assert from 'node:assert/strict'
import { monthFacts, monthRangeDates } from '../../shared/months.js'
import { test } from 'node:test'
import { Hono } from 'hono'
import type { BiChartResponse } from '../../shared/bi.js'
import { buildChart, buildFindingEvidenceChart } from '../src/bi/charts.js'
import { measuredCostCopy } from '../../shared/chartCopy.js'
import type { BiClient } from '../src/bi/planner.js'
import { registerBi } from '../src/bi/routes.js'
import { planWithRules } from '../src/bi/rules.js'
import { loadSample, post } from './support.js'

const { data } = loadSample()

function appWith(client: BiClient | null) {
  const app = new Hono()
  registerBi(app, loadSample, { client, model: 'm' })
  return app
}

test('buildChart agrupa por mes, día, perfil y equipo con unidades coherentes', () => {
  const months = buildChart(data, { title: 't', equipmentIds: ['chiller-1', 'chiller-2'], metric: 'kwh', groupBy: 'month' })
  assert.equal(months.kind, 'bar')
  assert.equal(months.labels.length, 6)
  assert.equal(months.series.length, 2)
  const sum = months.series[0].values.reduce<number>((a, v) => a + (v ?? 0), 0)
  assert.ok(Math.abs(sum - months.totals[0].value) / months.totals[0].value < 0.01)

  const profile = buildChart(data, { title: 't', equipmentIds: ['light-2'], metric: 'kw', groupBy: 'hourOfDay' })
  assert.equal(profile.labels.length, 24)
  assert.equal(profile.unit, 'kW')

  const night = buildChart(data, { title: 't', equipmentIds: ['light-1'], metric: 'kwh', groupBy: 'hourOfDay', fromHour: 0, toHour: 7 })
  assert.deepEqual(night.labels, ['00h', '01h', '02h', '03h', '04h', '05h', '06h'])

  const ranking = buildChart(data, { title: 't', equipmentIds: ['tg-tr2', 'tg-tr1', 'tge'], metric: 'pen', groupBy: 'equipment' })
  assert.equal(ranking.series.length, 1)
  assert.equal(ranking.labels.length, 3)
  assert.equal(ranking.unit, 'S/')
})

test('el costo usa el precio del recibo de cada mes y suma esos costos para todo el periodo', () => {
  const spec = { title: 'Costo mensual del aire', equipmentIds: ['chiller-1'], groupBy: 'month' as const }
  const costs = buildChart(data, { ...spec, metric: 'pen' })
  const facts = monthFacts(data.bills, data.summary.money.fxPENperUSD)
  const expected = facts.map(({ month, marginalPENperKwh }, i) => {
    const filter = { ...spec, ...monthRangeDates(month) }
    const energy = buildChart(data, { ...filter, metric: 'kwh' })
    const cost = buildChart(data, { ...filter, metric: 'pen' })
    const kwh = energy.totals[0].value
    assert.ok(Math.abs(cost.series[0].values[0]! - kwh * marginalPENperKwh) < 0.06)
    assert.equal(cost.series[0].values[0], costs.series[0].values[i])
    assert.equal(cost.totals[0].value, Math.round(kwh * marginalPENperKwh))
    return kwh * marginalPENperKwh
  })
  assert.equal(costs.totals[0].value, Math.round(expected.reduce((total, cost) => total + cost, 0)))
  assert.match(costs.note, /a precio de cada mes, sin IGV/)
})

test('los gráficos en soles de equipos distinguen el costo estimado del importe del recibo', () => {
  const title = 'Costo estimado de la energía medida'
  const note = 'Es lo que cuesta la energía que miden los medidores (≈ 82 % de la electricidad facturada), no el total del recibo.'
  const spec = planWithRules(data, '¿Cuánto cuestan las luces por mes?')
  assert.equal(spec.title, title)
  const chart = buildChart(data, { ...spec, title: 'Importe del recibo' })
  assert.equal(chart.spec.title, title)
  assert.ok(chart.series.every(({ label }) => label.startsWith(title)))
  assert.ok(chart.note.includes(note))
  const ranking = buildChart(data, { ...spec, groupBy: 'equipment' })
  assert.equal(ranking.series[0].label, title)
  const saved = measuredCostCopy({ ...chart, spec: { ...chart.spec, title: 'Gasto' }, note: 'Estimación antigua.' })
  assert.equal(saved.spec.title, title)
  assert.equal(saved.note, `Estimación antigua. ${note}`)
  const billed = buildFindingEvidenceChart(data, 'reactive-charge')
  assert.equal(measuredCostCopy(billed), billed)
  assert.equal(billed.series[0].label, 'Recargo en el recibo')
})

test('un mes sin lecturas responde con un estado legible', () => {
  assert.throws(() => buildChart(data, {
    title: 'Aire en octubre', equipmentIds: ['chiller-1'], metric: 'kwh', groupBy: 'equipment', ...monthRangeDates('2026-10'),
  }), /No hay lecturas para el periodo elegido/)
})

test('el analizador usa el mes visible para un día típico y mantiene la tendencia mensual', async () => {
  const app = appWith(null)
  const month = '2026-07'
  const base = { title: 'Consumo por mes', equipmentIds: ['chiller-1'], groupBy: 'month', metric: 'kwh' }
  const trend = await app.request('/api/bi/chart', post({ prompt: 'Ahora en soles', base, month }))
  const profile = await app.request('/api/bi/chart', post({ prompt: 'Muéstralo como día típico', base, month }))
  assert.equal(trend.status, 200)
  assert.equal(profile.status, 200)
  assert.equal((await trend.json()).chart.labels.length, 6)
  const { spec } = (await profile.json()).chart
  assert.equal(spec.groupBy, 'hourOfDay')
  assert.deepEqual({ startDate: spec.startDate, endDate: spec.endDate }, monthRangeDates(month))
})

test('buildChart pasa a días si se piden demasiadas horas y rechaza equipos inválidos', () => {
  const long = buildChart(data, { title: 't', equipmentIds: ['tg-tr1'], metric: 'kw', groupBy: 'hour' })
  assert.ok(long.labels.length <= 400)
  assert.match(long.note, /por día/)
  const week = buildChart(data, { title: 't', equipmentIds: ['tg-tr1'], metric: 'kw', groupBy: 'hour', startDate: '2026-07-01', endDate: '2026-07-03' })
  assert.equal(week.labels.length, 72)
  assert.throws(() => buildChart(data, { title: 't', equipmentIds: ['nada'], metric: 'kw', groupBy: 'day' }), /No existe/)
})

test('las reglas entienden pedidos frecuentes en español', () => {
  const a = planWithRules(data, 'Compárame los chillers en hora punta de julio')
  assert.deepEqual(a.equipmentIds, ['chiller-1', 'chiller-2'])
  assert.equal(a.fromHour, 18)
  assert.equal(a.startDate?.slice(5, 7), '07')
  const b = planWithRules(data, '¿Cuánto me cuestan las luces de noche?')
  assert.equal(b.metric, 'pen')
  assert.deepEqual([b.fromHour, b.toHour], [0, 7])
  assert.ok(b.equipmentIds.every((id) => id.startsWith('light-')))
  const c = planWithRules(data, 'ranking de qué consume más')
  assert.equal(c.groupBy, 'equipment')
  const d = planWithRules(data, 'perfil del piso 2')
  assert.deepEqual(d.equipmentIds, ['light-2'])
  assert.equal(d.groupBy, 'hourOfDay')
})

test('las reglas modifican el gráfico actual sin perder lo que no se menciona', () => {
  const base = planWithRules(data, 'compara los chillers en hora punta de julio')
  const soles = planWithRules(data, 'ahora en soles', base)
  assert.equal(soles.metric, 'pen')
  assert.deepEqual(soles.equipmentIds, base.equipmentIds)
  assert.equal(soles.fromHour, 18)
  assert.equal(soles.startDate, base.startDate)
  const piso = planWithRules(data, 'solo el piso 2', soles)
  assert.deepEqual(piso.equipmentIds, ['light-2'])
  assert.equal(piso.metric, 'pen')
  const todo = planWithRules(data, 'todo el día y todo el periodo', piso)
  assert.equal(todo.fromHour, undefined)
  assert.equal(todo.startDate, undefined)
})

test('/api/bi/chart envía el gráfico actual a la IA cuando se pide un ajuste', async () => {
  let sent = ''
  const client: BiClient = { messages: { async create(body) {
    sent = String(body.messages[0].content)
    return { content: [{ type: 'tool_use', id: 't', name: 'crear_grafico', caller: { type: 'direct' },
      input: { title: 'x', equipmentIds: ['chiller-1'], metric: 'pen', groupBy: 'month' } }] as never }
  } } }
  const base = { title: 'b', equipmentIds: ['chiller-1'], metric: 'kwh', groupBy: 'month' }
  const r = await (await appWith(client).request('/api/bi/chart', post({ prompt: 'en soles', base }))).json() as BiChartResponse
  assert.match(sent, /Gráfico actual/)
  assert.equal(r.chart.spec.metric, 'pen')
})

test('/api/bi/chart usa la IA si responde con la herramienta', async () => {
  const client: BiClient = { messages: { async create() {
    return { content: [
      { type: 'tool_use', id: 't1', name: 'crear_grafico', caller: { type: 'direct' },
        input: { title: 'Chillers por mes', equipmentIds: ['chiller-1'], metric: 'kwh', groupBy: 'month' } },
      { type: 'text', text: 'Muestra el consumo mensual.', citations: null },
    ] as never }
  } } }
  const res = await appWith(client).request('/api/bi/chart', post({ prompt: 'chillers por mes' }))
  const body = await res.json() as BiChartResponse
  assert.equal(res.status, 200)
  assert.equal(body.source, 'ia')
  assert.equal(body.chart.spec.title, 'Chillers por mes')
  assert.equal(body.explanation, 'Muestra el consumo mensual.')
})

test('/api/bi/chart cae a las reglas si la IA falla o elige algo inválido', async () => {
  const broken: BiClient = { messages: { async create() { throw new Error('cuota') } } }
  const r1 = await (await appWith(broken).request('/api/bi/chart', post({ prompt: 'luces por mes' }))).json() as BiChartResponse
  assert.equal(r1.source, 'reglas')
  const invalid: BiClient = { messages: { async create() {
    return { content: [{ type: 'tool_use', id: 't', name: 'crear_grafico', caller: { type: 'direct' }, input: { title: 'x', equipmentIds: [], metric: 'kwh', groupBy: 'month' } }] as never }
  } } }
  const r2 = await (await appWith(invalid).request('/api/bi/chart', post({ prompt: 'aire por mes' }))).json() as BiChartResponse
  assert.equal(r2.source, 'reglas')
  assert.deepEqual(r2.chart.spec.equipmentIds, ['tg-tr2'])
})

test('/api/bi/chart cuenta el gasto y no llama a la IA si se alcanzó el tope', async () => {
  let calls = 0
  const recorded: unknown[] = []
  let over = false
  const client: BiClient = { messages: { async create() {
    calls++
    return { usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'tool_use', id: 't', name: 'crear_grafico', caller: { type: 'direct' },
      input: { title: 'x', equipmentIds: ['tge'], metric: 'kwh', groupBy: 'month' } }] as never }
  } } }
  const app = new Hono()
  registerBi(app, loadSample, { client, model: 'm', spend: { record: (_m, u) => recorded.push(u), exceeded: () => over } })
  const r1 = await (await app.request('/api/bi/chart', post({ prompt: 'emergencia por mes' }))).json() as BiChartResponse
  assert.equal(r1.source, 'ia')
  assert.deepEqual(recorded, [{ input_tokens: 1000, output_tokens: 100 }])
  over = true
  const r2 = await (await app.request('/api/bi/chart', post({ prompt: 'emergencia por mes' }))).json() as BiChartResponse
  assert.equal(r2.source, 'reglas')
  assert.equal(calls, 1)
  assert.equal((await (await app.request('/api/bi/health')).json()).ia, false)
})

test('/api/bi/chart acepta un spec directo y valida la entrada', async () => {
  const app = appWith(null)
  const ok = await app.request('/api/bi/chart', post({ spec: { title: 'x', equipmentIds: ['tge'], metric: 'kw', groupBy: 'day' } }))
  assert.equal(ok.status, 200)
  assert.equal((await app.request('/api/bi/chart', post({ prompt: '' }))).status, 400)
  assert.equal((await app.request('/api/bi/chart', post({ spec: { title: 'x', equipmentIds: ['zzz'], metric: 'kw', groupBy: 'day' } }))).status, 422)
  assert.deepEqual(await (await app.request('/api/bi/health')).json(), { ia: false, model: null })
})

test('el gráfico mensual de kWh usa el consumo oficial de cada mes (el mismo de get_summary), no la suma de horas con lectura', () => {
  const ids = ['tg-tr1', 'tg-tr2', 'tge']
  const chart = buildChart(data, { title: 't', equipmentIds: ids, metric: 'kwh', groupBy: 'month' })
  for (const [row, id] of ids.entries()) {
    const official = data.monthly.points[id].kwh
    // Los seis meses completos coinciden con el valor mensual oficial (redondeado a 0,1 kWh), no con las horas con lectura.
    chart.series[row].values.forEach((value, i) => assert.ok(Math.abs((value ?? 0) - official[i]) <= 0.06, `${id} ${chart.labels[i]}: ${value} ≠ ${official[i]}`))
    assert.ok(Math.abs(chart.totals[row].value - official.reduce((a, v) => a + v, 0)) < 1, `${id}: el total debe ser la suma de los meses oficiales`)
  }
  // Con un filtro de horas ya no es el mes completo: se vuelve a la suma de las horas pedidas (menor que el mes).
  const night = buildChart(data, { title: 't', equipmentIds: ['tg-tr2'], metric: 'kwh', groupBy: 'month', fromHour: 0, toHour: 8 })
  assert.ok((night.series[0].values[0] ?? 0) < data.monthly.points['tg-tr2'].kwh[0])
  // El total por equipo del periodo también es la suma de los meses oficiales.
  const byEquipment = buildChart(data, { title: 't', equipmentIds: ids, metric: 'kwh', groupBy: 'equipment' })
  ids.forEach((id, i) => assert.ok(Math.abs(byEquipment.totals[i].value - data.monthly.points[id].kwh.reduce((a, v) => a + v, 0)) < 1))
})
