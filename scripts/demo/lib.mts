/**
 * Utilidades para grabar la demo de Vatio (video con y sin audio) de forma reproducible.
 *
 * Qué hace:
 *  - Abre Chrome a pantalla completa (Playwright, sin barras) con un cursor visible y un micrófono simulado.
 *  - Genera la voz del narrador con Sol (`/api/voice/speak`) y la hace sonar en la página; cuando es una
 *    pregunta para Vatio, además la «dice» por el micrófono simulado: Sol la transcribe y Vatio responde en vivo.
 *  - Graba la pantalla con la GPU (gpu-screen-recorder) y el audio de salida del sistema.
 *  - Toma las cifras de la narración del propio dataset en ejecución: el repo NO contiene cifras reales.
 *
 * Ojo: grabar con `npm run dev` (datos reales de `data/processed`). La salida va a `entrega-real/` (ignorada por git).
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { toSpeech } from '../../shared/speech.js'

const here = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(here, '../..')
export const OUT = process.env.DEMO_OUT ?? join(ROOT, 'entrega-real')
export const WEB = process.env.DEMO_WEB ?? 'http://localhost:5173'
export const API = process.env.DEMO_API ?? 'http://localhost:8787'
export const NARRATOR_VOICE = 'v_rxn2dp15ll2gas' // Sol · «Hombre joven» (Perú); Vatio usa «Mujer adulta»
export const MONITOR = process.env.DEMO_MONITOR ?? 'eDP-2'
export const DEMO_SINK = 'vatio_demo'

const require = createRequire(import.meta.url)
const PLAYWRIGHT = process.env.PLAYWRIGHT_DIR ?? `${process.env.HOME}/.local/share/mise/installs/playwright/latest/node_modules/playwright`
export const { chromium } = require(PLAYWRIGHT) as typeof import('playwright')
export type { BrowserContext, Page } from 'playwright'

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
export const mkdir = (dir: string) => { mkdirSync(dir, { recursive: true }); return dir }

export async function api<T = any>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`)
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`)
  return res.json() as Promise<T>
}

/* ───────────────────────── cifras en vivo (nada de cifras fijas en el repo) ───────────────────────── */

const nbsp = (s: string) => s.replace(/ /g, ' ')
export const miles = (n: number) => nbsp(Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' '))
export const soles = (n: number) => `S/ ${miles(n)}`

export interface DemoFacts {
  dataset: 'processed' | 'sample'
  ahorroAnual: string
  ahorroRango: string
  pctRecibo: string
  focosSuma: string
  reciboAbril: string
  reciboSetiembre: string
  alzaRecibo: string
  precioExplica: string
  vecesPrecio: string
  vecesRecibo: string
  negociacion: string
  energiaMwh: string
  coberturaPct: string
  verificaciones: string
}

export async function readFacts(): Promise<DemoFacts> {
  const [health, summary, findings, bills] = await Promise.all([
    api('/api/health'), api('/api/data/summary'), api('/api/data/findings'), api('/api/data/bills'),
  ])
  const { buildBillBridge } = await import('../../shared/billBridge.js')
  const bridge = buildBillBridge(bills, '2026-04', '2026-09', summary.money.fxPENperUSD)
  const direct = findings.filter((f: any) => f.id !== 'energy-price-spike' && f.savings.annualPEN.base > 0)
    .sort((a: any, b: any) => b.savings.annualPEN.base - a.savings.annualPEN.base)
  const first = bills[0], last = bills[bills.length - 1]
  if (!bridge) throw new Error('No se pudo construir el puente del recibo (abril → setiembre)')
  return {
    dataset: health.dataset,
    ahorroAnual: soles(summary.savings.annualPEN.base),
    ahorroRango: `entre ${soles(summary.savings.annualPEN.low)} y ${soles(summary.savings.annualPEN.high)}`,
    pctRecibo: `${String(summary.savings.pctOfBill).replace('.', ',')} %`,
    focosSuma: soles(direct.slice(0, 3).reduce((n: number, f: any) => n + f.savings.annualPEN.base, 0)),
    reciboAbril: soles(bridge.fromPEN),
    reciboSetiembre: soles(bridge.toPEN),
    alzaRecibo: soles(bridge.deltaPEN),
    precioExplica: soles(bridge.steps[1].deltaPEN),
    vecesPrecio: (last.energyPriceUSDperMWh / first.energyPriceUSDperMWh).toFixed(1).replace('.', ','),
    vecesRecibo: (bridge.ratio ?? 1).toFixed(1).replace('.', ','),
    negociacion: `hasta S/ ${Math.round(summary.savings.negotiationUpsidePEN / 1000)} mil`,
    energiaMwh: `${(summary.energy.totalMeasuredKwh / 1000).toLocaleString('es-PE', { maximumFractionDigits: 0 })} MWh`,
    coberturaPct: `${Math.round(summary.energy.coverageVsBillPct)} %`,
    verificaciones: countChecks(),
  }
}

