import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { bridgeSentence, buildBillBridge } from '../../shared/billBridge.js'
import { buildMonthProfiles, monthFacts } from '../../shared/months.js'
import { createToolRunner } from '../src/agent/tools.js'
import { dataRoot } from '../src/dataset.js'
import { loadSample } from './support.js'

const { data } = loadSample()

test('el día típico del periodo coincide con los perfiles de la muestra', () => {
  const actual = buildMonthProfiles(data.hourly, null)
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(data.profiles).sort())
  for (const [equipmentId, expected] of Object.entries(data.profiles)) {
    for (const type of ['weekday', 'weekend', 'p10', 'p90'] as const) {
      assert.equal(actual[equipmentId][type].length, 24)
      expected[type].forEach((value, hour) => {
        assert.ok(Math.abs(actual[equipmentId][type][hour] - value) <= 0.02, `${equipmentId} · ${type} · hora ${hour}`)
      })
    }
  }
})

test('los precios marginales mensuales coinciden con los del pipeline de muestra', () => {
  const { prices: { monthly } } = JSON.parse(readFileSync(join(dataRoot, 'sample', 'meta.json'), 'utf8'))
  const facts = monthFacts(data.bills, data.summary.money.fxPENperUSD)
  assert.deepEqual(facts.map(({ month }) => month), monthly.months)
  facts.forEach(({ month, marginalPENperKwh }, index) => {
    assert.ok(Math.abs(marginalPENperKwh - monthly.marginalPENperKwh[index]) < 1e-4, month)
  })
})

test('get_profile lee el mes pedido, conserva el perfil global y contempla meses sin mediciones', async () => {
  const { call, invoke } = createToolRunner(data, () => {}, new AbortController().signal)
  const params = { equipmentId: 'chiller-1', dayType: 'weekday' as const }
  const global = await call('get_profile', params)
  const july = await call('get_profile', { ...params, month: '2026-07' })
  const september = await call('get_profile', { ...params, month: '2026-09' })
  assert.deepEqual(global.kw, data.profiles[params.equipmentId].weekday)
  assert.deepEqual(july.kw, buildMonthProfiles(data.hourly, '2026-07')[params.equipmentId].weekday)
  assert.equal(july.month, '2026-07')
  assert.notDeepEqual(july.kw, global.kw)
  assert.notDeepEqual(july.kw, september.kw)
  assert.equal((await call('get_profile', { ...params, month: '2026-10' })).kw, null)
  assert.equal((await invoke('get_profile', { ...params, month: 'julio' })).ok, false)
})

test('get_month_facts devuelve el total sin IGV y la hora del pico que corresponde al máximo', async () => {
  const { call } = createToolRunner(data, () => {}, new AbortController().signal)
  const months = await call('get_month_facts', {})
  const july = '2026-07'
  const bill = data.bills.find((entry) => entry.month === july)!
  const [fact] = await call('get_month_facts', { month: july })
  assert.equal(months.length, data.bills.length)
  assert.equal(fact.billPEN, bill.totalAllInExIgvPEN)
  assert.equal(fact.energyMWh, bill.energyBrgMWh)
  assert.equal(fact.maxDemandKw, Math.max(bill.maxDemandHpKw, bill.maxDemandHfpKw))
  assert.equal(fact.maxDemandAt, bill.maxDemandHfpAt)
  assert.deepEqual(await call('get_month_facts', { month: '2026-10' }), [])
})

