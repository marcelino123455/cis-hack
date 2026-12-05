/**
 * Arma las láminas de entrega (PDF) desde la plantilla `docs/entrega/laminas.template.html`.
 *
 *   cd server && node --import tsx ../scripts/demo/build-laminas.mts [--out ../entrega-real/laminas] [--img ../entrega-real/img]
 *
 * - Las cifras salen del servidor en ejecución (datos reales con `npm run dev`; muestra con `npm run dev:sample`).
 * - Las capturas (`hero, mapa, atencion, recibo, voz, recomendaciones`) las deja `record.mts` en `entrega-real/img/`.
 * - La salida con datos reales NO se versiona (`entrega-real/` está en .gitignore).
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { OUT, ROOT, chromium, fill, mkdir, readFacts } from './lib.mjs'

const { values: args } = parseArgs({ options: { out: { type: 'string' }, img: { type: 'string' } } })
const out = mkdir(args.out ?? join(OUT, 'laminas'))
const img = args.img ?? join(OUT, 'img')

const facts = await readFacts()
const fuente = facts.dataset === 'processed' ? 'Datos reales de la tienda piloto' : 'Tienda de muestra (datos anonimizados)'
const html = fill(readFileSync(join(ROOT, 'docs/entrega/laminas.template.html'), 'utf8'), { ...facts, fuente } as typeof facts)

cpSync(join(ROOT, 'docs/entrega/fonts'), join(out, 'fonts'), { recursive: true })
mkdir(join(out, 'img'))
for (const name of ['hero', 'mapa', 'atencion', 'recibo', 'voz', 'recomendaciones']) {
  const file = join(img, `${name}.jpg`)
  if (existsSync(file)) cpSync(file, join(out, 'img', `${name}.jpg`))
  else console.warn(`⚠ falta la captura ${name}.jpg`)
}
writeFileSync(join(out, 'laminas.html'), html)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
await page.goto(`file://${join(out, 'laminas.html')}`)
await page.evaluate(() => document.fonts.ready)
await page.pdf({ path: join(out, 'laminas.pdf'), width: '1920px', height: '1080px', printBackground: true, preferCSSPageSize: true })
await browser.close()
console.log(`OK ${join(out, 'laminas.pdf')} (datos: ${facts.dataset})`)
