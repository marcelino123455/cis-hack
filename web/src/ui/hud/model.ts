import { useEffect, useMemo, useRef } from 'react'
import type { Equipment, EquipmentGroup, EquipmentKind, Finding, FindingCategory, Monthly, Profiles, SimActionId, Summary, Zone } from '@shared/types'
import type { MonthFacts } from '@shared/months'
import { useUI, type DayType } from '../../store'
import { useDataset } from '../../data/useDataset'

/* ───────── Medidas de layout (px) ───────── */
export const EDGE = 16
export const LEFT_W = 396
export const RIGHT_W = 380
export const CHAT_W = 420          // el cajón de chat mide min(420px, 100vw-32px)
export const TOP_H = 48
export const PANEL_TOP = EDGE + TOP_H + 12

/** Definición de hora punta que mostramos a la gerencia (la valida el pipeline contra los recibos). */
export const PEAK_HOURS_TEXT = '18 a 23 h, cuando la energía es más cara'

/* ───────── Etiquetas en lenguaje claro ───────── */
export const GROUP_LABEL: Record<EquipmentGroup, string> = {
  hvac: 'Aire acondicionado',
  lighting: 'Iluminación',
  emergency: 'Servicios esenciales',
  supply: 'Suministro eléctrico',
}
export const GROUP_SHORT: Record<EquipmentGroup, string> = {
  hvac: 'Aire acondicionado',
  lighting: 'Iluminación',
  emergency: 'Emergencia',
  supply: 'Suministro',
}
export const KIND_LABEL: Record<EquipmentKind, string> = {
  grid: 'Red eléctrica',
  switchgear: 'Celda de media tensión',
  transformer: 'Transformador',
  generator: 'Generador',
  board: 'Tablero eléctrico',
  transfer: 'Transferencia',
  lighting: 'Iluminación',
  chiller: 'Enfriador de agua',
  pump: 'Bombas',
  ahu: 'Unidad de aire',
  ventilation: 'Ventilación',
}
export const ZONE_LABEL: Record<Zone, string> = {
  yard: 'Patio',
  'tech-room': 'Sala técnica',
  roof: 'Azotea',
  'floor-1': 'Piso 1',
  'floor-2': 'Piso 2',
  'floor-3': 'Piso 3',
  'floor-4': 'Piso 4',
}
export const CATEGORY_LABEL: Record<FindingCategory, string> = {
  horarios: 'Horarios de uso',
  demanda: 'Pico de consumo',
  equipos: 'Equipos',
  tarifa: 'Recibo',
  iluminacion: 'Luces',
  datos: 'Medición',
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic']
export const monthShort = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']
export const monthLong = (ym: string) => { const n = MONTHS_LONG[Number(ym.slice(5, 7)) - 1] ?? ym; return n[0].toUpperCase() + n.slice(1) }
export function periodLabel(startISO: string, endISO: string) {
  const [ys, ms] = startISO.split('-').map(Number)
  const [ye, me] = endISO.split('-').map(Number)
  return ys === ye ? `${MONTHS[ms - 1]} – ${MONTHS[me - 1]} ${ye}` : `${MONTHS[ms - 1]} ${ys} – ${MONTHS[me - 1]} ${ye}`
}

/* ───────── Formatos adicionales ───────── */
const dec = (n: number, d: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n).replace(/,/g, '').replace('.', ',')
export const fmtPct = (n: number, d = 1) => `${dec(n, d)} %`
export const fmtHours = (h: number) => {
  const whole = Math.floor(h)
  const half = h - whole >= 0.25
  const hours = `${whole} ${whole === 1 ? 'hora' : 'horas'}`
  if (!half) return hours
  return whole === 0 ? '30 minutos' : `${hours} y media`
}
export const hh = (h: number) => `${String(Math.floor(h) % 24).padStart(2, '0')}:00`

/* ───────── Interpolación ───────── */
/** Valor de un perfil de 24 puntos a una hora decimal (circular), igual que la escena 3D. */
export function lerp24(arr: number[], hour: number): number {
  const h = ((hour % 24) + 24) % 24
  const i = Math.floor(h)
  const f = h - i
  const a = arr[i % 24] ?? 0
  const b = arr[(i + 1) % 24] ?? 0
  return a + (b - a) * f
}

/* ───────── Modelo derivado del dataset ───────── */
export type MainGroup = 'hvac' | 'lighting' | 'emergency'
export const MAIN_GROUPS: MainGroup[] = ['hvac', 'lighting', 'emergency']

export interface Model {
  byId: Record<string, Equipment>
  profiles: Profiles
  monthly?: Monthly
  summary: Summary
  childrenOf: Record<string, string[]>
  /** Mes activo ('2026-07') o null (todo el periodo). */
  month: string | null
  /** Precio marginal por kWh del mes activo (o del periodo si month = null), sin IGV. */
  marginalPricePEN: number
  /** Perfil de 24 h del equipo; si no tiene medidor propio, la suma de lo que alimenta. null si no hay datos. */
  series: (id: string, day: DayType) => number[] | null
  kwAt: (id: string, day: DayType, hour: number) => number | null
  /** Valor máximo del perfil (ambos tipos de día), para saber qué tan cargado está. */
  peakOf: (id: string) => number
  /** kWh del mes elegido (o del periodo si month = null); si no tiene medidor, suma de sus hijos. null si no hay dato. */
  energyKwh: (id: string) => number | null
  costPEN: (id: string) => number | null
  pctOfTotal: (id: string) => number | null
  monthlyKwh: (id: string) => number[] | null
  isDerived: (id: string) => boolean
  /** Carga total por grupo (suma de las cabeceras de cada grupo), 24 valores. */
  groupSeries: (day: DayType) => Record<MainGroup, number[]>
}

export function buildModel(d: {
  byId: Record<string, Equipment>
  profiles: Profiles
  monthly?: Monthly
  summary: Summary
  month?: string | null
  monthFacts?: MonthFacts[]
}): Model {
  const { byId, profiles, monthly, summary, month = null, monthFacts = [] } = d
  const monthIdx = month && monthly ? monthly.months.indexOf(month) : -1
  const activeFacts = month ? monthFacts.find((f) => f.month === month) : undefined
  const marginalPricePEN = activeFacts?.marginalPENperKwh ?? summary.money.marginalPricePerKwhPEN

  const childrenOf: Record<string, string[]> = {}
  for (const e of Object.values(byId)) if (e.parentId) (childrenOf[e.parentId] ??= []).push(e.id)

  // Cabeceras de cada grupo: equipos medidos cuyo padre no es del mismo grupo medido (evita sumar dos veces).
  // Las llaves de transferencia (red normal / emergencia) no son cabecera: la sede mide TG-TR1 + TG-TR2 + TGE, igual
  // que el pipeline y el servidor (MAIN_FEEDS). Si no, el total del mes no cuadra con el resumen ni con el chat.
  const headers: Record<MainGroup, string[]> = { hvac: [], lighting: [], emergency: [] }
  for (const e of Object.values(byId)) {
    if (!e.measured || e.kind === 'transfer' || !(MAIN_GROUPS as string[]).includes(e.group)) continue
    const parent = e.parentId ? byId[e.parentId] : undefined
    if (parent && parent.measured && parent.kind !== 'transfer' && parent.group === e.group) continue
    headers[e.group as MainGroup].push(e.id)
  }

  const cache = new Map<string, number[] | null>()
  const series = (id: string, day: DayType): number[] | null => {
    const key = `${id}:${day}`
    const hit = cache.get(key)
    if (hit !== undefined) return hit
    let out: number[] | null = null
    const p = profiles[id]
    if (p) out = p[day]
    else {
      const kids = (childrenOf[id] ?? []).map((k) => series(k, day)).filter((s): s is number[] => !!s)
      if (kids.length) out = Array.from({ length: 24 }, (_, h) => kids.reduce((a, s) => a + s[h], 0))
    }
    cache.set(key, out)
    return out
  }
  const peakCache = new Map<string, number>()
  const peakOf = (id: string) => {
    const hit = peakCache.get(id)
    if (hit !== undefined) return hit
    const v = Math.max(0, ...(series(id, 'weekday') ?? [0]), ...(series(id, 'weekend') ?? [0]))
    peakCache.set(id, v)
    return v
  }
  const monthlyKwh = (id: string): number[] | null => {
    const pt = monthly?.points[id]
    if (pt) return pt.kwh
    const kids = (childrenOf[id] ?? []).map((k) => monthlyKwh(k)).filter((s): s is number[] => !!s)
    if (!kids.length) return null
    return kids[0].map((_, i) => kids.reduce((a, s) => a + (s[i] ?? 0), 0))
  }
  const monthTotalMeasuredKwh = monthIdx >= 0
    ? MAIN_GROUPS.reduce((sum, g) => sum + headers[g].reduce((a, hid) => a + (monthly?.points[hid]?.kwh[monthIdx] ?? 0), 0), 0)
    : summary.energy.totalMeasuredKwh
  const energyKwh = (id: string) => {
    const m = monthlyKwh(id)
    if (!m) return null
    return monthIdx >= 0 ? (m[monthIdx] ?? null) : m.reduce((a, b) => a + b, 0)
  }
  // Costo variable estimado = kWh × precio marginal (el del mes elegido o el del periodo). Es la MISMA base que usa el chat
  // (`get_equipment.estimatedVariableCostPEN`); el valor «todo incluido» del resumen (topEquipment.costPEN) prorratea el recibo
  // completo y daba otra cifra para el mismo equipo según se eligiera o no un mes.
  const costPEN = (id: string) => {
    const e = energyKwh(id)
    return e === null ? null : e * marginalPricePEN
  }
  const pctOfTotal = (id: string) => {
    if (monthIdx < 0) {
      const top = summary.topEquipment.find((t) => t.id === id)
      if (top) return top.pct
    }
    const e = energyKwh(id)
    return e === null || !monthTotalMeasuredKwh ? null : (e / monthTotalMeasuredKwh) * 100
  }
  const isDerived = (id: string) => !profiles[id] && series(id, 'weekday') !== null

  const groupCache = new Map<DayType, Record<MainGroup, number[]>>()
  const groupSeries = (day: DayType) => {
    const hit = groupCache.get(day)
    if (hit) return hit
    const out = {} as Record<MainGroup, number[]>
    for (const g of MAIN_GROUPS) {
      out[g] = Array.from({ length: 24 }, (_, h) => headers[g].reduce((a, id) => a + (series(id, day)?.[h] ?? 0), 0))
    }
    groupCache.set(day, out)
    return out
  }

  return {
    byId, profiles, monthly, summary, childrenOf, month, marginalPricePEN,
    series,
    kwAt: (id, day, hour) => {
      const s = series(id, day)
      return s ? lerp24(s, hour) : null
    },
    peakOf, energyKwh, costPEN, pctOfTotal, monthlyKwh, isDerived, groupSeries,
  }
}

/** Un solo modelo por dataset y mes activo (lo comparten el panel izquierdo, el de equipo y el dock). */
let shared: {
  byId: unknown
  profiles: unknown
  monthly: unknown
  summary: unknown
  month: string | null
  monthFacts: unknown
  model: Model
} | null = null

/** Modelo memoizado a partir del dataset cargado y el mes elegido (null mientras no esté listo). */
export function useModel(): Model | null {
  const status = useDataset((s) => s.status)
  const byId = useDataset((s) => s.byId)
  const profiles = useDataset((s) => s.profiles)
  const monthly = useDataset((s) => s.monthly)
  const summary = useDataset((s) => s.summary)
  const monthFacts = useDataset((s) => s.monthFacts)
  const month = useUI((s) => s.month)
  return useMemo(() => {
    if (status !== 'ready' || !profiles || !summary) return null
    if (
      shared &&
      shared.byId === byId &&
      shared.profiles === profiles &&
      shared.monthly === monthly &&
      shared.summary === summary &&
      shared.month === month &&
      shared.monthFacts === monthFacts
    ) return shared.model
    const model = buildModel({ byId, profiles, monthly, summary, month, monthFacts })
    shared = { byId, profiles, monthly, summary, month, monthFacts, model }
    return model
  }, [status, byId, profiles, monthly, summary, month, monthFacts])
}

/**
 * Registra si el último cambio de mes vino del teclado (←/→): las acciones de teclado no se animan.
 * Un destello sutil (opacity/transform ≤ 200 ms, WAAPI en compositor) corre solo en cambios por clic.
 */
let monthChangeViaKeyboard = false
export function markMonthChangeViaKeyboard(viaKeyboard: boolean) {
  monthChangeViaKeyboard = viaKeyboard
}

export function useMonthFlashRef<T extends HTMLElement>(month: string | null) {
  const ref = useRef<T | null>(null)
  const prev = useRef(month)
  useEffect(() => {
    if (prev.current === month) return
    prev.current = month
    if (monthChangeViaKeyboard) return
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    ref.current?.animate(
      [
        { opacity: 0.58, transform: 'translateY(2px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
    )
  }, [month])
  return ref
}

/** Estado de operación a partir de kW vs. el máximo del equipo. */
export type OpState = 'on' | 'standby' | 'off'
export function opState(kw: number, peak: number): OpState {
  if (peak <= 0.05) return 'off'
  const r = kw / peak
  if (r < 0.05) return 'off'
  if (r < 0.28) return 'standby'
  return 'on'
}
export const OP_LABEL: Record<OpState, string> = { on: 'Encendido', standby: 'En espera', off: 'Apagado' }

/* ───────── Hallazgo → simulador ───────── */
export interface SimSpec {
  action: SimActionId
  title: string
  /** Nombre del parámetro que pide la API (si lo hay). */
  param?: 'hours' | 'percent' | 'kw'
  min: number
  max: number
  step: number
  initial: number
  prompt: string
  valueLabel: (v: number) => string
}

const has = (f: Finding, re: RegExp) => re.test(`${f.id} ${f.title}`.toLowerCase())
const hasKind = (f: Finding, byId: Record<string, Equipment>, kind: EquipmentKind) => f.equipmentIds.some((id) => byId[id]?.kind === kind)

/** Elige, de forma razonable, qué escenario "¿y si…?" corresponde a cada hallazgo. */
export function simSpecFor(f: Finding, byId: Record<string, Equipment>): SimSpec | null {
  if (f.category === 'datos') return null
  const chillers = hasKind(f, byId, 'chiller') || has(f, /chiller|enfriador|aire acondicionado|hvac/)
  if (has(f, /reactiv|factor de potencia|power.?factor/)) {
    return {
      action: 'power_factor_fix', title: '¿Y si eliminas el recargo por mal aprovechamiento de la luz?',
      min: 0, max: 0, step: 1, initial: 0, prompt: '', valueLabel: () => '',
    }
  }
  if (f.category === 'tarifa') return null
  if (has(f, /punta|pico|peak|demanda/) || f.category === 'demanda') {
    const init = f.savings.peakKwReduction && f.savings.peakKwReduction > 0 ? Math.round(f.savings.peakKwReduction / 5) * 5 : 30
    return {
      action: 'peak_shave', title: '¿Y si bajas el pico que te cobran?', param: 'kw',
      min: 0, max: Math.max(100, init * 2), step: 5, initial: Math.min(init, Math.max(100, init * 2)),
      prompt: 'Cuánto bajar el pico', valueLabel: (v) => `${Math.round(v)} kilovatios`,
    }
  }
  if (chillers && has(f, /cierre|apag|stop|termin|fin del d/)) {
    return {
      action: 'chiller_early_stop', title: '¿Y si apagas el aire acondicionado antes de cerrar?', param: 'hours',
      min: 0, max: 3, step: 0.5, initial: 1,
      prompt: 'Cuánto antes apagar los enfriadores', valueLabel: fmtHours,
    }
  }
  if (chillers && has(f, /arranq|antes de abrir|early|start|encend|prend|inici|madrug|anticip/)) {
    return {
      action: 'chiller_late_start', title: '¿Y si prendes los enfriadores más tarde?', param: 'hours',
      min: 0, max: 3, step: 0.5, initial: 1,
      prompt: 'Cuánto retrasar el encendido', valueLabel: fmtHours,
    }
  }
  if (f.category === 'iluminacion' || has(f, /luces|ilumin|alumbrado/)) {
    if (has(f, /noche|nocturn|madrug|encendid|fuera de horario|base/)) {
      return {
        action: 'night_baseload_cut', title: '¿Y si la tienda usa menos electricidad de noche?', param: 'percent',
        min: 0, max: 100, step: 5, initial: 50,
        prompt: 'Cuánto bajar el consumo de noche', valueLabel: (v) => fmtPct(v, 0),
      }
    }
    return {
      action: 'lights_off_hours', title: '¿Y si apagas las luces antes?', param: 'hours',
      min: 0, max: 3, step: 0.5, initial: 1,
      prompt: 'Cuánto antes apagar las luces', valueLabel: fmtHours,
    }
  }
  if (chillers) {
    return {
      action: 'chiller_late_start', title: '¿Y si prendes los enfriadores más tarde?', param: 'hours',
      min: 0, max: 3, step: 0.5, initial: 1,
      prompt: 'Cuánto retrasar el encendido', valueLabel: fmtHours,
    }
  }
  if (f.category === 'horarios' || has(f, /noche|nocturn|fuera de horario/)) {
    return {
      action: 'night_baseload_cut', title: '¿Y si usas menos luz con la tienda cerrada?', param: 'percent',
      min: 0, max: 100, step: 5, initial: 30,
      prompt: 'Cuánto bajar el consumo con la tienda cerrada', valueLabel: (v) => fmtPct(v, 0),
    }
  }
  return null
}

/** Campos opcionales que el pipeline ya agrega al resumen (aún no están en shared/types.ts). */
export interface SummaryExtras {
  money?: { igvIncluded?: boolean; avgMonthlyBillWithIgvPEN?: number; recentMonthlyBillPEN?: number }
  savings?: { excludesNegotiation?: boolean; negotiationUpsidePEN?: number }
}
export const extras = (s: Summary) => s as unknown as SummaryExtras

/** Meses con un recibo claramente por encima de lo normal (> 1,35 × el promedio de la mitad más baja). */
export function spikeMonths(totals: number[]): number[] {
  if (totals.length < 4) return []
  const sorted = [...totals].sort((a, b) => a - b)
  const low = sorted.slice(0, Math.ceil(sorted.length / 2))
  const base = low.reduce((a, b) => a + b, 0) / low.length
  return totals.map((t, i) => (t > base * 1.35 ? i : -1)).filter((i) => i >= 0)
}

/** Primera cláusula de una nota larga ("…: por eso el total…" → lo anterior a los dos puntos). */
export const firstClause = (note: string) => {
  const cut = note.search(/:\s/)
  return (cut > 20 ? note.slice(0, cut) : note).trim()
}

/** Qué tipo de ahorro tiene un hallazgo. */
export type SavingKind = 'direct' | 'upside' | 'none'
export const savingKind = (f: Finding): SavingKind =>
  f.savings.annualPEN.base > 0 ? 'direct' : f.savings.annualPEN.high > 0 ? 'upside' : 'none'

/** Hallazgos ordenados por ahorro anual base (el de mayor impacto primero). */
export function sortFindings(list: Finding[]): Finding[] {
  return [...list].sort((a, b) => b.savings.annualPEN.base - a.savings.annualPEN.base || a.rank - b.rank)
}

/** Texto de apoyo para la confianza (qué tan seguros estamos). */
export const CONFIDENCE_LABEL: Record<Finding['confidence'], string> = { alta: 'Alta', media: 'Media', baja: 'Baja' }
export const EFFORT_LABEL: Record<Finding['effort'], string> = { bajo: 'Fácil', medio: 'Moderado', alto: 'Difícil' }

export const CONFIDENCE_COPY: Record<Finding['confidence'], string> = {
  alta: 'Se basa en mediciones directas que se pueden comprobar.',
  media: 'Los datos lo sugieren. Conviene confirmarlo en la tienda.',
  baja: 'Hace falta comprobarlo en la tienda antes de invertir o hacer cambios.',
}
export const EFFORT_COPY: Record<Finding['effort'], string> = {
  bajo: 'Basta con ajustar cómo se programan los equipos.',
  medio: 'Hay que coordinar con mantenimiento o con el proveedor.',
  alto: 'Requiere una inversión o una obra.',
}
