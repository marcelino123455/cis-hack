import { useEffect, useRef, type KeyboardEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight } from 'lucide-react'
import { useUI } from '../../store'
import { fmtPEN } from '../../theme'
import { AnimatedNumber } from './kit'
import { BrandMark } from './TopBar'
import { markWelcomeSeen, useHud } from './layout'
import { useModel } from './model'

export function dismissWelcome() {
  markWelcomeSeen()
  useHud.getState().setWelcome(false)
}

export function enterBuilding() {
  const ui = useUI.getState()
  dismissWelcome()
  if (!new URLSearchParams(window.location.search).has('hour')) ui.setHour(7)
  ui.setPlaying(true)
}

export function Welcome() {
  const open = useHud((s) => s.welcome)
  const m = useModel()
  const dialog = useRef<HTMLDivElement>(null)
  const enter = useRef<HTMLButtonElement>(null)
  const skip = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (open && m) dialog.current?.focus({ preventScroll: true })
  }, [open, m])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      dismissWelcome()
    } else if (event.key === 'Enter' && event.target === dialog.current) {
      event.preventDefault()
      enterBuilding()
    } else if (event.key === 'Tab') {
      const fromDialog = event.target === dialog.current
      const first = event.target === enter.current
      const last = event.target === skip.current
      if (fromDialog || (event.shiftKey ? first : last)) {
        event.preventDefault()
        if (event.shiftKey) skip.current?.focus()
        else enter.current?.focus()
      }
    }
  }

  return (
    <AnimatePresence>
      {open && m && (
        <motion.div
          key="welcome"
          ref={dialog} tabIndex={-1} onKeyDown={onKeyDown}
          role="dialog" aria-modal="true" aria-labelledby="welcome-title" aria-describedby="welcome-context"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
          className="pointer-events-auto absolute inset-0 z-50 grid place-items-center overflow-y-auto bg-bg/75 p-4 outline-none backdrop-blur-lg"
        >
          <motion.div
            initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="hud-panel my-auto w-full max-w-[490px] p-6 sm:p-8"
          >
            <div className="flex items-center gap-2.5">
              <BrandMark size={32} />
              <span className="text-[18px] font-semibold text-ink">Vatio</span>
            </div>
            <h1 id="welcome-title" className="mt-5 text-[30px] font-semibold leading-tight tracking-[-0.035em] text-ink">{m.summary.site.name}</h1>
            <p id="welcome-context" className="mt-1 text-[14px] text-ink-2">Así se traduce tu consumo de luz en gasto y ahorro.</p>

            <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="hud-card px-3.5 py-3">
                <p className="text-[13px] text-ink-2">Tu tienda gasta</p>
                <AnimatedNumber value={m.summary.money.avgMonthlyBillPEN} format={fmtPEN} className="num mt-1 block text-[29px] font-medium leading-tight tracking-[-0.045em] text-ink" />
                <p className="text-[13px] text-ink-2">al mes en luz</p>
              </div>
              <div className="hud-volt-card px-3.5 py-3">
                <p className="text-[13px] text-ink-2">Podrías ahorrar</p>
                <AnimatedNumber value={m.summary.savings.annualPEN.base} format={fmtPEN} className="num mt-1 block text-[29px] font-medium leading-tight tracking-[-0.045em] text-volt" />
                <p className="text-[13px] text-ink-2">al año</p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-4">
              <button
                ref={enter} type="button" onClick={enterBuilding}
                className="group inline-flex h-11 items-center gap-2 rounded-xl bg-volt px-4 text-[14px] font-semibold text-bg hover:brightness-105"
              >
                Ver mi tienda
                <ArrowRight size={16} aria-hidden="true" className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
              </button>
              <button ref={skip} type="button" onClick={dismissWelcome} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-1.5 text-[13px] text-ink-2 hover:text-ink">
                Saltar <span className="text-ink-3">(Esc)</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
