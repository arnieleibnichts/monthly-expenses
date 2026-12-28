import { resolveCategory } from '../categories/categorise'
import { CARD_BILL } from '../categories/defaults'
import { addMonths, monthOf } from '../dates'
import type { Category, Transaction } from '../types'

/** An amount in cents together with the transactions that make it up. */
export type Figure = { cents: number; ids: string[] }

export const UNCATEGORISED = 'none'

type Line = {
  id: string
  month: string
  /** Signed, as in the bank file. */
  amount: number
  categoryId: string
  kind: 'expense' | 'income' | 'transfer'
  merchant: string
}

/** One twelfth each, with the odd cents in the first months so that the parts add up. */
export function spreadCents(amount: number): number[] {
  const abs = Math.abs(amount)
  const base = Math.floor(abs / 12)
  const extra = abs - base * 12
  return Array.from({ length: 12 }, (_, i) => Math.sign(amount) * (base + (i < extra ? 1 : 0)))
}

function toLines(transactions: Transaction[], categories: Category[], spread: boolean): Map<string, Line[]> {
  const resolved = new Map(categories.map((c) => [c.id, resolveCategory(c.id, categories)!]))
  const months = new Map<string, Line[]>()
  const add = (line: Line) => {
    const list = months.get(line.month)
    if (list) list.push(line)
    else months.set(line.month, [line])
  }
  for (const tx of transactions) {
    const parts = tx.splits?.length ? tx.splits : [{ categoryId: tx.categoryId, amount: tx.amount }]
    for (const part of parts) {
      const category = part.categoryId === undefined ? undefined : resolved.get(part.categoryId)
      const line = {
        id: tx.id,
        merchant: tx.merchant,
        categoryId: category?.id ?? UNCATEGORISED,
        kind: category?.kind ?? (tx.amount < 0 ? 'expense' as const : 'income' as const),
      }
      const month = monthOf(tx.bookingDate)
      if (spread && tx.yearly) {
        spreadCents(part.amount).forEach((amount, i) => add({ ...line, amount, month: addMonths(month, i) }))
      } else add({ ...line, amount: part.amount, month })
    }
  }
  return months
}

function total(lines: Line[], sign: 1 | -1): Figure {
  const ids = new Set<string>()
  let cents = 0
  for (const l of lines) {
    cents += l.amount * sign
    ids.add(l.id)
  }
  return { cents: cents || 0, ids: [...ids] }
}

function groupBy<K extends 'categoryId' | 'merchant'>(lines: Line[], key: K): (Figure & { key: string })[] {
  const groups = new Map<string, Line[]>()
  for (const l of lines) {
    const list = groups.get(l[key])
    if (list) list.push(l)
    else groups.set(l[key], [l])
  }
  return [...groups].map(([k, g]) => ({ key: k, ...total(g, -1) }))
    .sort((a, b) => b.cents - a.cents || a.key.localeCompare(b.key))
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2)
}

export type MonthResult = {
  month: string
  complete: boolean
  out: Figure
  in: Figure
  withoutCard: Figure
  /** Expense categories, largest first. A negative amount means more refunds than spending. */
  categories: (Figure & { key: string })[]
  merchants: (Figure & { key: string })[]
  /** Null until there are three earlier complete months. */
  typical: number | null
  typicalMonths: number
  trend: { month: string; cents: number; complete: boolean }[]
}

export type MonthData = {
  transactions: Transaction[]
  categories: Category[]
  complete: Set<string>
}

/** Prepares the lines once, so that changing month is cheap. */
export function monthCalculator({ transactions, categories, complete }: MonthData, spread = false) {
  const lines = toLines(transactions, categories, spread)
  const expenses = (month: string) => (lines.get(month) ?? []).filter((l) => l.kind === 'expense')
  const first = transactions.reduce((min, t) => (t.bookingDate < min ? t.bookingDate : min), '9999').slice(0, 7)

  return (month: string): MonthResult => {
    const spent = expenses(month)
    const earlier = [...complete].filter((m) => m < month).sort().slice(-6)
    const trend = Array.from({ length: 12 }, (_, i) => addMonths(month, i - 11))
      .filter((m) => m >= first || m === month)
      .map((m) => ({ month: m, cents: total(expenses(m), -1).cents, complete: complete.has(m) }))
    return {
      month,
      complete: complete.has(month),
      out: total(spent, -1),
      in: total((lines.get(month) ?? []).filter((l) => l.kind === 'income'), 1),
      withoutCard: total(spent.filter((l) => l.categoryId !== CARD_BILL), -1),
      categories: groupBy(spent, 'categoryId'),
      merchants: groupBy(spent, 'merchant').filter((m) => m.cents > 0),
      typical: earlier.length >= 3 ? median(earlier.map((m) => total(expenses(m), -1).cents)) : null,
      typicalMonths: earlier.length,
      trend,
    }
  }
}

export type Slice = { key: string; cents: number; categoryIds: string[] }
export const EVERYTHING_ELSE = 'else'

/** The five largest categories and the rest. Net refunds cannot be a slice and are listed apart. */
export function pieSlices(categories: MonthResult['categories']): { slices: Slice[]; refunds: string[] } {
  const positive = categories.filter((c) => c.cents > 0)
  const slices: Slice[] = positive.slice(0, 5).map((c) => ({ key: c.key, cents: c.cents, categoryIds: [c.key] }))
  const rest = positive.slice(5)
  if (rest.length) slices.push({ key: EVERYTHING_ELSE, cents: rest.reduce((n, c) => n + c.cents, 0), categoryIds: rest.map((c) => c.key) })
  return { slices, refunds: categories.filter((c) => c.cents < 0).map((c) => c.key) }
}
