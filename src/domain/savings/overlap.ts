import { plain } from '../categories/rules'
import { daysBetween } from '../dates'
import { formatEur } from '../money'
import { groupBy, idsOf, isRecent, type Context, type Suggestion } from './context'
import { GRACE, INTERVALS, yearlyCost, type Series } from './series'

const KINDS = {
  mobile: { name: 'mobile contracts', merchants: ['ALDI TALK', 'CONGSTAR', 'O2', 'DRILLISCH', 'FREENET'], words: /MOBIL|HANDY|PREPAID|(?<![A-Z])SIM(?![A-Z])|SMARTPHONE/ },
  home: { name: 'home phone or internet contracts', merchants: ['PYUR', 'NETCOLOGNE'], words: /INTERNET|(?<![A-Z])V?DSL|FESTNETZ|KABEL|GLASFASER|(?<![A-Z])FIB(?:ER|RE)(?![A-Z])|BROADBAND/ },
  video: { name: 'video services', merchants: ['NETFLIX', 'DISNEY+', 'AMAZON PRIME', 'SKY', 'WOW', 'RTL+', 'DAZN'], words: null },
  music: { name: 'music services', merchants: ['SPOTIFY', 'DEEZER'], words: null },
}
type Kind = keyof typeof KINDS
const NUMBERS = ['', '', 'Two', 'Three', 'Four', 'Five', 'Six']

/** What a contract is for. Undefined when the text does not say, because a guess could be wrong. */
export function contractKind(s: Series): Kind | undefined {
  const phone = s.last.rawCategory === 'phone'
  if (!phone && s.last.rawCategory !== 'subscriptions') return undefined
  const kinds: Kind[] = phone ? ['home', 'mobile'] : ['video', 'music']
  const text = plain(`${s.merchant} ${s.last.description}`)
  const matching = kinds.filter((k) => KINDS[k].words?.test(text))
  // A text that names both, such as a company name with "Mobil" in it, is not clear.
  if (matching.length) return matching.length === 1 ? matching[0] : undefined
  return kinds.find((k) => KINDS[k].merchants.includes(plain(s.merchant)))
}

/** Several running contracts for the same thing. The cheapest one could go. */
export function overlap(context: Context): Suggestion[] {
  return [...contracts(context), ...broadcastingFees(context)]
}

function contracts({ series }: Context): Suggestion[] {
  const known = series.filter((s) => contractKind(s) !== undefined)
  return [...groupBy(known, (s) => contractKind(s)!)].flatMap(([kind, group]): Suggestion[] => {
    if (group.length < 2) return []
    const all = [...group].sort((a, b) => yearlyCost(a) - yearlyCost(b) || a.last.cents - b.last.cents)
    const cheapest = all[0]!
    const certain = all.every((s) => s.interval) && !cheapest.essential
    return [{
      fingerprint: `overlap|${kind}|${all.map((s) => s.key).sort().join('|')}`, rule: 'overlap', once: false,
      title: `${NUMBERS[all.length] ?? all.length} ${KINDS[kind as Kind].name}`,
      saving: certain ? yearlyCost(cheapest) : null,
      detail: certain
        ? `The cheapest one, ${cheapest.merchant}, costs ${formatEur(cheapest.last.cents)} ${cheapest.interval!.words}${cheapest.interval!.perYear > 1 ? ` × ${cheapest.interval!.perYear}` : ''}.`
        : `${all.map((s) => s.merchant).join(', ')}. Check whether you need all of them.`,
      cost: all.reduce((n, s) => n + s.last.cents, 0),
      ids: all.flatMap((s) => idsOf(s.charges)), counted: idsOf(cheapest.charges),
    }]
  })
}

/**
 * The German broadcasting fee is due once per home, so a second mandate for it is worth a look
 * although the fee is essential. Two payments under a mandate are enough, because it comes every quarter.
 */
function broadcastingFees(context: Context): Suggestion[] {
  const paid = context.charges.filter((c) => c.merchantKey === 'RUNDFUNKBEITRAG' && c.mandate && isRecent(c, context))
  const running = [...groupBy(paid, (c) => c.mandate!).values()].flatMap((charges) => {
    const [before, last] = [charges.at(-2), charges.at(-1)!]
    if (!before) return []
    const gap = daysBetween(before.date, last.date)
    const interval = INTERVALS.find((x) => gap >= x.min && gap <= x.max)
    if (!interval || daysBetween(last.date, context.until(last.accountId)) > interval.max + GRACE) return []
    return [{ charges, last, interval, yearly: last.cents * interval.perYear }]
  }).sort((a, b) => a.yearly - b.yearly)
  if (running.length < 2) return []
  const { charges, last, interval, yearly } = running[0]!
  return [{
    fingerprint: `overlap|broadcast|${running.map((r) => r.last.mandate).sort().join('|')}`, rule: 'overlap', once: false,
    title: `${NUMBERS[running.length] ?? running.length} broadcasting fees`, saving: yearly,
    detail: `You pay under ${(NUMBERS[running.length] ?? `${running.length}`).toLowerCase()} contribution numbers, but one per home is enough and a second home can be exempted. ${formatEur(last.cents)} ${interval.words}${interval.perYear > 1 ? ` × ${interval.perYear}` : ''}.`,
    cost: running.reduce((n, r) => n + r.last.cents, 0),
    ids: running.flatMap((r) => idsOf(r.charges)), counted: idsOf(charges),
  }]
}
