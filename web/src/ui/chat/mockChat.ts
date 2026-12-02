import type { ChatEvent, ChatRequest } from '@shared/types'
import { useDataset } from '../../data/useDataset'
import { fmtKw, fmtNum, fmtPEN } from '../../theme'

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
    await sleep(token.trim() ? 22 : 8, signal)
    yield { type: 'text', delta: token }
  }
}

/**
 * Generador asíncrono local para probar el flujo del chat sin levantar el servidor.
 * Respuestas breves (≤ 60 palabras), sin jerga y siempre con cifras del dataset cargado.
 */
export async function* mockChat(
  request: ChatRequest,
  signal?: AbortSignal,
): AsyncGenerator<ChatEvent, void, void> {
  const lastUser = [...request.messages].reverse().find((m) => m.role === 'user')
  const q = (lastUser?.content ?? '').toLowerCase()

  const { summary, findings, profiles } = useDataset.getState()

  // Caso 1: arrancar los chillers más tarde (flujo MVP paso 5)
  if (
    (q.includes('chiller') || q.includes('enfriador') || q.includes('aire')) &&
    (q.includes('tarde') || q.includes('hora') || q.includes('arranc'))
  ) {
    const t1 = 'mock-tool-sim-1'
    yield { type: 'tool_start', id: t1, name: 'simulate_saving', label: 'Simulando el cambio de horario' }
    await sleep(420, signal)
    yield { type: 'tool_end', id: t1, ok: true }

    const startFinding = findings.find((f) => f.id === 'hvac-early-start') ?? findings[0]
    yield { type: 'ui', action: { type: 'set_hour', hour: 9 } }
    yield { type: 'ui', action: { type: 'focus', equipmentId: 'chiller-1' } }
    yield {
      type: 'ui',
      action: {
        type: 'highlight',
        equipmentIds: ['chiller-1', 'chiller-2'],
        label: 'Chillers · arranque 1 h más tarde',
      },
    }

    const base = startFinding?.savings.annualPEN.base
    const body = base
      ? `Arrancar los chillers **1 hora más tarde** (hacia las 9:30, justo antes de abrir) ahorraría unos **${fmtPEN(base)} al año**.\n\nEn los datos no se ve pérdida de frío al abrir. Prueba dos semanas y revisa la temperatura a las 10:00.`
      : 'Arrancar los chillers **1 hora más tarde** evita enfriar la tienda vacía antes de abrir.\n\nPrueba dos semanas encendiéndolos a las 9:30 y revisa el confort a las 10:00.'

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Qué debería hacer primero?',
        '¿Dónde se va la plata?',
        '¿Qué pasa de noche?',
      ],
    }
    yield { type: 'done' }
    return
  }

  // Caso 2: ¿Dónde se va la plata?
  if (q.includes('plata') || q.includes('gasta') || q.includes('dónde') || q.includes('donde')) {
    const t1 = 'mock-tool-sum-1'
    yield { type: 'tool_start', id: t1, name: 'get_summary', label: 'Revisando el gasto mensual' }
    await sleep(400, signal)
    yield { type: 'tool_end', id: t1, ok: true }

    yield { type: 'ui', action: { type: 'focus', equipmentId: 'chiller-1' } }
    yield {
      type: 'ui',
      action: {
        type: 'highlight',
        equipmentIds: ['chiller-1', 'chiller-2'],
        label: 'Aire acondicionado',
      },
    }

    const bill = summary?.money.avgMonthlyBillPEN
    const hvac = summary?.energy.sharePct.hvac
    const light = summary?.energy.sharePct.lighting
    const save = summary?.savings.annualPEN.base

    const body =
      bill !== undefined && hvac !== undefined && light !== undefined
        ? `Tu tienda gasta **${fmtPEN(bill)} al mes** en luz. El **${fmtNum(Math.round(hvac))} %** se va en aire acondicionado y el **${fmtNum(Math.round(light))} %** en luces.\n\n${save ? `Con los ajustes detectados podrías ahorrar **${fmtPEN(save)} al año**.` : 'Ajustar los horarios del aire es el primer paso.'}`
        : 'Casi la mitad del gasto eléctrico se va en el aire acondicionado y un tercio en la iluminación de los cuatro pisos.'

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Y si arranco los chillers 1 hora más tarde?',
        '¿Qué debería hacer primero?',
        '¿Qué pasa de noche?',
      ],
    }
    yield { type: 'done' }
    return
  }

  // Caso 3: ¿Qué debería hacer primero? / ahorro más fácil
  if (q.includes('primero') || q.includes('fácil') || q.includes('facil') || q.includes('ahorro') || q.includes('rápido') || q.includes('hacer')) {
    const t1 = 'mock-tool-find-1'
    yield { type: 'tool_start', id: t1, name: 'list_findings', label: 'Ordenando las recomendaciones' }
    await sleep(400, signal)
    yield { type: 'tool_end', id: t1, ok: true }

    const top = findings[0]
    if (top) {
      yield { type: 'ui', action: { type: 'open_finding', findingId: top.id } }
      if (top.equipmentIds.length > 0) {
        yield {
          type: 'ui',
          action: { type: 'highlight', equipmentIds: top.equipmentIds, label: top.title },
        }
        yield { type: 'ui', action: { type: 'focus', equipmentId: top.equipmentIds[0] } }
      }
    }

    const body = top
      ? `Empieza por **${top.title}**: puede ahorrar **${fmtPEN(top.savings.annualPEN.base)} al año**.\n\n**Qué hacer:** ${top.actions[0] ?? 'Ajustar la programación con mantenimiento.'}`
      : 'Aún están cargando las recomendaciones de tu tienda. Intenta de nuevo en unos segundos.'

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Y si arranco los chillers 1 hora más tarde?',
        '¿Dónde se va la plata?',
        '¿Qué pasa de noche?',
      ],
    }
    yield { type: 'done' }
    return
  }

  // Caso 4: consumo nocturno / madrugada
  if (q.includes('noche') || q.includes('madrugada') || q.includes('cerrad')) {
    const t1 = 'mock-tool-night-1'
    yield { type: 'tool_start', id: t1, name: 'get_profile', label: 'Revisando el consumo nocturno' }
    await sleep(420, signal)
    yield { type: 'tool_end', id: t1, ok: true }

    const nightFinding = findings.find((f) => f.id === 'night-lights' || f.id === 'night-baseload')
    yield { type: 'ui', action: { type: 'set_hour', hour: 2 } }
    yield { type: 'ui', action: { type: 'focus', equipmentId: 'light-2' } }
    yield {
      type: 'ui',
      action: { type: 'highlight', equipmentIds: ['light-2'], label: 'Luces nocturnas · Piso 2' },
    }

    const p2Night = profiles?.['light-2']?.weekday?.[2]
    const body = [
      p2Night !== undefined
        ? `De madrugada las luces del **Piso 2** marcan **${fmtKw(p2Night)}**, muy por encima de los otros pisos.`
        : 'De madrugada las luces del **Piso 2** quedan encendidas con mucha más carga que el resto.',
      nightFinding
        ? `Apagarlas ahorraría unos **${fmtPEN(nightFinding.savings.annualPEN.base)} al año**. Haz una ronda a las 23:00 y pon un temporizador en el tablero.`
        : 'Haz una ronda a las 23:00 y programa un temporizador para apagar la sala de ventas al cerrar.',
    ].join('\n\n')

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Dónde se va la plata?',
        '¿Y si arranco los chillers 1 hora más tarde?',
        '¿Qué debería hacer primero?',
      ],
    }
    yield { type: 'done' }
    return
  }

  // Caso por defecto (consultas sobre un equipo, ej. Chiller 1)
  const t1 = 'mock-tool-chiller-1'
  yield { type: 'tool_start', id: t1, name: 'get_equipment', label: 'Revisando el equipo' }
  await sleep(400, signal)
  yield { type: 'tool_end', id: t1, ok: true }

  yield { type: 'ui', action: { type: 'focus', equipmentId: 'chiller-1' } }
  yield {
    type: 'ui',
    action: { type: 'highlight', equipmentIds: ['chiller-1', 'chiller-2'], label: 'Chillers' },
  }

  const chillerProfile = profiles?.['chiller-1']?.weekday
  const chillerPeak = chillerProfile ? Math.max(...chillerProfile) : undefined
  const chillerTop = summary?.topEquipment.find((e) => e.id === 'chiller-1')
  const startFinding = findings.find((f) => f.id === 'hvac-early-start') ?? findings[0]

  const body =
    chillerPeak !== undefined && chillerTop
      ? `El **Chiller 1** enfría el agua del aire acondicionado y llega a **${fmtKw(chillerPeak)}** (**${fmtNum(Math.round(chillerTop.pct))} %** de lo medido).\n\n${startFinding ? `Ajustar su arranque puede ahorrar **${fmtPEN(startFinding.savings.annualPEN.base)} al año**.` : 'Revisar su horario de encendido es la mejora más directa.'}`
      : 'El **Chiller 1** es el enfriador principal del aire acondicionado y el equipo que más consume en la tienda. Ajustar su horario de arranque es la mejora más directa.'

  yield* streamWords(body, signal)
  yield {
    type: 'suggestions',
    items: [
      '¿Y si arranco los chillers 1 hora más tarde?',
      '¿Dónde se va la plata?',
      '¿Qué debería hacer primero?',
    ],
  }
  yield { type: 'done' }
}
