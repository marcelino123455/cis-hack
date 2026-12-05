import type { Tool } from '@anthropic-ai/sdk/resources/messages/messages'
import { plainFinding } from '../../../shared/findingCopy.js'
import { findSite, portfolio, SITES, siteById, siteFigures } from '../../../shared/sites.js'
import { z } from 'zod'
import type { ChatEvent, UiAction } from '../../../shared/types.js'
import { bridgeSentence, buildBillBridge } from '../../../shared/billBridge.js'
import { isMonthKey, MONTH_RE, monthLongLabel } from '../../../shared/months.js'
import { datasetMonths, profilesForMonth, type Dataset } from '../dataset.js'
import { HOUR_MS, clock, limaStart, sum } from '../series.js'
import { actionLabels, simulate, simRequestSchema } from '../simulate.js'
import { inspectCircuit } from './circuit.js'
import { biSpecSchema, buildChart, buildFindingEvidenceChart, buildFindingsChart, buildForecastChart, forecastMonth } from '../bi/charts.js'
import type { BiChartSpec } from '../../../shared/bi.js'

export type Emit = (event: ChatEvent) => void | Promise<void>
type ToolContext = { data: Dataset; ui: (action: UiAction) => Promise<void> }

function tool<S extends z.ZodType, R>(
  schema: S,
  description: string,
  label: (data: Dataset, input: unknown) => string,
  execute: (ctx: ToolContext, args: z.output<S>) => R,
  source?: (data: Dataset, args: z.output<S>) => string | undefined,
) {
  return {
    schema, description, label,
    source: source && ((data: Dataset, input: unknown) => {
      const parsed = schema.safeParse(input)
      if (parsed.success) return source(data, parsed.data)
    }),
    execute: (ctx: ToolContext, input: unknown) => {
      const parsed = schema.safeParse(input)
      if (!parsed.success) throw new Error('Revisa los parámetros de la herramienta.')
      return execute(ctx, parsed.data)
    },
  }
}

const noArgs = z.strictObject({})
const equipmentId = z.string().min(1).describe('ID del equipo en el catálogo.')
const oneEquipment = z.strictObject({ equipmentId })
const equipmentIds = z.array(equipmentId).min(1).max(8)
/** Un tablero con todos sus circuitos (el del aire: 1 + 8) o una ruta completa desde la red no caben en 8: todo el catálogo cabe. */
const highlightIds = z.array(equipmentId).min(1).max(23)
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

function meterSource(data: Dataset, { equipmentId }: { equipmentId: string }) {
  const equipment = data.catalog.equipment.find(({ id }) => id === equipmentId)
  if (!equipment?.measured) return undefined
  if (equipment.kind === 'chiller') return `Medidor del ${equipment.name.replace(/^chiller/i, 'aire acondicionado')}`
  if (equipment.kind === 'lighting') return `Medidor de las luces del piso ${equipment.floor}`
  return labelEquipment('Medidor de')(data, { equipmentId })
}

