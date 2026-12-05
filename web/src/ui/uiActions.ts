import type { UiAction } from '@shared/types'
import { selectMonth } from '../data/useDataset'
import { useUI } from '../store'
import { useVoice } from '../voice/voiceStore'

/** Aplica sobre la interfaz una acción que pidió el agente (por chat escrito o por voz). */
export function applyUiAction(action: UiAction): void {
  const ui = useUI.getState()
  switch (action.type) {
    case 'focus':
      ui.flyTo(action.equipmentId)
      ui.select(action.equipmentId)
      return
    case 'highlight':
      ui.highlight(action.equipmentIds, action.label ?? null)
      return
    case 'clear_highlight':
      ui.clearHighlight()
      return
    case 'open_finding':
      ui.openFinding(action.findingId)
      return
    case 'set_hour':
      ui.setHour(action.hour)
      return
    case 'set_view':
      ui.setView(action.view)
      return
    case 'set_month':
      selectMonth(action.month)
      return
    case 'open_site':
      ui.openSite(action.siteId)
      return
    case 'show_portfolio':
      ui.showPortfolio(action.siteIds)
      return
    case 'zone':
      ui.setView('building')
      ui.select(null)
      ui.flyTo(action.zone)
      return
    case 'overview':
      ui.setView('building')
      ui.select(null)
      ui.openFinding(null)
      ui.clearHighlight()
      ui.setPlaying(false)
      ui.flyTo('building')
      useVoice.getState().set({ card: null })
      return
    case 'play':
      if (action.fromHour !== undefined) ui.setHour(action.fromHour)
      ui.setPlaying(action.playing)
      return
    case 'card':
      {
        const tones = action.card.items.map((item) => item.tone)
        // Contenta con un ahorro; preocupada solo si lo que muestra es un problema; curiosa con un dato neutro.
        useVoice.getState().set({ card: action.card, mood: tones.includes('save') ? 'happy' : tones.includes('warn') ? 'concerned' : 'curious' })
      }
      return
    case 'chart':
      // El gráfico se dibuja dentro de la respuesta del chat (chat/session.ts); aquí no hay nada que mover.
      return
    case 'clear_card':
      useVoice.getState().set({ card: null })
      return
    default: {
      const exhaustive: never = action
      void exhaustive
    }
  }
}
