/**
 * Límites de la voz, para que /api/voice/* no sea un proxy abierto que consuma créditos de Sol.
 *
 * - `createRateLimiter`: ventana deslizante por cliente (IP) — frena a una persona o a un script.
 * - `createVoiceBudget`: tope GLOBAL de caracteres leídos en voz alta y de sesiones de transcripción. Se guarda en un JSON
 *   (server/.voz.json) para sobrevivir reinicios, igual que el tope de gasto de IA (spend.ts). Al llegar, Vatio deja de hablar
 *   (el texto sigue funcionando).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function createRateLimiter(options: { windowMs: number; max: number; now?: () => number }) {
  const now = options.now ?? Date.now
  const hits = new Map<string, { at: number; cost: number }[]>()
  return {
    /** Intenta gastar `cost` (1 por defecto). Devuelve segundos de espera si no cabe, o 0 si pasó. */
    take(key: string, cost = 1): number {
      const t = now()
      const recent = (hits.get(key) ?? []).filter((hit) => t - hit.at < options.windowMs)
      const used = recent.reduce((sum, hit) => sum + hit.cost, 0)
      if (used + cost > options.max) {
        hits.set(key, recent)
        // Se espera hasta que venzan los ingresos más antiguos que hagan falta para que `cost` quepa.
        let excess = used + cost - options.max
        let until = t + options.windowMs   // si `cost` nunca cabe, se pide esperar una ventana entera
        for (const hit of recent) {
          excess -= hit.cost
          if (excess <= 0) { until = hit.at + options.windowMs; break }
        }
        return Math.max(1, Math.ceil((until - t) / 1000))
      }
      recent.push({ at: t, cost })
      hits.set(key, recent)
      if (hits.size > 5_000) for (const [id, list] of hits) if (!list.some((hit) => t - hit.at < options.windowMs)) hits.delete(id)
      return 0
    },
  }
}

interface BudgetState { characters: number; speakCalls: number; sessions: number; updatedAt?: string }

export interface VoiceBudgetOptions {
  file?: string | null
  limitCharacters?: number | null
  limitSessions?: number | null
}

export function createVoiceBudget(options: VoiceBudgetOptions = {}) {
  const file = options.file ?? null
  const limitCharacters = options.limitCharacters != null && options.limitCharacters > 0 ? options.limitCharacters : null
  const limitSessions = options.limitSessions != null && options.limitSessions > 0 ? options.limitSessions : null
  let state: BudgetState = { characters: 0, speakCalls: 0, sessions: 0 }
  if (file && existsSync(file)) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<Record<keyof BudgetState, unknown>>
      // Todo o nada: con un solo contador raro el archivo entero se considera dañado (no debe activar el tope por error).
      const counters = [saved.characters, saved.speakCalls, saved.sessions]
      if (counters.every((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0)) {
        state = { characters: saved.characters as number, speakCalls: saved.speakCalls as number, sessions: saved.sessions as number,
          ...(typeof saved.updatedAt === 'string' ? { updatedAt: saved.updatedAt } : {}) }
      }
    } catch { /* archivo dañado: se empieza de cero */ }
  }
  const save = () => {
    if (!file) return
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify({ ...state, updatedAt: new Date().toISOString() }, null, 2))
    } catch { /* no bloquear la voz por un fallo de disco */ }
  }
  return {
    recordSpeech(characters: number) { state.characters += characters; state.speakCalls += 1; save() },
    recordSession() { state.sessions += 1; save() },
    speechExceeded: () => limitCharacters !== null && state.characters >= limitCharacters,
    sessionsExceeded: () => limitSessions !== null && state.sessions >= limitSessions,
    snapshot: () => ({ ...state, limitCharacters, limitSessions }),
  }
}

export type VoiceBudget = ReturnType<typeof createVoiceBudget>
