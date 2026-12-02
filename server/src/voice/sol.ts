/**
 * Cliente de Sol (https://www.buildsol.ai/docs) para Vatio: texto a voz y sesiones de transcripción en vivo.
 *
 * - Usa el SDK oficial `buildsol` (solo en el servidor): la API key NUNCA llega al navegador.
 * - TTS: `POST /v1/text-to-speech` en PCM (24 kHz, 16 bits, mono) para reproducir por WebAudio sin esperar al archivo completo.
 *   Sin reintentos automáticos (una locución puede cobrarse aunque se corte).
 * - STT en vivo: aquí solo se crea la sesión (`POST /v1/audio/transcription-sessions`); el navegador abre el WebSocket
 *   directo a Sol con el token de un solo uso (vence en ~60 s).
 * - Las voces se eligen del catálogo real (`GET /v1/voices`), nunca de un ID escrito a mano.
 */
import { APIError, Sol } from 'buildsol'
import type { TranscriptionSession, VoiceOption, VoiceStatus } from '../../../shared/voice.js'

export interface VoiceConfig {
  apiKey?: string
  /** Para pruebas: otro servidor de Sol. */
  baseURL?: string
  /** Para pruebas: fetch simulado. */
  fetch?: typeof globalThis.fetch
  /** VATIO_VOZ=0 apaga la voz aunque haya clave. */
  disabled?: boolean
  /** SOL_VOICE_ID: voz fija (debe existir en el catálogo). */
  voiceId?: string
  /** País de las voces ofrecidas (por defecto PE). */
  country?: string
  /** Preferencia de la voz por defecto cuando no hay SOL_VOICE_ID. */
  gender?: 'female' | 'male'
  speed?: number
  /** Instrucción de entrega opcional (≤ 500 caracteres), p. ej. «Habla cálido y claro». */
  instruction?: string
  /** Cuánto tiempo se recuerda el catálogo y el saldo (ms). */
  cacheMs?: number
}

/** Un fallo de Sol ya traducido a lo que se le puede decir a la persona. */
export class VoiceError extends Error {
  readonly status: 400 | 402 | 429 | 502 | 503
  readonly retryAfter?: number
  constructor(message: string, status: 400 | 402 | 429 | 502 | 503, retryAfter?: number) {
    super(message)
    this.name = 'VoiceError'
    this.status = status
    this.retryAfter = retryAfter
  }
}

export interface SpeakResult {
  stream: ReadableStream<Uint8Array>
  sampleRate: number
  requestId?: string
  voiceId: string
}

export interface VoiceService {
  readonly enabled: boolean
  status(): Promise<VoiceStatus>
  /** Elige una voz válida: la pedida si está en el catálogo, si no la de por defecto. */
  resolveVoice(requested?: string | null): Promise<string>
  speak(input: { text: string; voiceId?: string | null; signal?: AbortSignal }): Promise<SpeakResult>
  createTranscriptionSession(signal?: AbortSignal): Promise<TranscriptionSession>
}

const GENDER_LABEL = { female: 'Mujer', male: 'Hombre' } as const
const AGE_LABEL: Record<string, string> = { young: 'joven', middle_aged: 'adulta', old: 'mayor' }
const AGE_LABEL_MALE: Record<string, string> = { young: 'joven', middle_aged: 'adulto', old: 'mayor' }
const DEFAULT_SAMPLE_RATE = 24_000
const SPEAK_TIMEOUT_MS = 25_000
const SESSION_TIMEOUT_MS = 10_000

interface RawVoice { id?: unknown; name?: unknown; country?: unknown; gender?: unknown; age_group?: unknown; kind?: unknown; is_default?: unknown }

function toOption(raw: RawVoice): VoiceOption | null {
  if (typeof raw.id !== 'string' || (raw.gender !== 'female' && raw.gender !== 'male')) return null
  const age = typeof raw.age_group === 'string' ? raw.age_group : ''
  const label = (raw.gender === 'male' ? AGE_LABEL_MALE : AGE_LABEL)[age] ?? age
  return {
    id: raw.id,
    name: `${GENDER_LABEL[raw.gender]} ${label}`.trim(),
    country: typeof raw.country === 'string' ? raw.country : '',
    gender: raw.gender,
    ageGroup: age,
  }
}

/** Traduce un error del SDK de Sol a un VoiceError con un mensaje que cualquiera entiende. */
export function explainSolError(error: unknown): VoiceError {
  if (error instanceof VoiceError) return error
  const status = error instanceof APIError ? error.status : undefined
  if (status === 401 || status === 403) return new VoiceError('La voz no está disponible: revisa la clave del servicio de voz.', 503)
  if (status === 402) return new VoiceError('Se acabó el saldo del servicio de voz. Puedes seguir escribiendo.', 402)
  if (status === 429) {
    const retry = Number(error instanceof APIError ? error.headers?.get('retry-after') : undefined)
    return new VoiceError('El servicio de voz está atendiendo muchas consultas. Intenta de nuevo en unos segundos.', 429, Number.isFinite(retry) && retry > 0 ? retry : 3)
  }
  if (status === 400) return new VoiceError('El servicio de voz no pudo leer esa frase.', 400)
  return new VoiceError('No pudimos conectar con el servicio de voz en este momento.', 502)
}

