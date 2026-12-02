import { useRef } from 'react'
import { motion } from 'framer-motion'
import { AlertTriangle, ArrowRight, Info } from 'lucide-react'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { GROUP_COLOR, fmtKw, fmtKwh, fmtNum, fmtPEN, heat } from '../../theme'
import { AnimatedNumber, Chip, Disclosure, Eyebrow, cx } from './kit'
import { DayStrip, MonthBars } from './charts'
import { GROUP_LABEL, MAIN_GROUPS, PEAK_HOURS_TEXT, extras, firstClause, fmtPct, hh, monthLong, monthShort, spikeMonths, type Model } from './model'
import { showFinding } from './Findings'
import { useHud } from './layout'


const spring = { duration: 0.35, ease: [0.22, 1, 0.36, 1] as const }

/** Cuenta animada de un monto en soles, con el "S/" más tenue. */
function Money({ value, className, symClass }: { value: number; className?: string; symClass?: string }) {
  return (
    <span className={cx('num whitespace-nowrap', className)}>
      <span className={cx('mr-[0.18em] font-normal text-ink-3', symClass)}>S/</span>
      <AnimatedNumber value={value} format={(n) => fmtNum(Math.round(n))} />
    </span>
  )
}

/* ═════════ 1. Gasto mensual (héroe) ═════════ */
function Hero({ m }: { m: Model }) {
  const bills = useDataset((s) => s.bills)
  const findings = useDataset((s) => s.findings)
  const setTab = useHud((s) => s.setTab)
  const { money } = m.summary
  const x = extras(m.summary).money
  const igv = x?.igvIncluded === false ? 'sin IGV' : x?.igvIncluded === true ? 'con IGV' : 'todo incluido'
  const totals = bills.map((b) => b.totalAllInPEN)
  const spikes = spikeMonths(totals)
  const last = spikes.length ? spikes[spikes.length - 1] : -1
  const notes = last >= 0 ? [...(bills[last].notes ?? [])].sort((a, b) => b.length - a.length) : []
  const spikeNote = notes[0] ? `${monthLong(bills[last].month)}: ${firstClause(notes[0])}` : undefined
  const why = findings.find((f) => f.category === 'tarifa' && /precio|cuesta|triple|energ/i.test(f.title))
  const recent = x?.recentMonthlyBillPEN
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} aria-label="Gasto mensual" className="px-1">
      <Eyebrow>Gasto mensual medio en luz</Eyebrow>
      <div className="mt-2 flex items-baseline gap-2">
        <Money value={money.avgMonthlyBillPEN} className="text-[46px] font-medium leading-none tracking-[-0.045em] text-ink" symClass="text-[22px]" />
        <span className="text-[12px] text-ink-3">{igv}</span>
      </div>
      <p className="mt-2 text-[12.5px] leading-snug text-ink-2">
        Unos <span className="tn font-medium text-ink">{fmtPEN(money.annualizedBillPEN, true)}</span> al año. Cada kWh sale en promedio a{' '}
        <span className="tn font-medium text-ink">S/&nbsp;{fmtNum(money.avgPricePerKwhPEN, 2)}</span>.
        {recent && recent > money.avgMonthlyBillPEN * 1.08 && (
          <> En los últimos meses ya sube a <span className="tn font-medium text-warn">{fmtPEN(recent, true)}</span> al mes.</>
        )}
      </p>
      {bills.length > 0 && (
        <div className="mt-4">
          <MonthBars
            values={totals}
            labels={bills.map((b) => monthShort(b.month))}
            color="var(--color-ink-2)"
            flag={(i) => spikes.includes(i)}
            format={(v) => fmtPEN(v)}
            height={44}
          />
          {spikeNote && (
            <p className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-snug text-warn">
              <AlertTriangle size={13} className="mt-px shrink-0" />
              <span className="min-w-0">
                <span className="clamp-3" title={spikeNote}>{spikeNote}.</span>
                {why && (
                  <button type="button" onClick={() => { setTab('findings'); showFinding(why) }} className="mt-0.5 inline-flex items-center gap-1 font-medium text-warn underline decoration-warn/40 underline-offset-2 transition-colors hover:text-ink">
                    Ver por qué sube <ArrowRight size={11} />
                  </button>
                )}
              </span>
            </p>
          )}
        </div>
      )}
    </motion.section>
  )
}

