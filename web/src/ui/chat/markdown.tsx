import type { JSX, ReactNode } from 'react'

/**
 * Resalta cifras de moneda (S/, US$) y energía/potencia (kW, kWh, MWh, kVArh, kVA)
 * en fuente monoespaciada dentro de texto plano.
 */
const METRIC_RE =
  /((?:S\/\s?|US\$\s?)\d[\d\s.,]*(?:\s?[–-]\s?(?:S\/\s?|US\$\s?)?\d[\d\s.,]*)?(?:\s?(?:mil|M))?|\b\d[\d\s.,]*(?:\s?[–-]\s?\d[\d\s.,]*)?\s?(?:kVArh|MWh|kWh|kVA|kV|kW)(?:\/(?:año|mes|día|h))?\b)/g

const CURRENCY_PREFIX_RE = /^(?:S\/|US\$)/

function highlightMetrics(text: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = []
  let lastIndex = 0
  let idx = 0

  METRIC_RE.lastIndex = 0
  let match = METRIC_RE.exec(text)
  while (match !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    const isMoney = CURRENCY_PREFIX_RE.test(token)
    parts.push(
      <span
        key={`${keyPrefix}-m-${idx}`}
        className={
          isMoney
            ? 'num font-mono font-medium text-volt'
            : 'num rounded-[5px] bg-white/[0.06] px-1 py-[0.5px] font-mono text-[0.94em] text-ink'
        }
      >
        {token}
      </span>,
    )
    lastIndex = match.index + token.length
    idx += 1
    match = METRIC_RE.exec(text)
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }
  return parts.length > 0 ? parts : [text]
}

/**
 * Parsea formato en línea mínimo: `código`, **negrita** y *cursiva*,
 * aplicando resaltado de cifras dentro de texto y negritas.
 */
const INLINE_RE = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*)/g

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let idx = 0

  INLINE_RE.lastIndex = 0
  let match = INLINE_RE.exec(text)
  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(...highlightMetrics(text.slice(lastIndex, match.index), `${keyPrefix}-t-${idx}`))
    }
    const token = match[0]
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="num rounded-[6px] border border-line bg-white/[0.06] px-1.5 py-[1px] font-mono text-[0.88em] text-ink"
        >
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-ink">
          {highlightMetrics(token.slice(2, -2), `${keyPrefix}-bm-${idx}`)}
        </strong>,
      )
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${idx}`} className="italic text-ink-2">
          {highlightMetrics(token.slice(1, -1), `${keyPrefix}-im-${idx}`)}
        </em>,
      )
    } else {
      nodes.push(token)
    }
    lastIndex = match.index + token.length
    idx += 1
    match = INLINE_RE.exec(text)
  }

  if (lastIndex < text.length) {
    nodes.push(...highlightMetrics(text.slice(lastIndex), `${keyPrefix}-tail`))
  }
  return nodes
}

type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }

const UL_RE = /^[-*•]\s+(.*)$/
const OL_RE = /^\d+[.)]\s+(.*)$/
const HEADING_RE = /^#{1,3}\s+(.*)$/

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const blocks: Block[] = []

  let i = 0
  while (i < lines.length) {
    const trimmed = lines[i].trim()
    if (!trimmed) {
      i += 1
      continue
    }

    const headingMatch = HEADING_RE.exec(trimmed)
    if (headingMatch) {
      blocks.push({ kind: 'heading', text: headingMatch[1] })
      i += 1
      continue
    }

    if (UL_RE.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length) {
        const m = UL_RE.exec(lines[i].trim())
        if (!m) break
        items.push(m[1])
        i += 1
      }
      blocks.push({ kind: 'ul', items })
      continue
    }

    if (OL_RE.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length) {
        const m = OL_RE.exec(lines[i].trim())
        if (!m) break
        items.push(m[1])
        i += 1
      }
      blocks.push({ kind: 'ol', items })
      continue
    }

    const paragraphLines: string[] = []
    while (i < lines.length) {
      const cur = lines[i].trim()
      if (!cur || UL_RE.test(cur) || OL_RE.test(cur) || HEADING_RE.test(cur)) break
      paragraphLines.push(cur)
      i += 1
    }
    if (paragraphLines.length > 0) {
      blocks.push({ kind: 'paragraph', lines: paragraphLines })
    }
  }

  return blocks
}

interface ChatMarkdownProps {
  content: string
  streaming?: boolean
}

export function ChatMarkdown({ content, streaming = false }: ChatMarkdownProps): JSX.Element {
  const blocks = parseBlocks(content)

  if (blocks.length === 0) {
    return (
      <div className="text-[13.5px] leading-[1.6] text-ink/90">
        {streaming && (
          <span
            aria-hidden="true"
            className="ml-0.5 inline-block h-[14px] w-[2px] animate-pulse rounded-full bg-volt align-middle"
          />
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2.5 text-[13.5px] leading-[1.62] text-ink/92">
      {blocks.map((block, bIdx) => {
        const isLast = bIdx === blocks.length - 1
        const cursor =
          streaming && isLast ? (
            <span
              aria-hidden="true"
              className="ml-1 inline-block h-[14px] w-[2px] animate-pulse rounded-full bg-volt align-middle"
            />
          ) : null

        if (block.kind === 'heading') {
          return (
            <p key={`b-${bIdx}`} className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">
              {renderInline(block.text, `h-${bIdx}`)}
              {cursor}
            </p>
          )
        }

        if (block.kind === 'ul') {
          return (
            <ul key={`b-${bIdx}`} className="space-y-1.5 pl-1">
              {block.items.map((item, itemIdx) => {
                const isLastItem = itemIdx === block.items.length - 1
                return (
                  <li key={`ul-${bIdx}-${itemIdx}`} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-volt/80"
                    />
                    <span className="min-w-0 flex-1">
                      {renderInline(item, `uli-${bIdx}-${itemIdx}`)}
                      {isLastItem ? cursor : null}
                    </span>
                  </li>
                )
              })}
            </ul>
          )
        }

        if (block.kind === 'ol') {
          return (
            <ol key={`b-${bIdx}`} className="space-y-1.5 pl-0.5">
              {block.items.map((item, itemIdx) => {
                const isLastItem = itemIdx === block.items.length - 1
                return (
                  <li key={`ol-${bIdx}-${itemIdx}`} className="flex items-start gap-2">
                    <span className="num mt-[1px] min-w-[18px] shrink-0 font-mono text-[12px] text-ink-3">
                      {itemIdx + 1}.
                    </span>
                    <span className="min-w-0 flex-1">
                      {renderInline(item, `oli-${bIdx}-${itemIdx}`)}
                      {isLastItem ? cursor : null}
                    </span>
                  </li>
                )
              })}
            </ol>
          )
        }

        return (
          <p key={`b-${bIdx}`} className="whitespace-pre-wrap break-words">
            {block.lines.map((line, lIdx) => (
              <span key={`pl-${bIdx}-${lIdx}`}>
                {lIdx > 0 && <br />}
                {renderInline(line, `p-${bIdx}-${lIdx}`)}
              </span>
            ))}
            {cursor}
          </p>
        )
      })}
    </div>
  )
}
