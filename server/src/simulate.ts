import { z } from 'zod'
import type { HourlyData, SimActionId, SimRequest, SimResult } from '../../shared/types.js'
import type { Dataset } from './dataset.js'
import { HOUR_MS, MAIN_FEEDS, clock, energy, limaStart, number, power, soles, sum, totalKw } from './series.js'

export const simActions = [
  'chiller_late_start', 'chiller_early_stop', 'lights_off_hours',
  'night_baseload_cut', 'peak_shave', 'power_factor_fix',
] as const satisfies readonly SimActionId[]

export const actionLabels: Record<SimActionId, string> = {
  chiller_late_start: 'retrasar el encendido de los enfriadores',
  chiller_early_stop: 'apagar antes los enfriadores',
  lights_off_hours: 'reducir el horario de iluminación',
  night_baseload_cut: 'reducir el consumo fuera de horario',
  peak_shave: 'reducir el pico de demanda',
  power_factor_fix: 'eliminar el recargo por energía reactiva',
}

const hoursParam = z.number().min(0).max(24)
const percentParam = z.number().min(0).max(100)
const kwParam = z.number().min(0)
const simParams = z.strictObject({
  hours: hoursParam.optional(),
  percent: percentParam.optional(),
  pct: percentParam.optional(),
  kw: kwParam.optional(),
})
const paramRules = {
  chiller_late_start: z.strictObject({ hours: hoursParam }),
  chiller_early_stop: z.strictObject({ hours: hoursParam }),
  lights_off_hours: z.strictObject({ hours: hoursParam }),
  night_baseload_cut: z.strictObject({ percent: percentParam }).or(z.strictObject({ pct: percentParam })),
  peak_shave: z.strictObject({ kw: kwParam }),
  power_factor_fix: z.strictObject({}),
}

export const simRequestSchema = z.strictObject({
  action: z.enum(simActions),
  params: simParams,
}).refine(({ action, params }) => paramRules[action].safeParse(params).success, {
  path: ['params'],
  message: 'Indica los parámetros de la acción dentro del rango permitido.',
})

type Window = [start: number, end: number]

/** Agrupa por día civil, conservando los huecos como null y las horas de borde. */
function daySeries(hourly: HourlyData, ids: string[], from = 0) {
  const start = limaStart(hourly)
  const days: (number | null)[][] = []
  let previousDay = NaN
  for (let index = from; index < hourly.hours; index++) {
    const time = start + index * HOUR_MS
    const day = Math.floor(time / (24 * HOUR_MS))
    if (day !== previousDay) {
      days.push(Array<number | null>(24).fill(null))
      previousDay = day
    }
    days[days.length - 1][new Date(time).getUTCHours()] = totalKw(hourly, ids, index)
  }
  return days
}

function integrate(day: (number | null)[], windows: Window[]) {
  let kwh = 0
  for (const [hour, kw] of day.entries()) {
    if (kw === null) continue
    for (const [start, end] of windows) {
      const fraction = Math.max(0, Math.min(hour + 1, end) - Math.max(hour, start))
      kwh += kw * fraction
    }
  }
  return kwh
}

function sumDaily(hourly: HourlyData, ids: string[], windows: (day: (number | null)[]) => Window[], from = 0) {
  return sum(daySeries(hourly, ids, from).map((day) => integrate(day, windows(day))))
}

/** Régimen actual de operación: los últimos 92 días (julio–setiembre). Es el mismo que usan los hallazgos del pipeline. */
export const REGIME_DAYS = 92
/** Parte del frío evitado al arrancar más tarde que realmente se ahorra (el resto hay que recuperarlo al abrir). Igual al caso base del hallazgo. */
export const PRECOOL_NET_FACTOR = 0.8

