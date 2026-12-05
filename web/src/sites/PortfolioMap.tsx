import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { portfolio, SITES, siteById, siteLevel } from '@shared/sites'
import { useDataset } from '../data/useDataset'
import { takePortfolioEquipment } from '../nav'
import { useUI } from '../store'
import { selectEquipment } from '../ui/hud/EquipmentPanel'
import { CHAT_W, EDGE, LEFT_W, PANEL_TOP } from '../ui/hud/model'
import { createViewport, fitSites, FIT_PADDING, flyToSite, labelArea, LIMA_ID, pointInMap, siteBounds, type PortfolioViewport } from './leaflet'
import { MapMarkers, type MapGeometry } from './MapMarkers'
import { inLima, LIMA_POINT, LIMA_ZOOM, rankedSites, SITE_ZOOM, type MapFocus, type PilotSource, type Rect } from './model'
import { PortfolioPanels, SiteDetail, type RankingProps } from './PortfolioPanels'
import './sites.css'

const LIMA_SITES = SITES.filter(inLima)
const MAP_LAYOUT = {
  '--portfolio-edge': `${EDGE}px`,
  '--portfolio-top': `${PANEL_TOP}px`,
  '--portfolio-left': `${LEFT_W}px`,
  '--portfolio-chat': `${CHAT_W + EDGE * 2}px`,
} as CSSProperties

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function readGeometry(map: L.Map, root: HTMLElement | null): MapGeometry {
  const points = new Map<string, L.Point>()
  for (const site of [...SITES, { ...LIMA_POINT, id: LIMA_ID }]) {
    const point = map.latLngToContainerPoint([site.lat, site.lng])
    if (pointInMap(point, map)) points.set(site.id, point)
  }
  const controls = root?.querySelectorAll('.portfolio-all, .portfolio-map-zoom, .portfolio-map-offline, .portfolio-detail, .portfolio-map-progress')
  const obstacles = Array.from(controls ?? []).flatMap((element) => measureObstacle(element, map))
  return { zoom: map.getZoom(), area: labelArea(map), points, obstacles }
}

function measureObstacle(element: Element | null, map: L.Map): Rect[] {
  if (!element || element.getClientRects().length === 0) return []
  const view = map.getContainer().getBoundingClientRect()
  const rect = element.getBoundingClientRect()
  if (rect.bottom <= view.top || rect.top >= view.bottom || rect.left >= view.right || rect.right <= view.left) return []
  return [{ x: rect.left - view.left, y: rect.top - view.top, width: rect.width, height: rect.height }]
}

