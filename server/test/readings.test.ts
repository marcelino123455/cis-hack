import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { dataRoot } from '../src/dataset.js'
import { createToolRunner } from '../src/agent/tools.js'
import { loadSample } from './support.js'

const { data } = loadSample()
const run = () => createToolRunner(data, () => {}, new AbortController().signal)
/** Cifras recalculadas con SQL directo sobre la base, sin pasar por el código de la app. */
const sql = new DatabaseSync(join(dataRoot, 'sample', 'vatio.sqlite'), { readOnly: true })

test('find_readings coincide con SQL: días en que las luces del piso 2 pasaron de 25 kW a las 3 a. m. de junio', async () => {
  const result = await run().call('find_readings', {
    equipmentId: 'light-2', startDate: '2026-06-01', endDate: '2026-06-30', fromHour: 3, toHour: 4, aboveKw: 25,
  })
  const rows = sql.prepare(`SELECT substr(ts_lima, 1, 10) AS fecha, kw FROM hourly_readings
    WHERE equipment_id = 'light-2' AND ts_lima >= '2026-06-01' AND ts_lima < '2026-07-01'
      AND CAST(substr(ts_lima, 12, 2) AS INTEGER) = 3 AND kw > 25 ORDER BY ts_lima`).all() as { fecha: string; kw: number }[]
  const valid = (sql.prepare(`SELECT COUNT(*) AS n FROM hourly_readings WHERE equipment_id = 'light-2' AND ts_lima >= '2026-06-01'
    AND ts_lima < '2026-07-01' AND CAST(substr(ts_lima, 12, 2) AS INTEGER) = 3 AND kw IS NOT NULL`).get() as { n: number }).n
  assert.ok(rows.length > 0, 'la muestra tiene días de junio con más de 25 kW a las 3 a. m.')
  assert.equal(result.horasQueCumplen, rows.length)
  assert.deepEqual(result.fechasDistintas, rows.map((row) => row.fecha))
  assert.deepEqual((result.listado as { fecha: string; hora: string; kw: number }[]).map((row) => [row.fecha, row.kw]),
    rows.map((row) => [row.fecha, Math.round(row.kw * 10) / 10]))
  assert.ok((result.listado as { hora: string }[]).every((row) => row.hora === '03:00'))
  assert.equal(result.horasConLectura, valid)
  assert.equal(result.horasConLectura + result.horasSinLectura, 30)   // 30 días × 1 hora
})

test('find_readings exige un umbral y respeta belowKw y el límite', async () => {
  const { invoke, call } = run()
  assert.equal((await invoke('find_readings', { equipmentId: 'light-2', startDate: '2026-06-01', endDate: '2026-06-30' })).ok, false)
  const low = await call('find_readings', { equipmentId: 'light-2', startDate: '2026-06-01', endDate: '2026-06-30', fromHour: 3, toHour: 4, belowKw: 1, limit: 3 })
  const expected = (sql.prepare(`SELECT COUNT(*) AS n FROM hourly_readings WHERE equipment_id = 'light-2' AND ts_lima >= '2026-06-01'
    AND ts_lima < '2026-07-01' AND CAST(substr(ts_lima, 12, 2) AS INTEGER) = 3 AND kw < 1`).get() as { n: number }).n
  assert.equal(low.horasQueCumplen, expected)
  assert.ok(low.listado.length <= 3)
  assert.ok((low.listado as { kw: number }[]).every((row) => row.kw < 1))
  if (expected > 3) assert.equal(low.sinListar, expected - 3)
})

test('query_period de un mes completo entrega el total oficial en kwh y lo observado aparte (y coincide con SQL)', async () => {
  const { call } = run()
  type Period = { equipmentId: string; equipo: string; desde: string; hasta: string; kwh: number; kwhSoloHorasConLectura: number; totalMensualKwh?: number; nota?: string }
  const july = await call('query_period', { equipmentId: 'tg-tr2', startDate: '2026-07-01', endDate: '2026-07-31' }) as Period
  const monthly = (sql.prepare(`SELECT kwh FROM monthly_kwh WHERE equipment_id = 'tg-tr2' AND month = '2026-07'`).get() as { kwh: number }).kwh
  assert.equal(july.kwh, Math.round(monthly), 'kwh de un mes completo es el total oficial')
  assert.equal(july.equipmentId, 'tg-tr2')
  assert.ok(july.equipo.length > 0 && july.desde === '2026-07-01' && july.hasta === '2026-07-31', 'la cifra trae su equipo y su periodo')
  const observed = (sql.prepare(`SELECT SUM(kw) AS kwh FROM hourly_readings WHERE equipment_id = 'tg-tr2' AND ts_lima >= '2026-07-01'
    AND ts_lima < '2026-08-01' AND kw IS NOT NULL`).get() as { kwh: number }).kwh
  assert.ok(Math.abs(july.kwhSoloHorasConLectura - observed) < 0.5, `observado ${july.kwhSoloHorasConLectura} ≠ SQL ${observed}`)
  assert.ok(july.kwhSoloHorasConLectura <= july.kwh + 1, 'lo observado no supera al total que estima los huecos')
  assert.match(july.nota!, /kwhSoloHorasConLectura/)
  // Una ventana que no es un mes completo no inventa el total mensual.
  const partial = await call('query_period', { equipmentId: 'tg-tr2', startDate: '2026-07-01', endDate: '2026-07-15' }) as Period
  assert.equal('kwhSoloHorasConLectura' in partial, false)
  assert.equal(partial.equipo, july.equipo)
})
