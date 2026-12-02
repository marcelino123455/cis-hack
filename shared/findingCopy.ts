import type { Finding } from './types.js'

type FindingCopy = Pick<Finding, 'title' | 'headline' | 'explanation' | 'actions'>

const FINDING_COPY: Partial<Record<string, FindingCopy>> = {
  'peak-demand': {
    title: 'Se encienden demasiados equipos juntos',
    headline: 'Repartir el uso de los equipos puede bajar el recibo.',
    explanation: 'Cada mes te cobran por el momento de mayor uso de luz de la tarde. Unos minutos bastan para subir el cobro.',
    actions: [
      'Pide a mantenimiento que reduzca el uso del aire de 18:30 a 19:30.',
      'Encarga a mantenimiento bajar las luces decorativas durante esa hora.',
      'Pide a mantenimiento que encienda los equipos de aire por turnos.',
    ],
  },
  'reactive-charge': {
    title: 'Un cargo extra en el recibo',
    headline: 'El recibo sube por un recargo ligado al uso de los motores.',
    explanation: 'Algunos motores necesitan electricidad extra para funcionar. El equipo instalado para reducir ese cargo solo resuelve parte del problema.',
    actions: [
      'Pide a mantenimiento que revise el equipo que reduce ese cargo.',
      'Pide a compras una cotización si hace falta ampliarlo.',
      'Encarga a gerencia revisar los dos recibos siguientes.',
    ],
  },
  'hvac-early-start': {
    title: 'El aire se prende muy temprano',
    headline: 'Encender el aire más cerca de la apertura puede bajar el gasto.',
    explanation: 'El aire enfría antes de que lleguen los clientes. Cuando se encendió más tarde, el uso de luz después de abrir fue parecido.',
    actions: [
      'Pide a mantenimiento que pruebe encender el aire entre las 9:15 y las 9:30.',
      'Encarga a mantenimiento encender el segundo equipo 15 minutos después del primero.',
      'Pide a mantenimiento que anote la temperatura al abrir durante dos semanas.',
    ],
  },
  'night-lights': {
    title: 'Quedan luces prendidas al cerrar',
    headline: 'Las luces del segundo piso pueden seguir gastando con la tienda vacía.',
    explanation: 'Pasa menos seguido desde julio. Cuando ocurre, la sala vacía usa casi tanta luz como cuando está abierta.',
    actions: [
      'Pide a seguridad una ronda de apagado tras el cierre, empezando por el segundo piso.',
      'Encarga a mantenimiento programar el apagado y mantener activas las luces de emergencia.',
      'Pide a seguridad que deje encendidas solo las áreas donde se trabaja de noche.',
    ],
  },
  'hvac-late-stop': {
    title: 'El aire sigue prendido al cierre',
    headline: 'Apagar el aire antes puede evitar gasto cuando ya salen los clientes.',
    explanation: 'Desde agosto, parte del aire sigue prendido hasta el cierre. Antes la tienda lo apagaba una hora más temprano.',
    actions: [
      'Pide a mantenimiento que pruebe apagar el aire a las 21:00.',
      'Encarga a mantenimiento empezar con un solo equipo si hubo quejas de calor.',
      'Pide a mantenimiento que revise el horario una vez al mes.',
    ],
  },
  'energy-price-spike': {
    title: 'Subió el precio de la luz',
    headline: 'La tienda paga más por la misma cantidad de luz.',
    explanation: 'En setiembre el recibo subió aunque se usó menos luz que en abril. El ahorro depende de conseguir un mejor precio.',
    actions: [
      'Pide a compras que solicite al proveedor una explicación del aumento.',
      'Encarga a compras comparar ofertas de otros proveedores.',
      'Pide a gerencia negociar un precio fijo o un tope por un año.',
    ],
  },
  'coverage-gap': {
    title: 'Falta medir parte del consumo',
    headline: 'Parte de la luz que pagas queda fuera de las mediciones.',
    explanation: 'El recibo incluye más luz de la que registra la tienda. Medir por separado ayudaría a saber en qué se usa.',
    actions: [
      'Pide a mantenimiento medir la luz que se reparte a cada zona.',
      'Encarga a mantenimiento medir por separado los equipos de emergencia.',
      'Pide a mantenimiento registrar la temperatura para evaluar los horarios del aire.',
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
