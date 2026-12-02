import { useFrame } from '@react-three/fiber'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { Color, type Group, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three'
import { useUI } from '../store'
import { showFinding } from '../ui/hud/Findings'
import { env, getAttentionFocusForPart, getLive } from './live'
import { ALERT, VOLT, WHITE } from './palette'

/** Objetos 3D por id de equipo (para el contorno y la cámara). */
export const registry = new Map<string, Object3D>()
/** Mallas (hojas) de cada equipo: el contorno de postproceso necesita los meshes, no el grupo. */
export const meshRegistry = new Map<string, Object3D[]>()

interface Bound { mat: MeshStandardMaterial; color: Color; emissive: Color; ei: number; glow: number | null }

const tmp = new Color()

/**
 * Envuelve un equipo: gestiona hover/clic, y cada frame aplica sobre sus materiales
 *  - los que declaran `userData.glow = k`: emisivo = rampa de calor del consumo (× k),
 *  - el resto: atenuación cuando otro equipo está resaltado/seleccionado.
 * Los materiales de un Part NO deben compartirse con otros Parts.
 */
export function Part({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<Group>(null)
  const bound = useRef<Bound[]>([])

  useLayoutEffect(() => {
    const g = ref.current!
    registry.set(id, g)
    const seen = new Set<Material>()
    const list: Bound[] = []
    const meshes: Object3D[] = []
    g.traverse((o) => {
      const m = (o as Mesh).material as Material | Material[] | undefined
      if (!m) return
      if ((o as Mesh).isMesh && o.visible && !(Array.isArray(m) ? m[0] : m).transparent) meshes.push(o)
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (seen.has(mat) || !(mat as MeshStandardMaterial).isMeshStandardMaterial) continue
        seen.add(mat)
        const sm = mat as MeshStandardMaterial
        list.push({
          mat: sm, color: sm.color.clone(), emissive: sm.emissive.clone(), ei: sm.emissiveIntensity,
          glow: typeof sm.userData.glow === 'number' ? (sm.userData.glow as number) : null,
        })
      }
    })
    bound.current = list
    meshRegistry.set(id, meshes)
    return () => { registry.delete(id); meshRegistry.delete(id) }
  }, [id])

  useFrame(() => {
    const L = getLive(id)
    const hlK = L.hl * (0.5 + 0.5 * env.pulse)
    const alertK = L.alert * (0.62 + 0.38 * env.pulse)
    for (const b of bound.current) {
      const m = b.mat
      if (b.glow === null) {
        if (L.alert > 0.01) {
          m.color.copy(b.color).lerp(ALERT, 0.48 * L.alert)
          m.emissive.copy(ALERT)
          m.emissiveIntensity = (0.42 + 0.55 * alertK + 0.55 * L.hov) * L.alert
        } else {
          m.color.copy(b.color).multiplyScalar(1 - 0.62 * L.dim)
          m.emissive.copy(b.emissive)
          m.emissiveIntensity = b.ei > 0 ? b.ei * (1 - 0.85 * L.dim) : 0
        }
      } else {
        tmp.copy(L.color)
        if (L.alert > 0.01) {
          tmp.lerp(ALERT, Math.min(1, L.alert))
          if (L.hov > 0.01) tmp.lerp(WHITE, L.hov * 0.25)
          m.emissive.copy(tmp)
          m.emissiveIntensity = b.glow * (1.45 + 1.35 * alertK + 0.9 * L.hov)
        } else {
          if (hlK > 0.001) tmp.lerp(VOLT, Math.min(1, hlK * 0.9))
          if (L.hov > 0.01) tmp.lerp(WHITE, L.hov * 0.22)
          m.emissive.copy(tmp)
          const base = 0.1 + 2.0 * Math.pow(L.t, 0.85)
          m.emissiveIntensity = b.glow * base * (1 - 0.94 * L.dim) * (1 + 0.8 * L.hov + 1.5 * hlK + 0.45 * L.sel)
        }
      }
    }
  })

  return (
    <group
      ref={ref}
      onPointerOver={(e) => {
        e.stopPropagation()
        const ui = useUI.getState()
        ui.hover(id)
        const focus = getAttentionFocusForPart(id)
        if (focus) ui.setHoveredFinding(focus.finding.id)
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        const ui = useUI.getState()
        if (ui.hoveredId === id) ui.hover(null)
        const focus = getAttentionFocusForPart(id)
        if (focus && ui.hoveredFindingId === focus.finding.id) ui.setHoveredFinding(null)
        document.body.style.cursor = ''
      }}
      onClick={(e) => {
        e.stopPropagation()
        const focus = getAttentionFocusForPart(id)
        if (focus) {
          showFinding(focus.finding, { fromAttention: true })
          return
        }
        const ui = useUI.getState()
        ui.select(id)
        ui.flyTo(id)
      }}
    >
      {children}
    </group>
  )
}

/** Helper: marca un material como "brillo por consumo" con ganancia k. Úsalo como `userData={glow(1)}`. */
export const glow = (k = 1) => ({ glow: k })

/** Raycast nulo: la geometría decorativa (vidrio, etc.) no intercepta el puntero. */
export const noRaycast = () => null
