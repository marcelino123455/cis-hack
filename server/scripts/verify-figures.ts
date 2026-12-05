/**
 * Desde server/: node --import tsx scripts/verify-figures.ts [--dir <carpeta>]
 * Contrasta SQL independiente con /api/data y herramientas, en memoria y sin modelo.
 */
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createToolRunner } from '../src/agent/tools.js'
import { createApp } from '../src/app.js'
import { createDatasetLoader, dataRoot, datasetMonths, type Dataset } from '../src/dataset.js'
import { openReadonlyDatabase } from '../src/db.js'
import { createSpendTracker } from '../src/spend.js'
import { createVoiceBudget } from '../src/voice/limits.js'
import { createVoiceService } from '../src/voice/sol.js'

// Tolerancias: ±0,5 kWh, ±S/ 1 y ±0,05 puntos porcentuales. Las excepciones se indican
// junto al cálculo: precisión de las lecturas publicadas, formatos y redondeo a centenas.
const TOL = { kwh: 0.5, rounding: 1, penRounded: 100, pen: 1, pct: 0.05, kw: 0.05, mwh: 0.0005, forecast: 0.1, usdPerMwh: 0.005 }
const HEADS = "'tg-tr1','tg-tr2','tge'"
const sampleDir = join(dataRoot, 'sample')
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
type Figure = number | string | null | undefined
type Check = { check: string; expected: Figure; actual: Figure; status: 'OK' | 'FALLA' | 'INFO' | 'NO VERIFICABLE' }

function reporter() {
  const rows: Check[] = []
  return {
    rows,
    compare(check: string, expected: Figure, actual: Figure, tolerance = 0) {
      const pass = expected !== undefined && (actual === expected ||
        (typeof expected === 'number' && Number.isFinite(expected) && typeof actual === 'number' &&
          Math.abs(expected - actual) <= tolerance + 1e-9))
      rows.push({ check, expected, actual, status: pass ? 'OK' : 'FALLA' })
    },
    info(check: string, expected: Figure, actual?: Figure) {
      rows.push({ check, expected, actual, status: 'INFO' })
    },
    unknown(check: string, actual: Figure) {
      rows.push({ check, expected: null, actual, status: 'NO VERIFICABLE' })
    },
  }
}

type Report = ReturnType<typeof reporter>
type RunTool = ReturnType<typeof createToolRunner>['call']

function sqlQueries(db: DatabaseSync) {
  return {
    all<T>(sql: string, ...bind: SQLInputValue[]): T[] {
      return db.prepare(sql).all(...bind) as T[]
    },
    one<T>(sql: string, ...bind: SQLInputValue[]): T {
      const row = db.prepare(sql).get(...bind)
      assert.ok(row, 'La consulta SQL no devolvió ninguna fila.')
      return row as T
    },
  }
}
type Queries = ReturnType<typeof sqlQueries>

// Imputación exclusiva de totales: promedio del mismo mes, tipo de día y hora.
// query_period y los picos usan las lecturas originales, con NULL intactos.
const FILLED = `
  clock AS (
    SELECT *, substr(ts_lima, 1, 7) AS month, substr(ts_lima, 1, 10) AS day,
           CAST(substr(ts_lima, 12, 2) AS INTEGER) AS hour, strftime('%w', ts_lima) IN ('0','6') AS weekend
    FROM hourly_readings
  ), filled AS (
    SELECT *, COALESCE(kw, AVG(kw) OVER (PARTITION BY equipment_id, month, weekend, hour)) AS total_kw
    FROM clock
  )`

const RECEIPTS = `
  line_items AS (
    SELECT month,
      MAX(unit_price) FILTER (WHERE concept = 'Subtotal energía') AS usd_per_mwh,
      MAX(amount) FILTER (WHERE concept = 'Subtotal energía') AS energy_usd,
      MAX(quantity) FILTER (WHERE concept = 'Subtotal energía') AS energy_line_mwh,
      MAX(amount) FILTER (WHERE concept = 'Subtotal potencia') AS power_usd,
      MAX(unit_price) FILTER (WHERE concept = 'Peaje secundario AD15-MT') AS ad15,
      MAX(unit_price) FILTER (WHERE concept = 'Peaje secundario AD6-MT') AS ad6,
      MAX(unit_price) FILTER (WHERE concept = 'LER (electrificación rural)') AS ler,
      MAX(unit_price) FILTER (WHERE concept = 'FISE (inclusión social energética)') AS fise,
      MAX(unit_price) FILTER (WHERE concept = 'Peaje principal (por kW)') AS principal,
      MAX(unit_price) FILTER (WHERE concept = 'VAD en horas punta (distribución)') AS vad,
      MAX(amount) FILTER (WHERE concept = 'Exceso de energía reactiva inductiva') AS reactive_pen,
      MAX(quantity) FILTER (WHERE concept = 'Exceso de energía reactiva inductiva') AS reactive_kvarh
    FROM bill_lines GROUP BY month
  ), receipts AS (
    SELECT b.*, l.*,
           COALESCE(b.fxPENperUSD, json_extract(d.json, '$.money.fxPENperUSD')) AS fx,
           COALESCE(b.totalAllInPEN - b.igvPEN, b.totalAllInExIgvPEN) AS bill_pen,
           CAST(strftime('%d', date(b.month || '-01', '+1 month', '-1 day')) AS INTEGER) AS days
    FROM bills b JOIN line_items l USING (month) JOIN documents d ON d.name = 'summary'
  ), rated AS (
    SELECT *,
           usd_per_mwh * fx / 1000 + ad15 / 100 + ad6 / 100 + ler / 1000 + fise / 100 AS marginal,
           energy_usd * fx / COALESCE(energy_line_mwh, energyBrgMWh) AS effective_price
    FROM receipts
  )`

type Receipt = {
  month: string; days: number; bill_pen: number; usd_per_mwh: number; energyBrgMWh: number
  marginal: number; reactive_pen: number; reactive_kvarh: number; totalUSD: number; ad6: number
  fx: number; energy_usd: number; coincidentDemandKw: number; maxDemandHpKw: number; maxDemandHfpKw: number
  contractedKwHP: number; maxDemandHpAt: string | null; maxDemandHfpAt: string | null; coincidentDemandAt: string | null
}

