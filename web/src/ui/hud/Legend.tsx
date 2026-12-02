import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useUI } from '../../store'
import { HEAT_STOPS } from '../../theme'
import { EDGE, LEFT_W, PANEL_TOP } from './model'
import { useHud } from './layout'

const GRADIENT = `linear-gradient(90deg, ${HEAT_STOPS.map(([t, c]) => `${c} ${Math.round(t * 100)}%`).join(', ')})`

/** Leyenda de la rampa de color + chip de lo que está resaltado en el edificio. */
export function Legend() {
  const metric = useUI((s) => s.metric)
  const view = useUI((s) => s.view)
  const ids = useUI((s) => s.highlightIds)
  const label = useUI((s) => s.highlightLabel)
  const clear = useUI((s) => s.clearHighlight)
  const leftOpen = useHud((s) => s.leftOpen)
  const left = leftOpen ? EDGE + LEFT_W + EDGE : EDGE + 44 + EDGE
  if (view === 'unifilar') return null   // el diagrama dibuja su propia leyenda y chip de resaltado

  return (
    <div
      className="pointer-events-none absolute z-[25] flex items-center gap-2 transition-[left] duration-300 ease-out"
      style={{ left, top: PANEL_TOP }}
    >
      <div className="hud-pill pointer-events-auto flex h-9 items-center gap-3 px-3.5" aria-label="Leyenda de colores">
        <span className="text-[11.5px] font-medium text-ink-2">{metric === 'cost' ? 'Costo por hora' : 'Consumo del equipo'}</span>
        <div className="flex items-center gap-2">
          <span className="text-[10.5px] text-ink-3">bajo</span>
          <span className="h-[6px] w-[92px] rounded-full" style={{ background: GRADIENT, boxShadow: '0 0 0 1px rgb(255 255 255 / 0.12) inset' }} />
          <span className="text-[10.5px] text-ink-3">alto</span>
        </div>
      </div>
      <AnimatePresence>
        {ids.length > 0 && (
          <motion.div
            key="hl"
            initial={{ opacity: 0, x: -8, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: -8, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            className="hud-pill pointer-events-auto flex h-9 max-w-[320px] items-center gap-2 pl-3 pr-1.5 text-[12px] text-volt"
            style={{ boxShadow: '0 0 0 1px rgb(200 243 60 / 0.35) inset, 0 14px 34px -14px rgb(0 0 0 / 0.8)' }}
          >
            <span aria-hidden="true" className="hud-dot-live h-1.5 w-1.5 shrink-0 rounded-full bg-volt" style={{ ['--pulse' as string]: 'rgb(200 243 60 / 0.6)' }} />
            <span className="min-w-0 truncate font-medium" title={label ?? undefined}>{label ?? `${ids.length} equipos resaltados`}</span>
            <button type="button" onClick={clear} aria-label="Quitar resaltado" title="Quitar resaltado" className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-volt/80 transition-colors hover:bg-volt/15 hover:text-volt"><X size={13} /></button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
