/** Rutas del BI: POST /api/bi/chart. Se registran con una sola línea en app.ts (fácil de quitar). */
import type { Hono } from 'hono'
import { z } from 'zod'
import type { BiChartResponse, BiChartSpec } from '../../../shared/bi.js'
import { MONTH_RE } from '../../../shared/months.js'
import type { Dataset } from '../dataset.js'
import { biSpecSchema, buildChart } from './charts.js'
import { biClientFromEnv, planWithLlm, type BiClient } from './planner.js'
import { planWithRules } from './rules.js'

const bodySchema = z.union([
  z.strictObject({ prompt: z.string().trim().min(2).max(500), base: z.record(z.string(), z.unknown()).optional(), month: z.string().regex(MONTH_RE).nullish() }),
  z.strictObject({ spec: z.record(z.string(), z.unknown()) }),
])

/** Tope de gasto compartido con el chat (server/src/spend.ts). */
export interface BiSpend { record: (model: string, usage: never) => unknown; exceeded: () => boolean }
export interface BiOptions { client?: BiClient | null; model?: string; spend?: BiSpend }

export function registerBi(app: Hono, loadDataset: () => { data: Dataset }, options: BiOptions = {}) {
  const env = options.client === undefined ? biClientFromEnv() : null
  const client = options.client !== undefined ? options.client : env?.client ?? null
  const model = options.model ?? env?.model ?? 'test-model'

  app.post('/api/bi/chart', async (c) => {
    const body = bodySchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'Escribe qué quieres ver (por ejemplo: «consumo por mes de los chillers»).' }, 400)
    const { data } = loadDataset()
    try {
      if ('spec' in body.data) {
        return c.json({ chart: buildChart(data, body.data.spec as unknown as BiChartSpec), source: 'reglas' } satisfies BiChartResponse)
      }
      const { prompt, month } = body.data
      // Gráfico actual a modificar (si es válido); si no, se crea uno nuevo.
      const parsedBase = body.data.base ? biSpecSchema.safeParse(body.data.base) : null
      const base = parsedBase?.success ? (parsedBase.data as BiChartSpec) : undefined
      // Si se alcanzó el tope de gasto, no se llama a la IA: se usan las reglas (gasto cero).
      if (client && !options.spend?.exceeded()) {
        try {
          const { spec, explanation } = await planWithLlm(client, model, data, prompt, c.req.raw.signal,
            (usage) => options.spend?.record(model, usage as never), base, month)
          return c.json({ chart: buildChart(data, spec), source: 'ia', explanation } satisfies BiChartResponse)
        } catch {
          // La IA falló o eligió algo inválido: se cae a las reglas para que siempre haya gráfico.
        }
      }
      return c.json({ chart: buildChart(data, planWithRules(data, prompt, base, month)), source: 'reglas' } satisfies BiChartResponse)
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : 'No se pudo armar el gráfico.' }, 422)
    }
  })

  app.get('/api/bi/health', (c) => {
    const ia = Boolean(client) && !options.spend?.exceeded()
    return c.json({ ia, model: ia ? model : null, ...(client && options.spend?.exceeded() ? { motivo: 'tope de gasto alcanzado' } : {}) })
  })
}
