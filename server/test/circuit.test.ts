import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inspectCircuit, resolveEquipment } from '../src/agent/circuit.js'
import { sum } from '../src/series.js'
import { loadSample } from './support.js'

const data = loadSample().data

const periodKwh = (id: string) => Math.round(sum(data.monthly.points[id].kwh))

test('resolveEquipment reconoce alias en lenguaje natural sin tildes ni mayúsculas', () => {
  assert.deepEqual(resolveEquipment(data, 'tablero de aire').map((c) => c.id), ['tg-tr2'])
  assert.deepEqual(resolveEquipment(data, 'AIRE ACONDICIONADO').map((c) => c.id), ['tg-tr2'])
  assert.deepEqual(resolveEquipment(data, 'TG-TR2 (TF-AA)').map((c) => c.id), ['tg-tr2'])
  assert.deepEqual(resolveEquipment(data, 'luces').map((c) => c.id), ['tg-tr1'])
  assert.deepEqual(resolveEquipment(data, 'ILUMINACION').map((c) => c.id), ['tg-tr1'])
  assert.deepEqual(resolveEquipment(data, 'iluminación').map((c) => c.id), ['tg-tr1'])
  assert.deepEqual(resolveEquipment(data, 'emergencia').map((c) => c.id), ['tge'])
  assert.deepEqual(resolveEquipment(data, 'respaldo').map((c) => c.id), ['tge'])
  assert.deepEqual(resolveEquipment(data, 'chiller 1').map((c) => c.id), ['chiller-1'])
  assert.deepEqual(resolveEquipment(data, 'enfriador 1').map((c) => c.id), ['chiller-1'])
  assert.deepEqual(resolveEquipment(data, 'Transformador 2').map((c) => c.id), ['tr-2'])
  assert.deepEqual(resolveEquipment(data, 'generador').map((c) => c.id), ['generator'])
  assert.deepEqual(resolveEquipment(data, 'Grupo Electrógeno').map((c) => c.id), ['generator'])
})

test('resolveEquipment devuelve varios candidatos para alias ambiguos y vacío para desconocidos', () => {
  assert.deepEqual(resolveEquipment(data, 'chiller').map((c) => c.id), ['chiller-1', 'chiller-2'])
  assert.deepEqual(resolveEquipment(data, 'enfriador').map((c) => c.id), ['chiller-1', 'chiller-2'])
  assert.deepEqual(resolveEquipment(data, 'transformador').map((c) => c.id), ['tr-1', 'tr-2'])
  assert.deepEqual(resolveEquipment(data, 'bombas').map((c) => c.id), ['pump-primary', 'pump-secondary'])
  assert.ok(resolveEquipment(data, 'tablero').length >= 3)
  assert.deepEqual(resolveEquipment(data, 'ascensor'), [])
  assert.deepEqual(resolveEquipment(data, '   '), [])
})

test('children en tablero de aire devuelve los 8 circuitos directos con sus kWh del periodo', () => {
  const res = inspectCircuit(data, 'children', 'tablero de aire')
  assert.equal(res.ok, true)
  assert.equal(res.mode, 'children')
  assert.equal(res.equipo?.id, 'tg-tr2')
  assert.equal(res.padre?.id, 'tr-2')
  assert.equal(res.totalHijos, 8)
  const expectedIds = [
    'chiller-1',
    'chiller-2',
    'pump-primary',
    'pump-secondary',
    'ahu-1',
    'ahu-2',
    'ventilation',
    'hvac-sub',
  ]
  assert.deepEqual(res.hijos?.map((h) => h.id), expectedIds)
  for (const child of res.hijos ?? []) {
    assert.equal(child.medido, true)
    assert.equal(child.kwhPeriodo, periodKwh(child.id))
    assert.ok(child.name.length > 0 && child.tipo.length > 0)
  }
  assert.deepEqual(res.nodos, ['tg-tr2', ...expectedIds])
  assert.equal(res.aristas.length, 8)
  assert.ok(res.aristas.every((edge) => edge.from === 'tg-tr2'))
  assert.match(res.frase, /8 equipos directos/)
})

test('children en un equipo final indica que no tiene circuitos debajo', () => {
  const res = inspectCircuit(data, 'children', 'enfriador 1')
  assert.equal(res.ok, true)
  assert.equal(res.equipo?.id, 'chiller-1')
  assert.equal(res.totalHijos, 0)
  assert.deepEqual(res.hijos, [])
  assert.deepEqual(res.nodos, ['chiller-1'])
  assert.deepEqual(res.aristas, [])
})

