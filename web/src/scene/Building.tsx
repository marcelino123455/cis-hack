import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  BackSide, Color, ExtrudeGeometry, type Group, type InstancedMesh, type MeshBasicMaterial,
  type PointLight, Object3D, Path, Shape, SRGBColorSpace,
} from 'three'
import { Facade } from './Glass'
import { useIntroDrop, useTintMaterial } from './hooks'
import { ATRIUM, CORE, D, FLOORS, H, ROOF_Y, SLAB, W, floorY } from './layout'
import { env, getLive } from './live'
import { Part, StaticBatch, glow } from './Part'
import { ALERT, MUTED_MATERIAL, SLAB_SIDE, TRIM, WALL, easeOutCubic, clamp01, heatColor, rng, smoothstep } from './palette'
import { floorPlanTextures, roofTexture, verticalGradientTexture } from './textures'

const SLAB_W = W + 0.4, SLAB_D = D + 0.4

/** Losa con (o sin) vacío de atrio. Geometría en m, cara superior en y=0 (espesor hacia abajo). */
function slabGeometry(hole: boolean, w = SLAB_W, d = SLAB_D, thickness = SLAB) {
  const s = new Shape()
  s.moveTo(-w / 2, -d / 2); s.lineTo(w / 2, -d / 2); s.lineTo(w / 2, d / 2); s.lineTo(-w / 2, d / 2); s.closePath()
  if (hole) {
    const p = new Path()
    // z mundial = −y de la forma
    p.moveTo(ATRIUM.x0, -ATRIUM.z0); p.lineTo(ATRIUM.x0, -ATRIUM.z1); p.lineTo(ATRIUM.x1, -ATRIUM.z1); p.lineTo(ATRIUM.x1, -ATRIUM.z0); p.closePath()
    s.holes.push(p)
  }
  const g = new ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  g.translate(0, -thickness, 0)
  return g
}

