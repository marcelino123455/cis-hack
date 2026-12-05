/**
 * Contrato de datos de Vatio.
 * Lo producen `pipeline/` (Python → JSON), lo sirve `server/` (/api/data/*) y lo consume `web/`.
 * Si necesitas cambiar un campo, hazlo de forma ADITIVA (campos opcionales nuevos) y avisa.
 * Moneda: PEN (S/) salvo que se indique. Energía: kWh. Potencia: kW. Todas las horas en hora de Lima (UTC-5).
 */

// ───────────────────────── Catálogo ─────────────────────────

export type EquipmentKind =
  | 'grid' | 'switchgear' | 'transformer' | 'generator' | 'board' | 'transfer'
  | 'lighting' | 'chiller' | 'pump' | 'ahu' | 'ventilation'

export type EquipmentGroup = 'supply' | 'hvac' | 'lighting' | 'emergency'

export type Zone = 'yard' | 'tech-room' | 'roof' | 'floor-1' | 'floor-2' | 'floor-3' | 'floor-4'

export interface Equipment {
  id: string
  name: string            // nombre amigable
  short: string           // etiqueta corta para el 3D
  description: string     // 1 frase, sin jerga
  kind: EquipmentKind
  group: EquipmentGroup
  zone: Zone              // ubicación referencial en la maqueta
  parentId: string | null // padre eléctrico (árbol del unifilar)
  csvPoint: string | null // valor exacto de 'Punto de Medicion' (null si no se mide)
  measured: boolean
  rawUnit: 'MW' | 'kW' | null
  floor?: number
  ratedKva?: number
  ratedKw?: number
}

export interface SiteInfo {
  id: string
  name: string
  type: string
  floors: number
  supplyMV_kV: number
  contractedKw: number
  tariffNote: string
}

export interface Catalog {
  site: SiteInfo
  equipment: Equipment[]
}

// ───────────────────────── Series de tiempo ─────────────────────────

/** Serie horaria por equipo medido. Arrays alineados: índice i = hora (startISO + i horas). null = sin dato. */
export interface HourlyData {
  startISO: string                 // '2026-04-01T00:00:00-05:00'
  hours: number                    // 4392 (183 días)
  /** kW promedio de cada hora. */
  kw: Record<string, (number | null)[]>
  /** kVAr promedio de cada hora (opcional, para análisis de reactivo). */
  kvar?: Record<string, (number | null)[]>
}

/** Perfil de "un día típico" por equipo: 24 valores (kW) para la hora 0..23. */
export interface DayProfile {
  weekday: number[]
  weekend: number[]
  p10: number[]    // banda baja (días laborables)
  p90: number[]    // banda alta
}
export type Profiles = Record<string, DayProfile>

export interface MonthlyPoint {
  kwh: number[]        // por mes (alineado con months)
  peakKw: number[]
  hpKwh: number[]      // horas punta (definición validada contra los recibos)
  hfpKwh: number[]
}
export interface Monthly {
  months: string[]     // ['2026-04', ..., '2026-09']
  points: Record<string, MonthlyPoint>
}

// ───────────────────────── Recibos ─────────────────────────

export interface BillLine {
  concept: string
  quantity?: number
  unit?: string
  unitPrice?: number
  amount: number
  currency: 'USD' | 'PEN'
}
export interface Bill {
  month: string                  // '2026-04'
  file: string
  contractedKwHP: number
  contractedKwHFP: number
  maxDemandHpKw: number
  maxDemandHfpKw: number
  coincidentDemandKw: number
  energyBrgMWh: number
  energyHpMWh: number
  energyHfpMWh: number
  loadFactor: number
  reactiveExcessKvarh: number
  reactiveExcessPEN: number
  totalUSD: number               // 'Total a pagar US$' (energía + potencia)
  totalPEN: number               // 'Total a pagar S/' (peajes y cargos)
  totalAllInPEN: number          // totalPEN + totalUSD*FX  (FX documentado en meta)
  totalAllInExIgvPEN?: number    // igual pero SIN IGV (base de las cifras de ahorro)
  energyPriceUSDperMWh?: number  // precio de la energía facturado ese mes (sube de 39 a 128 entre abril y setiembre)
  priceUnit?: string
  /** Cuándo ocurrió la demanda máxima en HP / HFP y la coincidente ('2026-04-16T19:15:00', hora de Lima). */
  maxDemandHpAt?: string
  maxDemandHfpAt?: string
  coincidentDemandAt?: string
  lines: BillLine[]
  notes?: string[]               // anomalías detectadas (ej. setiembre)
}

// ───────────────────────── Hallazgos ─────────────────────────

