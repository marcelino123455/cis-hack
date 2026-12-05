import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bridgeHeadline, bridgeSentence, buildBillBridge, fmtSoles, fmtSolesSigned } from '../../shared/billBridge.js'
import { findingOrderText, findingOwner } from '../../shared/findingCopy.js'
import { loadSample } from './support.js'

const { data } = loadSample()
const fx = data.summary.money.fxPENperUSD

test('la cascada de abril a setiembre suma exactamente la diferencia de los recibos', () => {
  const bridge = buildBillBridge(data.bills, '2026-04', '2026-09', fx)
  assert.ok(bridge)
  assert.equal(bridge.steps.reduce((s, step) => s + step.deltaPEN, 0), bridge.deltaPEN)
  assert.equal(bridge.toPEN - bridge.fromPEN, bridge.deltaPEN)
  assert.ok(Number.isInteger(bridge.fromPEN) && bridge.steps.every((s) => Number.isInteger(s.deltaPEN)))
  assert.deepEqual(bridge.steps.map((s) => s.cause), ['consumo', 'precio', 'potencia', 'cargos'])
})

test('en la muestra, lo que sube el recibo de abril a setiembre es el precio de la energía, no el consumo', () => {
  const bridge = buildBillBridge(data.bills, '2026-04', '2026-09', fx)!
  const [consumo, precio] = bridge.steps
  assert.equal(bridge.dominant, 'precio')
  assert.ok(precio.deltaPEN > 0.9 * bridge.deltaPEN, 'el precio explica ≥ 90 % de la subida')
  assert.ok(Math.abs(consumo.deltaPEN) < 0.05 * bridge.deltaPEN, 'el consumo casi no mueve el recibo')
  assert.ok(bridge.energy.toPENperMWh > 3 * bridge.energy.fromPENperMWh)
  // El recibo coincide con el que muestra la interfaz (sin IGV).
  const facts = data.bills.find((b) => b.month === '2026-09')!
  assert.ok(Math.abs(bridge.toPEN - (facts.totalAllInExIgvPEN ?? 0)) <= 1)
})

test('cierra exacto para cualquier par de meses y en los dos sentidos', () => {
  const months = data.bills.map((b) => b.month)
  for (const from of months) for (const to of months) {
    const bridge = buildBillBridge(data.bills, from, to, fx)
    assert.ok(bridge, `${from} → ${to}`)
    assert.equal(bridge.steps.reduce((s, step) => s + step.deltaPEN, 0), bridge.toPEN - bridge.fromPEN, `${from} → ${to}`)
  }
})

test('un mismo mes es «estable» y un mes sin recibo no tiene cascada', () => {
  assert.equal(buildBillBridge(data.bills, '2026-05', '2026-05', fx)!.dominant, 'estable')
  assert.equal(buildBillBridge(data.bills, '2026-04', '2026-12', fx), null)
})

test('la frase y el formato de soles usan siempre la misma forma', () => {
  assert.equal(fmtSoles(12345.4), 'S/ 12 345')
  assert.equal(fmtSoles(-1536), '−S/ 1 536')
  assert.equal(fmtSolesSigned(65549), '+S/ 65 549')
  const sentence = bridgeSentence(buildBillBridge(data.bills, '2026-04', '2026-09', fx)!)
  assert.match(sentence, /^De abril a setiembre el recibo subió S\/ \d/)
  assert.match(sentence, /Casi todo es el precio de la energía/)
  assert.doesNotMatch(sentence, /HP|HFP|kVArh|peaje/i)
  // El titular del Resumen dice la causa y ninguna cifra (los montos van en las filas).
  const headline = bridgeHeadline(buildBillBridge(data.bills, '2026-04', '2026-09', fx)!)
  assert.equal(headline, 'Casi todo es el precio de la energía.')
  assert.doesNotMatch(headline, /\d/)
})

test('«copiar orden» arma un mensaje con acción, responsable, ahorro y cómo comprobarlo', () => {
  const finding = data.findings.find((f) => f.id === 'night-lights')!
  assert.equal(findingOwner(finding), 'Seguridad')
  const text = findingOrderText(finding, 'Tienda piloto')
  assert.match(text, /^Luces prendidas al cerrar · Tienda piloto/)
  assert.match(text, /Qué hacer: Pide a seguridad/)
  assert.match(text, /Responsable: Seguridad/)
  assert.match(text, /Ahorro estimado: S\/ 5 200 al año \(sin IGV\)/)
  assert.match(text, /Cómo comprobarlo:/)
  const tariff = findingOrderText(data.findings.find((f) => f.id === 'energy-price-spike')!)
  assert.match(tariff, /Potencial si se negocia: hasta/)
  assert.doesNotMatch(tariff, /Ahorro estimado/)
})
