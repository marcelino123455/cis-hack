/** Construye un gráfico del BI a partir del dataset (serie horaria + catálogo + precio marginal). */
import { z } from 'zod'
import type { BiChart, BiChartSpec, BiSeries } from '../../../shared/bi.js'
import { fmtSoles } from '../../../shared/billBridge.js'
import { monthLongLabel, monthShortLabel } from '../../../shared/months.js'
import { datasetMonths, type Dataset } from '../dataset.js'
import { HOUR_MS, limaStart } from '../series.js'
import { measuredCostCopy } from '../../../shared/chartCopy.js'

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

/** Gráfico de hallazgos: ahorro anual estimado (caso base, sin IGV) de cada recomendación, ordenado de mayor a menor.
 *  Sale de los hallazgos, no de las mediciones, por eso va marcado como `fixed` (no se edita en el analizador). */
export function buildFindingsChart(data: Dataset): BiChart {
  const rows = [...data.findings]
    .filter((f) => f.savings.annualPEN.base > 0)
    .sort((a, b) => b.savings.annualPEN.base - a.savings.annualPEN.base)
  if (!rows.length) throw new Error('No hay hallazgos con ahorro estimado.')
  const ids = [...new Set(rows.flatMap((f) => f.equipmentIds ?? []))].filter((id) => data.hourly.kw[id]).slice(0, 6)
  const total = rows.reduce((s, f) => s + f.savings.annualPEN.base, 0)
  const low = rows.reduce((s, f) => s + f.savings.annualPEN.low, 0)
  const high = rows.reduce((s, f) => s + f.savings.annualPEN.high, 0)
  return {
    spec: { title: 'Ahorro estimado por hallazgo (al año)', equipmentIds: ids.length ? ids : ['tg-tr2'], metric: 'pen', groupBy: 'equipment' },
    kind: 'bar', unit: 'S/',
    labels: rows.map((f) => f.title),
    series: [{ id: 'ahorro', label: 'Ahorro anual estimado', group: 'supply', values: rows.map((f) => f.savings.annualPEN.base) }],
    totals: rows.map((f) => ({ id: f.id, label: f.title, value: f.savings.annualPEN.base })),
    note: `${rows[0].title} es la oportunidad más grande. Sumando ${rows.length} hallazgos: ${fmtSoles(total)} al año (entre ${fmtSoles(low)} y ${fmtSoles(high)}), sin IGV y sin restar la inversión.`,
    fixed: true,
  }
}

/** Gráfico de UN hallazgo, diseñado para contar SU idea («un gráfico vale más que mil palabras»).
 *  - peak-demand: quiénes coinciden en la hora del cobro (áreas apiladas por equipo + meta −25 kW).
 *  - reactive-charge: el recargo pagado cada mes.
 *  - hvac-early-start / hvac-late-stop: zoom a la mañana / noche, Hoy vs Propuesto, con la apertura / cierre marcados.
 *  - night-lights: energía de luces de madrugada por piso (quién la deja prendida).
 *  - energy-price-spike: precio por mes. coverage-gap: medido + sin medir apilados. */