test('supply de chiller-1 devuelve la ruta completa desde la red sin respaldo', () => {
  const res = inspectCircuit(data, 'supply', 'chiller-1')
  assert.equal(res.ok, true)
  assert.equal(res.equipo?.id, 'chiller-1')
  assert.equal(res.rutas?.length, 1)
  assert.equal(res.rutas?.[0].etiqueta, 'normal')
  assert.deepEqual(
    res.rutas?.[0].nodos.map((n) => n.id),
    ['grid', 'mv-cell', 'tr-2', 'tg-tr2', 'chiller-1'],
  )
  assert.deepEqual(res.respaldo, [])
  assert.deepEqual(res.nodos, ['grid', 'mv-cell', 'tr-2', 'tg-tr2', 'chiller-1'])
  assert.deepEqual(res.aristas, [
    { from: 'grid', to: 'mv-cell' },
    { from: 'mv-cell', to: 'tr-2' },
    { from: 'tr-2', to: 'tg-tr2' },
    { from: 'tg-tr2', to: 'chiller-1' },
  ])
})

test('supply de tge y td-fe incluye la ruta normal y la ruta alternativa de respaldo', () => {
  const tge = inspectCircuit(data, 'supply', 'emergencia')
  assert.equal(tge.ok, true)
  assert.equal(tge.equipo?.id, 'tge')
  assert.deepEqual(
    tge.rutas?.[0].nodos.map((n) => n.id),
    ['grid', 'mv-cell', 'tr-1', 'tta-normal', 'tge'],
  )
  assert.equal(tge.respaldo?.length, 1)
  assert.equal(tge.respaldo?.[0].etiqueta, 'respaldo')
  assert.deepEqual(
    tge.respaldo?.[0].nodos.map((n) => n.id),
    ['generator', 'tta-emergency', 'tge'],
  )
  assert.match(tge.frase, /respaldo/i)

  const tdfe = inspectCircuit(data, 'supply', 'td-fe')
  assert.equal(tdfe.ok, true)
  assert.deepEqual(
    tdfe.respaldo?.[0].nodos.map((n) => n.id),
    ['generator', 'tta-emergency', 'tge', 'td-fe'],
  )
})

test('outage de tr-2 afecta tg-tr2 y sus 8 hijos sin afectar tg-tr1 y sin doble conteo de kWh', () => {
  const res = inspectCircuit(data, 'outage', 'transformador 2')
  assert.equal(res.ok, true)
  assert.equal(res.equipo?.id, 'tr-2')
  const affectedIds = res.pierdenAlimentacionNormal?.map((n) => n.id) ?? []
  assert.equal(affectedIds.length, 9)
  assert.ok(affectedIds.includes('tg-tr2'))
  for (const childId of ['chiller-1', 'chiller-2', 'pump-primary', 'pump-secondary', 'ahu-1', 'ahu-2', 'ventilation', 'hvac-sub']) {
    assert.ok(affectedIds.includes(childId), `debe afectar a ${childId}`)
  }
  assert.ok(!affectedIds.includes('tg-tr1'))
  assert.ok(!affectedIds.includes('light-1'))
  assert.deepEqual(res.conservanRespaldo, [])
  assert.equal(res.sinRespaldo?.length, 9)
  // Sin doble conteo: cuenta tg-tr2 una sola vez, no tg-tr2 + sus 8 hijos.
  assert.equal(res.kwhEnJuego, periodKwh('tg-tr2'))
  assert.equal(res.kwhSinRespaldo, periodKwh('tg-tr2'))
  assert.equal(res.kwhConRespaldo, 0)
  assert.deepEqual(res.baseCalculoKwh, ['tg-tr2'])
})

