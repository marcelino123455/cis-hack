import type { BiChartResponse, BiChartSpec } from '@shared/bi'

async function post(body: unknown, signal?: AbortSignal): Promise<BiChartResponse> {
  const r = await fetch('/api/bi/chart', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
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
  ask: (prompt: string, base?: BiChartSpec, signal?: AbortSignal, month?: string | null) => post({ prompt, base, month }, signal),
  spec: (spec: BiChartSpec, signal?: AbortSignal) => post({ spec }, signal),
  health: () => fetch('/api/bi/health').then((r) => r.json() as Promise<{ ia: boolean; model: string | null }>).catch(() => ({ ia: false, model: null })),
}
