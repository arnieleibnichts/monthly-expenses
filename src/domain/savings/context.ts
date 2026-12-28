import { resolveCategory } from '../categories/categorise'
import { CARD_BILL } from '../categories/defaults'
import { plain } from '../categories/rules'
import { addDays, monthOf } from '../dates'
import type { MonthData } from '../month/month'
import type { Category, Import, Transaction } from '../types'
import { findSeries, type Series } from './series'
import type { Thresholds } from './thresholds'

export type SavingsData = MonthData & { imports: Pick<Import, 'accountId' | 'coversTo'>[] }

/** One payment that counts as an expense. Transfers, income, refunds and the card bill are not charges. */
export type Charge = {
  id: string
  accountId: string
  /** The purchase date where known, otherwise the booking date. */
  date: string
  bookingDate: string
  bought: boolean
  /** Positive. */
  cents: number
  merchant: string
  merchantKey: string
  description: string
  mandate?: string
  /** The category before merging, so that a merge does not change what the payment is. */
  rawCategory?: string
  essential: boolean
}

export type RuleName = 'recurring' | 'priceRise' | 'overlap' | 'aboveNormal' | 'fees' | 'duplicate' | 'smallPurchases'

export type Suggestion = {
  /** Rule, subject and period. A decision is stored under this name. */
  fingerprint: string
  rule: RuleName
  title: string
  /** How the saving was worked out. */
  detail: string
  /** Null when there is something to look at but no saving to claim. */
  saving: number | null
  /** The saving happens one time and not every year. */
  once: boolean
  /** What the transactions cost, shown when there is no saving. */
  cost: number
  /** The transactions to open. */
  ids: string[]
  /** The transactions whose cost would go away. The planned total uses each of them once. */
  counted: string[]
}

export type Context = {
  data: SavingsData
  thresholds: Thresholds
  charges: Charge[]
  series: Series[]
  /** Complete months, oldest first. */
  complete: string[]
  /** Up to 12 complete months, or the latest month with data while none is complete. */
  recent: string[]
  /** Less than three complete months. Recurring payments are then only a guess. */
  short: boolean
  categories: Map<string, Category>
  /** The last day the imported files cover for an account. */
  until: (accountId: string) => string
}

const LOAN = /(?<![A-Z])(?:DARLEHEN|KREDITRATE|RATENKREDIT|LOAN|TILGUNG)/

function mainCategory(tx: Transaction): string | undefined {
  if (!tx.splits?.length) return tx.categoryId
  return tx.splits.reduce((a, b) => (Math.abs(b.amount) > Math.abs(a.amount) ? b : a)).categoryId
}

function toCharge(tx: Transaction, categories: Map<string, Category>): Charge | null {
  if (tx.amount >= 0) return null
  const raw = mainCategory(tx)
  const category = raw === undefined ? undefined : categories.get(raw)
  if (category && (category.kind !== 'expense' || category.id === CARD_BILL)) return null
  if (raw === CARD_BILL) return null
  return {
    id: tx.id, accountId: tx.accountId, date: tx.purchaseDate ?? tx.bookingDate, bookingDate: tx.bookingDate, bought: Boolean(tx.purchaseDate),
    cents: -tx.amount, merchant: tx.merchant, merchantKey: plain(tx.merchant), description: tx.description,
    ...(tx.mandateHash ? { mandate: tx.mandateHash } : {}),
    ...(raw === undefined ? {} : { rawCategory: raw }),
    essential: Boolean(category?.essential) || LOAN.test(plain(`${tx.merchant} ${tx.description}`)),
  }
}

export function createContext(data: SavingsData, thresholds: Thresholds): Context {
  const categories = new Map(data.categories.map((c) => [c.id, resolveCategory(c.id, data.categories)!]))
  const charges = data.transactions.flatMap((t) => toCharge(t, categories) ?? [])
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  const complete = [...data.complete].sort()
  const latest = data.transactions.reduce((max, t) => (t.bookingDate > max ? t.bookingDate : max), '')
  const covered = new Map<string, string>()
  for (const i of data.imports) if (i.coversTo > (covered.get(i.accountId) ?? '')) covered.set(i.accountId, i.coversTo)
  const until = (accountId: string) => covered.get(accountId) ?? latest
  const short = complete.length < 3
  return {
    data, thresholds, charges, complete, short, categories, until,
    recent: complete.length ? complete.slice(-12) : latest ? [monthOf(latest)] : [],
    series: findSeries(charges, thresholds, until, short),
  }
}

/** True for payments of the last year of the files. Older ones are history, not a chance to save. */
export const isRecent = (c: Charge, context: Context) => c.date > addDays(context.until(c.accountId), -365)

export const sum = (charges: { cents: number }[]) => charges.reduce((n, c) => n + c.cents, 0)
export const idsOf = (charges: { id: string }[]) => charges.map((c) => c.id)

export function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const group = groups.get(k)
    if (group) group.push(item)
    else groups.set(k, [item])
  }
  return groups
}
