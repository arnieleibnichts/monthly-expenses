import { CARD_BILL } from '../categories/defaults'
import { monthName, monthOf } from '../dates'
import { median, monthCalculator, type MonthData } from '../month/month'

export type WhatIf = { categoryId: string; monthly: number; basis: string }

/** What a flexible category costs in a typical month, for the "what if" control. */
export function whatIfCategories(data: MonthData): WhatIf[] {
  const months = [...data.complete].sort().slice(-6)
  const latest = data.transactions.reduce((max, t) => (t.bookingDate > max ? t.bookingDate : max), '')
  if (!latest) return []
  const enough = months.length >= 3
  const used = enough ? months : [months.at(-1) ?? monthOf(latest)]
  const calculate = monthCalculator(data)
  const spent = used.map((m) => new Map(calculate(m).categories.map((c) => [c.key, c.cents])))
  return data.categories
    .filter((c) => c.kind === 'expense' && !c.essential && !c.mergedInto && c.id !== CARD_BILL)
    .map((c) => ({
      categoryId: c.id,
      monthly: median(spent.map((m) => m.get(c.id) ?? 0)),
      basis: enough ? 'in a typical month' : `in ${monthName(used[0]!)}`,
    }))
    .filter((c) => c.monthly > 0)
}

export const whatIfSaving = (monthly: number, percent: number) => Math.round((monthly * percent * 12) / 100)
