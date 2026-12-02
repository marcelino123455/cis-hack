import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Vector3 } from 'three'
import { useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { plainShort } from '../ui/plainNames'
import { isAttentionActive, selectAttentionFoci } from './attention'
import { PARTS } from './layout'

/**
 * Etiquetas flotantes. Son DOM normal (una sola raíz de React, fuera del <Canvas>); un `LabelTracker`
 * dentro del Canvas proyecta el ancla 3D a pantalla y mueve el elemento cada frame (sin re-render).
 */
type Slot = 'hover' | 'sel'
interface Bound { id: string; root: HTMLDivElement }
const bound: Partial<Record<Slot, Bound>> = {}

function LabelCard({ slot, id }: { slot: Slot; id: string }) {
  const eq = useDataset((s) => s.byId[id])
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!root.current) return
    bound[slot] = { id, root: root.current }
    return () => { delete bound[slot] }
  }, [slot, id])
  return (
    <div ref={root} className="vatio-label" data-pinned={slot === 'sel' ? '1' : '0'} style={{ opacity: 0 }}>
      <div className="vatio-label-card">{eq?.floor ? `Piso ${eq.floor}` : plainShort(eq, 'Equipo eléctrico').replace(/^Chiller /, 'Enfriador ')}</div>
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
  // Los focos del modo atención ya tienen su propia tarjeta.
  const hideHover = attentionOn && hovered !== null && selectAttentionFoci(findings).some((f) => f.partIds.includes(hovered))
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 3 }}>
      {selected && PARTS[selected] && <LabelCard key={`s-${selected}`} slot="sel" id={selected} />}
      {!hideHover && hovered && hovered !== selected && PARTS[hovered] && <LabelCard key={`h-${hovered}`} slot="hover" id={hovered} />}
    </div>
  )
}

const v = new Vector3()

/** Dentro del Canvas: proyecta las anclas a la pantalla. */
export function LabelTracker() {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  useFrame(() => {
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
    }
  })
  return null
}

export const LABEL_CSS = /* css */ `
.vatio-label { position: absolute; padding-bottom: 20px; white-space: nowrap; pointer-events: none; will-change: transform; transition: opacity .18s ease;
  font-family: var(--font-sans); }
.vatio-label-card {
  max-width: 210px; white-space: normal; text-align: center;
  background: var(--color-panel-solid); border: 1px solid var(--color-line);
  border-radius: 12px; padding: 7px 11px; box-shadow: 0 8px 18px rgb(31 41 46 / 0.18);
  color: var(--color-ink); font-size: 14px; font-weight: 600;
}
.vatio-label[data-pinned="1"] .vatio-label-card { border-color: var(--color-volt); }
.vatio-label-stem { position: absolute; left: 50%; bottom: 5px; width: 1px; height: 15px; background: var(--color-line-strong); }
.vatio-label-pin { position: absolute; left: 50%; bottom: 1px; width: 7px; height: 7px; margin-left: -3.5px; border-radius: 999px; background: var(--color-ink-3); box-shadow: 0 0 0 2px var(--color-panel-solid); }
.vatio-label[data-pinned="1"] .vatio-label-pin { background: var(--color-volt); }
`
