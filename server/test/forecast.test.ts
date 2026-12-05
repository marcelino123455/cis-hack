import assert from 'node:assert/strict'
import test from 'node:test'
import { createToolRunner } from '../src/agent/tools.js'
import { loadSample } from './support.js'

const { data } = loadSample()
const run = () => createToolRunner(data, () => {}, new AbortController().signal).call

const billed = (month: string) => data.bills.find((bill) => bill.month === month)!.energyBrgMWh
const days = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
const close = (a: number, b: number, tolerance = 0.06) => assert.ok(Math.abs(a - b) <= tolerance, `${a} ≠ ${b}`)

test('forecast_month proyecta setiembre solo con abril–agosto y lo compara con el recibo real', async () => {
  const forecast = await run()('forecast_month', { month: '2026-09' })
  assert.deepEqual(forecast.mesesUsados.map(({ month }: { month: string }) => month), ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08'])
  const expected = billed('2026-08') / days('2026-08') * days('2026-09')   // ritmo diario de agosto × 30 días
  close(forecast.proyeccionCentralMWh, expected)
  close(forecast.proyeccionRitmoDiarioMWh, expected)
  assert.equal(forecast.realMWh, billed('2026-09'))
  close(forecast.errorPct!, (expected - billed('2026-09')) / billed('2026-09') * 100, 0.15)
  assert.ok(Math.abs(forecast.errorPct!) < 3, 'con la muestra, el error de setiembre es de un par de puntos como mucho')
})

test('forecast_month proyecta octubre (sin recibo) con rango y la prueba del método en meses anteriores', async () => {
  const forecast = await run()('forecast_month', { month: '2026-10' })
  close(forecast.proyeccionCentralMWh, billed('2026-09') / days('2026-09') * days('2026-10'))
  assert.equal(forecast.realMWh, null)
  assert.equal(forecast.errorPct, null)
  const [low, high] = forecast.rangoMWh as [number, number]
  assert.ok(low <= forecast.proyeccionCentralMWh && forecast.proyeccionCentralMWh <= high)
  assert.equal(forecast.pruebaEnMesesAnteriores.length, 5)   // mayo … setiembre, cada uno con solo el mes previo
  for (const row of forecast.pruebaEnMesesAnteriores as { month: string; realMWh: number; proyectadoMWh: number; errorPct: number }[]) {
    close(row.realMWh, billed(row.month))
    close(row.errorPct, (row.proyectadoMWh - row.realMWh) / row.realMWh * 100, 0.15)
  }
  const mean = forecast.pruebaEnMesesAnteriores.reduce((s: number, row: { errorPct: number }) => s + Math.abs(row.errorPct), 0) / 5
  close(forecast.errorMedioAbsolutoPct!, mean, 0.15)
})

test('forecast_month exige tres meses de historia', async () => {
  const { invoke } = createToolRunner(data, () => {}, new AbortController().signal)
  assert.equal((await invoke('forecast_month', { month: '2026-06' })).ok, false)
})
