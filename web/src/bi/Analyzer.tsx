/** Analizador: chat del asistente a la izquierda + lienzo con UN gráfico a la derecha.
 *  Cada pedido modifica el gráfico activo; el historial dice qué cambió y permite volver a cualquier versión.
 *  Los ajustes directos (métrica, agrupación, equipos, periodo, horario, días) quedan sobre el lienzo. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, Check, ChevronDown, LoaderCircle, Plus, RotateCcw, X } from 'lucide-react'
import type { BiChartResponse, BiChartSpec, BiGroupBy, BiMetric } from '@shared/bi'
import type { Equipment } from '@shared/types'
import { Disclosure, Segmented, cx } from '../ui/hud/kit'
import { BrandMark } from '../ui/hud/TopBar'
import { biApi } from './api'
import { BiChart, BiTable, shortName } from './BiChart'
import { BuildingLink, chartBuildingHref, highlightFor } from './buildingLink'
import { monthLongLabel, monthRangeDates, monthShortLabel } from '@shared/months'
import type { NavContext } from '../nav'
import { MEASURED_COST_TITLE, measuredCostCopy } from '@shared/chartCopy'

const METRICS: { value: BiMetric; label: string }[] = [{ value: 'kwh', label: 'Energía' }, { value: 'kw', label: 'Uso instantáneo' }, { value: 'pen', label: 'Soles' }]
const GROUPS: { value: BiGroupBy; label: string }[] = [
  { value: 'month', label: 'Mes' }, { value: 'day', label: 'Día' }, { value: 'hourOfDay', label: 'Día típico' }, { value: 'equipment', label: 'Equipo' },
]
const HOURS: { value: string; label: string; range?: [number, number] }[] = [
  { value: 'all', label: 'Todo el día' }, { value: 'open', label: 'Tienda abierta', range: [10, 22] },
  { value: 'peak', label: 'Horas de mayor tarifa', range: [18, 23] }, { value: 'night', label: 'Madrugada', range: [0, 7] },
]
/** Grupos de equipos listos (lo que un gerente compara de verdad). Combinaciones raras → pedírselas a Vatio. */
const PRESETS: { value: string; label: string; ids: string[] }[] = [
  { value: 'store', label: 'Toda la tienda', ids: ['tg-tr2', 'tg-tr1', 'tge'] },
  { value: 'floors', label: 'Luces por piso', ids: ['light-1', 'light-2', 'light-3', 'light-4'] },
  { value: 'chillers', label: 'Enfriadores', ids: ['chiller-1', 'chiller-2'] },
  { value: 'hvac', label: 'Equipos de aire', ids: ['chiller-1', 'chiller-2', 'pump-primary', 'pump-secondary', 'ahu-1', 'ahu-2'] },
  { value: 'emergency', label: 'Emergencia', ids: ['tge', 'td-fe'] },
]
const METRIC_TXT: Record<BiMetric, string> = { kwh: 'energía', kw: 'uso instantáneo', pen: MEASURED_COST_TITLE.toLowerCase() }
const GROUP_TXT: Record<BiGroupBy, string> = { month: 'por mes', day: 'por día', hour: 'por hora', hourOfDay: 'como día típico', equipment: 'por equipo' }

const firstSentence = (s: string) => (s.match(/^[^.]*\.(\s|$)/)?.[0] ?? s).trim()
const hh = (h?: number, def = 0) => `${String(h ?? def).padStart(2, '0')}:00`

function periodTxt(s: BiChartSpec) {
  if (!s.startDate || !s.endDate) return 'todo el periodo'
  const a = s.startDate.slice(0, 7), b = s.endDate.slice(0, 7)
  return a === b ? monthLongLabel(a).toLowerCase() : `${monthShortLabel(a)}–${monthShortLabel(b)}`
}

