const unitNames = {
  kWh: ['kilovatio hora', 'kilovatios hora'],
  MWh: ['megavatio hora', 'megavatios hora'],
  kW: ['kilovatio', 'kilovatios'],
  MW: ['megavatio', 'megavatios'],
  kVA: ['kilovoltamperio', 'kilovoltamperios'],
  kVAr: ['kilovar', 'kilovares'],
  kVArh: ['kilovar hora', 'kilovares hora'],
} as const

const units = Object.keys(unitNames).join('|')
const integer = String.raw`\d+(?:[ .]\d{3}(?!\d))*`
const fraction = String.raw`[,.]\d+`
const wordStart = String.raw`(?<![\p{L}\p{M}\p{N}_])`
const wordEnd = String.raw`(?![\p{L}\p{M}\p{N}_])`
const moneyPattern = new RegExp(`${wordStart}(S/\\.?|US\\$|USD) *(${integer})(${fraction})?(?: *(millones|millón|mil|M)${wordEnd})?`, 'gu')
const millionsPattern = new RegExp(`${wordStart}(${integer}(?:${fraction})?) +M(?= +de +(?:soles|dólares)${wordEnd})`, 'gu')
const unitPattern = new RegExp(`${wordStart}(?:([+-]?${integer}(?:${fraction})?) *)?(${units})${wordEnd}`, 'gu')
const hourPattern = new RegExp(`${wordStart}(\\d{1,2}:\\d{2}) *h${wordEnd}`, 'gu')
const asideAcronym = new RegExp(`^(?:HP|HFP|IGV|${units})$`, 'u')
const sentenceEnd = /[.?!:;]$/u
const lineBreak = /[\r\n\u2028\u2029]/u

function speechLine(line: string): string {
  line = line.replace(/\s+/gu, ' ').trim().replace(/^(?:> *)+/u, '')
  if (/^(?:[| :\-]+|\*+|_+)$/u.test(line)) return ''

  const listMarker = /^(?:[-+*]|\d+[.)]) +/u.exec(line)
  if (listMarker) line = line.slice(listMarker[0].length)

  line = line.replace(/^#{1,6}(?: +|$)(.*?)(?: +#+)?$/u, '$1')
    .replace(/!?\[([^\[\]]*)\]\((?:\\.|[^()\\]|\([^()]*\))*\)/gu, '$1')
    .replace(/(\*{1,3}|_{1,3}|`+) +\1/gu, ' ')
    .replace(/(`+)(.*?)\1/gu, '$2')
    .replace(/(\*{1,3})(?=\S)(.+?)(?<=\S)\1(?!\*)/gu, '$2')
    .replace(/(?<![\p{L}\p{M}\p{N}_])(_{1,3})(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{M}\p{N}_])/gu, '$2')
    .replace(/<(?:https?:\/\/|ftp:\/\/|www\.)[^<>\s]+>/giu, ' ')
    .replace(/\b(?:https?:\/\/|ftp:\/\/|www\.)(?:[^\s<>()\[\]{}|]|\([^()\s]*\))+/giu,
      (url: string) => url.match(/[.,;:!?…]+$/u)?.[0] ?? ' ')
    .replace(/\(([^()]*)\)/gu, (_match: string, aside: string) => {
      const content = aside.trim()
      return content && !asideAcronym.test(content) ? `, ${content}, ` : ' '
    })
    .replace(moneyPattern, (_match: string, symbol: string, whole: string, decimal?: string, scale?: string) => {
      const digits = whole.replace(/[ .]/gu, '')
      const amount = digits.replace(/\B(?=(\d{3})+(?!\d))/gu, ' ') + (decimal ?? '')
      const one = digits === '1' && !decimal
      const dollars = symbol.startsWith('U')
      const currency = dollars ? 'dólares' : 'soles'

      if (scale === 'mil') return `${amount} mil ${currency}`
      if (scale) return `${amount} ${one ? 'millón' : 'millones'} de ${currency}`
      return `${amount} ${one ? (dollars ? 'dólar' : 'sol') : currency}`
    })
    .replace(millionsPattern, (_match: string, amount: string) => `${amount} ${amount === '1' ? 'millón' : 'millones'}`)
    .replace(unitPattern, (_match: string, amount: string | undefined, unit: keyof typeof unitNames) => {
      const [singular, plural] = unitNames[unit]
      return amount ? `${amount} ${amount === '1' ? singular : plural}` : plural
    })
    .replace(/(?<=\d) *%/gu, ' por ciento')
    .replace(/(?<![\p{L}\p{M}\p{N}_])(?:HFP|HP)(?![\p{L}\p{M}\p{N}_])/gu,
      (period) => period === 'HP' ? 'hora punta' : 'fuera de hora punta')
    .replace(hourPattern, '$1 horas')
    .replace(/[≈~]/gu, ' unos ')
    .replace(/(?<=\d) *× *(?=\d)/gu, ' por ')
    .replace(/[→—–·]/gu, ', ')
    .replace(/…/gu, '.')
    .replace(/\|/gu, ' ')
    .replace(/(?: *,){2,} */gu, ', ')
    .replace(/ +/gu, ' ')
    .replace(/ +([.,?!:;])/gu, '$1')
    .replace(/,(?=[.?!:;])/gu, '')
    .trim()
    .replace(/^, *| *, *$/gu, '')

  return listMarker && line && !sentenceEnd.test(line) ? `${line}.` : line
}

