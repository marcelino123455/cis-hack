import type { HourlyData } from '../../shared/types.js'

export const HOUR_MS = 3_600_000
export const LIMA_OFFSET_MS = -5 * HOUR_MS
export const MAIN_FEEDS = ['tg-tr1', 'tg-tr2', 'tge']

/** La marca de inicio trasladada a la hora civil de Lima, para usar con los métodos UTC de Date. */
export function limaStart(hourly: HourlyData) {
  return Date.parse(hourly.startISO) + LIMA_OFFSET_MS
}

export function totalKw(hourly: HourlyData, ids: string[], index: number): number | null {
  if (ids.length === 0) return null
  let sum = 0
  for (const id of ids) {
    const kw = hourly.kw[id]?.[index]
    if (kw == null) return null
    sum += kw
  }
  return sum
}

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
/** Convención de Vatio: coma decimal y espacio entre miles (igual que los textos de los hallazgos y la UI). */
export const number = (value: number, decimals = 0) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: decimals, useGrouping: true }).formatToParts(value)
    .map(({ type, value: part }) => (type === 'group' ? '\u00a0' : type === 'decimal' ? ',' : part))
    .join('')

export const soles = (value: number, decimals = 0) => 'S/\u00a0' + number(value, decimals)
export const energy = (value: number) => value >= 1000 ? `${number(value / 1000, 1)} MWh` : `${number(value, 1)} kWh`
export const power = (value: number) => `${number(value, 1)} kW`
export const clock = (hour: number) => {
  const minutes = Math.round(hour * 60)
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
