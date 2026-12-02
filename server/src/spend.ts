/**
 * Tope de gasto de IA en la propia app (corte inmediato, sin esperar a AWS Budgets).
 *
 * - Cada respuesta del modelo trae `usage`; aquí se convierte a USD según el modelo.
 * - El acumulado se guarda en un JSON (por defecto server/.gasto.json) para sobrevivir reinicios.
 * - Si VATIO_LIMITE_USD está definido y se alcanza, `exceeded()` devuelve true y el servidor
 *   pasa a modo offline (la demo sigue funcionando, pero ya no gasta).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** USD por millón de tokens. Tarifas de referencia de Anthropic (Bedrock suele igualarlas). */
export interface Price { input: number; output: number }

// El orden importa: los patrones más específicos van primero (p. ej. opus-5-5 antes que opus-5).
export const PRICES: { match: RegExp; name: string; price: Price }[] = [
  { match: /fable-5-2|mythos-5-2/, name: 'Claude Fable 5.2', price: { input: 8, output: 40 } },
  { match: /fable-5-1|mythos-5-1/, name: 'Claude Fable 5.1', price: { input: 10, output: 50 } },
  { match: /fable-5|mythos-5/, name: 'Claude Fable 5', price: { input: 10, output: 50 } },
  { match: /opus-5-5/, name: 'Claude Opus 5.5', price: { input: 4, output: 20 } },
  { match: /opus-5/, name: 'Claude Opus 5', price: { input: 5, output: 25 } },
  { match: /opus-4-8/, name: 'Claude Opus 4.8', price: { input: 5, output: 25 } },
  { match: /sonnet-5-5/, name: 'Claude Sonnet 5.5', price: { input: 2, output: 10 } },
  { match: /sonnet-5/, name: 'Claude Sonnet 5', price: { input: 2, output: 10 } },
  { match: /haiku-5-5/, name: 'Claude Haiku 5.5', price: { input: 0.1, output: 0.5 } },
  { match: /haiku-4-5/, name: 'Claude Haiku 4.5', price: { input: 1, output: 5 } },
]
/** Modelo desconocido: se cobra como el más caro para no quedarse corto. */
const FALLBACK: Price = { input: 10, output: 50 }
const CACHE_WRITE = 1.25   // escribir en caché cuesta 1,25× la entrada
const CACHE_READ = 0.1     // leer de caché cuesta 0,1× la entrada

export function priceFor(model: string): Price {
  return PRICES.find((p) => p.match.test(model))?.price ?? FALLBACK
}

export interface Usage {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_creation_input_tokens?: number | null
  cache_read_input_tokens?: number | null
}

export function costUsd(model: string, u: Usage): number {
  const p = priceFor(model)
  const tokens = (u.input_tokens ?? 0) * p.input + (u.output_tokens ?? 0) * p.output
    + (u.cache_creation_input_tokens ?? 0) * p.input * CACHE_WRITE
    + (u.cache_read_input_tokens ?? 0) * p.input * CACHE_READ
  return tokens / 1e6
}

interface State { totalUsd: number; calls: number; byModel: Record<string, number>; updatedAt?: string }

export function createSpendTracker(opts: { file?: string | null; limitUsd?: number | null } = {}) {
  const file = opts.file ?? null
  const limit = opts.limitUsd != null && opts.limitUsd > 0 ? opts.limitUsd : null
  let state: State = { totalUsd: 0, calls: 0, byModel: {} }
  if (file && existsSync(file)) {
    try { state = { ...state, ...JSON.parse(readFileSync(file, 'utf8')) } } catch { /* archivo dañado: se empieza de cero */ }
  }
  const save = () => {
    if (!file) return
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(state, null, 2))
    } catch { /* no bloquear la respuesta por un fallo de disco */ }
  }
  return {
    record(model: string, usage: Usage | undefined | null) {
      if (!usage) return 0
      const cost = costUsd(model, usage)
      state.totalUsd += cost
      state.calls += 1
      state.byModel[model] = (state.byModel[model] ?? 0) + cost
      state.updatedAt = new Date().toISOString()
      save()
      return cost
    },
    exceeded: () => limit !== null && state.totalUsd >= limit,
    snapshot: () => ({ totalUsd: +state.totalUsd.toFixed(5), limitUsd: limit, calls: state.calls,
      byModel: Object.fromEntries(Object.entries(state.byModel).map(([m, v]) => [m, +v.toFixed(5)])) }),
  }
}
export type SpendTracker = ReturnType<typeof createSpendTracker>
