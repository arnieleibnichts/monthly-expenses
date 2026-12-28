import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { setCategory } from '../../src/data/corrections'
import { ExpensesDb } from '../../src/data/db'
import { buildPreview, openFile, saveImport } from '../../src/data/importer'
import { monthCalculator } from '../../src/domain/month/month'

/**
 * Checks a real export that stays on this computer. `private/november.json` holds what it should give:
 * { month, rows, totals: { categoryId: [payments, cents] }, corrections: [[amount in cents, categoryId]] }
 */
const files = ['private/november.csv', 'private/november.json'] as const

test.skipIf(!files.every((f) => existsSync(f)))('the real sample gives the expected category totals', async () => {
  const expected = JSON.parse(readFileSync(files[1], 'utf8')) as {
    month: string; rows: number; totals: Record<string, [number, number]>; corrections: [number, string][]
  }
  const db = new ExpensesDb('november')
  const opened = (await openFile(db, 'november.csv', new Uint8Array(readFileSync(files[0]))))!
  const layout = { columns: opened.columns, dateOrder: opened.dateOrder!, decimal: opened.decimal }
  const preview = await buildPreview(db, opened.table, layout, 'a')
  expect(preview.total).toBe(expected.rows)
  expect(preview.unreadable).toEqual([])
  const sorted = preview.add.filter((t) => t.categoryId).length
  expect(sorted / preview.add.length).toBeGreaterThanOrEqual(0.85)
  await saveImport(db, { opened, layout, preview, account: { id: 'a', name: 'Main', isNew: true }, coversFrom: preview.from, coversTo: preview.to })

  for (const [amount, categoryId] of expected.corrections) {
    const [match, ...more] = (await db.transactions.toArray()).filter((t) => t.amount === amount && t.categoryId !== categoryId)
    expect(more).toEqual([])
    await setCategory(db, match!.id, categoryId)
  }
  const result = monthCalculator({ transactions: await db.transactions.toArray(), categories: await db.categories.toArray(), complete: new Set() })(expected.month)
  expect(Object.fromEntries(result.categories.map((c) => [c.key, [c.ids.length, c.cents]]))).toEqual(expected.totals)
  db.close()
})
