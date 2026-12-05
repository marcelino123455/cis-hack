import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { BoxGeometry, CylinderGeometry, DoubleSide, type Group } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { getLive } from './live'
import { glow } from './Part'
import { grilleTexture } from './textures'

const NO_MERGE = { noMerge: true }

/** Rotor de 6 palas (geometría fusionada, compartida por todos los ventiladores). */
let _rotor: ReturnType<typeof mergeGeometries> | null = null
function rotorGeometry() {
  if (_rotor) return _rotor
  const parts = []
  for (let i = 0; i < 6; i++) {
    const b = new BoxGeometry(0.7, 0.02, 0.28)
    b.rotateX(0.38)
    b.translate(0.45, 0, 0)
    b.rotateY((i / 6) * Math.PI * 2)
    parts.push(b)
  }
  const hub = new CylinderGeometry(0.1, 0.1, 0.08, 14)
  parts.push(hub)
  _rotor = mergeGeometries(parts)
  return _rotor
}

/**
 * Ventilador axial con boca hacia +y (rótalo con el padre si va de lado).
 * Radio `r` (m). Gira ∝ kW del equipo `id`; debajo hay un disco que brilla con la rampa de consumo.
 * Debe ir dentro de un <Part id=...> para heredar el brillo.
 */
export function Fan({ id, r = 0.9, speed = 18, housing = true }: { id: string; r?: number; speed?: number; housing?: boolean }) {
  const rot = useRef<Group>(null)
  const ang = useRef(Math.random() * 6)
  const grille = useMemo(() => grilleTexture(), [])
  const rotor = useMemo(() => rotorGeometry(), [])
  useFrame((_, dt) => {
    const L = getLive(id)
    const w = L.act < 0.02 ? 0 : 1.2 + L.act * speed
    ang.current += Math.min(dt, 0.1) * w
    if (rot.current) rot.current.rotation.y = ang.current
  })
  return (
    <group>
      {housing && (
        <>
          <mesh position={[0, 0.1, 0]} castShadow>
            <cylinderGeometry args={[r + 0.06, r + 0.06, 0.34, 40, 1, true]} />
            <meshStandardMaterial color="#8ea0b0" roughness={0.45} metalness={0.8} side={DoubleSide} />
          </mesh>
          <mesh position={[0, 0.27, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[r + 0.06, 0.035, 8, 40]} />
            <meshStandardMaterial color="#c9d3e0" roughness={0.3} metalness={0.9} />
          </mesh>
        </>
      )}
      {/* pozo luminoso */}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[r, 40]} />
        <meshStandardMaterial color="#9fb0bf" emissive="#ffffff" userData={glow(1.5)} toneMapped={false} />
      </mesh>
      <group ref={rot} position={[0, 0.08, 0]} scale={r / 0.8} userData={NO_MERGE}>
        <mesh geometry={rotor}>
          <meshStandardMaterial color="#aebdcb" roughness={0.5} metalness={0.7} />
        </mesh>
      </group>
      <mesh position={[0, 0.24, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[(r + 0.02) * 2, (r + 0.02) * 2]} />
        <meshBasicMaterial map={grille} transparent alphaTest={0.25} color="#b9c6d8" depthWrite={false} side={DoubleSide} />
      </mesh>
    </group>
  )
}
