import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Vector3 } from 'three'
import { useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { fmtNum } from '../theme'
import { isAttentionActive, selectAttentionFoci } from './attention'
import { PARTS } from './layout'
import { env, getLive } from './live'

/**
 * Etiquetas flotantes. Son DOM normal (una sola raíz de React, fuera del <Canvas>); un `LabelTracker`
 * dentro del Canvas proyecta el ancla 3D a pantalla y mueve el elemento cada frame (sin re-render).
 */
type Slot = 'hover' | 'sel'
interface Bound { id: string; root: HTMLDivElement; kw: HTMLDivElement; sub: HTMLDivElement; dot: HTMLSpanElement }
const bound: Partial<Record<Slot, Bound>> = {}

/** Color CSS de la rampa para el punto indicador (THREE.Color lineal → sRGB aproximado). */
const css = (c: { r: number; g: number; b: number }) => {
  const f = (v: number) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2))
  return `rgb(${f(c.r)},${f(c.g)},${f(c.b)})`
}

const money = (v: number) => `S/ ${fmtNum(v, v < 10 ? 2 : 1)} por hora`

function LabelCard({ slot, id }: { slot: Slot; id: string }) {
  const eq = useDataset((s) => s.byId[id])
  const root = useRef<HTMLDivElement>(null)
  const kw = useRef<HTMLDivElement>(null)
  const sub = useRef<HTMLDivElement>(null)
  const dot = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    bound[slot] = { id, root: root.current!, kw: kw.current!, sub: sub.current!, dot: dot.current! }
    return () => { delete bound[slot] }
  }, [slot, id])
  return (
    <div ref={root} className="vatio-label" data-pinned={slot === 'sel' ? '1' : '0'} style={{ opacity: 0 }}>
      <div className="vatio-label-card">
        <div className="vatio-label-name">{eq?.name ?? id}</div>
        <div className="vatio-label-row">
          <span ref={dot} className="vatio-label-dot" />
          <div ref={kw} className="vatio-label-kw num" />
        </div>
        <div ref={sub} className="vatio-label-sub" />
      </div>
      <span className="vatio-label-stem" />
      <span className="vatio-label-pin" />
    </div>
  )
}

/** Capa DOM (va FUERA del Canvas, dentro del contenedor de la escena). */
export function LabelLayer() {
  const screen = useUI((s) => s.screen)
  const view = useUI((s) => s.view)
  const hovered = useUI((s) => s.hoveredId)
  const selected = useUI((s) => s.selectedId)
  const attentionMode = useUI((s) => s.attentionMode)
  const activeFindingId = useUI((s) => s.activeFindingId)
  const highlightIds = useUI((s) => s.highlightIds)
  const findings = useDataset((s) => s.findings)
  if (screen !== 'site' || view !== 'building') return null

  const attentionOn = isAttentionActive({ screen, view, attentionMode, selectedId: selected, activeFindingId, highlightIds })
  // En modo atención, los focos rojos ya tienen su tarjeta clara en español: evita duplicar con la etiqueta técnica de kW.
  const hideHover = attentionOn && hovered !== null && selectAttentionFoci(findings).some((f) => f.partIds.includes(hovered))
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 3 }}>
      {selected && PARTS[selected] && <LabelCard key={`s-${selected}`} slot="sel" id={selected} />}
      {!hideHover && hovered && hovered !== selected && PARTS[hovered] && <LabelCard key={`h-${hovered}`} slot="hover" id={hovered} />}
    </div>
  )
}

const v = new Vector3()

/** Dentro del Canvas: proyecta las anclas y actualiza texto/posición. */
export function LabelTracker() {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const tick = useRef(0)
  useFrame(() => {
    tick.current++
    for (const slot of ['hover', 'sel'] as Slot[]) {
      const b = bound[slot]
      if (!b) continue
      const spec = PARTS[b.id]
      if (!spec) continue
      const a = spec.label ?? [spec.c[0], spec.c[1] + spec.s[1] / 2 + 0.7, spec.c[2]]
      v.set(a[0], a[1], a[2]).project(camera)
      const behind = v.z > 1 || v.z < -1
      const x = (v.x * 0.5 + 0.5) * size.width
      const y = (-v.y * 0.5 + 0.5) * size.height
      b.root.style.left = '0px'
      b.root.style.top = '0px'
      b.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`
      b.root.style.opacity = behind ? '0' : ''
      if (tick.current % 4 === 0 || !b.kw.textContent) {
        const L = getLive(b.id)
        const eq = useDataset.getState().byId[b.id]
        const standby = b.id === 'generator' || b.id === 'tta-emergency'
        const measured = eq ? eq.measured : false
        const kwTxt = `${fmtNum(L.kw, L.kw < 10 ? 1 : 0)} kW`
        const costTxt = money(L.cost)
        const main = env.metric === 'cost' ? costTxt : kwTxt
        const alt = env.metric === 'cost' ? kwTxt : costTxt
        b.kw.textContent = standby && L.kw < 0.5 ? `En espera · ${main}` : (measured || standby ? '' : '≈ ') + main
        b.sub.textContent = measured || standby ? alt : `${alt} · estimado`
        b.dot.style.background = css(L.color)
        b.dot.style.color = css(L.color)
      }
    }
  })
  return null
}

export const LABEL_CSS = /* css */ `
.vatio-label { position: absolute; padding-bottom: 20px; white-space: nowrap; pointer-events: none; will-change: transform; transition: opacity .18s ease;
  font-family: var(--font-sans); }
.vatio-label-card { background: rgb(8 12 19 / .78); backdrop-filter: blur(14px) saturate(140%); -webkit-backdrop-filter: blur(14px) saturate(140%);
  border: 1px solid rgb(255 255 255 / .14); border-radius: 11px; padding: 7px 11px 8px; box-shadow: 0 10px 30px -10px rgb(0 0 0 / .8); min-width: 120px; }
.vatio-label[data-pinned="1"] .vatio-label-card { border-color: rgb(200 243 60 / .55); box-shadow: 0 0 0 1px rgb(200 243 60 / .12), 0 10px 30px -10px rgb(0 0 0 / .8), 0 0 24px -6px rgb(200 243 60 / .35); }
.vatio-label-name { font-size: 12px; font-weight: 600; color: var(--color-ink); letter-spacing: -0.005em; }
.vatio-label-row { display: flex; align-items: center; gap: 7px; margin-top: 3px; }
.vatio-label-dot { width: 7px; height: 7px; border-radius: 999px; box-shadow: 0 0 10px currentColor; flex: none; }
.vatio-label-kw { font-size: 14px; color: var(--color-ink); font-weight: 500; }
.vatio-label-sub { font-size: 10.5px; color: var(--color-ink-3); margin-top: 1px; font-family: var(--font-mono); letter-spacing: -0.01em; }
.vatio-label-stem { position: absolute; left: 50%; bottom: 5px; width: 1px; height: 15px; background: linear-gradient(to bottom, rgb(255 255 255 / .55), rgb(255 255 255 / 0)); }
.vatio-label-pin { position: absolute; left: 50%; bottom: 1px; width: 7px; height: 7px; margin-left: -3.5px; border-radius: 999px; background: #fff; box-shadow: 0 0 0 3px rgb(255 255 255 / .18), 0 0 14px rgb(255 255 255 / .6); }
.vatio-label[data-pinned="1"] .vatio-label-pin { background: var(--color-volt); box-shadow: 0 0 0 3px rgb(200 243 60 / .22), 0 0 16px rgb(200 243 60 / .75); }
`
