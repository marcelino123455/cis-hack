/**
 * Tarjetas flotantes y líneas guía de los 3 focos rojos del «modo atención».
 *
 * Arquitectura de rendimiento (`animation-performance`):
 *  - `AttentionTracker` corre dentro del `<Canvas>` en `useFrame` y actualiza posiciones
 *    mediante `ref.style.transform` y atributos SVG directamente, sin `setState` por frame.
 *  - Solo se animan `transform` y `opacity` (`cubic-bezier(0.23, 1, 0.32, 1)` < 250 ms).
 *
 * Principios HCI:
 *  - Atributos preatentivos + no depender solo del color: insignia numerada roja (1, 2, 3) + texto + cifra.
 *  - Gestalt (proximidad): línea guía directa del borde de la tarjeta al equipo 3D + resolución anti-solape.
 *  - Ley de Fitts: toda la tarjeta es botón (≥ 44 px de alto) con feedback táctil `scale(0.97)`.
 *  - Divulgación progresiva: 1 frase + 1 cifra + «Ver qué hacer →»; el detalle aparece al hacer clic.
 */
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { Vector3 } from 'three'
import { siteById } from '@shared/sites'
import { useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { fmtPEN } from '../theme'
import { showFinding } from '../ui/hud/Findings'
import { useHud } from '../ui/hud/layout'
import { CHAT_W, EDGE, PANEL_TOP } from '../ui/hud/model'
import { useViewport } from '../ui/hud/kit'
import { useVoice } from '../voice/voiceStore'
import { type AttentionFocus, isAttentionActive, selectAttentionFoci } from './attention'
import { PARTS } from './layout'

interface BoundCard {
  focus: AttentionFocus
  card: HTMLButtonElement | null
  pin: HTMLButtonElement | null
  line: SVGPathElement | null
  dot: SVGCircleElement | null
  ring: SVGCircleElement | null
}

const boundCards = new Map<string, BoundCard>()
const MOBILE_BP = 700

/** Resuelve solapes verticales en una columna de tarjetas manteniendo separación mínima y límites. */
function spreadVertical(
  items: { key: string; targetY: number; h: number }[],
  minY: number,
  maxY: number,
  gap: number,
): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.targetY - b.targetY)
  const ys: number[] = []
  for (let i = 0; i < sorted.length; i++) {
    const it = sorted[i]
    let y = Math.max(minY, Math.min(maxY - it.h, it.targetY - it.h / 2))
    if (i > 0) {
      const prevBottom = ys[i - 1] + sorted[i - 1].h + gap
      if (y < prevBottom) y = prevBottom
    }
    ys.push(y)
  }
  // Si el último se pasó del límite inferior, empuja hacia arriba respetando la separación.
  if (sorted.length > 0) {
    const lastIdx = sorted.length - 1
    const overflow = ys[lastIdx] + sorted[lastIdx].h - maxY
    if (overflow > 0) {
      ys[lastIdx] -= overflow
      for (let i = lastIdx - 1; i >= 0; i--) {
        const maxAllowed = ys[i + 1] - sorted[i].h - gap
        if (ys[i] > maxAllowed) ys[i] = maxAllowed
      }
      if (ys[0] < minY) ys[0] = minY
    }
  }
  const out = new Map<string, number>()
  sorted.forEach((it, i) => out.set(it.key, ys[i]))
  return out
}

const proj = new Vector3()

