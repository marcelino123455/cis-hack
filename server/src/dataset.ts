import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { plainFinding } from '../../shared/findingCopy.js'
import { buildMonthProfiles, monthFacts, monthsOfHourly, type MonthFacts } from '../../shared/months.js'
import type { Bill, Catalog, Finding, HourlyData, Monthly, Profiles, Summary, Topology } from '../../shared/types.js'

export interface Dataset {
  catalog: Catalog
  hourly: HourlyData
  profiles: Profiles
  monthly: Monthly
  bills: Bill[]
  findings: Finding[]
  summary: Summary
  topology: Topology
}

const monthCache = new WeakMap<Dataset, {
  facts: MonthFacts[]
  measured: Set<string>
  profiles: Map<string, Profiles>
}>()

export function datasetMonths(data: Dataset) {
  let byMonth = monthCache.get(data)
  if (!byMonth) {
    byMonth = {
      facts: monthFacts(data.bills, data.summary.money.fxPENperUSD),
      measured: new Set(monthsOfHourly(data.hourly)),
      profiles: new Map(),
    }
    monthCache.set(data, byMonth)
  }
  return byMonth
}

export function profilesForMonth(data: Dataset, month?: string | null): Profiles {
  if (!month) return data.profiles
  const { measured, profiles } = datasetMonths(data)
  if (!measured.has(month)) return {}
  const cached = profiles.get(month)
  if (cached) return cached
  const profile = buildMonthProfiles(data.hourly, month)
  profiles.set(month, profile)
  return profile
}

export const dataNames = ['catalog', 'hourly', 'profiles', 'monthly', 'bills', 'findings', 'summary', 'topology'] as const
export const dataRoot = fileURLToPath(new URL('../../data/', import.meta.url))

export function readDataset(dir: string): Dataset {
  const data = Object.fromEntries(dataNames.map((name) => [
    name, JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8')),
  ])) as unknown as Dataset
  // Un solo texto en lenguaje llano para toda la app (lista, panel de equipo, chat y agente).
  return { ...data, findings: data.findings.map(plainFinding) }
}

export function createDatasetLoader(override?: string, root = dataRoot) {
  const sample = resolve(root, 'sample')
  const directories = override ? [resolve(override)] : [resolve(root, 'processed'), sample]
  const cache = new Map<string, { mtime: number; data: Dataset }>()

  return () => {
    for (const dir of directories) {
      const marker = join(dir, 'summary.json')
      const previous = cache.get(dir)
      const mtime = statSync(marker, { throwIfNoEntry: false })?.mtimeMs
      if (mtime === undefined) continue

      let snapshot = previous
      if (previous?.mtime !== mtime) {
        try {
          const data = readDataset(dir)
          if (statSync(marker).mtimeMs === mtime) {
            snapshot = { mtime, data }
            cache.set(dir, snapshot)
          }
        } catch (error) {
          // Una publicación en curso puede dejar archivos temporalmente incompletos.
          if (!previous && override) throw error
        }
      }

      if (snapshot) return { data: snapshot.data, source: dir === sample ? 'sample' as const : 'processed' as const }
    }
    throw new Error('No hay un conjunto completo de datos disponible.')
  }
}
