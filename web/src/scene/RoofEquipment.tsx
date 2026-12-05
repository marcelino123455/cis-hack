import { useLayoutEffect, useMemo, useRef } from 'react'
import { type Group, type InstancedMesh, Object3D, Quaternion, RepeatWrapping, Vector3 } from 'three'
import { Fan } from './Fan'
import { useGlassMaterial } from './Glass'
import { useIntroDrop, useTintMaterial } from './hooks'
import { FLOORS, MACHINE_ROOM, PARTS, ROOF_Y } from './layout'
import { Part, StaticBatch, glow, noRaycast } from './Part'
import { finsTexture } from './textures'

const STEEL = '#c1ccd6'
const dummy = new Object3D()

function at(id: string): [number, number, number] {
  const c = PARTS[id].c
  return [c[0], ROOF_Y, c[2]]
}

/** Chiller enfriado por aire: gabinete, serpentines, 4 ventiladores, tablero de control. */
function Chiller({ id }: { id: 'chiller-1' | 'chiller-2' }) {
  const L = 8, Wd = 2.6, Hb = 2.3
  const fins = useMemo(() => {
    const t = finsTexture().clone()
    t.wrapS = t.wrapT = RepeatWrapping
    t.repeat.set(10, 3)
    t.needsUpdate = true
    return t
  }, [])
  return (
    <Part id={id}>
      <group position={at(id)}>
        {/* patín */}
        <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
          <boxGeometry args={[L + 0.3, 0.28, Wd + 0.2]} />
          <meshStandardMaterial color="#c2ced9" roughness={0.6} metalness={0.5} />
        </mesh>
        {/* gabinete */}
        <mesh position={[0, 0.28 + Hb / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[L, Hb, Wd]} />
          <meshStandardMaterial color={STEEL} roughness={0.5} metalness={0.55} />
        </mesh>
        {/* serpentines (caras largas) */}
        {[1, -1].map((s) => (
          <mesh key={s} position={[0, 0.28 + Hb / 2 - 0.05, s * (Wd / 2 + 0.025)]}>
            <boxGeometry args={[L - 0.9, Hb - 0.55, 0.06]} />
            <meshStandardMaterial map={fins} color="#9fb0c6" roughness={0.6} metalness={0.5} />
          </mesh>
        ))}
        {/* franja luminosa (consumo) */}
        {[1, -1].map((s) => (
          <mesh key={`g${s}`} position={[0, 0.5, s * (Wd / 2 + 0.05)]}>
            <boxGeometry args={[L - 0.5, 0.14, 0.05]} />
            <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.7)} toneMapped={false} />
          </mesh>
        ))}
        {[1, -1].map((s) => (
          <mesh key={`h${s}`} position={[s * (L / 2 + 0.03), 0.28 + Hb / 2, 0]}>
            <boxGeometry args={[0.06, 0.14, Wd - 0.3]} />
            <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.4)} toneMapped={false} />
          </mesh>
        ))}
        {/* tablero de control */}
        <mesh position={[L / 2 + 0.12, 1.4, 0.0]} castShadow>
          <boxGeometry args={[0.24, 1.3, 1.1]} />
          <meshStandardMaterial color="#b1c0ce" roughness={0.5} metalness={0.6} />
        </mesh>
        {/* tuberías de agua helada */}
        {[-0.5, 0.5].map((z) => (
          <mesh key={z} position={[-L / 2 - 0.35, 0.55, z]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.17, 0.17, 0.7, 16]} />
            <meshStandardMaterial color={z < 0 ? '#3b8fc7' : '#7ec4f0'} roughness={0.35} metalness={0.7} />
          </mesh>
        ))}
        {/* ventiladores */}
        {[-3, -1, 1, 3].map((x) => (
          <group key={x} position={[x, 0.28 + Hb, 0]}>
            <Fan id={id} r={0.92} speed={20} />
          </group>
        ))}
      </group>
    </Part>
  )
}

