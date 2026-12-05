/**
 * Evaluación con el modelo REAL de las observaciones del jurado (gasta centavos: ~25 consultas a Haiku).
 * Requiere el servidor corriendo (`npm run dev` o `npx tsx watch src/index.ts` en server/).
 *
 *   cd server && node --import tsx scripts/eval-jurado.ts [--base http://localhost:8787] [--solo texto|voz]
 *
 * Cada caso se prueba con variantes de la pregunta, en texto y en voz. Revisa:
 *  - unifilar: equipos del tablero de aire con su transformador; puntos de medición (incluida la transferencia/generador).
 *  - coherencia: «anomalías» y luego «mes de mayor consumo» → el mes de mayor energía facturada (desde /api/data/bills), sin mezclar kW ni MWh de otra medida.
 *  - comparar meses: explica el porqué con equipos (usa compare_months).
 *  - proyección de setiembre: valor en MWh frente al real del recibo (desde /api/data/bills), con su error; gráfico de proyección.
 *  - anomalías: los hallazgos con su gráfico.
 *  - no condicionar: preguntas libres se responden con datos.
 *  - paridad: texto y voz muestran una cantidad similar de gráficos (diferencia ≤ 1).
 * Sale con código 1 si algún caso falla.
 */
import type { ChatEvent } from '../../shared/types.js'

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const BASE = arg('--base') ?? 'http://localhost:8787'
const ONLY = arg('--solo')

type Mode = 'texto' | 'voz'
interface Run { text: string; tools: string[]; charts: string[]; ui: string[]; error?: string; ms: number }
interface Check { name: string; ok: (r: Run) => boolean }
interface Case { id: string; turns: string[][]; checks: Check[]; minCharts?: number }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ | /g, ' ')
const has = (...words: string[]) => (r: Run) => words.every((w) => norm(r.text).includes(norm(w)))
const any = (...words: string[]) => (r: Run) => words.some((w) => norm(r.text).includes(norm(w)))
const none = (...words: string[]) => (r: Run) => !words.some((w) => norm(r.text).includes(norm(w)))
const used = (tool: string) => (r: Run) => r.tools.includes(tool)
/** Número con separadores opcionales: 242, 242,0, 242.0 */
const num = (re: RegExp) => (r: Run) => re.test(norm(r.text).replace(/(\d)[ .](\d{3})/g, '$1$2'))

async function ask(history: { role: 'user' | 'assistant'; content: string }[], voice: boolean): Promise<Run> {
  const t0 = Date.now()
  const run: Run = { text: '', tools: [], charts: [], ui: [], ms: 0 }
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: history, ...(voice ? { voice: true } : {}) }),
  })
  if (!res.ok || !res.body) { run.error = `HTTP ${res.status}`; return run }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
      if (!line.startsWith('data:')) continue
      const e = JSON.parse(line.slice(5)) as ChatEvent
      if (e.type === 'text') run.text += e.delta
      else if (e.type === 'tool_start') run.tools.push(e.name)
      else if (e.type === 'ui') { run.ui.push(e.action.type); if (e.action.type === 'chart') run.charts.push(e.action.ref ?? '?') }
      else if (e.type === 'error') run.error = e.message
    }
  }
  run.text = run.text.split('[[SEGUIMIENTO]]')[0]
  run.ms = Date.now() - t0
  return run
}

/** MWh esperados desde los recibos que sirve el propio servidor (muestra o datos reales): sin cifras fijas. */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']
const bills = await fetch(`${BASE}/api/data/bills`).then((r) => r.json() as Promise<{ month: string; energyBrgMWh: number }[]>)
const peak = bills.reduce((best, bill) => (bill.energyBrgMWh > best.energyBrgMWh ? bill : best))
const lastBill = bills[bills.length - 1]
/** Acepta el valor entero o con decimales (p. ej. 242 o 242,0) y redondeos al entero vecino: 213,6 → 213 o 214. */
const mwhRe = (value: number) => new RegExp(`(${Math.floor(value)}|${Math.ceil(value)})([,.]\\d+)?\\s*(mwh|megavatios)`)

