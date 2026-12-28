import { formatEur } from '../money'
import { idsOf, type Context, type Suggestion } from './context'
import { contractKind } from './overlap'
import { yearlyCost, type Series } from './series'

const KIND_NAMES = { mobile: 'mobile', home: 'home phone or internet', video: 'video', music: 'music' }

/** Two contracts with one provider need more than its name to tell them apart. */
export function seriesTitle(s: Series, all: Series[]): string {
  const kind = all.some((x) => x !== s && x.merchant === s.merchant) ? contractKind(s) : undefined
  return kind ? `${s.merchant} (${KIND_NAMES[kind]})` : s.merchant
}

/** The whole yearly cost of a payment that comes back at a regular interval. */
export function recurring({ series }: Context): Suggestion[] {
  return series.map((s) => {
    const { interval, last } = s
    const price = `${formatEur(last.cents)}${interval ? ` ${interval.words}` : ''}`
    const base = {
      fingerprint: `recurring|${s.key}`, rule: 'recurring' as const, title: seriesTitle(s, series), once: false,
      cost: last.cents, ids: idsOf(s.charges), counted: idsOf(s.charges),
    }
    if (!interval) return { ...base, saving: null, detail: s.essential ? 'Likely recurring. Essential, so compare prices.' : 'Likely recurring. Three complete months will show it.' }
    if (s.essential) return { ...base, saving: null, detail: `Essential, ${price}.${s.last.merchantKey === 'RUNDFUNKBEITRAG' ? '' : ' Compare prices before renewal.'}` }
    return { ...base, saving: yearlyCost(s), detail: `${price}${interval.perYear > 1 ? ` × ${interval.perYear}` : ''}, if you cancel it.` }
  })
}
