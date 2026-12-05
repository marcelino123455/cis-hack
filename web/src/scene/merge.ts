import {
  type BufferGeometry, type InstancedMesh, Matrix4, type Material, Mesh, type MeshBasicMaterial,
  type MeshStandardMaterial, type Object3D, type Texture,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { sceneParams } from './params'
import { noRaycast } from './raycast'

/**
 * Fusión de geometría estática.
 *
 * La maqueta se escribe como cientos de `<mesh>` pequeños (bornes, aletas, perillas…), cada uno con su material:
 * ~520 draw calls en el pase principal, y la misma cuenta otra vez en las sombras y en el contorno de selección
 * (que vuelve a dibujar toda la escena). Aquí se fusionan, dentro de un grupo, las mallas que **se ven idénticas**
 * (mismo material, mismas sombras, mismo orden de dibujo) en una sola malla: el resultado es píxel a píxel el mismo,
 * con una fracción de las llamadas.
 *
 * Qué NO se fusiona (se queda como está):
 *  - instanciadas, con varios materiales, transparentes, con alfa, invisibles (p. ej. cajas de impacto) y shaders propios;
 *  - cualquier malla bajo un ancestro con `userData.noMerge` (ventiladores que giran, lámparas que parpadean…);
 *  - mallas dentro de un `Part` anidado (cada equipo fusiona lo suyo por separado: sus materiales se atenúan solos);
 *  - materiales con `userData.dynamic` (los anima otro código): solo se fusionan las mallas que comparten la MISMA instancia.
 */

type SimpleMaterial = MeshStandardMaterial | MeshBasicMaterial

export interface MergeResult {
  /** Devuelve las mallas originales al grafo y descarta las fusionadas (StrictMode / recarga en caliente). */
  undo: () => void
  /** Mallas candidatas fusionadas y mallas resultantes (para depurar). */
  merged: number
  into: number
}

const NOTHING: MergeResult = { undo: () => {}, merged: 0, into: 0 }
const MERGE_ENABLED = sceneParams().merge

const tex = (t: Texture | null | undefined) => (t ? t.uuid : '-')

/** Firma del aspecto de un material; null si no se debe fusionar. Dos materiales con la misma firma se ven igual. */
function materialKey(mat: Material): string | null {
  const m = mat as SimpleMaterial & { isMeshStandardMaterial?: boolean; isMeshBasicMaterial?: boolean }
  if (!m.isMeshStandardMaterial && !m.isMeshBasicMaterial) return null
  if (m.transparent || m.alphaTest > 0 || m.alphaMap || m.vertexColors || m.wireframe || m.userData.noMerge) return null
  if (m.userData.dynamic) return `u:${m.uuid}`
  const s = m as MeshStandardMaterial
  return [
    m.type, m.color.getHexString(), tex(m.map), m.side, m.toneMapped, m.depthWrite, m.depthTest, m.fog, m.userData.glow ?? '',
    m.isMeshStandardMaterial
      ? [s.roughness, s.metalness, s.emissive.getHexString(), s.emissiveIntensity, tex(s.emissiveMap), tex(s.roughnessMap), tex(s.metalnessMap), tex(s.normalMap), s.flatShading, s.envMapIntensity].join(',')
      : '',
  ].join('|')
}

const geometryShape = (g: BufferGeometry) => `${g.index ? 'i' : 'n'}:${Object.keys(g.attributes).sort().join(',')}`

const relative = new Matrix4()

/** Matriz de `o` respecto de `root` (sin depender de matrixWorld ni de lo que haya por encima de `root`). */
function relativeMatrix(o: Object3D, root: Object3D, out: Matrix4) {
  out.identity()
  for (let n: Object3D | null = o; n && n !== root; n = n.parent) {
    n.updateMatrix()
    out.premultiply(n.matrix)
  }
  return out
}

function blocked(o: Object3D, root: Object3D) {
  for (let n: Object3D | null = o; n && n !== root; n = n.parent) {
    if (n.userData.noMerge) return true
    if (n !== o && n.userData.part) return true   // un Part anidado fusiona lo suyo
  }
  return false
}

/** Fusiona las mallas estáticas bajo `root` por aspecto idéntico. Llamar en un layout effect, con los hijos ya montados. */
export function mergeStatic(root: Object3D): MergeResult {
  if (!MERGE_ENABLED) return NOTHING
  const buckets = new Map<string, Mesh[]>()
  root.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh || (m as InstancedMesh).isInstancedMesh || !m.visible || o === root) return
    if (Array.isArray(m.material) || !m.geometry || blocked(m, root)) return
    const mk = materialKey(m.material)
    if (mk === null) return
    if (relativeMatrix(m, root, relative).determinant() <= 0) return   // espejos: invertirían las caras
    const key = [
      mk, m.castShadow, m.receiveShadow, m.renderOrder, m.layers.mask, m.frustumCulled, m.raycast === noRaycast, geometryShape(m.geometry),
    ].join('#')
    let list = buckets.get(key)
    if (!list) buckets.set(key, (list = []))
    list.push(m)
  })

  const removed: { mesh: Mesh; parent: Object3D }[] = []
  const created: Mesh[] = []
  let merged = 0
  for (const list of buckets.values()) {
    if (list.length < 2) continue
    const parts = list.map((m) => m.geometry.clone().applyMatrix4(relativeMatrix(m, root, relative)))
    const geometry = mergeGeometries(parts, false)
    for (const p of parts) p.dispose()
    if (!geometry) continue
    const first = list[0]
    const out = new Mesh(geometry, first.material)
    out.castShadow = first.castShadow
    out.receiveShadow = first.receiveShadow
    out.renderOrder = first.renderOrder
    out.frustumCulled = first.frustumCulled
    out.layers.mask = first.layers.mask
    if (first.raycast === noRaycast) out.raycast = noRaycast
    out.matrixAutoUpdate = false
    out.userData.merged = list.length
    for (const m of list) {
      const parent = m.parent
      if (!parent) continue
      removed.push({ mesh: m, parent })
      parent.remove(m)
    }
    root.add(out)
    created.push(out)
    merged += list.length
  }
  if (!created.length) return NOTHING
  return {
    merged,
    into: created.length,
    undo() {
      for (const c of created) { c.removeFromParent(); c.geometry.dispose() }
      for (const r of removed) r.parent.add(r.mesh)
    },
  }
}
