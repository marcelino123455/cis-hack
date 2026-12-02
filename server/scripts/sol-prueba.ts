/**
 * Prueba REAL contra Sol (usa la cuenta de server/.env; gasta centavos).
 *
 *   cd server && node --import tsx scripts/sol-prueba.ts
 *
 * Qué comprueba, de punta a punta (lo mismo que hace la app):
 *   1. Estado: clave válida, voces de Perú y saldo de voz.
 *   2. Texto a voz: sintetiza una frase corta en PCM y valida que llegue audio.
 *   3. Voz a texto: manda ese mismo audio (remuestreado a 16 kHz) a la transcripción en vivo y compara lo que entendió.
 *
 * Lee SOL_API_KEY de server/.env. La clave nunca se imprime. Distinto de los tests (`npm test`), que usan un Sol simulado.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'
import { createVoiceService } from '../src/voice/sol.js'

const serverDir = fileURLToPath(new URL('../', import.meta.url))
if (existsSync(join(serverDir, '.env'))) loadEnvFile(join(serverDir, '.env'))

const FRASE = 'Quiero saber cuánto consume el chiller.'
const service = createVoiceService({
  apiKey: process.env.SOL_API_KEY,
  voiceId: process.env.SOL_VOICE_ID,
  country: process.env.SOL_VOICE_COUNTRY,
})

let fallos = 0
const paso = (ok: boolean, texto: string) => { console.log(`${ok ? '✔' : '✘'} ${texto}`); if (!ok) fallos++ }
const normalizar = (texto: string) => texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N} ]/gu, '').trim()

if (!service.enabled) {
  console.error('✘ Falta SOL_API_KEY en server/.env (ver server/.env.example).')
  process.exit(1)
}

// 1. Estado
const status = await service.status()
paso(status.enabled, `estado: ${status.enabled ? 'voz disponible' : status.reason}`)
if (!status.enabled) process.exit(1)
console.log(`  voces de Perú: ${status.voices.map((voice) => voice.name).join(', ')} · predeterminada: ${status.voice?.name}`)

// 2. Texto a voz
const t0 = Date.now()
const speech = await service.speak({ text: FRASE })
const reader = speech.stream.getReader()
const parts: Uint8Array[] = []
let firstByteMs = 0
for (;;) {
  const { value, done } = await reader.read()
  if (done) break
  if (!firstByteMs) firstByteMs = Date.now() - t0
  parts.push(value)
}
const bytes = parts.reduce((sum, part) => sum + part.length, 0)
const seconds = bytes / 2 / speech.sampleRate
paso(bytes > 0 && seconds > 0.5, `texto a voz: ${bytes} bytes PCM, ${seconds.toFixed(1)} s a ${speech.sampleRate} Hz, primer sonido a los ${firstByteMs} ms`)

// 3. Voz a texto (el audio sintetizado, remuestreado a 16 kHz PCM16 mono)
const pcm = new Uint8Array(bytes)
let offset = 0
for (const part of parts) { pcm.set(part, offset); offset += part.length }
const source = new Int16Array(pcm.buffer, 0, Math.floor(pcm.length / 2))
const ratio = speech.sampleRate / 16_000
const target = new Int16Array(Math.floor(source.length / ratio))
for (let i = 0; i < target.length; i++) {
  const position = i * ratio
  const index = Math.floor(position)
  const next = Math.min(index + 1, source.length - 1)
  target[i] = Math.round(source[index] + (source[next] - source[index]) * (position - index))
}
const CHUNK = 1_600   // 100 ms a 16 kHz

const session = await service.createTranscriptionSession()
paso(Boolean(session.url && session.token), `sesión de escucha: ${session.sampleRate} Hz, vigente ${session.expiresIn} s, hasta ${session.maxSeconds} s de audio`)

const heard = await new Promise<{ text: string; finalMs: number } | null>((resolve) => {
  const ws = new WebSocket(session.url)
  let text = ''
  let stopAt = 0
  const timer = setTimeout(() => { ws.close(); resolve(text ? { text, finalMs: -1 } : null) }, 20_000)
  ws.onopen = () => ws.send(JSON.stringify({ type: 'start', token: session.token }))
  ws.onerror = () => { clearTimeout(timer); resolve(null) }
  ws.onmessage = async (event) => {
    const message = JSON.parse(String(event.data)) as { type?: string; text?: string; final?: boolean }
    if (message.type === 'ready') {
      for (let i = 0; i < target.length; i += CHUNK) {
        ws.send(target.slice(i, i + CHUNK).buffer)
        await new Promise((r) => setTimeout(r, 100))   // tiempo real, como un micrófono
      }
      stopAt = Date.now()
      ws.send(JSON.stringify({ type: 'stop' }))
    } else if (message.type === 'transcript' && typeof message.text === 'string') {
      text = message.text
      if (message.final) { clearTimeout(timer); ws.close(1000); resolve({ text, finalMs: Date.now() - stopAt }) }
    }
  }
})

if (!heard) paso(false, 'voz a texto: no llegó ninguna transcripción')
else {
  const igual = normalizar(heard.text) === normalizar(FRASE)
  paso(igual, `voz a texto: entendió «${heard.text}» (${heard.finalMs >= 0 ? `texto final ${heard.finalMs} ms tras «stop»` : 'sin evento final'})`)
}

console.log(fallos ? `\n${fallos} comprobación(es) fallaron.` : '\nTodo bien: la voz de Sol funciona de punta a punta.')
process.exit(fallos ? 1 : 0)
