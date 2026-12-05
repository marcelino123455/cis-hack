/**
 * Contrato del módulo BI (ruta /bi). Separado de types.ts para poder quitarlo sin tocar el resto.
 *   POST /api/bi/chart  { prompt } | { spec }  →  BiChartResponse
 */

export type BiMetric = 'kw' | 'kwh' | 'pen'
/** Eje X: horas del periodo, días, meses, hora del día (perfil promedio 0–23) o un total por equipo. */
export type BiGroupBy = 'hour' | 'day' | 'month' | 'hourOfDay' | 'equipment'
export type BiDays = 'all' | 'weekday' | 'weekend'

export interface BiChartSpec {
  title: string
  equipmentIds: string[]          // 1–6 IDs del catálogo
  metric: BiMetric                // kW promedio · kWh sumados · S/ estimados al precio de cada mes
  groupBy: BiGroupBy
  startDate?: string              // AAAA-MM-DD (incluida). Por defecto, inicio de los datos
  endDate?: string                // AAAA-MM-DD (incluida). Por defecto, fin de los datos
  fromHour?: number               // 0–23, incluida
  toHour?: number                 // 1–24, excluida
  days?: BiDays
}

export interface BiSeries { id: string; label: string; group: string; values: (number | null)[] }

export interface BiChart {
  spec: BiChartSpec
  kind: 'line' | 'bar'
  unit: string                    // 'kW' | 'kWh' | 'S/'
  labels: string[]                // eje X
  series: BiSeries[]
  totals: { id: string; label: string; value: number }[]   // total (o promedio para kW) por serie
  note: string                    // una frase en lenguaje simple
  /** Gráfico armado a partir de los hallazgos (no de las mediciones). */
  fixed?: boolean
  /** Opciones para que un gráfico cuente una idea (gráficos de hallazgos). */
  stacked?: boolean                                   // áreas o barras apiladas
  bands?: { from: string; to: string; label: string }[] // franja sombreada entre dos etiquetas del eje X (incluidas)
  refLine?: { value: number; label: string }          // línea horizontal de referencia (meta, límite)
  yMin?: number                                       // eje Y desde este valor (zoom)
}

export interface BiChartResponse {
  chart: BiChart
  source: 'ia' | 'reglas'         // quién interpretó el pedido
  explanation?: string            // texto breve de la IA (si respondió)
}
