import { EffectComposer, N8AO, Outline, SMAA } from '@react-three/postprocessing'
import { BlendFunction } from 'postprocessing'
import { useEffect, useMemo, useState } from 'react'
import type { Object3D } from 'three'
import { useDataset } from '../data/useDataset'
import { useUI } from '../store'
import { isAttentionActive, selectAttentionFoci } from './attention'
import { meshRegistry } from './Part'
import { ALERT, VOLT } from './palette'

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
      {quality === 0 && <N8AO aoRadius={1.8} distanceFalloff={1.2} intensity={0.7} quality="medium" halfRes color="#475569" />}
      <Outline
        selection={hover}
        blendFunction={BlendFunction.ALPHA}
        edgeStrength={1.1}
        pulseSpeed={0}
        visibleEdgeColor={alertMode ? ALERT.getHex() : 0x475569}
        hiddenEdgeColor={alertMode ? 0xb45353 : 0x64748b}
        xRay
        width={900}
      />
      <Outline
        selection={sel}
        blendFunction={BlendFunction.ALPHA}
        edgeStrength={1.45}
        pulseSpeed={reduced ? 0 : alertMode ? 0.28 : 0.5}
        visibleEdgeColor={alertMode ? ALERT.getHex() : VOLT.getHex()}
        hiddenEdgeColor={alertMode ? 0xb45353 : 0x0e7490}
        xRay
        width={900}
      />
      <SMAA />
    </EffectComposer>
  )
}