const CASES: Case[] = [
  {
    id: 'tablero-aire',
    turns: [['¿Qué equipos tengo conectados en el tablero de aire?'], ['¿Qué cuelga del tablero general de aire acondicionado y de qué transformador sale?']],
    checks: [
      { name: 'nombra los 2 chillers', ok: (r) => /chiller(es)? ?1|chiller 1/.test(norm(r.text)) && /chiller(es)? ?2|chiller 2|dos chillers|ambos chillers|chillers 1 y 2/.test(norm(r.text)) },
      { name: 'nombra bombas, UMAs, ventilación y AA1', ok: (r) => [/bomba/, /(uma|manejadora)/, /ventilacion/, /(aa1|subtablero)/].every((re) => re.test(norm(r.text))) },
      { name: 'dice que sale del transformador TR-2', ok: num(/tr-?2|transformador 2/) },
      { name: 'consultó el unifilar', ok: (r) => used('get_installation')(r) || used('inspect_circuit')(r) },
    ],
  },
  {
    id: 'puntos-medicion',
    turns: [['¿Cuáles son los puntos principales de medición según el diagrama unifilar?'], ['¿Dónde están los medidores de la tienda?']],
    checks: [
      { name: 'menciona iluminación, aire y emergencia', ok: (r) => [/iluminacion|luces/, /aire/, /emergencia/].every((re) => re.test(norm(r.text))) },
      { name: 'menciona la transferencia o el generador', ok: any('transferencia', 'generador', 'electrogeno') },
      { name: 'consultó el unifilar', ok: (r) => used('get_installation')(r) || used('inspect_circuit')(r) },
    ],
  },
  {
    id: 'coherencia-anomalias-mes',
    turns: [['¿Qué anomalías has detectado?', '¿Cuál de los meses tuvo mayor consumo?'], ['¿Qué problemas encontraste?', '¿Qué mes consumió más energía?']],
    checks: [
      { name: `el mes mayor es ${MESES[Number(peak.month.slice(5, 7)) - 1]}`, ok: has(MESES[Number(peak.month.slice(5, 7)) - 1]) },
      { name: `cifra ≈ ${peak.energyBrgMWh} MWh`, ok: num(mwhRe(peak.energyBrgMWh)) },
      { name: 'no mezcla kW promedio con la energía facturada', ok: (r) => !/kw (en )?promedio/.test(norm(r.text)) },
    ],
  },
  {
    id: 'comparar-meses',
    turns: [['¿Por qué agosto consumió menos que julio?'], ['Explícame la diferencia de consumo entre julio y agosto']],
    minCharts: 1,
    checks: [
      { name: 'usa compare_months', ok: used('compare_months') },
      { name: 'explica con equipos (chiller)', ok: any('chiller', 'enfriador') },
      { name: 'no dice que no consta el motivo', ok: none('no indican el motivo', 'no consta el motivo', 'no se puede saber') },
    ],
  },
  {
    id: 'proyeccion-setiembre',
    turns: [['Proyecta el consumo de setiembre'], ['¿Cuánto consumiría la tienda en septiembre según la tendencia?']],
    minCharts: 1,
    checks: [
      { name: 'usa forecast_month', ok: used('forecast_month') },
      { name: 'da un valor proyectado en MWh y su error %', ok: (r) => /\d\s*(mwh|megavatios)/.test(norm(r.text)) && /\d\s*(%|por ?ciento)/.test(norm(r.text)) },
      { name: `compara con el real ≈ ${lastBill.energyBrgMWh} MWh (acepta el redondeo)`, ok: num(mwhRe(lastBill.energyBrgMWh)) },
      { name: 'muestra el gráfico de proyección', ok: (r) => r.charts.includes('proyeccion') },
    ],
  },
  {
    id: 'anomalias',
    turns: [['¿Qué anomalías has detectado?'], ['¿Qué oportunidades de ahorro ves en la tienda?']],
    minCharts: 4,
    checks: [
      { name: 'usa list_findings', ok: used('list_findings') },
      { name: 'menciona el pico y la reactiva', ok: (r) => /(pico|potencia|encendidos juntos|a la vez)/.test(norm(r.text)) && /(reactiva|recargo)/.test(norm(r.text)) },
      { name: 'gráficos de hallazgos', ok: (r) => r.charts.filter((c) => !c.startsWith('g')).length >= 4 },
    ],
  },
  {
    id: 'pregunta-libre',
    turns: [['¿Cuánto gastaron las luces del piso 2 los fines de semana de julio?'], ['¿A qué hora consume más el chiller 2 en agosto?']],
    checks: [
      { name: 'responde con datos (consulta herramientas)', ok: (r) => r.tools.some((t) => /query_period|get_profile|get_equipment|compare_equipment|show_chart/.test(t)) },
      { name: 'no condiciona ni se niega', ok: none('no puedo', 'solo puedo', 'preguntas predefinidas', 'unidades de energia') },
    ],
  },
]