type MonthlyRow = { equipment_id: string; month: string; kwh: number; peak_kw_15min: number }
const round = (value: number, digits = 0) => Math.round(value * 10 ** digits) / 10 ** digits

async function checkEnergy(sql: Queries, report: Report, call: RunTool, data: Dataset, monthly: MonthlyRow[]) {
  const recalculated = sql.all<{ equipment_id: string; month: string; kwh: number; hours: number }>(`
    WITH ${FILLED}
    SELECT equipment_id, month, SUM(total_kw) AS kwh, COUNT(total_kw) AS hours
    FROM filled GROUP BY equipment_id, month`)
  const raw = new Map(recalculated.map((r) => [r.equipment_id + r.month, r]))
  const sumOfRawHeads = sum(recalculated.filter((r) => ['tg-tr1', 'tg-tr2', 'tge'].includes(r.equipment_id)).map((r) => r.kwh))
  const { kwh: measured } = sql.one<{ kwh: number }>(`SELECT SUM(kwh) AS kwh FROM monthly_kwh WHERE equipment_id IN (${HEADS})`)
  const summary = await call('get_summary', {})
  report.compare('Total medido · mensual SQL vs /api/data/summary (kWh)', measured, data.summary.energy.totalMeasuredKwh, TOL.rounding)   // el resumen redondea el total una sola vez (±1 kWh)
  report.compare('Total medido · mensual SQL vs get_summary (kWh)', measured, summary.energy.totalMeasuredKwh, TOL.rounding)
  // Cada lectura de origen se publicó con ±0,005 kW. El redondeo de cada agregado añade ±0,5 kWh.
  for (const { equipment_id: id, month, kwh } of monthly) {
    const i = data.monthly.months.indexOf(month)
    report.compare(`Mensual ${month} ${id} · /api/data (kWh)`, kwh, data.monthly.points[id]?.kwh[i], TOL.kwh)
    const integrated = raw.get(id + month)
    if (integrated) report.compare(`Integración horaria ${month} ${id} (kWh)`, integrated.kwh, kwh, TOL.kwh + 0.005 * integrated.hours)
    else report.compare(`Integración horaria ${month} ${id} (kWh)`, 'serie horaria', null)
  }
  report.compare('Total medido · integración horaria vs resumen (kWh)', sumOfRawHeads, summary.energy.totalMeasuredKwh,
    TOL.kwh + 0.005 * sum(recalculated.filter((r) => ['tg-tr1', 'tg-tr2', 'tge'].includes(r.equipment_id)).map((r) => r.hours)))

  const headTotals = sql.all<{ id: string; kwh: number; child_kwh: number; bias: number }>(`
    WITH totals AS (SELECT equipment_id AS id, SUM(kwh) AS kwh FROM monthly_kwh GROUP BY equipment_id)
    SELECT h.id, h.kwh, SUM(t.kwh) AS child_kwh, 100.0 * (SUM(t.kwh) / h.kwh - 1) AS bias
    FROM totals h JOIN equipment e ON e.parent_id = h.id JOIN totals t ON t.id = e.id
    WHERE h.id IN (${HEADS}) GROUP BY h.id`)
  const equipmentTotals = sql.all<{ id: string; kwh: number }>('SELECT equipment_id AS id, SUM(kwh) AS kwh FROM monthly_kwh GROUP BY equipment_id')
  const { marginal } = sql.one<{ marginal: number }>(`
    WITH ${RECEIPTS} SELECT SUM(marginal * energyBrgMWh) / SUM(energyBrgMWh) AS marginal FROM rated`)
  let toolsHeadTotal = 0
  for (const row of equipmentTotals) {
    const stats = await call('get_equipment', { equipmentId: row.id })
    report.compare(`get_equipment ${row.id} · periodo (kWh)`, row.kwh, stats.periodKwh, TOL.kwh)
    report.compare(`get_equipment ${row.id} · proporción de la energía medida (%)`, row.kwh * 100 / measured, stats.pctOfMeasured, TOL.pct)
    report.compare(`get_equipment ${row.id} · costo variable del periodo (S/)`, row.kwh * round(marginal, 4),
      stats.estimatedVariableCostPEN, TOL.pen)
    const h = headTotals.find((entry) => entry.id === row.id)
    if (!h) continue
    toolsHeadTotal += stats.periodKwh ?? 0
    report.info(`${h.id} · sesgo hijos medidos vs cabecera (%)`, h.bias,
      `${h.child_kwh} / ${h.kwh} kWh`)
  }
  report.compare('Total de cabeceras · get_equipment (kWh)', measured, toolsHeadTotal, TOL.kwh)
}

