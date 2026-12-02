/** Paleta compartida UI + 3D. Rampa de calor: bajo consumo (frío) → alto (rojo). */
export const HEAT_STOPS: [number, string][] = [
  [0.0, '#1d3a8a'],
  [0.22, '#1f8fb8'],
  [0.45, '#35d6a0'],
  [0.65, '#c8f33c'],
  [0.82, '#ffb938'],
  [1.0, '#ff4d5e'],
]

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]

/** t en [0,1] → color CSS 'rgb(r,g,b)'. */
export function heat(t: number): string {
  const x = Math.min(1, Math.max(0, t))
  for (let i = 1; i < HEAT_STOPS.length; i++) {
    const [t1, c1] = HEAT_STOPS[i]
    if (x <= t1) {
      const [t0, c0] = HEAT_STOPS[i - 1]
      const k = (x - t0) / (t1 - t0)
      const a = hex(c0), b = hex(c1)
      return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(',')})`
    }
  }
  return HEAT_STOPS[HEAT_STOPS.length - 1][1]
}

/** Igual que heat() pero devuelve '#rrggbb' (útil para THREE.Color). */
export function heatHex(t: number): string {
  const [r, g, b] = heat(t).match(/\d+/g)!.map(Number)
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}

export const GROUP_COLOR: Record<string, string> = {
  hvac: '#5eb6ff',
  lighting: '#ffd166',
  emergency: '#c084fc',
  supply: '#9aa6b8',
}

/** Formato de la guía (docs/07 §3): 'S/ 12 345', decimales con coma, miles con espacio fino, '44 mil' / '1,3 M' en compacto.
 *  (el locale es-PE de Intl da '12,345' y '44.1 k', que no es lo que queremos mostrar). */
const grouped = (n: number, min: number, max: number) => {
  const s = new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: false }).format(Math.abs(n))
  const [int, dec] = s.split('.')
  const out = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (dec ? ',' + dec : '')
  return (n < 0 && Number(s) !== 0 ? '−' : '') + out
}
export const fmtPEN = (n: number, compact = false) =>
  'S/ ' + (compact && Math.abs(n) >= 1e6
    ? grouped(n / 1e6, 0, 1) + ' M'
    : compact && Math.abs(n) >= 10000
      ? grouped(n / 1e3, 0, 0) + ' mil'
      : grouped(Math.round(n), 0, 0))
export const fmtNum = (n: number, d = 0) => grouped(n, d, d)
export const fmtKw = (n: number) => `${fmtNum(n, n < 10 ? 1 : 0)} kW`
export const fmtKwh = (n: number) => (Math.abs(n) >= 1000 ? `${fmtNum(n / 1000, 1)} MWh` : `${fmtNum(n)} kWh`)
export const fmtHour = (h: number) => {
  const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60)
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}