/** Anillo (fascia) alrededor de la losa. */
function fasciaGeometry(height: number, out = 0.45, inn = 0.12) {
  const s = new Shape()
  const a = W / 2 + out, b = D / 2 + out
  s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath()
  const h = new Path()
  const c = W / 2 + inn, e = D / 2 + inn
  h.moveTo(-c, -e); h.lineTo(-c, e); h.lineTo(c, e); h.lineTo(c, -e); h.closePath()
  s.holes.push(h)
  const g = new ExtrudeGeometry(s, { depth: height, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  return g
}

const inAtrium = (x: number, z: number, m = 0) => x > ATRIUM.x0 - m && x < ATRIUM.x1 + m && z > ATRIUM.z0 - m && z < ATRIUM.z1 + m
const inCore = (x: number, z: number, m = 0) => x > CORE.x0 - m && x < CORE.x1 + m && z > CORE.z0 - m && z < CORE.z1 + m

const dummy = new Object3D()
const tmpC = new Color()
const WARM = new Color('#ffe2b8')

/** Un piso completo: losa, fachada estructural, columnas, góndolas, luminarias y luz — todo es el equipo `light-N`. */
function Floor({ n }: { n: number }) {
  const id = `light-${n}`
  const y0 = floorY(n)
  const wrap = useRef<Group>(null)
  useIntroDrop(wrap, n - 1, FLOORS + 1)

  const tex = useMemo(() => {
    const t = floorPlanTextures()
    const a = t.albedo.clone(), e = t.emissive.clone()
    for (const x of [a, e]) {
      x.repeat.set(1 / SLAB_W, 1 / SLAB_D)
      x.offset.set(0.5, 0.5)
      x.colorSpace = SRGBColorSpace
      x.needsUpdate = true
    }
    return { a, e }
  }, [])

  const slabGeo = useMemo(() => slabGeometry(n >= 2), [n])
  const fasciaGeo = useMemo(() => fasciaGeometry(0.8), [])

  // ── columnas ──
  const columns = useMemo(() => {
    const out: [number, number][] = []
    for (const x of [-15, -9, -3, 3, 9, 15]) for (const z of [-9, -3, 3, 9]) {
      if (inAtrium(x, z, 0.4) || inCore(x, z, 0.6)) continue
      out.push([x, z])
    }
    return out
  }, [])
  const colRef = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = colRef.current
    if (!m) return
    columns.forEach(([x, z], i) => {
      dummy.position.set(x, y0 + (H - SLAB) / 2, z); dummy.scale.set(1, 1, 1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    })
    m.instanceMatrix.needsUpdate = true
  }, [columns, y0])

  // ── góndolas / displays ──
  const fixtures = useMemo(() => {
    const r = rng(100 + n * 17)
    const out: { x: number; z: number; sx: number; sy: number; sz: number; rot: number }[] = []
    for (let x = -16; x <= 16; x += 3.6) for (const z of [-9, -6, -3, 0, 3, 6, 9]) {
      if (inAtrium(x, z, 1.8) || inCore(x, z, 2.2)) continue
      if (r() < 0.38) continue
      out.push({ x: x + (r() - 0.5) * 0.8, z: z + (r() - 0.5) * 0.6, sx: 1.8 + r() * 1.2, sy: 0.7 + r() * 1.0, sz: 0.8 + r() * 0.5, rot: r() < 0.25 ? Math.PI / 2 : 0 })
    }
    return out
  }, [n])
  const fixRef = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = fixRef.current
    if (!m) return
    const c = new Color()
    fixtures.forEach((f, i) => {
      dummy.position.set(f.x, y0 + f.sy / 2, f.z); dummy.scale.set(f.sx, f.sy, f.sz); dummy.rotation.set(0, f.rot, 0); dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
      m.setColorAt(i, c.setHSL(0.58, 0.18, 0.53 + (i % 5) * 0.025))
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [fixtures, y0])

  // ── luminarias colgantes (instanciadas; las enciende `act`) ──
  const pend = useMemo(() => {
    const out: { x: number; z: number; thr: number }[] = []
    let i = 0
    for (let x = -16.5; x <= 16.5; x += 3) for (const z of [-9, -6, -3, 0, 3, 6, 9]) {
      if (inAtrium(x, z, 0.5) || inCore(x, z, 0.8)) continue
      out.push({ x, z, thr: (i++ * 0.6180339887 + n * 0.137) % 1 })
    }
    return out
  }, [n])
  const pendRef = useRef<InstancedMesh>(null)
  const pendMat = useRef<MeshBasicMaterial>(null)
  useLayoutEffect(() => {
    const m = pendRef.current
    if (!m) return
    pend.forEach((p, i) => {
      dummy.position.set(p.x, y0 + 3.15, p.z); dummy.scale.set(1, 1, 1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
      m.setColorAt(i, MUTED_MATERIAL)
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [pend, y0])

  const volMat = useRef<MeshBasicMaterial>(null)
  const lightRef = useRef<PointLight>(null)
  const lastAct = useRef(-1)
  const gradient = useMemo(() => verticalGradientTexture(), [])

  useFrame(() => {
    const L = getLive(id)
    const act = L.act
    const dimK = 1 - 0.88 * L.dim
    const hlK = L.hl * (0.5 + 0.5 * env.pulse)
    const alertK = L.alert * (0.62 + 0.38 * env.pulse)
    const m = pendRef.current
    const key = act + L.dim * 3 + hlK * 7 + L.hov * 5 + L.sel + alertK * 11
    if (m && Math.abs(key - lastAct.current) > 0.0008 && m.instanceColor) {
      lastAct.current = key
      heatColor(L.t, tmpC).lerp(WARM, 0.55)
      if (L.alert > 0.01) tmpC.lerp(ALERT, Math.min(1, L.alert * 0.92))
      const boost = 1 + 0.2 * L.hov + 0.4 * hlK + 0.25 * alertK
      for (let i = 0; i < pend.length; i++) {
        const on = smoothstep(pend[i].thr, pend[i].thr + 0.06, act * 1.04)
        const k = Math.min(1, on * dimK * boost)
        m.instanceColor.setXYZ(i,
          MUTED_MATERIAL.r + (tmpC.r - MUTED_MATERIAL.r) * k,
          MUTED_MATERIAL.g + (tmpC.g - MUTED_MATERIAL.g) * k,
          MUTED_MATERIAL.b + (tmpC.b - MUTED_MATERIAL.b) * k,
        )
      }
      m.instanceColor.needsUpdate = true
    }
    if (volMat.current) {
      volMat.current.color.copy(heatColor(L.t, tmpC)).lerp(WARM, 0.3)
      if (L.alert > 0.01) volMat.current.color.lerp(ALERT, Math.min(1, L.alert * 0.9))
      volMat.current.opacity = (0.01 + 0.055 * act) * dimK * (1 + 0.3 * L.hov + 0.4 * hlK + 0.7 * alertK)
    }
    if (lightRef.current) {
      lightRef.current.intensity = (3 + 14 * act) * dimK
      lightRef.current.color.copy(heatColor(L.t, tmpC)).lerp(WARM, 0.55)
      if (L.alert > 0.01) lightRef.current.color.lerp(ALERT, Math.min(1, L.alert * 0.85))
    }
  })

  const gMat = (k: number) => ({ glow: k })

  return (
    <group ref={wrap}>
      <Part id={id}>
        {/* losa (cara superior = planta de la tienda con brillo por consumo) */}
        <mesh geometry={slabGeo} position={[0, y0, 0]} receiveShadow castShadow>
          <meshStandardMaterial attach="material-0" color="#ffffff" map={tex.a} emissiveMap={tex.e} emissive="#ffffff" roughness={0.55} metalness={0.15} userData={gMat(0.9)} />
          <meshStandardMaterial attach="material-1" color={SLAB_SIDE} roughness={0.8} metalness={0.2} />
        </mesh>

        {/* fascia + borde luminoso */}
        <mesh geometry={fasciaGeo} position={[0, y0 - 0.62, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={TRIM} roughness={0.6} metalness={0.2} />
        </mesh>
        <EdgeGlow y={y0 - 0.22} />

        <Mullions n={n} />

        {/* columnas */}
        <instancedMesh ref={colRef} args={[undefined, undefined, columns.length]} castShadow receiveShadow frustumCulled={false}>
          <boxGeometry args={[0.5, H - SLAB, 0.5]} />
          <meshStandardMaterial color={WALL} roughness={0.75} metalness={0.15} />
        </instancedMesh>

        {/* góndolas */}
        <instancedMesh ref={fixRef} args={[undefined, undefined, fixtures.length]} castShadow receiveShadow frustumCulled={false}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#ffffff" roughness={0.6} metalness={0.25} />
        </instancedMesh>

        {/* luminarias colgantes */}
        <instancedMesh ref={pendRef} args={[undefined, undefined, pend.length]} frustumCulled={false}>
          <boxGeometry args={[1.8, 0.07, 0.16]} />
          <meshBasicMaterial ref={pendMat} color="#ffffff" toneMapped={false} />
        </instancedMesh>

        {/* volumen de luz del piso (se ve desde afuera a través del vidrio) */}
        <mesh position={[0, y0 + (H - SLAB) / 2, 0]} renderOrder={3}>
          <boxGeometry args={[W - 0.2, H - SLAB - 0.05, D - 0.2]} />
          <meshBasicMaterial
            ref={volMat} color="#ffd9a8" transparent opacity={0.1} side={BackSide}
            depthWrite={false} alphaMap={gradient} toneMapped={false}
          />
        </mesh>

        {/* ventanas del núcleo (cara sur): brillan con el piso */}
        <CoreWindows y0={y0} />

        {/* escalera mecánica entre este piso y el anterior */}
        {n >= 2 && <Escalator n={n} />}

        {/* caja de impacto (invisible): permite apuntar al piso entero */}
        <mesh visible={false} position={[0, y0 + (H - SLAB) / 2, 0]}>
          <boxGeometry args={[W, H - SLAB, D]} />
          <meshBasicMaterial side={BackSide} />
        </mesh>
      </Part>
      <pointLight ref={lightRef} position={[0, y0 + 3.3, 1]} distance={36} decay={1.4} intensity={10} color="#ffd9a8" />
    </group>
  )
}

function EdgeGlow({ y }: { y: number }) {
  const a = W / 2 + 0.45 + 0.012, b = D / 2 + 0.45 + 0.012
  const len = (n: number) => n * 2 + 0.9
  return (
    <group>
      {[b, -b].map((z) => (
        <mesh key={z} position={[0, y, z]}>
          <boxGeometry args={[len(W / 2), 0.08, 0.03]} />
          <meshStandardMaterial color={TRIM} emissive="#ffffff" userData={glow(1.3)} toneMapped={false} />
        </mesh>
      ))}
      {[a, -a].map((x) => (
        <mesh key={x} position={[x, y, 0]}>
          <boxGeometry args={[0.03, 0.08, len(D / 2)]} />
          <meshStandardMaterial color={TRIM} emissive="#ffffff" userData={glow(1.6)} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

function CoreWindows({ y0 }: { y0: number }) {
  const xs = [11.9, 13.3, 14.7, 16.1, 17.2]
  return (
    <group>
      {xs.map((x) => (
        <mesh key={x} position={[x, y0 + 2.0, CORE.z1 + 0.02]}>
          <boxGeometry args={[0.32, 2.5, 0.04]} />
          <meshStandardMaterial color={TRIM} emissive="#ffffff" userData={glow(0.9)} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

/** Escalera mecánica entre el piso n−1 y n, a través del atrio. */
function Escalator({ n }: { n: number }) {
  const x0 = ATRIUM.x0 + 0.6, x1 = ATRIUM.x1 - 0.6
  const yA = floorY(n - 1), yB = floorY(n)
  const len = Math.hypot(x1 - x0, yB - yA)
  const ang = Math.atan2(yB - yA, x1 - x0)
  const z = 2.0
  return (
    <group position={[(x0 + x1) / 2, (yA + yB) / 2 + 0.3, z]} rotation={[0, 0, ang]}>
      <mesh castShadow>
        <boxGeometry args={[len, 0.5, 1.3]} />
        <meshStandardMaterial color={SLAB_SIDE} roughness={0.55} metalness={0.25} />
      </mesh>
      {[-0.62, 0.62].map((dz) => (
        <group key={dz}>
          <mesh position={[0, 0.65, dz]}>
            <boxGeometry args={[len, 0.9, 0.04]} />
            <meshStandardMaterial color="#9fc6e6" transparent opacity={0.25} roughness={0.1} metalness={0.2} depthWrite={false} />
          </mesh>
          <mesh position={[0, 1.12, dz]}>
            <boxGeometry args={[len, 0.05, 0.09]} />
            <meshStandardMaterial color={TRIM} emissive="#ffffff" userData={glow(0.7)} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/** Cubierta: losa con lucernario sobre el atrio, parapeto y borde luminoso (color del aire acondicionado). */
function RoofShell() {
  const wrap = useRef<Group>(null)
  useIntroDrop(wrap, FLOORS, FLOORS + 1)
  const slab = useMemo(() => slabGeometry(false, SLAB_W + 1.6, SLAB_D + 1.6), [])
  const tex = useMemo(() => {
    const t = roofTexture().clone()
    t.repeat.set(1 / 9, 1 / 9)
    t.offset.set(0.5, 0.5)
    t.needsUpdate = true
    return t
  }, [])
  const edge = useTintMaterial('tg-tr2', 0.85)
  const hw = W / 2 + 0.9, hd = D / 2 + 0.9
  const ph = 1.0
  const pt = 0.3
  return (
    <group ref={wrap}>
      <StaticBatch>
      <mesh geometry={slab} position={[0, ROOF_Y, 0]} receiveShadow castShadow>
        <meshStandardMaterial attach="material-0" color="#ffffff" map={tex} roughness={0.9} metalness={0.05} />
        <meshStandardMaterial attach="material-1" color={SLAB_SIDE} roughness={0.6} metalness={0.15} />
      </mesh>
      {/* parapeto */}
      {[hd, -hd].map((z) => (
        <mesh key={z} position={[0, ROOF_Y + ph / 2, z]} castShadow receiveShadow>
          <boxGeometry args={[hw * 2, ph, pt]} />
          <meshStandardMaterial color={SLAB_SIDE} roughness={0.55} metalness={0.15} />
        </mesh>
      ))}
      {[hw, -hw].map((x) => (
        <mesh key={x} position={[x, ROOF_Y + ph / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[pt, ph, hd * 2 - pt]} />
          <meshStandardMaterial color={SLAB_SIDE} roughness={0.55} metalness={0.15} />
        </mesh>
      ))}
      {[hd, -hd].map((z) => (
        <mesh key={`e${z}`} position={[0, ROOF_Y + ph + 0.02, z]} material={edge}>
          <boxGeometry args={[hw * 2 + 0.02, 0.05, 0.12]} />
        </mesh>
      ))}
      {[hw, -hw].map((x) => (
        <mesh key={`f${x}`} position={[x, ROOF_Y + ph + 0.02, 0]} material={edge}>
          <boxGeometry args={[0.12, 0.05, hd * 2]} />
        </mesh>
      ))}
      {/* penthouse del núcleo */}
      <mesh position={[(CORE.x0 + CORE.x1) / 2, ROOF_Y + 1.6, (CORE.z0 + CORE.z1) / 2]} castShadow receiveShadow>
        <boxGeometry args={[CORE.x1 - CORE.x0 + 0.4, 3.2, CORE.z1 - CORE.z0 + 0.4]} />
        <meshStandardMaterial color={WALL} roughness={0.7} metalness={0.3} />
      </mesh>
      </StaticBatch>
    </group>
  )
}

/** Montantes y largueros de la fachada de un piso (instanciados). */
function Mullions({ n }: { n: number }) {
  const ref = useRef<InstancedMesh>(null)
  const y0 = floorY(n)
  const items = useMemo(() => {
    const out: { p: [number, number, number]; s: [number, number, number] }[] = []
    const hh = H
    const yc = y0 - 0.2 + hh / 2
    for (let x = -W / 2; x <= W / 2 + 0.01; x += 3) {
      for (const z of [-D / 2, D / 2]) out.push({ p: [x, yc, z], s: [0.14, hh, 0.26] })
    }
    for (let z = -D / 2 + 3; z < D / 2 - 0.01; z += 3) {
      for (const x of [-W / 2, W / 2]) out.push({ p: [x, yc, z], s: [0.26, hh, 0.14] })
    }
    const y = y0 + 2.5
    out.push({ p: [0, y, D / 2], s: [W, 0.09, 0.2] })
    out.push({ p: [0, y, -D / 2], s: [W, 0.09, 0.2] })
    out.push({ p: [W / 2, y, 0], s: [0.2, 0.09, D] })
    out.push({ p: [-W / 2, y, 0], s: [0.2, 0.09, D] })
    return out
  }, [y0])
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    items.forEach((it, i) => {
      dummy.position.set(...it.p); dummy.scale.set(...it.s); dummy.rotation.set(0, 0, 0); dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    })
    m.instanceMatrix.needsUpdate = true
  }, [items])
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} castShadow frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={TRIM} roughness={0.5} metalness={0.25} />
    </instancedMesh>
  )
}

/** Núcleo de escaleras/ascensores (opaco). Crece desde el suelo durante la intro. */
function Core() {
  const ref = useRef<Group>(null)
  useFrame(() => {
    const g = ref.current
    if (!g) return
    const p = env.intro >= 1 ? 1 : easeOutCubic(clamp01((env.intro - 0.05) / 0.5))
    g.scale.y = Math.max(p, 0.0001)
  })
  return (
    <group ref={ref}>
      <mesh position={[(CORE.x0 + CORE.x1) / 2, ROOF_Y / 2, (CORE.z0 + CORE.z1) / 2]} castShadow receiveShadow>
        <boxGeometry args={[CORE.x1 - CORE.x0, ROOF_Y, CORE.z1 - CORE.z0]} />
        <meshStandardMaterial color={WALL} roughness={0.75} metalness={0.2} />
      </mesh>
    </group>
  )
}

/** Marquesina de acceso en la fachada sur. */
function Entrance() {
  const wrap = useRef<Group>(null)
  useIntroDrop(wrap, 0, FLOORS + 1)
  const mat = useTintMaterial('light-1', 1.2)
  return (
    <group ref={wrap}>
      <StaticBatch>
      <group position={[-6, 0, D / 2 + 0.2]}>
        <mesh position={[0, 3.7, 2.2]} castShadow>
          <boxGeometry args={[10, 0.3, 4.6]} />
          <meshStandardMaterial color={SLAB_SIDE} roughness={0.5} metalness={0.25} />
        </mesh>
        <mesh position={[0, 3.52, 2.2]} material={mat}>
          <boxGeometry args={[9.6, 0.05, 4.2]} />
        </mesh>
        {[-4.7, 4.7].map((x) => (
          <mesh key={x} position={[x, 1.85, 4.2]} castShadow>
            <cylinderGeometry args={[0.1, 0.1, 3.7, 12]} />
            <meshStandardMaterial color="#c3ccd8" roughness={0.3} metalness={0.9} />
          </mesh>
        ))}
      </group>
      </StaticBatch>
    </group>
  )
}

export function Building() {
  const floors = useMemo(() => Array.from({ length: FLOORS }, (_, i) => i + 1), [])
  return (
    <group>
      {floors.map((n) => <Floor key={n} n={n} />)}
      <RoofShell />
      <Core />
      <Entrance />
      <Facade w={W + 0.1} d={D + 0.1} h={ROOF_Y} />
    </group>
  )
}
