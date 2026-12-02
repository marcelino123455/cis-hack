import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findingCopy } from '../../shared/findingCopy.js'
import { findSite, PILOT_SITE_ID, portfolio, siteLevel } from '../../shared/sites.js'
import type { ChatEvent, ChatRequest } from '../../shared/types.js'
import { planOffline } from '../src/agent/offline.js'
import { createToolRunner } from '../src/agent/tools.js'
import { createApp } from '../src/app.js'
import { chatRequest, decodeEvents, loadSample, post } from './support.js'

const { data } = loadSample()
const signal = new AbortController().signal
const words = (text: string) => text.trim().split(/\s+/).length
const jargon = /\b(kW|kWh|MWh|kVArh?|HFP|HP|HVAC|AHU|factor de potencia|demanda m[aá]xima|peaje|chillers?)\b/i

test('identifica tiendas por id, nombre y alias, y pide precisión si hay dos coincidencias', () => {
  for (const query of ['centro-civico', 'Oechsle Real Plaza Centro Cívico', 'centro civico', 'la tienda piloto']) {
    assert.equal(findSite(query)?.id, PILOT_SITE_ID)
  }
  assert.equal(findSite('la de Jockey')?.id, 'jockey-plaza')
  assert.equal(findSite('la de Junín')?.id, 'huancayo')
  assert.equal(findSite('la de Junin')?.id, 'huancayo')
  assert.equal(findSite('Jockey Plaza o Cajamarca'), undefined)
  assert.equal(findSite('Lima'), undefined)
})

test('la cadena ordena las pérdidas y suma las cifras de sus once tiendas', () => {
  const { sites, ranking, totalMonthlyBillPEN, totalAvoidableMonthlyPEN, totalAvoidableAnnualPEN } = portfolio(data)
  assert.equal(sites.length, 11)
  const ordered = [...sites].sort((a, b) => b.figures.avoidableMonthlyPEN - a.figures.avoidableMonthlyPEN)
  assert.deepEqual(ranking, ordered.map(({ id }) => id))
  assert.equal(totalMonthlyBillPEN, sites.reduce((sum, { figures }) => sum + figures.monthlyBillPEN, 0))
  assert.equal(totalAvoidableMonthlyPEN, sites.reduce((sum, { figures }) => sum + figures.avoidableMonthlyPEN, 0))
  assert.equal(totalAvoidableAnnualPEN, sites.reduce((sum, { figures }) => sum + figures.avoidableAnnualPEN, 0))
  const pilot = sites.find(({ id }) => id === PILOT_SITE_ID)!.figures
  assert.equal(pilot.illustrative, false)
  assert.equal(pilot.monthlyBillPEN, Math.round(data.summary.money.avgMonthlyBillPEN))
  assert.equal(pilot.avoidableMonthlyPEN, Math.round(data.summary.savings.annualPEN.base / 12))
  assert.equal(pilot.level, siteLevel(pilot.avoidableShare))
  assert.ok(pilot.issues.every(({ findingId }) => data.findings.some(({ id }) => id === findingId)))
  assert.ok(sites.filter(({ figures }) => figures.illustrative).length === 10)
})

test('las herramientas multisede validan entradas y distinguen la demostración de la piloto', async () => {
  const events: ChatEvent[] = []
  const run = createToolRunner(data, (event) => { events.push(event) }, signal)
  const listed = await run.call('list_sites', { limit: 3 })
  assert.deepEqual(listed.sites.map(({ id }) => id), portfolio(data).ranking.slice(0, 3))
  assert.match(listed.nota, /Cifras de demostración/)
  assert.equal((await run.invoke('list_sites', { limit: 0 })).ok, false)
  const demo = await run.call('open_site', { site: 'la de Jockey' })
  assert.equal(demo.illustrative, true)
  assert.ok('nota' in demo && /maqueta/.test(demo.nota ?? ''))
  const pilot = await run.call('open_site', { site: 'piloto' })
  assert.ok('findings' in pilot && pilot.findings?.every(({ actions }) => actions.length > 0))
  await assert.rejects(run.call('open_site', { site: 'Atlantis' }), /Disponibles:.*Cajamarca/)
  await assert.rejects(run.call('show_portfolio', { siteIds: ['atlantis'] }), /no figura/)
  const map = await run.call('show_portfolio', { siteIds: ['jockey-plaza', 'cajamarca'] })
  assert.deepEqual(map.ranking, portfolio(data).ranking)
  assert.deepEqual(events.flatMap((event) => event.type === 'ui' ? [event.action] : []), [
    { type: 'open_site', siteId: 'jockey-plaza' },
    { type: 'open_site', siteId: PILOT_SITE_ID },
    { type: 'show_portfolio', siteIds: ['jockey-plaza', 'cajamarca'] },
  ])
})

