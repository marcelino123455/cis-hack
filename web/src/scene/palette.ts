import { Color } from 'three'
import { heatHex } from '../theme'

/** Utilidades de color y matemáticas compartidas por la escena 3D. */

export const SCENE_BG = '#f5f6f9'
export const SCENE_SKY = '#e4edf5'
export const SCENE_GROUND = '#dfe7ee'
export const WALL = '#e9eef3'
export const SLAB_SIDE = '#cfd8e1'
export const TRIM = '#9fb0bf'
export const MUTED_MATERIAL = new Color('#e3e9ef')
export const VOLT = new Color('#0b8f7c')
export const ALERT = new Color('#dc2626')
export const WHITE = new Color('#ffffff')
export const EMERG = new Color('#7c3aed')

const LUT_N = 256
const LUT: Color[] = Array.from({ length: LUT_N }, (_, i) => new Color(heatHex(i / (LUT_N - 1))))

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const damp = (cur: number, target: number, lambda: number, dt: number) =>
  lerp(cur, target, 1 - Math.exp(-lambda * dt))

/** Rampa fría→caliente del tema (misma que la leyenda de la UI), t ∈ [0,1] → THREE.Color lineal. */
export function heatColor(t: number, out: Color = new Color()): Color {
  const x = clamp01(t) * (LUT_N - 1)
  const i = Math.floor(x)
  return out.copy(LUT[i]).lerp(LUT[Math.min(i + 1, LUT_N - 1)], x - i)
}

export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)
export const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4)

/** Ángulo más corto entre a y b (radianes) sumado a a. */
export const angleLerp = (a: number, b: number, t: number) => {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

/** Generador pseudo-aleatorio determinista (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
