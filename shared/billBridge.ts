/**
 * Cascada del recibo: de cuánto era el recibo de un mes a cuánto es el de otro, en SOLES y por causa.
 *
 * Función pura (sin React ni red) y ÚNICA fuente de esta cuenta: la usan el Resumen, el tablero /bi,
 * las herramientas del agente (chat y voz) y el modo sin conexión, para que todos digan lo mismo.
 *
 * Cuatro causas que suman EXACTAMENTE la diferencia entre los dos recibos (sin IGV, como `monthFacts`):
 *   · consumo   → cambio de MWh facturados × precio medio del mes base.
 *   · precio    → cambio del precio medio de la energía × MWh del mes final.
 *   · potencia  → cambio del cargo por potencia (lo que se cobra por el pico de cada mes).
 *   · cargos    → todo lo demás: peajes, distribución, recargos, impuestos de ley (residuo, por eso cierra siempre).
 *
 * OJO (trampa verificada con los datos): el precio de la energía se calcula como IMPORTE FACTURADO ÷ MWh,
 * NO como `unitPrice × MWh`. En setiembre la línea de horas punta factura US$ 7 919 aunque 47,1 MWh × US$ 127,52
 * dan US$ 6 008; con `unitPrice` la cascada quedaba con ~S/ 7 700 sin explicar.
 */
import type { Bill } from './types.js'

export type BridgeCause = 'consumo' | 'precio' | 'potencia' | 'cargos'

export interface BridgeStep {
  cause: BridgeCause
  /** Etiqueta corta en lenguaje llano para la barra. */
  label: string
  /** Soles sin IGV, ENTEROS; con signo (+ sube el recibo, − lo baja). */
  deltaPEN: number
}

export interface BillBridge {
  fromMonth: string
  toMonth: string
  /** Recibo sin IGV de cada mes, enteros. */
  fromPEN: number
  toPEN: number
  /** `toPEN − fromPEN`; es exactamente la suma de `steps[*].deltaPEN`. */
  deltaPEN: number
  /** Siempre en este orden: consumo, precio, potencia, cargos. */
  steps: [BridgeStep, BridgeStep, BridgeStep, BridgeStep]
  /** Energía facturada y precio medio de cada mes (soles por MWh, todo incluido en la línea de energía). */
  energy: { fromMWh: number; toMWh: number; fromPENperMWh: number; toPENperMWh: number }
  /** Cuántas veces el recibo final respecto al inicial (null si el inicial es 0). */
  ratio: number | null
  /**
   * Qué explica el cambio:
   *  'estable' = el recibo casi no cambió (< 5 %) · 'precio' | 'consumo' | 'potencia' | 'cargos' = esa causa pesa ≥ 60 %
   *  de la suma de los movimientos (en valor absoluto) · 'mixto' = ninguna domina.
   */
  dominant: BridgeCause | 'mixto' | 'estable'
  /** Peso (0–1) de la causa que más mueve el recibo sobre la suma de los movimientos absolutos. */
  dominantShare: number
}

const LABELS: Record<BridgeCause, string> = {
  consumo: 'Consumo',
  precio: 'Precio de la energía',
  potencia: 'Cargo por potencia',
  cargos: 'Peajes y otros cargos',
}

function line(bill: Bill, concept: string) {
  return bill.lines.find((l) => l.concept === concept)
}

/** Energía (MWh y soles) y potencia (soles) de un recibo; null si faltan los subtotales. */
function parts(bill: Bill, fx: number) {
  const energy = line(bill, 'Subtotal energía')
  const power = line(bill, 'Subtotal potencia')
  if (!energy || !power) return null
  const energyPEN = energy.currency === 'USD' ? energy.amount * fx : energy.amount
  const powerPEN = power.currency === 'USD' ? power.amount * fx : power.amount
  const mwh = energy.quantity ?? bill.energyBrgMWh
  if (!(mwh > 0)) return null
  const totalPEN = bill.totalAllInExIgvPEN ?? bill.totalPEN + bill.totalUSD * fx
  return { mwh, energyPEN, powerPEN, totalPEN }
}

/** Reparte el redondeo para que los enteros sumen exactamente `target` (el resto va a la barra más grande). */
function roundToSum(values: number[], target: number): number[] {
  const rounded = values.map((v) => Math.round(v))
  const diff = target - rounded.reduce((s, v) => s + v, 0)
  if (diff !== 0) {
    let big = 0
    values.forEach((v, i) => { if (Math.abs(v) > Math.abs(values[big])) big = i })
    rounded[big] += diff
  }
  return rounded
}

/**
 * Cascada entre dos meses con recibo. `null` si falta alguno de los dos o no traen los subtotales de energía y potencia
 * (en ese caso la interfaz mantiene su frase por umbrales). `fx` = soles por dólar (`summary.money.fxPENperUSD`).
 */
