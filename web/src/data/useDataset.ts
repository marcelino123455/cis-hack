import { create } from 'zustand'
import type { Bill, Catalog, Equipment, Finding, HourlyData, Monthly, Profiles, Summary, Topology } from '@shared/types'
import { plainFinding } from '@shared/findingCopy'
import { api } from './api'

interface DatasetState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error?: string
  catalog?: Catalog
  byId: Record<string, Equipment>
  profiles?: Profiles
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
        status: 'ready', catalog, profiles, monthly, bills, summary, topology,
        // Un solo texto en lenguaje llano para toda la interfaz (lista, panel de equipo, chat).
        findings: findings.map(plainFinding),
        byId: Object.fromEntries(catalog.equipment.map((e) => [e.id, e])),
        llm: health.llm, dataset: health.dataset,
      })
      // La serie horaria es la más pesada: se carga en segundo plano.
      api.hourly().then((hourly) => set({ hourly })).catch(() => {})
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) })
    }
  },
}))
