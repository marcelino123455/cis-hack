import { CanvasTexture, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three'
import { rng } from './palette'

/** Texturas procedurales (canvas). Todas pequeñas y cacheadas: cero assets externos. */

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  return { c, g: c.getContext('2d')! }
}

function tex(c: HTMLCanvasElement, repeat = false, srgb = true) {
  const t = new CanvasTexture(c)
  if (srgb) t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  if (repeat) { t.wrapS = t.wrapT = RepeatWrapping } else { t.wrapS = t.wrapT = ClampToEdgeWrapping }
  return t
}

let _plan: { albedo: CanvasTexture; emissive: CanvasTexture } | null = null
/** Planta de un piso de la tienda: departamentos y pasillos. `emissive` = solo las líneas (para el brillo por consumo). */
export function floorPlanTextures() {
  if (_plan) return _plan
  const w = 1536, h = 1024
  const a = canvas(w, h), e = canvas(w, h)
  a.g.fillStyle = '#10151d'; a.g.fillRect(0, 0, w, h)
  e.g.fillStyle = '#000'; e.g.fillRect(0, 0, w, h)
  const rnd = rng(7)
  const px = (m: number) => (m / 36) * w
  const pz = (m: number) => (m / 24) * h
  // zonas de venta (rectángulos con pasillo entre ellos)
  const zones: [number, number, number, number][] = []
  const cols = [-17, -11, -5, 1, 7, 13, 17]
  const rows = [-11, -4, 3, 7, 11]
  for (let i = 0; i < cols.length - 1; i++) {
    for (let j = 0; j < rows.length - 1; j++) {
      const x0 = cols[i] + 0.9, x1 = cols[i + 1] - 0.9, z0 = rows[j] + 0.9, z1 = rows[j + 1] - 0.9
      if (x1 - x0 < 1.5 || z1 - z0 < 1.2) continue
      zones.push([x0, z0, x1, z1])
    }
  }
  for (const [x0, z0, x1, z1] of zones) {
    const X0 = px(x0 + 18), Y0 = pz(z0 + 12), X1 = px(x1 + 18), Y1 = pz(z1 + 12)
    const wash = 0.05 + rnd() * 0.08
    e.g.fillStyle = `rgba(255,255,255,${wash})`
    e.g.fillRect(X0, Y0, X1 - X0, Y1 - Y0)
    a.g.fillStyle = '#161d27'
    a.g.fillRect(X0, Y0, X1 - X0, Y1 - Y0)
    e.g.strokeStyle = 'rgba(255,255,255,0.85)'; e.g.lineWidth = 2.5
    e.g.strokeRect(X0, Y0, X1 - X0, Y1 - Y0)
    a.g.strokeStyle = '#2e3a4c'; a.g.lineWidth = 2.5
    a.g.strokeRect(X0, Y0, X1 - X0, Y1 - Y0)
    // gôndolas interiores
    e.g.strokeStyle = 'rgba(255,255,255,0.35)'; e.g.lineWidth = 1.5
    const n = 2 + Math.floor(rnd() * 3)
    for (let k = 1; k <= n; k++) {
      const yy = Y0 + ((Y1 - Y0) * k) / (n + 1)
      e.g.beginPath(); e.g.moveTo(X0 + 14, yy); e.g.lineTo(X1 - 14, yy); e.g.stroke()
    }
  }
  // perímetro
  e.g.strokeStyle = 'rgba(255,255,255,0.9)'; e.g.lineWidth = 5
  e.g.strokeRect(px(0.4), pz(0.4), w - px(0.8), h - pz(0.8))
  a.g.strokeStyle = '#3a475a'; a.g.lineWidth = 5
  a.g.strokeRect(px(0.4), pz(0.4), w - px(0.8), h - pz(0.8))
  _plan = { albedo: tex(a.c), emissive: tex(e.c) }
  return _plan
}

let _grille: CanvasTexture | null = null
/** Rejilla circular de un ventilador (alfa): aros concéntricos y radios. */
export function grilleTexture() {
  if (_grille) return _grille
  const s = 256
  const { c, g } = canvas(s, s)
  g.clearRect(0, 0, s, s)
  g.strokeStyle = 'rgba(210,222,240,0.95)'
  g.lineWidth = 3
  for (const r of [120, 92, 64, 38]) { g.beginPath(); g.arc(s / 2, s / 2, r, 0, Math.PI * 2); g.stroke() }
  g.lineWidth = 2.2
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    g.beginPath(); g.moveTo(s / 2 + Math.cos(a) * 14, s / 2 + Math.sin(a) * 14); g.lineTo(s / 2 + Math.cos(a) * 124, s / 2 + Math.sin(a) * 124); g.stroke()
  }
  g.beginPath(); g.arc(s / 2, s / 2, 124, 0, Math.PI * 2); g.lineWidth = 6; g.stroke()
  _grille = tex(c)
  return _grille
}

