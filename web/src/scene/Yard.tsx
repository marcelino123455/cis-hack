import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  AdditiveBlending, Color, CatmullRomCurve3, DoubleSide, type InstancedMesh, type Mesh, type MeshBasicMaterial,
  Object3D, RepeatWrapping, Vector3,
} from 'three'
import { useGlassMaterial } from './Glass'
import { useIntroDrop } from './hooks'
import { ANNEX, FLOORS, POLE, PARTS, WIRE_FAR, WIRE_Y, YARD, sag } from './layout'
import { env, getLive } from './live'
import { Part, glow, noRaycast } from './Part'
import { EMERG, clamp01 } from './palette'
import { fenceTexture, finsTexture } from './textures'
import type { Group } from 'three'

const dummy = new Object3D()
const STEEL_BLUE = '#5b6c83'

function centerOf(id: string): [number, number] {
  const c = PARTS[id].c
  return [c[0], c[2]]
}

/** Transformador de potencia en baño de aceite: cuba, radiadores, conservador, bornes de AT/BT. */
function Transformer({ id, s }: { id: 'tr-1' | 'tr-2'; s: number }) {
  const [x, z] = centerOf(id)
  const fins = useRef<InstancedMesh>(null)
  const tw = 1.9 * s, th = 1.5 * s, td = 1.4 * s
  useLayoutEffect(() => {
    const m = fins.current
    if (!m) return
    let i = 0
    for (const side of [-1, 1]) {
      for (let k = 0; k < 9; k++) {
        dummy.position.set(side * (tw / 2 + 0.28 * s), 0.2 + th / 2 - 0.05, (k - 4) * 0.13 * s * 1.15)
        dummy.scale.set(1, 1, 1); dummy.updateMatrix()
        m.setMatrixAt(i++, dummy.matrix)
      }
    }
    m.instanceMatrix.needsUpdate = true
  }, [tw, th, s])
  return (
    <Part id={id}>
      <group position={[x, 0, z]}>
        <mesh position={[0, 0.09, 0]} receiveShadow>
          <boxGeometry args={[tw + 1.7 * s, 0.18, td + 0.7]} />
          <meshStandardMaterial color="#2d3541" roughness={0.85} metalness={0.1} />
        </mesh>
        <mesh position={[0, 0.18 + th / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[tw, th, td]} />
          <meshStandardMaterial color={STEEL_BLUE} roughness={0.42} metalness={0.7} />
        </mesh>
        <mesh position={[0, 0.18 + th + 0.04, 0]} castShadow>
          <boxGeometry args={[tw + 0.1, 0.08, td + 0.1]} />
          <meshStandardMaterial color="#3d4a5e" roughness={0.4} metalness={0.8} />
        </mesh>
        {/* radiadores */}
        <instancedMesh ref={fins} args={[undefined, undefined, 18]} castShadow frustumCulled={false}>
          <boxGeometry args={[0.06 * s, th - 0.1, 0.52 * s]} />
          <meshStandardMaterial color="#6a7b92" roughness={0.45} metalness={0.7} />
        </instancedMesh>
        {[-1, 1].map((side) => (
          <group key={side}>
            <mesh position={[side * (tw / 2 + 0.15 * s), 0.3, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.07 * s, 0.07 * s, 1.35 * s, 10]} />
              <meshStandardMaterial color="#47566b" roughness={0.4} metalness={0.8} />
            </mesh>
            <mesh position={[side * (tw / 2 + 0.15 * s), 0.18 + th - 0.12, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.07 * s, 0.07 * s, 1.35 * s, 10]} />
              <meshStandardMaterial color="#47566b" roughness={0.4} metalness={0.8} />
            </mesh>
          </group>
        ))}
        {/* conservador */}
        <mesh position={[0.1 * s, 0.18 + th + 0.5 * s, -0.25 * s]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.26 * s, 0.26 * s, 1.6 * s, 20]} />
          <meshStandardMaterial color="#4c5c72" roughness={0.4} metalness={0.8} />
        </mesh>
        {/* bornes de alta tensión */}
        {[-0.5, 0, 0.5].map((dx) => (
          <group key={dx} position={[dx * s, 0.18 + th + 0.08, 0.32 * s]}>
            <mesh position={[0, 0.3 * s, 0]} castShadow>
              <cylinderGeometry args={[0.07 * s, 0.09 * s, 0.6 * s, 10]} />
              <meshStandardMaterial color="#c8b79a" roughness={0.4} metalness={0.2} />
            </mesh>
            {[0.14, 0.28, 0.42].map((h) => (
              <mesh key={h} position={[0, h * s, 0]}>
                <cylinderGeometry args={[0.16 * s, 0.16 * s, 0.035, 14]} />
                <meshStandardMaterial color="#d7c7a8" roughness={0.4} metalness={0.2} />
              </mesh>
            ))}
            <mesh position={[0, 0.64 * s, 0]}>
              <sphereGeometry args={[0.07 * s, 10, 8]} />
              <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(2.2)} toneMapped={false} />
            </mesh>
          </group>
        ))}
        {/* bornes de baja tensión (frente) */}
        {[-0.55, -0.18, 0.18, 0.55].map((dx) => (
          <mesh key={dx} position={[dx * s, 0.18 + th + 0.28 * s, 0.5 * s]} castShadow>
            <cylinderGeometry args={[0.05 * s, 0.06 * s, 0.4 * s, 8]} />
            <meshStandardMaterial color="#b7a98f" roughness={0.45} metalness={0.3} />
          </mesh>
        ))}
        {/* franjas luminosas (carga) */}
        <mesh position={[0, 0.5, td / 2 + 0.02]}>
          <boxGeometry args={[tw - 0.2, 0.12, 0.04]} />
          <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(1.8)} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.18 + th * 0.62, td / 2 + 0.02]}>
          <boxGeometry args={[0.1, th * 0.5, 0.04]} />
          <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(1.6)} toneMapped={false} />
        </mesh>
      </group>
    </Part>
  )
}

