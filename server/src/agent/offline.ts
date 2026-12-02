import { setTimeout } from 'node:timers/promises'
import { z } from 'zod'
import type { ChatRequest, Equipment, Finding, Range3, SimRequest } from '../../../shared/types.js'
import type { Dataset } from '../dataset.js'
import { MAIN_FEEDS, clock, energy, number, power, soles } from '../series.js'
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

function parseMonth(data: Dataset, text: string) {
  const iso = text.match(/\b\d{4}-(?:0[1-9]|1[0-2])\b/)
  if (iso) return iso[0]
  const index = MONTHS.findIndex((month) => mentions(text.replace(/septiembre/g, 'setiembre'), month))
  if (index < 0) return undefined
  const suffix = `-${String(index + 1).padStart(2, '0')}`
  const year = text.match(/\b20\d{2}\b/)?.[0]
  const matches = data.bills.filter(({ month }) => month.endsWith(suffix))
  return year ? year + suffix : matches.at(-1)?.month ?? data.summary.site.periodEnd.slice(0, 4) + suffix
}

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

const range = (amount: Range3) => `${soles(amount.low)} a ${soles(amount.high)}`
export const defaultSuggestions = ['¿Dónde se va la plata?', '¿Cómo ahorro más rápido?', '¿Qué pasa de noche?']
type Reply = { text: string; suggestions: string[] }

