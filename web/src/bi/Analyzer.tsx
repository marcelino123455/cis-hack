/** Analizador: chat del asistente a la izquierda + lienzo con UN gráfico a la derecha.
 *  Cada pedido modifica el gráfico activo; el historial dice qué cambió y permite volver a cualquier versión.
 *  Los ajustes directos (métrica, agrupación, equipos, periodo, horario, días) quedan sobre el lienzo. */
import { forwardRef, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, Check, ChevronDown, LoaderCircle, Plus, RotateCcw, X } from 'lucide-react'
import type { BiChartResponse, BiChartSpec, BiGroupBy, BiMetric } from '@shared/bi'
import type { Equipment } from '@shared/types'
import { Segmented, cx } from '../ui/hud/kit'
import { BrandMark } from '../ui/hud/TopBar'
import { biApi } from './api'
import { BiChart, BiTable, shortName } from './BiChart'

const METRICS: { value: BiMetric; label: string }[] = [{ value: 'kwh', label: 'Energía' }, { value: 'kw', label: 'Potencia' }, { value: 'pen', label: 'Soles' }]
const GROUPS: { value: BiGroupBy; label: string }[] = [
  { value: 'month', label: 'Mes' }, { value: 'day', label: 'Día' }, { value: 'hourOfDay', label: 'Día típico' }, { value: 'equipment', label: 'Ranking' },
]
const HOURS: { value: string; label: string; range?: [number, number] }[] = [
  { value: 'all', label: 'Todo el día' }, { value: 'open', label: 'Tienda abierta', range: [10, 22] },
  { value: 'peak', label: 'Hora punta', range: [18, 23] }, { value: 'night', label: 'Madrugada', range: [0, 7] },
]
/** Grupos de equipos listos (lo que un gerente compara de verdad). Combinaciones raras → pedírselas a Vatio. */
const PRESETS: { value: string; label: string; ids: string[] }[] = [
  { value: 'store', label: 'Toda la tienda', ids: ['tg-tr2', 'tg-tr1', 'tge'] },
  { value: 'floors', label: 'Luces por piso', ids: ['light-1', 'light-2', 'light-3', 'light-4'] },
  { value: 'chillers', label: 'Chillers', ids: ['chiller-1', 'chiller-2'] },
  { value: 'hvac', label: 'Equipos de aire', ids: ['chiller-1', 'chiller-2', 'pump-primary', 'pump-secondary', 'ahu-1', 'ahu-2'] },
  { value: 'emergency', label: 'Emergencia', ids: ['tge', 'td-fe'] },
]
const MONTH_NAME = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic']
const METRIC_TXT: Record<BiMetric, string> = { kwh: 'energía (kWh)', kw: 'potencia (kW)', pen: 'soles' }
const GROUP_TXT: Record<BiGroupBy, string> = { month: 'por mes', day: 'por día', hour: 'por hora', hourOfDay: 'como día típico', equipment: 'como ranking' }

const lastDay = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10)
const firstSentence = (s: string) => (s.match(/^[^.]*\.(\s|$)/)?.[0] ?? s).trim()
const hh = (h?: number, def = 0) => `${String(h ?? def).padStart(2, '0')}:00`

function periodTxt(s: BiChartSpec) {
  if (!s.startDate || !s.endDate) return 'los 6 meses'
  const a = s.startDate.slice(0, 7), b = s.endDate.slice(0, 7)
  return a === b ? MONTH_NAME[Number(a.slice(5)) - 1] : `${MONTH_NAME[Number(a.slice(5)) - 1]}–${MONTH_NAME[Number(b.slice(5)) - 1]}`
}

