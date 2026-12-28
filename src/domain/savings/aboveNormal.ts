import { CARD_BILL } from '../categories/defaults'
import { monthName } from '../dates'
import { formatEur } from '../money'
import { median, monthCalculator, UNCATEGORISED } from '../month/month'
import type { Context, Suggestion } from './context'

/** A smaller excess, in cents, is not worth a suggestion. */
const LEAST = 500

/** Categories of the latest complete month that cost clearly more than usual. */
export function aboveNormal({ data, complete, categories, thresholds }: Context): Suggestion[] {
  const month = complete.at(-1)
  const earlier = complete.slice(0, -1).slice(-6)
  if (!month || earlier.length < 3) return []
  const calculate = monthCalculator(data)
  const before = earlier.map((m) => new Map(calculate(m).categories.map((c) => [c.key, c.cents])))
  return calculate(month).categories.flatMap((c): Suggestion[] => {
    const category = categories.get(c.key)
    if (!category || c.key === CARD_BILL || c.key === 'fees' || c.key === UNCATEGORISED) return []
    const typical = median(before.map((m) => m.get(c.key) ?? 0))
    // Without usual spending there is nothing to compare with, as for a bill paid once a year.
    if (typical <= 0 || c.cents * 100 < typical * (100 + thresholds.aboveNormal)) return []
    const excess = c.cents - typical
    if (excess < LEAST) return []
    return [{
      fingerprint: `aboveNormal|${c.key}|${month}`, rule: 'aboveNormal', title: `${category.name} in ${monthName(month)}`, once: true,
      saving: category.essential ? null : excess, cost: c.cents, ids: c.ids, counted: c.ids,
      detail: `${formatEur(c.cents)}, compared with ${formatEur(typical)} in a typical month.${category.essential ? ' Essential, so compare prices.' : ''}`,
    }]
  })
}
