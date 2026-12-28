import type { Transaction } from '../types'
import type { Suggestion } from './context'

/**
 * Adds up the planned savings from the highest to the lowest and uses each transaction once.
 * When part of a suggestion is already used, only the rest of its saving counts.
 */
export function plannedTotal(planned: Suggestion[], transactions: Pick<Transaction, 'id' | 'amount'>[]): number {
  const size = new Map(transactions.map((t) => [t.id, Math.abs(t.amount)]))
  const used = new Set<string>()
  let total = 0
  for (const s of [...planned].sort((a, b) => (b.saving ?? 0) - (a.saving ?? 0) || a.fingerprint.localeCompare(b.fingerprint))) {
    const cost = (ids: string[]) => ids.reduce((n, id) => n + (size.get(id) ?? 0), 0)
    const all = cost(s.counted)
    if (!s.saving || !all) continue
    total += Math.round((s.saving * cost(s.counted.filter((id) => !used.has(id)))) / all)
    s.counted.forEach((id) => used.add(id))
  }
  return total
}
