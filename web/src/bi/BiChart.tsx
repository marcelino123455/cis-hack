/** Gráficos del BI. Criterios (guía de visualización):
 *  marcas finas, cuadrícula en línea fina sólida, sin rellenos ni brillos; etiqueta directa al final de cada línea;
 *  color = identidad del equipo (mismos colores que el edificio 3D); contexto humano (horario de tienda, hora punta);
 *  rankings como barras horizontales ordenadas con el mayor resaltado; tabla accesible como alternativa. */
import { useMemo, useState } from 'react'
import type { BiChart as Chart, BiSeries } from '@shared/bi'
import { GROUP_COLOR, fmtNum } from '../theme'
import { niceMax, useElementWidth } from '../ui/hud/kit'

/** Paleta categórica validada para fondo oscuro (orden fijo, apta para daltonismo en pares adyacentes). */
const CATEGORICAL = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#9887ef']
const MUTED = 'rgba(170,180,195,0.28)'

/** Color por serie: el del grupo del equipo si no se repite (coherente con el 3D); si se repite, paleta categórica. */
export function seriesColors(series: BiSeries[]): string[] {
  const groups = series.map((s) => s.group)
  const unique = new Set(groups).size === groups.length && groups.every((g) => GROUP_COLOR[g] && g !== 'supply')
  return series.map((s, i) => (unique ? GROUP_COLOR[s.group] : CATEGORICAL[i % CATEGORICAL.length]))
}

export const fmtValue = (v: number | null | undefined, unit: string) =>
  v == null ? '—' : unit === 'S/' ? `S/ ${fmtNum(Math.round(v))}` : `${fmtNum(v, Math.abs(v) < 10 ? 1 : 0)} ${unit}`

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
  .replace('Unidad manejadora de aire', 'UMA')

