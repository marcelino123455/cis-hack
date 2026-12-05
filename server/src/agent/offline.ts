import { setTimeout } from 'node:timers/promises'
import { z } from 'zod'
import type { ChatRequest, Equipment, Finding, SimRequest } from '../../../shared/types.js'
import { fmtSoles, fmtSolesSigned, type BillBridge } from '../../../shared/billBridge.js'
import { isExplainSimpler } from '../../../shared/chatPrompts.js'
import { findSite, siteById } from '../../../shared/sites.js'
import { monthLongLabel, monthRangeDates } from '../../../shared/months.js'
import { datasetMonths } from '../dataset.js'
import type { Dataset } from '../dataset.js'
import { MAIN_FEEDS, clock, number, soles } from '../series.js'
import { createToolRunner, type Emit } from './tools.js'

function normalize(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
}

function mentions(text: string, phrase: string) {
  const escaped = normalize(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text)
}

function equipmentMentions(data: Dataset, text: string) {
  return data.catalog.equipment.filter((entry) => {
    const aliases = [
      entry.id, entry.id.replaceAll('-', ' '), entry.name, entry.short,
      ...(entry.floor ? [`piso ${entry.floor}`, `luces p${entry.floor}`] : []),
      ...(entry.kind === 'chiller' ? [entry.name.replace(/^chiller/i, 'enfriador'), entry.name.replace(/^chiller/i, 'chiler')] : []),
    ]
    return aliases.some((alias) => mentions(text, alias))
  })
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'setiembre', 'octubre', 'noviembre', 'diciembre']

const monthWords = new RegExp(`\\b(?:\\d{4}-(?:0[1-9]|1[0-2])(?!-\\d)|(?:${MONTHS.join('|')}|septiembre)(?:\\s+(?:de\\s+)?(\\d{4}))?)\\b`, 'g')

function parseMonths(data: Dataset, text: string): string[] {
  const months = [...text.matchAll(monthWords)].map(([token, year]) => {
    if (/^\d/.test(token)) return token
    const name = token.split(/\s+/)[0].replace('septiembre', 'setiembre')
    const suffix = `-${String(MONTHS.indexOf(name) + 1).padStart(2, '0')}`
    const fallback = data.bills.filter(({ month }) => month.endsWith(suffix)).at(-1)?.month
    return year ? year + suffix : fallback ?? data.summary.site.periodEnd.slice(0, 4) + suffix
  })
  return [...new Set(months)]
}

const monthName = (month: string) => monthLongLabel(month).toLowerCase()

function duration(text: string) {
  if (/hora y media/.test(text)) return 1.5
  const amount = text.match(/(\d+(?:[.,]\d+)?)\s*(horas?|h|minutos?)\b/)
  if (amount) return Number(amount[1].replace(',', '.')) / (amount[2].startsWith('min') ? 60 : 1)
  if (/media hora/.test(text)) return 0.5
  if (/\b(?:una|dos|tres|cuatro) horas?\b/.test(text)) {
    return ['una', 'dos', 'tres', 'cuatro'].findIndex((word) => text.includes(word + ' hora')) + 1
  }
  return 1.5
}

function mentionedHour(text: string) {
  const match = text.match(/\b(?:a las|a la)\s*(\d{1,2})(?::([0-5]\d))?\s*(?:([ap])\.?\s*m\.?)?(?!\d)/)
  if (!match) return undefined
  const hours = Number(match[1])
  const minutes = Number(match[2] ?? 0)
  if (hours > 23 || (match[3] && (hours < 1 || hours > 12))) return undefined
  return (match[3] ? hours % 12 + (match[3] === 'p' ? 12 : 0) : hours) + minutes / 60
}

function equipmentName(equipment: Pick<Equipment, 'id' | 'name' | 'kind'>) {
  if (equipment.kind === 'chiller') return equipment.name.replace(/^chiller/i, 'Equipo de aire acondicionado')
  if (equipment.id === 'tg-tr1') return 'Luces y otros equipos de los pisos'
  if (equipment.id === 'tg-tr2') return 'Aire acondicionado'
  if (equipment.kind === 'transformer') return 'Equipo que adapta la electricidad'
  if (equipment.kind === 'board') return 'Equipo que reparte la electricidad'
  if (equipment.kind === 'generator') return 'Generador de emergencia'
  return equipment.name.replace(/\b(?:TG|TGE|TR)[- ]?[A-Z0-9-]*\b/gi, '').replace(/unidad manejadora de aire|\bAHU\b/gi, 'ventilación').trim()
}

const amountFor = (amount: number, period: string) => `**${soles(amount)}** ${period}`
const savingFor = (amount: number) => amount > 0 ? `Podrías ahorrar ${amountFor(amount, 'al año')}.` : ''
const mapSuggestions = ['¿Qué tienda pierde más?', 'Muéstrame las tres tiendas que más pierden', 'Abre la tienda piloto']
export const suggestionsFor = (view?: NonNullable<ChatRequest['context']>['view']) =>
  view === 'map' ? mapSuggestions : defaultSuggestions
export const defaultSuggestions = ['¿Dónde se va la plata?', '¿Cómo ahorro más rápido?', '¿Qué pasa de noche?']
type Reply = { text: string; suggestions: string[] }

