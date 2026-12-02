/** Construye un gráfico del BI a partir del dataset (serie horaria + catálogo + precio marginal). */
import { z } from 'zod'
import type { BiChart, BiChartSpec, BiSeries } from '../../../shared/bi.js'
import { monthShortLabel } from '../../../shared/months.js'
import { datasetMonths, type Dataset } from '../dataset.js'
import { HOUR_MS, limaStart } from '../series.js'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD')

export const biSpecSchema = z.strictObject({
  title: z.string().trim().min(1).max(90).describe('Título corto en español, sin jerga.'),
  equipmentIds: z.array(z.string().min(1)).min(1).max(6).describe('IDs del catálogo (1 a 6).'),
  metric: z.enum(['kw', 'kwh', 'pen']).describe('kw = potencia promedio; kwh = energía; pen = soles estimados.'),
  groupBy: z.enum(['hour', 'day', 'month', 'hourOfDay', 'equipment'])
    .describe('hour = cada hora del periodo; day = por día; month = por mes; hourOfDay = día típico 0–23; equipment = total por equipo (ranking).'),
  startDate: date.optional().describe('Primera fecha incluida.'),
  endDate: date.optional().describe('Última fecha incluida.'),
  fromHour: z.number().int().min(0).max(23).optional().describe('Hora inicial diaria incluida (0–23).'),
  toHour: z.number().int().min(1).max(24).optional().describe('Hora final diaria excluida (1–24).'),
  days: z.enum(['all', 'weekday', 'weekend']).optional().describe('Todos los días, laborables o fines de semana.'),
})

const MAX_POINTS = 400

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const monthLabel = (ym: string) => `${monthShortLabel(ym)} ${ym.slice(2, 4)}`
const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d

function labelsFor(groupBy: string, k: string) {
  if (groupBy === 'hour') { const [d, h] = k.split(' '); return `${dm(d)} a las ${h.padStart(2, '0')}:00` }
  if (groupBy === 'day') return dm(k)
  if (groupBy === 'month') return monthLabel(k)
  if (groupBy === 'hourOfDay') return `a las ${k.padStart(2, '0')}:00`
  return k
}

export function dataRange(data: Dataset) {
  const start = limaStart(data.hourly)
  const end = start + Math.max(0, data.hourly.hours - 1) * HOUR_MS
  return { start: new Date(start).toISOString().slice(0, 10), end: new Date(end).toISOString().slice(0, 10) }
}

