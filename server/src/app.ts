import Anthropic from '@anthropic-ai/sdk'
import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk'
import { registerBi } from './bi/routes.js'
import { createVoiceBudget, type VoiceBudget } from './voice/limits.js'
import { registerVoice } from './voice/routes.js'
import { createVoiceService, type VoiceService } from './voice/sol.js'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { limitBody, rateLimit } from './guard.js'
import { z } from 'zod'
import type { ChatEvent } from '../../shared/types.js'
import { MONTH_RE } from '../../shared/months.js'
import { streamLive, type LiveClient } from './agent/live.js'
import { streamOffline } from './agent/offline.js'
import { createDatasetLoader, dataNames } from './dataset.js'
import { simulate, simRequestSchema } from './simulate.js'
import { createSpendTracker, type SpendTracker } from './spend.js'
import { fileURLToPath } from 'node:url'

/** Identificadores de equipos, hallazgos y tiendas: solo minúsculas, dígitos y guiones (entran al prompt, no pueden llevar texto libre). */
const ID_RE = /^[A-Za-z0-9._-]+$/

const chatSchema = z.strictObject({
  messages: z.array(z.strictObject({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(8_000),
  })).min(1).max(60).refine((messages) => messages.at(-1)?.role === 'user', 'La última pregunta debe ser del usuario.'),
  context: z.strictObject({
    selectedId: z.string().max(120).regex(ID_RE).nullish(),
    activeFindingId: z.string().max(120).regex(ID_RE).nullish(),
    hour: z.number().min(0).max(24).optional(),
    view: z.enum(['map', 'building', 'unifilar']).optional(),
    siteId: z.string().max(120).regex(ID_RE).nullish(),
    month: z.string().regex(MONTH_RE).nullish(),
  }).optional(),
  voice: z.boolean().optional(),
  // El nombre va dentro del prompt: solo letras, espacios y signos de nombre propio.
  userName: z.string().trim().max(30).regex(/^[\p{L}\p{M} .'-]*$/u).optional(),
})

interface AppOptions {
  loadDataset?: ReturnType<typeof createDatasetLoader>
  liveClient?: LiveClient | null
  offlinePace?: number
  /** Tope de gasto (tests). Por defecto: VATIO_LIMITE_USD y server/.gasto.json. */
  spend?: SpendTracker
  /** Voz (Sol). Por defecto: SOL_API_KEY. En tests se inyecta uno simulado. */
  voice?: VoiceService
  voiceBudget?: VoiceBudget
  /** Preguntas por minuto y por cliente al agente y al BI (por defecto 40). */
  askLimitPerMinute?: number
}

const LIVE_TIMEOUT_MS = Number(process.env.VATIO_LIVE_TIMEOUT_MS) || 45_000   // varias consultas por respuesta
/** Un turno por voz encadena más consultas (y cada una se escucha): se le da más margen. */
const LIVE_VOICE_TIMEOUT_MS = Math.max(LIVE_TIMEOUT_MS + 5_000, 50_000)
const LIVE_RETRY_MS = 30_000
/** Fallos seguidos del agente en vivo antes de descansar LIVE_RETRY_MS: un fallo aislado solo manda esa pregunta al respaldo. */
const LIVE_MAX_FAILURES = 2

export function createApp(options: AppOptions = {}) {
  const app = new Hono()
  const loadDataset = options.loadDataset ?? createDatasetLoader(process.env.VATIO_DATA_DIR)
  // VATIO_PROVIDER=bedrock → Claude en Amazon Bedrock con API key (AWS_BEARER_TOKEN_BEDROCK) y AWS_REGION.
  // Sin VATIO_PROVIDER se usa la API directa de Anthropic (ANTHROPIC_API_KEY), como antes.
  const bedrock = process.env.VATIO_PROVIDER?.trim().toLowerCase() === 'bedrock'
  const key = (bedrock ? process.env.AWS_BEARER_TOKEN_BEDROCK : process.env.ANTHROPIC_API_KEY)?.trim()
  const liveClient = options.liveClient !== undefined ? options.liveClient
    : !key || process.env.VATIO_OFFLINE === '1' ? null
    : bedrock
      ? new AnthropicBedrock({ apiKey: key, awsRegion: process.env.AWS_REGION || 'us-east-1', maxRetries: 0, timeout: LIVE_TIMEOUT_MS })
      : new Anthropic({ apiKey: key, maxRetries: 0, timeout: LIVE_TIMEOUT_MS })
  const model = process.env.VATIO_MODEL || (bedrock ? 'us.anthropic.claude-haiku-4-5-20251001-v1:0' : 'claude-sonnet-5-5')
  // Tope de gasto en la app: al llegar a VATIO_LIMITE_USD el agente pasa a modo offline al instante.
  const spend = options.spend ?? createSpendTracker({
    file: process.env.VATIO_GASTO_FILE || fileURLToPath(new URL('../.gasto.json', import.meta.url)),
    limitUsd: Number(process.env.VATIO_LIMITE_USD) || null,
  })
  // Voz con Sol (texto a voz y transcripción en vivo). Sin SOL_API_KEY la app funciona igual, solo escrita.
  const voice = options.voice ?? createVoiceService({
    apiKey: process.env.SOL_API_KEY,
    disabled: process.env.VATIO_VOZ === '0',
    voiceId: process.env.SOL_VOICE_ID?.trim() || undefined,
    country: process.env.SOL_VOICE_COUNTRY?.trim() || undefined,
    gender: process.env.SOL_VOICE_GENDER === 'male' ? 'male' : 'female',
    speed: Number(process.env.SOL_SPEED) || 1,
    instruction: process.env.SOL_INSTRUCTION?.trim() || undefined,
  })
  const voiceBudget = options.voiceBudget ?? createVoiceBudget({
    file: process.env.VATIO_VOZ_FILE || fileURLToPath(new URL('../.voz.json', import.meta.url)),
    limitCharacters: Number(process.env.VATIO_VOZ_LIMITE_CARACTERES) || 400_000,
    limitSessions: Number(process.env.VATIO_VOZ_LIMITE_SESIONES) || 800,
  })
  let degradedUntil = 0
  let liveFailures = 0
  const llm = () => liveClient && Date.now() >= degradedUntil && !spend.exceeded() ? 'anthropic' : 'offline'

  if (process.env.NODE_ENV !== 'production') app.use('/api/*', cors())

  // Defensas básicas de entrada: tamaño del cuerpo (413 antes de leerlo) y ráfagas de preguntas al modelo (429).
  app.use('/api/*', limitBody())
  const askLimit = rateLimit({ windowMs: 60_000, max: options.askLimitPerMinute ?? 40 })
  for (const path of ['/api/chat', '/api/bi/chart']) app.use(path, (c, next) => (c.req.method === 'POST' ? askLimit(c, next) : next()))

  // La raíz de la API no es la aplicación: en vez de un 404 seco, se explica dónde está la web.
  app.get('/', (c) => {
    const web = process.env.VATIO_WEB_URL || 'http://localhost:5173'
    return c.html(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>API de Vatio</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#05070b;color:#eef2f7;font:16px/1.5 system-ui,sans-serif">
<main style="max-width:30rem;padding:2rem"><p style="color:#c8f33c;letter-spacing:.12em;text-transform:uppercase;font-size:.8rem;margin:0 0 .5rem">Vatio · API</p>
<h1 style="margin:0 0 1rem;font-size:1.8rem">Este es el servidor, no la aplicación.</h1>
<p style="color:#aab4c3">Aquí solo viven los datos, el simulador y el agente. La aplicación está en
<a style="color:#c8f33c" href="${web}">${web}</a>.</p>
<p style="color:#6c7889;font-size:.9rem">Estado: <a style="color:#aab4c3" href="/api/health">/api/health</a></p></main></body></html>`)
  })

  app.get('/api/health', (c) => {
    try {
      // `store`: de dónde salen las cifras en este momento: la base de datos SQLite (vatio.sqlite) o, de respaldo, los JSON.
      const { source, store } = loadDataset()
      return c.json({ ok: true, llm: llm(), dataset: source, store, voice: voice.enabled })
    } catch {
      return c.json({ ok: false, llm: llm(), error: 'No pudimos cargar los datos de la tienda.' }, 503)
    }
  })

  // Gasto de IA acumulado (USD estimados) y tope configurado.
  app.get('/api/gasto', (c) => c.json({ ...spend.snapshot(), model, cortado: spend.exceeded(), voz: voiceBudget.snapshot() }))

  app.get('/api/data/:name', (c) => {
    const name = dataNames.find((key) => key === c.req.param('name'))
    if (!name) return c.json({ error: 'No existe ese conjunto de datos.' }, 404)
    return c.json(loadDataset().data[name])
  })

  app.post('/api/simulate', async (c) => {
    const request = simRequestSchema.safeParse(await c.req.json().catch(() => null))
    if (!request.success) return c.json({ error: 'Revisa la acción y los parámetros de la simulación.' }, 400)
    return c.json(simulate(loadDataset().data, request.data))
  })

  app.post('/api/chat', async (c) => {
    const request = chatSchema.safeParse(await c.req.json().catch(() => null))
    if (!request.success) return c.json({ error: 'Envía una pregunta válida para empezar.' }, 400)
    const { data, source } = loadDataset()
    c.header('X-Accel-Buffering', 'no')
    return streamSSE(c, async (stream) => {
      const controller = new AbortController()
      stream.onAbort(() => controller.abort())
      const signal = AbortSignal.any([controller.signal, c.req.raw.signal])
      let hasText = false
      const emit = async (event: ChatEvent) => {
        signal.throwIfAborted()
        await stream.writeSSE({ data: JSON.stringify(event) })
        signal.throwIfAborted()
        if (event.type === 'text' && event.delta.trim()) hasText = true
      }
      try {
        let answered = false
        if (liveClient && llm() === 'anthropic') {
          const liveSignal = AbortSignal.any([signal, AbortSignal.timeout(request.data.voice ? LIVE_VOICE_TIMEOUT_MS : LIVE_TIMEOUT_MS)])
          try {
            await streamLive(liveClient, model, data, source, request.data, emit, liveSignal,
              (usage) => spend.record(model, usage as Parameters<SpendTracker['record']>[1]), () => spend.exceeded())
            answered = true
            liveFailures = 0
          } catch (error) {
            signal.throwIfAborted()
            // Un timeout o un 5xx aislado no debe tumbar el chat para las preguntas siguientes: solo tras LIVE_MAX_FAILURES
            // fallos seguidos se descansa LIVE_RETRY_MS. Diagnóstico: solo el mensaje del fallo (nunca claves ni la charla).
            liveFailures += 1
            const rest = liveFailures >= LIVE_MAX_FAILURES
            console.warn(`Vatio · el agente en vivo falló (${liveFailures} seguido${liveFailures > 1 ? 's' : ''}); esta pregunta pasa al respaldo${rest ? ` y el chat descansa ${LIVE_RETRY_MS / 1000} s` : ''}: ${error instanceof Error ? error.message.slice(0, 300) : 'error desconocido'}`)
            if (rest) degradedUntil = Date.now() + LIVE_RETRY_MS
            if (hasText) throw error
          }
        }
        if (!answered) await streamOffline(data, request.data, emit, signal, options.offlinePace)
      } catch {
        if (!signal.aborted) {
          await emit({ type: 'error', message: 'La respuesta se interrumpió. Puedes volver a preguntar.' })
        }
      } finally {
        if (!signal.aborted) await emit({ type: 'done' })
      }
    })
  })

  registerVoice(app, { service: voice, budget: voiceBudget })   // voz (Sol): quitar esta línea la desactiva
  registerBi(app, loadDataset, { spend })   // módulo BI (/bi): quitar esta línea lo desactiva; comparte el tope de gasto

  app.onError((_error, c) => c.json({ error: 'No pudimos completar la consulta con los datos de la tienda.' }, 503))
  return app
}
