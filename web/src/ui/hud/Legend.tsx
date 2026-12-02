import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useUI } from '../../store'
import { HEAT_STOPS } from '../../theme'
import { EDGE, LEFT_W, PANEL_TOP } from './model'
import { useHud } from './layout'

const GRADIENT = `linear-gradient(90deg, ${HEAT_STOPS.map(([t, c]) => `${c} ${Math.round(t * 100)}%`).join(', ')})`

/** Leyenda mínima de la rampa de color + chip discreto de equipos resaltados. */
export function Legend() {
  const metric = useUI((s) => s.metric)
  const view = useUI((s) => s.view)
  const ids = useUI((s) => s.highlightIds)
  const label = useUI((s) => s.highlightLabel)
  const clear = useUI((s) => s.clearHighlight)
  const leftOpen = useHud((s) => s.leftOpen)
  const left = leftOpen ? EDGE + LEFT_W + EDGE : EDGE + 44 + EDGE
  if (view === 'unifilar') return null

  return (
    <div
      className="pointer-events-none absolute z-[25] flex items-center gap-2 transition-[left] duration-300 ease-out"
      style={{ left, top: PANEL_TOP }}
    >
      <div
        className="hud-pill pointer-events-auto flex h-7 items-center gap-2 px-2.5 opacity-85 transition-opacity hover:opacity-100"
        aria-label={metric === 'cost' ? 'Escala de costo: bajo a alto' : 'Escala de consumo: bajo a alto'}
        title={metric === 'cost' ? 'Color según costo por hora (bajo a alto)' : 'Color según consumo actual (bajo a alto)'}
      >
        <span className="text-[10.5px] text-ink-3">bajo</span>
        <span
          aria-hidden="true"
          className="h-[5px] w-[64px] rounded-full"
          style={{ background: GRADIENT, boxShadow: '0 0 0 1px rgb(255 255 255 / 0.12) inset' }}
        />
        <span className="text-[10.5px] text-ink-3">alto</span>
      </div>

      <AnimatePresence>
        {ids.length > 0 && (
          <motion.div
            key="hl"
            initial={{ opacity: 0, x: -8, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -8, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="hud-pill pointer-events-auto flex h-7 max-w-[280px] items-center gap-1.5 pl-2.5 pr-1 text-[11.5px] text-volt"
            style={{ boxShadow: '0 0 0 1px rgb(200 243 60 / 0.35) inset, 0 12px 28px -12px rgb(0 0 0 / 0.8)' }}
          >
            <span
              aria-hidden="true"
              className="hud-dot-live h-1.5 w-1.5 shrink-0 rounded-full bg-volt"
              style={{ ['--pulse' as string]: 'rgb(200 243 60 / 0.6)' }}
            />
            <span className="min-w-0 truncate font-medium" title={label ?? undefined}>
              {label ?? `${ids.length} equipos resaltados`}
            </span>
            <button
              type="button"
              onClick={clear}
              aria-label="Quitar resaltado"
              title="Quitar resaltado"
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-volt/80 transition-colors hover:bg-volt/15 hover:text-volt"
            >
              <X size={12} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
