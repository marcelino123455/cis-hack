import { fmtSoles } from './billBridge.js'
import type { Finding } from './types.js'

type FindingCopy = Pick<Finding, 'title' | 'headline' | 'explanation' | 'actions'>

const FINDING_COPY: Partial<Record<string, FindingCopy>> = {
  'peak-demand': {
    title: 'Muchos equipos encendidos juntos',
    headline: 'Repartir el uso baja el recibo.',
    explanation: 'Te cobran extra por el momento de mayor uso de luz en la tarde.',
    actions: [
      'Pide a mantenimiento bajar el aire y las luces decorativas de 18:30 a 19:30.',
      'Pide a mantenimiento encender los equipos de aire por turnos.',
      'Pide a gerencia revisar el siguiente recibo tras el ajuste.',
    ],
  },
  'reactive-charge': {
    title: 'Recargo extra en el recibo',
    headline: 'Un recargo ligado a los motores sube la factura.',
    explanation: 'El equipo que evita el recargo eléctrico de los motores solo corrige parte del problema.',
    actions: [
      'Pide a mantenimiento revisar el equipo que reduce este recargo.',
      'Pide a compras cotizar una ampliación si hace falta.',
      'Encarga a gerencia revisar los dos recibos siguientes.',
    ],
  },
  'hvac-early-start': {
    title: 'El aire prende muy temprano',
    headline: 'Encender el aire más tarde ahorra; pruébalo dos semanas.',
    explanation: 'El aire enfría la tienda vacía mucho antes de que lleguen los primeros clientes.',
    actions: [
      'Pide a mantenimiento encender el aire entre las 9:15 y las 9:30.',
      'Pide a mantenimiento prender el segundo equipo 15 minutos después.',
      'Encarga a mantenimiento medir la temperatura al abrir por dos semanas y volver al horario anterior si hace calor.',
    ],
  },
  'night-lights': {
    title: 'Luces prendidas al cerrar',
    headline: 'El segundo piso sigue gastando con la tienda vacía.',
    explanation: 'Algunas noches la sala vacía consume casi tanta luz como en horario de atención.',
    actions: [
      'Pide a seguridad una ronda de apagado al cierre, empezando por el segundo piso.',
      'Pide a seguridad y mantenimiento acordar qué luces quedan encendidas (emergencia y trabajo nocturno) y programar el apagado del resto.',
      'Pide a seguridad mantener luz solo donde haya personal nocturno.',
    ],
  },
  'hvac-late-stop': {
    title: 'El aire sigue al cierre',
    headline: 'Apagar el aire poco antes de cerrar evita gastar cuando ya casi no hay clientes.',
    explanation: 'Desde agosto el aire sigue prendido hasta cerrar, una hora más tarde que antes.',
    actions: [
      'Pide a mantenimiento probar apagar el aire acondicionado a las 21:00 y revisar la temperatura de la última hora.',
      'Pide a mantenimiento apagar primero un equipo si hace calor.',
      'Pide a mantenimiento revisar el horario cada mes.',
    ],
  },
  'energy-price-spike': {
    title: 'Subió el precio de la luz',
    headline: 'Pagas mucho más por la misma electricidad.',
    explanation: 'El recibo subió aunque la tienda usó casi la misma electricidad que en abril, o menos.',
    actions: [
      'Pide a compras solicitar una explicación del aumento y comparar proveedores.',
      'Pide a gerencia negociar un precio fijo o tope anual.',
    ],
  },
  'coverage-gap': {
    title: 'Falta medir parte del consumo',
    headline: 'Parte de tu recibo no tiene medidor.',
    explanation: 'El recibo cobra más electricidad de la que registran los medidores actuales de la tienda.',
    actions: [
      'Pide a mantenimiento medir por separado cada zona y los equipos de emergencia.',
      'Pide a mantenimiento registrar la temperatura para ajustar el aire.',
    ],
  },
}

export const findingTitle = (id: string) => FINDING_COPY[id]?.title

