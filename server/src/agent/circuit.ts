/**
 * Módulo puro sobre el diagrama unifilar (`data.topology` + `data.catalog` + `data.monthly`).
 * Sin I/O: responde preguntas sobre conexiones, rutas de alimentación, impacto de fallas
 * y puntos de medición en lenguaje llano para gerencia.
 */
import type { Equipment, EquipmentKind } from '../../../shared/types.js'
import type { Dataset } from '../dataset.js'
import { MAIN_FEEDS, number, sum } from '../series.js'

export type CircuitMode = 'children' | 'supply' | 'outage' | 'meters'

export interface EquipmentCandidate {
  id: string
  name: string
}

export interface CircuitEdge {
  from: string
  to: string
}

export interface CircuitNodeInfo {
  id: string
  name: string
  tipo: string
  kind: EquipmentKind
  medido: boolean
  kwhPeriodo: number | null
  ratedKva?: number
  ratedKw?: number
}

export interface SupplyRoute {
  etiqueta: 'normal' | 'respaldo'
  nodos: CircuitNodeInfo[]
  aristas: CircuitEdge[]
}

export interface MeterBoardGroup {
  tablero: CircuitNodeInfo | null
  etiqueta: string
  esCabecera: boolean
  puntos: CircuitNodeInfo[]
}

export interface DerivedNodeInfo {
  id: string
  name: string
  tipo: string
  kind: EquipmentKind
  kwhCalculado: number | null
  basadoEn: string[]
}

export interface CircuitResult {
  mode: CircuitMode
  ok: boolean
  equipo?: CircuitNodeInfo
  frase: string
  nodos: string[]
  aristas: CircuitEdge[]
  ambiguo?: EquipmentCandidate[]
  desconocido?: string
  // Modo 'children'
  padre?: CircuitNodeInfo | null
  hijos?: CircuitNodeInfo[]
  totalHijos?: number
  // Modo 'supply'
  rutas?: SupplyRoute[]
  respaldo?: SupplyRoute[]
  // Modo 'outage'
  pierdenAlimentacionNormal?: CircuitNodeInfo[]
  sinRespaldo?: CircuitNodeInfo[]
  conservanRespaldo?: CircuitNodeInfo[]
  pierdenRespaldo?: CircuitNodeInfo[]
  kwhEnJuego?: number
  kwhSinRespaldo?: number
  kwhConRespaldo?: number
  baseCalculoKwh?: string[]
  // Modo 'meters'
  totalEquipos?: number
  totalMedidos?: number
  cabeceras?: CircuitNodeInfo[]
  medidosPorTablero?: MeterBoardGroup[]
  noMedidos?: CircuitNodeInfo[]
  derivados?: DerivedNodeInfo[]
}

const KIND_LABEL: Record<EquipmentKind, string> = {
  grid: 'red eléctrica',
  switchgear: 'celda de llegada',
  transformer: 'transformador',
  generator: 'generador',
  board: 'tablero',
  transfer: 'transferencia',
  lighting: 'iluminación',
  chiller: 'chiller',
  pump: 'bombas',
  ahu: 'unidad manejadora de aire',
  ventilation: 'ventilación',
}

const MAIN_FEED_ORDER = ['tg-tr2', 'tg-tr1', 'tge'] as const
const MAIN_FEED_SET = new Set<string>(MAIN_FEEDS)

const STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'de', 'del', 'al', 'un', 'una', 'en', 'por', 'para', 'con', 'a', 'y', 'o',
  'numero', 'nro', 'no', 'n',
])

const WORD_NUMBERS: Record<string, string> = {
  uno: '1',
  primer: '1',
  primero: '1',
  primera: '1',
  dos: '2',
  segundo: '2',
  segunda: '2',
  tres: '3',
  tercer: '3',
  tercero: '3',
  tercera: '3',
  cuatro: '4',
  cuarto: '4',
  cuarta: '4',
}

