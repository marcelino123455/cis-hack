/**
 * Selección de los 3 focos principales de pérdida del «modo atención».
 *
 * Principios HCI aplicados:
 *  - Ley de Hick: máximo 3 focos visibles a la vez para que la persona decida sin saturarse.
 *  - Atributos preatentivos + Gestalt: cada foco se ancla a 1 equipo visible y separado en el espacio
 *    (evita pintar medio edificio de rojo cuando varios hallazgos comparten los chillers).
 */
import type { Finding } from '@shared/types'
import { findingCopy, findingQuickAction } from '@shared/findingCopy'
import { PARTS, type V3 } from './layout'

const CARD_COPY: Partial<Record<string, { title?: string; action: string }>> = {
  'peak-demand': { action: 'Enciéndelos por turnos' },
  'reactive-charge': { action: 'Revisa el equipo del recargo' },
  'hvac-early-start': { title: 'El aire prende temprano', action: 'Enciéndelo más tarde' },
  'night-lights': { action: 'Haz una ronda de apagado' },
  'hvac-late-stop': { action: 'Apaga el aire a las 21:00' },
  'energy-price-spike': { title: 'Subió el precio eléctrico', action: 'Negocia el precio de la luz' },
  'coverage-gap': { action: 'Mide cada zona por separado' },
}

export interface AttentionFocus {
  /** Orden de impacto (1, 2 o 3). */
  rank: 1 | 2 | 3
  finding: Finding
  /** Título corto en lenguaje llano (para la tarjeta). */
  title: string
  /** Qué hacer, en pocas palabras para la tarjeta, puede faltar si el hallazgo no tiene texto corto. */
  action?: string
  /** Ahorro anual directo en soles (sin IGV). */
  annualPEN: number
  /** Equipo principal en el 3D al que se ancla la tarjeta y que se pinta de rojo. */
  anchorId: string
  /** Equipos pintados de rojo para este foco (1 equipo claro para evitar ruido visual). */
  partIds: string[]
}

const MIN_SEPARATION_M = 12

function dist3(a: V3, b: V3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/**
 * Toma los 3 hallazgos con mayor ahorro anual directo (`savings.annualPEN.base > 0`)
 * y asigna a cada uno un ancla 3D única y espacialmente separada.
 */
export function selectAttentionFoci(findings: Finding[]): AttentionFocus[] {
  const direct = [...findings]
    .filter((f) => f.savings.annualPEN.base > 0)
    .sort((a, b) => b.savings.annualPEN.base - a.savings.annualPEN.base || a.rank - b.rank)
    .slice(0, 3)

  const usedAnchors = new Set<string>()
  const usedCoords: V3[] = []
  const out: AttentionFocus[] = []

  for (const finding of direct) {
    const valid = finding.equipmentIds.filter((id) => Boolean(PARTS[id]))
    if (valid.length === 0) continue

    // 1. Prefiere un equipo no reclamado y separado ≥ 12 m de los focos ya elegidos.
    let anchor = valid.find((id) => !usedAnchors.has(id) && usedCoords.every((c) => dist3(PARTS[id].c, c) >= MIN_SEPARATION_M))
    // 2. Si ninguno cumple la distancia mínima, toma el primer equipo no reclamado.
    if (!anchor) anchor = valid.find((id) => !usedAnchors.has(id))
    // 3. Respaldo final: primer equipo válido del hallazgo.
    if (!anchor) anchor = valid[0]

    usedAnchors.add(anchor)
    usedCoords.push(PARTS[anchor].c)

    const copy = findingCopy(finding)
    const card = CARD_COPY[finding.id]
    const title = card?.title ?? copy.title.trim().split(/\s+/).slice(0, 5).join(' ')
    const action = card?.action ?? findingQuickAction(finding.id) ?? copy.actions[0]
    out.push({
      rank: (out.length + 1) as 1 | 2 | 3,
      finding,
      title,
      action,
      annualPEN: finding.savings.annualPEN.base,
      anchorId: anchor,
      partIds: [anchor],
    })
  }

  return out
}

export interface AttentionCheckState {
  screen: 'map' | 'site'
  view: 'building' | 'unifilar'
  attentionMode: boolean
  selectedId: string | null
  activeFindingId: string | null
  highlightIds: string[]
}

/** true cuando el edificio 3D debe mostrarse atenuado con los 3 focos rojos. */
export function isAttentionActive(s: AttentionCheckState): boolean {
  return (
    s.screen === 'site' &&
    s.view === 'building' &&
    s.attentionMode &&
    s.selectedId === null &&
    s.activeFindingId === null &&
    s.highlightIds.length === 0
  )
}
