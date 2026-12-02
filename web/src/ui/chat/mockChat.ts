import type { ChatEvent, ChatRequest } from '@shared/types'
import { useDataset } from '../../data/useDataset'
import { fmtKw, fmtPEN } from '../../theme'

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Cancelado', 'AbortError'))
      return
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('Cancelado', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function* streamWords(
  text: string,
  signal?: AbortSignal,
): AsyncGenerator<ChatEvent, void, void> {
  const tokens = text.split(/(\s+)/)
  for (const token of tokens) {
    if (!token) continue
    await sleep(token.trim() ? 26 : 10, signal)
    yield { type: 'text', delta: token }
  }
}

/**
 * Generador asíncrono local para probar el flujo completo del chat (herramientas,
 * acciones de UI, texto en streaming y sugerencias) sin levantar el servidor.
 * Todas las cifras salen del dataset ya cargado en memoria (nunca inventa montos).
 */
export async function* mockChat(
  request: ChatRequest,
  signal?: AbortSignal,
): AsyncGenerator<ChatEvent, void, void> {
  const lastUser = [...request.messages].reverse().find((m) => m.role === 'user')
  const q = (lastUser?.content ?? '').toLowerCase()

  const { summary, findings, profiles } = useDataset.getState()

  // Caso 1: consumo nocturno / madrugada
  if (q.includes('noche') || q.includes('madrugada') || q.includes('cerrad')) {
    const t1 = 'mock-tool-night-1'
    yield {
      type: 'tool_start',
      id: t1,
      name: 'get_profile',
      label: 'Revisando el consumo con la tienda cerrada',
    }
    await sleep(480, signal)
    yield { type: 'tool_end', id: t1, ok: true }

    const nightFinding = findings.find((f) => f.id === 'night-baseload')
    yield { type: 'ui', action: { type: 'set_hour', hour: 2 } }
    yield { type: 'ui', action: { type: 'focus', equipmentId: 'light-2' } }
    yield {
      type: 'ui',
      action: {
        type: 'highlight',
        equipmentIds: ['light-2'],
        label: 'Consumo nocturno elevado · Piso 2',
      },
    }

    const p2Night = profiles?.['light-2']?.weekday?.[2]
    const p3Night = profiles?.['light-3']?.weekday?.[2]
    const closedPct = summary?.energy.closedHoursPct

    const lines: string[] = [
      p2Night !== undefined && p3Night !== undefined
        ? `**Qué pasa:** de madrugada el tablero de luces del Piso 2 marca **${fmtKw(p2Night)}**, mientras los otros pisos bajan a **${fmtKw(p3Night)}**.${closedPct !== undefined ? ` En total, el **${closedPct} %** de la energía medida se gasta con la tienda cerrada.` : ''}`
        : '**Qué pasa:** el Piso 2 mantiene una carga de iluminación más alta que el resto de pisos durante la madrugada.',
      nightFinding
        ? `**Cuánto cuesta:** corregir esa carga nocturna podría ahorrar entre **${fmtPEN(nightFinding.savings.annualPEN.low)}** y **${fmtPEN(nightFinding.savings.annualPEN.high)}** al año (estimado base **${fmtPEN(nightFinding.savings.annualPEN.base)}**).`
        : '**Cuánto cuesta:** el rango exacto depende de los recibos y del horario real de limpieza o seguridad en ese piso.',
      '**Qué hacer:**\n- Hacer una ronda nocturna en el Piso 2 para identificar qué luminarias o exhibidores quedan encendidos.\n- Instalar un temporizador en el tablero de alumbrado del Piso 2.',
      '**Nivel de confianza:** medio — los medidores confirman el patrón todos los días, pero conviene verificar en campo qué circuito queda prendido.',
    ]

    yield* streamWords(lines.join('\n\n'), signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Dónde se me va más plata?',
        'Explícame el Chiller 1 como si no supiera de electricidad',
        '¿Cuál es el ahorro más fácil de conseguir?',
      ],
    }
    yield { type: 'done' }
    return
  }

  // Caso 2: ahorro más fácil / hallazgo principal
  if (q.includes('fácil') || q.includes('facil') || q.includes('ahorro') || q.includes('rápido')) {
    const t1 = 'mock-tool-find-1'
    yield {
      type: 'tool_start',
      id: t1,
      name: 'list_findings',
      label: 'Ordenando los hallazgos por ahorro y facilidad',
    }
    await sleep(460, signal)
    yield { type: 'tool_end', id: t1, ok: true }

    const top = findings[0]
    if (top) {
      yield { type: 'ui', action: { type: 'open_finding', findingId: top.id } }
      if (top.equipmentIds.length > 0) {
        yield {
          type: 'ui',
          action: {
            type: 'highlight',
            equipmentIds: top.equipmentIds,
            label: top.title,
          },
        }
        yield { type: 'ui', action: { type: 'focus', equipmentId: top.equipmentIds[0] } }
      }
    }

    const body = top
      ? [
          `**Qué pasa:** ${top.explanation}`,
          `**Cuánto cuesta:** este ajuste representa un ahorro estimado entre **${fmtPEN(top.savings.annualPEN.low)}** y **${fmtPEN(top.savings.annualPEN.high)}** al año (referencia base: **${fmtPEN(top.savings.annualPEN.base)}** sin IGV).`,
          `**Qué hacer:**\n${top.actions.map((a) => `- ${a}`).join('\n')}`,
          `**Confianza:** ${top.confidence} · esfuerzo ${top.effort}.`,
        ].join('\n\n')
      : 'Aún no terminan de cargar los hallazgos del periodo. Intenta nuevamente en unos segundos.'

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Qué pasa en mi tienda de noche?',
        'Explícame el Chiller 1 como si no supiera de electricidad',
        '¿Dónde se me va más plata?',
      ],
    }
    yield { type: 'done' }
    return
  }

  // Caso por defecto (incluye Chiller 1 y "¿Dónde se me va más plata?")
  const t1 = 'mock-tool-chiller-1'
  yield {
    type: 'tool_start',
    id: t1,
    name: 'get_equipment',
    label: 'Revisando el consumo del Chiller 1',
  }
  await sleep(480, signal)
  yield { type: 'tool_end', id: t1, ok: true }

  const t2 = 'mock-tool-summary-2'
  yield {
    type: 'tool_start',
    id: t2,
    name: 'get_summary',
    label: 'Contrastando con el gasto mensual del periodo',
  }
  await sleep(360, signal)
  yield { type: 'tool_end', id: t2, ok: true }

  yield { type: 'ui', action: { type: 'focus', equipmentId: 'chiller-1' } }
  yield {
    type: 'ui',
    action: {
      type: 'highlight',
      equipmentIds: ['chiller-1', 'chiller-2'],
      label: 'Enfriadores principales (HVAC)',
    },
  }

  const chillerProfile = profiles?.['chiller-1']?.weekday
  const chillerPeak = chillerProfile ? Math.max(...chillerProfile) : undefined
  const chillerTop = summary?.topEquipment.find((e) => e.id === 'chiller-1')
  const hvacShare = summary?.energy.sharePct.hvac
  const avgBill = summary?.money.avgMonthlyBillPEN
  const firstFinding = findings[0]

  const sections: string[] = [
    chillerPeak !== undefined && chillerTop
      ? `**Qué pasa:** el **Chiller 1** es el enfriador que fabrica el agua helada para el aire acondicionado de la tienda. Arranca alrededor de las 07:00 (antes de abrir) y llega hasta **${fmtKw(chillerPeak)}**, concentrando **${chillerTop.pct} %** del consumo medido.${hvacShare !== undefined ? ` Todo el sistema de aire acondicionado representa cerca del **${hvacShare} %** de la energía medida.` : ''}`
      : '**Qué pasa:** el **Chiller 1** es el enfriador principal de agua helada que alimenta el aire acondicionado de toda la tienda y es el equipo individual que más energía consume.',
    avgBill !== undefined && chillerTop
      ? `**Cuánto cuesta:** la tienda paga en promedio **${fmtPEN(avgBill)}** al mes en electricidad. Solo el consumo medido del Chiller 1 equivale a unos **${fmtPEN(chillerTop.costPEN)}** en el periodo analizado.${firstFinding ? ` Ajustar su horario de arranque puede ahorrar entre **${fmtPEN(firstFinding.savings.annualPEN.low)}** y **${fmtPEN(firstFinding.savings.annualPEN.high)}** al año.` : ''}`
      : '**Cuánto cuesta:** concentra la mayor parte del gasto operativo diario del aire acondicionado.',
    '**Qué hacer:**\n- Retrasar el arranque de los enfriadores para acercarlo a la hora de apertura de la tienda.\n- Verificar el confort térmico a las 10:00 durante una semana antes de fijar el horario definitivo.',
    '**Transparencia:** los medidores actuales cubren cerca del **82 %** de la energía facturada en recibos, por lo que estos rangos son conservadores y sin IGV.',
  ]

  yield* streamWords(sections.join('\n\n'), signal)
  yield {
    type: 'suggestions',
    items: [
      '¿Qué pasa en mi tienda de noche?',
      '¿Cuál es el ahorro más fácil de conseguir?',
      '¿Cómo funciona el diagrama unifilar de la tienda?',
    ],
  }
  yield { type: 'done' }
}
