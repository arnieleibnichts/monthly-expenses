import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createBackup, readBackup, restoreBackup } from '../../src/data/backup'
import { setMerchantCategory, setSplits } from '../../src/data/corrections'
import { ExpensesDb } from '../../src/data/db'
import { buildPreview, openFile, saveImport, undoImport } from '../../src/data/importer'
import {
  decide, deleteRule, mergeCategory, mergeTargets, removeEmptyAccount, renameAccount, saveCategory, saveThresholds, setRuleCategory, unmergeCategory,
} from '../../src/data/manage'
import { monthCalculator } from '../../src/domain/month/month'
import { DEFAULT_THRESHOLDS } from '../../src/domain/savings/thresholds'

let db: ExpensesDb
let other: ExpensesDb
let count = 0
beforeEach(() => { db = new ExpensesDb(`b-${++count}`); other = new ExpensesDb(`c-${count}`) })
afterEach(() => { db.close(); other.close() })

async function load(database: ExpensesDb, name = 'german-signed.csv') {
  const opened = (await openFile(database, name, new Uint8Array(readFileSync(`tests/fixtures/${name}`))))!
  const layout = { columns: opened.columns, dateOrder: opened.dateOrder ?? 'DMY' as const, decimal: opened.decimal }
  const preview = await buildPreview(database, opened.table, layout, 'a')
  const save = () => saveImport(database, { opened, layout, preview, account: { id: 'a', name: 'Main', isNew: true }, coversFrom: preview.from, coversTo: preview.to })
  return { preview, save }
}
const everything = async (database: ExpensesDb) =>
  Object.fromEntries(await Promise.all(database.tables.map(async (t) => [t.name, await t.toArray()] as const)))
const spent = async (database: ExpensesDb) => {
  const [transactions, categories] = [await database.transactions.toArray(), await database.categories.toArray()]
  const r = monthCalculator({ transactions, categories, complete: new Set() })('2026-03')
  return [r.out.cents, r.categories.map((c) => [c.key, c.cents])]
}
const byMerchant = async (merchant: string) => (await db.transactions.where('merchant').equals(merchant).toArray())[0]!
/** Changes the content and makes the checksum fit again. */
function forge(json: string, change: (content: Record<string, Record<string, unknown>[]>) => void) {
  const file = JSON.parse(json)
  change(file.content)
  file.checksum = createHash('sha256').update(JSON.stringify(file.content)).digest('hex')
  return JSON.stringify(file)
}

describe('backup', () => {
  test('a restore into an empty browser gives the same data, and matching still works', async () => {
    await (await load(db)).save()
    const vodafone = await byMerchant('Vodafone')
    await setSplits(db, vodafone.id, [{ categoryId: 'phone', amount: vodafone.amount + 100 }, { categoryId: 'other', amount: -100 }])
    await setMerchantCategory(db, (await byMerchant('Erika Mustermann')).id, 'shopping')
    await decide(db, 'fees|Account fee', 'cut')
    await saveThresholds(db, { ...DEFAULT_THRESHOLDS, priceRise: 9 })
    await other.settings.put({ key: 'storageCheck', value: { createdAt: '2026-01-01', version: 'mine' } })

    const { json, createdAt } = await createBackup(db)
    await restoreBackup(other, await readBackup(json))
    const [a, b] = [await everything(db), await everything(other)]
    expect({ ...b, settings: [] }).toEqual({ ...a, settings: [] })
    expect((await other.settings.get('hashKey'))!.value).toBe((await db.settings.get('hashKey'))!.value)
    expect((await other.settings.get('storageCheck'))!.value).toMatchObject({ version: 'mine' })
    expect((await other.settings.get('lastBackup'))!.value).toBe(createdAt)
    expect(await spent(other)).toEqual(await spent(db))
    expect((await load(other)).preview).toMatchObject({ skipped: 9, add: [] })
  })
  test('a restore replaces what was there', async () => {
    const { json } = await createBackup(db)
    await (await load(other)).save()
    await restoreBackup(other, await readBackup(json))
    expect(await other.transactions.count()).toBe(0)
  })
  test('a damaged or foreign file is refused', async () => {
    await (await load(db)).save()
    const { json } = await createBackup(db)
    await expect(readBackup(json.slice(0, -20))).rejects.toThrow('damaged')
    await expect(readBackup(json.replace('-2340', '-2341'))).rejects.toThrow('damaged')
    await expect(readBackup('{"a":1}')).rejects.toThrow('not a backup')
    await expect(readBackup(json.replace('"version":1', '"version":2'))).rejects.toThrow('newer version')
  })
  test.each<[string, Parameters<typeof forge>[1]]>([
    ['a decimal amount', (c) => { c.transactions![0]!.amount = 1.5 }],
    ['an unknown category', (c) => { c.transactions![0]!.categoryId = 'nowhere' }],
    ['an unknown account', (c) => { c.accounts = [] }],
    ['the same transaction twice', (c) => { c.transactions!.push(c.transactions![0]!) }],
    ['a split that does not add up', (c) => { c.transactions![0]!.splits = [{ categoryId: 'other', amount: 1 }] }],
    ['no hashing key', (c) => { c.settings = [] }],
    ['a missing table', (c) => { delete c.imports }],
    ['an unknown field', (c) => { c.imports![0]!.extra = 1 }],
  ])('refuses %s', async (_, change) => {
    await (await load(db)).save()
    await expect(readBackup(forge((await createBackup(db)).json, change))).rejects.toThrow('damaged')
  })
  test('a restore that fails leaves everything as it was', async () => {
    await (await load(other)).save()
    const before = await everything(other)
    const backup = await readBackup((await createBackup(db)).json)
    backup.content.accounts = [{ id: 'x', name: 'x' }, { id: 'x', name: 'x' }]
    await expect(restoreBackup(other, backup)).rejects.toThrow()
    expect(await everything(other)).toEqual(before)
  })
})