/** Describe en una línea qué cambió entre dos versiones del gráfico. */
function describeChange(prev: BiChartSpec | undefined, next: BiChartSpec, names: Record<string, string>): string {
  const eq = (ids: string[]) => ids.map((id) => shortName(names[id] ?? id)).join(', ')
  if (!prev) return `Muestro ${METRIC_TXT[next.metric]} ${GROUP_TXT[next.groupBy]} de ${eq(next.equipmentIds)}, en ${periodTxt(next)}.`
  const out: string[] = []
  if (prev.metric !== next.metric) out.push(`ahora en ${METRIC_TXT[next.metric]}`)
  if (prev.groupBy !== next.groupBy) out.push(GROUP_TXT[next.groupBy])
  if (prev.equipmentIds.join() !== next.equipmentIds.join()) out.push(`equipos: ${eq(next.equipmentIds)}`)
  if (periodTxt(prev) !== periodTxt(next)) out.push(`periodo: ${periodTxt(next)}`)
  if (prev.fromHour !== next.fromHour || prev.toHour !== next.toHour) {
    out.push(next.fromHour == null && next.toHour == null ? 'todo el día' : `de ${hh(next.fromHour)} a ${hh(next.toHour, 24)}`)
  }
  if ((prev.days ?? 'all') !== (next.days ?? 'all')) out.push(next.days === 'weekend' ? 'solo fines de semana' : next.days === 'weekday' ? 'solo laborables' : 'todos los días')
  return out.length ? `Listo: ${out.join(' · ')}.` : 'El gráfico ya mostraba eso; no cambié nada.'
}

type Msg =
  | { id: string; role: 'user'; text: string }
  | { id: string; role: 'assistant'; text: string; headline: string; source: 'ia' | 'reglas'; snapshot: BiChartResponse }
  | { id: string; role: 'event'; text: string }

function Pill({ on, onClick, children, disabled, title }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean; title?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={on} title={title}
      className={cx('h-7 rounded-[8px] px-2.5 text-[12.5px] transition-colors disabled:opacity-35',
        on ? 'bg-white/[0.11] text-ink shadow-[0_0_0_1px_rgba(255,255,255,0.1)_inset]' : 'text-ink-3 hover:bg-white/[0.05] hover:text-ink-2')}>
      {children}
    </button>
  )
}

export interface AnalyzerProps {
  value: BiChartResponse | null
  onValue: (r: BiChartResponse) => void
  editingSaved: boolean
  onSave: () => void
  onNew: () => void
  equipment: Equipment[]
  months: string[]
  ia?: boolean
}