function billExplanation(bridge: Pick<BillBridge, 'dominant' | 'steps' | 'toMonth' | 'toPEN'> & { frase: string }, voice?: boolean) {
  const cause = bridge.steps.find(({ cause }) => cause === bridge.dominant)
  const next = bridge.dominant === 'precio' ? 'El recibo no indica por qué cambió el precio. Pide a Compras revisarlo.'
    : bridge.dominant === 'consumo' ? 'Pide a Operaciones revisar los horarios de los equipos.'
      : bridge.dominant === 'potencia' ? 'Pide a Operaciones revisar qué equipos se encienden a la vez.'
        : bridge.dominant === 'cargos' ? 'Pide a Compras revisar los otros cargos.'
          : ''
  if (!voice) return `${bridge.frase} ${next}`.trim()
  if (cause) {
    const subject = `${cause.cause === 'cargos' ? 'Los' : 'El'} ${cause.label.toLowerCase()}`
    return `${subject} ${cause.cause === 'cargos' ? 'explican' : 'explica'} la mayor parte del cambio (${fmtSolesSigned(cause.deltaPEN)}). ${next}`.trim()
  }
  return `En ${monthName(bridge.toMonth)}, el recibo fue de ${fmtSoles(bridge.toPEN)}. ${bridge.dominant === 'estable'
    ? 'Casi no cambió.' : 'Influyeron varios factores. Pide a Compras y Operaciones revisarlos.'}`
}

