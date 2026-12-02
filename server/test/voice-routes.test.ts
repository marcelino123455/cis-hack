import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Hono } from 'hono'
import type { TranscriptionSession, VoiceStatus } from '../../shared/voice.js'
import { createApp } from '../src/app.js'
import { createSpendTracker } from '../src/spend.js'
import { createVoiceBudget } from '../src/voice/limits.js'
import { registerVoice } from '../src/voice/routes.js'
import { VoiceError, type VoiceService } from '../src/voice/sol.js'
import { loadSample, post } from './support.js'

const speakPath = '/api/voice/speak'
const sessionPath = '/api/voice/transcription-session'
const statusPath = '/api/voice/status'
const foreignOrigin = 'https://ajeno.example.test'
const chunks = [Uint8Array.of(1, 0), Uint8Array.of(2, 0)]
const option = { id: 'pe-joven', name: 'Mujer joven', country: 'PE', gender: 'female', ageGroup: 'young' } as const
const session: TranscriptionSession = {
  url: 'wss://sol.example.test/transcripcion', token: 'token-de-un-solo-uso',
  expiresIn: 60, maxSeconds: 300, sampleRate: 16_000,
}

function fakeVoice({ enabled = true, speakError }: { enabled?: boolean; speakError?: VoiceError } = {}) {
  const speeches: { text: string; voiceId?: string | null }[] = []
  const sessionSignals: (AbortSignal | undefined)[] = []
  const status: VoiceStatus = { enabled, tts: enabled, stt: enabled, voice: option, voices: [option], sampleRate: 24_000 }
  const voice: VoiceService & { apiKey: string } = {
    apiKey: 'test-key',
    enabled,
    async status() { return status },
    async resolveVoice() { return option.id },
    async speak({ text, voiceId }) {
      speeches.push({ text, voiceId })
      if (speakError) throw speakError
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk)
          controller.close()
        },
      })
      return { stream, sampleRate: 24_000, voiceId: voiceId ?? option.id }
    },
    async createTranscriptionSession(signal) {
      sessionSignals.push(signal)
      return session
    },
  }
  return { voice, status, speeches, sessionSignals }
}

function voiceApp(voice: VoiceService, voiceBudget = createVoiceBudget({ file: null })) {
  return createApp({ loadDataset: loadSample, liveClient: null, voice, voiceBudget, spend: createSpendTracker({ file: null }) })
}

function voicePost(body: unknown, origin?: string): RequestInit {
  const init = post(body)
  const headers = new Headers(init.headers)
  if (origin) headers.set('Origin', origin)
  return { ...init, headers }
}

function assertRetryAfter(response: Response) {
  const seconds = Number(response.headers.get('Retry-After'))
  assert.ok(Number.isInteger(seconds) && seconds >= 1)
}

test('GET /api/voice/status devuelve el estado del servicio y marca el tope de locuciones', async () => {
  const { voice, status } = fakeVoice()
  const budget = createVoiceBudget({ file: null, limitCharacters: 4, limitSessions: 1 })
  const app = voiceApp(voice, budget)
  const initial = await app.request(statusPath)
  assert.equal(initial.status, 200)
  assert.deepEqual(await initial.json(), status)

  budget.recordSpeech(4)
  const capped = await app.request(statusPath)
  assert.equal(capped.status, 200)
  const body = await capped.json()
  assert.equal(body.enabled, true)
  assert.equal(body.tts, false)
  assert.equal(body.stt, true)
  assert.equal(body.capped, true)
  assert.match(body.reason, /tope de voz/)

  budget.recordSession()
  assert.equal((await (await app.request(statusPath)).json()).stt, false)
})

test('POST /api/voice/speak limpia el texto, entrega PCM en bloques y registra los caracteres en gasto', async () => {
  const { voice, speeches } = fakeVoice()
  const budget = createVoiceBudget({ file: null })
  const app = voiceApp(voice, budget)
  const text = 'Hola, Diego. ¿Listo?'
  const response = await app.request(speakPath, voicePost({
    text: '  Hola,\u0000  Diego.\t\n  ¿Listo?\u007f  ', voiceId: 'pe-elegida',
  }, 'http://localhost:5173'))

  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Content-Type'), 'audio/pcm')
  assert.equal(response.headers.get('X-Sample-Rate'), '24000')
  assert.equal(response.headers.get('X-Voice-Id'), 'pe-elegida')
  assert.ok(response.body)
  const reader = response.body.getReader()
  for (const bytes of chunks) assert.deepEqual(await reader.read(), { done: false, value: bytes })
  assert.equal((await reader.read()).done, true)
  assert.deepEqual(speeches, [{ text, voiceId: 'pe-elegida' }])
  assert.equal(budget.snapshot().characters, text.length)
  assert.equal(budget.snapshot().speakCalls, 1)

  const gasto = await app.request('/api/gasto')
  assert.equal(gasto.status, 200)
  assert.deepEqual((await gasto.json()).voz, budget.snapshot())
})