/** Corre la verificación de cifras (SQL independiente vs API y herramientas) y devuelve «1 041 comprobaciones, 0 fallas». */
function countChecks(): string {
  try {
    const out = execFileSync('node', ['--import', 'tsx', 'scripts/verify-figures.ts', '--dir', '../data/processed'], { cwd: join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 64 << 20 })
    const m = /(\d+) OK · (\d+) FALLA/.exec(out)
    if (!m) return 'cientos de comprobaciones'
    if (m[2] !== '0') throw new Error(`verify-figures reporta ${m[2]} FALLA: corrige antes de grabar`)
    return `${miles(Number(m[1]))} comprobaciones`
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('verify-figures')) throw error
    return 'cientos de comprobaciones'
  }
}

/** Sustituye `{{clave}}` por la cifra en vivo. */
export function fill(template: string, facts: DemoFacts): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => {
    const value = (facts as unknown as Record<string, string>)[key]
    if (value === undefined) throw new Error(`Falta la cifra «${key}» en la narración`)
    return value
  })
}

/* ───────────────────────── voz del narrador (Sol) ───────────────────────── */

export interface Clip { id: string; text: string; wav: string; seconds: number }

export async function synthesize(id: string, text: string, voiceId = NARRATOR_VOICE): Promise<Clip> {
  const dir = mkdir(join(OUT, 'narracion'))
  const spoken = toSpeech(text)
  const key = createHash('sha1').update(`${voiceId}|${spoken}`).digest('hex').slice(0, 10)
  const wav = join(dir, `${key}.wav`)
  if (!existsSync(wav)) {
    const res = await fetch(`${API}/api/voice/speak`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: spoken, voiceId }),
    })
    if (!res.ok) throw new Error(`Sol no respondió (${res.status}): ${await res.text().catch(() => '')}`)
    const pcm = join(dir, `${key}.pcm`)
    writeFileSync(pcm, Buffer.from(await res.arrayBuffer()))
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcm, wav])
  }
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav]).toString().trim())
  return { id, text, wav, seconds }
}

/* ───────────────────────── página: cursor visible + micrófono simulado ───────────────────────── */

