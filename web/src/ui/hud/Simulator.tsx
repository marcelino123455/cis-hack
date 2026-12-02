import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { motion } from 'framer-motion'
import { FlaskConical, RotateCcw } from 'lucide-react'
import type { SimResult } from '@shared/types'
import { api } from '../../data/api'
import { fmtKwh, fmtNum } from '../../theme'
import { AnimatedNumber, Disclosure, Eyebrow, cx } from './kit'
import type { SimSpec } from './model'

/** Mini-simulador "¿y si…?": un control + resultado en S/ y kW, calculado por /api/simulate. */
export function Simulator({ spec }: { spec: SimSpec }) {
  const [v, setV] = useState(spec.initial)
  const [res, setRes] = useState<SimResult | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  const seq = useRef(0)
  const first = useRef(true)

  useEffect(() => {
    const id = ++seq.current
    setState('loading')
    const wait = first.current ? 0 : 300
    first.current = false
    const t = setTimeout(() => {
      api
        .simulate({ action: spec.action, params: spec.param ? { [spec.param]: v } : {} })
        .then((r) => {
          if (id !== seq.current) return
          if (r && typeof r.annualPEN === 'number') { setRes(r); setState('ok') } else setState('error')
        })
        .catch(() => { if (id === seq.current) setState('error') })
    }, wait)
    return () => clearTimeout(t)
  }, [v, spec, retry])

  const pct = spec.max > spec.min ? ((v - spec.min) / (spec.max - spec.min)) * 100 : 0
  const loading = state === 'loading'

  return (
    <section className="hud-card relative overflow-hidden p-3.5" aria-label="Simulador de ahorro">
      <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-volt/[0.07] blur-2xl" />
      <div className="relative flex items-center gap-2">
        <span className="grid h-6 w-6 place-items-center rounded-[8px] bg-volt/12 text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.25)_inset]"><FlaskConical size={13} /></span>
        <Eyebrow className="!text-ink-2">Simulador</Eyebrow>
      </div>
      <h4 className="relative mt-2 text-[14px] font-semibold tracking-[-0.01em] text-ink">{spec.title}</h4>

      {spec.param && (
        <div className="relative mt-3">
          <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
            <label htmlFor={`sim-${spec.action}`} className="text-ink-2">{spec.prompt(v)}</label>
            <span className="num text-[13px] font-medium text-volt">{spec.valueLabel(v)}</span>
          </div>
          <input
            id={`sim-${spec.action}`}
            type="range" min={spec.min} max={spec.max} step={spec.step} value={v}
            onChange={(e) => setV(Number(e.target.value))}
            className="hud-range mt-1.5"
            style={{ ['--p' as string]: `${pct}%` } as CSSProperties}
            aria-valuetext={spec.valueLabel(v)}
          />
          <div className="num flex justify-between text-[10.5px] text-ink-3">
            <span>{spec.valueLabel(spec.min).replace(/ (más tarde|antes de cerrar)/, '')}</span>
            <span>{spec.valueLabel(spec.max).replace(/ (más tarde|antes de cerrar)/, '')}</span>
          </div>
        </div>
      )}

      <div className="relative mt-3.5 rounded-[12px] bg-black/25 p-3 shadow-[0_0_0_1px_rgba(255,255,255,0.05)_inset]">
        {state === 'error' ? (
          <div className="flex items-start justify-between gap-3">
            <p className="text-[12.5px] leading-snug text-ink-2">No pudimos calcular este escenario ahora. Revisa que el servidor de Vatio esté activo e inténtalo otra vez.</p>
            <button type="button" onClick={() => setRetry((n) => n + 1)} className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] bg-white/[0.07] px-2.5 py-1.5 text-[12px] font-medium text-ink hover:bg-white/[0.12]">
              <RotateCcw size={12} /> Reintentar
            </button>
          </div>
        ) : (
          <>
            <div className="text-[11.5px] text-ink-3">Ahorro estimado al año</div>
            <motion.div animate={{ opacity: loading && res ? 0.45 : 1 }} transition={{ duration: 0.15 }} className="mt-1 flex items-baseline gap-2">
              <span className="num text-[28px] font-medium leading-none tracking-[-0.04em] text-save">
                <span className="mr-1 text-[15px] font-normal text-save/60">S/</span>
                {res ? <AnimatedNumber value={res.annualPEN} duration={0.5} from={res.annualPEN} format={(n) => fmtNum(Math.round(n))} /> : <span className="hud-skeleton inline-block h-6 w-24 align-middle" />}
              </span>
            </motion.div>
            {res && (
              <motion.div animate={{ opacity: loading ? 0.45 : 1 }} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
                <span><span className="num font-medium text-ink">{fmtKwh(res.annualKwh)}</span> menos al año</span>
                {res.peakKwReduction > 0 && <span><span className="num font-medium text-ink">−{fmtNum(res.peakKwReduction, res.peakKwReduction < 10 ? 1 : 0)} kW</span> en el pico</span>}
              </motion.div>
            )}
            {res?.summary && <p className={cx('mt-2 text-[12px] leading-snug text-ink-2 transition-opacity', loading && 'opacity-45')}>{res.summary}</p>}
          </>
        )}
      </div>

      {res && res.assumptions.length > 0 && state !== 'error' && (
        <div className="relative mt-2.5">
          <Disclosure label="Supuestos de este cálculo" hint={res.assumptions.length}>
            <ul className="list-disc space-y-1 pl-4 marker:text-ink-3">{res.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
          </Disclosure>
        </div>
      )}
    </section>
  )
}