test('el chat de muestra abre Jockey Plaza, vuelve al mapa y resalta las tres primeras', async () => {
  const app = createApp({ loadDataset: loadSample, liveClient: null, offlinePace: 0 })
  async function ask(question: string, context: ChatRequest['context'], voice = false) {
    const response = await app.request('/api/chat', post({ ...chatRequest(question, context), voice }))
    assert.equal(response.status, 200)
    const events = decodeEvents(await response.text())
    assert.deepEqual(events.at(-1), { type: 'done' })
    return {
      actions: events.flatMap((event) => event.type === 'ui' ? [event.action] : []),
      answer: events.flatMap((event) => event.type === 'text' ? [event.delta] : []).join(''),
    }
  }
  const open = await ask('Muéstrame las recomendaciones de la tienda Jockey Plaza', { view: 'map' }, true)
  assert.deepEqual(open.actions, [{ type: 'open_site', siteId: 'jockey-plaza' }])
  assert.match(open.answer, /demostración.*maqueta piloto/)
  assert.ok(words(open.answer) <= 35, open.answer)
  const back = await ask('Vuelve a todas las tiendas', { view: 'building', siteId: 'jockey-plaza' })
  assert.deepEqual(back.actions, [{ type: 'show_portfolio' }])
  const top = await ask('Las 3 tiendas que más pierden', { view: 'map' })
  assert.deepEqual(top.actions, [{ type: 'show_portfolio', siteIds: portfolio(data).ranking.slice(0, 3) }])
  const first = await ask('¿Qué tienda pierde más?', { view: 'map' })
  const chain = portfolio(data)
  assert.ok(first.answer.includes(chain.sites.find(({ id }) => id === chain.ranking[0])!.name))
  assert.ok(words(first.answer) <= 60)
  const unknown = await ask('Abre la tienda Atlantis', { view: 'map' })
  assert.deepEqual(unknown.actions, [])
  assert.match(unknown.answer, /No pude identificar/)
})

test('las respuestas y recomendaciones de muestra usan español cotidiano y una cifra en soles como máximo', async () => {
  for (const question of [
    '¿Cuánto fue el recibo de julio?', '¿Por qué subió el recibo en julio?', '¿Qué pasa con el aire acondicionado?',
    '¿Qué pasa con las luces?', '¿Qué pasó con el aire de noche?', '¿Y si prendo el aire acondicionado más tarde?',
    '¿Qué es la hora punta?', '¿Cuánto margen queda en el contrato?', '¿Por qué hay un cargo extra en el recibo?',
    '¿Por qué subió el precio de la luz?', '¿Qué tienda pierde más?', 'Muéstrame Cajamarca',
    '¿Qué debería hacer primero?', 'Muéstrame el diagrama eléctrico', 'Compara el Chiller 1 y el Chiller 2',
  ]) {
    const reply = await planOffline(data, chatRequest(question), () => {}, signal)
    assert.doesNotMatch(reply.text, jargon, question)
    assert.ok(words(reply.text) <= 60, reply.text)
    assert.ok((reply.text.match(/S\//g) ?? []).length <= 1, reply.text)
    for (const item of reply.suggestions) assert.doesNotMatch(item, jargon)
  }
  for (const entry of data.findings) {
    const { title, headline, explanation, actions } = findingCopy(entry)
    assert.ok(words(title) <= 7, title)
    assert.ok(words(headline) <= 16, headline)
    assert.ok(actions.length <= 3)
    for (const line of [title, headline, explanation, ...actions]) assert.doesNotMatch(line, jargon)
  }
})
