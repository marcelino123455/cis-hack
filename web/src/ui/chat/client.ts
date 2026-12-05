import type { ChatEvent, ChatRequest } from '@shared/types'
import { mockChat } from './mockChat'

export interface StreamChatOptions {
  request: ChatRequest
  signal?: AbortSignal
  onEvent: (event: ChatEvent) => void
}

export class ChatClientError extends Error {
  readonly status?: number
  readonly isNetworkError: boolean

  constructor(message: string, options?: { status?: number; isNetworkError?: boolean }) {
    super(message)
    this.name = 'ChatClientError'
    this.status = options?.status
    this.isNetworkError = options?.isNetworkError ?? false
  }
}

export function isMockChatEnabled(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).has('mockchat')
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError'
}

/**
 * Parsea un bloque SSE (separado por línea en blanco) y extrae el evento JSON.
 * Tolera múltiples líneas `data:` y espacios opcionales tras `data:`.
 */
function parseSseBlock(block: string): ChatEvent | null {
  const lines = block.split('\n')
  const dataLines: string[] = []
  for (const rawLine of lines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('data:')) {
      const value = line.slice(5)
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value)
    }
  }
  if (dataLines.length === 0) return null
  const payload = dataLines.join('\n').trim()
  if (!payload || payload === '[DONE]') return null
  try {
    return JSON.parse(payload) as ChatEvent
  } catch {
    return null
  }
}

function friendlyHttpError(status: number, detail?: string): string {
  if (status === 429) {
    return 'Vatio recibió demasiadas consultas seguidas. Espera unos segundos e intenta de nuevo.'
  }
  if (status === 502 || status === 503 || status === 504 || status === 404) {
    return 'No pudimos conectar con el servicio de Vatio en este momento. Verifica que el servidor esté encendido e intenta de nuevo.'
  }
  if (detail && detail.trim().length > 0 && detail.trim().length < 180) {
    return `Ocurrió un problema al consultar a Vatio (${status}): ${detail.trim()}`
  }
  return `El servidor del asesor devolvió un error inesperado (código ${status}). Intenta de nuevo.`
}

async function runMockStream(
  request: ChatRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  for await (const ev of mockChat(request, signal)) {
    if (signal?.aborted) return
    onEvent(ev)
  }
}

/**
 * Envía `POST /api/chat` y lee el flujo SSE (`text/event-stream`) usando `fetch` + `ReadableStream`.
 * Tolera fragmentos partidos entre chunks y cancelación mediante `AbortSignal`.
 * Si `?mockchat` está activo en la URL, utiliza el generador local `mockChat`.
 */
export async function streamChat({ request, signal, onEvent }: StreamChatOptions): Promise<void> {
  const mockEnabled = isMockChatEnabled()

  if (mockEnabled) {
    try {
      await runMockStream(request, onEvent, signal)
      return
    } catch (err) {
      if (isAbortError(err)) return
      throw new ChatClientError('No se pudo completar la demostración local del chat.')
    }
  }

  let response: Response
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify(request),
      signal,
    })
  } catch (err) {
    if (isAbortError(err)) return
    throw new ChatClientError(
      'No se pudo conectar con el servidor de Vatio. Revisa tu conexión o que el servidor local esté activo.',
      { isNetworkError: true },
    )
  }

  if (!response.ok) {
    let detail: string | undefined
    try {
      const contentType = response.headers.get('content-type') ?? ''
      if (contentType.includes('application/json')) {
        const json = (await response.json()) as { error?: string; message?: string }
        detail = json.error ?? json.message
      } else {
        detail = await response.text()
      }
    } catch {
      detail = undefined
    }
    throw new ChatClientError(friendlyHttpError(response.status, detail), {
      status: response.status,
    })
  }

  if (!response.body) {
    throw new ChatClientError('El servidor respondió sin flujo de datos. Intenta nuevamente.')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (signal?.aborted) return

      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n')

      let separatorIndex = buffer.indexOf('\n\n')
      while (separatorIndex !== -1) {
        const block = buffer.slice(0, separatorIndex)
        buffer = buffer.slice(separatorIndex + 2)
        const event = parseSseBlock(block)
        if (event) {
          onEvent(event)
          if (event.type === 'done') return
        }
        separatorIndex = buffer.indexOf('\n\n')
      }
    }

    // Procesar resto final en caso de cierre sin doble salto de línea
    buffer += decoder.decode().replace(/\r\n/g, '\n')
    if (buffer.trim().length > 0) {
      const event = parseSseBlock(buffer)
      if (event) {
        onEvent(event)
        if (event.type === 'done') return
      }
    }
    if (signal?.aborted) return
    // Un corte de red puede cerrar el flujo sin confirmar que llegó la respuesta completa.
    throw new Error('Cierre del flujo sin confirmación.')
  } catch (err) {
    if (isAbortError(err)) return
    throw new ChatClientError(
      'Se interrumpió la respuesta mientras llegaban los datos. Puedes intentar de nuevo.',
      { isNetworkError: true },
    )
  } finally {
    reader.releaseLock()
  }
}
