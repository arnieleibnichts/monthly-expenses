import { daysBetween } from '../dates'
import { median } from '../month/month'
import type { Charge } from './context'
import type { Thresholds } from './thresholds'

export type Interval = { min: number; max: number; perYear: number; words: string }

/** Days between two payments, and how the price is written. */
export const INTERVALS: Interval[] = [
  { min: 6, max: 8, perYear: 52, words: 'a week' },
  { min: 26, max: 35, perYear: 12, words: 'a month' },
  { min: 84, max: 98, perYear: 4, words: 'a quarter' },
  { min: 175, max: 190, perYear: 2, words: 'every six months' },
  { min: 350, max: 380, perYear: 1, words: 'a year' },
]

export type Series = {
  key: string
  merchant: string
  /** Oldest first. */
  charges: Charge[]
  last: Charge
  /** Null while there is too little history to know. */
  interval: Interval | null
  essential: boolean
}

/** Kinds of spending that come with a contract. Used only while the history is short. */
const CONTRACTS = new Set(['housing', 'utilities', 'phone', 'insurance', 'subscriptions', 'donations'])
/** Bank fees have a rule of their own, and taking out cash is no contract. */
const NOT_SERIES = new Set(['fees', 'cash'])
/** A payment may arrive this many days late before the contract counts as ended. */
export const GRACE = 7

function seriesKey(c: Charge): string {
  // One mandate can serve many shops, as with PayPal, so the merchant is part of the key.
  return c.mandate ? `${c.mandate}:${c.merchantKey}` : c.merchantKey
}

/** The latest unbroken run of payments at one regular interval. */
function regularRun(charges: Charge[], thresholds: Thresholds): { run: Charge[]; interval: Interval } | null {
  // The same amount again within two days is a possible duplicate and must not break the rhythm.
  const list = charges.filter((c, i) => {
    const before = charges[i - 1]
    return !before || before.cents !== c.cents || daysBetween(before.date, c.date) > 2
  })
  if (list.length < thresholds.minPayments) return null
  const gap = (i: number) => daysBetween(list[i - 1]!.date, list[i]!.date)
  const interval = INTERVALS.find((x) => gap(list.length - 1) >= x.min && gap(list.length - 1) <= x.max)
  if (!interval) return null
  let start = list.length - 1
  while (start > 0 && gap(start) >= interval.min && gap(start) <= interval.max) start--
  for (; list.length - start >= thresholds.minPayments; start++) {
    const run = list.slice(start)
    if (run[0]!.mandate) return { run, interval }
    const middle = median(run.map((c) => c.cents))
    if (run.every((c) => Math.abs(c.cents - middle) * 100 <= middle * thresholds.amountLimit)) return { run, interval }
  }
  return null
}

export function findSeries(charges: Charge[], thresholds: Thresholds, until: (accountId: string) => string, short: boolean): Series[] {
  const groups = new Map<string, Charge[]>()
  for (const c of charges) {
    if (NOT_SERIES.has(c.rawCategory ?? '')) continue
    groups.set(seriesKey(c), [...(groups.get(seriesKey(c)) ?? []), c])
  }
  const found: Series[] = []
  for (const [key, group] of groups) {
    const regular = regularRun(group, thresholds)
    const last = group.at(-1)!
    const base = { key, merchant: last.merchant, last, essential: last.essential }
    if (regular && daysBetween(last.date, until(last.accountId)) <= regular.interval.max + GRACE) {
      found.push({ ...base, charges: regular.run, last: regular.run.at(-1)!, interval: short ? null : regular.interval })
    } else if (short && last.mandate && !last.bought && CONTRACTS.has(last.rawCategory ?? '')) {
      // The bank's word "wiederholend" is not looked at, because shops use it too.
      found.push({ ...base, charges: group, interval: null })
    }
  }
  return found
}

export const yearlyCost = (s: Series) => (s.interval ? s.last.cents * s.interval.perYear : 0)