/** Celda de llegada de media tensión: tres módulos con mímico luminoso. */
function MvCell() {
  const id = 'mv-cell'
  const [x, z] = centerOf(id)
  return (
    <Part id={id}>
      <group position={[x, 0, z]}>
        <mesh position={[0, 0.09, 0]} receiveShadow>
          <boxGeometry args={[4.8, 0.18, 2.0]} />
          <meshStandardMaterial color="#2d3541" roughness={0.85} metalness={0.1} />
        </mesh>
        {[-1.45, 0, 1.45].map((dx) => (
          <group key={dx} position={[dx, 0, 0]}>
            <mesh position={[0, 1.3, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.4, 2.2, 1.4]} />
              <meshStandardMaterial color="#8c98a8" roughness={0.5} metalness={0.55} />
            </mesh>
            <mesh position={[0, 1.25, 0.72]}>
              <boxGeometry args={[1.18, 1.8, 0.05]} />
              <meshStandardMaterial color="#6e7b8d" roughness={0.5} metalness={0.55} />
            </mesh>
            {/* mímico */}
            <mesh position={[0, 1.85, 0.76]}>
              <boxGeometry args={[0.7, 0.28, 0.04]} />
              <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(1.4)} toneMapped={false} />
            </mesh>
            {[-0.3, 0, 0.3].map((lx) => (
              <mesh key={lx} position={[lx, 1.4, 0.76]}>
                <boxGeometry args={[0.12, 0.12, 0.04]} />
                <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(2.2)} toneMapped={false} />
              </mesh>
            ))}
            <mesh position={[0, 2.43, 0]}>
              <boxGeometry args={[1.46, 0.07, 1.46]} />
              <meshStandardMaterial color="#4a5668" roughness={0.45} metalness={0.7} />
            </mesh>
          </group>
        ))}
        {/* barra luminosa superior */}
        <mesh position={[0, 2.5, 0.74]}>
          <boxGeometry args={[4.3, 0.06, 0.06]} />
          <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(1.6)} toneMapped={false} />
        </mesh>
      </group>
    </Part>
  )
}

