import type { Category, CategorySource, MerchantRule, Transaction } from '../types'
import { CARD_BILL, INCOME, TRANSFERS } from './defaults'
import { looksLikePerson, paymentKind } from './merchant'
import { findBuiltIn, plain, translateBankCategory } from './rules'

export type CategoryContext = {
  categories: Category[]
  rules: MerchantRule[]
  /** Hashed IBANs of the user's accounts, by account. */
  ownIbans: { accountId: string; hash: string }[]
}

type Input = Pick<Transaction, 'accountId' | 'amount' | 'merchant' | 'description' | 'paymentType' | 'bankCategory' | 'ibanHashes'>
export type Categorised = { categoryId?: string; categorySource: CategorySource }

/** Words in a payment reference that make its purpose clear, also for payments to people. */
const REFERENCES: [RegExp, string][] = [
  [/(?<![A-Z])(?:KALTMIETE|WARMMIETE|MIETE|RENT)(?![A-Z])/, 'housing'],
  [/(?<![A-Z])(?:KONZERT|CONCERT)(?![A-Z])/, 'entertainment'],
  [/(?<![A-Z])(?:SPENDE|DONATION)(?![A-Z])/, 'donations'],
]

export const samePattern = (a: string, b: string) => plain(a) === plain(b)

/** Follows merged categories to the one that is still in use. */
export function resolveCategory(id: string | undefined, categories: Category[]): Category | undefined {
  let found = categories.find((c) => c.id === id)
  for (let i = 0; found?.mergedInto && i < categories.length; i++) found = categories.find((c) => c.id === found!.mergedInto)
  return found
}

function automatic(tx: Input): Categorised {
  const builtIn = findBuiltIn(tx.merchant, tx.amount)
  if (builtIn) return { categoryId: builtIn.categoryId, categorySource: 'builtInRule' }

  const kind = paymentKind(tx.paymentType, tx.description)
  const byKind = {
    cardBill: CARD_BILL, cash: 'cash', fee: 'fees',
    interest: tx.amount > 0 ? INCOME : 'fees',
    pay: tx.amount > 0 ? INCOME : undefined,
  }
  const kindCategory = kind && byKind[kind]
  if (kindCategory) return { categoryId: kindCategory, categorySource: 'paymentType' }

  if (looksLikePerson(tx.merchant)) {
    const clear = tx.amount < 0 && REFERENCES.find(([pattern]) => pattern.test(plain(tx.description)))
    return clear ? { categoryId: clear[1], categorySource: 'builtInRule' } : { categorySource: 'none' }
  }
  const bank = translateBankCategory(tx.bankCategory, tx.amount)
  return bank ? { categoryId: bank, categorySource: 'bank' } : { categorySource: 'none' }
}

/** The first step that gives an answer wins. Categories set by hand never reach this function. */
export function categorise(tx: Input, context: CategoryContext): Categorised {
  const own = context.ownIbans.some((o) => o.accountId !== tx.accountId && tx.ibanHashes?.includes(o.hash))
  if (own) return { categoryId: TRANSFERS, categorySource: 'transfer' }

  const guess = automatic(tx)
  const rules = context.rules.filter((r) => samePattern(r.pattern, tx.merchant))
  const rule = tx.amount < 0
    ? rules.find((r) => r.flow === 'out')
    : rules.find((r) => r.flow === 'in') ??
      (guess.categoryId === INCOME ? undefined : rules.find((r) => r.flow === 'out'))
  return rule ? { categoryId: rule.categoryId, categorySource: 'userRule' } : guess
}