/* ═════════ 2. Ahorro detectado ═════════ */
function Savings({ m }: { m: Model }) {
  const setTab = useHud((s) => s.setTab)
  const { annualPEN, findingsCount, pctOfBill } = m.summary.savings
  const extra = extras(m.summary).savings
  const span = annualPEN.high - annualPEN.low
  const pos = span > 0 ? Math.min(1, Math.max(0, (annualPEN.base - annualPEN.low) / span)) : 0.5
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.05 }}
      className="hud-volt-card relative overflow-hidden p-4" aria-label="Ahorro detectado"
    >
      <div className="flex items-center justify-between">
        <Eyebrow className="!text-volt/80">Ahorro detectado al año</Eyebrow>
        <Chip tone="volt">{fmtPct(pctOfBill)} del recibo</Chip>
      </div>
      <div className="mt-2.5 flex items-baseline gap-2">
        <Money value={annualPEN.base} className="text-[36px] font-medium leading-none tracking-[-0.04em] text-volt" symClass="!text-volt/60 text-[18px]" />
        <span className="text-[12px] text-ink-3">sin IGV</span>
      </div>

      <div className="mt-5" aria-label={`Rango de ahorro entre ${fmtPEN(annualPEN.low)} y ${fmtPEN(annualPEN.high)}`}>
        <div className="relative h-[6px] rounded-full bg-white/[0.07]">
          <div className="absolute inset-y-0 rounded-full" style={{ left: 0, right: 0, background: 'linear-gradient(90deg, rgb(200 243 60 / 0.14), rgb(200 243 60 / 0.5))' }} />
          <motion.div
            initial={{ left: '0%' }} animate={{ left: `${pos * 100}%` }} transition={{ ...spring, delay: 0.25, duration: 0.7 }}
            className="absolute top-1/2 h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#10160a] bg-volt shadow-[0_0_14px_rgba(200,243,60,0.8)]"
          />
        </div>
        <div className="mt-2.5 flex justify-between text-[11.5px]">
          <div>
            <div className="text-ink-3">Mínimo prudente</div>
            <div className="num font-medium text-ink-2">{fmtPEN(annualPEN.low)}</div>
          </div>
          <div className="text-right">
            <div className="text-ink-3">Máximo posible</div>
            <div className="num font-medium text-ink-2">{fmtPEN(annualPEN.high)}</div>
          </div>
        </div>
      </div>

      {extra?.excludesNegotiation && extra.negotiationUpsidePEN ? (
        <p className="mt-3.5 rounded-[10px] bg-cool/[0.08] px-3 py-2 text-[12px] leading-snug text-ink-2 shadow-[0_0_0_1px_rgba(76,201,240,0.18)_inset]">
          Aparte, <span className="tn font-medium text-cool">hasta {fmtPEN(extra.negotiationUpsidePEN, true)}</span> más al año si se renegocia el precio de la energía (no está incluido en esta cifra).
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => setTab('findings')}
        className="group mt-4 flex w-full items-center justify-between rounded-[10px] bg-volt/10 px-3 py-2 text-[12.5px] font-medium text-volt transition-colors hover:bg-volt/16"
      >
        <span>Ver los {findingsCount} hallazgos</span>
        <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
      </button>
    </motion.section>
  )
}

/* ═════════ 3. ¿Dónde se va la energía? ═════════ */
function Split({ m }: { m: Model }) {
  const byId = useDataset((s) => s.byId)
  const highlight = useUI((s) => s.highlight)
  const { sharePct, totalMeasuredKwh } = m.summary.energy
  const prev = useRef<{ ids: string[]; label: string | null } | null>(null)
  const rows = MAIN_GROUPS.map((g) => ({ g, pct: sharePct[g], kwh: (sharePct[g] / 100) * totalMeasuredKwh }))
  const enter = (g: (typeof MAIN_GROUPS)[number]) => {
    const st = useUI.getState()
    prev.current = { ids: st.highlightIds, label: st.highlightLabel }
    highlight(Object.values(byId).filter((e) => e.group === g).map((e) => e.id), GROUP_LABEL[g])
  }
  const leave = () => {
    const p = prev.current
    prev.current = null
    if (p && p.ids.length) highlight(p.ids, p.label)
    else useUI.getState().clearHighlight()
  }
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.1 }} className="hud-card p-4" aria-label="Dónde se va la energía">
      <Eyebrow>¿Dónde se va la energía?</Eyebrow>
      <div className="mt-3.5 flex h-3 w-full gap-[3px] overflow-hidden rounded-full" role="img" aria-label={rows.map((r) => `${GROUP_LABEL[r.g]} ${fmtPct(r.pct, 0)}`).join(', ')}>
        {rows.map((r, i) => (
          <motion.div
            key={r.g}
            onMouseEnter={() => enter(r.g)} onMouseLeave={leave}
            initial={{ flexGrow: 0 }} animate={{ flexGrow: r.pct }} transition={{ ...spring, delay: 0.2 + i * 0.08, duration: 0.8 }}
            className="h-full min-w-[3px] cursor-default rounded-[4px] transition-[filter] duration-150 hover:brightness-125"
            style={{ background: GROUP_COLOR[r.g], flexBasis: 0 }}
          />
        ))}
      </div>
      <ul className="mt-3 space-y-0.5">
        {rows.map((r) => (
          <li
            key={r.g}
            onMouseEnter={() => enter(r.g)} onMouseLeave={leave}
            className="-mx-2 flex cursor-default items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/[0.045]"
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: GROUP_COLOR[r.g] }} />
            <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{GROUP_LABEL[r.g]}</span>
            <span className="num text-[11.5px] text-ink-3">{fmtKwh(r.kwh)}</span>
            <span className="num w-[52px] text-right text-[13px] font-medium text-ink">{fmtPct(r.pct, 0)}</span>
          </li>
        ))}
      </ul>
    </motion.section>
  )
}

