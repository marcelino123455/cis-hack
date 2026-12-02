import type { JSX } from 'react'
import type { EquipmentKind } from '@shared/types'

interface EquipmentIconProps {
  kind: EquipmentKind
  color: string
  x?: number
  y?: number
}

/**
 * Iconos eléctricos minimalistas dibujados a mano en SVG (caja 18×18)
 * para representar cada tipo de equipo del diagrama unifilar.
 */
export function EquipmentIcon({ kind, color, x = 0, y = 0 }: EquipmentIconProps): JSX.Element {
  return (
    <g
      transform={`translate(${x}, ${y})`}
      stroke={color}
      strokeWidth={1.45}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      {renderKindGlyph(kind, color)}
    </g>
  )
}

function renderKindGlyph(kind: EquipmentKind, color: string): JSX.Element {
  switch (kind) {
    case 'grid':
      // Torre / acometida de media tensión con rayo central
      return (
        <>
          <path d="M9 1.8 6.4 16.2M9 1.8l2.6 14.4" />
          <path d="M4.2 5.4h9.6M5.4 9.5h7.2M6.8 13.4h4.4" />
        </>
      )
    case 'switchgear':
      // Interruptor / celda de llegada
      return (
        <>
          <circle cx={4} cy={9} r={1.6} />
          <circle cx={14} cy={9} r={1.6} />
          <path d="M5.4 8.2 12.6 4.4" />
          <path d="M1.5 9h1M15.5 9h1" />
        </>
      )
    case 'transformer':
      // Símbolo eléctrico clásico de transformador: dos bobinas entrelazadas
      return (
        <>
          <circle cx={6.8} cy={9} r={4.2} />
          <circle cx={11.2} cy={9} r={4.2} />
        </>
      )
    case 'generator':
      // Grupo electrógeno: círculo con onda senoidal
      return (
        <>
          <circle cx={9} cy={9} r={6.4} />
          <path d="M5.4 9c.9-2.2 2.7-2.2 3.6 0s2.7 2.2 3.6 0" />
        </>
      )
    case 'board':
      // Tablero eléctrico con barras y disyuntores
      return (
        <>
          <rect x={2.6} y={2.6} width={12.8} height={12.8} rx={2.2} />
          <path d="M5.5 6.4h7M5.5 9.6h3.2M10.8 9.6h1.7M5.5 12.6h7" />
        </>
      )
    case 'transfer':
      // Conmutador automático de transferencia (2 entradas → 1 salida)
      return (
        <>
          <circle cx={4.2} cy={5.2} r={1.4} />
          <circle cx={4.2} cy={12.8} r={1.4} />
          <circle cx={14} cy={9} r={1.5} />
          <path d="M5.6 5.6 12.5 8.5" />
          <path d="M5.6 12.4 9.2 10.9" strokeDasharray="2 2" opacity={0.55} />
        </>
      )
    case 'lighting':
      // Luminaria / foco
      return (
        <>
          <path d="M6.4 12.4h5.2M7.2 14.8h3.6" />
          <path d="M6.4 10.6c-1.4-1-2.2-2.5-2.2-4.2a4.8 4.8 0 1 1 9.6 0c0 1.7-.8 3.2-2.2 4.2-.4.3-.6.8-.6 1.3v.5H7v-.5c0-.5-.2-1-.6-1.3Z" />
        </>
      )
    case 'chiller':
      // Enfriador de agua: cristal de frío
      return (
        <>
          <path d="M9 2.2v13.6M3.1 5.6l11.8 6.8M14.9 5.6 3.1 12.4" />
          <path d="M7.3 3.6 9 5.2l1.7-1.6M7.3 14.4 9 12.8l1.7 1.6" />
        </>
      )
    case 'pump':
      // Bomba hidráulica: círculo con impulsor direccional
      return (
        <>
          <circle cx={9} cy={9} r={6.1} />
          <path d="M7.2 6.2 12.8 9l-5.6 2.8V6.2Z" fill={color} fillOpacity={0.22} />
        </>
      )
    case 'ahu':
      // Manejadora de aire: carcasa + ondas de flujo de aire
      return (
        <>
          <rect x={2.4} y={3.4} width={13.2} height={11.2} rx={2.2} />
          <path d="M5.2 7.2c1.2-.8 2.4-.8 3.6 0s2.4.8 3.6 0" />
          <path d="M5.2 10.8c1.2-.8 2.4-.8 3.6 0s2.4.8 3.6 0" />
        </>
      )
    case 'ventilation':
      // Ventilación mecánica: aspas giratorias
      return (
        <>
          <circle cx={9} cy={9} r={1.6} />
          <path d="M9 7.4C9 4.5 11.4 2.8 13 4c1.3 1 .2 3.4-2.4 4.1" />
          <path d="M10.4 9.8c2.5 1.4 2.8 4.2 1 5-1.4.6-3.1-1.3-2.6-4.1" />
          <path d="M7.6 9.8C5.1 11.2 2.9 10 3.2 8.2c.3-1.5 2.7-1.8 4.8-.1" />
        </>
      )
    default: {
      const exhaustive: never = kind
      void exhaustive
      return <circle cx={9} cy={9} r={5} />
    }
  }
}
