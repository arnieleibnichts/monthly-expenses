import { addDays, monthOf } from '../dates'
import { formatEur } from '../money'
import type { Context, Suggestion } from './context'
import { groupBy } from './context'

/** Bank fees and interest, less anything the bank paid back. */
export function fees({ data, recent, charges, until }: Context): Suggestion[] {
  const months = new Set(recent)
  const essential = new Set(charges.filter((c) => c.essential).map((c) => c.id))
  const lines = data.transactions.flatMap((t) => {
    const amount = t.splits?.length
      ? t.splits.filter((s) => s.categoryId === 'fees').reduce((n, s) => n + s.amount, 0)
      : t.categoryId === 'fees' ? t.amount : 0
    return amount && months.has(monthOf(t.bookingDate))
      ? [{ id: t.id, merchant: t.merchant, cents: -amount, date: t.bookingDate, accountId: t.accountId }] : []
  })
  return [...groupBy(lines, (l) => l.merchant)].flatMap(([merchant, group]): Suggestion[] => {
    const total = group.reduce((n, l) => n + l.cents, 0)
    // A fee that has not come for more than a quarter is probably gone.
    const current = group.some((l) => l.cents > 0 && l.date >= addDays(until(l.accountId), -100))
    if (total <= 0 || !current) return []
    const average = Math.round(total / recent.length)
    const loan = group.some((l) => essential.has(l.id))
    const ids = group.map((l) => l.id)
    return [{
      fingerprint: `fees|${merchant}`, rule: 'fees', title: merchant, once: false, cost: total, ids, counted: ids,
      saving: loan ? null : Math.round((total * 12) / recent.length),
      detail: loan ? 'Interest on a loan. Compare prices.'
        : `${formatEur(average)} a month${recent.length > 1 ? ' on average' : ''} × 12. An account without fees would save it.`,
    }]
  })
}
