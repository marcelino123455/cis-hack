import { useMemo } from 'react'
import { buildBillBridge } from '@shared/billBridge'
import { monthLongLabel, monthShortLabel, type MonthFacts } from '@shared/months'
import type { Bill } from '@shared/types'
import { fmtKwh, fmtNum, fmtPEN } from '../theme'
import { Disclosure, useElementWidth } from '../ui/hud/kit'
import { BillBridgeChart } from './BillBridgeChart'
import type { OnMonthChange } from './MonthStrip'
import { tickIndices } from './ticks'

const monthName = (month: string) => monthLongLabel(month).toLowerCase()
const billInk = 'var(--color-cool)'
const energyInk = 'var(--color-volt)'

function comparison(facts: MonthFacts[], selected?: MonthFacts) {
  const first = facts[0]
  const last = facts.at(-1)
  const target = selected && selected !== first ? selected : last
  if (!first || !target || target === first || first.billPEN <= 0 || first.energyMWh <= 0) return undefined

  const ratio = target.billPEN / first.billPEN
  const stableEnergy = Math.abs(target.energyMWh / first.energyMWh - 1) <= 0.12
  const priceUp = first.energyPriceUSDperMWh > 0 && target.energyPriceUSDperMWh > first.energyPriceUSDperMWh
  const priceExplains = stableEnergy && ratio >= 1.25 && priceUp
  const months = `En ${monthName(target.month)}, frente a ${monthName(first.month)}`
  return {
    title: priceExplains ? 'Subió el precio de la luz' : 'Recibo y consumo por mes',
    text: priceExplains
      ? `${months}, el recibo se multiplicó por ${fmtNum(ratio, 1)} y el consumo casi no cambió.`
      : `${months}, el consumo ${stableEnergy ? 'casi no cambió' : target.energyMWh > first.energyMWh ? 'subió' : 'bajó'} y el recibo ${ratio === 1 ? 'se mantuvo' : ratio > 1 ? 'subió' : 'bajó'}.`,
  }
}