/** Unidad manejadora de aire: gabinete, puertas de inspección, persianas, ventilador visible. */
function Ahu({ id }: { id: 'ahu-1' | 'ahu-2' }) {
  const Lx = 6.4, Wd = 2.2, Hb = 2.4
  const louvers = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = louvers.current
    if (!m) return
    for (let i = 0; i < 14; i++) {
      dummy.position.set(-Lx / 2 - 0.02, 0.5 + i * 0.13, 0)
      dummy.scale.set(1, 1, 1); dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  }, [])
  return (
    <Part id={id}>
      <group position={at(id)}>
        <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
          <boxGeometry args={[Lx + 0.3, 0.4, Wd + 0.2]} />
          <meshStandardMaterial color="#c2ced9" roughness={0.6} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.4 + Hb / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[Lx, Hb, Wd]} />
          <meshStandardMaterial color="#a6b1c0" roughness={0.55} metalness={0.45} />
        </mesh>
        {/* puertas de inspección en la cara sur */}
        {[-2.1, 0, 2.1].map((x) => (
          <mesh key={x} position={[x, 0.4 + Hb / 2, Wd / 2 + 0.03]}>
            <boxGeometry args={[1.8, Hb - 0.4, 0.06]} />
            <meshStandardMaterial color="#8794a6" roughness={0.5} metalness={0.5} />
          </mesh>
        ))}
        {/* franja luminosa superior */}
        <mesh position={[0, 0.4 + Hb + 0.03, Wd / 2 - 0.05]}>
          <boxGeometry args={[Lx - 0.2, 0.06, 0.1]} />
          <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.6)} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.4 + Hb + 0.03, -Wd / 2 + 0.05]}>
          <boxGeometry args={[Lx - 0.2, 0.06, 0.1]} />
          <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.6)} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.58, Wd / 2 + 0.08]}>
          <boxGeometry args={[Lx - 0.4, 0.1, 0.05]} />
          <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.3)} toneMapped={false} />
        </mesh>
        {/* ventilador visible por la ventana circular */}
        <group position={[2.2, 0.4 + Hb / 2 + 0.1, Wd / 2 + 0.06]} rotation={[Math.PI / 2, 0, 0]}>
          <Fan id={id} r={0.55} speed={14} housing={false} />
        </group>
        {/* persianas de toma de aire (extremo oeste) */}
        <instancedMesh ref={louvers} args={[undefined, undefined, 14]} frustumCulled={false}>
          <boxGeometry args={[0.05, 0.06, Wd - 0.5]} />
          <meshStandardMaterial color="#aab9c6" roughness={0.4} metalness={0.8} />
        </instancedMesh>
        {/* ducto de impulsión */}
        <mesh position={[Lx / 2 + 0.55, 0.4 + 0.6, 0]} castShadow>
          <boxGeometry args={[1.1, 1.2, 1.3]} />
          <meshStandardMaterial color="#7e8a9b" roughness={0.5} metalness={0.5} />
        </mesh>
      </group>
    </Part>
  )
}

/** Extractor de ventilación mecánica. */
function Ventilation() {
  const id = 'ventilation'
  return (
    <Part id={id}>
      <group position={at(id)}>
        <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.9, 0.5, 1.9]} />
          <meshStandardMaterial color="#c6d0d9" roughness={0.6} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.5 + 0.35, 0]} castShadow>
          <cylinderGeometry args={[0.85, 0.95, 0.7, 28, 1, true]} />
          <meshStandardMaterial color="#9aa6b6" roughness={0.45} metalness={0.7} side={2} />
        </mesh>
        <group position={[0, 0.6, 0]}>
          <Fan id={id} r={0.8} speed={9} housing={false} />
        </group>
        <mesh position={[0, 0.5 + 0.35, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.9, 0.04, 8, 32]} />
          <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.6)} toneMapped={false} />
        </mesh>
      </group>
    </Part>
  )
}

