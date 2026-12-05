import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Building2, Mic, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import type { BiChartResponse, BiChartSpec } from '@shared/bi'
import { measuredCostCopy } from '@shared/chartCopy'
import type { Bill, Equipment, Summary } from '@shared/types'
import { monthFacts, monthLongLabel, monthRangeDates, type MonthFacts } from '@shared/months'
import { PILOT_SITE_ID, siteById } from '@shared/sites'
import { api } from '../data/api'
import { hrefToBuilding, hrefToPortfolio, readNavContext, writeMonthToUrl, type Lens, type NavContext } from '../nav'
import { fmtKw, fmtKwh, fmtNum, fmtPEN } from '../theme'
import { Disclosure, Segmented, cx, useViewport } from '../ui/hud/kit'
import { LensSelector } from '../ui/hud/TopBar'
import '../ui/hud.css'
import './bi.css'
import { biApi } from './api'
import { Analyzer } from './Analyzer'
import { BiChart, BiTable, shortName } from './BiChart'
import { BuildingLink, chartBuildingHref, highlightFor } from './buildingLink'
import { MonthStrip } from './MonthStrip'
import { MonthStory } from './MonthStory'

const PANORAMA: BiChartSpec[] = [
  { title: 'Consumo por mes', equipmentIds: ['tg-tr2', 'tg-tr1', 'tge'], metric: 'kwh', groupBy: 'month' },
  { title: 'Consumo en un día típico', equipmentIds: ['tg-tr2', 'tg-tr1', 'tge'], metric: 'kw', groupBy: 'hourOfDay' },
  { title: 'Qué equipo cuesta más', equipmentIds: ['chiller-1', 'chiller-2', 'light-1', 'light-2', 'light-3', 'light-4'], metric: 'pen', groupBy: 'equipment' },
  { title: 'Luces encendidas de madrugada', equipmentIds: ['light-1', 'light-2', 'light-3', 'light-4'], metric: 'kwh', groupBy: 'day', fromHour: 0, toHour: 7 },
]
const START: BiChartSpec = { title: 'Consumo por mes', equipmentIds: ['chiller-1', 'chiller-2'], metric: 'kwh', groupBy: 'month' }
const STORE_KEY = 'vatio-bi-tablero'
type Saved = BiChartResponse & { key: string }
type View = 'panorama' | 'ia' | 'tablero'
type ChartSlot = { result: BiChartResponse } | { error: string }
const monthName = (month: string) => monthLongLabel(month).toLowerCase()
const CHART_ERROR = 'No pudimos cargar el gráfico. Puedes volver a intentarlo.'
const specForMonth = (spec: BiChartSpec, month: string | null): BiChartSpec => ({
  ...spec,
  ...(month && spec.groupBy !== 'month' ? monthRangeDates(month) : { startDate: undefined, endDate: undefined }),
})

function loadSaved(): Saved[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((item) => item?.key && item.chart?.spec) : []
  } catch { return [] }
}

function readView(context: NavContext): View {
  if (location.hash === '#tablero') return 'tablero'
  if (location.hash === '#ia' || location.hash.startsWith('#editar=')) return 'ia'
  if (location.hash === '#panorama') return 'panorama'
  return context.equipmentIds?.length ? 'ia' : 'panorama'
}

function Kpi({ label, value, hint, className }: { label: string; value: string; hint?: string; className?: string }) {
  return (
    <div className={cx('glass bi-kpi', className)}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {hint && <dd className="bi-kpi-hint">{hint}</dd>}
    </div>
  )
}

