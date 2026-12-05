// Escalas canónicas: energía en kWh, potencia en kW y porcentajes en puntos porcentuales.
export type Unit = 'PEN' | 'USD' | 'kWh' | 'kW' | '%' | 'PEN/kWh' | 'USD/MWh' | 'PEN/kW' | 'USD/kW' | 'equipos'
export interface Figure {
  value: number
  unit: Unit
}
export interface Mention {
  value: number
  unit?: Unit
  resolution: number
  approximate: boolean
  raw: string
  start: number
  end: number
}

const small: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22,
  veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
}
const tens: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 }
const hundreds: Record<string, number> = {
  cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
  cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
  setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
}
const alternatives = (values: Record<string, number>) => Object.keys(values).join('|')
const ones = Object.keys(small).filter((word) => small[word] < 10).join('|')
const underHundred = `(?:(?:${alternatives(tens)})(?: y (?:${ones}))?|${alternatives(small)})`
const underThousand = `(?:(?:${alternatives(hundreds)})(?: ${underHundred})?|${underHundred})`
const underMillion = `(?:(?:${underThousand} )?mil(?: ${underThousand})?|${underThousand})`
const spoken = `(?:(?:${underMillion} )?millon(?:es)?(?: ${underMillion})?|${underMillion})`
const digits = String.raw`\d+(?:[.,]\d+| \d{3}(?!\d))*`
const currency = String.raw`(?:s\/\.?|pen|sol(?:es)?|centimos?|centavos?|us\s*\$|usd|\$|dolar(?:es)?(?: estadounidenses)?)`
const energy = String.raw`(?:mwh|kwh|megavatios?[- ]hora|kilovatios?[- ]hora)`
const power = String.raw`(?:mw|kw|megavatios?|kilovatios?)`
const quantity = `(?:${energy}|${power}|%|por ciento|equipos?|circuitos?|salidas?|conexion(?:es)?)`
const rate = `(?: *[/] *| +por +)(?:${energy}|${power})`
const sign = String.raw`(?:[+−-]|menos\b|mas\b)`
const approximation = String.raw`(?:aproximadamente|alrededor de|cerca de|casi|unos?|unas?|como|≈|~)`
const figurePattern = new RegExp(
  `(?<![\\p{L}\\d])(?:(?<approx>${approximation}) *)?(?:(?<sign>${sign}) *)?(?:(?<currency>${currency}) *(?:(?<afterSign>${sign}) *)?)?` +
  `(?<number>${digits}|${spoken})(?![\\p{L}\\d])(?: *(?<scale>millones?|mil)\\b)?` +
  `(?:(?: *| +de +)(?<afterCurrency>${currency})(?![\\p{L}\\d]))?(?: *(?<rate>${rate})| *(?<quantity>${quantity}))(?![\\p{L}\\d])|` +
  `(?<![\\p{L}\\d])(?:(?<bareApprox>${approximation}) *)?(?:(?<bareSign>${sign}) *)?(?:(?<bareCurrency>${currency}) *(?:(?<bareAfterSign>${sign}) *)?)?` +
  `(?<bareNumber>${digits}|${spoken})(?![\\p{L}\\d])(?: *(?<bareScale>millones?|mil)\\b)?(?:(?: *| +de +)(?<bareAfterCurrency>${currency})(?![\\p{L}\\d]))?`,
  'gu',
)

function readNumber(raw: string): { value: number; resolution: number } {
  if (/^\d/.test(raw)) {
    const compact = raw.replaceAll(' ', '')
    const separator = Math.max(compact.lastIndexOf('.'), compact.lastIndexOf(','))
    const both = compact.includes('.') && compact.includes(',')
    const groupingOnly = /^\d{1,3}(?:\.\d{3})+$/.test(compact) && !compact.startsWith('0.')
      || /^\d{1,3}(?:,\d{3}){2,}$/.test(compact)
    const decimals = separator < 0 || (groupingOnly && !both) ? 0 : compact.length - separator - 1
    return { value: Number(compact.replace(/[.,]/g, '')) / 10 ** decimals, resolution: 10 ** -decimals }
  }
  let total = 0
  let group = 0
  let value = 0
  let resolution = 1
  for (const word of raw.split(' ')) {
    if (word === 'mil') {
      group += (value || 1) * 1000
      value = 0
      resolution = 1000
    } else if (word.startsWith('millon')) {
      total += (group + value || 1) * 1_000_000
      group = 0
      value = 0
      resolution = 1_000_000
    } else if (word !== 'y') {
      value += small[word] ?? tens[word] ?? hundreds[word] ?? 0
      resolution = 1
    }
  }
  return { value: total + group + value, resolution }
}