export default function PortfolioMap() {
  const visible = useUI((s) => s.screen === 'map')
  const siteId = useUI((s) => s.siteId)
  const mapFocus = useUI((s) => s.mapFocus)
  const mapHighlightIds = useUI((s) => s.mapHighlightIds)
  const chatOpen = useUI((s) => s.chatOpen)
  const summary = useDataset((s) => s.summary)
  const findings = useDataset((s) => s.findings)
  const dataset = useDataset((s) => s.dataset)
  const status = useDataset((s) => s.status)
  const load = useDataset((s) => s.load)
  // La tienda piloto se conecta a los datos que sirve el servidor, sean los reales o la muestra: así el mapa, el 3D y el chat dicen lo mismo.
  const pilotReady: PilotSource = summary && findings && (dataset === 'processed' || dataset === 'sample') ? dataset : null
  const figures = useMemo(() => portfolio(pilotReady ? { summary, findings } : undefined), [pilotReady, summary, findings])
  const siteList = useMemo(() => rankedSites(figures), [figures])
  const highlighted = useMemo(() => new Set(mapHighlightIds), [mapHighlightIds])

  const [hasOpened, setHasOpened] = useState(visible)
  const [hasSelection, setHasSelection] = useState(!visible)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [sheetExpanded, setSheetExpanded] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [immediate, setImmediate] = useState(false)
  const [overview, setOverview] = useState(true)
  const [offline, setOffline] = useState(false)
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState<PortfolioViewport | null>(null)
  const [geometry, setGeometry] = useState<MapGeometry | null>(null)

  const dialogRef = useRef<HTMLElement>(null)
  const rootRef = useRef<HTMLElement>(null)
  const resetRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const restoreFocusRef = useRef<{ trigger: HTMLButtonElement | null; siteId: string } | null>(null)
  const keyboardRequest = useRef<MapFocus | null>(null)
  const overviewFrame = useRef(true)
  const debugStarted = useRef(false)
  const wasVisible = useRef(visible)

  const shownDetailId = mapFocus && !mapFocus.enter ? mapFocus.siteId : detailId
  const detail = visible && (!mapFocus?.enter || mapFocus.siteId === shownDetailId)
    ? figures.sites.find((site) => site.id === shownDetailId)
    : undefined

  if (visible && !hasOpened) setHasOpened(true)

  const setOverviewFrame = useCallback((value: boolean) => {
    overviewFrame.current = value
    setOverview(value)
  }, [])

  useLayoutEffect(() => {
    if (!element) return
    const { map, anchors, release } = createViewport(element, setOffline)
    fitSites(map, SITES)
    const measure = () => {
      if (useUI.getState().screen === 'map') setGeometry(readGeometry(map, rootRef.current))
    }
    const interrupt = () => {
      setOverviewFrame(false)
      if (useUI.getState().mapFocus) useUI.getState().clearMapFocus()
    }
    const onZoom = () => {
      if (overviewFrame.current && map.getZoom() !== map.getBoundsZoom(siteBounds(SITES), false, L.point(FIT_PADDING).multiplyBy(2))) {
        setOverviewFrame(false)
      }
    }
    map.on('moveend', measure).on('dragstart dblclick', interrupt).on('zoomend', onZoom)
    element.addEventListener('wheel', interrupt, { passive: true })
    const observer = new ResizeObserver(() => {
      if (useUI.getState().screen !== 'map') return
      map.invalidateSize({ animate: false, debounceMoveend: true })
      if (overviewFrame.current) fitSites(map, SITES)
      measure()
    })
    observer.observe(element)
    measure()
    setViewport({ map, anchors, measure })
    return () => {
      observer.disconnect()
      element.removeEventListener('wheel', interrupt)
      map.off('moveend', measure).off('dragstart dblclick', interrupt).off('zoomend', onZoom)
      release()
    }
  }, [element, setOverviewFrame])

  useLayoutEffect(() => {
    if (visible && viewport) {
      viewport.map.invalidateSize({ animate: false })
      viewport.measure()
    }
  }, [visible, viewport, detail?.id, sheetExpanded, chatOpen, offline, overview, mapFocus?.enter])

  useLayoutEffect(() => {
    if (visible && !wasVisible.current && !chatOpen && document.activeElement === document.body) {
      rootRef.current?.querySelector<HTMLElement>('#portfolio-title')?.focus({ preventScroll: true })
    }
    wasVisible.current = visible
  }, [visible, chatOpen])

  useEffect(() => useUI.subscribe((state, previous) => {
    if (state.screen !== 'site' || previous.screen === 'site') return
    setDetailId(null)
    setHasSelection(true)
    setHoveredId(null)
    setFocusedId(null)
    triggerRef.current = null
  }), [])

  useEffect(() => {
    if (!viewport || !visible || !mapHighlightIds.length) return
    const start = requestAnimationFrame(() => {
      if (useUI.getState().mapFocus) return
      const sites = SITES.filter((site) => mapHighlightIds.includes(site.id))
      setDetailId(null)
      setOverviewFrame(false)
      fitSites(viewport.map, sites)
      viewport.measure()
    })
    return () => cancelAnimationFrame(start)
  }, [viewport, visible, mapHighlightIds, setOverviewFrame])

  useEffect(() => {
    if (!viewport || !visible || !mapFocus) return
    const site = siteById(mapFocus.siteId)
    if (!site) {
      useUI.getState().clearMapFocus()
      return
    }

    const fromKeyboard = keyboardRequest.current === mapFocus
    viewport.map.invalidateSize({ animate: false })
    const stop = flyToSite(viewport.map, L.latLng(site.lat, site.lng), SITE_ZOOM, !fromKeyboard && !reducedMotion(), () => {
      const latest = useUI.getState()
      if (latest.mapFocus !== mapFocus || latest.screen !== 'map') return
      setHasSelection(true)
      setOverviewFrame(false)
      if (mapFocus.enter) {
        const equipmentId = takePortfolioEquipment(site.id)
        latest.enterSite(site.id)
        if (equipmentId && useDataset.getState().byId[equipmentId]) selectEquipment(equipmentId)
      } else {
        setDetailId(site.id)
        latest.clearMapFocus()
      }
    })
    return stop
  }, [mapFocus, visible, viewport, setOverviewFrame])

  useEffect(() => {
    if (!import.meta.env.DEV || !visible || !viewport || debugStarted.current) return
    const debug = new URLSearchParams(window.location.search).get('mapdebug')
    if (!debug) return
    const frame = requestAnimationFrame(() => {
      debugStarted.current = true
      if (debug === 'lista') setSheetExpanded(true)
      else if (debug && siteById(debug)) useUI.getState().focusSite(debug)
    })
    return () => cancelAnimationFrame(frame)
  }, [visible, viewport])

  useLayoutEffect(() => {
    if (detail?.id && triggerRef.current && dialogRef.current?.getClientRects().length) {
      dialogRef.current.focus({ preventScroll: true })
    }
  }, [detail?.id])

  useLayoutEffect(() => {
    const restore = restoreFocusRef.current
    if (!visible || detail || !restore) return
    restoreFocusRef.current = null
    const { trigger, siteId } = restore
    const target = trigger?.isConnected && trigger.getClientRects().length ? trigger
      : rootRef.current?.querySelector<HTMLElement>(`.portfolio-ranking-row[data-site-id="${siteId}"]`)
    if (target?.getClientRects().length) target.focus({ preventScroll: true })
    else resetRef.current?.focus({ preventScroll: true })
  }, [visible, detail, mapFocus])

  const closeDetail = useCallback((fromKeyboard: boolean) => {
    restoreFocusRef.current = { trigger: triggerRef.current, siteId }
    triggerRef.current = null
    setImmediate(fromKeyboard)
    setDetailId(null)
    if (useUI.getState().mapFocus) useUI.getState().clearMapFocus()
  }, [siteId])

  useEffect(() => {
    if (!visible) return
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || (chatOpen && !rootRef.current?.contains(event.target as Node))) return
      if (!detail && !mapFocus && !sheetExpanded) return
      event.preventDefault()
      event.stopPropagation()
      if (detail || mapFocus) closeDetail(true)
      else {
        setImmediate(true)
        setSheetExpanded(false)
        rootRef.current?.querySelector<HTMLButtonElement>('.portfolio-sheet-toggle')?.focus()
      }
    }
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [visible, chatOpen, detail, mapFocus, sheetExpanded, closeDetail])

  const selectSite = (id: string, event: MouseEvent<HTMLButtonElement>) => {
    const fromKeyboard = event.detail === 0
    setImmediate(fromKeyboard)
    setHasSelection(true)
    setOverviewFrame(false)
    triggerRef.current = event.currentTarget
    useUI.getState().focusSite(id)
    keyboardRequest.current = fromKeyboard ? useUI.getState().mapFocus : null
  }

  const openSite = (id: string, event: MouseEvent<HTMLButtonElement>) => {
    const fromKeyboard = event.detail === 0
    setImmediate(fromKeyboard)
    setDetailId(id)
    useUI.getState().openSite(id)
    keyboardRequest.current = fromKeyboard ? useUI.getState().mapFocus : null
  }

  const showAll = (fromKeyboard: boolean) => {
    if (!viewport) return
    setImmediate(fromKeyboard)
    setDetailId(null)
    setHasSelection(false)
    setSheetExpanded(false)
    useUI.getState().showPortfolio()
    viewport.map.stop()
    fitSites(viewport.map, SITES)
    setOverviewFrame(true)
    viewport.measure()
  }

  const zoomToLima = (fromKeyboard: boolean) => {
    if (!viewport) return
    setImmediate(fromKeyboard)
    setDetailId(null)
    setSheetExpanded(false)
    setOverviewFrame(false)
    useUI.getState().clearMapFocus()
    viewport.map.stop()
    const bounds = siteBounds(LIMA_SITES)
    const zoom = viewport.map.getBoundsZoom(bounds, false, L.point(FIT_PADDING).multiplyBy(2))
    if (zoom >= LIMA_ZOOM) viewport.map.fitBounds(bounds, { maxZoom: 12, padding: FIT_PADDING, animate: false })
    else viewport.map.setView(bounds.getCenter(), LIMA_ZOOM, { animate: false })
    if (fromKeyboard) element?.focus({ preventScroll: true })
  }

  const stepZoom = (delta: number, fromKeyboard: boolean) => {
    if (!viewport) return
    const { map } = viewport
    const zoom = map.getZoom()
    if ((delta < 0 && zoom <= map.getMinZoom()) || (delta > 0 && zoom >= map.getMaxZoom())) return
    setImmediate(fromKeyboard)
    setOverviewFrame(false)
    if (useUI.getState().mapFocus) useUI.getState().clearMapFocus()
    map.stop()
    map.setZoom(zoom + delta, { animate: false })
  }

  const handleMapKeys = (event: KeyboardEvent<HTMLElement>) => {
    if (event.code === 'Space' && event.target instanceof HTMLButtonElement) event.stopPropagation()
    if (event.target !== element || !viewport) return
    const pan: Record<string, L.PointTuple> = { ArrowUp: [0, -80], ArrowDown: [0, 80], ArrowLeft: [-80, 0], ArrowRight: [80, 0] }
    if (pan[event.key]) {
      event.preventDefault()
      event.stopPropagation()
      setOverviewFrame(false)
      viewport.map.panBy(pan[event.key], { animate: false })
    } else if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault()
      event.stopPropagation()
      stepZoom(event.key === '-' ? -1 : 1, true)
    }
  }

  const ranking: RankingProps = {
    siteList, selectedId: hasSelection || mapFocus ? siteId : null, detailId: detail?.id ?? null,
    highlightedId: hoveredId ?? focusedId, pilotReady, onSelect: selectSite, onHover: setHoveredId, onFocus: setFocusedId,
  }
  const pilotStatus = pilotReady ? (pilotReady === 'processed' ? 'Datos reales de la tienda piloto disponibles.' : 'Datos de muestra de la tienda piloto disponibles.')
    : status === 'idle' || status === 'loading' ? 'Cargando los datos de Centro Cívico.'
      : 'No pudimos cargar los datos de Centro Cívico. Por ahora se muestran cifras de demostración.'
  const aggregateLima = !!geometry && geometry.zoom < LIMA_ZOOM
  const limaSites = useMemo(() => {
    if (!aggregateLima) return []
    const lima = figures.sites.filter(inLima)
    const rest = lima.filter((site) => !highlighted.has(site.id))
    if (rest.length === 0) return lima
    return rest.length === 1 ? [] : rest
  }, [aggregateLima, figures, highlighted])
  const markerSites = useMemo(
    () => figures.sites.filter((site) => !limaSites.includes(site)),
    [figures, limaSites],
  )
  const clusterLevel = siteLevel(
    limaSites.reduce((total, site) => total + site.figures.avoidableMonthlyPEN, 0) /
    (limaSites.reduce((total, site) => total + site.figures.monthlyBillPEN, 0) || 1),
  )
  const opening = mapFocus?.enter ? siteById(mapFocus.siteId) : undefined

  if (!hasOpened) return null

  return (
    <main
      ref={rootRef}
      className="portfolio-map"
      aria-label="Mapa de tiendas"
      aria-hidden={!visible || undefined}
      inert={!visible}
      data-hidden={!visible || undefined}
      data-chat={chatOpen || undefined}
      data-detail={detail ? true : undefined}
      data-immediate={immediate || undefined}
      data-moving={!!mapFocus && !immediate && !reducedMotion() || undefined}
      style={MAP_LAYOUT}
      onKeyDown={handleMapKeys}
    >
      <div className="portfolio-layout">
        <PortfolioPanels
          figures={figures}
          ranking={ranking}
          expanded={sheetExpanded}
          setExpanded={(expanded, fromKeyboard) => { setImmediate(fromKeyboard); setSheetExpanded(expanded) }}
          pilotStatus={pilotStatus}
          onRetry={status === 'error' ? () => void load() : undefined}
        />

        <div className="portfolio-stage">
          <div ref={setElement} className="portfolio-leaflet" tabIndex={0} role="region" aria-label="Mapa interactivo de tiendas. Usa las flechas para moverlo y más o menos para cambiar el zoom." />
          <div className="portfolio-map-top">
            <button
              className="portfolio-all hud-pill"
              type="button"
              ref={resetRef}
              onClick={(event) => showAll(event.detail === 0)}
              hidden={overview && !detail}
            >
              <LocateFixed size={17} aria-hidden="true" /> Todas las tiendas
            </button>
            {opening && !detail && <p className="portfolio-map-progress hud-pill" role="status">Abriendo {opening.short}…</p>}
          </div>

          <div className="portfolio-map-zoom hud-pill" aria-label="Zoom del mapa">
            <button
              type="button"
              className="portfolio-icon-button"
              aria-label="Acercar mapa"
              aria-disabled={!geometry || geometry.zoom >= 19 || undefined}
              onClick={(event) => stepZoom(1, event.detail === 0)}
            ><Plus size={20} aria-hidden="true" /></button>
            <button
              type="button"
              className="portfolio-icon-button"
              aria-label="Alejar mapa"
              aria-disabled={!geometry || geometry.zoom <= 4 || undefined}
              onClick={(event) => stepZoom(-1, event.detail === 0)}
            ><Minus size={20} aria-hidden="true" /></button>
          </div>

          {offline && <p className="portfolio-map-offline hud-pill" role="status">Mapa sin conexión. Usa la lista de tiendas.</p>}
          {visible && viewport && geometry && (
            <MapMarkers
              anchors={viewport.anchors} geometry={geometry} markerSites={markerSites} limaSites={limaSites}
              clusterLevel={clusterLevel} ranking={ranking} highlighted={highlighted} onLima={zoomToLima}
            />
          )}
        </div>

        {detail && (
          <SiteDetail
            key={detail.id} site={detail} pilotReady={pilotReady} opening={!!opening}
            dialogRef={dialogRef} onClose={closeDetail} onOpen={openSite}
          />
        )}
      </div>
    </main>
  )
}
