/** Ruta /bi: tablero de BI.
 *  Orden: 1) KPIs + panorama por defecto · 2) Analizador (un gráfico editable, con IA) · 3) Mi tablero (solo lo guardado).
 *  Independiente del edificio 3D y del chat: solo reutiliza estilos, formatos y la API de datos. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import type { BiChartResponse, BiChartSpec } from '@shared/bi'
import type { Equipment, Summary } from '@shared/types'
import { api } from '../data/api'
import { fmtKw, fmtKwh, fmtNum, fmtPEN } from '../theme'
import { AnimatedNumber, Segmented, cx } from '../ui/hud/kit'
import { BrandMark } from '../ui/hud/TopBar'
import '../ui/hud.css'
import { biApi } from './api'
import { Analyzer } from './Analyzer'
import { BiChart, BiTable } from './BiChart'

const PANORAMA: BiChartSpec[] = [
  { title: 'Consumo por mes', equipmentIds: ['tg-tr2', 'tg-tr1', 'tge'], metric: 'kwh', groupBy: 'month' },
  { title: 'Cómo se usa la energía en un día típico', equipmentIds: ['tg-tr2', 'tg-tr1', 'tge'], metric: 'kw', groupBy: 'hourOfDay' },
  { title: 'Qué equipo cuesta más · 6 meses', equipmentIds: ['chiller-1', 'chiller-2', 'light-1', 'light-2', 'light-3', 'light-4'], metric: 'pen', groupBy: 'equipment' },
  { title: 'Luces encendidas de madrugada (0–7 h)', equipmentIds: ['light-1', 'light-2', 'light-3', 'light-4'], metric: 'kwh', groupBy: 'day', fromHour: 0, toHour: 7 },
]
const START: BiChartSpec = { title: 'Consumo por mes', equipmentIds: ['chiller-1', 'chiller-2'], metric: 'kwh', groupBy: 'month' }

const STORE_KEY = 'vatio-bi-tablero'
type Saved = BiChartResponse & { key: string }
type View = 'panorama' | 'ia' | 'tablero'
const firstSentence = (s: string) => (s.match(/^[^.]*\.(\s|$)/)?.[0] ?? s).trim()
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`

function loadSaved(): Saved[] {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as Saved[] } catch { return [] }
}

function Kpi({ label, value, format, hint, accent }: { label: string; value: number; format: (n: number) => string; hint: string; accent?: string }) {
  return (
    <div className="glass flex flex-col justify-between px-4 py-3.5">
      <div className="text-[12.5px] text-ink-2">{label}</div>
      <div className="num mt-2 text-[26px] font-semibold leading-none tracking-tight" style={accent ? { color: accent } : undefined}>
        <AnimatedNumber value={value} format={format} />
      </div>
      <div className="mt-2 text-[12px] leading-snug text-ink-3">{hint}</div>
    </div>
  )
}

function SectionTitle({ title, hint, right }: { title: string; hint: string; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-[18px] font-semibold tracking-tight text-ink">{title}</h2>
        <p className="mt-0.5 text-[13.5px] text-ink-2">{hint}</p>
      </div>
      {right}
    </div>
  )
}

/** Tarjeta de solo lectura (panorama y mi tablero) con acción para abrirla en el analizador. */
function ChartCard({ r, onEdit, onRemove, compact }: { r: BiChartResponse; onEdit: () => void; onRemove?: () => void; compact?: boolean }) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const id = r.chart.spec.title + (onRemove ? '-s' : '-p')
  return (
    <section className="glass group flex flex-col p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 truncate text-[12.5px] text-ink-3">{r.chart.spec.title}</p>
          <h3 className="text-[15.5px] font-medium leading-snug text-ink">{firstSentence(r.chart.note)}</h3>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Segmented id={`v-${id}`} size="sm" ariaLabel="Vista" value={view} onChange={setView}
            options={[{ value: 'chart', label: 'Gráfico' }, { value: 'table', label: 'Tabla' }]} />
        </div>
      </header>
      <div className="mt-4 flex-1">
        {view === 'chart' ? <BiChart chart={r.chart} height={compact ? 210 : 236} /> : <BiTable chart={r.chart} />}
      </div>
      <footer className="mt-3 flex items-center justify-end gap-1 border-t border-line pt-3">
        <button type="button" onClick={onEdit}
          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[12.5px] text-ink-2 transition-colors hover:bg-white/[0.06] hover:text-ink">
          {onRemove ? <><SlidersHorizontal size={14} /> Editar</> : <><Sparkles size={14} /> Pregúntale a Vatio</>}
        </button>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label="Quitar del tablero"
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[12.5px] text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink">
            <X size={14} /> Quitar
          </button>
        )}
      </footer>
    </section>
  )
}

