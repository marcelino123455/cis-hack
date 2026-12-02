/**
 * Contrato de la voz de Vatio (Sol: texto a voz y transcripción en vivo).
 * Lo comparten `server/` (src/voice/*) y `web/` (src/voice/*). Cambios solo ADITIVOS.
 *
 *  GET  /api/voice/status                → VoiceStatus
 *  POST /api/voice/speak { text, voiceId? } → audio/pcm en streaming (PCM16 little-endian mono). La frecuencia viene en
 *                                          la cabecera X-Sample-Rate (hoy 24000). Un error antes del audio responde JSON { error }.
 *  POST /api/voice/transcription-session → TranscriptionSession (token de un solo uso, vence en ~60 s; la web abre el WebSocket
 *                                          directo a Sol y le envía PCM16 mono a 16 kHz. La API key nunca sale del servidor).
 */

export interface VoiceOption {
  id: string
  name: string
  country: string
  gender: 'female' | 'male'
  ageGroup: string
}

export interface VoiceStatus {
  /** Hay clave de Sol y la voz no está apagada (VATIO_VOZ=0). */
  enabled: boolean
  tts: boolean
  stt: boolean
  /** Voz que se usa si la persona no elige otra. */
  voice: VoiceOption | null
  /** Voces de Perú entre las que se puede elegir. */
  voices: VoiceOption[]
  /** Frecuencia del PCM que devuelve /api/voice/speak. */
  sampleRate: number
  /** Por qué no está disponible, en lenguaje llano (se muestra tal cual). */
  reason?: string
  /** Se alcanzó el tope de uso de voz: sigue funcionando el texto, pero Vatio ya no habla. */
  capped?: boolean
}

export interface TranscriptionSession {
  /** wss://… de Sol. */
  url: string
  /** Token de un solo uso (60 s). */
  token: string
  expiresIn: number
  /** Duración máxima de la sesión (s). */
  maxSeconds: number
  sampleRate: 16000
}
