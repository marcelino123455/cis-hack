import type { Tool } from '@anthropic-ai/sdk/resources/messages/messages'
import { plainFinding } from '../../../shared/findingCopy.js'
import { findSite, portfolio, SITES, siteById, siteFigures } from '../../../shared/sites.js'
import { z } from 'zod'
import type { ChatEvent, UiAction } from '../../../shared/types.js'
import { isMonthKey, MONTH_RE, monthLongLabel } from '../../../shared/months.js'
import { datasetMonths, profilesForMonth, type Dataset } from '../dataset.js'
import { HOUR_MS, clock, limaStart, sum } from '../series.js'
import { actionLabels, simulate, simRequestSchema } from '../simulate.js'
import { biSpecSchema, buildChart, buildFindingEvidenceChart, buildFindingsChart } from '../bi/charts.js'
import type { BiChartSpec } from '../../../shared/bi.js'

export type Emit = (event: ChatEvent) => void | Promise<void>
type ToolContext = { data: Dataset; ui: (action: UiAction) => Promise<void> }

function tool<S extends z.ZodType, R>(
  schema: S,
  description: string,
  label: (data: Dataset, input: unknown) => string,
  execute: (ctx: ToolContext, args: z.output<S>) => R,
) {
  return { schema, description, label, execute: (ctx: ToolContext, input: unknown) => {
    const parsed = schema.safeParse(input)
    if (!parsed.success) throw new Error('Revisa los parámetros de la herramienta.')
    return execute(ctx, parsed.data)
  } }
}

const noArgs = z.strictObject({})
const equipmentId = z.string().min(1).describe('ID del equipo en el catálogo.')
const oneEquipment = z.strictObject({ equipmentId })
const equipmentIds = z.array(equipmentId).min(1).max(8)
const dayType = z.enum(['weekday', 'weekend']).describe('Día laborable o fin de semana.')
const monthKey = z.string().regex(MONTH_RE).describe('Mes en formato AAAA-MM.')
const hour = z.number().min(0).max(24)
const findingId = z.string().min(1).describe('ID del hallazgo.')
const zoneId = z.enum(['building', 'roof', 'yard', 'tech-room', 'floor-1', 'floor-2', 'floor-3', 'floor-4'])
  .describe('Zona: building (todo el edificio), roof (azotea con chillers), yard (patio con transformadores), tech-room (cuarto de tableros) o floor-1…floor-4.')
const figure = z.strictObject({
  label: z.string().trim().min(1).max(32).describe('Qué mide, en palabras simples (p. ej. «Hoy», «Podría bajar a», «Ahorro al año»).'),
  value: z.string().trim().min(1).max(24).describe('Valor ya formateado con su unidad (p. ej. «5 kW», «S/ 17 900»).'),
  tone: z.enum(['save', 'warn', 'info']).optional().describe('save = ahorro o buena noticia; warn = un problema o un gasto que conviene reducir; info = dato neutro (úsalo para consumos normales y porcentajes).'),
})
const value = (input: unknown, key: string) => z.record(z.string(), z.unknown()).safeParse(input).data?.[key]

function lookup(data: Dataset, id: string) {
  const entry = data.catalog.equipment.find((item) => item.id === id)
  if (!entry) throw new Error('No encontré ese equipo en el catálogo.')
  return entry
}

function labelEquipment(prefix: string) {
  return (data: Dataset, input: unknown) => {
    const id = value(input, 'equipmentId')
    const name = data.catalog.equipment.find((item) => item.id === id)?.name.replace(/^chiller/i, 'equipo de aire acondicionado') ?? 'equipo solicitado'
    const article = /^(Iluminación|Ventilación|Celda|Unidad|Transferencia|Fuerza|Red)\b/u.test(name) ? 'la '
      : name.startsWith('Bombas') ? 'las ' : 'el '
    const subject = article + name
    return / (?:a|de)$/.test(prefix) && article === 'el '
      ? `${prefix}l ${name}` : `${prefix} ${subject}`
  }
}

