/**
 * Encabezado ligero del «modo atención» y aviso permanente para tiendas de demostración.
 *
 * Principios HCI:
 *  - Diseño minimalista (Nielsen): frase de 1 línea en lugar de un panel pesado.
 *  - Honestidad y visibilidad del estado del sistema: aviso permanente en tiendas con `connected: false`.
 *  - Control y libertad: conmutador de 1 clic entre «modo atención» y «Ver todo el edificio».
 */
import { useEffect, useRef } from 'react'
import { Eye, Info, ListChecks, Target } from 'lucide-react'
import { siteById } from '@shared/sites'
import { useDataset } from '../../data/useDataset'
import { isAttentionActive } from '../../scene/attention'
import { useUI } from '../../store'
import { fmtPEN } from '../../theme'
import { AnimatedNumber, cx, useViewport } from './kit'
import { useHud } from './layout'
import { EDGE, PANEL_TOP } from './model'

/** Desplazamiento vertical extra (px) cuando la tienda abierta muestra el aviso de demostración. */
export const DEMO_BANNER_OFFSET = 38

export function useDemoBannerOffset(): number {
  const screen = useUI((s) => s.screen)
  const siteId = useUI((s) => s.siteId)
  if (screen !== 'site') return 0
  const site = siteById(siteId)
  return site && !site.connected ? DEMO_BANNER_OFFSET : 0
}

/** Franja permanente para tiendas sin medidores conectados (nunca se oculta). */
export function DemoSiteBanner() {
  const screen = useUI((s) => s.screen)
  const siteId = useUI((s) => s.siteId)
  const { w } = useViewport()
  if (screen !== 'site') return null
  const site = siteById(siteId)
  if (!site || site.connected) return null
  const compact = w < 640

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 z-[28] flex justify-center px-4"
      style={{ top: PANEL_TOP - 2 }}
    >
      <div
        className="pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-full bg-[#14171f]/90 px-3 py-1 text-[12px] font-medium text-ink shadow-[0_0_0_1px_rgba(255,185,56,0.38)_inset,0_10px_28px_-12px_rgba(0,0,0,0.85)] backdrop-blur-xl"
      >
        <Info size={14} className="shrink-0 text-warn" aria-hidden="true" />
        <span className="min-w-0 truncate">
          <strong className="font-semibold text-warn">Tienda de demostración</strong>
          {compact
            ? ' · maqueta y cifras de ejemplo'
            : ' · mostramos la maqueta y las cifras de la tienda piloto como ejemplo'}
        </span>
      </div>
    </div>
  )
}

