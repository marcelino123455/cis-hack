import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useUI } from '../store'
import { useDataset } from '../data/useDataset'
import { BASE_SPEED } from './hud/Dock'
import { closeEquipment, selectEquipment } from './hud/EquipmentPanel'
import { showFinding } from './hud/Findings'
import { markWelcomeSeen, useHud } from './hud/layout'

/**
 * Modo demo: un recorrido automático de ~55 s (+3 s de intro de la escena) para grabar el video de entrega sin depender del pulso.
 *   ?demo=1             recorrido completo con subtítulos
 *   ?demo=1&captions=0  sin subtítulos (para narrar encima)
 * Cada paso solo llama a las mismas acciones que usa la persona (reloj, clic en equipo, hallazgo, vista, chat).
 */

interface Step {
  /** Segundos desde el inicio del recorrido. */
  at: number
  caption?: string
  run?: () => void
}

const INTRO_MS = 3400 // deja terminar la cinematográfica de entrada de la escena

function buildSteps(): Step[] {
  const ui = () => useUI.getState()
  const first = () => useDataset.getState().findings[0]
  return [
    {
      at: 0,
      caption: 'Una tienda de 4 pisos, 18 medidores y 4,5 millones de lecturas.',
      run: () => {
        ui().setView('building'); ui().setMetric('power'); ui().setDayType('weekday')
        ui().setHour(6.5); ui().setSpeed(BASE_SPEED * 1.3); ui().setPlaying(true)
      },
    },
    {
      at: 8.5,
      caption: 'Cada equipo brilla según lo que consume: el aire acondicionado es casi la mitad.',
      run: () => { ui().setPlaying(false); ui().setHour(13); ui().flyTo('roof') },
    },
    {
      at: 13,
      caption: 'Un clic en un equipo y Vatio lo explica en lenguaje simple.',
      run: () => selectEquipment('chiller-1'),
    },
    {
      at: 20,
      caption: 'Cada hallazgo dice qué pasa, cuánto cuesta y qué hacer, con rango y confianza.',
      run: () => {
        closeEquipment(); ui().setHour(18.5)
        const f = first()
        if (f) showFinding(f)
      },
    },
    {
      at: 30,
      caption: 'Y el diagrama unifilar que Vatio leyó del plano, con el flujo de energía.',
      run: () => { ui().openFinding(null); ui().clearHighlight(); ui().setHour(19); ui().setView('unifilar') },
    },
    {
      at: 36,
      caption: 'Pregúntale al agente: usa los datos reales, mueve la cámara y simula el ahorro.',
      run: () => {
        ui().setView('building'); ui().flyTo('building'); ui().setChatOpen(true)
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('vatio:ask', { detail: '¿Y si arranco los chillers 1 hora más tarde?' }))
        }, 900)
      },
    },
    {
      at: 49,
      caption: 'Vatio · tu tienda, en energía.',
      // El agente enfocó el Chiller 1 al responder: se cierra su panel para el plano final.
      run: () => { ui().setChatOpen(false); closeEquipment(); ui().clearHighlight(); ui().flyTo('building'); ui().setHour(13) },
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
        if (step.caption) setCaption(step.caption)
      }, INTRO_MS + step.at * 1000))
    }
    timers.push(window.setTimeout(() => setCaption(null), INTRO_MS + 55 * 1000))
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