async function checkReceipts(sql: Queries, report: Report, call: RunTool, data: Dataset, receipts: Receipt[]) {
  const monthlyHeads = sql.all<{ month: string; kwh: number }>(`
    SELECT month, SUM(kwh) AS kwh FROM monthly_kwh WHERE equipment_id IN (${HEADS}) GROUP BY month ORDER BY month`)
  const totalMeasured = sum(monthlyHeads.map(({ kwh }) => kwh))
  report.compare('Cobertura ponderada · /api/data/summary (%)', 100 * totalMeasured / (1000 * sum(receipts.map((r) => r.energyBrgMWh))),
    data.summary.energy.coverageVsBillPct, TOL.pct)

  const servedBills = await call('get_bill', {})
  const toolFacts = await call('get_month_facts', {})
  const helperFacts = datasetMonths(data).facts
  for (const r of receipts) {
    const { month } = r
    const apiBill = data.bills.find((b) => b.month === month)
    const toolBill = servedBills.find((b) => b.month === month)
    const toolFact = toolFacts.find((f) => f.month === month)
    const helper = helperFacts.find((f) => f.month === month)
    for (const [source, bill] of [['/api/data/bills', apiBill], ['get_bill', toolBill]] as const) {
      report.compare(`BRG ${month} · ${source} (MWh)`, r.energyBrgMWh, bill?.energyBrgMWh, TOL.mwh)
      report.compare(`Recibo ${month} · ${source} (S/ sin IGV)`, r.bill_pen, bill?.totalAllInExIgvPEN, TOL.pen)
      report.compare(`Precio ${month} · ${source} (US$/MWh)`, r.usd_per_mwh, bill?.energyPriceUSDperMWh, TOL.usdPerMwh)
      report.compare(`Reactiva ${month} · ${source} (S/ sin IGV)`, r.reactive_pen, bill?.reactiveExcessPEN, TOL.pen)
    }
    for (const [source, facts] of [['datasetMonths', helper], ['get_month_facts', toolFact]] as const) {
      report.compare(`BRG ${month} · ${source} (MWh)`, r.energyBrgMWh, facts?.energyMWh, TOL.mwh)
      report.compare(`Recibo ${month} · ${source} (S/ sin IGV)`, r.bill_pen, facts?.billPEN, TOL.pen)
      report.compare(`Precio ${month} · ${source} (US$/MWh)`, r.usd_per_mwh, facts?.energyPriceUSDperMWh, TOL.usdPerMwh)
      report.compare(`Precio marginal ${month} · ${source} (S//kWh)`, r.marginal, facts?.marginalPENperKwh, 0.00001)
    }
    const peakHp = r.maxDemandHpKw >= r.maxDemandHfpKw
    report.compare(`Pico facturado ${month} · get_month_facts (kW)`, Math.max(r.maxDemandHpKw, r.maxDemandHfpKw), toolFact?.maxDemandKw, TOL.kw)
    report.compare(`Hora del pico facturado ${month} · get_month_facts`, peakHp ? r.maxDemandHpAt : r.maxDemandHfpAt, toolFact?.maxDemandAt)
    const measured = monthlyHeads.find((h) => h.month === month)?.kwh
    if (measured !== undefined) {
      const i = data.monthly.months.indexOf(month)
      const exportedMeasured = sum(['tg-tr1', 'tg-tr2', 'tge'].map((id) => data.monthly.points[id]?.kwh[i] ?? NaN))
      const expected = 100 * measured / (r.energyBrgMWh * 1000)
      report.compare(`Cobertura ${month} · medido / facturado (%)`, expected, 100 * exportedMeasured / ((toolFact?.energyMWh ?? NaN) * 1000), TOL.pct)
    }
  }
}

async function checkComparisons(sql: Queries, report: Report, call: RunTool, receipts: Receipt[]) {
  for (const [a, b] of [['2026-04', '2026-07'], ['2026-07', '2026-08']]) {
    const label = `${a} → ${b}`
    const result = await call('compare_months', { monthA: a, monthB: b })
    const ra = receipts.find((r) => r.month === a)!
    const rb = receipts.find((r) => r.month === b)!
    report.compare(`${label} · días del mes A`, ra.days, result.daysA)
    report.compare(`${label} · días del mes B`, rb.days, result.daysB)
    const rows = sql.all<{ id: string; a: number; b: number; delta: number; pct: number | null; head: number }>(`
      SELECT a.equipment_id AS id, a.kwh AS a, b.kwh AS b, b.kwh - a.kwh AS delta,
             100.0 * (b.kwh - a.kwh) / NULLIF(a.kwh, 0) AS pct, a.equipment_id IN (${HEADS}) AS head
      FROM monthly_kwh a JOIN monthly_kwh b USING (equipment_id) JOIN equipment e ON e.id = a.equipment_id
      WHERE a.month = ? AND b.month = ? AND (e.id IN (${HEADS}) OR e.parent_id IN (${HEADS}))
      ORDER BY ABS(b.kwh - a.kwh) DESC, e.id`, a, b)
    const byHead = rows.filter((r) => r.head)
    const byChild = rows.filter((r) => !r.head)
    const pickedChildren = byChild.slice(0, 6)
    report.compare(`${label} · cantidad de cabeceras`, byHead.length, result.tablerosGenerales.length)
    report.compare(`${label} · cantidad de equipos con mayores cambios`, pickedChildren.length, result.equiposQueMasCambiaron.length)
    for (const [expected, actual] of [[byHead, result.tablerosGenerales], [pickedChildren, result.equiposQueMasCambiaron]] as const) {
      for (const item of expected) {
        const current = actual.find((x) => x.id === item.id)
        const key = `${label} · ${item.id}`
        report.compare(`${key} · A (kWh)`, item.a, current?.kwhA, TOL.kwh)
        report.compare(`${key} · B (kWh)`, item.b, current?.kwhB, TOL.kwh)
        report.compare(`${key} · cambio (kWh)`, item.delta, current?.deltaKwh, TOL.kwh)
        report.compare(`${key} · cambio (%)`, item.pct, current?.deltaPct, TOL.pct)
        report.compare(`${key} · A (kWh/día)`, item.a / ra.days, current?.kwhPerDayA, TOL.kwh)
        report.compare(`${key} · B (kWh/día)`, item.b / rb.days, current?.kwhPerDayB, TOL.kwh)
      }
    }
    const totalA = sum(byHead.map((r) => r.a)), totalB = sum(byHead.map((r) => r.b))
    report.compare(`${label} · total medido A (kWh)`, totalA, result.totalMedidoKwh?.A, TOL.kwh)
    report.compare(`${label} · total medido B (kWh)`, totalB, result.totalMedidoKwh?.B, TOL.kwh)
    report.compare(`${label} · cambio total medido (kWh)`, totalB - totalA, result.totalMedidoKwh?.delta, TOL.kwh)
    report.compare(`${label} · cambio total medido (%)`, 100 * (totalB - totalA) / totalA, result.totalMedidoKwh?.deltaPct, TOL.pct)
    for (const [receipt, facts] of [[ra, result.recibos.A], [rb, result.recibos.B]] as const) {
      report.compare(`${label} · recibo ${receipt.month} (S/ sin IGV)`, receipt.bill_pen, facts?.billPEN, TOL.pen)
      report.compare(`${label} · BRG ${receipt.month} (MWh)`, receipt.energyBrgMWh, facts?.billedMWh, TOL.mwh)
      report.compare(`${label} · precio ${receipt.month} (US$/MWh)`, receipt.usd_per_mwh, facts?.energyPriceUSDperMWh, TOL.usdPerMwh)
    }

    const bridge = result.puenteRecibo
    report.compare(`${label} · puente del recibo, origen (S/)`, ra.bill_pen, bridge?.fromPEN, TOL.pen)
    report.compare(`${label} · puente del recibo, destino (S/)`, rb.bill_pen, bridge?.toPEN, TOL.pen)
    report.compare(`${label} · puente del recibo, suma (S/)`, rb.bill_pen - ra.bill_pen,
      bridge && sum(bridge.steps.map((s) => s.deltaPEN)), TOL.pen)
    if (bridge) report.compare(`${label} · cierre en soles enteros`, bridge.toPEN - bridge.fromPEN, sum(bridge.steps.map((s) => s.deltaPEN)))

    const causes = sql.one<Record<'consumo' | 'precio' | 'potencia' | 'cargos', number>>(`
      WITH ${RECEIPTS},
      delta AS (
        SELECT (COALESCE(b.energy_line_mwh, b.energyBrgMWh) - COALESCE(a.energy_line_mwh, a.energyBrgMWh)) * a.effective_price AS consumo,
               (b.effective_price - a.effective_price) * COALESCE(b.energy_line_mwh, b.energyBrgMWh) AS precio,
               b.fx * b.power_usd - a.fx * a.power_usd AS potencia, b.bill_pen - a.bill_pen AS total
        FROM rated a CROSS JOIN rated b WHERE a.month = ? AND b.month = ?
      )
      SELECT *, total - consumo - precio - potencia AS cargos FROM delta`, a, b)
    for (const cause of ['consumo', 'precio', 'potencia', 'cargos'] as const) {
      report.compare(`${label} · puente, ${cause} (S/)`, causes[cause], bridge?.steps.find((s) => s.cause === cause)?.deltaPEN, TOL.pen)
    }
  }
}

