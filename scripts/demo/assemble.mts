/**
 * Une las escenas grabadas por `record.mts` en los dos videos finales:
 *   entrega-real/vatio-demo-con-audio.mp4   → video de la GPU + audio del sistema (narrador y Vatio) en AAC; sin recodificar el video.
 *   entrega-real/vatio-demo-sin-audio.mp4   → sin sonido y con subtítulos quemados (lo que dice el narrador y la pregunta a Vatio).
 *
 *   cd server && node --import tsx ../scripts/demo/assemble.mts [--lag 0.9] [--scenes intro,mapa,...]
 *
 * La versión sin audio escala el video a 1920×960 y deja una banda inferior de 120 px para los subtítulos (así no tapan la interfaz).
 * `--lag` (segundos) corrige la diferencia entre el reloj del guion y el primer cuadro del archivo grabado.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { type Cue, OUT, mkdir } from './lib.mjs'

const { values: args } = parseArgs({ options: { lag: { type: 'string' }, scenes: { type: 'string' } } })
const LAG = Number(args.lag ?? process.env.DEMO_LAG ?? -0.55)
const dir = join(OUT, 'escenas')
const only = args.scenes?.split(',')
const files = readdirSync(dir).filter((f) => /^\d+-.+\.mp4$/.test(f)).sort().filter((f) => !only || only.some((id) => f.includes(`-${id}.mp4`)))
if (!files.length) throw new Error(`No hay escenas en ${dir}. Corre record.mts primero.`)

const run = (cmd: string, argv: string[]) => execFileSync(cmd, argv, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 << 20 }).toString().trim()
const seconds = (file: string) => Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]))

/* ── lista de concatenación y línea de tiempo de subtítulos ── */
let offset = 0
const cues: Cue[] = []
const list: string[] = []
for (const f of files) {
  const file = join(dir, f)
  list.push(`file '${file.replace(/'/g, "'\\''")}'`)
  const cueFile = file.replace(/\.mp4$/, '.cues.json')
  if (existsSync(cueFile)) {
    for (const cue of JSON.parse(readFileSync(cueFile, 'utf8')) as Cue[]) cues.push({ ...cue, at: offset + cue.at - LAG, end: offset + cue.end - LAG })
  }
  offset += seconds(file)
}
const listFile = join(OUT, 'escenas.txt')
writeFileSync(listFile, `${list.join('\n')}\n`)
console.log(`${files.length} escenas · ${offset.toFixed(1)} s`)

/* ── con audio: copia del video de la GPU + AAC ── */
const withAudio = join(OUT, 'vatio-demo-con-audio.mp4')
run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', withAudio])
console.log(`✔ ${withAudio}`)

/* ── sin audio: subtítulos quemados (ASS) y codificación NVENC ── */
const fonts = mkdir(join(OUT, 'fonts'))
const hasFont = existsSync(join(fonts, 'Poppins-SemiBold.ttf'))
if (!hasFont) {
  try {
    run('python3', ['-I', '-c', `
from fontTools.ttLib import TTFont
src='${join(process.cwd(), '..', 'docs/entrega/fonts')}'
for w,n in (('500','Medium'),('600','SemiBold')):
    f=TTFont(f'{src}/poppins-latin-{w}-normal.woff2'); f.flavor=None; f.save('${fonts}/Poppins-'+n+'.ttf')
`])
  } catch { console.warn('⚠ sin fontTools: los subtítulos usarán Noto Sans') }
}
const family = existsSync(join(fonts, 'Poppins-SemiBold.ttf')) ? 'Poppins SemiBold' : 'Noto Sans'

const ts = (t: number) => {
  t = Math.max(0, t)
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`
}
/** Parte un texto en frases cortas y reparte el tiempo por cantidad de letras. */
function chunks(cue: Cue) {
  const parts = cue.text.match(/[^.!?¿]+[.!?]?/g)?.map((p) => p.trim()).filter(Boolean) ?? [cue.text]
  const lines: string[] = []
  for (const part of parts) {
    if (part.length <= 74) { lines.push(part); continue }
    const words = part.split(' '); let line = ''
    for (const w of words) { if ((line + ' ' + w).length > 70) { lines.push(line.trim()); line = w } else line += ` ${w}` }
    if (line.trim()) lines.push(line.trim())
  }
  const total = lines.reduce((n, l) => n + l.length, 0)
  let at = cue.at
  return lines.map((text) => {
    const span = ((cue.end - cue.at) * text.length) / total
    const row = { at, end: at + span, text }
    at += span
    return row
  })
}
const esc = (s: string) => s.replace(/\\/g, '').replace(/[{}]/g, '')
const events: string[] = []
for (const cue of cues) {
  for (const c of chunks(cue)) {
    const style = cue.who === 'persona' ? 'Pregunta' : 'Narrador'
    const text = cue.who === 'persona' ? `Pregunta a Vatio: «${esc(c.text)}»` : esc(c.text)
    events.push(`Dialogue: 0,${ts(c.at)},${ts(c.end)},${style},,0,0,0,,${text}`)
  }
}
const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Narrador,${family},40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,110,110,24,1
Style: Pregunta,${family},40,&H00C4E538,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,110,110,24,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`
const assFile = join(OUT, 'subtitulos.ass')
writeFileSync(assFile, ass)
const silent = join(OUT, 'vatio-demo-sin-audio.mp4')
run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
  '-vf', `scale=1920:960:flags=lanczos,pad=1920:1080:0:0:color=0x141B1F,subtitles=${assFile}:fontsdir=${fonts}`, '-an',
  '-c:v', 'h264_nvenc', '-preset', 'p5', '-cq', '21', '-b:v', '0', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent])
console.log(`✔ ${silent}`)
