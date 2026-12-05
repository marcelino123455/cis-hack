import { create } from 'zustand'
import { PILOT_SITE_ID, siteById } from '@shared/sites'

export type ViewMode = 'building' | 'unifilar'
export type Metric = 'power' | 'cost'
export type DayType = 'weekday' | 'weekend'
export type Panel = 'overview' | 'findings' | 'equipment' | 'simulator'
/** 'map' = inicio: mapa con todas las tiendas · 'site' = una tienda (edificio 3D, diagrama). */
export type Screen = 'map' | 'site'

/** Parámetros de la URL que piden directamente una tienda (enlaces del tablero, capturas, pruebas): saltan el mapa. */
const DEEP_LINK_PARAMS = ['site', 'select', 'finding', 'view', 'tab', 'welcome', 'intro', 'hudstate', 'left', 'playing', 'briefing']
function initialNav(): { screen: Screen; siteId: string } {
  if (typeof window === 'undefined') return { screen: 'map', siteId: PILOT_SITE_ID }
  const q = new URLSearchParams(window.location.search)
  const site = q.get('site')
  return {
    screen: DEEP_LINK_PARAMS.some((k) => q.has(k)) ? 'site' : 'map',
    siteId: siteById(site) ? site! : PILOT_SITE_ID,
  }
}
const nav0 = initialNav()

interface UIState {
  /** Pantalla: el mapa de tiendas (inicio) o una tienda. El 3D y el HUD de tienda solo se ven en 'site'. */
  screen: Screen
  /** Tienda abierta (en 'site') o en foco (en 'map'). Id de `shared/sites.ts`. */
  siteId: string
  /** Petición al mapa: volar a esta tienda; si `enter`, al llegar se entra a su edificio. `nonce` cambia en cada petición. */
  mapFocus: { siteId: string; enter: boolean; nonce: number } | null
  /** Tiendas que el agente pidió resaltar en el mapa. */
  mapHighlightIds: string[]
  view: ViewMode
  panel: Panel
  selectedId: string | null          // equipo seleccionado (id del catálogo)
  hoveredId: string | null
  activeFindingId: string | null
  highlightIds: string[]             // equipos resaltados por el agente o un hallazgo
  highlightLabel: string | null
  hour: number                       // 0..24 (reloj de la maqueta)
  playing: boolean
  speed: number                      // horas simuladas por segundo real
  dayType: DayType
  /** Mes que muestra toda la interfaz ('2026-07'); null = todo el periodo (promedio). Cámbialo con `selectMonth` (data/useDataset). */
  month: string | null
  metric: Metric
  chatOpen: boolean
  /** Borrador de pregunta que el HUD deja para el chat (el cajón lo consume y vuelve a poner null). */
  chatDraft: string | null
  /** Petición de cámara: la escena vuela a este equipo/zona. `nonce` cambia en cada petición. */
  cameraRequest: { target: string; nonce: number } | null
  /** Modo atención: edificio atenuado + 3 focos rojos de pérdida (por defecto al entrar a una tienda). */
  attentionMode: boolean
  /** Hallazgo sobre el que está el puntero o el foco de teclado (sincroniza tarjeta 2D ↔ parte 3D). */
  hoveredFindingId: string | null
  /** Contador incremental cada vez que se entra a una tienda desde el mapa (para resetear/iniciar cámara). */
  siteEnterNonce: number
  // acciones
  /** Va a una tienda: el mapa vuela hasta ella y, al llegar, entra a su edificio 3D (lo llama el agente o un clic en el mapa). */
  openSite: (siteId: string) => void
  /** Solo acerca el mapa a la tienda (sin entrar). */
  focusSite: (siteId: string) => void
  /** Entra directamente al edificio de la tienda (sin volar): lo llama el mapa al terminar el vuelo. */
  enterSite: (siteId: string) => void
  /** Vuelve al mapa; con `siteIds` resalta esas tiendas. */
  showPortfolio: (siteIds?: string[]) => void
  clearMapFocus: () => void
  setView: (v: ViewMode) => void
  setPanel: (p: Panel) => void
  select: (id: string | null) => void
  hover: (id: string | null) => void
  openFinding: (id: string | null) => void
  highlight: (ids: string[], label?: string | null) => void
  clearHighlight: () => void
  setHour: (h: number) => void
  setPlaying: (p: boolean) => void
  setSpeed: (s: number) => void
  setDayType: (d: DayType) => void
  /** Solo escribe el campo; para que los perfiles sigan al mes usa `selectMonth` de data/useDataset. */
  setMonth: (m: string | null) => void
  setMetric: (m: Metric) => void
  setChatOpen: (o: boolean) => void
  setChatDraft: (d: string | null) => void
  flyTo: (target: string) => void
  setAttentionMode: (on: boolean) => void
  setHoveredFinding: (id: string | null) => void
}