export default function BiApp() {
  const [summary, setSummary] = useState<Summary>()
  const [equipment, setEquipment] = useState<Equipment[]>([])
  const [panorama, setPanorama] = useState<(BiChartResponse | null)[]>(PANORAMA.map(() => null))
  const [current, setCurrent] = useState<BiChartResponse | null>(null)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [saved, setSaved] = useState<Saved[]>(loadSaved)
  const [undo, setUndo] = useState<{ item: Saved; index: number } | null>(null)
  const [ia, setIa] = useState<boolean>()
  const analyzer = useRef<HTMLElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  // Vista activa, sincronizada con la URL (#ia, #tablero) para que «atrás» del navegador funcione.
  const fromHash = (): View => (location.hash === '#ia' ? 'ia' : location.hash === '#tablero' ? 'tablero' : 'panorama')
  const [view, setViewState] = useState<View>(fromHash)
  const setView = (v: View) => {
    if (v !== view) history.pushState(null, '', v === 'panorama' ? location.pathname : `#${v}`)
    setViewState(v)
    scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }
  useEffect(() => {
    const on = () => setViewState(fromHash())
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])

  useEffect(() => {
    document.title = 'Vatio · Tablero de energía'
    api.summary().then(setSummary).catch(() => {})
    api.catalog().then((c) => setEquipment(c.equipment.filter((e) => e.measured && e.kind !== 'transfer'))).catch(() => {})
    biApi.health().then((h) => setIa(h.ia))
    biApi.spec(START).then(setCurrent).catch(() => {})
    PANORAMA.forEach((spec, i) => biApi.spec(spec).then((r) => setPanorama((p) => p.map((x, j) => (j === i ? r : x)))).catch(() => {}))
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? '')) {
        e.preventDefault()
        // Igual que en el edificio 3D: «/» abre Vatio desde cualquier vista y deja listo para escribir.
        if (location.hash !== '#ia') { history.pushState(null, '', '#ia'); setViewState('ia') }
        setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-bi-input]')?.focus(), 30)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(saved)) } catch { /* sin almacenamiento */ } }, [saved])
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 6000); return () => clearTimeout(t) }, [undo])

  const openInAnalyzer = (r: BiChartResponse, key: string | null) => {
    setCurrent(r); setEditingKey(key)
    setView('ia')
  }
  const saveCurrent = () => {
    if (!current) return
    if (editingKey && saved.some((s) => s.key === editingKey)) {
      setSaved((l) => l.map((s) => (s.key === editingKey ? { ...current, key: editingKey } : s)))
    } else {
      const key = crypto.randomUUID()
      setSaved((l) => [...l, { ...current, key }])
      setEditingKey(key)
    }
  }
  const remove = (key: string) => setSaved((l) => {
    const index = l.findIndex((x) => x.key === key)
    if (index >= 0) setUndo({ item: l[index], index })
    if (editingKey === key) setEditingKey(null)
    return l.filter((x) => x.key !== key)
  })
  const months = summary
    ? Array.from({ length: 6 }, (_, i) => {
      const d = new Date(Date.UTC(Number(summary.site.periodStart.slice(0, 4)), Number(summary.site.periodStart.slice(5, 7)) - 1 + i, 1))
      return d.toISOString().slice(0, 7)
    }).filter((m) => m <= summary.site.periodEnd.slice(0, 7))
    : []

  const s = summary
  return (
    <div ref={scroller} className="hud-root h-full w-full overflow-y-auto bg-bg">
      {/* Encabezado fijo con el selector de vistas */}
      <div className="sticky top-0 z-10 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-4">
            <a href="/" title="Volver al edificio 3D" aria-label="Volver al edificio 3D"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink">
              <ArrowLeft size={16} />
            </a>
            <BrandMark size={28} />
            <div className="min-w-0">
              <h1 className="truncate text-[16px] font-semibold tracking-tight text-ink">Tablero de energía</h1>
              <p className="truncate text-[12px] text-ink-3">
                {s ? `${s.site.name} · ${ddmm(s.site.periodStart)} – ${ddmm(s.site.periodEnd)}` : 'Cargando…'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Segmented id="bi-view" role="tablist" ariaLabel="Vistas del tablero" value={view === 'ia' ? ('' as View) : view} onChange={setView}
              options={[
                { value: 'panorama', label: 'Panorama' },
                { value: 'tablero', label: <>Mi tablero{saved.length > 0 && <span className="num rounded-full bg-white/[0.1] px-1.5 text-[10.5px]">{saved.length}</span>}</> },
              ]} />
            {/* Mismo botón y marca que «Pregúntale a Vatio» del edificio 3D */}
            <button type="button" onClick={() => setView(view === 'ia' ? 'panorama' : 'ia')} aria-pressed={view === 'ia'} title="Pregúntale a Vatio ( / )"
              className={cx(
                'group relative inline-flex h-9 items-center gap-2 overflow-hidden rounded-[14px] px-3.5 text-[13px] font-semibold tracking-[-0.01em] transition-all duration-200 active:scale-[0.97]',
                view === 'ia'
                  ? 'bg-volt/12 text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.4)_inset]'
                  : 'bg-volt text-[#0b1104] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_10px_28px_-10px_rgba(200,243,60,0.75)] hover:brightness-105',
              )}>
              {view !== 'ia' && (
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/45 to-transparent opacity-0 group-hover:opacity-100 group-hover:[animation:hud-sweep_0.9s_ease-out]" />
              )}
              <Sparkles size={15} strokeWidth={2.2} />
              <span className="hidden sm:inline">Pregúntale a Vatio</span>
              {view !== 'ia' && <span className="kbd hidden !bg-black/10 !text-[#0b1104]/70 !shadow-[0_0_0_1px_rgba(0,0,0,0.18)_inset] sm:inline-grid">/</span>}
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1240px] px-4 pb-24 pt-7 sm:px-8">
      {view === 'panorama' && (<>
        <div className="mb-5">
          <h2 className="text-[22px] font-semibold tracking-tight text-ink">Panorama de la tienda</h2>
          <p className="mt-1 text-[13.5px] text-ink-2">Lo más importante de los 6 meses, de un vistazo. Si quieres ver algo distinto, pregúntale a Vatio.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {s ? (<>
            <Kpi label="Recibo de luz al mes" value={s.money.avgMonthlyBillPEN} format={(n) => fmtPEN(n)} hint="promedio, todo incluido" />
            <Kpi label="Energía medida" value={s.energy.totalMeasuredKwh} format={(n) => fmtKwh(n)} hint={`en 6 meses · cubre el ${fmtNum(s.energy.coverageVsBillPct)} % del recibo`} />
            <Kpi label="Pico de potencia" value={Math.max(s.demand.maxHpKw, s.demand.maxHfpKw)} format={(n) => fmtKw(n)} hint={`usa el ${fmtNum(s.demand.contractUsagePct)} % de lo contratado`} />
            <Kpi label="Con la tienda cerrada" value={s.energy.closedHoursPct} format={(n) => `${fmtNum(n, 1)} %`} hint="de la energía se gasta fuera de horario" accent="var(--color-warn)" />
            <Kpi label="Ahorro posible" value={s.savings.annualPEN.base} format={(n) => fmtPEN(n)} hint={`al año · entre ${fmtPEN(s.savings.annualPEN.low, true)} y ${fmtPEN(s.savings.annualPEN.high, true)}`} accent="var(--color-save)" />
          </>) : Array.from({ length: 5 }, (_, i) => <div key={i} className="glass h-[112px] animate-pulse" />)}
        </div>

        <section className="mt-6 grid gap-4 lg:grid-cols-2" aria-label="Gráficos del panorama">
          {panorama.map((r, i) => r
            ? <ChartCard key={i} r={r} onEdit={() => openInAnalyzer(r, null)} />
            : <div key={i} className="glass h-[380px] animate-pulse" />)}
        </section>
      </>)}

      {/* Siempre montado (solo se oculta) para no perder la conversación ni el historial al cambiar de vista */}
      <div hidden={view !== 'ia'}>
        <SectionTitle title="Pregúntale a Vatio"
          hint="Escríbele a Vatio a la izquierda: el gráfico cambia a la derecha. Guarda solo lo que quieras conservar." />
        <Analyzer ref={analyzer} value={current} onValue={setCurrent} editingSaved={!!editingKey && saved.some((x) => x.key === editingKey)}
          onSave={saveCurrent} onNew={() => { setEditingKey(null); biApi.spec(START).then(setCurrent).catch(() => {}) }}
          equipment={equipment} months={months} ia={ia} />
        {saved.length > 0 && (
          <p className="mt-3 text-[12.5px] text-ink-3">
            Tienes {saved.length} {saved.length === 1 ? 'gráfico guardado' : 'gráficos guardados'} en{' '}
            <button type="button" className="text-ink-2 underline-offset-2 hover:underline" onClick={() => setView('tablero')}>Mi tablero</button>.
          </p>
        )}
      </div>

      {view === 'tablero' && (
        <section aria-label="Mi tablero">
          <SectionTitle title="Mi tablero" hint={saved.length ? 'Tus gráficos guardados. Edítalos con Vatio cuando quieras.' : 'Aún no guardas gráficos.'} />
          {saved.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-line px-6 py-12 text-center text-[13.5px] text-ink-3">
              Arma un gráfico en <button type="button" className="text-ink-2 underline-offset-2 hover:underline" onClick={() => setView('ia')}>Pregúntale a Vatio</button>{' '}
              y pulsa <span className="text-ink-2">Guardar en mi tablero</span>. Aparecerá aquí.
            </div>
          ) : (
            <motion.div layout className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <AnimatePresence initial={false}>
                {saved.map((it) => (
                  <motion.div key={it.key} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.22 }}
                    className={cx(editingKey === it.key && 'rounded-[18px] ring-1 ring-volt/40')}>
                    <ChartCard r={it} compact onEdit={() => openInAnalyzer(it, it.key)} onRemove={() => remove(it.key)} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </section>
      )}
      </div>

      {/* Deshacer */}
      <AnimatePresence>
        {undo && (
          <motion.div role="status" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }}
            className="glass fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-4 px-4 py-2.5 text-[13px] text-ink-2">
            Gráfico quitado de tu tablero
            <button type="button" className="font-medium text-volt hover:underline"
              onClick={() => { setSaved((l) => { const c = [...l]; c.splice(undo.index, 0, undo.item); return c }); setUndo(null) }}>
              Deshacer
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
