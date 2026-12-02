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
    headline: 'Encender el aire más tarde ahorra sin perder frescura.',
    explanation: 'El aire enfría la tienda vacía mucho antes de que lleguen los primeros clientes.',
    actions: [
      'Pide a mantenimiento encender el aire entre las 9:15 y las 9:30.',
      'Pide a mantenimiento prender el segundo equipo 15 minutos después.',
      'Encarga a mantenimiento medir la temperatura al abrir por dos semanas.',
    ],
  },
  'night-lights': {
    title: 'Luces prendidas al cerrar',
    headline: 'El segundo piso sigue gastando con la tienda vacía.',
    explanation: 'Algunas noches la sala vacía consume casi tanta luz como en horario de atención.',
    actions: [
      'Pide a seguridad una ronda de apagado al cierre, empezando por el segundo piso.',
      'Pide a mantenimiento programar el apagado automático dejando solo emergencia.',
      'Pide a seguridad mantener luz solo donde haya personal nocturno.',
    ],
  },
  'hvac-late-stop': {
    title: 'El aire sigue al cierre',
    headline: 'Apagar el aire antes evita gastar cuando ya salen todos.',
    explanation: 'Desde agosto el aire sigue prendido hasta cerrar, una hora más tarde que antes.',
    actions: [
      'Pide a mantenimiento apagar el aire acondicionado a las 21:00.',
      'Pide a mantenimiento apagar primero un equipo si hace calor.',
      'Pide a mantenimiento revisar el horario cada mes.',
    ],
  },
  'energy-price-spike': {
    title: 'Subió el precio de la luz',
    headline: 'Pagas mucho más por la misma electricidad.',
    explanation: 'El recibo subió aunque la tienda usó menos electricidad que en abril.',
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
