import { motion } from 'framer-motion'
import { BarChart3, Box, Building2, FlaskConical, Network, Sparkles, Zap } from 'lucide-react'
import { useUI } from '../../store'
import { useDataset } from '../../data/useDataset'
import { CHAT_W, EDGE, TOP_H, periodLabel } from './model'
import { Segmented, Skeleton, cx, useViewport } from './kit'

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

type Tier = 'xl' | 'lg' | 'md' | 'sm'

export function TopBar() {
  const { w } = useViewport()
  const chatOpen = useUI((s) => s.chatOpen)
  const setChatOpen = useUI((s) => s.setChatOpen)
  const view = useUI((s) => s.view)
  const setView = useUI((s) => s.setView)
  const metric = useUI((s) => s.metric)
  const setMetric = useUI((s) => s.setMetric)
  const summary = useDataset((s) => s.summary)
  const dataset = useDataset((s) => s.dataset)

  const avail = w - (chatOpen ? CHAT_W + EDGE : 0)
  const tier: Tier = avail >= 1500 ? 'xl' : avail >= 1240 ? 'lg' : avail >= 960 ? 'md' : 'sm'
  const iconOnly = tier === 'sm'

  return (
    <motion.header
      initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="pointer-events-none absolute z-20 flex items-center justify-between gap-3 transition-[right] duration-300 ease-out"
      style={{ top: EDGE, left: EDGE, right: chatOpen ? CHAT_W + EDGE * 2 : EDGE, height: TOP_H }}
    >
      {/* Marca + sede */}
      <div className="hud-pill pointer-events-auto flex h-full min-w-0 items-center gap-3 pl-2.5 pr-3.5">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          {tier !== 'sm' && <span className="text-[15px] font-semibold tracking-[-0.025em] text-ink">Vatio</span>}
        </div>
        {tier !== 'sm' && <span aria-hidden="true" className="h-4 w-px bg-line-strong" />}
        {summary ? (
          tier !== 'sm' && (
            <div className="flex min-w-0 items-center gap-2 text-[13px]">
              <Building2 size={14} className="shrink-0 text-ink-3" />
              <span className="truncate font-medium text-ink">{summary.site.name}</span>
              {tier !== 'md' && (
                <>
                  <span aria-hidden="true" className="text-ink-3">·</span>
                  <span className="num whitespace-nowrap text-[12px] text-ink-3">
                    {periodLabel(summary.site.periodStart, summary.site.periodEnd)}
                  </span>
                </>
              )}
            </div>
          )
        ) : (
          <Skeleton className="h-4 w-44" />
        )}
      </div>

      {/* Vista + métrica */}
      <div className="pointer-events-none absolute left-1/2 top-0 h-full -translate-x-1/2">
        <div className="hud-pill pointer-events-auto flex h-full items-center gap-2 px-1.5">
          <Segmented
            id="view"
            ariaLabel="Vista"
            value={view}
            onChange={setView}
            options={[
              { value: 'building', ariaLabel: 'Edificio 3D', title: 'Edificio 3D (1)', label: (<><Box size={14} />{!iconOnly && (tier === 'md' ? 'Edificio' : 'Edificio 3D')}</>) },
              { value: 'unifilar', ariaLabel: 'Diagrama unifilar', title: 'Diagrama unifilar (2)', label: (<><Network size={14} />{!iconOnly && (tier === 'md' ? 'Unifilar' : 'Diagrama unifilar')}</>) },
            ]}
          />
          {/* Enlace al tablero de BI (ruta /bi) */}
          <a href="/bi" title="Tablero de energía (BI)" aria-label="Abrir el tablero de energía"
            className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 text-[12.5px] font-medium tracking-[-0.005em] text-ink-3 transition-colors duration-150 hover:bg-white/[0.06] hover:text-ink-2">
            <BarChart3 size={14} />{!iconOnly && 'Tablero'}
          </a>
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
        </div>
      </div>

      {/* Muestra + chat */}
      <div className="pointer-events-auto flex h-full items-center gap-2.5">
        {dataset === 'sample' && (
          <span
            title="Estás viendo datos sintéticos de ejemplo, no los de la tienda real"
            className="hud-pill inline-flex h-full items-center gap-2 px-3 text-[12px] font-medium text-warn"
            style={{ borderRadius: 14 }}
          >
            <FlaskConical size={14} />
            {(tier === 'xl' || tier === 'lg') && 'Datos de muestra'}
          </span>
        )}
        <button
          type="button"
          onClick={() => setChatOpen(!chatOpen)}
          aria-pressed={chatOpen}
          title="Pregúntale a Vatio ( / )"
          className={cx(
            'group relative inline-flex h-full items-center gap-2 overflow-hidden rounded-[14px] px-3.5 text-[13px] font-semibold tracking-[-0.01em] transition-all duration-200 active:scale-[0.97]',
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
          {tier === 'xl' || tier === 'lg' ? 'Pregúntale a Vatio' : tier === 'md' ? 'Preguntar' : <span className="sr-only">Pregúntale a Vatio</span>}
          {(tier === 'xl' || tier === 'lg') && !chatOpen && <span className="kbd !bg-black/10 !text-[#0b1104]/70 !shadow-[0_0_0_1px_rgba(0,0,0,0.18)_inset]">/</span>}
        </button>
      </div>
    </motion.header>
  )
}
