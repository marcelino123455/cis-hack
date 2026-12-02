import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { isAttentionActive } from '../../scene/attention'
import { useUI } from '../../store'
import { useDemoBannerOffset } from './AttentionHeader'
import { EDGE, LEFT_W, PANEL_TOP } from './model'
import { useHud } from './layout'

/** Chip discreto de equipos resaltados (sin leyendas de color redundantes). Se oculta en modo atención. */
export function Legend() {
  const screen = useUI((s) => s.screen)
  const view = useUI((s) => s.view)
  const attentionMode = useUI((s) => s.attentionMode)
  const selectedId = useUI((s) => s.selectedId)
  const activeFindingId = useUI((s) => s.activeFindingId)
  const ids = useUI((s) => s.highlightIds)
  const label = useUI((s) => s.highlightLabel)
  const clear = useUI((s) => s.clearHighlight)
  const leftOpen = useHud((s) => s.leftOpen)
  const demoOffset = useDemoBannerOffset()

  if (screen !== 'site' || view === 'unifilar' || ids.length === 0) return null
  if (isAttentionActive({ screen, view, attentionMode, selectedId, activeFindingId, highlightIds: ids })) return null

  const left = leftOpen ? EDGE + LEFT_W + EDGE : EDGE + 48 + EDGE
  const top = PANEL_TOP + demoOffset

  return (
    <div
      className="pointer-events-none absolute z-[25] flex items-center gap-2 transition-[left] duration-200 ease-out"
      style={{ left, top }}
    >
      <AnimatePresence>
        <motion.div
          key="hl"
          initial={{ opacity: 0, x: -8, scale: 0.96 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: -8, scale: 0.96 }}
          transition={{ duration: 0.2 }}
          className="hud-pill pointer-events-auto flex h-10 max-w-[300px] items-center gap-2 rounded-[14px] border border-[rgb(11_143_124/0.35)] bg-panel pl-3.5 pr-1.5 text-[13.5px] text-volt shadow-[0_10px_28px_-14px_rgb(31_41_46/0.18)]"
        >
          <span
            aria-hidden="true"
            className="hud-dot-live h-2 w-2 shrink-0 rounded-full bg-volt-fill ring-1 ring-volt/30"
            style={{ ['--pulse' as string]: 'rgb(11 143 124 / 0.45)' }}
          />
          <span className="min-w-0 truncate font-medium" title={label ?? undefined}>
            {label ?? `${ids.length} equipos resaltados`}
          </span>
          <button
            type="button"
            onClick={clear}
            aria-label="Quitar resaltado"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-volt/85 transition-colors hover:bg-[rgb(11_143_124/0.12)] hover:text-volt"
          >
            <X size={15} />
          </button>
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
