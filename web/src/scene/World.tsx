import { Environment, Grid, Lightformer } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  BackSide, Color, DirectionalLight, type Fog, type HemisphereLight, type InstancedMesh, type Mesh,
  type MeshBasicMaterial, type MeshStandardMaterial, Object3D, RepeatWrapping, ShaderMaterial,
} from 'three'
import { YARD } from './layout'
import { env } from './live'
import { StaticBatch, noRaycast } from './Part'
import { SCENE_BG, SCENE_GROUND, SCENE_SKY, rng } from './palette'
import { facadeTexture, windowsTexture } from './textures'

const dummy = new Object3D()

// ───────────────────────── Cielo ─────────────────────────

const skyVert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w * 0.99999;
}`

const skyFrag = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHor;
varying vec3 vDir;
void main(){
  float t = smoothstep(-0.25, 0.65, normalize(vDir).y);
  vec3 col = mix(uHor, uTop, pow(t, 0.62));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`

function Sky() {
  const mesh = useRef<Mesh>(null)
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: skyVert,
        fragmentShader: skyFrag,
        side: BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
        toneMapped: false,
        uniforms: {
          uTop: { value: new Color(SCENE_SKY) }, uHor: { value: new Color(SCENE_BG) },
        },
      }),
    [],
  )
  const { camera } = useThree()
  useFrame(() => {
    const a = env.atm
    const u = mat.uniforms
    u.uTop.value.copy(a.top)
    u.uHor.value.copy(a.horizon)
    if (mesh.current) mesh.current.position.copy(camera.position)
  })
  return (
    <mesh ref={mesh} material={mat} renderOrder={-1000} frustumCulled={false} raycast={noRaycast}>
      <sphereGeometry args={[900, 32, 20]} />
    </mesh>
  )
}

// ───────────────────────── Luces y niebla ─────────────────────────

function Lights() {
  const sun = useRef<DirectionalLight>(null)
  const hemi = useRef<HemisphereLight>(null)
  const fog = useRef<Fog>(null)
  const { scene, gl } = useThree()
  useLayoutEffect(() => {
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = true
    const s = sun.current
    if (s) { s.target.position.set(12, 0, 0); scene.add(s.target) }
    return () => { if (s) scene.remove(s.target) }
  }, [gl, scene])
  useFrame(() => {
    const a = env.atm
    const s = sun.current
    if (s) {
      s.position.set(12 + a.sunDir.x * 100, a.sunDir.y * 100, a.sunDir.z * 100)
      s.color.copy(a.sunColor)
      s.intensity = a.sunIntensity * (1 - 0.18 * env.attentionMix)
    }
    const h = hemi.current
    if (h) { h.color.copy(a.hemiSky); h.groundColor.copy(a.hemiGround); h.intensity = a.hemiIntensity }
    if (fog.current) fog.current.color.copy(a.fog)
    scene.environmentIntensity = a.envIntensity
    if (env.shadowDirty) { gl.shadowMap.needsUpdate = true; env.shadowDirty = false }
  })
  return (
    <>
      <fog ref={fog} attach="fog" args={[SCENE_BG, 110, 380]} />
      <hemisphereLight ref={hemi} args={['#f5f9ff', '#d7e0ea', 1.15]} />
      <directionalLight
        ref={sun}
        position={[40, 80, 40]}
        intensity={0.85}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-62}
        shadow-camera-right={62}
        shadow-camera-top={45}
        shadow-camera-bottom={-45}
        shadow-camera-near={10}
        shadow-camera-far={260}
        shadow-bias={-0.0005}
        shadow-normalBias={0.06}
      />
      <Environment resolution={256} frames={1} background={false}>
        <Lightformer form="rect" intensity={2.4} color="#e4eef9" position={[0, 10, -14]} scale={[26, 7, 1]} />
        <Lightformer form="rect" intensity={1.8} color="#fff3e5" position={[-14, 5, 10]} rotation-y={Math.PI / 2.4} scale={[14, 5, 1]} />
        <Lightformer form="rect" intensity={1.3} color="#edf3fb" position={[16, 6, 12]} rotation-y={-Math.PI / 2.4} scale={[14, 5, 1]} />
        <Lightformer form="ring" intensity={2.2} color="#ffffff" position={[0, 16, 0]} rotation-x={Math.PI / 2} scale={10} />
      </Environment>
    </>
  )
}

