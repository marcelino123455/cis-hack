import { AnimatePresence, motion } from 'framer-motion'
import { RotateCcw, WifiOff } from 'lucide-react'
import { useDataset } from '../../data/useDataset'
import { useHud } from './layout'

export function retryLoad() {
  useHud.getState().setForced(null)
  useDataset.setState({ status: 'idle', error: undefined })
  void useDataset.getState().load()
}

/** Error amable cuando no llegan los datos (la escena sigue visible detrás). */
export function ErrorState() {
  const status = useDataset((s) => s.status)
  const error = useDataset((s) => s.error)
  const forced = useHud((s) => s.forced)
  const show = status === 'error' || forced === 'error'
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="err"
          role="alert"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="pointer-events-none absolute inset-0 z-40 grid place-items-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="hud-panel pointer-events-auto w-full max-w-[420px] p-7 text-center"
            style={{ borderRadius: 24 }}
          >
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-[14px] bg-warn/12 text-warn shadow-[0_0_0_1px_rgba(255,185,56,0.3)_inset]"><WifiOff size={21} /></span>
            <h2 className="mt-5 text-[19px] font-semibold tracking-[-0.025em] text-ink">No pudimos cargar los datos</h2>
            <p className="mx-auto mt-2 max-w-[330px] text-[13.5px] leading-relaxed text-ink-2">
              Puede ser una falla momentánea de conexión con el servidor de Vatio. Tus datos no se perdieron; vuelve a intentarlo.
            </p>
            {(error || forced === 'error') && <p className="num mx-auto mt-3 max-w-[340px] truncate rounded-lg bg-black/30 px-3 py-1.5 text-[11.5px] text-ink-3" title={error}>{error ?? 'Error de ejemplo'}</p>}
            <button
              type="button" onClick={retryLoad} autoFocus
              className="mt-6 inline-flex h-11 items-center gap-2 rounded-[13px] bg-volt px-5 text-[14px] font-semibold text-[#0b1104] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_12px_30px_-12px_rgba(200,243,60,0.85)] transition-all hover:brightness-105 active:scale-[0.98]"
            >
              <RotateCcw size={15} strokeWidth={2.4} /> Reintentar
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
