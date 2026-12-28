import { monthName, monthOf } from '../dates'
import { formatEur } from '../money'
import { groupBy, idsOf, sum, type Context, type Suggestion } from './context'

/** Many purchases from one merchant in the latest month. */
export function smallPurchases({ charges, recent, series, thresholds }: Context): Suggestion[] {
  const month = recent.at(-1)
  if (!month) return []
  const months = new Set(recent)
  const contracts = new Set(series.flatMap((s) => idsOf(s.charges)))
  const list = charges.filter((c) => months.has(monthOf(c.bookingDate)) && c.rawCategory !== 'cash' && c.rawCategory !== 'fees' && !contracts.has(c.id))
  return [...groupBy(list, (c) => c.merchantKey).values()].flatMap((group): Suggestion[] => {
    const now = group.filter((c) => monthOf(c.bookingDate) === month)
    if (now.length < thresholds.smallPurchases) return []
    const { merchant, merchantKey, essential } = now.at(-1)!
    const average = Math.round(sum(group) / recent.length)
    const visits = `${now.length} purchases in ${monthName(month)}`
    return [{
      fingerprint: `smallPurchases|${merchantKey}`, rule: 'smallPurchases', title: `Frequent purchases at ${merchant}`, once: false,
      saving: essential ? null : Math.round((sum(group) * 12 * thresholds.smallShare) / (recent.length * 100)),
      cost: essential ? sum(now) : sum(group),
      detail: essential ? `${visits}. Essential, so compare prices.` : `${visits}. ${thresholds.smallShare}% of ${formatEur(average)} a month × 12.`,
      ids: idsOf(essential ? now : group), counted: idsOf(group),
    }]
  })
}