async function checkForecast(sql: Queries, report: Report, call: RunTool) {
  for (const month of ['2026-09', '2026-10']) {
    const history = sql.all<{ month: string; mwh: number }>('SELECT month, energyBrgMWh AS mwh FROM bills WHERE month < ? ORDER BY month', month)
    const forecast = await call('forecast_month', { month })
    report.compare(`Proyección ${month} · meses históricos`, history.map((r) => r.month).join(', '),
      forecast.mesesUsados.map((r) => r.month).join(', '))
    for (const row of history) {
      report.compare(`Proyección ${month} · BRG ${row.month} (MWh)`, row.mwh,
        forecast.mesesUsados.find((r) => r.month === row.month)?.MWh, TOL.mwh)
    }
    const expected = sql.one<{ slope: number; trend: number; average3: number; central: number; daily: number; actual: number | null }>(`
      WITH history AS (
        SELECT month, energyBrgMWh AS y, ROW_NUMBER() OVER (ORDER BY month) - 1 AS x,
               ROW_NUMBER() OVER (ORDER BY month DESC) AS recent
        FROM bills WHERE month < ?1
      ), stats AS (
        SELECT AVG(x) AS mx, AVG(y) AS my, AVG(x * y) - AVG(x) * AVG(y) AS cov,
               AVG(x * x) - AVG(x) * AVG(x) AS var, AVG(y) FILTER (WHERE recent <= 3) AS average3
        FROM history
      ), forecast AS (
        SELECT cov / var AS slope, my + cov / var * (
                 h.x - mx + 12 * (CAST(substr(?1, 1, 4) AS INTEGER) - CAST(substr(h.month, 1, 4) AS INTEGER))
                          + CAST(substr(?1, 6, 2) AS INTEGER) - CAST(substr(h.month, 6, 2) AS INTEGER)
               ) AS trend, average3,
               y * CAST(strftime('%d', date(?1 || '-01', '+1 month', '-1 day')) AS REAL) /
                   CAST(strftime('%d', date(h.month || '-01', '+1 month', '-1 day')) AS REAL) AS daily
        FROM stats CROSS JOIN history h WHERE h.recent = 1
      )
      SELECT *, (trend + average3) / 2 AS central,
             (SELECT energyBrgMWh FROM bills WHERE month = ?1) AS actual FROM forecast`, month)
    report.compare(`Proyección ${month} · pendiente (MWh/mes)`, expected.slope, forecast.tendenciaMWhPorMes, TOL.forecast)
    report.compare(`Proyección ${month} · tendencia (MWh)`, expected.trend, forecast.proyeccionTendenciaMWh, TOL.forecast)
    report.compare(`Proyección ${month} · promedio de 3 meses (MWh)`, expected.average3, forecast.proyeccionPromedio3MWh, TOL.forecast)
    report.info(`Proyección ${month} · referencia: promedio de tendencia y de 3 meses (MWh)`, expected.central)
    report.compare(`Proyección ${month} · central = ritmo diario del último mes (MWh)`, expected.daily, forecast.proyeccionCentralMWh, TOL.forecast)
    report.compare(`Proyección ${month} · real (MWh)`, expected.actual, forecast.realMWh, TOL.mwh)
    report.info(`Proyección ${month} · ritmo diario SQL del último mes (MWh)`, expected.daily)
    if ('proyeccionRitmoDiarioMWh' in forecast && typeof forecast.proyeccionRitmoDiarioMWh === 'number') {
      report.compare(`Proyección ${month} · ritmo diario del último mes (MWh)`, expected.daily, forecast.proyeccionRitmoDiarioMWh, TOL.forecast)
    }
  }
}

