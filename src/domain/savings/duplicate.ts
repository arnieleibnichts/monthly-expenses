import { dayAndMonth, daysBetween } from '../dates'
import { formatEur } from '../money'
import { groupBy, idsOf, isRecent, type Charge, type Context, type Suggestion } from './context'

/** Two contracts with one provider can have the same price, and are told apart by their mandates. */
const twoContracts = (a: Charge, b: Charge) => Boolean(a.mandate && b.mandate && a.mandate !== b.mandate && !a.bought && !b.bought)

/** Buying the same thing for the same price again, such as a parcel stamp, is a habit and not a mistake. */
const isHabit = (chain: Charge[], all: Charge[]) =>
  all.length > chain.length && chain.every((c, i) => c.bought && c.date !== chain[i - 1]?.date)

/** The same amount to the same merchant within a few days. */
export function duplicate(context: Context): Suggestion[] {
  const list = context.charges.filter((c) => c.rawCategory !== 'cash' && isRecent(c, context))
  return [...groupBy(list, (c) => `${c.merchantKey}|${c.cents}`).values()].flatMap((group) => {
    const chains: Charge[][] = []
    for (const c of group) {
      const chain = chains.find((x) => {
        const before = x.at(-1)!
        return daysBetween(before.date, c.date) <= context.thresholds.duplicateDays && !twoContracts(before, c)
      })
      if (chain) chain.push(c)
      else chains.push([c])
    }
    return chains.filter((x) => x.length > 1 && !isHabit(x, group)).map((x): Suggestion => {
      const [first, last] = [x[0]!, x.at(-1)!]
      const days = first.date === last.date ? `on ${dayAndMonth(first.date)}` : `between ${dayAndMonth(first.date)} and ${dayAndMonth(last.date)}`
      return {
        fingerprint: `duplicate|${first.merchantKey}|${first.cents}|${first.date}`, rule: 'duplicate', title: `${first.merchant}, charged twice?`.replace('twice', x.length > 2 ? `${x.length} times` : 'twice'),
        once: true, saving: first.essential ? null : first.cents, cost: first.cents,
        detail: `${formatEur(first.cents)} was charged ${x.length === 2 ? 'twice' : `${x.length} times`} ${days}. Check whether one is a mistake.`,
        ids: idsOf(x), counted: [last.id],
      }
    })
  })
}
