/**
 * Rutas de voz: GET /api/voice/status · POST /api/voice/speak · POST /api/voice/transcription-session.
 * Contrato en shared/voice.ts. Quitar `registerVoice` de app.ts desactiva toda la voz sin tocar el resto.
 */
import { getConnInfo } from '@hono/node-server/conninfo'
import type { Context, Hono } from 'hono'
import { z } from 'zod'
import { createRateLimiter, createVoiceBudget, type VoiceBudget } from './limits.js'
import { explainSolError, VoiceError, type VoiceService } from './sol.js'

/** Una frase por petición: 600 caracteres bastan (Sol admite 3 000) y acotan el costo de cada llamada. */
export const MAX_SPEAK_CHARS = 600

const speakSchema = z.strictObject({
  text: z.string().max(4_000),
  voiceId: z.string().max(80).nullish(),
})

interface VoiceRouteOptions {
  service: VoiceService
  budget?: VoiceBudget
  /** Por cliente. Valores de prueba/ajuste. */
  speakPerMinute?: number
  charsPerMinute?: number
  sessionsPer10Min?: number
  /** Orígenes permitidos además de «mismo host» (VATIO_WEB_URL, localhost de Vite). */
  allowedOrigins?: string[]
}

/** Quita caracteres de control y colapsa espacios; lo que llega a Sol es siempre texto plano de una frase. */
export function cleanSpeech(text: string) {
  return text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

export function registerVoice(app: Hono, options: VoiceRouteOptions) {
  const { service } = options
  const budget = options.budget ?? createVoiceBudget()
  const speakLimit = createRateLimiter({ windowMs: 60_000, max: options.speakPerMinute ?? 90 })
  const charLimit = createRateLimiter({ windowMs: 60_000, max: options.charsPerMinute ?? 9_000 })
  const sessionLimit = createRateLimiter({ windowMs: 10 * 60_000, max: options.sessionsPer10Min ?? 40 })
  const allowed = new Set([
    ...(options.allowedOrigins ?? []),
    process.env.VATIO_WEB_URL ?? '',
    'http://localhost:5173', 'http://127.0.0.1:5173',
  ].filter(Boolean).map((url) => { try { return new URL(url).origin } catch { return '' } }))

  /** Evita que otra página abra /api/voice/* desde el navegador de la persona y gaste créditos. */
  const originOk = (c: Context) => {
    const origin = c.req.header('origin')
    if (!origin) return true
    try {
      const url = new URL(origin)
      return allowed.has(url.origin) || url.host === c.req.header('host')
    } catch { return false }
  }

  const clientId = (c: Context) => {
    if (process.env.VATIO_TRUST_PROXY === '1') {
      const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
      if (forwarded) return forwarded
    }
    try { return getConnInfo(c).remote.address ?? 'local' } catch { return 'local' }
  }

  const fail = (c: Context, error: unknown) => {
    const voiceError = explainSolError(error)
    if (voiceError.retryAfter) c.header('Retry-After', String(voiceError.retryAfter))
    return c.json({ error: voiceError.message }, voiceError.status)
  }

  app.get('/api/voice/status', async (c) => {
    const status = await service.status()
    if (status.enabled && budget.speechExceeded()) {
      return c.json({ ...status, tts: false, stt: status.stt && !budget.sessionsExceeded(), capped: true,
        reason: 'Llegamos al tope de voz de esta demo. Puedes seguir escribiendo.' })
    }
    if (status.enabled && budget.sessionsExceeded()) return c.json({ ...status, stt: false })
    return c.json(status)
  })

  app.post('/api/voice/speak', async (c) => {
    if (!service.enabled) return c.json({ error: 'La voz no está disponible en este servidor.' }, 503)
    if (!originOk(c)) return c.json({ error: 'Origen no permitido.' }, 403)
    const body = speakSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'Envía el texto que Vatio debe decir.' }, 400)
    const text = cleanSpeech(body.data.text)
    if (!/[\p{L}\p{N}]/u.test(text)) return c.json({ error: 'No hay nada que leer en voz alta.' }, 400)
    if (text.length > MAX_SPEAK_CHARS) return c.json({ error: `Cada frase puede tener hasta ${MAX_SPEAK_CHARS} caracteres.` }, 400)
    if (budget.speechExceeded()) return c.json({ error: 'Llegamos al tope de voz de esta demo. Puedes seguir escribiendo.' }, 429)

    const id = clientId(c)
    const wait = Math.max(speakLimit.take(id), charLimit.take(id, text.length))
    if (wait) {
      c.header('Retry-After', String(wait))
      return c.json({ error: 'Vatio está hablando muy seguido. Espera unos segundos.' }, 429)
    }
    try {
      const speech = await service.speak({ text, voiceId: body.data.voiceId, signal: c.req.raw.signal })
      budget.recordSpeech(text.length)
      return new Response(speech.stream, {
        status: 200,
        headers: {
          'Content-Type': 'audio/pcm',
          'X-Sample-Rate': String(speech.sampleRate),
          'X-Voice-Id': speech.voiceId,
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
          ...(speech.requestId ? { 'X-Request-Id': speech.requestId } : {}),
        },
      })
    } catch (error) {
      return fail(c, error)
    }
  })

  app.post('/api/voice/transcription-session', async (c) => {
    if (!service.enabled) return c.json({ error: 'La voz no está disponible en este servidor.' }, 503)
    if (!originOk(c)) return c.json({ error: 'Origen no permitido.' }, 403)
    if (budget.sessionsExceeded()) return c.json({ error: 'Llegamos al tope de voz de esta demo. Puedes seguir escribiendo.' }, 429)
    const wait = sessionLimit.take(clientId(c))
    if (wait) {
      c.header('Retry-After', String(wait))
      return c.json({ error: 'Se abrieron demasiadas escuchas seguidas. Espera unos segundos.' }, 429)
    }
    try {
      const session = await service.createTranscriptionSession(c.req.raw.signal)
      budget.recordSession()
      c.header('Cache-Control', 'no-store')
      return c.json(session)
    } catch (error) {
      return fail(c, error)
    }
  })
}

export { VoiceError }
