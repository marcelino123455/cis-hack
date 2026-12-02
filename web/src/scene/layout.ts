/**
 * Maqueta de la tienda (metros). Ejes: +x este, +y arriba, +z sur (hacia la cámara por defecto).
 * La silueta es referencial (no son planos), pero conserva proporciones creíbles de una tienda por departamento de 4 pisos.
 */
export type V3 = [number, number, number]

export const W = 36            // ancho (x)
export const D = 24            // fondo (z)
export const H = 4.4           // altura entre pisos
export const SLAB = 0.4        // espesor de losa
export const FLOORS = 4
export const floorY = (n: number) => (n - 1) * H           // cara superior del piso n
export const ceilY = (n: number) => floorY(n) + H - SLAB    // cara inferior de la losa superior
export const ROOF_Y = FLOORS * H                            // cara superior de la losa de azotea (17,6 m)

/** Vacío del atrio central (pisos 2–4) y núcleo de escaleras/ascensores (esquina NE). */
export const ATRIUM = { x0: -9, x1: 1, z0: -2, z1: 6 }
export const CORE = { x0: 11, x1: 18, z0: -11.5, z1: -5 }
export const ANNEX = { x0: 18, x1: 27, z0: -11, z1: -1, h: 4.4 }   // sala de tableros
export const YARD = { x0: 29, x1: 45.5, z0: -12, z1: 7.2 }          // patio de transformadores
export const MACHINE_ROOM = { x0: -17, x1: -5, z0: -11, z1: -4.2, h: 3.6 }
export const POLE: V3 = [43.5, 0, 4.2]

export interface PartSpec {
  /** centro y tamaño de la caja envolvente (para la cámara) */
  c: V3
  s: V3
  /** ancla de la etiqueta flotante */
  label?: V3
  /** vista preferida al volar al equipo (grados) */
  cam?: { az: number; el: number; dist?: number }
}

const part = (c: V3, s: V3, extra: Partial<PartSpec> = {}): PartSpec => ({ c, s, ...extra })

export const PARTS: Record<string, PartSpec> = {
  // Azotea
  'chiller-1': part([9, ROOF_Y + 1.4, 1.8], [8, 2.8, 2.6], { cam: { az: 28, el: 26, dist: 24 } }),
  'chiller-2': part([9, ROOF_Y + 1.4, 7.0], [8, 2.8, 2.6], { cam: { az: 28, el: 26, dist: 24 } }),
  'ahu-1': part([-11.5, ROOF_Y + 1.2, 2.2], [6.4, 2.4, 2.2], { cam: { az: 32, el: 26, dist: 22 } }),
  'ahu-2': part([-11.5, ROOF_Y + 1.2, 7.4], [6.4, 2.4, 2.2], { cam: { az: 32, el: 26, dist: 22 } }),
  ventilation: part([-3.5, ROOF_Y + 0.9, 8.0], [1.9, 1.8, 1.9], { cam: { az: 32, el: 28, dist: 16 } }),
  'pump-primary': part([-13.5, ROOF_Y + 0.7, -7.3], [3.6, 1.4, 1.4], { cam: { az: 12, el: 20, dist: 16 } }),
  'pump-secondary': part([-8.7, ROOF_Y + 0.7, -7.3], [3.6, 1.4, 1.4], { cam: { az: 12, el: 20, dist: 16 } }),
  'hvac-sub': part([-4.3, ROOF_Y + 0.95, -7.6], [0.7, 1.9, 1.4], { cam: { az: 68, el: 22, dist: 13 } }),
  // Patio
  grid: part([POLE[0], 6, POLE[2]], [1.8, 12, 1.8], { label: [POLE[0], 12.6, POLE[2]], cam: { az: 50, el: 20, dist: 40 } }),
  'mv-cell': part([41.6, 1.2, -2], [4.4, 2.4, 1.5], { cam: { az: 25, el: 24, dist: 20 } }),
  'tr-1': part([32.0, 1.4, -2], [3.2, 2.8, 2.1], { cam: { az: 30, el: 24, dist: 20 } }),
  'tr-2': part([36.8, 1.7, -2], [4.4, 3.4, 2.6], { cam: { az: 30, el: 24, dist: 22 } }),
  generator: part([36, 1.3, 3.8], [6, 2.6, 2.4], { cam: { az: 35, el: 24, dist: 22 } }),
  // Sala de tableros
  'tg-tr1': part([20.4, 1.1, -9.9], [2.6, 2.2, 0.9], { cam: { az: 44, el: 13, dist: 15 } }),
  'tg-tr2': part([24.4, 1.1, -9.9], [3.6, 2.2, 0.9], { cam: { az: 44, el: 13, dist: 15 } }),
  'tta-normal': part([19.6, 1.0, -2.3], [1.4, 2.0, 0.8], { cam: { az: 44, el: 13, dist: 15 } }),
  'tta-emergency': part([21.3, 1.0, -2.3], [1.4, 2.0, 0.8], { cam: { az: 44, el: 13, dist: 15 } }),
  tge: part([23.5, 1.0, -2.3], [2.2, 2.0, 0.8], { cam: { az: 28, el: 30, dist: 15 } }),
  'td-fe': part([25.7, 0.95, -2.3], [1.4, 1.9, 0.8], { cam: { az: 44, el: 13, dist: 15 } }),
}
for (let n = 1; n <= FLOORS; n++) {
  PARTS[`light-${n}`] = part([0, floorY(n) - SLAB + H / 2, 0], [W, H, D], {
    label: [W / 2 + 0.8, floorY(n) + H * 0.55, D / 2 + 0.8],
    cam: { az: 30, el: 15, dist: 56 },
  })
}

