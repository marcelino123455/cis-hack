import { create } from 'zustand'

export type ViewMode = 'building' | 'unifilar'
export type Metric = 'power' | 'cost'
export type DayType = 'weekday' | 'weekend'
export type Panel = 'overview' | 'findings' | 'equipment' | 'simulator'

interface UIState {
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
  // acciones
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
}

export const useUI = create<UIState>((set) => ({
  view: 'building',
  panel: 'overview',
  selectedId: null,
  hoveredId: null,
  activeFindingId: null,
  highlightIds: [],
  highlightLabel: null,
  hour: 13,
  playing: false,
  speed: 1.5,
  dayType: 'weekday',
  month: null,
  metric: 'power',
  chatOpen: false,
  chatDraft: null,
  cameraRequest: null,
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
}))
