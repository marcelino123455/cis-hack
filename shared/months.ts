/**
 * Mes como eje común de TODA la interfaz (edificio 3D, unifilar, tablero /bi, chat y voz).
 *
 *  - `month = null`  → «todo el periodo» (promedio de abril a setiembre; es lo que había antes).
 *  - `month = '2026-07'` → el día típico de ese mes, enlazado con SU recibo (precio, pico, total).
 *
 * Funciones puras (sin React ni red) para que las usen la web y el servidor.
 * `buildMonthProfiles(hourly, null)` reproduce `profiles.json` (lo comprueba server/test/months.test.ts).
 */
import type { Bill, DayProfile, HourlyData, Profiles } from './types.js'

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
export const isMonthKey = (m: unknown): m is string => typeof m === 'string' && MONTH_RE.test(m)

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic']
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']
/** 'abr' */
export const monthShortLabel = (ym: string) => MONTHS_SHORT[Number(ym.slice(5, 7)) - 1] ?? ym
/** 'Abril' */
export const monthLongLabel = (ym: string) => {
  const n = MONTHS_LONG[Number(ym.slice(5, 7)) - 1] ?? ym
  return n[0].toUpperCase() + n.slice(1)
}

/** Lo que dice el recibo de un mes (todo SIN IGV salvo `billWithIgvPEN`). */
export interface MonthFacts {
  month: string                    // '2026-07'
  /** Recibo del mes, todo incluido (USD convertido al tipo de cambio de referencia), sin IGV. */
  billPEN: number
  billWithIgvPEN: number
  /** Energía facturada por la concesionaria (BRG), MWh. */
  energyMWh: number
  hpMWh: number
  hfpMWh: number
  /** Precio de la energía facturado ese mes (US$/MWh). */
  energyPriceUSDperMWh: number
  /** S/ por kWh evitado en ese mes (misma fórmula que pipeline/prices.py), sin IGV. */
  marginalPENperKwh: number
  /** Mayor de las demandas máximas del mes (HP o HFP), kW. */
  maxDemandKw: number
  /** Demanda coincidente facturada en hora punta, kW. */
  coincidentDemandKw: number
  /** Cuándo ocurrió ESA demanda máxima `maxDemandKw` (la mayor entre hora punta y fuera de punta), '2026-04-15T10:15:00'. */
  maxDemandAt?: string
  /** Cuándo ocurrió la demanda máxima solo en hora punta ('2026-07-03T20:15:00'); no es la hora de `maxDemandKw` si el pico fue fuera de punta. */
  maxDemandHpAt?: string
}

const line = (b: Bill, concept: string) => b.lines.find((l) => l.concept === concept)

/**
 * Hechos por mes a partir de los recibos. `fx` = S/ por US$ (summary.money.fxPENperUSD).
 * Precio marginal = generación (US$/MWh × fx) + peajes secundarios AD15-MT y AD6-MT + LER + FISE (sin IGV, sin FOSE).
 */
export function monthFacts(bills: Bill[], fx: number): MonthFacts[] {
  return [...bills]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((b) => {
      const gen = ((b.energyPriceUSDperMWh ?? 0) * fx) / 1000
      const ad15 = (line(b, 'Peaje secundario AD15-MT')?.unitPrice ?? 0) / 100
      const ad6 = (line(b, 'Peaje secundario AD6-MT')?.unitPrice ?? 0) / 100
      const ler = (line(b, 'LER (electrificación rural)')?.unitPrice ?? 0) / 1000
      const fise = (line(b, 'FISE (inclusión social energética)')?.unitPrice ?? 0) / 100
      return {
        month: b.month,
        billPEN: b.totalAllInExIgvPEN ?? b.totalPEN + b.totalUSD * fx,
        billWithIgvPEN: b.totalAllInPEN,
        energyMWh: b.energyBrgMWh,
        hpMWh: b.energyHpMWh,
        hfpMWh: b.energyHfpMWh,
        energyPriceUSDperMWh: b.energyPriceUSDperMWh ?? 0,
        marginalPENperKwh: gen + ad15 + ad6 + ler + fise,
        maxDemandKw: Math.max(b.maxDemandHpKw, b.maxDemandHfpKw),
        coincidentDemandKw: b.coincidentDemandKw,
        maxDemandAt: b.maxDemandHpKw >= b.maxDemandHfpKw ? b.maxDemandHpAt : b.maxDemandHfpAt,
        maxDemandHpAt: b.maxDemandHpAt,
      }
    })
}

