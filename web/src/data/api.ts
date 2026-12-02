import type {
  Bill, Catalog, Finding, HourlyData, Monthly, Profiles, SimRequest, SimResult, Summary, Topology,
} from '@shared/types'

async function get<T>(name: string): Promise<T> {
  const r = await fetch(`/api/data/${name}`)
  if (!r.ok) throw new Error(`No se pudo cargar ${name} (${r.status})`)
  return r.json() as Promise<T>
}

export const api = {
  catalog: () => get<Catalog>('catalog'),
  hourly: () => get<HourlyData>('hourly'),
  profiles: () => get<Profiles>('profiles'),
  monthly: () => get<Monthly>('monthly'),
  bills: () => get<Bill[]>('bills'),
  findings: () => get<Finding[]>('findings'),
  summary: () => get<Summary>('summary'),
  topology: () => get<Topology>('topology'),
  health: () => fetch('/api/health').then((r) => r.json() as Promise<{ ok: boolean; llm: string; dataset: string }>),
  simulate: (req: SimRequest) =>
    fetch('/api/simulate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) })
      .then((r) => r.json() as Promise<SimResult>),
}