function equipmentStats(data: Dataset, id: string) {
  const { csvPoint: _csvPoint, rawUnit: _rawUnit, ...equipment } = lookup(data, id)
  const record = data.monthly.points[id]
  const kwh = record ? sum(record.kwh) : null
  const total = data.summary.energy.totalMeasuredKwh
  return {
    ...equipment,
    periodKwh: kwh,
    pctOfMeasured: kwh !== null && total > 0 ? kwh / total * 100 : null,
    estimatedVariableCostPEN: kwh === null ? null : kwh * data.summary.money.marginalPricePerKwhPEN,
    profile: data.profiles[id] ?? null,
    children: data.catalog.equipment.filter((item) => item.parentId === id).map(({ id, name }) => ({ id, name })),
  }
}

function finding(data: Dataset, id: string) {
  const found = data.findings.find((entry) => entry.id === id)
  if (!found) throw new Error('No encontré ese hallazgo.')
  return found
}

export const portfolioNote = 'Cifras de demostración, salvo la tienda piloto (Centro Cívico), que usa datos de muestra reales.'
export const exampleSiteNote = 'Cifras de demostración. El edificio que verás es la maqueta de la tienda piloto.'

export const definitions = {
  list_sites: tool(z.strictObject({ limit: z.number().int().min(1).max(SITES.length).optional() }),
    'Consulta las tiendas de la cadena ordenadas por pérdida mensual evitable y los totales de la gerencia.',
    () => 'Comparando las tiendas',
    ({ data }, { limit }) => {
      const { sites, ranking, ...totals } = portfolio(data)
      const ordered = ranking.map((id) => sites.find((site) => site.id === id)!)
      return {
        ...totals,
        nota: portfolioNote,
        sites: ordered.slice(0, limit).map(({ id, name, short, place, figures }) => ({
          id, name, short, place, level: figures.level, avoidableMonthlyPEN: figures.avoidableMonthlyPEN,
          monthlyBillPEN: figures.monthlyBillPEN, mainIssue: figures.issues[0]?.title ?? null,
          illustrative: figures.illustrative,
        })),
      }
    }),
  open_site: tool(z.strictObject({ site: z.string().trim().min(1).max(180) }),
    'Abre una tienda nombrada por la persona y devuelve sus recomendaciones. Para una tienda ilustrativa se muestra la maqueta piloto.',
    () => 'Buscando la tienda en el mapa',
    async ({ data, ui }, { site: name }) => {
      const site = findSite(name)
      if (!site) throw new Error(`No pude identificar una sola tienda. Disponibles: ${SITES.map(({ short }) => short).join(', ')}.`)
      const figures = siteFigures(site, data)
      const { id, name: fullName, place } = site
      await ui({ type: 'open_site', siteId: id })
      return {
        id, name: fullName, place, ...figures,
        ...(figures.illustrative ? { nota: exampleSiteNote } : {
          findings: [...data.findings].sort((a, b) => a.rank - b.rank).map((entry) => {
            const { id, title, headline, explanation, actions, savings } = plainFinding(entry)
            return { id, title, headline, explanation, actions, savings }
          }),
        }),
      }
    }),
  show_portfolio: tool(z.strictObject({ siteIds: z.array(z.string().min(1)).max(SITES.length).optional() }),
    'Vuelve al mapa de tiendas. Usa los IDs del orden de pérdidas si la persona pide resaltarlas.',
    () => 'Mostrando el mapa de tiendas',
    async ({ data, ui }, { siteIds }) => {
      if (siteIds?.some((id) => !siteById(id))) throw new Error('Una de las tiendas no figura en el mapa. Consulta las tiendas disponibles.')
      await ui({ type: 'show_portfolio', ...(siteIds ? { siteIds: [...new Set(siteIds)] } : {}) })
      return { ranking: portfolio(data).ranking, nota: portfolioNote }
    }),
  get_installation: tool(noArgs,
    'Describe el unifilar: transformadores, tableros, conexiones y capacidades nominales. La ubicación en la maqueta es referencial.',
    () => 'Revisando cómo se conecta la tienda',
    ({ data }) => ({
      site: data.catalog.site,
      equipment: data.catalog.equipment.map(({ csvPoint: _csvPoint, rawUnit: _rawUnit, ...entry }) => entry),
      topology: data.topology,
    })),
  get_summary: tool(noArgs,
    'Devuelve el gasto de la sede, el consumo por grupo, el horario estimado, la demanda, los ahorros en rango y la cobertura frente al recibo.',
    () => 'Revisando el gasto y el consumo de la tienda',
    ({ data }) => data.summary),
  get_equipment: tool(oneEquipment,
    'Consulta el consumo del periodo, porcentaje de la energía medida, costo variable estimado, perfil típico y equipos conectados al punto. Los tableros incluyen sus circuitos.',
    labelEquipment('Revisando el consumo de'),
    ({ data }, { equipmentId }) => equipmentStats(data, equipmentId)),
  get_profile: tool(z.strictObject({ equipmentId, dayType, month: monthKey.optional() }),
    'Lee los 24 valores horarios de potencia (kW) para un día típico laborable o de fin de semana. Omite el mes para usar todo el periodo. Devuelve null si no hay perfil.',
    labelEquipment('Consultando el perfil horario de'),
    ({ data }, { equipmentId, dayType, month }) => ({
      equipment: lookup(data, equipmentId).name, dayType, month: month ?? null,
      kw: profilesForMonth(data, month)[equipmentId]?.[dayType] ?? null,
    })),
  compare_equipment: tool(z.strictObject({ equipmentIds: equipmentIds.min(2) }),
    'Compara dos o más equipos por consumo del periodo y costo variable estimado. Evita sumar tableros y sus hijos.',
    () => 'Comparando el consumo de los equipos',
    ({ data }, { equipmentIds }) => equipmentIds.map((id) => equipmentStats(data, id))),
  get_bill: tool(z.strictObject({ month: monthKey.optional()
    .describe('Mes AAAA-MM. Omite el campo para ver todos los recibos.') }),
    'Consulta los recibos, sus cargos, demanda, exceso de energía reactiva y observaciones. Incluye sus monedas.',
    (_data, input) => value(input, 'month') ? 'Revisando el recibo del mes' : 'Revisando los recibos de luz',
    ({ data }, { month }) => {
      const bills = data.bills.filter((bill) => !month || bill.month === month)
      if (!bills.length) throw new Error('No hay recibos para ese periodo.')
      return bills.map(({ file: _file, ...bill }) => bill)
    }),
  get_month_facts: tool(z.strictObject({ month: monthKey.optional() }),
    'Lee lo que dice el recibo del mes indicado, o todos si omites el mes: total sin IGV (soles), energía facturada (MWh), precio de la energía (dólares por MWh), costo estimado por kWh evitado (soles), mayor pico de potencia (kW) y cuándo ocurrió, si está disponible. El recibo no explica por qué cambió el precio.',
    (_data, input) => {
      const month = value(input, 'month')
      return isMonthKey(month) ? `Leyendo el recibo de ${monthLongLabel(month).toLowerCase()}` : 'Comparando los recibos por mes'
    },
    ({ data }, { month }) => datasetMonths(data).facts.filter((fact) => !month || fact.month === month).map((fact) => {
      const bill = data.bills.find((entry) => entry.month === fact.month)!
      return {
        month: fact.month,
        monthName: monthLongLabel(fact.month),
        billPEN: fact.billPEN,
        energyMWh: fact.energyMWh,
        energyPriceUSDperMWh: bill.energyPriceUSDperMWh ?? null,
        marginalPENperKwh: fact.marginalPENperKwh,
        maxDemandKw: fact.maxDemandKw,
        maxDemandAt: (bill.maxDemandHpKw >= bill.maxDemandHfpKw ? bill.maxDemandHpAt : bill.maxDemandHfpAt) ?? null,
      }
    })),
  compare_months: tool(z.strictObject({ monthA: monthKey, monthB: monthKey }),
    'Compara dos meses con datos medidos por equipo: energía (kWh) y kWh por día de cada tablero general (aire, iluminación, emergencia) y de sus equipos, con la diferencia y el porcentaje, ordenados por cuánto explican el cambio. Incluye lo que dice el recibo de cada mes (MWh facturados, total en soles y precio de la energía). Úsala para explicar POR QUÉ un mes consumió más o menos que otro.',
    (_data, input) => {
      const a = value(input, 'monthA'), b = value(input, 'monthB')
      return isMonthKey(a) && isMonthKey(b) ? `Comparando ${monthLongLabel(a).toLowerCase()} con ${monthLongLabel(b).toLowerCase()}` : 'Comparando dos meses'
    },
    ({ data }, { monthA, monthB }) => {
      const ia = data.monthly.months.indexOf(monthA), ib = data.monthly.months.indexOf(monthB)
      if (ia < 0 || ib < 0) throw new Error(`Solo hay mediciones de ${data.monthly.months.join(', ')}.`)
      const days = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()
      const r = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d
      const row = (id: string) => {
        const p = data.monthly.points[id]
        if (!p) return null
        const a = p.kwh[ia], b = p.kwh[ib]
        return { id, name: lookup(data, id).name, kwhA: r(a), kwhB: r(b), deltaKwh: r(b - a), deltaPct: a ? r((b - a) / a * 100, 1) : null,
          kwhPerDayA: r(a / days(monthA)), kwhPerDayB: r(b / days(monthB)) }
      }
      const heads = ['tg-tr2', 'tg-tr1', 'tge'].map(row).filter((x) => x !== null)
      const children = data.catalog.equipment
        .filter((e) => e.parentId && ['tg-tr2', 'tg-tr1', 'tge'].includes(e.parentId))
        .map((e) => row(e.id)).filter((x) => x !== null)
        .sort((x, y) => Math.abs(y.deltaKwh) - Math.abs(x.deltaKwh)).slice(0, 6)
      const bill = (m: string) => {
        const f = datasetMonths(data).facts.find((x) => x.month === m)
        return f ? { month: m, billedMWh: f.energyMWh, billPEN: f.billPEN, energyPriceUSDperMWh: data.bills.find((x) => x.month === m)?.energyPriceUSDperMWh ?? null } : null
      }
      const measuredA = heads.reduce((s, h) => s + h.kwhA, 0), measuredB = heads.reduce((s, h) => s + h.kwhB, 0)
      return {
        monthA, monthB, daysA: days(monthA), daysB: days(monthB),
        totalMedidoKwh: { A: r(measuredA), B: r(measuredB), delta: r(measuredB - measuredA), deltaPct: r((measuredB - measuredA) / measuredA * 100, 1) },
        tablerosGenerales: heads,
        equiposQueMasCambiaron: children,
        recibos: { A: bill(monthA), B: bill(monthB) },
        nota: 'Los tableros generales ya incluyen a sus equipos: no los sumes con ellos. Lo medido cubre ~82 % de lo facturado.',
      }
    }),
  forecast_month: tool(z.strictObject({ month: monthKey.describe('Mes a proyectar (AAAA-MM). Si ya hay recibo de ese mes, se usa solo la historia anterior y se compara con lo real.') }),
    'Proyecta la energía facturada (MWh) de un mes con un método fijo y reproducible: tendencia lineal de los meses anteriores y promedio de los últimos 3 meses; devuelve ambos, un valor central y un rango, y el valor real con el error si ya existe. Úsala para cualquier pregunta de proyección o pronóstico.',
    (_data, input) => {
      const m = value(input, 'month')
      return isMonthKey(m) ? `Proyectando el consumo de ${monthLongLabel(m).toLowerCase()}` : 'Proyectando el consumo'
    },
    ({ data }, { month }) => {
      const facts = datasetMonths(data).facts
      const history = facts.filter((f) => f.month < month)
      if (history.length < 3) throw new Error('Se necesitan al menos 3 meses anteriores para proyectar.')
      const ys = history.map((f) => f.energyMWh)
      const n = ys.length, xs = ys.map((_, i) => i)
      const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n
      const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0)
      const steps = (Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))) - (Number(history[n - 1].month.slice(0, 4)) * 12 + Number(history[n - 1].month.slice(5, 7)))
      const trend = my + slope * (n - 1 + steps - mx)
      const last3 = ys.slice(-3).reduce((a, b) => a + b, 0) / 3
      const central = (trend + last3) / 2
      const actual = facts.find((f) => f.month === month)?.energyMWh ?? null
      const r1 = (v: number) => Math.round(v * 10) / 10
      return {
        month, unidad: 'MWh facturados en el recibo',
        mesesUsados: history.map((f) => ({ month: f.month, MWh: f.energyMWh })),
        metodo: 'Promedio de dos métodos: (1) recta de tendencia de los meses usados; (2) promedio de los últimos 3 meses. El rango va del menor al mayor de los dos.',
        tendenciaMWhPorMes: r1(slope),
        proyeccionTendenciaMWh: r1(trend), proyeccionPromedio3MWh: r1(last3),
        proyeccionCentralMWh: r1(central), rangoMWh: [r1(Math.min(trend, last3)), r1(Math.max(trend, last3))],
        realMWh: actual, errorPct: actual ? r1((central - actual) / actual * 100) : null,
        precioReferenciaPENporKwh: datasetMonths(data).facts.at(-1)?.marginalPENperKwh ?? null,
      }
    }),
  show_chart: tool(z.strictObject({
    finding: findingId.optional().describe('ID de un hallazgo: muestra su evidencia (hoy frente a lo propuesto, o el dato del recibo que lo resume).'),
    preset: z.enum(['hallazgos']).optional().describe('«hallazgos» = ahorro estimado de todos los hallazgos juntos (resumen).'),
    spec: biSpecSchema.optional().describe('Gráfico de mediciones: equipos, métrica, agrupación, fechas y horario. Úsalo para comparaciones, tendencias y rankings de consumo.'),
  }),
    'Muestra un gráfico dentro de tu respuesta del chat; la persona puede añadirlo a «Mi tablero». Pasa UNO de: finding (evidencia de un hallazgo), preset «hallazgos» o spec (mediciones). Devuelve ref, totales y una nota. Escribe <grafico id="REF"/> en una línea propia donde quieras que aparezca.',
    (_data, input) => value(input, 'preset') ? 'Armando el gráfico de hallazgos' : 'Armando el gráfico',
    async ({ data, ui }, { finding: id, preset, spec }) => {
      if ([id, preset, spec].filter(Boolean).length !== 1) throw new Error('Indica solo uno: finding, preset o spec.')
      const chart = id ? buildFindingEvidenceChart(data, id) : preset ? buildFindingsChart(data) : buildChart(data, spec as BiChartSpec)
      // ref estable y corto para ubicar el gráfico en el texto con <grafico id="REF"/>
      const ref = id ?? preset ?? `g${[...JSON.stringify(spec)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36).slice(0, 5)}`
      await ui({ type: 'chart', chart, ref })
      return { ref, colocar: `<grafico id="${ref}"/>`, titulo: chart.spec.title, unidad: chart.unit, totales: chart.totals.slice(0, 8), valores: chart.labels.length <= 31 ? Object.fromEntries(chart.series.slice(0, 6).map((se) => [se.label, Object.fromEntries(chart.labels.map((l, i) => [l, se.values[i]]))])) : 'muchos puntos: usa los totales', nota: chart.note }
    }),
  list_findings: tool(z.strictObject({ limit: z.number().int().min(1).max(20).optional() }),
    'Enumera los hallazgos por prioridad con su rango de ahorro, esfuerzo y nivel de confianza.',
    () => 'Ordenando las oportunidades de ahorro',
    ({ data }, { limit }) => [...data.findings].sort((a, b) => a.rank - b.rank).slice(0, limit)
      .map(({ id, rank, title, category, equipmentIds, savings, effort, confidence }) =>
        ({ id, rank, title, category, equipmentIds, savings, effort, confidence }))),
  get_finding: tool(z.strictObject({ findingId }),
    'Lee el detalle de un hallazgo: explicación, evidencias, acciones, supuestos y cálculo.',
    () => 'Revisando el detalle del hallazgo',
    ({ data }, { findingId }) => finding(data, findingId)),
  simulate_saving: tool(simRequestSchema,
    'Calcula el ahorro anual sin IGV de un escenario. Usa hours con chiller_late_start, chiller_early_stop y lights_off_hours; percent de 0 a 100 con night_baseload_cut; kw con peak_shave; {} con power_factor_fix. El resultado es una estimación condicional, no un ahorro garantizado.',
    (_data, input) => {
      const result = simRequestSchema.safeParse(input)
      return result.success ? `Simulando qué pasa al ${actionLabels[result.data.action]}` : 'Revisando el escenario de ahorro'
    },
    ({ data }, request) => simulate(data, request)),
  query_period: tool(z.strictObject({
    equipmentId,
    startDate: z.iso.date().describe('Primera fecha AAAA-MM-DD, incluida, en Lima.'),
    endDate: z.iso.date().describe('Última fecha AAAA-MM-DD, incluida, en Lima.'),
    fromHour: hour.optional().describe('Hora inicial diaria, incluida. Usa 0 al omitirla.'),
    toHour: hour.optional().describe('Hora final diaria, excluida. Usa 24 al omitirla.'),
  }),
    'Suma la energía observada y devuelve potencia media y máximo horario para un equipo en un rango de fechas y horas de Lima. Indica cobertura de lecturas. Para tramos que cruzan medianoche, consulta ambos lados por separado.',
    labelEquipment('Buscando las lecturas del periodo de'),
    ({ data }, { equipmentId, startDate, endDate, fromHour = 0, toHour = 24 }) => {
      lookup(data, equipmentId)
      if (startDate > endDate || fromHour >= toHour) throw new Error('El inicio debe ir antes del fin.')
      const series = data.hourly.kw[equipmentId]
      const start = limaStart(data.hourly)
      const lower = Date.parse(startDate)
      const upper = Date.parse(endDate) + 24 * HOUR_MS
      let availableHours = 0
      let hoursInDataset = 0
      let kwh = 0
      let peakKw: number | null = null
      for (let index = 0; index < data.hourly.hours; index++) {
        const time = start + index * HOUR_MS
        if (time < lower || time >= upper) continue
        const hour = new Date(time).getUTCHours()
        const fraction = Math.max(0, Math.min(hour + 1, toHour) - Math.max(hour, fromHour))
        if (fraction === 0) continue
        hoursInDataset += fraction
        const kw = series?.[index]
        if (kw == null) continue
        availableHours += fraction
        kwh += kw * fraction
        peakKw = peakKw === null ? kw : Math.max(peakKw, kw)
      }
      const requestedHours = (upper - lower) / (24 * HOUR_MS) * (toHour - fromHour)
      return { kwh: availableHours ? kwh : null, avgKw: availableHours ? kwh / availableHours : null, peakKw, availableHours, hoursInDataset, requestedHours }
    }),
  focus_equipment: tool(oneEquipment,
    'Mueve la cámara y selecciona el equipo indicado.',
    labelEquipment('Acercando la cámara a'),
    async ({ data, ui }, { equipmentId }) => {
      lookup(data, equipmentId)
      await ui({ type: 'focus', equipmentId })
    }),
  highlight_equipment: tool(z.strictObject({
    equipmentIds, label: z.string().max(100).optional().describe('Etiqueta breve de lo resaltado en la maqueta.'),
  }),
    'Resalta en la maqueta hasta ocho equipos por ID.',
    () => 'Resaltando los equipos en la maqueta',
    async ({ data, ui }, args) => {
      args.equipmentIds.forEach((id) => lookup(data, id))
      await ui({ type: 'highlight', ...args })
    }),
  open_finding: tool(z.strictObject({ findingId }),
    'Abre un hallazgo en el panel de la interfaz.',
    () => 'Abriendo el hallazgo en el panel',
    async ({ data, ui }, { findingId }) => {
      finding(data, findingId)
      await ui({ type: 'open_finding', findingId })
    }),
  set_hour: tool(z.strictObject({ hour: hour.lt(24).describe('Hora de Lima, de 0 a menos de 24. Usa 7.5 para las 07:30.') }),
    'Ajusta la hora de la maqueta para mostrar el efecto del horario sobre el consumo.',
    (_data, input) => {
      const requested = value(input, 'hour')
      return typeof requested === 'number' && requested >= 0 && requested < 24
        ? `Moviendo el reloj a las ${clock(requested)}` : 'Ajustando el reloj de la maqueta'
    },
    ({ ui }, { hour }) => ui({ type: 'set_hour', hour })),
  set_month: tool(z.strictObject({ month: monthKey.nullable().describe('Mes AAAA-MM, o null para mostrar todo el periodo.') }),
    'Cambia el mes que se está viendo en la maqueta. Úsala si la persona pide ver ese mes o para mostrar la evidencia de una comparación.',
    (_data, input) => {
      const month = value(input, 'month')
      return isMonthKey(month) ? `Mostrando ${monthLongLabel(month).toLowerCase()}` : 'Mostrando todo el periodo'
    },
    async ({ data, ui }, { month }) => {
      if (month && !datasetMonths(data).facts.some((fact) => fact.month === month)) {
        throw new Error('Ese mes no está disponible en la maqueta.')
      }
      await ui({ type: 'set_month', month })
    }),
  go_to_zone: tool(z.strictObject({ zone: zoneId }),
    'Mueve la cámara a una zona del edificio sin seleccionar ningún equipo. Úsalo para mostrar un piso, la azotea, el patio o el cuarto de tableros, o para alejarte a todo el edificio.',
    () => 'Moviendo la cámara por el edificio',
    async ({ ui }, { zone }) => { await ui({ type: 'zone', zone }) }),
  show_overview: tool(noArgs,
    'Vuelve a la vista general: aleja la cámara, quita selecciones, resaltados y tarjetas, y detiene el reloj. Úsalo al terminar un tema o cuando la persona pida volver.',
    () => 'Volviendo a la vista general',
    async ({ ui }) => { await ui({ type: 'overview' }) }),
  set_view: tool(z.strictObject({ view: z.enum(['building', 'unifilar']).describe('building = edificio 3D; unifilar = diagrama eléctrico.') }),
    'Cambia entre el edificio en 3D y el diagrama unifilar (cómo se conecta la electricidad).',
    (_data, input) => value(input, 'view') === 'unifilar' ? 'Mostrando el diagrama eléctrico' : 'Mostrando el edificio en 3D',
    async ({ ui }, { view }) => { await ui({ type: 'set_view', view }) }),
  play_clock: tool(z.strictObject({
    playing: z.boolean().describe('true para que el día avance solo, false para pausarlo.'),
    fromHour: hour.lt(24).optional().describe('Hora de Lima desde la que empieza; omítela para seguir donde está.'),
  }),
    'Pone en marcha o pausa el reloj de la maqueta para que la persona vea cómo cambia el consumo a lo largo del día.',
    (_data, input) => value(input, 'playing') === false ? 'Pausando el reloj' : 'Dejando correr el día en la maqueta',
    async ({ ui }, { playing, fromHour }) => { await ui({ type: 'play', playing, ...(fromHour !== undefined ? { fromHour } : {}) }) }),
  show_figures: tool(z.strictObject({
    title: z.string().trim().min(1).max(40).describe('Título corto de la tarjeta (p. ej. «Chiller 1 de noche»).'),
    items: z.array(figure).min(1).max(3),
    note: z.string().trim().max(90).optional().describe('Aclaración breve, p. ej. «Estimación sin IGV».'),
  }),
    'Muestra en pantalla una tarjeta con 1 a 3 cifras grandes que refuerzan lo que estás diciendo. Úsala solo con cifras que obtuviste de las herramientas y que ya mencionaste o vas a mencionar.',
    () => 'Preparando las cifras clave',
    async ({ ui }, card) => { await ui({ type: 'card', card }) }),
}

