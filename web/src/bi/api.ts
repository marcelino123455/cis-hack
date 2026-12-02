import type { BiChartResponse, BiChartSpec } from '@shared/bi'

async function post(body: unknown): Promise<BiChartResponse> {
  const r = await fetch('/api/bi/chart', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => null)
  if (!r) throw new Error('No hay conexión con el servidor. Revisa que esté encendido y vuelve a intentar.')
  const json = await r.json().catch(() => ({}))
  if (!r.ok) {
    throw new Error((json as { error?: string }).error
      ?? (r.status >= 500 ? 'El servidor no respondió (puede estar reiniciándose). Vuelve a intentar en unos segundos.' : `Error ${r.status}`))
  }
  return json as BiChartResponse
}

export const biApi = {
  /** Con `base`, la IA modifica ese gráfico en vez de crear uno nuevo. */
  ask: (prompt: string, base?: BiChartSpec) => post(base ? { prompt, base } : { prompt }),
  spec: (spec: BiChartSpec) => post({ spec }),
  health: () => fetch('/api/bi/health').then((r) => r.json() as Promise<{ ia: boolean; model: string | null }>).catch(() => ({ ia: false, model: null })),
}
