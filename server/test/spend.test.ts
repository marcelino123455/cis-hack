import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { RawMessageStreamEvent } from '@anthropic-ai/sdk/resources/messages/messages'
import { createApp } from '../src/app.js'
import type { LiveClient } from '../src/agent/live.js'
import { costUsd, createSpendTracker, priceFor } from '../src/spend.js'
import { chatRequest, decodeEvents, loadSample, post } from './support.js'

test('cada modelo de Anthropic usa su tarifa (IDs de API y de Bedrock)', () => {
  assert.deepEqual(priceFor('us.anthropic.claude-haiku-4-5-20251001-v1:0'), { input: 1, output: 5 })
  assert.deepEqual(priceFor('claude-haiku-5-5'), { input: 0.1, output: 0.5 })
  assert.deepEqual(priceFor('anthropic.claude-sonnet-5-5'), { input: 2, output: 10 })
  assert.deepEqual(priceFor('claude-opus-5-5'), { input: 4, output: 20 })
  assert.deepEqual(priceFor('claude-opus-5'), { input: 5, output: 25 })
  assert.deepEqual(priceFor('global.anthropic.claude-fable-5-2'), { input: 8, output: 40 })
  assert.deepEqual(priceFor('modelo-desconocido'), { input: 10, output: 50 })   // conservador
  // 1M de salida en Haiku 4.5 = 5 USD; caché: escribir 1,25×, leer 0,1× la entrada
  assert.equal(costUsd('claude-haiku-4-5', { output_tokens: 1_000_000 }), 5)
  assert.equal(+costUsd('claude-sonnet-5-5', { cache_creation_input_tokens: 1e6, cache_read_input_tokens: 1e6 }).toFixed(4), 2.7)
})

test('el acumulado persiste en disco y marca el tope', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'vatio-')), 'gasto.json')
  const a = createSpendTracker({ file, limitUsd: 0.01 })
  a.record('claude-haiku-4-5', { output_tokens: 1000 })   // 0,005 USD
  assert.equal(a.exceeded(), false)
  const b = createSpendTracker({ file, limitUsd: 0.01 })  // "reinicio" del servidor
  assert.equal(b.snapshot().totalUsd, 0.005)
  b.record('claude-haiku-4-5', { output_tokens: 1000 })
  assert.equal(b.exceeded(), true)
  assert.equal(createSpendTracker({ file }).exceeded(), false)   // sin tope, nunca corta
})

test('al alcanzar el tope el chat pasa a offline sin llamar al modelo', async () => {
  let calls = 0
  const client: LiveClient = { messages: { stream() {
    calls++
    const events: RawMessageStreamEvent[] = [{ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Respuesta en vivo.' } }]
    return {
      async *[Symbol.asyncIterator]() { yield* events },
      async finalMessage() {
        return { content: [{ type: 'text', text: 'Respuesta en vivo.', citations: null }], stop_reason: 'end_turn',
          usage: { input_tokens: 1000, output_tokens: 2000 } } as never
      },
    }
  } } }
  const spend = createSpendTracker({ limitUsd: 0.005 })   // Sonnet 5.5: 1000×2 + 2000×10 = 0,022 USD > tope
  const app = createApp({ loadDataset: loadSample, liveClient: client, spend, offlinePace: 0 })

  const first = decodeEvents(await (await app.request('/api/chat', post(chatRequest('Hola')))).text())
  assert.ok(first.some((e) => e.type === 'text' && e.delta.includes('en vivo')))
  assert.equal(calls, 1)

  const gasto = await (await app.request('/api/gasto')).json()
  assert.equal(gasto.cortado, true)
  assert.equal(gasto.calls, 1)
  assert.equal((await (await app.request('/api/health')).json()).llm, 'offline')

  const second = decodeEvents(await (await app.request('/api/chat', post(chatRequest('¿Qué equipo consume más?')))).text())
  assert.equal(calls, 1)                                  // ya no llamó al modelo
  assert.ok(second.some((e) => e.type === 'text'))        // pero respondió (offline)
  assert.equal(second.at(-1)?.type, 'done')
})
