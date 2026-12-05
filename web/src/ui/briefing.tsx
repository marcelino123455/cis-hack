import { useEffect } from 'react'
import { create } from 'zustand'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react'
import { bridgeSentence, buildBillBridge, fmtSoles } from '@shared/billBridge'
import { findingOwner, findingQuickAction } from '@shared/findingCopy'
import { selectMonth, useDataset } from '../data/useDataset'
import { selectAttentionFoci } from '../scene/attention'
import { useUI } from '../store'
import { closeEquipment } from './hud/EquipmentPanel'
import { closeFinding, showFinding } from './hud/Findings'
import { cx, useViewport } from './hud/kit'
import { useHud, type LeftTab } from './hud/layout'

/**
 * «Resumen en 30 s»: un recorrido de 4 pasos que cuenta la historia solo (qué pasó con el recibo → las dos mayores
 * pérdidas → qué hacer primero), con la cámara y los paneles moviéndose, para quien llega sin saber qué preguntar
 * (o cuando falla el micrófono en el auditorio). A diferencia de `?demo=1` (guion fijo con temporizadores para grabar),
 * aquí la persona manda: Anterior · Pausar · Siguiente · Salir. Los subtítulos salen de los datos, no de texto escrito a mano.
 * Va con subtítulos, sin voz: así funciona igual sin clave de Sol ni micrófono.
 */

interface BriefingStep {
  title: string
  caption: string
  /** Segundos que dura el paso antes de pasar solo al siguiente. */
  seconds: number
  enter: () => void
}

interface BriefingState {
  open: boolean
  index: number
  playing: boolean
  /** Milisegundos transcurridos en el paso actual (alimenta la barra de progreso). */
  elapsed: number
  steps: BriefingStep[]
}

const useBriefing = create<BriefingState>(() => ({ open: false, index: 0, playing: false, elapsed: 0, steps: [] }))

/** Cómo estaba la interfaz al empezar, para dejarla igual al salir (control y libertad). */
let saved: { month: string | null; leftOpen: boolean; tab: LeftTab; attention: boolean; clockPlaying: boolean }

function buildSteps(): BriefingStep[] {
  const ds = useDataset.getState()
  const ui = () => useUI.getState()
  const hud = () => useHud.getState()
  const steps: BriefingStep[] = []

  const first = ds.monthFacts[0]?.month
  const last = ds.monthFacts.at(-1)?.month
  const bridge = ds.summary && first && last && first !== last
    ? buildBillBridge(ds.bills, first, last, ds.summary.money.fxPENperUSD)
    : null
  if (bridge && last) {
    steps.push({
      title: 'Por qué subió el recibo',
      caption: bridgeSentence(bridge),
      seconds: 8,
      enter: () => {
        closeFinding()
        closeEquipment()
        ui().clearHighlight()
        ui().setAttentionMode(false)
        hud().setTab('overview')
        hud().setLeftOpen(true)
        selectMonth(last)
        ui().flyTo('building')
      },
    })
  }

  // Los mismos tres focos rojos del edificio: lo que se cuenta es lo que la persona ve marcado.
  const foci = selectAttentionFoci(ds.findings)
  foci.slice(0, 2).forEach((focus, i) => {
    steps.push({
      title: i === 0 ? 'La mayor pérdida' : 'La segunda pérdida',
      caption: `${focus.title}: ${fmtSoles(focus.annualPEN)} al año.${focus.action ? ` ${focus.action}.` : ''}`,
      seconds: 7,
      enter: () => {
        selectMonth(null)
        closeEquipment()
        ui().setAttentionMode(true)
        showFinding(focus.finding, { fromAttention: true })
      },
    })
  })

  const top = foci[0]
  const savings = ds.summary?.savings
  if (top && savings) {
    const quick = findingQuickAction(top.finding.id) ?? top.action
    steps.push({
      title: 'Por dónde empezar',
      caption: `El ahorro estimado es de ${fmtSoles(savings.annualPEN.base)} al año en total.${quick ? ` Primer paso: ${quick.charAt(0).toLowerCase()}${quick.slice(1)}` : ''} (${findingOwner(top.finding)}).`,
      seconds: 8,
      enter: () => {
        closeFinding()
        closeEquipment()
        ui().clearHighlight()
        selectMonth(null)
        hud().setLeftOpen(false)
        ui().setAttentionMode(true)
        ui().flyTo('building')
      },
    })
  }
  return steps
}

/** Para que otros controles (el botón de la cabecera) se escondan mientras el recorrido está abierto. */
export const useBriefingOpen = () => useBriefing((s) => s.open)

export function startBriefing() {
  const steps = buildSteps()
  if (steps.length === 0) return
  const ui = useUI.getState()
  const hud = useHud.getState()
  saved = { month: ui.month, leftOpen: hud.leftOpen, tab: hud.tab, attention: ui.attentionMode, clockPlaying: ui.playing }
  ui.setPlaying(false)
  const playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  useBriefing.setState({ open: true, index: 0, playing, elapsed: 0, steps })
  steps[0].enter()
}

function goTo(index: number) {
  const { steps } = useBriefing.getState()
  if (index < 0 || index >= steps.length) return
  useBriefing.setState({ index, elapsed: 0 })
  steps[index].enter()
}

export function exitBriefing() {
  if (!useBriefing.getState().open) return
  useBriefing.setState({ open: false, playing: false, elapsed: 0, steps: [] })
  closeFinding()
  closeEquipment()
  useUI.getState().clearHighlight()
  selectMonth(saved.month)
  useHud.getState().setTab(saved.tab)
  useHud.getState().setLeftOpen(saved.leftOpen)
  useUI.getState().setAttentionMode(saved.attention)
  useUI.getState().setPlaying(saved.clockPlaying)
  useUI.getState().flyTo('building')
}

