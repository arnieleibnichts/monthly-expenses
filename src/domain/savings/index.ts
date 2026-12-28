import { aboveNormal } from './aboveNormal'
import { createContext, type SavingsData, type Suggestion } from './context'
import { duplicate } from './duplicate'
import { fees } from './fees'
import { overlap } from './overlap'
import { priceRise } from './priceRise'
import { recurring } from './recurring'
import { smallPurchases } from './smallPurchases'
import type { Thresholds } from './thresholds'

export type { SavingsData, Suggestion } from './context'

const RULES = [recurring, priceRise, overlap, aboveNormal, fees, duplicate, smallPurchases]

export type Savings = {
  /** With a saving, highest first. */
  suggestions: Suggestion[]
  /** Worth a look, without a saving. */
  notes: Suggestion[]
  completeMonths: number
}

export function findSavings(data: SavingsData, thresholds: Thresholds): Savings {
  const context = createContext(data, thresholds)
  const all = RULES.flatMap((rule) => rule(context))
  return {
    suggestions: all.filter((s) => s.saving !== null && s.saving > 0)
      .sort((a, b) => b.saving! - a.saving! || a.fingerprint.localeCompare(b.fingerprint)),
    notes: all.filter((s) => s.saving === null).sort((a, b) => b.cost - a.cost || a.fingerprint.localeCompare(b.fingerprint)),
    completeMonths: context.complete.length,
  }
}
