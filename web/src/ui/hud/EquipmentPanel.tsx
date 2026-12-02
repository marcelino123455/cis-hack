import { useMemo, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight, Cable, ChevronRight, Droplets, Fan, Fuel, GitBranch, LayoutGrid, Lightbulb, MessageCircle, Minimize2, Maximize2, Snowflake, ToggleRight, Wind, X, Zap,
} from 'lucide-react'
import type { EquipmentKind } from '@shared/types'
import { monthLongLabel } from '@shared/months'
import { useUI } from '../../store'
import { selectMonth, useDataset } from '../../data/useDataset'
import { hrefToBi } from '../../nav'
import { GROUP_COLOR, fmtKw, fmtKwh, fmtNum, fmtPEN, fmtHour, heat } from '../../theme'
import { Chip, Disclosure, Dot, Eyebrow, IconButton, cx } from './kit'
import { DaySpark, MonthBars } from './charts'
import { EDGE, OP_LABEL, PANEL_TOP, ZONE_LABEL, fmtPct, markMonthChangeViaKeyboard, monthShort, opState, sortFindings, useModel, useMonthFlashRef, type Model, type OpState } from './model'
import { useHud } from './layout'
import { useDemoBannerOffset } from './AttentionHeader'
import { showFinding } from './Findings'
import { plainDescription, plainName, plainShort, technicalTag } from '../plainNames'

/** Ancho compacto del panel de equipo (≈ 320–340 px para dejar aire al edificio 3D). */
export const EQUIP_PANEL_W = 332

const ICON: Record<EquipmentKind, typeof Zap> = {
  grid: Cable, switchgear: ToggleRight, transformer: Zap, generator: Fuel, board: LayoutGrid, transfer: GitBranch,
  lighting: Lightbulb, chiller: Snowflake, pump: Droplets, ahu: Fan, ventilation: Wind,
}
const OP_COLOR: Record<OpState, string> = { on: 'var(--color-save)', standby: 'var(--color-warn)', off: 'var(--color-ink-3)' }

export function selectEquipment(id: string) {
  const ui = useUI.getState()
  ui.select(id)
  ui.flyTo(id)
}
export function closeEquipment() {
  const ui = useUI.getState()
  ui.select(null)
  if (!ui.activeFindingId) ui.clearHighlight()
}

export function askAboutEquipment(name: string) {
  const ui = useUI.getState()
  ui.setChatDraft(`Cuéntame sobre ${name}: ¿cuánto consume, cuánto cuesta y hay algo que mejorar?`)
  ui.setChatOpen(true)
}

function descendants(m: Model, id: string, acc = new Set<string>()): Set<string> {
  for (const k of m.childrenOf[id] ?? []) { acc.add(k); descendants(m, k, acc) }
  return acc
}

function Stat({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-[11px] bg-white/[0.035] px-2.5 py-2 shadow-[0_0_0_1px_rgba(255,255,255,0.055)_inset] min-w-0', className)}>
      <div className="text-[11px] leading-tight text-ink-3">{label}</div>
      <div className="num mt-0.5 truncate text-[15px] font-medium leading-tight tracking-[-0.025em] text-ink">{value}</div>
    </div>
  )
}

