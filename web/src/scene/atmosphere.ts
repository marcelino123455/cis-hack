import { Color, Vector3 } from 'three'
import { SCENE_BG, SCENE_SKY, clamp01, lerp, smoothstep } from './palette'

/** Atmósfera según la hora del reloj (0–24): cielo, niebla, luz solar/lunar. Mutable y reutilizada cada frame. */
export interface Atmosphere {
  day: number            // 0 noche … 1 pleno día
  night: number          // 1 − day
  twilight: number       // 0..1 (amanecer/atardecer)
  top: Color
  horizon: Color
  fog: Color
  sunDir: Vector3        // hacia la fuente (sol o luna)
  sunColor: Color
  sunIntensity: number
  hemiSky: Color
  hemiGround: Color
  hemiIntensity: number
  envIntensity: number
}

const c = (h: string) => new Color(h)
const NIGHT_TOP = c('#e6ebf4'), DAY_TOP = c(SCENE_SKY)
const HORIZON = c(SCENE_BG), TW_HOR = c('#f7efe9')
const SUN_LOW = c('#ffe3cd'), SUN_HIGH = c('#fff9f0'), MOON = c('#e0e9fb')
const HEMI_SKY_N = c('#e8eef9'), HEMI_SKY_D = c('#f5f9ff')
const HEMI_GROUND = c('#d7e0ea')

const tmp = new Color()
const MOON_DIR = new Vector3(0.45, 0.62, 0.55).normalize()

export function makeAtmosphere(): Atmosphere {
  return {
    day: 1, night: 0, twilight: 0,
    top: new Color(), horizon: new Color(), fog: new Color(),
    sunDir: new Vector3(0, 1, 0), sunColor: new Color(), sunIntensity: 1,
    hemiSky: new Color(), hemiGround: new Color(), hemiIntensity: 1.2,
    envIntensity: 0.35,
  }
}

export function updateAtmosphere(a: Atmosphere, hour: number) {
  const el = Math.sin((Math.PI * (hour - 6)) / 12)               // −1..1; >0 de 6 a 18 h
  const day = smoothstep(-0.12, 0.32, el)
  const tw = Math.exp(-Math.pow(el / 0.3, 2))                     // pico al amanecer/atardecer
  a.day = day; a.night = 1 - day; a.twilight = tw

  a.top.copy(NIGHT_TOP).lerp(DAY_TOP, day)
  a.horizon.copy(HORIZON).lerp(TW_HOR, tw * 0.45)
  a.fog.copy(a.horizon)

  // sol: arco por el sur (Lima); luna: dirección fija suave
  const ang = clamp01((hour - 6) / 12) * Math.PI
  const e = Math.asin(Math.max(0.0, el)) * 0.92 + 0.04
  a.sunDir.set(Math.cos(ang) * Math.cos(e) * 0.85, Math.sin(e), Math.sin(ang) * Math.cos(e) * 0.85 + 0.35).normalize()
  const sunUp = smoothstep(-0.02, 0.12, el)
  a.sunDir.lerp(MOON_DIR, 1 - sunUp).normalize()

  tmp.copy(SUN_LOW).lerp(SUN_HIGH, smoothstep(0.05, 0.6, el))
  a.sunColor.copy(MOON).lerp(tmp, sunUp)
  a.sunIntensity = lerp(0.38, lerp(0.48, 0.85, smoothstep(0, 0.6, el)), sunUp)

  a.hemiSky.copy(HEMI_SKY_N).lerp(HEMI_SKY_D, day)
  a.hemiGround.copy(HEMI_GROUND)
  a.hemiIntensity = lerp(1.25, 1.15, day)
  a.envIntensity = lerp(0.3, 0.42, day)
}
