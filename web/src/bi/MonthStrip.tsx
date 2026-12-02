import { useRef, type KeyboardEvent } from 'react'
import { monthLongLabel, monthShortLabel, type MonthFacts } from '@shared/months'
import { fmtPEN } from '../theme'

export type OnMonthChange = (month: string | null, animate: boolean) => void

export function MonthStrip({ facts, month, ready, onChange }: {
  facts: MonthFacts[]
  month: string | null
  ready: boolean
  onChange: OnMonthChange
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const max = Math.max(1, ...facts.map((fact) => fact.billPEN))
  const lowerBills = facts.map((fact) => fact.billPEN).sort((a, b) => a - b).slice(0, Math.ceil(facts.length / 2))
  const spikeLimit = lowerBills.reduce((sum, bill) => sum + bill, 0) / Math.max(1, lowerBills.length) * 1.35
  const items = [null, ...facts]
  const checked = items.findIndex((fact) => (fact?.month ?? null) === month)
  const tabStop = ready && checked >= 0 ? checked : 0
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!ready || !['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length
    onChange(items[next]?.month ?? null, false)
    refs.current[next]?.focus()
  }
  return (
    <div className="bi-month-strip" role="radiogroup" aria-label="Mes del recibo">
      {items.map((fact, index) => {
        const value = fact?.month ?? null
        const spike = fact && facts.length >= 4 && spikeLimit > 0 && fact.billPEN > spikeLimit
        const title = fact
          ? ready ? `${monthLongLabel(fact.month)} · recibo ${fmtPEN(fact.billPEN)}` : 'Cargando el detalle…'
          : 'Todo el periodo (promedio)'
        return (
          <button key={value ?? 'all'} ref={(element) => { refs.current[index] = element }} type="button" role="radio"
            tabIndex={index === tabStop ? 0 : -1} aria-checked={index === checked} disabled={!!fact && !ready}
            aria-label={value ? monthLongLabel(value) : 'Todo'} title={title} onKeyDown={(event) => onKey(event, index)}
            onClick={(event) => onChange(value, event.detail > 0)}>
            {fact && <span className="bi-month-meter" data-spike={spike || undefined} aria-hidden="true">
              <span style={{ height: Math.max(3, Math.min(14, Math.round(fact.billPEN / max * 14))) }} />
            </span>}
            {value ? monthShortLabel(value) : 'Todo'}
          </button>
        )
      })}
    </div>
  )
}