function Body({ m, id }: { m: Model; id: string }) {
  const e = m.byId[id]
  const hour = useUI((s) => s.hour)
  const dayType = useUI((s) => s.dayType)
  const month = useUI((s) => s.month)
  const setHour = useUI((s) => s.setHour)
  const findings = useDataset((s) => s.findings)
  const hourlyReady = useDataset((s) => s.hourly !== undefined)
  const setTab = useHud((s) => s.setTab)
  const flashRef = useMonthFlashRef<HTMLDivElement>(month)
  const profiles = m.profiles

  const series = m.series(id, dayType)
  const peak = m.peakOf(id)
  const kw = series ? m.kwAt(id, dayType, hour) ?? 0 : null
  const state = kw === null ? null : opState(kw, peak)
  const color = GROUP_COLOR[e.group] ?? '#9aa6b8'
  const hourlyCost = kw !== null ? kw * m.marginalPricePEN : null
  const loadRatio = kw !== null && peak > 0 ? Math.min(1, Math.max(0, kw / peak)) : 0

  const monthIdx = month && m.monthly ? m.monthly.months.indexOf(month) : -1
  const kwh = m.energyKwh(id)
  const cost = m.costPEN(id)
  const pct = m.pctOfTotal(id)
  const monthly = m.monthlyKwh(id)
  const peakMonthly = m.monthly?.points[id]?.peakKw
  const peakKw = monthIdx >= 0 && peakMonthly?.[monthIdx] !== undefined
    ? peakMonthly[monthIdx]
    : peakMonthly
      ? Math.max(...peakMonthly)
      : peak
  const dayChartTitle = month
    ? `Un día típico de ${monthLongLabel(month).toLowerCase()}`
    : 'Un día típico'
  const parent = e.parentId ? m.byId[e.parentId] : null
  const children = m.childrenOf[id] ?? []
  const ancestors = useMemo(() => {
    const out: string[] = []
    let cur = e.parentId
    while (cur && m.byId[cur] && out.length < 8) { out.unshift(cur); cur = m.byId[cur].parentId }
    return out
  }, [e, m])
  const related = useMemo(() => {
    const ids = descendants(m, id)
    ids.add(id)
    return sortFindings(findings.filter((f) => f.equipmentIds.some((x) => ids.has(x))))
  }, [findings, id, m])

  const topRelated = related[0]
  const extraRelated = related.slice(1)
  const band = dayType === 'weekday' && profiles[id] ? { lo: profiles[id].p10, hi: profiles[id].p90 } : undefined
  const derived = m.isDerived(id)
  const techTag = technicalTag(e)
  const hasMoreData = kwh !== null || !!parent || children.length > 0 || !!techTag || extraRelated.length > 0

  const openRelated = (f: (typeof related)[number]) => {
    setTab('findings')
    useHud.getState().setLeftOpen(true)
    showFinding(f)
  }

  return (
    <div className="flex flex-col gap-3 px-4 pb-4 pt-1">
      {/* Consume ahora + perfil del día */}
      {series && kw !== null && state ? (
        <>
          <div className="hud-card px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <Eyebrow>Consume ahora</Eyebrow>
              <Chip tone={state === 'on' ? 'save' : state === 'standby' ? 'warn' : 'neutral'}>
                <Dot color={OP_COLOR[state]} live={state === 'on'} size={6} />
                {OP_LABEL[state]}
              </Chip>
            </div>

            <div ref={flashRef} className="mt-2 flex items-baseline justify-between gap-2">
              <div className="num text-[30px] font-medium leading-none tracking-[-0.04em] text-ink">
                {fmtNum(kw, kw > 0 && kw < 10 ? 1 : 0)}
                <span className="ml-1 text-[13px] font-normal text-ink-3">kW</span>
              </div>
              {hourlyCost !== null && peak > 0.05 && (
                <span
                  className="text-[12px] text-ink-2"
                  title={`Estimado a S/ ${fmtNum(m.marginalPricePEN, 2)} por kWh (sin IGV)`}
                >
                  ≈ <span className="num font-medium text-ink">S/ {fmtNum(hourlyCost, hourlyCost < 10 ? 1 : 0)}</span> por hora
                </span>
              )}
            </div>

            {peak > 0.05 ? (
              <div className="mt-2.5 h-[4px] w-full overflow-hidden rounded-full bg-white/[0.07]" aria-hidden="true">
                <div
                  className="h-full rounded-full transition-[width,background-color] duration-200"
                  style={{
                    width: `${Math.max(loadRatio > 0.01 ? 4 : 0, Math.round(loadRatio * 100))}%`,
                    background: state === 'off' ? 'rgb(255 255 255 / 0.25)' : heat(loadRatio),
                  }}
                />
              </div>
            ) : (
              <p className="mt-2 text-[11.5px] text-ink-3">Sin consumo registrado en el periodo medido.</p>
            )}
          </div>

          <div className="hud-card px-3.5 pb-2.5 pt-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <Eyebrow>{dayChartTitle}{dayType === 'weekend' ? ' · fin de semana' : ''}</Eyebrow>
            </div>
            <DaySpark values={series} band={band} color={color} hour={hour} onScrub={setHour} height={76} />
            {e.measured && (
              <div className="mt-2 border-t border-line pt-2">
                <a
                  href="/bi"
                  onClick={(ev) => {
                    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
                    ev.preventDefault()
                    const ui = useUI.getState()
                    window.location.assign(hrefToBi({ siteId: ui.siteId, equipmentId: id, month: ui.month, dayType: ui.dayType }))
                  }}
                  className="hud-pressable group inline-flex items-center gap-1.5 rounded-md text-[11.5px] font-medium text-ink-2 hover:text-ink"
                >
                  <span>Ver su consumo mes a mes en el tablero</span>
                  <ArrowRight size={12} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5" />
                </a>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="hud-card px-4 py-5 text-center">
          <p className="text-[13px] font-medium text-ink">Sin medidor propio</p>
          <p className="mx-auto mt-1 max-w-[240px] text-[12px] leading-snug text-ink-3">
            No tiene medición directa ni equipos medidos debajo para estimar su consumo.
          </p>
        </div>
      )}

      {/* Recomendación relacionada principal */}
      {topRelated && (
        <button
          type="button"
          onClick={() => openRelated(topRelated)}
          className="hud-card hud-card-hover group flex w-full items-center gap-2.5 p-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="eyebrow block text-[9.5px]">Recomendación relacionada</span>
            <span className="mt-0.5 block text-[12.5px] font-medium leading-snug text-ink">{topRelated.title}</span>
            {topRelated.savings.annualPEN.base > 0 && (
              <span className="num mt-0.5 block text-[12px] font-medium text-save">
                {fmtPEN(topRelated.savings.annualPEN.base)} al año
              </span>
            )}
          </span>
          <ChevronRight size={15} className="shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
        </button>
      )}

      {/* Todo el detalle largo plegado */}
      {hasMoreData && (
        <Disclosure label="Ver más datos">
          <div className="flex flex-col gap-3.5 pt-1">
            {techTag && (
              <div className="flex items-center justify-between gap-2 text-[11.5px] text-ink-3">
                <span>Referencia en plano</span>
                <span className="num truncate font-mono text-ink-2">{techTag}</span>
              </div>
            )}

            {kwh !== null && (
              <div className="flex flex-col gap-2">
                <Eyebrow>{month ? `En ${monthLongLabel(month).toLowerCase()}` : `En los ${m.summary.site.days} días medidos`}</Eyebrow>
                <div className="grid grid-cols-2 gap-1.5">
                  <Stat label="Energía" value={fmtKwh(kwh)} />
                  <Stat label="Costo energía" value={cost !== null ? fmtPEN(cost) : '—'} />
                  <Stat label="Parte del total" value={pct !== null ? fmtPct(pct) : '—'} />
                  <Stat label="Pico" value={fmtKw(peakKw)} />
                </div>
                <p className="text-[11px] leading-snug text-ink-3">
                  {derived && 'Calculado a partir de los equipos que alimenta. '}
                  Costo estimado a S/ {fmtNum(m.marginalPricePEN, 2)} por kWh (sin IGV).
                </p>
                {monthly && m.monthly && (
                  <div className="pt-1">
                    <Eyebrow className="mb-2.5">Mes a mes</Eyebrow>
                    <MonthBars
                      values={monthly}
                      labels={m.monthly.months.map(monthShort)}
                      color={color}
                      format={(v) => fmtKwh(v)}
                      height={38}
                      highlight={monthIdx >= 0 ? monthIdx : undefined}
                      disabled={!hourlyReady}
                      disabledTitle="Cargando el detalle…"
                      onSelect={(idx) => {
                        const target = m.monthly?.months[idx]
                        if (!target) return
                        markMonthChangeViaKeyboard(false)
                        selectMonth(target)
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {(parent || children.length > 0) && (
              <div className="flex flex-col gap-2">
                <Eyebrow>Cómo le llega la energía</Eyebrow>
                {ancestors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                    {ancestors.map((a) => (
                      <span key={a} className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => selectEquipment(a)}
                          className="rounded-md bg-white/[0.06] px-1.5 py-1 text-[11px] leading-none text-ink-2 transition-colors hover:bg-white/[0.12] hover:text-ink"
                        >
                          {plainShort(m.byId[a])}
                        </button>
                        <ChevronRight size={10} className="text-ink-3" />
                      </span>
                    ))}
                    <span className="rounded-md bg-volt/12 px-1.5 py-1 text-[11px] font-medium leading-none text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.25)_inset]">
                      {plainShort(e)}
                    </span>
                  </div>
                )}
                {children.length > 0 && (
                  <div className="divide-y divide-line overflow-hidden rounded-[11px] bg-white/[0.025] shadow-[0_0_0_1px_rgba(255,255,255,0.06)_inset]">
                    <div className="px-2.5 py-1.5 text-[11px] text-ink-3">Alimenta a</div>
                    {children.map((c) => {
                      const ce = m.byId[c]
                      const ckw = m.kwAt(c, dayType, hour)
                      const cpeak = m.peakOf(c)
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => selectEquipment(c)}
                          onMouseEnter={() => useUI.getState().hover(c)}
                          onMouseLeave={() => useUI.getState().hover(null)}
                          className="group flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.05]"
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ background: ckw === null ? 'rgb(255 255 255 / 0.2)' : heat(cpeak > 0 ? ckw / cpeak : 0) }}
                          />
                          <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{plainName(ce)}</span>
                          <span className="num shrink-0 text-[11.5px] text-ink-2">{ckw === null ? '—' : fmtKw(ckw)}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {extraRelated.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <Eyebrow>Otras recomendaciones</Eyebrow>
                {extraRelated.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => openRelated(f)}
                    className="group flex w-full items-center justify-between gap-2 rounded-[10px] bg-white/[0.03] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.07]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium text-ink">{f.title}</span>
                      {f.savings.annualPEN.base > 0 && (
                        <span className="num text-[11px] text-save">{fmtPEN(f.savings.annualPEN.base)} al año</span>
                      )}
                    </span>
                    <ChevronRight size={13} className="shrink-0 text-ink-3 group-hover:text-ink" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </Disclosure>
      )}
    </div>
  )
}

export function EquipmentPanel() {
  const m = useModel()
  const selectedId = useUI((s) => s.selectedId)
  const chatOpen = useUI((s) => s.chatOpen)
  const hour = useUI((s) => s.hour)
  const dayType = useUI((s) => s.dayType)
  const min = useHud((s) => s.rightMin)
  const setMin = useHud((s) => s.setRightMin)
  const demoOffset = useDemoBannerOffset()
  const top = PANEL_TOP + demoOffset
  const e = m && selectedId ? m.byId[selectedId] : undefined
  const show = !!e && !chatOpen    // si compite con el chat, gana el chat

  const Icon = e ? ICON[e.kind] : Zap
  const color = e ? GROUP_COLOR[e.group] ?? '#9aa6b8' : '#fff'
  const kw = m && e ? m.kwAt(e.id, dayType, hour) : null
  const state = m && e && kw !== null ? opState(kw, m.peakOf(e.id)) : null
  const displayName = e ? plainName(e) : ''

  return (
    <AnimatePresence>
      {show && m && e && (
        <motion.aside
          key="equip"
          aria-label={`Detalle de ${displayName}`}
          initial={{ opacity: 0, x: 24, scale: 0.985 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 24, scale: 0.985 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="hud-panel pointer-events-auto absolute z-[25] flex flex-col overflow-hidden"
          style={{ right: EDGE, top, width: EQUIP_PANEL_W, maxWidth: `calc(100vw - ${EDGE * 2}px)`, maxHeight: `calc(100% - ${top + EDGE}px)` }}
        >
          {/* Cabecera */}
          <header className="shrink-0 px-4 pb-2.5 pt-3.5">
            <div className="flex items-start gap-2.5">
              <span
                className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px]"
                style={{
                  background: `color-mix(in srgb, ${color} 15%, transparent)`,
                  boxShadow: `0 0 0 1px color-mix(in srgb, ${color} 34%, transparent) inset`,
                  color,
                }}
              >
                <Icon size={17} strokeWidth={1.9} />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="truncate text-[16px] font-semibold leading-tight tracking-[-0.02em] text-ink">{displayName}</h2>
                <div className="mt-0.5 truncate text-[11.5px] text-ink-3">{ZONE_LABEL[e.zone]}</div>
              </div>
              <div className="-mr-1.5 -mt-1 flex shrink-0 items-center">
                <IconButton label={min ? 'Expandir panel' : 'Minimizar panel'} onClick={() => setMin(!min)} size={28}>
                  {min ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
                </IconButton>
                <IconButton label="Cerrar (Esc)" onClick={closeEquipment} size={28}>
                  <X size={15} />
                </IconButton>
              </div>
            </div>
            {min ? (
              state && kw !== null && (
                <div className="mt-2.5 flex items-center gap-2">
                  <Chip tone={state === 'on' ? 'save' : state === 'standby' ? 'warn' : 'neutral'}>
                    <Dot color={OP_COLOR[state]} live={state === 'on'} size={6} />
                    {OP_LABEL[state]}
                  </Chip>
                  <span className="num text-[14px] font-medium text-ink">{fmtKw(kw)}</span>
                  <span className="num text-[11px] text-ink-3">{fmtHour(hour)}</span>
                </div>
              )
            ) : (
              <p className="mt-2.5 text-[12.5px] leading-[1.5] text-ink-2">{plainDescription(e)}</p>
            )}
          </header>

          {!min && (
            <>
              <div className="h-px shrink-0 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
              <div className="hud-scroll min-h-0 flex-1 pt-2.5">
                <Body m={m} id={e.id} />
              </div>
              <div className="hud-footer relative shrink-0 border-t border-line bg-black/20 p-3">
                <button
                  type="button"
                  onClick={() => askAboutEquipment(displayName)}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-[11px] bg-volt text-[12.5px] font-semibold text-[#0b1104] shadow-[0_0_0_1px_rgba(255,255,255,0.3)_inset,0_8px_22px_-10px_rgba(200,243,60,0.7)] transition-[transform,filter] duration-150 hover:brightness-105 active:scale-[0.97]"
                >
                  <MessageCircle size={14} strokeWidth={2.2} /> Preguntar sobre este equipo
                </button>
              </div>
            </>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