/** Gráfico mensual de barras + línea (sirve también de selector de mes). */
function MonthlySeries({ facts, month, ready, onChange }: {
  facts: MonthFacts[]
  month: string | null
  ready: boolean
  onChange: OnMonthChange
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const selectedIndex = facts.findIndex((fact) => fact.month === month)
  const detail = facts[selectedIndex] ?? facts.at(-1)
  const baseline = 138
  const plotHeight = 122
  const billMax = Math.max(1, ...facts.map((fact) => fact.billPEN)) * 1.08
  const energyMax = Math.max(1, ...facts.map((fact) => fact.energyMWh)) * 1.08
  const band = width / Math.max(1, facts.length)
  // Seis meses caben completos (3 letras cada uno): ningún mes sin nombre bajo su barra.
  const ticks = new Set(
    band >= 40 ? facts.map((_, index) => index) : tickIndices(facts.length, width, 48, selectedIndex),
  )
  const x = (index: number) => (index + 0.5) * band
  const y = (value: number, max: number) => baseline - plotHeight * Math.max(0, value) / max
  const barWidth = Math.min(56, band * 0.62)
  const points = facts.map((fact, index) => `${x(index)},${y(fact.energyMWh, energyMax)}`).join(' ')

  return (
    <>
      <div className="bi-story-legend">
        <span><i style={{ background: billInk }} /> Recibo <span className="text-ink-3">· sin IGV</span></span>
        <span><i className="bi-story-line" style={{ background: energyInk }} /> Energía facturada</span>
      </div>
      <div className="overflow-x-auto">
        <div ref={ref} className="bi-story-plot" style={{ minWidth: facts.length * 40 }}>
          {width > 0 && <svg width="100%" height={baseline} aria-hidden="true">
            {[0, 1, 2, 3].map((step) => (
              <line key={step} x1={0} x2={width} y1={baseline - step * 38 - 0.5} y2={baseline - step * 38 - 0.5} stroke="rgb(31 41 46 / 0.12)" />
            ))}
            {facts.map((fact, index) => {
              const active = fact.month === month
              const top = y(fact.billPEN, billMax)
              return (
                <g key={fact.month}>
                  {active && <rect x={x(index) - band / 2 + 2} y={0} width={Math.max(0, band - 4)} height={baseline} rx={8} fill="rgb(8 145 178 / 0.08)" />}
                  <rect x={x(index) - barWidth / 2} y={top} width={barWidth} height={baseline - top}
                    rx={Math.min(4, barWidth / 2)} fill={billInk} opacity={active ? 1 : 0.78} />
                </g>
              )
            })}
            <polyline points={points} fill="none" stroke={energyInk} strokeWidth={2} />
            {facts.map((fact, index) => <circle key={fact.month} cx={x(index)} cy={y(fact.energyMWh, energyMax)}
              r={fact.month === month ? 4.5 : 3} fill={energyInk} stroke="var(--color-panel-solid)" strokeWidth={1.5} />)}
          </svg>}
          <div className="bi-story-targets" role="group" aria-label="Elegir mes en el gráfico">
            {facts.map((fact, index) => (
              <button key={fact.month} type="button" aria-pressed={month === fact.month} disabled={!ready}
                aria-label={`Ver ${monthName(fact.month)}`} title={ready ? `${monthLongLabel(fact.month)} · ${fmtPEN(fact.billPEN)} · ${fmtKwh(fact.energyMWh * 1000)}` : 'Cargando el detalle…'}
                onClick={(e) => onChange(fact.month, e.detail > 0)}>
                {ticks.has(index) && <span>{monthShortLabel(fact.month)}</span>}
              </button>
            ))}
          </div>
        </div>
      </div>
      {detail && (
        <div className="bi-story-readout">
          <span>{monthLongLabel(detail.month)}</span>
          <strong>{fmtPEN(detail.billPEN)}</strong>
          <strong>{fmtKwh(detail.energyMWh * 1000)}</strong>
        </div>
      )}
    </>
  )
}

function MonthlyTable({ facts }: { facts: MonthFacts[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead><tr><th>Mes</th><th className="text-right">Recibo sin IGV</th><th className="text-right">Energía</th></tr></thead>
        <tbody>{facts.map((fact) => (
          <tr key={fact.month} className="border-t border-line">
            <td className="py-1.5 font-medium">{monthLongLabel(fact.month)}</td>
            <td className="text-right whitespace-nowrap">{fmtPEN(fact.billPEN)}</td>
            <td className="text-right whitespace-nowrap">{fmtKwh(fact.energyMWh * 1000)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export function MonthStory({ facts, bills, fx, month, ready, onChange }: {
  facts: MonthFacts[]
  bills?: Bill[]
  fx?: number
  month: string | null
  ready: boolean
  onChange: OnMonthChange
}) {
  const selected = facts.find((fact) => fact.month === month)
  const first = facts[0]
  const last = facts.at(-1)
  const target = selected && selected !== first ? selected : last

  const bridge = useMemo(() => {
    if (!bills?.length || fx === undefined || !first || !target || first.month === target.month) return null
    return buildBillBridge(bills, first.month, target.month, fx)
  }, [bills, fx, first, target])

  if (facts.length === 0) {
    return (
      <section className="glass bi-month-story" aria-labelledby="bi-month-story">
        <header><h3 id="bi-month-story">Recibo y consumo por mes</h3></header>
        <p className="py-8 text-[13px] text-ink-3">Aún no hay recibos para comparar.</p>
      </section>
    )
  }

  if (bridge) {
    return (
      <section className="glass bi-month-story" aria-labelledby="bi-month-story">
        <BillBridgeChart bridge={bridge} headingId="bi-month-story" />
        <div className="vatio-bridge-context">
          <Disclosure label="Mes a mes · elegir mes y ver recibos">
            <MonthlySeries facts={facts} month={month} ready={ready} onChange={onChange} />
            <div className="mt-3 border-t border-line pt-3">
              <MonthlyTable facts={facts} />
            </div>
          </Disclosure>
        </div>
      </section>
    )
  }

  // Respaldo cuando faltan subtotales en los recibos: mantiene la vista anterior con frase por umbrales.
  const story = comparison(facts, selected)
  return (
    <section className="glass bi-month-story" aria-labelledby="bi-month-story">
      <header>
        <h3 id="bi-month-story">{story?.title ?? 'Recibo y consumo por mes'}</h3>
        {story && <p>{story.text}</p>}
      </header>
      <MonthlySeries facts={facts} month={month} ready={ready} onChange={onChange} />
      <Disclosure label="Ver recibos por mes">
        <MonthlyTable facts={facts} />
      </Disclosure>
    </section>
  )
}
