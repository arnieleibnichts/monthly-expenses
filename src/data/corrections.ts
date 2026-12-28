import { samePattern } from '../domain/categories/categorise'
import type { MerchantRule, Split, Transaction } from '../domain/types'
import type { ExpensesDb } from './db'
import { recategorise } from './importer'

const flowOf = (t: Pick<Transaction, 'amount'>) => (t.amount < 0 ? 'out' as const : 'in' as const)

/** Changes one transaction only. No rule will change it again. */
export async function setCategory(database: ExpensesDb, id: string, categoryId: string): Promise<void> {
  await database.transactions.where('id').equals(id).modify((t) => {
    t.categoryId = categoryId
    t.categorySource = 'user'
    delete t.splits
  })
}

/**
 * Remembers the category for a merchant and applies it to past payments. Transactions
 * set by hand stay as they are, apart from the one that is being corrected.
 */
export async function setMerchantCategory(database: ExpensesDb, id: string, categoryId: string): Promise<void> {
  await database.transaction('rw', database.tables, async () => {
    const tx = await database.transactions.get(id)
    if (!tx) return
    const flow = flowOf(tx)
    const old = (await database.merchantRules.toArray()).find((r) => r.flow === flow && samePattern(r.pattern, tx.merchant))
    const rule: MerchantRule = {
      id: old?.id ?? crypto.randomUUID(), pattern: tx.merchant, flow, categoryId, createdAt: new Date().toISOString(),
    }
    await database.merchantRules.put(rule)
    await database.transactions.where('id').equals(id).modify((t) => {
      t.categoryId = categoryId
      t.categorySource = 'userRule'
      delete t.splits
    })
    await recategorise(database)
  })
}

export async function setSplits(database: ExpensesDb, id: string, splits: Split[]): Promise<void> {
  await database.transactions.where('id').equals(id).modify((t) => {
    if (splits.length < 2) throw new Error('A split needs at least two parts.')
    if (splits.reduce((n, s) => n + s.amount, 0) !== t.amount) throw new Error('The parts do not add up to the amount.')
    delete t.categoryId
    t.categorySource = 'user'
    t.splits = splits
  })
}

export async function setYearly(database: ExpensesDb, id: string, yearly: boolean): Promise<void> {
  await database.transactions.where('id').equals(id).modify((t) => {
    if (yearly) t.yearly = true
    else delete t.yearly
  })
}
