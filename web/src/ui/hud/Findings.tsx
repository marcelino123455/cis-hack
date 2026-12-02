import { motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Eye, MessageCircle } from 'lucide-react'
import type { Confidence, Effort, Finding, FindingChart } from '@shared/types'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { hrefToBi } from '../../nav'
import { fmtKw, fmtKwh, fmtNum, fmtPEN } from '../../theme'
import { AnimatedNumber, Chip, Disclosure, IconButton, cx } from './kit'
import { HourlyChart } from './charts'
import { findingCopy } from './findingCopy'
import { useHud } from './layout'
import { Simulator } from './Simulator'
import { CONFIDENCE_COPY, CONFIDENCE_LABEL, EFFORT_COPY, EFFORT_LABEL, savingKind, simSpecFor, sortFindings, type Model } from './model'

export function EffortChip({ effort }: { effort: Effort }) {
  return <Chip title={EFFORT_COPY[effort]}>Esfuerzo {EFFORT_LABEL[effort].toLowerCase()}</Chip>
}

export function ConfidenceChip({ confidence }: { confidence: Confidence }) {
  return <Chip title={CONFIDENCE_COPY[confidence]}>Confianza {CONFIDENCE_LABEL[confidence].toLowerCase()}</Chip>
}

/** Abre una recomendación, resalta sus equipos y mueve la cámara. */
export function showFinding(finding: Finding, options?: { fromAttention?: boolean }) {
  const ui = useUI.getState()
  const hud = useHud.getState()
  hud.setTab('findings')
  hud.setLeftOpen(true)
  if (options?.fromAttention !== undefined) hud.setOpenedFromAttention(options.fromAttention)
  ui.setHoveredFinding(null)
  ui.openFinding(finding.id)
  if (finding.equipmentIds.length) {
    ui.highlight(finding.equipmentIds, findingCopy(finding).title)
    ui.flyTo(finding.equipmentIds[0])
  } else ui.clearHighlight()
}

export function closeFinding() {
  const ui = useUI.getState()
  const hud = useHud.getState()
  if (!ui.activeFindingId) return
  const finding = useDataset.getState().findings.find((f) => f.id === ui.activeFindingId)
  ui.openFinding(null)
  if (finding && (ui.highlightLabel === finding.title || ui.highlightLabel === findingCopy(finding).title)) ui.clearHighlight()
  if (hud.openedFromAttention) {
    hud.setOpenedFromAttention(false)
    hud.setLeftOpen(false)
    ui.flyTo('building')
  }
}

function askAbout(finding: Finding) {
  const ui = useUI.getState()
  ui.setChatDraft(`Sobre «${findingCopy(finding).title}», ¿cuánto podría ahorrar y qué debería hacer primero?`)
  ui.setChatOpen(true)
}