export function buildChart(data: Dataset, input: BiChartSpec): BiChart {
  const spec = biSpecSchema.parse(input) as BiChartSpec
  const byId = Object.fromEntries(data.catalog.equipment.map((e) => [e.id, e]))
  for (const id of spec.equipmentIds) {
    if (!byId[id]) throw new Error(`No existe el equipo «${id}».`)
    if (!data.hourly.kw[id]) throw new Error(`«${byId[id].name}» no tiene mediciones.`)
  }
  const range = dataRange(data)
  if (spec.startDate && spec.endDate && spec.startDate > spec.endDate) throw new Error('La fecha inicial va después de la final.')
  const startDate = spec.startDate && spec.startDate > range.start ? spec.startDate : range.start
  const endDate = spec.endDate && spec.endDate < range.end ? spec.endDate : range.end
  if (startDate > endDate) throw new Error('No hay lecturas para el periodo elegido.')
  const fromHour = spec.fromHour ?? 0
  const toHour = spec.toHour ?? 24
  if (fromHour >= toHour) throw new Error('La hora inicial debe ser menor que la final.')
  const days = spec.days ?? 'all'
  const prices = spec.metric === 'pen'
    ? new Map(datasetMonths(data).facts.map((fact) => [fact.month, fact.marginalPENperKwh]))
    : null
  let usedAveragePrice = false
  const averages = spec.metric === 'kw'

  // Horas que pasan el filtro → clave del eje X
  let groupBy = spec.groupBy
  const keyOf = (d: string, h: number): string =>
    groupBy === 'hour' ? `${d} ${h}` : groupBy === 'day' ? d : groupBy === 'month' ? d.slice(0, 7) : groupBy === 'hourOfDay' ? String(h) : 'total'
  const hours: { i: number; d: string; h: number; priceFactor: number }[] = []
  const firstHour = limaStart(data.hourly)
  for (let i = 0; i < data.hourly.hours; i++) {
    const clock = new Date(firstHour + i * HOUR_MS)
    const d = clock.toISOString().slice(0, 10), h = clock.getUTCHours()
    if (d < startDate || d > endDate || h < fromHour || h >= toHour) continue
    const wd = clock.getUTCDay()
    if (days === 'weekday' && (wd === 0 || wd === 6)) continue
    if (days === 'weekend' && wd !== 0 && wd !== 6) continue
    const price = prices?.get(d.slice(0, 7))
    if (prices && price === undefined) usedAveragePrice = true
    hours.push({ i, d, h, priceFactor: prices ? price ?? data.summary.money.marginalPricePerKwhPEN : 1 })
  }
  if (!hours.length) throw new Error('No hay horas que cumplan ese filtro.')
  let note = ''
  if (groupBy === 'hour' && hours.length > MAX_POINTS) {
    groupBy = 'day'
    note = 'Se agrupó por día porque el periodo es largo. '
  }

  const keys: string[] = []
  const seen = new Set<string>()
  for (const { d, h } of hours) { const k = keyOf(d, h); if (!seen.has(k)) { seen.add(k); keys.push(k) } }
  if (groupBy === 'hourOfDay') keys.sort((a, b) => Number(a) - Number(b))

  const totals: BiChart['totals'] = []
  const raw: { id: string; label: string; group: string; values: (number | null)[]; total: number; coverage: number }[] = []
  for (const id of spec.equipmentIds) {
    const serie = data.hourly.kw[id]
    const acc = new Map<string, { sum: number; n: number; days: Set<string> }>()
    let sum = 0, n = 0
    for (const { i, d, h, priceFactor } of hours) {
      const v = serie[i]
      if (v == null) continue
      const k = keyOf(d, h)
      const a = acc.get(k) ?? { sum: 0, n: 0, days: new Set<string>() }
      const amount = v * priceFactor // Cada lectura representa una hora.
      a.sum += amount; a.n++; a.days.add(d)
      acc.set(k, a)
      sum += amount; n++
    }
    const values = keys.map((k) => {
      const a = acc.get(k)
      if (!a || !a.n) return null
      // kW → promedio; kWh/S/ → suma (en perfil del día: promedio diario a esa hora)
      if (averages) return round(a.sum / a.n)
      return round(groupBy === 'hourOfDay' ? a.sum / a.days.size : a.sum, spec.metric === 'pen' ? 2 : 1)
    })
    const total = averages ? (n ? sum / n : 0) : sum
    raw.push({ id, label: byId[id].name, group: byId[id].group, values, total, coverage: n / hours.length })
    totals.push({ id, label: byId[id].name, value: round(total, spec.metric === 'pen' ? 0 : 1) })
  }

  const labels = groupBy === 'hour' ? keys.map((k) => { const [d, h] = k.split(' '); return `${dm(d)} ${h.padStart(2, '0')}h` })
    : groupBy === 'day' ? keys.map(dm)
    : groupBy === 'month' ? keys.map(monthLabel)
    : groupBy === 'hourOfDay' ? keys.map((h) => `${h.padStart(2, '0')}h`)
    : raw.map((r) => r.label)

  const series: BiSeries[] = groupBy === 'equipment'
    ? [{ id: 'total', label: 'Total', group: 'supply', values: raw.map((r) => r.coverage > 0 ? round(r.total, spec.metric === 'pen' ? 0 : 1) : null) }]
    : raw.map(({ id, label, group, values }) => ({ id, label, group, values }))

  const unit = spec.metric === 'kw' ? 'kW' : spec.metric === 'kwh' ? 'kWh' : 'S/'
  // Formato de la web: miles con espacio y decimales con coma (sin puntos, para no cortar frases).
  const num = (v: number, d: number) => {
    const [i, f] = Math.abs(v).toFixed(d).split('.')
    return (v < 0 ? '−' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (f && Number(f) ? ',' + f : '')
  }
  const fmt = (v: number) => unit === 'S/' ? `S/ ${num(v, 0)}`
    : unit === 'kWh' && v >= 10_000 ? `${num(v / 1000, 1)} MWh` : `${num(v, v < 10 ? 1 : 0)} ${unit}`
  // Titular en lenguaje de gerencia: nombre corto, verbo según la métrica y peso sobre el total.
  const short = (s: string) => s.replace('Tablero general de aire acondicionado', 'El aire acondicionado')
    .replace('Tablero general de iluminación', 'La iluminación').replace('Tablero general de emergencia', 'El tablero de emergencia')
    .replace('Iluminación · Piso', 'La iluminación del piso').replace('Bombas de agua helada · ', 'Las bombas ')
    .replace(/^Chiller/, 'El chiller').replace('Unidad manejadora', 'La unidad manejadora').replace('Ventilación', 'La ventilación')
  const sorted = [...raw].sort((a, b) => b.total - a.total)
  const top = sorted[0]
  const sum = raw.reduce((a, r) => a + r.total, 0)
  const share = sum > 0 ? Math.round((top.total / sum) * 100) : 0
  const peakIdx = top.values.reduce<number>((best, v, i, arr) => (v != null && (best < 0 || v > (arr[best] ?? -1)) ? i : best), -1)
  const verb = spec.metric === 'pen' ? 'cuesta' : averages ? 'pide' : 'consume'
  if (raw.length > 1) {
    note += `${short(top.label)} encabeza la comparación con ${fmt(top.total)}${averages ? ' en promedio' : `, el ${share} % de lo mostrado`}.`
    if (groupBy === 'hourOfDay' && peakIdx >= 0) note += ` Su momento más alto es a las ${keys[peakIdx].padStart(2, '0')}:00.`
  } else {
    note += `${short(top.label)} ${verb} ${fmt(top.total)}${averages ? ' de potencia en promedio' : ' en el periodo'}.`
    if (peakIdx >= 0 && keys.length > 1 && groupBy !== 'equipment') note += ` El valor más alto es ${fmt(top.values[peakIdx]!)} (${labelsFor(groupBy, keys[peakIdx])}).`
  }
  const lowCoverage = raw.filter((r) => r.coverage < 0.9)
  if (lowCoverage.length) note += ` Faltan lecturas en ${lowCoverage.map((r) => r.label).join(', ')}.`
  if (prices) {
    note += ' Costo de la energía estimado a precio de cada mes, sin IGV.'
    if (usedAveragePrice) note += ' Para los meses sin recibo se usó el precio promedio del periodo.'
  }

  return {
    spec: { ...spec, startDate, endDate },
    kind: groupBy === 'month' || groupBy === 'equipment' ? 'bar' : 'line',
    unit, labels, series, totals, note,
  }
}
