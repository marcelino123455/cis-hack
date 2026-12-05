import { useEffect, useRef } from 'react'
import { MotionConfig } from 'framer-motion'
import './hud.css'
import { useUI } from '../store'
import { selectMonth, useDataset } from '../data/useDataset'
import { readNavContext, writeMonthToUrl } from '../nav'
import { ChatDrawer } from './chat/ChatDrawer'
import { ChartSlides } from '../voice/ChartSlides'
import { UnifilarView } from './unifilar/Unifilar'
import { TopBar } from './hud/TopBar'
import { AttentionHeader, DemoSiteBanner } from './hud/AttentionHeader'
import { LeftPanel } from './hud/LeftPanel'
import { EquipmentPanel, closeEquipment, selectEquipment } from './hud/EquipmentPanel'
import { Dock, BASE_SPEED } from './hud/Dock'
import { Legend } from './hud/Legend'
import { ErrorState } from './hud/States'
import { closeFinding, showFinding } from './hud/Findings'
import { useHud } from './hud/layout'
import { BriefingPlayer } from './briefing'
import { DemoTour } from './demo'
import { VoiceStage } from '../voice/VoiceStage'
import { useVoice } from '../voice/voiceStore'
import { initVoice, startVoice, stopVoice } from '../voice/engine'

/* ───────── Querystrings de depuración (se leen una sola vez al montar) ─────────
 *  ?select=chiller-1  ?finding=<id>  ?chat=1  ?view=unifilar  ?hour=19  ?tab=hallazgos  ?welcome=0|1  ?playing=1
 *  extras: ?metric=cost  ?day=weekend  ?speed=2  ?left=0  ?hudstate=loading|error */
function useDebugParams() {
  const status = useDataset((s) => s.status)
  const applied = useRef(false)
  const decided = useRef(false)

  useEffect(() => {
    if (applied.current) return
    applied.current = true
    const q = new URLSearchParams(window.location.search)
    const ui = useUI.getState()
    const hud = useHud.getState()
    const hour = Number(q.get('hour'))
    if (q.has('hour') && Number.isFinite(hour)) ui.setHour(hour)
    if (q.get('view') === 'unifilar' || q.get('view') === 'building') ui.setView(q.get('view') as 'building' | 'unifilar')
    if (q.get('metric') === 'cost' || q.get('metric') === 'power') ui.setMetric(q.get('metric') as 'cost' | 'power')
    if (q.get('day') === 'weekend' || q.get('day') === 'weekday') ui.setDayType(q.get('day') as 'weekday' | 'weekend')
    const speed = Number(q.get('speed'))
    if (q.has('speed') && speed > 0) ui.setSpeed(speed * BASE_SPEED)
    if (q.get('playing') === '1') ui.setPlaying(true)
    if (q.get('chat') === '1') ui.setChatOpen(true)
    if (q.get('left') === '0') hud.setLeftOpen(false)
    if (q.get('left') === '1') hud.setLeftOpen(true)
    if (q.get('attention') === '0') ui.setAttentionMode(false)
    const tab = q.get('tab')
    if (tab === 'hallazgos' || tab === 'findings') { hud.setTab('findings'); hud.setLeftOpen(true); ui.setPanel('findings') }
    if (tab === 'resumen' || tab === 'overview') { hud.setTab('overview'); hud.setLeftOpen(true) }
    const forced = q.get('hudstate')
    if (forced === 'loading' || forced === 'error') hud.setForced(forced)
    const sel = q.get('select')
    if (sel) selectEquipment(sel)
    const fid = q.get('finding')
    if (fid) { hud.setTab('findings'); hud.setLeftOpen(true); ui.openFinding(fid) }
  }, [])

  // Cuando los datos están listos: hallazgo y mes pedidos por la URL (la bienvenida se reemplazó por el mapa + modo atención).
  useEffect(() => {
    if (status !== 'ready' || decided.current) return
    decided.current = true
    const q = new URLSearchParams(window.location.search)
    const fid = q.get('finding')
    const f = fid ? useDataset.getState().findings.find((x) => x.id === fid) : undefined
    if (f) showFinding(f, { fromAttention: false })
    // Mes que trae la URL (?month=2026-07), p. ej. al volver desde el tablero.
    const month = readNavContext().month
    if (month) selectMonth(month)
  }, [status])

  // El mes elegido vive en la URL: «Atrás», recargar y compartir el enlace conservan lo que se está viendo.
  useEffect(() => useUI.subscribe((s, prev) => { if (s.month !== prev.month) writeMonthToUrl(s.month) }), [])
}

/* ───────── Reloj: un único bucle rAF que avanza la hora ───────── */
function useClock() {
  const playing = useUI((s) => s.playing)
  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    const tick = (t: number) => {
      const dt = Math.min(0.25, (t - last) / 1000)
      last = t
      const { hour, speed, setHour } = useUI.getState()
      setHour(hour + dt * speed)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])
}

