import type { DateOrder } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function isoDate(y: number, m: number, d: number): string | null {
  if (y < 1970 || y > 2199 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, mär: 3, mrz: 3, apr: 4, may: 5, mai: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12,
}

const fullYear = (text: string) => (text.length === 2 ? 2000 + Number(text) : Number(text))

type Parts = { a: number; b: number; year: number }

/** The two leading numbers of a date such as 03/04/2026, whose order may be unclear. */
function shortDate(text: string): Parts | null {
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:[ T,].*)?$/.exec(text.trim())
  return m ? { a: Number(m[1]), b: Number(m[2]), year: fullYear(m[3]!) } : null
}

/** Dates that can be read in one way only: year first, or with the month as a word. */
function clearDate(text: string): string | null {
  const t = text.trim()
  const ymd =
    /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[ T,].*)?$/.exec(t) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(t)
  if (ymd) return isoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]))
  const named = /^(\d{1,2})[. -]+([a-zä]{3})[a-zä]*[. -]+(\d{4}|\d{2})$/i.exec(t)
  const month = named && MONTHS[named[2]!.toLowerCase()]
  return named && month ? isoDate(fullYear(named[3]!), month, Number(named[1])) : null
}

export function parseDate(text: string, order: DateOrder): string | null {
  const clear = clearDate(text)
  if (clear) return clear
  const p = shortDate(text)
  if (!p || order === 'YMD') return null
  return order === 'DMY' ? isoDate(p.year, p.b, p.a) : isoDate(p.year, p.a, p.b)
}

/** Null means that day and month cannot be told apart, so the user has to say. */
export function detectDateOrder(values: string[]): DateOrder | null {
  let short = 0
  let dmy = 0
  let mdy = 0
  let clear = 0
  for (const v of values) {
    if (clearDate(v)) clear++
    else if (shortDate(v)) {
      short++
      if (parseDate(v, 'DMY')) dmy++
      if (parseDate(v, 'MDY')) mdy++
    }
  }
  if (short === 0) return clear > 0 ? 'YMD' : null
  if (dmy === mdy) return null
  return dmy > mdy ? 'DMY' : 'MDY'
}

export const looksLikeDate = (text: string) => clearDate(text) !== null || shortDate(text) !== null

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export const monthOf = (iso: string) => iso.slice(0, 7)

export function addMonths(month: string, n: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
}

export function monthEnd(month: string): string {
  return `${month}-${pad(daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7))))}`
}

export const isMonth = (text: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(text)
export const isIsoDate = (text: string) => clearDate(text) === text

const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

export const monthName = (month: string) =>
  `${NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
export const shortMonth = (month: string) => NAMES[Number(month.slice(5, 7)) - 1]!.slice(0, 3)
export const dayAndMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${shortMonth(iso)}`
export const fullDate = (iso: string) => `${dayAndMonth(iso)} ${iso.slice(0, 4)}`
