/**
 * Graba la demo de Vatio por escenas (con GPU) y la deja lista para montar con `assemble.mts`.
 *
 *   npm run dev                                   # datos REALES (data/processed) y modelo/voz en vivo
 *   cd server && node --import tsx ../scripts/demo/record.mts [--scenes intro,mapa,...] [--dry] [--allow-sample]
 *
 * - Cada escena se graba en su propio archivo (`entrega-real/escenas/NN-id.mp4`) con su guion de voces (`.cues.json`),
 *   así una toma mala se repite sin volver a grabar todo.
 * - La demo exige datos reales: si `/api/health` dice `sample`, se detiene (usa --allow-sample solo para ensayar).
 * - Mientras graba usa la pantalla completa del monitor: no toques el teclado ni el ratón.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { type Cue, type DemoFacts, type Page, API, OUT, WEB, api, fill, glide, launchBrowser, mkdir, prepareDesk, readFacts, say, sleep, startRecording, synthesize, waitPhase, writeCues } from './lib.mjs'

const { values: args } = parseArgs({ options: { scenes: { type: 'string' }, dry: { type: 'boolean' }, 'allow-sample': { type: 'boolean' } } })

interface Ctx {
  page: Page
  facts: DemoFacts
  cues: Cue[]
  now: () => number
  /** Narra (y espera a que termine). `mic` = además lo «dice» por el micrófono simulado (pregunta a Vatio). */
  narrate: (id: string, template: string, opts?: { mic?: boolean }) => Promise<void>
  /** Narra sin esperar: devuelve la promesa para esperarla después. */
  narrateAsync: (id: string, template: string, opts?: { mic?: boolean }) => Promise<void>
  /** Guarda una captura para las láminas (`entrega-real/img/<name>.jpg`). */
  shot: (name: string, clip?: { x: number; y: number; width: number; height: number }) => Promise<void>
}

interface Scene { id: string; url: string; run: (ctx: Ctx) => Promise<void> }

const card = (t: string, s: string, c = '', f = '') =>
  `file://${join(process.cwd(), '../scripts/demo/cards/card.html')}?${new URLSearchParams({ t, s, c, f })}`

/* ───────────────────────────────────── guion ───────────────────────────────────── */