export type FindingCategory = 'horarios' | 'demanda' | 'equipos' | 'tarifa' | 'iluminacion' | 'datos'
export type Effort = 'bajo' | 'medio' | 'alto'
export type Confidence = 'alta' | 'media' | 'baja'

export interface Range3 { low: number; base: number; high: number }

export interface FindingChart {
  type: 'hourly-profile'
  /** Cada serie son 24 valores (kW) 0..23h. */
  series: { label: string; values: number[]; kind?: 'now' | 'target' | 'reference' }[]
  highlightHours?: [number, number]   // [inicio, fin) a resaltar
  yLabel?: string
}

export interface Finding {
  id: string
  rank: number                       // 1 = mayor impacto
  title: string                      // ≤ 8 palabras, sin jerga
  headline: string                   // 'Podría ahorrar S/ 18 000 al año'
  explanation: string                // 2–4 frases para un gerente NO técnico
  category: FindingCategory
  equipmentIds: string[]             // ids del catálogo implicados (para iluminar en 3D)
  savings: {
    annualPEN: Range3
    annualKwh?: number
    peakKwReduction?: number
  }
  effort: Effort
  investmentPEN?: { low: number; high: number }
  paybackMonths?: number | null
  confidence: Confidence
  evidence: { label: string; value: string }[]   // datos duros que lo respaldan
  actions: string[]                  // pasos concretos, en lenguaje simple
  assumptions: string[]              // supuestos / límites (honestidad)
  chart?: FindingChart
  calc: { formula: string; inputs: Record<string, number | string> }   // reproducible
}

// ───────────────────────── Resumen ─────────────────────────

export interface Summary {
  site: SiteInfo & { periodStart: string; periodEnd: string; days: number }
  money: {
    avgMonthlyBillPEN: number        // todo incluido (USD convertido), IGV incluido
    annualizedBillPEN: number
    fxPENperUSD: number
    avgPricePerKwhPEN: number        // costo medio todo incluido
    marginalPricePerKwhPEN: number   // lo que se ahorra por kWh evitado (sin cargos fijos)
    pricePerKwPeakPENmonth: number   // lo que cuesta cada kW de demanda máxima al mes
    // opcionales (la tubería los emite; las cifras en PEN van SIN IGV salvo avgMonthlyBillWithIgvPEN)
    avgMonthlyBillWithIgvPEN?: number
    recentMonthlyBillPEN?: number           // promedio jul–set (tras el salto del precio de la energía)
    marginalPricePerKwhPENPreSpike?: number // abril–junio
    marginalPricePerKwhPENLatest?: number   // setiembre
    pricePerKwPeakWithVadPENmonth?: number
    reactivePricePerKvarhPEN?: number
    igvIncluded?: boolean
  }
  energy: {
    totalMeasuredKwh: number         // suma de cabeceras (TG-TR1 + TG-TR2 + TGE)
    avgKw: number
    sharePct: { hvac: number; lighting: number; emergency: number }
    closedHoursPct: number           // % de la energía consumida con la tienda cerrada
    storeOpenHours: [number, number] // horario inferido, p.ej. [10, 22]
    coverageVsBillPct: number        // medido / facturado (≈ 82 %)
    closedHoursPctRecent?: number    // igual, solo jul–set
  }
  demand: {
    contractedKw: number
    maxHpKw: number
    maxHfpKw: number
    contractUsagePct: number         // max(HP,HFP) / contratada
    avgBilledCoincidentKw?: number
  }
  savings: {
    annualPEN: Range3
    findingsCount: number
    pctOfBill: number
    excludesNegotiation?: boolean
    /** Potencial adicional por renegociar el precio de la energía (no incluido en annualPEN). */
    negotiationUpsidePEN?: number
    overlapPEN?: number
  }
  topEquipment: { id: string; kwh: number; pct: number; costPEN: number }[]   // ranking por consumo
  dataQuality: string[]              // avisos legibles (huecos, duplicados, escalas)
}

// ───────────────────────── Topología (unifilar) ─────────────────────────

export interface TopologyNode { id: string; label: string; sublabel?: string; kind: EquipmentKind; level: number; equipmentId: string }
export interface TopologyEdge { from: string; to: string }
export interface Topology { nodes: TopologyNode[]; edges: TopologyEdge[] }

// ───────────────────────── Simulador (what-if) ─────────────────────────

export type SimActionId =
  | 'chiller_late_start'     // arrancar los chillers N horas más tarde
  | 'chiller_early_stop'     // apagarlos N horas antes de cerrar
  | 'lights_off_hours'       // apagar iluminación N horas antes / luces nocturnas
  | 'night_baseload_cut'     // recortar % de la carga nocturna
  | 'peak_shave'             // bajar X kW de demanda máxima
  | 'power_factor_fix'       // eliminar el exceso de reactivo

