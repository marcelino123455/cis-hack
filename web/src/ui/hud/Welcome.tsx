import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, FlaskConical } from 'lucide-react'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { fmtNum } from '../../theme'
import { AnimatedNumber } from './kit'
import { BrandMark } from './TopBar'
import { markWelcomeSeen, useHud } from './layout'
import { fmtPct, useModel } from './model'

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
  const sample = useDataset((s) => s.dataset) === 'sample'
  const dialog = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); enterBuilding() }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismissWelcome() }
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [open])
  useEffect(() => { if (open && m) dialog.current?.focus({ preventScroll: true }) }, [open, m])

  const stats = m
    ? [
        { key: 'bill', node: <><span className="mr-[0.16em] text-[0.55em] font-normal text-ink-3">S/</span><AnimatedNumber value={m.summary.money.avgMonthlyBillPEN} format={(n) => fmtNum(Math.round(n))} /></>, label: 'de gasto en luz cada mes, en promedio', tone: 'text-ink' },
        { key: 'save', node: <><span className="mr-[0.16em] text-[0.55em] font-normal text-volt/60">S/</span><AnimatedNumber value={m.summary.savings.annualPEN.base} format={(n) => fmtNum(Math.round(n))} /></>, label: 'de ahorro posible al año', tone: 'text-volt' },
        { key: 'closed', node: <><AnimatedNumber value={m.summary.energy.closedHoursPct} format={(n) => fmtNum(Math.round(n))} /><span className="ml-0.5 text-[0.55em] font-normal text-warn/70">%</span></>, label: 'de la energía se gasta con la tienda cerrada', tone: 'text-warn' },
      ]
    : []

  return (
    <AnimatePresence>
      {open && m && (
        <motion.div
          key="welcome"
          ref={dialog} tabIndex={-1}
          role="dialog" aria-modal="true" aria-labelledby="welcome-title"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}
          className="pointer-events-auto absolute inset-0 z-50 grid place-items-center overflow-y-auto p-4 outline-none"
          style={{ background: 'radial-gradient(70% 60% at 50% 38%, rgb(8 12 18 / 0.55), rgb(4 6 10 / 0.86))', backdropFilter: 'blur(14px) saturate(120%)', WebkitBackdropFilter: 'blur(14px) saturate(120%)' }}
        >
          <motion.div
            initial={{ opacity: 0, y: 22, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10, scale: 0.985 }}
            transition={{ duration: 0.5, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="hud-panel relative my-auto w-full max-w-[580px] overflow-hidden p-8 sm:p-9"
            style={{ borderRadius: 26 }}
          >
            <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-28 h-72 w-72 rounded-full bg-volt/[0.11] blur-3xl" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-volt/50 to-transparent" />

            <div className="relative flex items-center gap-3">
              <BrandMark size={38} />
              <span className="text-[20px] font-semibold tracking-[-0.03em] text-ink">Vatio</span>
              {sample && (
                <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-warn/10 px-2.5 py-1 text-[11px] font-medium text-warn shadow-[0_0_0_1px_rgba(255,185,56,0.25)_inset]">
                  <FlaskConical size={12} /> Datos de muestra
                </span>
              )}
            </div>

            <h1 id="welcome-title" className="relative mt-7 text-[34px] font-semibold leading-[1.06] tracking-[-0.04em] text-ink sm:text-[40px]">
              Tu tienda,<br /><span className="text-volt">en energía.</span>
            </h1>
            <p className="relative mt-4 max-w-[470px] text-[15px] leading-[1.6] text-ink-2">
              Vatio lee el diagrama eléctrico, el consumo minuto a minuto y los recibos de <span className="font-medium text-ink">{m.summary.site.name}</span>, y te explica —sin jerga— dónde se va la plata y qué hacer para ahorrarla.
            </p>

            <div className="relative mt-7 grid grid-cols-3 gap-2.5">
              {stats.map((s, i) => (
                <motion.div
                  key={s.key}
                  initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 + i * 0.09, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                  className="hud-card px-3.5 py-3.5"
                >
                  <div className={`num whitespace-nowrap text-[27px] font-medium leading-none tracking-[-0.04em] ${s.tone}`}>{s.node}</div>
                  <div className="mt-2 text-[12px] leading-snug text-ink-3">{s.label}</div>
                </motion.div>
              ))}
            </div>

            <div className="relative mt-8 flex items-center gap-4">
              <button
                type="button" onClick={enterBuilding}
                className="group inline-flex h-12 items-center gap-2.5 rounded-[14px] bg-volt px-6 text-[14.5px] font-semibold tracking-[-0.01em] text-[#0b1104] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_14px_36px_-12px_rgba(200,243,60,0.85)] transition-all hover:brightness-105 active:scale-[0.98]"
              >
                Entrar al edificio
                <ArrowRight size={17} strokeWidth={2.4} className="transition-transform group-hover:translate-x-0.5" />
              </button>
              <button type="button" onClick={dismissWelcome} className="inline-flex items-center gap-2 text-[12.5px] text-ink-3 transition-colors hover:text-ink-2">
                Saltar <span className="kbd">Esc</span>
              </button>
            </div>
            <p className="relative mt-5 text-[11.5px] leading-snug text-ink-3">
              Lo medido explica ≈ {fmtPct(m.summary.energy.coverageVsBillPct, 0)} de lo que factura la concesionaria; te lo decimos siempre con claridad.
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