let _radial: CanvasTexture | null = null
/** Degradado radial (blanco al centro → negro en el borde) para desvanecer el suelo. */
export function radialAlphaTexture() {
  if (_radial) return _radial
  const s = 256
  const { c, g } = canvas(s, s)
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, '#fff'); gr.addColorStop(0.85, '#222'); gr.addColorStop(1, '#000')
  g.fillStyle = gr; g.fillRect(0, 0, s, s)
  _radial = tex(c, false, false)
  return _radial
}

let _win: CanvasTexture | null = null
/** Ventanas de edificios vecinos (emisivo): la mayoría apagadas, algunas encendidas. */
export function windowsTexture() {
  if (_win) return _win
  const w = 256, h = 256
  const { c, g } = canvas(w, h)
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h)
  const rnd = rng(11)
  for (let y = 6; y < h - 6; y += 16) {
    for (let x = 6; x < w - 6; x += 14) {
      const r = rnd()
      if (r < 0.11) {
        const warm = rnd() < 0.7
        g.fillStyle = warm ? `rgba(255,214,150,${0.45 + rnd() * 0.5})` : `rgba(170,205,255,${0.4 + rnd() * 0.4})`
        g.fillRect(x, y, 8, 9)
      } else if (r < 0.6) {
        g.fillStyle = 'rgba(120,150,200,0.10)'
        g.fillRect(x, y, 8, 9)
      }
    }
  }
  _win = tex(c, true)
  return _win
}

let _roof: CanvasTexture | null = null
/** Azotea: paneles de impermeabilizante con juntas finas. */
export function roofTexture() {
  if (_roof) return _roof
  const s = 512
  const { c, g } = canvas(s, s)
  g.fillStyle = '#242c37'; g.fillRect(0, 0, s, s)
  g.strokeStyle = '#3a4554'; g.lineWidth = 2
  for (let i = 0; i <= 4; i++) {
    const p = (i / 4) * s
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.stroke()
    g.beginPath(); g.moveTo(0, p); g.lineTo(s, p); g.stroke()
  }
  _roof = tex(c, true)
  return _roof
}

let _vgrad: CanvasTexture | null = null
/** Degradado vertical (alfa): intenso arriba, tenue abajo — para volúmenes de luz de cada piso. */
export function verticalGradientTexture() {
  if (_vgrad) return _vgrad
  const { c, g } = canvas(4, 128)
  const gr = g.createLinearGradient(0, 0, 0, 128)
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.55, '#888'); gr.addColorStop(1, '#222')
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128)
  _vgrad = tex(c, false, false)
  return _vgrad
}

let _fence: CanvasTexture | null = null
/** Malla ciclónica (alfa) para el cerco del patio. */
export function fenceTexture() {
  if (_fence) return _fence
  const s = 128
  const { c, g } = canvas(s, s)
  g.clearRect(0, 0, s, s)
  g.strokeStyle = 'rgba(190,205,225,0.75)'; g.lineWidth = 3
  for (let i = -s; i < s * 2; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke()
    g.beginPath(); g.moveTo(i + s, 0); g.lineTo(i, s); g.stroke()
  }
  _fence = tex(c, true)
  return _fence
}

let _fins: CanvasTexture | null = null
/** Aletas de serpentín / radiador (franjas finas horizontales). */
export function finsTexture() {
  if (_fins) return _fins
  const { c, g } = canvas(64, 64)
  g.fillStyle = '#1c2633'; g.fillRect(0, 0, 64, 64)
  g.fillStyle = '#34465c'
  for (let y = 0; y < 64; y += 4) g.fillRect(0, y, 64, 2)
  _fins = tex(c, true)
  return _fins
}

let _facade: CanvasTexture | null = null
/** Fachada diurna de edificios vecinos: muro gris azulado con ventanas oscuras en retícula. */
export function facadeTexture() {
  if (_facade) return _facade
  const w = 256, h = 256
  const { c, g } = canvas(w, h)
  g.fillStyle = '#9aa6b8'; g.fillRect(0, 0, w, h)
  for (let y = 6; y < h - 6; y += 16) {
    for (let x = 6; x < w - 6; x += 14) {
      g.fillStyle = '#4c586c'
      g.fillRect(x, y, 8, 9)
    }
  }
  _facade = tex(c, true)
  return _facade
}