/** Herramientas que solo tienen sentido en la conversación por voz. */
const voiceOnly = new Set<string>(['show_figures'])
/** Herramientas que solo tienen sentido por escrito (el gráfico se dibuja en el chat). */
const textOnly = new Set<string>(['show_chart'])

export type ToolName = keyof typeof definitions

/** Herramientas para Anthropic; la última lleva el marcador de caché. `voice` añade las que solo se usan hablando. */
export function toolsFor(voice: boolean): Tool[] {
  const list: Tool[] = Object.entries(definitions)
    .filter(([name]) => (voice || !voiceOnly.has(name)) && !(voice && textOnly.has(name)))
    .map(([name, def]) => {
      const { $schema: _schema, ...inputSchema } = z.toJSONSchema(def.schema)
      const input_schema: Tool.InputSchema = { ...inputSchema, type: 'object' }
      return { name, description: def.description, input_schema }
    })
  list[list.length - 1].cache_control = { type: 'ephemeral' }
  return list
}
export const anthropicTools: Tool[] = toolsFor(false)
const voiceTools: Tool[] = toolsFor(true)
export const toolsForMode = (voice: boolean | undefined): Tool[] => (voice ? voiceTools : anthropicTools)

export function createToolRunner(data: Dataset, emit: Emit, signal: AbortSignal) {
  let counter = 0
  async function invoke(name: string, input: unknown, id = `vatio-${++counter}`) {
    signal.throwIfAborted()
    const def = Object.hasOwn(definitions, name) ? definitions[name as ToolName] : undefined
    await emit({ type: 'tool_start', id, name, label: def?.label(data, input) ?? 'Revisando la consulta' })
    try {
      if (!def) throw new Error('La herramienta solicitada no está disponible.')
      const value = await def.execute({
        data,
        ui: async (action) => {
          signal.throwIfAborted()
          await emit({ type: 'ui', action })
        },
      }, input)
      signal.throwIfAborted()
      await emit({ type: 'tool_end', id, ok: true })
      return { ok: true as const, value: value ?? { aplicado: true } }
    } catch (error) {
      signal.throwIfAborted()
      await emit({ type: 'tool_end', id, ok: false })
      return { ok: false as const, error: error instanceof Error ? error.message : 'La consulta falló.' }
    }
  }

  async function call<K extends ToolName>(name: K, input: z.input<(typeof definitions)[K]['schema']>) {
    const result = await invoke(name, input)
    if (!result.ok) throw new Error(result.error)
    return result.value as Awaited<ReturnType<(typeof definitions)[K]['execute']>>
  }
  return { invoke, call }
}