export const useUI = create<UIState>((set) => ({
  screen: nav0.screen,
  siteId: nav0.siteId,
  mapFocus: null,
  mapHighlightIds: [],
  view: 'building',
  panel: 'overview',
  selectedId: null,
  hoveredId: null,
  activeFindingId: null,
  highlightIds: [],
  highlightLabel: null,
  hour: 19,
  playing: false,
  speed: 1.5,
  dayType: 'weekday',
  month: null,
  metric: 'power',
  chatOpen: false,
  chatDraft: null,
  cameraRequest: null,
  attentionMode: true,
  hoveredFindingId: null,
  siteEnterNonce: 0,
  openSite: (siteId) => set((s) => (siteById(siteId) ? { screen: 'map', siteId, mapFocus: { siteId, enter: true, nonce: (s.mapFocus?.nonce ?? 0) + 1 }, mapHighlightIds: [] } : {})),
  focusSite: (siteId) => set((s) => (siteById(siteId) ? { screen: 'map', siteId, mapFocus: { siteId, enter: false, nonce: (s.mapFocus?.nonce ?? 0) + 1 } } : {})),
  enterSite: (siteId) => set((s) => (siteById(siteId) ? {
    screen: 'site',
    siteId,
    mapFocus: null,
    view: 'building',
    siteEnterNonce: s.siteEnterNonce + 1,
    ...(s.screen === 'site' && s.siteId === siteId
      ? {}
      : { selectedId: null, activeFindingId: null, highlightIds: [], highlightLabel: null, attentionMode: true, playing: false, hoveredFindingId: null }),
  } : {})),
  showPortfolio: (ids = []) => set({ screen: 'map', mapFocus: null, mapHighlightIds: ids.filter((id) => !!siteById(id)), selectedId: null, activeFindingId: null, highlightIds: [], highlightLabel: null, hoveredFindingId: null, cameraRequest: null, playing: false }),
  clearMapFocus: () => set({ mapFocus: null }),
  setView: (view) => set({ view }),
  setPanel: (panel) => set({ panel }),
  select: (selectedId) => set((s) => ({ selectedId, panel: selectedId ? 'equipment' : s.panel === 'equipment' ? 'overview' : s.panel })),
  hover: (hoveredId) => set({ hoveredId }),
  openFinding: (activeFindingId) => set({ activeFindingId, panel: activeFindingId ? 'findings' : 'overview' }),
  highlight: (highlightIds, highlightLabel = null) => set({ highlightIds, highlightLabel }),
  clearHighlight: () => set({ highlightIds: [], highlightLabel: null }),
  setHour: (hour) => set({ hour: ((hour % 24) + 24) % 24 }),
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed }),
  setDayType: (dayType) => set({ dayType }),
  setMonth: (month) => set({ month }),
  setMetric: (metric) => set({ metric }),
  setChatOpen: (chatOpen) => set({ chatOpen }),
  setChatDraft: (chatDraft) => set({ chatDraft }),
  flyTo: (target) => set((s) => ({ cameraRequest: { target, nonce: (s.cameraRequest?.nonce ?? 0) + 1 } })),
  setAttentionMode: (attentionMode) => set({ attentionMode, hoveredFindingId: null }),
  setHoveredFinding: (hoveredFindingId) => set({ hoveredFindingId }),
}))