export function buildBillBridge(bills: Bill[], fromMonth: string, toMonth: string, fx: number): BillBridge | null {
  const a = bills.find((b) => b.month === fromMonth)
  const b = bills.find((x) => x.month === toMonth)
  if (!a || !b) return null
  const pa = parts(a, fx)
  const pb = parts(b, fx)
  if (!pa || !pb) return null

  const priceA = pa.energyPEN / pa.mwh
  const priceB = pb.energyPEN / pb.mwh
  const raw = [
    (pb.mwh - pa.mwh) * priceA,                                   // consumo
    (priceB - priceA) * pb.mwh,                                   // precio
    pb.powerPEN - pa.powerPEN,                                    // potencia
    (pb.totalPEN - pb.energyPEN - pb.powerPEN) - (pa.totalPEN - pa.energyPEN - pa.powerPEN), // cargos (residuo)
  ]
  const fromPEN = Math.round(pa.totalPEN)
  const toPEN = Math.round(pb.totalPEN)
  const deltaPEN = toPEN - fromPEN
  const [consumo, precio, potencia, cargos] = roundToSum(raw, deltaPEN)
  const causes: BridgeCause[] = ['consumo', 'precio', 'potencia', 'cargos']
  const deltas = [consumo, precio, potencia, cargos]
  const steps = causes.map((cause, i) => ({ cause, label: LABELS[cause], deltaPEN: deltas[i] })) as BillBridge['steps']

  const moved = deltas.reduce((s, v) => s + Math.abs(v), 0)
  const top = deltas.reduce((best, v, i) => (Math.abs(v) > Math.abs(deltas[best]) ? i : best), 0)
  const share = moved > 0 ? Math.abs(deltas[top]) / moved : 0
  const stable = fromPEN > 0 ? Math.abs(deltaPEN) / fromPEN < 0.05 : deltaPEN === 0
  return {
    fromMonth, toMonth, fromPEN, toPEN, deltaPEN, steps,
    energy: { fromMWh: pa.mwh, toMWh: pb.mwh, fromPENperMWh: priceA, toPENperMWh: priceB },
    ratio: fromPEN > 0 ? toPEN / fromPEN : null,
    dominant: stable ? 'estable' : share >= 0.6 ? causes[top] : 'mixto',
    dominantShare: share,
  }
}

// ───────────────────────── Texto compartido ─────────────────────────
// Una sola forma de decir las cosas (docs/10 §1.5): 'S/ 12 345' con espacio de no separación y signo '−' real.

export function fmtSoles(n: number): string {
  const s = Math.round(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${n < 0 && Math.round(n) !== 0 ? '−' : ''}S/ ${s}`
}

/** Con signo explícito: '+S/ 65 549' / '−S/ 1 536'. */
export function fmtSolesSigned(n: number): string {
  return Math.round(n) > 0 ? `+${fmtSoles(n)}` : fmtSoles(n)
}

const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']
const monthName = (key: string) => MES_LARGO[Number(key.slice(5, 7)) - 1] ?? key

/**
 * Solo la causa, sin cifras: para paneles que ya muestran los montos aparte (el Resumen del edificio las lista en tres filas;
 * repetirlas en la frase rompía la regla de docs/10 de ≤ 3 cifras por panel).
 */
export function bridgeHeadline(bridge: BillBridge): string {
  switch (bridge.dominant) {
    case 'estable': return 'El recibo casi no cambió.'
    case 'precio': return 'Casi todo es el precio de la energía.'
    case 'consumo': return 'Casi todo es el consumo.'
    case 'potencia': return 'Casi todo es el cargo por potencia.'
    case 'cargos': return 'Casi todo son peajes y otros cargos.'
    default: return 'Es una mezcla de causas.'
  }
}

/**
 * Una frase para gerencia (sin jerga, sin siglas, sin «HP/HFP»). Ejemplo con los datos de muestra:
 * «De abril a setiembre el recibo subió S/ 68 315 (S/ 75 946 → S/ 144 261). Casi todo es el precio de la energía
 *  (+S/ 65 549); el consumo aportó −S/ 1 536.»
 */
export function bridgeSentence(bridge: BillBridge): string {
  const { fromMonth, toMonth, fromPEN, toPEN, deltaPEN, dominant, steps } = bridge
  const [consumo, precio, potencia, cargos] = steps
  const head = `De ${monthName(fromMonth)} a ${monthName(toMonth)} el recibo ${deltaPEN >= 0 ? 'subió' : 'bajó'} ${fmtSoles(Math.abs(deltaPEN))} (${fmtSoles(fromPEN)} → ${fmtSoles(toPEN)}).`
  switch (dominant) {
    case 'estable':
      return `De ${monthName(fromMonth)} a ${monthName(toMonth)} el recibo casi no cambió (${fmtSoles(fromPEN)} → ${fmtSoles(toPEN)}).`
    case 'precio':
      return `${head} Casi todo es el precio de la energía (${fmtSolesSigned(precio.deltaPEN)}); el consumo aportó ${fmtSolesSigned(consumo.deltaPEN)}.`
    case 'consumo':
      return `${head} Casi todo es el consumo (${fmtSolesSigned(consumo.deltaPEN)}); el precio de la energía aportó ${fmtSolesSigned(precio.deltaPEN)}.`
    case 'potencia':
      return `${head} Casi todo es el cargo por potencia (${fmtSolesSigned(potencia.deltaPEN)}).`
    case 'cargos':
      return `${head} Casi todo son peajes y otros cargos (${fmtSolesSigned(cargos.deltaPEN)}).`
    default:
      return `${head} Mezcla de causas: precio ${fmtSolesSigned(precio.deltaPEN)}, consumo ${fmtSolesSigned(consumo.deltaPEN)}, potencia ${fmtSolesSigned(potencia.deltaPEN)} y otros cargos ${fmtSolesSigned(cargos.deltaPEN)}.`
  }
}