async function checkPeriodsAndPeaks(sql: Queries, report: Report, call: RunTool, data: Dataset, monthly: MonthlyRow[]) {
  const complete = sql.one<{ day: string }>(`
    SELECT substr(ts_lima, 1, 10) AS day FROM hourly_readings WHERE equipment_id = 'tg-tr2'
    GROUP BY day HAVING COUNT(kw) = 24 ORDER BY day LIMIT 1`)
  const gap = sql.one<{ day: string }>(`
    SELECT substr(ts_lima, 1, 10) AS day FROM hourly_readings WHERE equipment_id = 'tg-tr2'
    GROUP BY day HAVING COUNT(kw) BETWEEN 1 AND 23 ORDER BY COUNT(kw), day LIMIT 1`)
  const periods = [
    { day: complete.day, from: 0, to: 24 },
    { day: complete.day, from: 18, to: 23 },
    { day: gap.day, from: 0, to: 24 },
  ]
  for (const { day, from, to } of periods) {
    const expected = sql.one<{ kwh: number | null; avg: number | null; peak: number | null; valid: number; hours: number }>(`
      SELECT SUM(kw) AS kwh, AVG(kw) AS avg, MAX(kw) AS peak, COUNT(kw) AS valid, COUNT(*) AS hours
      FROM hourly_readings WHERE equipment_id = 'tg-tr2' AND ts_lima >= ? AND ts_lima < ?`,
    `${day}T${String(from).padStart(2, '0')}:00:00`, `${day}T${String(to).padStart(2, '0')}:00:00`)
    const result = await call('query_period', { equipmentId: 'tg-tr2', startDate: day, endDate: day, fromHour: from, toHour: to })
    const key = `query_period ${day} ${from}–${to} h`
    report.compare(`${key} · energía (kWh)`, expected.kwh, result.kwh, TOL.kwh)
    report.compare(`${key} · media (kW)`, expected.avg, result.avgKw, TOL.kw)
    report.compare(`${key} · máximo horario (kW)`, expected.peak, result.peakKw, TOL.kw)
    report.compare(`${key} · horas válidas`, expected.valid, result.availableHours)
    report.compare(`${key} · horas en la serie`, expected.hours, result.hoursInDataset)
    report.compare(`${key} · horas pedidas`, to - from, result.requestedHours)
    report.compare(`${key} · cobertura de la ventana (%)`, 100 * expected.valid / (to - from), 100 * result.availableHours / result.requestedHours, TOL.pct)
  }

  const peaks = sql.all<{ equipment_id: string; kw: number; ts_lima: string }>(`
    SELECT equipment_id, kw, ts_lima FROM (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY equipment_id ORDER BY kw DESC, hour_idx) AS place
      FROM hourly_readings WHERE kw IS NOT NULL
    ) WHERE place = 1 ORDER BY equipment_id`)
  const { first, last } = sql.one<{ first: string; last: string }>(`SELECT MIN(substr(ts_lima, 1, 10)) AS first, MAX(substr(ts_lima, 1, 10)) AS last FROM hourly_readings`)
  const startInLima = Date.parse(data.hourly.startISO) - 5 * 3_600_000
  for (const { equipment_id: id, kw, ts_lima: at } of peaks) {
    const series = data.hourly.kw[id] ?? []
    const max = series.reduce<number>((best, value, i) => value !== null && (best === -1 || value > series[best]!) ? i : best, -1)
    report.compare(`Pico horario ${id} · /api/data (kW)`, kw, series[max], TOL.kw)
    report.compare(`Pico horario ${id} · fecha y hora en Lima`, at,
      max < 0 ? null : new Date(startInLima + max * 3_600_000).toISOString().slice(0, 19))
    const result = await call('query_period', { equipmentId: id, startDate: first, endDate: last })
    report.compare(`Pico horario ${id} · query_period (kW)`, kw, result.peakKw, TOL.kw)
  }
  for (const { equipment_id: id, month, peak_kw_15min: kw } of monthly) {
    const index = data.monthly.months.indexOf(month)
    report.compare(`Pico de 15 min ${month} ${id} · paridad /api/data (kW)`, kw, data.monthly.points[id]?.peakKw[index], TOL.kw)
  }
  report.unknown('Pico medido de 15 min · recálculo y fecha exacta', 'Serie publicada con resolución de una hora')
}

const readNumbers = (value: string) => (value.match(/-?\d+(?:[\u00a0\u202f ]\d{3})*(?:,\d+)?/g) ?? [])
  .map((n) => Number(n.replace(/[\u00a0\u202f ]/g, '').replace(',', '.')))
const nearestHundred = (value: number) => Math.round(value / 100) * 100