/** Juego de bombas de agua helada (dos motores con voluta). */
function PumpSet({ id }: { id: 'pump-primary' | 'pump-secondary' }) {
  const [x, , z] = PARTS[id].c
  return (
    <Part id={id}>
      <group position={[x, ROOF_Y, z]}>
        <mesh position={[0, 0.07, 0]} receiveShadow>
          <boxGeometry args={[3.6, 0.14, 1.5]} />
          <meshStandardMaterial color="#c2ced9" roughness={0.6} metalness={0.5} />
        </mesh>
        {[-0.9, 0.9].map((dx) => (
          <group key={dx} position={[dx, 0.14, 0]}>
            {/* motor */}
            <mesh position={[0.15, 0.5, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.34, 0.34, 1.15, 20]} />
              <meshStandardMaterial color="#6f7d90" roughness={0.45} metalness={0.7} />
            </mesh>
            {/* aro luminoso */}
            <mesh position={[0.25, 0.5, 0]} rotation={[0, 0, Math.PI / 2]}>
              <torusGeometry args={[0.345, 0.05, 8, 24]} />
              <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.8)} toneMapped={false} />
            </mesh>
            {/* voluta */}
            <mesh position={[-0.6, 0.5, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.46, 0.46, 0.5, 20]} />
              <meshStandardMaterial color="#3b8fc7" roughness={0.4} metalness={0.7} />
            </mesh>
            {/* tuberías */}
            <mesh position={[-0.6, 0.95, 0]}>
              <cylinderGeometry args={[0.15, 0.15, 0.7, 14]} />
              <meshStandardMaterial color="#7ec4f0" roughness={0.35} metalness={0.7} />
            </mesh>
            <mesh position={[-0.6, 0.5, -0.55]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.15, 0.15, 0.7, 14]} />
              <meshStandardMaterial color="#3b8fc7" roughness={0.35} metalness={0.7} />
            </mesh>
          </group>
        ))}
      </group>
    </Part>
  )
}

function HvacSub() {
  const id = 'hvac-sub'
  return (
    <Part id={id}>
      <group position={at(id)}>
        <mesh position={[0, 0.95, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.6, 1.9, 1.4]} />
          <meshStandardMaterial color="#c5d0db" roughness={0.5} metalness={0.6} />
        </mesh>
        <mesh position={[0.32, 1.0, 0]}>
          <boxGeometry args={[0.05, 1.45, 0.1]} />
          <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.7)} toneMapped={false} />
        </mesh>
        <mesh position={[0.31, 1.0, 0.35]}>
          <boxGeometry args={[0.03, 1.6, 0.5]} />
          <meshStandardMaterial color="#bcc9d5" roughness={0.45} metalness={0.6} />
        </mesh>
        <mesh position={[0.31, 1.0, -0.35]}>
          <boxGeometry args={[0.03, 1.6, 0.5]} />
          <meshStandardMaterial color="#bcc9d5" roughness={0.45} metalness={0.6} />
        </mesh>
      </group>
    </Part>
  )
}

/** Sala de máquinas: volumen con persianas, cara sur de vidrio y tubería de agua helada. */
function MachineRoom() {
  const glass = useGlassMaterial(0.2)
  const strip = useTintMaterial('tg-tr2', 0.8)
  const { x0, x1, z0, z1, h } = MACHINE_ROOM
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0
  const louv = useRef<InstancedMesh>(null)
  const slots = useMemo(() => {
    const out: [number, number, number][] = []
    for (let i = 0; i < 9; i++) out.push([x1 + 0.03, 0.8 + i * 0.28, 0])
    return out
  }, [x1])
  useLayoutEffect(() => {
    const m = louv.current
    if (!m) return
    slots.forEach((p, i) => {
      dummy.position.set(p[0], p[1], cz - 0.6 + 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix)
    })
    m.instanceMatrix.needsUpdate = true
  }, [slots, cz])
  return (
    <group position={[0, ROOF_Y, 0]}>
      <StaticBatch>
      {/* base y cubierta */}
      <mesh position={[cx, 0.06, cz]} receiveShadow>
        <boxGeometry args={[w + 0.4, 0.12, d + 0.4]} />
        <meshStandardMaterial color="#cfd8e1" roughness={0.7} metalness={0.3} />
      </mesh>
      <mesh position={[cx, h + 0.1, cz]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.5, 0.22, d + 0.5]} />
        <meshStandardMaterial color="#cfd8e1" roughness={0.45} metalness={0.7} />
      </mesh>
      <mesh position={[cx, h - 0.05, z1 + 0.1]} material={strip}>
        <boxGeometry args={[w, 0.06, 0.06]} />
      </mesh>
      {/* paredes opacas: norte, este, oeste */}
      <mesh position={[cx, h / 2, z0 - 0.06]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.2, h, 0.14]} />
        <meshStandardMaterial color="#e9eef3" roughness={0.55} metalness={0.5} />
      </mesh>
      {[x0 - 0.06, x1 + 0.06].map((x) => (
        <mesh key={x} position={[x, h / 2, cz]} castShadow receiveShadow>
          <boxGeometry args={[0.14, h, d]} />
          <meshStandardMaterial color="#e9eef3" roughness={0.55} metalness={0.5} />
        </mesh>
      ))}
      <instancedMesh ref={louv} args={[undefined, undefined, slots.length]} frustumCulled={false}>
        <boxGeometry args={[0.04, 0.06, 2.6]} />
        <meshStandardMaterial color="#0b0f15" roughness={0.4} metalness={0.8} />
      </instancedMesh>
      {/* montantes de la cara sur */}
      {Array.from({ length: 7 }, (_, i) => x0 + (w * i) / 6).map((x) => (
        <mesh key={x} position={[x, h / 2, z1 + 0.02]} castShadow>
          <boxGeometry args={[0.1, h, 0.14]} />
          <meshStandardMaterial color="#0f141c" roughness={0.35} metalness={0.85} />
        </mesh>
      ))}
      {/* vidrio sur */}
      <mesh material={glass} position={[cx, h / 2, z1 + 0.04]} raycast={noRaycast} renderOrder={5}>
        <boxGeometry args={[w, h, 0.04]} />
      </mesh>
      </StaticBatch>
    </group>
  )
}

