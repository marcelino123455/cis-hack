import { useMemo, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Cable, ChevronRight, Droplets, Fan, Fuel, GitBranch, LayoutGrid, Lightbulb, MessageCircle, Minimize2, Maximize2, Snowflake, ToggleRight, Wind, X, Zap,
} from 'lucide-react'
import type { EquipmentKind } from '@shared/types'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { GROUP_COLOR, fmtKw, fmtKwh, fmtNum, fmtPEN, fmtHour, heat } from '../../theme'
import { Chip, Dot, Eyebrow, IconButton, cx } from './kit'
import { ArcGauge, DaySpark, MonthBars } from './charts'
import { EDGE, KIND_LABEL, OP_LABEL, PANEL_TOP, RIGHT_W, ZONE_LABEL, fmtPct, monthShort, opState, useModel, type Model, type OpState } from './model'
import { useHud } from './layout'
import { showFinding } from './Findings'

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

function Stat({ label, value, sub, className }: { label: string; value: ReactNode; sub?: string; className?: string }) {
  return (
    <div className={cx('hud-card min-w-0 px-3 py-2.5', className)}>
      <div className="text-[11.5px] leading-tight text-ink-3">{label}</div>
      <div className="num mt-1 truncate text-[18px] font-medium leading-tight tracking-[-0.03em] text-ink">{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-ink-3">{sub}</div>}
    </div>
  )
}

function Body({ m, id }: { m: Model; id: string }) {
  const e = m.byId[id]
  const hour = useUI((s) => s.hour)
  const dayType = useUI((s) => s.dayType)
  const setHour = useUI((s) => s.setHour)
  const findings = useDataset((s) => s.findings)
  const setTab = useHud((s) => s.setTab)
  const profiles = m.profiles

  const series = m.series(id, dayType)
  const peak = m.peakOf(id)
  const kw = series ? m.kwAt(id, dayType, hour) ?? 0 : null
  const state = kw === null ? null : opState(kw, peak)
  const color = GROUP_COLOR[e.group] ?? '#9aa6b8'
  const kwh = m.energyKwh(id)
  const cost = m.costPEN(id)
  const pct = m.pctOfTotal(id)
  const monthly = m.monthlyKwh(id)
  const peakMonthly = m.monthly?.points[id]?.peakKw
  const peakKw = peakMonthly ? Math.max(...peakMonthly) : peak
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
    return findings.filter((f) => f.equipmentIds.some((x) => ids.has(x)))
  }, [findings, id, m])
  const band = dayType === 'weekday' && profiles[id] ? { lo: profiles[id].p10, hi: profiles[id].p90 } : undefined
  const derived = m.isDerived(id)

  return (
    <div className="flex flex-col gap-3.5 px-4 pb-5 pt-1">
      {/* Medidor y perfil */}
      {series && kw !== null && state ? (
        <>
          <div className="hud-card px-3 pb-3 pt-3.5">
            <ArcGauge
              value={kw} max={peak} color={state === 'off' ? 'rgb(255 255 255 / 0.25)' : heat(peak > 0 ? kw / peak : 0)}
              label={<>{fmtNum(kw, kw > 0 && kw < 10 ? 1 : 0)}<span className="ml-1 text-[14px] font-normal text-ink-3">kW</span></>}
              sub={<>ahora · <span className="num">{fmtHour(hour)}</span></>}
            />
            {peak <= 0.05 && <p className="-mt-1 mb-2 text-center text-[11.5px] text-ink-3">Sin consumo registrado en los meses medidos.</p>}
            <div className="-mt-1 flex items-center justify-center gap-2">
              <Chip tone={state === 'on' ? 'save' : state === 'standby' ? 'warn' : 'neutral'}>
                <Dot color={OP_COLOR[state]} live={state === 'on'} size={6} />
                {OP_LABEL[state]}
              </Chip>
              <span className="text-[11.5px] text-ink-2" title={`kW × S/ ${fmtNum(m.summary.money.marginalPricePerKwhPEN, 2)} por kWh (energía, sin IGV ni cargos fijos)`}>≈ <span className="tn font-medium text-ink">S/ {fmtNum(kw * m.summary.money.marginalPricePerKwhPEN, kw * m.summary.money.marginalPricePerKwhPEN < 10 ? 1 : 0)}</span> por hora</span>
            </div>
          </div>

          <div className="hud-card p-3.5 pb-3">
            <div className="mb-2 flex items-center justify-between">
              <Eyebrow>Un día típico · {dayType === 'weekday' ? 'laborable' : 'fin de semana'}</Eyebrow>
              <span className="text-[11px] text-ink-3">{band ? 'Franja: lo habitual' : 'Arrastra para mover la hora'}</span>
            </div>
            <DaySpark values={series} band={band} color={color} hour={hour} onScrub={setHour} />
          </div>
        </>
      ) : (
        <div className="hud-card px-4 py-6 text-center">
          <p className="text-[13.5px] font-medium text-ink">Sin medición de consumo</p>
          <p className="mx-auto mt-1 max-w-[260px] text-[12.5px] leading-snug text-ink-3">Este equipo no tiene un medidor propio y no hay equipos medidos debajo de él para estimarlo.</p>
        </div>
      )}

      {/* Cifras del periodo */}
      {kwh !== null && (
        <section className="flex flex-col gap-2">
          <Eyebrow className="px-0.5">En los {m.summary.site.days} días medidos</Eyebrow>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Energía" value={fmtKwh(kwh)} />
            <Stat label="Costo de la energía" value={cost !== null ? fmtPEN(cost) : '—'} />
            <Stat label="Parte del total medido" value={pct !== null ? fmtPct(pct) : '—'} />
            <Stat label="Pico" value={fmtKw(peakKw)} />
          </div>
          <p className="px-0.5 text-[11px] leading-snug text-ink-3">
            {derived && 'Sin medidor propio: se calcula con lo que alimenta. '}
            El costo usa S/ {fmtNum(m.summary.money.marginalPricePerKwhPEN, 2)} por kWh (sin IGV ni cargos fijos).
          </p>
          {monthly && m.monthly && (
            <div className="hud-card mt-1 p-3.5 pb-3">
              <Eyebrow className="mb-3">Mes a mes</Eyebrow>
              <MonthBars values={monthly} labels={m.monthly.months.map(monthShort)} color={color} format={(v) => fmtKwh(v)} height={40} />
            </div>
          )}
        </section>
      )}

      {/* Jerarquía eléctrica */}
      {(parent || children.length > 0) && (
        <section className="flex flex-col gap-2.5">
          <Eyebrow className="px-0.5">Cómo le llega la energía</Eyebrow>
          {ancestors.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
              {ancestors.map((a) => (
                <span key={a} className="inline-flex items-center gap-1">
                  <button type="button" onClick={() => selectEquipment(a)} className="rounded-md bg-white/[0.06] px-1.5 py-1 text-[11.5px] leading-none text-ink-2 transition-colors hover:bg-white/[0.12] hover:text-ink">{m.byId[a].short}</button>
                  <ChevronRight size={11} className="text-ink-3" />
                </span>
              ))}
              <span className="rounded-md bg-volt/12 px-1.5 py-1 text-[11.5px] font-medium leading-none text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.25)_inset]">{e.short}</span>
            </div>
          )}
          {children.length > 0 && (
            <div className="hud-card divide-y divide-line overflow-hidden">
              <div className="px-3 py-2 text-[11.5px] text-ink-3">Alimenta a</div>
              {children.map((c) => {
                const ce = m.byId[c]
                const ckw = m.kwAt(c, dayType, hour)
                const cpeak = m.peakOf(c)
                return (
                  <button
                    key={c} type="button" onClick={() => selectEquipment(c)}
                    onMouseEnter={() => useUI.getState().hover(c)} onMouseLeave={() => useUI.getState().hover(null)}
                    className="group flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-white/[0.05]"
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: ckw === null ? 'rgb(255 255 255 / 0.2)' : heat(cpeak > 0 ? ckw / cpeak : 0) }} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">{ce.name}</span>
                    <span className="num shrink-0 text-[12px] text-ink-2">{ckw === null ? '—' : fmtKw(ckw)}</span>
                    <ChevronRight size={13} className="shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Hallazgos relacionados */}
      {related.length > 0 && (
        <section className="flex flex-col gap-2">
          <Eyebrow className="px-0.5">Hallazgos relacionados</Eyebrow>
          {related.map((f) => (
            <button
              key={f.id} type="button"
              onClick={() => { setTab('findings'); useHud.getState().setLeftOpen(true); showFinding(f) }}
              className="hud-card hud-card-hover group flex items-center gap-3 p-3 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium leading-snug text-ink">{f.title}</span>
                {f.savings.annualPEN.base > 0 && <span className="num mt-0.5 block text-[12px] text-save">{fmtPEN(f.savings.annualPEN.base)} al año</span>}
              </span>
              <ChevronRight size={14} className="shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" />
            </button>
          ))}
        </section>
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
  const e = m && selectedId ? m.byId[selectedId] : undefined
  const show = !!e && !chatOpen    // si compite con el chat, gana el chat

  const Icon = e ? ICON[e.kind] : Zap
  const color = e ? GROUP_COLOR[e.group] ?? '#9aa6b8' : '#fff'
  const kw = m && e ? m.kwAt(e.id, dayType, hour) : null
  const state = m && e && kw !== null ? opState(kw, m.peakOf(e.id)) : null

  return (
    <AnimatePresence>
      {show && m && e && (
        <motion.aside
          key="equip"
          aria-label={`Detalle de ${e.name}`}
          initial={{ opacity: 0, x: 28, scale: 0.985 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 28, scale: 0.985 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="hud-panel pointer-events-auto absolute z-[25] flex flex-col overflow-hidden"
          style={{ right: EDGE, top: PANEL_TOP, width: RIGHT_W, maxHeight: `calc(100% - ${PANEL_TOP + EDGE}px)` }}
        >
          {/* Cabecera */}
          <header className="shrink-0 px-4 pb-3 pt-4">
            <div className="flex items-start gap-3">
              <span
                className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"
                style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, boxShadow: `0 0 0 1px color-mix(in srgb, ${color} 38%, transparent) inset, 0 0 24px -6px ${color}` , color }}
              >
                <Icon size={19} strokeWidth={1.9} />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.022em] text-ink">{e.name}</h2>
                <div className="mt-1 truncate text-[11.5px] text-ink-3">{KIND_LABEL[e.kind]} · {ZONE_LABEL[e.zone]}</div>
              </div>
              <div className="-mr-1.5 -mt-1 flex shrink-0 items-center">
                <IconButton label={min ? 'Expandir panel' : 'Minimizar panel'} onClick={() => setMin(!min)} size={30}>{min ? <Maximize2 size={14} /> : <Minimize2 size={14} />}</IconButton>
                <IconButton label="Cerrar (Esc)" onClick={closeEquipment} size={30}><X size={16} /></IconButton>
              </div>
            </div>
            {min ? (
              state && kw !== null && (
                <div className="mt-3 flex items-center gap-2.5">
                  <Chip tone={state === 'on' ? 'save' : state === 'standby' ? 'warn' : 'neutral'}><Dot color={OP_COLOR[state]} live={state === 'on'} size={6} />{OP_LABEL[state]}</Chip>
                  <span className="num text-[15px] font-medium text-ink">{fmtKw(kw)}</span>
                  <span className="num text-[11.5px] text-ink-3">a las {fmtHour(hour)}</span>
                </div>
              )
            ) : (
              <p className="mt-3 text-[13px] leading-[1.55] text-ink-2">{e.description}</p>
            )}
          </header>

          {!min && (
            <>
              <div className="h-px shrink-0 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
              <div className="hud-scroll min-h-0 flex-1 pt-3">
                <Body m={m} id={e.id} />
              </div>
              <div className="hud-footer relative shrink-0 border-t border-line bg-black/20 p-3">
                <button
                  type="button" onClick={() => askAboutEquipment(e.name)}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[12px] bg-white/[0.07] text-[13px] font-medium text-ink shadow-[0_0_0_1px_rgba(255,255,255,0.09)_inset] transition-all hover:bg-white/[0.12] active:scale-[0.98]"
                >
                  <MessageCircle size={15} className="text-volt" /> Preguntar sobre este equipo
                </button>
              </div>
            </>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