/** Alias exactos (unívocos) en lenguaje natural para cada equipo del catálogo. */
const EXACT_ALIASES: Record<string, string[]> = {
  grid: [
    'red', 'red electrica', 'red 22 9 kv', 'red 22 9', 'red de 22 9 kv', 'red media tension',
    'acometida', 'concesionaria', 'entrada electrica', 'entrada de energia', 'suministro', 'red publica',
  ],
  'mv-cell': [
    'celda', 'celda mt', 'celda de llegada', 'celda llegada', 'celda media tension', 'celda de media tension',
    'interruptor principal', 'interruptor llegada', 'interruptor de llegada', 'llegada electrica', 'llegada',
  ],
  'tr-1': [
    'tr 1', 'tr1', 'transformador 1', 'transformador tr 1', 'transformador tr1', 'trafo 1', 'trafo1',
    'transformador de luces', 'transformador luces', 'transformador de iluminacion', 'transformador iluminacion',
    'transformador 630', 'transformador 630 kva',
  ],
  'tr-2': [
    'tr 2', 'tr2', 'transformador 2', 'transformador tr 2', 'transformador tr2', 'trafo 2', 'trafo2',
    'transformador de aire', 'transformador aire', 'transformador aire acondicionado',
    'transformador de aire acondicionado', 'transformador hvac', 'transformador climatizacion',
    'transformador 1250', 'transformador 1 250', 'transformador 1250 kva',
  ],
  generator: [
    'generador', 'grupo electrogeno', 'generador de respaldo', 'generador respaldo', 'generador 300 kw',
    'generador 300', 'planta electrica', 'grupo generador', 'generador emergencia', 'generador de emergencia',
  ],
  'tg-tr1': [
    'tg tr1', 'tgtr1', 'llave general tg tr1', 'tablero de luces', 'tablero luces',
    'tablero general de luces', 'tablero iluminacion', 'tablero de iluminacion',
    'tablero general de iluminacion', 'tablero alumbrado', 'tablero de alumbrado',
    'luces', 'iluminacion', 'alumbrado', 'tablero tr1',
  ],
  'light-1': [
    'piso 1', 'p1', 'luces p1', 'luces piso 1', 'luces del piso 1', 'iluminacion piso 1',
    'iluminacion del piso 1', 'alumbrado piso 1', 'td a1', 'tda1', 'tablero td a1',
  ],
  'light-2': [
    'piso 2', 'p2', 'luces p2', 'luces piso 2', 'luces del piso 2', 'iluminacion piso 2',
    'iluminacion del piso 2', 'alumbrado piso 2', 'td a2', 'tda2', 'tablero td a2',
  ],
  'light-3': [
    'piso 3', 'p3', 'luces p3', 'luces piso 3', 'luces del piso 3', 'iluminacion piso 3',
    'iluminacion del piso 3', 'alumbrado piso 3', 'td a3', 'tda3', 'tablero td a3',
  ],
  'light-4': [
    'piso 4', 'p4', 'luces p4', 'luces piso 4', 'luces del piso 4', 'iluminacion piso 4',
    'iluminacion del piso 4', 'alumbrado piso 4', 'td a4', 'tda4', 'tablero td a4',
  ],
  'tta-normal': [
    'tta normal', 'transferencia normal', 'transferencia red normal', 'red normal',
    'paso red normal', 'conmutador normal', 'lado red normal', 'cambio automatico red',
  ],
  'tta-emergency': [
    'tta generador', 'tta emergencia', 'transferencia generador', 'transferencia emergencia',
    'transferencia de emergencia', 'red de emergencia', 'red emergencia', 'paso generador',
    'lado generador', 'cambio automatico respaldo',
  ],
  tge: [
    'tge', 'tge tr1', 'tgetr1', 'llave general tge tr1', 'tablero emergencia', 'tablero de emergencia',
    'tablero general emergencia', 'tablero general de emergencia', 'emergencia', 'respaldo',
    'tablero respaldo', 'tablero de respaldo', 'tablero esencial', 'tablero de servicios esenciales',
    'servicios esenciales',
  ],
  'td-fe': [
    'td fe', 'tdfe', 'tablero td fe', 'fuerza de emergencia', 'fuerza emergencia',
    'tablero fuerza de emergencia', 'tablero de fuerza de emergencia', 'equipos esenciales', 'tablero fuerza',
  ],
  'tg-tr2': [
    'tg tr2', 'tgtr2', 'tf aa', 'tfaa', 'tg tr2 tf aa', 'tablero de aire', 'tablero aire',
    'tablero de aire acondicionado', 'tablero aire acondicionado', 'tablero general de aire',
    'tablero general de aire acondicionado', 'aire acondicionado', 'aire', 'hvac', 'climatizacion',
    'tablero hvac', 'tablero climatizacion', 'tablero tr2',
  ],
  'chiller-1': [
    'chiller 1', 'chiller1', 'enfriador 1', 'enfriador1', 'enfriador de agua 1',
    'enfriador principal', 'chiller principal',
  ],
  'chiller-2': [
    'chiller 2', 'chiller2', 'enfriador 2', 'enfriador2', 'enfriador de agua 2',
  ],
  'pump-primary': [
    'bombas primarias', 'bomba primaria', 'bombas de agua primarias', 'bombas agua primarias',
    'bombas de agua helada primarias', 'bombas agua helada primarias', 'bombas bahp', 'bahp', 'tf bahp',
  ],
  'pump-secondary': [
    'bombas secundarias', 'bomba secundaria', 'bombas de agua secundarias', 'bombas agua secundarias',
    'bombas de agua helada secundarias', 'bombas agua helada secundarias', 'bombas bahs', 'bahs', 'tf bahs',
  ],
  'ahu-1': [
    'uma 1', 'uma1', 'tf umas 1', 'umas 1', 'unidad manejadora 1', 'unidad manejadora de aire 1',
    'manejadora 1', 'manejadora de aire 1', 'unidad de aire 1', 'unidad aire 1',
  ],
  'ahu-2': [
    'uma 2', 'uma2', 'tf umas 2', 'umas 2', 'unidad manejadora 2', 'unidad manejadora de aire 2',
    'manejadora 2', 'manejadora de aire 2', 'unidad de aire 2', 'unidad aire 2',
  ],
  ventilation: [
    'ventilacion', 'ventilacion mecanica', 'ventiladores', 'renovacion de aire', 'tf vm', 'vm',
  ],
  'hvac-sub': [
    'sub aa1', 'subaa1', 'aa1', 'subtablero aa1', 'subtablero de aire', 'subtablero aire',
    'subtablero aire acondicionado', 'subtablero de aire acondicionado', 'subtablero de aire acondicionado aa1',
    'aire auxiliar', 'equipos auxiliares de aire', 'subtd tg tr2 tf aa1', 'tf aa1',
  ],
}

