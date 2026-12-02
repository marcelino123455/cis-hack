import { useFrame } from '@react-three/fiber'
import { type RefObject, useMemo } from 'react'
import { Color, type Group, MeshStandardMaterial } from 'three'
import { env, getLive } from './live'
import { clamp01, easeOutCubic } from './palette'

/**
 * Cae desde arriba durante la intro: el grupo `index` (de `count`) aparece escalonado.
 * Cuando la intro termina (env.intro = 1) deja el grupo en su sitio sin coste adicional.
 */
export function useIntroDrop(ref: RefObject<Group | null>, index: number, count: number, height = 14) {
  useFrame(() => {
    const g = ref.current
    if (!g) return
    if (env.intro >= 1) {
      if (g.position.y !== 0 || !g.visible) { g.position.y = 0; g.visible = true }
      return
    }
    const start = (0.5 * index) / count
    const p = clamp01((env.intro - start) / 0.45)
    g.visible = p > 0.001
    g.position.y = (1 - easeOutCubic(p)) * height
  })
}

/** Material emisivo para piezas de la maqueta que NO son equipos pero heredan el color de consumo de un nodo. */
export function useTintMaterial(node: string, gain = 1, base = '#0c1118') {
  const mat = useMemo(() => new MeshStandardMaterial({ color: new Color(base), roughness: 0.5, metalness: 0.2 }), [base])
  const tmp = useMemo(() => new Color(), [])
  useFrame(() => {
    const L = getLive(node)
    tmp.copy(L.color)
    mat.emissive.copy(tmp)
    mat.emissiveIntensity = gain * (0.1 + 1.9 * Math.pow(L.t, 0.85)) * (1 - 0.96 * env.attentionMix)
  })
  return mat
}
