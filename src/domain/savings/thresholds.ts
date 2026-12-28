/** The numbers behind the savings rules. Settings can change every one of them. */
export type Thresholds = {
  minPayments: number
  amountLimit: number
  priceRise: number
  aboveNormal: number
  duplicateDays: number
  smallPurchases: number
  smallShare: number
}

export type ThresholdInfo = { key: keyof Thresholds; label: string; unit: string; initial: number; min: number; max: number }

export const THRESHOLDS: ThresholdInfo[] = [
  { key: 'minPayments', label: 'Payments that make a series', unit: 'payments', initial: 3, min: 3, max: 12 },
  { key: 'amountLimit', label: 'Amounts may differ by, without a mandate', unit: '%', initial: 10, min: 0, max: 50 },
  { key: 'priceRise', label: 'A price rise is more than', unit: '%', initial: 3, min: 0, max: 100 },
  { key: 'aboveNormal', label: 'A category is high when above normal by', unit: '%', initial: 20, min: 1, max: 500 },
  { key: 'duplicateDays', label: 'A possible duplicate falls within', unit: 'days', initial: 2, min: 0, max: 14 },
  { key: 'smallPurchases', label: 'Frequent purchases from one merchant in a month', unit: 'purchases', initial: 8, min: 3, max: 60 },
  { key: 'smallShare', label: 'Share of frequent purchases you could save', unit: '%', initial: 50, min: 1, max: 100 },
]

export const DEFAULT_THRESHOLDS = Object.fromEntries(THRESHOLDS.map((t) => [t.key, t.initial])) as Thresholds

export const validThreshold = (info: ThresholdInfo, value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= info.min && (value as number) <= info.max

/** Stored values, with the default in place of anything missing or out of range. */
export function readThresholds(stored: unknown): Thresholds {
  const values = (stored ?? {}) as Record<string, unknown>
  return Object.fromEntries(THRESHOLDS.map((t) => [t.key, validThreshold(t, values[t.key]) ? values[t.key] : t.initial])) as Thresholds
}
