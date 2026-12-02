import { Bloom, EffectComposer, N8AO, Outline, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'
import { useEffect, useMemo, useState } from 'react'
import type { Object3D } from 'three'
import { useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { isAttentionActive, selectAttentionFoci } from './attention'
import { meshRegistry } from './Part'

/** Objetos 3D del equipo al que apunta el puntero / seleccionado / focos rojos (para el contorno). */
function useOutlineTargets() {
  const hovered = useUI((s) => s.hoveredId)
  const selected = useUI((s) => s.selectedId)
  const screen = useUI((s) => s.screen)
  const view = useUI((s) => s.view)
  const attentionMode = useUI((s) => s.attentionMode)
  const activeFindingId = useUI((s) => s.activeFindingId)
  const highlightIds = useUI((s) => s.highlightIds)
  const findings = useDataset((s) => s.findings)

  const attentionOn = isAttentionActive({ screen, view, attentionMode, selectedId: selected, activeFindingId, highlightIds })
  const alertPartIds = useMemo(
    () => (attentionOn ? selectAttentionFoci(findings).flatMap((f) => f.partIds) : []),
    [attentionOn, findings],
  )

  const [targets, setTargets] = useState<{ hover: Object3D[]; sel: Object3D[]; alertMode: boolean }>({ hover: [], sel: [], alertMode: false })
  useEffect(() => {
    const pick = (id: string | null) => (id ? meshRegistry.get(id) : undefined) ?? []
    if (attentionOn && alertPartIds.length > 0) {
      const alertMeshes = alertPartIds.flatMap((id) => pick(id))
      const hoverMeshes = hovered && alertPartIds.includes(hovered) ? pick(hovered) : hovered ? pick(hovered) : []
      setTargets({ hover: hoverMeshes, sel: alertMeshes, alertMode: true })
      return
    }
    // los Part registran su objeto en un layout effect (antes que este efecto)
    setTargets({ hover: hovered && hovered !== selected ? pick(hovered) : [], sel: pick(selected), alertMode: false })
  }, [hovered, selected, attentionOn, alertPartIds])
  return targets
}

export function Effects({ quality }: { quality: number }) {
  const { hover, sel, alertMode } = useOutlineTargets()
  const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  return (
    <EffectComposer multisampling={0} enableNormalPass={false} depthBuffer autoClear={false}>
      {quality === 0 && <N8AO aoRadius={2.6} distanceFalloff={1.2} intensity={2.6} quality="medium" halfRes color="#02050a" />}
      <Bloom mipmapBlur intensity={1.0} luminanceThreshold={0.95} luminanceSmoothing={0.35} radius={0.72} levels={quality >= 2 ? 5 : 7} />
      <Outline
        selection={hover}
        blendFunction={BlendFunction.SCREEN}
        edgeStrength={2.6}
        pulseSpeed={0}
        visibleEdgeColor={alertMode ? 0xffb3b3 : 0xe9f0ff}
        hiddenEdgeColor={alertMode ? 0x993333 : 0x6f86a8}
        blur
        xRay
        width={900}
      />
      <Outline
        selection={sel}
        blendFunction={BlendFunction.SCREEN}
        edgeStrength={alertMode ? 4.2 : 3.4}
        pulseSpeed={reduced ? 0 : alertMode ? 0.38 : 0.5}
        visibleEdgeColor={alertMode ? 0xff4d4d : 0xc8f33c}
        hiddenEdgeColor={alertMode ? 0x8a1c1c : 0x7a9420}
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