export const Analyzer = forwardRef<HTMLElement, AnalyzerProps>(function Analyzer(
  { value, onValue, editingSaved, onSave, onNew, equipment, months, ia }, ref,
) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [history, setHistory] = useState<BiChartResponse[]>([])
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const [more, setMore] = useState(false)
  const [saved, setSaved] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const spec = value?.chart.spec
  const names = Object.fromEntries(equipment.map((e) => [e.id, e.name]))
  const uid = () => crypto.randomUUID()

  useEffect(() => { setSaved(false) }, [value])
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }) }, [msgs, busy])

  // Última versión siempre a mano (no la del render anterior) + un cambio a la vez:
  // así un clic rápido en «Ranking» no pisa el cambio de equipos que aún se estaba calculando.
  const latest = useRef<BiChartResponse | null>(value)
  const running = useRef(false)
  useEffect(() => { if (!running.current) latest.current = value }, [value])

  const push = (m: Msg) => setMsgs((l) => [...l.slice(-60), m])
  const apply = async (run: (base?: BiChartSpec) => Promise<BiChartResponse>, label: string, userText?: string) => {
    if (running.current) return false
    running.current = true
    if (userText) push({ id: uid(), role: 'user', text: userText })
    setBusy(label); setError(undefined)
    const prev = latest.current
    try {
      const r = await run(prev?.chart.spec)
      const text = describeChange(prev?.chart.spec, r.chart.spec, names)
      if (prev) setHistory((h) => [...h.slice(-19), prev])
      latest.current = r
      onValue(r)
      if (userText) push({ id: uid(), role: 'assistant', text: r.explanation ? `${text} ${r.explanation}` : text, headline: firstSentence(r.chart.note), source: r.source, snapshot: r })
      else push({ id: uid(), role: 'event', text: `Ajustaste: ${text.replace(/^Listo: /, '')}` })
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo actualizar el gráfico.')
      return false
    } finally { running.current = false; setBusy(null) }
  }
  const edit = (patch: Partial<BiChartSpec>) => {
    if (latest.current) void apply((base) => biApi.spec({ ...base!, ...patch }), 'Actualizando el gráfico…')
  }
  const ask = async (text: string, e?: FormEvent) => {
    e?.preventDefault()
    const q = text.trim()
    if (!q || busy) return
    setPrompt('')
    const step = setTimeout(() => setBusy('Calculando con los datos por hora…'), 1400)
    const ok = await apply((base) => biApi.ask(q, base), 'Entendiendo tu pedido…', q)
    clearTimeout(step)
    if (!ok) setPrompt(q)   // no se pierde lo escrito si falló
  }
  const undo = () => {
    const prev = history.at(-1)
    if (!prev || running.current) return
    setHistory((h) => h.slice(0, -1)); latest.current = prev; onValue(prev)
    push({ id: uid(), role: 'event', text: 'Deshiciste el último cambio.' })
  }
  const restore = (r: BiChartResponse) => {
    if (running.current) return
    if (latest.current) setHistory((h) => [...h, latest.current!])
    latest.current = r; onValue(r)
    push({ id: uid(), role: 'event', text: 'Volviste a una versión anterior.' })
  }

  const hourKey = HOURS.find((h) => h.range && h.range[0] === spec?.fromHour && h.range[1] === spec?.toHour)?.value
    ?? (spec?.fromHour == null && spec?.toHour == null ? 'all' : 'custom')
  const monthKey = !spec?.startDate ? 'all'
    : spec.startDate.slice(0, 7) === spec.endDate?.slice(0, 7) ? spec.startDate.slice(0, 7) : 'custom'
  const presetKey = PRESETS.find((p) => p.ids.join() === spec?.equipmentIds.join())?.value ?? 'custom'
  const starters = ['Compara los chillers en hora punta de julio', '¿Qué piso deja más luces de noche?', '¿Cuánto cuesta el aire acondicionado por mes?']
  const refine = ['Ahora en soles', 'Solo en hora punta', 'Muéstralo por día', 'Agrega la iluminación']

  return (
    <section ref={ref} className="glass grid overflow-hidden lg:h-[calc(100vh-150px)] lg:min-h-[560px] lg:grid-cols-[360px_1fr]" aria-busy={!!busy}>
      {/* ───── Chat del asistente ───── */}
      <aside className="flex min-h-[420px] flex-col border-b border-line lg:min-h-0 lg:border-b-0 lg:border-r" aria-label="Chat con Vatio">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-ink"><BrandMark size={22} /> Vatio</div>
          {ia !== undefined && (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-ink-3" title={ia ? 'Interpreta tus pedidos con IA' : 'Sin IA: usa reglas básicas'}>
              <span className={cx('h-1.5 w-1.5 rounded-full', ia ? 'bg-save' : 'bg-ink-3')} />{ia ? 'En línea' : 'Modo básico'}
            </span>
          )}
        </div>

        <div ref={list} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
          {msgs.length === 0 && (
            <div className="text-[13px] leading-relaxed text-ink-2">
              <p>Hola, soy Vatio. Dime qué quieres ver y lo dibujo a la derecha. Después puedes pedirme cambios sobre el mismo gráfico.</p>
              <div className="mt-3 flex flex-col gap-1.5">
                {starters.map((t) => (
                  <button key={t} type="button" disabled={!!busy} onClick={() => ask(t)}
                    className="rounded-[10px] border border-line px-3 py-2 text-left text-[12.5px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink disabled:opacity-40">{t}</button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m) => m.role === 'user' ? (
            <div key={m.id} className="ml-8 rounded-[14px] rounded-br-[4px] bg-white/[0.08] px-3 py-2 text-[13px] text-ink">{m.text}</div>
          ) : m.role === 'event' ? (
            <div key={m.id} className="text-center text-[11.5px] text-ink-3">{m.text}</div>
          ) : (
            <div key={m.id} className="mr-4 text-[13px] leading-relaxed">
              <p className="text-ink">{m.headline}</p>
              <p className="mt-1 text-ink-2">{m.text}</p>
              <div className="mt-1.5 flex items-center gap-3 text-[11.5px] text-ink-3">
                <span>{m.source === 'ia' ? 'Vatio' : 'Vatio · reglas básicas'}</span>
                {value !== m.snapshot && (
                  <button type="button" onClick={() => restore(m.snapshot)} className="text-ink-2 underline-offset-2 hover:text-ink hover:underline">Volver a esta versión</button>
                )}
              </div>
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-[12.5px] text-ink-2"><LoaderCircle size={14} className="animate-spin" />{busy}</div>}
          {error && <div className="rounded-[10px] bg-hot/10 px-3 py-2 text-[12.5px] text-hot">{error}</div>}
        </div>

        <div className="border-t border-line p-3">
          {msgs.length > 0 && !busy && (
            <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
              {refine.map((t) => (
                <button key={t} type="button" onClick={() => ask(t)}
                  className="shrink-0 rounded-full border border-line px-2.5 py-1 text-[11.5px] text-ink-2 hover:border-line-strong hover:text-ink">{t}</button>
              ))}
            </div>
          )}
          <form onSubmit={(e) => ask(prompt, e)} className="flex items-end gap-2 rounded-[12px] border border-line bg-bg/40 p-1.5 focus-within:border-line-strong">
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={!!busy} maxLength={500} rows={2} data-bi-input
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(prompt) } }}
              aria-label="Pregúntale a Vatio"
              placeholder={msgs.length ? 'Pide un cambio: «solo el piso 2», «compáralo con agosto»…' : 'Pregúntale a Vatio… (pulsa /)'}
              className="min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-[13.5px] text-ink outline-none placeholder:text-ink-3" />
            <button type="submit" disabled={!!busy || !prompt.trim()} aria-label="Enviar"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-ink text-bg disabled:opacity-25">
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowUp size={16} />}
            </button>
          </form>
          <p className="mt-1.5 px-1 text-[11px] text-ink-3">Enter envía · Shift+Enter nueva línea · <kbd className="kbd">/</kbd> para escribir</p>
        </div>
      </aside>

      {/* ───── Lienzo ───── */}
      <div className="flex min-w-0 flex-col lg:min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div className={cx('flex flex-wrap items-center gap-2 transition-opacity', busy && 'pointer-events-none opacity-50')} aria-disabled={!!busy}>
            {spec && (<>
              <Segmented id="an-m" size="sm" ariaLabel="Qué medir" value={spec.metric} onChange={(metric) => edit({ metric })} options={METRICS} />
              <Segmented id="an-g" size="sm" ariaLabel="Cómo agrupar" value={spec.groupBy as BiGroupBy} onChange={(groupBy) => edit({ groupBy })} options={GROUPS} />
              <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more}
                className={cx('inline-flex h-7 items-center gap-1 rounded-[8px] px-2.5 text-[12.5px] transition-colors', more ? 'bg-white/[0.08] text-ink' : 'text-ink-2 hover:bg-white/[0.05]')}>
                Más ajustes <ChevronDown size={13} className={cx('transition-transform', more && 'rotate-180')} />
              </button>
            </>)}
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={undo} disabled={!history.length || !!busy} title="Deshacer el último cambio"
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[12.5px] text-ink-2 hover:bg-white/[0.06] disabled:opacity-30">
              <RotateCcw size={14} /> Deshacer
            </button>
            <button type="button" onClick={() => { setHistory([]); setMsgs([]); onNew() }} disabled={!!busy} title="Empezar un gráfico nuevo"
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[12.5px] text-ink-2 hover:bg-white/[0.06] disabled:opacity-30">
              <Plus size={14} /> Nuevo
            </button>
            <button type="button" onClick={() => { onSave(); setSaved(true) }} disabled={!value || !!busy || saved}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-ink px-3 text-[12.5px] font-medium text-bg disabled:opacity-40">
              {saved ? <><Check size={14} /> Guardado</> : editingSaved ? 'Actualizar en mi tablero' : 'Guardar en mi tablero'}
            </button>
          </div>
        </div>

        {/* Gráfico a la izquierda y, si se abre, «Más ajustes» en una columna a la derecha: nunca empuja el gráfico */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-5">
          {value ? (<>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="mb-1 text-[12.5px] text-ink-3">{value.chart.spec.title} · {periodTxt(value.chart.spec)}</p>
                <h3 className="text-[18px] font-medium leading-snug text-ink">{firstSentence(value.chart.note)}</h3>
              </div>
              <Segmented id="an-view" size="sm" ariaLabel="Vista" value={view} onChange={setView}
                options={[{ value: 'chart', label: 'Gráfico' }, { value: 'table', label: 'Tabla' }]} />
            </div>
            <div className={cx('mt-5 transition-opacity', busy && 'opacity-40')}>
              {view === 'chart' ? <BiChart chart={value.chart} height={320} /> : <BiTable chart={value.chart} />}
            </div>
            {value.chart.note.length > firstSentence(value.chart.note).length && (
              <p className="mt-3 text-[12.5px] text-ink-3">{value.chart.note.slice(firstSentence(value.chart.note).length).trim()}</p>
            )}
          </>) : <div className="grid h-full min-h-[320px] place-items-center text-[13.5px] text-ink-3">Cargando…</div>}
        </div>

        {more && spec && (
          <aside aria-label="Más ajustes"
            className={cx('flex shrink-0 flex-col gap-4 overflow-y-auto border-t border-line bg-white/[0.015] p-4 transition-opacity md:w-[232px] md:border-l md:border-t-0',
              busy && 'pointer-events-none opacity-50')}>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-ink">Más ajustes</span>
              <button type="button" onClick={() => setMore(false)} aria-label="Cerrar más ajustes" title="Cerrar"
                className="grid h-7 w-7 place-items-center rounded-[8px] text-ink-3 hover:bg-white/[0.06] hover:text-ink"><X size={14} /></button>
            </div>
            {[
              { label: 'Equipos', items: PRESETS.map((p) => ({ key: p.value, label: p.label, on: presetKey === p.value, set: () => edit({ equipmentIds: p.ids }) })) },
              { label: 'Periodo', items: [{ key: 'all', label: '6 meses', on: monthKey === 'all', set: () => edit({ startDate: undefined, endDate: undefined }) },
                ...months.map((m) => ({ key: m, label: MONTH_NAME[Number(m.slice(5)) - 1], on: monthKey === m, set: () => edit({ startDate: `${m}-01`, endDate: lastDay(m) }) }))] },
              { label: 'Horario', items: HOURS.map((h) => ({ key: h.value, label: h.label, on: hourKey === h.value, set: () => edit({ fromHour: h.range?.[0], toHour: h.range?.[1] }) })) },
            ].map((row) => (
              <div key={row.label}>
                <div className="mb-1.5 text-[12px] text-ink-3">{row.label}</div>
                <div className="flex flex-wrap gap-1">
                  {row.items.map((it) => <Pill key={it.key} on={it.on} onClick={it.set}>{it.label}</Pill>)}
                </div>
              </div>
            ))}
            {presetKey === 'custom' && (
              <p className="text-[11.5px] leading-snug text-ink-3">Equipos elegidos por Vatio: {spec.equipmentIds.map((id) => shortName(names[id] ?? id)).join(', ')}.</p>
            )}
          </aside>
        )}
        </div>
      </div>
    </section>
  )
})
