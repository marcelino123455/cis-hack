import { useId, useMemo, useRef, useState, type KeyboardEvent as RKE, type PointerEvent as RPE } from 'react'
import { motion } from 'framer-motion'
import { Calendar, ChevronUp, Pause, Play } from 'lucide-react'
import { monthLongLabel, monthShortLabel, type MonthFacts } from '@shared/months'
import { isAttentionActive } from '../../scene/attention'
import { useUI } from '../../store'
import { selectMonth, useDataset } from '../../data/useDataset'
import { GROUP_COLOR, fmtHour, fmtKw, fmtPEN } from '../../theme'
import { CHAT_W, EDGE, LEFT_W, lerp24, markMonthChangeViaKeyboard, spikeMonths, useModel, type Model } from './model'
import { Dot, Segmented, Skeleton, cx, niceMax, smoothPath, useElementWidth, useViewport } from './kit'
import { useHud } from './layout'
import { EQUIP_PANEL_W } from './EquipmentPanel'

/** 1× = 1,5 h simuladas por segundo (así un día completo dura 16 s). */
export const BASE_SPEED = 1.5
const SPEEDS = [0.5, 1, 2, 4]
const speedLabel = (v: number) => `${String(v).replace('.', ',')}×`

const wrap = (v: number[]) => Array.from({ length: 25 }, (_, i) => v[i % 24])