// ───────────────────────── Suelo ─────────────────────────

function Ground() {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]} raycast={noRaycast}>
        <circleGeometry args={[900, 64]} />
        <meshBasicMaterial color={SCENE_GROUND} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.055, 0]} renderOrder={1} receiveShadow raycast={noRaycast}>
        <circleGeometry args={[120, 64]} />
        <shadowMaterial color="#475569" opacity={0.18} depthWrite={false} />
      </mesh>
      <Grid
        position={[12, -0.008, 0]}
        args={[260, 260]}
        cellSize={6}
        cellThickness={0.35}
        cellColor="#d0d8df"
        sectionSize={30}
        sectionThickness={0.7}
        sectionColor="#c7d0d9"
        fadeDistance={150}
        fadeStrength={1.6}
        infiniteGrid={false}
        side={2}
      />
    </group>
  )
}

/** Acera alrededor del edificio y calles. */
function Streets() {
  const dashes = useRef<InstancedMesh>(null)
  const lamps = useRef<InstancedMesh>(null)
  const lampMat = useRef<MeshBasicMaterial>(null)
  const lampPos = useMemo(() => {
    const out: [number, number][] = []
    for (let x = -42; x <= 70; x += 14) out.push([x, 21.2])
    for (let z = -40; z <= 14; z += 14) out.push([-34, z])
    return out
  }, [])
  const dashN = 36
  useLayoutEffect(() => {
    const m = dashes.current
    if (m) {
      for (let i = 0; i < dashN; i++) {
        dummy.position.set(-95 + i * 6, 0.0, 30.6); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix)
      }
      m.instanceMatrix.needsUpdate = true
    }
    const l = lamps.current
    if (l) {
      lampPos.forEach(([x, z], i) => {
        dummy.position.set(x, 7.3, z); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); l.setMatrixAt(i, dummy.matrix)
      })
      l.instanceMatrix.needsUpdate = true
    }
  }, [lampPos])
  useFrame(() => {
    if (lampMat.current) lampMat.current.color.setRGB(1.0, 0.82, 0.55).multiplyScalar(0.45 + 0.5 * env.night)
  })
  return (
    <StaticBatch>
      {/* calzada sur y acera */}
      <mesh position={[0, -0.03, 31]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[520, 0.06, 13]} />
        <meshStandardMaterial color="#cbd6e0" roughness={0.85} />
      </mesh>
      <mesh position={[0, -0.01, 22.6]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[520, 0.08, 3.4]} />
        <meshStandardMaterial color="#e9eef3" roughness={0.9} />
      </mesh>
      <instancedMesh ref={dashes} args={[undefined, undefined, dashN]} frustumCulled={false} raycast={noRaycast}>
        <boxGeometry args={[3, 0.03, 0.16]} />
        <meshBasicMaterial color="#f5f6f9" toneMapped={false} />
      </instancedMesh>
      {/* calle oeste */}
      <mesh position={[-66, -0.03, 0]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[12, 0.06, 520]} />
        <meshStandardMaterial color="#cbd6e0" roughness={0.85} />
      </mesh>
      {/* faroles */}
      {lampPos.map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 3.8, 0]} castShadow>
            <cylinderGeometry args={[0.07, 0.1, 7.6, 8]} />
            <meshStandardMaterial color="#9fb0bf" roughness={0.65} metalness={0.2} />
          </mesh>
        </group>
      ))}
      <instancedMesh ref={lamps} args={[undefined, undefined, lampPos.length]} frustumCulled={false} raycast={noRaycast}>
        <sphereGeometry args={[0.3, 10, 8]} />
        <meshBasicMaterial ref={lampMat} color="#ffd29a" toneMapped={false} />
      </instancedMesh>
    </StaticBatch>
  )
}

