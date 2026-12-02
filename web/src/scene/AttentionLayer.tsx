import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { Vector3 } from 'three'
import { siteById } from '@shared/sites'
import { useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { fmtPEN } from '../theme'
import { DEMO_BANNER_OFFSET } from '../ui/hud/AttentionHeader'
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
  beacon: SVGGElement | null
}

const boundCards = new Map<string, BoundCard>()
const MOBILE_WIDTH = 700
const needsCardStrip = (w: number, h: number, chatOpen: boolean) =>
  w < MOBILE_WIDTH || h < 660 || (chatOpen && w < 1100 && h < 920)
let stripTop = Infinity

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
    const isCompact = needsCardStrip(W, H, ui.chatOpen)
    const isDemoSite = !siteById(ui.siteId)?.connected
    const demoOffset = isDemoSite ? DEMO_BANNER_OFFSET : 0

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
    const cardW = W < 960 ? 244 : 270
    const centerX = (EDGE + maxRight) / 2

    for (const [key, b] of boundCards) {
      const spec = PARTS[b.focus.anchorId]
      if (!spec) continue
      const a = spec.label ?? [spec.c[0], spec.c[1] + spec.s[1] * 0.45, spec.c[2]]
      proj.set(a[0], a[1], a[2]).project(camera)
      const behind = proj.z > 1 || proj.z < -1
      const ax = (proj.x * 0.5 + 0.5) * W
      const ay = (-proj.y * 0.5 + 0.5) * H
      const cardH = b.card?.offsetHeight || 140
      rawProjected.push({ key, b, ax, ay, behind, cardH })
    }

    // En pantallas compactas, las tarjetas se leen en una tira debajo del edificio.
    if (isCompact) {
      const pyMax = Math.max(24, Math.min(H - 24, stripTop - 24))
      const pyMin = Math.min(pyMax, PANEL_TOP + demoOffset + (W < MOBILE_WIDTH ? 154 : 24))
      for (const p of rawProjected) {
        if (p.b.pin) {
          const right = ui.chatOpen && W >= 768 ? maxRight : W
          const px = Math.max(24, Math.min(right - 24, p.ax))
          const py = Math.max(pyMin, Math.min(pyMax, p.ay))
          p.b.pin.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`
          p.b.pin.style.visibility = p.behind ? 'hidden' : 'visible'
        }
      }
      return
    }

    // Reparte las tarjetas alrededor del edificio y deja sitio al encabezado.
    const canUseRight = maxRight - cardW > centerX + 12
    const avgAx = rawProjected.reduce((sum, p) => sum + p.ax, 0) / Math.max(1, rawProjected.length)
    const splitX = Math.min(centerX - 100, avgAx - 24)
    const projected = rawProjected.map((p) => ({
      ...p,
      side: (!canUseRight || p.ax < splitX ? 'left' : 'right') as 'left' | 'right',
    }))

    const leftHeaderOffset = W < 1100 ? demoOffset : 0
    const topMinLeft = PANEL_TOP + leftHeaderOffset + 154
    const topMinRight = PANEL_TOP + demoOffset + 28
    const bottomMax = H - 88
    const gap = 14
    const onlySide = projected[0]?.side
    if (canUseRight && projected.length > 1 && projected.every((p) => p.side === onlySide)) {
      const room = bottomMax - (onlySide === 'left' ? topMinLeft : topMinRight)
      const height = projected.reduce((sum, p) => sum + p.cardH, gap * (projected.length - 1))
      if (height > room) {
        const farthest = projected.reduce((a, b) =>
          (onlySide === 'left' ? a.ax > b.ax : a.ax < b.ax) ? a : b)
        farthest.side = onlySide === 'left' ? 'right' : 'left'
      }
    }

    const leftItems = projected.filter((p) => p.side === 'left').map((p) => ({ key: p.key, targetY: p.ay, h: p.cardH }))
    const rightItems = projected.filter((p) => p.side === 'right').map((p) => ({ key: p.key, targetY: p.ay, h: p.cardH }))
    const leftY = spreadVertical(leftItems, topMinLeft, bottomMax, gap)
    const rightY = spreadVertical(rightItems, topMinRight, bottomMax, gap)

    for (const p of projected) {
      const { b, ax, ay, behind, side, cardH } = p
      const y = (side === 'left' ? leftY.get(p.key) : rightY.get(p.key)) ?? topMinRight
      const x = side === 'left'
        ? EDGE
        : Math.max(EDGE, maxRight - cardW)

      if (b.card) {
        b.card.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
        b.card.style.visibility = behind ? 'hidden' : 'visible'
        b.card.style.opacity = behind ? '0' : '1'
        b.card.style.pointerEvents = behind ? 'none' : 'auto'
      }

      if (b.line && b.beacon) {
        const visibility = behind ? 'hidden' : 'visible'
        b.line.style.visibility = visibility
        b.beacon.style.visibility = visibility
        if (!behind) {
          const edgeX = side === 'left' ? x + cardW : x
          const edgeY = y + cardH * 0.48
          const elbowX = side === 'left' ? edgeX + 18 : edgeX - 18
          b.line.setAttribute('d', `M ${edgeX.toFixed(1)} ${edgeY.toFixed(1)} L ${elbowX.toFixed(1)} ${edgeY.toFixed(1)} L ${ax.toFixed(1)} ${ay.toFixed(1)}`)
          b.beacon.setAttribute('transform', `translate(${ax.toFixed(1)} ${ay.toFixed(1)})`)
        }
      }
    }
  })

  return null
}

function FocusCardBody({ focus }: { focus: AttentionFocus }) {
  return (
    <>
      <span className="vatio-att-title">{focus.title}</span>
      <span className="vatio-att-money num">Ahorra {fmtPEN(focus.annualPEN)} al año</span>
      {focus.action && <span className="vatio-att-action">{focus.action}</span>}
      <span className="vatio-att-cta">
        Ver qué hacer <ArrowRight size={16} aria-hidden="true" className="vatio-att-arrow" />
      </span>
    </>
  )
}

function DesktopFocusItem({ focus, active, delayMs }: { focus: AttentionFocus; active: boolean; delayMs: number }) {
  const cardRef = useRef<HTMLButtonElement>(null)
  const lineRef = useRef<SVGPathElement>(null)
  const beaconRef = useRef<SVGGElement>(null)

  useEffect(() => {
    const key = focus.finding.id
    boundCards.set(key, {
      focus,
      card: cardRef.current,
      pin: null,
      line: lineRef.current,
      beacon: beaconRef.current,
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
        <g ref={beaconRef}>
          <circle r="19" className="vatio-att-ring" />
          <circle r="13" className="vatio-att-dot" />
          <text className="vatio-att-number" textAnchor="middle" dominantBaseline="central">{focus.rank}</text>
        </g>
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
        style={{ opacity: 0, visibility: 'hidden', ['--stagger' as string]: `${delayMs}ms` }}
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
    boundCards.set(key, { focus, card: null, pin: pinRef.current, line: null, beacon: null })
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
      style={{ visibility: 'hidden' }}
    >
      <span>{focus.rank}</span>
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
  const chatOpen = useUI((s) => s.chatOpen)
  const { w, h } = useViewport()

  const active = isAttentionActive({ screen, view, attentionMode, selectedId, activeFindingId, highlightIds })
  const foci = useMemo(() => selectAttentionFoci(findings), [findings])

  const showCards = active && foci.length > 0 && !leftOpen && !voiceActive
  const isCompact = needsCardStrip(w, h, chatOpen)
  const isNarrow = w < MOBILE_WIDTH
  const stripRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    // El contenedor del reloj conserva su posición cuando se expande.
    const dock = isNarrow ? null : document.querySelector('[aria-label="Reloj del día y mes"]')?.parentElement
    const update = () => {
      strip.style.bottom = `${12 + (dock?.offsetHeight ?? 0) + (dock ? EDGE : 0)}px`
      stripTop = strip.offsetTop
    }

    update()
    const observer = new ResizeObserver(update)
    observer.observe(strip)
    if (dock) observer.observe(dock)
    return () => {
      observer.disconnect()
      stripTop = Infinity
    }
  }, [showCards, isCompact, isNarrow, h])

  if (!showCards) return null

  const delays = [0, 45, 80]

  return (
    <div
      className="vatio-att-root"
      role="region"
      aria-label="Principales focos de pérdida en la tienda"
    >
      {isCompact ? (
        <>
          {foci.map((f) => (
            <MobileBeaconPin
              key={f.finding.id}
              focus={f}
              active={hoveredFindingId === f.finding.id || hoveredId === f.anchorId}
            />
          ))}
          <div ref={stripRef} className="vatio-att-strip" data-chat={chatOpen || undefined}>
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
                  aria-label={`Foco ${f.rank}: ${f.title}. ${f.action ? `${f.action}. ` : ''}Ahorra ${fmtPEN(f.annualPEN)} al año. Ver qué hacer.`}
                  className="vatio-att-card vatio-att-card-compact"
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
}
.vatio-att-svg :is(path, g) { visibility: hidden; }
.vatio-att-line {
  fill: none;
  stroke: color-mix(in srgb, var(--color-hot) 65%, transparent);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.vatio-att-line.is-active { stroke: var(--color-hot); stroke-width: 2; }
.vatio-att-dot { fill: var(--color-hot); stroke: var(--color-panel-solid); stroke-width: 1.5; }
.vatio-att-number {
  fill: var(--color-panel-solid);
  font-size: 14px;
  font-weight: 700;
}
.vatio-att-ring {
  fill: rgb(220 38 38 / 0.12);
  transform-box: fill-box;
  transform-origin: center;
}
.vatio-att-ring, .vatio-att-pin::before { animation: vatio-att-pulse 2.8s ease-in-out infinite; }
@keyframes vatio-att-pulse {
  0%, 100% { opacity: 0.8; transform: scale(1); }
  50% { opacity: 0.42; transform: scale(1.12); }
}
.vatio-att-card {
  position: absolute;
  left: 0;
  top: 0;
  display: grid;
  align-content: start;
  justify-items: start;
  gap: 3px;
  width: 270px;
  padding: 12px;
  text-align: left;
  cursor: pointer;
  pointer-events: auto;
  border-radius: 16px;
  background: var(--color-panel-solid);
  border: 1px solid rgb(220 38 38 / 0.35);
  border-left: 3px solid var(--color-hot);
  box-shadow: 0 8px 24px rgb(31 41 46 / 0.18);
  color: var(--color-ink);
  transition: opacity 180ms var(--ease-out) var(--stagger, 0ms), border-color 160ms ease;
}
@media (max-width: 959px) {
  .vatio-att-card { width: 244px; }
}
.vatio-att-root button:focus-visible {
  outline: 2px solid var(--color-volt);
  outline-offset: 2px;
}
.vatio-att-card:is(:hover, [data-active="true"]) { border-color: var(--color-hot); }
.vatio-att-card:hover .vatio-att-arrow { transform: translateX(3px); }
.vatio-att-title {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.25;
}
.vatio-att-action {
  width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 14px;
  line-height: 1.35;
  color: var(--color-ink-2);
}
.vatio-att-money {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--color-save);
}
.vatio-att-cta {
  display: inline-flex;
  min-height: 40px;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  padding: 0 12px;
  border-radius: 12px;
  background: var(--gradient-zeia);
  color: #0f171b;
  font-size: 14px;
  font-weight: 600;
}
.vatio-att-arrow { flex: none; transition: transform 160ms var(--ease-out); }
.vatio-att-pin {
  position: absolute;
  left: 0;
  top: 0;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  color: var(--color-panel-solid);
  font-size: 14px;
  font-weight: 700;
  pointer-events: auto;
  cursor: pointer;
}
.vatio-att-pin::before {
  content: '';
  position: absolute;
  inset: 2px;
  border-radius: inherit;
  background: rgb(220 38 38 / 0.12);
}
.vatio-att-pin span {
  position: relative;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--color-hot);
}
.vatio-att-strip {
  position: absolute;
  inset: auto 12px 12px;
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding: 5px;
  pointer-events: auto;
  scroll-snap-type: x mandatory;
}
@media (min-width: 768px) {
  .vatio-att-strip[data-chat] { right: ${CHAT_W + EDGE * 2}px; }
}
.vatio-att-card-compact {
  position: relative;
  flex: 0 0 min(270px, calc(100% - 14px));
  scroll-snap-align: start;
}
@media (prefers-reduced-motion: reduce) {
  .vatio-att-ring, .vatio-att-pin::before { animation: none; }
  .vatio-att-card, .vatio-att-arrow { transition: none; }
}
`
