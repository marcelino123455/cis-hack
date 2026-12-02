/** Gráficos del BI. Criterios (guía de visualización):
 *  Los colores identifican equipos. Los gráficos muestran el patrón y la tabla contiene las cifras exactas. */
import { useMemo, useState } from 'react'
import type { BiChart as Chart, BiSeries } from '@shared/bi'
import { GROUP_COLOR, fmtNum, fmtPEN } from '../theme'
import { niceMax, useElementWidth } from '../ui/hud/kit'

const CATEGORICAL = [
  'var(--color-volt)', 'var(--color-cool)', 'var(--color-zeia-blue)',
  'var(--color-emerg)', 'var(--color-warn)', 'var(--color-ink-2)',
]
const GRID_LINE = 'rgb(31 41 46 / 0.12)'

/** Color por serie: el del grupo del equipo si no se repite (coherente con el 3D); si se repite, paleta categórica. */
export function seriesColors(series: BiSeries[]): string[] {
  const groups = series.map((s) => s.group)
  const unique = new Set(groups).size === groups.length && groups.every((g) => GROUP_COLOR[g] && g !== 'supply')
  return series.map((s, i) => (unique ? GROUP_COLOR[s.group] : CATEGORICAL[i % CATEGORICAL.length]))
}

export const fmtValue = (v: number | null | undefined, unit: string) =>
  v == null ? '—' : unit === 'S/' ? fmtPEN(v) : `${fmtNum(v, Math.abs(v) < 10 ? 1 : 0)} ${unit}`

const axis = (v: number, unit: string) => {
  const big = unit !== 'S/' && v >= 1000
  const n = big ? v / 1000 : v
  return (unit === 'S/' && v >= 1000 ? `${fmtNum(v / 1000, v % 1000 ? 1 : 0)} mil` : fmtNum(n, n < 10 && n % 1 ? 1 : 0)) + (big ? ' mil' : '')
}

/** Nombre corto para etiquetas directas. */
export const shortName = (label: string) => label
  .replace('Tablero general de aire acondicionado', 'Aire acondicionado')
  .replace('Tablero general de iluminación', 'Iluminación')
  .replace('Tablero general de emergencia', 'Emergencia')
  .replace('Iluminación · ', '').replace('Bombas de agua helada · ', 'Bombas ')
  .replace('Unidad manejadora de aire', 'Ventilador de aire')
  .replace(/^Chiller /, 'Enfriador ')

/* ─────────────── Ranking horizontal ─────────────── */
type EquipmentHref = (id: string) => string

function Ranking({ chart, equipmentHref }: { chart: Chart; equipmentHref?: EquipmentHref }) {
  const rows = chart.totals.filter((_, index) => chart.series[0].values[index] != null).sort((a, b) => b.value - a.value)
  const max = Math.max(1, ...rows.map((row) => row.value))
  return (
    <ol className="bi-ranking" aria-label={chart.spec.title}>
      {rows.slice(0, 3).map((row, index) => {
        const content = <>
          <span className="bi-rank-label">{shortName(row.label)}</span>
          <span className="bi-rank-value">{fmtValue(row.value, chart.unit)}</span>
          <span className="bi-rank-track" aria-hidden="true">
            <span style={{ width: `${Math.max(0, row.value / max) * 100}%`, background: index === 0 ? 'var(--color-volt)' : 'var(--color-ink-3)' }} />
          </span>
        </>
        return <li key={row.id}>
          {equipmentHref ? <a href={equipmentHref(row.id)} title="Ver este equipo en el edificio">{content}</a> : <div>{content}</div>}
        </li>
      })}
    </ol>
  )
}

