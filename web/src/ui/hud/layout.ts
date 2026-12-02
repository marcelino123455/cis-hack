import { create } from 'zustand'

export type LeftTab = 'overview' | 'findings'

/** Estado puramente visual del HUD (qué pestaña, qué paneles están plegados, bienvenida). */
interface HudState {
  tab: LeftTab
  leftOpen: boolean
  rightMin: boolean
  welcome: boolean
  /** Fuerza un estado de carga/error para revisar el diseño (?hudstate=loading|error). */
  forced: 'loading' | 'error' | null
  /** Modo avanzado (?advanced=1): muestra los controles extra (métrica, velocidad, tipo de día, simulador, etc.). Por defecto la UI es mínima. */
  advanced: boolean
  setAdvanced: (a: boolean) => void
  setTab: (t: LeftTab) => void
  setLeftOpen: (o: boolean) => void
  setRightMin: (o: boolean) => void
  setWelcome: (o: boolean) => void
  setForced: (f: 'loading' | 'error' | null) => void
}

export const useHud = create<HudState>((set) => ({
  tab: 'overview',
  leftOpen: true,
  rightMin: false,
  welcome: false,
  forced: null,
  advanced: new URLSearchParams(window.location.search).get('advanced') === '1',
  setAdvanced: (advanced) => set({ advanced }),
  setTab: (tab) => set({ tab }),
  setLeftOpen: (leftOpen) => set({ leftOpen }),
  setRightMin: (rightMin) => set({ rightMin }),
  setWelcome: (welcome) => set({ welcome }),
  setForced: (forced) => set({ forced }),
}))

export const WELCOME_KEY = 'vatio.welcome.seen'
export function welcomeSeen(): boolean {
  try { return sessionStorage.getItem(WELCOME_KEY) === '1' } catch { return false }
}
export function markWelcomeSeen() {
  try { sessionStorage.setItem(WELCOME_KEY, '1') } catch { /* sin almacenamiento: no pasa nada */ }
}