function Kpis({ summary: s, fact, bill }: { summary: Summary; fact?: MonthFacts; bill?: Bill }) {
  const peakHour = bill && (bill.maxDemandHpKw >= bill.maxDemandHfpKw ? bill.maxDemandHpAt : bill.maxDemandHfpAt)?.slice(11, 16)
  return (
    <dl className="bi-kpis">
      <Kpi label={fact ? 'Recibo de luz' : 'Recibo mensual promedio'} value={fmtPEN(fact?.billPEN ?? s.money.avgMonthlyBillPEN)}
        hint="Sin IGV" className="bi-primary-kpi" />
      <Kpi label={fact ? 'Energía facturada' : 'Energía medida'}
        value={fmtKwh(fact ? fact.energyMWh * 1000 : s.energy.totalMeasuredKwh)}
        hint={fact ? undefined : `Cubre el ${fmtNum(s.energy.coverageVsBillPct)} % de lo facturado`} />
      {fact ? (
        <Kpi label="Precio de la energía" value={fact.energyPriceUSDperMWh > 0 ? `US$ ${fmtNum(fact.energyPriceUSDperMWh)}` : 'Sin dato'}
          hint={fact.energyPriceUSDperMWh > 0 ? 'Por MWh' : undefined} />
      ) : (
        <Kpi label="Ahorro posible al año" value={fmtPEN(s.savings.annualPEN.base)} className="bi-saving"
          hint={`Entre ${fmtPEN(s.savings.annualPEN.low, true)} y ${fmtPEN(s.savings.annualPEN.high, true)}`} />
      )}
      <Kpi label="Mayor uso de luz" value={fmtKw(fact?.maxDemandKw ?? Math.max(s.demand.maxHpKw, s.demand.maxHfpKw))}
        hint={fact ? (peakHour ? `A las ${peakHour}` : 'Hora sin registrar') : `${fmtNum(s.demand.contractUsagePct)} % de lo contratado`} />
      <Kpi label="Con la tienda cerrada" value={`${fmtNum(s.energy.closedHoursPct, 1)} %`} hint="De la energía medida en todo el periodo" />
    </dl>
  )
}