const SCENES: Scene[] = [
  {
    id: 'intro',
    url: card('Tu tienda, [[en energía]].', 'Una plataforma de analytics con un agente de IA que lee el plano eléctrico, el consumo y los recibos, y le dice a la gerencia qué hacer.',
      'Plano unifilar|4,5 millones de lecturas|Recibos de luz|Agente de IA', 'HACK[CIS] UNI 2026 · Track IA y Energía · Zeia'),
    async run({ narrate }) {
      await sleep(800)
      await narrate('intro', 'Vatio no es un tablero más. Es una plataforma agéntica de analytics: un agente de inteligencia artificial que cruza el plano eléctrico, seis meses de consumo y los recibos de luz, y le explica a la gerencia, sin tecnicismos, dónde se pierde la plata y qué hacer.')
      await sleep(900)
    },
  },
  {
    id: 'mapa',
    url: `${WEB}/`,
    async run({ page, shot, narrateAsync }) {
      await page.waitForSelector('.leaflet-container', { timeout: 30_000 })
      await sleep(2500)
      const say1 = narrateAsync('mapa-1', 'Una cadena de once tiendas. Vatio las ordena por la plata que se puede dejar de perder cada mes. Solo la tienda piloto, Centro Cívico, tiene sus mediciones y recibos reales conectados; las demás muestran cifras de demostración, y así está rotulado.')
      await sleep(5500)
      await glide(page, page.getByRole('button', { name: /Centro C[ií]vico/i }).first(), { click: true })
      await sleep(1800)
      await shot('mapa')
      await say1
      await sleep(900)
      await glide(page, page.getByRole('button', { name: /Ver recomendaciones/i }).first())
      await sleep(3500)
    },
  },
  {
    id: 'edificio',
    url: `${WEB}/?site=centro-civico`,
    async run({ page, narrate, narrateAsync, shot }) {
      await sleep(3500)
      await shot('atencion')
      await shot('hero')
      const say1 = narrateAsync('edificio-1', 'En la tienda piloto, los equipos brillan según lo que gastan. Tres puntos rojos suman {{focosSuma}} de ahorro directo al año, y de ahí salen siete recomendaciones.')
      await sleep(4200)
      await glide(page, page.getByRole('button', { name: /Ver qu[eé] hacer/i }).first())
      await say1
      await sleep(1200)
      await narrate('edificio-2', 'Cada recomendación dice qué pasa, cuánto ahorra, quién lo hace y cómo vamos a comprobar el ahorro. Hasta se copia la orden lista para Operaciones.')
      await sleep(600)
      await page.keyboard.press('Escape')
      await sleep(900)
      const lista = page.getByRole('button', { name: /Recomendaciones/i }).first()
      if (await lista.count()) {
        await glide(page, lista)
        await sleep(1200)
        await shot('recomendaciones', { x: 0, y: 0, width: 472, height: 720 })   // px lógicos (la ventana es de 1280×720 a escala 1,5)
      }
    },
  },
  {
    id: 'voz',
    url: `${WEB}/?site=centro-civico`,
    async run({ page, narrate, shot }) {
      await sleep(2500)
      await narrate('voz-0', 'Y se le puede hablar. Escuchemos a Vatio.')
      await page.keyboard.press('v')
      await waitPhase(page, 'listening', 60_000)
      await sleep(1200)
      // Tres preguntas cortas («en una sola frase»): cada una muestra algo distinto del agente.
      await narrate('voz-q1', 'Vatio, muéstrame en el edificio dónde se pierde más dinero. Respóndeme en una sola frase.', { mic: true })   // cámara + resaltado
      await waitPhase(page, 'speaking', 90_000)
      await waitPhase(page, 'listening', 120_000)
      await sleep(1500)
      await narrate('voz-q2', 'Vatio, muéstrame en un gráfico a qué hora se dispara la potencia. Respóndeme en una sola frase.', { mic: true })   // gráfico como diapositiva
      await waitPhase(page, 'speaking', 90_000)
      await sleep(5500)
      await shot('voz')
      await waitPhase(page, 'listening', 120_000)
      await sleep(1500)
      await narrate('voz-q3', 'Y si falla el transformador dos, ¿qué se apaga? Respóndeme en una sola frase.', { mic: true })   // razona sobre el plano unifilar
      await waitPhase(page, 'speaking', 90_000)
      await waitPhase(page, 'listening', 120_000)
      await sleep(1800)
      await page.keyboard.press('Escape')
      await sleep(1200)
    },
  },
  {
    id: 'tablero',
    url: `${WEB}/bi`,
    async run({ page, narrateAsync, shot }) {
      await sleep(2800)
      await shot('recibo')
      const say1 = narrateAsync('tablero-1', 'El mismo producto, como tablero. De abril a setiembre el recibo pasó de {{reciboAbril}} a {{reciboSetiembre}}, y casi todo es el precio de la energía, no el consumo.')
      await sleep(3000)
      await say1
      await sleep(500)
      await glide(page, page.getByRole('tab', { name: 'Analizador', exact: true }))
      await sleep(900)
      const box = page.locator('textarea[data-bi-input]').first()
      await box.scrollIntoViewIfNeeded()   // el campo queda bajo el pliegue en pantallas de 720 px lógicos
      await sleep(800)
      const say2 = narrateAsync('tablero-2', 'Y se pueden pedir gráficos en español. La inteligencia artificial solo llena una ficha que el servidor valida; nunca escribe código ni consultas.')
      await glide(page, box)
      await page.keyboard.type('compara el consumo de los dos chillers mes a mes', { delay: 55 })
      await page.keyboard.press('Enter')
      await say2
      await sleep(6000)
    },
  },
  {
    id: 'chat',
    url: `${WEB}/?site=centro-civico`,
    async run({ page, narrate, narrateAsync }) {
      await sleep(2500)
      // Sin los carteles del modo atención: el edificio queda limpio al lado del chat.
      const completo = page.getByRole('button', { name: /Ver edificio completo/i }).first()
      if (await completo.count()) { await glide(page, completo); await sleep(900) }
      await glide(page, page.getByRole('button', { name: /Preg[uú]ntale a Vatio/i }).first())
      await sleep(900)
      const say1 = narrateAsync('chat-1', 'Por escrito, el agente decide qué consultar. Por ejemplo, pronosticar el consumo del próximo mes y comprobarlo contra los meses anteriores.')
      const input = page.getByPlaceholder(/Preg[uú]ntale a Vatio/i).last()
      await glide(page, input)
      await page.keyboard.type('¿Cuánto consumiré en octubre?', { delay: 55 })
      await page.keyboard.press('Enter')
      await say1
      await page.waitForFunction(() => document.body.innerText.includes('Ver fuentes'), null, { timeout: 120_000 }).catch(() => undefined)
      await sleep(2500)
      const fuentes = page.getByText(/Ver fuentes/i).first()
      if (await fuentes.count()) await glide(page, fuentes)
      await narrate('chat-2', 'Y cada respuesta muestra las fuentes que consultó.')
      await sleep(1500)
    },
  },
  {
    id: 'cierre',
    url: card('Cada cifra, [[verificada]].', 'Lo que dice el agente se compara con la base de datos; el código es abierto (MIT) y está listo para un piloto con medidores reales de Zeia.',
      'MIT|Datos reales|Voz y texto|Sin conexión también', 'Vatio · HACK[CIS] UNI 2026'),
    async run({ narrate }) {
      await sleep(800)
      await narrate('cierre', 'Cada cifra que dice Vatio se compara con la base de datos: {{verificaciones}}, cero fallas. Código abierto, listo para un piloto con medidores reales de Zeia.')
      await sleep(1500)
    },
  },
]