/** Dentro del `<Canvas>`: proyecta los 3 anclas 3D y posiciona tarjetas, pines y líneas guía cada frame. */
export function AttentionTracker() {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)

  useFrame(() => {
    if (boundCards.size === 0) return
    const W = size.width
    const H = size.height
    const ui = useUI.getState()
    const isMobile = W < MOBILE_BP
    const isDemoSite = !siteById(ui.siteId)?.connected
    const demoOffset = isDemoSite ? 38 : 0

    // 1. Proyectar cada foco a coordenadas de pantalla
    const rawProjected: {
      key: string
      b: BoundCard
      ax: number
      ay: number
      behind: boolean
      cardH: number
    }[] = []

    const maxRight = ui.chatOpen ? W - CHAT_W - EDGE * 2 : W - EDGE
    const cardW = W < 960 ? 232 : 258
    const centerX = (EDGE + maxRight) / 2

    for (const [key, b] of boundCards) {
      const spec = PARTS[b.focus.anchorId]
      if (!spec) continue
      const a = spec.label ?? [spec.c[0], spec.c[1] + spec.s[1] * 0.45, spec.c[2]]
      proj.set(a[0], a[1], a[2]).project(camera)
      const behind = proj.z > 1 || proj.z < -1
      const ax = (proj.x * 0.5 + 0.5) * W
      const ay = (-proj.y * 0.5 + 0.5) * H
      const cardH = b.card?.offsetHeight || 96
      rawProjected.push({ key, b, ax, ay, behind, cardH })
    }

    // 2. Móvil (< 700 px): solo actualiza pines numerados sobre el 3D (acotados al viewport para nunca cortarse).
    if (isMobile) {
      for (const p of rawProjected) {
        if (p.b.pin) {
          const px = Math.max(22, Math.min(W - 22, p.ax))
          const py = Math.max(PANEL_TOP + demoOffset + 128, Math.min(H - 280, p.ay))
          p.b.pin.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`
          p.b.pin.style.opacity = p.behind ? '0' : '1'
        }
      }
      return
    }

    // 3. Escritorio (≥ 700 px): reparte a izquierda/derecha evitando líneas que crucen el edificio.
    const canUseRight = maxRight - cardW > centerX + 12
    const avgAx = rawProjected.reduce((sum, p) => sum + p.ax, 0) / Math.max(1, rawProjected.length)
    const splitX = Math.min(centerX - 100, avgAx - 24)
    const projected = rawProjected.map((p) => ({
      ...p,
      side: (!canUseRight || p.ax < splitX ? 'left' : 'right') as 'left' | 'right',
    }))

    const leftItems = projected.filter((p) => p.side === 'left').map((p) => ({ key: p.key, targetY: p.ay, h: p.cardH }))
    const rightItems = projected.filter((p) => p.side === 'right').map((p) => ({ key: p.key, targetY: p.ay, h: p.cardH }))

    const leftHeaderOffset = W < 1100 ? demoOffset : 0
    const topMinLeft = PANEL_TOP + leftHeaderOffset + 154
    const topMinRight = PANEL_TOP + demoOffset + 28
    const bottomMax = H - 88
    const leftY = spreadVertical(leftItems, topMinLeft, bottomMax, 14)
    const rightY = spreadVertical(rightItems, topMinRight, bottomMax, 14)

    for (const p of projected) {
      const { b, ax, ay, behind, side, cardH } = p
      const y = (side === 'left' ? leftY.get(p.key) : rightY.get(p.key)) ?? topMinRight
      const x = side === 'left'
        ? EDGE
        : Math.max(EDGE, maxRight - cardW)

      if (b.card) {
        b.card.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
        b.card.style.opacity = behind ? '0' : '1'
        b.card.style.pointerEvents = behind ? 'none' : 'auto'
      }

      if (b.line && b.dot && b.ring) {
        if (behind) {
          b.line.style.opacity = '0'
          b.dot.style.opacity = '0'
          b.ring.style.opacity = '0'
        } else {
          const edgeX = side === 'left' ? x + cardW : x
          const edgeY = y + cardH * 0.48
          const elbowX = side === 'left' ? edgeX + 18 : edgeX - 18
          b.line.setAttribute('d', `M ${edgeX.toFixed(1)} ${edgeY.toFixed(1)} L ${elbowX.toFixed(1)} ${edgeY.toFixed(1)} L ${ax.toFixed(1)} ${ay.toFixed(1)}`)
          b.dot.setAttribute('cx', ax.toFixed(1))
          b.dot.setAttribute('cy', ay.toFixed(1))
          b.ring.setAttribute('cx', ax.toFixed(1))
          b.ring.setAttribute('cy', ay.toFixed(1))
          b.line.style.opacity = '1'
          b.dot.style.opacity = '1'
          b.ring.style.opacity = '1'
        }
      }
    }
  })

  return null
}

function FocusCardBody({ focus }: { focus: AttentionFocus }) {
  return (
    <div className="vatio-att-inner">
      <span className="vatio-att-badge" aria-hidden="true">{focus.rank}</span>
      <div className="vatio-att-body">
        <div className="vatio-att-title">{focus.title}</div>
        {focus.action && <div className="vatio-att-action"><ArrowRight size={12} aria-hidden="true" />{focus.action}</div>}
        <div className="vatio-att-meta">
          <span className="vatio-att-money num">Ahorra {fmtPEN(focus.annualPEN)} al año</span>
          <span className="vatio-att-cta">
            Ver qué hacer <ArrowRight size={13} aria-hidden="true" className="vatio-att-arrow" />
          </span>
        </div>
      </div>
    </div>
  )
}

function DesktopFocusItem({ focus, active, delayMs }: { focus: AttentionFocus; active: boolean; delayMs: number }) {
  const cardRef = useRef<HTMLButtonElement>(null)
  const lineRef = useRef<SVGPathElement>(null)
  const dotRef = useRef<SVGCircleElement>(null)
  const ringRef = useRef<SVGCircleElement>(null)

  useEffect(() => {
    const key = focus.finding.id
    boundCards.set(key, {
      focus,
      card: cardRef.current,
      pin: null,
      line: lineRef.current,
      dot: dotRef.current,
      ring: ringRef.current,
    })
    return () => { boundCards.delete(key) }
  }, [focus])

  const enterHover = () => {
    const ui = useUI.getState()
    ui.setHoveredFinding(focus.finding.id)
    ui.hover(focus.anchorId)
  }
  const leaveHover = () => {
    const ui = useUI.getState()
    if (ui.hoveredFindingId === focus.finding.id) ui.setHoveredFinding(null)
    if (ui.hoveredId === focus.anchorId) ui.hover(null)
  }

  return (
    <>
      <svg className="vatio-att-svg" aria-hidden="true">
        <path ref={lineRef} className={active ? 'vatio-att-line is-active' : 'vatio-att-line'} />
        <circle ref={ringRef} r="10" className={active ? 'vatio-att-ring is-active' : 'vatio-att-ring'} />
        <circle ref={dotRef} r="4.5" className={active ? 'vatio-att-dot is-active' : 'vatio-att-dot'} />
      </svg>
      <button
        ref={cardRef}
        type="button"
        data-active={active ? 'true' : 'false'}
        onClick={() => showFinding(focus.finding, { fromAttention: true })}
        onMouseEnter={enterHover}
        onMouseLeave={leaveHover}
        onFocus={enterHover}
        onBlur={leaveHover}
        aria-label={`Foco ${focus.rank}: ${focus.title}. ${focus.action ? `${focus.action}. ` : ''}Ahorra ${fmtPEN(focus.annualPEN)} al año. Ver qué hacer.`}
        className="vatio-att-card"
        style={{ opacity: 0, ['--stagger' as string]: `${delayMs}ms` }}
      >
        <FocusCardBody focus={focus} />
      </button>
    </>
  )
}

function MobileBeaconPin({ focus, active }: { focus: AttentionFocus; active: boolean }) {
  const pinRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const key = focus.finding.id
    boundCards.set(key, { focus, card: null, pin: pinRef.current, line: null, dot: null, ring: null })
    return () => { boundCards.delete(key) }
  }, [focus])

  return (
    <button
      ref={pinRef}
      type="button"
      data-active={active ? 'true' : 'false'}
      onClick={() => showFinding(focus.finding, { fromAttention: true })}
      aria-label={`Foco ${focus.rank}: ${focus.title}`}
      className="vatio-att-pin"
      style={{ opacity: 0 }}
    >
      {focus.rank}
    </button>
  )
}

/** Capa DOM sobre el canvas 3D: muestra los 3 focos rojos accionables en «modo atención». */
export function AttentionLayer() {
  const screen = useUI((s) => s.screen)
  const view = useUI((s) => s.view)
  const attentionMode = useUI((s) => s.attentionMode)
  const selectedId = useUI((s) => s.selectedId)
  const activeFindingId = useUI((s) => s.activeFindingId)
  const highlightIds = useUI((s) => s.highlightIds)
  const hoveredFindingId = useUI((s) => s.hoveredFindingId)
  const hoveredId = useUI((s) => s.hoveredId)
  const leftOpen = useHud((s) => s.leftOpen)
  const voiceActive = useVoice((s) => s.active)
  const findings = useDataset((s) => s.findings)
  const { w } = useViewport()

  const active = isAttentionActive({ screen, view, attentionMode, selectedId, activeFindingId, highlightIds })
  const foci = useMemo(() => selectAttentionFoci(findings), [findings])

  // Si el panel izquierdo está abierto o el escenario de voz ocupa el centro, ocultamos las tarjetas flotantes
  // para que nada compita ni se solape (los puntos rojos en el 3D siguen encendidos).
  if (!active || foci.length === 0 || leftOpen || voiceActive) return null

  const isMobile = w < MOBILE_BP
  const delays = [0, 45, 80]

  return (
    <div
      className="vatio-att-root"
      role="region"
      aria-label="Principales focos de pérdida en la tienda"
    >
      {isMobile ? (
        <>
          {foci.map((f) => (
            <MobileBeaconPin
              key={f.finding.id}
              focus={f}
              active={hoveredFindingId === f.finding.id || hoveredId === f.anchorId}
            />
          ))}
          <div className="vatio-att-mobile-stack">
            {foci.map((f) => {
              const isAct = hoveredFindingId === f.finding.id || hoveredId === f.anchorId
              return (
                <button
                  key={f.finding.id}
                  type="button"
                  data-active={isAct ? 'true' : 'false'}
                  onClick={() => showFinding(f.finding, { fromAttention: true })}
                  onFocus={() => {
                    useUI.getState().setHoveredFinding(f.finding.id)
                    useUI.getState().hover(f.anchorId)
                  }}
                  onBlur={() => {
                    useUI.getState().setHoveredFinding(null)
                    useUI.getState().hover(null)
                  }}
                  aria-label={`Foco ${f.rank}: ${f.title}. Ahorra ${fmtPEN(f.annualPEN)} al año. Ver qué hacer.`}
                  className="vatio-att-card vatio-att-card-mobile"
                >
                  <FocusCardBody focus={f} />
                </button>
              )
            })}
          </div>
        </>
      ) : (
        foci.map((f, i) => (
          <DesktopFocusItem
            key={f.finding.id}
            focus={f}
            active={hoveredFindingId === f.finding.id || hoveredId === f.anchorId}
            delayMs={delays[i] ?? 80}
          />
        ))
      )}
    </div>
  )
}

export const ATTENTION_CSS = /* css */ `
.vatio-att-root {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  z-index: 4;
  font-family: var(--font-sans);
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
}
.vatio-att-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
}
.vatio-att-line {
  fill: none;
  stroke: rgb(255 92 92 / 0.72);
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: stroke 160ms ease, stroke-width 160ms ease, opacity 180ms ease;
}
.vatio-att-line.is-active {
  stroke: #ff6b6b;
  stroke-width: 2.2;
}
.vatio-att-dot {
  fill: #ff4d4d;
  stroke: #ffffff;
  stroke-width: 1.5;
  transition: opacity 180ms ease;
}
.vatio-att-ring {
  fill: rgb(255 77 77 / 0.16);
  stroke: rgb(255 77 77 / 0.65);
  stroke-width: 1.2;
  transform-box: fill-box;
  transform-origin: center;
  animation: vatio-att-ping 2.2s var(--ease-out) infinite;
}
.vatio-att-ring.is-active {
  fill: rgb(255 77 77 / 0.3);
  stroke: #ff7a7a;
}
@keyframes vatio-att-ping {
  0%, 100% { opacity: 0.75; }
  50% { opacity: 0.25; }
}
.vatio-att-card {
  position: absolute;
  left: 0;
  top: 0;
  width: 258px;
  min-height: 44px;
  padding: 12px 14px;
  text-align: left;
  cursor: pointer;
  pointer-events: auto;
  border-radius: 16px;
  background: rgb(10 14 22 / 0.88);
  backdrop-filter: blur(22px) saturate(150%);
  -webkit-backdrop-filter: blur(22px) saturate(150%);
  border: 1px solid rgb(255 77 77 / 0.42);
  box-shadow:
    0 0 0 1px rgb(255 77 77 / 0.1) inset,
    0 16px 36px -14px rgb(0 0 0 / 0.85),
    0 0 28px -10px rgb(255 77 77 / 0.35);
  color: var(--color-ink);
  transition:
    opacity 220ms var(--ease-out) var(--stagger, 0ms),
    border-color 160ms ease,
    background-color 160ms ease,
    box-shadow 160ms ease;
}
@media (max-width: 959px) {
  .vatio-att-card { width: 232px; padding: 11px 12px; }
}
.vatio-att-card:focus-visible {
  outline: 2px solid var(--color-volt);
  outline-offset: 2px;
}
.vatio-att-card[data-active="true"] {
  background: rgb(16 18 28 / 0.94);
  border-color: rgb(255 107 107 / 0.88);
  box-shadow:
    0 0 0 1px rgb(255 107 107 / 0.24) inset,
    0 20px 44px -14px rgb(0 0 0 / 0.9),
    0 0 34px -6px rgb(255 77 77 / 0.52);
}
@media (hover: hover) and (pointer: fine) {
  .vatio-att-card:hover {
    background: rgb(16 18 28 / 0.94);
    border-color: rgb(255 107 107 / 0.88);
  }
  .vatio-att-card:hover .vatio-att-arrow {
    transform: translateX(2px);
  }
}
.vatio-att-inner {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  transition: transform 150ms var(--ease-out);
}
.vatio-att-card:active .vatio-att-inner {
  transform: scale(0.97);
}
.vatio-att-badge {
  flex: none;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  margin-top: 1px;
  border-radius: 999px;
  background: #d92d20;
  color: #ffffff;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  font-weight: 700;
  box-shadow: 0 0 0 2px rgb(255 77 77 / 0.28), 0 0 14px rgb(255 77 77 / 0.55);
}
.vatio-att-body {
  min-width: 0;
  flex: 1;
}
.vatio-att-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.28;
  letter-spacing: -0.015em;
  color: var(--color-ink);
  overflow-wrap: break-word;
}
.vatio-att-action {
  margin-top: 4px;
  display: flex;
  align-items: flex-start;
  gap: 4px;
  font-size: 12.5px;
  line-height: 1.3;
  color: var(--color-ink-2);
}
.vatio-att-action svg { flex: none; margin-top: 2px; color: var(--color-volt); }
.vatio-att-meta {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.vatio-att-money {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.2;
  color: #ff9494;
}
.vatio-att-cta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-volt);
}
.vatio-att-arrow {
  flex: none;
  transition: transform 160ms var(--ease-out);
}

/* Móvil (< 700 px): pines numerados sobre el 3D + 3 tarjetas apiladas abajo */
.vatio-att-pin {
  position: absolute;
  left: 0;
  top: 0;
  width: 30px;
  height: 30px;
  border-radius: 999px;
  background: #d92d20;
  color: #ffffff;
  border: 2px solid #ffffff;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  font-weight: 700;
  display: grid;
  place-items: center;
  pointer-events: auto;
  cursor: pointer;
  box-shadow: 0 0 0 4px rgb(255 77 77 / 0.28), 0 6px 18px rgb(0 0 0 / 0.7);
  transition: opacity 180ms ease;
}
.vatio-att-pin:focus-visible {
  outline: 2px solid var(--color-volt);
  outline-offset: 2px;
}
.vatio-att-mobile-stack {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: auto;
}
.vatio-att-card-mobile {
  position: relative;
  width: 100%;
  padding: 10px 12px;
  border-radius: 14px;
}
.vatio-att-card-mobile .vatio-att-meta {
  margin-top: 3px;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

@media (prefers-reduced-motion: reduce) {
  .vatio-att-ring { animation: none; }
  .vatio-att-card, .vatio-att-inner, .vatio-att-arrow, .vatio-att-line { transition-duration: 0.001ms !important; }
}
`
