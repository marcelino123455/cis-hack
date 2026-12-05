import { create } from 'zustand'
import type { BiChart } from '@shared/bi'

export type ToolStatus = 'running' | 'ok' | 'error'

export interface ChatToolChip {
  id: string
  name: string
  label: string
  status: ToolStatus
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  tools: ChatToolChip[]
  suggestions: string[]
  error?: string
  streaming?: boolean
  /** Gráficos del tablero que el agente mostró en esta respuesta. */
  charts?: { ref?: string; chart: BiChart }[]
  createdAt: number
}

interface ChatState {
  messages: ChatMessage[]
  streaming: boolean
  lastPrompt: string | null
  addUserMessage: (content: string) => string
  startAssistantMessage: () => string
  appendDelta: (messageId: string, delta: string) => void
  upsertToolStart: (messageId: string, tool: { id: string; name: string; label: string }) => void
  finishTool: (messageId: string, toolId: string, ok: boolean) => void
  setSuggestions: (messageId: string, items: string[]) => void
  addChart: (messageId: string, chart: BiChart, ref?: string) => void
  setMessageError: (messageId: string, error: string) => void
  finishAssistantMessage: (messageId: string) => void
  removeMessage: (messageId: string) => void
  setStreaming: (streaming: boolean) => void
  clear: () => void
}

let seq = 0
function nextId(prefix: string): string {
  seq += 1
  return `${prefix}-${Date.now()}-${seq}`
}

export const useChatStore = create<ChatState>((set) => ({
  messages: [],
  streaming: false,
  lastPrompt: null,

  addUserMessage: (content) => {
    const id = nextId('usr')
    const msg: ChatMessage = {
      id,
      role: 'user',
      content,
      tools: [],
      suggestions: [],
      createdAt: Date.now(),
    }
    set((s) => ({
      messages: [...s.messages, msg],
      lastPrompt: content,
    }))
    return id
  },

  startAssistantMessage: () => {
    const id = nextId('ast')
    const msg: ChatMessage = {
      id,
      role: 'assistant',
      content: '',
      tools: [],
      suggestions: [],
      streaming: true,
      createdAt: Date.now(),
    }
    set((s) => ({
      messages: [...s.messages, msg],
      streaming: true,
    }))
    return id
  },

  appendDelta: (messageId, delta) => {
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId ? { ...m, content: m.content + delta } : m,
      ),
    }))
  },

  upsertToolStart: (messageId, tool) => {
    set((s) => ({
      messages: s.messages.map((m) => {
        if (m.id !== messageId) return m
        const exists = m.tools.some((t) => t.id === tool.id)
        const tools: ChatToolChip[] = exists
          ? m.tools.map((t) =>
              t.id === tool.id
                ? { ...t, name: tool.name, label: tool.label, status: 'running' }
                : t,
            )
          : [...m.tools, { id: tool.id, name: tool.name, label: tool.label, status: 'running' }]
        return { ...m, tools }
      }),
    }))
  },

  finishTool: (messageId, toolId, ok) => {
    set((s) => ({
      messages: s.messages.map((m) => {
        if (m.id !== messageId) return m
        return {
          ...m,
          tools: m.tools.map((t) =>
            t.id === toolId ? { ...t, status: ok ? 'ok' : 'error' } : t,
          ),
        }
      }),
    }))
  },

  addChart: (messageId, chart, ref) => {
    set((s) => ({
      messages: s.messages.map((m) => {
        if (m.id !== messageId) return m
        // Un ref repetido reemplaza al anterior; como mucho 8 gráficos por respuesta.
        const rest = (m.charts ?? []).filter((c) => !ref || c.ref !== ref)
        return { ...m, charts: [...rest, { ref, chart }].slice(-8) }
      }),
    }))
  },

  setSuggestions: (messageId, items) => {
    const capped = items.slice(0, 3)
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId ? { ...m, suggestions: capped } : m,
      ),
    }))
  },

  setMessageError: (messageId, error) => {
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              error,
              streaming: false,
              tools: m.tools.map((t) => (t.status === 'running' ? { ...t, status: 'error' } : t)),
            }
          : m,
      ),
      streaming: false,
    }))
  },

  finishAssistantMessage: (messageId) => {
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              streaming: false,
              tools: m.tools.map((t) => (t.status === 'running' ? { ...t, status: 'ok' } : t)),
            }
          : m,
      ),
      streaming: false,
    }))
  },

  removeMessage: (messageId) => {
    set((s) => ({
      messages: s.messages.filter((m) => m.id !== messageId),
    }))
  },

  setStreaming: (streaming) => set({ streaming }),

  clear: () => set({ messages: [], streaming: false, lastPrompt: null }),
}))
