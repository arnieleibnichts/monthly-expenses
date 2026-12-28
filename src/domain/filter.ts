import { UNCATEGORISED, monthCalculator, type MonthData } from './month/month'
import { fullDate, monthOf } from './dates'
import { formatEur } from './money'
import type { Transaction } from './types'

/** The filters of the Transactions screen, as they appear in the address. */
export type Filters = {
  q: string
  month: string
  category: string
  /** Set by links from the Month screen, so that a figure opens exactly its transactions. */
  figure: '' | 'out' | 'in' | 'nocard'
  merchant: string
  spread: boolean
  /** Fingerprint of a savings suggestion, set by links from the Savings screen. */
  suggestion: string
}

export const NO_FILTERS: Filters = { q: '', month: '', category: '', figure: '', merchant: '', spread: false, suggestion: '' }

export function readFilters(params: URLSearchParams): Filters {
  const figure = params.get('figure')
  return {
    q: params.get('q') ?? '',
    month: params.get('month') ?? '',
    category: params.get('category') ?? '',
    figure: figure === 'out' || figure === 'in' || figure === 'nocard' ? figure : '',
    merchant: params.get('merchant') ?? '',
    spread: params.get('spread') === '1',
    suggestion: params.get('suggestion') ?? '',
  }
}

export function writeFilters(f: Partial<Filters>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(f)) if (value) params.set(key, value === true ? '1' : value)
  const text = params.toString()
  return `#/transactions${text ? `?${text}` : ''}`
}

export type Filtered = {
  transactions: Transaction[]
  /** The amount shown on the Month screen, when the list belongs to one figure. */
  figureCents: number | null
}

export function searchText(t: Transaction): string {
  const amount = formatEur(Math.abs(t.amount)).slice(1)
  return [t.merchant, t.description, amount, amount.replace(/,/g, ''), amount.replace(/,/g, '').replace('.', ','), fullDate(t.bookingDate)]
    .join('\n').toLowerCase()
}

const categoriesOf = (t: Transaction) => t.splits?.map((s) => s.categoryId) ?? [t.categoryId ?? UNCATEGORISED]
export const needsCategory = (t: Transaction) => !t.categoryId && !t.splits?.length

export function filterTransactions(
  data: MonthData, filters: Filters, resolve: (id: string) => string = (id) => id,
  /** The transactions of the suggestion in the filters. */
  suggested: string[] = [],
): Filtered {
  let list = data.transactions
  let figureCents: number | null = null
  const wanted = filters.category ? new Set(filters.category.split(',')) : null
  if (filters.suggestion) {
    const ids = new Set(suggested)
    list = list.filter((t) => ids.has(t.id))
  } else if (filters.figure && filters.month) {
    const result = monthCalculator(data, filters.spread)(filters.month)
    const figures = wanted
      ? result.categories.filter((c) => wanted.has(c.key))
      : filters.merchant
        ? result.merchants.filter((m) => m.key === filters.merchant)
        : [{ out: result.out, in: result.in, nocard: result.withoutCard }[filters.figure]]
    const ids = new Set(figures.flatMap((f) => f.ids))
    figureCents = figures.reduce((n, f) => n + f.cents, 0)
    list = list.filter((t) => ids.has(t.id))
  } else {
    if (filters.month) list = list.filter((t) => monthOf(t.bookingDate) === filters.month)
    if (wanted) list = list.filter((t) => categoriesOf(t).some((c) => wanted.has(resolve(c))))
    if (filters.merchant) list = list.filter((t) => t.merchant === filters.merchant)
  }
  const q = filters.q.trim().toLowerCase()
  if (q) list = list.filter((t) => searchText(t).includes(q))
  const sorted = [...list].sort((a, b) =>
    Number(needsCategory(b)) - Number(needsCategory(a)) || b.bookingDate.localeCompare(a.bookingDate) || a.id.localeCompare(b.id))
  return { transactions: sorted, figureCents }
}
