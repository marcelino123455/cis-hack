import { useEffect, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { GROUP_COLOR, fmtKw, fmtPEN } from '../../theme'
import { AnimatedNumber, Disclosure } from './kit'
import { DayStrip } from './charts'
import { MAIN_GROUPS, fmtPct, hh, type MainGroup, type Model } from './model'
import { closeFinding, showFinding } from './Findings'
import { useHud } from './layout'

const SPLIT_LABEL: Record<MainGroup, string> = {
  hvac: 'Aire acondicionado',
  lighting: 'Luces',
  emergency: 'Otros',
}

function EnergySplit({ m }: { m: Model }) {
  const preview = useRef<{ ids: string[]; previous: string[]; label: string | null } | null>(null)

  function clearPreview() {
    const active = preview.current
    preview.current = null
    const ui = useUI.getState()
    if (active && ui.highlightIds === active.ids) ui.highlight(active.previous, active.label)
  }

  function highlightGroup(group: MainGroup) {
    clearPreview()
    const ui = useUI.getState()
    const ids = Object.values(m.byId).filter((e) => e.group === group).map((e) => e.id)
    preview.current = { ids, previous: ui.highlightIds, label: ui.highlightLabel }
    ui.highlight(ids, SPLIT_LABEL[group])
  }

  useEffect(() => clearPreview, [])

  return (
    <section className="hud-card px-4 py-3" aria-labelledby="energy-split-title">
      <h2 id="energy-split-title" className="text-[14px] font-semibold text-ink">¿Dónde se va la energía?</h2>
      <ul className="mt-2 divide-y divide-line">
        {MAIN_GROUPS.map((group) => (
          <li
            key={group}
            onMouseEnter={() => highlightGroup(group)} onMouseLeave={clearPreview}
            className="flex items-center gap-2.5 py-2 text-[13px] hover:bg-white/[0.045]"
          >
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: GROUP_COLOR[group] }} />
            <span className="flex-1 text-ink-2">{SPLIT_LABEL[group]}</span>
            <span className="num font-medium text-ink">{fmtPct(m.summary.energy.sharePct[group], 0)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function StoreDetails({ m }: { m: Model }) {
  const advanced = useHud((s) => s.advanced)
  const dataFinding = useDataset((s) => s.findings.find((f) => f.category === 'datos'))
  const { demand, energy, topEquipment, dataQuality } = m.summary
  const [open, close] = energy.storeOpenHours
  const groups = m.groupSeries('weekday')
  const total = groups.hvac.map((kw, hour) => kw + groups.lighting[hour] + groups.emergency[hour])

  return (
    <Disclosure label="Sobre estos datos">
      <div className="space-y-3 divide-y divide-line">
        <p>
          Lo medido explica cerca del <strong className="text-ink">{fmtPct(energy.coverageVsBillPct, 0)}</strong> de la energía que aparece en el recibo.
          {dataFinding && (
            <button
              type="button" onClick={() => showFinding(dataFinding)}
              className="mt-1 block rounded text-left font-medium text-cool hover:underline"
            >
              Ver cómo ampliar la medición
            </button>
          )}
        </p>
        <section className="pt-3">
          <h3 className="font-medium text-ink">El pico de potencia que se cobra cada mes</h3>
          <p>Llegó a <span className="num">{fmtKw(Math.max(demand.maxHpKw, demand.maxHfpKw))}</span> de los <span className="num">{fmtKw(demand.contractedKw)}</span> contratados.</p>
        </section>
        <section className="pt-3">
          <h3 className="font-medium text-ink">Energía con la tienda cerrada</h3>
          <p className="mb-2">Entre las {hh(close)} y las {hh(open)} se usa el <span className="num">{fmtPct(energy.closedHoursPct, 0)}</span> de la energía medida.</p>
          <DayStrip values={total} open={open} close={close} />
        </section>
        <section className="pt-3">
          <h3 className="font-medium text-ink">Equipos que más consumen</h3>
          <ul className="mt-1">
            {topEquipment.slice(0, 5).map(({ id, pct }) => {
              const equipment = m.byId[id]
              if (!equipment) return null
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => {
                      const ui = useUI.getState()
                      ui.setView('building')
                      ui.select(id)
                      ui.flyTo(id)
                    }}
                    onMouseEnter={() => useUI.getState().hover(id)} onMouseLeave={() => useUI.getState().hover(null)}
                    className="flex w-full justify-between gap-2 rounded-lg py-1.5 text-left hover:text-ink"
                  >
                    <span>{equipment.name}</span>
                    <span className="num shrink-0">{fmtPct(pct)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
        {advanced && dataQuality.length > 0 && (
          <ul className="list-disc space-y-1 pl-4 pt-3">{dataQuality.map((note) => <li key={note}>{note}</li>)}</ul>
        )}
      </div>
    </Disclosure>
  )
}

export function Overview({ m }: { m: Model }) {
  const setTab = useHud((s) => s.setTab)
  const { money, savings } = m.summary
  const { annualPEN, findingsCount } = savings
  const taxNote = money.igvIncluded === false ? ', sin impuesto a las ventas' : money.igvIncluded ? ', con impuesto a las ventas' : ''

  return (
    <div className="flex flex-col gap-3.5 px-4 pb-4 pt-3.5">
      <section className="px-1 py-1" aria-labelledby="monthly-bill-title">
        <h2 id="monthly-bill-title" className="text-[14px] font-medium text-ink-2">Gasto mensual en luz</h2>
        <AnimatedNumber value={money.avgMonthlyBillPEN} format={fmtPEN} className="num mt-1 block text-[40px] font-medium leading-tight tracking-[-0.05em] text-ink" />
        <p className="mt-1 text-[12px] text-ink-3">Promedio de los recibos{taxNote}.</p>
      </section>
      <section className="hud-volt-card px-4 py-3" aria-labelledby="annual-savings-title">
        <h2 id="annual-savings-title" className="text-[14px] font-medium text-ink-2">Podríamos ahorrar</h2>
        <p className="mt-1 flex items-baseline gap-2">
          <AnimatedNumber value={annualPEN.base} format={fmtPEN} className="num text-[32px] font-medium leading-tight tracking-[-0.045em] text-volt" />
          <span className="text-[13px] text-ink-2">al año</span>
        </p>
        <p className="mt-1 text-[12px] text-ink-3">Entre <span className="num">{fmtPEN(annualPEN.low)}</span> y <span className="num">{fmtPEN(annualPEN.high)}</span></p>
      </section>
      <EnergySplit m={m} />
      {findingsCount > 0 && (
        <button
          type="button"
          onClick={() => { closeFinding(); setTab('findings') }}
          className="group flex items-center justify-between gap-2 rounded-xl bg-volt px-3.5 py-2.5 text-left text-[13px] font-semibold text-bg hover:brightness-105"
        >
          {findingsCount === 1 ? 'Ver la recomendación' : `Ver las ${findingsCount} recomendaciones`}
          <ArrowRight size={15} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
        </button>
      )}
      <StoreDetails m={m} />
    </div>
  )
}
