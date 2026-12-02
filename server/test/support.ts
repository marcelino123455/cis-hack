import { join } from 'node:path'
import type { ChatEvent, ChatRequest } from '../../shared/types.js'
import { createDatasetLoader, dataRoot } from '../src/dataset.js'

export const loadSample = createDatasetLoader(join(dataRoot, 'sample'))

export function chatRequest(content: string, context?: ChatRequest['context']): ChatRequest {
  return { messages: [{ role: 'user', content }], context }
}

export function post(body: unknown, signal?: AbortSignal): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
}

export function decodeEvents(sse: string): ChatEvent[] {
  return sse.split('\n\n').filter((block) => block.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)) as ChatEvent)
}