function receiptSource(months: string[]) {
  const names = [...new Set(months)].map((month) => monthLongLabel(month).toLowerCase())
  const period = new Intl.ListFormat('es').format(names)
  return `${names.length === 1 ? 'Recibo de luz' : 'Recibos de luz'}${period ? ` de ${period}` : ''}`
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

function billBridgeFields(data: Dataset, fromMonth: string, toMonth: string) {
  const bridge = buildBillBridge(data.bills, fromMonth, toMonth, data.summary.money.fxPENperUSD)
  if (!bridge) return {}
  const { fromPEN, toPEN, steps, dominant } = bridge
  return { puenteRecibo: { fromMonth, toMonth, fromPEN, toPEN, steps, dominant, frase: bridgeSentence(bridge) } }
}

const billBridgeGuide = ' Para explicar por qué cambió el RECIBO usa puenteRecibo. La diferencia de kWh por equipo explica qué equipos consumieron distinto, no el recibo.'

export const portfolioNote = 'Cifras de demostración, salvo la tienda piloto (Centro Cívico), que usa los datos conectados del reto (mediciones y recibos).'
export const exampleSiteNote = 'Cifras de demostración. El edificio que verás es la maqueta de la tienda piloto.'

export const definitions = {
  list_sites: tool(z.strictObject({ limit: z.number().int().min(1).max(SITES.length).optional() }),
    'Consulta las tiendas de la cadena ordenadas por pérdida mensual evitable y los totales de la gerencia.',
    () => 'Comparando las tiendas',
    ({ data }, { limit }) => {
      const { sites, ranking, totalMonthlyBillPEN, totalAvoidableMonthlyPEN, totalAvoidableAnnualPEN } = portfolio(data)
      const ordered = ranking.map((id) => sites.find((site) => site.id === id)!)
      const sum = (list: typeof sites, key: 'avoidableMonthlyPEN' | 'avoidableAnnualPEN' | 'monthlyBillPEN') => list.reduce((n, site) => n + site.figures[key], 0)
      const pilot = sites.filter(({ figures }) => !figures.illustrative)
      const demo = sites.filter(({ figures }) => figures.illustrative)
      return {
        nota: portfolioNote,
        // El total de la cadena MEZCLA la piloto con cifras ilustrativas; se entrega rotulado y separado para que ningún monto se
        // atribuya al grupo equivocado (p. ej. «las otras 10 suman…» con el total que ya incluye la piloto).
        reglaDeUso: 'Solo la tienda piloto tiene datos conectados; las demás son cifras de demostración. No afirmes que una tienda de demostración «pierde más», «es la peor» ni «se confirma» que gasta más que otra: preséntalas como ejemplo ilustrativo y di el origen junto a cada monto. No presentes el total de la cadena como ahorro verificable ni como dato real; para decidir, pide los recibos de ambas tiendas del mismo mes.',
        tiendaPiloto: pilot.map(({ id, name, figures }) => ({
          id, name, origen: 'datos conectados', perdidaEvitableMensualPEN: figures.avoidableMonthlyPEN, perdidaEvitableAnualPEN: figures.avoidableAnnualPEN,
        })),
        tiendasDeDemostracion: {
          cantidad: demo.length, origen: 'cifras de demostración (ilustrativas)',
          perdidaEvitableMensualPEN: sum(demo, 'avoidableMonthlyPEN'), perdidaEvitableAnualPEN: sum(demo, 'avoidableAnnualPEN'), facturaMensualPEN: sum(demo, 'monthlyBillPEN'),
        },
        totalCadenaMixto: {
          aviso: 'Incluye la piloto (datos conectados) MÁS las tiendas de demostración: no es un dato real ni se debe atribuir solo a las de demostración.',
          totalMonthlyBillPEN, totalAvoidableMonthlyPEN, totalAvoidableAnnualPEN,
        },
        sites: ordered.slice(0, limit).map(({ id, name, short, place, figures }) => ({
          id, name, short, place, level: figures.level, avoidableMonthlyPEN: figures.avoidableMonthlyPEN,
          monthlyBillPEN: figures.monthlyBillPEN, mainIssue: figures.issues[0]?.title ?? null,
          illustrative: figures.illustrative, origen: figures.illustrative ? 'cifra de demostración' : 'datos conectados',
        })),
      }
    },
    () => 'Mapa de tiendas'),
  open_site: tool(z.strictObject({ site: z.string().trim().min(1).max(180) }),
    'Abre una tienda nombrada por la persona y devuelve sus recomendaciones. Para una tienda ilustrativa se muestra la maqueta piloto. Abrir una tienda NO confirma ninguna comparación entre tiendas.',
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
    },
    (_data, { site }) => findSite(site)?.connected ? 'Mapa de tiendas y recomendaciones de ahorro' : 'Mapa de tiendas'),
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
    }),
    () => 'Diagrama eléctrico de la tienda'),
  inspect_circuit: tool(z.strictObject({
    mode: z.enum(['children', 'supply', 'outage', 'meters']).describe(
      'children = qué equipos cuelgan de un tablero o equipo; supply = de dónde recibe energía; outage = qué pasa si ese equipo falla; meters = puntos de medición de la tienda.'),
    equipment: z.string().trim().min(1).max(80).optional().describe(
      'Equipo o tablero con las palabras de la persona («tablero de aire», «TR-2», «chiller 1», «generador») o su ID. Omítelo en meters.'),
    show: z.boolean().optional().describe('true (por defecto): abre el diagrama unifilar y resalta lo consultado. false: solo consulta.'),
  }),
    'Consulta el diagrama unifilar con datos exactos y sin doble conteo: qué hay conectado en un tablero (children), de dónde recibe energía un equipo (supply), qué se queda sin luz y qué conserva respaldo si algo falla (outage) y cuáles son los puntos de medición (meters). Acepta el nombre en lenguaje natural o el ID, y devuelve una frase lista para la gerencia.',
    (_data, input) => {
      const mode = value(input, 'mode')
      return mode === 'supply' ? 'Siguiendo de dónde recibe energía'
        : mode === 'outage' ? 'Revisando qué pasaría si falla'
        : mode === 'meters' ? 'Revisando los puntos de medición'
        : 'Revisando qué hay conectado'
    },
    async ({ data, ui }, { mode, equipment, show = true }) => {
      const result = inspectCircuit(data, mode, equipment)
      if (show && result.ok && result.nodos.length) {
        const name = result.equipo?.name ?? 'la tienda'
        const label = mode === 'supply' ? `De dónde recibe energía: ${name}`
          : mode === 'outage' ? `Si falla: ${name}`
          : mode === 'meters' ? 'Puntos de medición'
          : `Conectado a: ${name}`
        await ui({ type: 'set_view', view: 'unifilar' })
        await ui({ type: 'highlight', equipmentIds: result.nodos.slice(0, 23), label: label.slice(0, 100) })
      }
      return result
    },
    () => 'Diagrama eléctrico de la tienda'),
  get_summary: tool(noArgs,
    'Devuelve el gasto de la sede, el consumo por grupo, el horario estimado, la demanda, los ahorros en rango y la cobertura frente al recibo.',
    () => 'Revisando el gasto y el consumo de la tienda',
    ({ data }) => data.summary,
    () => 'Recibos de luz y medidores de la tienda'),
  get_equipment: tool(oneEquipment,
    'Consulta el consumo del periodo, porcentaje de la energía medida, costo variable estimado, perfil típico y equipos conectados al punto. Los tableros incluyen sus circuitos.',
    labelEquipment('Revisando el consumo de'),
    ({ data }, { equipmentId }) => equipmentStats(data, equipmentId),
    (data, args) => meterSource(data, args) ?? 'Catálogo de equipos'),
  get_profile: tool(z.strictObject({ equipmentId, dayType, month: monthKey.optional() }),
    'Lee los 24 valores horarios de potencia (kW) para un día típico laborable o de fin de semana. Omite el mes para usar todo el periodo. Devuelve null si no hay perfil.',
    labelEquipment('Consultando el perfil horario de'),
    ({ data }, { equipmentId, dayType, month }) => ({
      equipment: lookup(data, equipmentId).name, dayType, month: month ?? null,
      kw: profilesForMonth(data, month)[equipmentId]?.[dayType] ?? null,
    }),
    meterSource),
  compare_equipment: tool(z.strictObject({ equipmentIds: equipmentIds.min(2) }),
    'Compara dos o más equipos por consumo del periodo y costo variable estimado. Evita sumar tableros y sus hijos.',
    () => 'Comparando el consumo de los equipos',
    ({ data }, { equipmentIds }) => equipmentIds.map((id) => equipmentStats(data, id)),
    (data, { equipmentIds }) => equipmentIds.some((equipmentId) => meterSource(data, { equipmentId }))
      ? 'Medidores de los equipos comparados' : 'Catálogo de equipos'),
  get_bill: tool(z.strictObject({ month: monthKey.optional()
    .describe('Mes AAAA-MM. Omite el campo para ver todos los recibos.') }),
    'Consulta los recibos, sus cargos, demanda, exceso de energía reactiva y observaciones. Incluye sus monedas.',
    (_data, input) => value(input, 'month') ? 'Revisando el recibo del mes' : 'Revisando los recibos de luz',
    ({ data }, { month }) => {
      const bills = data.bills.filter((bill) => !month || bill.month === month)
      if (!bills.length) throw new Error('No hay recibos para ese periodo.')
      return bills.map(({ file: _file, ...bill }) => bill)
    },
    (_data, { month }) => receiptSource(month ? [month] : [])),
  get_month_facts: tool(z.strictObject({ month: monthKey.optional() }),
    'Lee lo que dice el recibo del mes indicado, o todos si omites el mes: total sin IGV (soles), energía facturada (MWh), precio de la energía (dólares por MWh), costo estimado por kWh evitado (soles), mayor pico de potencia (kW) y cuándo ocurrió, si está disponible, factor de carga y potencia contratada tal como figuran en el recibo, y cuántas veces el precio del primer mes. Incluye la comparación con el primer recibo cuando se indica otro mes.' + billBridgeGuide,
    (_data, input) => {
      const month = value(input, 'month')
      return isMonthKey(month) ? `Leyendo el recibo de ${monthLongLabel(month).toLowerCase()}` : 'Comparando los recibos por mes'
    },
    ({ data }, { month }) => {
      const { facts } = datasetMonths(data)
      const firstMonth = facts[0]?.month
      const firstPrice = data.bills.find((entry) => entry.month === firstMonth)?.energyPriceUSDperMWh
      return facts.filter((fact) => !month || fact.month === month).map((fact) => {
        const bill = data.bills.find((entry) => entry.month === fact.month)!
        // Lo que miden los tres tableros generales ese mes (consumo oficial, con las horas sin lectura estimadas) frente a lo facturado.
        const monthIndex = data.monthly.months.indexOf(fact.month)
        const measuredKwh = monthIndex < 0 ? null
          : ['tg-tr1', 'tg-tr2', 'tge'].reduce((sum, id) => sum + (data.monthly.points[id]?.kwh[monthIndex] ?? 0), 0)
        return {
          month: fact.month,
          monthName: monthLongLabel(fact.month),
          billPEN: fact.billPEN,
          energyMWh: fact.energyMWh,
          energiaMedidaPorLosTablerosMWh: measuredKwh ? Math.round(measuredKwh / 100) / 10 : null,
          coberturaMedidaDelMesPct: measuredKwh && fact.energyMWh ? Math.round(measuredKwh / 1000 / fact.energyMWh * 1000) / 10 : null,
          energyPriceUSDperMWh: bill.energyPriceUSDperMWh ?? null,
          // «N veces»: el precio de este mes dividido entre el del primer recibo (NO cuentes los saltos mes a mes).
          ...(bill.energyPriceUSDperMWh && firstPrice && fact.month !== firstMonth
            ? { vecesElPrecioDelPrimerMes: Math.round(bill.energyPriceUSDperMWh / firstPrice * 10) / 10 } : {}),
          // Datos impresos en el recibo: cítalos tal cual, no los recalcules.
          factorDeCargaDelRecibo: bill.loadFactor ?? null,
          potenciaContratadaKw: bill.contractedKwHP ?? null,
          marginalPENperKwh: fact.marginalPENperKwh,
          maxDemandKw: fact.maxDemandKw,
          maxDemandAt: (bill.maxDemandHpKw >= bill.maxDemandHfpKw ? bill.maxDemandHpAt : bill.maxDemandHfpAt) ?? null,
          ...(month && firstMonth && month !== firstMonth ? billBridgeFields(data, firstMonth, month) : {}),
        }
      })
    },
    (data, { month }) => {
      if (!month) return receiptSource([])
      const firstMonth = datasetMonths(data).facts[0]?.month
      if (!data.bills.some((bill) => bill.month === month)) return undefined
      const comparison = firstMonth && firstMonth !== month && billBridgeFields(data, firstMonth, month).puenteRecibo
      return receiptSource(comparison ? [comparison.fromMonth, comparison.toMonth] : [month])
    }),
  compare_months: tool(z.strictObject({ monthA: monthKey, monthB: monthKey }),
    'Compara dos meses con datos medidos por equipo: energía (kWh) y kWh por día de cada tablero general (aire, iluminación, emergencia) y de sus equipos, ordenados por cuánto cambió su consumo. Incluye lo que dice el recibo de cada mes (MWh facturados, total en soles y precio de la energía).' + billBridgeGuide,
    (_data, input) => {
      const a = value(input, 'monthA'), b = value(input, 'monthB')
      return isMonthKey(a) && isMonthKey(b) ? `Comparando ${monthLongLabel(a).toLowerCase()} con ${monthLongLabel(b).toLowerCase()}` : 'Comparando dos meses'
    },
    ({ data }, { monthA, monthB }) => {
      const ia = data.monthly.months.indexOf(monthA), ib = data.monthly.months.indexOf(monthB)
      const days = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()
      const bill = (m: string) => {
        const f = datasetMonths(data).facts.find((x) => x.month === m)
        return f ? { month: m, billedMWh: f.energyMWh, billPEN: f.billPEN, energyPriceUSDperMWh: data.bills.find((x) => x.month === m)?.energyPriceUSDperMWh ?? null } : null
      }
      const recibos = { A: bill(monthA), B: bill(monthB) }
      const bridge = billBridgeFields(data, monthA, monthB)
      if (ia < 0 || ib < 0) {
        if (!recibos.A || !recibos.B) throw new Error(`Solo hay mediciones de ${data.monthly.months.join(', ')}.`)
        // Los recibos aún permiten explicar el cambio si algún mes carece de mediciones por equipo.
        return {
          monthA, monthB, daysA: days(monthA), daysB: days(monthB), recibos, ...bridge,
          totalMedidoKwh: null, tablerosGenerales: [], equiposQueMasCambiaron: [],
          nota: 'Faltan mediciones por equipo para alguno de los meses comparados.',
        }
      }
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
      const measuredA = heads.reduce((s, h) => s + h.kwhA, 0), measuredB = heads.reduce((s, h) => s + h.kwhB, 0)
      return {
        monthA, monthB, daysA: days(monthA), daysB: days(monthB),
        totalMedidoKwh: { A: r(measuredA), B: r(measuredB), delta: r(measuredB - measuredA), deltaPct: r((measuredB - measuredA) / measuredA * 100, 1) },
        tablerosGenerales: heads,
        equiposQueMasCambiaron: children,
        recibos,
        ...bridge,
        nota: 'Los tableros generales ya incluyen a sus equipos: no los sumes con ellos. Lo medido cubre ~82 % de lo facturado.',
      }
    },
    (data, { monthA, monthB }) => {
      const months = [monthA, monthB].filter((month) => data.bills.some((bill) => bill.month === month))
      if (months.length === 2 && [monthA, monthB].some((month) => !data.monthly.months.includes(month))) return receiptSource(months)
      return months.length ? `${receiptSource(months)} y medidores de la tienda` : 'Medidores de la tienda'
    }),
  forecast_month: tool(z.strictObject({ month: monthKey.describe('Mes a proyectar (AAAA-MM). Si ya hay recibo de ese mes, se usa solo la historia anterior y se compara con lo real.') }),
    'Proyecta la energía facturada (MWh) de un mes con un método fijo y reproducible: ritmo diario del último mes por los días del mes a proyectar (valor central); la tendencia lineal y el promedio de 3 meses van como referencia y definen el rango. Devuelve también el valor real con el error si ya existe y la prueba del método sobre los meses anteriores. Úsala para cualquier pregunta de proyección o pronóstico.',
    (_data, input) => {
      const m = value(input, 'month')
      return isMonthKey(m) ? `Proyectando el consumo de ${monthLongLabel(m).toLowerCase()}` : 'Proyectando el consumo'
    },
    ({ data }, { month }) => {
      const f = forecastMonth(data, month)
      const last = f.lastMonth.energyMWh
      const facts = datasetMonths(data).facts
      const price = facts.at(-1)?.marginalPENperKwh ?? null
      return {
        month, unidad: 'MWh facturados en el recibo',
        mesesUsados: f.history.map((h) => ({ month: h.month, MWh: h.energyMWh })),
        metodo: `Ritmo diario del último mes (${f.perDay} MWh por día en ${monthLongLabel(f.lastMonth.month).toLowerCase()}) por los ${f.days} días del mes proyectado. La tendencia lineal y el promedio de 3 meses van como referencia y definen el rango.`,
        tendenciaMWhPorMes: f.slope,
        proyeccionRitmoDiarioMWh: f.daily, proyeccionTendenciaMWh: f.trend, proyeccionPromedio3MWh: f.last3,
        proyeccionCentralMWh: f.central, rangoMWh: f.range,
        realMWh: f.actual, errorPct: f.errorPct,
        pruebaEnMesesAnteriores: f.prueba,
        errorMedioAbsolutoPct: f.errorMedioAbsolutoPct,
        ultimoMesReal: { month: f.lastMonth.month, MWh: last },
        lectura: f.central > last && f.slope < 0
          ? `La tendencia baja (${f.slope} MWh/mes), pero el valor central sale del ritmo diario de ${f.lastMonth.month} y ${month} tiene ${f.days} días frente a ${f.lastDays}; por eso queda algo por encima del último mes (${last} MWh). Explícalo así para que no parezca contradictorio.`
          : null,
        precio: price ? { PENporKwh: price, queEs: `Precio marginal de la energía en el último recibo (${facts.at(-1)!.month}), sin IGV. Es el MISMO precio que usan los gráficos en soles; no uses otro.` } : null,
      }
    },
    () => 'Recibos de luz del periodo histórico'),
  show_chart: tool(z.strictObject({
    finding: findingId.optional().describe('ID de un hallazgo: muestra su evidencia (hoy frente a lo propuesto, o el dato del recibo que lo resume).'),
    preset: z.enum(['hallazgos', 'proyeccion']).optional().describe('«hallazgos» = ahorro estimado de todos los hallazgos juntos (resumen). «proyeccion» = recibos reales por mes + validación del último mes + proyección del mes siguiente.'),
    spec: biSpecSchema.optional().describe('Gráfico de mediciones: equipos, métrica, agrupación, fechas y horario. Úsalo para comparaciones, tendencias y rankings de consumo.'),
  }),
    'Muestra un gráfico dentro de tu respuesta del chat; la persona puede añadirlo a «Mi tablero». Pasa UNO de: finding (evidencia de un hallazgo), preset «hallazgos» o «proyeccion», o spec (mediciones). Devuelve ref, totales y una nota. Escribe <grafico id="REF"/> en una línea propia donde quieras que aparezca.',
    (_data, input) => value(input, 'preset') === 'proyeccion' ? 'Armando el gráfico de la proyección' : value(input, 'preset') ? 'Armando el gráfico de hallazgos' : 'Armando el gráfico',
    async ({ data, ui }, { finding: id, preset, spec }) => {
      if ([id, preset, spec].filter(Boolean).length !== 1) throw new Error('Indica solo uno: finding, preset o spec.')
      const chart = id ? buildFindingEvidenceChart(data, id) : preset === 'proyeccion' ? buildForecastChart(data) : preset ? buildFindingsChart(data) : buildChart(data, spec as BiChartSpec)
      // ref estable y corto para ubicar el gráfico en el texto con <grafico id="REF"/>
      const ref = id ?? preset ?? `g${[...JSON.stringify(spec)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36).slice(0, 5)}`
      await ui({ type: 'chart', chart, ref })
      return { ref, colocar: `<grafico id="${ref}"/>`, titulo: chart.spec.title, unidad: chart.unit, totales: chart.totals.slice(0, 8), valores: chart.labels.length <= 31 ? Object.fromEntries(chart.series.slice(0, 6).map((se) => [se.label, Object.fromEntries(chart.labels.map((l, i) => [l, se.values[i]]))])) : 'muchos puntos: usa los totales', nota: chart.note }
    },
    (_data, { finding, preset }) => {
      if (finding === 'reactive-charge' || finding === 'energy-price-spike') return 'Recibos de luz'
      if (finding === 'coverage-gap') return 'Recibos de luz y medidores de la tienda'
      return preset || finding ? 'Análisis de las oportunidades de ahorro' : 'Medidores de los equipos del gráfico'
    }),
  list_findings: tool(z.strictObject({ limit: z.number().int().min(1).max(20).optional() }),
    'Enumera los hallazgos por prioridad con su rango de ahorro, esfuerzo y nivel de confianza.',
    () => 'Ordenando las oportunidades de ahorro',
    ({ data }, { limit }) => [...data.findings].sort((a, b) => a.rank - b.rank).slice(0, limit)
      .map(({ id, rank, title, category, equipmentIds, savings, effort, confidence }) =>
        ({ id, rank, title, category, equipmentIds, savings, effort, confidence })),
    () => 'Análisis de las oportunidades de ahorro'),
  get_finding: tool(z.strictObject({ findingId }),
    'Lee el detalle de un hallazgo: explicación, evidencias, acciones, supuestos y cálculo.',
    () => 'Revisando el detalle del hallazgo',
    ({ data }, { findingId }) => finding(data, findingId),
    () => 'Análisis de las oportunidades de ahorro'),
  simulate_saving: tool(simRequestSchema,
    'Calcula el ahorro anual sin IGV de un escenario. Usa hours con chiller_late_start, chiller_early_stop y lights_off_hours; percent de 0 a 100 con night_baseload_cut; kw con peak_shave; {} con power_factor_fix. El resultado es una estimación condicional, no un ahorro garantizado.',
    (_data, input) => {
      const result = simRequestSchema.safeParse(input)
      return result.success ? `Simulando qué pasa al ${actionLabels[result.data.action]}` : 'Revisando el escenario de ahorro'
    },
    ({ data }, request) => simulate(data, request),
    (_data, { action }) => action === 'power_factor_fix' ? 'Simulador de ahorro y recibos de luz' : 'Simulador de ahorro'),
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
      const equipment = lookup(data, equipmentId)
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
      // Si la ventana es un mes calendario completo, el total «oficial» del mes (el del tablero, el HUD y el chat) estima las horas
      // sin sensor; la suma de solo las horas con lectura queda ~5 % más baja. Para que el modelo no cite la cifra equivocada,
      // en un mes completo `kwh` YA ES el total oficial y lo observado va aparte y rotulado.
      const month = startDate.slice(0, 7)
      const monthEnd = `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`
      const fullMonth = startDate === `${month}-01` && endDate === monthEnd && fromHour === 0 && toHour === 24
      const monthIndex = data.monthly.months.indexOf(month)
      const monthlyKwh = fullMonth && monthIndex >= 0 ? data.monthly.points[equipmentId]?.kwh[monthIndex] : undefined
      // Cada cifra viaja con el equipo y el periodo al que pertenece: así no se intercambian dos equipos al responder.
      const who = { equipmentId, equipo: equipment.name, desde: startDate, hasta: endDate }
      return monthlyKwh != null ? {
        ...who, kwh: Math.round(monthlyKwh), kwhSoloHorasConLectura: availableHours ? kwh : null, avgKw: availableHours ? kwh / availableHours : null,
        peakKw, availableHours, hoursInDataset, requestedHours,
        nota: 'kwh es el consumo oficial del mes completo (estima las horas sin lectura; es el que ve la gerencia en todo el producto). kwhSoloHorasConLectura suma solo las horas medidas: no lo cites como consumo del mes.',
      } : {
        ...who, kwh: availableHours ? kwh : null, avgKw: availableHours ? kwh / availableHours : null, peakKw, availableHours, hoursInDataset, requestedHours,
        ...(availableHours < hoursInDataset ? { nota: 'kwh suma solo las horas con lectura; faltan lecturas en parte de la ventana: dilo.' } : {}),
      }
    },
    meterSource),
  find_readings: tool(z.strictObject({
    equipmentId,
    startDate: z.iso.date().describe('Primera fecha AAAA-MM-DD, incluida, en Lima.'),
    endDate: z.iso.date().describe('Última fecha AAAA-MM-DD, incluida, en Lima.'),
    fromHour: hour.optional().describe('Hora inicial diaria, incluida (0 al omitirla). «A las 3 de la madrugada» = fromHour 3 y toHour 4.'),
    toHour: hour.optional().describe('Hora final diaria, excluida (24 al omitirla).'),
    aboveKw: z.number().min(0).optional().describe('Solo horas con potencia MAYOR que este umbral en kW. «Pasó de 25 kW» o «superó 25 kW» = aboveKw 25.'),
    belowKw: z.number().min(0).optional().describe('Solo horas con potencia MENOR que este umbral en kW.'),
    limit: z.number().int().min(1).max(50).optional().describe('Máximo de horas a listar (30 por defecto, en orden cronológico).'),
  }),
    'Lista las horas concretas (fecha, hora de Lima y kW) en que un equipo superó o no llegó a un umbral de potencia, dentro de un rango de fechas y una franja diaria. Úsala para «¿qué días…?», «¿cuándo pasó de X kW?», «¿cuántas veces…?». Devuelve cuántas horas cumplen, las fechas distintas, el listado y cuántas lecturas faltan.',
    labelEquipment('Buscando cuándo ocurrió en'),
    ({ data }, { equipmentId, startDate, endDate, fromHour = 0, toHour = 24, aboveKw, belowKw, limit = 30 }) => {
      const equipment = lookup(data, equipmentId)
      if (startDate > endDate || fromHour >= toHour) throw new Error('El inicio debe ir antes del fin.')
      if (aboveKw === undefined && belowKw === undefined) throw new Error('Indica un umbral de potencia (aboveKw o belowKw); para totales usa query_period.')
      const series = data.hourly.kw[equipmentId]
      const start = limaStart(data.hourly)
      const lower = Date.parse(startDate)
      const upper = Date.parse(endDate) + 24 * HOUR_MS
      const r1 = (v: number) => Math.round(v * 10) / 10
      const matches: { fecha: string; hora: string; kw: number }[] = []
      let withReading = 0, withoutReading = 0
      for (let index = 0; index < data.hourly.hours; index++) {
        const time = start + index * HOUR_MS
        if (time < lower || time >= upper) continue
        const date = new Date(time)
        const hour = date.getUTCHours()
        if (hour < fromHour || hour >= toHour) continue
        const kw = series?.[index]
        if (kw == null) { withoutReading++; continue }
        withReading++
        if ((aboveKw === undefined || kw > aboveKw) && (belowKw === undefined || kw < belowKw)) {
          matches.push({ fecha: date.toISOString().slice(0, 10), hora: `${String(hour).padStart(2, '0')}:00`, kw: r1(kw) })
        }
      }
      return {
        equipo: equipment.name,
        criterio: { desde: startDate, hasta: endDate, franjaHoras: [fromHour, toHour], ...(aboveKw !== undefined ? { mayorQueKw: aboveKw } : {}), ...(belowKw !== undefined ? { menorQueKw: belowKw } : {}) },
        horasQueCumplen: matches.length,
        horasConLectura: withReading,
        horasSinLectura: withoutReading,
        fechasDistintas: [...new Set(matches.map((m) => m.fecha))],
        listado: matches.slice(0, limit),
        ...(matches.length > limit ? { sinListar: matches.length - limit } : {}),
      }
    },
    meterSource),
  focus_equipment: tool(oneEquipment,
    'Mueve la cámara y selecciona el equipo indicado.',
    labelEquipment('Acercando la cámara a'),
    async ({ data, ui }, { equipmentId }) => {
      lookup(data, equipmentId)
      await ui({ type: 'focus', equipmentId })
    }),
  highlight_equipment: tool(z.strictObject({
    equipmentIds: highlightIds, label: z.string().max(100).optional().describe('Etiqueta breve de lo resaltado en la maqueta.'),
  }),
    'Resalta en la maqueta (y en el unifilar) varios equipos por ID, hasta 23: p. ej. un tablero con todos sus circuitos o la ruta desde la red.',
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
const textOnly = new Set<string>([])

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
    const source = def?.source?.(data, input)
    await emit({ type: 'tool_start', id, name, label: def?.label(data, input) ?? 'Revisando la consulta', ...(source ? { source } : {}) })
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