/** Frase de encabezado en modo atención + botón para alternar con «Ver todo el edificio». */
export function AttentionHeader() {
  const screen = useUI((s) => s.screen)
  const siteId = useUI((s) => s.siteId)
  const view = useUI((s) => s.view)
  const attentionMode = useUI((s) => s.attentionMode)
  const selectedId = useUI((s) => s.selectedId)
  const activeFindingId = useUI((s) => s.activeFindingId)
  const highlightIds = useUI((s) => s.highlightIds)
  const setAttentionMode = useUI((s) => s.setAttentionMode)
  const leftOpen = useHud((s) => s.leftOpen)
  const setLeftOpen = useHud((s) => s.setLeftOpen)
  const setTab = useHud((s) => s.setTab)
  const summary = useDataset((s) => s.summary)
  const findingsCount = useDataset((s) => s.findings.length)
  const demoOffset = useDemoBannerOffset()
  const { w } = useViewport()

  // Control y libertad: al salir de un detalle (Esc, «Volver a la tienda», cerrar el equipo) la cámara regresa a la vista general,
  // para que las 3 etiquetas rojas vuelvan a quedar a la vista. Solo cuando de verdad había algo abierto (no al entrar a la tienda).
  const hasFocus = selectedId !== null || activeFindingId !== null || highlightIds.length > 0
  const prevFocus = useRef(false)
  const returnPending = useRef(false)
  useEffect(() => {
    if (prevFocus.current && !hasFocus) returnPending.current = true
    prevFocus.current = hasFocus
    if (screen !== 'site') returnPending.current = false
    // El modo atención se reactiva un instante después de cerrar el detalle: por eso el regreso queda «pendiente» hasta ese momento.
    if (returnPending.current && !hasFocus && screen === 'site' && view === 'building' && attentionMode) {
      returnPending.current = false
      useUI.getState().flyTo('building')
    }
  }, [screen, view, attentionMode, hasFocus])

  if (screen !== 'site' || view !== 'building' || leftOpen) return null

  const attentionOn = isAttentionActive({ screen, view, attentionMode, selectedId, activeFindingId, highlightIds })
  const site = siteById(siteId)
  // En escritorio ancho (≥ 1100 px), el aviso de demostración va centrado bajo el selector y no cruza con el encabezado izquierdo.
  const top = PANEL_TOP + (w < 1100 ? demoOffset : 0)

  // En modo exploración (tras tocar «Ver todo el edificio»), botón discreto para volver a los focos rojos.
  if (!attentionOn) {
    if (selectedId || activeFindingId || highlightIds.length > 0) return null
    return (
      <div
        className="pointer-events-none absolute z-[26] flex items-center gap-2"
        style={{ left: EDGE + 52, top }}
      >
        <button
          type="button"
          onClick={() => setAttentionMode(true)}
          className="hud-pill hud-pressable pointer-events-auto inline-flex h-11 items-center gap-2 px-3.5 text-[12.5px] font-medium text-ink hover:bg-white/[0.08]"
          title="Resaltar solo los 3 principales focos de pérdida"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#ff4d4d] shadow-[0_0_10px_#ff4d4d]" aria-hidden="true" />
          <Target size={14} className="shrink-0 text-[#ff7a7a]" aria-hidden="true" />
          <span>{w < 460 ? 'Focos rojos' : 'Ver focos de pérdida'}</span>
        </button>
      </div>
    )
  }

  const savingsBase = summary?.savings.annualPEN.base ?? 0
  const narrow = w < 700
  const veryNarrow = w < 520

  return (
    <section
      aria-label="Resumen de ahorro de la tienda"
      className="pointer-events-none absolute z-[24]"
      style={{ left: EDGE, right: narrow ? EDGE : undefined, top, maxWidth: narrow ? undefined : 460 }}
    >
      <div
        className="inline-block max-w-full rounded-2xl px-1 py-0.5"
        style={{ textShadow: '0 2px 18px rgba(5, 7, 11, 0.92), 0 1px 4px rgba(5, 7, 11, 0.9)' }}
      >
        {veryNarrow && site && (
          <p className="mb-0.5 text-[12px] font-medium text-ink-2">{site.name}</p>
        )}
        <h1 className={cx('font-semibold leading-[1.18] tracking-[-0.025em] text-ink', narrow ? 'text-[19px]' : 'text-[24px]')}>
          Esta tienda puede ahorrar{' '}
          {summary ? (
            <span className="whitespace-nowrap text-volt">
              <AnimatedNumber value={savingsBase} format={fmtPEN} className="num font-semibold text-volt" duration={0.7} />{' '}
              al año
            </span>
          ) : (
            <span className="text-volt">…</span>
          )}
          .
        </h1>
        <p className={cx('mt-1 flex items-center gap-2 text-ink-2', narrow ? 'text-[13px]' : 'text-[14px]')}>
          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#ff4d4d] shadow-[0_0_10px_#ff4d4d]" aria-hidden="true" />
          <span>Toca los puntos rojos para ver qué hacer.</span>
        </p>
      </div>

      <div className="pointer-events-auto mt-2.5 flex flex-wrap items-center gap-2">
        {findingsCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setTab('findings')
              setLeftOpen(true)
            }}
            className="hud-pill hud-pressable inline-flex h-10 items-center gap-2 px-3 text-[12.5px] font-medium text-ink hover:bg-white/[0.09]"
          >
            <ListChecks size={15} className="shrink-0 text-volt" aria-hidden="true" />
            <span>
              {veryNarrow ? 'Recomendaciones' : 'Todas las recomendaciones'}{' '}
              <span className="num text-ink-2">({findingsCount})</span>
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setAttentionMode(false)}
          className="hud-pill hud-pressable inline-flex h-10 items-center gap-2 px-3 text-[12.5px] font-medium text-ink-2 hover:bg-white/[0.08] hover:text-ink"
          title="Ver el consumo de todos los equipos con brillo normal"
        >
          <Eye size={15} className="shrink-0" aria-hidden="true" />
          <span>{veryNarrow ? 'Ver edificio' : 'Ver todo el edificio'}</span>
        </button>
      </div>
    </section>
  )
}