export function buildFindingEvidenceChart(data: Dataset, findingId: string): BiChart {
  const f = data.findings.find((x) => x.id === findingId)
  if (!f) throw new Error(`No existe el hallazgo «${findingId}».`)
  const ids = (f.equipmentIds ?? []).filter((id) => data.hourly.kw[id]).slice(0, 6)
  const base = { equipmentIds: ids.length ? ids : ['tg-tr2'], metric: 'kw' as const, title: f.title.slice(0, 90) }
  const r1 = (v: number) => Math.round(v * 10) / 10
  const hh = (h: number) => `${String(h).padStart(2, '0')}h`
  const facts = datasetMonths(data).facts
  const months = facts.map((m) => monthShortLabel(m.month))

  /** Hoy vs Propuesto del pipeline, recortado a una ventana de horas. */
  const profileWindow = (from: number, to: number, band: { from: number; to: number; label: string }, title: string): BiChart => {
    const unit = (f.chart!.yLabel ?? 'kW').split(' ')[0]
    const hours = Array.from({ length: to - from }, (_, i) => from + i)
    const series = f.chart!.series.map((s, i) => ({ id: `s${i}`, label: s.label, group: i === 0 ? 'hvac' : 'emergency', values: hours.map((h) => r1(s.values[h] ?? 0)) }))
    const gap = series.length > 1 ? series[0].values.reduce<number>((a, v, i) => a + ((v ?? 0) - (series[1].values[i] ?? 0)), 0) : 0
    return {
      spec: { ...base, title, groupBy: 'hourOfDay', fromHour: from, toHour: to },
      kind: 'line', unit, labels: hours.map(hh), series,
      totals: series.map((s) => ({ id: s.id, label: s.label, value: r1(s.values.reduce<number>((a, v) => a + (v ?? 0), 0)) })),
      note: `${f.headline.replace(/\.$/, '')}. La diferencia entre las dos líneas (≈ ${r1(gap)} ${unit}·h al día) es lo que se ahorra.`,
      bands: [{ from: hh(band.from), to: hh(band.to), label: band.label }],
      fixed: true,
    }
  }

  if (f.id === 'peak-demand') {
    const spec: BiChartSpec = { title: 'Quiénes coinciden en la hora del cobro de potencia', equipmentIds: ids, metric: 'kw', groupBy: 'hourOfDay', fromHour: 16, toHour: 22 }
    const c = buildChart(data, spec)
    const totalAt = (i: number) => c.series.reduce((a, s) => a + (s.values[i] ?? 0), 0)
    const peak = Math.max(...c.labels.map((_, i) => totalAt(i)))
    const cut = f.savings.peakKwReduction ?? 25
    return {
      ...c, stacked: true, fixed: true,
      bands: [{ from: '18h', to: '19h', label: 'Hora del cobro' }],
      refLine: { value: r1(peak - cut), label: `Meta: −${cut} kW` },
      note: `${f.headline.replace(/\.$/, '')}. Aire, ventiladores y luces suman ${r1(peak)} kW a la vez; bajar ${cut} kW en esa hora rebaja el cobro de todo el mes.`,
    }
  }
  if (f.id === 'reactive-charge') {
    const values = facts.map((m) => Math.round(data.bills.find((b) => b.month === m.month)?.reactiveExcessPEN ?? 0))
    return {
      spec: { ...base, title: 'Recargo pagado cada mes por energía reactiva', metric: 'pen', groupBy: 'month' }, kind: 'bar', unit: 'S/',
      labels: months, series: [{ id: 'recargo', label: 'Recargo en el recibo', group: 'emergency', values }],
      totals: [{ id: 'recargo', label: 'Recargo en 6 meses', value: values.reduce((a, v) => a + v, 0) }],
      note: `${f.headline.replace(/\.$/, '')}. Se paga todos los meses; con los condensadores funcionando bien, estas barras bajarían a cero.`,
      refLine: { value: 0, label: 'Meta: S/ 0' }, fixed: true,
    }
  }
  if (f.id === 'hvac-early-start' && f.chart?.series?.length) return profileWindow(6, 13, { from: 6, to: 9, label: 'Tienda cerrada' }, 'El aire prende antes de abrir (10:00)')
  if (f.id === 'hvac-late-stop' && f.chart?.series?.length) return profileWindow(17, 24, { from: 21, to: 21, label: 'Hora de más' }, 'El aire sigue prendido al cerrar')
  if (f.id === 'night-lights') {
    const c = buildChart(data, { title: 'Luces prendidas de madrugada (0:00–8:00), por piso', equipmentIds: ['light-1', 'light-2', 'light-3', 'light-4'].filter((id) => data.hourly.kw[id]), metric: 'kwh', groupBy: 'month', fromHour: 0, toHour: 8 })
    return { ...c, stacked: true, fixed: true, note: `${f.headline.replace(/\.$/, '')}. Cada color es un piso: el que más ocupa la barra es el que más se queda prendido.` }
  }
  if (f.id === 'energy-price-spike') {
    return {
      spec: { ...base, groupBy: 'month' }, kind: 'bar', unit: 'US$/MWh', labels: months,
      series: [{ id: 'precio', label: 'Precio de la energía facturado', group: 'emergency', values: facts.map((m) => r1(data.bills.find((b) => b.month === m.month)?.energyPriceUSDperMWh ?? 0)) }],
      totals: [], note: `${f.headline.replace(/\.$/, '')}. Precio de la energía en el recibo de cada mes.`, fixed: true,
    }
  }
  if (f.id === 'coverage-gap') {
    const measured = facts.map((m) => r1(['tg-tr2', 'tg-tr1', 'tge'].reduce((s, id) => s + (data.monthly.points[id]?.kwh[data.monthly.months.indexOf(m.month)] ?? 0), 0) / 1000))
    return {
      spec: { ...base, groupBy: 'month' }, kind: 'bar', unit: 'MWh', labels: months, stacked: true,
      series: [
        { id: 'medido', label: 'Medido por los sensores', group: 'hvac', values: measured },
        { id: 'sin-medir', label: 'Pagado sin medir', group: 'emergency', values: facts.map((m, i) => r1(Math.max(0, m.energyMWh - measured[i]))) },
      ],
      totals: [], note: `${f.headline.replace(/\.$/, '')}. La parte de arriba de cada barra se paga sin saber en qué se usa.`, fixed: true,
    }
  }
  if (f.chart?.series?.length) return profileWindow(0, 24, { from: f.chart.highlightHours?.[0] ?? 0, to: Math.max(0, (f.chart.highlightHours?.[1] ?? 24) - 1), label: 'Diferencia' }, base.title)
  throw new Error('Este hallazgo no tiene un gráfico que lo resuma.')
}