export function simulate(dataset: Dataset, input: SimRequest): SimResult {
  const { action, params } = simRequestSchema.parse(input)
  const { hourly, summary, catalog, bills } = dataset
  const { marginalPricePerKwhPEN, pricePerKwPeakPENmonth } = summary.money
  const [open, close] = summary.energy.storeOpenHours
  const chillers = catalog.equipment.filter(({ kind, id }) => kind === 'chiller' && hourly.kw[id])
  const from = Math.max(0, hourly.hours - REGIME_DAYS * 24)
  const annualize = 365 * 24 / (hourly.hours - from)
  const sumRecent = (ids: string[], windows: (day: (number | null)[]) => Window[]) => sumDaily(hourly, ids, windows, from)
  let annualKwh = 0
  let peakKwReduction = 0
  let annualPEN = 0
  let assumption: string

  switch (action) {
    case 'chiller_late_start': {
      const hours = params.hours!
      annualKwh = PRECOOL_NET_FACTOR * annualize * sum(chillers.map(({ id }) => sumRecent([id], (day) => {
        const start = day.findIndex((kw) => kw !== null && kw > 0)
        // Sin lecturas previas suficientes no se conoce el arranque de ese día.
        if (start < 0 || start >= close || day.slice(0, start).includes(null)) return []
        return [[start, Math.min(start + hours, close)]]
      })))
      assumption = `Se omiten ${number(hours, 2)} h desde la primera hora con consumo de cada enfriador, tomando como base el régimen de julio a setiembre, y se cuenta solo el ${number(PRECOOL_NET_FACTOR * 100)} % como ahorro neto (el resto hay que recuperarlo al abrir). No hay temperatura en los datos: confirma el confort antes de aplicarlo.`
      break
    }
    case 'chiller_early_stop': {
      const cutoff = Math.max(0, close - params.hours!)
      annualKwh = annualize * sum(chillers.map(({ id }) =>
        sumRecent([id], () => [[cutoff, close]])))
      assumption = `Se apagan los enfriadores a las ${clock(cutoff)}. Se descuenta el consumo registrado entre esa hora y el cierre a las ${clock(close)}.`
      break
    }
    case 'lights_off_hours': {
      const cutoff = Math.max(0, close - params.hours!)
      annualKwh = annualize * sumRecent(['tg-tr1'], () => [[cutoff, 24], [0, Math.min(cutoff, open)]])
      assumption = `Se estima el apagado del tablero de iluminación desde las ${clock(cutoff)} hasta la apertura, a las ${clock(open)}. Confirma qué luces deben quedar prendidas por seguridad.`
      break
    }
    case 'night_baseload_cut': {
      const percent = params.percent ?? params.pct!
      annualKwh = annualize * (percent / 100) * sumRecent(MAIN_FEEDS, () => [[0, open], [close, 24]])
      assumption = `Se reduce ${number(percent, 2)} % del consumo medido con la tienda cerrada (${clock(close)} a ${clock(open)}). El porcentaje supone cargas que se pueden desconectar.`
      break
    }
    case 'peak_shave': {
      const requestedKw = params.kw!
      let measuredPeak = 0
      for (let index = 0; index < hourly.hours; index++) {
        measuredPeak = Math.max(measuredPeak, totalKw(hourly, MAIN_FEEDS, index) ?? 0)
      }
      peakKwReduction = Math.min(requestedKw, measuredPeak)
      annualPEN = peakKwReduction * pricePerKwPeakPENmonth * 12
      assumption = `El máximo horario medido fue ${power(measuredPeak)}. El cálculo supone que la reducción indicada se logra en el máximo facturable de cada mes. Se mueve consumo a otra hora y se conservan los kWh. Valídalo con la demanda del recibo y mediciones de 15 minutos.`
      break
    }
    case 'power_factor_fix': {
      annualPEN = bills.length ? sum(bills.map((bill) => bill.reactiveExcessPEN)) * 12 / bills.length : 0
      assumption = bills.length
        ? `Se elimina el recargo por energía reactiva. Se anualiza el promedio de ${bills.length} recibos. Falta descontar la inversión y el mantenimiento.`
        : 'Faltan recibos con los que estimar el recargo por energía reactiva.'
      break
    }
  }

  annualPEN += annualKwh * marginalPricePerKwhPEN
  const savings = annualPEN > 0
    ? `Podrías ahorrar unos ${soles(annualPEN)} al año, sin IGV, si logras ${actionLabels[action]}.`
    : 'El escenario no muestra ahorro con las lecturas y los precios disponibles.'
  const energyNote = annualKwh > 0 ? ` Evitarías aproximadamente ${energy(annualKwh)} al año.` : ''
  const peakNote = peakKwReduction > 0 ? ` La reducción estimada del pico es de ${power(peakKwReduction)}.` : ''
  const assumptions = [assumption]
  if (action !== 'peak_shave' && action !== 'power_factor_fix') assumptions.push(
    `Se proyecta el periodo horario a 365 días al precio marginal de ${soles(marginalPricePerKwhPEN, 4)} por kWh. Se omiten huecos y solo se valora el ahorro de energía; la demanda facturada requiere otra validación.`,
  )
  if (action === 'peak_shave') assumptions.push(
    `Se aplica el precio de ${soles(pricePerKwPeakPENmonth, 2)} por kW al mes durante 12 meses.`,
  )
  return { action, params, annualPEN, annualKwh, peakKwReduction, summary: savings + energyNote + peakNote, assumptions }
}
