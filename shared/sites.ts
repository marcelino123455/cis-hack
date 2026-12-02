/**
 * Las tiendas de la gerencia (multisede) y las cifras que se muestran en el mapa de inicio.
 *
 * HONESTIDAD DE LOS DATOS (no cambiar sin avisar):
 *  - Los nombres y las coordenadas son de tiendas Oechsle reales (puntos de OpenStreetMap, © colaboradores de OpenStreetMap, ODbL).
 *  - Solo UNA tienda («tienda piloto», `connected: true`) tiene datos de muestra conectados: la maqueta 3D, el unifilar, el tablero y las
 *    recomendaciones salen de ella. Su ubicación en el mapa es referencial: la sede real de los datos es confidencial.
 *  - Las cifras del resto de tiendas (recibo y pérdida evitable) son INVENTADAS, solo para ilustrar cómo se vería con más sedes.
 *    En la interfaz se rotulan siempre como «cifras de demostración».
 *
 * Funciones puras (sin React ni red): las usan la web (mapa) y el servidor (herramientas del agente).
 */
import type { Finding, Summary } from './types.js'
import { findingCopy, findingTitle } from './findingCopy.js'

export type SiteLevel = 'alto' | 'medio' | 'bajo'

/** Un problema de la tienda, en una frase para la gerencia, con lo que cuesta al año. */
export interface SiteIssue {
  /** Título corto en lenguaje llano (el mismo que usa la lista de recomendaciones). */
  title: string
  /** Ahorro posible al año si se corrige (S/, sin IGV). */
  savingsAnnualPEN: number
  /** Id del hallazgo real (solo en la tienda piloto). */
  findingId?: string
}

export interface Site {
  id: string
  /** 'Oechsle Jockey Plaza' */
  name: string
  /** Nombre corto para el mapa: 'Jockey Plaza' */
  short: string
  /** 'Santiago de Surco, Lima' */
  place: string
  lat: number
  lng: number
  /** true = tiene datos de muestra conectados (única tienda con edificio 3D real). */
  connected: boolean
  /** Otras formas de nombrarla al hablar/escribir (sin tildes, en minúsculas). */
  aliases: string[]
  /** Cifras de DEMOSTRACIÓN (inventadas salvo en la piloto, donde `siteFigures` las recalcula desde los datos). */
  demo: { monthlyBillPEN: number; avoidableMonthlyPEN: number; issueKeys: IssueKey[] }
}

export type IssueKey = 'peak-demand' | 'hvac-early-start' | 'night-lights' | 'hvac-late-stop' | 'reactive-charge' | 'energy-price-spike'

/** Tienda con datos conectados: el edificio 3D, el diagrama y el tablero son de esta. */
export const PILOT_SITE_ID = 'centro-civico'

