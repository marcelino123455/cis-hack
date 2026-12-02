import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createRateLimiter, createVoiceBudget } from '../src/voice/limits.js'

function temporaryBudgetFile(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'vatio-voz-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return join(directory, 'voz.json')
}

test('la ventana deslizante cobra el costo por cliente y libera cada ingreso a su vencimiento', () => {
  let time = 0
  const limit = createRateLimiter({ windowMs: 2_000, max: 3, now: () => time })

  assert.equal(limit.take('cliente-a', 2), 0)
  time = 500
  assert.equal(limit.take('cliente-a'), 0)
  assert.equal(limit.take('cliente-a'), 2)
  assert.equal(limit.take('cliente-b', 3), 0)

  time = 1_999
  assert.equal(limit.take('cliente-a'), 1)
  time = 2_000
  assert.equal(limit.take('cliente-a', 2), 0)
  assert.equal(limit.take('cliente-b'), 1)
  time = 2_500
  assert.equal(limit.take('cliente-a'), 0)
  assert.equal(limit.take('cliente-b'), 0)
})

test('la espera anunciada libera capacidad para el costo solicitado', () => {
  let time = 0
  const limit = createRateLimiter({ windowMs: 3_000, max: 3, now: () => time })
  assert.equal(limit.take('cliente', 2), 0)
  time = 1_000
  assert.equal(limit.take('cliente'), 0)
  const wait = limit.take('cliente', 3)
  assert.ok(wait >= 1)
  time += wait * 1_000
  assert.equal(limit.take('cliente', 3), 0)
})

test('el presupuesto acumula caracteres, locuciones y sesiones con topes independientes', () => {
  const budget = createVoiceBudget({ file: null, limitCharacters: 10, limitSessions: 2 })
  budget.recordSpeech(4)
  budget.recordSession()
  assert.equal(budget.speechExceeded(), false)
  assert.equal(budget.sessionsExceeded(), false)

  budget.recordSpeech(6)
  assert.equal(budget.speechExceeded(), true)
  assert.equal(budget.sessionsExceeded(), false)
  budget.recordSession()
  assert.equal(budget.sessionsExceeded(), true)
  assert.deepEqual(budget.snapshot(), {
    characters: 10, speakCalls: 2, sessions: 2, limitCharacters: 10, limitSessions: 2,
  })
})

test('el presupuesto recupera del archivo los contadores y los topes se aplican al recargar', (t) => {
  const options = { file: temporaryBudgetFile(t), limitCharacters: 5, limitSessions: 1 }
  const original = createVoiceBudget(options)
  original.recordSpeech(5)
  original.recordSession()

  const reloaded = createVoiceBudget(options)
  const { updatedAt, ...totals } = reloaded.snapshot()
  assert.ok(updatedAt && Number.isFinite(Date.parse(updatedAt)))
  assert.deepEqual(totals, original.snapshot())
  assert.equal(reloaded.speechExceeded(), true)
  assert.equal(reloaded.sessionsExceeded(), true)
})

test('el presupuesto empieza de cero si el archivo tiene JSON dañado', (t) => {
  const file = temporaryBudgetFile(t)
  writeFileSync(file, '{"characters": 12,')
  const budget = createVoiceBudget({ file, limitCharacters: 5, limitSessions: 1 })
  assert.deepEqual(budget.snapshot(), {
    characters: 0, speakCalls: 0, sessions: 0, limitCharacters: 5, limitSessions: 1,
  })
  assert.equal(budget.speechExceeded(), false)
  assert.equal(budget.sessionsExceeded(), false)
  budget.recordSpeech(3)
  assert.equal(createVoiceBudget({ file }).snapshot().characters, 3)
})

test('el presupuesto empieza de cero si el archivo contiene contadores dañados', (t) => {
  const file = temporaryBudgetFile(t)
  writeFileSync(file, JSON.stringify({ characters: '5', speakCalls: 1, sessions: 1 }))
  const budget = createVoiceBudget({ file, limitCharacters: 5, limitSessions: 1 })
  assert.deepEqual(budget.snapshot(), {
    characters: 0, speakCalls: 0, sessions: 0, limitCharacters: 5, limitSessions: 1,
  })
})

test('los topes null permiten acumular uso sin cortar la voz', () => {
  const budget = createVoiceBudget({ file: null, limitCharacters: null, limitSessions: null })
  budget.recordSpeech(1_000_000)
  budget.recordSession()
  budget.recordSession()

  assert.equal(budget.speechExceeded(), false)
  assert.equal(budget.sessionsExceeded(), false)
  assert.deepEqual(budget.snapshot(), {
    characters: 1_000_000, speakCalls: 1, sessions: 2, limitCharacters: null, limitSessions: null,
  })
})
