import { useId, useMemo, useState, type PointerEvent as RPE, type ReactNode } from 'react'
import type { FindingChart } from '@shared/types'
import { fmtKw, fmtNum, heat } from '../../theme'
import { cx, niceMax, smoothPath, useElementWidth } from './kit'
import { lerp24 } from './model'

/** 25 puntos (0..24 h) cerrando el día en círculo, para dibujar una curva continua. */
const wrap = (v: number[]): [number, number][] => Array.from({ length: 25 }, (_, i) => [i, v[i % 24] ?? 0])

const SERIES_COLOR: Record<string, string> = {
  now: '#dc2626',
  target: '#0b8f7c',
  reference: '#0891b2',
}
const FALLBACK = ['#046bd2', '#0b8f7c', '#0891b2', '#dc2626']

/* ═════════ Gráfico "hoy vs. propuesto" de un hallazgo ═════════ */
/** `zoom` = [desde, hasta] en horas: amplía esa franja con su propia escala vertical (para ver diferencias pequeñas). */
export function HourlyChart({ chart, height = 178, zoom, showHeader = true }: { chart: FindingChart; height?: number; zoom?: [number, number]; showHeader?: boolean }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const uid = useId().replace(/:/g, '')
  const [hover, setHover] = useState<number | null>(null)

  const [d0, d1] = zoom ?? [0, 24]
  const M = { l: 44, r: 12, t: 14, b: 26 }
  const W = Math.max(width, 160)
  const pw = W - M.l - M.r
  const ph = height - M.t - M.b

  // Puntos (hora, valor) de cada serie dentro del dominio
  const pts = useMemo(
    () => chart.series.map((s) => (zoom ? s.values.slice(d0, d1 + 1).map((v, i) => [d0 + i, v] as [number, number]) : wrap(s.values))),
    [chart, zoom, d0, d1],
  )
  const vals = pts.flatMap((p) => p.map(([, v]) => v))
  const lo = Math.min(...vals), hi = Math.max(1, ...vals)
  let yMin = 0, yMax = niceMax(hi * 1.06)
  if (zoom) {
    const pad = Math.max((hi - lo) * 0.35, hi * 0.01)
    const step = niceMax((hi - lo + pad * 2) / 2)
    yMin = Math.max(0, Math.floor((lo - pad) / step) * step)
    yMax = Math.ceil((hi + pad) / step) * step
    if (yMax <= yMin) yMax = yMin + step
  }
  const x = (h: number) => M.l + ((h - d0) / (d1 - d0)) * pw
  const y = (v: number) => M.t + ph - ((v - yMin) / (yMax - yMin)) * ph
  const colors = chart.series.map((s, i) => SERIES_COLOR[s.kind ?? ''] ?? FALLBACK[i % FALLBACK.length])

  const paths = useMemo(
    () => pts.map((p) => smoothPath(p.map(([h, v]) => [x(h), y(v)] as [number, number]))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pts, W, height, yMin, yMax],
  )
  const now = chart.series.find((s) => s.kind === 'now')
  const target = chart.series.find((s) => s.kind === 'target')
  const nowIdx = now ? chart.series.indexOf(now) : -1
  const targetIdx = target ? chart.series.indexOf(target) : -1
  const baseline = `L${x(d1)},${y(yMin)}L${x(d0)},${y(yMin)}Z`

  const onMove = (e: RPE<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const h = Math.round(d0 + ((px - M.l) / pw) * (d1 - d0))
    setHover(h < d0 || h > Math.min(d1, 23) ? (h > 23 && h <= d1 ? 23 : null) : h)
  }

  const isKvar = /kvar/i.test(chart.yLabel ?? '')
  const fmtVal = (v: number) => (isKvar ? fmtNum(Math.round(v)) : fmtKw(v))

  // Pocas marcas bien espaciadas en ambos ejes (≥ 12 px).
  const span = d1 - d0
  const ticks = zoom
    ? span <= 4
      ? [d0, Math.round((d0 + d1) / 2), d1]
      : [d0, Math.round(d0 + span / 3), Math.round(d0 + (2 * span) / 3), d1]
    : W < 240
      ? [0, 12, 24]
      : [0, 6, 12, 18, 24]
  const uniqueTicks = [...new Set(ticks)]
  const grid = [yMin, (yMin + yMax) / 2, yMax]
  const hs = chart.highlightHours
  const tipLeft = hover !== null ? x(hover) : 0
  const tipSide = tipLeft > W * 0.58 ? 'right' : 'left'

  return (
    <figure className="m-0">
      {showHeader && (
        <div className="mb-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium text-ink-2">
          {chart.series.map((s, i) => (
            <span key={s.label} className="inline-flex items-center gap-1.5">
              <span className="h-[3.5px] w-4 shrink-0 rounded-full" style={{ background: colors[i], opacity: s.kind === 'reference' ? 0.8 : 1 }} />
              {s.label}
            </span>
          ))}
          {now && target && (
            <span className="inline-flex items-center gap-1.5 text-volt">
              <span className="h-2.5 w-3.5 rounded-[3px] bg-[rgb(9_121_106/0.22)]" />
              Ahorro
            </span>
          )}
        </div>
      )}
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg
            width={W} height={height} viewBox={`0 0 ${W} ${height}`}
            role="img" aria-label="Uso de luz durante el día: situación actual frente a la propuesta"
            className="block touch-none overflow-visible"
            onPointerMove={onMove} onPointerLeave={() => setHover(null)}
          >
            <defs>
              <linearGradient id={`tg${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#0b8f7c" stopOpacity="0.18" />
                <stop offset="1" stopColor="#0b8f7c" stopOpacity="0" />
              </linearGradient>
              <linearGradient id={`ng${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#dc2626" stopOpacity="0.12" />
                <stop offset="1" stopColor="#dc2626" stopOpacity="0" />
              </linearGradient>
              {now && target && (
                <mask id={`m${uid}`}>
                  <rect width={W} height={height} fill="#000" />
                  <path d={`${paths[nowIdx]}${baseline}`} fill="#fff" />
                  <path d={`${paths[targetIdx]}${baseline}`} fill="#000" />
                </mask>
              )}
              <clipPath id={`c${uid}`}><rect x={M.l} y={M.t - 2} width={pw} height={ph + 4} /></clipPath>
            </defs>

            {/* Cuadrícula */}
            {grid.map((g, i) => (
              <g key={i}>
                <line x1={M.l} x2={W - M.r} y1={y(g)} y2={y(g)} stroke="rgb(31 41 46 / 0.12)" strokeDasharray={i === 0 ? undefined : '2 4'} />
                <text x={M.l - 8} y={y(g) + 4} textAnchor="end" className="num text-[13px]" fontSize="12" fill="var(--color-ink-3)">{fmtNum(Math.round(g))}</text>
              </g>
            ))}
            {uniqueTicks.map((t) => (
              <text key={t} x={x(t)} y={height - 4} textAnchor={t === d0 ? 'start' : t === d1 ? 'end' : 'middle'} className="num text-[13px]" fontSize="12" fill="var(--color-ink-3)">
                {String(t).padStart(2, '0')}h
              </text>
            ))}

            {/* Franja resaltada */}
            {hs && hs[1] > d0 && hs[0] < d1 && (
              <g>
                <rect x={x(Math.max(hs[0], d0))} y={M.t} width={x(Math.min(hs[1], d1)) - x(Math.max(hs[0], d0))} height={ph} fill="#0b8f7c" opacity="0.08" />
                {[hs[0], hs[1]].filter((h) => h >= d0 && h <= d1).map((h) => (
                  <line key={h} x1={x(h)} x2={x(h)} y1={M.t} y2={M.t + ph} stroke="#0b8f7c" strokeOpacity="0.4" strokeDasharray="3 3" />
                ))}
              </g>
            )}

            <g clipPath={`url(#c${uid})`}>
              {/* Ahorro entre las dos curvas */}
              {now && target && <rect x={M.l} y={M.t} width={pw} height={ph} fill="#0b8f7c" opacity={zoom ? 0.24 : 0.20} mask={`url(#m${uid})`} />}
              {nowIdx >= 0 && <path d={`${paths[nowIdx]}${baseline}`} fill={`url(#ng${uid})`} />}
              {targetIdx >= 0 && <path d={`${paths[targetIdx]}${baseline}`} fill={`url(#tg${uid})`} />}
              {chart.series.map((s, i) => (
                <path
                  key={s.label} d={paths[i]} fill="none" stroke={colors[i]}
                  strokeWidth={s.kind === 'target' ? 2.6 : 2.1} strokeLinecap="round" strokeLinejoin="round"
                  strokeDasharray={s.kind === 'reference' ? '4 4' : undefined}
                />
              ))}
            </g>
            {zoom && chart.series.map((_, i) => pts[i].map(([h, v]) => <circle key={`${i}-${h}`} cx={x(h)} cy={y(v)} r="2.6" fill="var(--color-panel-solid)" stroke={colors[i]} strokeWidth="1.6" />))}

            {/* Cursor */}
            {hover !== null && (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={M.t + ph} stroke="rgb(31 41 46 / 0.24)" />
                {chart.series.map((s, i) => (
                  <circle key={s.label} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r="4" fill="var(--color-panel-solid)" stroke={colors[i]} strokeWidth="2" />
                ))}
              </g>
            )}
            <rect x={M.l} y={0} width={pw} height={height} fill="transparent" />
          </svg>
        )}

        {hover !== null && width > 0 && (
          <div
            role="presentation"
            className="pointer-events-none absolute top-1 z-10 min-w-[148px] rounded-[12px] border border-line bg-panel-solid/95 px-3 py-2 text-[13px] shadow-[0_12px_28px_-10px_rgb(31_41_46/0.22)] backdrop-blur"
            style={tipSide === 'left' ? { left: tipLeft + 10 } : { right: W - tipLeft + 10 }}
          >
            <div className="num mb-1 text-[13px] font-medium text-ink-3">{String(hover).padStart(2, '0')}:00</div>
            {chart.series.map((s, i) => (
              <div key={s.label} className="flex items-center justify-between gap-3 leading-[1.5]">
                <span className="inline-flex max-w-[150px] items-center gap-1.5 truncate text-ink-2"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colors[i] }} />{s.label.replace(/\s*\(.*\)$/, '')}</span>
                <span className="num font-semibold text-ink">{fmtVal(s.values[hover] ?? 0)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  )
}

/* ═════════ Perfil del día con franja cerrada (tarjeta "tienda cerrada") ═════════ */
export function DayStrip({ values, open, close, height = 72 }: { values: number[]; open: number; close: number; height?: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const uid = useId().replace(/:/g, '')
  const W = Math.max(width, 120)
  const yMax = Math.max(1, ...values) * 1.08
  const x = (h: number) => (h / 24) * W
  const y = (v: number) => height - 20 - (v / yMax) * (height - 26)
  const d = smoothPath(wrap(values).map(([h, v]) => [x(h), y(v)] as [number, number]))
  const base = `L${x(24)},${y(0)}L${x(0)},${y(0)}Z`
  return (
    <div ref={ref} style={{ height }} className="relative">
      {width > 0 && (
        <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="block overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`d${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#046bd2" stopOpacity="0.18" />
              <stop offset="1" stopColor="#046bd2" stopOpacity="0.02" />
            </linearGradient>
            <clipPath id={`k${uid}`}>
              <rect x={0} y={0} width={x(open)} height={height - 18} />
              <rect x={x(close)} y={0} width={W - x(close)} height={height - 18} />
            </clipPath>
          </defs>
          <rect x={0} y={0} width={x(open)} height={height - 20} fill="#dc2626" opacity="0.08" />
          <rect x={x(close)} y={0} width={W - x(close)} height={height - 20} fill="#dc2626" opacity="0.08" />
          <path d={`${d}${base}`} fill={`url(#d${uid})`} />
          <path d={d} fill="none" stroke="#046bd2" strokeWidth="1.8" />
          <g clipPath={`url(#k${uid})`}>
            <path d={d} fill="none" stroke="#dc2626" strokeWidth="2.2" />
          </g>
          {[0, 12, 24].map((t) => (
            <text key={t} x={x(t)} y={height - 2} fontSize="12" className="num text-[13px]" fill="var(--color-ink-3)" textAnchor={t === 0 ? 'start' : t === 24 ? 'end' : 'middle'}>{String(t).padStart(2, '0')}h</text>
          ))}
        </svg>
      )}
    </div>
  )
}

/* ═════════ Sparkline del día con cursor (panel de equipo) ═════════ */
export function DaySpark({
  values, band, color, hour, onScrub, height = 92,
}: { values: number[]; band?: { lo: number[]; hi: number[] }; color: string; hour: number; onScrub?: (h: number) => void; height?: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const uid = useId().replace(/:/g, '')
  const [drag, setDrag] = useState(false)
  const W = Math.max(width, 120)
  const top = Math.max(1, ...values, ...(band?.hi ?? [])) * 1.1
  const x = (h: number) => (h / 24) * W
  const y = (v: number) => height - 20 - (v / top) * (height - 28)
  const d = smoothPath(wrap(values).map(([h, v]) => [x(h), y(v)] as [number, number]))
  const base = `L${x(24)},${y(0)}L${x(0)},${y(0)}Z`
  const bandPath = band
    ? `${smoothPath(wrap(band.hi).map(([h, v]) => [x(h), y(v)] as [number, number]))}${smoothPath(wrap(band.lo).map(([h, v]) => [x(h), y(v)] as [number, number]).reverse()).replace(/^M/, 'L')}Z`
    : ''
  const cur = lerp24(values, hour)
  const ticks = W < 220 ? [0, 12, 24] : [0, 6, 12, 18, 24]

  const setFrom = (e: RPE<HTMLDivElement>) => {
    if (!onScrub) return
    const r = e.currentTarget.getBoundingClientRect()
    onScrub(Math.min(23.99, Math.max(0, ((e.clientX - r.left) / r.width) * 24)))
  }
  return (
    <div
      ref={ref}
      style={{ height }}
      className={cx('relative select-none touch-none', onScrub && (drag ? 'cursor-grabbing' : 'cursor-ew-resize'))}
      onPointerDown={(e) => { if (!onScrub) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); setFrom(e) }}
      onPointerMove={(e) => { if (drag) setFrom(e) }}
      onPointerUp={() => setDrag(false)}
      onPointerCancel={() => setDrag(false)}
    >
      {width > 0 && (
        <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="block overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`s${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.24" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 0.5, 1].map((g) => (
            <line key={g} x1={0} x2={W} y1={y(top * g / 1.1)} y2={y(top * g / 1.1)} stroke="rgb(31 41 46 / 0.12)" strokeDasharray={g === 0 ? undefined : '2 4'} />
          ))}
          {band && <path d={bandPath} fill={color} opacity="0.12" />}
          <path d={`${d}${base}`} fill={`url(#s${uid})`} />
          <path d={d} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          {ticks.map((t) => (
            <text key={t} x={x(t)} y={height - 2} fontSize="12" className="num text-[13px]" fill="var(--color-ink-3)" textAnchor={t === 0 ? 'start' : t === 24 ? 'end' : 'middle'}>{String(t).padStart(2, '0')}h</text>
          ))}
          <line x1={x(hour)} x2={x(hour)} y1={2} y2={height - 20} stroke="rgb(31 41 46 / 0.35)" strokeDasharray="2 3" />
          <circle cx={x(hour)} cy={y(cur)} r="8" fill={color} opacity="0.16" />
          <circle cx={x(hour)} cy={y(cur)} r="4" fill="var(--color-panel-solid)" stroke={color} strokeWidth="2" />
        </svg>
      )}
    </div>
  )
}

/* ═════════ Barras mensuales ═════════ */
export function MonthBars({
  values, labels, color, flag, format, height = 56, highlight, onSelect, disabled, disabledTitle,
}: {
  values: number[]
  labels: string[]
  color: string
  flag?: (i: number) => boolean
  format: (v: number) => string
  height?: number
  highlight?: number
  onSelect?: (index: number) => void
  disabled?: boolean
  disabledTitle?: string
}) {
  const max = Math.max(1, ...values)
  return (
    <div className="flex items-end gap-1.5" style={{ height: height + 22 }}>
      {values.map((v, i) => {
        const flagged = flag?.(i)
        const selected = highlight === i
        const c = flagged ? '#dc2626' : color
        const barStyle = {
          height: Math.max(3, (v / max) * height),
          background: `linear-gradient(180deg, ${c}, color-mix(in srgb, ${c} 65%, transparent))`,
          opacity: highlight === undefined || selected ? 1 : 0.45,
          boxShadow: selected ? '0 0 0 1.5px var(--color-ink)' : undefined,
        }
        const tip = disabled ? (disabledTitle ?? 'Cargando el detalle…') : `${labels[i]}: ${format(v)}`
        const content = (
          <>
            <span className="num pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-line bg-panel-solid px-2 py-1 text-[13px] text-ink opacity-0 shadow-[0_6px_18px_-6px_rgb(31_41_46/0.20)] transition-opacity group-hover:opacity-100" style={{ bottom: 24 + Math.max(4, (v / max) * height) }}>
              {format(v)}
            </span>
            <div
              className="w-full rounded-t-[6px] rounded-b-[2px] transition-[filter,opacity] duration-150 group-hover:brightness-95"
              style={barStyle}
            />
            <span className={cx('mt-1.5 text-center text-[13px] capitalize', selected ? 'font-semibold text-ink' : flagged ? 'font-medium text-hot' : 'text-ink-3')}>{labels[i]}</span>
          </>
        )
        if (onSelect) {
          return (
            <button
              key={labels[i]}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onSelect(i)}
              title={tip}
              className={cx(
                'hud-pressable group relative flex h-full flex-1 flex-col justify-end rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt',
                disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
              )}
            >
              {content}
            </button>
          )
        }
        return (
          <div key={labels[i]} className="group relative flex h-full flex-1 flex-col justify-end" title={tip}>
            {content}
          </div>
        )
      })}
    </div>
  )
}

/* ═════════ Medidor en arco ═════════ */
export function ArcGauge({
  value, max, label, sub, color, children,
}: { value: number; max: number; label: ReactNode; sub?: ReactNode; color?: string; children?: ReactNode }) {
  const R = 70, CX = 110, CY = 88
  const start = 140, sweep = 260
  const pt = (a: number): [number, number] => [CX + R * Math.cos((a * Math.PI) / 180), CY + R * Math.sin((a * Math.PI) / 180)]
  const [x0, y0] = pt(start), [x1, y1] = pt(start + sweep)
  const arc = `M${x0.toFixed(2)},${y0.toFixed(2)}A${R},${R} 0 1 1 ${x1.toFixed(2)},${y1.toFixed(2)}`
  const t = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  const c = color ?? heat(t)
  return (
    <div className="relative mx-auto" style={{ width: 220, height: 156 }}>
      <svg width="220" height="156" viewBox="0 0 220 156" aria-hidden="true" className="block overflow-visible">
        <path d={arc} pathLength={100} fill="none" stroke="rgb(31 41 46 / 0.10)" strokeWidth="10" strokeLinecap="round" />
        {Array.from({ length: 27 }, (_, i) => {
          const a = start + (i / 26) * sweep
          const [ax, ay] = [CX + (R + 11) * Math.cos((a * Math.PI) / 180), CY + (R + 11) * Math.sin((a * Math.PI) / 180)]
          const [bx, by] = [CX + (R + (i % 13 === 0 ? 16 : 13.5)) * Math.cos((a * Math.PI) / 180), CY + (R + (i % 13 === 0 ? 16 : 13.5)) * Math.sin((a * Math.PI) / 180)]
          return <line key={i} x1={ax} y1={ay} x2={bx} y2={by} stroke="rgb(31 41 46 / 0.16)" strokeWidth="1" />
        })}
        <path
          d={arc} pathLength={100} fill="none" stroke={c} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={`${t * 100} 200`} opacity={t < 0.004 ? 0 : 1}
          style={{ transition: 'stroke-dasharray 0.25s linear, stroke 0.25s linear' }}
        />
        <text x={x0 - 2} y={y0 + 18} textAnchor="middle" className="num text-[13px]" fontSize="12" fill="var(--color-ink-3)">0</text>
        <text x={x1 + 2} y={y1 + 18} textAnchor="middle" className="num text-[13px]" fontSize="12" fill="var(--color-ink-3)">{fmtNum(max)}</text>
      </svg>
      <div className="absolute inset-x-0 top-[60px] flex flex-col items-center">
        <div className="num text-[34px] font-semibold leading-none tracking-[-0.04em] text-ink">{label}</div>
        {sub && <div className="mt-1.5 text-[13px] text-ink-3">{sub}</div>}
        {children}
      </div>
    </div>
  )
}
