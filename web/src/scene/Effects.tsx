import { Bloom, EffectComposer, N8AO, Outline, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'
import { useEffect, useState } from 'react'
import type { Object3D } from 'three'
import { useUI } from '../store'
import { meshRegistry } from './Part'

/** Objetos 3D del equipo al que apunta el puntero / seleccionado (para el contorno). */
function useOutlineTargets() {
  const hovered = useUI((s) => s.hoveredId)
  const selected = useUI((s) => s.selectedId)
  const [targets, setTargets] = useState<{ hover: Object3D[]; sel: Object3D[] }>({ hover: [], sel: [] })
  useEffect(() => {
    const pick = (id: string | null) => {
      return (id ? meshRegistry.get(id) : undefined) ?? []
    }
    // los Part registran su objeto en un layout effect (antes que este efecto)
    setTargets({ hover: hovered && hovered !== selected ? pick(hovered) : [], sel: pick(selected) })
  }, [hovered, selected])
  return targets
}

export function Effects({ quality }: { quality: number }) {
  const { hover, sel } = useOutlineTargets()
  return (
    <EffectComposer multisampling={0} enableNormalPass={false} depthBuffer autoClear={false}>
      {quality === 0 && <N8AO aoRadius={2.6} distanceFalloff={1.2} intensity={2.6} quality="medium" halfRes color="#02050a" />}
      <Bloom mipmapBlur intensity={1.0} luminanceThreshold={0.95} luminanceSmoothing={0.35} radius={0.72} levels={quality >= 2 ? 5 : 7} />
      <Outline
        selection={hover}
        blendFunction={BlendFunction.SCREEN}
        edgeStrength={2.4}
        pulseSpeed={0}
        visibleEdgeColor={0xe9f0ff}
        hiddenEdgeColor={0x6f86a8}
        blur
        xRay
        width={900}
      />
      <Outline
        selection={sel}
        blendFunction={BlendFunction.SCREEN}
        edgeStrength={3.4}
        pulseSpeed={0.5}
        visibleEdgeColor={0xc8f33c}
        hiddenEdgeColor={0x7a9420}
        blur
        xRay
        width={900}
      />
      <Vignette eskil={false} offset={0.25} darkness={0.55} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  )
}