/** Consultas genéricas que deben devolver varios candidatos (ambiguas a propósito). */
const AMBIGUOUS_GROUPS: { aliases: string[]; ids: string[] }[] = [
  { aliases: ['chiller', 'chillers', 'enfriador', 'enfriadores', 'enfriador de agua', 'enfriadores de agua'], ids: ['chiller-1', 'chiller-2'] },
  { aliases: ['transformador', 'transformadores', 'trafo', 'trafos'], ids: ['tr-1', 'tr-2'] },
  { aliases: ['bomba', 'bombas', 'bomba de agua', 'bombas de agua', 'bomba de agua helada', 'bombas de agua helada'], ids: ['pump-primary', 'pump-secondary'] },
  { aliases: ['uma', 'umas', 'manejadora', 'manejadoras', 'unidad manejadora', 'unidades manejadoras', 'unidad de aire', 'unidades de aire'], ids: ['ahu-1', 'ahu-2'] },
  { aliases: ['transferencia', 'tta', 'tta tr1', 'conmutador', 'conmutador automatico'], ids: ['tta-normal', 'tta-emergency'] },
  { aliases: ['tablero', 'tableros', 'tablero general', 'tableros generales'], ids: ['tg-tr2', 'tg-tr1', 'tge', 'td-fe', 'hvac-sub'] },
  { aliases: ['piso', 'pisos', 'luces por piso', 'iluminacion por piso'], ids: ['light-1', 'light-2', 'light-3', 'light-4'] },
]

const WHOLE_SITE_ALIASES = new Set(['tienda', 'sede', 'edificio', 'todo', 'toda la tienda', 'instalacion'])

function fold(text: string): string {
  const cleaned = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim()
  if (!cleaned) return ''
  return cleaned
    .split(/\s+/)
    .map((token) => WORD_NUMBERS[token] ?? token)
    .join(' ')
}

function contentTokens(text: string): string[] {
  return fold(text)
    .split(/\s+/)
    .filter((token) => token.length > 0 && !STOPWORDS.has(token))
}

function compactKey(text: string): string {
  return contentTokens(text).join(' ')
}

function formatList(items: string[], conjunction: 'y' | 'o' = 'y'): string {
  if (items.length === 0) return ''
  if (items.length === 1) return items[0]
  if (items.length === 2) return `${items[0]} ${conjunction} ${items[1]}`
  return `${items.slice(0, -1).join(', ')} ${conjunction} ${items[items.length - 1]}`
}

function formatKwh(kwh: number): string {
  return `${number(Math.round(kwh))} kWh`
}

interface TopologyIndex {
  byId: Map<string, Equipment>
  childrenOf: Map<string, string[]>
  parentsOf: Map<string, string[]>
  edges: CircuitEdge[]
}

function indexTopology(data: Dataset): TopologyIndex {
  const byId = new Map<string, Equipment>()
  for (const eq of data.catalog.equipment) byId.set(eq.id, eq)

  const childrenOf = new Map<string, string[]>()
  const parentsOf = new Map<string, string[]>()
  const edges: CircuitEdge[] = []
  const seenEdge = new Set<string>()

  const addEdge = (from: string, to: string) => {
    if (!byId.has(from) || !byId.has(to)) return
    const key = `${from}->${to}`
    if (seenEdge.has(key)) return
    seenEdge.add(key)
    edges.push({ from, to })
    const kids = childrenOf.get(from) ?? []
    kids.push(to)
    childrenOf.set(from, kids)
    const parents = parentsOf.get(to) ?? []
    parents.push(from)
    parentsOf.set(to, parents)
  }

  for (const edge of data.topology.edges) addEdge(edge.from, edge.to)
  // Respaldo: si alguna arista solo estuviera en parentId del catálogo.
  for (const eq of data.catalog.equipment) {
    if (eq.parentId) addEdge(eq.parentId, eq.id)
  }

  return { byId, childrenOf, parentsOf, edges }
}

function periodKwh(data: Dataset, id: string): number | null {
  const record = data.monthly.points[id]
  if (!record) return null
  return Math.round(sum(record.kwh))
}

function nodeInfo(data: Dataset, byId: Map<string, Equipment>, id: string): CircuitNodeInfo {
  const eq = byId.get(id)!
  return {
    id: eq.id,
    name: eq.name,
    tipo: KIND_LABEL[eq.kind],
    kind: eq.kind,
    medido: eq.measured,
    kwhPeriodo: periodKwh(data, eq.id),
    ...(eq.ratedKva !== undefined ? { ratedKva: eq.ratedKva } : {}),
    ...(eq.ratedKw !== undefined ? { ratedKw: eq.ratedKw } : {}),
  }
}

