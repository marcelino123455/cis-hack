import { useMemo } from 'react'
import { create } from 'zustand'
import type { Bill, Catalog, Equipment, Finding, HourlyData, Monthly, Profiles, Summary, Topology } from '@shared/types'
import { buildBillBridge, type BillBridge } from '@shared/billBridge'
import { plainFinding } from '@shared/findingCopy'
import { buildMonthProfiles, monthFacts, type MonthFacts } from '@shared/months'
import { useUI } from '../store'
import { api } from './api'

interface DatasetState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error?: string
  catalog?: Catalog
  byId: Record<string, Equipment>
  /** Perfiles que muestra la interfaz AHORA: los del mes elegido (`useUI.month`) o los de todo el periodo. */
  profiles?: Profiles
  /** Perfiles de todo el periodo (los de `profiles.json`); `profiles` vuelve a ellos cuando month = null. */
  profilesAll?: Profiles
  /** Hechos del recibo de cada mes (precio, total, pico…), calculados de `bills` y el tipo de cambio. */
  monthFacts: MonthFacts[]
  monthly?: Monthly
  hourly?: HourlyData
  bills: Bill[]
  findings: Finding[]
  summary?: Summary
  topology?: Topology
  llm?: string
  dataset?: string
  load: () => Promise<void>
}

export const useDataset = create<DatasetState>((set, get) => ({
  status: 'idle',
  byId: {},
  bills: [],
  monthFacts: [],
  findings: [],
  load: async () => {
    if (get().status === 'loading' || get().status === 'ready') return
    set({ status: 'loading' })
    try {
      const [catalog, profiles, monthly, bills, findings, summary, topology, health] = await Promise.all([
        api.catalog(), api.profiles(), api.monthly(), api.bills(), api.findings(), api.summary(), api.topology(),
        api.health().catch(() => ({ llm: 'offline', dataset: 'sample' })),
      ])
      set({
        status: 'ready', catalog, profiles, profilesAll: profiles, monthly, bills, summary, topology,
        monthFacts: monthFacts(bills, summary.money.fxPENperUSD),
        // Un solo texto en lenguaje llano para toda la interfaz (lista, panel de equipo, chat).
        findings: findings.map(plainFinding),
        byId: Object.fromEntries(catalog.equipment.map((e) => [e.id, e])),
        llm: health.llm, dataset: health.dataset,
      })
      // La serie horaria es la más pesada: se carga en segundo plano.
      // Si ya había un mes elegido (p. ej. ?month=2026-07), se aplica en cuanto llega la serie.
      api.hourly().then((hourly) => { set({ hourly }); applyMonthProfiles(useUI.getState().month) }).catch(() => {})
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) })
    }
  },
}))

const monthCache = new Map<string, Profiles>()

/** Pone en `profiles` el día típico del mes (o el de todo el periodo). Necesita `hourly`; sin ella no hace nada. */
function applyMonthProfiles(month: string | null) {
  const ds = useDataset.getState()
  if (!ds.profilesAll) return
  if (month === null) { if (ds.profiles !== ds.profilesAll) useDataset.setState({ profiles: ds.profilesAll }); return }
  if (!ds.hourly) return
  let p = monthCache.get(month)
  if (!p) { p = buildMonthProfiles(ds.hourly, month); monthCache.set(month, p) }
  useDataset.setState({ profiles: p })
}

/**
 * ÚNICA forma de cambiar de mes: la escena 3D, el unifilar, el reloj, el panel de equipo y el tablero siguen a `profiles`.
 * `month`: '2026-07' o null (todo el periodo). Un mes sin recibo se ignora.
 */
export function selectMonth(month: string | null) {
  if (month !== null && !useDataset.getState().monthFacts.some((f) => f.month === month)) month = null
  useUI.getState().setMonth(month)
  applyMonthProfiles(month)
}

/** Hechos del recibo del mes elegido (undefined = todo el periodo). */
export function useMonthFacts(): MonthFacts | undefined {
  const month = useUI((s) => s.month)
  const facts = useDataset((s) => s.monthFacts)
  return month ? facts.find((f) => f.month === month) : undefined
}

/**
 * Cascada en soles entre dos meses con recibo (por defecto: primer mes → mes elegido, o último mes si está en «Todo»).
 * Devuelve null si ambos meses coinciden o si faltan los recibos/subtotales.
 */
export function useBillBridge(fromMonth?: string, toMonth?: string): BillBridge | null {
  const uiMonth = useUI((s) => s.month)
  const bills = useDataset((s) => s.bills)
  const facts = useDataset((s) => s.monthFacts)
  const fx = useDataset((s) => s.summary?.money.fxPENperUSD)

  return useMemo(() => {
    if (!bills.length || fx === undefined) return null
    const from = fromMonth ?? facts[0]?.month
    const to = toMonth ?? (uiMonth ?? facts.at(-1)?.month)
    if (!from || !to || from === to) return null
    return buildBillBridge(bills, from, to, fx)
  }, [bills, facts, fx, fromMonth, toMonth, uiMonth])
}