const TICK_MS = 100

export function BriefingPlayer() {
  const { open, index, playing, elapsed, steps } = useBriefing()
  const leftOpen = useHud((s) => s.leftOpen)
  const { w } = useViewport()

  // `?briefing=N` abre el recorrido en el paso N (1…4), en pausa: para capturas, ensayos y el video sin tener que hacer clic.
  const status = useDataset((s) => s.status)
  useEffect(() => {
    if (status !== 'ready') return
    const n = Number(new URLSearchParams(window.location.search).get('briefing'))
    if (!Number.isInteger(n) || n < 1) return
    startBriefing()
    goTo(Math.min(n, useBriefing.getState().steps.length) - 1)
    useBriefing.setState({ playing: false })
  }, [status])

  // Reloj del paso: avanza solo mientras no esté en pausa; al terminar el último se detiene (no sale solo).
  useEffect(() => {
    if (!open || !playing) return
    const timer = window.setInterval(() => {
      const s = useBriefing.getState()
      const step = s.steps[s.index]
      if (!step) return
      const next = s.elapsed + TICK_MS
      if (next < step.seconds * 1000) { useBriefing.setState({ elapsed: next }); return }
      if (s.index < s.steps.length - 1) goTo(s.index + 1)
      else useBriefing.setState({ playing: false, elapsed: step.seconds * 1000 })
    }, TICK_MS)
    return () => window.clearInterval(timer)
  }, [open, playing])

  // Esc también sale cuando la página tiene el foco. Los controles del chat y otros paneles tienen sus propios atajos.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.target !== document.body) return
      event.preventDefault()
      event.stopPropagation()
      exitBriefing()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  const step = steps[index]
  const last = index === steps.length - 1
  const finished = last && !playing && step && elapsed >= step.seconds * 1000
  const playLabel = finished ? 'Ver de nuevo' : playing ? 'Pausar' : 'Seguir'
  // Va abajo, sobre el reloj: arriba taparía la azotea (donde están los equipos que se explican) y los botones de la cabecera.
  // Con el panel de la izquierda abierto se corre para no taparlo (en pantallas anchas).
  const narrow = w < 900
  const style = narrow ? undefined : { marginLeft: leftOpen ? 392 : 0 }

  return (
    <AnimatePresence>
      {open && step && (
        <motion.section
          key="briefing"
          role="region"
          aria-label="Resumen en 30 segundos"
          onKeyDown={(event) => {
            if (event.key === ' ' && event.target instanceof HTMLButtonElement) {
              event.stopPropagation()
              return
            }
            if (!['Escape', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Escape') exitBriefing()
            else goTo(index + (event.key === 'ArrowRight' ? 1 : -1))
          }}
          onKeyUp={(event) => {
            if (event.key === ' ' && event.target instanceof HTMLButtonElement) event.stopPropagation()
          }}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
          className={cx('pointer-events-none absolute inset-x-0 z-[45] flex justify-center px-4', narrow ? 'bottom-[92px]' : 'bottom-[148px]')}
          style={style}
        >
          <div className="pointer-events-auto w-full max-w-[640px] rounded-[20px] border border-line bg-panel-solid/95 p-3.5 shadow-[0_18px_44px_-16px_rgb(31_41_46/0.28)] backdrop-blur-xl">
            <div className="flex gap-1.5" aria-hidden="true">
              {steps.map((s, i) => (
                <span key={s.title} className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.10]">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      background: 'var(--gradient-zeia)',
                      width: i < index ? '100%' : i === index ? `${Math.min(100, (elapsed / (s.seconds * 1000)) * 100)}%` : '0%',
                      transition: `width ${TICK_MS}ms linear`,
                    }}
                  />
                </span>
              ))}
            </div>
            <div aria-live="polite" aria-atomic="true">
              <p className="mt-2.5 text-[13.5px] font-medium text-ink-2">
                Paso <span className="num">{index + 1}</span> de <span className="num">{steps.length}</span> · {step.title}
              </p>
              <p className="mt-1 min-h-[3.4em] text-[16px] font-medium leading-snug text-ink">{step.caption}</p>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button type="button" aria-label="Paso anterior" title="Anterior (←)" disabled={index === 0} onClick={() => goTo(index - 1)}
                  className="hud-pressable grid size-11 place-items-center rounded-xl border border-line bg-ink/[0.05] text-ink hover:bg-ink/[0.10] disabled:opacity-40">
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <button type="button" aria-label={playLabel} title={playLabel}
                  onClick={() => {
                    if (finished) goTo(0)
                    useBriefing.setState({ playing: !playing })
                  }}
                  style={{ background: 'var(--gradient-zeia)' }}
                  className="hud-pressable grid size-11 place-items-center rounded-xl text-[#0f171b] hover:brightness-95">
                  {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
                </button>
                <button type="button" aria-label="Paso siguiente" title="Siguiente (→)" disabled={last} onClick={() => goTo(index + 1)}
                  className="hud-pressable grid size-11 place-items-center rounded-xl border border-line bg-ink/[0.05] text-ink hover:bg-ink/[0.10] disabled:opacity-40">
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
              <button type="button" onClick={exitBriefing} title="Salir (Esc)" aria-keyshortcuts="Escape"
                className="hud-pressable inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-[14px] font-medium text-ink-2 hover:bg-ink/[0.06] hover:text-ink">
                <X size={16} aria-hidden="true" /> {finished ? 'Cerrar' : 'Salir'}
              </button>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