/** BFS dirigido desde `starts`, omitiendo opcionalmente el nodo `blocked`. */
function reachable(childrenOf: Map<string, string[]>, starts: string[], blocked?: string): Set<string> {
  const visited = new Set<string>()
  const queue: string[] = []
  for (const start of starts) {
    if (start === blocked || visited.has(start)) continue
    visited.add(start)
    queue.push(start)
  }
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const next of childrenOf.get(current) ?? []) {
      if (next === blocked || visited.has(next)) continue
      visited.add(next)
      queue.push(next)
    }
  }
  return visited
}

/** Descendientes en orden BFS desde `root` (sin incluir `root`). */
function bfsDescendants(childrenOf: Map<string, string[]>, root: string): string[] {
  const visited = new Set<string>([root])
  const order: string[] = []
  const queue: string[] = [root]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const next of childrenOf.get(current) ?? []) {
      if (visited.has(next)) continue
      visited.add(next)
      order.push(next)
      queue.push(next)
    }
  }
  return order
}

function canReach(childrenOf: Map<string, string[]>, from: string, target: string): boolean {
  if (from === target) return true
  const visited = new Set<string>([from])
  const queue: string[] = [from]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const next of childrenOf.get(current) ?? []) {
      if (next === target) return true
      if (!visited.has(next)) {
        visited.add(next)
        queue.push(next)
      }
    }
  }
  return false
}

/**
 * Suma kWh medidos en un conjunto de nodos SIN doble conteo:
 * - Nunca suma un tablero junto con los hijos que alimenta.
 * - Prefiere el tablero general (p. ej. TGE) frente a la llave de transferencia que lo alimenta,
 *   para cuadrar con las cabeceras de la sede (`MAIN_FEEDS`).
 */
function sumKwhNoDoubleCount(
  data: Dataset,
  index: TopologyIndex,
  nodeIds: Iterable<string>,
  backupIds?: Set<string>,
): { totalKwh: number; baseIds: string[] } {
  const all = new Set(nodeIds)
  const measured = [...all].filter((id) => {
    const eq = index.byId.get(id)
    return Boolean(eq?.measured) && periodKwh(data, id) !== null
  })

  // Excluir transferencias cuyo tablero aguas abajo ya está en el conjunto o conserva respaldo.
  const filtered = measured.filter((id) => {
    const eq = index.byId.get(id)
    if (eq?.kind !== 'transfer') return true
    const downstream = bfsDescendants(index.childrenOf, id)
    const coveredByChildBoard = downstream.some((d) => all.has(d) && index.byId.get(d)?.measured)
    if (coveredByChildBoard) return false
    if (backupIds && downstream.length > 0 && downstream.every((d) => backupIds.has(d))) return false
    return true
  })

  const filteredSet = new Set(filtered)
  // Conservar solo nodos maximales (ningún otro nodo del conjunto es ancestro suyo).
  const maximal = filtered.filter((id) => {
    for (const other of filteredSet) {
      if (other !== id && canReach(index.childrenOf, other, id)) return false
    }
    return true
  })

  let totalKwh = 0
  for (const id of maximal) totalKwh += periodKwh(data, id) ?? 0
  return { totalKwh, baseIds: maximal }
}

/**
 * Resuelve un nombre o alias en lenguaje natural (sin tildes ni mayúsculas)
 * contra el catálogo de equipos. Devuelve candidatos ordenados; vacío si no hay coincidencia.
 */
