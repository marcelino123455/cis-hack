import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SimRequest } from '../../shared/types.js'
import { sum } from '../src/series.js'
import { PRECOOL_NET_FACTOR, REGIME_DAYS, simulate, simRequestSchema } from '../src/simulate.js'
import { loadSample } from './support.js'

const { data } = loadSample()
const hourly = data.hourly
const prices = data.summary.money
// El simulador proyecta el régimen actual (últimos REGIME_DAYS días), no el periodo completo.
const from = Math.max(0, hourly.hours - REGIME_DAYS * 24)
const year = 365 * 24 / (hourly.hours - from)

function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 0.00001, `${actual} ≠ ${expected}`)
}

function testEnergy(action: SimRequest['action'], params: SimRequest['params'], expected: number) {
  const result = simulate(data, { action, params })
  close(result.annualKwh, year * expected)
  close(result.annualPEN, year * expected * prices.marginalPricePerKwhPEN)
  assert.equal(result.peakKwReduction, 0)
  assert.match(result.summary, /sin IGV/)
  assert.ok(result.assumptions.length)
}

const chillers = data.catalog.equipment.filter(({ kind }) => kind === 'chiller')
const [open, closeHour] = data.summary.energy.storeOpenHours
const isClosed = (index: number) => index % 24 < open || index % 24 >= closeHour

test('retrasar 1,5 h evita una hora y media del arranque real de cada enfriador', () => {
  let expected = 0
  for (const { id } of chillers) {
    const kw = hourly.kw[id]
    for (let start = from; start < hourly.hours; start += 24) {
      const day = kw.slice(start, start + 24)
      const first = day.findIndex((value) => value !== null && value > 0)
      if (first < 0 || first >= closeHour || day.slice(0, first).includes(null)) continue
      expected += (day[first] ?? 0) + (first + 1 < closeHour ? (day[first + 1] ?? 0) / 2 : 0)
    }
  }
  testEnergy('chiller_late_start', { hours: 1.5 }, expected * PRECOOL_NET_FACTOR)
})

test('apagar temprano se calcula sobre el tramo justo antes del cierre real', () => {
  let expected = 0
  for (const { id } of chillers) {
    hourly.kw[id].forEach((value, i) => {
      if (i < from) return
      if (i % 24 === closeHour - 1) expected += value ?? 0
      if (i % 24 === closeHour - 2) expected += (value ?? 0) / 2
    })
  }
  testEnergy('chiller_early_stop', { hours: 1.5 }, expected)
  assert.equal(simulate(data, { action: 'chiller_early_stop', params: { hours: 0 } }).annualPEN, 0)
})

test('las luces se calculan con el tablero general, incluidas las horas cerradas', () => {
  const expected = hourly.kw['tg-tr1'].reduce<number>((total, value, i) => {
    if (i < from) return total
    if (isClosed(i)) return total + (value ?? 0)
    if (i % 24 === closeHour - 1) return total + (value ?? 0) * 0.5
    return total
  }, 0)
  testEnergy('lights_off_hours', { hours: 0.5 }, expected)
})

test('el recorte nocturno usa solo horas con los tres tableros medidos', () => {
  const expected = hourly.kw['tg-tr1'].reduce<number>((total, lights, i) => {
    const hvac = hourly.kw['tg-tr2'][i]
    const emergency = hourly.kw.tge[i]
    return i < from || !isClosed(i) || lights == null || hvac == null || emergency == null
      ? total : total + lights + hvac + emergency
  }, 0)
  testEnergy('night_baseload_cut', { percent: 20 }, expected * 0.2)
  assert.equal(simulate(data, { action: 'night_baseload_cut', params: { pct: 20 } }).annualKwh,
    simulate(data, { action: 'night_baseload_cut', params: { percent: 20 } }).annualKwh)
  const withGap = {
    ...data,
    hourly: { ...hourly, kw: { ...hourly.kw, 'tg-tr2': hourly.kw['tg-tr2'].map((value, i) => (i === from ? null : value)) } },
  }
  const gapResult = simulate(withGap, { action: 'night_baseload_cut', params: { percent: 20 } })
  const removed = [hourly.kw['tg-tr1'][from], hourly.kw['tg-tr2'][from], hourly.kw.tge[from]]
  const removedKwh = removed.every((value) => value !== null) ? sum(removed) : 0
  close(gapResult.annualKwh, (expected - removedKwh) * 0.2 * year)
})

test('la demanda ahorra según el precio por kW al mes y se limita al pico medido', () => {
  const result = simulate(data, { action: 'peak_shave', params: { kw: 25 } })
  assert.equal(result.peakKwReduction, 25)
  assert.equal(result.annualKwh, 0)
  close(result.annualPEN, 25 * prices.pricePerKwPeakPENmonth * 12)
  const max = hourly.kw['tg-tr1'].reduce<number>((peak, lights, i) => {
    const hvac = hourly.kw['tg-tr2'][i]
    const essential = hourly.kw.tge[i]
    return lights == null || hvac == null || essential == null ? peak : Math.max(peak, lights + hvac + essential)
  }, 0)
  close(simulate(data, { action: 'peak_shave', params: { kw: 1e6 } }).peakKwReduction, max)
})

test('el recargo por reactivo se anualiza a partir de los recibos efectivos', () => {
  const result = simulate(data, { action: 'power_factor_fix', params: {} })
  close(result.annualPEN, sum(data.bills.map(({ reactiveExcessPEN }) => reactiveExcessPEN)) * 12 / data.bills.length)
  assert.equal(result.annualKwh, 0)
  assert.equal(result.peakKwReduction, 0)
  assert.equal(simulate({ ...data, bills: [] }, { action: 'power_factor_fix', params: {} }).annualPEN, 0)
})

test('los parámetros de otro escenario, inválidos o ausentes se rechazan', () => {
  for (const example of [
    { action: 'chiller_late_start', params: {} },
    { action: 'lights_off_hours', params: { hours: 25 } },
    { action: 'night_baseload_cut', params: { percent: 101 } },
    { action: 'peak_shave', params: { kw: -1 } },
    { action: 'power_factor_fix', params: { hours: 1 } },
    { action: 'otra', params: {} },
  ]) assert.equal(simRequestSchema.safeParse(example).success, false)
})
