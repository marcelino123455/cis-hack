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
import { fmtKw, fmtKwh, fmtNum, fmtPEN, fmtHour, heat } from '../../theme'
import { Chip, Disclosure, Dot, Eyebrow, IconButton, cx } from './kit'
import { DaySpark, MonthBars } from './charts'
import { EDGE, OP_LABEL, PANEL_TOP, ZONE_LABEL, fmtPct, markMonthChangeViaKeyboard, monthShort, opState, sortFindings, useModel, useMonthFlashRef, type Model, type OpState } from './model'
import { useHud } from './layout'
import { useDemoBannerOffset } from './AttentionHeader'
import { showFinding } from './Findings'
import { findingCopy } from './findingCopy'
import { plainDescription, plainName, plainShort, technicalTag } from '../plainNames'

/** Ancho compacto del panel de equipo (≈ 344 px para buena lectura sin tapar el edificio 3D). */
export const EQUIP_PANEL_W = 344

const GROUP_ZEIA: Record<string, string> = {
  hvac: '#046bd2',
  lighting: '#0b8f7c',
  emergency: '#0891b2',
  supply: '#0e7490',
}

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
    <div className={cx('min-w-0 rounded-[12px] border border-line bg-bg px-3 py-2.5', className)}>
      <div className="text-[13px] leading-tight text-ink-3">{label}</div>
      <div className="num mt-1 truncate text-[16px] font-semibold leading-tight tracking-[-0.02em] text-ink">{value}</div>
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
  const color = GROUP_ZEIA[e.group] ?? '#0b8f7c'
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
    <div className="flex flex-col gap-3.5 px-4 pb-4 pt-1">
      {/* Gasto actual + perfil del día */}
      {series && kw !== null && state ? (
        <>
          <div className="rounded-[14px] border border-line bg-panel-solid px-4 py-3.5 shadow-[0_2px_10px_-4px_rgb(31_41_46/0.08)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-medium text-ink-2">Gasto ahora</span>
              <Chip tone={state === 'on' ? 'volt' : state === 'standby' ? 'warn' : 'neutral'}>
                <Dot color={OP_COLOR[state]} live={state === 'on'} size={7} />
                {OP_LABEL[state]}
              </Chip>
            </div>

            <div ref={flashRef} className="mt-2 flex items-baseline gap-2">
              {hourlyCost !== null && peak > 0.05 ? (
                <>
                  <span className="num text-[32px] font-semibold leading-none tracking-[-0.035em] text-ink">
                    S/ {fmtNum(hourlyCost, hourlyCost < 10 ? 1 : 0)}
                  </span>
                  <span className="text-[14px] text-ink-2">por hora</span>
                </>
              ) : (
                <span className="text-[15px] font-medium text-ink-3">Sin consumo registrado</span>
              )}
            </div>

            {peak > 0.05 && (
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.08]" aria-hidden="true">
                <div
                  className="h-full rounded-full transition-[width,background-color] duration-200"
                  style={{
                    width: `${Math.max(loadRatio > 0.01 ? 4 : 0, Math.round(loadRatio * 100))}%`,
                    background: state === 'off' ? 'rgb(31 41 46 / 0.22)' : loadRatio > 0.8 ? '#dc2626' : color,
                  }}
                />
              </div>
            )}
          </div>

          <div className="rounded-[14px] border border-line bg-panel-solid px-4 pb-3 pt-3.5 shadow-[0_2px_10px_-4px_rgb(31_41_46/0.08)]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <Eyebrow>{dayChartTitle}{dayType === 'weekend' ? ' · fin de semana' : ''}</Eyebrow>
            </div>
            <DaySpark values={series} band={band} color={color} hour={hour} onScrub={setHour} height={88} />
          </div>
        </>
      ) : (
        <div className="rounded-[14px] border border-line bg-panel-solid px-4 py-5 text-center shadow-[0_2px_10px_-4px_rgb(31_41_46/0.08)]">
          <p className="text-[15px] font-semibold text-ink">Sin medidor propio</p>
          <p className="mx-auto mt-1 max-w-[260px] text-[13.5px] leading-snug text-ink-3">
            No tiene medición directa para estimar su gasto.
          </p>
        </div>
      )}

      {/* Recomendación relacionada principal */}
      {topRelated && (
        <button
          type="button"
          onClick={() => openRelated(topRelated)}
          className="hud-card hud-card-hover group flex min-h-[68px] w-full items-center gap-3 rounded-[14px] border border-[rgb(11_143_124/0.30)] bg-panel-solid px-4 py-3 text-left shadow-[0_2px_10px_-4px_rgb(31_41_46/0.08)] hover:bg-bg"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold leading-snug text-ink">{findingCopy(topRelated).title}</span>
            {topRelated.savings.annualPEN.base > 0 && (
              <span className="num mt-1 block text-[14px] font-semibold text-volt">
                Ahorra {fmtPEN(topRelated.savings.annualPEN.base)} al año
              </span>
            )}
          </span>
          <ChevronRight size={18} className="shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-volt" />
        </button>
      )}

      {/* Todo el detalle técnico plegado */}
      {hasMoreData && (
        <Disclosure label="Ver más detalle">
          <div className="flex flex-col gap-3.5 pt-1 text-[13.5px]">
            {e.measured && (
              <a
                href="/bi"
                onClick={(ev) => {
                  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
                  ev.preventDefault()
                  const ui = useUI.getState()
                  window.location.assign(hrefToBi({ siteId: ui.siteId, equipmentId: id, month: ui.month, dayType: ui.dayType }))
                }}
                className="hud-pressable group inline-flex items-center gap-1.5 rounded-md text-[14px] font-medium text-volt-dim hover:text-ink"
              >
                <span>Ver mes a mes en el tablero</span>
                <ArrowRight size={14} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5" />
              </a>
            )}

            {techTag && (
              <div className="flex items-center justify-between gap-2 text-[13px] text-ink-3">
                <span>Referencia en plano</span>
                <span className="num truncate text-ink-2">{techTag}</span>
              </div>
            )}

            {kwh !== null && (
              <div className="flex flex-col gap-2.5">
                <Eyebrow>{month ? `En ${monthLongLabel(month).toLowerCase()}` : `En los ${m.summary.site.days} días medidos`}</Eyebrow>
                <div className="grid grid-cols-2 gap-2">
                  <Stat label="Costo energía" value={cost !== null ? fmtPEN(cost) : '—'} />
                  <Stat label="Parte del total" value={pct !== null ? fmtPct(pct) : '—'} />
                  <Stat label="Energía" value={fmtKwh(kwh)} />
                  <Stat label="Pico" value={fmtKw(peakKw)} />
                </div>
                {derived && (
                  <p className="text-[13px] leading-snug text-ink-3">
                    Calculado con los equipos que alimenta.
                  </p>
                )}
                {monthly && m.monthly && (
                  <div className="pt-1">
                    <Eyebrow className="mb-2.5">Mes a mes</Eyebrow>
                    <MonthBars
                      values={monthly}
                      labels={m.monthly.months.map(monthShort)}
                      color={color}
                      format={(v) => fmtKwh(v)}
                      height={44}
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
                <Eyebrow>Cómo le llega la luz</Eyebrow>
                {ancestors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ancestors.map((a) => (
                      <span key={a} className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => selectEquipment(a)}
                          className="rounded-lg border border-line bg-ink/[0.05] px-2.5 py-1.5 text-[13px] leading-none text-ink-2 transition-colors hover:bg-ink/[0.10] hover:text-ink"
                        >
                          {plainShort(m.byId[a])}
                        </button>
                        <ChevronRight size={13} className="text-ink-3" />
                      </span>
                    ))}
                    <span className="rounded-lg border border-[rgb(11_143_124/0.30)] bg-[rgb(11_143_124/0.10)] px-2.5 py-1.5 text-[13px] font-medium leading-none text-volt">
                      {plainShort(e)}
                    </span>
                  </div>
                )}
                {children.length > 0 && (
                  <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-bg">
                    <div className="px-3 py-2 text-[13px] font-medium text-ink-3">Alimenta a</div>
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
                          className="group flex min-h-[40px] w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-ink/[0.05]"
                        >
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ background: ckw === null ? 'rgb(31 41 46 / 0.20)' : heat(cpeak > 0 ? ckw / cpeak : 0) }}
                          />
                          <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{plainName(ce)}</span>
                          <span className="num shrink-0 text-[13px] text-ink-2">{ckw === null ? '—' : fmtKw(ckw)}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {extraRelated.length > 0 && (
              <div className="flex flex-col gap-2">
                <Eyebrow>Otras recomendaciones</Eyebrow>
                {extraRelated.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => openRelated(f)}
                    className="group flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[12px] border border-line bg-bg px-3 py-2.5 text-left transition-colors hover:bg-ink/[0.06]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-ink">{findingCopy(f).title}</span>
                      {f.savings.annualPEN.base > 0 && (
                        <span className="num text-[13px] font-medium text-volt">{fmtPEN(f.savings.annualPEN.base)} al año</span>
                      )}
                    </span>
                    <ChevronRight size={15} className="shrink-0 text-ink-3 group-hover:text-ink" />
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
  const color = e ? GROUP_ZEIA[e.group] ?? '#0b8f7c' : '#0b8f7c'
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
          className="hud-panel pointer-events-auto absolute z-[25] flex flex-col overflow-hidden rounded-[18px] border border-line bg-panel bg-none shadow-[0_18px_46px_-22px_rgb(31_41_46/0.22)]"
          style={{ right: EDGE, top, width: EQUIP_PANEL_W, maxWidth: `calc(100vw - ${EDGE * 2}px)`, maxHeight: `calc(100% - ${top + EDGE}px)` }}
        >
          {/* Cabecera */}
          <header className="shrink-0 px-4 pb-3 pt-4">
            <div className="flex items-start gap-2.5">
              <span
                className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"
                style={{
                  background: `color-mix(in srgb, ${color} 12%, transparent)`,
                  boxShadow: `0 0 0 1px color-mix(in srgb, ${color} 28%, transparent) inset`,
                  color,
                }}
              >
                <Icon size={18} strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="truncate text-[17px] font-semibold leading-tight tracking-[-0.02em] text-ink">{displayName}</h2>
                <div className="mt-0.5 truncate text-[13px] text-ink-3">{ZONE_LABEL[e.zone]}</div>
              </div>
              <div className="-mr-1.5 -mt-1 flex shrink-0 items-center">
                <IconButton label={min ? 'Expandir panel' : 'Minimizar panel'} onClick={() => setMin(!min)} size={40}>
                  {min ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
                </IconButton>
                <IconButton label="Cerrar" onClick={closeEquipment} size={40}>
                  <X size={17} />
                </IconButton>
              </div>
            </div>
            {min ? (
              state && kw !== null && (
                <div className="mt-2.5 flex items-center gap-2.5">
                  <Chip tone={state === 'on' ? 'volt' : state === 'standby' ? 'warn' : 'neutral'}>
                    <Dot color={OP_COLOR[state]} live={state === 'on'} size={7} />
                    {OP_LABEL[state]}
                  </Chip>
                  <span className="num text-[14px] font-semibold text-ink">{fmtHour(hour)}</span>
                </div>
              )
            ) : (
              <p className="mt-2.5 text-[14px] leading-relaxed text-ink-2">{plainDescription(e)}</p>
            )}
          </header>

          {!min && (
            <>
              <div className="h-px shrink-0 bg-line" />
              <div className="hud-scroll min-h-0 flex-1 pt-2.5">
                <Body m={m} id={e.id} />
              </div>
              <div className="relative shrink-0 border-t border-line bg-panel-solid/95 p-3.5">
                <button
                  type="button"
                  onClick={() => askAboutEquipment(displayName)}
                  style={{ background: 'var(--gradient-zeia)' }}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] text-[14px] font-semibold text-[#0f171b] shadow-[0_8px_20px_-10px_rgb(31_41_46/0.26)] transition-[transform,filter] duration-150 hover:brightness-95 active:scale-[0.97]"
                >
                  <MessageCircle size={16} strokeWidth={2.2} /> Preguntar sobre este equipo
                </button>
              </div>
            </>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