/* ═════════ Línea de tiempo con la carga total apilada ═════════ */
function Scrubber({ m, width }: { m: Model; width: number }) {
  const uid = useId().replace(/:/g, '')
  const hour = useUI((s) => s.hour)
  const dayType = useUI((s) => s.dayType)
  const setHour = useUI((s) => s.setHour)
  const [open, close] = m.summary.energy.storeOpenHours
  const [drag, setDrag] = useState(false)
  const [hv, setHv] = useState<number | null>(null)
  const was = useRef(false)

  const H = 28, T = 4, B = 11
  const ph = H - T
  const W = Math.max(width, 64)
  const { cum, yMax } = useMemo(() => {
    const g = m.groupSeries(dayType)
    const c1 = wrap(g.hvac)
    const c2 = c1.map((v, i) => v + wrap(g.lighting)[i])
    const c3 = c2.map((v, i) => v + wrap(g.emergency)[i])
    const other = m.groupSeries(dayType === 'weekday' ? 'weekend' : 'weekday')
    const otherMax = Math.max(...Array.from({ length: 24 }, (_, i) => other.hvac[i] + other.lighting[i] + other.emergency[i]))
    return { cum: [c1, c2, c3], yMax: niceMax(Math.max(Math.max(...c3), otherMax) * 1.04) }
  }, [m, dayType])
  const x = (h: number) => (h / 24) * W
  const { lines, areas } = useMemo(() => {
    const xx = (h: number) => (h / 24) * W
    const yy = (v: number) => T + ph - (v / yMax) * ph
    const pts = (c: number[]) => c.map((v, i) => [xx(i), yy(v)] as [number, number])
    const lines = cum.map((c) => smoothPath(pts(c)))
    const rev = cum.map((c) => smoothPath(pts(c).reverse()).replace(/^M/, 'L'))
    const bottom = `L${xx(24)},${yy(0)}L${xx(0)},${yy(0)}Z`
    return { lines, areas: [`${lines[0]}${bottom}`, `${lines[1]}${rev[0]}Z`, `${lines[2]}${rev[1]}Z`] }
  }, [cum, W, yMax, ph])
  const px = x(hour)

  const setFrom = (e: RPE<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setHour(Math.min(23.99, Math.max(0, ((e.clientX - r.left) / r.width) * 24)))
  }
  const down = (e: RPE<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    was.current = useUI.getState().playing
    if (was.current) useUI.getState().setPlaying(false)
    setDrag(true)
    setFrom(e)
  }
  const up = () => {
    if (!drag) return
    setDrag(false)
    if (was.current) useUI.getState().setPlaying(true)
  }
  const colors = [GROUP_COLOR.hvac, GROUP_COLOR.lighting, GROUP_COLOR.emergency]
  const ticks = W < 150 ? [0, 12, 24] : [0, 6, 12, 18, 24]

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Hora del día"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={24}
      aria-valuenow={Math.round(hour * 10) / 10}
      aria-valuetext={fmtHour(hour)}
      className={cx('relative touch-none select-none rounded-[8px] outline-offset-2', drag ? 'cursor-grabbing' : 'cursor-ew-resize')}
      style={{ height: H + B }}
      onPointerDown={down}
      onPointerMove={(e) => {
        if (drag) { setFrom(e); return }
        const r = e.currentTarget.getBoundingClientRect()
        setHv(Math.min(23.99, Math.max(0, ((e.clientX - r.left) / r.width) * 24)))
      }}
      onPointerLeave={() => setHv(null)}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <svg width={W} height={H + B} viewBox={`0 0 ${W} ${H + B}`} className="block overflow-visible" aria-hidden="true">
        <defs>
          {colors.map((c, i) => (
            <linearGradient key={i} id={`sg${uid}${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={c} stopOpacity={i === 0 ? 0.65 : 0.72} />
              <stop offset="1" stopColor={c} stopOpacity={i === 0 ? 0.14 : 0.25} />
            </linearGradient>
          ))}
          <clipPath id={`pl${uid}`}><rect x={0} y={0} width={px} height={H} /></clipPath>
        </defs>
        {/* Zonas cerradas */}
        <rect x={0} y={T} width={x(open)} height={ph} fill="#000" opacity="0.28" />
        <rect x={x(close)} y={T} width={W - x(close)} height={ph} fill="#000" opacity="0.28" />
        {/* Áreas apiladas */}
        <g opacity="0.5">{areas.map((d, i) => <path key={i} d={d} fill={`url(#sg${uid}${i})`} />)}</g>
        <g clipPath={`url(#pl${uid})`}>{areas.map((d, i) => <path key={i} d={d} fill={`url(#sg${uid}${i})`} />)}</g>
        {lines.map((d, i) => <path key={i} d={d} fill="none" stroke={colors[i]} strokeWidth="1.2" strokeOpacity="0.88" strokeLinejoin="round" />)}
        {/* Apertura y cierre */}
        {[open, close].map((h) => <line key={h} x1={x(h)} x2={x(h)} y1={T} y2={H} stroke="rgb(255 255 255 / 0.18)" strokeDasharray="2 3" />)}
        <line x1={x(open)} x2={x(close)} y1={H + 0.5} y2={H + 0.5} stroke="rgb(255 255 255 / 0.35)" strokeWidth="1.5" strokeLinecap="round" />
        {/* Eje */}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H + 10.5} textAnchor={t === 0 ? 'start' : t === 24 ? 'end' : 'middle'} fontSize="9.5" className="num" fill="var(--color-ink-3)">
            {String(t).padStart(2, '0')}
          </text>
        ))}
        {/* Cursor hover */}
        {hv !== null && !drag && <line x1={x(hv)} x2={x(hv)} y1={T} y2={H} stroke="rgb(255 255 255 / 0.3)" />}
        {/* Cabezal */}
        <line x1={px} x2={px} y1={0} y2={H} stroke="var(--color-volt)" strokeWidth="1.5" style={{ filter: 'drop-shadow(0 0 4px rgb(200 243 60 / 0.8))' }} />
        <circle cx={px} cy={2} r={drag ? 5.5 : 4.2} fill="var(--color-volt)" stroke="#0a0e15" strokeWidth="1.8" style={{ transition: 'r 0.12s' }} />
      </svg>
      {drag && (
        <div
          className="num pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-volt px-1.5 py-0.5 text-[11px] font-semibold text-[#0b1104]"
          style={{ left: Math.min(W - 24, Math.max(24, px)) }}
        >
          {fmtHour(hour)}
        </div>
      )}
      {hv !== null && !drag && (
        <div
          className="num pointer-events-none absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#0b1018]/95 px-1.5 py-0.5 text-[11px] text-ink shadow-[0_0_0_1px_rgba(255,255,255,0.12)_inset]"
          style={{ left: Math.min(W - 40, Math.max(40, x(hv))) }}
        >
          {fmtHour(Math.floor(hv))} · {fmtKw(lerp24(cum[2], Math.floor(hv)))}
        </div>
      )}
    </div>
  )
}