export function normalize(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[\u00a0\u2009\u202f]/g, ' ')
}

function unitOf(money: string | undefined, quantity: string | undefined, rawRate: string | undefined): { unit?: Unit; factor: number } {
  const isUsd = money && /^(?:us|\$|dolar)/.test(money)
  const cents = money && /^cent/.test(money) ? 0.01 : 1
  if (money && rawRate) {
    const per = rawRate.trim().replace(/^(?:\/|por)\s*/, '')
    if (new RegExp(`^${energy}$`).test(per)) {
      const megawatt = /^(?:mw|megavatio)/.test(per)
      return isUsd ? { unit: 'USD/MWh', factor: megawatt ? 1 : 1000 } : { unit: 'PEN/kWh', factor: cents * (megawatt ? 0.001 : 1) }
    }
    return { unit: isUsd ? 'USD/kW' : 'PEN/kW', factor: cents * (/^(?:mw|megavatio)/.test(per) ? 0.001 : 1) }
  }
  if (money) return { unit: isUsd ? 'USD' : 'PEN', factor: cents }
  if (quantity && new RegExp(`^${energy}$`).test(quantity)) return { unit: 'kWh', factor: /^(?:mw|megavatio)/.test(quantity) ? 1000 : 1 }
  if (quantity && new RegExp(`^${power}$`).test(quantity)) return { unit: 'kW', factor: /^(?:mw|megavatio)/.test(quantity) ? 1000 : 1 }
  if (quantity) return { unit: /^(?:%|por ciento)/.test(quantity) ? '%' : 'equipos', factor: 1 }
  return { factor: 1 }
}

export function extractNumbers(text: string): Mention[] {
  const cleaned = normalize(text).replace(/<grafico\b[^>]*>|\[\[[^\]]*\]\]|[*_`]/g, (ignored) => ' '.repeat(ignored.length))
    .replace(/\b\d{4}-\d{2}(?:-\d{2})?\b|\b\d{1,2}:\d{2}\b/g, (ignored) => ' '.repeat(ignored.length))
  const mentions: Mention[] = []
  for (const match of cleaned.matchAll(figurePattern)) {
    const g = match.groups!
    const raw = g.number ?? g.bareNumber
    const scale = g.scale ?? g.bareScale
    const number = readNumber(raw)
    const money = g.currency ?? g.afterCurrency ?? g.bareCurrency ?? g.bareAfterCurrency
    const { unit, factor } = unitOf(money, g.quantity, g.rate)
    if (!unit && !scale && !/^\d/.test(raw)) continue
    const multiplier = scale === 'mil' ? 1000 : scale ? 1_000_000 : 1
    const approximate = Boolean(g.approx ?? g.bareApprox)
    const zeroes = approximate && !scale && number.resolution === 1 && number.value !== 0
      ? raw.match(/0+$/)?.[0].length ?? 0
      : 0
    const signText = g.sign ?? g.afterSign ?? g.bareSign ?? g.bareAfterSign
    const start = match.index + match[0].length - match[0].trimStart().length
    const end = match.index + match[0].trimEnd().length
    // Un guion pegado al número anterior delimita un rango, no un valor negativo.
    const negative = signText && /^(?:-|−|menos)$/.test(signText)
      && !(signText === '-' && /\d/.test(cleaned[start - 1] ?? ''))
    mentions.push({
      value: number.value * multiplier * factor * (negative ? -1 : 1),
      resolution: number.resolution * multiplier * factor * 10 ** zeroes,
      unit,
      approximate,
      raw: text.slice(start, end),
      start,
      end,
    })
  }
  return mentions
}

export function matches(mention: Mention, figure: Figure, tolerance = Math.abs(figure.value) * 0.005, allowRounding = true) {
  if (mention.unit !== figure.unit) return false
  const distance = Math.abs(mention.value - figure.value)
  if (distance <= tolerance + 1e-9) return true
  return allowRounding && roundsTo(mention, figure.value)
}

export function roundsTo(mention: Mention, value: number) {
  const offset = (value - mention.value) / mention.resolution
  return offset >= -0.5 - 1e-9 && offset < 0.5 - 1e-9
}
