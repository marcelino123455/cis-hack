import { useEffect, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { monthLongLabel, type MonthFacts } from '@shared/months'
import { useUI } from '../../store'
import { useDataset, useMonthFacts } from '../../data/useDataset'
import { hrefToBi } from '../../nav'
import { GROUP_COLOR, fmtKw, fmtNum, fmtPEN } from '../../theme'
import { AnimatedNumber, Disclosure, cx } from './kit'
import { DayStrip } from './charts'
import { MAIN_GROUPS, fmtPct, hh, useMonthFlashRef, type MainGroup, type Model } from './model'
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

function formatPeakMoment(iso: string | undefined, month: string): string | null {
  if (!iso) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)
  if (!match) return null
  const day = Number(match[3])
  const time = `${match[4]}:${match[5]}`
  const mName = monthLongLabel(month).toLowerCase()
  return `el ${day} de ${mName} a las ${time}`
}

function monthSummarySentence(facts: MonthFacts, all: MonthFacts[]): { text: string; priceSpike: boolean } {
  const base = all[0]
  if (!base || facts.month === base.month) {
    const firstJump = all.find((f, i) => i > 0 && base && base.billPEN > 0 && f.billPEN > base.billPEN * 1.25)
    if (firstJump) {
      return {
        text: `Mes de referencia del periodo: el recibo todavía tenía la tarifa baja antes de subir desde ${monthLongLabel(firstJump.month).toLowerCase()}.`,
        priceSpike: false,
      }
    }
    return {
      text: 'Mes de referencia del periodo para comparar el consumo y el recibo de los meses siguientes.',
      priceSpike: false,
    }
  }
  const baseName = monthLongLabel(base.month).toLowerCase()
  const energyDelta = base.energyMWh > 0 ? (facts.energyMWh - base.energyMWh) / base.energyMWh : 0
  const billDelta = base.billPEN > 0 ? (facts.billPEN - base.billPEN) / base.billPEN : 0
  const billRatio = base.billPEN > 0 ? facts.billPEN / base.billPEN : 1

  if (Math.abs(energyDelta) < 0.12 && billDelta > 0.25) {
    return {
      text: `Consumió casi lo mismo que en ${baseName}, pero el recibo fue ${fmtNum(billRatio, 1)} veces mayor: lo que cambió fue el precio de la energía.`,
      priceSpike: true,
    }
  }
  if (billDelta > 0.25) {
    return {
      text: `El recibo fue ${fmtNum(billRatio, 1)} veces el de ${baseName}, por mayor consumo y variación en el precio de la energía.`,
      priceSpike: true,
    }
  }
  if (Math.abs(energyDelta) < 0.12 && Math.abs(billDelta) <= 0.15) {
    return {
      text: `Consumió y pagó casi lo mismo que en ${baseName}, sin saltos importantes en la tarifa.`,
      priceSpike: false,
    }
  }
  if (energyDelta >= 0.12) {
    return {
      text: `El consumo subió respecto a ${baseName}, lo que explica la mayor parte del cambio en el recibo.`,
      priceSpike: false,
    }
  }
  if (energyDelta <= -0.12) {
    return {
      text: `El consumo bajó respecto a ${baseName}, reduciendo la energía facturada del mes.`,
      priceSpike: false,
    }
  }
  return {
    text: `El recibo varió moderadamente frente a ${baseName} según el consumo del mes.`,
    priceSpike: false,
  }
}