const PAGE_INIT = `
(() => {
  if (window.__vatioDemo) return
  window.__vatioDemo = true
  // Cursor visible y clics con onda (el puntero real del sistema no se mueve con Playwright).
  const css = document.createElement('style')
  css.textContent = \`
    /* El puntero real del sistema queda quieto y se vería en el video: se oculta y se dibuja el de la demo. */
    html,body,*{cursor:none!important}
    #__cursor{position:fixed;left:0;top:0;width:26px;height:26px;margin:-4px 0 0 -4px;z-index:2147483647;pointer-events:none;opacity:0;
      transition:transform .04s linear;will-change:transform}
    #__cursor svg{filter:drop-shadow(0 2px 3px rgba(15,23,27,.45))}
    .__ripple{position:fixed;z-index:2147483646;pointer-events:none;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;
      border:3px solid #00b7d7;animation:__r .55s ease-out forwards}
    @keyframes __r{to{transform:scale(5);opacity:0}}\`
  const mount = () => {
    document.head.appendChild(css)
    const c = document.createElement('div'); c.id = '__cursor'
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M3 2l7.2 18 2.6-7.4L20 10 3 2z" fill="#fff" stroke="#1f292e" stroke-width="1.6" stroke-linejoin="round"/></svg>'
    document.body.appendChild(c)
    addEventListener('mousemove', (e) => { c.style.opacity = '1'; c.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)' }, true)
    addEventListener('mousedown', (e) => {
      const r = document.createElement('div'); r.className = '__ripple'
      r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 700)
    }, true)
  }
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount)

  // Micrófono simulado: lo que el narrador «pregunta» llega a Vatio como si fuera la voz de la persona.
  let ctx, dest
  const audio = () => {
    if (!ctx) { ctx = new AudioContext({ sampleRate: 24000 }); dest = ctx.createMediaStreamDestination() }
    if (ctx.state !== 'running') ctx.resume()
    return { ctx, dest }
  }
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (constraints && constraints.audio) return audio().dest.stream
    return real(constraints)
  }
  // Reproduce un WAV (base64). toMic=true → también por el micrófono simulado. Devuelve cuando termina.
  window.__say = async (b64, toMic) => {
    const { ctx, dest } = audio()
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))
    const buf = await ctx.decodeAudioData(bytes.buffer)
    const src = ctx.createBufferSource(); src.buffer = buf
    if (toMic) src.connect(dest)
    src.connect(ctx.destination)
    await new Promise((done) => { src.onended = done; src.start() })
  }
})()
`

/**
 * Prepara el escritorio para grabar sin molestar: va a un workspace de Hyprland vacío (para que el navegador de la demo no se
 * mezcle con las ventanas de la persona) y crea un sumidero de audio virtual (`vatio_demo`): lo que suene en la demo se graba
 * limpio y no se mezcla con otras aplicaciones (música, videos). Devuelve la función que lo deja todo como estaba.
 */
export function prepareDesk(): () => void {
  const tryRun = (cmd: string, argv: string[]) => { try { return execFileSync(cmd, argv, { encoding: 'utf8' }).trim() } catch { return '' } }
  // Hyprland ≥ 0.55 usa la API lua (`hl.dsp.*`) en lugar de los dispatchers de texto.
  const dispatch = (code: string) => tryRun('hyprctl', ['dispatch', code])
  let restoreWorkspace = () => {}
  const active = tryRun('hyprctl', ['activeworkspace', '-j'])
  if (active) {
    const originalId = JSON.parse(active).id as number
    const used = new Set((JSON.parse(tryRun('hyprctl', ['workspaces', '-j']) || '[]') as { id: number; windows: number }[]).filter((w) => w.windows > 0).map((w) => w.id))
    const free = [9, 8, 7, 6, 5, 10].find((id) => !used.has(id)) ?? 9
    dispatch(`hl.dsp.focus({ workspace = ${free} })`)
    restoreWorkspace = () => { dispatch(`hl.dsp.focus({ workspace = ${originalId} })`) }
  }
  // El puntero real del sistema queda quieto en un punto y saldría en el video: se oculta mientras se graba.
  const wasInvisible = /bool:\s*true/.test(tryRun('hyprctl', ['getoption', 'cursor:invisible']))   // ojo: «set: true» no cuenta
  tryRun('hyprctl', ['eval', 'hl.config({ cursor = { invisible = true } })'])
  const moduleId = tryRun('pactl', ['load-module', 'module-null-sink', `sink_name=${DEMO_SINK}`, `sink_properties=device.description=VatioDemo`])
  return () => {
    if (moduleId) tryRun('pactl', ['unload-module', moduleId])
    tryRun('hyprctl', ['eval', `hl.config({ cursor = { invisible = ${wasInvisible} } })`])
    restoreWorkspace()
  }
}

