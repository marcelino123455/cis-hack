import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { monthLongLabel } from '@shared/months'
import { PILOT_SITE_ID, SITES } from '@shared/sites'
import { selectAttentionFoci } from '../scene/attention'
import { selectMonth, useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { fmtPEN } from '../theme'
import { closeEquipment } from './hud/EquipmentPanel'
import { closeFinding, showFinding } from './hud/Findings'
import { useHud } from './hud/layout'
import { sortFindings } from './hud/model'
import { applyUiAction } from './uiActions'

/**
 * Modo demo: recorrido automático de ~54 s para grabar el video de entrega sin depender del pulso.
 *   ?demo=1             recorrido completo con subtítulos
 *   ?demo=1&captions=0  sin subtítulos (para narrar encima)
 *
 * Guion multisede + modo atención:
 *   0–6 s   Mapa de 11 tiendas Oechsle con sus cifras
 *   6–10 s  Foco en una tienda (Jockey Plaza)
 *   10–14 s Vuelo del mapa hacia la tienda piloto → entrada al edificio 3D
 *   14–21 s Modo atención: edificio atenuado con 3 focos rojos accionables
 *   21–28 s Hallazgo #1 abierto en lenguaje llano (qué pasa, cuánto ahorra, qué hacer)
 *   28–39 s Abril vs. setiembre (mismo consumo, recibo casi doble por precio de energía)
 *   39–48 s Pregunta al agente en el chat (responde en soles y mueve la cámara)
 *   48–54 s Cierre en la tienda con el total de recomendaciones y ahorro anual
 */

interface Step {
  /** Segundos desde el inicio del recorrido. */
  at: number
  caption?: () => string
  run?: () => void
}

const START_DELAY_MS = 600
const TOUR_S = 54 // ≤ 55 s para que el video final quede cómodo bajo 60 s

function buildSteps(): Step[] {
  const ui = () => useUI.getState()
  const hud = () => useHud.getState()
  const data = () => useDataset.getState()
  const sorted = () => sortFindings(data().findings)
  const edgeMonths = () => {
    const f = data().monthFacts
    return f.length >= 2 ? { first: f[0], last: f[f.length - 1] } : null
  }
  const ratio = (n: number) => `${n.toFixed(1).replace('.', ',')} veces`

  return [
    {
      at: 0,
      caption: () => `${SITES.length} tiendas en un vistazo: gasto mensual y dónde se pierde más.`,
      run: () => {
        selectMonth(null)
        ui().setChatOpen(false)
        ui().showPortfolio()
      },
    },
    {
      at: 6,
      caption: () => 'Toca cualquier tienda para ver su recibo y principales pérdidas.',
      run: () => {
        ui().focusSite('jockey-plaza')
      },
    },
    {
      at: 10,
      caption: () => 'Entremos a la tienda piloto para ubicar cada pérdida.',
      run: () => {
        applyUiAction({ type: 'open_site', siteId: PILOT_SITE_ID })
      },
    },
    {
      at: 14,
      caption: () => {
        // Suma de los tres focos que se ven en la maqueta (no el total de las cinco recomendaciones operativas).
        const sv = selectAttentionFoci(data().findings).reduce((total, focus) => total + focus.annualPEN, 0)
        return sv
          ? `Los 3 puntos rojos muestran dónde ahorrar hasta ${fmtPEN(sv)} al año.`
          : 'Los 3 puntos rojos señalan dónde se pierde más dinero.'
      },
      run: () => {
        if (ui().screen !== 'site') ui().enterSite(PILOT_SITE_ID)
        closeEquipment()
        ui().openFinding(null)
        ui().clearHighlight()
        hud().setLeftOpen(false)
        ui().setAttentionMode(true)
        ui().setHour(19)
        ui().setPlaying(false)
      },
    },
    {
      at: 20.5,
      caption: () => 'Cada punto rojo explica qué pasa, cuánto ahorra y qué hacer.',
      run: () => {
        const f = sorted()[0]
        if (f) showFinding(f, { fromAttention: true })
      },
    },
    {
      at: 28,
      caption: () => {
        const e = edgeMonths()
        return e
          ? `${monthLongLabel(e.first.month)}: recibo de ${fmtPEN(e.first.billPEN)}, con el aire casi apagado de noche.`
          : 'Elige un mes para ver su recibo y comportamiento.'
      },
      run: () => {
        const e = edgeMonths()
        closeFinding()
        ui().setAttentionMode(false)
        hud().setTab('overview')
        hud().setLeftOpen(true)
        ui().flyTo('roof')
        ui().setHour(21)
        if (e) selectMonth(e.first.month)
      },
    },
    {
      at: 33.5,
      caption: () => {
        const e = edgeMonths()
        if (!e) return ''
        const bill = e.last.billPEN / e.first.billPEN
        return `${monthLongLabel(e.last.month)}: recibo ${ratio(bill)} más alto por el precio de la luz.`
      },
      run: () => {
        const e = edgeMonths()
        if (e) selectMonth(e.last.month)
      },
    },
    {
      at: 39.5,
      caption: () => 'Pregunta en español: Vatio calcula con datos reales y responde en soles.',
      run: () => {
        selectMonth(null)
        hud().setLeftOpen(false)
        ui().setHour(19)
        ui().flyTo('building')
        ui().setChatOpen(true)
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('vatio:ask', { detail: '¿Y si prendo el aire 1 hora más tarde?' }))
        }, 700)
      },
    },
    {
      at: 48.5,
      caption: () => {
        const sv = data().summary?.savings
        return sv
          ? `Vatio: ${sv.findingsCount} recomendaciones y ${fmtPEN(sv.annualPEN.base)} al año de ahorro.`
          : 'Vatio: tus tiendas, en soles y sin jerga.'
      },
      run: () => {
        ui().setChatOpen(false)
        closeEquipment()
        ui().openFinding(null)
        ui().clearHighlight()
        hud().setLeftOpen(false)
        ui().setAttentionMode(true)
        ui().flyTo('building')
        ui().setHour(19)
      },
    },
  ]
}

export function DemoTour() {
  const [enabled] = useState(() => new URLSearchParams(window.location.search).get('demo') === '1')
  const [showCaptions] = useState(() => new URLSearchParams(window.location.search).get('captions') !== '0')
  const status = useDataset((s) => s.status)
  const [caption, setCaption] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled || status !== 'ready') return
    Object.assign(window, { __vatio: { ui: useUI, hud: useHud } })
    const timers: number[] = []
    for (const step of buildSteps()) {
      timers.push(window.setTimeout(() => {
        step.run?.()
        if (step.caption) setCaption(step.caption())
      }, START_DELAY_MS + step.at * 1000))
    }
    timers.push(window.setTimeout(() => setCaption(null), START_DELAY_MS + TOUR_S * 1000))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [enabled, status])

  if (!enabled || !showCaptions) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[116px] z-[40] flex justify-center px-6">
      <AnimatePresence mode="wait">
        {caption && (
          <motion.div
            key={caption}
            initial={{ opacity: 0, y: -8, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
            className="flex max-w-[820px] items-center gap-3 rounded-full border border-line bg-panel-solid/95 px-6 py-3 text-[16px] font-medium text-ink shadow-[0_14px_34px_-14px_rgb(31_41_46/0.22)] backdrop-blur-xl"
          >
            <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-volt-fill ring-1 ring-volt/30" />
            {caption}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