function ChartCard({ result, context, onEdit, onRemove, compact, title }: {
  result: BiChartResponse; context: NavContext; onEdit: () => void; onRemove?: () => void; compact?: boolean; title?: string
}) {
  // Corrige también el rótulo de los gráficos guardados en «Mi tablero» antes de que existiera el aviso de costo estimado.
  const chart = measuredCostCopy(result.chart)
  // Los gráficos de hallazgos (fixed) no salen de las mediciones: sin enlaces a equipos ni edición.
  const equipmentHref = chart.fixed ? undefined : (id: string) => chartBuildingHref(chart, context, id)
  return (
    <section className="glass bi-chart-card">
      <h3>{title ?? chart.spec.title}</h3>
      <div className="bi-chart-area">
        <BiChart chart={chart} highlightLabel={highlightFor(context.month ?? null)} equipmentHref={equipmentHref} height={compact ? 190 : 216} />
      </div>
      <Disclosure label="Ver cifras y detalle">
        <p className="mb-2">{chart.note}</p>
        <BiTable chart={chart} equipmentHref={equipmentHref} />
      </Disclosure>
      <footer>
        {!chart.fixed && <BuildingLink chart={chart} context={context} />}
        <div className="flex flex-wrap gap-1">
          <button type="button" onClick={onEdit} className="bi-quiet-button">
            {onRemove ? <SlidersHorizontal size={14} /> : <Sparkles size={14} />}
            {onRemove ? 'Editar' : 'Abrir en el analizador'}
          </button>
          {onRemove && <button type="button" onClick={onRemove} className="bi-quiet-button"><X size={14} /> Quitar</button>}
        </div>
      </footer>
    </section>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-4 text-[20px] font-semibold tracking-tight text-ink">{children}</h2>
}

export default function BiApp() {
  const [entry] = useState(readNavContext)
  const site = siteById(entry.siteId) ?? siteById(PILOT_SITE_ID)!
  const { w } = useViewport()
  const compact = w <= 540
  const compactActions = compact || (w > 800 && w < 1080)
  const [month, setMonth] = useState<string | null>(entry.month ?? null)
  const [details, setDetails] = useState<{ summary: Summary; bills: Bill[]; facts: MonthFacts[] }>()
  const [detailsError, setDetailsError] = useState(false)
  const [equipment, setEquipment] = useState<Equipment[] | null>(null)
  const [equipmentError, setEquipmentError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [ia, setIa] = useState<boolean>()
  const [monthly, setMonthly] = useState<ChartSlot>()
  const [periodCharts, setPeriodCharts] = useState<{ month: string | null; slots: ChartSlot[] }>()
  const [animateMonth, setAnimateMonth] = useState(false)
  const [current, setCurrent] = useState<BiChartResponse | null>(null)
  const [currentBusy, setCurrentBusy] = useState(false)
  const [currentError, setCurrentError] = useState('')
  const currentRequest = useRef<AbortController | null>(null)
  const requestedSpec = useRef<BiChartSpec | undefined>(undefined)
  const [revision, setRevision] = useState(0)
  const activeRevision = useRef(0)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [saved, setSaved] = useState<Saved[]>(loadSaved)
  const [undo, setUndo] = useState<{ item: Saved; index: number } | null>(null)
  const [view, setViewState] = useState(() => readView(entry))
  const scroller = useRef<HTMLDivElement>(null)
  const analyzerHeading = useRef<HTMLHeadingElement>(null)
  const initialized = useRef(false)
  const restoreMonth = useRef<(month: string | null) => void>(setMonth)
  const focusAnalyzer = () => requestAnimationFrame(() => {
    const input = scroller.current?.querySelector<HTMLTextAreaElement>('[data-bi-input]:enabled')
    if (input) input.focus()
    else analyzerHeading.current?.focus()
  })

  const setView = (next: View) => {
    const hash = next === 'panorama' && !entry.equipmentIds?.length ? '' : `#${next}`
    if (next !== view) history.pushState(null, '', location.pathname + location.search + hash)
    setViewState(next)
    scroller.current?.scrollTo(0, 0)
  }

  const loadAnalyzer = (spec: BiChartSpec) => {
    currentRequest.current?.abort()
    const request = new AbortController()
    currentRequest.current = request
    requestedSpec.current = spec
    setRevision(++activeRevision.current)
    setCurrentBusy(true)
    setCurrentError('')
    void biApi.spec(spec, request.signal).then((result) => {
      if (!request.signal.aborted) setCurrent(result)
    }).catch(() => {
      if (!request.signal.aborted) { setCurrent(null); setCurrentError(CHART_ERROR) }
    }).finally(() => {
      if (!request.signal.aborted) setCurrentBusy(false)
    })
  }

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setDetailsError(false)
    setEquipmentError(false)
    setMonthly((previous) => previous && 'result' in previous ? previous : undefined)
    void Promise.all([api.summary(), api.bills()]).then(([summary, bills]) => {
      if (active) setDetails({ summary, bills, facts: monthFacts(bills, summary.money.fxPENperUSD) })
    }).catch(() => { if (active) setDetailsError(true) })
    void api.catalog().then((catalog) => {
      if (active) setEquipment(catalog.equipment.filter((item) => item.measured && item.kind !== 'transfer'))
    }).catch(() => { if (active) setEquipmentError(true) })
    void biApi.health().then((health) => { if (active) setIa(health.ia) })
    void biApi.spec(PANORAMA[0], controller.signal).then((result) => { if (active) setMonthly({ result }) })
      .catch(() => { if (active) setMonthly({ error: CHART_ERROR }) })
    return () => { active = false; controller.abort() }
  }, [loadAttempt])

  useEffect(() => {
    document.title = 'Vatio · Tablero de energía'
    const onPop = () => {
      const context = readNavContext()
      const next = context.month ?? null
      setViewState(readView(context))
      restoreMonth.current(next)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing
        || (event.target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName) || event.target.isContentEditable))) return
      event.preventDefault()
      if (location.hash !== '#ia') history.pushState(null, '', '#ia')
      setViewState('ia')
      scroller.current?.scrollTo(0, 0)
      focusAnalyzer()
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('keydown', onKey)
    return () => {
      currentRequest.current?.abort()
      initialized.current = false
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  useEffect(() => {
    if (!details || !month || details.facts.some((fact) => fact.month === month)) return
    setAnimateMonth(false)
    setMonth(null)
    writeMonthToUrl(null)
  }, [details, month])

  useEffect(() => {
    const controller = new AbortController()
    const specs = PANORAMA.slice(1).map((spec) => {
      const scoped = specForMonth(spec, month)
      return spec.groupBy === 'hourOfDay' ? { ...scoped, days: entry.dayType ?? undefined } : scoped
    })
    setPeriodCharts(undefined)
    void Promise.all(specs.map(async (spec): Promise<ChartSlot> => {
      try { return { result: await biApi.spec(spec, controller.signal) } }
      catch { return { error: CHART_ERROR } }
    })).then((slots) => {
      if (!controller.signal.aborted) setPeriodCharts({ month, slots })
    })
    return () => controller.abort()
  }, [month, entry.dayType, loadAttempt])

  useEffect(() => {
    if (initialized.current || !equipment || view !== 'ia') return
    initialized.current = true
    const editKey = location.hash.startsWith('#editar=') ? decodeURIComponent(location.hash.slice(8)) : null
    const toEdit = editKey ? saved.find((item) => item.key === editKey) : undefined
    if (editKey) history.replaceState(null, '', location.pathname + location.search + '#ia')
    if (toEdit) { openInAnalyzer(toEdit, toEdit.key); return }
    if (!entry.equipmentIds?.length) { loadAnalyzer(START); return }
    const ids = [...new Set(entry.equipmentIds)].filter((id) => equipment.some((item) => item.id === id)).slice(0, 6)
    if (!ids.length) { setCurrentError('Los equipos seleccionados no tienen lecturas disponibles.'); return }
    const names = ids.map((id) => shortName(equipment.find((item) => item.id === id)!.name))
    const title = `Consumo por mes de ${names.join(' y ')}`
    loadAnalyzer({ ...START, title: title.length <= 90 ? title : 'Consumo por mes de los equipos seleccionados', equipmentIds: ids })
  }, [entry, equipment, view])

  useEffect(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(saved)) } catch { /* Sin almacenamiento. */ } }, [saved])
  useEffect(() => { if (!undo) return; const timer = setTimeout(() => setUndo(null), 6000); return () => clearTimeout(timer) }, [undo])

  const context: NavContext = { ...entry, siteId: site.id, month }
  const changeMonth = (next: string | null, animate: boolean, writeUrl = true) => {
    if (next === month) return
    setAnimateMonth(animate)
    setMonth(next)
    if (writeUrl) writeMonthToUrl(next)
    if (requestedSpec.current) {
      const previous = current?.chart.spec
      const spec = currentBusy || !previous ? requestedSpec.current : previous
      loadAnalyzer(specForMonth(spec, next))
    }
  }
  useEffect(() => { restoreMonth.current = (next) => changeMonth(next, false, false) })

  const acceptAnalyzer = (result: BiChartResponse) => {
    requestedSpec.current = result.chart.spec
    setCurrent(result)
    const { startDate, endDate } = result.chart.spec
    const start = startDate?.slice(0, 7)
    if (start && start === endDate?.slice(0, 7) && start !== month && details?.facts.some((fact) => fact.month === start)) {
      setAnimateMonth(false)
      setMonth(start)
      writeMonthToUrl(start)
    }
  }
  const updateAnalyzer = (result: BiChartResponse, version: number) => {
    if (version !== activeRevision.current) return false
    acceptAnalyzer(result)
    return true
  }
  const openInAnalyzer = (result: BiChartResponse, key: string | null) => {
    initialized.current = true
    currentRequest.current?.abort()
    setRevision(++activeRevision.current)
    setCurrentBusy(false)
    setCurrentError('')
    setEditingKey(key)
    acceptAnalyzer(result)
    setView('ia')
  }
  const saveCurrent = () => {
    if (!current || currentBusy) return
    const key = editingKey ?? crypto.randomUUID()
    setSaved((items) => editingKey ? items.map((item) => item.key === key ? { ...current, key } : item) : [...items, { ...current, key }])
    setEditingKey(key)
  }
  const remove = (key: string) => {
    const index = saved.findIndex((item) => item.key === key)
    if (index >= 0) setUndo({ item: saved[index], index })
    if (editingKey === key) setEditingKey(null)
    setSaved((items) => items.filter((item) => item.key !== key))
  }
  const equipmentId = view === 'ia' ? current?.chart.spec.equipmentIds[0] ?? entry.equipmentId : entry.equipmentId
  const visibleContext = { ...context, equipmentId }
  const navigate = (lens: Lens) => {
    if (lens !== 'bi') location.assign(hrefToBuilding(visibleContext, { view: lens }))
  }
  const voiceHref = hrefToBuilding(visibleContext, { assistant: 'voice' })
  const retryLoading = () => setLoadAttempt((attempt) => attempt + 1)
  const failedSpec = currentError ? requestedSpec.current : undefined

  const fact = details?.facts.find((item) => item.month === month)
  const bill = details?.bills.find((item) => item.month === month)
  const slots = [monthly, ...PANORAMA.slice(1).map((_, index) => periodCharts?.month === month ? periodCharts.slots[index] : undefined)]
  return (
    <div ref={scroller} className="hud-root bi-root h-full w-full overflow-y-auto bg-bg">
      <header className="bi-header" onKeyDown={(event) => {
        if (event.key.toLowerCase() !== 'v' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return
        event.preventDefault()
        location.assign(voiceHref)
      }}>
        <div className="bi-shell bi-header-row">
          <div className="bi-brand">
            <a href={hrefToPortfolio(visibleContext)} className="bi-quiet-button min-w-11 shrink-0" style={{ minHeight: 44 }}
              aria-label="Volver a todas mis tiendas" title="Mis tiendas">
              <ArrowLeft size={16} aria-hidden="true" /> <span className={cx(compact && 'sr-only')}>Mis tiendas</span>
            </a>
            <span className="bi-site"><Building2 size={14} aria-hidden="true" />{site.name}</span>
          </div>
          <LensSelector id="bi-lens" view="bi" onChange={navigate} />
          <div className="flex items-center justify-end gap-2">
            <a href={voiceHref} className="bi-ask min-w-11" style={{ minHeight: 44 }} aria-keyshortcuts="V" title="Hablar en el edificio 3D (V desde la barra superior)">
              <Mic size={15} aria-hidden="true" /> <span className={cx(compactActions && 'sr-only')}>Hablar</span>
              {w >= 1200 && <kbd className="kbd" aria-hidden="true">V</kbd>}
            </a>
            <a href={hrefToBuilding(visibleContext, { assistant: 'chat' })} className="bi-ask min-w-11" style={{ minHeight: 44 }} title="Abrir el chat de Vatio en el edificio 3D">
              <Sparkles size={15} aria-hidden="true" /> <span className={cx(compactActions && 'sr-only')}>Pregúntale a Vatio</span>
            </a>
          </div>
        </div>
      </header>

      <main className="bi-shell bi-main">
        <div className="bi-heading">
          <h1>Tablero de energía</h1>
          <Segmented<View> id="bi-view" role="tablist" ariaLabel="Vistas del tablero" value={view} onChange={setView}
            options={[
              { value: 'panorama', label: 'Panorama' },
              { value: 'ia', label: 'Analizador', title: 'Crear o ajustar gráficos (/)' },
              { value: 'tablero', label: 'Mi tablero' },
            ]} />
        </div>
        {compact && <p className="text-[13px] text-ink-2">{site.name}</p>}
        {!site.connected && <p className="bi-status">Tienda de demostración. El tablero usa datos de Centro Cívico.</p>}
        <MonthStrip facts={details?.facts ?? []} month={month} ready={!!details} onChange={changeMonth} />
        <p role="status" className="text-[13px] text-ink-2">{month ? `Mostrando ${monthName(month)}` : 'Todo el periodo'}</p>
        {detailsError ? (
          <div className="bi-status">
            <p role="status">No pudimos cargar el resumen y los recibos de la tienda.</p>
            <button type="button" className="bi-text-button" onClick={retryLoading}>Reintentar</button>
          </div>
        ) : !details && <p role="status" className="bi-status">Cargando el resumen y los recibos…</p>}
        {view !== 'panorama' && details?.facts.length === 0 && <p role="status" className="bi-status">Todavía no hay recibos para esta tienda.</p>}

        {view === 'panorama' && (
          <section aria-label="Panorama de la tienda" className="bi-panorama">
            {details && (
              <div className="bi-panorama-top">
                <MonthStory
                  facts={details.facts}
                  bills={details.bills}
                  fx={details.summary.money.fxPENperUSD}
                  month={month}
                  ready
                  onChange={changeMonth}
                />
                <div key={month ?? 'all'} className={cx('min-w-0', animateMonth && 'bi-period-enter')}>
                  <Kpis summary={details.summary} fact={fact} bill={bill} />
                </div>
              </div>
            )}
            <div className="bi-chart-grid" aria-label="Gráficos del panorama">
              {slots.map((slot, index) => {
                const base = PANORAMA[index].title
                const title = index !== 0 && month ? `${base} · ${monthName(month)}` : base
                return slot && 'result' in slot
                  ? <div key={`${index}-${index === 0 ? 'all' : month}`} className={cx('min-w-0', animateMonth && index !== 0 && 'bi-period-enter')}>
                    <ChartCard result={slot.result} title={title} context={context} onEdit={() => { openInAnalyzer(slot.result, null); focusAnalyzer() }} />
                  </div>
                  : <div key={index} className="glass bi-chart-card">
                    <h3>{title}</h3>
                    <p role="status" className="bi-status">{slot?.error ?? 'Cargando el gráfico…'}</p>
                    {slot && <button type="button" className="bi-text-button" onClick={retryLoading}>Reintentar cargar {base.toLowerCase()}</button>}
                  </div>
              })}
            </div>
          </section>
        )}

        <div hidden={view !== 'ia'} className="bi-workspace">
          <h2 ref={analyzerHeading} tabIndex={-1} className="mb-4 text-[20px] font-semibold tracking-tight text-ink">Analizador</h2>
          {equipmentError && (
            <div className="bi-status">
              <p role="status">No pudimos cargar la lista de equipos.</p>
              <button type="button" className="bi-text-button" onClick={retryLoading}>Reintentar</button>
            </div>
          )}
          <Analyzer value={current} onValue={updateAnalyzer} editingSaved={!!editingKey} revision={revision}
            loading={currentBusy} loadError={currentError} context={context}
            onSave={saveCurrent} onNew={() => { setEditingKey(null); loadAnalyzer(START) }}
            equipment={equipment ?? []} ia={ia} />
          {failedSpec && <button type="button" className="bi-text-button" onClick={() => loadAnalyzer(failedSpec)}>Reintentar cargar el gráfico</button>}
        </div>

        {view === 'tablero' && (
          <section aria-label="Mi tablero" className="bi-workspace">
            <SectionTitle>Mi tablero</SectionTitle>
            {saved.length === 0 ? (
              <div className="glass p-6 text-[14px] text-ink-2">
                Aún no hay gráficos guardados. <button type="button" className="bi-text-button" onClick={() => { setView('ia'); focusAnalyzer() }}>Crear un gráfico</button>
              </div>
            ) : (
              <div className="bi-chart-grid bi-saved-grid">
                {saved.map((item) => <ChartCard key={item.key} result={item} context={context} compact
                  onEdit={() => { openInAnalyzer(item, item.key); focusAnalyzer() }} onRemove={() => remove(item.key)} />)}
              </div>
            )}
          </section>
        )}
      </main>

      {undo && (
        <div role="status" className="glass bi-undo">
          Gráfico quitado de tu tablero
          <button type="button" className="bi-text-button" onClick={() => {
            setSaved((items) => {
              const restored = [...items]
              restored.splice(undo.index, 0, undo.item)
              return restored
            })
            setUndo(null)
          }}>Deshacer</button>
        </div>
      )}
    </div>
  )
}
