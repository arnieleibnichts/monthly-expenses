import { CARD_BILL, INCOME, TRANSFERS } from '../domain/categories/defaults'
import type { Thresholds } from '../domain/savings/thresholds'
import type { Category, Decision } from '../domain/types'
import type { ExpensesDb } from './db'
import { recategorise } from './importer'

/** The app gives these a meaning of their own, so they can be renamed but not merged. */
const FIXED = [CARD_BILL, INCOME, TRANSFERS]
export const canMerge = (c: Category) => !FIXED.includes(c.id)
export const mergeTargets = (c: Category, categories: Category[]) => canMerge(c)
  ? categories.filter((t) => t.id !== c.id && t.kind === c.kind && !t.mergedInto && t.id !== CARD_BILL) : []

function cleanName(name: string, others: Category[]): string {
  const clean = name.trim().replace(/\s+/g, ' ')
  if (!clean) throw new Error('Enter a name.')
  if (others.some((c) => !c.mergedInto && c.name.toLowerCase() === clean.toLowerCase())) throw new Error('Another category has this name.')
  return clean
}

export async function saveCategory(database: ExpensesDb, category: Pick<Category, 'name' | 'kind' | 'essential'> & { id?: string }): Promise<void> {
  await database.transaction('rw', database.categories, async () => {
    const all = await database.categories.toArray()
    const old = all.find((c) => c.id === category.id)
    const name = cleanName(category.name, all.filter((c) => c.id !== category.id))
    const kind = old?.kind ?? category.kind
    await database.categories.put({
      ...old, id: old?.id ?? crypto.randomUUID(), name, kind, essential: kind === 'expense' && category.essential,
    })
  })
}

/** The transactions keep their category, which now points to the other one. This makes a merge easy to undo. */
export async function mergeCategory(database: ExpensesDb, id: string, into: string): Promise<void> {
  await database.transaction('rw', database.categories, async () => {
    const all = await database.categories.toArray()
    const category = all.find((c) => c.id === id)
    if (!category || !mergeTargets(category, all).some((t) => t.id === into)) throw new Error('These categories cannot be merged.')
    await database.categories.put({ ...category, mergedInto: into })
  })
}

export async function unmergeCategory(database: ExpensesDb, id: string): Promise<void> {
  await database.transaction('rw', database.categories, async () => {
    const all = await database.categories.toArray()
    const category = all.find((c) => c.id === id)
    if (!category) return
    const taken = (name: string) => all.some((c) => c.id !== id && !c.mergedInto && c.name.toLowerCase() === name.toLowerCase())
    const { mergedInto: _old, ...rest } = category
    let name = rest.name
    for (let n = 2; taken(name); n++) name = `${rest.name} ${n}`
    await database.categories.put({ ...rest, name })
  })
}

export async function setRuleCategory(database: ExpensesDb, id: string, categoryId: string): Promise<number> {
  return database.transaction('rw', database.tables, async () => {
    await database.merchantRules.where('id').equals(id).modify({ categoryId })
    return recategorise(database)
  })
}

export async function deleteRule(database: ExpensesDb, id: string): Promise<number> {
  return database.transaction('rw', database.tables, async () => {
    await database.merchantRules.delete(id)
    return recategorise(database)
  })
}

export async function renameAccount(database: ExpensesDb, id: string, name: string): Promise<void> {
  const clean = name.trim()
  if (!clean) throw new Error('Enter a name.')
  await database.accounts.where('id').equals(id).modify({ name: clean })
}

/** Only for an account whose imports were all undone. */
export async function removeEmptyAccount(database: ExpensesDb, id: string): Promise<void> {
  await database.transaction('rw', database.tables, async () => {
    if (await database.imports.where('accountId').equals(id).count()) throw new Error('This account still has imports.')
    await database.mappings.where('accountId').equals(id).delete()
    await database.accounts.delete(id)
    await recategorise(database)
  })
}

/** Choosing the same answer again takes the decision back. */
export async function decide(database: ExpensesDb, fingerprint: string, choice: Decision['choice']): Promise<void> {
  await database.transaction('rw', database.decisions, async () => {
    const old = await database.decisions.get(fingerprint)
    if (old?.choice === choice) await database.decisions.delete(fingerprint)
    else await database.decisions.put({ fingerprint, choice, decidedAt: new Date().toISOString() })
  })
}

export const saveThresholds = (database: ExpensesDb, value: Thresholds) => database.settings.put({ key: 'thresholds', value })
export const resetThresholds = (database: ExpensesDb) => database.settings.delete('thresholds')