export async function launchBrowser(profile = join(OUT, '.chrome-profile')) {
  mkdir(profile)
  // Sin el globo «¿Traducir esta página?» (aparece sobre la página en español y se vería en el video).
  const prefs = join(mkdir(join(profile, 'Default')), 'Preferences')
  let saved: Record<string, any> = {}
  try { saved = JSON.parse(readFileSync(prefs, 'utf8')) } catch { /* perfil nuevo */ }
  saved.translate = { ...(saved.translate ?? {}), enabled: false }
  saved.translate_blocked_languages = ['es']
  saved.intl = { ...(saved.intl ?? {}), accept_languages: 'es-PE,es', selected_languages: 'es-PE,es' }
  writeFileSync(prefs, JSON.stringify(saved))
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: false, viewport: null, colorScheme: 'light', locale: 'es-PE', timezoneId: 'America/Lima',
    env: { ...process.env, PULSE_SINK: DEMO_SINK } as Record<string, string>,
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--kiosk', '--start-fullscreen', '--window-position=0,0', '--window-size=1920,1080', '--autoplay-policy=no-user-gesture-required',
      '--disable-infobars', '--no-first-run', '--no-default-browser-check', '--lang=es-PE', '--disable-translate', '--disable-features=Translate,TranslateUI,TranslateRecentTarget', '--hide-crash-restore-bubble'],
  })
  await context.addInitScript(PAGE_INIT)
  const page = context.pages()[0] ?? await context.newPage()
  return { context, page }
}

/** Mueve el cursor con suavidad hasta el centro del elemento y hace clic. */
export async function glide(page: import('playwright').Page, locator: import('playwright').Locator, { click = true, steps = 28, pause = 350 } = {}) {
  await locator.first().waitFor({ state: 'visible', timeout: 15_000 })
  const box = await locator.first().boundingBox()
  if (!box) throw new Error('El elemento no tiene caja visible')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps })
  await sleep(pause)
  if (click) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

export async function say(page: import('playwright').Page, clip: Clip, toMic = false) {
  const b64 = readFileSync(clip.wav).toString('base64')
  await page.evaluate(([data, mic]) => (window as any).__say(data, mic), [b64, toMic] as const)
}

/** Espera a que el modo voz esté en una fase (`listening`, `thinking`, `speaking`, `idle`). */
export async function waitPhase(page: import('playwright').Page, phase: string, timeout = 90_000) {
  await page.waitForSelector(`[data-phase="${phase}"]`, { timeout })
}

/* ───────────────────────── grabación por GPU ───────────────────────── */

export interface Recording { stop: () => Promise<string>; file: string; startedAt: number }

export async function startRecording(file: string, { audio = true, fps = 60 } = {}): Promise<Recording> {
  mkdir(dirname(file))
  rmSync(file, { force: true })
  const args = ['-w', MONITOR, '-f', String(fps), '-q', 'very_high', '-c', 'mp4', '-cursor', 'no', ...(audio ? ['-a', `${DEMO_SINK}.monitor`] : []), '-o', file]
  const proc: ChildProcess = spawn('gpu-screen-recorder', args, { stdio: ['ignore', 'ignore', 'inherit'] })
  // El reloj del guion arranca cuando gsr ya está capturando (el archivo aparece y crece): así los subtítulos no dependen de un desfase fijo.
  const limit = Date.now() + 15_000
  while (Date.now() < limit) {
    if (existsSync(file) && statSync(file).size > 0) break
    await sleep(25)
  }
  const startedAt = Date.now()
  return {
    file, startedAt,
    async stop() {
      proc.kill('SIGINT')
      await new Promise((done) => proc.once('exit', done))
      return file
    },
  }
}

/** Línea de tiempo de lo que se dijo, para los subtítulos de la versión sin audio. */
export interface Cue { at: number; end: number; text: string; who: 'narrador' | 'persona' }
export const writeCues = (file: string, cues: Cue[]) => writeFileSync(file, JSON.stringify(cues, null, 1))
