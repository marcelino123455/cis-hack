import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useUI } from '../store'
import { selectMonth, useDataset } from '../data/useDataset'
import { buildMonthProfiles, monthLongLabel } from '@shared/months'
import { BASE_SPEED } from './hud/Dock'
import { closeEquipment, selectEquipment } from './hud/EquipmentPanel'
import { showFinding } from './hud/Findings'
import { sortFindings } from './hud/model'
import { fmtPEN } from '../theme'
import { markWelcomeSeen, useHud } from './hud/layout'

/**
 * Modo demo: un recorrido automático de ~55 s (+3 s de intro de la escena) para grabar el video de entrega sin depender del pulso.
 *   ?demo=1             recorrido completo con subtítulos
 *   ?demo=1&captions=0  sin subtítulos (para narrar encima)
 * Sigue el flujo MVP de docs/10-simplificacion-y-flujo-mvp.md: edificio → equipo → «mismo consumo, recibo distinto» (abril vs. setiembre) → recomendaciones → pregunta al agente → unifilar → cierre.
 * Cada paso solo llama a las mismas acciones que usa la persona (reloj, clic en equipo, hallazgo, vista, chat); las cifras salen del dataset.
 */

interface Step {
  /** Segundos desde el inicio del recorrido. */
  at: number
  caption?: () => string
  run?: () => void
}

const INTRO_MS = 3400 // deja terminar la cinematográfica de entrada de la escena
const TOUR_S = 55 // duración total del recorrido (el video final queda por debajo de 60 s)

