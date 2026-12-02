import { Color, Vector3 } from 'three'
import { clamp01, lerp, smoothstep } from './palette'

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
  groundColor: Color
  starsAlpha: number
}

const c = (h: string) => new Color(h)
const NIGHT_TOP = c('#03060f'), NIGHT_HOR = c('#0a1430')
const DAY_TOP = c('#245f9b'), DAY_HOR = c('#86b2d6')
const TW_TOP = c('#2a2a5e'), TW_HOR = c('#f08a5a')
const SUN_LOW = c('#ffb07a'), SUN_HIGH = c('#fff2dc'), MOON = c('#7a9bff')
const HEMI_SKY_N = c('#1a2a5a'), HEMI_SKY_D = c('#8fb8e0')
const HEMI_GND_N = c('#05080f'), HEMI_GND_D = c('#243040')
const GROUND_N = c('#0b111c'), GROUND_D = c('#33425a')

const tmp = new Color()
const MOON_DIR = new Vector3(0.45, 0.62, 0.55).normalize()

export function makeAtmosphere(): Atmosphere {
  return {
    day: 1, night: 0, twilight: 0,
    top: new Color(), horizon: new Color(), fog: new Color(),
    sunDir: new Vector3(0, 1, 0), sunColor: new Color(), sunIntensity: 1,
    hemiSky: new Color(), hemiGround: new Color(), hemiIntensity: 0.5,
    envIntensity: 0.6, groundColor: new Color(), starsAlpha: 0,
  }
}

export function updateAtmosphere(a: Atmosphere, hour: number) {
  const el = Math.sin((Math.PI * (hour - 6)) / 12)               // −1..1; >0 de 6 a 18 h
  const day = smoothstep(-0.12, 0.32, el)
  const tw = Math.exp(-Math.pow(el / 0.3, 2))                     // pico al amanecer/atardecer
  a.day = day; a.night = 1 - day; a.twilight = tw

  a.top.copy(NIGHT_TOP).lerp(DAY_TOP, day).lerp(TW_TOP, tw * 0.6)
  a.horizon.copy(NIGHT_HOR).lerp(DAY_HOR, day).lerp(TW_HOR, tw * 0.7)
  a.fog.copy(a.horizon).multiplyScalar(lerp(1, 0.55, day))
  a.groundColor.copy(GROUND_N).lerp(GROUND_D, day)

  // sol: arco por el sur (Lima); luna: dirección fija suave
  const ang = clamp01((hour - 6) / 12) * Math.PI
  const e = Math.asin(Math.max(0.0, el)) * 0.92 + 0.04
  a.sunDir.set(Math.cos(ang) * Math.cos(e) * 0.85, Math.sin(e), Math.sin(ang) * Math.cos(e) * 0.85 + 0.35).normalize()
  const sunUp = smoothstep(-0.02, 0.12, el)
  a.sunDir.lerp(MOON_DIR, 1 - sunUp).normalize()

  tmp.copy(SUN_LOW).lerp(SUN_HIGH, smoothstep(0.05, 0.6, el))
  a.sunColor.copy(MOON).lerp(tmp, sunUp)
  a.sunIntensity = lerp(0.9, lerp(1.4, 2.5, smoothstep(0, 0.6, el)), sunUp)

  a.hemiSky.copy(HEMI_SKY_N).lerp(HEMI_SKY_D, day)
  a.hemiGround.copy(HEMI_GND_N).lerp(HEMI_GND_D, day)
  a.hemiIntensity = lerp(0.55, 0.62, day)
  a.envIntensity = lerp(0.3, 0.7, day)
  a.starsAlpha = clamp01(1 - day * 1.4)
}
