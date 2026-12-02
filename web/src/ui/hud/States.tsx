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
            className="hud-panel pointer-events-auto w-full max-w-[420px] border border-line bg-panel-solid bg-none p-7 text-center shadow-[0_20px_50px_-22px_rgb(31_41_46/0.25)]"
            style={{ borderRadius: 24 }}
          >
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-[14px] border border-[rgb(180_83_9/0.28)] bg-[rgb(180_83_9/0.10)] text-warn"><WifiOff size={21} /></span>
            <h2 className="mt-5 text-[20px] font-semibold tracking-[-0.02em] text-ink">No pudimos cargar los datos</h2>
            <p className="mx-auto mt-2 max-w-[330px] text-[14px] leading-relaxed text-ink-2">
              Falla temporal de conexión con Vatio. Tus datos están seguros; vuelve a intentarlo.
            </p>
            {(error || forced === 'error') && <p className="num mx-auto mt-3 max-w-[340px] truncate rounded-lg border border-line bg-ink/[0.05] px-3 py-1.5 text-[13px] text-ink-3" title={error}>{error ?? 'Error de ejemplo'}</p>}
            <button
              type="button" onClick={retryLoad} autoFocus
              style={{ background: 'var(--gradient-zeia)' }}
              className="mt-6 inline-flex h-11 items-center gap-2 rounded-[13px] px-5 text-[14px] font-semibold text-[#0f171b] shadow-[0_8px_20px_-10px_rgb(31_41_46/0.28)] transition-all hover:brightness-95 active:scale-[0.98]"
            >
              <RotateCcw size={16} strokeWidth={2.4} /> Reintentar
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