describe('settings', () => {
  test('categories: add, rename, mark essential', async () => {
    await saveCategory(db, { name: '  Pets ', kind: 'expense', essential: false })
    const pets = (await db.categories.toArray()).find((c) => c.name === 'Pets')!
    await saveCategory(db, { id: pets.id, name: 'Animals', kind: 'income', essential: true })
    expect(await db.categories.get(pets.id)).toEqual({ id: pets.id, name: 'Animals', kind: 'expense', essential: true })
    await expect(saveCategory(db, { name: 'groceries', kind: 'expense', essential: false })).rejects.toThrow('has this name')
    await expect(saveCategory(db, { name: ' ', kind: 'expense', essential: false })).rejects.toThrow('Enter a name')
  })
  test('a merge moves the amounts and can be undone', async () => {
    await (await load(db)).save()
    const before = await spent(db)
    await mergeCategory(db, 'phone', 'subscriptions')
    const merged = (await spent(db)) as [number, [string, number][]]
    expect(merged[0]).toBe(before[0])
    expect(merged[1].find(([k]) => k === 'subscriptions')).toEqual(['subscriptions', 3999])
    expect(merged[1].some(([k]) => k === 'phone')).toBe(false)
    await expect(mergeCategory(db, 'subscriptions', 'phone')).rejects.toThrow()
    await saveCategory(db, { name: 'Phone and internet', kind: 'expense', essential: false })
    await unmergeCategory(db, 'phone')
    expect((await db.categories.get('phone'))!.name).toBe('Phone and internet 2')
    expect(await spent(db)).toEqual(before)
  })
  test('categories with a meaning of their own cannot be merged', async () => {
    const all = await db.categories.toArray()
    for (const id of ['card-bill', 'income', 'transfers']) expect(mergeTargets(all.find((c) => c.id === id)!, all)).toEqual([])
    const targets = mergeTargets(all.find((c) => c.id === 'phone')!, all).map((c) => c.id)
    expect(targets).toContain('housing')
    for (const id of ['phone', 'card-bill', 'income', 'transfers']) expect(targets).not.toContain(id)
  })
  test('a rule can be changed and deleted, and the transactions follow', async () => {
    await (await load(db)).save()
    const id = (await byMerchant('Erika Mustermann')).id
    await setMerchantCategory(db, id, 'shopping')
    const rule = (await db.merchantRules.toArray())[0]!
    expect(await setRuleCategory(db, rule.id, 'health')).toBe(1)
    expect((await db.transactions.get(id))!.categoryId).toBe('health')
    expect(await deleteRule(db, rule.id)).toBe(1)
    expect((await db.transactions.get(id))!.categoryId).toBeUndefined()
  })
  test('accounts: rename, and remove only without imports', async () => {
    const record = await (await load(db)).save()
    await renameAccount(db, 'a', ' Daily ')
    expect((await db.accounts.get('a'))!.name).toBe('Daily')
    await expect(removeEmptyAccount(db, 'a')).rejects.toThrow('still has imports')
    await undoImport(db, record.id)
    await removeEmptyAccount(db, 'a')
    expect([await db.accounts.count(), await db.mappings.count()]).toEqual([0, 0])
  })
  test('the same decision twice takes it back', async () => {
    await decide(db, 'x', 'cut')
    await decide(db, 'x', 'keep')
    expect((await db.decisions.toArray()).map((d) => d.choice)).toEqual(['keep'])
    await decide(db, 'x', 'keep')
    expect(await db.decisions.count()).toBe(0)
  })
})