/* ─────────────── Ranking horizontal ─────────────── */
function Ranking({ chart }: { chart: Chart }) {
  const rows = chart.labels.map((l, i) => ({ label: shortName(l), value: chart.series[0].values[i] ?? 0 }))
    .sort((a, b) => b.value - a.value)
  const max = Math.max(...rows.map((r) => r.value), 1)
  const total = rows.reduce((a, r) => a + r.value, 0)
  return (
    <ol className="flex flex-col gap-2.5" aria-label={chart.spec.title}>
      {rows.map((r, i) => (
        <li key={r.label} className="grid grid-cols-[minmax(92px,32%)_1fr_auto] items-center gap-3 text-[13px]">
          <span className={i === 0 ? 'font-medium text-ink' : 'text-ink-2'}>{r.label}</span>
          <span className="relative h-2.5 overflow-hidden rounded-full bg-white/[0.04]">
            <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500"
              style={{ width: `${(r.value / max) * 100}%`, background: i === 0 ? 'var(--color-volt)' : MUTED }} />
          </span>
          <span className="num w-[108px] text-right">
            <span className={i === 0 ? 'text-ink' : 'text-ink-2'}>{fmtValue(r.value, chart.unit)}</span>
            <span className="ml-1.5 text-[11px] text-ink-3">{fmtNum((r.value / total) * 100)} %</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/* ─────────────── Líneas y barras verticales ─────────────── */
export function BiChart({ chart, height = 248 }: { chart: Chart; height?: number }) {
  if (chart.spec.groupBy === 'equipment' && chart.series.length === 1) return <Ranking chart={chart} />
  return <XYChart chart={chart} height={height} />
}

function XYChart({ chart, height }: { chart: Chart; height: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const colors = seriesColors(chart.series)
  const isBar = chart.kind === 'bar'
  const isLine = !isBar
  const directLabels = isLine && chart.series.length <= 4
  const labelW = directLabels ? 104 : 0
  const pad = { l: 40, r: 10 + labelW, t: 22, b: 26 }
  const w = Math.max(width, 240), h = height
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b
  const n = chart.labels.length

  const max = useMemo(() => niceMax(Math.max(0, ...chart.series.flatMap((s) => s.values.map((v) => v ?? 0))) * 1.04), [chart])
  const y = (v: number) => pad.t + ih - (v / max) * ih
  const band = iw / Math.max(n, 1)
  const x = (i: number) => (isBar ? pad.l + band * i + band / 2 : pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw))
  const ticks = [0, 0.5, 1].map((t) => t * max)
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 52))))

  // Contexto del día típico: tienda abierta (10–22 h) y hora punta (18–23 h)
  const hourOfDay = chart.spec.groupBy === 'hourOfDay'
  const hx = (hr: number) => { const i = chart.labels.findIndex((l) => Number(l.slice(0, 2)) === hr); return i < 0 ? null : x(i) }

  // Etiquetas directas al final de cada línea, separadas para que no choquen
  const ends = useMemo(() => {
    if (!directLabels) return []
    const items = chart.series.map((s, si) => {
      let i = s.values.length - 1
      while (i >= 0 && s.values[i] == null) i--
      return { si, label: shortName(s.label), v: i >= 0 ? s.values[i]! : 0, py: i >= 0 ? y(s.values[i]!) : pad.t + ih }
    }).sort((a, b) => a.py - b.py)
    for (let k = 1; k < items.length; k++) if (items[k].py - items[k - 1].py < 26) items[k].py = items[k - 1].py + 26
    return items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, directLabels, ih, max])

  // Máximo del gráfico (una sola anotación, la que importa)
  const peak = useMemo(() => {
    let best = { si: 0, i: -1, v: -Infinity }
    chart.series.forEach((s, si) => s.values.forEach((v, i) => { if (v != null && v > best.v) best = { si, i, v } }))
    return best.i < 0 ? null : best
  }, [chart])

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    const i = isBar ? Math.floor((px - pad.l) / band) : Math.round(((px - pad.l) / iw) * (n - 1))
    setHover(i >= 0 && i < n ? i : null)
  }
  const groupW = Math.min(band * 0.7, 18 * chart.series.length + 8)
  const barW = Math.max(3, (groupW - 2 * (chart.series.length - 1)) / chart.series.length)

  return (
    <div ref={ref} className="relative w-full select-none">
      <svg width={w} height={h} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={chart.spec.title}>
        {hourOfDay && hx(10) != null && hx(21) != null && (
          <g>
            <rect x={hx(10)!} y={pad.t} width={hx(21)! - hx(10)! + iw / 23} height={ih} fill="rgba(255,255,255,0.025)" />
            <text x={hx(10)! + 6} y={pad.t - 8} className="fill-ink-3 text-[10.5px]">Tienda abierta</text>
          </g>
        )}
        {hourOfDay && hx(18) != null && (
          <g>
            <line x1={hx(18)!} x2={hx(18)!} y1={pad.t} y2={pad.t + ih} stroke="rgba(255,185,56,0.35)" />
            <text x={hx(18)! + 4} y={pad.t + 12} className="fill-warn text-[10.5px]" opacity={0.85}>hora punta</text>
          </g>
        )}

        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.06)'} />
            <text x={pad.l - 8} y={y(t) + 3.5} textAnchor="end" className="num fill-ink-3 text-[10.5px]">{axis(t, chart.unit)}</text>
          </g>
        ))}
        <text x={pad.l - 8} y={pad.t - 8} textAnchor="end" className="fill-ink-3 text-[10.5px]">{chart.unit}</text>
        {chart.labels.map((l, i) => (i % every === 0) && (
          <text key={i} x={x(i)} y={h - 8} textAnchor="middle" className="num fill-ink-3 text-[10.5px]">{l}</text>
        ))}

        {hover != null && isLine && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="rgba(255,255,255,0.16)" />}
        {hover != null && isBar && <rect x={pad.l + band * hover + 2} y={pad.t} width={band - 4} height={ih} rx={6} fill="rgba(255,255,255,0.035)" />}

        {chart.series.map((s, si) => {
          if (isBar) {
            return s.values.map((v, i) => v == null ? null : (
              <path key={`${si}-${i}`}
                d={roundedTop(x(i) - groupW / 2 + si * (barW + 2), y(v), barW, pad.t + ih - y(v), Math.min(4, barW / 2))}
                fill={colors[si]} opacity={hover == null || hover === i ? 1 : 0.5} />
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

        {peak && hover == null && (
          <g>
            <circle cx={isBar ? x(peak.i) - groupW / 2 + peak.si * (barW + 2) + barW / 2 : x(peak.i)} cy={y(peak.v)} r={isBar ? 0 : 3} fill={colors[peak.si]} />
            <text x={Math.min(x(peak.i), pad.l + iw - 60)} y={y(peak.v) - 8} textAnchor="middle" className="num fill-ink-2 text-[10.5px]">
              máx {fmtValue(peak.v, chart.unit)}
            </text>
          </g>
        )}

        {ends.map((e) => (
          <g key={e.si}>
            <circle cx={pad.l + iw + 8} cy={e.py} r={3} fill={colors[e.si]} />
            <text x={pad.l + iw + 15} y={e.py - 2} className="fill-ink text-[11px]">{e.label}</text>
            <text x={pad.l + iw + 15} y={e.py + 10} className="num fill-ink-3 text-[10.5px]">{fmtValue(e.v, chart.unit)}</text>
          </g>
        ))}
      </svg>

      {hover != null && (
        <div className="pointer-events-none absolute top-1 z-10 min-w-[170px] rounded-[10px] border border-line bg-panel-solid/95 px-3 py-2 text-[12px] shadow-xl"
          style={{ left: Math.min(Math.max(x(hover) + 14, 0), w - 200) }}>
          <div className="mb-1.5 text-ink-3">{chart.labels[hover]}</div>
          {chart.series.map((s, si) => ({ s, si, v: s.values[hover] })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1)).map(({ s, si, v }) => (
            <div key={s.id} className="flex items-center justify-between gap-4 py-0.5 text-ink-2">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: colors[si] }} />{shortName(s.label)}</span>
              <span className="num text-ink">{fmtValue(v, chart.unit)}</span>
            </div>
          ))}
        </div>
      )}

      {chart.series.length > 1 && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2" aria-label="Leyenda">
          {chart.series.map((s, si) => (
            <span key={s.id} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: colors[si] }} />{shortName(s.label)}</span>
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
export function BiTable({ chart }: { chart: Chart }) {
  return (
    <div className="max-h-[260px] overflow-auto rounded-[10px] border border-line">
      <table className="w-full text-[12.5px]">
        <thead className="sticky top-0 bg-panel-solid">
          <tr>
            <th className="px-3 py-2 text-left font-medium text-ink-3">{chart.spec.groupBy === 'equipment' ? 'Equipo' : 'Periodo'}</th>
            {chart.series.map((s) => <th key={s.id} className="px-3 py-2 text-right font-medium text-ink-3">{shortName(s.label)}</th>)}
          </tr>
        </thead>
        <tbody>
          {chart.labels.map((l, i) => (
            <tr key={i} className="border-t border-line">
              <td className="px-3 py-1.5 text-ink-2">{shortName(l)}</td>
              {chart.series.map((s) => <td key={s.id} className="num px-3 py-1.5 text-right text-ink">{fmtValue(s.values[i], chart.unit)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
