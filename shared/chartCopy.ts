import type { BiChart } from './bi.js'

export const MEASURED_COST_TITLE = 'Costo estimado de la energía medida'
export const MEASURED_COST_NOTE = 'Es lo que cuesta la energía que miden los medidores (≈ 82 % de la electricidad facturada), no el total del recibo.'

/** También corrige el rótulo de los gráficos guardados antes de que el servidor incluyera el aviso. */
export function measuredCostCopy(chart: BiChart): BiChart {
  if (chart.fixed || chart.spec.metric !== 'pen') return chart
  const prefix = `${MEASURED_COST_TITLE} · `
  const ranking = chart.spec.groupBy === 'equipment'
  const hasCostLabel = (label: string) => ranking ? label === MEASURED_COST_TITLE : label.startsWith(prefix)
  if (chart.spec.title === MEASURED_COST_TITLE && chart.note.includes(MEASURED_COST_NOTE)
    && chart.series.every(({ label }) => hasCostLabel(label))) return chart
  return {
    ...chart,
    spec: { ...chart.spec, title: MEASURED_COST_TITLE },
    series: chart.series.map((series) => hasCostLabel(series.label) ? series : {
      ...series, label: ranking ? MEASURED_COST_TITLE : prefix + series.label,
    }),
    note: chart.note.includes(MEASURED_COST_NOTE) ? chart.note : [chart.note, MEASURED_COST_NOTE].filter(Boolean).join(' '),
  }
}
