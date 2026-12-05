import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnimatePresence, animate, motion, useReducedMotion } from 'framer-motion'
import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'

export const cx = clsx

/* ───────── Hooks de medida ───────── */
export function useElementWidth<T extends HTMLElement | SVGElement>() {
  const ref = useRef<T | null>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.getBoundingClientRect().width)
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

export function useViewport() {
  const [v, setV] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const on = () => setV({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return v
}

/* ───────── Número animado (cuenta hasta el valor) ───────── */
export function AnimatedNumber({
  value, format, className, duration = 0.95, from = 0,
}: { value: number; format: (n: number) => string; className?: string; duration?: number; from?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const current = useRef(from)
  const fmt = useRef(format)
  fmt.current = format
  const reduced = useReducedMotion()
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (reduced) {
      current.current = value
      el.textContent = fmt.current(value)
      return
    }
    const controls = animate(current.current, value, {
      duration, ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => { current.current = v; el.textContent = fmt.current(v) },
    })
    return () => controls.stop()
  }, [value, duration, reduced])
  return <span ref={ref} className={className}>{format(current.current)}</span>
}

/* ───────── Controles ───────── */
export interface SegOption<T extends string | number> { value: T; label: ReactNode; title?: string; ariaLabel?: string }

export function Segmented<T extends string | number>({
  id, value, onChange, options, role = 'radiogroup', ariaLabel, className, size = 'md', fill,
}: {
  id: string
  value: T
  onChange: (v: T) => void
  options: SegOption<T>[]
  role?: 'radiogroup' | 'tablist'
  ariaLabel: string
  className?: string
  size?: 'sm' | 'md'
  fill?: boolean
}) {
  const tab = role === 'tablist'
  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={cx('relative inline-flex items-center rounded-[13px] border border-line bg-ink/[0.05] p-[3px]', fill && 'flex w-full', className)}
    >
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role={tab ? 'tab' : 'radio'}
            aria-selected={tab ? active : undefined}
            aria-checked={tab ? undefined : active}
            aria-label={o.ariaLabel}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cx(
              'relative z-0 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] tracking-[-0.005em] transition-colors duration-150',
              size === 'sm' ? 'h-9 px-3 text-[13px]' : 'h-10 px-3.5 text-[14px]',
              fill && 'flex-1',
              active ? 'font-semibold text-ink' : 'font-medium text-ink-2 hover:text-ink',
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 -z-10 rounded-[10px] bg-panel-solid shadow-[0_1px_3px_rgb(31_41_46/0.12),0_0_0_1px_rgb(31_41_46/0.06)]"
                transition={{ type: 'spring', stiffness: 520, damping: 40, mass: 0.7 }}
              />
            )}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export type Tone = 'neutral' | 'save' | 'warn' | 'hot' | 'volt' | 'cool'
const TONE: Record<Tone, string> = {
  neutral: 'bg-ink/[0.06] text-ink-2 border border-line',
  save: 'bg-[rgb(21_128_61/0.10)] text-save border border-[rgb(21_128_61/0.28)]',
  warn: 'bg-[rgb(180_83_9/0.10)] text-warn border border-[rgb(180_83_9/0.30)]',
  hot: 'bg-[rgb(220_38_38/0.08)] text-hot border border-[rgb(220_38_38/0.35)]',
  volt: 'bg-[rgb(9_121_106/0.10)] text-volt border border-[rgb(9_121_106/0.28)]',
  cool: 'bg-[rgb(8_145_178/0.10)] text-volt-dim border border-[rgb(8_145_178/0.28)]',
}
export const TONE_COLOR: Record<Tone, string> = {
  neutral: 'var(--color-ink-2)', save: 'var(--color-save)', warn: 'var(--color-warn)',
  hot: 'var(--color-hot)', volt: 'var(--color-volt)', cool: 'var(--color-cool)',
}

export function Chip({ tone = 'neutral', children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cx('inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium leading-none', TONE[tone], className)}
    >
      {children}
    </span>
  )
}

export function Dot({ color, live, size = 6 }: { color: string; live?: boolean; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className={cx('inline-block shrink-0 rounded-full', live && 'hud-dot-live')}
      style={{ width: size, height: size, background: color, ['--pulse' as string]: color } as CSSProperties}
    />
  )
}

export function IconButton({
  label, onClick, children, className, active, size = 40, title,
}: { label: string; onClick?: () => void; children: ReactNode; className?: string; active?: boolean; size?: number; title?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
      style={{ width: size, height: size }}
      className={cx(
        'grid shrink-0 place-items-center rounded-[12px] text-ink-2 transition-[transform,background-color,color] duration-150 hover:bg-ink/[0.07] hover:text-ink active:scale-95',
        active && 'bg-ink/[0.10] text-ink',
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('text-[13px] font-semibold tracking-[0.01em] text-ink-3', className)}>{children}</div>
}

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden="true" className={cx('hud-skeleton', className)} style={style} />
}

/** Sección plegable (supuestos, cómo lo calculamos…). */
export function Disclosure({ label, hint, children, defaultOpen = false }: { label: string; hint?: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="hud-card overflow-hidden rounded-[14px] border border-line bg-panel-solid shadow-[var(--shadow-card)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-[44px] w-full items-center gap-2 px-4 py-2.5 text-left text-[14px] font-medium text-ink-2 transition-colors duration-150 hover:bg-bg/80 hover:text-ink"
      >
        <span className="flex-1">{label}</span>
        {hint && <span className="num text-[13px] font-normal text-ink-3">{hint}</span>}
        <ChevronDown size={16} className={cx('text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-3.5 pt-1 text-[13.5px] leading-relaxed text-ink-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Curva suave que no se sale de los datos (monótona en x, Fritsch–Carlson). Devuelve el atributo `d` de un path. */
export function smoothPath(pts: [number, number][]): string {
  const n = pts.length
  if (n === 0) return ''
  if (n === 1) return `M${pts[0][0]},${pts[0][1]}`
  const dx: number[] = [], m: number[] = []
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0])
    m.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1))
  }
  const t: number[] = [m[0]]
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2)
  t.push(m[n - 2])
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i] }
  }
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3
    d += `C${(pts[i][0] + h).toFixed(2)},${(pts[i][1] + t[i] * h).toFixed(2)} ${(pts[i + 1][0] - h).toFixed(2)},${(pts[i + 1][1] - t[i + 1] * h).toFixed(2)} ${pts[i + 1][0].toFixed(2)},${pts[i + 1][1].toFixed(2)}`
  }
  return d
}

/** Redondea hacia arriba a un máximo "bonito" para un eje. */
export function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const f = v / p
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10
  return n * p
}