/* ═════════ Selector de mes con mini barras de recibo ═════════ */
function MonthStrip({ compact }: { compact: boolean }) {
  const month = useUI((s) => s.month)
  const facts = useDataset((s) => s.monthFacts)
  const hourlyReady = useDataset((s) => s.hourly !== undefined)
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([])

  const maxBill = useMemo(() => Math.max(1, ...facts.map((f) => f.billPEN)), [facts])
  const spikes = useMemo(() => new Set(spikeMonths(facts.map((f) => f.billPEN))), [facts])

  if (!facts.length) return null

  const items: { value: string | null; label: string; facts?: MonthFacts; spike: boolean }[] = [
    { value: null, label: 'Todo', spike: false },
    ...facts.map((f, i) => ({ value: f.month, label: monthShortLabel(f.month), facts: f, spike: spikes.has(i) })),
  ]

  if (compact) {
    return (
      <div className="mt-1.5 flex items-center gap-2 border-t border-white/[0.06] pt-1.5">
        <label htmlFor="vatio-month-select" className="shrink-0 text-[11px] font-medium text-ink-3">Mes</label>
        <select
          id="vatio-month-select"
          aria-label="Mes"
          value={month ?? ''}
          onChange={(e) => {
            markMonthChangeViaKeyboard(false)
            selectMonth(e.target.value || null)
          }}
          className="num h-7 min-w-0 flex-1 rounded-[8px] bg-white/[0.06] px-2 text-[12px] font-medium text-ink shadow-[0_0_0_1px_rgba(255,255,255,0.08)_inset]"
        >
          <option value="" className="bg-panel-solid text-ink">Todo el periodo</option>
          {facts.map((f) => (
            <option key={f.month} value={f.month} disabled={!hourlyReady} className="bg-panel-solid text-ink">
              {monthLongLabel(f.month)} · {fmtPEN(f.billPEN)}
            </option>
          ))}
        </select>
      </div>
    )
  }

  const pickByKeyboard = (nextIdx: number) => {
    const target = items[nextIdx]
    if (!target) return
    markMonthChangeViaKeyboard(true)
    selectMonth(target.value)
    btnRefs.current[nextIdx]?.focus()
  }

  const onKeyDown = (idx: number, e: RKE<HTMLButtonElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    e.stopPropagation() // evita que el atajo global de ←/→ mueva la hora del reloj
    if (!hourlyReady) {
      pickByKeyboard(0)
      return
    }
    const len = items.length
    if (e.key === 'Home') { pickByKeyboard(0); return }
    if (e.key === 'End') { pickByKeyboard(len - 1); return }
    const delta = e.key === 'ArrowRight' ? 1 : -1
    pickByKeyboard((idx + delta + len) % len)
  }

  return (
    <div className="mt-1.5 border-t border-white/[0.06] pt-1.5">
      <div
        role="radiogroup"
        aria-label="Mes"
        className="hud-scroll-x flex w-full items-center gap-0.5 rounded-[10px] bg-white/[0.04] p-[3px] shadow-[0_0_0_1px_rgba(255,255,255,0.06)_inset]"
      >
        {items.map((item, idx) => {
          const active = item.value === month
          const disabled = item.value !== null && !hourlyReady
          const barH = item.facts ? Math.max(3, Math.min(14, Math.round((item.facts.billPEN / maxBill) * 14))) : 0
          const tooltip = item.facts
            ? disabled
              ? 'Cargando el detalle…'
              : `${monthLongLabel(item.facts.month)} · recibo ${fmtPEN(item.facts.billPEN)}`
            : 'Todo el periodo (promedio)'

          return (
            <button
              key={item.value ?? 'all'}
              ref={(el) => { btnRefs.current[idx] = el }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              disabled={disabled}
              title={tooltip}
              onKeyDown={(e) => onKeyDown(idx, e)}
              onClick={() => {
                markMonthChangeViaKeyboard(false)
                selectMonth(item.value)
              }}
              className={cx(
                'hud-pressable hud-month-chip relative inline-flex h-[26px] min-w-[44px] flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] px-2 text-[11.5px] font-medium tracking-[-0.005em]',
                active
                  ? 'bg-white/[0.105] text-ink shadow-[0_0_0_1px_rgba(255,255,255,0.09)_inset,0_2px_6px_-1px_rgba(0,0,0,0.5)]'
                  : 'text-ink-3',
                disabled && 'cursor-not-allowed opacity-45',
              )}
            >
              {item.facts && (
                <span aria-hidden="true" className="flex h-[14px] w-[3.5px] shrink-0 items-end">
                  <span
                    className="w-full rounded-[1.5px]"
                    style={{
                      height: barH,
                      background: item.spike
                        ? active ? 'var(--color-warn)' : 'rgb(255 185 56 / 0.72)'
                        : active ? 'var(--color-ink)' : 'rgb(255 255 255 / 0.36)',
                    }}
                  />
                </span>
              )}
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ═════════ Dock compacto ═════════ */
export function Dock() {
  const m = useModel()
  const { w } = useViewport()
  const forced = useHud((s) => s.forced)
  const leftOpen = useHud((s) => s.leftOpen)
  const advanced = useHud((s) => s.advanced)
  const screen = useUI((s) => s.screen)
  const view = useUI((s) => s.view)
  const attentionMode = useUI((s) => s.attentionMode)
  const activeFindingId = useUI((s) => s.activeFindingId)
  const highlightIds = useUI((s) => s.highlightIds)
  const month = useUI((s) => s.month)
  const chatOpen = useUI((s) => s.chatOpen)
  const selectedId = useUI((s) => s.selectedId)
  const hour = useUI((s) => s.hour)
  const playing = useUI((s) => s.playing)
  const speed = useUI((s) => s.speed)
  const dayType = useUI((s) => s.dayType)
  const setPlaying = useUI((s) => s.setPlaying)
  const setSpeed = useUI((s) => s.setSpeed)
  const setDayType = useUI((s) => s.setDayType)
  const [scrubRef, scrubWidth] = useElementWidth<HTMLDivElement>()
  const [expandedInAttention, setExpandedInAttention] = useState(false)

  const attentionOn = isAttentionActive({ screen, view, attentionMode, selectedId, activeFindingId, highlightIds })
  const narrow = w < 600
  const mobileAttention = attentionOn && !leftOpen && w < 700
  const compactAttention = attentionOn && !leftOpen && !advanced && month === null && !playing && !expandedInAttention

  const left = narrow ? EDGE : leftOpen ? EDGE + LEFT_W + EDGE : EDGE
  const right = narrow ? EDGE : chatOpen ? CHAT_W + EDGE * 2 : selectedId ? EQUIP_PANEL_W + EDGE * 2 : EDGE
  const dockMaxW = Math.min(advanced ? 600 : 540, Math.max(240, w - left - right))
  const scrubMaxW = Math.max(64, dockMaxW - (narrow ? 164 : 210))
  const effectiveScrubW = scrubWidth > 0 ? Math.min(scrubWidth, scrubMaxW) : scrubMaxW

  const mult = SPEEDS.reduce((best, s) => (Math.abs(s * BASE_SPEED - speed) < Math.abs(best * BASE_SPEED - speed) ? s : best), SPEEDS[1])
  const loading = !m || forced === 'loading'

  const [open, close] = m ? m.summary.energy.storeOpenHours : [10, 22]
  const isOpen = hour >= open && hour < close

  // En móvil en modo atención, las 3 tarjetas apiladas ocupan la parte inferior: ocultamos el reloj para cero solape.
  if (mobileAttention) return null

  // En modo atención (escritorio): píldora mínima para que el reloj y los meses sigan accesibles sin competir con los focos rojos.
  if (compactAttention) {
    return (
      <div
        className="pointer-events-none absolute z-[25] flex justify-center transition-[left,right] duration-250 ease-out"
        style={{ left, right, bottom: EDGE }}
      >
        <section
          aria-label="Reloj del día y mes"
          className="hud-pill pointer-events-auto inline-flex h-11 items-center gap-2.5 pl-1.5 pr-2"
        >
          <button
            type="button"
            onClick={() => { setPlaying(true); setExpandedInAttention(true) }}
            aria-label="Reproducir el día"
            title="Reproducir el día (Espacio)"
            className="hud-pressable grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/[0.1] text-ink hover:bg-volt hover:text-[#0b1104]"
          >
            <Play size={13} fill="currentColor" strokeWidth={0} className="translate-x-px" />
          </button>
          <span data-role="clock-hour" className="num text-[14px] font-medium text-ink">{fmtHour(hour)}</span>
          <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-2">
            <Dot color={isOpen ? 'var(--color-save)' : 'var(--color-ink-3)'} size={6} />
            {isOpen ? 'Abierta' : 'Cerrada'}
          </span>
          <span aria-hidden="true" className="h-4 w-px bg-line-strong" />
          <button
            type="button"
            onClick={() => setExpandedInAttention(true)}
            className="hud-pressable inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2 text-[12px] font-medium text-ink-2 hover:bg-white/[0.08] hover:text-ink"
            title="Abrir selector de horas y meses"
          >
            <Calendar size={13} aria-hidden="true" />
            <span>Horas y meses</span>
            <ChevronUp size={13} aria-hidden="true" />
          </button>
        </section>
      </div>
    )
  }

  return (
    <div
      className="pointer-events-none absolute z-[25] flex justify-center transition-[left,right] duration-300 ease-out"
      style={{ left, right, bottom: EDGE }}
    >
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
        aria-label="Reloj del día y mes"
        className={cx('hud-panel pointer-events-auto w-full pb-2 pt-2', narrow ? 'px-3' : 'px-3.5', advanced ? 'max-w-[600px]' : 'max-w-[540px]')}
        style={{ borderRadius: 18 }}
      >
        <div className={cx('flex items-center', narrow ? 'gap-2' : 'gap-3')}>
          {/* 1. Play / pausa */}
          <button
            type="button"
            onClick={() => setPlaying(!playing)}
            aria-label={playing ? 'Pausar el día' : 'Reproducir el día'}
            title={`${playing ? 'Pausar' : 'Reproducir'} (Espacio)`}
            className={cx(
              'grid h-[32px] w-[32px] shrink-0 place-items-center rounded-full transition-[transform,background-color,box-shadow,filter] duration-150 active:scale-[0.97]',
              playing
                ? 'bg-volt/15 text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.45)_inset,0_0_20px_-4px_rgba(200,243,60,0.5)]'
                : 'bg-volt text-[#0b1104] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_8px_20px_-8px_rgba(200,243,60,0.8)] hover:brightness-105',
            )}
          >
            {playing ? <Pause size={14} fill="currentColor" strokeWidth={0} /> : <Play size={14} fill="currentColor" strokeWidth={0} className="translate-x-px" />}
          </button>

          {/* 2. Hora grande */}
          <div data-role="clock-hour" className={cx('num shrink-0 font-medium leading-none tracking-[-0.04em] text-ink', narrow ? 'text-[18px]' : 'text-[22px]')} aria-live="off">
            {fmtHour(hour)}
          </div>

          {/* 3. Scrubber 0–24 h */}
          <div ref={scrubRef} className="min-w-0 flex-1">
            {loading ? <Skeleton className="h-[39px] w-full" /> : <Scrubber m={m} width={effectiveScrubW} />}
          </div>

          {/* 4. Píldora Abierta / Cerrada */}
          <span
            aria-label={isOpen ? 'Tienda abierta' : 'Tienda cerrada'}
            title={`${isOpen ? 'Abierta' : 'Cerrada'} · La tienda abre a las ${String(open).padStart(2, '0')}:00 y cierra a las ${String(close).padStart(2, '0')}:00`}
            className={cx(
              'inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-full text-[11.5px] font-medium transition-colors duration-200',
              narrow ? 'w-7 px-0' : 'px-2.5',
              isOpen ? 'bg-save/12 text-save shadow-[0_0_0_1px_rgba(62,224,143,0.28)_inset]' : 'bg-white/[0.06] text-ink-2 shadow-[0_0_0_1px_rgba(255,255,255,0.08)_inset]',
            )}
          >
            <Dot color={isOpen ? 'var(--color-save)' : 'var(--color-ink-3)'} live={isOpen} size={6} />
            {!narrow && (isOpen ? 'Abierta' : 'Cerrada')}
          </span>
        </div>

        {/* Selector de mes (eje común del producto) */}
        {!loading && <MonthStrip compact={narrow} />}

        {/* Controles extra solo con ?advanced=1 */}
        {advanced && (
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
            <Segmented
              id="speed"
              ariaLabel="Velocidad del reloj"
              size="sm"
              value={mult}
              onChange={(v) => setSpeed(v * BASE_SPEED)}
              options={SPEEDS.map((s) => ({ value: s, label: <span className="num">{speedLabel(s)}</span>, title: `Velocidad ${speedLabel(s)}` }))}
            />
            <Segmented
              id="day"
              ariaLabel="Tipo de día"
              size="sm"
              value={dayType}
              onChange={setDayType}
              options={[
                { value: 'weekday', label: 'Lun–Vie', title: 'Día laborable (lunes a viernes)' },
                { value: 'weekend', label: 'Sáb–Dom', title: 'Fin de semana (sábado y domingo)' },
              ]}
            />
          </div>
        )}
      </motion.section>
    </div>
  )
}