export function resolveEquipment(data: Dataset, query: string): EquipmentCandidate[] {
  const raw = query.trim()
  const folded = fold(raw)
  const compact = compactKey(raw)
  if (!folded) return []

  const byId = new Map(data.catalog.equipment.map((eq) => [eq.id, eq]))
  const toCandidate = (eq: Equipment): EquipmentCandidate => ({ id: eq.id, name: eq.name })

  // 1. Coincidencia exacta por ID, nombre oficial, etiqueta corta, punto CSV o alias unívoco.
  const exactMatches: Equipment[] = []
  for (const eq of data.catalog.equipment) {
    const aliases = EXACT_ALIASES[eq.id] ?? []
    const keys = [eq.id, eq.name, eq.short, ...(eq.csvPoint ? [eq.csvPoint] : []), ...aliases]
    const matched = keys.some((key) => {
      const fk = fold(key)
      if (!fk) return false
      return fk === folded || (compact.length > 0 && compactKey(key) === compact)
    })
    if (matched) exactMatches.push(eq)
  }
  if (exactMatches.length > 0) return exactMatches.map(toCandidate)

  // 2. Grupos ambiguos conocidos (p. ej. «chiller», «transformador», «bombas», «tablero»).
  for (const group of AMBIGUOUS_GROUPS) {
    const matched = group.aliases.some((alias) => {
      const fa = fold(alias)
      return fa === folded || (compact.length > 0 && compactKey(alias) === compact)
    })
    if (matched) {
      const candidates = group.ids
        .map((id) => byId.get(id))
        .filter((eq): eq is Equipment => eq !== undefined)
        .map(toCandidate)
      if (candidates.length > 0) return candidates
    }
  }

  // 3. Coincidencia flexible por frase contenida o intersección de palabras clave.
  const qTokens = contentTokens(raw)
  if (qTokens.length === 0) return []

  const scored: { eq: Equipment; score: number }[] = []
  for (const eq of data.catalog.equipment) {
    const aliases = EXACT_ALIASES[eq.id] ?? []
    const phrases = [eq.id, eq.name, eq.short, ...(eq.csvPoint ? [eq.csvPoint] : []), ...aliases]
    let best = 0

    // 3a. Una frase completa de alias aparece contenida en la consulta (p. ej. «el tablero de aire de la tienda»).
    for (const phrase of phrases) {
      const fp = fold(phrase)
      if (!fp) continue
      const pTokens = contentTokens(phrase)
      if (pTokens.length >= 2 && ` ${folded} `.includes(` ${fp} `)) {
        best = Math.max(best, 70 + pTokens.length * 4)
      } else if (` ${fp} `.includes(` ${folded} `) && qTokens.length >= 1) {
        best = Math.max(best, 55 + qTokens.length * 4)
      }
    }

    // 3b. Todas las palabras significativas de la consulta aparecen en los textos del equipo.
    const bagTokens = new Set<string>()
    for (const phrase of phrases) {
      for (const t of contentTokens(phrase)) bagTokens.add(t)
    }
    const matchedTokens = qTokens.filter((qt) =>
      bagTokens.has(qt) || (qt.length >= 4 && [...bagTokens].some((bt) => bt.startsWith(qt) || qt.startsWith(bt))),
    )
    if (matchedTokens.length === qTokens.length) {
      const exactCount = qTokens.filter((qt) => bagTokens.has(qt)).length
      best = Math.max(best, 40 + exactCount * 8 + matchedTokens.length * 3)
    }

    if (best > 0) scored.push({ eq, score: best })
  }

  if (scored.length === 0) return []
  scored.sort((a, b) => b.score - a.score)
  const topScore = scored[0].score
  // Si hay un ganador claramente superior por frase contenida, quédate con él.
  if (scored.length > 1 && topScore >= 70 && topScore - scored[1].score >= 15) {
    return [toCandidate(scored[0].eq)]
  }
  return scored
    .filter((entry) => topScore - entry.score <= 12)
    .map((entry) => toCandidate(entry.eq))
}

function resolveOrError(data: Dataset, mode: CircuitMode, equipment?: string): { eq: Equipment } | { result: CircuitResult } {
  const query = equipment?.trim() ?? ''
  if (!query) {
    return {
      result: {
        mode,
        ok: false,
        frase: 'Indica qué equipo o tablero quieres consultar en el diagrama eléctrico.',
        nodos: [],
        aristas: [],
      },
    }
  }

  const candidates = resolveEquipment(data, query)
  if (candidates.length === 0) {
    return {
      result: {
        mode,
        ok: false,
        desconocido: query,
        frase: `No encontré «${query}» en el diagrama eléctrico de la tienda.`,
        nodos: [],
        aristas: [],
      },
    }
  }

  if (candidates.length > 1) {
    const names = formatList(candidates.map((c) => c.name), 'o')
    return {
      result: {
        mode,
        ok: false,
        ambiguo: candidates,
        frase: `«${query}» puede referirse a varios equipos: ${names}. Indica cuál quieres revisar.`,
        nodos: candidates.map((c) => c.id),
        aristas: [],
      },
    }
  }

  const eq = data.catalog.equipment.find((item) => item.id === candidates[0].id)!
  return { eq }
}

function inspectChildren(data: Dataset, index: TopologyIndex, eq: Equipment): CircuitResult {
  const info = nodeInfo(data, index.byId, eq.id)
  const childIds = index.childrenOf.get(eq.id) ?? []
  const hijos = childIds.map((id) => nodeInfo(data, index.byId, id))
  const parentIds = index.parentsOf.get(eq.id) ?? []
  const padre = parentIds.length > 0 ? nodeInfo(data, index.byId, parentIds[0]) : null
  const aristas = childIds.map((to) => ({ from: eq.id, to }))
  const nodos = [eq.id, ...childIds]

  let frase: string
  if (hijos.length === 0) {
    frase = padre
      ? `${eq.name} es un equipo final alimentado por ${padre.name} y no tiene circuitos conectados debajo.`
      : `${eq.name} no tiene equipos conectados debajo.`
  } else {
    const countLabel = hijos.length === 1 ? '1 equipo directo' : `${hijos.length} equipos directos`
    const parentNote = padre ? ` (alimentado por ${padre.name})` : ''
    frase = `${eq.name}${parentNote} alimenta a ${countLabel}: ${formatList(hijos.map((h) => h.name))}.`
  }

  return {
    mode: 'children',
    ok: true,
    equipo: info,
    padre,
    hijos,
    totalHijos: hijos.length,
    frase,
    nodos,
    aristas,
  }
}

function findAllPaths(childrenOf: Map<string, string[]>, start: string, target: string): string[][] {
  const results: string[][] = []
  const path: string[] = [start]
  const visited = new Set<string>([start])

  const dfs = (current: string) => {
    if (current === target) {
      results.push([...path])
      return
    }
    for (const next of childrenOf.get(current) ?? []) {
      if (visited.has(next)) continue
      visited.add(next)
      path.push(next)
      dfs(next)
      path.pop()
      visited.delete(next)
    }
  }

  dfs(start)
  return results
}