function normalizeSpeech(text: string): string {
  const lines = text.split('[[SEGUIMIENTO]]', 1)[0]
    .replace(/[#*\d][\uFE0E\uFE0F]?\u20E3|[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Modifier}]/gu, ' ')
    .replace(/[\u200D\u20E3\uFE00-\uFE0F\u{E0020}-\u{E007F}\u{E0100}-\u{E01EF}]/gu, '')
    .split(lineBreak)
    .map(speechLine)
    .filter(Boolean)

  return lines.map((line, index) => index < lines.length - 1 && !sentenceEnd.test(line) ? `${line}.` : line).join(' ')
}

/** Texto del agente → texto listo para el TTS (sin markdown, emojis ni siglas sueltas). */
export function toSpeech(text: string): string {
  // Al quitar formato pueden quedar expuestos otros marcadores, por ejemplo una etiqueta entre paréntesis.
  let spoken = normalizeSpeech(text)
  while (spoken !== text) {
    text = spoken
    spoken = normalizeSpeech(text)
  }
  return spoken
}

export interface SentenceSplitter {
  /** Recibe un fragmento del stream (puede cortar una frase a la mitad) y devuelve las frases COMPLETAS nuevas. */
  push(delta: string): string[]
  /** Fin del stream: devuelve lo que quede (aunque sea corto) y reinicia. */
  flush(): string[]
}

const abbreviation = new RegExp(`${wordStart}(?:S/|Sr|Sra|Srta|Sres|Dr|Dra|Ing|Lic|Prof|Ud|Uds|etc|aprox|pág|núm|nro|av|[ap]\\.[^\\S\\r\\n\\u2028\\u2029]*m|p\\.[^\\S\\r\\n\\u2028\\u2029]*ej)$`, 'iu')
const abbreviationInitial = new RegExp(`${wordStart}([ap])$`, 'iu')

function periodStatus(before: string, after: string, startsLine: boolean): 'stop' | 'continue' | 'pending' {
  if (abbreviation.test(before)) return 'continue'
  if ((startsLine && /^\d+$/u.test(before)) || /[\r\n\u2028\u2029][^\S\r\n\u2028\u2029]*\d+$/u.test(before)) {
    return 'continue'
  }

  const initial = abbreviationInitial.exec(before)?.[1].toLowerCase()
  if (!initial) return 'stop'

  const next = after.replace(/^[^\S\r\n\u2028\u2029]*/u, '').slice(0, 3).toLowerCase()
  const endings = initial === 'p' ? ['m.', 'ej.'] : ['m.']
  if (endings.some((ending) => next.startsWith(ending))) return 'continue'
  return endings.some((ending) => ending.startsWith(next)) ? 'pending' : 'stop'
}

function splitLongSentence(window: string, limit: number): number {
  let preferred = 0
  for (const match of window.matchAll(/[,;](?= )| (?=(?:y|pero|porque) )/giu)) {
    const cut = match.index + (match[0] === ' ' ? 0 : 1)
    if (cut > 80) preferred = cut
  }
  if (preferred) return preferred

  for (let index = limit; index > 0; index--) {
    if (/\s/u.test(window[index])) return index
  }

  // Si una palabra ocupa todo el límite, conserva juntos los pares sustitutos Unicode.
  const acrossLimit = window.slice(limit - 1, limit + 1)
  if (/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(acrossLimit)) return limit === 1 ? 2 : limit - 1
  return limit
}

export function createSentenceSplitter({ firstMin = 1, softMin = 24, max = 260 } = {}): SentenceSplitter {
  const limit = Number.isFinite(max) ? Math.max(1, Math.floor(max)) : 260
  let buffer = ''
  let first = true
  let startsLine = true

  function nextCut(final: boolean): number | undefined {
    // El carácter después del límite permite evaluar signos y espacios en el borde.
    const window = buffer.slice(0, limit + 1)
    for (const match of window.matchAll(/[.?!…]+(?=\s|$)|[\r\n\u2028\u2029]/gu)) {
      const delimiter = match[0]
      const newline = lineBreak.test(delimiter)
      const end = match.index + (newline ? 0 : delimiter.length)
      if (end > limit) break

      if (!newline && (end === buffer.length ? !final : !/\s/u.test(buffer[end]))) continue

      if (delimiter === '.') {
        const status = periodStatus(buffer.slice(0, match.index), buffer.slice(end), startsLine)
        if (status === 'continue') continue
        if (status === 'pending' && !final) return undefined
      }

      const phrase = buffer.slice(0, end).trimEnd()
      if (phrase.length >= (first ? firstMin : softMin) || (!first && /[?:]$/u.test(phrase))) return end
    }

    if (buffer.length > limit) return splitLongSentence(window, limit)
    return final ? buffer.length : undefined
  }

  function drain(final: boolean): string[] {
    const sentences: string[] = []
    while (buffer) {
      const trimmed = buffer.trimStart()
      if (lineBreak.test(buffer.slice(0, buffer.length - trimmed.length))) startsLine = true
      buffer = trimmed
      if (!buffer) break

      const cut = nextCut(final)
      if (cut === undefined) break

      sentences.push(buffer.slice(0, cut).trim())
      buffer = buffer.slice(cut)
      first = false
      startsLine = false
    }
    return sentences
  }

  return {
    push(delta: string): string[] {
      buffer += delta
      return drain(false)
    },
    flush(): string[] {
      const sentences = drain(true)
      first = true
      startsLine = true
      return sentences
    },
  }
}
