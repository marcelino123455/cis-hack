/**
 * Prueba de gasto con Claude en Amazon Bedrock (mismo cliente que usa el servidor).
 *
 *   node --import tsx scripts/gasto-bedrock.ts --probar      # 1 llamada mínima (verifica clave, región y modelo)
 *   node --import tsx scripts/gasto-bedrock.ts --meta 0.8    # gasta ~0,80 USD estimados y registra cada respuesta
 *
 * Lee server/.env (AWS_BEARER_TOKEN_BEDROCK, AWS_REGION, VATIO_MODEL). La clave nunca se imprime.
 * Registro: try-m/bedrock/out/gasto_<fecha>.jsonl (ignorado por git).
 */
import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'
import { AnthropicBedrock, AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk'

const serverDir = fileURLToPath(new URL('../', import.meta.url))
if (existsSync(join(serverDir, '.env'))) loadEnvFile(join(serverDir, '.env'))

const args = process.argv.slice(2)
const probar = args.includes('--probar')
const meta = Number(args[args.indexOf('--meta') + 1]) || 0.8
const model = process.env.VATIO_MODEL || 'us.anthropic.claude-haiku-4-5-20251001-v1:0'
const region = process.env.AWS_REGION || 'us-east-1'
// Precio de referencia USD por millón de tokens (tarifa de Anthropic; la factura real de Bedrock puede variar).
const [PIN, POUT] = model.includes('haiku-4-5') ? [1, 5] : model.includes('haiku') ? [0.1, 0.5]
  : model.includes('opus') ? [4, 20] : [2, 10]

// IDs con perfil de inferencia (us./global.) o versión (:0) van por bedrock-runtime; el resto, por Mantle.
const runtimeId = /^(us|eu|apac|global)\.|:\d+$/.test(model)
const opts = { apiKey: process.env.AWS_BEARER_TOKEN_BEDROCK, awsRegion: region, maxRetries: 0 }
const client = runtimeId ? new AnthropicBedrock(opts) : new AnthropicBedrockMantle(opts)
const PROMPT = 'Escribe un informe técnico muy extenso (al menos 3000 palabras) sobre eficiencia energética en tiendas por ' +
  'departamento: iluminación, chillers, bombas, tarifas en hora punta, energía reactiva y mantenimiento. Usa secciones numeradas.'

async function llamar(maxTokens: number, prompt: string) {
  const t0 = Date.now()
  const msg = await client.messages.stream({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }).finalMessage()
  const u = msg.usage
  const costo = (u.input_tokens * PIN + u.output_tokens * POUT) / 1e6
  return { ok: true, segundos: (Date.now() - t0) / 1000, stop: msg.stop_reason, input_tokens: u.input_tokens, output_tokens: u.output_tokens, costo_usd: +costo.toFixed(5) }
}

function errorInfo(e: unknown) {
  const err = e as { status?: number; name?: string; message?: string }
  return { ok: false, status: err.status ?? null, error: err.name ?? 'Error', mensaje: String(err.message ?? e).slice(0, 300) }
}

console.log(`Modelo: ${model} · región: ${region} · precio ref. $${PIN}/$${POUT} por MTok`)
try {
  const r = await llamar(16, 'Responde solo: OK')
  console.log(`✓ Conexión correcta · ${r.input_tokens}+${r.output_tokens} tokens · ~$${r.costo_usd}`)
} catch (e) {
  console.log('✗ Falló la conexión:', errorInfo(e))
  process.exit(1)
}
if (probar) process.exit(0)

const outDir = join(serverDir, '..', 'try-m', 'bedrock', 'out')
mkdirSync(outDir, { recursive: true })
const log = join(outDir, `gasto_${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`)
console.log(`\nObjetivo: ~$${meta.toFixed(2)} · registro: ${log}\n`)
let total = 0
let fallos = 0
for (let n = 1; total < meta && fallos < 3; n++) {
  let res: Record<string, unknown>
  try {
    const r = await llamar(8000, PROMPT)
    total += r.costo_usd
    fallos = 0
    res = r
    console.log(`#${String(n).padStart(2, '0')} ✓ ${r.output_tokens} tokens salida · $${r.costo_usd.toFixed(4)} · acumulado $${total.toFixed(4)} · ${r.segundos.toFixed(1)} s`)
  } catch (e) {
    fallos++
    res = errorInfo(e)
    console.log(`#${String(n).padStart(2, '0')} ✗ ${res.status} ${res.error}: ${res.mensaje}`)
    await new Promise((ok) => setTimeout(ok, 5000))
  }
  appendFileSync(log, JSON.stringify({ n, hora: new Date().toISOString(), acumulado_usd: +total.toFixed(4), modelo: model, ...res }) + '\n')
}
console.log(`\nFin · gasto estimado $${total.toFixed(4)}${fallos >= 3 ? ' · se detuvo tras 3 errores seguidos' : ''} · detalle en ${log}`)