/* ───────── Atajos: Espacio, ←/→, Esc, 1/2, / ───────── */
function useHotkeys() {
  useEffect(() => {
    /** Un control con foco (botón, enlace, pestaña, interruptor…) usa Espacio para activarse: el atajo de play/pausa no lo pisa. */
    const onControl = (t: EventTarget | null) => t instanceof Element && !!t.closest('button, a[href], summary, [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="menuitem"]')
    const typingIn = (t: EventTarget | null) => {
      const el = t as HTMLElement | null
      if (!el) return false
      if (el.isContentEditable) return true
      if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true
      return el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range'
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (useHud.getState().welcome) return
      const ui = useUI.getState()
      const typing = typingIn(e.target)
      const onRange = (e.target as HTMLElement | null)?.tagName === 'INPUT'
      switch (e.key) {
        case 'Escape': {
          if (typing) return
          if (useVoice.getState().active) { stopVoice(); return }
          if (ui.selectedId) closeEquipment()
          else if (ui.activeFindingId) closeFinding()
          else if (ui.highlightIds.length) ui.clearHighlight()
          else if (ui.screen === 'site' && ui.view === 'unifilar') ui.setView('building')
          else if (ui.screen === 'site' && useHud.getState().leftOpen) useHud.getState().setLeftOpen(false)
          else if (ui.screen === 'site') ui.showPortfolio()
          return
        }
        case ' ':
          if (typing || onControl(e.target) || ui.screen !== 'site') return   // en un botón con foco, Espacio lo activa
          e.preventDefault()
          ui.setPlaying(!ui.playing)
          return
        case 'ArrowLeft':
        case 'ArrowRight':
          if (typing || onRange || ui.screen !== 'site') return
          e.preventDefault()
          ui.setHour(Math.round(ui.hour) + (e.key === 'ArrowRight' ? 1 : -1))
          return
        case '1':
        case '2':
          if (typing || ui.screen !== 'site') return
          ui.setView(e.key === '1' ? 'building' : 'unifilar')
          return
        case '/':
          if (typing) return
          e.preventDefault()
          ui.setChatOpen(true)
          return
        case 'v':
        case 'V':
          if (typing) return
          e.preventDefault()
          if (useVoice.getState().active) stopVoice()
          else void startVoice()
          return
      }
    }
    // Fuera de un control, Espacio solo es play/pausa en la vista de tienda: se evita que el navegador desplace la página al soltarla.
    const onUp = (e: KeyboardEvent) => {
      if (e.key === ' ' && !typingIn(e.target) && !onControl(e.target) && useUI.getState().screen === 'site') e.preventDefault()
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    return () => { window.removeEventListener('keydown', onDown); window.removeEventListener('keyup', onUp) }
  }, [])
}

/** En pantallas angostas, el panel izquierdo se pliega solo cuando se abre el panel de equipo o el chat (y vuelve al cerrarlos). */
function useAutoCollapse() {
  const selectedId = useUI((s) => s.selectedId)
  const chatOpen = useUI((s) => s.chatOpen)
  const view = useUI((s) => s.view)
  const voiceActive = useVoice((s) => s.active)
  const auto = useRef(false)
  useEffect(() => {
    // El diagrama unifilar es ancho: ahí el resumen estorba, así que se pliega solo (y vuelve al salir).
    // En modo conversación también se pliega para que la pantalla quede limpia y el escenario de Vatio (centrado abajo) respire.
    const need = view === 'unifilar' || voiceActive || (window.innerWidth < 1360 && (chatOpen || !!selectedId))
    const hud = useHud.getState()
    if (need && hud.leftOpen) { hud.setLeftOpen(false); auto.current = true }
    else if (!need && auto.current) { hud.setLeftOpen(true); auto.current = false }
  }, [selectedId, chatOpen, view, voiceActive])
}

/** Abrir un hallazgo (también desde el chat) lleva el panel a la pestaña Hallazgos. */
function useTabSync() {
  const activeId = useUI((s) => s.activeFindingId)
  const panel = useUI((s) => s.panel)
  useEffect(() => {
    if (activeId) { useHud.getState().setTab('findings'); useHud.getState().setLeftOpen(true) }
  }, [activeId])
  useEffect(() => {
    if (panel === 'findings') useHud.getState().setTab('findings')
  }, [panel])
}

export function Hud() {
  const screen = useUI((s) => s.screen)
  useEffect(() => { void initVoice() }, [])
  useDebugParams()
  useClock()
  useHotkeys()
  useTabSync()
  useAutoCollapse()

  // Al cambiar de tienda desde el mapa, el panel izquierdo arranca plegado (modo atención).
  useEffect(() => useUI.subscribe((s, p) => {
    if (s.siteEnterNonce !== p.siteEnterNonce && s.screen === 'site') {
      useHud.getState().setLeftOpen(false)
      useHud.getState().setOpenedFromAttention(false)
    }
  }), [])

  const onSite = screen === 'site'
  const voiceActive = useVoice((s) => s.active)

  return (
    <MotionConfig reducedMotion="user">
      <div className="hud-root pointer-events-none absolute inset-0 z-30 overflow-hidden font-sans text-ink">
        {onSite && <UnifilarView />}
        <TopBar />
        {onSite && <DemoSiteBanner />}
        {onSite && <AttentionHeader />}
        {onSite && <Legend />}
        {onSite && <LeftPanel />}
        {onSite && <EquipmentPanel />}
        {onSite && !voiceActive && <Dock />}  {/* en modo voz el reloj se oculta: ese espacio es de la voz */}
        <ChatDrawer />
        <VoiceStage />
        <ChartSlides />
        <ErrorState />
        <DemoTour />
        <BriefingPlayer />
      </div>
    </MotionConfig>
  )
}