/** Hora de Lima del índice `i` de la serie horaria, como componentes (la serie ya está en hora local). */
function localClock(hourly: HourlyData) {
  // startISO = '2026-04-01T00:00:00-05:00' → se toman los componentes locales tal cual y se tratan como UTC (sin zonas).
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(hourly.startISO)
  if (!m) throw new Error(`startISO inválido: ${hourly.startISO}`)
  const t0 = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
  return (i: number) => new Date(t0 + i * 3_600_000)
}

/** Meses ('2026-04'…) que cubre la serie horaria, en orden. */
export function monthsOfHourly(hourly: HourlyData): string[] {
  const at = localClock(hourly)
  const out: string[] = []
  for (let i = 0; i < hourly.hours; i += 24) {
    const k = at(i).toISOString().slice(0, 7)
    if (out[out.length - 1] !== k) out.push(k)
  }
  return out
}

/** Primer día (incluido) y último (incluido) del mes en 'AAAA-MM-DD', para las consultas con startDate/endDate. */
export function monthRangeDates(month: string): { startDate: string; endDate: string } {
  const y = Number(month.slice(0, 4)), mo = Number(month.slice(5, 7))
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return { startDate: `${month}-01`, endDate: `${month}-${String(last).padStart(2, '0')}` }
}

const r2 = (x: number) => Math.round(x * 100) / 100

/** Percentil con interpolación lineal (igual que numpy.percentile por defecto). */
function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0
  const k = ((sorted.length - 1) * p) / 100
  const lo = Math.floor(k), hi = Math.ceil(k)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (k - lo)
}

/**
 * Día típico por equipo: promedio de cada hora del día (0–23), por separado laborables (lun–vie) y fines de semana.
 * `month` filtra a un mes ('2026-07'); `null` usa todo el periodo. p10/p90 son de los laborables.
 * Las horas sin dato (null/NaN) no cuentan; si una hora del día no tiene ningún dato, vale 0 (igual que el pipeline).
 */
export function buildMonthProfiles(hourly: HourlyData, month: string | null): Profiles {
  const at = localClock(hourly)
  const keep: number[] = []         // índices de hora que entran
  const hod: number[] = []          // hora del día de cada índice
  const wk: boolean[] = []          // laborable
  for (let i = 0; i < hourly.hours; i++) {
    const d = at(i)
    if (month && d.toISOString().slice(0, 7) !== month) continue
    keep.push(i)
    hod.push(d.getUTCHours())
    const dow = d.getUTCDay()       // 0 = domingo
    wk.push(dow >= 1 && dow <= 5)
  }
  const out: Profiles = {}
  for (const [id, series] of Object.entries(hourly.kw)) {
    const wd: number[][] = Array.from({ length: 24 }, () => [])
    const we: number[][] = Array.from({ length: 24 }, () => [])
    keep.forEach((i, j) => {
      const v = series[i]
      if (v === null || v === undefined || Number.isNaN(v)) return
      ;(wk[j] ? wd : we)[hod[j]].push(v)
    })
    const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0)
    const sorted = wd.map((a) => [...a].sort((x, y) => x - y))
    const p: DayProfile = {
      weekday: wd.map((a) => r2(mean(a))),
      weekend: we.map((a) => r2(mean(a))),
      p10: sorted.map((a) => r2(percentile(a, 10))),
      p90: sorted.map((a) => r2(percentile(a, 90))),
    }
    out[id] = p
  }
  return out
}
