import { AnimatePresence, motion } from 'framer-motion'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { EDGE, LEFT_W, PANEL_TOP, useModel } from './model'
import { IconButton, Segmented, Skeleton } from './kit'
import { useHud, type LeftTab } from './layout'
import { useDemoBannerOffset } from './AttentionHeader'
import { isAttentionActive } from '../../scene/attention'
import { Overview } from './Overview'
import { FindingDetail, FindingsList } from './Findings'

export function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4 pb-6 pt-3" aria-busy="true" aria-label="Cargando datos">
      <div className="px-1">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="mt-3 h-11 w-60" />
        <Skeleton className="mt-3 h-3 w-full" />
      </div>
      <Skeleton className="h-24 w-full !rounded-[14px]" />
      <Skeleton className="h-36 w-full !rounded-[14px]" />
      <Skeleton className="h-10 w-full !rounded-[14px]" />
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
  const screen = useUI((s) => s.screen)
  const view = useUI((s) => s.view)
  const attentionMode = useUI((s) => s.attentionMode)
  const selectedId = useUI((s) => s.selectedId)
  const highlightIds = useUI((s) => s.highlightIds)
  const setPanel = useUI((s) => s.setPanel)
  const findings = useDataset((s) => s.findings)
  const status = useDataset((s) => s.status)
  const demoOffset = useDemoBannerOffset()
  const top = PANEL_TOP + demoOffset
  const attentionOn = isAttentionActive({ screen, view, attentionMode, selectedId, activeFindingId: activeId, highlightIds })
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
            aria-label="Resumen y recomendaciones"
            initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="hud-panel pointer-events-auto absolute z-[25] flex flex-col overflow-hidden rounded-[18px] border border-line bg-panel bg-none shadow-[0_18px_46px_-22px_rgb(31_41_46/0.22)]"
            style={{ left: EDGE, top, width: LEFT_W, maxWidth: `calc(100vw - ${EDGE * 2}px)`, maxHeight: `calc(100dvh - ${top + EDGE}px)` }}
          >
            <div className="flex shrink-0 items-center gap-2 px-3 pb-2.5 pt-3">
              <Segmented
                id="tab" role="tablist" ariaLabel="Secciones" fill className="flex-1"
                value={tab} onChange={changeTab}
                options={[
                  { value: 'overview', label: 'Resumen' },
                  { value: 'findings', label: (<>Recomendaciones {findings.length > 0 && <span className="num text-[13px] text-ink-3">{findings.length}</span>}</>) },
                ]}
              />
              <IconButton label="Ocultar panel" onClick={() => setOpen(false)} size={40}><PanelLeftClose size={18} /></IconButton>
            </div>
            <div className="h-px shrink-0 bg-line" />

            <div className="flex min-h-0 flex-1 flex-col">
              {loading ? (
                status === 'error' && !forced ? (
                  <p className="px-6 py-12 text-center text-[14px] text-ink-2">Cuando los datos vuelvan a cargar, aquí verás el resumen y las recomendaciones.</p>
                ) : (
                  <div key="sk" className="hud-scroll min-h-0"><PanelSkeleton /></div>
                )
              ) : tab === 'overview' ? (
                <motion.div key="ov" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className="hud-scroll min-h-0">
                  <Overview m={m} />
                </motion.div>
              ) : active ? (
                <motion.div key={`fd-${active.id}`} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }} className="flex min-h-0 flex-1 flex-col">
                  <FindingDetail finding={active} m={m} />
                </motion.div>
              ) : (
                <motion.div key="fl" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }} className="hud-scroll min-h-0">
                  <FindingsList />
                </motion.div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {!open && !attentionOn && (
          <motion.button
            key="reopen"
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Mostrar panel de resumen"
            title="Mostrar panel"
            initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}
            className="hud-pill hud-pressable pointer-events-auto absolute z-[25] grid h-11 w-11 place-items-center rounded-[14px] border border-line bg-panel text-ink-2 shadow-[0_10px_28px_-14px_rgb(31_41_46/0.18)] transition-colors hover:bg-panel-solid hover:text-ink"
            style={{ left: EDGE, top }}
          >
            <PanelLeftOpen size={18} />
          </motion.button>
        )}
      </AnimatePresence>
    </>
  )
}
