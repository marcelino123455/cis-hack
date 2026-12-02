import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { AudioStream } from 'buildsol'
import { createVoiceService, explainSolError, VoiceError, type VoiceConfig } from '../src/voice/sol.js'

const apiKey = 'test-key'
const catalog = [
  { id: 'mx-young', country: 'MX', gender: 'female', age_group: 'young', kind: 'preset' },
  { id: 'pe-male', country: 'PE', gender: 'male', age_group: 'young', kind: 'preset' },
  { id: 'pe-adult', country: 'PE', gender: 'female', age_group: 'middle_aged', kind: 'private' },
  { id: 'pe-young', country: 'PE', gender: 'female', age_group: 'young', kind: 'preset' },
]

function fakeSol(overrides: (request: Request) => Response | undefined = () => undefined) {
  const requests: Request[] = []
  const fetch: VoiceConfig['fetch'] = async (input, init) => {
    const request = new Request(input, init)
    requests.push(request)
    const reply = overrides(request)
    if (reply) return reply
    switch (new URL(request.url).pathname) {
      case '/v1/voices': return Response.json({ voices: catalog })
      case '/v1/balance': return Response.json({ characters_remaining: 500 })
      default: throw new Error(`Petición inesperada a Sol: ${request.method} ${request.url}`)
    }
  }
  return { fetch, requests }
}

function solFailure(status: number, headers?: HeadersInit) {
  return Response.json({ error: { message: `Detalle privado del proveedor: ${apiKey}` } }, { status, headers })
}

function openAudio(t: TestContext) {
  let upstream!: ReadableStreamDefaultController<Uint8Array>
  let canceled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      upstream = controller
      controller.enqueue(Uint8Array.of(1, 2))
    },
    cancel() { canceled = true },
  })
  t.after(() => { if (!canceled) upstream.close() })
  return { response: new Response(body, { headers: { 'Content-Type': 'audio/pcm' } }), wasCanceled: () => canceled }
}

test('la voz sin clave o deshabilitada explica el estado sin llamar a Sol', async () => {
  const { fetch, requests } = fakeSol()
  const noKey = createVoiceService({ fetch })
  const disabled = createVoiceService({ apiKey, disabled: true, fetch })
  for (const [service, reason] of [
    [noKey, /aún no está configurada/],
    [disabled, /está apagada/],
  ] as const) {
    assert.equal(service.enabled, false)
    const status = await service.status()
    assert.equal(status.enabled, false)
    assert.equal(status.tts, false)
    assert.equal(status.stt, false)
    assert.match(status.reason ?? '', reason)
  }
  assert.deepEqual(requests, [])
})

test('el estado solo ofrece voces peruanas, elige a la mujer joven y recuerda el catálogo', async () => {
  const { fetch, requests } = fakeSol()
  const service = createVoiceService({ apiKey, fetch })
  const status = await service.status()

  assert.equal(status.enabled, true)
  assert.equal(status.tts, true)
  assert.equal(status.stt, true)
  assert.deepEqual(status.voices.toSorted((a, b) => a.id.localeCompare(b.id)), [
    { id: 'pe-adult', name: 'Mujer adulta', country: 'PE', gender: 'female', ageGroup: 'middle_aged' },
    { id: 'pe-male', name: 'Hombre joven', country: 'PE', gender: 'male', ageGroup: 'young' },
    { id: 'pe-young', name: 'Mujer joven', country: 'PE', gender: 'female', ageGroup: 'young' },
  ])
  assert.deepEqual(status.voice, status.voices.find(({ id }) => id === 'pe-young'))
  assert.deepEqual(await service.status(), status)
  assert.deepEqual(requests.map(({ method, url }) => [method, new URL(url).pathname]), [
    ['GET', '/v1/voices'], ['GET', '/v1/balance'],
  ])
  assert.equal(new URL(requests[0].url).searchParams.get('country'), 'PE')
})

test('la voz fija prevalece sobre el género y resolver una voz inválida usa la predeterminada', async () => {
  const { fetch } = fakeSol()
  const fixed = createVoiceService({ apiKey, fetch, voiceId: 'pe-adult', gender: 'male' })
  const preferred = createVoiceService({ apiKey, fetch, voiceId: 'inventada', gender: 'male' })

  assert.equal((await fixed.status()).voice?.id, 'pe-adult')
  assert.equal((await preferred.status()).voice?.id, 'pe-male')
  assert.equal(await fixed.resolveVoice('pe-young'), 'pe-young')
  assert.equal(await fixed.resolveVoice('inventada'), 'pe-adult')
  assert.equal(await fixed.resolveVoice('mx-young'), 'pe-adult')
})

test('un saldo de cero marca el tope y deshabilita la voz', async () => {
  const { fetch } = fakeSol(({ url }) => new URL(url).pathname === '/v1/balance'
    ? Response.json({ characters_remaining: 0 }) : undefined)
  const status = await createVoiceService({ apiKey, fetch }).status()

  assert.equal(status.enabled, false)
  assert.equal(status.tts, false)
  assert.equal(status.stt, false)
  assert.equal(status.capped, true)
  assert.match(status.reason ?? '', /Se acabó el saldo/)
})

test('un 401 del catálogo deshabilita la voz con una explicación en español', async () => {
  const { fetch, requests } = fakeSol(() => solFailure(401))
  const status = await createVoiceService({ apiKey, fetch }).status()

  assert.equal(status.enabled, false)
  assert.match(status.reason ?? '', /revisa la clave del servicio de voz/)
  assert.ok(!JSON.stringify(status).includes(apiKey))
  assert.equal(requests.length, 1)
})

