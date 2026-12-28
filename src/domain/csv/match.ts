/**
 * The matching key. THIS RULE IS FIXED: the original text is not kept, so keys that are
 * already stored can never be recalculated. Changing it would import everything twice.
 *
 * Key = keyed hash of account, booking date, amount in cents and the full original booking
 * text with all spaces removed, because banks insert line breaks inside words. When the
 * booking text is empty, the other text cells of the row take its place.
 */
export function keyMaterial(row: {
  accountId: string
  bookingDate: string
  amount: number
  bookingText: string
  otherText: string[]
}): string {
  const squeeze = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, '')
  const text = squeeze(row.bookingText) || row.otherText.map(squeeze).join('|')
  return ['v1', row.accountId, row.bookingDate, row.amount, text].join('\n')
}

export function countKeys(keys: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1)
  return counts
}

/**
 * Marks which rows are new. Two identical rows in one file are two real payments, so for
 * each key only the difference between the file and the stored transactions is added.
 */
export function selectNew(keys: string[], stored: Map<string, number>): boolean[] {
  const skip = new Map(stored)
  return keys.map((key) => {
    const left = skip.get(key) ?? 0
    if (left > 0) skip.set(key, left - 1)
    return left === 0
  })
}
