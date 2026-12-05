/**
 * Director de una respuesta hablada. Recibe, EN ORDEN, lo que el agente va produciendo (texto y acciones en pantalla) y lo
 * convierte en una línea de tiempo sobre el reloj de audio:
 *
 *   «Claro, vamos al chiller.» ─ [la cámara vuela] ─ «Consume unos 89 kilovatios.» ─ [aparece la tarjeta] ─ …
 *
 * Cada acción se ejecuta justo cuando termina la frase anterior (y por lo tanto cuando empieza la siguiente), de modo que
 * la persona ve moverse la pantalla mientras Vatio explica. Los subtítulos cambian a la vez que el audio.
 */
import type { UiAction } from '@shared/types'
import { createSentenceSplitter, toSpeech, type SentenceSplitter } from '@shared/speech'
import { audioContext } from './audio'
import { fetchUtterance, playUtterance, reserveSilence, speechEndsAt, stopSpeaking, type Utterance } from './speaker'

export interface ConductorOptions {
  voiceId: string | null
  /** Voz silenciada: solo subtítulos y acciones, con un ritmo parecido al de una persona hablando. */
  muted: () => boolean
  onCaption: (text: string) => void
  /** Empieza a sonar (o a mostrarse) la primera frase de la respuesta. */
  onFirstSpeech: () => void
  onAction: (action: UiAction) => void
  /** La voz falló (saldo, límite, red): se sigue en silencio con subtítulos. */
  onVoiceError: (message: string) => void
}

type Item =
  | { kind: 'say'; caption: string; speech: string; utterance: Utterance | null }
  | { kind: 'act'; action: UiAction }

/** Texto de un subtítulo: sin marcas de markdown ni la jerga de lista. */
export function captionOf(sentence: string) {
  return sentence
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`|\*)/g, '')
    .replace(/^\s*(?:[-•]|\d+[.)]|#+)\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Cuánto dura leer un texto en voz alta si no hay audio (≈ 2,7 palabras por segundo). */
const silentSeconds = (text: string) => Math.max(1.1, text.split(/\s+/).length / 2.7)

export function createConductor(options: ConductorOptions) {
  const controller = new AbortController()
  const splitter: SentenceSplitter = createSentenceSplitter()
  const items: Item[] = []
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let wake: (() => void) | null = null
  let closed = false
  let cancelled = false
  let announced = false
  let voiceFailed = false
  let finished!: () => void
  const done = new Promise<void>((resolve) => { finished = resolve })

  const poke = () => { wake?.(); wake = null }
  /** Ejecuta `fn` cuando el reloj de audio llegue a `time`. */
  const at = (time: number, fn: () => void) => {
    const delay = Math.max(0, (time - audioContext().currentTime) * 1000)
    const timer = setTimeout(() => { timers.delete(timer); if (!cancelled) fn() }, delay)
    timers.add(timer)
  }

  const enqueueSentences = (sentences: string[]) => {
    for (const sentence of sentences) {
      const clean = sentence.replace(/<grafico[^>]*>|\[\[?\s*grafico[^\]]*\]\]?/gi, '').trim() // la etiqueta del chat no se lee ni se subtitula
      const speech = toSpeech(clean)
      const caption = captionOf(clean)
      if (!speech || !caption) continue
      const silent = options.muted() || voiceFailed
      items.push({ kind: 'say', caption, speech, utterance: silent ? null : fetchUtterance(speech, options.voiceId, controller.signal) })
    }
    poke()
  }

  async function run() {
    try {
      for (let index = 0; ; index++) {
        while (index >= items.length && !closed && !cancelled) await new Promise<void>((resolve) => { wake = resolve })
        if (cancelled) return
        const item = items[index]
        if (!item) break
        if (item.kind === 'act') {
          at(speechEndsAt(), () => options.onAction(item.action))
          continue
        }
        let slot: { startAt: number; endAt: number } | null = null
        if (item.utterance && !voiceFailed) {
          try {
            slot = await playUtterance(item.utterance, (startAt) => at(startAt, () => show(item.caption)))
          } catch (error) {
            if (cancelled) return
            voiceFailed = true
            options.onVoiceError(error instanceof Error ? error.message : 'La voz no está disponible.')
          }
        }
        if (!slot) {
          const silent = reserveSilence(silentSeconds(item.caption))
          at(silent.startAt, () => show(item.caption))
        }
      }
      // Todo programado: se espera a que termine de sonar lo último.
      const end = speechEndsAt()
      await new Promise<void>((resolve) => at(end, resolve))
    } finally {
      finished()
    }
  }

  const show = (caption: string) => {
    if (!announced) { announced = true; options.onFirstSpeech() }
    options.onCaption(caption)
  }

  void run()

  return {
    /** Fragmento de texto del agente (puede cortar una frase a la mitad). */
    text(delta: string) {
      if (closed || cancelled) return
      enqueueSentences(splitter.push(delta))
    },
    /**
     * El agente terminó una tanda de texto (pasa a consultar herramientas): lo que esté a medias se dice ya.
     * Sin esto, «Claro, vamos al chiller.» esperaría a la siguiente frase, que llega varios segundos después.
     */
    boundary() {
      if (closed || cancelled) return
      enqueueSentences(splitter.flush())
    },
    /** Acción en pantalla del agente: ocurrirá cuando termine lo que ya se programó. */
    action(action: UiAction) {
      if (closed || cancelled) return
      enqueueSentences(splitter.flush())
      items.push({ kind: 'act', action })
      poke()
    },
    /** El agente terminó: se dice lo que quede y se cierra la línea de tiempo. */
    close() {
      if (closed || cancelled) return
      enqueueSentences(splitter.flush())
      closed = true
      poke()
    },
    /** Termina cuando ya sonó todo (o se canceló). */
    finished: done,
    /** Corta todo: voz, subtítulos pendientes y acciones por venir. */
    cancel() {
      if (cancelled) return
      cancelled = true
      controller.abort()
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      for (const item of items) if (item.kind === 'say') item.utterance?.abort()
      stopSpeaking()
      poke()
      finished()
    },
    get cancelled() { return cancelled },
    /** ¿Ya empezó a sonar (o a mostrarse) la primera frase? */
    get spoken() { return announced },
  }
}

export type Conductor = ReturnType<typeof createConductor>
