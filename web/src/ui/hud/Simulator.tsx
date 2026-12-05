import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { RotateCcw } from 'lucide-react'
import type { SimResult } from '@shared/types'
import { api } from '../../data/api'
import { fmtKwh, fmtNum, fmtPEN } from '../../theme'
import { AnimatedNumber } from './kit'
import type { SimSpec } from './model'

const energyInWords = (text: string) => text.replace(/\bMWh\b/g, 'megavatios hora').replace(/\bkWh\b/g, 'kilovatios hora').replace(/\bkW\b/g, 'kilovatios')

export function Simulator({ spec }: { spec: SimSpec }) {
  const [value, setValue] = useState(spec.initial)
  const [result, setResult] = useState<SimResult | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  const first = useRef(true)

  useEffect(() => {
    let cancelled = false
    setState('loading')
    const wait = first.current ? 0 : 300
    first.current = false
    const timer = setTimeout(async () => {
      try {
        const response = await api.simulate({ action: spec.action, params: spec.param ? { [spec.param]: value } : {} })
        if (cancelled) return
        if (!response || typeof response.annualPEN !== 'number') {
          setState('error')
          return
        }
        setResult(response)
        setState('ok')
      } catch {
        if (!cancelled) setState('error')
      }
    }, wait)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [value, spec, retry])

  const progress = spec.max > spec.min ? ((value - spec.min) / (spec.max - spec.min)) * 100 : 0
  return (
    <section className="hud-card rounded-[14px] border border-line bg-panel-solid p-3.5 shadow-[0_2px_10px_-4px_rgb(31_41_46/0.08)]" aria-label="Simulador de ahorro">
      <h3 className="text-[14px] font-semibold text-ink">{spec.title}</h3>
      {spec.param && (
        <div className="mt-2.5">
          <label htmlFor={`sim-${spec.action}`} className="block text-[13px] text-ink-2">{spec.prompt}</label>
          <output htmlFor={`sim-${spec.action}`} className="num mt-0.5 block text-[14px] font-semibold text-ink">{spec.valueLabel(value)}</output>
          <input
            id={`sim-${spec.action}`}
            type="range" min={spec.min} max={spec.max} step={spec.step} value={value}
            onChange={(event) => setValue(Number(event.target.value))}
            className="hud-range mt-1"
            style={{ ['--p' as string]: `${progress}%` } as CSSProperties}
            aria-valuetext={spec.valueLabel(value)}
          />
        </div>
      )}

      <div className="mt-3 border-t border-line pt-3">
        {state === 'error' ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <p role="status" className="text-[13.5px] text-ink-2">El cálculo falló. Vuelve a intentarlo.</p>
            <button type="button" onClick={() => setRetry((n) => n + 1)} className="hud-pressable inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-line bg-panel-solid px-3.5 text-[13.5px] font-medium text-ink shadow-[var(--shadow-card)] hover:border-line-strong hover:bg-bg">
              <RotateCcw size={14} aria-hidden="true" /> Reintentar
            </button>
          </div>
        ) : state === 'loading' ? (
          <p role="status" className="text-[13.5px] text-ink-2">Calculando el ahorro…</p>
        ) : result && (
          <>
            <p className="text-[13px] text-ink-2">Ahorro estimado al año</p>
            <AnimatedNumber value={result.annualPEN} duration={0.5} from={result.annualPEN} format={fmtPEN} className="num mt-0.5 block text-[26px] font-semibold leading-tight text-volt" />
            {result.annualKwh > 0 && <p className="mt-1.5 text-[13px] text-ink-2">Usarías {energyInWords(fmtKwh(result.annualKwh))} menos al año.</p>}
            {result.peakKwReduction > 0 && <p className="mt-1 text-[13px] text-ink-2">El pico bajaría {fmtNum(result.peakKwReduction, result.peakKwReduction < 10 ? 1 : 0)} kilovatios.</p>}
            {result.assumptions.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-[13px] text-ink-3">
                {result.assumptions.map((assumption) => <li key={assumption}>{energyInWords(assumption)}</li>)}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  )
}