/** Grupo electrógeno en contenedor insonorizado. Apagado: solo un halo tenue y una lámpara de espera. */
function Generator() {
  const id = 'generator'
  const [x, z] = centerOf(id)
  const louv = useRef<InstancedMesh>(null)
  const halo = useRef<MeshBasicMaterial>(null)
  const lamp = useRef<Mesh>(null)
  useLayoutEffect(() => {
    const m = louv.current
    if (!m) return
    for (let i = 0; i < 12; i++) {
      dummy.position.set(-1.6 + i * 0.28, 1.5, 1.14); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  }, [])
  useFrame(() => {
    const L = getLive(id)
    if (halo.current) halo.current.opacity = (0.07 + 0.05 * Math.sin(env.time * 1.3)) * (1 - 0.8 * L.dim) * (1 + 1.2 * L.hov + 1.0 * L.hl)
    if (lamp.current) (lamp.current.material as MeshBasicMaterial).color.copy(EMERG).multiplyScalar(0.6 + 0.9 * env.pulse * 0.6)
  })
  return (
    <Part id={id}>
      <group position={[x, 0, z]}>
        <mesh position={[0, 0.18, 0]} castShadow receiveShadow>
          <boxGeometry args={[6.3, 0.36, 2.5]} />
          <meshStandardMaterial color="#1b222c" roughness={0.6} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.36 + 1.1, 0]} castShadow receiveShadow>
          <boxGeometry args={[6, 2.2, 2.3]} />
          <meshStandardMaterial color="#4a5462" roughness={0.55} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.36 + 0.5, 1.17]}>
          <boxGeometry args={[6.02, 0.14, 0.04]} />
          <meshStandardMaterial color="#b8892a" roughness={0.5} metalness={0.3} emissive="#b8892a" emissiveIntensity={0.05} />
        </mesh>
        <instancedMesh ref={louv} args={[undefined, undefined, 12]} frustumCulled={false}>
          <boxGeometry args={[0.2, 0.9, 0.04]} />
          <meshStandardMaterial color="#0b0f15" roughness={0.4} metalness={0.8} />
        </instancedMesh>
        {/* panel de control */}
        <mesh position={[3.04, 1.1, 0.4]}>
          <boxGeometry args={[0.1, 1.0, 0.9]} />
          <meshStandardMaterial color="#27303c" roughness={0.5} metalness={0.6} />
        </mesh>
        <mesh position={[3.1, 1.3, 0.4]}>
          <boxGeometry args={[0.03, 0.32, 0.55]} />
          <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(1.4)} toneMapped={false} />
        </mesh>
        {/* silenciador y chimenea */}
        <mesh position={[-2.0, 3.0, -0.5]} castShadow>
          <cylinderGeometry args={[0.32, 0.32, 1.1, 18]} />
          <meshStandardMaterial color="#2a323d" roughness={0.45} metalness={0.8} />
        </mesh>
        <mesh position={[-2.0, 3.9, -0.5]} castShadow>
          <cylinderGeometry args={[0.13, 0.13, 1.4, 12]} />
          <meshStandardMaterial color="#323c49" roughness={0.45} metalness={0.8} />
        </mesh>
        {/* lámpara de espera (violeta) */}
        <mesh ref={lamp} position={[2.8, 2.55, 1.0]}>
          <sphereGeometry args={[0.1, 12, 10]} />
          <meshBasicMaterial color="#c084fc" toneMapped={false} />
        </mesh>
        {/* halo de reposo en el suelo */}
        <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
          <ringGeometry args={[3.7, 4.5, 64]} />
          <meshBasicMaterial ref={halo} color="#c084fc" transparent opacity={0.08} blending={AdditiveBlending} depthWrite={false} toneMapped={false} side={DoubleSide} />
        </mesh>
      </group>
    </Part>
  )
}

