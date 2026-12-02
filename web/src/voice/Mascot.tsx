import { useEffect, useId, useRef } from 'react'
import { voiceLevel, type VoiceMood, type VoicePhase } from './voiceStore'

export interface MascotProps {
  size?: number
  phase: VoicePhase
  mood: VoiceMood
  /** True cuando Vatio está en reposo esperando un toque para volver a escuchar (`phase === 'idle'` con `micOn`). */
  inviting?: boolean
  className?: string
}

/**
 * Mascota «Vatio»: chispa de vidrio mate en degradado volt con rayito-antena.
 * Los niveles de audio (`voiceLevel.mic` y `voiceLevel.out`) se leen únicamente dentro
 * de `requestAnimationFrame` y se escriben directo en refs SVG (0 re-renders a 60 fps).
 */
export function Mascot({ size = 100, phase, mood, inviting = false, className }: MascotProps) {
  const uid = useId().replace(/:/g, '')

  // Refs mutadas a 60 fps en rAF (nunca en estado de React)
  const speakBounceRef = useRef<SVGGElement>(null)
  const mouthOuterRef = useRef<SVGEllipseElement>(null)
  const mouthInnerRef = useRef<SVGEllipseElement>(null)
  const haloInnerRef = useRef<SVGCircleElement>(null)
  const haloOuterRef = useRef<SVGCircleElement>(null)
  const auraCircleRef = useRef<SVGCircleElement>(null)
  const earGlowLRef = useRef<SVGRectElement>(null)
  const earGlowRRef = useRef<SVGRectElement>(null)
  const waveLRef = useRef<SVGGElement>(null)
  const waveRRef = useRef<SVGGElement>(null)
  const sparksRef = useRef<SVGGElement>(null)
  const leftLidRef = useRef<SVGGElement>(null)
  const rightLidRef = useRef<SVGGElement>(null)

  // Parpadeo natural cada 3–5 s sin re-renderizar el componente
  useEffect(() => {
    if (mood === 'happy') return
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let blinkTimer = 0
    let reopenTimer = 0
    const setBlink = (closed: boolean) => {
      const val = closed ? 'true' : 'false'
      leftLidRef.current?.setAttribute('data-blink', val)
      rightLidRef.current?.setAttribute('data-blink', val)
    }

    const schedule = () => {
      const delay = 2900 + Math.random() * 2300
      blinkTimer = window.setTimeout(() => {
        setBlink(true)
        reopenTimer = window.setTimeout(() => {
          setBlink(false)
          schedule()
        }, 130)
      }, delay)
    }

    schedule()
    return () => {
      window.clearTimeout(blinkTimer)
      window.clearTimeout(reopenTimer)
      setBlink(false)
    }
  }, [mood])

  // Bucle rAF solo cuando escucha o habla; en idle/thinking no corre ningún rAF.
  useEffect(() => {
    const resetRefs = () => {
      if (speakBounceRef.current) speakBounceRef.current.style.transform = ''
      if (mouthOuterRef.current) {
        mouthOuterRef.current.setAttribute('rx', '6.6')
        mouthOuterRef.current.setAttribute('ry', '2.1')
      }
      if (mouthInnerRef.current) {
        mouthInnerRef.current.setAttribute('rx', '3.6')
        mouthInnerRef.current.setAttribute('ry', '0.6')
        mouthInnerRef.current.setAttribute('opacity', '0')
      }
      if (haloInnerRef.current) {
        haloInnerRef.current.setAttribute('r', '49')
        haloInnerRef.current.setAttribute('opacity', phase === 'listening' ? '0.42' : '0')
      }
      if (haloOuterRef.current) {
        haloOuterRef.current.setAttribute('r', '56')
        haloOuterRef.current.setAttribute('opacity', phase === 'listening' ? '0.18' : '0')
      }
      if (auraCircleRef.current) {
        auraCircleRef.current.setAttribute('r', '60')
      }
      if (earGlowLRef.current) earGlowLRef.current.setAttribute('opacity', phase === 'listening' ? '0.95' : '0.32')
      if (earGlowRRef.current) earGlowRRef.current.setAttribute('opacity', phase === 'listening' ? '0.95' : '0.32')
      if (waveLRef.current) {
        waveLRef.current.setAttribute('opacity', phase === 'listening' ? '0.52' : '0')
        waveLRef.current.style.transform = ''
      }
      if (waveRRef.current) {
        waveRRef.current.setAttribute('opacity', phase === 'listening' ? '0.52' : '0')
        waveRRef.current.style.transform = ''
      }
      if (sparksRef.current) {
        sparksRef.current.setAttribute('opacity', '0')
        sparksRef.current.style.transform = 'scale(0.8)'
      }
    }

    resetRefs()

    if (phase !== 'listening' && phase !== 'speaking') return

    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let smoothOut = 0
    let smoothMic = 0
    let sparkBurst = 0
    let t = 0

    const tick = () => {
      t += 0.016
      const rawOut = Math.max(0, Math.min(1, voiceLevel.out))
      const rawMic = Math.max(0, Math.min(1, voiceLevel.mic))

      // Attack rápido, release suave para movimiento orgánico de boca y halo
      smoothOut += (rawOut - smoothOut) * (rawOut > smoothOut ? 0.44 : 0.17)
      smoothMic += (rawMic - smoothMic) * (rawMic > smoothMic ? 0.38 : 0.14)

      if (phase === 'speaking') {
        const level = smoothOut
        if (mouthOuterRef.current) {
          const rx = 6.2 + level * 4.2
          const ry = 1.9 + level * 7.8
          mouthOuterRef.current.setAttribute('rx', rx.toFixed(2))
          mouthOuterRef.current.setAttribute('ry', ry.toFixed(2))
        }
        if (mouthInnerRef.current) {
          const irx = 3.6 + level * 2.5
          const iry = Math.max(0.5, (level - 0.16) * 3.8)
          mouthInnerRef.current.setAttribute('rx', irx.toFixed(2))
          mouthInnerRef.current.setAttribute('ry', iry.toFixed(2))
          mouthInnerRef.current.setAttribute('opacity', level > 0.2 ? Math.min(0.9, (level - 0.16) * 1.45).toFixed(2) : '0')
        }
        if (!reduced && speakBounceRef.current) {
          const ty = -(level * 3.8)
          const sx = 1 + level * 0.03
          const sy = 1 - level * 0.022
          const nod = Math.sin(t * 5.4) * level * 1.6
          speakBounceRef.current.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) rotate(${nod.toFixed(2)}deg) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
        }
        if (!reduced && sparksRef.current) {
          if (rawOut > 0.5) sparkBurst = Math.min(1, sparkBurst + 0.36)
          else sparkBurst *= 0.86
          const show = sparkBurst > 0.06 ? sparkBurst : 0
          sparksRef.current.setAttribute('opacity', show.toFixed(2))
          sparksRef.current.style.transform = `scale(${(0.84 + show * 0.3).toFixed(3)})`
        }
        if (haloInnerRef.current) {
          haloInnerRef.current.setAttribute('r', (50 + level * 6.5).toFixed(2))
          haloInnerRef.current.setAttribute('opacity', (0.18 + level * 0.36).toFixed(2))
        }
        if (haloOuterRef.current) {
          haloOuterRef.current.setAttribute('r', (57 + level * 11).toFixed(2))
          haloOuterRef.current.setAttribute('opacity', (0.06 + level * 0.22).toFixed(2))
        }
        if (auraCircleRef.current) {
          auraCircleRef.current.setAttribute('r', (60 + level * 6).toFixed(2))
        }
      } else if (phase === 'listening') {
        const idleBreath = 0.5 + 0.5 * Math.sin(t * 3.1)
        const level = Math.max(smoothMic, idleBreath * 0.12)
        if (haloInnerRef.current) {
          haloInnerRef.current.setAttribute('r', (49 + level * 9.5).toFixed(2))
          haloInnerRef.current.setAttribute('opacity', (0.34 + level * 0.48).toFixed(2))
        }
        if (haloOuterRef.current) {
          haloOuterRef.current.setAttribute('r', (56 + level * 15.5).toFixed(2))
          haloOuterRef.current.setAttribute('opacity', (0.14 + level * 0.36).toFixed(2))
        }
        if (auraCircleRef.current) {
          auraCircleRef.current.setAttribute('r', (60 + level * 7).toFixed(2))
        }
        const earOp = (0.82 + level * 0.18).toFixed(2)
        if (earGlowLRef.current) earGlowLRef.current.setAttribute('opacity', earOp)
        if (earGlowRRef.current) earGlowRRef.current.setAttribute('opacity', earOp)
        if (waveLRef.current && waveRRef.current) {
          const wOp = (0.45 + level * 0.55).toFixed(2)
          waveLRef.current.setAttribute('opacity', wOp)
          waveRRef.current.setAttribute('opacity', wOp)
          if (!reduced) {
            const dx = (level * 4.5).toFixed(2)
            const sc = (0.96 + level * 0.16).toFixed(3)
            waveLRef.current.style.transform = `translate3d(-${dx}px, 0, 0) scale(${sc})`
            waveRRef.current.style.transform = `translate3d(${dx}px, 0, 0) scale(${sc})`
          }
        }
      }

      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      resetRefs()
    }
  }, [phase])

  const height = Math.round((size * 136) / 128)
  const concerned = mood === 'concerned'
  const happy = mood === 'happy'
  const curious = mood === 'curious'
  const listening = phase === 'listening'
  const speaking = phase === 'speaking'
  const thinking = phase === 'thinking'

  // Halo detrás que cambia con la fase:
  // listening = volt, thinking = azul frío, speaking = volt cálido, idle = volt suave
  const haloColor = thinking
    ? '#4cc9f0'
    : speaking
      ? '#ffe45e'
      : listening
        ? '#c8f33c'
        : '#c8f33c'
  const haloRingColor = thinking
    ? '#7be0ff'
    : speaking
      ? '#ffd84d'
      : '#dcfc62'
  const haloOpacity = listening ? 0.46 : thinking ? 0.52 : speaking ? 0.44 : inviting ? 0.3 : 0.22

  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 128 136"
      fill="none"
      aria-hidden="true"
      className={className ? `vatio-mascot-svg ${className}` : 'vatio-mascot-svg'}
    >
      <defs>
        {/* Degradado volt principal del cuerpo de vidrio mate */}
        <linearGradient id={`body-${uid}`} x1="22" y1="26" x2="104" y2="118" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e8ff78" />
          <stop offset="46%" stopColor="#b8e524" />
          <stop offset="100%" stopColor="#7da80c" />
        </linearGradient>

        {/* Luz suave interior arriba-izquierda (efecto bombilla de vidrio mate) */}
        <radialGradient id={`inner-${uid}`} cx="48" cy="54" r="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fbffe0" stopOpacity="0.68" />
          <stop offset="50%" stopColor="#dcfc62" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#6c8f0a" stopOpacity="0" />
        </radialGradient>

        {/* Sombra interior abajo-derecha para volumen táctil */}
        <radialGradient id={`depth-${uid}`} cx="84" cy="108" r="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#283804" stopOpacity="0.48" />
          <stop offset="55%" stopColor="#3c5206" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#3c5206" stopOpacity="0" />
        </radialGradient>

        {/* Borde luminoso de vidrio: claro arriba-izquierda, profundo abajo-derecha */}
        <linearGradient id={`rim-${uid}`} x1="30" y1="28" x2="96" y2="116" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.72" />
          <stop offset="38%" stopColor="#f0ffad" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#354905" stopOpacity="0.58" />
        </linearGradient>

        {/* Degradado del rayito-antena */}
        <linearGradient id={`bolt-${uid}`} x1="56" y1="4" x2="72" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={thinking ? '#d9f7ff' : speaking ? '#fff59d' : '#f5ffb0'} />
          <stop offset="52%" stopColor={thinking ? '#7be0ff' : speaking ? '#e0ff52' : '#ccf63c'} />
          <stop offset="100%" stopColor={thinking ? '#4cc9f0' : '#96bf16'} />
        </linearGradient>

        {/* Halo ambiental detrás del cuerpo según fase */}
        <radialGradient id={`glow-${uid}`} cx="64" cy="74" r="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={haloColor} stopOpacity={haloOpacity} />
          <stop offset="58%" stopColor={haloColor} stopOpacity={haloOpacity * 0.28} />
          <stop offset="100%" stopColor={haloColor} stopOpacity="0" />
        </radialGradient>

        {/* Mejillas sonrojadas (se intensifican al estar happy) */}
        <radialGradient id={`blush-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={happy ? '#ff7a59' : '#73980c'} stopOpacity={happy ? 0.68 : 0.24} />
          <stop offset="100%" stopColor={happy ? '#ff7a59' : '#73980c'} stopOpacity="0" />
        </radialGradient>

        {/* Sombra de contacto */}
        <radialGradient id={`shadow-${uid}`} cx="64" cy="127" r="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#020406" stopOpacity="0.74" />
          <stop offset="62%" stopColor="#060a0d" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#060a0d" stopOpacity="0" />
        </radialGradient>

        {/* Brillo especular suave arriba-izquierda */}
        <linearGradient id={`spec-${uid}`} x1="30" y1="34" x2="54" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.72" />
          <stop offset="65%" stopColor="#ffffff" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Halo de color detrás (volt escuchar / azul frío pensar / volt cálido hablar) */}
      <circle ref={auraCircleRef} cx="64" cy="74" r="60" fill={`url(#glow-${uid})`} />

      {/* Anillo de invitación suave cuando está en reposo esperando toque */}
      {inviting && phase === 'idle' && (
        <circle
          cx="64"
          cy="74"
          r="50"
          stroke="#c8f33c"
          strokeWidth="1.6"
          className="vatio-mascot-invite-ring"
        />
      )}

      {/* Halo giratorio suave en azul frío cuando está pensando */}
      {thinking && (
        <circle
          cx="64"
          cy="74"
          r="51"
          stroke="#5fd4ff"
          strokeWidth="2.1"
          strokeDasharray="18 13 6 13"
          strokeLinecap="round"
          opacity="0.74"
          className="vatio-mascot-think-ring"
        />
      )}

      {/* Anillos/halos de escucha y voz (controlados por rAF) */}
      <circle
        ref={haloOuterRef}
        cx="64"
        cy="74"
        r="56"
        stroke={haloColor}
        strokeWidth="1.6"
        opacity="0"
      />
      <circle
        ref={haloInnerRef}
        cx="64"
        cy="74"
        r="49"
        stroke={haloRingColor}
        strokeWidth="2.4"
        opacity={listening ? 0.42 : 0}
      />

      {/* Ondas sonoras laterales al escuchar (legibles a 2 m, laten con voiceLevel.mic) */}
      <g
        ref={waveLRef}
        opacity={listening ? 0.52 : 0}
        style={{ transformOrigin: '14px 74px', willChange: 'transform, opacity' }}
      >
        <path d="M11 63 Q4.5 74 11 85" stroke="#dcfc62" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M5 57 Q-3 74 5 91" stroke="#c8f33c" strokeWidth="1.7" strokeLinecap="round" opacity="0.65" />
      </g>
      <g
        ref={waveRRef}
        opacity={listening ? 0.52 : 0}
        style={{ transformOrigin: '114px 74px', willChange: 'transform, opacity' }}
      >
        <path d="M117 63 Q123.5 74 117 85" stroke="#dcfc62" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M123 57 Q131 74 123 91" stroke="#c8f33c" strokeWidth="1.7" strokeLinecap="round" opacity="0.65" />
      </g>

      {/* Sombra de contacto */}
      <ellipse
        cx="64"
        cy="127"
        rx="30"
        ry="5.5"
        fill={`url(#shadow-${uid})`}
        className="vatio-mascot-shadow"
        data-phase={phase}
      />

      {/* Grupo flotante + microgestos de cabeza + rebote por voz + inclinación por mood */}
      <g className="vatio-mascot-float" data-phase={phase}>
        <g ref={speakBounceRef} style={{ transformOrigin: '64px 96px', willChange: 'transform' }}>
          <g className="vatio-mascot-micro" data-phase={phase}>
            <g className="vatio-mascot-tilt" data-mood={mood} data-phase={phase}>
              {/* Enchufes/orejitas laterales (brillan al escuchar o pensar) */}
              <g>
                <rect x="14.5" y="65" width="9.5" height="19" rx="4.75" fill="#121a09" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
                <rect
                  ref={earGlowLRef}
                  x="17.5"
                  y="69"
                  width="3.2"
                  height="11"
                  rx="1.6"
                  fill={thinking ? '#7be0ff' : '#eaff94'}
                  opacity={listening ? 0.95 : thinking ? 0.72 : 0.32}
                />
                <rect x="104" y="65" width="9.5" height="19" rx="4.75" fill="#121a09" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
                <rect
                  ref={earGlowRRef}
                  x="107.3"
                  y="69"
                  width="3.2"
                  height="11"
                  rx="1.6"
                  fill={thinking ? '#7be0ff' : '#eaff94'}
                  opacity={listening ? 0.95 : thinking ? 0.72 : 0.32}
                />
              </g>

              {/* Rayito / antena superior que oscila con vida */}
              <g className="vatio-mascot-bolt" data-phase={phase}>
                <path
                  d="M61.4 31.5 L54.4 18.8 C53.8 17.7 54.6 16.5 55.8 16.6 L62.4 17 L59.6 6.2 C59.3 4.9 60.9 4.1 61.9 5 L75.2 18.2 C76.1 19.1 75.4 20.6 74.2 20.5 L67.4 20.1 L70.4 31.5 Z"
                  fill={`url(#bolt-${uid})`}
                  stroke="rgba(255,255,255,0.52)"
                  strokeWidth="1.05"
                  strokeLinejoin="round"
                />
                {/* Chispas pequeñas en picos de voz (rAF) */}
                <g ref={sparksRef} opacity="0" style={{ transformOrigin: '64px 13px', willChange: 'transform, opacity' }}>
                  <path d="M45 10 L47.4 13.4 L45 16.8 L42.6 13.4 Z" fill="#f6ffb8" />
                  <path d="M83 8 L85.8 11.6 L83 15.2 L80.2 11.6 Z" fill="#ffe66d" />
                  <circle cx="65" cy="1.8" r="2.2" fill="#ffffff" />
                </g>
              </g>

              {/* Cuerpo tipo gota/bombilla redondeada de vidrio mate (más generoso en el viewBox) */}
              <path
                d="M64 28 C85.8 28 107.2 46.8 108.4 74.5 C109.5 99.8 91.6 118 64 118 C36.4 118 18.5 99.8 19.6 74.5 C20.8 46.8 42.2 28 64 28 Z"
                fill={`url(#body-${uid})`}
              />
              <path
                d="M64 28 C85.8 28 107.2 46.8 108.4 74.5 C109.5 99.8 91.6 118 64 118 C36.4 118 18.5 99.8 19.6 74.5 C20.8 46.8 42.2 28 64 28 Z"
                fill={`url(#inner-${uid})`}
              />
              <path
                d="M64 28 C85.8 28 107.2 46.8 108.4 74.5 C109.5 99.8 91.6 118 64 118 C36.4 118 18.5 99.8 19.6 74.5 C20.8 46.8 42.2 28 64 28 Z"
                fill={`url(#depth-${uid})`}
              />
              <path
                d="M64 28.8 C85.3 28.8 106.4 47.2 107.6 74.5 C108.7 99.2 91.1 117.2 64 117.2 C36.9 117.2 19.3 99.2 20.4 74.5 C21.6 47.2 42.7 28.8 64 28.8 Z"
                stroke={`url(#rim-${uid})`}
                strokeWidth="1.6"
              />

              {/* Luz especular suave arriba-izquierda */}
              <path
                d="M31.5 57 C34.4 43.2 44.6 35.2 56.4 33.4 C48.2 39 41.2 47.5 38 59 C36.6 61.3 31 60.2 31.5 57 Z"
                fill={`url(#spec-${uid})`}
              />
              <circle cx="30.5" cy="65.5" r="2.6" fill="#ffffff" opacity="0.46" />
              {/* Sutil reflejo inferior de rebote en vidrio */}
              <path
                d="M46 110.5 Q64 115.5 82 110.5"
                stroke="#e8ff8a"
                strokeWidth="1.6"
                strokeLinecap="round"
                opacity="0.24"
              />

              {/* Mejillas (se sonrojan suavemente en happy) */}
              <ellipse
                cx="35.5"
                cy="84"
                rx={happy ? 9.5 : 7}
                ry={happy ? 5.2 : 3.8}
                fill={`url(#blush-${uid})`}
              />
              <ellipse
                cx="92.5"
                cy="84"
                rx={happy ? 9.5 : 7}
                ry={happy ? 5.2 : 3.8}
                fill={`url(#blush-${uid})`}
              />

              {/* Cejas expresivas según mood/fase */}
              {concerned && !happy && (
                /* Expresión concerned sutil: ceja inclinada tranquila, sin cara de susto */
                <g stroke="#182205" strokeWidth="2.5" strokeLinecap="round" opacity="0.86">
                  <path d="M40 59.5 Q47.5 58 54.5 56" />
                  <path d="M74 58.5 Q81 58.2 87.5 59.5" />
                </g>
              )}
              {curious && !happy && !concerned && (
                <g stroke="#182205" strokeWidth="2.4" strokeLinecap="round" opacity="0.84">
                  <path d="M41.5 59 Q48 58 54.5 59" />
                  <path d="M73 56 Q80 51.8 86.5 55.5" />
                </g>
              )}
              {listening && !happy && !concerned && !curious && (
                <g stroke="#182205" strokeWidth="2.2" strokeLinecap="round" opacity="0.62">
                  <path d="M41 56.5 Q48 53.5 55 56.5" />
                  <path d="M73 56.5 Q80 53.5 87 56.5" />
                </g>
              )}

              {/* Ojos */}
              <g className="vatio-mascot-eyes" data-phase={phase}>
                {happy ? (
                  <g stroke="#0b1104" strokeWidth="4.2" strokeLinecap="round" fill="none">
                    <path d="M39.5 75.5 Q48 64.5 56.5 75.5" />
                    <path d="M71.5 75.5 Q80 64.5 88.5 75.5" />
                  </g>
                ) : (
                  <>
                    {/* Ojo izquierdo */}
                    <g ref={leftLidRef} className="vatio-mascot-eye-lid" data-blink="false">
                      <ellipse cx="48" cy="73" rx={listening ? 7.3 : 6.5} ry={listening ? 9.4 : 8.1} fill="#0b1104" />
                      <circle cx={listening ? 45.4 : 45.6} cy={listening ? 69.2 : 69.8} r={listening ? 2.75 : 2.45} fill="#ffffff" />
                      <circle cx="50.5" cy="76.2" r="1.2" fill="#ffffff" opacity="0.76" />
                    </g>
                    {/* Ojo derecho */}
                    <g ref={rightLidRef} className="vatio-mascot-eye-lid" data-blink="false">
                      <ellipse cx="80" cy="73" rx={listening ? 7.3 : 6.5} ry={listening ? 9.4 : 8.1} fill="#0b1104" />
                      <circle cx={listening ? 77.4 : 77.6} cy={listening ? 69.2 : 69.8} r={listening ? 2.75 : 2.45} fill="#ffffff" />
                      <circle cx="82.5" cy="76.2" r="1.2" fill="#ffffff" opacity="0.76" />
                    </g>
                  </>
                )}
              </g>

              {/* Boca */}
              {speaking ? (
                <g>
                  <ellipse ref={mouthOuterRef} cx="64" cy="90.5" rx="6.6" ry="2.1" fill="#0b1104" />
                  <ellipse ref={mouthInnerRef} cx="64" cy="93.4" rx="3.6" ry="0.6" fill="#82ab14" opacity="0" />
                </g>
              ) : happy ? (
                <g>
                  <path
                    d="M52.5 85.5 Q64 98.5 75.5 85.5 Q64 89 52.5 85.5 Z"
                    fill="#0b1104"
                    stroke="#0b1104"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <path d="M58 90.8 Q64 95 70 90.8" stroke="#7ea614" strokeWidth="2" strokeLinecap="round" />
                </g>
              ) : concerned ? (
                /* Boca serena ligeramente reflexiva (sin gesto de susto) */
                <path d="M58 90.2 Q64 88.6 70 90.2" stroke="#0b1104" strokeWidth="2.8" strokeLinecap="round" />
              ) : thinking ? (
                <path d="M59 89.5 Q64.5 87.6 69.5 89.2" stroke="#0b1104" strokeWidth="2.8" strokeLinecap="round" />
              ) : listening ? (
                <path d="M57.5 88.2 Q64 92.6 70.5 88.2" stroke="#0b1104" strokeWidth="2.9" strokeLinecap="round" />
              ) : (
                <path d="M56.5 87.8 Q64 93.8 71.5 87.8" stroke="#0b1104" strokeWidth="2.9" strokeLinecap="round" />
              )}
            </g>
          </g>
        </g>
      </g>

      {/* Puntitos en azul frío orbitando arriba-derecha cuando está pensando (legibles a 2 m) */}
      {thinking && (
        <g aria-hidden="true">
          <circle cx="98" cy="30" r="3.1" fill="#a8eeff" className="vatio-mascot-orbit-1" />
          <circle cx="109" cy="21" r="3.9" fill="#4cc9f0" className="vatio-mascot-orbit-2" />
          <circle cx="118" cy="32" r="2.7" fill="#7be0ff" className="vatio-mascot-orbit-3" />
        </g>
      )}
    </svg>
  )
}