export interface SimRequest { action: SimActionId; params: Record<string, number> }
export interface SimResult {
  action: SimActionId
  params: Record<string, number>
  annualPEN: number
  annualKwh: number
  peakKwReduction: number
  summary: string                    // texto plano para mostrar
  assumptions: string[]
}

// ───────────────────────── Chat / agente (SSE) ─────────────────────────

/** Acciones que el agente pide a la interfaz (mover cámara, resaltar, abrir hallazgo…). */
export type UiAction =
  | { type: 'focus'; equipmentId: string }
  | { type: 'highlight'; equipmentIds: string[]; label?: string }
  | { type: 'clear_highlight' }
  | { type: 'open_finding'; findingId: string }
  | { type: 'set_hour'; hour: number }
  | { type: 'set_view'; view: 'building' | 'unifilar' }
  /** Cambia el mes que muestra TODA la interfaz ('2026-07'); null = todo el periodo (promedio). */
  | { type: 'set_month'; month: string | null }
  /** Vuela a una zona del edificio (sin seleccionar un equipo): 'building' | 'roof' | 'yard' | 'tech-room' | 'floor-1'… */
  | { type: 'zone'; zone: string }
  /** Vuelve a la vista general: deselecciona, quita resaltados y la tarjeta, y aleja la cámara. */
  | { type: 'overview' }
  /** Pone o pausa el reloj de la maqueta (opcionalmente desde una hora). */
  | { type: 'play'; playing: boolean; fromHour?: number }
  /** Muestra un gráfico del tablero dentro de la respuesta del chat (se puede añadir a «Mi tablero»). */
  | { type: 'chart'; chart: import('./bi.js').BiChart; ref?: string }
  /** Muestra una tarjeta con 1–3 cifras clave mientras Vatio habla. */
  | { type: 'card'; card: VoiceCard }
  | { type: 'clear_card' }
  /** Acerca el mapa a una tienda y, al llegar, pasa a su edificio 3D (`siteId` del catálogo de `shared/sites.ts`). */
  | { type: 'open_site'; siteId: string }
  /** Vuelve al mapa con todas las tiendas; si trae `siteIds`, las resalta (p. ej. «las tres que más pierden»). */
  | { type: 'show_portfolio'; siteIds?: string[] }

/** Tarjeta de cifras clave que acompaña a lo que dice Vatio (valores ya formateados: «S/ 18 450», «5 kW»). */
export interface VoiceCard {
  title: string
  items: { label: string; value: string; tone?: 'save' | 'warn' | 'info' }[]
  note?: string
}

export type ChatEvent =
  | { type: 'text'; delta: string }
  // label legible mientras corre: 'Consultando el perfil del Chiller 1'.
  // source (opcional): QUÉ se consultó, como sustantivo y sin jerga, para «Ver fuentes»: 'Recibos de luz de abril y setiembre'.
  | { type: 'tool_start'; id: string; name: string; label: string; source?: string }
  | { type: 'tool_end'; id: string; ok: boolean }
  | { type: 'ui'; action: UiAction }
  | { type: 'suggestions'; items: string[] }                            // preguntas de seguimiento
  | { type: 'error'; message: string }
  | { type: 'done' }

export interface ChatRequest {
  messages: { role: 'user' | 'assistant'; content: string }[]
  /** Contexto de la UI (qué está viendo la persona). */
  context?: { selectedId?: string | null; activeFindingId?: string | null; hour?: number; view?: 'map' | 'building' | 'unifilar'; month?: string | null; /** Tienda abierta (o en foco en el mapa). */ siteId?: string | null }
  /** Modo conversación por voz: el agente habla en frases cortas, sin formato, y acompaña con acciones en pantalla. */
  voice?: boolean
  /** Cómo llamar a la persona (opcional, solo en modo voz; lo escribe ella misma). */
  userName?: string
}

/** Endpoints servidos por server/:
 *  GET  /api/data/{catalog|hourly|profiles|monthly|bills|findings|summary|topology}
 *  GET  /api/health                      → { ok, llm: 'anthropic' | 'offline', dataset: 'processed' | 'sample' }
 *  POST /api/simulate  (SimRequest)      → SimResult
 *  POST /api/chat      (ChatRequest)     → text/event-stream de ChatEvent (data: <json>\n\n)
 *  Voz (Sol): ver shared/voice.ts → GET /api/voice/status · POST /api/voice/speak · POST /api/voice/transcription-session
 */
