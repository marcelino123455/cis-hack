/** Un único AudioContext para toda la voz (reproducción de Vatio y captura del micrófono). */
let ctx: AudioContext | null = null

export function audioContext(): AudioContext {
  if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' })
  return ctx
}

/** Debe llamarse desde un gesto de la persona (clic): los navegadores no dejan sonar antes. */
export async function unlockAudio(): Promise<AudioContext> {
  const c = audioContext()
  if (c.state !== 'running') await c.resume().catch(() => undefined)
  return c
}