function toSupplyRoute(
  data: Dataset,
  byId: Map<string, Equipment>,
  ids: string[],
  etiqueta: 'normal' | 'respaldo',
): SupplyRoute {
  const nodos = ids.map((id) => nodeInfo(data, byId, id))
  const aristas: CircuitEdge[] = []
  for (let i = 0; i < ids.length - 1; i++) {
    aristas.push({ from: ids[i], to: ids[i + 1] })
  }
  return { etiqueta, nodos, aristas }
}

function inspectSupply(data: Dataset, index: TopologyIndex, eq: Equipment): CircuitResult {
  const info = nodeInfo(data, index.byId, eq.id)
  const roots = data.catalog.equipment.filter((item) => (index.parentsOf.get(item.id)?.length ?? 0) === 0)
  const normalRoots = roots.filter((item) => item.kind !== 'generator')
  const backupRoots = roots.filter((item) => item.kind === 'generator')

  const rutas: SupplyRoute[] = []
  for (const root of normalRoots) {
    for (const path of findAllPaths(index.childrenOf, root.id, eq.id)) {
      rutas.push(toSupplyRoute(data, index.byId, path, 'normal'))
    }
  }

  const respaldo: SupplyRoute[] = []
  for (const root of backupRoots) {
    for (const path of findAllPaths(index.childrenOf, root.id, eq.id)) {
      respaldo.push(toSupplyRoute(data, index.byId, path, 'respaldo'))
    }
  }

  const allRoutes = [...rutas, ...respaldo]
  const nodeSet = new Set<string>()
  const edgeSet = new Set<string>()
  const aristas: CircuitEdge[] = []
  for (const route of allRoutes) {
    for (const n of route.nodos) nodeSet.add(n.id)
    for (const edge of route.aristas) {
      const key = `${edge.from}->${edge.to}`
      if (!edgeSet.has(key)) {
        edgeSet.add(key)
        aristas.push(edge)
      }
    }
  }

  const formatChain = (route: SupplyRoute) => route.nodos.map((n) => n.name).join(' → ')

  let frase: string
  if (eq.kind === 'grid') {
    frase = `${eq.name} es la entrada principal de energía de la tienda.`
  } else if (eq.kind === 'generator') {
    frase = `${eq.name} es la fuente de respaldo de la tienda: solo entrega energía si se corta la red eléctrica.`
  } else if (rutas.length > 0 && respaldo.length > 0) {
    frase = `${eq.name} recibe alimentación normal por ${formatChain(rutas[0])}. Además cuenta con ruta de respaldo por ${formatChain(respaldo[0])}.`
  } else if (rutas.length > 0) {
    frase = `${eq.name} recibe energía desde la red por ${formatChain(rutas[0])}. No cuenta con respaldo del grupo electrógeno.`
  } else if (respaldo.length > 0) {
    frase = `${eq.name} solo forma parte de la ruta de respaldo: ${formatChain(respaldo[0])}.`
  } else {
    frase = `No encontré una ruta de alimentación hacia ${eq.name} en el diagrama.`
  }

  return {
    mode: 'supply',
    ok: true,
    equipo: info,
    rutas,
    respaldo,
    frase,
    nodos: [...nodeSet],
    aristas,
  }
}