const addMonths = (m: string, k: number) => { const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + k; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}` }

const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()

/** Proyección de la energía facturada (MWh) de un mes. Valor central: el ritmo diario del último mes conocido por los
 *  días del mes proyectado (fácil de explicar a una gerencia, y el que mejor acierta al probarlo contra los meses ya
 *  conocidos). La recta de tendencia y el promedio de los últimos 3 meses van como referencia y definen el rango.
 *  Si el mes ya tiene recibo, solo usa la historia previa (validación). Única fuente para el chat, la voz y el gráfico. */
export function forecastMonth(data: Dataset, month: string) {
  const facts = datasetMonths(data).facts
  const history = facts.filter((f) => f.month < month)
  if (history.length < 3) throw new Error('Se necesitan al menos 3 meses anteriores para proyectar.')
  const ys = history.map((f) => f.energyMWh)
  const n = ys.length, xs = ys.map((_, i) => i)
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0)
  const idx = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))
  const trend = my + slope * (n - 1 + idx(month) - idx(history[n - 1].month) - mx)
  const last3 = ys.slice(-3).reduce((a, b) => a + b, 0) / 3
  const lastMonth = history[n - 1]
  const perDay = lastMonth.energyMWh / daysIn(lastMonth.month)
  const daily = perDay * daysIn(month)
  const central = daily
  const actual = facts.find((f) => f.month === month)?.energyMWh ?? null
  const r1 = (v: number) => Math.round(v * 10) / 10
  // Prueba del mismo método sobre los meses anteriores: cada mes proyectado con solo el mes previo.
  const prueba = facts.flatMap((f, i) => {
    if (i === 0 || f.month >= month) return []
    const projected = facts[i - 1].energyMWh / daysIn(facts[i - 1].month) * daysIn(f.month)
    return [{ month: f.month, proyectadoMWh: r1(projected), realMWh: r1(f.energyMWh), errorPct: r1((projected - f.energyMWh) / f.energyMWh * 100) }]
  })
  return {
    month, history, slope: r1(slope), trend: r1(trend), last3: r1(last3), daily: r1(daily), central: r1(central),
    range: [r1(Math.min(trend, last3, daily)), r1(Math.max(trend, last3, daily))] as [number, number],
    perDay: r1(perDay), days: daysIn(month), lastDays: daysIn(lastMonth.month),
    lastMonth, actual, errorPct: actual ? r1((central - actual) / actual * 100) : null,
    prueba, errorMedioAbsolutoPct: prueba.length ? r1(prueba.reduce((s, p) => s + Math.abs(p.errorPct), 0) / prueba.length) : null,
  }
}

/** Gráfico de proyección: recibos reales por mes, el último mes validado (proyectado vs real) y el mes siguiente proyectado. */
export function buildForecastChart(data: Dataset): BiChart {
  const facts = datasetMonths(data).facts
  const last = facts.at(-1)!.month
  const next = addMonths(last, 1)
  const check = forecastMonth(data, last)
  const fc = forecastMonth(data, next)
  const labels = [...facts.map((f) => monthShortLabel(f.month)), `${monthShortLabel(next)} (proy.)`]
  const fmt = (v: number) => v.toFixed(1).replace('.', ',')
  return {
    spec: { title: `Consumo facturado por mes y proyección de ${monthLongLabel(next).toLowerCase()}`.slice(0, 90), equipmentIds: ['tg-tr2', 'tg-tr1', 'tge'], metric: 'kwh', groupBy: 'month' },
    kind: 'bar', unit: 'MWh', labels,
    series: [
      { id: 'real', label: 'Real (recibo)', group: 'hvac', values: [...facts.map((f) => Math.round(f.energyMWh * 10) / 10), null] },
      { id: 'proyectado', label: 'Proyectado', group: 'emergency', values: [...facts.map((f) => f.month === last ? check.central : null), fc.central] },
    ],
    totals: [
      { id: 'proyeccion', label: `Proyección ${monthShortLabel(next)}`, value: fc.central },
      { id: 'validacion', label: `Proyectado ${monthShortLabel(last)} (validación)`, value: check.central },
      { id: 'real-ultimo', label: `Real ${monthShortLabel(last)}`, value: Math.round(check.actual! * 10) / 10 },
    ],
    note: `${monthLongLabel(next)}: unos ${fmt(fc.central)} MWh (entre ${fmt(fc.range[0])} y ${fmt(fc.range[1])}). Para validar el método se proyectó ${monthLongLabel(last).toLowerCase()} sin mirar su recibo: ${fmt(check.central)} MWh frente a ${fmt(check.actual!)} reales (error ${fmt(Math.abs(check.errorPct!))} %).`,
    bands: [{ from: labels.at(-1)!, to: labels.at(-1)!, label: 'Proyección' }],
    yMin: Math.floor(Math.min(...facts.map((f) => f.energyMWh), fc.range[0]) * 0.85 / 10) * 10,
    fixed: true,
  }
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

  // Energía (kWh) y soles por mes o por equipo, sin filtro de horas ni de días: se usa el consumo oficial del mes (el mismo de get_summary
  // y del recibo), que rellena las horas sin lectura. Sumar solo las horas con lectura dejaba cada mes ~5 % por debajo y la cobertura mal calculada.
  const daysOfMonth = (key: string) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).getUTCDate()
  const fullMonth = (key: string) => `${key}-01` >= startDate && `${key}-${String(daysOfMonth(key)).padStart(2, '0')}` <= endDate
  const rangeMonths = [...new Set(hours.map(({ d }) => d.slice(0, 7)))]
  const officialEligible = !averages && fromHour === 0 && toHour === 24 && days === 'all'
  const monthlyOfficial = (id: string, month: string): number | null => {
    const idx = data.monthly.months.indexOf(month)
    const kwh = idx >= 0 ? data.monthly.points[id]?.kwh[idx] : null
    if (kwh == null || !fullMonth(month)) return null
    return kwh * (prices ? prices.get(month) ?? data.summary.money.marginalPricePerKwhPEN : 1)
  }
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
      if (officialEligible && groupBy === 'month') {
        const official = monthlyOfficial(id, k)
        if (official != null) return round(official, spec.metric === 'pen' ? 2 : 1)
      }
      const a = acc.get(k)
      if (!a || !a.n) return null
      // kW → promedio; kWh/S/ → suma (en perfil del día: promedio diario a esa hora)
      if (averages) return round(a.sum / a.n)
      return round(groupBy === 'hourOfDay' ? a.sum / a.days.size : a.sum, spec.metric === 'pen' ? 2 : 1)
    })
    let total = averages ? (n ? sum / n : 0) : sum
    if (officialEligible && groupBy === 'month') {
      total = values.reduce<number>((acc2, v) => acc2 + (v ?? 0), 0)
    } else if (officialEligible && groupBy === 'equipment' && rangeMonths.every(fullMonth)) {
      // Por equipo: solo si todos los meses del periodo están completos (si no, la suma por horas con lectura).
      const official = rangeMonths.map((month) => monthlyOfficial(id, month))
      if (official.every((v) => v != null)) {
        total = (official as number[]).reduce((acc2, v) => acc2 + v, 0)
        values[0] = round(total, spec.metric === 'pen' ? 2 : 1)
      }
    }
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
  const fmt = (v: number) => unit === 'S/' ? fmtSoles(v)
    : unit === 'kWh' && v >= 10_000 ? `${num(v / 1000, 1)} MWh` : `${num(v, v < 10 ? 1 : 0)} ${unit}`
  // Titular en lenguaje de gerencia: nombre corto, verbo según la métrica y peso sobre el total.
  const short = (s: string) => s.replace('Tablero general de aire acondicionado', 'El aire acondicionado')
    .replace('Tablero general de iluminación', 'La iluminación').replace('Tablero general de emergencia', 'El tablero de emergencia')
    .replace('Iluminación · Piso', 'La iluminación del piso').replace('Bombas de agua helada · ', 'Las bombas ')
    .replace(/^Chiller/, 'El enfriador').replace('Unidad manejadora de aire', 'El ventilador de aire').replace('Ventilación', 'La ventilación')
  const sorted = [...raw].sort((a, b) => b.total - a.total)
  const top = sorted[0]
  const sum = raw.reduce((a, r) => a + r.total, 0)
  const share = sum > 0 ? Math.round((top.total / sum) * 100) : 0
  const peakIdx = top.values.reduce<number>((best, v, i, arr) => (v != null && (best < 0 || v > (arr[best] ?? -1)) ? i : best), -1)
  const verb = spec.metric === 'pen' ? 'cuesta' : averages ? 'pide' : 'consume'
  if (raw.length > 1) {
    const span = spec.fromHour != null || spec.toHour != null ? ` entre las ${String(fromHour).padStart(2, '0')}:00 y las ${String(toHour).padStart(2, '0')}:00` : ''
    note += `${short(top.label)} encabeza la comparación con ${fmt(top.total)}${averages ? ` en promedio${span}` : `, el ${share} % de lo mostrado`}.`
    if (groupBy === 'hourOfDay' && peakIdx >= 0) note += ` Su momento más alto es a las ${keys[peakIdx].padStart(2, '0')}:00.`
  } else {
    note += `${short(top.label)} ${verb} ${fmt(top.total)}${averages ? ' de potencia en promedio' : ' en el periodo'}.`
    if (peakIdx >= 0 && keys.length > 1 && groupBy !== 'equipment') note += ` El valor más alto es ${fmt(top.values[peakIdx]!)} (${labelsFor(groupBy, keys[peakIdx])}).`
  }
  const lowCoverage = raw.filter((r) => r.coverage < 0.9)
  if (lowCoverage.length) note += ` Faltan lecturas en ${lowCoverage.map((r) => r.label).join(', ')}.`
  if (prices) {
    note += ' Se estimó a precio de cada mes, sin IGV.'
    if (usedAveragePrice) note += ' Para los meses sin recibo se usó el precio promedio del periodo.'
  }

  return measuredCostCopy({
    spec: { ...spec, startDate, endDate },
    kind: groupBy === 'month' || groupBy === 'equipment' ? 'bar' : 'line',
    unit, labels, series, totals, note,
  })
}