export async function planOffline(
  data: Dataset, request: ChatRequest, emit: Emit, signal: AbortSignal,
): Promise<Reply> {
  const { call } = createToolRunner(data, emit, signal)
  const latest = request.messages.findLast((message) => message.role === 'user')?.content ?? ''
  const text = normalize(latest)
  const onMap = request.context?.view === 'map'
  if (isExplainSimpler(latest)) {
    const suggestions = suggestionsFor(request.context?.view)
    return { text: `Sin conexión no puedo reformular la respuesta. Prueba esta pregunta: «${suggestions[0]}»`, suggestions }
  }
  const namedSite = findSite(latest)
  const currentSite = siteById(request.context?.siteId)
  const showMap = /\bmapa\b|(?:todas|lista de) las tiendas|toda la cadena/.test(text) && !namedSite
  const chain = /\bcadena\b|\b(?:tiendas|sedes)\b|\bque (?:tienda|sede)\b|donde pierdo mas/.test(text)
  const ranked = /\b(?:las|los) (3|tres|2|dos|5|cinco)\b.*(?:tiendas|sedes|pierden)/.exec(text)
  const most = /pierde[n]? mas|perdid[ao] mayor|mayor perdida|donde pierdo mas|por cual.*empez/.test(text)
  const demoNote = 'Las demás son de demostración.'
  const demoAlreadyMentioned = request.messages.slice(0, -1).some(({ role, content }) =>
    role === 'assistant' && /(?:demostración|ilustrativas)/i.test(content))

  if (ranked || (showMap && !most && !/cuanto|total|gast|perdid|ahorr/.test(text))) {
    const count = ranked ? ({ tres: 3, dos: 2, cinco: 5 }[ranked[1]] ?? Number(ranked[1])) : undefined
    const { ranking } = await call('show_portfolio', count ? { siteIds: (await call('list_sites', { limit: count })).sites.map(({ id }) => id) } : {})
    const first = siteById(ranking[0])
    return {
      text: count && first
        ? `Marqué las ${count} tiendas con más pérdida. Encabeza ${first.short}. ${demoAlreadyMentioned ? '' : demoNote}`.trim()
        : 'Volviste al mapa. Elige una tienda para ver sus recomendaciones.',
      suggestions: mapSuggestions,
    }
  }

  if (namedSite || (currentSite && !currentSite.connected && !chain && !onMap)) {
    const site = namedSite ?? currentSite!
    const details = namedSite ? await call('open_site', { site: site.id }) : undefined
    const figures = details ?? (await call('list_sites', {})).sites.find(({ id }) => id === site.id)
    const first = details?.issues[0]
    const recommendation = details && 'findings' in details ? details.findings?.find(({ id }) => id === first?.findingId) : undefined
    const note = details?.illustrative ? 'Cifras de demostración; ves la maqueta piloto.' : details ? '' : 'Cifras de demostración.'
    const what = first?.title ?? (figures && 'mainIssue' in figures ? figures.mainIssue : null) ?? 'Oportunidad de ahorro'
    const next = recommendation?.actions[0]
      ?? (/luces/.test(what) ? 'Pide a seguridad ronda de cierre.'
        : /cargo/.test(what) ? 'Pide a mantenimiento revisar el recargo.'
          : /temprano/.test(what) ? 'Pide a mantenimiento encender el aire más tarde.'
            : /aire.*cierre/.test(what) ? 'Pide a mantenimiento apagar el aire antes.'
              : 'Pide a mantenimiento encender equipos por turnos.')
    return {
      text: request.voice
        ? `${site.short}: ahorra ${amountFor(figures?.avoidableMonthlyPEN ?? 0, 'al mes')}. ${next} ${note}`.trim()
        : `${site.short}: ${what.toLowerCase()}. Ahorro de ${amountFor(figures?.avoidableMonthlyPEN ?? 0, 'al mes')}. ${next} ${note}`.trim(),
      suggestions: site.connected ? ['¿Qué debería hacer primero?', '¿Qué pasa de noche?', '¿Volvemos al mapa?']
        : ['¿Qué tienda pierde más?', '¿Volvemos al mapa?'],
    }
  }

  if (chain || (onMap && /ahorr|recomend|que hago|primero|plata|gasto|pierdo|paga/.test(text))) {
    const { sites, totalCadenaMixto: { totalAvoidableMonthlyPEN, totalMonthlyBillPEN } } = await call('list_sites', {})
    const first = sites[0]
    const note = demoAlreadyMentioned ? '' : demoNote
    if (most || /primero|prioriz/.test(text)) return {
      text: `${first.name} encabeza las pérdidas: ${amountFor(first.avoidableMonthlyPEN, 'al mes')}. Ábrela para actuar. ${note}`.trim(),
      suggestions: mapSuggestions,
    }
    const bill = /recib|gast|paga/.test(text) && !/evit|ahorr|perd/.test(text)
    return {
      text: `La cadena ${bill ? 'gasta' : 'puede ahorrar'} ${amountFor(bill ? totalMonthlyBillPEN : totalAvoidableMonthlyPEN, 'al mes')}. Abre ${first.short} primero. ${note}`.trim(),
      suggestions: mapSuggestions,
    }
  }

  if (!namedSite && /\b(?:abre|muestra|muestrame|ve a)\b.*\b(?:tienda|sede|oechsle)\b/.test(text)) return {
    text: 'No pude identificar esa tienda. Prueba con Jockey Plaza, Cajamarca o Centro Cívico.',
    suggestions: mapSuggestions,
  }
  if (onMap) return {
    text: /(?:tienda|sede|oechsle)/.test(text) ? 'No pude identificar esa tienda. Prueba con Jockey Plaza, Cajamarca o Centro Cívico.' : 'Elige una tienda en el mapa para ver su recibo y ahorros.',
    suggestions: mapSuggestions,
  }

  const priorUser = request.messages.filter(({ role }) => role === 'user').at(-2)
  const mentioned = equipmentMentions(data, text)
  const recent = priorUser ? equipmentMentions(data, normalize(priorUser.content))[0] : undefined
  const selected = data.catalog.equipment.find(({ id }) => id === request.context?.selectedId)
  const equipment = mentioned[0] ?? (/aire acondicionado/.test(text) ? data.catalog.equipment.find(({ id }) => id === 'tg-tr2') : undefined) ?? selected ?? recent
  const chillers = data.catalog.equipment.filter(({ kind }) => kind === 'chiller')
  const lighting = data.catalog.equipment.find(({ id }) => id === 'tg-tr1')
  const atHour = mentionedHour(text)
  const weekend = /fin de semana|sabado|domingo/.test(text)
  const weekdays = /laborable|entre semana|lunes a viernes/.test(text)
  const simulationRequested = /\b(simula|simular|simulacion|escenario|que pasaria|que pasa si|y si|cuanto ahorr|mas tarde|mas temprano|horas? (antes|despues))/.test(text)
  const findingQuestion = /\b(hallazgos?|oportunidades?)\b/.test(text)
  const recentFindingId = request.context?.activeFindingId ?? undefined
  const months = parseMonths(data, text)
  const month = months[0]
  const visibleMonth = request.context?.month ?? undefined
  const profileMonth = month ?? visibleMonth

  async function show(ids: string[], label?: string, hour?: number) {
    if (hour !== undefined) await call('set_hour', { hour })
    if (!ids.length) return
    await call('focus_equipment', { equipmentId: ids[0] })
    await call('highlight_equipment', { equipmentIds: ids.slice(0, 8), label })
  }

  async function showFinding(entry: Finding, hour?: number) {
    await show(entry.equipmentIds, entry.title, hour)
    await call('open_finding', { findingId: entry.id })
  }

  const comparesMonths = months.length >= 2 && /compar|diferencia|versus|\bvs\b|frente|entre/.test(text)
  const billQuestion = /recibos?|factura|precio (?:de la luz|de la energia)/.test(text) && !/cobert|cuanto (?:de lo que )?(?:explica|cubre)|miden|medicion/.test(text)
  const explainsBill = billQuestion && /sub|aument|dispar|encarec|duplic|anomali|mas caro|precio|cambio|cambia|bajo|baja|diferencia/.test(text)
    && !/reactiv|factor de potencia|cargo extra|recargo/.test(text)
  const showsMonth = /\b(muestra|muestrame|ver|pon|ponme|cambia|cambiame|selecciona|abre)\b/.test(text)
  const showsAll = showsMonth && /\b(todo el periodo|todos los meses)\b/.test(text)
  const talksAir = /\baire\b|chillers?|chilers?|enfriador/.test(text)
  const monthSuggestions = ['¿Qué pasó con el aire de noche?', 'Compara abril con setiembre']

  async function highlightAir(hour?: number) {
    if (hour !== undefined) await call('set_hour', { hour })
    if (talksAir && chillers.length) {
      await call('highlight_equipment', { equipmentIds: chillers.map(({ id }) => id).slice(0, 8), label: 'Equipos de aire acondicionado' })
    }
  }

  if (showsAll) {
    await call('set_month', { month: null })
    return { text: 'Ahora ves el día típico de todo el periodo.', suggestions: monthSuggestions }
  }

  if (explainsBill || (comparesMonths && (billQuestion || (!talksAir && !mentioned.length && !/consum/.test(text))))) {
    const { facts } = datasetMonths(data)
    const explicitComparison = months.length >= 2
    const targetFirst = explicitComparison && !/^compar/.test(text) && /\b(?:respecto a|frente a|comparad[oa] con)\b/.test(text)
    const targetMonth = explicitComparison ? months[targetFirst ? 0 : 1] : month ?? visibleMonth ?? facts.at(-1)?.month
    const baselineMonth = explicitComparison ? months[targetFirst ? 1 : 0] : facts[0]?.month
    const target = facts.find((fact) => fact.month === targetMonth)
    if (!target) return {
      text: targetMonth ? `No tengo un recibo de ${monthName(targetMonth)} en los datos disponibles.` : 'Todavía no tengo recibos para esta tienda.',
      suggestions: monthSuggestions,
    }
    if (explicitComparison && !facts.some((fact) => fact.month === baselineMonth)) return {
      text: `No tengo un recibo de ${monthName(baselineMonth!)} para la comparación.`,
      suggestions: monthSuggestions,
    }
    if (month && target.month !== visibleMonth) await call('set_month', { month: target.month })
    if (baselineMonth === target.month) {
      await call('get_bill', { month: target.month })
      return { text: `El recibo de ${monthName(target.month)} fue de ${fmtSoles(target.billPEN)}. Es el mes de referencia de esta comparación.`, suggestions: monthSuggestions }
    }
    const bridge = baselineMonth && baselineMonth !== facts[0]?.month
      ? (await call('compare_months', { monthA: baselineMonth, monthB: target.month })).puenteRecibo
      : (await call('get_month_facts', { month: target.month }))[0]?.puenteRecibo
    return {
      text: bridge ? billExplanation(bridge, request.voice)
        : `El recibo de ${monthName(target.month)} fue de ${fmtSoles(target.billPEN)}. Falta el desglose para explicar el cambio.`,
      suggestions: monthSuggestions,
    }
  }

  if (comparesMonths || (showsMonth && month && !simulationRequested && !findingQuestion && !mentioned.length && !/perfil|unifilar|diagrama/.test(text))) {
    const bills = await call('get_month_facts', {})
    const targetMonth = comparesMonths ? months[1] : month ?? visibleMonth ?? bills.at(-1)?.month
    const target = bills.find((entry) => entry.month === targetMonth)
    if (!target) return {
      text: targetMonth ? `No tengo un recibo de ${monthName(targetMonth)} en los datos disponibles.` : 'Todavía no tengo recibos para esta tienda.',
      suggestions: monthSuggestions,
    }
    const baseline = comparesMonths ? bills.find((entry) => entry.month === month) : undefined
    if (comparesMonths && !baseline) return { text: `No tengo un recibo de ${monthName(month)} para la comparación.`, suggestions: monthSuggestions }
    if (visibleMonth !== target.month || showsMonth) await call('set_month', { month: target.month })

    const amount = `En ${monthName(target.month)} el recibo fue de **${soles(target.billPEN)}** sin IGV.`
    if (comparesMonths && talksAir && baseline) {
      const hour = atHour ?? 21
      const dayType = weekend ? 'weekend' : 'weekday'
      const id = mentioned.find(({ kind }) => kind === 'chiller')?.id ?? 'tg-tr2'
      const before = await call('get_profile', { equipmentId: id, dayType, month: baseline.month })
      const after = await call('get_profile', { equipmentId: id, dayType, month: target.month })
      await highlightAir(hour)
      if (before.kw && after.kw) {
        const index = Math.floor(hour)
        const difference = after.kw[index] - before.kw[index]
        const direction = difference === 0 ? 'la misma cantidad de' : difference > 0 ? 'más' : 'menos'
        return {
          text: `A las ${clock(hour)} el aire usaba ${direction} luz en ${monthName(target.month)} que en ${monthName(baseline.month)}. ${amount} Pide a mantenimiento revisar ese horario.`,
          suggestions: monthSuggestions,
        }
      }
    }
    await highlightAir()
    if (baseline) {
      const delta = baseline.energyMWh > 0 ? target.energyMWh / baseline.energyMWh - 1 : null
      const change = delta === null ? 'faltan datos para comparar el consumo'
        : Math.abs(delta) <= 0.12 ? 'el consumo casi no cambió' : `el consumo ${delta < 0 ? 'bajó' : 'subió'}`
      return { text: `Frente a ${monthName(baseline.month)}, ${change} en ${monthName(target.month)}.`, suggestions: monthSuggestions }
    }
    return { text: `${amount} Pide a Compras compararlo con el mes anterior.`, suggestions: monthSuggestions }
  }

  const namedFinding = data.findings.find((entry) => mentions(text, entry.title))
  const byRank = text.match(/\bhallazgo\s*(?:#|n[.°ºo]*\s*)?\s*(\d+)\b/)
  const active = /\b(este|ese|el) hallazgo\b/.test(text) && data.findings.some(({ id }) => id === recentFindingId)
    ? recentFindingId : undefined
  if (namedFinding || byRank || active) {
    const id = namedFinding?.id ?? data.findings.find(({ rank }) => rank === Number(byRank?.[1]))?.id ?? active
    if (!id) return { text: 'Ese número de hallazgo no aparece en el análisis. Puedo mostrarte las oportunidades en orden de prioridad.', suggestions: defaultSuggestions }
    const entry = await call('get_finding', { findingId: id })
    await showFinding(entry, entry.chart?.highlightHours?.[0])
    return {
      text: `**${entry.title}.** ${savingFor(entry.savings.annualPEN.base)} ${entry.actions[0] ?? ''}`,
      suggestions: ['¿Cómo ahorro más rápido?', '¿Dónde se va la plata?'],
    }
  }

  if (simulationRequested) {
    let scenario: SimRequest | undefined
    let targets: Equipment[] = chillers
    const hours = duration(text)
    if (/reactiv|factor de potencia|condensador|cargo extra|recargo/.test(text)) {
      scenario = { action: 'power_factor_fix', params: {} }
      targets = []
    } else if (/pico|\bkw\b|demanda/.test(text)) {
      const cut = text.match(/(\d+(?:[.,]\d+)?)\s*kw\b/)
      scenario = cut ? { action: 'peak_shave', params: { kw: Number(cut[1].replace(',', '.')) } } : undefined
      if (!scenario) return {
        text: 'Para estimar el ahorro, dime cuánto quiere reducir mantenimiento el uso de luz cuando coinciden varios equipos.',
        suggestions: ['¿Qué pasa cuando se enciende todo junto?', '¿Cómo bajo el recibo?'],
      }
    } else if (/luces|ilumina|alumbrado/.test(text)) {
      scenario = { action: 'lights_off_hours', params: { hours: /despues del cierre|solo de noche|madrugada|al cerrar/.test(text) ? 0 : hours } }
      targets = lighting ? [lighting] : []
    } else if (/nocturn|noche|madrugada|tienda cerrada|carga base/.test(text) && /baj|recort|reduc|%|por ciento/.test(text)) {
      const cut = text.match(/(\d+(?:[.,]\d+)?)\s*(?:%|por ciento)/)
      if (!cut) return {
        text: 'Puedo estimar cuánto ahorrarías al reducir el consumo con la tienda cerrada. Indícame el porcentaje de recorte que quieres probar.',
        suggestions: ['¿Qué pasa de noche?', '¿Qué luces quedan prendidas?'],
      }
      scenario = { action: 'night_baseload_cut', params: { percent: Number(cut[1].replace(',', '.')) } }
      targets = data.catalog.equipment.filter(({ id }) => MAIN_FEEDS.includes(id))
    } else if (/chillers?|chilers?|enfriador|aire acondicionado|\b(arranco|prendo)\b/.test(text) || equipment?.kind === 'chiller') {
      scenario = { action: /apag|parar|deten/.test(text) ? 'chiller_early_stop' : 'chiller_late_start', params: { hours } }
    }
    if (scenario) {
      let result
      try {
        result = await call('simulate_saving', scenario)
      } catch (error) {
        signal.throwIfAborted()
        if (hours > 24 || ('percent' in scenario.params && scenario.params.percent > 100)) {
          return { text: 'Prueba un horario de hasta 24 horas o un recorte de hasta 100 %.', suggestions: defaultSuggestions }
        }
        throw error
      }
      const summary = await call('get_summary', {})
      const [open, close] = summary.energy.storeOpenHours
      const hour = scenario.action === 'chiller_late_start' ? Math.max(0, open - hours)
        : scenario.action === 'chiller_early_stop' || scenario.action === 'lights_off_hours' ? Math.max(0, close - hours)
          : scenario.action === 'night_baseload_cut' ? 0 : undefined
      await show(targets.map(({ id }) => id), 'Equipos del escenario', hour)
      const next = scenario.action.startsWith('chiller') ? 'Pide a mantenimiento que pruebe el nuevo horario.'
        : scenario.action === 'lights_off_hours' || scenario.action === 'night_baseload_cut' ? 'Pide a seguridad una ronda al cerrar para ver qué se puede apagar.'
          : scenario.action === 'peak_shave' ? 'Pide a mantenimiento validar el cambio con el próximo recibo.'
            : 'Pide a mantenimiento revisar el equipo que reduce el recargo.'
      return {
        text: `${savingFor(result.annualPEN) || 'Con ese cambio no se estima ahorro.'} ${next}`,
        suggestions: ['¿Qué debería hacer primero?', '¿Dónde se va la plata?', '¿Qué pasa de noche?'],
      }
    }
  }

  if (/reactiv|factor de potencia|condensador|cargo extra|recargo/.test(text)) {
    const result = await call('simulate_saving', { action: 'power_factor_fix', params: {} })
    const opportunities = await call('list_findings', {})
    const related = opportunities.find(({ id, title }) => /reactiv|factor de potencia/.test(normalize(id + ' ' + title)))
    if (related) await showFinding(await call('get_finding', { findingId: related.id }))
    return {
      text: `La tienda paga un recargo ligado a motores. ${savingFor(result.annualPEN) || 'Sin cargo en estos recibos.'} Pide a mantenimiento revisar el equipo corrector.`,
      suggestions: ['¿Qué dice el último recibo?', '¿Cómo ahorro más rápido?'],
    }
  }

  if (billQuestion) {
    const month = months[0] ?? (/ultimo|reciente/.test(text) ? undefined : visibleMonth)
    if (month && !data.bills.some((bill) => bill.month === month)) return {
      text: `No tengo un recibo de ${monthName(month)}. Puedo mostrarte el último disponible o el gasto promedio.`,
      suggestions: ['¿Qué dice el último recibo?', '¿Dónde se va la plata?'],
    }
    if (!data.bills.length) return { text: 'Todavía no tengo recibos disponibles para esta tienda.', suggestions: defaultSuggestions }
    const bills = (await call('get_bill', month ? { month } : {})).sort((a, b) => b.month.localeCompare(a.month))
    const bill = bills[0]
    if (month && month !== visibleMonth) await call('set_month', { month })
    return {
      text: `El recibo de **${monthName(bill.month)}** suma **${soles(bill.totalAllInExIgvPEN ?? bill.totalPEN + bill.totalUSD * data.summary.money.fxPENperUSD)}** sin IGV. Pide a compras compararlo con el mes anterior.`,
      suggestions: ['¿Cuánto cubren las mediciones?', '¿Por qué hay un cargo extra?'],
    }
  }

  if (profileMonth && /plata|cuanto (?:se )?(?:gasta|gastamos|cuesta|costo|paga|pagamos)/.test(text)
    && !equipment && !/todo el periodo|promedio/.test(text)) {
    const [fact] = await call('get_month_facts', { month: profileMonth })
    if (fact) return {
      text: `En ${monthName(fact.month)} la tienda pagó **${soles(fact.billPEN)}** sin IGV. Pide a compras compararlo con el mes anterior.`,
      suggestions: monthSuggestions,
    }
  }

  if (/cobert|medicion|medidores?|cuanto.*(?:miden|cubre|vemos)|brecha|calidad.*datos|datos.*confiabl/.test(text)) {
    const summary = await call('get_summary', {})
    return {
      text: `Las mediciones explican **${number(summary.energy.coverageVsBillPct, 1)} %** de la luz del recibo. Pide a mantenimiento medir por separado las zonas que aún faltan.`,
      suggestions: ['¿Me muestras el diagrama eléctrico?', '¿Dónde se va la plata?'],
    }
  }

  if (/horas? (?:de )?punta|\bhp\b|\bhfp\b/.test(text) && !/margen|cerca|contrat/.test(text)) {
    await call('get_summary', {})
    const options = await call('list_findings', {})
    const demandFinding = options.find(({ category }) => category === 'demanda')
    await show(demandFinding?.equipmentIds ?? [], 'Equipos encendidos juntos por la tarde', 18)
    return {
      text: 'De 18:00 a 23:00 pagas por el momento de mayor uso de luz. Pide a mantenimiento encender equipos por turnos.',
      suggestions: ['¿Cuánto margen queda en el contrato?', '¿Dónde se va la plata?'],
    }
  }

  if (/demanda|pico|contratad|contrato|enciende todo junto/.test(text) && !mentioned.length) {
    const { demand } = await call('get_summary', {})
    const max = Math.max(demand.maxHpKw, demand.maxHfpKw)
    const situation = max <= demand.contractedKw ? 'Dentro del límite contratado.' : 'Superó el límite contratado.'
    const opportunities = await call('list_findings', {})
    const item = opportunities.find(({ category }) => category === 'demanda')
    if (item) await show(item.equipmentIds, item.title, 18)
    return {
      text: `${situation} ${savingFor(item?.savings.annualPEN.base ?? 0)} Pide a mantenimiento encender los equipos por turnos.`,
      suggestions: ['¿Qué pasa cuando se enciende todo junto?', '¿Cómo ahorro más rápido?'],
    }
  }

  if (/unifilar|diagrama electrico|transformador|instalacion|conect|tableros|maqueta/.test(text) && !/ahorro|consume|perfil/.test(text)) {
    const installation = await call('get_installation', {})
    const transformers = installation.equipment.filter(({ kind }) => kind === 'transformer')
    const subject = mentioned[0] && installation.equipment.find(({ id }) => id === mentioned[0].id)
    const circuit = subject ? [subject] : transformers
    await emit({ type: 'ui', action: { type: 'set_view', view: 'unifilar' } })
    await show(circuit.map(({ id }) => id), 'Distribución eléctrica')
    return {
      text: 'El diagrama muestra cómo llega la luz y cómo se reparte a los equipos.',
      suggestions: ['¿Qué consume más?', '¿Cuánto cubren las mediciones?'],
    }
  }

  if (/nocturn|noche|cerrad[ao]|madrugada|queda[n]? prendid/.test(text)) {
    if (talksAir) {
      const unit = mentioned.find(({ kind }) => kind === 'chiller')
      const hour = atHour ?? (/madrugada/.test(text) ? 2 : 21)
      const detail = await call('get_profile', { equipmentId: unit?.id ?? 'tg-tr2', dayType: weekend ? 'weekend' : 'weekday', month: profileMonth })
      if (unit) await call('focus_equipment', { equipmentId: unit.id })
      await highlightAir(hour)
      const period = profileMonth ? ` de ${monthName(profileMonth)}` : ''
      return {
        text: detail.kw
          ? `En un día típico${period}, el aire acondicionado ${detail.kw[Math.floor(hour)] > 0 ? 'sigue prendido' : 'está apagado'} a las ${clock(hour)}. Pide a mantenimiento revisar el horario.`
          : `No tengo mediciones del aire para un día típico${period}.`,
        suggestions: ['Compara el aire en abril con setiembre', '¿Cómo ahorro más rápido?'],
      }
    }
    const { energy: info, money } = await call('get_summary', {})
    const options = await call('list_findings', {})
    const floorFinding = options.find(({ category, title }) =>
      category === 'iluminacion' && /noche|nocturn|cerr/.test(normalize(title)))
    const ids = mentioned.length ? mentioned.map(({ id }) => id) : floorFinding?.equipmentIds ?? (lighting ? [lighting.id] : [])
    const hour = atHour ?? 2
    await show(ids, 'Consumo con la tienda cerrada', hour)
    if (ids.length) await call('get_profile', { equipmentId: ids[0], dayType: weekend ? 'weekend' : 'weekday', month: profileMonth })
    const variableCost = info.totalMeasuredKwh * info.closedHoursPct / 100 * money.marginalPricePerKwhPEN
    return {
      text: `Con la tienda cerrada se usa **${number(info.closedHoursPct, 1)} %** de la luz (${amountFor(variableCost, 'en el periodo')}). Pide a seguridad ronda de cierre.`,
      suggestions: ['¿Qué consume más?', 'Simula reducir 20 % el consumo de noche'],
    }
  }

  if (/luces|iluminacion/.test(text) && !mentioned.length) {
    if (data.findings.some(({ id }) => id === 'night-lights')) {
      const entry = await call('get_finding', { findingId: 'night-lights' })
      await showFinding(entry, entry.chart?.highlightHours?.[0])
      return { text: `${entry.title}. ${savingFor(entry.savings.annualPEN.base)} ${entry.actions[0]}`, suggestions: defaultSuggestions }
    }
  }

  if (findingQuestion || /(?:ahorr|recomend|prioriz|que hago|por donde empiezo|gastar menos|que (?:deberia|debo|puedo|conviene) hacer|hacer primero|por donde (?:empezar|empiezo)|primero)/.test(text) && !mentioned.length) {
    const options = await call('list_findings', { limit: 3 })
    const choice = options[0]
    if (!choice) return { text: 'Todavía no hay oportunidades priorizadas para esta tienda. Puedo ayudarte a revisar su consumo medido.', suggestions: defaultSuggestions }
    const entry = await call('get_finding', { findingId: choice.id })
    await showFinding(entry, entry.chart?.highlightHours?.[0])
    return {
      text: `**${entry.title}.** ${savingFor(entry.savings.annualPEN.base)} ${entry.actions[0] ?? entry.explanation}`,
      suggestions: ['¿Y si prendo el aire más tarde?', '¿Dónde se va la plata?', '¿Qué pasa de noche?'],
    }
  }

  if (/compar|cual.*(?:de los|chiller)|diferencia|versus|\bvs\b/.test(text) && (mentioned.length >= 2 || /chillers?|enfriadores/.test(text))) {
    const ids = (mentioned.length >= 2 ? mentioned : chillers).map(({ id }) => id).slice(0, 8)
    if (ids.length >= 2) {
      const stats = await call('compare_equipment', { equipmentIds: ids })
      await show(ids, 'Comparación de equipos', atHour)
      const highest = [...stats].filter((entry) => entry.estimatedVariableCostPEN !== null)
        .sort((a, b) => (b.estimatedVariableCostPEN ?? 0) - (a.estimatedVariableCostPEN ?? 0))[0]
      return {
        text: highest
          ? `${equipmentName(highest)} tiene el mayor gasto estimado: ${amountFor(highest.estimatedVariableCostPEN ?? 0, 'en el periodo')}. Pide a mantenimiento alternarlos.`
          : 'Faltan lecturas para comparar. Pide a mantenimiento revisar los medidores.',
        suggestions: ['¿Y si prendo el aire más tarde?', '¿Cuánto cubren las mediciones?'],
      }
    }
  }

  const dates = text.match(/\b\d{4}-\d{2}-\d{2}\b/g)
  const consumptionMonth = month ?? (/\b(consumo|consumio|consume|uso|usa|gasto|gasta)\b/.test(text) && !/todo el periodo/.test(text) ? visibleMonth : undefined)
  if (equipment && (dates?.length || (consumptionMonth && atHour === undefined && !weekdays && !weekend)) && !/perfil|tipico|horario/.test(text)) {
    const period = consumptionMonth ? monthRangeDates(consumptionMonth) : undefined
    const [startDate, endDate] = dates?.length ? [dates[0], dates[1] ?? dates[0]]
      : [period!.startDate, period!.endDate]
    const date = z.iso.date()
    if (!date.safeParse(startDate).success || !date.safeParse(endDate).success || startDate > endDate) {
      return { text: 'Indícame fechas válidas en formato AAAA-MM-DD, con la fecha de inicio primero.', suggestions: defaultSuggestions }
    }
    const result = await call('query_period', { equipmentId: equipment.id, startDate, endDate,
      ...(atHour === undefined ? {} : { fromHour: atHour, toHour: Math.min(24, atHour + 1) }),
    })
    await show([equipment.id], undefined, atHour)
    const summary = await call('get_summary', {})
    return {
      text: result.kwh === null
        ? `No encontré lecturas de ${equipmentName(equipment)} entre ${startDate} y ${endDate}. Prueba otra fecha.`
        : `Entre ${startDate} y ${endDate}, ${equipmentName(equipment)} registró un gasto estimado de ${amountFor(result.kwh * summary.money.marginalPricePerKwhPEN, 'en luz')}. ${result.availableHours < result.requestedHours ? 'Faltan lecturas para cubrir todo el tramo.' : 'Revisa su horario en la maqueta.'}`,
      suggestions: ['¿Cuándo usa más luz?', '¿Cuánto cubren las mediciones?'],
    }
  }

  if (equipment && (mentioned.length || atHour !== undefined || /\b(esto|este equipo|consumo|perfil|enciende|arranca|apag|fin de semana)\b/.test(text))) {
    if (weekend || weekdays || atHour !== undefined || /perfil|horario|enciende|arranca|apag/.test(text)) {
      const detail = await call('get_profile', { equipmentId: equipment.id, dayType: weekend ? 'weekend' : 'weekday', month: profileMonth })
      if (!detail.kw) return { text: `No hay lecturas por hora de ${equipmentName(equipment)}.`,
        suggestions: ['¿Me muestras el diagrama eléctrico?', '¿Qué consume más?'] }
      const peak = Math.max(...detail.kw)
      const peakHour = detail.kw.indexOf(peak)
      const hour = atHour ?? peakHour
      await show([equipment.id], 'Perfil horario', hour)
      return {
        text: `${equipmentName(equipment)} usa más luz a las ${clock(peakHour)}. ${atHour === undefined || request.voice ? '' : `A las ${clock(hour)} ${detail.kw[Math.floor(hour)] > 0 ? 'sigue prendido' : 'está apagado'}. `}Pide a mantenimiento revisar su horario.`,
        suggestions: ['¿Qué pasa de noche?', '¿Y si prendo el aire más tarde?'],
      }
    }
    const detail = await call('get_equipment', { equipmentId: equipment.id })
    await show([equipment.id])
    return {
      text: detail.estimatedVariableCostPEN === null
        ? `Faltan lecturas para ${equipmentName(detail).toLowerCase()}. Revisa sus conexiones en el diagrama.`
        : `${equipmentName(detail)} gastó ${amountFor(detail.estimatedVariableCostPEN, 'en el periodo')}. Pide a mantenimiento ajustar su horario al público.`,
      suggestions: ['¿Qué pasa de noche?', '¿Qué consume más?'],
    }
  }

  if (atHour !== undefined) {
    await show([], undefined, atHour)
    return { text: `Reloj en las **${clock(atHour)}**. Pregunta por un equipo para ver su uso a esa hora.`, suggestions: defaultSuggestions }
  }

  if (/consum|gasto|plata|cuesta|paga|resumen/.test(text)) {
    const summary = await call('get_summary', {})
    const ranking = summary.topEquipment.slice(0, 3)
    const biggest = ranking[0]
    const equipment = biggest && data.catalog.equipment.find(({ id }) => id === biggest.id)
    const name = equipment && equipmentName(equipment)
    await show(ranking.map(({ id }) => id), 'Equipos con mayor consumo')
    if (/consum.*mas|mayor consumo|mas gast|ranking/.test(text) && name && biggest) {
      return {
        text: `**${name}** es lo que más gasta: ${amountFor(biggest.costPEN, 'en el periodo')}. Pide a mantenimiento revisar su horario.`,
        suggestions: [`¿Cuándo usa más luz?`, '¿Cómo ahorro más rápido?'],
      }
    }
    return {
      text: `El aire acondicionado es lo que más gasta. Pagas ${amountFor(summary.money.avgMonthlyBillPEN, 'al mes')} sin IGV. Pide a mantenimiento revisar sus horarios.`,
      suggestions: ['¿Y si prendo el aire más tarde?', '¿Qué debería hacer primero?', '¿Qué pasa de noche?'],
    }
  }

  return {
    text: 'Soy Vatio. Te muestro tu recibo, dónde se pierde luz y cómo ahorrar. Elige una pregunta para empezar.',
    suggestions: defaultSuggestions,
  }
}

export async function streamOffline(
  data: Dataset, request: ChatRequest, emit: Emit, signal: AbortSignal, pace = 12,
) {
  const reply = await planOffline(data, request, emit, signal)
  for (const delta of reply.text.match(/\s+|\S+\s*/g) ?? []) {
    signal.throwIfAborted()
    await emit({ type: 'text', delta })
    if (pace > 0) await setTimeout(pace, undefined, { signal })
  }
  signal.throwIfAborted()
  await emit({ type: 'suggestions', items: reply.suggestions })
}
