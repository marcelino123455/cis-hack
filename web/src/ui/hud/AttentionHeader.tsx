/**
 * Encabezado ligero del «modo atención» y aviso permanente para tiendas de demostración.
 *
 * Principios HCI:
 *  - Diseño minimalista (Nielsen): frase de 1 línea en lugar de un panel pesado.
 *  - Honestidad y visibilidad del estado del sistema: aviso permanente en tiendas con `connected: false`.
 *  - Control y libertad: conmutador de 1 clic entre «modo atención» y «Ver todo el edificio».
 */
import { useEffect, useMemo, useRef } from 'react'
import { Eye, Info, ListChecks, Play, Target } from 'lucide-react'
import { siteById } from '@shared/sites'
import { useDataset } from '../../data/useDataset'
import { isAttentionActive, selectAttentionFoci } from '../../scene/attention'
import { useUI } from '../../store'
import { fmtPEN } from '../../theme'
import { startBriefing, useBriefingOpen } from '../briefing'
import { AnimatedNumber, cx, useViewport } from './kit'
import { useHud } from './layout'
import { EDGE, PANEL_TOP } from './model'

/** Desplazamiento vertical extra (px) cuando la tienda abierta muestra el aviso de demostración. */
export const DEMO_BANNER_OFFSET = 44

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
  if (screen !== 'site') return null
  const site = siteById(siteId)
  if (!site || site.connected) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 z-[28] flex justify-center px-4"
      style={{ top: PANEL_TOP - 2 }}
    >
      <div
        className="pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-full border border-[rgb(180_83_9/0.28)] px-4 py-1.5 text-[13.5px] font-medium text-warn shadow-[0_8px_24px_-12px_rgb(31_41_46/0.18)] backdrop-blur-xl"
        style={{ background: 'linear-gradient(0deg, rgb(180 83 9 / 0.10), rgb(180 83 9 / 0.10)), rgb(255 255 255 / 0.94)' }}
      >
        <Info size={15} className="shrink-0 text-warn" aria-hidden="true" />
        <span className="min-w-0 truncate">
          <strong className="font-semibold text-warn">Tienda de demostración</strong> · cifras de ejemplo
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
  const findings = useDataset((s) => s.findings)
  const findingsCount = findings.length
  const fociSum = useMemo(() => {
    const foci = selectAttentionFoci(findings)
    return { count: foci.length, pen: foci.reduce((total, focus) => total + focus.annualPEN, 0) }
  }, [findings])
  const demoOffset = useDemoBannerOffset()
  const briefingOpen = useBriefingOpen()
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
        style={{ left: EDGE + 56, top }}
      >
        <button
          type="button"
          onClick={() => setAttentionMode(true)}
          className="hud-pill hud-pressable pointer-events-auto inline-flex h-11 items-center gap-2 rounded-[14px] border border-line bg-panel px-4 text-[14px] font-medium text-ink shadow-[0_10px_28px_-14px_rgb(31_41_46/0.18)] hover:bg-panel-solid"
        >
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-hot" aria-hidden="true" />
          <Target size={15} className="shrink-0 text-hot" aria-hidden="true" />
          <span>{w < 460 ? 'Focos' : 'Ver focos de pérdida'}</span>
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
      style={{ left: EDGE, right: narrow ? EDGE : undefined, top, maxWidth: narrow ? undefined : 680 }}
    >
      <div
        className="inline-block max-w-full rounded-2xl px-1 py-0.5"
        style={{ textShadow: '0 1px 12px rgb(255 255 255 / 0.92), 0 0 3px rgb(245 246 249 / 0.95)' }}
      >
        {veryNarrow && site && (
          <p className="mb-0.5 text-[13.5px] font-medium text-ink-2">{site.name}</p>
        )}
        <h1 className={cx('font-semibold leading-[1.18] tracking-[-0.025em] text-ink', narrow ? 'text-[20px]' : 'text-[26px]')}>
          Ahorra{' '}
          {summary ? (
            <span className="whitespace-nowrap text-volt">
              <AnimatedNumber value={savingsBase} format={fmtPEN} className="num font-semibold text-volt" duration={0.7} />{' '}
              al año
            </span>
          ) : (
            <span className="text-volt">…</span>
          )}
        </h1>
        <p className={cx('mt-1.5 flex items-center gap-2 text-ink-2', narrow ? 'text-[14px]' : 'text-[15px]')}>
          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-hot" aria-hidden="true" />
          {/* El titular suma TODO el ahorro directo, pero el 3D solo marca los mayores: si no cuadra, se dice cuánto suman los rojos. */}
          {summary && fociSum.count > 0 && fociSum.pen < savingsBase - 0.5 ? (
            <span>
              {fociSum.count === 1 ? 'El punto rojo suma' : `Los ${fociSum.count} puntos rojos suman`}{' '}
              <span className="num font-semibold text-ink">{fmtPEN(fociSum.pen)}</span>. Toca uno para ver qué hacer.
            </span>
          ) : (
            <span>Toca un punto rojo para ver qué hacer.</span>
          )}
        </p>
      </div>

      <div className="pointer-events-auto mt-3 flex flex-wrap items-center gap-2.5">
        {findingsCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setTab('findings')
              setLeftOpen(true)
            }}
            style={{ background: 'var(--gradient-zeia)' }}
            className="hud-pressable inline-flex h-11 items-center gap-2 rounded-[13px] px-4 text-[14px] font-semibold text-[#0f171b] shadow-[0_8px_20px_-10px_rgb(31_41_46/0.28)] hover:brightness-95"
          >
            <ListChecks size={16} className="shrink-0" aria-hidden="true" />
            <span>
              Recomendaciones <span className="num">({findingsCount})</span>
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setAttentionMode(false)}
          className="hud-pill hud-pressable inline-flex h-11 items-center gap-2 rounded-[14px] border border-line bg-panel px-4 text-[14px] font-medium text-ink-2 shadow-[0_10px_28px_-14px_rgb(31_41_46/0.18)] hover:bg-panel-solid hover:text-ink"
        >
          <Eye size={16} className="shrink-0" aria-hidden="true" />
          <span>{veryNarrow ? 'Edificio' : 'Ver edificio completo'}</span>
        </button>
        {/* Para quien llega sin saber qué preguntar: el recorrido cuenta la historia solo, en 4 pasos. */}
        {findingsCount > 0 && !briefingOpen && (
          <button
            type="button"
            onClick={startBriefing}
            className="hud-pill hud-pressable inline-flex h-11 items-center gap-2 rounded-[14px] border border-line bg-panel px-4 text-[14px] font-medium text-ink-2 shadow-[0_10px_28px_-14px_rgb(31_41_46/0.18)] hover:bg-panel-solid hover:text-ink"
          >
            <Play size={15} className="shrink-0" aria-hidden="true" />
            <span>{veryNarrow ? 'Resumen' : 'Resumen en 30 s'}</span>
          </button>
        )}
      </div>
    </section>
  )
}