function buildSteps(): Step[] {
  const ui = () => useUI.getState()
  const hud = () => useHud.getState()
  const data = () => useDataset.getState()
  const sorted = () => sortFindings(data().findings)
  /** Primer y último mes con recibo (abril y setiembre en los datos del reto). */
  const edgeMonths = () => {
    const f = data().monthFacts
    return f.length >= 2 ? { first: f[0], last: f[f.length - 1] } : null
  }
  /** kW del aire acondicionado (tablero general) a las 21:00 de un día laborable típico de ese mes. */
  const hvacNightKw = (month: string) => {
    const h = data().hourly
    return h ? buildMonthProfiles(h, month)['tg-tr2']?.weekday[21] : undefined
  }
  const ratio = (n: number) => `${n.toFixed(1).replace('.', ',')} veces`
  return [
    {
      at: 0,
      caption: () => {
        const s = data().summary
        return s ? `Esta tienda gasta ${fmtPEN(s.money.avgMonthlyBillPEN)} al mes en luz. Vatio te explica por qué.` : 'Vatio te explica tu factura de luz.'
      },
      run: () => {
        hud().setTab('overview'); hud().setLeftOpen(true)
        selectMonth(null)
        ui().setView('building'); ui().setMetric('power'); ui().setDayType('weekday')
        ui().setHour(6.5); ui().setSpeed(BASE_SPEED * 1.3); ui().setPlaying(true)
      },
    },
    {
      at: 5.5,
      caption: () => {
        const pct = data().summary?.energy.sharePct.hvac
        return pct ? `Cada equipo brilla según lo que consume. El aire acondicionado se lleva el ${Math.round(pct)} %.` : 'Cada equipo brilla según lo que consume.'
      },
      run: () => { ui().setPlaying(false); ui().setHour(13); ui().flyTo('roof') },
    },
    {
      at: 9.5,
      caption: () => 'Un clic en un equipo y Vatio lo explica en lenguaje simple.',
      run: () => selectEquipment('chiller-1'),
    },
    {
      // «Mismo día, recibo distinto»: el mes es el eje común de todo el producto y se enlaza con el recibo de ese mes.
      at: 14.5,
      caption: () => {
        const e = edgeMonths()
        const kw = e ? hvacNightKw(e.first.month) : undefined
        return e ? `${monthLongLabel(e.first.month)}: recibo de ${fmtPEN(e.first.billPEN)}${kw !== undefined ? ` y el aire casi apagado a las 9 de la noche (${Math.round(kw)} kW)` : ''}.` : 'Elige un mes y Vatio lo enlaza con su recibo.'
      },
      run: () => {
        const e = edgeMonths()
        closeEquipment(); ui().clearHighlight(); ui().flyTo('roof'); ui().setHour(21)
        if (e) selectMonth(e.first.month)
      },
    },
    {
      at: 19,
      caption: () => {
        const e = edgeMonths()
        if (!e) return ''
        const bill = e.last.billPEN / e.first.billPEN
        const price = e.last.energyPriceUSDperMWh / e.first.energyPriceUSDperMWh
        return `${monthLongLabel(e.last.month)}: el recibo es ${ratio(bill)} mayor. El consumo casi no cambió; la energía costó ${ratio(price)} más por MWh.`
      },
      run: () => { const e = edgeMonths(); if (e) selectMonth(e.last.month) },
    },
    {
      at: 25,
      caption: () => 'Las recomendaciones, ordenadas por cuánta plata ahorran.',
      run: () => { selectMonth(null); closeEquipment(); ui().clearHighlight(); ui().flyTo('building'); ui().setHour(18.5); hud().setTab('findings') },
    },
    {
      at: 28.5,
      caption: () => 'Cada una dice qué pasa, cuánto ahorra y qué hacer.',
      run: () => { const f = sorted()[0]; if (f) showFinding(f) },
    },
    {
      at: 36.5,
      caption: () => 'Pregúntale al agente: calcula con los datos reales y te responde en soles.',
      run: () => {
        ui().openFinding(null); ui().clearHighlight(); ui().flyTo('building'); ui().setChatOpen(true)
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('vatio:ask', { detail: '¿Y si arranco los chillers 1 hora más tarde?' }))
        }, 900)
      },
    },
    {
      at: 45.5,
      caption: () => 'Y este es el diagrama unifilar que Vatio extrajo del plano, con el flujo de energía.',
      run: () => { ui().setChatOpen(false); closeEquipment(); ui().clearHighlight(); ui().setHour(19); ui().setView('unifilar') },
    },
    {
      at: 50,
      caption: () => {
        const sv = data().summary?.savings
        return sv ? `Vatio · ${sv.findingsCount} recomendaciones, ${fmtPEN(sv.annualPEN.base)} al año. Sin jerga.` : 'Vatio · tu tienda, en energía.'
      },
      // El agente enfocó el Chiller 1 al responder: se cierra su panel para el plano final.
      run: () => { selectMonth(null); ui().setView('building'); closeEquipment(); ui().clearHighlight(); ui().flyTo('building'); ui().setHour(13); hud().setTab('overview') },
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
    // Solo en modo demo: permite inspeccionar el estado desde fuera (pruebas del recorrido).
    Object.assign(window, { __vatio: { ui: useUI, hud: useHud } })
    const timers: number[] = []
    // La bienvenida se decide en el efecto del HUD (que corre después de este): se apaga en el siguiente turno.
    timers.push(window.setTimeout(() => { useHud.getState().setWelcome(false); markWelcomeSeen() }, 0))
    for (const step of buildSteps()) {
      timers.push(window.setTimeout(() => {
        step.run?.()
        if (step.caption) setCaption(step.caption())
      }, INTRO_MS + step.at * 1000))
    }
    timers.push(window.setTimeout(() => setCaption(null), INTRO_MS + TOUR_S * 1000))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [enabled, status])

  if (!enabled || !showCaptions) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[122px] z-[40] flex justify-center px-6">
      <AnimatePresence mode="wait">
        {caption && (
          <motion.div
            key={caption}
            initial={{ opacity: 0, y: -8, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="glass flex max-w-[760px] items-center gap-3 rounded-full px-5 py-3 text-[15px] font-medium text-ink"
          >
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-volt shadow-[0_0_12px_var(--color-volt)]" />
            {caption}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
