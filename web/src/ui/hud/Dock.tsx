import { useId, useMemo, useRef, useState, type PointerEvent as RPE } from 'react'
import { motion } from 'framer-motion'
import { Pause, Play } from 'lucide-react'
import { useUI } from '../../store'
import { GROUP_COLOR, fmtHour, fmtKw } from '../../theme'
import { CHAT_W, EDGE, LEFT_W, lerp24, useModel, type Model } from './model'
import { Dot, Segmented, Skeleton, cx, niceMax, smoothPath, useElementWidth } from './kit'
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
  const W = Math.max(width, 120)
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
  const ticks = W < 220 ? [0, 6, 12, 18, 24] : [0, 6, 12, 18, 24]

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

/* ═════════ Dock compacto ═════════ */
export function Dock() {
  const m = useModel()
  const forced = useHud((s) => s.forced)
  const leftOpen = useHud((s) => s.leftOpen)
  const advanced = useHud((s) => s.advanced)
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

  const left = leftOpen ? EDGE + LEFT_W + EDGE : EDGE + 44 + EDGE
  const right = chatOpen ? CHAT_W + EDGE * 2 : selectedId ? EQUIP_PANEL_W + EDGE * 2 : EDGE

  const mult = SPEEDS.reduce((best, s) => (Math.abs(s * BASE_SPEED - speed) < Math.abs(best * BASE_SPEED - speed) ? s : best), SPEEDS[1])
  const loading = !m || forced === 'loading'

  const [open, close] = m ? m.summary.energy.storeOpenHours : [10, 22]
  const isOpen = hour >= open && hour < close

  return (
    <div
      className="pointer-events-none absolute z-[25] flex justify-center transition-[left,right] duration-300 ease-out"
      style={{ left, right, bottom: EDGE }}
    >
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
        aria-label="Reloj del día"
        className={cx('hud-panel pointer-events-auto w-full px-3.5 pb-2.5 pt-2', advanced ? 'max-w-[600px]' : 'max-w-[540px]')}
        style={{ borderRadius: 18 }}
      >
        <div className="flex items-center gap-3">
          {/* 1. Play / pausa */}
          <button
            type="button"
            onClick={() => setPlaying(!playing)}
            aria-label={playing ? 'Pausar el día' : 'Reproducir el día'}
            title={`${playing ? 'Pausar' : 'Reproducir'} (Espacio)`}
            className={cx(
              'grid h-[32px] w-[32px] shrink-0 place-items-center rounded-full transition-all duration-200 active:scale-95',
              playing
                ? 'bg-volt/15 text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.45)_inset,0_0_20px_-4px_rgba(200,243,60,0.5)]'
                : 'bg-volt text-[#0b1104] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_8px_20px_-8px_rgba(200,243,60,0.8)] hover:brightness-105',
            )}
          >
            {playing ? <Pause size={14} fill="currentColor" strokeWidth={0} /> : <Play size={14} fill="currentColor" strokeWidth={0} className="translate-x-px" />}
          </button>

          {/* 2. Hora grande */}
          <div data-role="clock-hour" className="num shrink-0 text-[22px] font-medium leading-none tracking-[-0.04em] text-ink" aria-live="off">
            {fmtHour(hour)}
          </div>

          {/* 3. Scrubber 0–24 h */}
          <div ref={scrubRef} className="min-w-0 flex-1">
            {loading ? <Skeleton className="h-[39px] w-full" /> : <Scrubber m={m} width={scrubWidth} />}
          </div>

          {/* 4. Píldora Abierta / Cerrada */}
          <span
            title={`La tienda abre a las ${String(open).padStart(2, '0')}:00 y cierra a las ${String(close).padStart(2, '0')}:00`}
            className={cx(
              'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition-colors duration-300',
              isOpen ? 'bg-save/12 text-save shadow-[0_0_0_1px_rgba(62,224,143,0.28)_inset]' : 'bg-white/[0.06] text-ink-2 shadow-[0_0_0_1px_rgba(255,255,255,0.08)_inset]',
            )}
          >
            <Dot color={isOpen ? 'var(--color-save)' : 'var(--color-ink-3)'} live={isOpen} size={6} />
            {isOpen ? 'Abierta' : 'Cerrada'}
          </span>
        </div>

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