test('el desglose del agente cierra en soles y coincide entre comparación y hechos del mes', async () => {
  const { call } = createToolRunner(data, () => {}, new AbortController().signal)
  const monthA = '2026-04', monthB = '2026-09'
  const bridge = buildBillBridge(data.bills, monthA, monthB, data.summary.money.fxPENperUSD)!
  const comparison = await call('compare_months', { monthA, monthB })
  const [fact] = await call('get_month_facts', { month: monthB })
  assert.ok(comparison.puenteRecibo)
  assert.deepEqual(fact.puenteRecibo, comparison.puenteRecibo)
  const { fromPEN, toPEN, dominant, steps, frase } = comparison.puenteRecibo
  assert.equal(fromPEN, 75_946)
  assert.equal(toPEN, 144_261)
  assert.deepEqual(steps.map(({ deltaPEN }) => deltaPEN), [-1_536, 65_549, 646, 3_656])
  assert.equal(steps.reduce((sum, { deltaPEN }) => sum + deltaPEN, 0), toPEN - fromPEN)
  assert.equal(dominant, 'precio')
  assert.equal(frase, bridgeSentence(bridge))
  assert.equal((await call('get_month_facts', { month: monthA }))[0].puenteRecibo, undefined)
})

test('las herramientas omiten el desglose si un recibo carece de subtotales', async () => {
  const monthA = '2026-04', monthB = '2026-09'
  const bills = data.bills.map((bill) => bill.month === monthB ? { ...bill, lines: [] } : bill)
  const { call } = createToolRunner({ ...data, bills }, () => {}, new AbortController().signal)
  assert.equal((await call('compare_months', { monthA, monthB })).puenteRecibo, undefined)
  assert.equal((await call('get_month_facts', { month: monthB }))[0].puenteRecibo, undefined)
})

test('la comparación de recibos funciona sin mediciones de algún mes', async () => {
  const monthA = '2026-04', monthB = '2026-09'
  const dataset = { ...data, monthly: { ...data.monthly, months: [] } }
  const { call } = createToolRunner(dataset, () => {}, new AbortController().signal)
  const result = await call('compare_months', { monthA, monthB })
  assert.ok(result.puenteRecibo)
  assert.equal(result.totalMedidoKwh, null)
})

test('la demanda máxima de cada mes va con la hora de ESA demanda (no con la de hora punta)', () => {
  const facts = monthFacts(data.bills, data.summary.money.fxPENperUSD)
  for (const f of facts) {
    const bill = data.bills.find((b) => b.month === f.month)!
    const expected = bill.maxDemandHpKw >= bill.maxDemandHfpKw ? bill.maxDemandHpAt : bill.maxDemandHfpAt
    assert.equal(f.maxDemandAt, expected, f.month)
    assert.equal(f.maxDemandKw, Math.max(bill.maxDemandHpKw, bill.maxDemandHfpKw), f.month)
  }
  // Abril: el pico (≈ 535 kW) fue fuera de punta, el 15 a las 10:15; el de hora punta fue menor (≈ 487 kW, el 16 a las 19:15).
  assert.equal(facts[0].maxDemandAt, '2026-04-15T10:15:00')
})

test('get_month_facts da la cobertura medida del mes (tableros generales oficiales / MWh facturados) y las cifras impresas del recibo', async () => {
  const { call } = createToolRunner(data, () => {}, new AbortController().signal)
  const facts = await call('get_month_facts', {})
  for (const fact of facts) {
    const index = data.monthly.months.indexOf(fact.month)
    const measured = ['tg-tr1', 'tg-tr2', 'tge'].reduce((sum, id) => sum + data.monthly.points[id].kwh[index], 0) / 1000
    const measuredMWh = fact.energiaMedidaPorLosTablerosMWh!, coverage = fact.coberturaMedidaDelMesPct!
    assert.ok(Math.abs(measuredMWh - measured) <= 0.05, `${fact.month}: MWh medidos`)
    assert.ok(Math.abs(coverage - measured / fact.energyMWh * 100) <= 0.06, `${fact.month}: cobertura`)
    assert.ok(coverage > 60 && coverage < 100)
  }
  const [first, second] = facts
  assert.equal(first.vecesElPrecioDelPrimerMes, undefined, 'el primer mes no se compara consigo mismo')
  assert.equal(second.vecesElPrecioDelPrimerMes, Math.round(second.energyPriceUSDperMWh! / first.energyPriceUSDperMWh! * 10) / 10)
})