export async function planOffline(
  data: Dataset, request: ChatRequest, emit: Emit, signal: AbortSignal,
): Promise<Reply> {
  const { call } = createToolRunner(data, emit, signal)
  const latest = request.messages.findLast((message) => message.role === 'user')?.content ?? ''
  const text = normalize(latest)
  const priorUser = request.messages.filter(({ role }) => role === 'user').at(-2)
  const mentioned = equipmentMentions(data, text)
  const recent = priorUser ? equipmentMentions(data, normalize(priorUser.content))[0] : undefined
  const selected = data.catalog.equipment.find(({ id }) => id === request.context?.selectedId)
  const equipment = mentioned[0] ?? selected ?? recent
  const chillers = data.catalog.equipment.filter(({ kind }) => kind === 'chiller')
  const lighting = data.catalog.equipment.find(({ id }) => id === 'tg-tr1')
  const atHour = mentionedHour(text)
  const weekend = /fin de semana|sabado|domingo/.test(text)
  const weekdays = /laborable|entre semana|lunes a viernes/.test(text)
  const simulationRequested = /\b(simula|simular|simulacion|escenario|que pasaria|que pasa si|y si|cuanto ahorr|mas tarde|mas temprano|horas? (antes|despues))/.test(text)
  const findingQuestion = /\b(hallazgos?|oportunidades?)\b/.test(text)
  const recentFindingId = request.context?.activeFindingId ?? undefined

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
      text: `**${entry.title}.** ${entry.explanation} ${entry.savings.annualPEN.high > 0 ? `Ahorro estimado de ${range(entry.savings.annualPEN)} al año, sin IGV. ` : ''}${entry.actions[0] ?? ''} Confianza ${entry.confidence}.`,
      suggestions: ['¿Cómo ahorro más rápido?', '¿Dónde se va la plata?'],
    }
  }

  if (simulationRequested) {
    let scenario: SimRequest | undefined
    let targets: Equipment[] = chillers
    const hours = duration(text)
    if (/reactiv|factor de potencia|condensador/.test(text)) {
      scenario = { action: 'power_factor_fix', params: {} }
      targets = []
    } else if (/pico|\bkw\b|demanda/.test(text)) {
      const cut = text.match(/(\d+(?:[.,]\d+)?)\s*kw\b/)
      scenario = cut ? { action: 'peak_shave', params: { kw: Number(cut[1].replace(',', '.')) } } : undefined
      if (!scenario) return {
        text: 'Para calcular el ahorro por bajar el pico necesito saber cuántos kW quieres recortar.',
        suggestions: ['¿Qué es la hora punta?', '¿Cuánto margen queda en el contrato?'],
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
      const next = scenario.action.startsWith('chiller') ? 'Prueba el cambio por etapas y revisa la temperatura al abrir y al cerrar.'
        : scenario.action === 'lights_off_hours' || scenario.action === 'night_baseload_cut' ? 'Haz una ronda con el local cerrado para confirmar qué cargas se pueden apagar.'
          : scenario.action === 'peak_shave' ? 'Contrasta el recorte con el próximo recibo antes de presupuestarlo.'
            : 'Pide una evaluación técnica y una cotización antes de invertir.'
      return {
        text: `${result.summary} ${result.assumptions[0]} ${next}`,
        suggestions: ['¿Cómo ahorro más rápido?', '¿Qué pasa de noche?', '¿Cuánto cubren las mediciones?'],
      }
    }
  }

  if (/reactiv|factor de potencia|condensador/.test(text)) {
    const result = await call('simulate_saving', { action: 'power_factor_fix', params: {} })
    const opportunities = await call('list_findings', {})
    const related = opportunities.find(({ id, title }) => /reactiv|factor de potencia/.test(normalize(id + ' ' + title)))
    if (related) await showFinding(await call('get_finding', { findingId: related.id }))
    return {
      text: `Algunos equipos necesitan energía extra para funcionar y el proveedor cobra por el exceso. ${result.annualPEN > 0 ? `Eliminar ese recargo podría evitar unos **${soles(result.annualPEN)} al año** sin IGV, según los recibos disponibles.` : result.summary} Pide una evaluación técnica y una cotización antes de invertir.`,
      suggestions: ['¿Qué dice el último recibo?', '¿Cómo ahorro más rápido?'],
    }
  }

  if (/recibos?|factura|setiembre|septiembre|anomali/.test(text) && !/cobert|cuanto (?:de lo que )?(?:explica|cubre)|miden|medicion/.test(text)) {
    const month = parseMonth(data, text)
    const anomaly = /anomali|raro|subio|disparo/.test(text)
    if (month && !data.bills.some((bill) => bill.month === month)) return {
      text: `No tengo un recibo para ${month}. Puedo mostrarte el último disponible o el gasto promedio.`,
      suggestions: ['¿Qué dice el último recibo?', '¿Dónde se va la plata?'],
    }
    if (!data.bills.length) return { text: 'Todavía no tengo recibos disponibles para esta tienda.', suggestions: defaultSuggestions }
    const bills = (await call('get_bill', month ? { month } : {})).sort((a, b) => b.month.localeCompare(a.month))
    const bill = anomaly ? bills.find(({ notes }) => notes?.length) ?? bills[0] : bills[0]
    const observation = bill.notes?.[0]
    return {
      text: `El recibo de **${MONTHS[Number(bill.month.slice(5, 7)) - 1]}** suma **${soles(bill.totalAllInPEN)}**, con IGV y el importe en dólares convertido a soles. La energía facturada fue de ${energy(bill.energyBrgMWh * 1000)}. ${observation ? `${observation.replace(/[.!?]$/, '')}. Solicita al proveedor el detalle de los cargos antes de atribuir la diferencia al consumo.` : `El recargo por energía reactiva fue de ${soles(bill.reactiveExcessPEN)}.`}`,
      suggestions: ['¿Cuánto cubren las mediciones?', '¿Por qué me cobran por energía reactiva?'],
    }
  }

  if (/cobert|medicion|medidores?|cuanto.*(?:miden|cubre|vemos)|brecha|calidad.*datos|datos.*confiabl/.test(text)) {
    const summary = await call('get_summary', {})
    return {
      text: `Los tableros medidos explican **${number(summary.energy.coverageVsBillPct, 1)} %** de la energía del recibo. En el periodo registraron ${energy(summary.energy.totalMeasuredKwh)}. El porcentaje indica cuánto podemos rastrear hasta estos tableros. Para explicar la brecha, cruza el unifilar con los puntos medidos y verifica los circuitos faltantes.`,
      suggestions: ['Muéstrame el unifilar', '¿Dónde se va la plata?'],
    }
  }

  if (/horas? (?:de )?punta|\bhp\b|\bhfp\b/.test(text) && !/margen|cerca|contrat/.test(text)) {
    const summary = await call('get_summary', {})
    const options = await call('list_findings', {})
    const demandFinding = options.find(({ category }) => category === 'demanda')
    await show(demandFinding?.equipmentIds ?? [], 'Equipos durante la hora punta', 18)
    return {
      text: `La **hora punta** es el tramo de **18:00 a 23:00**, cuando la tarifa distingue el consumo del resto del día. Además de pagar por la energía usada, la tienda paga por su mayor demanda, es decir, cuánta electricidad llega a pedir al mismo tiempo. El máximo en hora punta del periodo fue de ${power(summary.demand.maxHpKw)}. Revisa qué equipos coinciden encendidos en ese tramo.`,
      suggestions: ['¿Cuánto margen queda en el contrato?', '¿Dónde se va la plata?'],
    }
  }

  if (/demanda|pico|contratad|contrato/.test(text) && !mentioned.length) {
    const { demand, money } = await call('get_summary', {})
    const max = Math.max(demand.maxHpKw, demand.maxHfpKw)
    const gap = demand.contractedKw - max
    const situation = gap >= 0 ? `Quedaron **${power(gap)}** de margen` : `Se excedió el contrato por **${power(-gap)}**`
    const opportunities = await call('list_findings', {})
    const item = opportunities.find(({ category }) => category === 'demanda')
    if (item) await show(item.equipmentIds, item.title, 18)
    return {
      text: `La tienda llegó a **${power(max)}** frente a los **${power(demand.contractedKw)}** del contrato. ${situation}. Cada kW de demanda facturable cuesta cerca de ${soles(money.pricePerKwPeakPENmonth, 2)} al mes sin IGV. Antes de cambiar el contrato, revisa qué equipos coinciden en el máximo y valida cualquier recorte en los recibos.`,
      suggestions: ['¿Qué es la hora punta?', 'Simula reducir el pico de demanda en 20 kW'],
    }
  }

  if (/unifilar|transformador|instalacion|conect|tableros|maqueta/.test(text) && !/ahorro|consume|perfil/.test(text)) {
    const installation = await call('get_installation', {})
    const transformers = installation.equipment.filter(({ kind }) => kind === 'transformer')
    const subject = mentioned[0] && installation.equipment.find(({ id }) => id === mentioned[0].id)
    const circuit = subject ? [subject] : transformers
    await emit({ type: 'ui', action: { type: 'set_view', view: 'unifilar' } })
    await show(circuit.map(({ id }) => id), 'Distribución eléctrica')
    const labels = circuit.map(({ name, ratedKva }) => `${name}${ratedKva ? ` (${number(ratedKva)} kVA, su capacidad nominal)` : ''}`)
    const links = subject
      ? installation.equipment.filter(({ parentId }) => parentId === subject.id).map(({ name }) => name)
      : []
    return {
      text: subject
        ? `Te muestro **${subject.name}** en el diagrama. ${subject.description} ${links.length ? `Desde aquí se alimenta a ${links.join(', ')}.` : 'Consulta sus conexiones en el unifilar.'} La ubicación física de la maqueta es referencial.`
        : `El unifilar es el mapa de por dónde llega la electricidad y a qué equipos se reparte. ${labels.length ? `Aquí puedes seguir ${labels.join(' y ')} hasta los tableros que alimentan las cargas.` : 'Sigue las conexiones desde la entrada hasta cada tablero.'} La ubicación física de la maqueta es referencial.`,
      suggestions: ['¿Qué consume más?', '¿Cuánto cubren las mediciones?'],
    }
  }

  if (/nocturn|noche|cerrad[ao]|madrugada|queda[n]? prendid/.test(text)) {
    const { energy: info, money } = await call('get_summary', {})
    const options = await call('list_findings', {})
    const floorFinding = options.find(({ category, title }) =>
      category === 'iluminacion' && /noche|nocturn|cerrad/.test(normalize(title)))
    const ids = mentioned.length ? mentioned.map(({ id }) => id) : floorFinding?.equipmentIds ?? (lighting ? [lighting.id] : [])
    const hour = atHour ?? 2
    await show(ids, 'Consumo con la tienda cerrada', hour)
    const profile = ids.length ? await call('get_profile', { equipmentId: ids[0], dayType: weekend ? 'weekend' : 'weekday' }) : undefined
    const example = profile?.kw ? `A las ${clock(hour)}, ${profile.equipment} registra alrededor de ${power(profile.kw[Math.floor(hour)])} en un día típico.` : ''
    const variableCost = info.totalMeasuredKwh * info.closedHoursPct / 100 * money.marginalPricePerKwhPEN
    return {
      text: `Con la tienda cerrada se usa **${number(info.closedHoursPct, 1)} %** de la energía medida. Eso equivale a unos **${soles(variableCost)}** en energía durante el periodo, al precio marginal. ${example} Haz una ronda para separar lo que debe quedar prendido de lo que se puede programar para apagar.`,
      suggestions: ['¿Qué consume más?', 'Simula reducir 20 % el consumo de noche'],
    }
  }

  if (findingQuestion || /(?:ahorr|recomend|prioriz|que hago|por donde empiezo|gastar menos)/.test(text) && !mentioned.length) {
    const options = await call('list_findings', { limit: 3 })
    const choice = options[0]
    if (!choice) return { text: 'Todavía no hay oportunidades priorizadas para esta tienda. Puedo ayudarte a revisar su consumo medido.', suggestions: defaultSuggestions }
    const entry = await call('get_finding', { findingId: choice.id })
    await showFinding(entry, entry.chart?.highlightHours?.[0])
    const alternatives = options.slice(1).filter(({ savings }) => savings.annualPEN.high > 0)
    return {
      text: `Empieza por **${entry.title.toLocaleLowerCase('es-PE')}**. ${entry.savings.annualPEN.high > 0 ? `Es una oportunidad de ${range(entry.savings.annualPEN)} al año, sin IGV. ` : ''}${entry.actions[0] ?? entry.explanation} Confianza ${entry.confidence}. ${alternatives.length ? `Después revisa ${alternatives.map(({ title }) => `«${title}»`).join(' y ')}.` : ''}`,
      suggestions: ['¿Y si prendo los chillers más tarde?', '¿Qué pasa de noche?', '¿Cuánto cubren las mediciones?'],
    }
  }

  if (/compar|cual.*(?:de los|chiller)|diferencia|versus|\bvs\b/.test(text) && (mentioned.length >= 2 || /chillers?|enfriadores/.test(text))) {
    const ids = (mentioned.length >= 2 ? mentioned : chillers).map(({ id }) => id).slice(0, 8)
    if (ids.length >= 2) {
      const stats = await call('compare_equipment', { equipmentIds: ids })
      await show(ids, 'Comparación de equipos', atHour)
      const values = stats.map((entry) => entry.periodKwh === null ? `${entry.name} (sin lectura directa)`
        : `${entry.name} (${energy(entry.periodKwh)} y aprox. ${soles(entry.estimatedVariableCostPEN ?? 0)} de costo variable)`)
      return {
        text: `En el periodo medido, la comparación queda así: **${values.join(' frente a ')}**. Son costos estimados de la energía consumida al precio marginal. Revisa sus horarios en la maqueta para ver si pueden operar escalonados.`,
        suggestions: ['¿Y si prendo los chillers más tarde?', '¿Cuánto cubren las mediciones?'],
      }
    }
  }

  const dates = text.match(/\b\d{4}-\d{2}-\d{2}\b/g)
  const month = parseMonth(data, text)
  if (equipment && (dates?.length || month) && !/perfil|tipico/.test(text)) {
    const [startDate, endDate] = dates?.length ? [dates[0], dates[1] ?? dates[0]]
      : [`${month}-01`, new Date(Date.UTC(Number(month!.slice(0, 4)), Number(month!.slice(5, 7)), 0)).toISOString().slice(0, 10)]
    const date = z.iso.date()
    if (!date.safeParse(startDate).success || !date.safeParse(endDate).success || startDate > endDate) {
      return { text: 'Indícame fechas válidas en formato AAAA-MM-DD, con la fecha de inicio primero.', suggestions: defaultSuggestions }
    }
    const result = await call('query_period', { equipmentId: equipment.id, startDate, endDate,
      ...(atHour === undefined ? {} : { fromHour: atHour, toHour: Math.min(24, atHour + 1) }),
    })
    await show([equipment.id], undefined, atHour)
    const summary = await call('get_summary', {})
    const covered = number(result.availableHours / result.requestedHours * 100, 1)
    return {
      text: result.kwh === null || result.avgKw === null || result.peakKw === null
        ? `No encontré lecturas de **${equipment.name}** entre ${startDate} y ${endDate}. El conjunto disponible va de ${summary.site.periodStart} a ${summary.site.periodEnd}.`
        : `Entre ${startDate} y ${endDate}, **${equipment.name}** usó ${energy(result.kwh)}, con un promedio de ${power(result.avgKw)} y un máximo horario de ${power(result.peakKw)}. Las lecturas cubren ${covered} % del tramo consultado.`,
      suggestions: [`¿Cómo es el perfil horario de ${equipment.name}?`, '¿Cuánto cubren las mediciones?'],
    }
  }

  if (equipment && (mentioned.length || atHour !== undefined || /\b(esto|este equipo|consumo|perfil|enciende|arranca|apag|fin de semana)\b/.test(text))) {
    if (weekend || weekdays || atHour !== undefined || /perfil|horario|enciende|arranca|apag/.test(text)) {
      const detail = await call('get_profile', { equipmentId: equipment.id, dayType: weekend ? 'weekend' : 'weekday' })
      if (!detail.kw) return { text: `**${equipment.name}** no tiene perfil horario en las lecturas disponibles.`,
        suggestions: ['Muéstrame el unifilar', '¿Qué consume más?'] }
      const peak = Math.max(...detail.kw)
      const peakHour = detail.kw.indexOf(peak)
      const hour = atHour ?? peakHour
      await show([equipment.id], 'Perfil horario', hour)
      const firstUse = equipment.kind === 'chiller' && peak > 0
        ? ` El consumo empieza a apreciarse alrededor de las ${clock(detail.kw.findIndex((kw) => kw >= peak * 0.05))}.` : ''
      return {
        text: `En un día típico ${weekend ? 'de fin de semana' : 'laborable'}, **${equipment.name}** usa cerca de ${power(detail.kw[Math.floor(hour)])} a las ${clock(hour)}. Su máximo típico es de ${power(peak)} a las ${clock(peakHour)}.${firstUse} Observa el reloj para comparar esta hora con la apertura o el cierre.`,
        suggestions: ['¿Qué pasa de noche?', '¿Y si prendo los chillers más tarde?'],
      }
    }
    const detail = await call('get_equipment', { equipmentId: equipment.id })
    await show([equipment.id])
    const share = detail.pctOfMeasured === null ? '' : ` Es el ${number(detail.pctOfMeasured, 1)} % de la energía que pudimos medir.`
    return {
      text: `**${detail.name}.** ${detail.description} ${detail.periodKwh === null || detail.estimatedVariableCostPEN === null ? 'Este punto no tiene una lectura directa para estimar su gasto.' : `En el periodo usó ${energy(detail.periodKwh)}. A precio marginal, esa energía equivale a unos **${soles(detail.estimatedVariableCostPEN)}**.${share}`} ${detail.profile ? 'Revisa a qué hora sube o baja la carga en la maqueta.' : 'Puedes ver los equipos que alimenta en el unifilar.'}`,
      suggestions: [detail.profile ? `¿Cómo es el perfil horario de ${detail.name}?` : 'Muéstrame el unifilar', '¿Qué consume más?'],
    }
  }

  if (atHour !== undefined) {
    await show([], undefined, atHour)
    return { text: `Ajusté el reloj a las **${clock(atHour)}**. Pregúntame por un equipo para revisar su consumo típico a esa hora.`, suggestions: defaultSuggestions }
  }

  if (/consum|gasto|plata|cuesta|paga|resumen/.test(text)) {
    const summary = await call('get_summary', {})
    const { hvac, lighting, emergency } = summary.energy.sharePct
    const ranking = summary.topEquipment.slice(0, 3)
    const biggest = ranking[0]
    const name = biggest && data.catalog.equipment.find(({ id }) => id === biggest.id)?.name
    await show(ranking.map(({ id }) => id), 'Equipos con mayor consumo')
    if (/consum.*mas|mayor consumo|mas gast|ranking/.test(text) && name && biggest) {
      const others = ranking.slice(1).map((point) => {
        const entry = data.catalog.equipment.find(({ id }) => id === point.id)
        return entry ? `${entry.name} (${energy(point.kwh)})` : ''
      }).filter(Boolean)
      return {
        text: `**${name}** encabeza el ranking de equipos con **${energy(biggest.kwh)}** en el periodo. A precio marginal, esa energía equivale a unos ${soles(biggest.costPEN)}. ${others.length ? `Le siguen ${others.join(' y ')}. ` : ''}Revisa cuándo arrancan los equipos resaltados y si el horario coincide con el que necesita la tienda.`,
        suggestions: [`¿Cómo es el perfil horario de ${name}?`, '¿Cómo ahorro más rápido?'],
      }
    }
    return {
      text: `La luz de la tienda cuesta en promedio **${soles(summary.money.avgMonthlyBillPEN)} al mes, sin IGV**${summary.money.recentMonthlyBillPEN ? ` (desde julio ya sube a ${soles(summary.money.recentMonthlyBillPEN)} al mes)` : ''}. De lo que medimos, ${number(hvac, 1)} % va a aire acondicionado, ${number(lighting, 1)} % a iluminación y ${number(emergency, 1)} % a los servicios de respaldo. ${name && biggest ? `**${name}** encabeza el ranking de equipos con ${energy(biggest.kwh)} en el periodo. ` : ''}Empezaría por revisar los horarios de los equipos resaltados. La medición cubre ${number(summary.energy.coverageVsBillPct, 1)} % de lo facturado.`,
      suggestions: defaultSuggestions.filter((question) => !question.includes('plata')).concat('¿Cuánto cubren las mediciones?'),
    }
  }

  return {
    text: 'Soy Vatio. Puedo ayudarte a entender el recibo, ubicar qué equipos gastan más o estimar el ahorro de un cambio de horario con los datos de la tienda. Elige una de estas preguntas para empezar.',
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
