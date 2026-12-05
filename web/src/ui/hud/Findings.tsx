import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Copy, Eye, MessageCircle } from 'lucide-react'
import { findingCheck, findingOrderText } from '@shared/findingCopy'
import { siteById } from '@shared/sites'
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
    return <p className="px-6 py-12 text-center text-[14px] text-ink-2">Aún no hay recomendaciones disponibles.</p>
  }

  return (
    <ol className="flex flex-col gap-2.5 p-4">
      {sorted.map((finding, i) => {
        const kind = savingKind(finding)
        return (
          <li key={finding.id}>
            <button
              type="button"
              onClick={() => showFinding(finding, { fromAttention: false })}
              onMouseEnter={() => useUI.getState().hover(finding.equipmentIds[0] ?? null)}
              onMouseLeave={() => useUI.getState().hover(null)}
              className={cx(
                'hud-card hud-card-hover group flex min-h-[72px] w-full items-center gap-3 rounded-[14px] border px-4 py-3.5 text-left shadow-[var(--shadow-card)]',
                i === 0
                  ? 'border-[rgb(9_121_106/0.32)] bg-[rgb(56_229_196/0.08)] hover:bg-[rgb(56_229_196/0.14)]'
                  : 'border-line bg-panel-solid hover:border-line-strong hover:bg-bg',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-semibold leading-snug text-ink">{findingCopy(finding).title}</span>
                {kind === 'direct' ? (
                  <span className="mt-1 block text-[14px] text-ink-2">
                    Ahorro estimado <span className="num text-[18px] font-semibold text-volt">{fmtPEN(finding.savings.annualPEN.base)}</span> al año
                  </span>
                ) : (
                  <span className="mt-1 block text-[14px] text-ink-3">
                    {kind === 'upside' ? 'Ahorro al negociar tarifa' : 'Mejora la medición'}
                  </span>
                )}
              </span>
              <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-volt" />
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function SavingsCard({ finding }: { finding: Finding }) {
  const kind = savingKind(finding)
  const { base, high } = finding.savings.annualPEN
  if (kind === 'none') {
    return (
      <section className="rounded-[14px] border border-line bg-panel-solid px-4 py-3.5 shadow-[0_2px_10px_-4px_rgb(31_41_46/0.08)]" aria-label="Impacto">
        <p className="text-[14px] leading-snug text-ink-2">Medir mejor te permitirá ubicar ahorros hoy invisibles.</p>
      </section>
    )
  }
  const direct = kind === 'direct'
  return (
    <section
      className={cx(
        'rounded-[14px] border px-4 py-3.5 shadow-[var(--shadow-card)]',
        direct
          ? 'border-[rgb(9_121_106/0.26)] bg-[radial-gradient(120%_90%_at_0%_0%,rgb(56_229_196/0.18),rgb(56_229_196/0)_65%),#ffffff]'
          : 'border-line bg-panel-solid',
      )}
      aria-label="Ahorro estimado"
    >
      <p className="text-[14px] font-medium text-ink-2">{direct ? 'Ahorro estimado' : 'Ahorro al negociar'}</p>
      <p className="mt-1 flex items-baseline gap-2">
        <AnimatedNumber
          value={direct ? base : high}
          format={fmtPEN}
          className={cx('num text-[32px] font-semibold leading-tight tracking-[-0.035em]', direct ? 'text-volt' : 'text-ink')}
        />
        <span className="text-[14px] text-ink-2">al año</span>
      </p>
    </section>
  )
}

function FindingComparison({ chart, id }: Pick<Finding, 'id'> & { chart: FindingChart }) {
  const hours = chart.highlightHours
  const zoom: [number, number] | undefined = hours
    ? [Math.max(0, Math.floor(hours[0]) - 1), Math.min(23, Math.ceil(hours[1]))]
    : undefined
  const reactive = id === 'reactive-charge'
  const yLabel = reactive ? 'Recargo en motores' : 'Uso de luz'
  const series = chart.series.map((s) => ({ ...s, label: s.kind === 'now' ? 'Hoy' : s.kind === 'target' && !reactive ? 'Propuesto' : s.label }))
  return (
    <div className="rounded-[14px] border border-line bg-panel-solid p-3 shadow-[0_2px_10px_-4px_rgb(31_41_46/0.08)]">
      <HourlyChart chart={{ ...chart, yLabel, series }} zoom={zoom && zoom[1] > zoom[0] ? zoom : undefined} height={152} />
    </div>
  )
}

function TechnicalDetails({ finding, m }: { finding: Finding; m: Model }) {
  const advanced = useHud((s) => s.advanced)
  const sim = advanced ? simSpecFor(finding, m.byId) : null
  const copy = findingCopy(finding)
  const { evidence, assumptions, calc, investmentPEN, paybackMonths, savings } = finding
  const { low, high } = savings.annualPEN
  const direct = savingKind(finding) === 'direct'
  const extraActions = copy.actions.slice(1)
  const facts = [
    direct && high > low ? ['Rango de ahorro anual', `Entre ${fmtPEN(low)} y ${fmtPEN(high)}`] : null,
    savings.peakKwReduction ? ['Reducción del pico', fmtKw(savings.peakKwReduction)] : null,
    savings.annualKwh ? ['Energía evitada al año', fmtKwh(savings.annualKwh)] : null,
    investmentPEN ? ['Inversión', investmentPEN.low > 0 ? `Entre ${fmtPEN(investmentPEN.low)} y ${fmtPEN(investmentPEN.high)}` : `Hasta ${fmtPEN(investmentPEN.high)}`] : null,
    paybackMonths != null ? ['Recuperación', `${fmtNum(paybackMonths, Number.isInteger(paybackMonths) ? 0 : 1)} meses`] : null,
  ].filter((fact): fact is string[] => fact !== null)

  return (
    <Disclosure label="Ver más detalle">
      <div className="space-y-3.5 text-[13.5px]">
        {extraActions.length > 0 && (
          <section>
            <h3 className="font-semibold text-ink">Pasos adicionales</h3>
            <ul className="mt-1 list-disc space-y-1 pl-4">{extraActions.map((action) => <li key={action}>{action}</li>)}</ul>
          </section>
        )}
        {finding.equipmentIds.length > 0 && (
          <a
            href="/bi"
            onClick={(ev) => {
              if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
              ev.preventDefault()
              const ui = useUI.getState()
              window.location.assign(hrefToBi({ siteId: ui.siteId, equipmentIds: finding.equipmentIds, month: ui.month, dayType: ui.dayType }))
            }}
            className="hud-pressable group inline-flex items-center gap-1.5 rounded-md text-[14px] font-medium text-volt-dim hover:text-ink"
          >
            <span>Ver su evolución en el tablero</span>
            <ArrowRight size={14} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5" />
          </a>
        )}
        <section>
          <h3 className="font-semibold text-ink">Confianza y esfuerzo</h3>
          <p className="mt-0.5">
            {CONFIDENCE_LABEL[finding.confidence]} · esfuerzo {EFFORT_LABEL[finding.effort].toLowerCase()}. {CONFIDENCE_COPY[finding.confidence]} {EFFORT_COPY[finding.effort]}
          </p>
        </section>
        {facts.length > 0 && (
          <dl className="space-y-1.5">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3"><dt className="text-ink-3">{label}</dt><dd className="num text-right text-ink">{value}</dd></div>
            ))}
          </dl>
        )}
        {evidence.length > 0 && (
          <section>
            <h3 className="font-semibold text-ink">Qué respalda el cálculo</h3>
            <dl className="mt-1 divide-y divide-line">
              {evidence.map(({ label, value }) => (
                <div key={label} className="py-1.5">
                  <dt className="text-ink-3">{label}</dt><dd className="num text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {assumptions.length > 0 && (
          <section>
            <h3 className="font-semibold text-ink">Supuestos y límites</h3>
            <ul className="mt-1 list-disc space-y-1 pl-4">{assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
          </section>
        )}
        {calc.formula && calc.formula !== 'ejemplo' && (
          <section>
            <h3 className="font-semibold text-ink">Cómo lo calculamos</h3>
            <code className="num mt-1 block whitespace-pre-wrap break-words rounded-lg border border-line bg-ink/[0.05] p-2.5 text-[13px] text-ink">{calc.formula}</code>
            {Object.keys(calc.inputs).length > 0 && (
              <dl className="mt-2 space-y-1">
                {Object.entries(calc.inputs).map(([key, value]) => (
                  <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-3"><dt className="break-words text-ink-3">{key.replace(/_/g, ' ')}</dt><dd className="num text-ink">{typeof value === 'number' ? fmtNum(value, Number.isInteger(value) ? 0 : 2) : value}</dd></div>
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

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Cae al respaldo con textarea temporal (p. ej. sin permiso del navegador o HTTP).
    }
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '-9999px'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export function FindingDetail({ finding, m }: { finding: Finding; m: Model }) {
  const sorted = sortFindings(useDataset((s) => s.findings))
  const openedFromAttention = useHud((s) => s.openedFromAttention)
  const siteId = useUI((s) => s.siteId)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | null>(null)

  const index = sorted.findIndex((f) => f.id === finding.id)
  const previous = sorted[index - 1]
  const next = sorted[index + 1]
  const copy = findingCopy(finding)
  const checkText = findingCheck(finding.id)
  const site = siteById(siteId)
  // En tiendas de demostración conservamos el aviso también al copiar la orden para Operaciones.
  const siteLabel = site
    ? (site.connected ? site.name : `${site.name} (demostración)`)
    : m.summary.site.name

  useEffect(() => {
    setCopied(false)
    if (copyTimer.current !== null) {
      window.clearTimeout(copyTimer.current)
      copyTimer.current = null
    }
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    }
  }, [finding.id])

  const handleCopyOrder = async () => {
    const ok = await copyText(findingOrderText(finding, siteLabel))
    if (!ok) return
    setCopied(true)
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => {
      setCopied(false)
      copyTimer.current = null
    }, 2000)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hud-scroll min-h-0 flex-1">
        <div className="flex flex-col gap-3.5 px-4 pb-4 pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={closeFinding} className="hud-pressable -ml-1.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2 text-[14px] font-medium text-ink-2 hover:bg-ink/[0.06] hover:text-ink">
              <ArrowLeft size={16} aria-hidden="true" /> {openedFromAttention ? 'Volver' : 'Recomendaciones'}
            </button>
            <div className="flex gap-1">
              {previous && <IconButton label="Recomendación anterior" size={40} onClick={() => showFinding(previous)}><ChevronLeft size={18} /></IconButton>}
              {next && <IconButton label="Recomendación siguiente" size={40} onClick={() => showFinding(next)}><ChevronRight size={18} /></IconButton>}
            </div>
          </div>
          <motion.header initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
            <h2 className="text-[20px] font-semibold leading-snug tracking-[-0.02em] text-ink">{copy.title}</h2>
          </motion.header>
          <SavingsCard finding={finding} />
          <section>
            <h3 className="text-[15px] font-semibold text-ink">Qué pasa</h3>
            <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{copy.explanation}</p>
          </section>
          {copy.actions[0] && (
            <section>
              <h3 className="text-[15px] font-semibold text-ink">Qué hacer</h3>
              <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{copy.actions[0]}</p>
              <div className="mt-1.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyOrder}
                  className={cx(
                    'hud-pressable -ml-2 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 text-[13.5px] font-medium hover:bg-ink/[0.05]',
                    copied ? 'text-save' : 'text-volt-dim hover:text-ink',
                  )}
                >
                  {copied
                    ? <Check size={15} aria-hidden="true" className="shrink-0" />
                    : <Copy size={15} aria-hidden="true" className="shrink-0" />}
                  <span>{copied ? 'Copiado' : 'Copiar orden para Operaciones'}</span>
                </button>
                <span className="sr-only" aria-live="polite">{copied ? 'Copiado al portapapeles' : ''}</span>
              </div>
            </section>
          )}
          {checkText && (
            <section>
              <h3 className="text-[15px] font-semibold text-ink">Cómo lo comprobaremos</h3>
              <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{checkText}</p>
            </section>
          )}
          {finding.chart && <FindingComparison id={finding.id} chart={finding.chart} />}
          <TechnicalDetails finding={finding} m={m} />
        </div>
      </div>
      <div className="relative flex shrink-0 items-center gap-2.5 border-t border-line p-3.5">
        <button
          type="button"
          onClick={() => {
            const ui = useUI.getState()
            ui.setView('building')
            showFinding(finding)
            if (!finding.equipmentIds.length) ui.flyTo('building')
          }}
          style={{ background: 'var(--gradient-zeia)' }}
          className="hud-pressable inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[12px] px-3 text-[14px] font-semibold text-[#0f171b] shadow-[var(--shadow-cta)] hover:brightness-[0.96]"
        >
          <Eye size={16} aria-hidden="true" /> Ver en el edificio
        </button>
        <button
          type="button" onClick={() => askAbout(finding)}
          className="hud-pressable inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[12px] border border-line bg-panel-solid px-3 text-[14px] font-medium text-ink shadow-[var(--shadow-card)] hover:border-line-strong hover:bg-bg"
        >
          <MessageCircle size={16} aria-hidden="true" /> Preguntar
        </button>
      </div>
    </div>
  )
}