export function createVoiceService(config: VoiceConfig = {}): VoiceService {
  const apiKey = config.apiKey?.trim()
  const enabled = Boolean(apiKey) && !config.disabled
  const country = (config.country || 'PE').toUpperCase()
  const cacheMs = config.cacheMs ?? 10 * 60_000
  const client = enabled
    ? new Sol({ apiKey, baseURL: config.baseURL, fetch: config.fetch, maxRetries: 0, timeoutMs: SPEAK_TIMEOUT_MS })
    : null

  let catalog: { at: number; voices: VoiceOption[]; error?: VoiceError } | null = null
  let balance: { at: number; remaining: number | null } | null = null

  async function loadCatalog(signal?: AbortSignal) {
    if (!client) throw new VoiceError('La voz no está configurada.', 503)
    if (catalog && Date.now() - catalog.at < (catalog.error ? 30_000 : cacheMs)) {
      if (catalog.error) throw catalog.error
      return catalog.voices
    }
    try {
      const { voices } = await client.voices.list({ country }, { signal, timeoutMs: SESSION_TIMEOUT_MS })
      const options = (voices as unknown as RawVoice[])
        .filter((voice) => voice.kind === undefined || voice.kind === 'preset' || voice.kind === 'private')
        .map(toOption).filter((voice): voice is VoiceOption => voice !== null && voice.country.toUpperCase() === country)
      if (!options.length) throw new VoiceError('No encontramos voces disponibles en el servicio de voz.', 503)
      catalog = { at: Date.now(), voices: options }
      return options
    } catch (error) {
      const explained = explainSolError(error)
      if (!signal?.aborted) catalog = { at: Date.now(), voices: [], error: explained }
      throw explained
    }
  }

  function pickDefault(voices: VoiceOption[]): VoiceOption {
    const fixed = config.voiceId ? voices.find((voice) => voice.id === config.voiceId) : undefined
    if (fixed) return fixed
    const gender = config.gender ?? 'female'
    return voices.find((voice) => voice.gender === gender && voice.ageGroup === 'young')
      ?? voices.find((voice) => voice.gender === gender) ?? voices[0]
  }

  async function remainingCharacters(signal?: AbortSignal) {
    if (!client) return null
    if (balance && Date.now() - balance.at < 60_000) return balance.remaining
    try {
      const value = await client.balance.get({ signal, timeoutMs: SESSION_TIMEOUT_MS })
      const remaining = typeof value.characters_remaining === 'number' ? value.characters_remaining : null
      balance = { at: Date.now(), remaining }
      return remaining
    } catch {
      // Sin saldo visible no se bloquea nada: el propio TTS dirá si falta (402).
      return null
    }
  }

  return {
    enabled,

    async status() {
      const base: VoiceStatus = { enabled: false, tts: false, stt: false, voice: null, voices: [], sampleRate: DEFAULT_SAMPLE_RATE }
      if (config.disabled) return { ...base, reason: 'La voz está apagada en este servidor.' }
      if (!client) return { ...base, reason: 'La voz aún no está configurada en este servidor. Puedes seguir escribiendo.' }
      try {
        const voices = await loadCatalog()
        const remaining = await remainingCharacters()
        if (remaining !== null && remaining <= 0) {
          return { ...base, voices, voice: pickDefault(voices), reason: 'Se acabó el saldo del servicio de voz. Puedes seguir escribiendo.', capped: true }
        }
        return { enabled: true, tts: true, stt: true, voice: pickDefault(voices), voices, sampleRate: DEFAULT_SAMPLE_RATE }
      } catch (error) {
        return { ...base, reason: explainSolError(error).message }
      }
    },

    async resolveVoice(requested) {
      const voices = await loadCatalog()
      return (requested ? voices.find((voice) => voice.id === requested) : undefined)?.id ?? pickDefault(voices).id
    },

    async speak({ text, voiceId, signal }) {
      if (!client) throw new VoiceError('La voz no está configurada.', 503)
      const voice = await this.resolveVoice(voiceId)
      // Controlador propio: si la persona corta (o el navegador cierra), se cancela la petición a Sol y deja de generarse audio.
      const upstream = new AbortController()
      const forward = () => upstream.abort()
      if (signal?.aborted) upstream.abort()
      else signal?.addEventListener('abort', forward, { once: true })
      try {
        const audio = await client.speech.stream({
          text,
          voice_id: voice,
          speed: config.speed ?? 1,
          output_format: 'pcm',
          ...(config.instruction ? { instruction: config.instruction.slice(0, 500) } : {}),
        }, { signal: upstream.signal, timeoutMs: SPEAK_TIMEOUT_MS })
        const rate = Number(audio.headers.get('x-sample-rate'))
        const iterator = audio[Symbol.asyncIterator]()
        const stream = new ReadableStream<Uint8Array>({
          async pull(controller) {
            try {
              const { value, done } = await iterator.next()
              if (done) { signal?.removeEventListener('abort', forward); controller.close() }
              else controller.enqueue(value)
            } catch (error) {
              controller.error(error)
            }
          },
          async cancel() {
            signal?.removeEventListener('abort', forward)
            upstream.abort()
            await audio.close().catch(() => undefined)
          },
        })
        return { stream, sampleRate: Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_SAMPLE_RATE, requestId: audio.requestId, voiceId: voice }
      } catch (error) {
        signal?.removeEventListener('abort', forward)
        throw explainSolError(error)
      }
    },

    async createTranscriptionSession(signal) {
      if (!client) throw new VoiceError('La voz no está configurada.', 503)
      try {
        const session = await client.live.createSession({ language: 'es', model: 'sol-transcribe-v1' }, { signal, timeoutMs: SESSION_TIMEOUT_MS })
        return { url: session.url, token: session.token, expiresIn: session.expires_in, maxSeconds: session.max_seconds, sampleRate: 16_000 }
      } catch (error) {
        throw explainSolError(error)
      }
    },
  }
}