function Pipe({ a, b, r = 0.13, color, y }: { a: [number, number]; b: [number, number]; r?: number; color: string; y: number }) {
  const { pos, quat, len } = useMemo(() => {
    const A = new Vector3(a[0], y, a[1]), B = new Vector3(b[0], y, b[1])
    const dir = B.clone().sub(A)
    const len = dir.length()
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize())
    return { pos: A.clone().add(B).multiplyScalar(0.5), quat: q, len }
  }, [a, b, y])
  return (
    <mesh position={pos} quaternion={quat} castShadow>
      <cylinderGeometry args={[r, r, len, 12]} />
      <meshStandardMaterial color={color} roughness={0.5} metalness={0.35} />
    </mesh>
  )
}

/** Tubería de agua helada (impulsión azul / retorno celeste) entre sala de máquinas, chillers y UMAs. */
function Piping() {
  const SUP = '#3b8fc7', RET = '#8ecff5'
  const y0 = ROOF_Y + 0.45, y1 = ROOF_Y + 0.85
  const segs = useMemo(
    () => [
      { a: [-9, -3.95], b: [3.9, -3.95], c: SUP, y: y0 },
      { a: [3.9, -3.95], b: [3.9, 7.0], c: SUP, y: y0 },
      { a: [3.9, 1.8], b: [4.9, 1.8], c: SUP, y: y0 },
      { a: [3.9, 7.0], b: [4.9, 7.0], c: SUP, y: y0 },
      { a: [-7.2, -3.95], b: [-7.2, 7.4], c: SUP, y: y0 },
      { a: [-7.2, 2.2], b: [-8.2, 2.2], c: SUP, y: y0 },
      { a: [-7.2, 7.4], b: [-8.2, 7.4], c: SUP, y: y0 },
      { a: [-9, -3.5], b: [3.45, -3.5], c: RET, y: y1 },
      { a: [3.45, -3.5], b: [3.45, 6.4], c: RET, y: y1 },
      { a: [3.45, 2.3], b: [4.9, 2.3], c: RET, y: y1 },
      { a: [3.45, 6.4], b: [4.9, 6.4], c: RET, y: y1 },
      { a: [-6.75, -3.5], b: [-6.75, 6.9], c: RET, y: y1 },
      { a: [-6.75, 2.7], b: [-8.2, 2.7], c: RET, y: y1 },
      { a: [-6.75, 6.9], b: [-8.2, 6.9], c: RET, y: y1 },
    ] as { a: [number, number]; b: [number, number]; c: string; y: number }[],
    [y0, y1],
  )
  return (
    <StaticBatch>
      {segs.map((s, i) => <Pipe key={i} a={s.a} b={s.b} color={s.c} y={s.y} r={s.y === y0 ? 0.16 : 0.12} />)}
    </StaticBatch>
  )
}

export function RoofEquipment() {
  const wrap = useRef<Group>(null)
  useIntroDrop(wrap, FLOORS, FLOORS + 1, 10)
  return (
    <group ref={wrap}>
      <MachineRoom />
      <Chiller id="chiller-1" />
      <Chiller id="chiller-2" />
      <Ahu id="ahu-1" />
      <Ahu id="ahu-2" />
      <Ventilation />
      <PumpSet id="pump-primary" />
      <PumpSet id="pump-secondary" />
      <HvacSub />
      <Piping />
    </group>
  )
}
