import { formatEur } from '../money'
import type { Context, Suggestion } from './context'
import { seriesTitle } from './recurring'

/** The latest charge of a series is clearly higher than the one before. */
export function priceRise({ series, thresholds }: Context): Suggestion[] {
  return series.flatMap((s): Suggestion[] => {
    const before = s.charges.at(-2)
    if (!s.interval || !before) return []
    // A bill that goes up and down with use, such as a phone bill, has no new price.
    if (s.charges.slice(0, -1).some((c) => c.cents >= s.last.cents)) return []
    const more = s.last.cents - before.cents
    if (more * 100 <= before.cents * thresholds.priceRise) return []
    const change = `From ${formatEur(before.cents)} to ${formatEur(s.last.cents)} ${s.interval.words}`
    const ids = [before.id, s.last.id]
    return [{
      fingerprint: `priceRise|${s.key}|${s.last.date}`, rule: 'priceRise', title: `${seriesTitle(s, series)} costs more`, once: false, cost: more, ids, counted: ids,
      saving: s.essential ? null : more * s.interval.perYear,
      detail: s.essential ? `${change}. Essential, so compare prices.`
        : `${change}. ${formatEur(more)}${s.interval.perYear > 1 ? ` × ${s.interval.perYear}` : ' more'}, if you get the old price back.`,
    }]
  })
}
