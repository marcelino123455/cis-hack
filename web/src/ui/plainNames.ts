import type { Equipment } from '@shared/types'
import { fmtNum } from '../theme'

export interface PlainEquipmentCopy {
  /** Nombre claro para el diagrama unifilar y migas de pan (sin códigos ni ratings). */
  short: string
  /** Nombre legible para cabeceras y tooltips. */
  name: string
  /** Una frase clara sobre qué hace el equipo, sin jerga ni códigos técnicos. */
  description: string
}

/**
 * Traducción a lenguaje de gerencia para los equipos del catálogo.
 * Los códigos técnicos (TG-TR2, TD-FE, BAHP, kVA…) se reservan para el detalle desplegable y tooltips.
 */
const PLAIN_BY_ID: Record<string, PlainEquipmentCopy> = {
  grid: {
    short: 'Red eléctrica',
    name: 'Red eléctrica',
    description: 'Entrada principal de energía de la tienda. De aquí sale todo lo que llega en el recibo.',
  },
  'mv-cell': {
    short: 'Llegada eléctrica',
    name: 'Interruptor de llegada',
    description: 'Interruptor principal que protege y conecta la tienda a la red eléctrica.',
  },
  'tr-1': {
    short: 'Transformador 1',
    name: 'Transformador de luces',
    description: 'Alimenta la iluminación de los 4 pisos y los servicios esenciales de la tienda.',
  },
  'tr-2': {
    short: 'Transformador 2',
    name: 'Transformador de aire',
    description: 'Transformador principal dedicado a todo el aire acondicionado de la tienda.',
  },
  generator: {
    short: 'Generador',
    name: 'Generador de respaldo',
    description: 'Entra en marcha solo si se corta la luz de la calle. En el periodo medido no se usó.',
  },
  'tg-tr1': {
    short: 'Tablero de luces',
    name: 'Tablero general de iluminación',
    description: 'Reparte la electricidad hacia las luces de los cuatro pisos de la tienda.',
  },
  'light-1': {
    short: 'Luces Piso 1',
    name: 'Iluminación · Piso 1',
    description: 'Luces de la sala de ventas del primer piso.',
  },
  'light-2': {
    short: 'Luces Piso 2',
    name: 'Iluminación · Piso 2',
    description: 'Luces de la sala de ventas del segundo piso.',
  },
  'light-3': {
    short: 'Luces Piso 3',
    name: 'Iluminación · Piso 3',
    description: 'Luces de la sala de ventas del tercer piso.',
  },
  'light-4': {
    short: 'Luces Piso 4',
    name: 'Iluminación · Piso 4',
    description: 'Luces de la sala de ventas del cuarto piso.',
  },
  'tta-normal': {
    short: 'Paso red normal',
    name: 'Cambio automático · red',
    description: 'Mantiene los servicios esenciales conectados a la red eléctrica mientras haya servicio.',
  },
  'tta-emergency': {
    short: 'Paso generador',
    name: 'Cambio automático · respaldo',
    description: 'Pasa la energía del generador solo cuando hay corte de luz. Registró cero consumo.',
  },
  tge: {
    short: 'Tablero esencial',
    name: 'Tablero de servicios esenciales',
    description: 'Alimenta los equipos que no pueden quedarse sin luz: cajas, seguridad y respaldo.',
  },
  'td-fe': {
    short: 'Equipos esenciales',
    name: 'Fuerza de emergencia',
    description: 'Circuitos esenciales alimentados desde el tablero de respaldo.',
  },
  'tg-tr2': {
    short: 'Tablero de aire',
    name: 'Tablero de aire acondicionado',
    description: 'Reparte la energía hacia los enfriadores, bombas y ventiladores del aire acondicionado.',
  },
  'chiller-1': {
    short: 'Chiller 1',
    name: 'Chiller 1',
    description: 'Enfriador principal que produce agua helada para el aire acondicionado de toda la tienda.',
  },
  'chiller-2': {
    short: 'Chiller 2',
    name: 'Chiller 2',
    description: 'Segundo enfriador de agua helada que trabaja junto al Chiller 1 con la tienda abierta.',
  },
  'pump-primary': {
    short: 'Bombas primarias',
    name: 'Bombas de agua · primarias',
    description: 'Mueven el agua helada entre los enfriadores y el sistema de climatización.',
  },
  'pump-secondary': {
    short: 'Bombas secundarias',
    name: 'Bombas de agua · secundarias',
    description: 'Reparten el agua helada hacia los equipos que enfrían cada piso.',
  },
  'ahu-1': {
    short: 'Unidad aire 1',
    name: 'Unidad de aire 1',
    description: 'Ventilador principal que sopla aire frío hacia la sala de ventas.',
  },
  'ahu-2': {
    short: 'Unidad aire 2',
    name: 'Unidad de aire 2',
    description: 'Segundo ventilador que distribuye aire frío hacia la sala de ventas.',
  },
  ventilation: {
    short: 'Ventilación',
    name: 'Ventilación mecánica',
    description: 'Ventiladores que renuevan el aire interior. Funcionan de forma continua.',
  },
  'hvac-sub': {
    short: 'Aire auxiliar',
    name: 'Equipos auxiliares de aire',
    description: 'Unidades menores de climatización alimentadas desde el tablero de aire.',
  },
}

/** Limpia códigos entre paréntesis como `(TD-A1)` o `(TF-BAHP)` si un equipo no está en el mapa. */
function stripTechParens(text: string): string {
  return text
    .replace(/\s*\((?:TD|TG|TF|TTA|TGE|TR|UMA|BAHP|BAHS|VM|AA)[^)]*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export function plainShort(e?: Pick<Equipment, 'id' | 'short' | 'name'>, fallback = ''): string {
  if (!e) return fallback
  return PLAIN_BY_ID[e.id]?.short ?? stripTechParens(e.short || e.name || fallback)
}

export function plainName(e?: Pick<Equipment, 'id' | 'name'>, fallback = ''): string {
  if (!e) return fallback
  return PLAIN_BY_ID[e.id]?.name ?? stripTechParens(e.name || fallback)
}

export function plainDescription(e?: Pick<Equipment, 'id' | 'description'>): string {
  if (!e) return ''
  return PLAIN_BY_ID[e.id]?.description ?? stripTechParens(e.description)
}

/** Etiqueta técnica resumida (código de plano/medidor y capacidad nominal) para tooltips y plegables. */
export function technicalTag(e?: Equipment): string | null {
  if (!e) return null
  const parts: string[] = []
  const shortNorm = e.short.trim()
  const plainS = plainShort(e)
  if (shortNorm && shortNorm.toLowerCase() !== plainS.toLowerCase()) {
    parts.push(shortNorm)
  } else if (e.csvPoint && e.csvPoint.toLowerCase() !== e.name.toLowerCase()) {
    parts.push(e.csvPoint)
  }
  if (e.ratedKva && !parts.some((p) => p.includes('kVA'))) {
    parts.push(`${fmtNum(e.ratedKva)} kVA`)
  } else if (e.ratedKw && !parts.some((p) => p.includes('kW'))) {
    parts.push(`${fmtNum(e.ratedKw)} kW nom.`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}
