import type { Category, CategoryKind } from '../types'

const make = (id: string, name: string, essential = false, kind: CategoryKind = 'expense'): Category => ({
  id, name, kind, essential,
})

export const DEFAULT_CATEGORIES: Category[] = [
  make('housing', 'Housing', true),
  make('utilities', 'Utilities', true),
  make('phone', 'Phone and internet'),
  make('insurance', 'Insurance', true),
  make('groceries', 'Groceries', true),
  make('eating-out', 'Eating out'),
  make('transport', 'Transport'),
  make('shopping', 'Shopping'),
  make('health', 'Health', true),
  make('subscriptions', 'Subscriptions'),
  make('entertainment', 'Entertainment'),
  make('travel', 'Travel'),
  make('donations', 'Donations'),
  make('fees', 'Fees and interest'),
  make('card-bill', 'Credit card bill'),
  make('cash', 'Cash'),
  make('other', 'Other'),
  make('income', 'Income', false, 'income'),
  make('transfers', 'Transfers', false, 'transfer'),
]

export const CARD_BILL = 'card-bill'
export const TRANSFERS = 'transfers'
export const INCOME = 'income'