test('outage de tr-1 separa iluminación sin respaldo de tge/td-fe con respaldo y evita doble conteo', () => {
  const res = inspectCircuit(data, 'outage', 'tr-1')
  assert.equal(res.ok, true)
  const backupIds = res.conservanRespaldo?.map((n) => n.id) ?? []
  const noBackupIds = res.sinRespaldo?.map((n) => n.id) ?? []

  assert.deepEqual(backupIds, ['tge', 'td-fe'])
  assert.ok(noBackupIds.includes('tg-tr1'))
  assert.ok(noBackupIds.includes('light-1'))
  assert.ok(noBackupIds.includes('light-4'))
  assert.ok(!noBackupIds.includes('tg-tr2'))

  assert.equal(res.kwhSinRespaldo, periodKwh('tg-tr1'))
  assert.equal(res.kwhConRespaldo, periodKwh('tge'))
  assert.equal(res.kwhEnJuego, periodKwh('tg-tr1') + periodKwh('tge'))
})

test('outage de tge deja sin respaldo a td-fe y falla de generador no corta alimentación normal', () => {
  const tgeOut = inspectCircuit(data, 'outage', 'tge')
  assert.equal(tgeOut.ok, true)
  assert.deepEqual(tgeOut.pierdenAlimentacionNormal?.map((n) => n.id), ['td-fe'])
  assert.deepEqual(tgeOut.conservanRespaldo, [])
  assert.equal(tgeOut.kwhEnJuego, periodKwh('tge'))

  const genOut = inspectCircuit(data, 'outage', 'generador')
  assert.equal(genOut.ok, true)
  assert.deepEqual(genOut.pierdenAlimentacionNormal, [])
  assert.ok(genOut.pierdenRespaldo?.some((n) => n.id === 'tge'))
  assert.ok(genOut.pierdenRespaldo?.some((n) => n.id === 'td-fe'))
  assert.equal(genOut.kwhEnJuego, 0)
})

test('meters reporta 18 medidos de 23, las 3 cabeceras, los 5 no medidos y los derivados coherentes', () => {
  const res = inspectCircuit(data, 'meters')
  assert.equal(res.ok, true)
  assert.equal(res.totalEquipos, 23)
  assert.equal(res.totalMedidos, 18)
  assert.equal(res.nodos.length, 18)
  assert.deepEqual(res.cabeceras?.map((c) => c.id), ['tg-tr2', 'tg-tr1', 'tge'])

  const groupedIds = res.medidosPorTablero?.flatMap((g) => g.puntos.map((p) => p.id)) ?? []
  assert.equal(groupedIds.length, 18)
  assert.equal(new Set(groupedIds).size, 18)

  assert.deepEqual(
    res.noMedidos?.map((n) => n.id),
    ['grid', 'mv-cell', 'tr-1', 'tr-2', 'generator'],
  )

  const derivedById = new Map(res.derivados?.map((d) => [d.id, d]))
  const expectedTotal = periodKwh('tg-tr1') + periodKwh('tg-tr2') + periodKwh('tge')
  assert.equal(derivedById.get('grid')?.kwhCalculado, expectedTotal)
  assert.equal(derivedById.get('mv-cell')?.kwhCalculado, expectedTotal)
  assert.equal(derivedById.get('tr-1')?.kwhCalculado, periodKwh('tg-tr1') + periodKwh('tge'))
  assert.equal(derivedById.get('tr-2')?.kwhCalculado, periodKwh('tg-tr2'))
  // El generador no se usó en los 6 meses: su derivado sale de tta-emergency (0 kWh), no de tge.
  assert.equal(derivedById.get('generator')?.kwhCalculado, 0)
  assert.deepEqual(derivedById.get('generator')?.basadoEn, ['tta-emergency'])
})

test('inspectCircuit informa ambigüedad y equipos desconocidos sin lanzar errores', () => {
  const amb = inspectCircuit(data, 'supply', 'chiller')
  assert.equal(amb.ok, false)
  assert.deepEqual(amb.ambiguo?.map((c) => c.id), ['chiller-1', 'chiller-2'])
  assert.deepEqual(amb.nodos, ['chiller-1', 'chiller-2'])
  assert.deepEqual(amb.aristas, [])
  assert.match(amb.frase, /Chiller 1/)
  assert.match(amb.frase, /Chiller 2/)

  const unk = inspectCircuit(data, 'outage', 'ascensor')
  assert.equal(unk.ok, false)
  assert.equal(unk.desconocido, 'ascensor')
  assert.deepEqual(unk.nodos, [])
  assert.deepEqual(unk.aristas, [])

  const missing = inspectCircuit(data, 'children')
  assert.equal(missing.ok, false)
  assert.deepEqual(missing.nodos, [])
})
