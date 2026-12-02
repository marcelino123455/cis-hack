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

export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="relative grid shrink-0 place-items-center rounded-[10px] shadow-[0_4px_12px_-4px_rgb(31_41_46/0.18)]"
      style={{ width: size, height: size, background: 'var(--gradient-zeia)' }}
    >
      <Zap size={Math.round(size * 0.56)} strokeWidth={2.4} className="fill-[#0f171b] text-[#0f171b]" />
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
      {/* 1. Izquierda: en mapa = marca + «Mis tiendas» · en tienda = «← Tiendas» + nombre de la tienda */}
      {onMap ? (
        <div className="hud-pill pointer-events-auto flex h-full min-w-0 items-center gap-3 rounded-[14px] border border-line bg-panel pl-2.5 pr-4 shadow-[0_10px_28px_-14px_rgb(31_41_46/0.18)]">
          <div className="flex shrink-0 items-center gap-2">
            <BrandMark />
            <span className="text-[16px] font-semibold tracking-[-0.02em] text-ink">Vatio</span>
          </div>
          <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line-strong" />
          <div className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium text-ink-2">
            <MapPin size={15} className="shrink-0 text-volt" aria-hidden="true" />
            <span className="truncate">Mis tiendas</span>
          </div>
        </div>
      ) : (
        <div
          className={cx(
            'hud-pill pointer-events-auto flex h-full min-w-0 items-center gap-2 rounded-[14px] border border-line bg-panel pl-1.5 pr-3.5 shadow-[0_10px_28px_-14px_rgb(31_41_46/0.18)]',
            tier === 'lg' ? 'max-w-[calc(50%-210px)]' : tier === 'md' ? 'max-w-[calc(50%-165px)]' : 'max-w-[calc(50%-86px)]',
          )}
        >
          <button
            type="button"
            onClick={() => showPortfolio()}
            aria-label="Volver a todas mis tiendas"
            className="hud-pressable inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[11px] bg-ink/[0.06] px-3 text-[14px] font-medium text-ink transition-colors hover:bg-ink/[0.11]"
          >
            <ArrowLeft size={16} className="shrink-0" aria-hidden="true" />
            {tier === 'lg' ? <span>Mis tiendas</span> : tier === 'md' ? <span>Tiendas</span> : <span className="sr-only">Mis tiendas</span>}
          </button>

          {tier !== 'sm' && <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line-strong" />}

          {site || summary ? (
            <div className="flex min-w-0 items-center gap-2 text-[14px]">
              {tier === 'lg' && <BrandMark size={24} />}
              {w >= 520 && (
                <span
                  className="min-w-0 truncate font-medium text-ink"
                  title={site?.name ?? summary?.site.name}
                >
                  {tier === 'sm' ? (site?.short ?? summary?.site.name) : (site?.name ?? summary?.site.name)}
                </span>
              )}
              {month && tier !== 'sm' && (
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[14px] font-medium text-ink-2">
                  <span aria-hidden="true" className="text-ink-3">·</span>
                  <span>{monthLongLabel(month)}</span>
                </span>
              )}
              {dataset === 'sample' && (
                <span
                  role="status"
                  aria-label="Datos de muestra"
                  title="Datos de muestra"
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-warn" />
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
          <div className="hud-pill pointer-events-auto flex h-full items-center gap-2 rounded-[14px] border border-line bg-panel px-1 shadow-[0_10px_28px_-14px_rgb(31_41_46/0.18)]">
            <Segmented<'building' | 'unifilar' | 'bi'>
              id="view"
              ariaLabel="Vista"
              value={view}
              onChange={onViewChange}
              options={[
                {
                  value: 'building',
                  ariaLabel: 'Edificio 3D',
                  label: (
                    <>
                      <Box size={15} />
                      {!iconOnly && (tier === 'md' ? 'Edificio' : 'Edificio 3D')}
                    </>
                  ),
                },
                {
                  value: 'unifilar',
                  ariaLabel: 'Diagrama',
                  label: (
                    <>
                      <Network size={15} />
                      {!iconOnly && 'Diagrama'}
                    </>
                  ),
                },
                {
                  value: 'bi',
                  ariaLabel: 'Tablero',
                  label: (
                    <>
                      <BarChart3 size={15} />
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
                    { value: 'power', label: iconOnly ? 'Uso' : 'Consumo' },
                    { value: 'cost', label: iconOnly ? 'S/' : 'Costo' },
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
          style={chatOpen ? undefined : { background: 'var(--gradient-zeia)' }}
          className={cx(
            'group relative inline-flex h-full min-h-[44px] items-center gap-2 overflow-hidden rounded-[14px] px-4 text-[14px] font-semibold tracking-[-0.01em] transition-[transform,background-color,box-shadow,filter] duration-150 active:scale-[0.97]',
            chatOpen
              ? 'border border-[rgb(11_143_124/0.35)] bg-[rgb(11_143_124/0.10)] text-volt'
              : 'text-[#0f171b] shadow-[0_8px_20px_-10px_rgb(31_41_46/0.28)] hover:brightness-95',
          )}
        >
          {!chatOpen && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/45 to-transparent opacity-0 group-hover:opacity-100 group-hover:[animation:hud-sweep_0.9s_ease-out]"
            />
          )}
          <Sparkles size={16} strokeWidth={2.2} />
          {onMap
            ? (w >= 620 ? 'Pregúntale a Vatio' : w >= 420 ? 'Preguntar' : <span className="sr-only">Pregúntale a Vatio</span>)
            : (tier === 'lg' ? 'Pregúntale a Vatio' : tier === 'md' ? 'Preguntar' : <span className="sr-only">Pregúntale a Vatio</span>)}
        </button>
      </div>
    </motion.header>
  )
}
