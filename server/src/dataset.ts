import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildMonthProfiles, monthFacts, monthsOfHourly, type MonthFacts } from '../../shared/months.js'
import type { Bill, Catalog, Finding, HourlyData, Monthly, Profiles, Summary, Topology } from '../../shared/types.js'
import { dataNames, loadDatasetFromSqlite, withPlainFindings } from './db.js'

export { dataNames } from './db.js'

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

export const dataRoot = fileURLToPath(new URL('../../data/', import.meta.url))

export function readDataset(dir: string): Dataset {
  const data = Object.fromEntries(dataNames.map((name) => [
    name, JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8')),
  ])) as unknown as Dataset
  // Un solo texto en lenguaje llano para toda la app (lista, panel de equipo, chat y agente).
  return withPlainFindings(data)
}

function revision(path: string) {
  const stat = statSync(path, { throwIfNoEntry: false })
  return stat?.isFile() ? `${stat.mtimeMs}/${stat.ino}/${stat.size}` : undefined
}

export function createDatasetLoader(override?: string, root = dataRoot) {
  const sample = resolve(root, 'sample')
  const directories = override ? [resolve(override)] : [resolve(root, 'processed'), sample]
  const sqliteCache = new Map<string, { revision: string; data?: Dataset }>()
  const jsonCache = new Map<string, { revision: string; data: Dataset }>()

  return () => {
    for (const dir of directories) {
      const source = dir === sample ? 'sample' as const : 'processed' as const
      if (process.env.VATIO_STORE !== 'json') {
        try {
          const path = join(dir, 'vatio.sqlite')
          const current = revision(path)
          if (current === undefined) sqliteCache.delete(dir)
          else {
            let snapshot = sqliteCache.get(dir)
            if (snapshot?.revision !== current) {
              try {
                const data = loadDatasetFromSqlite(path)
                snapshot = { revision: current, data }
              } catch {
                // Se recuerda el fallo hasta que se publique otro archivo.
                snapshot = { revision: current }
              }
              if (revision(path) !== current) snapshot = undefined
              else sqliteCache.set(dir, snapshot)
            }
            if (snapshot?.data) return { data: snapshot.data, source, store: 'sqlite' as const }
          }
        } catch {
          // También se usa JSON si no se puede consultar el archivo SQLite.
        }
      }

      const marker = join(dir, 'summary.json')
      let snapshot = jsonCache.get(dir)
      try {
        const current = revision(marker)
        if (current === undefined) continue
        if (snapshot?.revision !== current) {
          const data = readDataset(dir)
          if (revision(marker) === current) {
            snapshot = { revision: current, data }
            jsonCache.set(dir, snapshot)
          }
        }
      } catch (error) {
        // Una publicación en curso puede dejar archivos temporalmente incompletos.
        if (!snapshot && override) throw error
      }

      if (snapshot) return { data: snapshot.data, source, store: 'json' as const }
    }
    throw new Error('No hay un conjunto completo de datos disponible.')
  }
}