export interface Pose { target: V3; az: number; el: number; dist: number }

/** Zonas con nombre a las que puede volar la cámara (ángulos en grados). */
export const ZONES: Record<string, Pose> = {
  building: { target: [14, 7, 0], az: 36, el: 26, dist: 114 },
  roof: { target: [0, ROOF_Y + 1.5, 2], az: 30, el: 36, dist: 48 },
  yard: { target: [36, 1.6, -0.5], az: 36, el: 28, dist: 38 },
  'tech-room': { target: [22.5, 1.2, -6], az: 30, el: 30, dist: 30 },
}
for (let n = 1; n <= FLOORS; n++) {
  ZONES[`floor-${n}`] = { target: [0, floorY(n) + H * 0.45, 0], az: 28, el: 13, dist: 62 }
}

/** Pose de la intro (inicio). */
export const INTRO_FROM: Pose = { target: [14, 6, 0], az: -48, el: 9, dist: 150 }

// ───────────────────────── Flujo de energía ─────────────────────────

export interface FlowSpec {
  id: string
  /** equipo cuyo kW define el brillo/velocidad del flujo */
  node: string
  /** equipo cuyo color (rampa) usa el flujo; por defecto = node */
  tint?: string
  pts: V3[]
  radius?: number
  /** tubería de fondo siempre visible (m) — oculta si no hay flujo */
  base?: number
}

export const WIRE_FAR: V3 = [78, 10.6, 16]
export const WIRE_Y = 10.6
const G = 0.14 // altura de los cables a nivel de suelo
const R1x = 15.5, R1z = -3.6 // montante de iluminación
const R2x = 13.0, R2z = -4.4 // montante de aire acondicionado

export function sag(a: V3, b: V3, n = 8, drop = 1.3): V3[] {
  const out: V3[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * drop, a[2] + (b[2] - a[2]) * t])
  }
  return out
}

const roofY = ROOF_Y + 0.14

