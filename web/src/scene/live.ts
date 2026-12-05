import { useFrame } from '@react-three/fiber'
import { Color } from 'three'
import type { Equipment, Profiles } from '@shared/types'
import { useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { type Atmosphere, makeAtmosphere, updateAtmosphere } from './atmosphere'
import { type AttentionFocus, isAttentionActive, selectAttentionFoci } from './attention'
import { clamp01, damp, heatColor } from './palette'

/**
 * Estado "vivo" de la escena. Se recalcula cada frame desde useUI/useDataset (sin re-renderizar React)
 * y lo leen los componentes 3D de forma imperativa.
 */
export interface LiveItem {
  /** kW suavizado a la hora del reloj */
  kw: number
  /** kW / pico propio (0..1): ritmo de ventiladores, % de luminarias encendidas… */
  act: number
  /** posición en la rampa de calor (0..1) */
  t: number
  /** S/ por hora (kW × precio marginal) */
  cost: number
  color: Color
  /** 0..1: atenuación (otros equipos mientras algo está resaltado/seleccionado) */
  dim: number
  hov: number
  sel: number
  hl: number
  /** 0..1: foco rojo de pérdida en «modo atención» */
  alert: number
  /** tiene serie propia (medido) o derivada de sus hijos */
  known: boolean
  measured: boolean
}

export const live: Record<string, LiveItem> = {}
/** Ids de `live` en orden de creación: se recorren cada cuadro sin reservar un array nuevo (Object.keys). */
const liveIds: string[] = []
export function getLive(id: string): LiveItem {
  let L = live[id]
  if (!L) {
    L = live[id] = {
      kw: 0, act: 0, t: 0, cost: 0, color: heatColor(0), dim: 0, hov: 0, sel: 0, hl: 0, alert: 0, known: false, measured: false,
    }
    liveIds.push(id)
  }
  return L
}

/** prefers-reduced-motion: se consulta una vez y se mantiene con un listener (antes: matchMedia() en cada cuadro). */
const reducedQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
let reducedMotion = Boolean(reducedQuery?.matches)
reducedQuery?.addEventListener?.('change', (e) => { reducedMotion = e.matches })

/** Estado global de la escena (hora, atmósfera, pulso…). */
export const env = {
  hour: 13,
  time: 0,
  pulse: 0,                // 0..1 oscilante (resaltados)
  anyHl: false,
  metric: 'power' as 'power' | 'cost',
  price: 0.22,
  atm: makeAtmosphere(),
  intro: 1,                // 0..1 progreso de la intro (1 = terminada)
  introActive: false,
  shadowDirty: true,
  lastShadowHour: -99,
  night: 0,
  frames: 0,
  /** equipos de la cadena eléctrica resaltada (selección/resaltado + ancestros); null = nada que resaltar */
  chain: null as Set<string> | null,
  /** true cuando el modo atención (edificio atenuado + 3 focos rojos) está activo */
  attention: false,
  /** 0..1 suavizado del modo atención (para atenuar luces, flujos y bordes sin saltos) */
  attentionMix: 0,
  /** preferencia del sistema prefers-reduced-motion */
  reducedMotion,
  /** focos rojos cacheados por lista de hallazgos */
  attentionFoci: [] as AttentionFocus[],
}

interface Series { wd: number[]; we: number[]; peak: number; measured: boolean; ref: number }
let chainKeyPrev = ''
let seriesKey: Profiles | undefined
let seriesRefKey: Profiles | undefined
let seriesById: Record<string, Series> = {}
let findingsKey: unknown
let seriesIds: string[] = []
let hlKey: string[] | undefined
let hlSet = new Set<string>()
let factsMonth: string | null | undefined
let factsKey: unknown
let activeFacts: { marginalPENperKwh?: number } | undefined
let attentionPartSet = new Set<string>()
let attentionByPart = new Map<string, AttentionFocus>()

export function getAttentionFocusForPart(id: string): AttentionFocus | undefined {
  return env.attention ? attentionByPart.get(id) : undefined
}

function buildRawSeries(profiles: Profiles, byId: Record<string, Equipment>, kids: Record<string, string[]>) {
  const out: Record<string, Series> = {}
  const get = (id: string): Series => {
    if (out[id]) return out[id]
    const p = profiles[id]
    if (p) {
      return (out[id] = { wd: p.weekday, we: p.weekend, peak: Math.max(...p.weekday, ...p.weekend, 0), measured: true, ref: 1 })
    }
    const wd = new Array<number>(24).fill(0), we = new Array<number>(24).fill(0)
    for (const k of kids[id] ?? []) {
      const s = get(k)
      for (let i = 0; i < 24; i++) { wd[i] += s.wd[i]; we[i] += s.we[i] }
    }
    return (out[id] = { wd, we, peak: Math.max(...wd, ...we, 0), measured: false, ref: 1 })
  }
  for (const id of Object.keys(byId)) get(id)
  return out
}

function buildSeries(profiles: Profiles, byId: Record<string, Equipment>, profilesAll?: Profiles) {
  const kids: Record<string, string[]> = {}
  for (const e of Object.values(byId)) if (e.parentId) (kids[e.parentId] ??= []).push(e.id)
  const out = buildRawSeries(profiles, byId, kids)
  const base = profilesAll && profilesAll !== profiles ? buildRawSeries(profilesAll, byId, kids) : out

  // Referencias de escala para la rampa de calor:
  //  - Se calculan desde `profilesAll` (todo el periodo) y se toma el máximo con el mes activo.
  //    Motivo: si se normalizara cada mes por separado, un mes tranquilo se vería igual de «caliente»
  //    que uno cargado y no se podrían comparar meses a simple vista.
  //  - hojas (cargas finales): pico mayor entre todas → permite comparar "quién gasta qué"
  //  - tableros agregados: pico mayor entre agregados medidos
  //  - transformadores: carga respecto de su potencia nominal (fp ≈ 0,9)
  let leafRef = 1, aggRef = 1
  for (const src of base === out ? [out] : [base, out]) {
    for (const [id, s] of Object.entries(src)) {
      if (!s.measured) continue
      if ((kids[id] ?? []).length === 0) leafRef = Math.max(leafRef, s.peak)
      else aggRef = Math.max(aggRef, s.peak)
    }
  }
  for (const [id, s] of Object.entries(out)) {
    const e = byId[id]
    const basePeak = base[id]?.peak ?? 0
    if (e.kind === 'transformer' && e.ratedKva) s.ref = e.ratedKva * 0.9
    else if (!s.measured) s.ref = Math.max(basePeak, s.peak, 1)
    else s.ref = (kids[id] ?? []).length === 0 ? leafRef : aggRef
  }
  return out
}

const sample = (arr: number[], hour: number) => {
  const h = ((hour % 24) + 24) % 24
  const i = Math.floor(h)
  const f = h - i
  return arr[i % 24] + (arr[(i + 1) % 24] - arr[i % 24]) * f
}

/** kW (instantáneo, sin suavizar) de un equipo a la hora indicada; null si no hay datos. */
export function kwAt(id: string, hour: number, dayType: 'weekday' | 'weekend'): number | null {
  const s = seriesById[id]
  if (!s) return null
  return sample(dayType === 'weekday' ? s.wd : s.we, hour)
}

export function peakOf(id: string): number { return seriesById[id]?.peak ?? 0 }

/** Componente "motor": actualiza `live` y `env` antes que cualquier otro useFrame. */
export function Sim() {
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const ui = useUI.getState()
    const ds = useDataset.getState()
    env.time += dt
    env.frames++
    const snap = env.frames < 4 ? 1000 : 1   // primeros frames: sin transiciones (capturas y carga inicial)
    env.hour = ui.hour
    env.metric = ui.metric
    env.reducedMotion = reducedMotion
    env.pulse = env.reducedMotion ? 0.65 : 0.5 + 0.5 * Math.sin(env.time * 3.6)
    if (ui.month !== factsMonth || ds.monthFacts !== factsKey) {
      factsMonth = ui.month
      factsKey = ds.monthFacts
      activeFacts = ui.month ? ds.monthFacts.find((f) => f.month === ui.month) : undefined
    }
    env.price = activeFacts?.marginalPENperKwh ?? ds.summary?.money.marginalPricePerKwhPEN ?? 0.22

    if (ds.findings !== findingsKey) {
      findingsKey = ds.findings
      const foci = selectAttentionFoci(ds.findings)
      env.attentionFoci = foci
      attentionPartSet = new Set(foci.flatMap((f) => f.partIds))
      attentionByPart = new Map()
      for (const f of foci) for (const pid of f.partIds) attentionByPart.set(pid, f)
    }

    const attentionNow = isAttentionActive(ui) && attentionPartSet.size > 0
    env.attention = attentionNow
    env.attentionMix = damp(env.attentionMix, attentionNow ? 1 : 0, 7 * snap, dt)

    updateAtmosphere(env.atm, ui.hour)
    env.night = env.atm.night
    if (Math.abs(ui.hour - env.lastShadowHour) > 0.2) { env.shadowDirty = true; env.lastShadowHour = ui.hour }

    if (ds.profiles && (ds.profiles !== seriesKey || ds.profilesAll !== seriesRefKey)) {
      seriesKey = ds.profiles
      seriesRefKey = ds.profilesAll
      seriesById = buildSeries(ds.profiles, ds.byId, ds.profilesAll)
      seriesIds = Object.keys(seriesById)
    }

    const focusIds = ui.highlightIds.length ? ui.highlightIds : ui.selectedId ? [ui.selectedId] : []
    const chainKey = focusIds.join('|') + ds.status
    if (chainKey !== chainKeyPrev) {
      chainKeyPrev = chainKey
      if (!focusIds.length) env.chain = null
      else {
        const chain = new Set<string>()
        for (const id of focusIds) {
          let cur: string | null | undefined = id
          let guard = 0
          while (cur && guard++ < 12) { chain.add(cur); cur = ds.byId[cur]?.parentId }
        }
        env.chain = chain
      }
    }
    if (ui.highlightIds !== hlKey) { hlKey = ui.highlightIds; hlSet = new Set(hlKey) }
    env.anyHl = hlSet.size > 0
    const focus = ui.selectedId !== null
    for (let i = 0; i < seriesIds.length; i++) {
      const id = seriesIds[i]
      const s = seriesById[id]
      const L = getLive(id)
      const target = sample(ui.dayType === 'weekday' ? s.wd : s.we, ui.hour)
      L.kw = L.known ? damp(L.kw, target, 7 * snap, dt) : target   // primer dato: sin transición
      L.act = s.peak > 0 ? clamp01(L.kw / s.peak) : 0
      L.t = clamp01(L.kw / s.ref)
      L.cost = L.kw * env.price
      heatColor(L.t, L.color)
      L.known = true
      L.measured = s.measured
    }
    // estados de interacción (también para ids sin serie, p. ej. si el catálogo aún no cargó)
    const hoveredFocusPart = attentionNow && ui.hoveredFindingId
      ? env.attentionFoci.find((f) => f.finding.id === ui.hoveredFindingId)?.anchorId ?? null
      : null
    for (let i = 0; i < liveIds.length; i++) {
      const id = liveIds[i]
      const L = live[id]
      const hl = hlSet.has(id)
      const sel = ui.selectedId === id
      const isAlert = attentionNow && attentionPartSet.has(id)
      const isHovered = ui.hoveredId === id || hoveredFocusPart === id
      let dimT = 0
      if (attentionNow) {
        if (isAlert) dimT = hoveredFocusPart && hoveredFocusPart !== id ? 0.35 : 0
        else dimT = 0.92
      } else {
        dimT = env.anyHl ? (hl ? 0 : 0.85) : focus ? (sel ? 0 : 0.45) : 0
      }
      L.dim = damp(L.dim, dimT, 6 * snap, dt)
      L.hov = damp(L.hov, isHovered ? 1 : 0, 14 * snap, dt)
      L.sel = damp(L.sel, sel ? 1 : 0, 8 * snap, dt)
      L.hl = damp(L.hl, hl ? 1 : 0, 8 * snap, dt)
      L.alert = damp(L.alert, isAlert ? 1 : 0, 8 * snap, dt)
    }
    void state
  }, -100)
  return null
}

export type { Atmosphere }
