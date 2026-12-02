import type { ChatEvent, ChatRequest } from '@shared/types'
import { useDataset } from '../../data/useDataset'
import { findingCopy } from '@shared/findingCopy'
import { fmtPEN } from '../../theme'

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
 * Respuestas breves (≤ 35 palabras), sin jerga y con una cifra en soles cuando hay datos.
 */
export async function* mockChat(
  request: ChatRequest,
  signal?: AbortSignal,
): AsyncGenerator<ChatEvent, void, void> {
  const lastUser = [...request.messages].reverse().find((m) => m.role === 'user')
  const q = (lastUser?.content ?? '').toLowerCase()

  const { summary, findings } = useDataset.getState()

  // Caso 1: arrancar los chillers más tarde (flujo MVP paso 5)
  if (
    (q.includes('chiller') || q.includes('enfriador') || q.includes('aire')) &&
    (q.includes('tarde') || q.includes('hora') || q.includes('arranc'))
  ) {
    const t1 = 'mock-tool-sim-1'
    yield { type: 'tool_start', id: t1, name: 'simulate_saving', label: 'Simulando el cambio de horario' }
    await sleep(420, signal)
    yield { type: 'tool_end', id: t1, ok: true }

    const startFinding = findings.find((f) => f.id === 'hvac-early-start')
    yield { type: 'ui', action: { type: 'set_hour', hour: 9 } }
    yield { type: 'ui', action: { type: 'focus', equipmentId: 'chiller-1' } }
    yield {
      type: 'ui',
      action: {
        type: 'highlight',
        equipmentIds: ['chiller-1', 'chiller-2'],
        label: 'Aire acondicionado · encendido más tarde',
      },
    }

    const base = startFinding?.savings.annualPEN.base
    const body = base
      ? `Encender el aire más tarde podría ahorrar **${fmtPEN(base)} al año**. Pide a mantenimiento que pruebe el cambio durante dos semanas.`
      : 'Pide a mantenimiento que pruebe encender el aire más cerca de la apertura.'

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Qué hago primero?',
        '¿Dónde gastamos más?',
        '¿Qué pasa de noche?',
      ],
    }
    yield { type: 'done' }
    return
  }

  // Caso 2: ¿Dónde gastamos más?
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
    const body = bill == null
      ? 'Pide a mantenimiento que revise cuánto gasta el aire acondicionado.'
      : `La tienda paga **${fmtPEN(bill)} al mes** por la luz. Pide a mantenimiento que revise los horarios del aire acondicionado.`

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Y si enciendo el aire más tarde?',
        '¿Qué hago primero?',
        '¿Qué pasa de noche?',
      ],
    }
    yield { type: 'done' }
    return
  }

  // Caso 3: ¿Qué hago primero? / ahorro más fácil
  if (q.includes('primero') || q.includes('fácil') || q.includes('facil') || q.includes('ahorro') || q.includes('rápido') || q.includes('hacer')) {
    const t1 = 'mock-tool-find-1'
    yield { type: 'tool_start', id: t1, name: 'list_findings', label: 'Ordenando las recomendaciones' }
    await sleep(400, signal)
    yield { type: 'tool_end', id: t1, ok: true }

    const top = findings[0]
    const recommendation = top && findingCopy(top)
    if (top) {
      yield { type: 'ui', action: { type: 'open_finding', findingId: top.id } }
      if (top.equipmentIds.length > 0) {
        yield {
          type: 'ui',
          action: { type: 'highlight', equipmentIds: top.equipmentIds, label: recommendation?.title ?? top.title },
        }
        yield { type: 'ui', action: { type: 'focus', equipmentId: top.equipmentIds[0] } }
      }
    }

    const firstAction = recommendation?.actions[0]
    const action = firstAction && firstAction.split(/\s+/).length <= 23
      ? firstAction
      : 'Pide a mantenimiento que revise la primera recomendación.'
    const savings = top?.savings.annualPEN.base
    const body = savings && savings > 0
      ? `Puedes ahorrar **${fmtPEN(savings)} al año**. ${action}`
      : top ? action : 'Las recomendaciones aún se están cargando. Intenta de nuevo en unos segundos.'

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Y si enciendo el aire más tarde?',
        '¿Dónde gastamos más?',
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

    const savings = nightFinding?.savings.annualPEN.base
    const body = savings && savings > 0
      ? `Apagar las luces del piso 2 al cerrar podría ahorrar **${fmtPEN(savings)} al año**. Pide a seguridad una ronda de apagado.`
      : 'Pide a seguridad que revise las luces del piso 2 al cierre.'

    yield* streamWords(body, signal)
    yield {
      type: 'suggestions',
      items: [
        '¿Dónde gastamos más?',
        '¿Y si enciendo el aire más tarde?',
        '¿Qué hago primero?',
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
    action: { type: 'highlight', equipmentIds: ['chiller-1', 'chiller-2'], label: 'Aire acondicionado' },
  }

  const savings = findings.find((f) => f.id === 'hvac-early-start')?.savings.annualPEN.base
  const body = savings && savings > 0
    ? `Encender el aire más tarde podría ahorrar **${fmtPEN(savings)} al año**. Pide a mantenimiento que ajuste el horario.`
    : 'Pide a mantenimiento que revise a qué hora se enciende el aire acondicionado.'

  yield* streamWords(body, signal)
  yield {
    type: 'suggestions',
    items: [
      '¿Y si enciendo el aire más tarde?',
      '¿Dónde gastamos más?',
      '¿Qué hago primero?',
    ],
  }
  yield { type: 'done' }
}
