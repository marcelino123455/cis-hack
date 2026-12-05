/** Reparte hasta cinco etiquetas y reserva espacio para el mes elegido. */
export function tickIndices(count: number, available: number, spacing: number, selected = -1): number[] {
  const limit = Math.min(count, 5, Math.max(1, Math.floor(available / spacing)))
  if (limit === 0) return []
  if (limit === 1) return [selected >= 0 ? selected : 0]

  const step = (count - 1) / (limit - 1)
  const ticks = Array.from({ length: limit }, (_, i) => Math.round(i * step))
  if (selected < 0 || ticks.includes(selected)) return ticks

  const nearest = ticks.reduce((best, tick) =>
    Math.abs(tick - selected) < Math.abs(best - selected) ? tick : best)
  return ticks.flatMap((tick) =>
    tick === nearest ? [selected] : Math.abs(tick - selected) >= step * 0.75 ? [tick] : [])
}