/**
 * La recomendación en 5 palabras (imperativo, sin jerga) para las etiquetas pegadas al edificio 3D:
 * junto al problema (`title`) la persona ve qué hacer sin abrir nada. El detalle completo sigue en `actions`.
 */
const FINDING_QUICK: Partial<Record<string, string>> = {
  'peak-demand': 'Enciende los equipos por turnos',
  'reactive-charge': 'Revisa el equipo que lo corrige',
  'hvac-early-start': 'Préndelo media hora más tarde',
  'night-lights': 'Apágalas con una ronda de cierre',
  'hvac-late-stop': 'Apágalo a las 21:00',
  'energy-price-spike': 'Negocia el precio con tu proveedor',
  'coverage-gap': 'Mide por separado cada zona',
}
export const findingQuickAction = (id: string): string | undefined => FINDING_QUICK[id]

/** Aplica el mismo texto en el mapa, las recomendaciones y el agente. */
export function findingCopy(finding: Finding): FindingCopy {
  return FINDING_COPY[finding.id] ?? finding
}

/** Conserva las cifras, la evidencia y los demás datos del hallazgo. */
export function plainFinding(finding: Finding): Finding {
  return { ...finding, ...findingCopy(finding) }
}

/**
 * «Cómo comprobaremos el ahorro»: una prueba que la persona responsable puede hacer sin ser técnica, con qué mirar y cuándo.
 * Sin esto, recomendar equivale a dar por hecho el ahorro. Un solo texto por recomendación (por `id`), igual que `FINDING_COPY`.
 */
const FINDING_CHECK: Partial<Record<string, string>> = {
  'peak-demand': 'Compara el pico de potencia del próximo recibo con el de este mes y revisa que baje el cargo por potencia (no el precio de la energía).',
  'reactive-charge': 'Revisa que el recargo baje en los dos recibos siguientes.',
  'hvac-early-start': 'Compara el consumo de la mañana, antes de abrir, con el de hoy dentro de dos semanas.',
  'night-lights': 'Mira el consumo nocturno del segundo piso en el medidor (no en el recibo) la semana siguiente: debería bajar.',
  'hvac-late-stop': 'Compara el consumo después de las 21:00 con el de hoy dentro de una semana.',
  'energy-price-spike': 'Pide la respuesta del proveedor por escrito y compara el precio del próximo recibo.',
  'coverage-gap': 'Confirma que los nuevos medidores cubran la parte del recibo que hoy no se mide.',
}
export const findingCheck = (id: string): string | undefined => FINDING_CHECK[id]

/** A quién se le encarga: sale de la primera acción («Pide a mantenimiento…», «Encarga a gerencia…»). */
export function findingOwner(finding: Finding): string {
  const m = /\b(?:Pide|Encarga|Pedir|Encargar) a ([a-záéíóúñ]+)/i.exec(findingCopy(finding).actions[0] ?? '')
  const who = m?.[1] ?? 'gerencia'
  return who.charAt(0).toUpperCase() + who.slice(1)
}

/**
 * Mensaje listo para pegar en WhatsApp o correo («Copiar orden para Operaciones»): texto plano, sin jerga y sin inventar cifras.
 * Usa el ahorro «base» solo cuando es ahorro directo; en las recomendaciones de negociar tarifa dice «hasta» y lo marca como potencial.
 */
export function findingOrderText(finding: Finding, site?: string): string {
  const copy = findingCopy(finding)
  const { base, high } = finding.savings.annualPEN
  const money = fmtSoles
  const lines = [
    `${copy.title}${site ? ` · ${site}` : ''}`,
    `Qué hacer: ${copy.actions[0] ?? copy.headline}`,
    `Responsable: ${findingOwner(finding)}`,
    base > 0 ? `Ahorro estimado: ${money(base)} al año (sin IGV)` : high > 0 ? `Potencial si se negocia: hasta ${money(high)} al año (sin IGV)` : '',
    findingCheck(finding.id) ? `Cómo comprobarlo: ${findingCheck(finding.id)}` : '',
    '— Enviado desde Vatio',
  ]
  return lines.filter(Boolean).join('\n')
}
