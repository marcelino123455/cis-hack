/** Intérprete sin IA: convierte un pedido en español en un BiChartSpec con reglas simples.
 *  Con `base`, MODIFICA ese gráfico: solo cambia lo que el pedido menciona («ahora en soles», «solo el piso 2»).
 *  Se usa cuando no hay modelo configurado, se alcanzó el tope de gasto o la IA falla. */
import type { BiChartSpec, BiGroupBy, BiMetric } from '../../../shared/bi.js'
import { monthRangeDates } from '../../../shared/months.js'
import type { Dataset } from '../dataset.js'
import { dataRange } from './charts.js'
import { MEASURED_COST_TITLE } from '../../../shared/chartCopy.js'

const MONTHS: Record<string, string> = {
  enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06', julio: '07',
  agosto: '08', setiembre: '09', septiembre: '09', octubre: '10', noviembre: '11', diciembre: '12',
}
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

const METRIC_WORD = { kw: 'Potencia', kwh: 'Consumo' }
const GROUP_WORD: Record<BiGroupBy, string> = { hour: 'por hora', day: 'por día', month: 'por mes', hourOfDay: 'en un día típico', equipment: 'por equipo' }

/** Título legible a partir del spec. */
export function titleFor(spec: Omit<BiChartSpec, 'title'>): string {
  if (spec.metric === 'pen') return MEASURED_COST_TITLE
  const parts = [`${METRIC_WORD[spec.metric]} ${GROUP_WORD[spec.groupBy]}`]
  if (spec.fromHour === 18 && spec.toHour === 23) parts.push('en las horas de mayor tarifa')
  else if (spec.fromHour === 0 && spec.toHour === 7) parts.push('de madrugada')
  else if (spec.fromHour === 10 && spec.toHour === 22) parts.push('con la tienda abierta')
  if (spec.days === 'weekend') parts.push('(fines de semana)')
  if (spec.days === 'weekday') parts.push('(días laborables)')
  return parts.join(' ')
}

export function planWithRules(data: Dataset, prompt: string, base?: BiChartSpec, activeMonth?: string | null): BiChartSpec {
  const q = norm(prompt)
  const has = (...w: string[]) => w.some((x) => q.includes(x))

  // Equipos (solo si el pedido menciona alguno)
  const ids: string[] = []
  const add = (...x: string[]) => { for (const id of x) if (!ids.includes(id)) ids.push(id) }
  const pisos = [...q.matchAll(/piso\s*(\d)/g)].map((m) => `light-${m[1]}`)
  if (has('chiller 1', 'chiller1')) add('chiller-1')
  if (has('chiller 2', 'chiller2')) add('chiller-2')
  if (has('chiller', 'enfriador') && !ids.some((i) => i.startsWith('chiller'))) add('chiller-1', 'chiller-2')
  if (pisos.length) add(...pisos)
  else if (has('luz', 'luces', 'ilumin', 'alumbrado', 'pisos')) add('light-1', 'light-2', 'light-3', 'light-4')
  if (has('bomba')) add('pump-primary', 'pump-secondary')
  if (has('uma', 'manejadora')) add('ahu-1', 'ahu-2')
  if (has('ventila')) add('ventilation')
  if (has('emergencia')) add('tge')
  if (!ids.length && has('aire', 'hvac', 'clima', 'acondicionado')) add('tg-tr2')
  if (!ids.length && has('tienda', 'edificio', 'todo', 'total', 'general')) add('tg-tr2', 'tg-tr1', 'tge')
  let equipmentIds = ids.filter((id) => data.hourly.kw[id]).slice(0, 6)
  if (base && equipmentIds.length && has('agrega', 'anade', 'suma', 'tambien', ' y ')) {
    equipmentIds = [...new Set([...base.equipmentIds, ...equipmentIds])].slice(0, 6)
  }

  // Métrica
  const metric: BiMetric | undefined = /\bsol(?:es)?\b/.test(q) || has('s/', 'costo', 'cuesta', 'plata', 'dinero', 'gasto', 'pago') ? 'pen'
    : has('potencia', ' kw', 'demanda', 'pico') && !has('kwh') ? 'kw'
    : has('energia', 'consumo', 'kwh') ? 'kwh' : undefined

  // Fechas
  const { start } = dataRange(data)
  const year = start.slice(0, 4)
  const months = Object.keys(MONTHS).filter((m) => q.includes(m)).map((m) => `${year}-${MONTHS[m]}`).sort()
  const allPeriod = has('todo el periodo', 'seis meses', '6 meses', 'todos los meses')

  // Horario y días
  const night = has('noche', 'madrugada', 'cerrad', 'nocturn')
  const hours: [number, number] | null = has('hora punta', 'horas punta') ? [18, 23] : night ? [0, 7]
    : has('abierta', 'horario de tienda', 'horario comercial') ? [10, 22] : has('todo el dia', '24 horas') ? [0, 24] : null
  const days = has('fin de semana', 'fines de semana', 'sabado', 'domingo') ? 'weekend' as const
    : has('laborable', 'entre semana', 'dias de semana') ? 'weekday' as const
    : has('todos los dias') ? 'all' as const : undefined

  // Agrupación
  const groupBy: BiGroupBy | undefined = has('ranking', 'cual consume mas', 'que consume mas', 'que equipo', 'quien consume', 'mas gasta', 'top') ? 'equipment'
    : has('perfil', 'dia tipico', 'hora del dia', 'por hora', 'horario', 'a que hora') ? 'hourOfDay'
    : has('por dia', 'diario', 'cada dia', 'dia a dia') ? 'day'
    : has('por mes', 'mensual', 'cada mes') ? 'month' : undefined

  const prev = base ?? { title: '', equipmentIds: ['tg-tr2', 'tg-tr1', 'tge'], metric: 'kwh' as BiMetric, groupBy: 'month' as BiGroupBy }
  const grouping = groupBy ?? (base ? base.groupBy : months.length === 1 || night ? 'day' : 'month')
  const period = months.length ? { startDate: monthRangeDates(months[0]).startDate, endDate: monthRangeDates(months.at(-1)!).endDate }
    : allPeriod || (groupBy === 'month' && base?.groupBy !== 'month') ? {}
    : activeMonth && grouping !== 'month' && (!base || base.groupBy === 'month') ? monthRangeDates(activeMonth)
    : { startDate: prev.startDate, endDate: prev.endDate }
  const spec: Omit<BiChartSpec, 'title'> = {
    equipmentIds: equipmentIds.length ? equipmentIds : prev.equipmentIds,
    metric: metric ?? prev.metric,
    groupBy: grouping,
    ...period,
    fromHour: hours ? (hours[0] === 0 && hours[1] === 24 ? undefined : hours[0]) : prev.fromHour,
    toHour: hours ? (hours[0] === 0 && hours[1] === 24 ? undefined : hours[1]) : prev.toHour,
    days: days ?? prev.days,
  }
  return { title: titleFor(spec), ...spec }
}