export const FLOWS: FlowSpec[] = [
  // Red → celda (entra por el poste)
  {
    id: 'grid-in', node: 'grid', radius: 0.075,
    pts: [...sag(WIRE_FAR, [POLE[0], WIRE_Y, POLE[2]], 9, 1.6), [POLE[0], 0.14, POLE[2]], [POLE[0], G, -0.2], [41.6, G, -0.2], [41.6, G, -1.2]],
  },
  // Celda → TR-2 / TR-1
  { id: 'mv-tr2', node: 'tr-2', radius: 0.1, pts: [[41.6, G, -1.2], [41.6, G, 0.2], [36.8, G, 0.2], [36.8, G, -0.9]] },
  { id: 'mv-tr1', node: 'tr-1', radius: 0.09, pts: [[41.6, G, 0.2], [41.6, G, 0.7], [32.0, G, 0.7], [32.0, G, -0.9]] },
  // TR-2 → tablero de aire acondicionado
  { id: 'tr2-tgtr2', node: 'tg-tr2', radius: 0.09, pts: [[36.8, G, -3.3], [36.8, G, -7.6], [24.4, G, -7.6], [24.4, G, -9.4]] },
  // TR-1 → tablero de iluminación y transferencia
  { id: 'tr1-tgtr1', node: 'tg-tr1', radius: 0.09, pts: [[32.0, G, -3.1], [32.0, G, -6.4], [20.4, G, -6.4], [20.4, G, -9.4]] },
  { id: 'tr1-tta', node: 'tta-normal', radius: 0.07, pts: [[30.9, G, -2.0], [28.4, G, -2.0], [28.4, G, -4.0], [19.6, G, -4.0], [19.6, G, -2.8]] },
  { id: 'tta-tge', node: 'tge', radius: 0.06, pts: [[19.9, G, -2.8], [19.9, G, -3.0], [23.5, G, -3.0], [23.5, G, -2.8]] },
  { id: 'tge-tdfe', node: 'td-fe', radius: 0.05, pts: [[24.2, G, -2.8], [24.2, G, -3.5], [25.7, G, -3.5], [25.7, G, -2.8]] },
  // Generador → transferencia (apagado)
  { id: 'gen-tta', node: 'tta-emergency', radius: 0.07, pts: [[33.0, G, 3.8], [29.4, G, 3.8], [29.4, G, 0.9], [21.3, G, 0.9], [21.3, G, -1.8]] },
  // Sala de tableros → montantes del edificio
  { id: 'tgtr1-riser', node: 'tg-tr1', radius: 0.09, pts: [[20.4, G, -9.4], [20.4, G, -6.9], [19.3, G, -6.9], [19.3, G, R1z], [R1x, G, R1z]] },
  { id: 'tgtr2-riser', node: 'tg-tr2', radius: 0.1, pts: [[24.4, G, -9.4], [24.4, G, -5.2], [19.7, G, -5.2], [19.7, G, R2z], [R2x, G, R2z]] },
  // Montantes
  { id: 'riser-light', node: 'tg-tr1', radius: 0.1, pts: [[R1x, G, R1z], [R1x, floorY(4) + 0.14, R1z]] },
  { id: 'riser-hvac', node: 'tg-tr2', radius: 0.12, pts: [[R2x, G, R2z], [R2x, roofY, R2z]] },
]

// Anillo perimetral y ramal por piso (iluminación)
for (let n = 1; n <= FLOORS; n++) {
  const y = floorY(n) + 0.14
  FLOWS.push({
    id: `perim-${n}`, node: `light-${n}`, radius: 0.08,
    pts: [[R1x, y, R1z], [17.3, y, R1z], [17.3, y, 11.3], [-17.3, y, 11.3]],
  })
  FLOWS.push({
    id: `spine-${n}`, node: `light-${n}`, radius: 0.07,
    pts: [[R1x, y, R1z], [R1x, y, 5.2], [-15.5, y, 5.2]],
  })
}

// Azotea: troncal y ramales a cada equipo
FLOWS.push(
  { id: 'roof-trunk', node: 'tg-tr2', radius: 0.1, pts: [[R2x, roofY, R2z], [R2x, roofY, -2.8], [-13.5, roofY, -2.8]] },
  { id: 'roof-ch1', node: 'chiller-1', radius: 0.09, pts: [[9.0, roofY, -2.8], [9.0, roofY, 0.5]] },
  { id: 'roof-ch2', node: 'chiller-2', radius: 0.09, pts: [[14.5, roofY, -2.8], [14.5, roofY, 9.9], [9.0, roofY, 9.9], [9.0, roofY, 8.3]] },
  { id: 'roof-ahu1', node: 'ahu-1', radius: 0.07, pts: [[-11.5, roofY, -2.8], [-11.5, roofY, 1.1]] },
  { id: 'roof-ahu2', node: 'ahu-2', radius: 0.07, pts: [[-5.8, roofY, -2.8], [-5.8, roofY, 9.8], [-11.5, roofY, 9.8], [-11.5, roofY, 8.5]] },
  { id: 'roof-pp', node: 'pump-primary', radius: 0.06, pts: [[-13.5, roofY, -2.8], [-13.5, roofY, -6.5]] },
  { id: 'roof-ps', node: 'pump-secondary', radius: 0.06, pts: [[-8.7, roofY, -2.8], [-8.7, roofY, -6.5]] },
  { id: 'roof-sub', node: 'hvac-sub', radius: 0.06, pts: [[-4.3, roofY, -2.8], [-4.3, roofY, -6.9]] },
  { id: 'roof-vm', node: 'ventilation', radius: 0.06, pts: [[-3.5, roofY, -2.8], [-3.5, roofY, 7.1]] },
)
