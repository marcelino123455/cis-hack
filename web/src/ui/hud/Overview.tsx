import { useEffect, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { bridgeHeadline, fmtSolesSigned, type BillBridge } from '@shared/billBridge'
import { monthLongLabel, type MonthFacts } from '@shared/months'
import { useUI } from '../../store'
import { useBillBridge, useDataset, useMonthFacts } from '../../data/useDataset'
import { hrefToBi } from '../../nav'
import { plainName } from '../plainNames'
import { fmtKw, fmtNum, fmtPEN } from '../../theme'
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

const SPLIT_COLOR: Record<MainGroup, string> = {
  hvac: '#046bd2',
  lighting: '#0b8f7c',
  emergency: '#0891b2',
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
    <section className="rounded-[14px] border border-line bg-panel-solid px-4 py-3.5 shadow-[var(--shadow-card)]" aria-labelledby="energy-split-title">
      <h2 id="energy-split-title" className="text-[15px] font-semibold text-ink">Dónde se va la luz</h2>
      <ul className="mt-2 divide-y divide-line">
        {MAIN_GROUPS.map((group) => (
          <li
            key={group}
            onMouseEnter={() => highlightGroup(group)} onMouseLeave={clearPreview}
            className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-2 text-[14px] transition-colors duration-150 hover:bg-bg"
          >
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: SPLIT_COLOR[group] }} />
            <span className="flex-1 text-ink-2">{SPLIT_LABEL[group]}</span>
            <span className="num text-[15px] font-semibold text-ink">{fmtPct(m.summary.energy.sharePct[group], 0)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function StoreDetails({ m }: { m: Model }) {
  const advanced = useHud((s) => s.advanced)
  const dataFinding = useDataset((s) => s.findings.find((f) => f.category === 'datos'))
  const { money, demand, energy, topEquipment, dataQuality } = m.summary
  const [open, close] = energy.storeOpenHours
  const groups = m.groupSeries('weekday')
  const total = groups.hvac.map((kw, hour) => kw + groups.lighting[hour] + groups.emergency[hour])
  const taxNote = money.igvIncluded === false ? 'Montos sin impuesto a las ventas.' : money.igvIncluded ? 'Montos con impuesto a las ventas.' : null

  return (
    <Disclosure label="Ver más detalle">
      <div className="space-y-3.5 divide-y divide-line text-[13.5px]">
        <p>
          {taxNote && <span className="block text-ink-3">{taxNote} </span>}
          Los medidores registran cerca del <strong className="text-ink">{fmtPct(energy.coverageVsBillPct, 0)}</strong> de la electricidad que cobra el recibo.
          {dataFinding && (
            <button
              type="button" onClick={() => showFinding(dataFinding)}
              className="mt-1.5 block rounded text-left text-[14px] font-medium text-volt-dim hover:underline"
            >
              Cómo ampliar la medición
            </button>
          )}
        </p>
        <section className="pt-3">
          <h3 className="font-semibold text-ink">Consumo con tienda cerrada</h3>
          <p className="mb-2 mt-0.5">Entre las {hh(close)} y las {hh(open)} se usa el <span className="num font-semibold text-ink">{fmtPct(energy.closedHoursPct, 0)}</span> de la luz medida.</p>
          <DayStrip values={total} open={open} close={close} height={72} />
        </section>
        <section className="pt-3">
          <h3 className="font-semibold text-ink">Equipos que más gastan</h3>
          <ul className="mt-1.5 space-y-0.5">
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
                    className="-mx-2 flex min-h-[38px] w-[calc(100%+16px)] items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 hover:bg-bg hover:text-ink"
                  >
                    <span>{plainName(equipment)}</span>
                    <span className="num shrink-0 font-semibold">{fmtPct(pct)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
        <section className="pt-3">
          <h3 className="font-semibold text-ink">Pico mensual</h3>
          <p className="mt-0.5">Llegó a <span className="num text-ink">{fmtKw(Math.max(demand.maxHpKw, demand.maxHfpKw))}</span> de <span className="num text-ink">{fmtKw(demand.contractedKw)}</span> contratados.</p>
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
        text: `Tarifa base antes del aumento que empezó en ${monthLongLabel(firstJump.month).toLowerCase()}.`,
        priceSpike: false,
      }
    }
    return {
      text: 'Mes base para comparar los recibos siguientes.',
      priceSpike: false,
    }
  }
  const baseName = monthLongLabel(base.month).toLowerCase()
  const energyDelta = base.energyMWh > 0 ? (facts.energyMWh - base.energyMWh) / base.energyMWh : 0
  const billDelta = base.billPEN > 0 ? (facts.billPEN - base.billPEN) / base.billPEN : 0
  const billRatio = base.billPEN > 0 ? facts.billPEN / base.billPEN : 1

  if (Math.abs(energyDelta) < 0.12 && billDelta > 0.25) {
    return {
      text: `Consumo similar a ${baseName}, pero el recibo subió ${fmtNum(billRatio, 1)} veces por el precio de la luz.`,
      priceSpike: true,
    }
  }
  if (billDelta > 0.25) {
    return {
      text: `El recibo fue ${fmtNum(billRatio, 1)} veces el de ${baseName} por mayor consumo y precio.`,
      priceSpike: true,
    }
  }
  if (Math.abs(energyDelta) < 0.12 && Math.abs(billDelta) <= 0.15) {
    return {
      text: `Consumo y recibo muy parecidos a ${baseName}.`,
      priceSpike: false,
    }
  }
  if (energyDelta >= 0.12) {
    return {
      text: `El consumo subió frente a ${baseName} y elevó el recibo.`,
      priceSpike: false,
    }
  }
  if (energyDelta <= -0.12) {
    return {
      text: `El consumo bajó frente a ${baseName} y redujo el recibo.`,
      priceSpike: false,
    }
  }
  return {
    text: `El recibo varió levemente frente a ${baseName}.`,
    priceSpike: false,
  }
}

function MiniBridge({ bridge }: { bridge: BillBridge }) {
  const [consumo, precio, potencia, cargos] = bridge.steps
  const otrosPEN = potencia.deltaPEN + cargos.deltaPEN
  const rows = [
    {
      key: 'precio',
      label: 'Precio de la energía',
      delta: precio.deltaPEN,
      dominant: bridge.dominant === 'precio',
    },
    {
      key: 'consumo',
      label: 'Consumo',
      delta: consumo.deltaPEN,
      dominant: bridge.dominant === 'consumo',
    },
    {
      key: 'otros',
      label: 'Otros',
      delta: otrosPEN,
      dominant: bridge.dominant === 'potencia' || bridge.dominant === 'cargos',
    },
  ]

  return (
    <dl className="mt-2.5 divide-y divide-line border-t border-line pt-1">
      {rows.map((row) => {
        const down = row.delta < 0
        const dotClass = down
          ? 'bg-volt'
          : row.dominant && row.delta > 0
            ? 'bg-hot'
            : 'bg-ink-3/50'
        const valClass = down
          ? 'text-volt font-semibold'
          : row.dominant && row.delta > 0
            ? 'text-hot font-semibold'
            : 'text-ink font-medium'
        return (
          <div key={row.key} className="flex items-center justify-between gap-2 py-1.5 text-[13.5px]">
            <dt className="flex min-w-0 items-center gap-2 text-ink-2">
              <span aria-hidden="true" className={cx('size-2 shrink-0 rounded-full', dotClass)} />
              <span className="truncate">{row.label}</span>
            </dt>
            <dd className={cx('num shrink-0 whitespace-nowrap', valClass)}>
              {fmtSolesSigned(row.delta)}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

function MonthOverview({ m, facts }: { m: Model; facts: MonthFacts }) {
  const setTab = useHud((s) => s.setTab)
  const siteId = useUI((s) => s.siteId)
  const dayType = useUI((s) => s.dayType)
  const allFacts = useDataset((s) => s.monthFacts)
  const dataFinding = useDataset((s) => s.findings.find((f) => f.category === 'datos'))
  const flashRef = useMonthFlashRef<HTMLDivElement>(facts.month)

  const base = allFacts[0]
  const isFirst = !base || facts.month === base.month
  const bridge = useBillBridge(base?.month, facts.month)
  const monthName = monthLongLabel(facts.month).toLowerCase()
  const baseName = base ? monthLongLabel(base.month).toLowerCase() : 'abril'
  const billRatio = !isFirst && base.billPEN > 0 ? facts.billPEN / base.billPEN : 1
  const priceRatio = !isFirst && base.energyPriceUSDperMWh > 0 ? facts.energyPriceUSDperMWh / base.energyPriceUSDperMWh : 1
  const peakMoment = formatPeakMoment(facts.maxDemandAt, facts.month)
  const synthesis = !isFirst && bridge
    ? { text: bridgeHeadline(bridge), priceSpike: bridge.dominant === 'precio' }
    : monthSummarySentence(facts, allFacts)
  const biHref = hrefToBi({ siteId, month: facts.month, dayType })

  const billComparison = isFirst
    ? 'Primer mes registrado'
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
  const { annualPEN, findingsCount } = m.summary.savings

  return (
    <div className="flex flex-col gap-3.5 px-4 pb-4 pt-4">
      <div ref={flashRef} className="flex flex-col gap-3.5">
        {/* Cifra 1: Recibo del mes */}
        <section className="px-1" aria-labelledby="month-bill-title">
          <h2 id="month-bill-title" className="text-[14px] font-medium text-ink-2">
            Recibo de {monthName}
          </h2>
          <p className="num mt-1 text-[38px] font-semibold leading-tight tracking-[-0.04em] text-ink">
            {fmtPEN(facts.billPEN)}
          </p>
          <p className={cx('mt-1 text-[14px]', billRatio >= 1.25 ? 'font-semibold text-hot' : 'text-ink-3')}>
            {billComparison}
          </p>
        </section>

        {/* Cifra 2: Ahorro anual */}
        <section
          className="rounded-[14px] border border-[rgb(9_121_106/0.26)] bg-[radial-gradient(120%_90%_at_0%_0%,rgb(56_229_196/0.18),rgb(56_229_196/0)_65%),#ffffff] px-4 py-3.5 shadow-[var(--shadow-card)]"
          aria-labelledby="month-savings-title"
        >
          <h3 id="month-savings-title" className="text-[14px] font-medium text-ink-2">Puedes ahorrar</h3>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="num text-[30px] font-semibold leading-tight tracking-[-0.035em] text-volt">{fmtPEN(annualPEN.base)}</span>
            <span className="text-[14px] text-ink-2">al año</span>
          </p>
        </section>

        {/* Un aviso claro del mes */}
        <div
          className={cx(
            'rounded-[14px] border px-4 py-3 text-[14px] leading-relaxed text-ink-2',
            synthesis.priceSpike
              ? 'border-[rgb(220_38_38/0.35)] bg-[rgb(220_38_38/0.08)]'
              : 'border-line bg-panel-solid shadow-[0_2px_10px_-4px_rgb(31_41_46/0.06)]',
          )}
        >
          <p className="text-ink">{synthesis.text}</p>
          {!isFirst && bridge && <MiniBridge bridge={bridge} />}
          <a
            href={biHref}
            onClick={(ev) => {
              if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
              ev.preventDefault()
              window.location.assign(biHref)
            }}
            className="hud-pressable group mt-1.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-md text-[14px] font-medium text-volt-dim hover:text-ink"
          >
            <span>{!isFirst && bridge ? 'Ver cómo se calcula' : 'Comparar en el tablero'}</span>
            <ArrowRight size={15} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5" />
          </a>
        </div>
      </div>

      {/* Un solo botón principal */}
      {findingsCount > 0 && (
        <button
          type="button"
          onClick={() => { closeFinding(); setTab('findings') }}
          style={{ background: 'var(--gradient-zeia)' }}
          className="hud-pressable group flex h-11 items-center justify-between gap-2 rounded-[12px] px-4 text-left text-[14px] font-semibold text-[#0f171b] shadow-[var(--shadow-cta)] hover:brightness-[0.96]"
        >
          {findingsCount === 1 ? 'Ver recomendación' : `Ver ${findingsCount} recomendaciones`}
          <ArrowRight size={16} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
        </button>
      )}

      {/* Plegable «Ver más detalle» */}
      <Disclosure label="Ver más detalle">
        <div className="space-y-3.5 divide-y divide-line text-[13.5px]">
          {facts.energyPriceUSDperMWh > 0 && (
            <section>
              <h3 className="font-semibold text-ink">Precio de la electricidad</h3>
              <p className="num mt-0.5 text-[15px] font-semibold text-ink">
                US$ {fmtNum(facts.energyPriceUSDperMWh, facts.energyPriceUSDperMWh < 10 ? 1 : 0)} por MWh
              </p>
              {priceComparison && <p className="mt-0.5 text-ink-3">{priceComparison}</p>}
            </section>
          )}
          <section className="pt-3">
            <h3 className="font-semibold text-ink">Pico del mes</h3>
            <p className="num mt-0.5 text-[15px] font-semibold text-ink">{fmtKw(facts.maxDemandKw)}</p>
            {peakMoment && <p className="mt-0.5 text-ink-3">Registrado {peakMoment}.</p>}
          </section>
          <section className="pt-3">
            <h3 className="font-semibold text-ink">Energía facturada</h3>
            <p className="num mt-0.5 text-[15px] font-semibold text-ink">{fmtNum(facts.energyMWh, 1)} MWh</p>
            {billedSplitTotal > 0 && (
              <dl className="mt-2 space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">Horario caro (18 a 23 h)</dt>
                  <dd className="num shrink-0 font-semibold text-ink">{fmtPct(hpPct, 0)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">Resto del día</dt>
                  <dd className="num shrink-0 font-semibold text-ink">{fmtPct(hfpPct, 0)}</dd>
                </div>
              </dl>
            )}
          </section>
          <p className="pt-3">
            Los medidores registran cerca del <strong className="num text-ink">{fmtPct(m.summary.energy.coverageVsBillPct, 0)}</strong> de la electricidad que cobra el recibo.
            {dataFinding && (
              <button
                type="button"
                onClick={() => showFinding(dataFinding)}
                className="mt-1.5 block rounded text-left text-[14px] font-medium text-volt-dim hover:underline"
              >
                Cómo ampliar la medición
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

  return (
    <div className="flex flex-col gap-3.5 px-4 pb-4 pt-4">
      <section className="px-1" aria-labelledby="monthly-bill-title">
        <h2 id="monthly-bill-title" className="text-[14px] font-medium text-ink-2">Recibo mensual</h2>
        <AnimatedNumber value={money.avgMonthlyBillPEN} format={fmtPEN} className="num mt-1 block text-[38px] font-semibold leading-tight tracking-[-0.04em] text-ink" />
      </section>
      <section
        className="rounded-[14px] border border-[rgb(9_121_106/0.26)] bg-[radial-gradient(120%_90%_at_0%_0%,rgb(56_229_196/0.18),rgb(56_229_196/0)_65%),#ffffff] px-4 py-3.5 shadow-[var(--shadow-card)]"
        aria-labelledby="annual-savings-title"
      >
        <h2 id="annual-savings-title" className="text-[14px] font-medium text-ink-2">Puedes ahorrar</h2>
        <p className="mt-1 flex items-baseline gap-2">
          <AnimatedNumber value={annualPEN.base} format={fmtPEN} className="num text-[32px] font-semibold leading-tight tracking-[-0.035em] text-volt" />
          <span className="text-[14px] text-ink-2">al año</span>
        </p>
      </section>
      <EnergySplit m={m} />
      {findingsCount > 0 && (
        <button
          type="button"
          onClick={() => { closeFinding(); setTab('findings') }}
          style={{ background: 'var(--gradient-zeia)' }}
          className="hud-pressable group flex h-11 items-center justify-between gap-2 rounded-[12px] px-4 text-left text-[14px] font-semibold text-[#0f171b] shadow-[var(--shadow-cta)] hover:brightness-[0.96]"
        >
          {findingsCount === 1 ? 'Ver recomendación' : `Ver ${findingsCount} recomendaciones`}
          <ArrowRight size={16} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
        </button>
      )}
      <StoreDetails m={m} />
    </div>
  )
}