test('POST /api/voice/speak rechaza texto vacío, solo signos, más de 600 caracteres y campos extra', async () => {
  const { voice, speeches } = fakeVoice()
  const app = voiceApp(voice)
  for (const [body, message] of [
    [{ text: '' }, /No hay nada que leer/],
    [{ text: '  ¡…! ¿?  ' }, /No hay nada que leer/],
    [{ text: 'a'.repeat(601) }, /hasta 600 caracteres/],
    [{ text: 'Hola', speed: 2 }, /Envía el texto/],
  ] as const) {
    const response = await app.request(speakPath, voicePost(body))
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, message)
  }
  assert.deepEqual(speeches, [])
})

test('las rutas de locución y transcripción rechazan un origen ajeno antes de invocar el servicio', async () => {
  const { voice, speeches, sessionSignals } = fakeVoice()
  const app = voiceApp(voice)
  for (const path of [speakPath, sessionPath]) {
    const response = await app.request(path, voicePost({ text: 'Hola' }, foreignOrigin))
    assert.equal(response.status, 403)
    assert.deepEqual(await response.json(), { error: 'Origen no permitido.' })
  }
  assert.deepEqual(speeches, [])
  assert.deepEqual(sessionSignals, [])
})

test('POST /api/voice/speak responde 429 con Retry-After al agotar las peticiones por minuto', async () => {
  const { voice, speeches } = fakeVoice()
  const app = new Hono()
  registerVoice(app, { service: voice, budget: createVoiceBudget({ file: null }), speakPerMinute: 1 })
  const first = await app.request(speakPath, voicePost({ text: 'Hola' }))
  assert.equal(first.status, 200)
  await first.arrayBuffer()

  const limited = await app.request(speakPath, voicePost({ text: 'Hola otra vez' }))
  assert.equal(limited.status, 429)
  assertRetryAfter(limited)
  assert.match((await limited.json()).error, /hablando muy seguido/)
  assert.equal(speeches.length, 1)
})

test('las rutas de locución y transcripción responden 429 cuando se alcanza el tope global', async () => {
  const { voice, speeches, sessionSignals } = fakeVoice()
  const budget = createVoiceBudget({ file: null, limitCharacters: 4, limitSessions: 1 })
  const app = voiceApp(voice, budget)
  budget.recordSpeech(4)
  budget.recordSession()

  for (const path of [speakPath, sessionPath]) {
    const response = await app.request(path, voicePost({ text: 'Hola' }))
    assert.equal(response.status, 429)
    assert.match((await response.json()).error, /tope de voz/)
  }
  assert.deepEqual(speeches, [])
  assert.deepEqual(sessionSignals, [])
})

test('las rutas de locución y transcripción responden 503 si la voz está deshabilitada', async () => {
  const { voice, speeches, sessionSignals } = fakeVoice({ enabled: false })
  const app = voiceApp(voice)
  for (const path of [speakPath, sessionPath]) {
    const response = await app.request(path, voicePost({ text: 'Hola' }))
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), { error: 'La voz no está disponible en este servidor.' })
  }
  assert.deepEqual(speeches, [])
  assert.deepEqual(sessionSignals, [])
})

test('POST /api/voice/speak conserva el estado, mensaje y espera de VoiceError', async () => {
  const speakError = new VoiceError('El servicio de voz está ocupado. Intenta en unos segundos.', 429, 7)
  const { voice } = fakeVoice({ speakError })
  const budget = createVoiceBudget({ file: null })
  const response = await voiceApp(voice, budget).request(speakPath, voicePost({ text: 'Hola' }))

  assert.equal(response.status, 429)
  assert.equal(response.headers.get('Retry-After'), '7')
  assert.deepEqual(await response.json(), { error: speakError.message })
  assert.equal(budget.snapshot().characters, 0)
})

test('POST /api/voice/transcription-session envía solo los datos de sesión y registra una apertura', async () => {
  const { voice, sessionSignals } = fakeVoice()
  const budget = createVoiceBudget({ file: null })
  const response = await voiceApp(voice, budget).request(sessionPath, voicePost({}))

  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  const body = await response.text()
  assert.deepEqual(JSON.parse(body), session)
  assert.ok(!body.includes(voice.apiKey))
  assert.equal(sessionSignals.length, 1)
  assert.equal(budget.snapshot().sessions, 1)
})

test('POST /api/voice/transcription-session responde 429 con Retry-After al agotar aperturas por cliente', async () => {
  const { voice, sessionSignals } = fakeVoice()
  const budget = createVoiceBudget({ file: null })
  const app = new Hono()
  registerVoice(app, { service: voice, budget, sessionsPer10Min: 1 })
  const first = await app.request(sessionPath, voicePost({}))
  assert.equal(first.status, 200)
  await first.json()

  const limited = await app.request(sessionPath, voicePost({}))
  assert.equal(limited.status, 429)
  assertRetryAfter(limited)
  assert.match((await limited.json()).error, /demasiadas escuchas/)
  assert.equal(sessionSignals.length, 1)
  assert.equal(budget.snapshot().sessions, 1)
})
