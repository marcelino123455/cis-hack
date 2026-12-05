import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createDatasetLoader, dataNames, dataRoot, readDataset } from '../src/dataset.js'
import { loadDatasetFromSqlite, openReadonlyDatabase } from '../src/db.js'

const sampleDir = join(dataRoot, 'sample')
const sampleDb = join(sampleDir, 'vatio.sqlite')
const scratch = process.env.VATIO_TEST_TMP ?? tmpdir()

function temporaryDirectory(t: TestContext) {
  mkdirSync(scratch, { recursive: true })
  const dir = mkdtempSync(join(scratch, 'server-sqlite-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('SQLite y JSON devuelven los ocho documentos idénticos, incluidos nulos y orden', () => {
  assert.deepStrictEqual(loadDatasetFromSqlite(sampleDb), readDataset(sampleDir))
})

test('prefiere SQLite, recarga ambos archivos y usa JSON si la base no se puede abrir', (t) => {
  const dir = temporaryDirectory(t)
  const path = join(dir, 'vatio.sqlite')
  for (const name of dataNames) copyFileSync(join(sampleDir, name + '.json'), join(dir, name + '.json'))
  const summaryPath = join(dir, 'summary.json')
  copyFileSync(sampleDb, path)
  const load = createDatasetLoader(dir)
  const initial = load()
  assert.equal(initial.store, 'sqlite')
  assert.strictEqual(load().data, initial.data)

  t.mock.method(process, 'getBuiltinModule', () => undefined)
  const replacement = join(dir, 'replacement.sqlite')
  copyFileSync(sampleDb, replacement)
  renameSync(replacement, path)
  assert.equal(load().store, 'json')
  t.mock.restoreAll()

  writeFileSync(path, 'archivo corrupto')
  const fallback = load()
  assert.equal(fallback.store, 'json')
  assert.deepStrictEqual(fallback.data, initial.data)
  writeFileSync(summaryPath, JSON.stringify({ ...fallback.data.summary, site: { ...fallback.data.summary.site, name: 'Muestra actualizada' } }))
  assert.equal(load().data.summary.site.name, 'Muestra actualizada')

  const native = process.getBuiltinModule('node:sqlite')
  assert.ok(native)
  const db = new native.DatabaseSync(replacement)
  db.exec('PRAGMA user_version = 999')
  db.close()
  renameSync(replacement, path)
  assert.equal(load().store, 'json')
  copyFileSync(sampleDb, replacement)
  renameSync(replacement, path)
  assert.equal(load().store, 'sqlite')
  assert.deepStrictEqual(load().data, initial.data)
})

test('VATIO_STORE=json desactiva SQLite y un directorio con solo la base también funciona', (t) => {
  const original = process.env.VATIO_STORE
  t.after(() => {
    if (original === undefined) delete process.env.VATIO_STORE
    else process.env.VATIO_STORE = original
  })
  process.env.VATIO_STORE = 'json'
  const load = createDatasetLoader(sampleDir)
  assert.equal(load().store, 'json')
  assert.deepStrictEqual(load().data, readDataset(sampleDir))
  delete process.env.VATIO_STORE
  assert.equal(load().store, 'sqlite')

  const dir = temporaryDirectory(t)
  copyFileSync(sampleDb, join(dir, 'vatio.sqlite'))
  assert.equal(createDatasetLoader(dir)().store, 'sqlite')
})

test('SQLite se abre en modo de solo lectura', () => {
  const db = openReadonlyDatabase(sampleDb)
  try {
    assert.equal(db.prepare('PRAGMA query_only').get()?.query_only, 1)
    assert.throws(() => db.exec("INSERT INTO meta VALUES ('test', 'test')"), /readonly/i)
    db.exec('PRAGMA query_only = OFF')
    assert.throws(() => db.exec("INSERT INTO meta VALUES ('test', 'test')"), /readonly/i)
  } finally {
    db.close()
  }
})