function inspectOutage(data: Dataset, index: TopologyIndex, eq: Equipment): CircuitResult {
  const info = nodeInfo(data, index.byId, eq.id)
  const gridRoots = data.catalog.equipment.filter((item) => item.kind === 'grid').map((item) => item.id)
  const backupRoots = data.catalog.equipment.filter((item) => item.kind === 'generator').map((item) => item.id)

  const normalBefore = reachable(index.childrenOf, gridRoots)
  const normalAfter = reachable(index.childrenOf, gridRoots, eq.id)
  const backupBefore = reachable(index.childrenOf, backupRoots)
  const backupAfter = reachable(index.childrenOf, backupRoots, eq.id)

  const orderedDescendants = bfsDescendants(index.childrenOf, eq.id)
  const lostNormalIds = orderedDescendants.filter((id) => normalBefore.has(id) && !normalAfter.has(id))
  const keptBackupIds = lostNormalIds.filter((id) => backupAfter.has(id))
  const noBackupIds = lostNormalIds.filter((id) => !backupAfter.has(id))
  const lostBackupIds = orderedDescendants.filter((id) => backupBefore.has(id) && !backupAfter.has(id))

  const keptBackupSet = new Set(keptBackupIds)
  const pierdenAlimentacionNormal = lostNormalIds.map((id) => nodeInfo(data, index.byId, id))
  const conservanRespaldo = keptBackupIds.map((id) => nodeInfo(data, index.byId, id))
  const sinRespaldo = noBackupIds.map((id) => nodeInfo(data, index.byId, id))
  const pierdenRespaldo = lostBackupIds.map((id) => nodeInfo(data, index.byId, id))

  // Cálculo de kWh en juego SIN doble conteo.
  const normalScope = normalBefore.has(eq.id) ? [eq.id, ...lostNormalIds] : []
  const noBackupScope = normalBefore.has(eq.id) && !backupAfter.has(eq.id) ? [eq.id, ...noBackupIds] : noBackupIds
  const totalCalc = sumKwhNoDoubleCount(data, index, normalScope)
  const noBackupCalc = sumKwhNoDoubleCount(data, index, noBackupScope, keptBackupSet)
  const backupCalc = sumKwhNoDoubleCount(data, index, keptBackupIds)

  const highlightSet = new Set<string>([
    eq.id,
    ...(lostNormalIds.length > 0 ? lostNormalIds : lostBackupIds),
  ])
  const aristas = index.edges.filter((edge) => highlightSet.has(edge.from) && highlightSet.has(edge.to))

  let frase: string
  if (!normalBefore.has(eq.id)) {
    // Falla en el lado de respaldo (generador o transferencia de generador).
    const affectedNames = pierdenRespaldo.filter((n) => n.kind !== 'transfer').map((n) => n.name)
    frase = affectedNames.length > 0
      ? `Si falla ${eq.name}, ningún equipo pierde la alimentación normal de la red, pero ${formatList(affectedNames)} quedarían sin respaldo ante un corte.`
      : `Si falla ${eq.name}, ningún equipo pierde la alimentación normal de la red.`
  } else if (lostNormalIds.length === 0) {
    const kwhText = totalCalc.totalKwh > 0 ? ` (${formatKwh(totalCalc.totalKwh)} en el periodo)` : ''
    frase = `Si sale de servicio ${eq.name}, solo se detiene ese equipo${kwhText} y el resto de la tienda sigue con normalidad.`
  } else {
    const withoutBackupText = sinRespaldo.length > 0
      ? `quedan sin energía ${sinRespaldo.length} ${sinRespaldo.length === 1 ? 'equipo' : 'equipos'} (${formatList(sinRespaldo.map((n) => n.name))})`
      : 'ningún circuito queda totalmente sin energía'
    const backupText = conservanRespaldo.length > 0
      ? `; conservan respaldo del grupo electrógeno ${formatList(conservanRespaldo.map((n) => n.name))} (${formatKwh(backupCalc.totalKwh)})`
      : ', sin respaldo de generador'
    const kwhText = totalCalc.totalKwh > 0 ? `. En total hay ${formatKwh(totalCalc.totalKwh)} medidos en juego en el periodo` : ''
    frase = `Si falla ${eq.name}, ${withoutBackupText}${backupText}${kwhText}.`
  }

  return {
    mode: 'outage',
    ok: true,
    equipo: info,
    pierdenAlimentacionNormal,
    sinRespaldo,
    conservanRespaldo,
    ...(lostBackupIds.length > 0 ? { pierdenRespaldo } : {}),
    kwhEnJuego: totalCalc.totalKwh,
    kwhSinRespaldo: noBackupCalc.totalKwh,
    kwhConRespaldo: backupCalc.totalKwh,
    baseCalculoKwh: totalCalc.baseIds,
    frase,
    nodos: [...highlightSet],
    aristas,
  }
}