function MonthOverview({ m, facts }: { m: Model; facts: MonthFacts }) {
  const setTab = useHud((s) => s.setTab)
  const allFacts = useDataset((s) => s.monthFacts)
  const dataFinding = useDataset((s) => s.findings.find((f) => f.category === 'datos'))
  const flashRef = useMonthFlashRef<HTMLDivElement>(facts.month)

  const base = allFacts[0]
  const isFirst = !base || facts.month === base.month
  const monthName = monthLongLabel(facts.month).toLowerCase()
  const baseName = base ? monthLongLabel(base.month).toLowerCase() : 'abril'
  const billRatio = !isFirst && base.billPEN > 0 ? facts.billPEN / base.billPEN : 1
  const priceRatio = !isFirst && base.energyPriceUSDperMWh > 0 ? facts.energyPriceUSDperMWh / base.energyPriceUSDperMWh : 1
  const peakMoment = formatPeakMoment(facts.maxDemandAt, facts.month)
  const synthesis = monthSummarySentence(facts, allFacts)

  const billComparison = isFirst
    ? 'Primer mes del periodo'
    : billRatio >= 1.25
      ? `${fmtNum(billRatio, 1)} veces el de ${baseName}`
      : Math.abs(billRatio - 1) < 0.03
        ? `Similar al de ${baseName}`
        : billRatio > 1
          ? `${fmtNum((billRatio - 1) * 100, 0)} % más que en ${baseName}`
          : `${fmtNum((1 - billRatio) * 100, 0)} % menos que en ${baseName}`

  const priceComparison = isFirst
    ? 'Precio base del periodo'
    : facts.energyPriceUSDperMWh <= 0 || base.energyPriceUSDperMWh <= 0
      ? null
      : priceRatio >= 1.25
        ? `${fmtNum(priceRatio, 1)} veces más que en ${baseName}`
        : Math.abs(priceRatio - 1) < 0.04
          ? `Casi igual que en ${baseName}`
          : priceRatio > 1
            ? `${fmtNum((priceRatio - 1) * 100, 0)} % más que en ${baseName}`
            : `${fmtNum((1 - priceRatio) * 100, 0)} % menos que en ${baseName}`

  const billedSplitTotal = facts.hpMWh + facts.hfpMWh
  const hpPct = billedSplitTotal > 0 ? (facts.hpMWh / billedSplitTotal) * 100 : 0
  const hfpPct = billedSplitTotal > 0 ? (facts.hfpMWh / billedSplitTotal) * 100 : 0
  const { findingsCount } = m.summary.savings

  return (
    <div className="flex flex-col gap-3 px-4 pb-4 pt-3.5">
      <div ref={flashRef} className="flex flex-col gap-3">
        {/* Cifra 1: Recibo del mes */}
        <section className="px-1 py-0.5" aria-labelledby="month-bill-title">
          <h2 id="month-bill-title" className="text-[14px] font-medium text-ink-2">
            Recibo de {monthName}
          </h2>
          <p className="num mt-1 text-[38px] font-medium leading-tight tracking-[-0.05em] text-ink">
            {fmtPEN(facts.billPEN)}
          </p>
          <p className="mt-1 text-[12px] text-ink-3">
            <span className={cx(billRatio >= 1.25 && 'font-medium text-warn')}>{billComparison}</span>
            {' · sin impuesto a las ventas.'}
          </p>
        </section>

        {/* Cifra 2: Precio de la energía */}
        <section className="hud-card px-3.5 py-2.5" aria-labelledby="month-price-title">
          <h3 id="month-price-title" className="text-[12px] font-medium text-ink-3">La energía costó</h3>
          <p className="num mt-0.5 text-[22px] font-medium leading-tight tracking-[-0.03em] text-ink">
            {facts.energyPriceUSDperMWh > 0
              ? `US$ ${fmtNum(facts.energyPriceUSDperMWh, facts.energyPriceUSDperMWh < 10 ? 1 : 0)} por MWh`
              : 'Sin dato en recibo'}
          </p>
          {priceComparison && (
            <p className={cx('mt-0.5 text-[12px]', priceRatio >= 1.25 ? 'font-medium text-warn' : 'text-ink-3')}>
              {priceComparison}
            </p>
          )}
        </section>

        {/* Cifra 3: Pico del mes */}
        <section className="hud-card px-3.5 py-2.5" aria-labelledby="month-peak-title">
          <h3 id="month-peak-title" className="text-[12px] font-medium text-ink-3">Pico del mes</h3>
          <p className="num mt-0.5 text-[22px] font-medium leading-tight tracking-[-0.03em] text-ink">
            {fmtKw(facts.maxDemandKw)}
          </p>
          {peakMoment && <p className="mt-0.5 text-[12px] text-ink-3">Registrado {peakMoment}.</p>}
        </section>

        {/* Frase de síntesis generada por reglas + enlace contextual al tablero */}
        <div
          className={cx(
            'rounded-[12px] px-3.5 py-2.5 text-[12.5px] leading-snug text-ink-2',
            synthesis.priceSpike
              ? 'bg-warn/[0.08] shadow-[0_0_0_1px_rgba(255,185,56,0.2)_inset]'
              : 'bg-white/[0.035] shadow-[0_0_0_1px_rgba(255,255,255,0.06)_inset]',
          )}
        >
          <p>{synthesis.text}</p>
          <a
            href="/bi"
            onClick={(ev) => {
              if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
              ev.preventDefault()
              const ui = useUI.getState()
              window.location.assign(hrefToBi({ siteId: ui.siteId, month: facts.month, dayType: ui.dayType }))
            }}
            className="hud-pressable group mt-2 inline-flex items-center gap-1.5 rounded-md text-[12px] font-medium text-cool hover:text-ink"
          >
            <span>Comparar mes a mes en el tablero</span>
            <ArrowRight size={13} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5" />
          </a>
        </div>
      </div>

      {/* Un solo botón principal por panel */}
      {findingsCount > 0 && (
        <button
          type="button"
          onClick={() => { closeFinding(); setTab('findings') }}
          className="hud-pressable group flex items-center justify-between gap-2 rounded-xl bg-volt px-3.5 py-2.5 text-left text-[13px] font-semibold text-bg hover:brightness-105"
        >
          {findingsCount === 1 ? 'Ver la recomendación' : `Ver las ${findingsCount} recomendaciones`}
          <ArrowRight size={15} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
        </button>
      )}

      {/* Plegable «Ver más»: energía facturada, reparto sin jerga y cobertura global */}
      <Disclosure label="Ver más">
        <div className="space-y-3 divide-y divide-line">
          <section>
            <h3 className="font-medium text-ink">Energía facturada en {monthName}</h3>
            <p className="num mt-0.5 text-[14px] font-medium text-ink">{fmtNum(facts.energyMWh, 1)} MWh</p>
            {billedSplitTotal > 0 && (
              <dl className="mt-2 space-y-1.5 text-[12px]">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">Cuando la luz es más cara (18 a 23 h)</dt>
                  <dd className="num shrink-0 font-medium text-ink">{fmtNum(facts.hpMWh, 1)} MWh ({fmtPct(hpPct, 0)})</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">Resto del día</dt>
                  <dd className="num shrink-0 font-medium text-ink">{fmtNum(facts.hfpMWh, 1)} MWh ({fmtPct(hfpPct, 0)})</dd>
                </div>
              </dl>
            )}
          </section>
          <p className="pt-3">
            En todo el periodo medido, los medidores explican cerca del <strong className="num text-ink">{fmtPct(m.summary.energy.coverageVsBillPct, 0)}</strong> de lo facturado en los recibos.
            {dataFinding && (
              <button
                type="button"
                onClick={() => showFinding(dataFinding)}
                className="mt-1 block rounded text-left font-medium text-cool hover:underline"
              >
                Ver cómo ampliar la medición
              </button>
            )}
          </p>
        </div>
      </Disclosure>
    </div>
  )
}

export function Overview({ m }: { m: Model }) {
  const facts = useMonthFacts()
  const setTab = useHud((s) => s.setTab)

  if (facts) return <MonthOverview m={m} facts={facts} />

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
          className="hud-pressable group flex items-center justify-between gap-2 rounded-xl bg-volt px-3.5 py-2.5 text-left text-[13px] font-semibold text-bg hover:brightness-105"
        >
          {findingsCount === 1 ? 'Ver la recomendación' : `Ver las ${findingsCount} recomendaciones`}
          <ArrowRight size={15} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
        </button>
      )}
      <StoreDetails m={m} />
    </div>
  )
}