/** Describe en una línea qué cambió entre dos versiones del gráfico. */
function describeChange(prev: BiChartSpec | undefined, next: BiChartSpec, names: Record<string, string>): string {
  const eq = (ids: string[]) => ids.map((id) => shortName(names[id] ?? id)).join(', ')
  if (!prev) return `Muestro ${METRIC_TXT[next.metric]} ${GROUP_TXT[next.groupBy]} de ${eq(next.equipmentIds)}, en ${periodTxt(next)}.`
  const out: string[] = []
  if (prev.metric !== next.metric) out.push(next.metric === 'pen' ? `ahora muestro el ${METRIC_TXT.pen}` : `ahora muestro ${METRIC_TXT[next.metric]}`)
  if (prev.groupBy !== next.groupBy) out.push(GROUP_TXT[next.groupBy])
  if (prev.equipmentIds.join() !== next.equipmentIds.join()) out.push(`equipos: ${eq(next.equipmentIds)}`)
  if (periodTxt(prev) !== periodTxt(next)) out.push(`periodo: ${periodTxt(next)}`)
  if (prev.fromHour !== next.fromHour || prev.toHour !== next.toHour) {
    out.push(next.fromHour == null && next.toHour == null ? 'todo el día' : `de ${hh(next.fromHour)} a ${hh((next.toHour ?? 24) - 1)} (incluida)`)
  }
  if ((prev.days ?? 'all') !== (next.days ?? 'all')) out.push(next.days === 'weekend' ? 'solo fines de semana' : next.days === 'weekday' ? 'solo laborables' : 'todos los días')
  return out.length ? `Listo: ${out.join(' · ')}.` : 'El gráfico ya mostraba eso; no cambié nada.'
}

type Msg =
  | { id: string; role: 'user'; text: string }
  | { id: string; role: 'assistant'; text: string; headline: string; snapshot: BiChartResponse }
  | { id: string; role: 'event'; text: string }

function Pill({ on, onClick, children, disabled, title }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean; title?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={on} title={title}
      className={cx('min-h-10 rounded-[10px] px-3 text-[13px] font-medium transition-colors duration-150 disabled:opacity-35',
        on ? 'bg-volt-fill/18 text-ink ring-1 ring-inset ring-volt/35' : 'text-ink-2 hover:bg-ink/[0.06] hover:text-ink')}>
      {children}
    </button>
  )
}

export interface AnalyzerProps {
  value: BiChartResponse | null
  onValue: (r: BiChartResponse, revision: number) => boolean
  editingSaved: boolean
  onSave: () => void
  onNew: () => void
  equipment: Equipment[]
  context: NavContext
  revision: number
  loading: boolean
  loadError: string
  ia?: boolean
  /** Si se da, el chat arranca con el gráfico recibido como primera versión del historial. */
  startMessage?: string
}