/* ═════════ 4. Con la tienda cerrada ═════════ */
function Closed({ m }: { m: Model }) {
  const { closedHoursPct, storeOpenHours: [open, close] } = m.summary.energy
  const groups = m.groupSeries('weekday')
  const total = Array.from({ length: 24 }, (_, h) => groups.hvac[h] + groups.lighting[h] + groups.emergency[h])
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.15 }} className="hud-card p-4" aria-label="Energía con la tienda cerrada">
      <Eyebrow>Con la tienda cerrada</Eyebrow>
      <div className="mt-2.5 flex items-center gap-4">
        <div className="num shrink-0 text-[36px] font-medium leading-none tracking-[-0.04em] text-warn">
          <AnimatedNumber value={closedHoursPct} format={(n) => fmtNum(Math.round(n))} />
          <span className="ml-1 text-[20px] text-warn/70">%</span>
        </div>
        <p className="text-[12.5px] leading-snug text-ink-2">
          de la energía se gasta entre las <span className="tn text-ink">{hh(close)}</span> y las <span className="tn text-ink">{hh(open)}</span>, cuando no hay clientes.
        </p>
      </div>
      <div className="mt-3">
        <DayStrip values={total} open={open} close={close} />
      </div>
      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-ink-3">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-warn/40" />Cerrada</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-3 rounded-full bg-white/50" />Día laborable</span>
      </div>
    </motion.section>
  )
}

/* ═════════ 5. Medidor de demanda ═════════ */
function Demand({ m }: { m: Model }) {
  const { demand } = m.summary
  const { pricePerKwPeakPENmonth } = m.summary.money
  const max = Math.max(demand.maxHpKw, demand.maxHfpKw)
  const ratio = Math.min(1.2, max / demand.contractedKw)
  const N = 40
  const filled = Math.round(Math.min(1, ratio) * N)
  const tone = ratio >= 0.95 ? 'hot' : ratio >= 0.85 ? 'warn' : 'save'
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.2 }} className="hud-card p-4" aria-label="Demanda máxima">
      <Eyebrow>El pico que se cobra cada mes</Eyebrow>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-1.5">
          <span className="num text-[32px] font-medium leading-none tracking-[-0.04em] text-ink">
            <AnimatedNumber value={max} format={(n) => fmtNum(Math.round(n))} />
          </span>
          <span className="text-[13px] text-ink-3">kW</span>
        </div>
        <Chip tone={tone}>{fmtPct(demand.contractUsagePct)} del contrato</Chip>
      </div>
      <div className="mt-3.5 flex h-[22px] items-stretch gap-[2px]" role="img" aria-label={`${fmtPct(demand.contractUsagePct)} de la potencia contratada`}>
        {Array.from({ length: N }, (_, i) => (
          <motion.span
            key={i}
            initial={{ opacity: 0.2 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 + i * 0.012, duration: 0.25 }}
            className="flex-1 rounded-[2px]"
            style={i < filled ? { background: heat(0.35 + (i / N) * 0.65), boxShadow: i === filled - 1 ? `0 0 12px ${heat(0.35 + (i / N) * 0.65)}` : undefined } : { background: 'rgb(255 255 255 / 0.075)' }}
          />
        ))}
      </div>
      <div className="num mt-1.5 flex justify-between text-[10.5px] text-ink-3"><span>0</span><span>{fmtNum(demand.contractedKw)} kW contratados</span></div>
      <p className="mt-3 text-[12px] leading-snug text-ink-2">
        Es el momento de mayor potencia del mes, y se cobra todos los meses aunque dure minutos. Cada kW de pico cuesta
        {' '}<span className="tn font-medium text-ink">≈ {fmtPEN(pricePerKwPeakPENmonth)}</span> al mes.
      </p>
      <dl className="mt-3 divide-y divide-line border-t border-line text-[12.5px]">
        <div className="flex items-center justify-between gap-3 py-2">
          <dt className="min-w-0 text-ink-2" title={`Hora punta: ${PEAK_HOURS_TEXT}`}>En hora punta <span className="text-ink-3">({PEAK_HOURS_TEXT})</span></dt>
          <dd className="num shrink-0 font-medium text-ink">{fmtKw(demand.maxHpKw)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2">
          <dt className="text-ink-2">Resto del día</dt>
          <dd className="num font-medium text-ink">{fmtKw(demand.maxHfpKw)}</dd>
        </div>
      </dl>
    </motion.section>
  )
}

