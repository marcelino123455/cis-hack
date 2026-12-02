import { motion } from 'framer-motion'
import { ArrowLeft, BarChart3, Box, MapPin, Network, Sparkles, Zap } from 'lucide-react'
import { monthLongLabel } from '@shared/months'
import { siteById } from '@shared/sites'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { hrefToBi } from '../../nav'
import { CHAT_W, EDGE, TOP_H } from './model'
import { Segmented, Skeleton, cx, useViewport } from './kit'
import { useHud } from './layout'
import { VoiceButton } from '../../voice/VoiceButton'

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="relative grid shrink-0 place-items-center rounded-[9px] shadow-[0_0_26px_-6px_rgba(200,243,60,0.7),0_0_0_1px_rgba(255,255,255,0.25)_inset]"
      style={{ width: size, height: size, background: 'linear-gradient(145deg, #dcfc62 0%, #b3de24 55%, #93bd14 100%)' }}
    >
      <Zap size={Math.round(size * 0.58)} strokeWidth={2.4} className="fill-[#0b1104] text-[#0b1104]" />
    </span>
  )
}

type Tier = 'lg' | 'md' | 'sm'

export function TopBar() {
  const { w } = useViewport()
  const screen = useUI((s) => s.screen)
  const siteId = useUI((s) => s.siteId)
  const showPortfolio = useUI((s) => s.showPortfolio)
  const chatOpen = useUI((s) => s.chatOpen)
  const setChatOpen = useUI((s) => s.setChatOpen)
  const view = useUI((s) => s.view)
  const setView = useUI((s) => s.setView)
  const month = useUI((s) => s.month)
  const metric = useUI((s) => s.metric)
  const setMetric = useUI((s) => s.setMetric)
  const advanced = useHud((s) => s.advanced)
  const summary = useDataset((s) => s.summary)
  const dataset = useDataset((s) => s.dataset)

  const onMap = screen === 'map'
  const site = siteById(siteId)
  const avail = w - (chatOpen ? CHAT_W + EDGE : 0)
  const lgMin = advanced ? 1200 : 1040
  const mdMin = advanced ? 960 : 780
  const tier: Tier = avail >= lgMin ? 'lg' : avail >= mdMin ? 'md' : 'sm'
  const iconOnly = tier === 'sm'

  const onViewChange = (next: 'building' | 'unifilar' | 'bi') => {
    if (next === 'bi') {
      const ui = useUI.getState()
      window.location.assign(hrefToBi({ siteId: ui.siteId, month: ui.month, equipmentId: ui.selectedId, dayType: ui.dayType }))
      return
    }
    setView(next)
  }

  return (
    <motion.header
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
      className="pointer-events-none absolute z-20 flex items-center justify-between gap-2.5 transition-[right] duration-250 ease-out"
      style={{ top: EDGE, left: EDGE, right: chatOpen ? CHAT_W + EDGE * 2 : EDGE, height: TOP_H }}
    >
      {/* 1. Izquierda: en mapa = marca + «Mis tiendas» · en tienda = «← Todas mis tiendas» + nombre de la tienda */}
      {onMap ? (
        <div className="hud-pill pointer-events-auto flex h-full min-w-0 items-center gap-2.5 pl-2.5 pr-3.5">
          <div className="flex shrink-0 items-center gap-2">
            <BrandMark />
            <span className="text-[15px] font-semibold tracking-[-0.025em] text-ink">Vatio</span>
          </div>
          <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line-strong" />
          <div className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-ink-2">
            <MapPin size={14} className="shrink-0 text-volt" aria-hidden="true" />
            <span className="truncate">Mis tiendas</span>
          </div>
        </div>
      ) : (
        <div
          className={cx(
            'hud-pill pointer-events-auto flex h-full min-w-0 items-center gap-2 pl-1.5 pr-3',
            tier === 'lg' ? 'max-w-[calc(50%-180px)]' : tier === 'md' ? 'max-w-[calc(50%-145px)]' : 'max-w-[calc(50%-78px)]',
          )}
        >
          <button
            type="button"
            onClick={() => showPortfolio()}
            aria-label="Volver a todas mis tiendas"
            title="Todas mis tiendas (Esc)"
            className="hud-pressable inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] bg-white/[0.06] px-2.5 text-[12.5px] font-medium text-ink transition-colors hover:bg-white/[0.12]"
          >
            <ArrowLeft size={14} className="shrink-0" aria-hidden="true" />
            {tier === 'lg' ? <span>Todas mis tiendas</span> : tier === 'md' ? <span>Tiendas</span> : <span className="sr-only">Todas mis tiendas</span>}
          </button>

          {tier !== 'sm' && <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line-strong" />}

          {site || summary ? (
            <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
              {tier === 'lg' && <BrandMark size={22} />}
              {w >= 520 && (
                <span
                  className="min-w-0 truncate font-medium text-ink"
                  title={site?.name ?? summary?.site.name}
                >
                  {tier === 'sm' ? (site?.short ?? summary?.site.name) : (site?.name ?? summary?.site.name)}
                </span>
              )}
              {month && tier !== 'sm' && (
                <span
                  className="inline-flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium text-ink-2"
                  title={`Viendo ${monthLongLabel(month).toLowerCase()}`}
                >
                  <span aria-hidden="true" className="text-ink-3">·</span>
                  <span>{monthLongLabel(month)}</span>
                </span>
              )}
              {dataset === 'sample' && (
                <span
                  role="status"
                  aria-label="Datos de muestra anonimizados"
                  title="Estás viendo datos de muestra anonimizados"
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                >
                  <span className="h-2 w-2 rounded-full bg-warn/85 shadow-[0_0_8px_rgba(255,185,56,0.6)]" />
                </span>
              )}
            </div>
          ) : (
            <Skeleton className="h-4 w-24" />
          )}
        </div>
      )}

      {/* 2. Selector de vista (solo dentro de una tienda): Edificio 3D · Diagrama · Tablero */}
      {!onMap && (
        <div className="pointer-events-none absolute left-1/2 top-0 h-full -translate-x-1/2">
          <div className="hud-pill pointer-events-auto flex h-full items-center gap-2 px-1.5">
            <Segmented<'building' | 'unifilar' | 'bi'>
              id="view"
              ariaLabel="Vista"
              value={view}
              onChange={onViewChange}
              options={[
                {
                  value: 'building',
                  ariaLabel: 'Edificio 3D',
                  title: 'Edificio 3D (1)',
                  label: (
                    <>
                      <Box size={14} />
                      {!iconOnly && (tier === 'md' ? 'Edificio' : 'Edificio 3D')}
                    </>
                  ),
                },
                {
                  value: 'unifilar',
                  ariaLabel: 'Diagrama',
                  title: 'Diagrama eléctrico (2)',
                  label: (
                    <>
                      <Network size={14} />
                      {!iconOnly && 'Diagrama'}
                    </>
                  ),
                },
                {
                  value: 'bi',
                  ariaLabel: 'Tablero',
                  title: 'Tablero de energía',
                  label: (
                    <>
                      <BarChart3 size={14} />
                      {!iconOnly && 'Tablero'}
                    </>
                  ),
                },
              ]}
            />
            {advanced && (
              <>
                <span aria-hidden="true" className="h-4 w-px bg-line-strong" />
                <Segmented
                  id="metric"
                  ariaLabel="Qué mostrar en el edificio"
                  value={metric}
                  onChange={setMetric}
                  options={[
                    { value: 'power', title: 'Colorear por potencia (kW)', label: iconOnly ? 'kW' : 'Potencia' },
                    { value: 'cost', title: 'Colorear por costo (S/)', label: iconOnly ? 'S/' : 'Costo' },
                  ]}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* 3. Hablar + Pregúntale a Vatio */}
      <div className="pointer-events-auto flex h-full items-center gap-2">
        <VoiceButton compact={onMap ? w < 460 : iconOnly} />
        <button
          type="button"
          onClick={() => setChatOpen(!chatOpen)}
          aria-pressed={chatOpen}
          title="Pregúntale a Vatio ( / )"
          className={cx(
            'group relative inline-flex h-full items-center gap-2 overflow-hidden rounded-[14px] px-3.5 text-[13px] font-semibold tracking-[-0.01em] transition-[transform,background-color,box-shadow,filter] duration-150 active:scale-[0.97]',
            chatOpen
              ? 'bg-volt/12 text-volt shadow-[0_0_0_1px_rgba(200,243,60,0.4)_inset]'
              : 'bg-volt text-[#0b1104] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_10px_28px_-10px_rgba(200,243,60,0.75)] hover:brightness-105',
          )}
        >
          {!chatOpen && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/45 to-transparent opacity-0 group-hover:opacity-100 group-hover:[animation:hud-sweep_0.9s_ease-out]"
            />
          )}
          <Sparkles size={15} strokeWidth={2.2} />
          {onMap
            ? (w >= 620 ? 'Pregúntale a Vatio' : w >= 420 ? 'Preguntar' : <span className="sr-only">Pregúntale a Vatio</span>)
            : (tier === 'lg' ? 'Pregúntale a Vatio' : tier === 'md' ? 'Preguntar' : <span className="sr-only">Pregúntale a Vatio</span>)}
        </button>
      </div>
    </motion.header>
  )
}
