import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createApp } from '../src/app.js'
import { createVoiceService } from '../src/voice/sol.js'
import { createDatasetLoader, dataNames } from '../src/dataset.js'
import { loadSample, post } from './support.js'

const data = loadSample().data

test('se publica una versión completa al cambiar summary.json y se conserva la última válida', (t) => {
  const root = mkdtempSync(fileURLToPath(new URL('./.dataset-test-', import.meta.url)))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const processed = join(root, 'processed')
  const sample = join(root, 'sample')
  const marker = join(processed, 'summary.json')
  mkdirSync(processed)
  mkdirSync(sample)
  for (const name of dataNames) writeFileSync(join(sample, name + '.json'), JSON.stringify(data[name]))

  const load = createDatasetLoader(undefined, root)
  assert.equal(load().source, 'sample')
  writeFileSync(marker, JSON.stringify(data.summary))
  assert.equal(load().source, 'sample')

  for (const name of dataNames.filter((name) => name !== 'summary')) {
    writeFileSync(join(processed, name + '.json'), JSON.stringify(data[name]))
  }
  let mtime = 1_800_000_000
  const publish = (bill: number) => {
    writeFileSync(marker, JSON.stringify({ ...data.summary, money: { ...data.summary.money, avgMonthlyBillPEN: bill } }))
    utimesSync(marker, mtime, mtime)
    mtime++
  }
  publish(1)
  const first = load()
  assert.equal(first.source, 'processed')
  assert.strictEqual(load().data, first.data)
  assert.equal(first.data.summary.money.avgMonthlyBillPEN, 1)
  publish(2)
  assert.equal(load().data.summary.money.avgMonthlyBillPEN, 2)
  writeFileSync(marker, '{')
  utimesSync(marker, mtime, mtime)
  assert.equal(load().data.summary.money.avgMonthlyBillPEN, 2)
  rmSync(marker)
  assert.equal(load().source, 'sample')
})

test('salud, datos y simulación respetan el contrato HTTP', async () => {
  const app = createApp({ loadDataset: loadSample, liveClient: null, voice: createVoiceService({}) })
  const health = await app.request('/api/health')
  assert.deepEqual(await health.json(), { ok: true, llm: 'offline', dataset: 'sample', store: 'sqlite', voice: false })
  const root = await app.request('/')
  assert.equal(root.status, 200)
  assert.match(await root.text(), /no la aplicación/)
  for (const name of dataNames) {
    const response = await app.request('/api/data/' + name)
    assert.equal(response.status, 200, name)
    // Se compara el JSON serializado: assert.deepEqual sobre las series horarias (cientos de KB) dispara el consumo de memoria.
    assert.equal(JSON.stringify(await response.json()), JSON.stringify(data[name]), name)
  }
  assert.equal((await app.request('/api/data/unknown')).status, 404)
  const sim = await app.request('/api/simulate', post({ action: 'peak_shave', params: { kw: 10 } }))
  assert.equal(sim.status, 200)
  assert.equal((await sim.json()).annualPEN, 10 * data.summary.money.pricePerKwPeakPENmonth * 12)
  assert.equal((await app.request('/api/simulate', post({ action: 'peak_shave', params: {} }))).status, 400)
  assert.equal((await app.request('/api/chat', post({ messages: [] }))).status, 400)
})