export const SITES: Site[] = [
  { id: 'centro-civico', name: 'Oechsle Real Plaza Centro Cívico', short: 'Centro Cívico', place: 'Cercado de Lima, Lima', lat: -12.05624, lng: -77.037751, connected: true,
    aliases: ['centro civico', 'real plaza centro civico', 'cercado de lima', 'garcilaso', 'piloto', 'tienda piloto', 'tienda demo'],
    demo: { monthlyBillPEN: 107646, avoidableMonthlyPEN: 3658, issueKeys: ['peak-demand', 'reactive-charge', 'hvac-early-start'] } },
  { id: 'jockey-plaza', name: 'Oechsle Jockey Plaza', short: 'Jockey Plaza', place: 'Santiago de Surco, Lima', lat: -12.08698, lng: -76.975453, connected: false,
    aliases: ['jockey', 'surco', 'santiago de surco', 'monterrico'],
    demo: { monthlyBillPEN: 138200, avoidableMonthlyPEN: 3480, issueKeys: ['hvac-early-start', 'night-lights', 'peak-demand'] } },
  { id: 'megaplaza', name: 'Oechsle Megaplaza', short: 'Megaplaza', place: 'Independencia, Lima', lat: -11.99334, lng: -77.059639, connected: false,
    aliases: ['mega plaza', 'independencia', 'lima norte', 'norte'],
    demo: { monthlyBillPEN: 121500, avoidableMonthlyPEN: 3120, issueKeys: ['hvac-late-stop', 'peak-demand', 'night-lights'] } },
  { id: 'miraflores', name: 'Oechsle Miraflores', short: 'Miraflores', place: 'Miraflores, Lima', lat: -12.1232, lng: -77.030818, connected: false,
    aliases: ['miraflores', 'pasaje porta'],
    demo: { monthlyBillPEN: 74800, avoidableMonthlyPEN: 2410, issueKeys: ['night-lights', 'hvac-early-start'] } },
  { id: 'villa-maria-del-triunfo', name: 'Oechsle Villa María del Triunfo', short: 'Villa María del Triunfo', place: 'Villa María del Triunfo, Lima', lat: -12.18067, lng: -76.942599, connected: false,
    aliases: ['vmt', 'villa maria', 'villa maria del triunfo', 'lima sur', 'sur'],
    demo: { monthlyBillPEN: 66300, avoidableMonthlyPEN: 1180, issueKeys: ['night-lights', 'reactive-charge'] } },
  { id: 'arequipa', name: 'Oechsle Arequipa', short: 'Arequipa', place: 'Cayma, Arequipa', lat: -16.38949, lng: -71.549813, connected: false,
    aliases: ['arequipa', 'cayma'],
    demo: { monthlyBillPEN: 98700, avoidableMonthlyPEN: 2960, issueKeys: ['peak-demand', 'hvac-late-stop', 'reactive-charge'] } },
  { id: 'chiclayo', name: 'Oechsle Chiclayo', short: 'Chiclayo', place: 'Chiclayo, Lambayeque', lat: -6.777079, lng: -79.833185, connected: false,
    aliases: ['chiclayo', 'lambayeque'],
    demo: { monthlyBillPEN: 83900, avoidableMonthlyPEN: 2740, issueKeys: ['hvac-early-start', 'hvac-late-stop', 'night-lights'] } },
  { id: 'huancayo', name: 'Oechsle Huancayo', short: 'Huancayo', place: 'Huancayo, Junín', lat: -12.06677, lng: -75.205477, connected: false,
    aliases: ['huancayo', 'junin'],
    demo: { monthlyBillPEN: 71400, avoidableMonthlyPEN: 1650, issueKeys: ['reactive-charge', 'night-lights'] } },
  { id: 'cajamarca', name: 'Oechsle Cajamarca', short: 'Cajamarca', place: 'Cajamarca', lat: -7.1549, lng: -78.505696, connected: false,
    aliases: ['cajamarca'],
    demo: { monthlyBillPEN: 58600, avoidableMonthlyPEN: 1920, issueKeys: ['hvac-early-start', 'night-lights'] } },
  { id: 'ica', name: 'Oechsle Ica', short: 'Ica', place: 'Ica', lat: -14.06527, lng: -75.730769, connected: false,
    aliases: ['ica'],
    demo: { monthlyBillPEN: 64100, avoidableMonthlyPEN: 880, issueKeys: ['night-lights', 'peak-demand'] } },
  { id: 'barranca', name: 'Oechsle Barranca', short: 'Barranca', place: 'Barranca, Lima', lat: -10.75135, lng: -77.761573, connected: false,
    aliases: ['barranca'],
    demo: { monthlyBillPEN: 52300, avoidableMonthlyPEN: 760, issueKeys: ['hvac-late-stop', 'night-lights'] } },
]

export const siteById = (id: string | null | undefined): Site | undefined => (id ? SITES.find((s) => s.id === id) : undefined)

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Encuentra la tienda que la persona nombró («la de jockey», «Cajamarca», «oechsle miraflores»). Acepta id, nombre o alias. */
export function findSite(query: string | null | undefined): Site | undefined {
  if (!query) return undefined
  const q = fold(query)
  if (!q) return undefined
  const exact = SITES.filter((site) => [site.id, site.name, site.short, ...site.aliases].some((key) => fold(key) === q))
  if (exact.length) return exact.length === 1 ? exact[0] : undefined
  const words = ` ${q} `
  const matches = SITES.filter((site) => [site.name, site.short, ...site.aliases].some((key) => words.includes(` ${fold(key)} `)))
  return matches.length === 1 ? matches[0] : undefined
}

