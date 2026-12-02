import { AnimatePresence, motion } from 'framer-motion'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { EDGE, LEFT_W, PANEL_TOP, useModel } from './model'
import { IconButton, Segmented, Skeleton } from './kit'
import { useHud, type LeftTab } from './layout'
import { Overview } from './Overview'
import { FindingDetail, FindingsList } from './Findings'

export function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4 pb-6 pt-3" aria-busy="true" aria-label="Cargando datos">
      <div className="px-1">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="mt-3 h-11 w-60" />
        <Skeleton className="mt-3 h-3 w-full" />
        <Skeleton className="mt-5 h-14 w-full" />
      </div>
      <Skeleton className="h-[188px] w-full !rounded-[14px]" />
      <Skeleton className="h-[148px] w-full !rounded-[14px]" />
      <Skeleton className="h-[120px] w-full !rounded-[14px]" />
    </div>
  )
}

export function LeftPanel() {
  const m = useModel()
  const forced = useHud((s) => s.forced)
  const open = useHud((s) => s.leftOpen)
  const setOpen = useHud((s) => s.setLeftOpen)
  const tab = useHud((s) => s.tab)
  const setTab = useHud((s) => s.setTab)
  const activeId = useUI((s) => s.activeFindingId)
  const setPanel = useUI((s) => s.setPanel)
  const findings = useDataset((s) => s.findings)
  const status = useDataset((s) => s.status)
  const active = activeId ? findings.find((f) => f.id === activeId) : undefined
  const loading = !m || forced === 'loading'

  const changeTab = (t: LeftTab) => {
    setTab(t)
    if (!useUI.getState().selectedId) setPanel(t)
  }

  return (
    <>
      <AnimatePresence initial={false}>
        {open && (
          <motion.aside
            key="left"
            aria-label="Resumen y hallazgos"
            initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="hud-panel pointer-events-auto absolute z-[25] flex flex-col overflow-hidden"
            style={{ left: EDGE, top: PANEL_TOP, bottom: EDGE, width: LEFT_W }}
          >
            <div className="flex shrink-0 items-center gap-2 px-3 pb-2.5 pt-3">
              <Segmented
                id="tab" role="tablist" ariaLabel="Secciones" fill className="flex-1"
                value={tab} onChange={changeTab}
                options={[
                  { value: 'overview', label: 'Resumen' },
                  { value: 'findings', label: (<>Hallazgos {findings.length > 0 && <span className="num rounded-full bg-white/[0.09] px-1.5 text-[10.5px] leading-[16px] text-ink-2">{findings.length}</span>}</>) },
                ]}
              />
              <IconButton label="Ocultar panel" onClick={() => setOpen(false)} size={30}><PanelLeftClose size={16} /></IconButton>
            </div>
            <div className="h-px shrink-0 bg-gradient-to-r from-transparent via-white/10 to-transparent" />

            <div className="relative min-h-0 flex-1">
              {loading ? (
                status === 'error' && !forced ? (
                  <div key="sk" className="absolute inset-0 grid place-items-center px-8 text-center text-[12.5px] leading-relaxed text-ink-3">Cuando los datos vuelvan a cargar, aquí verás el resumen y los hallazgos.</div>
                ) : (
                  <div key="sk" className="hud-scroll absolute inset-0"><PanelSkeleton /></div>
                )
              ) : tab === 'overview' ? (
                <motion.div key="ov" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className="hud-scroll absolute inset-0">
                  <Overview m={m} />
                </motion.div>
              ) : active ? (
                <motion.div key={`fd-${active.id}`} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }} className="absolute inset-0">
                  <FindingDetail finding={active} m={m} />
                </motion.div>
              ) : (
                <motion.div key="fl" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }} className="hud-scroll absolute inset-0">
                  <FindingsList />
                </motion.div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {!open && (
          <motion.button
            key="reopen"
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Mostrar panel de resumen"
            title="Mostrar panel"
            initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}
            className="hud-pill pointer-events-auto absolute z-[25] grid h-11 w-11 place-items-center text-ink-2 transition-colors hover:text-ink"
            style={{ left: EDGE, top: PANEL_TOP }}
          >
            <PanelLeftOpen size={18} />
          </motion.button>
        )}
      </AnimatePresence>
    </>
  )
}