/* ───────────────────────────────────── ejecución ───────────────────────────────────── */

async function main() {
  const health = await api('/api/health')
  if (health.dataset !== 'processed' && !args['allow-sample']) throw new Error(`El servidor sirve «${health.dataset}». La demo debe grabarse con datos reales (npm run dev).`)
  const facts = await readFacts()
  const only = args.scenes?.split(',')
  const scenes = SCENES.filter((s) => !only || only.includes(s.id))
  console.log(`Datos: ${health.dataset} · modelo: ${health.llm} · voz: ${health.voice} · escenas: ${scenes.map((s) => s.id).join(', ')}`)

  if (args.dry) {
    for (const s of scenes) console.log(`— ${s.id} → ${s.url.slice(0, 90)}`)
    return
  }

  // Sintetiza TODAS las narraciones antes de grabar: así no hay silencios mientras Sol genera la voz.
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  for (const match of source.matchAll(/narrate(?:Async)?\('([^']+)',\s*'((?:[^'\\]|\\.)*)'/g)) {
    await synthesize(match[1], fill(match[2].replace(/\\'/g, "'"), facts))
  }
  console.log('Narraciones listas.')

  const dir = mkdir(join(OUT, 'escenas'))
  const restoreDesk = prepareDesk()
  await sleep(800)
  const { context, page } = await launchBrowser()
  try {
    for (const [index, scene] of SCENES.entries()) {
      if (only && !only.includes(scene.id)) continue
      const file = join(dir, `${String(index).padStart(2, '0')}-${scene.id}.mp4`)
      await page.goto(scene.url, { waitUntil: 'domcontentloaded' })
      await sleep(1500)
      const rec = await startRecording(file)
      await sleep(900)
      const t0 = Date.now()
      const cues: Cue[] = []
      const now = () => (Date.now() - rec.startedAt) / 1000
      const narrateAsync: Ctx['narrateAsync'] = async (id, template, opts) => {
        const text = fill(template, facts)
        const clip = await synthesize(`${scene.id}-${id}`, text)
        const at = now()
        cues.push({ at, end: at + clip.seconds, text, who: opts?.mic ? 'persona' : 'narrador' })
        await say(page, clip, opts?.mic)
      }
      const shot: Ctx['shot'] = async (name, clip) => {
        await page.screenshot({ path: join(mkdir(join(OUT, 'img')), `${name}.jpg`), type: 'jpeg', quality: 90, ...(clip ? { clip } : {}) })
      }
      const ctx: Ctx = { page, facts, cues, now, narrate: narrateAsync, narrateAsync, shot }
      try {
        await scene.run(ctx)
        console.log(`✔ ${scene.id} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
      } catch (error) {
        console.error(`✘ ${scene.id}:`, error instanceof Error ? error.message : error)
        process.exitCode = 1
      } finally {
        await rec.stop()
        writeCues(file.replace(/\.mp4$/, '.cues.json'), cues)
      }
    }
  } finally {
    await context.close()
    restoreDesk()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
