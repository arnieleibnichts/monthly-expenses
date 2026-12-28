export type Account = { id: string; name: string; ibanHash?: string }

export type DateOrder = 'DMY' | 'MDY' | 'YMD'
export type DecimalMark = ',' | '.'

export const FIELDS = [
  'bookingDate',
  'purchaseDate',
  'amount',
  'debit',
  'credit',
  'payee',
  'payer',
  'description',
  'reference',
  'paymentType',
  'bankCategory',
  'currency',
  'ownIban',
  'otherIban',
  'mandate',
  'creditorId',
] as const
export type Field = (typeof FIELDS)[number]
export type Columns = Partial<Record<Field, number>>

export type ColumnMapping = {
  id: string
  accountId: string
  headerFingerprint: string
  delimiter: string
  encoding: string
  headerRow: number
  dateOrder: DateOrder
  decimal: DecimalMark
  columns: Columns
}

export type Import = {
  id: string
  accountId: string
  importedAt: string
  /** Masked. */
  fileName: string
  coversFrom: string
  coversTo: string
  added: number
  skipped: number
  unreadable: number
  zeroAmount: number
}

export type ImportKey = { importId: string; key: string; count: number }

export type CategorySource =
  | 'user'
  | 'transfer'
  | 'userRule'
  | 'builtInRule'
  | 'paymentType'
  | 'bank'
  | 'none'

export type Split = { categoryId: string; amount: number }

export type Transaction = {
  id: string
  accountId: string
  importId: string
  bookingDate: string
  purchaseDate?: string
  /** Whole cents, negative for money out. */
  amount: number
  currency: 'EUR'
  paymentType?: string
  /** Masked. */
  description: string
  merchant: string
  bankCategory?: string
  /** Empty means uncategorised. */
  categoryId?: string
  categorySource: CategorySource
  splits?: Split[]
  /** Marked by the user as a bill that is paid once a year. */
  yearly?: boolean
  mandateHash?: string
  /** Keyed hashes of the IBANs in the row, used to find own transfers. */
  ibanHashes?: string[]
  matchKey: string
}

export type CategoryKind = 'expense' | 'income' | 'transfer'
export type Category = {
  id: string
  name: string
  kind: CategoryKind
  essential: boolean
  mergedInto?: string
}

/**
 * `flow` is the direction of the payment that was corrected. An "out" rule also
 * covers refunds, but not money that is clearly income, such as a marketplace payout.
 */
export type MerchantRule = {
  id: string
  pattern: string
  flow: 'out' | 'in'
  categoryId: string
  createdAt: string
}

export type Decision = {
  fingerprint: string
  choice: 'cut' | 'keep' | 'notRelevant'
  decidedAt: string
}

export type Setting = { key: string; value: unknown }
