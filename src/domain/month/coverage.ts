import { addDays, addMonths, monthEnd, monthOf } from '../dates'
import type { Import } from '../types'

type Period = Pick<Import, 'accountId' | 'coversFrom' | 'coversTo'>

function covers(periods: Period[], from: string, to: string): boolean {
  let next = from
  for (const p of [...periods].sort((a, b) => a.coversFrom.localeCompare(b.coversFrom))) {
    if (p.coversFrom > next) return false
    if (p.coversTo >= next) next = addDays(p.coversTo, 1)
    if (next > to) return true
  }
  return false
}

/**
 * A month is complete when the imports of every account cover all its days. An account
 * counts from the month of its first import, so adding one later does not reopen old months.
 */
export function completeMonths(imports: Period[]): Set<string> {
  const accounts = new Map<string, Period[]>()
  for (const i of imports) accounts.set(i.accountId, [...(accounts.get(i.accountId) ?? []), i])
  const starts = [...accounts.values()].map((p) => p.reduce((min, i) => (i.coversFrom < min ? i.coversFrom : min), p[0]!.coversFrom))
  const complete = new Set<string>()
  if (!starts.length) return complete
  const first = monthOf(starts.reduce((a, b) => (a < b ? a : b)))
  const last = monthOf(imports.reduce((max, i) => (i.coversTo > max ? i.coversTo : max), ''))
  for (let m = first; m <= last; m = addMonths(m, 1)) {
    const from = `${m}-01`
    const to = monthEnd(m)
    const all = [...accounts.values()].every((periods, i) => starts[i]! > to || covers(periods, from, to))
    if (all) complete.add(m)
  }
  return complete
}
