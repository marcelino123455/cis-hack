import { useFrame } from '@react-three/fiber'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { Color, type Group, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three'
import { useUI } from '../store'
import { showFinding } from '../ui/hud/Findings'
import { env, getAttentionFocusForPart, getLive } from './live'
import { mergeStatic } from './merge'
import { ALERT, MUTED_MATERIAL, VOLT, WHITE } from './palette'
import { noRaycast } from './raycast'

/** Objetos 3D por id de equipo (para el contorno y la cámara). */
export const registry = new Map<string, Object3D>()
/** Mallas (hojas) de cada equipo: el contorno de postproceso necesita los meshes, no el grupo. */
export const meshRegistry = new Map<string, Object3D[]>()

interface Bound { mat: MeshStandardMaterial; color: Color; emissive: Color; ei: number; opacity: number; glow: number | null }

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
    // Las mallas estáticas con el mismo aspecto se fusionan ANTES de registrar materiales y mallas del contorno.
    const merged = mergeStatic(g)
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
          mat: sm, color: sm.color.clone(), emissive: sm.emissive.clone(), ei: sm.emissiveIntensity, opacity: sm.opacity,
          glow: typeof sm.userData.glow === 'number' ? (sm.userData.glow as number) : null,
        })
      }
    })
    bound.current = list
    meshRegistry.set(id, meshes)
    return () => { merged.undo(); registry.delete(id); meshRegistry.delete(id) }
  }, [id])

  // Firma de lo último aplicado: si nada cambió (lo habitual en reposo) no se toca ningún material.
  const last = useRef<{ t: number; dim: number; hov: number; sel: number; hl: number; alert: number; pulse: number; list: Bound[] | null }>({ t: -1, dim: -1, hov: -1, sel: -1, hl: -1, alert: -1, pulse: -1, list: null })
  useFrame(() => {
    const L = getLive(id)
    const pulse = L.hl > 0.001 || L.alert > 0.01 ? env.pulse : 0   // el pulso solo importa si hay resaltado o alerta
    const k = last.current
    const list = bound.current
    if (
      Math.abs(L.t - k.t) < 1e-4 && Math.abs(L.dim - k.dim) < 1e-4 && Math.abs(L.hov - k.hov) < 1e-4 && Math.abs(L.sel - k.sel) < 1e-4 &&
      Math.abs(L.hl - k.hl) < 1e-4 && Math.abs(L.alert - k.alert) < 1e-4 && Math.abs(pulse - k.pulse) < 1e-4 && list === k.list
    ) return
    k.t = L.t; k.dim = L.dim; k.hov = L.hov; k.sel = L.sel; k.hl = L.hl; k.alert = L.alert; k.pulse = pulse; k.list = list
    const hlK = L.hl * (0.5 + 0.5 * env.pulse)
    const alertK = L.alert * (0.62 + 0.38 * env.pulse)
    for (const b of list) {
      const m = b.mat
      m.color.copy(b.color).lerp(MUTED_MATERIAL, L.dim)
      if (m.transparent) m.opacity = b.opacity * (1 - 0.15 * L.dim)
      if (b.glow === null) {
        if (L.alert > 0.01) {
          m.color.lerp(ALERT, (0.38 + 0.25 * alertK + 0.12 * L.hov) * L.alert)
          m.emissive.copy(ALERT)
          m.emissiveIntensity = 0.10 * L.alert
        } else {
          m.emissive.copy(b.emissive)
          m.emissiveIntensity = b.ei > 0 ? b.ei * (1 - 0.85 * L.dim) : 0
        }
      } else {
        tmp.copy(L.color)
        if (L.alert > 0.01) {
          tmp.lerp(ALERT, Math.min(1, L.alert))
          if (L.hov > 0.01) tmp.lerp(WHITE, L.hov * 0.25)
          m.color.lerp(tmp, 0.8 * L.alert)
          m.emissive.copy(tmp)
          m.emissiveIntensity = b.glow * (0.15 + 0.13 * alertK + 0.07 * L.hov)
        } else {
          if (hlK > 0.001) tmp.lerp(VOLT, Math.min(1, hlK * 0.9))
          if (L.hov > 0.01) tmp.lerp(WHITE, L.hov * 0.22)
          m.emissive.copy(tmp)
          const intensity = Math.pow(L.t, 0.85)
          if (!m.emissiveMap) m.color.lerp(tmp, (0.46 + 0.34 * intensity) * (1 - L.dim))
          m.emissiveIntensity = b.glow * (0.06 + 0.46 * intensity) * (1 - L.dim) * (1 + 0.25 * L.hov + 0.35 * hlK + 0.2 * L.sel)
        }
      }
    }
  })

  return (
    <group
      ref={ref}
      userData={PART_DATA}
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

export { noRaycast }

const PART_DATA = { part: true }

/**
 * Grupo estático que NO es un equipo (carcasas, tuberías, cercos…): fusiona sus mallas idénticas igual que `Part`,
 * sin atenuación ni selección. Los `Part` que haya dentro se respetan.
 */
export function StaticBatch({ children }: { children: ReactNode }) {
  const ref = useRef<Group>(null)
  useLayoutEffect(() => mergeStatic(ref.current!).undo, [])
  return <group ref={ref}>{children}</group>
}