export function FindingsList() {
  const sorted = sortFindings(useDataset((s) => s.findings))
  if (!sorted.length) {
    return <p className="px-6 py-12 text-center text-[13px] text-ink-2">Aún no hay recomendaciones. Aquí verás qué conviene cambiar y cuánto puedes ahorrar.</p>
  }

  return (
    <ol className="flex flex-col gap-2 p-4">
      {sorted.map((finding, i) => {
        const kind = savingKind(finding)
        return (
          <li key={finding.id}>
            <button
              type="button"
              onClick={() => showFinding(finding, { fromAttention: false })}
              onMouseEnter={() => useUI.getState().hover(finding.equipmentIds[0] ?? null)}
              onMouseLeave={() => useUI.getState().hover(null)}
              className={cx('hud-card hud-card-hover group flex w-full items-center gap-3 px-3 py-2.5 text-left', i === 0 && 'ring-1 ring-inset ring-line-strong bg-white/[0.065]')}
            >
              <span aria-hidden="true" className={cx('num w-4 shrink-0 text-[12px]', i === 0 ? 'font-semibold text-ink' : 'text-ink-3')}>{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium leading-snug text-ink">{findingCopy(finding).title}</span>
                {kind === 'direct' ? (
                  <span className="mt-0.5 block text-[12.5px] text-ink-2"><span className="num font-medium text-save">{fmtPEN(finding.savings.annualPEN.base)}</span> al año</span>
                ) : (
                  <span className="mt-0.5 block text-[12px] text-ink-3">
                    {kind === 'upside' ? 'Posible ahorro al negociar, fuera del total' : 'Ayuda a encontrar dónde ahorrar'}
                  </span>
                )}
              </span>
              <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-ink-3 group-hover:text-ink" />
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function SavingsCard({ finding }: { finding: Finding }) {
  const kind = savingKind(finding)
  const { low, base, high } = finding.savings.annualPEN
  if (kind === 'none') {
    return <p className="hud-card px-3.5 py-3 text-[13px] text-ink-2">Medir mejor ayuda a encontrar ahorros que hoy no podemos estimar.</p>
  }
  const direct = kind === 'direct'
  return (
    <section className={cx('px-3.5 py-2.5', direct ? 'hud-volt-card' : 'hud-card')} aria-label="Ahorro estimado">
      <p className="text-[13px] font-medium text-ink-2">{direct ? 'Podrías ahorrar' : 'Si negocias, podrías ahorrar hasta'}</p>
      <p className="mt-0.5 flex items-baseline gap-2">
        <AnimatedNumber value={direct ? base : high} format={fmtPEN} className={cx('num text-[30px] font-medium leading-tight tracking-[-0.045em]', direct ? 'text-volt' : 'text-ink')} />
        <span className="text-[12.5px] text-ink-2">al año</span>
      </p>
      {direct ? (
        high > low && <p className="mt-0.5 text-[12px] text-ink-3">Entre <span className="num">{fmtPEN(low)}</span> y <span className="num">{fmtPEN(high)}</span></p>
      ) : (
        <p className="mt-0.5 text-[12px] text-ink-3">Fuera del ahorro total de la tienda.</p>
      )}
    </section>
  )
}

function FindingComparison({ chart, category, id }: Pick<Finding, 'category' | 'id'> & { chart: FindingChart }) {
  const hours = chart.highlightHours
  const zoom: [number, number] | undefined = hours
    ? [Math.max(0, Math.floor(hours[0]) - 1), Math.min(23, Math.ceil(hours[1]))]
    : undefined
  const reactive = id === 'reactive-charge'
  const yLabel = reactive ? 'Electricidad que los motores no aprovechan' : category === 'demanda' ? 'Potencia de la tienda (kW)' : 'Potencia de los equipos (kW)'
  const series = chart.series.map((s) => ({ ...s, label: s.kind === 'now' ? 'Hoy' : s.kind === 'target' && !reactive ? 'Propuesto' : s.label }))
  return (
    <div className="hud-card mt-2 p-2">
      <HourlyChart chart={{ ...chart, yLabel, series }} zoom={zoom && zoom[1] > zoom[0] ? zoom : undefined} height={108} />
    </div>
  )
}

function TechnicalDetails({ finding, m }: { finding: Finding; m: Model }) {
  const advanced = useHud((s) => s.advanced)
  const sim = advanced ? simSpecFor(finding, m.byId) : null
  const { evidence, assumptions, calc, investmentPEN, paybackMonths, savings, actions } = finding
  const facts = [
    savings.peakKwReduction ? ['Reducción del pico', fmtKw(savings.peakKwReduction)] : null,
    savings.annualKwh ? ['Energía que se evita al año', fmtKwh(savings.annualKwh)] : null,
    investmentPEN ? ['Inversión', investmentPEN.low > 0 ? `Entre ${fmtPEN(investmentPEN.low)} y ${fmtPEN(investmentPEN.high)}` : `Hasta ${fmtPEN(investmentPEN.high)}`] : null,
    paybackMonths != null ? ['Tiempo para recuperar la inversión', `${fmtNum(paybackMonths, Number.isInteger(paybackMonths) ? 0 : 1)} meses`] : null,
  ].filter((fact): fact is string[] => fact !== null)

  return (
    <Disclosure label="Ver detalle técnico">
      <div className="space-y-3">
        <p>{finding.explanation}</p>
        {evidence.length > 0 && (
          <section>
            <h3 className="font-medium text-ink">Qué respalda el cálculo</h3>
            <dl className="mt-1 divide-y divide-line">
              {evidence.map(({ label, value }) => (
                <div key={label} className="py-1">
                  <dt className="text-ink-3">{label}</dt><dd className="tn text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {facts.length > 0 && (
          <dl className="space-y-1">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3"><dt>{label}</dt><dd className="tn text-right text-ink">{value}</dd></div>
            ))}
          </dl>
        )}
        <section>
          <h3 className="font-medium text-ink">Confianza y esfuerzo</h3>
          <p>{CONFIDENCE_COPY[finding.confidence]} {EFFORT_COPY[finding.effort]}</p>
        </section>
        {actions.length > 0 && (
          <section>
            <h3 className="font-medium text-ink">Pasos con más detalle</h3>
            <ol className="mt-1 list-decimal space-y-1 pl-4">{actions.map((action) => <li key={action}>{action}</li>)}</ol>
          </section>
        )}
        {assumptions.length > 0 && (
          <section>
            <h3 className="font-medium text-ink">Supuestos y límites</h3>
            <ul className="mt-1 list-disc space-y-1 pl-4">{assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
          </section>
        )}
        {calc.formula && calc.formula !== 'ejemplo' && (
          <section>
            <h3 className="font-medium text-ink">Cómo lo calculamos</h3>
            <code className="num mt-1 block whitespace-pre-wrap break-words rounded-lg bg-black/30 p-2 text-[11.5px] text-ink">{calc.formula}</code>
            {Object.keys(calc.inputs).length > 0 && (
              <dl className="mt-2 space-y-1">
                {Object.entries(calc.inputs).map(([key, value]) => (
                  <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-3"><dt className="break-words">{key.replace(/_/g, ' ')}</dt><dd className="num text-ink">{typeof value === 'number' ? fmtNum(value, Number.isInteger(value) ? 0 : 2) : value}</dd></div>
                ))}
              </dl>
            )}
          </section>
        )}
        {sim && <Simulator spec={sim} />}
      </div>
    </Disclosure>
  )
}

export function FindingDetail({ finding, m }: { finding: Finding; m: Model }) {
  const sorted = sortFindings(useDataset((s) => s.findings))
  const openedFromAttention = useHud((s) => s.openedFromAttention)
  const index = sorted.findIndex((f) => f.id === finding.id)
  const previous = sorted[index - 1]
  const next = sorted[index + 1]
  const copy = findingCopy(finding)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hud-scroll min-h-0 flex-1">
        <div className="flex flex-col gap-2.5 px-4 pb-3 pt-2 [@media(max-height:780px)]:gap-2">
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={closeFinding} className="hud-pressable inline-flex items-center gap-1.5 rounded-lg py-1 text-[12px] font-medium text-ink-2 hover:text-ink">
              <ArrowLeft size={14} aria-hidden="true" /> {openedFromAttention ? 'Volver a la tienda' : 'Todas las recomendaciones'}
            </button>
            <div className="flex gap-0.5">
              {previous && <IconButton label="Recomendación anterior" size={26} onClick={() => showFinding(previous)}><ChevronLeft size={15} /></IconButton>}
              {next && <IconButton label="Recomendación siguiente" size={26} onClick={() => showFinding(next)}><ChevronRight size={15} /></IconButton>}
            </div>
          </div>
          <motion.header initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
            <h2 className="text-[21px] font-semibold leading-tight tracking-[-0.025em] text-ink">{copy.title}</h2>
            {copy.headline && <p className="mt-1 text-[13px] leading-snug text-ink-2">{copy.headline}</p>}
          </motion.header>
          <SavingsCard finding={finding} />
          <section>
            <h3 className="text-[14px] font-semibold text-ink">Qué pasa</h3>
            <p className="mt-1 text-[13px] leading-snug text-ink-2">{copy.explanation}</p>
            {finding.chart && <FindingComparison id={finding.id} category={finding.category} chart={finding.chart} />}
            {finding.equipmentIds.length > 0 && (
              <a
                href="/bi"
                onClick={(ev) => {
                  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
                  ev.preventDefault()
                  const ui = useUI.getState()
                  window.location.assign(hrefToBi({ siteId: ui.siteId, equipmentIds: finding.equipmentIds, month: ui.month, dayType: ui.dayType }))
                }}
                className="hud-pressable group mt-2 inline-flex items-center gap-1.5 rounded-md text-[12px] font-medium text-cool hover:text-ink"
              >
                <span>Ver el detalle en el tablero</span>
                <ArrowRight size={13} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5" />
              </a>
            )}
          </section>
          {copy.actions.length > 0 && (
            <section>
              <h3 className="text-[14px] font-semibold text-ink">Qué hacer</h3>
              <ol className="mt-1 list-decimal space-y-1 pl-4 text-[13px] leading-snug text-ink-2 marker:font-medium marker:text-ink-3">
                {copy.actions.slice(0, 3).map((action) => <li key={action} className="pl-0.5">{action}</li>)}
              </ol>
            </section>
          )}
          <p className="flex items-baseline justify-between gap-1.5 border-t border-line pt-2 text-[11.5px] leading-tight text-ink-2">
            <span className="font-medium text-ink">Qué tan seguros estamos</span>
            <span className="shrink-0"><span title={CONFIDENCE_COPY[finding.confidence]}>{CONFIDENCE_LABEL[finding.confidence]}</span> · <span title={EFFORT_COPY[finding.effort]}>esfuerzo {EFFORT_LABEL[finding.effort].toLowerCase()}</span></span>
          </p>
          <TechnicalDetails finding={finding} m={m} />
        </div>
      </div>
      <div className="relative flex shrink-0 items-center gap-2 border-t border-line p-3">
        <button
          type="button"
          onClick={() => {
            const ui = useUI.getState()
            ui.setView('building')
            showFinding(finding)
            if (!finding.equipmentIds.length) ui.flyTo('building')
          }}
          className="hud-pressable inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-volt px-2 text-[12px] font-semibold text-bg hover:brightness-105"
        >
          <Eye size={14} aria-hidden="true" /> Ver en el edificio
        </button>
        <button
          type="button" onClick={() => askAbout(finding)}
          className="hud-pressable inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-white/[0.07] px-2 text-[12px] font-medium text-ink hover:bg-white/[0.12]"
        >
          <MessageCircle size={14} aria-hidden="true" /> Preguntar a Vatio
        </button>
      </div>
    </div>
  )
}