async function runCase(c: Case, mode: Mode, variant: number) {
  const history: { role: 'user' | 'assistant'; content: string }[] = []
  let last: Run | null = null
  for (const q of c.turns[variant]) {
    history.push({ role: 'user', content: q })
    last = await ask(history, mode === 'voz')
    history.push({ role: 'assistant', content: last.text || '(sin respuesta)' })
  }
  const r = last!
  const fails = r.error ? [`error: ${r.error}`] : c.checks.filter((k) => !k.ok(r)).map((k) => k.name)
  if (c.minCharts && r.charts.length < c.minCharts) fails.push(`gráficos ${r.charts.length} < ${c.minCharts}`)
  return { id: c.id, mode, variant, fails, charts: r.charts, tools: [...new Set(r.tools)], ms: r.ms, text: r.text }
}

async function pool<T>(jobs: (() => Promise<T>)[], size: number) {
  const out: T[] = []
  let next = 0
  await Promise.all(Array.from({ length: size }, async () => { while (next < jobs.length) { const j = next++; out[j] = await jobs[j]() } }))
  return out
}

const modes: Mode[] = ONLY === 'texto' ? ['texto'] : ONLY === 'voz' ? ['voz'] : ['texto', 'voz']
const jobs = CASES.flatMap((c) => modes.flatMap((m) => c.turns.map((_, v) => () => runCase(c, m, v))))
const results = await pool(jobs, 4)

let failed = 0
for (const r of results) {
  const ok = r.fails.length === 0
  if (!ok) failed++
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${r.id.padEnd(26)} ${r.mode.padEnd(5)} v${r.variant + 1}  gráficos=${r.charts.length} ${(r.ms / 1000).toFixed(1)}s${ok ? '' : `  → ${r.fails.join('; ')}`}`)
}
// Paridad de gráficos texto/voz por caso y variante.
if (modes.length === 2) {
  for (const c of CASES) for (let v = 0; v < c.turns.length; v++) {
    const t = results.find((r) => r.id === c.id && r.mode === 'texto' && r.variant === v)!
    const s = results.find((r) => r.id === c.id && r.mode === 'voz' && r.variant === v)!
    if (Math.abs(t.charts.length - s.charts.length) > 1) {
      failed++
      console.log(`FALLA ${c.id.padEnd(26)} paridad v${v + 1}  texto=${t.charts.length} voz=${s.charts.length}`)
    }
  }
}
if (process.env.EVAL_DUMP) {
  const { writeFileSync } = await import('node:fs')
  writeFileSync(process.env.EVAL_DUMP, JSON.stringify(results, null, 2))
}
console.log(`\n${results.length} corridas, ${failed} fallas`)
process.exit(failed ? 1 : 0)