export function Analyzer({
  value, onValue, editingSaved, onSave, onNew, equipment, context, revision, loading, loadError, ia, startMessage,
}: AnalyzerProps) {
  const [msgs, setMsgs] = useState<Msg[]>(() => startMessage && value
    ? [{ id: crypto.randomUUID(), role: 'assistant', text: startMessage, headline: firstSentence(value.chart.note), snapshot: value }]
    : [])
  const [history, setHistory] = useState<BiChartResponse[]>([])
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const [more, setMore] = useState(false)
  const [saved, setSaved] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const spec = value?.chart.spec
  const chart = value && measuredCostCopy(value.chart)
  const names = Object.fromEntries(equipment.map((e) => [e.id, e.name]))
  const uid = () => crypto.randomUUID()

  useEffect(() => { setSaved(false) }, [value])
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'instant' }) }, [msgs, busy])

  // Última versión siempre a mano (no la del render anterior) + un cambio a la vez:
  // así un clic rápido en «Ranking» no pisa el cambio de equipos que aún se estaba calculando.
  const latest = useRef<BiChartResponse | null>(value)
  const running = useRef<AbortController | null>(null)
  useEffect(() => { latest.current = value }, [value])
  useEffect(() => () => { running.current?.abort() }, [revision, context.month])

  const push = (m: Msg) => setMsgs((l) => [...l.slice(-60), m])
  const apply = async (run: (base: BiChartSpec | undefined, signal: AbortSignal) => Promise<BiChartResponse>, label: string, userText?: string) => {
    if (loading || running.current) return false
    const request = new AbortController()
    running.current = request
    if (userText) push({ id: uid(), role: 'user', text: userText })
    setBusy(label); setError(undefined)
    const prev = latest.current
    try {
      const r = await run(prev?.chart.spec, request.signal)
      if (request.signal.aborted || !onValue(r, revision)) return false
      const text = describeChange(prev?.chart.spec, r.chart.spec, names)
      if (prev) setHistory((h) => [...h.slice(-19), prev])
      latest.current = r
      if (userText) push({ id: uid(), role: 'assistant', text: r.explanation ? `${text} ${r.explanation}` : text, headline: firstSentence(r.chart.note), snapshot: r })
      else push({ id: uid(), role: 'event', text: `Ajustaste: ${text.replace(/^Listo: /, '')}` })
      return true
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudo actualizar el gráfico.')
      return false
    } finally { running.current = null; setBusy(null) }
  }
  const edit = (patch: Partial<BiChartSpec>) => {
    if (!latest.current) return
    void apply((base, signal) => {
      const dates = patch.groupBy === 'month' ? { startDate: undefined, endDate: undefined }
        : patch.groupBy && context.month ? monthRangeDates(context.month) : {}
      return biApi.spec({ ...base!, ...patch, ...dates }, signal)
    }, 'Actualizando el gráfico…')
  }
  const ask = async (text: string, e?: FormEvent) => {
    e?.preventDefault()
    const q = text.trim()
    if (!q || busy || loading) return
    setPrompt('')
    const ok = await apply((base, signal) => biApi.ask(q, base, signal, context.month), 'Preparando el gráfico…', q)
    if (!ok) setPrompt(q)   // no se pierde lo escrito si falló
  }
  const undo = () => {
    const prev = history.at(-1)
    if (!prev || running.current) return
    setHistory((h) => h.slice(0, -1)); latest.current = prev; onValue(prev, revision)
    push({ id: uid(), role: 'event', text: 'Deshiciste el último cambio.' })
  }
  const restore = (r: BiChartResponse) => {
    if (running.current) return
    if (latest.current) setHistory((h) => [...h, latest.current!])
    latest.current = r; onValue(r, revision)
    push({ id: uid(), role: 'event', text: 'Volviste a una versión anterior.' })
  }

  const hourKey = HOURS.find((h) => h.range && h.range[0] === spec?.fromHour && h.range[1] === spec?.toHour)?.value
    ?? (spec?.fromHour == null && spec?.toHour == null ? 'all' : 'custom')
  const presetKey = PRESETS.find((p) => p.ids.join() === spec?.equipmentIds.join())?.value ?? 'custom'
  const starters = ['Compara los enfriadores en julio', '¿Qué piso deja más luces de noche?', '¿Cuánto cuesta el aire acondicionado por mes?']
  const refine = ['Ahora en soles', 'Solo de madrugada', 'Muéstralo por día', 'Agrega la iluminación']

  const locked = loading || !!busy
  const equipmentHref = (id: string) => value ? chartBuildingHref(value.chart, context, id) : '/'
  return (
    <section className="glass bi-analyzer" aria-busy={locked}>
      {/* ───── Chat del asistente ───── */}
      <aside className="bi-analyzer-chat" aria-label="Chat con Vatio">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-ink"><BrandMark size={22} /> Vatio</div>
          {ia === false && <span className="text-[13px] text-ink-2">Modo básico</span>}
        </div>

        <div ref={list} className="bi-messages flex-1 space-y-3 overflow-y-auto bg-bg px-4 py-4" aria-live="polite">
          {msgs.length === 0 && (
            <div className="text-[13.5px] leading-relaxed text-ink-2">
              <p>Pide un gráfico sobre tu tienda.</p>
              <div className="mt-3 flex flex-col gap-2">
                {starters.map((t) => (
                  <button key={t} type="button" disabled={locked} onClick={() => ask(t)}
                    className="rounded-[12px] border border-line bg-panel-solid px-3.5 py-2.5 text-left text-[14px] text-ink-2 shadow-[var(--shadow-card)] transition-colors duration-150 hover:border-line-strong hover:text-ink disabled:opacity-40">{t}</button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m) => m.role === 'user' ? (
            <div key={m.id} className="ml-8 rounded-[14px] rounded-br-[4px] [background:var(--gradient-zeia)] px-3.5 py-2 text-[14px] font-medium text-[#0f171b]">{m.text}</div>
          ) : m.role === 'event' ? (
            <div key={m.id} className="text-center text-[13px] text-ink-3">{m.text}</div>
          ) : (
            <div key={m.id} className="mr-4 rounded-[14px] rounded-bl-[4px] border border-line bg-panel-solid px-3.5 py-2.5 text-[14px] leading-[1.56] shadow-[var(--shadow-card)]">
              <p className="font-medium text-ink">{m.headline}</p>
              <p className="mt-1 text-ink-2">{m.text}</p>
              {value !== m.snapshot && (
                <button type="button" onClick={() => restore(m.snapshot)} className="mt-1 text-[13px] font-medium text-volt-dim underline-offset-2 hover:text-ink hover:underline">Volver a esta versión</button>
              )}
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-[13.5px] text-ink-2"><LoaderCircle size={14} className="animate-spin text-volt" />{busy}</div>}
          {error && <div className="rounded-[12px] border border-hot/35 bg-hot/8 px-3 py-2 text-[13.5px] text-ink">{error}</div>}
        </div>

        <div className="border-t border-line bg-panel-solid p-3">
          {msgs.length > 0 && !busy && (
            <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
              {refine.map((t) => (
                <button key={t} type="button" onClick={() => ask(t)}
                  className="shrink-0 rounded-full border border-line bg-bg px-3 py-1 text-[13.5px] font-medium text-ink-2 transition-colors duration-150 hover:border-line-strong hover:bg-panel-solid hover:text-ink">{t}</button>
              ))}
            </div>
          )}
          <form onSubmit={(e) => ask(prompt, e)} className="flex items-end gap-2 rounded-[12px] border border-line-strong bg-panel-solid p-1.5 transition-[border-color,box-shadow] duration-150 focus-within:border-volt focus-within:ring-2 focus-within:ring-volt/20">
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={locked} maxLength={500} rows={2} data-bi-input
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(prompt) } }}
              aria-label="Pregúntale a Vatio"
              placeholder={msgs.length ? 'Pide un cambio…' : 'Pregúntale a Vatio…'}
              className="min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] text-ink outline-none placeholder:text-ink-3" />
            <button type="submit" disabled={locked || !prompt.trim()} aria-label="Enviar"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] [background:var(--gradient-zeia)] text-[#0f171b] shadow-[var(--shadow-cta)] hover:brightness-[0.96] disabled:opacity-30 disabled:shadow-none">
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowUp size={16} />}
            </button>
          </form>
        </div>
      </aside>

      {/* ───── Lienzo ───── */}
      <div className="bi-analyzer-canvas">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div className={cx('flex flex-wrap items-center gap-2', locked && 'pointer-events-none opacity-50')} aria-disabled={locked}>
            {spec && (<>
              <Segmented id="an-m" size="sm" ariaLabel="Qué medir" value={spec.metric} onChange={(metric) => edit({ metric })} options={METRICS} />
              <Segmented id="an-g" size="sm" ariaLabel="Cómo agrupar" value={spec.groupBy as BiGroupBy} onChange={(groupBy) => edit({ groupBy })} options={GROUPS} />
              <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more}
                className={cx('inline-flex h-10 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-medium transition-colors duration-150', more ? 'bg-ink/[0.08] text-ink' : 'text-ink-2 hover:bg-ink/[0.06] hover:text-ink')}>
                Más ajustes <ChevronDown size={13} className={cx('transition-transform duration-150', more && 'rotate-180')} />
              </button>
            </>)}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={undo} disabled={!history.length || locked} title="Deshacer el último cambio"
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-medium text-ink-2 hover:bg-ink/[0.06] hover:text-ink disabled:opacity-30">
              <RotateCcw size={14} /> Deshacer
            </button>
            <button type="button" onClick={() => { setHistory([]); setMsgs([]); onNew() }} disabled={locked} title="Empezar un gráfico nuevo"
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-medium text-ink-2 hover:bg-ink/[0.06] hover:text-ink disabled:opacity-30">
              <Plus size={14} /> Nuevo
            </button>
            <button type="button" onClick={() => { onSave(); setSaved(true) }} disabled={!value || locked || saved}
              className="inline-flex h-10 items-center gap-1.5 rounded-[12px] [background:var(--gradient-zeia)] px-3.5 text-[13px] font-semibold text-[#0f171b] shadow-[var(--shadow-cta)] hover:brightness-[0.96] disabled:opacity-45 disabled:shadow-none">
              {saved ? <><Check size={14} /> Guardado</> : editingSaved ? 'Actualizar gráfico' : 'Guardar gráfico'}
            </button>
          </div>
        </div>

        {/* Deja espacio para los ejes cuando se abren los ajustes. */}
        <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-5">
          {loading ? <p role="status" className="bi-status">Cargando el gráfico…</p> : chart ? (<>
            <h3 className="bi-analyzer-title">{chart.spec.title}</h3>
            <p className="mt-1 text-[13px] text-ink-3">{periodTxt(chart.spec)}</p>
            <div className={cx('mt-3', busy && 'opacity-50')}>
              <BiChart chart={chart} height={288} highlightLabel={highlightFor(context.month ?? null)} equipmentHref={equipmentHref} />
            </div>
            <div className="mt-4">
              <Disclosure label="Ver más detalle">
                <p className="mb-2">{chart.note}</p>
                <BiTable chart={chart} equipmentHref={equipmentHref} />
              </Disclosure>
            </div>
            <footer className="mt-3 flex border-t border-line pt-3">
              <BuildingLink chart={chart} context={context} />
            </footer>
          </>) : <p role="status" className="bi-status">{loadError || 'Pídele un gráfico a Vatio para empezar.'}</p>}
        </div>

        {more && spec && (
          <aside aria-label="Más ajustes"
            className={cx('flex shrink-0 flex-col gap-4 overflow-y-auto border-t border-line bg-bg p-4 xl:w-[232px] xl:border-l xl:border-t-0',
              locked && 'pointer-events-none opacity-50')}>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-ink">Más ajustes</span>
              <button type="button" onClick={() => setMore(false)} aria-label="Cerrar más ajustes" title="Cerrar"
                className="grid h-10 w-10 place-items-center rounded-[8px] text-ink-3 hover:bg-ink/5 hover:text-ink"><X size={14} /></button>
            </div>
            {[
              { label: 'Equipos', items: PRESETS.map((p) => ({ key: p.value, label: p.label, on: presetKey === p.value, set: () => edit({ equipmentIds: p.ids }) })) },
              { label: 'Horario', items: HOURS.map((h) => ({ key: h.value, label: h.label, on: hourKey === h.value, set: () => edit({ fromHour: h.range?.[0], toHour: h.range?.[1] }) })) },
            ].map((row) => (
              <div key={row.label}>
                <div className="mb-1.5 text-[13px] text-ink-2">{row.label}</div>
                <div className="flex flex-wrap gap-1">
                  {row.items.map((it) => <Pill key={it.key} on={it.on} onClick={it.set}>{it.label}</Pill>)}
                </div>
              </div>
            ))}
            {presetKey === 'custom' && (
              <p className="text-[13px] leading-snug text-ink-2">Equipos elegidos por Vatio: {spec.equipmentIds.map((id) => shortName(names[id] ?? id)).join(', ')}.</p>
            )}
          </aside>
        )}
        </div>
      </div>
    </section>
  )
}