/**
 * Versión mini (22–28 px) de Vatio para la barra superior: cara volt nítida + rayito.
 */
export function MascotMini({
  size = 24,
  active = false,
  className,
}: {
  size?: number
  active?: boolean
  className?: string
}) {
  const uid = useId().replace(/:/g, '')
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={`mini-${uid}`} x1="7" y1="8" x2="25" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e6ff74" />
          <stop offset="55%" stopColor="#b5e024" />
          <stop offset="100%" stopColor="#85b010" />
        </linearGradient>
      </defs>
      {/* Rayito superior */}
      <path
        d="M15.4 9.2 L13.4 5.5 L15.9 5.6 L14.9 2.1 L19.2 6.3 L16.8 6.2 L17.9 9.2 Z"
        fill="#e8ff8c"
        stroke="#0b1104"
        strokeWidth="0.4"
        strokeLinejoin="round"
      />
      {/* Cuerpo / cara */}
      <path
        d="M16 8.2 C21.8 8.2 26.8 12.6 27 19.2 C27.2 25.1 22.8 29.5 16 29.5 C9.2 29.5 4.8 25.1 5 19.2 C5.2 12.6 10.2 8.2 16 8.2 Z"
        fill={`url(#mini-${uid})`}
        stroke={active ? '#f1ff9e' : 'rgba(255,255,255,0.42)'}
        strokeWidth="0.9"
      />
      {/* Brillo especular */}
      <path d="M9.5 14.5 C10.4 12 12.5 10.6 14.8 10.4" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" opacity="0.62" />
      {/* Ojos */}
      <ellipse cx="12.4" cy="18.6" rx="1.8" ry="2.2" fill="#0b1104" />
      <circle cx="11.8" cy="17.8" r="0.65" fill="#ffffff" />
      <ellipse cx="19.6" cy="18.6" rx="1.8" ry="2.2" fill="#0b1104" />
      <circle cx="19.0" cy="17.8" r="0.65" fill="#ffffff" />
      {/* Sonrisa */}
      {active ? (
        <ellipse cx="16" cy="23.1" rx="2.1" ry="1.4" fill="#0b1104" />
      ) : (
        <path d="M13.6 22.4 Q16 24.4 18.4 22.4" stroke="#0b1104" strokeWidth="1.4" strokeLinecap="round" />
      )}
    </svg>
  )
}
