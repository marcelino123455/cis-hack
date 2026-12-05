/**
 * Escalera de calidad del 3D. El nivel 0 es el máximo (el aspecto de siempre) y cada paso hacia abajo quita primero
 * lo menos visible: un poco de resolución, luego el oclusión ambiental (AO), y por último toda la resolución extra.
 * En una pantalla de 1× no hay resolución extra que quitar, así que la escalera se acorta sola.
 */
export interface QualityLevel {
  /** píxeles de render por píxel CSS */
  dpr: number
  /** oclusión ambiental (N8AO) */
  ao: boolean
}

export function qualityLadder(deviceDpr: number = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1): QualityLevel[] {
  const hi = Math.min(Math.max(deviceDpr, 1), 1.75)
  const mid = Math.max(1, Math.round(hi * 0.75 * 100) / 100)
  const ladder: QualityLevel[] = [
    { dpr: hi, ao: true },
    { dpr: mid, ao: true },
    { dpr: mid, ao: false },
    { dpr: 1, ao: false },
  ]
  return ladder.filter((l, i) => i === 0 || l.dpr !== ladder[i - 1].dpr || l.ao !== ladder[i - 1].ao)
}

/** Primer nivel sin AO (a donde se salta directamente en GPU integradas, que no sostienen el AO ni a 30 fps). */
export function firstLevelWithoutAo(ladder: QualityLevel[]): number {
  const i = ladder.findIndex((l) => !l.ao)
  return i === -1 ? ladder.length - 1 : i
}

/** GPU que, por experiencia, no sostiene el nivel máximo: integradas de Intel (sin las Arc), y renderizado por software. */
export function isWeakGpu(renderer: string): boolean {
  return /SwiftShader|llvmpipe|softpipe|Basic Render/i.test(renderer) || (/Intel/i.test(renderer) && !/Arc/i.test(renderer))
}

/** Decide subir o bajar de nivel según el tiempo de cuadro medido. Puro y sin React, para poder probarlo. */
export interface AdaptState {
  /** segundos desde el último cambio de nivel (se ignora el arranque: compilación de shaders, intro) */
  settle: number
  sumDt: number
  frames: number
  /** segundos seguidos con holgura suficiente para probar un nivel más alto */
  good: number
  /** segundos que quedan de «prueba» tras subir de nivel */
  probation: number
  /** niveles a los que se subió y no aguantaron: no se vuelve a intentar en esta sesión */
  failed: Set<number>
}

export const newAdaptState = (): AdaptState => ({ settle: 0, sumDt: 0, frames: 0, good: 0, probation: 0, failed: new Set() })

const SETTLE_S = 3.5          // tras cada cambio de nivel no se mide (recompilación y reajuste de buffers)
const WINDOW_S = 2            // cada cuánto se evalúa
const SLOW_MS = 24            // por encima (≈ <42 fps sostenidos) se baja de nivel
const FAST_MS = 18.5          // por debajo (≈ >54 fps) hay holgura
const GOOD_S = 10             // holgura sostenida antes de probar un nivel más alto
const PROBATION_S = 6         // si tras subir vuelve a ir lento en este plazo, ese nivel queda descartado

/** Llamar con el dt de cada cuadro renderizado. Devuelve el nivel nuevo o null si no hay cambio. */
export function adapt(s: AdaptState, dt: number, level: number, levels: number): number | null {
  if (dt > 0.5 || dt <= 0) return null           // pausas (pestaña oculta, unifilar) no cuentan
  s.settle += dt
  if (s.settle < SETTLE_S) return null
  s.sumDt += dt
  s.frames++
  s.probation = Math.max(0, s.probation - dt)
  const elapsed = s.sumDt
  if (elapsed < WINDOW_S) return null
  const avgMs = (s.sumDt / s.frames) * 1000
  s.sumDt = 0
  s.frames = 0
  if (avgMs > SLOW_MS) {
    s.good = 0
    if (level < levels - 1) {
      if (s.probation > 0) s.failed.add(level)    // acabábamos de subir a este nivel y no aguanta
      s.settle = 0
      s.probation = 0
      return level + 1
    }
    return null
  }
  if (avgMs < FAST_MS) s.good += elapsed
  else s.good = 0
  if (s.good >= GOOD_S && level > 0 && !s.failed.has(level - 1)) {
    s.good = 0
    s.settle = 0
    s.probation = PROBATION_S
    return level - 1
  }
  return null
}
