import type { DecimalMark } from './types'

const STYLE: Record<DecimalMark, RegExp> = {
  ',': /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/,
  '.': /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/,
}

function strip(text: string): { negative: boolean; digits: string } {
  let s = text.replace(/[\u2212\u2013]/g, '-').replace(/€|EUR/gi, '').replace(/[\s\u00a0\u202f'’]/g, '')
  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1)
  } else if (s.startsWith('-')) {
    negative = true
    s = s.slice(1)
  } else if (s.endsWith('-')) {
    negative = true
    s = s.slice(0, -1)
  } else if (s.startsWith('+')) s = s.slice(1)
  return { negative, digits: s }
}

/** Reads an amount as whole cents without going through a decimal number. */
export function parseAmount(text: string, decimal: DecimalMark): number | null {
  const { negative, digits } = strip(text)
  const m = STYLE[decimal].exec(digits)
  if (!m) return null
  const cents = Number(m[1]!.replace(/[.,]/g, '') + (m[2] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) return null
  return negative && cents !== 0 ? -cents : cents
}

/** The number style that reads the most values. A comma wins only a true tie. */
export function detectDecimal(values: string[]): DecimalMark {
  let comma = 0
  let point = 0
  for (const v of values) {
    if (!v.trim()) continue
    const c = parseAmount(v, ',') !== null
    const p = parseAmount(v, '.') !== null
    if (c && !p) comma++
    if (p && !c) point++
  }
  return point > comma ? '.' : ','
}

function group(whole: number): string {
  return String(whole).replace(/\B(?=(\d{3})+$)/g, ',')
}

/** €1,234.56, with a real minus sign for negative amounts. */
export function formatEur(cents: number, opts: { sign?: boolean } = {}): string {
  const abs = Math.abs(cents)
  const text = `€${group(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, '0')}`
  if (cents < 0) return `−${text}`
  return opts.sign && cents > 0 ? `+${text}` : text
}

/** Whole euros without a symbol, for chart labels. */
export function formatWhole(cents: number): string {
  const euros = Math.round(Math.abs(cents) / 100)
  return (cents < 0 && euros ? '−' : '') + group(euros)
}

/** Reads what a person types into an amount box, in either number style. */
export function parseTypedAmount(text: string): number | null {
  return parseAmount(text, detectDecimal([text]))
}
