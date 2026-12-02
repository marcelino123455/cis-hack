import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { AdditiveBlending, Color, Curve, type Mesh, ShaderMaterial, TubeGeometry, Vector3 } from 'three'
import { FLOWS, type FlowSpec, type V3 } from './layout'
import { env, getLive, peakOf } from './live'
import { noRaycast } from './Part'
import { EMERG, VOLT, clamp01, smoothstep } from './palette'

/** Polilínea con esquinas redondeadas (cables y bandejas ortogonales). */
function roundedPolyline(pts: V3[], radius = 0.5, seg = 6): Vector3[] {
  const P = pts.map((p) => new Vector3(...p))
  if (P.length < 3) return P
  const out: Vector3[] = [P[0]]
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1], b = P[i], c = P[i + 1]
    const d1 = b.clone().sub(a), d2 = c.clone().sub(b)
    const r = Math.min(radius, d1.length() * 0.5, d2.length() * 0.5)
    const n1 = d1.normalize(), n2 = d2.normalize()
    const s = b.clone().addScaledVector(n1, -r)
    const e = b.clone().addScaledVector(n2, r)
    for (let k = 0; k <= seg; k++) {
      const t = k / seg
      const u = 1 - t
      out.push(new Vector3(u * u * s.x + 2 * u * t * b.x + t * t * e.x, u * u * s.y + 2 * u * t * b.y + t * t * e.y, u * u * s.z + 2 * u * t * b.z + t * t * e.z))
    }
  }
  out.push(P[P.length - 1])
  return out
}

/** Curva parametrizada por longitud de arco sobre una polilínea densa. */
class PolyCurve extends Curve<Vector3> {
  pts: Vector3[]
  cum: number[]
  total: number
  constructor(pts: Vector3[]) {
    super()
    this.pts = pts
    this.cum = [0]
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + pts[i].distanceTo(pts[i - 1]))
    this.total = this.cum[this.cum.length - 1] || 1
  }
  getPoint(t: number, target = new Vector3()) {
    const d = t * this.total
    let lo = 0, hi = this.cum.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.cum[mid] <= d) lo = mid; else hi = mid
    }
    const seg = this.cum[hi] - this.cum[lo] || 1
    return target.copy(this.pts[lo]).lerp(this.pts[hi], (d - this.cum[lo]) / seg)
  }
}

const vert = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = cameraPosition - w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const frag = /* glsl */ `
uniform float uPhase; uniform float uLen; uniform float uInt; uniform float uIdle; uniform float uPeriod; uniform vec3 uColor;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float s = vUv.x * uLen;
  float x = fract((s - uPhase) / uPeriod);
  float head = smoothstep(0.0, 0.035, x) * (1.0 - smoothstep(0.035, 0.6, x));
  float pulse = pow(head, 1.5);
  float rim = pow(abs(dot(normalize(vN), normalize(vV))), 0.7);
  float I = uIdle + (0.22 + pulse * 2.8) * uInt;
  vec3 col = uColor * I * (0.55 + 0.75 * rim) + vec3(0.9, 1.0, 0.8) * pulse * pulse * uInt * 0.35;
  gl_FragColor = vec4(col, 1.0);
}`

function FlowTube({ spec }: { spec: FlowSpec }) {
  const { geo, len } = useMemo(() => {
    const curve = new PolyCurve(roundedPolyline(spec.pts, 0.7))
    const segs = Math.max(12, Math.round(curve.total * 3))
    return { geo: new TubeGeometry(curve, segs, spec.radius ?? 0.08, 6, false), len: curve.total }
  }, [spec])
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uPhase: { value: 0 }, uLen: { value: len }, uInt: { value: 0 }, uIdle: { value: 0.03 }, uPeriod: { value: 3.0 }, uColor: { value: new Color() },
        },
      }),
    [len],
  )
  const phase = useRef(Math.random() * 3)
  const col = useMemo(() => new Color(), [])
  const mesh = useRef<Mesh>(null)
  useFrame((_, dt) => {
    const L = getLive(spec.node)
    const T = getLive(spec.tint ?? spec.node)
    const off = spec.node === 'tta-emergency' || spec.node === 'generator'
    const fl = off || L.kw < 0.25 ? 0 : clamp01(Math.sqrt(L.kw / Math.max(peakOf('grid'), 60)))
    const speed = fl === 0 ? 0 : 1.2 + 13 * fl
    phase.current += Math.min(dt, 0.1) * speed
    const inChain = env.chain ? env.chain.has(spec.node) : true
    const dim = env.chain && !inChain ? 0.82 : 0
    const hlK = env.chain && inChain ? 0.5 + 0.5 * env.pulse : 0
    const reveal = env.intro >= 1 ? 1 : smoothstep(0.82, 1, env.intro)
    col.copy(off ? EMERG : T.color)
    if (hlK > 0) col.lerp(VOLT, 0.55 * hlK)
    const attDim = 1 - 0.85 * env.attentionMix
    const u = mat.uniforms
    u.uPhase.value = phase.current
    u.uColor.value.copy(col)
    u.uInt.value = (fl === 0 ? 0 : 0.18 + 0.82 * fl) * (1 - dim) * (1 + 0.7 * hlK) * reveal * attDim
    u.uIdle.value = (off ? 0.05 : 0.035) * (1 - dim * 0.8) * reveal * attDim
    if (mesh.current) mesh.current.visible = reveal > 0.001
  })
  return <mesh ref={mesh} geometry={geo} material={mat} frustumCulled={false} renderOrder={2} raycast={noRaycast} />
}

/** Cables y bandejas con pulsos animados: velocidad y brillo ∝ kW del tramo; el generador queda apagado. */
export function Flows() {
  return (
    <group>
      {FLOWS.map((f) => <FlowTube key={f.id} spec={f} />)}
    </group>
  )
}