test('speak pide PCM con la voz y velocidad elegidas y transmite los bytes con su frecuencia', async () => {
  const chunks = [Uint8Array.of(1, 0), Uint8Array.of(255, 127)]
  const { fetch, requests } = fakeSol((request) => {
    if (new URL(request.url).pathname !== '/v1/text-to-speech') return
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk)
        controller.close()
      },
    })
    return new Response(body, { headers: {
      'Content-Type': 'audio/pcm', 'X-Sample-Rate': '22050', 'X-Request-Id': 'locucion-1',
    } })
  })
  const service = createVoiceService({ apiKey, fetch, speed: 0.9 })
  const speech = await service.speak({ text: 'Hola, Diego.', voiceId: 'pe-adult' })

  const reader = speech.stream.getReader()
  for (const bytes of chunks) assert.deepEqual(await reader.read(), { done: false, value: bytes })
  assert.equal((await reader.read()).done, true)
  assert.equal(speech.sampleRate, 22_050)
  assert.equal(speech.requestId, 'locucion-1')
  assert.equal(speech.voiceId, 'pe-adult')
  const request = requests[1]
  assert.equal(request.method, 'POST')
  assert.equal(request.headers.get('Authorization'), `Bearer ${apiKey}`)
  assert.deepEqual(await request.json(), { text: 'Hola, Diego.', voice_id: 'pe-adult', speed: 0.9, output_format: 'pcm' })
})

test('cancelar el lector PCM llama a close en el flujo del SDK', async (t) => {
  const close = t.mock.method(AudioStream.prototype, 'close')
  const audio = openAudio(t)
  const { fetch } = fakeSol((request) => request.method === 'POST' ? audio.response : undefined)
  const { stream } = await createVoiceService({ apiKey, fetch }).speak({ text: 'Hola.' })
  const reader = stream.getReader()
  assert.equal((await reader.read()).done, false)
  await reader.cancel()
  assert.equal(close.mock.callCount(), 1)
})

test('cancelar después del primer bloque PCM también cancela el cuerpo de Sol', async (t) => {
  const audio = openAudio(t)
  const { fetch, requests } = fakeSol((request) => request.method === 'POST' ? audio.response : undefined)
  const reader = (await createVoiceService({ apiKey, fetch }).speak({ text: 'Hola.' })).stream.getReader()
  assert.equal((await reader.read()).done, false)
  await reader.cancel()
  assert.equal(audio.wasCanceled() || requests[1].signal.aborted, true)
})

const failures = [
  { status: 400, expected: 400, message: /no pudo leer esa frase/ },
  { status: 401, expected: 503, message: /revisa la clave/ },
  { status: 403, expected: 503, message: /revisa la clave/ },
  { status: 402, expected: 402, message: /Se acabó el saldo/ },
  { status: 429, expected: 429, message: /muchas consultas/, retryAfter: 7 },
  { status: 500, expected: 502, message: /No pudimos conectar/ },
]

for (const { status, expected, message, retryAfter } of failures) {
  test(`speak traduce HTTP ${status} a VoiceError ${expected} sin reintentar ni revelar la clave`, async () => {
    const headers = retryAfter === undefined ? undefined : { 'Retry-After': String(retryAfter) }
    const { fetch, requests } = fakeSol((request) => request.method === 'POST' ? solFailure(status, headers) : undefined)
    const service = createVoiceService({ apiKey, fetch })

    await assert.rejects(service.speak({ text: 'Hola.' }), (error: unknown) => {
      assert.ok(error instanceof VoiceError)
      assert.equal(error.status, expected)
      assert.match(error.message, message)
      assert.equal(error.retryAfter, retryAfter)
      assert.ok(!error.message.includes(apiKey))
      return true
    })
    assert.equal(requests.filter(({ method }) => method === 'POST').length, 1)
  })
}

test('explainSolError conserva los errores de voz y oculta detalles de fallos inesperados', () => {
  const known = new VoiceError('La voz está ocupada.', 429, 3)
  assert.equal(explainSolError(known), known)
  const unexpected = explainSolError(new Error(`Detalle privado: ${apiKey}`))
  assert.equal(unexpected.status, 502)
  assert.match(unexpected.message, /No pudimos conectar/)
  assert.ok(!unexpected.message.includes(apiKey))
})

test('la sesión de transcripción traduce los campos de Sol y solo expone el token de sesión', async () => {
  const url = 'wss://sol.example.test/transcripcion'
  const token = 'token-de-un-solo-uso'
  const { fetch, requests } = fakeSol((request) => new URL(request.url).pathname === '/v1/audio/transcription-sessions'
    ? Response.json({ url, token, expires_in: 60, max_seconds: 300, api_key: apiKey }) : undefined)
  const session = await createVoiceService({ apiKey, fetch }).createTranscriptionSession()

  assert.deepEqual(session, { url, token, expiresIn: 60, maxSeconds: 300, sampleRate: 16_000 })
  assert.ok(!JSON.stringify(session).includes(apiKey))
  assert.equal(requests.length, 1)
  assert.equal(requests[0].method, 'POST')
  assert.deepEqual(await requests[0].json(), { language: 'es', model: 'sol-transcribe-v1' })
})
