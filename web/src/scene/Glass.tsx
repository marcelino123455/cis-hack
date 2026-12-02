import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { Color, FrontSide, ShaderMaterial } from 'three'
import { env } from './live'
import { noRaycast } from './Part'

const TINT_DAY = new Color('#abc8dd')
const TINT_NIGHT = new Color('#9cafc9')

const vert = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vV = cameraPosition - w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const frag = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uTint; uniform float uOpacity; uniform float uTime;
varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(vV);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float f = pow(1.0 - ndv, 3.2);
  vec3 R = reflect(-V, N);
  float h = clamp(R.y * 1.5 + 0.15, 0.0, 1.0);
  vec3 sky = mix(uHor, uTop, h);
  // veta de brillo suave que recorre la fachada (reflejo falso)
  float band = smoothstep(0.0, 1.0, 1.0 - abs(fract((vW.x + vW.z) * 0.035 + 0.15) - 0.5) * 3.2);
  vec3 col = mix(uTint, sky, 0.18 + 0.62 * f) + sky * band * 0.02;
  float a = uOpacity + f * 0.36 + band * 0.025;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`

/** Vidrio de fachada: tinte + reflejo falso del cielo con fresnel (sin transmisión → barato). */
export function useGlassMaterial(opacity = 0.14) {
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        side: FrontSide,
        uniforms: {
          uTop: { value: new Color() }, uHor: { value: new Color() }, uTint: { value: TINT_DAY.clone() },
          uOpacity: { value: opacity }, uTime: { value: 0 },
        },
      }),
    [opacity],
  )
  useFrame(() => {
    const a = env.atm
    mat.uniforms.uTop.value.copy(a.top).lerp(a.horizon, 0.35)
    mat.uniforms.uHor.value.copy(a.horizon)
    mat.uniforms.uTint.value.copy(TINT_DAY).lerp(TINT_NIGHT, a.night * 0.75).lerp(a.horizon, env.attentionMix * 0.5)
    mat.uniforms.uTime.value = env.time
    const reveal = env.intro < 1 ? Math.max(0, (env.intro - 0.55) / 0.45) : 1
    mat.uniforms.uOpacity.value = opacity * reveal * (1 - 0.15 * env.attentionMix)
  })
  return mat
}

/** Cuatro caras de vidrio de la fachada. */
export function Facade({ w, d, h }: { w: number; d: number; h: number }) {
  const mat = useGlassMaterial()
  const t = 0.05
  return (
    <group>
      <mesh material={mat} position={[0, h / 2, d / 2]} raycast={noRaycast} renderOrder={5}>
        <boxGeometry args={[w, h, t]} />
      </mesh>
      <mesh material={mat} position={[0, h / 2, -d / 2]} raycast={noRaycast} renderOrder={5}>
        <boxGeometry args={[w, h, t]} />
      </mesh>
      <mesh material={mat} position={[w / 2, h / 2, 0]} raycast={noRaycast} renderOrder={5}>
        <boxGeometry args={[t, h, d]} />
      </mesh>
      <mesh material={mat} position={[-w / 2, h / 2, 0]} raycast={noRaycast} renderOrder={5}>
        <boxGeometry args={[t, h, d]} />
      </mesh>
    </group>
  )
}