async function checkFindings(sql: Queries, report: Report, call: RunTool, data: Dataset, receipts: Receipt[]) {
  const listed = await call('list_findings', {})
  const records = sql.all<{
    id: string; rank: number; evidence_json: string
    annual_pen_low: number; annual_pen_base: number; annual_pen_high: number
    annual_kwh: number | null; peak_kw_reduction: number | null
  }>('SELECT * FROM findings ORDER BY rank')
  report.compare('Cantidad de hallazgos · /api/data', records.length, data.findings.length)
  report.compare('Cantidad de hallazgos · list_findings', records.length, listed.length)
  const verified = new Set<string>()

  const rates = sql.one<{ weighted: number; all_in: number; kw: number; kw_vad: number; vad_last: number }>(`
    WITH ${RECEIPTS}
    SELECT SUM(marginal * energyBrgMWh) / SUM(energyBrgMWh) AS weighted,
           SUM(bill_pen) / (1000 * SUM(energyBrgMWh)) AS all_in,
           AVG(principal + powerPriceUSDperKw * fx) AS kw,
           AVG(principal + powerPriceUSDperKw * fx + vad) AS kw_vad,
           (SELECT vad FROM rated ORDER BY month DESC LIMIT 1) AS vad_last
    FROM rated`)
  // El perfil horario permite reproducir la apertura y el cierre a horas completas.
  const storeHours = sql.one<{ opening: number; closing: number }>(`
    WITH ${FILLED}, lighting AS (
      SELECT hour, SUM(total_kw) / COUNT(DISTINCT day) AS kw FROM filled
      WHERE equipment_id GLOB 'light-[1-4]' GROUP BY hour
    ), levels AS (
      SELECT AVG(kw) FILTER (WHERE hour >= 2 AND hour < 5) AS base,
             AVG(kw) FILTER (WHERE hour >= 11 AND hour < 21) AS plateau FROM lighting
    )
    SELECT MIN(hour) AS opening, MAX(hour) + 1 AS closing
    FROM lighting CROSS JOIN levels WHERE kw >= (base + plateau) / 2`)

  for (const row of records) {
    const { id } = row
    const f = await call('get_finding', { findingId: id })
    const entry = listed.find((item) => item.id === id)
    const publicFinding = data.findings.find((item) => item.id === id)
    for (const [surface, finding] of [['get_finding', f], ['/api/data', publicFinding]] as const) {
      const actual = JSON.stringify(finding?.evidence)
      report.compare(`${id} · evidencia de ${surface}`, 'evidencia idéntica', actual === row.evidence_json ? 'evidencia idéntica' : actual)
    }
    for (const [surface, finding] of [['list_findings', entry], ['get_finding', f], ['/api/data', publicFinding]] as const) {
      report.compare(`${id} · prioridad · ${surface}`, row.rank, finding?.rank)
      for (const key of ['low', 'base', 'high'] as const) {
        report.compare(`${id} · ahorro ${key} · ${surface} (S/)`, row[`annual_pen_${key}`], finding?.savings.annualPEN[key], TOL.pen)
      }
      report.compare(`${id} · ahorro energético · ${surface} (kWh)`, row.annual_kwh, finding?.savings.annualKwh ?? null, TOL.kwh)
      report.compare(`${id} · reducción estimada de pico · ${surface} (kW)`, row.peak_kw_reduction, finding?.savings.peakKwReduction ?? null, TOL.kw)
    }

    const evidenceAt = (prefix: string) => f.evidence.find((line) => line.label.startsWith(prefix))
    const evidence = (prefix: string, expected: number[], digits = 0, selectValues = (value: string) => value) => {
      const value = evidenceAt(prefix)?.value
      const documented = value === undefined ? [] : readNumbers(selectValues(value))
      report.compare(`${id} · ${prefix} · cantidad de cifras`, expected.length, documented.length)
      expected.forEach((n, i) => report.compare(`${id} · ${prefix}${expected.length === 1 ? '' : ` #${i + 1}`}`, n, documented[i], 0.5 * 10 ** -digits))
    }
    const unknown = (...prefixes: string[]) => {
      for (const prefix of prefixes) report.unknown(`${id} · ${prefix}`, evidenceAt(prefix)?.value)
    }
    const savings = (low: number, base: number, high: number, kwh?: number) => {
      for (const [key, n] of [['low', low], ['base', base], ['high', high]] as const) {
        report.compare(`${id} · ahorro ${key} recalculado (S/)`, nearestHundred(n), f.savings.annualPEN[key], TOL.penRounded)   // el pipeline redondea cada extremo del rango a centenas
      }
      if (kwh !== undefined) report.compare(`${id} · ahorro energético recalculado (kWh)`, nearestHundred(kwh), f.savings.annualKwh, TOL.kwh)
      verified.add(id)
    }

    if (id === 'night-lights') {
      type Lighting = { month: string; days: number; kwh: number; floor1: number; floor2: number; floor3: number; floor4: number; nights: number; factor: number }
      const lights = sql.all<Lighting>(`
        WITH ${FILLED}, scale AS (
          SELECT SUM(total_kw) FILTER (WHERE equipment_id = 'tg-tr1') /
                 SUM(total_kw) FILTER (WHERE equipment_id GLOB 'light-[1-4]') AS factor FROM filled
        ), by_day AS (
          SELECT month, day,
                 SUM(total_kw) FILTER (WHERE hour >= 23 OR hour < 8) AS kwh,
                 SUM(total_kw) FILTER (WHERE (hour >= 23 OR hour < 8) AND equipment_id = 'light-1') AS floor1,
                 SUM(total_kw) FILTER (WHERE (hour >= 23 OR hour < 8) AND equipment_id = 'light-2') AS floor2,
                 SUM(total_kw) FILTER (WHERE (hour >= 23 OR hour < 8) AND equipment_id = 'light-3') AS floor3,
                 SUM(total_kw) FILTER (WHERE (hour >= 23 OR hour < 8) AND equipment_id = 'light-4') AS floor4,
                 SUM(total_kw) FILTER (WHERE hour >= 1 AND hour < 6) / 5 AS quiet_kw
          FROM filled WHERE equipment_id GLOB 'light-[1-4]' GROUP BY month, day
        )
        SELECT month, COUNT(*) AS days, SUM(kwh) * factor AS kwh, SUM(floor1) AS floor1, SUM(floor2) AS floor2,
               SUM(floor3) AS floor3, SUM(floor4) AS floor4, COUNT(*) FILTER (WHERE quiet_kw * factor > 20) AS nights, factor
        FROM by_day CROSS JOIN scale GROUP BY month ORDER BY month`)
      evidence('Energía de luces', lights.map((r) => r.kwh / 1000), 1)
      const floors = (['floor2', 'floor1', 'floor3', 'floor4'] as const).map((floor) => sum(lights.map((r) => r[floor])))
      evidence('Parte del piso 2', floors.map((floor) => 100 * floor / sum(floors)), 0, (v) => v.replace('pisos 1, 3 y 4:', ''))
      const recent = lights.slice(3)
      const total = (rows: Lighting[], key: 'days' | 'nights' | 'kwh') => sum(rows.map((r) => r[key]))
      evidence('Noches con más', [total(lights.slice(0, 3), 'nights'), total(lights.slice(0, 3), 'days'), total(recent, 'nights'), total(recent, 'days')])
      const { kw } = sql.one<{ kw: number }>(`
        WITH ${FILLED}, nights AS (
          SELECT day, SUM(total_kw) / 5 * ?1 AS kw FROM filled
          WHERE equipment_id GLOB 'light-[1-4]' AND hour >= 1 AND hour < 6 GROUP BY day
        ), ordered AS (
          SELECT kw, ROW_NUMBER() OVER (ORDER BY kw) AS pos, COUNT(*) OVER () AS n FROM nights WHERE kw < 5
        ) SELECT AVG(kw) AS kw FROM ordered WHERE pos IN ((n + 1) / 2, (n + 2) / 2)`, lights[0].factor)
      evidence('Noche tranquila', [kw], 1)
      const recentAnnual = total(recent, 'kwh') * 365 / total(recent, 'days')
      const annual = total(lights, 'kwh') * 365 / total(lights, 'days')
      savings(recentAnnual * 0.50 * rates.weighted, recentAnnual * 0.75 * rates.weighted, annual * 0.80 * rates.weighted, recentAnnual * 0.75)
      unknown('Luces antes de abrir')
    } else if (id === 'hvac-late-stop') {
      const monthly21 = sql.all<{ month: string; equipment_id: string; kw: number }>(`
        WITH ${FILLED} SELECT month, equipment_id, AVG(total_kw) AS kw FROM filled
        WHERE hour = 21 AND equipment_id IN ('tg-tr2','pump-primary','pump-secondary')
        GROUP BY month, equipment_id ORDER BY month`)
      const averages = (first: string, last: string, equipmentId: string) => {
        const match = monthly21.filter((r) => r.equipment_id === equipmentId && r.month >= first && r.month <= last)
        return sum(match.map((r) => r.kw)) / match.length
      }
      const pre = averages('2026-04', '2026-06', 'tg-tr2')
      const july = averages('2026-07', '2026-07', 'tg-tr2')
      const recent = averages('2026-08', '2026-09', 'tg-tr2')
      evidence('Potencia del aire de 21:00', [pre, july, recent])
      const pumps = (first: string, last: string) => averages(first, last, 'pump-primary') + averages(first, last, 'pump-secondary')
      evidence('Bombas de agua helada', [pumps('2026-08', '2026-09'), pumps('2026-04', '2026-06')])
      const avoid = Math.max(recent - pre, 0)
      evidence('Energía evitable por día', [avoid])
      savings(avoid * 0.5 * 365 * rates.weighted, avoid * 0.75 * 365 * rates.weighted, avoid * 365 * rates.weighted, avoid * 0.75 * 365)
      evidence('Hora de cierre', [storeHours.closing, 0])
      unknown('Chiller 1 prendido pasadas')
    } else if (id === 'hvac-early-start') {
      // Las ventanas a las 9:15/9:30 se calcularon con datos por minuto. Se verifica su
      // aritmética declarada sin tratar esos insumos guardados como mediciones independientes.
      const input = f.calc.inputs
      const low = Number(input['e_antes_9:15_jul-set_kWh_dia']) * 0.6 * 365
      const base = Number(input['e_antes_9:30_jul-set_kWh_dia']) * 0.8 * 365
      const high = Number(input['e_antes_9:30_6meses_kWh_dia']) * 0.9 * 365
      savings(low * rates.weighted, base * rates.weighted, high * rates.weighted, base)
      const storeOpening = 'Hora de apertura según las luces'
      evidence(storeOpening, [storeHours.opening, 0])
      unknown(...f.evidence.filter((e) => e.label !== storeOpening).map((e) => e.label))
    } else if (id === 'peak-demand') {
      evidence('Potencia facturada por mes', receipts.map((r) => r.coincidentDemandKw))
      const hours = receipts.map((r) => r.coincidentDemandAt?.slice(11, 16)).filter((hour) => hour !== undefined).sort()
      report.compare('peak-demand · intervalo de potencia facturada (Lima)', hours.length ? `${hours[0]}–${hours.at(-1)}` : null,
        evidenceAt('Potencia facturada por mes')?.label.match(/\d\d:\d\d–\d\d:\d\d/u)?.[0])
      evidence('Costo de cada kW facturado', [rates.kw, rates.vad_last], 1)
      evidence('Demanda máxima fuera de hora punta', receipts.map((r) => r.maxDemandHfpKw))
      const { limit, use } = sql.one<{ limit: number; use: number }>(`
        SELECT (SELECT contractedKwHP FROM bills ORDER BY month LIMIT 1) AS 'limit',
               MAX(maxDemandHfpKw) * 100 / (SELECT contractedKwHP FROM bills ORDER BY month LIMIT 1) AS use FROM bills`)
      evidence('Uso del límite contratado', [use], 1)
      report.compare('peak-demand · límite contratado en etiqueta (kW)', limit, readNumbers(evidenceAt('Uso del límite')?.label ?? '')[0], TOL.kw + 0.5)
      const [low, base, high] = String(f.calc.inputs['kW_low/base/high']).split('/').map(Number)
      report.compare('peak-demand · reducción del escenario base (kW)', base, f.savings.peakKwReduction, TOL.kw)
      savings(low * rates.kw * 12, base * rates.kw * 12, high * rates.kw_vad * 12)
      evidence('Qué se mide a las 18:30', [sum(receipts.map((r) => r.coincidentDemandKw)) / receipts.length], 0,
        (v) => v.split('recibo marca')[1] ?? '')
      unknown('Qué se mide a las 18:30', 'Chillers en el pico')
    } else if (id === 'reactive-charge') {
      evidence('Recargo mensual por esta energía', receipts.map((r) => r.reactive_pen))
      const kvarh = receipts.map((r) => r.reactive_kvarh)
      evidence('Exceso mensual facturado', [Math.min(...kvarh), Math.max(...kvarh)])
      const reactive = sql.one<{ share: number; kw: number; kvar: number; compensation: number; parts: number; board: number }>(`
        WITH ${FILLED}, sums AS (
          SELECT SUM(kvar) FILTER (WHERE equipment_id = 'tg-tr2') AS air,
                 SUM(MAX(0, kvar)) FILTER (WHERE equipment_id = 'tge') AS other,
                 AVG(kw) FILTER (WHERE equipment_id = 'ventilation') AS kw,
                 AVG(kvar) FILTER (WHERE equipment_id = 'ventilation') AS kvar
          FROM filled
        ), daytime AS (
          SELECT SUM(COALESCE(kvar, 0)) FILTER (WHERE equipment_id IN (SELECT id FROM equipment WHERE parent_id = 'tg-tr2'))
                 / COUNT(DISTINCT hour_idx) AS parts,
                 AVG(kvar) FILTER (WHERE equipment_id = 'tg-tr2') AS board
          FROM filled WHERE NOT weekend AND hour >= 11 AND hour < 20
        )
        SELECT air * 100 / (air + other) AS share, kw, kvar, parts - board AS compensation, parts, board
        FROM sums CROSS JOIN daytime`)
      evidence('Origen según los medidores', [reactive.share])
      evidence('Ventilación mecánica', [reactive.kvar], 0, (v) => v.split(' kvar')[0])
      evidence('Ventilación mecánica', [reactive.kw], 1, (v) => v.split('solo ')[1] ?? '')
      evidence('Compensación actual estimada', [reactive.compensation, reactive.parts, reactive.board], 0, (v) => v.split(';')[0])
      const pf = sql.all<{ equipment_id: string; p: number; q: number }>(`
        WITH ${FILLED}, ranks AS (
          SELECT equipment_id, total_kw, ROW_NUMBER() OVER (PARTITION BY equipment_id ORDER BY total_kw) - 1 AS i,
                 (COUNT(*) OVER (PARTITION BY equipment_id) - 1) * 0.95 AS p95
          FROM filled WHERE total_kw IS NOT NULL
        ), thresholds AS (
          SELECT equipment_id, SUM(total_kw * MAX(0, 1 - ABS(i - p95))) * 0.4 AS cutoff FROM ranks GROUP BY equipment_id
        )
        SELECT equipment_id, SUM(total_kw) AS p, SUM(COALESCE(kvar, 0)) AS q
        FROM filled JOIN thresholds USING (equipment_id)
        WHERE total_kw > cutoff AND equipment_id IN ('ahu-1','ahu-2','chiller-1','chiller-2')
        GROUP BY equipment_id`)
      const factors = ['chiller-1', 'chiller-2', 'ahu-1', 'ahu-2'].map((id) => {
        const row = pf.find((p) => p.equipment_id === id)!
        return row.p / Math.hypot(row.p, row.q)
      })
      evidence('Eficiencia eléctrica', factors, 2, (v) => v.split(' (')[0].replace(/(?:Chiller|UMA) \d/g, ''))
      const yearly = 12 * sum(receipts.map((r) => r.reactive_pen)) / receipts.length
      savings(yearly * 0.7, yearly * 0.9, yearly)
      report.unknown('reactive-charge · capacidad y tensión de placa del banco', '220,8 kVAr a 460 V; dato del plano original')
    } else if (id === 'energy-price-spike') {
      evidence('Precio de la energía', receipts.map((r) => r.usd_per_mwh), 2)
      evidence('Total del recibo en US$', receipts.map((r) => r.totalUSD))
      const first = receipts[0], last = receipts.at(-1)!
      evidence('Peso de la energía en el recibo', [first, last].map((r) => r.energy_usd * r.fx / r.bill_pen * 100))
      evidence('Energía consumida', receipts.map((r) => r.energyBrgMWh))
      evidence('Otros cargos por kWh', [first.ad6, last.ad6], 2, (v) => v.replace('AD6-MT', ''))
      const values = sql.one<{ recent: number; annual: number; extra: number; fx: number }>(`
        WITH ${RECEIPTS}, pre AS (SELECT AVG(usd_per_mwh) AS price FROM rated WHERE month <= '2026-06')
        SELECT AVG(usd_per_mwh) FILTER (WHERE month > '2026-06') AS recent, AVG(energyBrgMWh) * 12 AS annual,
               SUM((usd_per_mwh - pre.price) * energyBrgMWh * fx) FILTER (WHERE month > '2026-06') AS extra, AVG(fx) AS fx
        FROM rated CROSS JOIN pre`)
      evidence('Sobrecosto jul–set', [nearestHundred(values.extra)])
      savings(0, 0, 0.10 * values.recent * values.annual * values.fx)
    } else if (id === 'coverage-gap') {
      const rows = sql.all<{ measured: number; billed: number; pct: number }>(`
        SELECT SUM(m.kwh) AS measured, b.energyBrgMWh * 1000 AS billed, 100 * SUM(m.kwh) / (b.energyBrgMWh * 1000) AS pct
        FROM monthly_kwh m JOIN bills b USING (month) WHERE equipment_id IN (${HEADS}) GROUP BY month ORDER BY month`)
      evidence('Energía medida frente a la facturada', rows.map((r) => r.pct))
      const gap = sum(rows.map((r) => r.billed - r.measured))
      evidence('Energía facturada sin medir', [gap / 1000, nearestHundred(gap * rates.all_in)])
      const breakdown = sql.one<{ emergency: number; light_bias: number }>(`
        SELECT 100 * SUM(kwh) FILTER (WHERE equipment_id = 'td-fe') / SUM(kwh) FILTER (WHERE equipment_id = 'tge') AS emergency,
               100 * (SUM(kwh) FILTER (WHERE equipment_id GLOB 'light-[1-4]') / SUM(kwh) FILTER (WHERE equipment_id = 'tg-tr1') - 1) AS light_bias
        FROM monthly_kwh`)
      evidence('Tablero de emergencia (TGE) desglosado', [breakdown.emergency])
      evidence('Sub-medidores de iluminación', [breakdown.light_bias], 0, (v) => v.split(' %')[0])
      savings(0, 0, 0)
      unknown('Potencia máxima del recibo frente a lo medido')
    }
  }
  for (const { id } of records) {
    if (!verified.has(id)) report.unknown(`${id} · recálculo independiente`, 'Sin fórmula implementada')
  }
}

export async function verifyFigures(dir = sampleDir) {
  const db = openReadonlyDatabase(join(dir, 'vatio.sqlite'))
  try {
    const sql = sqlQueries(db)
    const report = reporter()
    const loadDataset = createDatasetLoader(dir)
    const snapshot = loadDataset()
    report.info('Almacenamiento usado por /api/data y el agente', 'sqlite', snapshot.store)
    const app = createApp({
      loadDataset, liveClient: null, voice: createVoiceService({}),
      spend: createSpendTracker({ file: null }), voiceBudget: createVoiceBudget({ file: null }),
    })
    const api = async <K extends keyof Dataset>(name: K): Promise<Dataset[K]> => {
      const response = await app.request('/api/data/' + name)
      assert.equal(response.status, 200, name)
      return response.json() as Promise<Dataset[K]>
    }
    const data: Dataset = {
      ...snapshot.data, ...Object.fromEntries(await Promise.all(
        (['hourly', 'monthly', 'bills', 'summary', 'findings'] as const).map(async (key) => [key, await api(key)]),
      )),
    }
    const { call } = createToolRunner(snapshot.data, () => {}, new AbortController().signal)
    const monthly = sql.all<MonthlyRow>('SELECT * FROM monthly_kwh ORDER BY month, equipment_id')
    const receipts = sql.all<Receipt>(`WITH ${RECEIPTS} SELECT * FROM rated ORDER BY month`)
    await checkEnergy(sql, report, call, data, monthly)
    await checkReceipts(sql, report, call, data, receipts)
    await checkComparisons(sql, report, call, receipts)
    await checkForecast(sql, report, call)
    await checkPeriodsAndPeaks(sql, report, call, data, monthly)
    await checkFindings(sql, report, call, data, receipts)
    return report.rows
  } finally {
    db.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { dir: { type: 'string' } } })
    const rows = await verifyFigures(values.dir)
    const show = (value: Figure) => {
      if (typeof value === 'number' && Number.isFinite(value)) return Number(value.toFixed(6))
      if (typeof value === 'string' && value.length > 110) return value.slice(0, 109) + '…'
      return value ?? '—'
    }
    console.table(rows.map((row) => ({
      comprobación: row.check, 'esperado (SQL)': show(row.expected), 'obtenido (app)': show(row.actual), estado: row.status,
    })))
    const count = (status: Check['status']) => rows.filter((row) => row.status === status).length
    console.log(`${count('OK')} OK · ${count('FALLA')} FALLA · ${count('NO VERIFICABLE')} NO VERIFICABLE · ${count('INFO')} INFO`)
    if (count('FALLA')) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
