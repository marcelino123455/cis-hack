import { motion } from 'framer-motion'
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, MessageCircle } from 'lucide-react'
import type { Confidence, Effort, Finding } from '@shared/types'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { fmtKwh, fmtNum, fmtPEN } from '../../theme'
import { AnimatedNumber, Chip, Disclosure, Eyebrow, cx, type Tone } from './kit'
import { HourlyChart } from './charts'
import { Simulator } from './Simulator'
import { CATEGORY_LABEL, CONFIDENCE_COPY, EFFORT_COPY, savingKind, simSpecFor, sortFindings, type Model } from './model'

const EFFORT_TONE: Record<Effort, Tone> = { bajo: 'save', medio: 'warn', alto: 'hot' }
const CONF_TONE: Record<Confidence, Tone> = { alta: 'save', media: 'warn', baja: 'hot' }
const CONF_LEVEL: Record<Confidence, number> = { alta: 3, media: 2, baja: 1 }
const TONE_VAR: Record<Tone, string> = {
  neutral: 'var(--color-ink-2)', save: 'var(--color-save)', warn: 'var(--color-warn)', hot: 'var(--color-hot)', volt: 'var(--color-volt)', cool: 'var(--color-cool)',
}

/** '11–36 mil' (con un decimal solo si es menor a 10 mil); '800–1 200' si es chico. */
const kfmt = (v: number) => (v >= 10000 ? fmtNum(Math.round(v / 1000)) : fmtNum(Math.round(v / 100) / 10, Math.round(v / 100) % 10 ? 1 : 0))
const fmtRangeK = (lo: number, hi: number) => (hi >= 3000 ? `${kfmt(lo)}–${kfmt(hi)} mil` : `${fmtNum(lo)}–${fmtNum(hi)}`)

const spring = { duration: 0.32, ease: [0.22, 1, 0.36, 1] as const }

/** Tres barritas ascendentes: cuántas se llenan indica la confianza. */
function ConfBars({ level, tone }: { level: number; tone: Tone }) {
  return (
    <span aria-hidden="true" className="inline-flex items-end gap-[2px]">
      {[1, 2, 3].map((i) => (
        <span key={i} className="w-[3px] rounded-[1px]" style={{ height: 3 + i * 2.5, background: i <= level ? TONE_VAR[tone] : 'rgb(255 255 255 / 0.2)' }} />
      ))}
    </span>
  )
}

export function EffortChip({ effort }: { effort: Effort }) {
  return <Chip tone={EFFORT_TONE[effort]} title={EFFORT_COPY[effort]}>Esfuerzo {effort}</Chip>
}
export function ConfidenceChip({ confidence }: { confidence: Confidence }) {
  return (
    <Chip tone={CONF_TONE[confidence]} title={CONFIDENCE_COPY[confidence]}>
      <ConfBars level={CONF_LEVEL[confidence]} tone={CONF_TONE[confidence]} />
      Confianza {confidence}
    </Chip>
  )
}

/** Abre un hallazgo: lo marca, resalta sus equipos y mueve la cámara. */
export function showFinding(f: Finding) {
  const ui = useUI.getState()
  ui.openFinding(f.id)
  if (f.equipmentIds.length) {
    ui.highlight(f.equipmentIds, f.title)
    ui.flyTo(f.equipmentIds[0])
  } else ui.clearHighlight()
}
function closeFinding(f?: Finding) {
  const ui = useUI.getState()
  ui.openFinding(null)
  if (!f || ui.highlightLabel === f.title) ui.clearHighlight()
}

function askAbout(f: Finding) {
  const ui = useUI.getState()
  ui.setChatDraft(`Explícame el hallazgo «${f.title}»: ¿cuánto podría ahorrar y qué debería hacer primero?`)
  ui.setChatOpen(true)
}

