import { useEffect } from 'react'
import { Dot, cx } from '../ui/hud/kit'
import { MascotMini } from './Mascot'
import { initVoice, startVoice, stopVoice } from './engine'
import { useVoice } from './voiceStore'

export interface VoiceButtonProps {
  /** En pantallas pequeñas (`sm`), muestra solo el icono. */
  compact?: boolean
}

export function VoiceButton({ compact = false }: VoiceButtonProps) {
  const active = useVoice((s) => s.active)
  const status = useVoice((s) => s.status)

  useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('voicedemo') === '1') return
    void initVoice()
  }, [])

  const unavailable = status !== null && status.enabled === false
  const reason = status?.reason?.trim()

  // Oculto solo si está deshabilitado y no hay una razón útil que explicar
  if (unavailable && !reason) return null

  const handleClick = () => {
    if (unavailable) return
    if (active) stopVoice()
    else void startVoice()
  }

  return (
    <button
      type="button"
      disabled={unavailable}
      onClick={handleClick}
      aria-pressed={active}
      aria-label={unavailable && reason ? reason : active ? 'Terminar conversación por voz con Vatio' : 'Habla con Vatio'}
      title={unavailable && reason ? reason : 'Habla con Vatio'}
      className={cx(
        'hud-pill group relative inline-flex h-full min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap text-[14px] font-semibold tracking-[-0.01em] transition-[transform,background-color,color,box-shadow,opacity] duration-150',
        compact ? 'w-[44px] px-0' : 'px-3',
        unavailable
          ? 'cursor-not-allowed opacity-50 text-ink-3'
          : active
            ? 'bg-volt-fill/15 text-[#0f171b] ring-1 ring-volt/40 active:scale-[0.97]'
            : '[background:var(--gradient-zeia)] text-[#0f171b] hover:brightness-105 active:scale-[0.97]',
      )}
    >
      <span className="relative inline-flex shrink-0 items-center justify-center">
        <MascotMini size={22} active={active} className="transition-transform duration-200 group-hover:scale-105" />
        {active && (
          <span className="absolute -right-0.5 -top-0.5 flex">
            <Dot color="var(--color-volt)" live size={6} />
          </span>
        )}
      </span>
      {!compact ? <span>{active ? 'Salir de voz' : 'Hablar'}</span> : <span className="sr-only">Hablar con Vatio</span>}
    </button>
  )
}