/** Cifras de una tienda que se muestran en el mapa y que usa el agente. */
export interface SiteFigures {
  siteId: string
  /** Recibo mensual de luz (S/, sin IGV). */
  monthlyBillPEN: number
  /** Lo que se puede dejar de perder cada mes (S/, sin IGV). */
  avoidableMonthlyPEN: number
  avoidableAnnualPEN: number
  /** Parte del recibo que se puede evitar (0–1). */
  avoidableShare: number
  level: SiteLevel
  /** 2–3 problemas en lenguaje llano, el mayor primero. */
  issues: SiteIssue[]
  /** true = cifras inventadas para la demostración; false = salen de los datos de muestra conectados. */
  illustrative: boolean
}

/** Umbrales del semáforo del mapa: parte del recibo que se puede evitar. */
export const LEVEL_HIGH_SHARE = 0.032
export const LEVEL_MEDIUM_SHARE = 0.02
export const siteLevel = (share: number): SiteLevel => (share >= LEVEL_HIGH_SHARE ? 'alto' : share >= LEVEL_MEDIUM_SHARE ? 'medio' : 'bajo')

/** Cómo se reparte el ahorro anual entre los problemas de una tienda ilustrativa (el primero pesa más). */
const SHARES = [[1], [0.62, 0.38], [0.5, 0.3, 0.2]]
const round50 = (n: number) => Math.round(n / 50) * 50

/**
 * Cifras de una tienda. Para la tienda piloto, si se pasan `data.summary` y `data.findings` salen de los datos de muestra
 * (ahorro directo al año ÷ 12, sin el potencial de negociar el precio); para el resto son las cifras de demostración del catálogo.
 */
export function siteFigures(site: Site, data?: { summary?: Summary | null; findings?: Finding[] | null }): SiteFigures {
  if (site.connected && data?.summary && data.findings) {
    const bill = data.summary.money.avgMonthlyBillPEN
    const annual = data.summary.savings.annualPEN.base
    const issues = [...data.findings]
      .filter((f) => f.savings.annualPEN.base > 0)
      .sort((a, b) => b.savings.annualPEN.base - a.savings.annualPEN.base)
      .slice(0, 3)
      .map((f) => ({ title: findingCopy(f).title, savingsAnnualPEN: f.savings.annualPEN.base, findingId: f.id }))
    const share = bill > 0 ? annual / 12 / bill : 0
    return { siteId: site.id, monthlyBillPEN: Math.round(bill), avoidableMonthlyPEN: Math.round(annual / 12), avoidableAnnualPEN: Math.round(annual), avoidableShare: share, level: siteLevel(share), issues, illustrative: false }
  }
  const { monthlyBillPEN, avoidableMonthlyPEN, issueKeys } = site.demo
  const annual = avoidableMonthlyPEN * 12
  const shares = SHARES[Math.min(issueKeys.length, 3) - 1] ?? [1]
  const issues = issueKeys.slice(0, 3).map((key, i) => ({ title: findingTitle(key) ?? key, savingsAnnualPEN: round50(annual * (shares[i] ?? 0)) }))
  const share = monthlyBillPEN > 0 ? avoidableMonthlyPEN / monthlyBillPEN : 0
  return { siteId: site.id, monthlyBillPEN, avoidableMonthlyPEN, avoidableAnnualPEN: annual, avoidableShare: share, level: siteLevel(share), issues, illustrative: !site.connected }
}

export interface Portfolio {
  sites: (Site & { figures: SiteFigures })[]
  /** Ordenadas de la que más pierde a la que menos. */
  ranking: string[]
  totalMonthlyBillPEN: number
  totalAvoidableMonthlyPEN: number
  totalAvoidableAnnualPEN: number
}

/** Todas las tiendas con sus cifras, el ranking y los totales de la gerencia. */
export function portfolio(data?: { summary?: Summary | null; findings?: Finding[] | null }): Portfolio {
  const sites = SITES.map((s) => ({ ...s, figures: siteFigures(s, data) }))
  const ranking = [...sites].sort((a, b) => b.figures.avoidableMonthlyPEN - a.figures.avoidableMonthlyPEN).map((s) => s.id)
  const totalMonthlyBillPEN = sites.reduce((n, s) => n + s.figures.monthlyBillPEN, 0)
  const totalAvoidableMonthlyPEN = sites.reduce((n, s) => n + s.figures.avoidableMonthlyPEN, 0)
  return { sites, ranking, totalMonthlyBillPEN, totalAvoidableMonthlyPEN, totalAvoidableAnnualPEN: sites.reduce((n, s) => n + s.figures.avoidableAnnualPEN, 0) }
}
