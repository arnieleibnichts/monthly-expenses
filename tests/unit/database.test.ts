import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { setCategory, setMerchantCategory, setSplits } from '../../src/data/corrections'
import { ExpensesDb } from '../../src/data/db'
import { buildPreview, openFile, saveImport, undoImport } from '../../src/data/importer'
import { monthCalculator } from '../../src/domain/month/month'

let db: ExpensesDb
let count = 0
beforeEach(() => { db = new ExpensesDb(`test-${++count}`) })
afterEach(() => db.close())

async function load(data: Uint8Array | string, account = 'a', file = 'file.csv') {
  const opened = (await openFile(db, file, typeof data === 'string' ? new TextEncoder().encode(data) : data))!
  const layout = { columns: opened.columns, dateOrder: opened.dateOrder ?? 'DMY' as const, decimal: opened.decimal }
  const preview = await buildPreview(db, opened.table, layout, account)
  const save = () => saveImport(db, {
    opened, layout, preview, account: { id: account, name: account, isNew: true }, coversFrom: preview.from, coversTo: preview.to,
  })
  return { opened, preview, save }
}
const csv = (...rows: string[]) => ['Datum;Text;Betrag', ...rows].join('\n')
const amounts = async () => (await db.transactions.toArray()).map((t) => t.amount).sort((a, b) => a - b)
const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`))

describe('import', () => {
  test('counts add up to the whole file, and nothing is saved before confirmation', async () => {
    const { preview, save } = await load(fixture('german-signed.csv'))
    expect(preview).toMatchObject({ total: 10, skipped: 0, zero: 1, unreadable: [], from: '2026-03-03', to: '2026-03-31' })
    expect(preview.add.length + preview.skipped + preview.zero + preview.unreadable.length).toBe(preview.total)
    expect(await db.transactions.count()).toBe(0)
    await save()
    expect(await db.transactions.count()).toBe(9)
  })
  test('what is stored holds no account, card or contract number', async () => {
    await (await load(fixture('german-signed.csv'), 'a', 'export_532013000.csv')).save()
    const everything = JSON.stringify(await Promise.all(db.tables.filter((t) => t.name !== 'settings').map((t) => t.toArray())))
    for (const secret of ['DE8937', '532013000', '0099887766', 'DE7551', '411111', 'AS-111', '5500001112']) expect(everything).not.toContain(secret)
    expect((await db.imports.toArray())[0]!.fileName).toBe('export_•••.csv')
  })
  test('the same file twice adds nothing', async () => {
    await (await load(fixture('german-signed.csv'))).save()
    const again = await load(fixture('german-signed.csv'))
    expect(again.opened).toMatchObject({ known: true, accountId: 'a' })
    expect(again.preview).toMatchObject({ skipped: 9, zero: 1, add: [] })
    await again.save()
    expect(await db.transactions.count()).toBe(9)
  })
  test('overlapping files keep real repeats', async () => {
    await (await load(csv('13.01.2026;x;-1,00', '13.01.2026;x;-1,00', '14.01.2026;y;-2,00'))).save()
    const next = await load(csv('13.01.2026;x;-1,00', '13.01.2026;x;-1,00', '13.01.2026;x;-1,00', '15.01.2026;z;-3,00'))
    expect(next.preview).toMatchObject({ skipped: 2 })
    await next.save()
    expect(await amounts()).toEqual([-300, -200, -100, -100, -100])
  })
  test('the same row in another account is a different transaction', async () => {
    await (await load(csv('13.01.2026;x;-1,00'))).save()
    expect((await load(csv('13.01.2026;x;-1,00'), 'b')).preview.add).toHaveLength(1)
  })
  test('a changed header asks again, a known one does not', async () => {
    await (await load(csv('13.01.2026;x;-1,00'))).save()
    expect((await load(csv('03.02.2026;x;-1,00'))).opened).toMatchObject({ known: true, dateOrder: 'DMY' })
    expect((await load('Datum;Text;Betrag;Neu\n03.02.2026;x;-1,00;1')).opened).toMatchObject({ known: false, dateOrder: null })
  })
  test('warns about rows that share a date and amount', async () => {
    await (await load(csv('13.01.2026;old;-1,00', '14.01.2026;same;-2,00'))).save()
    expect((await load(csv('13.01.2026;new;-1,00', '14.01.2026;same;-2,00', '14.01.2026;other;-2,00'))).preview.similar).toBe(1)
  })
  test('a failed save leaves nothing behind', async () => {
    const first = await load(csv('13.01.2026;x;-1,00'))
    const second = await load(csv('13.01.2026;x;-1,00'))
    await first.save()
    await expect(second.save()).rejects.toThrow('another tab')
    expect(await db.imports.count()).toBe(1)
    expect(await db.transactions.count()).toBe(1)
  })
})

describe('undo', () => {
  const january = csv('13.01.2026;x;-1,00', '13.01.2026;x;-1,00', '14.01.2026;y;-2,00')
  const february = csv('13.01.2026;x;-1,00', '14.01.2026;y;-2,00', '15.02.2026;z;-3,00')
  test('first import first', async () => {
    const a = await (await load(january)).save()
    const b = await (await load(february)).save()
    expect(await undoImport(db, a.id)).toEqual({ removed: 1, kept: 2 })
    expect(await amounts()).toEqual([-300, -200, -100])
    expect((await db.transactions.toArray()).every((t) => t.importId === b.id)).toBe(true)
    await undoImport(db, b.id)
    expect([await db.transactions.count(), await db.imports.count(), await db.importKeys.count()]).toEqual([0, 0, 0])
  })
  test('second import first', async () => {
    const a = await (await load(january)).save()
    const b = await (await load(february)).save()
    expect(await undoImport(db, b.id)).toEqual({ removed: 1, kept: 0 })
    expect(await amounts()).toEqual([-200, -100, -100])
    await undoImport(db, a.id)
    expect(await db.transactions.count()).toBe(0)
  })
})

describe('corrections', () => {
  const file = csv('13.01.2026;Laden Eins 1;-1,00', '14.01.2026;Laden Eins 1;-2,00', '15.01.2026;Laden Eins 1;-3,00')
  test('for a merchant: past, future and not the ones set by hand', async () => {
    await (await load(file)).save()
    const [a, b, c] = await db.transactions.orderBy('bookingDate').toArray()
    await setCategory(db, a!.id, 'health')
    await setMerchantCategory(db, b!.id, 'shopping')
    expect((await db.transactions.bulkGet([a!.id, b!.id, c!.id])).map((t) => t!.categoryId)).toEqual(['health', 'shopping', 'shopping'])
    const next = await load(csv('16.02.2026;Laden Eins 1;-4,00'))
    expect(next.preview.add[0]).toMatchObject({ categoryId: 'shopping', categorySource: 'userRule' })
    await setMerchantCategory(db, c!.id, 'other')
    expect(await db.merchantRules.count()).toBe(1)
  })
  test('a split must add up', async () => {
    await (await load(file)).save()
    const [a] = await db.transactions.toArray()
    const size = a!.amount
    await expect(setSplits(db, a!.id, [{ categoryId: 'health', amount: size }, { categoryId: 'other', amount: -1 }])).rejects.toThrow()
    await setSplits(db, a!.id, [{ categoryId: 'health', amount: size + 40 }, { categoryId: 'other', amount: -40 }])
    expect((await db.transactions.get(a!.id))!.splits).toHaveLength(2)
  })
})

test('transfers between own accounts do not change the expenses, in either import order', async () => {
  const spent = async () => {
    const [transactions, categories] = await Promise.all([db.transactions.toArray(), db.categories.toArray()])
    return monthCalculator({ transactions, categories, complete: new Set() })('2026-03').out.cents
  }
  const head = 'Buchungstag;Empfänger;Buchungstext;Betrag;IBAN Kontoinhaber'
  const main = `${head}\n13.03.2026;Sparkonto;Umbuchung an DE75 5121 0800 1245 1261 99 danke;-500,00;DE89370400440532013000\n14.03.2026;REWE;Einkauf bei REWE am Markt;-10,00;DE89370400440532013000`
  const savings = `${head}\n13.03.2026;Hauptkonto;Umbuchung von DE89370400440532013000 danke;500,00;DE75512108001245126199`
  await (await load(main, 'main')).save()
  expect(await spent()).toBe(51000)
  await (await load(savings, 'savings')).save()
  expect(await spent()).toBe(1000)
  expect((await db.transactions.toArray()).filter((t) => t.categorySource === 'transfer')).toHaveLength(2)
})

test('an older database is upgraded and keeps its data', async () => {
  const name = `old-${++count}`
  const old = new Dexie(name)
  old.version(1).stores({ settings: 'key' })
  await old.table('settings').put({ key: 'storageCheck', value: { createdAt: '2026-01-01', version: '0' } })
  old.close()
  const upgraded = new ExpensesDb(name)
  expect((await upgraded.settings.get('storageCheck'))!.value).toMatchObject({ version: '0' })
  expect(await upgraded.categories.count()).toBe(19)
  expect((await upgraded.settings.get('hashKey'))!.value).toMatch(/^[0-9a-f]{64}$/)
  upgraded.close()
})