/* ═════════ Lista ═════════ */
export function FindingsList() {
  const findings = useDataset((s) => s.findings)
  const sorted = sortFindings(findings)
  const total = sorted.reduce((a, f) => a + f.savings.annualPEN.base, 0)
  if (!sorted.length) {
    return (
      <div className="px-6 py-16 text-center">
        <p className="text-[14px] font-medium text-ink">Aún no hay hallazgos</p>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-3">Cuando terminemos de analizar el consumo, aquí verás qué conviene cambiar y cuánto se ahorra.</p>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2 px-4 pb-6 pt-3">
      <p className="px-1 pb-1 text-[12.5px] leading-snug text-ink-2">
        Ordenados por cuánta plata podrían ahorrar al año. Los que dependen de acciones de la tienda suman unos <span className="tn font-medium text-save">{fmtPEN(total)}</span>.
      </p>
      {sorted.map((f, i) => {
        const kind = savingKind(f)
        const { low, base, high } = f.savings.annualPEN
        return (
          <motion.button
            key={f.id}
            type="button"
            onClick={() => showFinding(f)}
            onMouseEnter={() => f.equipmentIds[0] && useUI.getState().hover(f.equipmentIds[0])}
            onMouseLeave={() => useUI.getState().hover(null)}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.04 * i }}
            className="hud-card hud-card-hover group relative flex gap-3 p-3.5 text-left"
          >
            <span
              className={cx(
                'num grid h-7 w-7 shrink-0 place-items-center rounded-[9px] text-[12px] font-medium',
                i === 0 ? 'bg-volt text-[#0b1104] shadow-[0_0_18px_-4px_rgba(200,243,60,0.7)]' : 'bg-white/[0.07] text-ink-2',
              )}
            >
              {String(i + 1).padStart(2, '0')}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium leading-snug tracking-[-0.01em] text-ink">{f.title}</span>
              {kind === 'direct' && (
                <span className="mt-1.5 flex items-baseline gap-2">
                  <span className="num text-[17px] font-medium tracking-[-0.03em] text-save">{fmtPEN(base)}</span>
                  <span className="text-[11.5px] text-ink-3">al año</span>
                  <span className="num ml-auto whitespace-nowrap text-[11px] text-ink-3" title={`Rango: entre ${fmtPEN(low)} y ${fmtPEN(high)}`}>{fmtRangeK(low, high)}</span>
                </span>
              )}
              {kind === 'upside' && (
                <span className="mt-1.5 block text-[12px] leading-snug text-ink-2">
                  Hasta <span className="num text-[14px] font-medium tracking-[-0.02em] text-cool">{fmtPEN(high, true)}</span> al año si se logra · <span className="text-ink-3">no suma al total</span>
                </span>
              )}
              {kind === 'none' && <span className="mt-1 block text-[12px] leading-snug text-ink-3">No ahorra plata por sí solo: mejora cómo decidimos.</span>}
              <span className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <EffortChip effort={f.effort} />
                <ConfidenceChip confidence={f.confidence} />
              </span>
            </span>
            <ChevronRight size={15} className="mt-1 shrink-0 self-start text-ink-3 transition-all group-hover:translate-x-0.5 group-hover:text-ink" />
          </motion.button>
        )
      })}
    </div>
  )
}

