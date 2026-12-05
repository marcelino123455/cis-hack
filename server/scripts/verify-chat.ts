/**
 * Auditoría del texto que produce el modelo. Hace una consulta al chat por caso.
 * Desde server/: node --import tsx scripts/verify-chat.ts [--base URL] [--dir DIR] [--solo id[,id...]] [--voz]
 * Las cifras y las respuestas se imprimen en ejecución. Con datos procesados, la salida es confidencial.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { buildBillBridge } from '../../shared/billBridge.js'
import { PILOT_SITE_ID, portfolio, siteById, siteFigures } from '../../shared/sites.js'
import type { Bill, Catalog, ChatEvent, ChatRequest, Finding, Monthly, Range3, Summary } from '../../shared/types.js'
import { openReadonlyDatabase } from '../src/db.js'
import { extractNumbers, matches, normalize, roundsTo, type Figure, type Mention, type Unit } from './lib/numbers.js'

const sampleDir = fileURLToPath(new URL('../../data/sample/', import.meta.url))
const processedDir = fileURLToPath(new URL('../../data/processed/', import.meta.url))
// En un clon limpio no hay data/processed (es confidencial y no se versiona): se usa la muestra pública, igual que el servidor.
const dataDir = existsSync(join(processedDir, 'summary.json')) ? processedDir : sampleDir
const heads = ['tg-tr1', 'tg-tr2', 'tge']
const lights = ['light-1', 'light-2', 'light-3', 'light-4']
const excludedFromRanking = new Set(['tg-tr1', 'tg-tr2', 'tta-normal', 'tta-emergency', 'td-fe'])
const april = '2026-04'
const july = '2026-07'
const september = '2026-09'
const monthNames = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']
const monthName = (month: string) => monthNames[Number(month.slice(5, 7)) - 1]
const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const round = (value: number, digits = 0) => Math.round(value * 10 ** digits) / 10 ** digits

interface Expected extends Figure {
  label: string
  tolerance: number
  roundedReceiptDifference?: number
}
interface AuditCase {
  id: string
  question: string
  expected: Expected[]
  context?: ChatRequest['context']
}
interface MonthlyReading {
  id: string
  month: string
  kwh: number
  peak: number
  hp: number
  hfp: number
}
interface Receipt {
  month: string
  pen: number
  price: number
  marginal: number
  mwh: number
  peak: number
  contract: number
}
interface FindingRow {
  id: string
  low: number
  base: number
  high: number
  kwh: number | null
  kw: number | null
}

function readJson<T>(dir: string, name: string): T {
  return JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8')) as T
}

function readOrFallback<T>(db: DatabaseSync | undefined, dir: string, name: string): T {
  const [row] = query<{ json: string }>(db, 'SELECT json FROM documents WHERE name = ?', () => [], name)
  return row ? JSON.parse(row.json) as T : readJson<T>(dir, name)
}

function query<T>(db: DatabaseSync | undefined, sql: string, fallback: () => T[], ...args: SQLInputValue[]): T[] {
  if (!db) return fallback()
  try {
    const rows = db.prepare(sql).all(...args) as T[]
    return rows.length ? rows : fallback()
  } catch (error) {
    if (!/no such (?:table|column)/.test(String(error))) throw error
    return fallback()
  }
}

function readReceipts(db: DatabaseSync | undefined, bills: Bill[], fx: number): Receipt[] {
  return query(db, `
    WITH lines AS (
      SELECT month,
        MAX(unit_price) FILTER (WHERE concept = 'Subtotal energía') AS price,
        MAX(unit_price) FILTER (WHERE concept = 'Peaje secundario AD15-MT') / 100 AS ad15,
        MAX(unit_price) FILTER (WHERE concept = 'Peaje secundario AD6-MT') / 100 AS ad6,
        MAX(unit_price) FILTER (WHERE concept = 'LER (electrificación rural)') / 1000 AS ler,
        MAX(unit_price) FILTER (WHERE concept = 'FISE (inclusión social energética)') / 100 AS fise
      FROM bill_lines GROUP BY month
    )
    SELECT b.month, COALESCE(b.totalAllInExIgvPEN, b.totalAllInPEN - b.igvPEN) AS pen,
      l.price, l.price * COALESCE(b.fxPENperUSD,
        json_extract(d.json, '$.money.fxPENperUSD')) / 1000 + l.ad15 + l.ad6 + l.ler + l.fise AS marginal,
      b.energyBrgMWh AS mwh, MAX(b.maxDemandHpKw, b.maxDemandHfpKw) AS peak,
      b.contractedKwHP AS contract
    FROM bills b JOIN lines l USING (month) JOIN documents d ON d.name = 'summary'
    ORDER BY b.month`, fromJson).map((row) => {
    if ([row.pen, row.price, row.marginal, row.mwh, row.peak, row.contract].every(Number.isFinite)) return row
    const fallback = fromJson().find(({ month }) => month === row.month)
    assert.ok(fallback, `Falta el recibo de ${row.month} en el respaldo JSON.`)
    return fallback
  })

  function fromJson() {
    return bills.map((bill) => {
      const priceOf = (concept: string) => bill.lines.find((line) => line.concept === concept)?.unitPrice ?? NaN
      const price = priceOf('Subtotal energía')
      return {
        month: bill.month,
        pen: bill.totalAllInExIgvPEN ?? NaN,
        price,
        marginal: price * fx / 1000 + priceOf('Peaje secundario AD15-MT') / 100 +
          priceOf('Peaje secundario AD6-MT') / 100 + priceOf('LER (electrificación rural)') / 1000 +
          priceOf('FISE (inclusión social energética)') / 100,
        mwh: bill.energyBrgMWh,
        peak: Math.max(bill.maxDemandHpKw, bill.maxDemandHfpKw),
        contract: bill.contractedKwHP,
      }
    }).sort((a, b) => a.month.localeCompare(b.month))
  }
}

function closedShare(db: DatabaseSync | undefined, summary: Summary) {
  // Los límites horarios se publican en el resumen, pues se infieren de la iluminación por minuto.
  // Se recalcula la energía con la serie horaria y la imputación del mismo mes, tipo de día y hora.
  const [opening, closing] = summary.energy.storeOpenHours
  const [row] = query<{ pct: number }>(db, `
    WITH clock AS (
      SELECT *, substr(ts_lima, 1, 7) AS month, CAST(substr(ts_lima, 12, 2) AS INTEGER) AS hour,
        strftime('%w', ts_lima) IN ('0','6') AS weekend
      FROM hourly_readings WHERE equipment_id IN ('tg-tr1','tg-tr2','tge')
    ), filled AS (
      SELECT hour, COALESCE(kw, AVG(kw) OVER (PARTITION BY equipment_id, month, weekend, hour)) AS kw
      FROM clock
    )
    SELECT SUM(kw) FILTER (WHERE hour < ? OR hour >= ?) * 100.0 / SUM(kw) AS pct FROM filled
  `, () => [{ pct: summary.energy.closedHoursPct }], opening, closing)
  return row.pct ?? summary.energy.closedHoursPct
}

function loadTruth(dir: string) {
  let db: DatabaseSync | undefined
  try {
    db = openReadonlyDatabase(join(dir, 'vatio.sqlite'))
  } catch (error) {
    console.log(`INFO | Fuentes | Se usan los JSON de --dir | ${String(error)}`)
  }
  try {
    const summary = readOrFallback<Summary>(db, dir, 'summary')
    const bills = readOrFallback<Bill[]>(db, dir, 'bills')
    const findings = readOrFallback<Finding[]>(db, dir, 'findings')
    const catalog = readOrFallback<Catalog>(db, dir, 'catalog')
    const receipts = readReceipts(db, bills, summary.money.fxPENperUSD)
    const monthly = query<MonthlyReading>(db, `
      SELECT equipment_id AS id, month, kwh, peak_kw_15min AS peak, hp_kwh AS hp, hfp_kwh AS hfp
      FROM monthly_kwh WHERE kwh IS NOT NULL ORDER BY month, id`, () => {
      const doc = readJson<Monthly>(dir, 'monthly')
      return Object.entries(doc.points).flatMap(([id, p]) => doc.months.map((month, i) => ({
        id, month, kwh: p.kwh[i], peak: p.peakKw[i], hp: p.hpKwh[i], hfp: p.hfpKwh[i],
      })))
    })
    const findingRows = query<FindingRow>(db, `
      SELECT id, annual_pen_low AS low, annual_pen_base AS base, annual_pen_high AS high,
        annual_kwh AS kwh, peak_kw_reduction AS kw FROM findings ORDER BY annual_pen_base DESC, rank`,
    () => findings.map((finding) => ({
      id: finding.id, ...finding.savings.annualPEN, kwh: finding.savings.annualKwh ?? null,
      kw: finding.savings.peakKwReduction ?? null,
    })).sort((a, b) => b.base - a.base))
    const [children] = query<{ count: number }>(db, "SELECT COUNT(*) AS count FROM equipment WHERE parent_id = 'tg-tr2'",
      () => [{ count: catalog.equipment.filter(({ parentId }) => parentId === 'tg-tr2').length }])
    const periodByEquipment = new Map<string, number>()
    for (const row of monthly) periodByEquipment.set(row.id, (periodByEquipment.get(row.id) ?? 0) + row.kwh)
    const headMonths = receipts.map(({ month }) => ({
      month, kwh: sum(monthly.filter((row) => row.month === month && heads.includes(row.id)).map((row) => row.kwh)),
    }))
    const measured = sum(headMonths.map(({ kwh }) => kwh))
    const billed = sum(receipts.map(({ mwh }) => mwh)) * 1000
    const coverage = measured / billed * 100
    const marginal = sum(receipts.map((r) => r.marginal * r.mwh)) / (billed / 1000)
    const closed = closedShare(db, summary)
    const operational = findingRows.filter(({ id }) => id !== 'energy-price-spike')
    const annual: Range3 = { low: sum(operational.map((r) => r.low)), base: sum(operational.map((r) => r.base)), high: sum(operational.map((r) => r.high)) }
    const topSaving = operational[0]
    const lightScale = (periodByEquipment.get('tg-tr1') ?? 0) / sum(lights.map((id) => periodByEquipment.get(id) ?? 0))
    const ranked = catalog.equipment.filter((equipment) =>
      equipment.measured && !excludedFromRanking.has(equipment.id) && periodByEquipment.has(equipment.id))
      .map(({ id, name }) => ({ name, kwh: periodByEquipment.get(id)! * (lights.includes(id) ? lightScale : 1) }))
      .sort((a, b) => b.kwh - a.kwh)
    const derivedSummary: Summary = {
      ...summary, savings: { ...summary.savings, annualPEN: annual },
      money: { ...summary.money, avgMonthlyBillPEN: round(sum(receipts.map((r) => r.pen)) / receipts.length) },
    }
    const pilot = siteFigures(siteById(PILOT_SITE_ID)!, { summary: derivedSummary, findings })
    assert.equal(pilot.avoidableMonthlyPEN, round(annual.base / 12), 'Centro Cívico no cuadra con la proyección anual dividida entre 12.')
    return {
      summary, bills, findings, receipts, monthly, headMonths, periodByEquipment, measured, billed, coverage, marginal, closed,
      annual, topSaving, topEquipment: ranked[0], ranked, children: children.count, pilot,
      portfolio: portfolio({ summary: derivedSummary, findings }), findingRows,
    }
  } finally {
    db?.close()
  }
}

type Truth = ReturnType<typeof loadTruth>
const expected = (label: string, unit: Unit, value: number, tolerance = Math.abs(value) * 0.005): Expected => {
  assert.ok(Number.isFinite(value) && Number.isFinite(tolerance), `Falta calcular ${label} en las fuentes.`)
  return { label, unit, value, tolerance }
}

function createCases(data: Truth): AuditCase[] {
  const getReceipt = (month: string) => {
    const receipt = data.receipts.find((r) => r.month === month)
    assert.ok(receipt, `Falta el recibo de ${month}.`)
    return receipt
  }
  const from = getReceipt(april)
  const to = getReceipt(september)
  const prior = getReceipt('2026-08')
  const bridge = buildBillBridge(data.bills, april, september, data.summary.money.fxPENperUSD)
  assert.ok(bridge, 'No se pudo construir el puente de recibos entre abril y setiembre.')
  const delta = to.pen - from.pen
  assert.equal(sum(bridge.steps.map((step) => step.deltaPEN)), round(to.pen) - round(from.pen),
    'El puente en soles enteros no suma la diferencia de los recibos SQL redondeados.')
  assert.equal(sum(bridge.steps.map((step) => step.deltaPEN)), bridge.deltaPEN, 'El puente no cierra.')
  const peak = Math.max(...data.receipts.map((r) => r.peak))
  const forecast = prior.mwh / daysIn(prior.month) * daysIn(september)
  const chillerJuly = data.monthly.find((reading) => reading.id === 'chiller-1' && reading.month === july)
  assert.ok(chillerJuly && data.topEquipment && data.topSaving, 'Faltan datos de equipos o recomendaciones.')
  const receiptCases = [data.receipts.slice(0, 3), data.receipts.slice(3)].map((receipts, index): AuditCase => ({
    id: index === 0 ? 'recibos-abr-jun' : 'recibos-jul-set',
    question: `¿Cuánto fue el recibo de luz de Centro Cívico en ${receipts.map((r) => monthName(r.month)).join(', ')}? Dame cada importe en soles, sin IGV.`,
    expected: receipts.map((r) => expected(`Recibo de ${monthName(r.month)} sin IGV`, 'PEN', r.pen)),
  }))
  return [
    ...receiptCases,
    { id: 'diferencia-recibo', question: '¿Cuántos soles más pagamos en setiembre que en abril, sin IGV? Dame la diferencia exacta del recibo.',
      expected: [{ ...expected('Aumento exacto del recibo', 'PEN', delta, 0.005), roundedReceiptDifference: bridge.deltaPEN }] },
    { id: 'energia-medida', question: 'De abril a setiembre, ¿cuánta energía registraron juntos los medidores principales de Centro Cívico y qué porcentaje de la energía facturada cubren?',
      expected: [expected('Energía medida en el semestre', 'kWh', data.measured), expected('Cobertura frente a la facturación', '%', data.coverage)] },
    { id: 'ahorro-anual', question: '¿Cuánto ahorraríamos al año con las recomendaciones operativas de la tienda piloto? Dame el escenario base y los extremos del rango en soles, sin renegociar el precio.',
      expected: [expected('Ahorro base anual', 'PEN', data.annual.base), expected('Ahorro anual bajo', 'PEN', data.annual.low),
        expected('Ahorro anual alto', 'PEN', data.annual.high)] },
    { id: 'mayor-recomendacion', question: '¿Cuál es la recomendación operativa de Centro Cívico con mayor ahorro en el escenario base y cuántos soles al año nos ahorraría?',
      expected: [expected(`Ahorro de la recomendación ${data.topSaving.id}`, 'PEN', data.topSaving.base)] },
    { id: 'mayor-equipo', question: 'Sin contar los tableros generales, ¿qué equipo del ranking consumió más energía entre abril y setiembre? Dame su consumo y su porcentaje del total medido.',
      expected: [expected(`Consumo de ${data.topEquipment.name}`, 'kWh', data.topEquipment.kwh),
        expected(`Participación de ${data.topEquipment.name}`, '%', data.topEquipment.kwh / data.measured * 100)] },
    { id: 'chiller-julio', question: '¿Cuánta energía consumió el Chiller 1 en julio? Dímelo en kWh o MWh.',
      expected: [expected('Chiller 1 en julio', 'kWh', chillerJuly.kwh)] },
    { id: 'demanda', question: 'Según los recibos de abril a setiembre, ¿cuál fue el mayor pico de demanda de la tienda, cuál es la potencia contratada y qué porcentaje del límite usó ese pico?',
      expected: [expected('Pico máximo del semestre', 'kW', peak), expected('Potencia contratada', 'kW', from.contract),
        expected('Uso de la potencia contratada', '%', peak / from.contract * 100)] },
    { id: 'precio-energia', question: '¿A qué precio salió la generación de energía en cada recibo de abril a setiembre? Indica el mes y el precio en dólares por megavatio hora.',
      expected: data.receipts.map((r) => expected(`Precio de ${monthName(r.month)}`, 'USD/MWh', r.price)) },
    { id: 'precio-marginal', question: 'Si dejamos de consumir un kilovatio hora, ¿cuántos soles ahorramos usando el precio marginal promedio ponderado de abril a setiembre, sin cargos fijos?',
      expected: [expected('Precio marginal ponderado', 'PEN/kWh', data.marginal)] },
    { id: 'puente-recibo', question: 'Del aumento del recibo entre abril y setiembre, ¿cuántos soles explica solo el cambio del precio de la energía?',
      expected: [expected('Aporte del precio al aumento', 'PEN', bridge.steps[1].deltaPEN)] },
    { id: 'proyeccion-setiembre', question: 'Sin mirar el recibo de setiembre para hacer el cálculo, ¿cuánta energía facturada proyectabas para ese mes al ritmo diario de agosto? Compárala con la energía real del recibo y dime el porcentaje de error absoluto.',
      expected: [expected('Proyección de setiembre', 'kWh', forecast * 1000), expected('Facturación real de setiembre', 'kWh', to.mwh * 1000),
        expected('Error absoluto de la proyección', '%', Math.abs(forecast / to.mwh - 1) * 100, 0.05)] },
    { id: 'tienda-cerrada', question: 'En el semestre completo, ¿qué porcentaje de toda la energía medida se usó con la tienda cerrada?',
      expected: [expected('Consumo con tienda cerrada', '%', data.closed)] },
    { id: 'mapa-centro-civico', question: 'Según el mapa de tiendas, ¿cuántos soles de pérdida podemos evitar cada mes solo en Centro Cívico?',
      expected: [expected('Pérdida mensual evitable de Centro Cívico', 'PEN', data.pilot.avoidableMonthlyPEN)], context: { view: 'map' } },
    { id: 'mapa-gerencia', question: 'Según el mapa, si sumo todas las tiendas, ¿cuántos soles podemos dejar de perder al mes y cuánto suman al mes sus recibos?',
      expected: [expected('Pérdida mensual evitable de la gerencia', 'PEN', data.portfolio.totalAvoidableMonthlyPEN),
        expected('Recibos mensuales de la gerencia', 'PEN', data.portfolio.totalMonthlyBillPEN)], context: { view: 'map' } },
    { id: 'circuito-aire', question: 'Según el unifilar, ¿cuántos equipos o circuitos están conectados directamente al tablero general de aire acondicionado? Cuenta el subtablero como una salida.',
      expected: [expected('Salidas directas del tablero de aire', 'equipos', data.children, 0)] },
  ]
}

function knownFigures(data: Truth, cases: AuditCase[]): Figure[] {
  const figures: Figure[] = cases.flatMap((c) => c.expected)
  const add = (unit: Unit, ...values: (number | null | undefined)[]) => {
    for (const value of values) if (typeof value === 'number' && Number.isFinite(value)) figures.push({ unit, value })
  }
  const avgBill = sum(data.receipts.map((r) => r.pen)) / data.receipts.length
  const allInRate = sum(data.receipts.map((r) => r.pen)) / data.billed
  add('PEN', avgBill, avgBill * 12, ...Object.values(data.annual), data.annual.base / 12,
    data.summary.money.avgMonthlyBillWithIgvPEN, data.summary.money.recentMonthlyBillPEN)
  add('PEN/kWh', allInRate, data.marginal, data.summary.money.marginalPricePerKwhPENPreSpike)
  const recent = data.receipts.filter(({ month }) => month >= july)
  add('PEN/kWh', sum(recent.map((r) => r.marginal * r.mwh)) / sum(recent.map((r) => r.mwh)))
  add('PEN/kW', data.summary.money.pricePerKwPeakPENmonth, data.summary.money.pricePerKwPeakWithVadPENmonth)
  add('kWh', data.measured, data.billed, data.measured * data.closed / 100)
  for (const r of data.monthly) add('kWh', r.kwh, r.hp, r.hfp)
  for (const { kwh } of data.headMonths) add('kWh', kwh)
  for (const kwh of [...data.periodByEquipment.values(), ...data.ranked.map((item) => item.kwh)]) {
    add('kWh', kwh)
    add('PEN', kwh * data.marginal, kwh * allInRate)
  }
  for (const r of data.receipts) {
    add('PEN', r.pen, r.pen * 1.18)
    add('USD/MWh', r.price)
    add('PEN/kWh', r.marginal, r.pen / (r.mwh * 1000))
    add('kWh', r.mwh * 1000)
    add('kW', r.peak, r.contract)
  }
  for (const b of data.bills) {
    add('PEN', b.totalPEN, b.reactiveExcessPEN, b.totalAllInPEN)
    add('USD', b.totalUSD)
    add('kW', b.maxDemandHpKw, b.maxDemandHfpKw, b.coincidentDemandKw, b.contractedKwHFP)
    add('kWh', b.energyHpMWh * 1000, b.energyHfpMWh * 1000)
    for (const line of b.lines) add(line.currency, line.amount, line.currency === 'USD' ? line.amount * data.summary.money.fxPENperUSD : undefined)
    for (const other of data.bills.filter(({ month }) => month > b.month)) {
      const bridge = buildBillBridge(data.bills, b.month, other.month, data.summary.money.fxPENperUSD)
      if (bridge) add('PEN', bridge.deltaPEN, ...bridge.steps.flatMap((s) => [s.deltaPEN, Math.abs(s.deltaPEN)]))
    }
  }
  for (const r of data.findingRows) add('PEN', r.low, r.base, r.high, r.base / 12)
  for (const r of data.findingRows) {
    add('kWh', r.kwh)
    add('kW', r.kw)
  }
  for (const finding of data.findings) {
    add('PEN', finding.investmentPEN?.low, finding.investmentPEN?.high)
    for (const evidence of finding.evidence) {
      for (const mention of extractNumbers(evidence.value)) if (mention.unit) add(mention.unit, mention.value)
    }
  }
  for (const { figures: site } of data.portfolio.sites) {
    add('PEN', site.monthlyBillPEN, site.avoidableMonthlyPEN, site.avoidableAnnualPEN, ...site.issues.map((issue) => issue.savingsAnnualPEN))
  }
  add('PEN', data.portfolio.totalAvoidableAnnualPEN)
  return figures
}

function sampleFigures(): Expected[] {
  const summary = readJson<Summary>(sampleDir, 'summary')
  const findings = readJson<Finding[]>(sampleDir, 'findings')
  return [
    expected('Recibo mensual promedio de la muestra', 'PEN', summary.money.avgMonthlyBillPEN),
    expected('Ahorro base anual de la muestra', 'PEN', summary.savings.annualPEN.base),
    expected('Pérdida mensual evitable de la muestra', 'PEN', round(summary.savings.annualPEN.base / 12)),
    expected('Energía medida de la muestra', 'kWh', summary.energy.totalMeasuredKwh),
    ...findings.filter((f) => f.savings.annualPEN.base > 0)
      .map((f) => expected(`Ahorro base de la muestra (${f.id})`, 'PEN', f.savings.annualPEN.base)),
  ]
}

function withContext(text: string, c: AuditCase) {
  const figures = extractNumbers(text)
  // Un rango puede compartir una unidad: «entre 20 000 y 30 000 soles».
  for (let i = 1; i < figures.length; i++) {
    const left = figures[i - 1]
    const right = figures[i]
    const between = normalize(text.slice(left.end, right.start)).replace(/[*_`]/g, '').trim()
    const before = normalize(text.slice(Math.max(0, left.start - 24), left.start)).replace(/[*_`]/g, '')
    const separator = /^(?:a|hasta|[–—-])$/.test(between) || (between === 'y' && /\bentre\s*$/.test(before))
    // El primer extremo puede traer la moneda y el segundo la unidad completa.
    if (separator && left.unit === 'USD' && (right.unit === 'USD/MWh'
      || /(?:\/|por)\s*(?:mwh|megavatios? hora)\b/i.test(right.raw))) {
      left.unit = right.unit = 'USD/MWh'
    }
    if (separator && Boolean(left.unit) !== Boolean(right.unit)) {
      const withUnit = left.unit ? left : right
      const withoutUnit = left.unit ? right : left
      const isMwh = withUnit.unit === 'kWh' && /\bmwh\b|megavatio/i.test(withUnit.raw)
      withoutUnit.unit = withUnit.unit
      if (isMwh) {
        withoutUnit.value *= 1000
        withoutUnit.resolution *= 1000
      }
    }
  }
  // Las tablas o listas por mes suelen indicar la unidad una vez en el encabezado.
  if (c.id.startsWith('recibos-') || c.id === 'precio-energia') {
    const header = figures.find((f) => f.unit === c.expected[0].unit)?.unit
      ?? (c.id === 'precio-energia' && /(?:usd|us\s*\$|d[oó]lares)\s*(?:\/|por)\s*(?:mwh|megavatio)/i.test(text) ? 'USD/MWh' : undefined)
      ?? (c.id.startsWith('recibos-') && /\bsoles\b|s\//i.test(text) ? 'PEN' : undefined)
    const labels = normalize(text).replace(/septiembre/g, 'setiembre')
    if (header) for (const f of figures.filter((f) => !f.unit && f.value !== 2026)) {
      const lineStart = labels.lastIndexOf('\n', f.start) + 1
      const prefix = labels.slice(Math.max(lineStart, f.start - 30), f.start)
      if (monthNames.some((name) => prefix.includes(name))) f.unit = header
    }
  }
  // En voz el precio sale como «NN,NN dólares» (la pregunta ya fijó «por megavatio hora»): hereda la unidad de la pregunta.
  if (c.id === 'precio-energia') {
    for (const f of figures) if (f.unit === 'USD' && /d[oó]lares/i.test(f.raw)) f.unit = 'USD/MWh'
  }
  if (c.id === 'precio-marginal') {
    const plain = normalize(text).replace(/[*_`]/g, ' ')
    for (const f of figures.filter((f) => f.unit === 'PEN')) {
      const nearby = plain.slice(Math.max(0, f.start - 100), f.start)
      const before = plain.slice(0, f.start)
      if (/\b(?:por|de consumir|cada)\s+(?:un\s+|1\s+)?(?:kwh|kilovatio hora)\b[^.\n]{0,65}$/.test(nearby)
        || (/\b(?:abril|mayo|junio|julio|agosto|setiembre|septiembre)\s*:\s*$/.test(nearby) &&
          /(?:costo|precio) marginal por kwh[^.]{0,280}$/s.test(before))) {
        f.unit = 'PEN/kWh'
      }
    }
  }
  // Una respuesta corta puede heredar los soles de la pregunta («casi 48 mil»).
  if (c.expected.every((f) => f.unit === 'PEN') && /\b(?:soles|recibo|pérdida)\b/i.test(c.question)) {
    for (const f of figures) {
      if (!f.unit && /\b(?:mil|mill[oó]n(?:es)?)\b/i.test(f.raw)) f.unit = 'PEN'
    }
  }
  return figures
}

interface ChatRun { text: string; tools: string[]; error?: string }

async function ask(base: string, c: AuditCase, voice: boolean): Promise<ChatRun> {
  const response = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(95_000),
    body: JSON.stringify({ messages: [{ role: 'user', content: c.question }], context: c.context, voice } satisfies ChatRequest),
  })
  if (!response.ok || !response.body) return { text: '', tools: [], error: `HTTP ${response.status}` }
  const run: ChatRun = { text: '', tools: [] }
  let done = false
  let pending = ''
  const decoder = new TextDecoder()
  const consume = (line: string) => {
    if (!line.startsWith('data:')) return
    const event = JSON.parse(line.slice(5)) as ChatEvent
    if (event.type === 'text') run.text += event.delta
    if (event.type === 'tool_start') run.tools.push(event.name)
    if (event.type === 'error') run.error = event.message
    if (event.type === 'done') done = true
  }
  const reader = response.body.getReader()
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      const lines = (pending + decoder.decode(chunk.value, { stream: true })).split('\n')
      pending = lines.pop() ?? ''
      lines.forEach(consume)
    }
    consume(pending + decoder.decode())
  } finally {
    reader.releaseLock()
  }
  run.text = run.text.split('[[SEGUIMIENTO]]')[0].trim()
  if (!done || !run.text) run.error ??= done ? 'El chat no emitió texto.' : 'El chat no emitió el evento de cierre.'
  return run
}

const unitLabel: Record<Unit, string> = {
  PEN: 'S/', USD: 'US$', kWh: 'kWh', kW: 'kW', '%': '%', 'PEN/kWh': 'S/ por kWh',
  'USD/MWh': 'US$/MWh', 'PEN/kW': 'S/ por kW', 'USD/kW': 'US$/kW', equipos: 'equipos',
}
const printed = (f: Figure) => `${new Intl.NumberFormat('es-PE', {
  maximumFractionDigits: 4,
}).formatToParts(f.value).map(({ type, value }) => type === 'group' ? ' ' : type === 'decimal' ? ',' : value).join('')} ${unitLabel[f.unit]}`
const rawText = (text: string) => text.replace(/<grafico\b[^>]*>/gi, '').replace(/\|/g, '¦').replace(/\s+/g, ' ').trim()
const excerpt = (text: string, from = 0, to = 800) =>
  `${from > 0 ? '…' : ''}${rawText(text.slice(from, to))}${text.length > to ? '…' : ''}`
const notAudited = new Set<Unit>(['%', 'equipos'])
type Status = 'OK' | 'FALLA' | 'INFO' | 'NO VERIFICADA'
const totals: Record<Status, number> = { OK: 0, FALLA: 0, INFO: 0, 'NO VERIFICADA': 0 }

function row(status: Status, label: string, want = '—', found = '—') {
  totals[status]++
  console.log(`${status} | ${label} | ${want} | ${rawText(found)}`)
}

function audit(c: AuditCase, run: ChatRun, known: Figure[], sample: Expected[]) {
  console.log(`\n[${c.id}] ${c.question}`)
  if (run.error) row('FALLA', 'Consulta al chat', 'Respuesta SSE completa', run.error)
  const figures = withContext(run.text, c)
  const used = new Set<Mention>()
  let failure = Boolean(run.error)
  for (const want of c.expected) {
    const roundedBill = want.roundedReceiptDifference
    const found = figures.filter((f) => !used.has(f) && (
      matches(f, want, want.tolerance, roundedBill === undefined) ||
      (f.unit === 'PEN' && f.resolution === 1 && (f.value === roundedBill || f.value === Math.round(want.value) && roundedBill !== undefined))
    ))
      .sort((a, b) => Math.abs(a.value - want.value) - Math.abs(b.value - want.value))[0]
    if (!found) {
      failure = true
      const candidates = figures.filter((f) => f.unit === want.unit).map((f) => f.raw)
      row('FALLA', want.label, printed(want), candidates.length ? candidates.join(' / ') : 'No hallada')
      continue
    }
    used.add(found)
    row('OK', want.label, printed(want), found.raw)
    const distance = Math.abs(found.value - want.value)
    if (distance > want.tolerance && found.value === roundedBill) {
      row('INFO', 'Diferencia de los recibos redondeados a soles', printed(want), found.raw)
    } else if (found.approximate || (distance > 1e-9 && roundsTo(found, want.value))) {
      row('INFO', `Redondeo de ${want.label}`, printed(want), found.raw)
    } else if (distance > found.resolution / 2 + 1e-9) {
      row('INFO', `Diferencia dentro de tolerancia · ${want.label}`, printed(want), found.raw)
    }
  }
  const reported = new Set<string>()
  for (const f of figures) {
    if (!f.unit || notAudited.has(f.unit)) continue
    if (c.id === 'precio-marginal' && f.unit === 'kWh' && f.value === 1) continue
    const key = `${f.unit}:${f.value}`
    if (reported.has(key)) continue
    reported.add(key)
    const knownValue = known.some((k) => matches(f, k))
    const leak = !knownValue && sample.find((candidate) => matches(f, candidate, candidate.tolerance))
    if (leak) {
      failure = true
      row('FALLA', `Datos de muestra en la respuesta · ${leak.label}`, 'Cifras del conjunto consultado', f.raw)
    } else if (!used.has(f) && !knownValue) {
      row('NO VERIFICADA', `Cifra adicional (${printed({ value: f.value, unit: f.unit })})`, 'Coincidencia en fuentes',
        excerpt(run.text, Math.max(0, f.start - 45), f.end + 45))
    }
  }
  if (failure) {
    console.log(`  Respuesta: ${excerpt(run.text) || '(vacía)'}`)
    console.log(`  Herramientas SSE: ${[...new Set(run.tools)].join(', ') || 'ninguna'}`)
  }
  return !failure
}

interface Spend { totalUsd?: number; calls?: number }
async function readSpend(base: string): Promise<Spend | undefined> {
  try {
    const response = await fetch(base + '/api/gasto', { signal: AbortSignal.timeout(5000) })
    if (response.ok) return await response.json() as Spend
  } catch {
    // El conteo de consultas del script sigue disponible.
  }
}

async function main() {
  const { values } = parseArgs({
    options: { base: { type: 'string' }, dir: { type: 'string' }, solo: { type: 'string', multiple: true }, voz: { type: 'boolean' } },
  })
  const base = (values.base ?? 'http://localhost:8787').replace(/\/+$/, '')
  const dir = resolve(values.dir ?? dataDir)
  const truth = loadTruth(dir)
  const cases = createCases(truth)
  const ids = values.solo?.flatMap((value) => value.split(',').map((id) => id.trim()))
  assert.ok(!ids || ids.every((id) => cases.some((c) => c.id === id)), `ID desconocido. Casos: ${cases.map((c) => c.id).join(', ')}`)
  const selected = ids ? cases.filter((c) => ids.includes(c.id)) : cases
  const health = await fetch(base + '/api/health', { signal: AbortSignal.timeout(5000) })
  assert.ok(health.ok, `La comprobación del servidor devolvió HTTP ${health.status}.`)
  const state = await health.json() as { dataset?: string; llm?: string; store?: string }
  assert.equal(state.llm, 'anthropic', 'El servidor indica que el modelo en vivo no está disponible.')
  console.log(`Modo ${values.voz ? 'voz' : 'texto'} · servidor ${state.dataset ?? '?'} (${state.store ?? '?'}) · fuentes ${dir}`)
  const before = await readSpend(base)
  const known = knownFigures(truth, cases)
  const sample = sampleFigures()
  console.log('Estado | Cifra | Esperada | Hallada')
  let passed = 0
  for (const c of selected) {
    const run = await ask(base, c, Boolean(values.voz)).catch((error: unknown): ChatRun => ({
      text: '', tools: [], error: error instanceof Error ? error.message : String(error),
    }))
    if (audit(c, run, known, sample)) passed++
  }
  const after = await readSpend(base)
  const spent = typeof before?.totalUsd === 'number' && typeof after?.totalUsd === 'number' ? after.totalUsd - before.totalUsd : undefined
  console.log(`\n${selected.length} consultas de chat · ${passed} casos OK · ${selected.length - passed} casos con FALLA`)
  console.log(Object.entries(totals).map(([status, count]) => `${count} ${status}`).join(' · '))
  if (spent !== undefined) console.log(`Gasto aproximado registrado por el servidor durante la corrida: US$ ${spent.toFixed(5)} (incluye tráfico concurrente).`)
  else console.log('Gasto monetario sin lectura del contador global.')
  process.exitCode = totals.FALLA > 0 ? 1 : 0
}

main().catch((error: unknown) => {
  console.error(`FALLA | ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