export function BiChart({ chart, height = 248, highlightLabel, equipmentHref }: {
  chart: Chart; height?: number; highlightLabel?: string; equipmentHref?: EquipmentHref
}) {
  if (!chart.series.some((series) => series.values.some((value) => value != null))) {
    return <p className="py-10 text-center text-[13px] text-ink-3">No hay lecturas para este periodo.</p>
  }
  if (chart.spec.groupBy === 'equipment' && chart.series.length === 1) return <Ranking chart={chart} equipmentHref={equipmentHref} />
  return <XYChart key={`${chart.spec.startDate}-${chart.spec.endDate}-${chart.spec.groupBy}`} chart={chart} height={height} highlightLabel={highlightLabel} />
}

function XYChart({ chart, height, highlightLabel }: { chart: Chart; height: number; highlightLabel?: string }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const colors = seriesColors(chart.series)
  const isBar = chart.kind === 'bar'
  const isLine = !isBar
  const pad = { l: 69, r: 14, t: 28, b: 24 }
  const w = width, h = height
  const iw = Math.max(1, w - pad.l - pad.r), ih = h - pad.t - pad.b
  const n = chart.labels.length

  const max = useMemo(() => niceMax(Math.max(0, ...chart.series.flatMap((s) => s.values.map((v) => v ?? 0))) * 1.04), [chart])
  const y = (v: number) => pad.t + ih - (v / max) * ih
  const band = iw / Math.max(n, 1)
  const x = (i: number) => (isBar ? pad.l + band * i + band / 2 : pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw))
  const ticks = [0, 0.5, 1].map((t) => t * max)
  const highlighted = highlightLabel ? chart.labels.indexOf(highlightLabel) : -1
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))))

  const hourOfDay = chart.spec.groupBy === 'hourOfDay'
  const hx = (hour: number) => {
    const index = chart.labels.findIndex((label) => Number.parseInt(label, 10) === hour)
    return index < 0 ? null : x(index)
  }

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    const i = isBar ? Math.floor((px - pad.l) / band) : Math.round(((px - pad.l) / iw) * (n - 1))
    setHover(i >= 0 && i < n ? i : null)
  }
  const groupW = Math.min(band * 0.7, 18 * chart.series.length + 8)
  const barW = Math.max(3, (groupW - 2 * (chart.series.length - 1)) / chart.series.length)

  return (
    <div ref={ref} className="relative w-full select-none">
      {w > 0 && <svg width={w} height={h} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={chart.spec.title}>
        {hourOfDay && hx(10) != null && hx(21) != null && (
          <g>
            <rect x={hx(10)!} y={pad.t} width={hx(21)! - hx(10)! + iw / 23} height={ih} fill="rgb(31 41 46 / 0.04)" />
            {w >= 380 && <text x={(hx(10)! + hx(21)!) / 2} y={pad.t - 8} textAnchor="middle" className="fill-ink-2 text-[13px]">Tienda abierta</text>}
          </g>
        )}
        {highlighted >= 0 && isBar && (
          <rect x={pad.l + band * highlighted + 2} y={pad.t - 2} width={Math.max(0, band - 4)} height={ih + 6}
            rx={6} fill="rgb(8 145 178 / 0.08)" />
        )}

        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} stroke={GRID_LINE} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="num fill-ink-3 text-[13px]">{hover == null ? axis(t, chart.unit) : null}</text>
          </g>
        ))}
        <text x={pad.l - 8} y={pad.t - 8} textAnchor="end" className="fill-ink-3 text-[13px]">{chart.unit}</text>
        {chart.labels.map((label, index) => {
          const active = index === highlighted
          const closeToHighlight = highlighted >= 0 && Math.abs(x(index) - x(highlighted)) < 50
          if (!active && (index % every !== 0 || closeToHighlight)) return null
          const month = chart.spec.groupBy === 'month' && chart.labels.length <= 12
          const anchor = x(index) > w - 34 ? 'end' : 'middle'
          return <text key={index} x={x(index)} y={h - 8} textAnchor={anchor}
            className={active ? 'fill-volt-dim text-[13px] font-semibold' : 'fill-ink-3 text-[13px]'}>
            {month ? label.split(' ')[0] : label}
          </text>
        })}

        {hover != null && isLine && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--color-line-strong)" />}
        {hover != null && isBar && <rect x={pad.l + band * hover + 2} y={pad.t} width={Math.max(0, band - 4)} height={ih} rx={6} fill="rgb(31 41 46 / 0.05)" />}

        {chart.series.map((s, si) => {
          if (isBar) {
            return s.values.map((v, i) => v == null ? null : (
              <path key={`${si}-${i}`}
                d={roundedTop(x(i) - groupW / 2 + si * (barW + 2), y(v), barW, pad.t + ih - y(v), Math.min(4, barW / 2))}
                fill={colors[si]} opacity={(hover ?? (highlighted < 0 ? i : highlighted)) === i ? 1 : 0.78} />
            ))
          }
          const runs: string[] = []
          let cur = ''
          s.values.forEach((v, i) => {
            if (v == null) { if (cur) runs.push(cur); cur = ''; return }
            cur += `${cur ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
          })
          if (cur) runs.push(cur)
          return (
            <g key={s.id}>
              {runs.map((d, k) => <path key={k} d={d} fill="none" stroke={colors[si]} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />)}
              {hover != null && s.values[hover] != null && (
                <circle cx={x(hover)} cy={y(s.values[hover]!)} r={4} fill={colors[si]} stroke="var(--color-bg)" strokeWidth={2} />
              )}
            </g>
          )
        })}

      </svg>}

      {hover != null && (
        <div className="pointer-events-none absolute top-1 z-10 w-[min(235px,100%)] rounded-[10px] border border-line bg-panel-solid px-3 py-2 text-[13px] shadow-[0_6px_18px_rgb(31_41_46_/_0.18)]"
          style={{ left: Math.min(Math.max(x(hover) + 14, 0), Math.max(0, w - 235)) }}>
          <div className="mb-1.5 text-ink-3">{chart.labels[hover]}</div>
          {chart.series.map((s, si) => ({ s, si, v: s.values[hover] })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1)).slice(0, 3).map(({ s, si, v }) => (
            <div key={s.id} className="flex items-center justify-between gap-4 py-0.5 text-ink-2">
              <span className="flex min-w-0 items-center gap-1.5 break-words"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colors[si] }} />{shortName(s.label)}</span>
              <span className="num shrink-0 text-ink">{fmtValue(v, chart.unit)}</span>
            </div>
          ))}
        </div>
      )}

      {chart.series.length > 1 && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2" aria-label="Leyenda">
          {chart.series.map((s, si) => (
            <span key={s.id} className="flex min-w-0 items-center gap-1.5 break-words"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colors[si] }} />{shortName(s.label)}</span>
          ))}
        </div>
      )}
    </div>
  )
}

function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  if (h <= r) return `M${x},${y + h}V${y}H${x + w}V${y + h}Z`
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

/* ─────────────── Tabla accesible ─────────────── */
export function BiTable({ chart, equipmentHref }: { chart: Chart; equipmentHref?: EquipmentHref }) {
  const ranking = chart.spec.groupBy === 'equipment' && equipmentHref
  return (
    <div className="max-h-[260px] overflow-auto rounded-[10px] border border-line">
      <table className="w-full text-[13px]">
        <thead className="sticky top-0 bg-panel-solid">
          <tr>
            <th className="px-3 py-2 text-left font-medium text-ink-3">{chart.spec.groupBy === 'equipment' ? 'Equipo' : 'Periodo'}</th>
            {chart.series.map((s) => <th key={s.id} className="px-3 py-2 text-right font-medium text-ink-3">{shortName(s.label)}</th>)}
          </tr>
        </thead>
        <tbody>
          {chart.labels.map((l, i) => (
            <tr key={i} className="border-t border-line">
              <td className="px-3 py-1.5 text-ink-2">{ranking
                ? <a className="bi-building-link" href={ranking(chart.totals[i].id)}>{shortName(l)}</a>
                : shortName(l)}</td>
              {chart.series.map((s) => <td key={s.id} className="num px-3 py-1.5 text-right text-ink">{fmtValue(s.values[i], chart.unit)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
