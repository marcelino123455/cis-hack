import { getConnInfo } from '@hono/node-server/conninfo'
import type { Context, MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'

/** Tamaño máximo de un cuerpo POST: una pregunta cabe de sobra; 1 MB ya no es una pregunta. */
export const MAX_BODY_BYTES = 256 * 1024

/** Rechaza con 413 ANTES de analizar el JSON (hasta ahora un cuerpo de 1 MB se leía y parseaba entero). */
export const limitBody = (maxSize = MAX_BODY_BYTES): MiddlewareHandler =>
  bodyLimit({ maxSize, onError: (c) => c.json({ error: 'La consulta es demasiado larga.' }, 413) })

/** Identifica al cliente: detrás de Vercel viene en x-forwarded-for; en local, la conexión. */
export function clientKey(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded
  try { return getConnInfo(c).remote.address ?? 'local' } catch { return 'local' }
}

/**
 * Tope de peticiones por cliente en una ventana deslizante. Vive en la memoria de cada instancia: frena ráfagas y abuso
 * simple, pero NO es un límite global en serverless (cada instancia cuenta aparte).
 */
export function rateLimit({ windowMs, max, now = Date.now }: { windowMs: number; max: number; now?: () => number }): MiddlewareHandler {
  const hits = new Map<string, number[]>()
  return async (c, next) => {
    const t = now()
    const key = clientKey(c)
    const recent = (hits.get(key) ?? []).filter((time) => t - time < windowMs)
    if (recent.length >= max) {
      c.header('Retry-After', String(Math.max(1, Math.ceil((recent[0] + windowMs - t) / 1000))))
      return c.json({ error: 'Demasiadas consultas seguidas. Espera unos segundos e inténtalo de nuevo.' }, 429)
    }
    recent.push(t)
    hits.set(key, recent)
    if (hits.size > 5_000) for (const [k, times] of hits) if (!times.some((time) => t - time < windowMs)) hits.delete(k)
    await next()
  }
}