/* ═════════ Detalle ═════════ */
export function FindingDetail({ finding, m }: { finding: Finding; m: Model }) {
  const sorted = sortFindings(useDataset((s) => s.findings))
  const idx = sorted.findIndex((f) => f.id === finding.id)
  const { annualPEN } = finding.savings
  const kind = savingKind(finding)
  const span = annualPEN.high - annualPEN.low
  const pos = span > 0 ? (annualPEN.base - annualPEN.low) / span : 0.5
  const sim = simSpecFor(finding, m.byId)
  const equipNames = finding.equipmentIds.map((id) => m.byId[id]?.name).filter(Boolean) as string[]
  const go = (d: number) => {
    const next = sorted[idx + d]
    if (next) showFinding(next)
  }
  const hl = finding.chart?.highlightHours
  const hasPair = !!finding.chart?.series.some((x) => x.kind === 'now') && !!finding.chart?.series.some((x) => x.kind === 'target')
  const zoom: [number, number] | undefined = hl && hasPair ? [Math.max(0, Math.floor(hl[0]) - 1), Math.min(23, Math.ceil(hl[1]))] : undefined
  const hasFacts = !!(finding.savings.peakKwReduction || finding.savings.annualKwh || finding.investmentPEN || finding.paybackMonths)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="hud-scroll min-h-0 flex-1">
        <div className="flex flex-col gap-4 px-4 pb-5 pt-3">
          {/* Navegación */}
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => closeFinding(finding)} className="-ml-1.5 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-[12.5px] font-medium text-ink-2 transition-colors hover:bg-white/[0.07] hover:text-ink">
              <ArrowLeft size={14} /> Todos los hallazgos
            </button>
            <div className="flex items-center gap-0.5">
              <button type="button" aria-label="Hallazgo anterior" disabled={idx <= 0} onClick={() => go(-1)} className="grid h-7 w-7 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-white/[0.07] hover:text-ink disabled:pointer-events-none disabled:opacity-30"><ChevronLeft size={15} /></button>
              <span className="num px-1 text-[11.5px] text-ink-3">{idx + 1}/{sorted.length}</span>
              <button type="button" aria-label="Hallazgo siguiente" disabled={idx >= sorted.length - 1} onClick={() => go(1)} className="grid h-7 w-7 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-white/[0.07] hover:text-ink disabled:pointer-events-none disabled:opacity-30"><ChevronRight size={15} /></button>
            </div>
          </div>

          {/* Título */}
          <motion.header initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
            <div className="flex items-center gap-2">
              <Chip tone="neutral">{CATEGORY_LABEL[finding.category]}</Chip>
              {equipNames.length > 0 && <span className="truncate text-[11.5px] text-ink-3" title={equipNames.join(', ')}>{equipNames.slice(0, 2).join(' · ')}{equipNames.length > 2 ? ` +${equipNames.length - 2}` : ''}</span>}
            </div>
            <h2 className="mt-2.5 text-[21px] font-semibold leading-[1.18] tracking-[-0.028em] text-ink">{finding.title}</h2>
            {finding.headline && <p className="mt-2 text-[13.5px] leading-[1.5] text-ink-2">{finding.headline.replace(/\.?$/, '.')}</p>}
          </motion.header>

          {/* Cuánto cuesta */}
          <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.05 }} className={cx('p-4', kind === 'direct' ? 'hud-volt-card' : 'hud-card')} aria-label="Cuánto podría ahorrar">
            {kind === 'none' && (
              <>
                <Eyebrow>Impacto</Eyebrow>
                <p className="mt-1.5 text-[13px] leading-snug text-ink-2">Este hallazgo no ahorra plata por sí solo: ayuda a decidir mejor con datos más completos.</p>
              </>
            )}
            {kind === 'upside' && (
              <>
                <Eyebrow className="!text-cool">Posible ahorro al año · no suma al total</Eyebrow>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-[13px] text-ink-3">hasta</span>
                  <span className="num whitespace-nowrap text-[32px] font-medium leading-none tracking-[-0.04em] text-cool">
                    <span className="mr-[0.18em] text-[16px] font-normal text-cool/60">S/</span>
                    <AnimatedNumber key={finding.id} value={annualPEN.high} format={(n) => fmtNum(Math.round(n))} />
                  </span>
                </div>
                <p className="mt-2.5 text-[12px] leading-snug text-ink-2">Todavía no lo contamos en el ahorro total: depende de decisiones fuera de la tienda (por ejemplo, negociar con el proveedor) y no de cómo opera el edificio.</p>
              </>
            )}
            {kind === 'direct' && (
              <>
                <Eyebrow className="!text-volt/80">Podría ahorrar al año</Eyebrow>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="num whitespace-nowrap text-[34px] font-medium leading-none tracking-[-0.04em] text-volt">
                    <span className="mr-[0.18em] text-[17px] font-normal text-volt/60">S/</span>
                    <AnimatedNumber key={finding.id} value={annualPEN.base} format={(n) => fmtNum(Math.round(n))} />
                  </span>
                  <span className="text-[12px] text-ink-3">sin IGV</span>
                </div>
                {span > 0 && (
                  <div className="mt-4">
                    <div className="relative h-[5px] rounded-full bg-white/[0.07]">
                      <div className="absolute inset-0 rounded-full" style={{ background: 'linear-gradient(90deg, rgb(200 243 60 / 0.1), rgb(200 243 60 / 0.42))' }} />
                      <div className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-[#10160a] bg-volt shadow-[0_0_12px_rgba(200,243,60,0.8)]" style={{ left: `${Math.min(1, Math.max(0, pos)) * 100}%` }} />
                    </div>
                    <div className="num mt-2 flex justify-between text-[11.5px] text-ink-3">
                      <span>{fmtPEN(annualPEN.low)}</span>
                      <span className="text-ink-2">más probable</span>
                      <span>{fmtPEN(annualPEN.high)}</span>
                    </div>
                  </div>
                )}
                {hasFacts && (
                  <dl className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-volt/15 pt-3 text-[12px]">
                    {finding.savings.peakKwReduction ? <div><dt className="text-ink-3">Baja el pico en</dt><dd className="num mt-0.5 text-[14px] font-medium text-ink">{fmtNum(finding.savings.peakKwReduction)} kW</dd></div> : null}
                    {finding.savings.annualKwh ? <div><dt className="text-ink-3">Energía que se evita</dt><dd className="num mt-0.5 text-[14px] font-medium text-ink">{fmtKwh(finding.savings.annualKwh)}/año</dd></div> : null}
                    {finding.investmentPEN ? <div><dt className="text-ink-3">Inversión</dt><dd className="num mt-0.5 text-[14px] font-medium text-ink">{finding.investmentPEN.low === 0 ? 'hasta ' + fmtPEN(finding.investmentPEN.high, true) : `${fmtPEN(finding.investmentPEN.low, true)} – ${fmtPEN(finding.investmentPEN.high, true)}`}</dd></div> : null}
                    {finding.paybackMonths ? <div><dt className="text-ink-3">Se recupera en</dt><dd className="num mt-0.5 text-[14px] font-medium text-ink">{fmtNum(finding.paybackMonths, finding.paybackMonths < 10 ? 1 : 0)} meses</dd></div> : null}
                  </dl>
                )}
              </>
            )}
            <div className="mt-3.5 flex flex-wrap gap-1.5">
              <EffortChip effort={finding.effort} />
              <ConfidenceChip confidence={finding.confidence} />
            </div>
          </motion.section>

          {/* Qué pasa */}
          <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.1 }} className="flex flex-col gap-3">
            <Eyebrow>Qué pasa</Eyebrow>
            <p className="text-[13.5px] leading-[1.6] text-ink">{finding.explanation}</p>
            {finding.chart && (
              <div className="hud-card p-3 pb-2.5">
                <HourlyChart chart={finding.chart} />
                {zoom && (
                  <div className="mt-3 border-t border-line pt-3">
                    <HourlyChart chart={finding.chart} zoom={zoom} height={124} showHeader={false} />
                  </div>
                )}
              </div>
            )}
            {finding.evidence.length > 0 && (
              <dl className="hud-card divide-y divide-line px-3.5">
                {finding.evidence.map((e) => {
                  const short = e.value.length <= 18 && e.label.length <= 34
                  return (
                    <div key={e.label} className={cx('py-2.5', short && 'flex items-baseline justify-between gap-4')}>
                      <dt className="text-[12px] leading-snug text-ink-3">{e.label}</dt>
                      <dd className={cx('tn text-[13px] font-medium leading-snug text-ink', short ? 'shrink-0 text-right' : 'mt-1')}>
                        {e.value.includes(' · ') ? e.value.split(' · ').map((seg, i, arr) => <span key={i}><span className="whitespace-nowrap">{seg}{i < arr.length - 1 && <span className="pl-1.5 text-ink-3">·</span>}</span>{i < arr.length - 1 && ' '}</span>) : e.value}
                      </dd>
                    </div>
                  )
                })}
              </dl>
            )}
          </motion.section>

          {/* Qué hacer */}
          {finding.actions.length > 0 && (
            <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.15 }} className="flex flex-col gap-3">
              <Eyebrow>Qué hacer</Eyebrow>
              <ol className="flex flex-col gap-3">
                {finding.actions.map((a, i) => (
                  <li key={a} className="flex gap-3">
                    <span className="num mt-px grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full text-[11px] font-medium text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.38)_inset]" style={{ background: 'rgb(200 243 60 / 0.08)' }}>{i + 1}</span>
                    <span className="text-[13.5px] leading-[1.55] text-ink">{a}</span>
                  </li>
                ))}
              </ol>
            </motion.section>
          )}

          {/* Simulador */}
          {sim && <Simulator key={finding.id} spec={sim} />}

          {/* Qué tan seguros estamos */}
          <section className="flex flex-col gap-2.5">
            <Eyebrow>Qué tan seguros estamos</Eyebrow>
            <div className="hud-card flex items-start gap-3 p-3.5">
              <span className="mt-0.5"><ConfBars level={CONF_LEVEL[finding.confidence]} tone={CONF_TONE[finding.confidence]} /></span>
              <div className="min-w-0 text-[12.5px] leading-snug">
                <div className="font-medium text-ink">Confianza {finding.confidence}</div>
                <p className="mt-0.5 text-ink-2">{CONFIDENCE_COPY[finding.confidence]}</p>
                <p className="mt-1.5 text-ink-3">{EFFORT_COPY[finding.effort]}</p>
              </div>
            </div>
            {finding.assumptions.length > 0 && (
              <Disclosure label="Supuestos y límites" hint={finding.assumptions.length}>
                <ul className="list-disc space-y-1.5 pl-4 marker:text-ink-3">{finding.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
              </Disclosure>
            )}
            {finding.calc.formula && finding.calc.formula !== 'ejemplo' && (
              <Disclosure label="Cómo lo calculamos">
                <code className="num block whitespace-pre-wrap break-words rounded-lg bg-black/30 px-2.5 py-2 text-[11.5px] leading-relaxed text-ink">{finding.calc.formula}</code>
                {Object.keys(finding.calc.inputs).length > 0 && (
                  <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[12px]">
                    {Object.entries(finding.calc.inputs).map(([k, v]) => (
                      <div key={k} className="contents"><dt className="break-words text-ink-3">{k.replace(/_/g, ' ')}</dt><dd className="num text-right text-ink">{typeof v === 'number' ? fmtNum(v, Number.isInteger(v) ? 0 : 2) : v}</dd></div>
                    ))}
                  </dl>
                )}
              </Disclosure>
            )}
          </section>
        </div>
      </div>

      {/* Acciones fijas */}
      <div className="hud-footer relative flex shrink-0 items-center gap-2 border-t border-line bg-black/20 p-3">
        {finding.equipmentIds.length > 0 && (
          <button
            type="button"
            onClick={() => showFinding(finding)}
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-[12px] bg-volt text-[13px] font-semibold tracking-[-0.01em] text-[#0b1104] shadow-[0_0_0_1px_rgba(255,255,255,0.3)_inset,0_10px_26px_-12px_rgba(200,243,60,0.8)] transition-all hover:brightness-105 active:scale-[0.98]"
          >
            <Eye size={15} strokeWidth={2.3} /> Ver en el edificio
          </button>
        )}
        <button
          type="button"
          onClick={() => askAbout(finding)}
          className={cx(
            'inline-flex h-10 items-center justify-center gap-2 rounded-[12px] bg-white/[0.07] text-[13px] font-medium text-ink shadow-[0_0_0_1px_rgba(255,255,255,0.09)_inset] transition-all hover:bg-white/[0.12] active:scale-[0.98]',
            finding.equipmentIds.length > 0 ? 'px-4' : 'flex-1',
          )}
        >
          <MessageCircle size={15} /> Preguntar a Vatio
        </button>
      </div>
    </div>
  )
}
