/**
 * Fuente única del texto de cada recomendación en lenguaje llano para la gerencia (sin jerga).
 * La usan la interfaz (web) y el servidor (agente y /api/data/findings) para que el chat, la lista y el panel de equipo
 * llamen igual a cada recomendación. Las cifras y los hechos salen de `findings.json`; aquí solo se reescribe la redacción.
 */
import type { Finding } from './types.js'

type FindingCopy = Pick<Finding, 'title' | 'headline' | 'explanation' | 'actions'>

const FINDING_COPY: Partial<Record<string, FindingCopy>> = {
  'peak-demand': {
    title: 'Reduce el pico de la tarde',
    headline: 'Mover consumo a otro horario puede bajar el recibo.',
    explanation: 'Cada mes te cobran por el momento de mayor uso de luz de la tarde, aunque solo dure unos minutos.',
    actions: [
      'Pide a mantenimiento que reduzca el uso del aire acondicionado de 18:30 a 19:30.',
      'Baja las luces de vitrinas y la iluminación decorativa en esa misma hora.',
      'Separa el arranque de los enfriadores y verifica que baje el cobro en el próximo recibo.',
    ],
  },
  'reactive-charge': {
    title: 'Evita un cargo extra en el recibo',
    headline: 'La tienda paga un recargo por la electricidad que sus motores aprovechan mal.',
    explanation: 'El plano muestra que ya hay equipos instalados para evitar ese cobro. Las mediciones indican que solo corrigen parte del problema.',
    actions: [
      'Pide a mantenimiento que revise el equipo que corrige ese recargo.',
      'Si está en buen estado y el problema sigue, cotiza una ampliación.',
      'Revisa si desaparece el cargo en los dos recibos siguientes.',
    ],
  },
  'hvac-early-start': {
    title: 'Prende el aire acondicionado más tarde',
    headline: 'Puedes retrasar el encendido sin cambiar la hora de apertura.',
    explanation: 'El aire empieza a enfriar antes de que lleguen los clientes. En los días en que se prendió más tarde, el consumo después de abrir fue parecido.',
    actions: [
      'Pide a mantenimiento que programe el encendido entre las 9:15 y las 9:30.',
      'Enciende el segundo enfriador 15 minutos después del primero.',
      'Prueba dos semanas, anota la temperatura al abrir y ajusta el horario si hace calor.',
    ],
  },
  'night-lights': {
    title: 'Apaga las luces de noche',
    headline: 'A veces quedan luces prendidas después del cierre, sobre todo en el segundo piso.',
    explanation: 'El problema ocurre con menos frecuencia desde julio. Cuando sucede, la sala de ventas vacía sigue usando casi tanta luz como cuando está abierta.',
    actions: [
      'Pide a seguridad una ronda de apagado después del cierre, empezando por el segundo piso.',
      'Programa el apagado automático de la sala de ventas y deja activas las luces de emergencia.',
      'Si hay trabajo de noche, prende solo las luces del área que se usa.',
    ],
  },
  'hvac-late-stop': {
    title: 'Apaga el aire acondicionado antes',
    headline: 'Desde agosto, parte del aire acondicionado sigue prendido hasta el cierre.',
    explanation: 'Antes la tienda apagaba el aire una hora más temprano. Volver a ese horario reduciría lo que gastan los enfriadores y las bombas, cuando ya salen los clientes.',
    actions: [
      'Pide a mantenimiento que vuelva a programar el apagado a las 21:00.',
      'Si el cambio se hizo por quejas de calor, prueba primero con un solo enfriador.',
      'Revisa la programación una vez al mes.',
    ],
  },
  'energy-price-spike': {
    title: 'Negocia el precio de la luz',
    headline: 'Desde julio, el proveedor cobra más por la misma cantidad de energía.',
    explanation: 'El recibo de setiembre subió aunque la tienda consumió menos que en abril. El ahorro depende de conseguir un mejor precio con el proveedor.',
    actions: [
      'Pide al proveedor que explique el aumento y cómo se actualiza el precio.',
      'Compara cotizaciones de otros proveedores.',
      'Al renovar, pide un precio fijo o un tope por un año.',
    ],
  },
  'coverage-gap': {
    title: 'Amplía la medición de la tienda',
    headline: 'Parte de la energía que pagas queda fuera de las mediciones.',
    explanation: 'El recibo incluye más energía de la que registran los medidores. Medir más puntos ayudaría a distinguir pérdidas de equipos cuyo consumo aún no conocemos.',
    actions: [
      'Pide a mantenimiento que mida cuánta energía sale de cada transformador.',
      'Mide por separado los equipos conectados al tablero de emergencia.',
      'Registra la temperatura de la tienda para evaluar los cambios de horario del aire.',
    ],
  },
}

/** Texto en lenguaje llano de una recomendación (o la original si no hay reescritura). */
export function findingCopy(finding: Finding): FindingCopy {
  return FINDING_COPY[finding.id] ?? finding
}

/** Devuelve la recomendación con el texto en lenguaje llano ya aplicado (idempotente). Úsese en el servidor al cargar los datos. */
export function plainFinding(finding: Finding): Finding {
  const copy = FINDING_COPY[finding.id]
  return copy ? { ...finding, ...copy } : finding
}