/** Poste de entrada de la red (22,9 kV): fuste, cruceta, aisladores, ondas de energía y líneas aéreas. */
function GridPole() {
  const id = 'grid'
  const ring = useRef<Mesh>(null)
  const ring2 = useRef<Mesh>(null)
  const ringMat = useRef<MeshBasicMaterial>(null)
  const ringMat2 = useRef<MeshBasicMaterial>(null)
  const wires = useMemo(() => {
    return [-1.5, 1.5].map((dx) => {
      const a = new Vector3(WIRE_FAR[0], WIRE_FAR[1], WIRE_FAR[2] + dx * 0.6)
      const b = new Vector3(POLE[0] + dx, WIRE_Y, POLE[2])
      const pts = sag([a.x, a.y, a.z], [b.x, b.y, b.z], 9, 1.6).map((p) => new Vector3(...p))
      return new CatmullRomCurve3(pts)
    })
  }, [])
  useFrame(() => {
    const L = getLive(id)
    const k = 0.25 + 0.75 * L.act
    for (const [r, m, off] of [[ring.current, ringMat.current, 0], [ring2.current, ringMat2.current, 0.5]] as const) {
      if (!r || !m) continue
      const ph = (env.time * 0.45 + off) % 1
      r.scale.setScalar(0.6 + ph * 3.4)
      m.opacity = (1 - ph) * (1 - ph) * 0.35 * k * (1 - 0.8 * L.dim) * (1 + 1.5 * L.hov)
    }
  })
  const top = 11.8
  return (
    <Part id={id}>
      <group position={[POLE[0], 0, POLE[2]]}>
        <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.1, 0.6, 1.1]} />
          <meshStandardMaterial color="#4a5260" roughness={0.9} metalness={0.05} />
        </mesh>
        <mesh position={[0, top / 2, 0]} castShadow>
          <cylinderGeometry args={[0.14, 0.24, top, 14]} />
          <meshStandardMaterial color="#8d97a6" roughness={0.75} metalness={0.15} />
        </mesh>
        <mesh position={[0, 11.1, 0]} castShadow>
          <boxGeometry args={[3.8, 0.16, 0.18]} />
          <meshStandardMaterial color="#27303c" roughness={0.4} metalness={0.85} />
        </mesh>
        {/* aisladores */}
        {[-1.5, 0, 1.5].map((dx) => (
          <group key={dx} position={[dx, 11.1, 0]}>
            <mesh position={[0, 0.32, 0]} castShadow>
              <cylinderGeometry args={[0.06, 0.09, 0.5, 10]} />
              <meshStandardMaterial color="#cfc3aa" roughness={0.4} metalness={0.2} />
            </mesh>
            {[0.12, 0.26, 0.4].map((h) => (
              <mesh key={h} position={[0, h, 0]}>
                <cylinderGeometry args={[0.15, 0.15, 0.03, 12]} />
                <meshStandardMaterial color="#ddd2ba" roughness={0.4} metalness={0.2} />
              </mesh>
            ))}
            <mesh position={[0, 0.62, 0]}>
              <sphereGeometry args={[0.1, 12, 10]} />
              <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(2.4)} toneMapped={false} />
            </mesh>
          </group>
        ))}
        {/* caja de medición */}
        <mesh position={[0.28, 3.4, 0]} castShadow>
          <boxGeometry args={[0.4, 0.8, 0.34]} />
          <meshStandardMaterial color="#323c49" roughness={0.45} metalness={0.7} />
        </mesh>
        {/* ondas de energía */}
        <mesh ref={ring} position={[0, top + 0.1, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={2}>
          <torusGeometry args={[1.0, 0.025, 6, 48]} />
          <meshBasicMaterial ref={ringMat} color="#c8f33c" transparent opacity={0.2} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh ref={ring2} position={[0, top + 0.1, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={2}>
          <torusGeometry args={[1.0, 0.025, 6, 48]} />
          <meshBasicMaterial ref={ringMat2} color="#c8f33c" transparent opacity={0.2} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      {/* fases adicionales (cableado aéreo estático) */}
      {wires.map((c, i) => (
        <mesh key={i}>
          <tubeGeometry args={[c, 40, 0.035, 5, false]} />
          <meshStandardMaterial color="#1a212b" roughness={0.4} metalness={0.8} />
        </mesh>
      ))}
    </Part>
  )
}

/** Cerco del patio con postes, rieles, malla ciclónica y línea de seguridad en el suelo. */
function Fence() {
  const { x0, x1, z0, z1 } = YARD
  const posts = useRef<InstancedMesh>(null)
  const mesh = useMemo(() => {
    const t = fenceTexture().clone()
    t.wrapS = t.wrapT = RepeatWrapping
    t.needsUpdate = true
    return t
  }, [])
  const list = useMemo(() => {
    const out: [number, number][] = []
    for (let x = x0; x <= x1 + 0.01; x += 2.75) { out.push([x, z0]); out.push([x, z1]) }
    for (let z = z0 + 2.75; z < z1 - 0.01; z += 2.75) { out.push([x0, z]); out.push([x1, z]) }
    return out
  }, [x0, x1, z0, z1])
  useLayoutEffect(() => {
    const m = posts.current
    if (!m) return
    list.forEach(([x, z], i) => {
      dummy.position.set(x, 1.1, z); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix)
    })
    m.instanceMatrix.needsUpdate = true
  }, [list])
  const panel = (len: number) => {
    const t = mesh.clone()
    t.repeat.set(len / 1.2, 2.0 / 1.2)
    t.needsUpdate = true
    return t
  }
  const lenX = x1 - x0, lenZ = z1 - z0
  const mx = useMemo(() => panel(lenX), [lenX]) // eslint-disable-line react-hooks/exhaustive-deps
  const mz = useMemo(() => panel(lenZ), [lenZ]) // eslint-disable-line react-hooks/exhaustive-deps
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  return (
    <group>
      <instancedMesh ref={posts} args={[undefined, undefined, list.length]} castShadow frustumCulled={false}>
        <cylinderGeometry args={[0.05, 0.05, 2.2, 8]} />
        <meshStandardMaterial color="#8a95a5" roughness={0.4} metalness={0.8} />
      </instancedMesh>
      {[z0, z1].map((z) => (
        <mesh key={z} position={[cx, 1.1, z]} raycast={noRaycast}>
          <planeGeometry args={[lenX, 2.0]} />
          <meshBasicMaterial map={mx} transparent alphaTest={0.3} side={DoubleSide} color="#9fb2cc" depthWrite={false} />
        </mesh>
      ))}
      {[x0, x1].map((x) => (
        <mesh key={x} position={[x, 1.1, cz]} rotation={[0, Math.PI / 2, 0]} raycast={noRaycast}>
          <planeGeometry args={[lenZ, 2.0]} />
          <meshBasicMaterial map={mz} transparent alphaTest={0.3} side={DoubleSide} color="#9fb2cc" depthWrite={false} />
        </mesh>
      ))}
      {/* línea de seguridad (ámbar tenue) en el suelo */}
      {[z0 + 0.5, z1 - 0.5].map((z) => (
        <mesh key={z} position={[cx, 0.045, z]} raycast={noRaycast}>
          <boxGeometry args={[lenX - 1, 0.02, 0.08]} />
          <meshBasicMaterial color="#d89a2b" toneMapped={false} />
        </mesh>
      ))}
      {[x0 + 0.5, x1 - 0.5].map((x) => (
        <mesh key={x} position={[x, 0.045, cz]} raycast={noRaycast}>
          <boxGeometry args={[0.08, 0.02, lenZ - 1]} />
          <meshBasicMaterial color="#d89a2b" toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

/** Tablero eléctrico de la sala técnica: gabinete modular con cabecera y LEDs luminosos. */
function Cabinet({ id, modules }: { id: string; modules: number }) {
  const spec = PARTS[id]
  const [x, , z] = spec.c
  const [w, h, d] = spec.s
  return (
    <Part id={id}>
      <group position={[x, 0, z]}>
        <mesh position={[0, h / 2 + 0.05, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color="#2a3340" roughness={0.5} metalness={0.65} />
        </mesh>
        {Array.from({ length: modules }, (_, i) => {
          const mw = w / modules
          const px = -w / 2 + mw * (i + 0.5)
          return (
            <group key={i} position={[px, h / 2 + 0.05, d / 2 + 0.02]}>
              <mesh>
                <boxGeometry args={[mw - 0.07, h - 0.45, 0.04]} />
                <meshStandardMaterial color="#394556" roughness={0.45} metalness={0.65} />
              </mesh>
              <mesh position={[mw / 2 - 0.12, 0.2, 0.03]}>
                <boxGeometry args={[0.05, 0.5, 0.03]} />
                <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(1.6)} toneMapped={false} />
              </mesh>
              <mesh position={[0, h / 2 - 0.12, 0.03]}>
                <boxGeometry args={[Math.min(0.5, mw - 0.3), 0.07, 0.03]} />
                <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(2)} toneMapped={false} />
              </mesh>
            </group>
          )
        })}
        <mesh position={[0, h + 0.06, 0]}>
          <boxGeometry args={[w + 0.04, 0.05, d + 0.04]} />
          <meshStandardMaterial color="#05080c" emissive="#ffffff" userData={glow(1.1)} toneMapped={false} />
        </mesh>
      </group>
    </Part>
  )
}

/** Sala de tableros: caja de vidrio al este del edificio con los seis tableros. */
function TechRoom() {
  const glass = useGlassMaterial(0.16)
  const { x0, x1, z0, z1, h } = ANNEX
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0
  return (
    <group>
      <mesh position={[cx, -0.1, cz]} receiveShadow>
        <boxGeometry args={[w + 0.4, 0.2, d + 0.4]} />
        <meshStandardMaterial color="#303845" roughness={0.8} metalness={0.15} />
      </mesh>
      <mesh position={[cx, h + 0.12, cz]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.5, 0.24, d + 0.5]} />
        <meshStandardMaterial color="#10151d" roughness={0.45} metalness={0.7} />
      </mesh>
      {/* muros opacos norte y oeste */}
      <mesh position={[cx, h / 2, z0 - 0.06]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.2, h, 0.14]} />
        <meshStandardMaterial color="#1f2732" roughness={0.6} metalness={0.4} />
      </mesh>
      <mesh position={[x0 + 0.06, h / 2, cz]} castShadow receiveShadow>
        <boxGeometry args={[0.14, h, d]} />
        <meshStandardMaterial color="#1f2732" roughness={0.6} metalness={0.4} />
      </mesh>
      {/* montantes sur y este */}
      {Array.from({ length: 4 }, (_, i) => x0 + (w * i) / 3).map((x) => (
        <mesh key={x} position={[x, h / 2, z1 + 0.02]} castShadow>
          <boxGeometry args={[0.1, h, 0.14]} />
          <meshStandardMaterial color="#0f141c" roughness={0.35} metalness={0.85} />
        </mesh>
      ))}
      {Array.from({ length: 5 }, (_, i) => z0 + (d * i) / 4).map((z) => (
        <mesh key={z} position={[x1 + 0.02, h / 2, z]} castShadow>
          <boxGeometry args={[0.14, h, 0.1]} />
          <meshStandardMaterial color="#0f141c" roughness={0.35} metalness={0.85} />
        </mesh>
      ))}
      <mesh material={glass} position={[cx, h / 2, z1 + 0.04]} raycast={noRaycast} renderOrder={5}>
        <boxGeometry args={[w, h, 0.04]} />
      </mesh>
      <mesh material={glass} position={[x1 + 0.04, h / 2, cz]} raycast={noRaycast} renderOrder={5}>
        <boxGeometry args={[0.04, h, d]} />
      </mesh>
      <Cabinet id="tg-tr1" modules={3} />
      <Cabinet id="tg-tr2" modules={4} />
      <Cabinet id="tta-normal" modules={2} />
      <Cabinet id="tta-emergency" modules={2} />
      <Cabinet id="tge" modules={3} />
      <Cabinet id="td-fe" modules={2} />
    </group>
  )
}

export function Yard() {
  const wrap = useRef<Group>(null)
  useIntroDrop(wrap, 0, FLOORS + 1, 0)
  const { x0, x1, z0, z1 } = YARD
  const gravel = useMemo(() => {
    const t = fenceTexture()
    void t
    return null
  }, [])
  void gravel
  void Color; void clamp01; void finsTexture
  return (
    <group ref={wrap}>
      <mesh position={[(x0 + x1) / 2, 0.01, (z0 + z1) / 2]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[x1 - x0, 0.04, z1 - z0]} />
        <meshStandardMaterial color="#1a212b" roughness={0.95} metalness={0.05} />
      </mesh>
      <Fence />
      <TechRoom />
      <Transformer id="tr-1" s={1} />
      <Transformer id="tr-2" s={1.3} />
      <MvCell />
      <Generator />
      <GridPole />
    </group>
  )
}