function inspectMeters(data: Dataset, index: TopologyIndex, equipment?: string): CircuitResult {
  const query = equipment?.trim() ?? ''
  let scopeIds: Set<string> | null = null
  let scopedEquipment: CircuitNodeInfo | undefined

  if (query && !WHOLE_SITE_ALIASES.has(fold(query))) {
    const resolved = resolveOrError(data, 'meters', query)
    if ('result' in resolved) return resolved.result
    scopedEquipment = nodeInfo(data, index.byId, resolved.eq.id)
    scopeIds = new Set([resolved.eq.id, ...bfsDescendants(index.childrenOf, resolved.eq.id)])
  }

  const inScope = (id: string) => scopeIds === null || scopeIds.has(id)
  const scopedList = data.catalog.equipment.filter((eq) => inScope(eq.id))
  const measuredList = scopedList.filter((eq) => eq.measured)
  const unmeasuredList = scopedList.filter((eq) => !eq.measured)

  const cabeceras = MAIN_FEED_ORDER
    .filter((id) => index.byId.has(id) && inScope(id) && index.byId.get(id)!.measured)
    .map((id) => nodeInfo(data, index.byId, id))

  const placed = new Set<string>()
  const medidosPorTablero: MeterBoardGroup[] = []

  // Agrupar por los tableros cabecera (cada uno con sus circuitos directos medidos).
  for (const head of cabeceras) {
    const directMeasured = (index.childrenOf.get(head.id) ?? [])
      .filter((cid) => inScope(cid) && index.byId.get(cid)?.measured)
      .map((cid) => nodeInfo(data, index.byId, cid))
    const puntos = [head, ...directMeasured]
    for (const p of puntos) placed.add(p.id)
    medidosPorTablero.push({
      tablero: head,
      etiqueta: head.name,
      esCabecera: true,
      puntos,
    })
  }

  // Transferencias medidas (red normal y lado generador).
  const transferMeasured = measuredList
    .filter((eq) => eq.kind === 'transfer' && !placed.has(eq.id))
    .map((eq) => nodeInfo(data, index.byId, eq.id))
  if (transferMeasured.length > 0) {
    for (const p of transferMeasured) placed.add(p.id)
    medidosPorTablero.push({
      tablero: null,
      etiqueta: 'Transferencia automática (red normal y generador)',
      esCabecera: false,
      puntos: transferMeasured,
    })
  }

  // Otros equipos medidos fuera de las cabeceras anteriores (por ejemplo en consultas parciales).
  const remainingMeasured = measuredList
    .filter((eq) => !placed.has(eq.id))
    .map((eq) => nodeInfo(data, index.byId, eq.id))
  if (remainingMeasured.length > 0) {
    medidosPorTablero.push({
      tablero: scopedEquipment ?? null,
      etiqueta: scopedEquipment ? scopedEquipment.name : 'Otros puntos medidos',
      esCabecera: false,
      puntos: remainingMeasured,
    })
  }

  const noMedidos = unmeasuredList.map((eq) => nodeInfo(data, index.byId, eq.id))

  // Derivados: equipos sin medidor propio cuyo consumo se calcula a partir de sus descendientes medidos.
  const derivados: DerivedNodeInfo[] = []
  for (const eq of unmeasuredList) {
    if (eq.kind === 'generator') {
      // El generador solo entrega energía a través de su llave de transferencia de emergencia.
      const directTransfers = (index.childrenOf.get(eq.id) ?? [])
        .filter((cid) => index.byId.get(cid)?.measured && periodKwh(data, cid) !== null)
      if (directTransfers.length > 0) {
        const kwhCalculado = directTransfers.reduce((acc, cid) => acc + (periodKwh(data, cid) ?? 0), 0)
        derivados.push({
          id: eq.id,
          name: eq.name,
          tipo: KIND_LABEL[eq.kind],
          kind: eq.kind,
          kwhCalculado,
          basadoEn: directTransfers,
        })
      }
      continue
    }

    const descendants = bfsDescendants(index.childrenOf, eq.id)
    const { totalKwh, baseIds } = sumKwhNoDoubleCount(data, index, descendants)
    if (baseIds.length > 0) {
      derivados.push({
        id: eq.id,
        name: eq.name,
        tipo: KIND_LABEL[eq.kind],
        kind: eq.kind,
        kwhCalculado: totalKwh,
        basadoEn: baseIds,
      })
    }
  }

  const measuredIds = measuredList.map((eq) => eq.id)
  const measuredSet = new Set(measuredIds)
  const aristas = index.edges.filter((edge) => measuredSet.has(edge.from) && measuredSet.has(edge.to))

  const headTotalKwh = cabeceras.reduce((acc, c) => acc + (c.kwhPeriodo ?? 0), 0)
  const scopePrefix = scopedEquipment ? `En ${scopedEquipment.name}` : 'En la tienda'
  const headText = cabeceras.length > 0
    ? ` Las ${cabeceras.length} cabeceras que suman el consumo medido son ${formatList(cabeceras.map((c) => c.name))}${headTotalKwh > 0 ? ` (${formatKwh(headTotalKwh)})` : ''}.`
    : ''
  const unmeasuredText = noMedidos.length > 0
    ? ` Quedan ${noMedidos.length} sin medidor propio (${formatList(noMedidos.map((n) => n.name))}), cuyos valores se calculan a partir de lo que alimentan.`
    : ' Todos los equipos consultados tienen medidor propio.'

  const frase = `${scopePrefix} hay ${measuredList.length} puntos medidos de ${scopedList.length} equipos.${headText}${unmeasuredText}`

  return {
    mode: 'meters',
    ok: true,
    ...(scopedEquipment ? { equipo: scopedEquipment } : {}),
    totalEquipos: scopedList.length,
    totalMedidos: measuredList.length,
    cabeceras,
    medidosPorTablero,
    noMedidos,
    derivados,
    frase,
    nodos: measuredIds,
    aristas,
  }
}

/**
 * Inspecciona el diagrama unifilar de la tienda en uno de 4 modos:
 * - `children`: hijos directos de un tablero o equipo.
 * - `supply`: ruta(s) de alimentación desde la red (y ruta de respaldo si existe).
 * - `outage`: impacto si falla un nodo (qué pierde alimentación normal, qué conserva respaldo y kWh en juego sin doble conteo).
 * - `meters`: inventario de puntos medidos (agrupados por tablero + cabeceras), no medidos y derivados.
 */
export function inspectCircuit(data: Dataset, mode: CircuitMode, equipment?: string): CircuitResult {
  const index = indexTopology(data)

  if (mode === 'meters') return inspectMeters(data, index, equipment)

  const resolved = resolveOrError(data, mode, equipment)
  if ('result' in resolved) return resolved.result

  switch (mode) {
    case 'children':
      return inspectChildren(data, index, resolved.eq)
    case 'supply':
      return inspectSupply(data, index, resolved.eq)
    case 'outage':
      return inspectOutage(data, index, resolved.eq)
  }
}

export const MAIN_BOARD_IDS = MAIN_FEED_SET