/* ═════════ 6. Top 5 de equipos ═════════ */
function TopFive({ m }: { m: Model }) {
  const { select, flyTo, hover } = useUI.getState()
  const byId = useDataset((s) => s.byId)
  const top = m.summary.topEquipment.slice(0, 5)
  const max = Math.max(1, ...top.map((t) => t.pct))
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.25 }} className="hud-card p-2 pb-1.5" aria-label="Los 5 equipos que más consumen">
      <div className="flex items-center justify-between px-2.5 pb-1 pt-2.5">
        <Eyebrow>Quién consume más</Eyebrow>
        <span className="text-[11px] text-ink-3">Clic para verlo en el edificio</span>
      </div>
      <ul>
        {top.map((t, i) => {
          const e = byId[t.id]
          if (!e) return null
          const color = GROUP_COLOR[e.group]
          return (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => { select(t.id); flyTo(t.id) }}
                onMouseEnter={() => hover(t.id)} onMouseLeave={() => hover(null)}
                className="group flex w-full items-center gap-3 rounded-[11px] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.055]"
              >
                <span className="num w-3.5 shrink-0 text-[11px] text-ink-3">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-ink">{e.name}</span>
                    <span className="num shrink-0 text-[13px] font-medium text-ink">{fmtPct(t.pct)}</span>
                  </span>
                  <span className="mt-1.5 flex items-center gap-2">
                    <span className="h-[4px] flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                      <motion.span
                        initial={{ width: 0 }} animate={{ width: `${(t.pct / max) * 100}%` }} transition={{ ...spring, delay: 0.35 + i * 0.06, duration: 0.7 }}
                        className="block h-full rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}` }}
                      />
                    </span>
                    <span className="num w-[58px] shrink-0 text-right text-[11px] text-ink-3">{fmtPEN(t.costPEN, true)}</span>
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </motion.section>
  )
}

/* ═════════ 7. Nota de honestidad ═════════ */
function Honesty({ m }: { m: Model }) {
  const findings = useDataset((s) => s.findings)
  const setTab = useHud((s) => s.setTab)
  const openFinding = useUI((s) => s.openFinding)
  const { coverageVsBillPct } = m.summary.energy
  const dataFinding = findings.find((f) => f.category === 'datos')
  const notes = m.summary.dataQuality
  return (
    <motion.section initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ ...spring, delay: 0.3 }} className="rounded-[14px] border border-dashed border-line-strong p-3.5" aria-label="Qué tan completos son los datos">
      <div className="flex gap-2.5">
        <Info size={15} className="mt-0.5 shrink-0 text-cool" />
        <div className="min-w-0 text-[12.5px] leading-relaxed text-ink-2">
          <p>
            <span className="font-medium text-ink">Lo que medimos explica ≈ {fmtPct(coverageVsBillPct, 0)}</span> de la energía que le factura la concesionaria. El{' '}
            <span className="tn">{fmtNum(100 - coverageVsBillPct)} %</span> restante no pasa por ningún medidor del que tengamos datos (pérdidas y cargas sin medir). Lo decimos para no prometer de más.
          </p>
          {dataFinding && (
            <button
              type="button"
              onClick={() => { setTab('findings'); openFinding(dataFinding.id) }}
              className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-cool transition-colors hover:text-ink"
            >
              Qué hacer al respecto <ArrowRight size={12} />
            </button>
          )}
        </div>
      </div>
      {notes.length > 0 && (
        <div className="mt-3">
          <Disclosure label="Avisos sobre los datos" hint={notes.length}>
            <ul className="list-disc space-y-1 pl-4 marker:text-ink-3">
              {notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          </Disclosure>
        </div>
      )}
    </motion.section>
  )
}

export function Overview({ m }: { m: Model }) {
  return (
    <div className="flex flex-col gap-3 px-4 pb-6 pt-3">
      <Hero m={m} />
      <Savings m={m} />
      <Split m={m} />
      <Closed m={m} />
      <Demand m={m} />
      <TopFive m={m} />
      <Honesty m={m} />
    </div>
  )
}