// ───────────────────────── Vecinos y árboles ─────────────────────────

/** Ciudad alrededor: manzanas de edificios apagados en tres clases de altura (instanciados), que se pierden en la niebla. */
function Neighbors() {
  const classes = useMemo(() => {
    const r = rng(5)
    type B = { x: number; z: number; w: number; d: number; h: number }
    const lists: B[][] = [[], [], []]
    const cx = 8, cz = 0
    for (let gx = -280; gx <= 280; gx += 34) {
      for (let gz = -280; gz <= 280; gz += 34) {
        const x = gx + (r() - 0.5) * 8, z = gz + (r() - 0.5) * 8
        const dist = Math.hypot(x - cx, (z - cz) * 1.1)
        if (dist < 118) continue
        if (z > 22 && z < 40) continue          // calle sur
        if (x > -74 && x < -58) continue         // calle oeste
        const far = Math.min(1, (dist - 118) / 170)
        const h = 10 + r() * 14 + far * r() * 62
        const w = 20 + r() * 12, d = 20 + r() * 12
        const k = h < 22 ? 0 : h < 42 ? 1 : 2
        lists[k].push({ x, z, w, d, h })
      }
    }
    // volúmenes bajos de contexto (comercios de 2–3 pisos) cerca del lote
    const lowRise: B[] = [
      { x: -92, z: 14, w: 20, d: 26, h: 9 }, { x: -52, z: -62, w: 26, d: 18, h: 12 }, { x: 18, z: -72, w: 30, d: 20, h: 10 },
      { x: 86, z: -40, w: 22, d: 24, h: 8 }, { x: 96, z: 44, w: 24, d: 20, h: 11 }, { x: -24, z: 80, w: 26, d: 20, h: 9 },
      { x: 44, z: 76, w: 22, d: 22, h: 12 },
    ]
    lists[0].push(...lowRise)
    return lists
  }, [])
  const refs = [useRef<InstancedMesh>(null), useRef<InstancedMesh>(null), useRef<InstancedMesh>(null)]
  const mats = useRef<MeshStandardMaterial[]>([])
  const textures = useMemo(() => [1, 2, 3].map((k) => {
    const t = windowsTexture().clone()
    t.wrapS = t.wrapT = RepeatWrapping
    t.repeat.set(3, 1.2 * k + 0.6)
    t.needsUpdate = true
    const f = facadeTexture().clone()
    f.wrapS = f.wrapT = RepeatWrapping
    f.repeat.set(3, 1.2 * k + 0.6)
    f.needsUpdate = true
    return { win: t, facade: f }
  }), [])
  useLayoutEffect(() => {
    classes.forEach((list, k) => {
      const m = refs[k].current
      if (!m) return
      const c = new Color()
      list.forEach((b, i) => {
        dummy.position.set(b.x, b.h / 2, b.z); dummy.scale.set(b.w, b.h, b.d); dummy.rotation.set(0, 0, 0); dummy.updateMatrix()
        m.setMatrixAt(i, dummy.matrix)
        m.setColorAt(i, c.setHSL(0.6 + ((i * 7) % 5) * 0.01, 0.12, 0.74 + ((i * 13) % 7) * 0.018))
      })
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classes])
  useFrame(() => {
    const k = 0.02 + 0.18 * env.night
    for (const m of mats.current) if (m) m.emissiveIntensity = k
  })
  return (
    <group>
      {classes.map((list, k) => (
        <instancedMesh key={k} ref={refs[k]} args={[undefined, undefined, Math.max(list.length, 1)]} castShadow={false} receiveShadow frustumCulled={false} raycast={noRaycast}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial
            ref={(m) => { if (m) mats.current[k] = m }}
            color="#ffffff" map={textures[k].facade} roughness={0.7} metalness={0.15} emissive="#ffffff" emissiveMap={textures[k].win} emissiveIntensity={0.1}
          />
        </instancedMesh>
      ))}
    </group>
  )
}

function Trees() {
  const trunk = useRef<InstancedMesh>(null)
  const crownA = useRef<InstancedMesh>(null)
  const crownB = useRef<InstancedMesh>(null)
  const list = useMemo(() => {
    const r = rng(33)
    const out: { x: number; z: number; s: number; h: number }[] = []
    const blocked = (x: number, z: number) =>
      (Math.abs(x) < 25 && Math.abs(z) < 19) ||
      (x > YARD.x0 - 14 && x < YARD.x1 + 6 && z > -17 && z < 12) ||
      (z > 15 && z < 38) ||
      (x > -72 && x < -60)
    for (let x = -40; x <= 40; x += 10.5) out.push({ x: x + (r() - 0.5) * 2, z: 18.4 + (r() - 0.5) * 0.8, s: 0.7 + r() * 0.3, h: r() })
    let guard = 0
    while (out.length < 46 && guard++ < 800) {
      const x = -60 + r() * 150, z = -62 + r() * 120
      if (blocked(x, z)) continue
      if (Math.hypot(x - 8, z) > 70) continue
      out.push({ x, z, s: 0.8 + r() * 0.7, h: r() })
    }
    return out
  }, [])
  useLayoutEffect(() => {
    const c = new Color()
    list.forEach((t, i) => {
      dummy.position.set(t.x, 1.2 * t.s, t.z); dummy.scale.set(t.s, t.s, t.s); dummy.rotation.set(0, 0, 0); dummy.updateMatrix()
      trunk.current?.setMatrixAt(i, dummy.matrix)
      dummy.position.set(t.x, 3.6 * t.s, t.z); dummy.scale.set(t.s, t.s * 0.9, t.s); dummy.rotation.set(0, t.h * 6, 0); dummy.updateMatrix()
      crownA.current?.setMatrixAt(i, dummy.matrix)
      crownA.current?.setColorAt(i, c.setHSL(0.42 + t.h * 0.05, 0.23, 0.41 + t.h * 0.08))
      dummy.position.set(t.x + 0.2 * t.s, 5.3 * t.s, t.z - 0.1 * t.s); dummy.scale.set(t.s * 0.65, t.s * 0.65, t.s * 0.65); dummy.rotation.set(0.2, t.h * 4, 0); dummy.updateMatrix()
      crownB.current?.setMatrixAt(i, dummy.matrix)
      crownB.current?.setColorAt(i, c.setHSL(0.4 + t.h * 0.05, 0.26, 0.46 + t.h * 0.08))
    })
    for (const m of [trunk.current, crownA.current, crownB.current]) {
      if (!m) continue
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
  }, [list])
  return (
    <group>
      <instancedMesh ref={trunk} args={[undefined, undefined, list.length]} castShadow frustumCulled={false} raycast={noRaycast}>
        <cylinderGeometry args={[0.14, 0.2, 2.4, 6]} />
        <meshStandardMaterial color="#a09689" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={crownA} args={[undefined, undefined, list.length]} castShadow receiveShadow frustumCulled={false} raycast={noRaycast}>
        <icosahedronGeometry args={[1.45, 0]} />
        <meshStandardMaterial color="#ffffff" roughness={0.85} flatShading />
      </instancedMesh>
      <instancedMesh ref={crownB} args={[undefined, undefined, list.length]} castShadow frustumCulled={false} raycast={noRaycast}>
        <icosahedronGeometry args={[1.45, 0]} />
        <meshStandardMaterial color="#ffffff" roughness={0.85} flatShading />
      </instancedMesh>
    </group>
  )
}

export function World() {
  return (
    <>
      <Sky />
      <Lights />
      <Ground />
      <Streets />
      <Neighbors />
      <Trees />
    </>
  )
}
