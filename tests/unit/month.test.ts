import { describe, expect, test } from 'vitest'
import { DEFAULT_CATEGORIES } from '../../src/domain/categories/defaults'
import { filterTransactions, NO_FILTERS, readFilters, writeFilters } from '../../src/domain/filter'
import { completeMonths } from '../../src/domain/month/coverage'
import { median, monthCalculator, pieSlices, spreadCents } from '../../src/domain/month/month'
import type { Transaction } from '../../src/domain/types'

let n = 0
const tx = (bookingDate: string, amount: number, categoryId?: string, more: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`, accountId: 'a', importId: 'i', bookingDate, amount, currency: 'EUR', description: '', merchant: categoryId ?? 'Unknown',
  categorySource: categoryId ? 'builtInRule' : 'none', matchKey: '', ...(categoryId ? { categoryId } : {}), ...more,
})
const data = (transactions: Transaction[], complete: string[] = []) => ({ transactions, categories: DEFAULT_CATEGORIES, complete: new Set(complete) })

describe('monthly figures', () => {
  const list = [
    tx('2026-03-01', -1000, 'groceries'), tx('2026-03-31', 300, 'groceries'), tx('2026-03-05', -5000, 'card-bill'), tx('2026-03-06', -7000, 'transfers'),
    tx('2026-03-07', 9000, 'income'), tx('2026-03-08', 200), tx('2026-03-09', -400), tx('2026-04-01', -99, 'groceries'),
    tx('2026-03-10', -1000, undefined, { splits: [{ categoryId: 'shopping', amount: -600 }, { categoryId: 'health', amount: -400 }], categorySource: 'user', merchant: 'Drugstore' }),
  ]
  const r = monthCalculator(data(list))('2026-03')
  test('money out less refunds, without transfers', () => expect(r.out.cents).toBe(700 + 5000 + 400 + 1000))
  test('money in has income and open credits', () => expect(r.in.cents).toBe(9200))
  test('without the card bill', () => expect(r.withoutCard.cents).toBe(2100))
  test('categories, with a split in both of its own', () =>
    expect(r.categories.map((c) => [c.key, c.cents])).toEqual([['card-bill', 5000], ['groceries', 700], ['shopping', 600], ['health', 400], ['none', 400]]))
  test('a merchant counts a split once', () => expect(r.merchants.find((m) => m.key === 'Drugstore')).toMatchObject({ cents: 1000, ids: [list[8]!.id] }))
  test('every figure opens exactly its transactions', () => {
    const d = data(list)
    const open = (f: object) => filterTransactions(d, { ...NO_FILTERS, month: '2026-03', figure: 'out', ...f })
    const ids = (x: { id: string }[]) => x.map((t) => t.id).sort()
    expect(ids(open({}).transactions)).toEqual([...r.out.ids].sort())
    expect(open({ figure: 'in' })).toMatchObject({ figureCents: 9200 })
    expect(open({ figure: 'nocard' }).transactions).toHaveLength(r.withoutCard.ids.length)
    for (const c of r.categories) {
      const list = open({ category: c.key })
      expect(ids(list.transactions)).toEqual([...c.ids].sort())
      expect(list.figureCents).toBe(c.cents)
    }
    for (const m of r.merchants) expect(ids(open({ merchant: m.key }).transactions)).toEqual([...m.ids].sort())
  })
})

describe('typical month', () => {
  const months = ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']
  const list = months.map((m, i) => tx(`${m}-10`, -100 * (i + 1), 'groceries'))
  test('median of up to six earlier complete months', () => {
    expect(monthCalculator(data(list, months))('2026-07').typical).toBe(450)
    expect(monthCalculator(data(list, months))('2026-03').typical).toBe(200)
  })
  test('needs three, and leaves incomplete months out', () => {
    expect(monthCalculator(data(list, months))('2026-02').typical).toBeNull()
    expect(monthCalculator(data(list, months.filter((m) => m !== '2026-01')))('2026-04').typical).toBe(300)
  })
  test('median', () => { expect(median([3, 1, 2])).toBe(2); expect(median([1, 2])).toBe(2) })
  test('the trend marks incomplete months', () => {
    const { trend } = monthCalculator(data(list, ['2026-01']))('2026-02')
    expect(trend).toEqual([{ month: '2025-12', cents: 100, complete: false }, { month: '2026-01', cents: 200, complete: true }, { month: '2026-02', cents: 300, complete: false }])
  })
})

describe('complete months', () => {
  const period = (accountId: string, coversFrom: string, coversTo: string) => ({ accountId, coversFrom, coversTo })
  test('all days must be covered, also by several files', () => {
    expect([...completeMonths([period('a', '2026-01-15', '2026-02-10'), period('a', '2026-02-11', '2026-03-30')])]).toEqual(['2026-02'])
    expect([...completeMonths([period('a', '2026-02-01', '2026-02-10'), period('a', '2026-02-12', '2026-02-28')])]).toEqual([])
  })
  test('every account must cover the month, from its first import', () => {
    const a = period('a', '2026-01-01', '2026-03-31')
    expect([...completeMonths([a, period('b', '2026-02-01', '2026-02-28')])]).toEqual(['2026-01', '2026-02'])
  })
})

describe('yearly bills', () => {
  test('twelve parts add up to the cent', () => {
    for (const amount of [-10001, -5, 12000, 7]) expect(spreadCents(amount).reduce((a, b) => a + b, 0)).toBe(amount)
  })
  test('count in the booking month and the next eleven, only when switched on', () => {
    const d = data([tx('2026-03-05', -12000, 'insurance', { yearly: true })])
    expect(monthCalculator(d)('2026-03').out.cents).toBe(12000)
    expect(monthCalculator(d, true)('2026-03').out.cents).toBe(1000)
    expect(monthCalculator(d, true)('2027-02').out.cents).toBe(1000)
    expect(monthCalculator(d, true)('2027-03').out.cents).toBe(0)
    expect(filterTransactions(d, { ...NO_FILTERS, month: '2026-08', figure: 'out', spread: true })).toMatchObject({ figureCents: 1000, transactions: [{ yearly: true }] })
  })
})

describe('pie', () => {
  const cat = (key: string, cents: number) => ({ key, cents, ids: [] })
  test('five largest, the rest together, refunds apart', () => {
    const { slices, refunds } = pieSlices([cat('a', 70), cat('b', 60), cat('c', 50), cat('d', 40), cat('e', 30), cat('f', 20), cat('g', 10), cat('h', -5)])
    expect(slices.map((s) => [s.key, s.cents])).toEqual([['a', 70], ['b', 60], ['c', 50], ['d', 40], ['e', 30], ['else', 30]])
    expect(slices.at(-1)!.categoryIds).toEqual(['f', 'g'])
    expect(refunds).toEqual(['h'])
  })
})

describe('filters', () => {
  const list = [tx('2026-03-01', -123456, 'groceries', { merchant: 'REWE' }), tx('2026-03-02', -100), tx('2026-02-01', -100, 'health')]
  const ids = (f: object) => filterTransactions(data(list), { ...NO_FILTERS, ...f }).transactions.map((t) => t.id)
  test('uncategorised first, then newest', () => expect(ids({})).toEqual([list[1]!.id, list[0]!.id, list[2]!.id]))
  test.each(['rewe', '1,234.56', '1234.56', '1234,56'])('search %s', (q) => expect(ids({ q })).toEqual([list[0]!.id]))
  test('month and category', () => {
    expect(ids({ month: '2026-02' })).toEqual([list[2]!.id])
    expect(ids({ category: 'none' })).toEqual([list[1]!.id])
  })
  test('they survive the address', () => {
    const f = { ...NO_FILTERS, q: 'a&b=ü', month: '2026-03', figure: 'out' as const, spread: true }
    expect(readFilters(new URLSearchParams(writeFilters(f).split('?')[1]))).toEqual(f)
  })
  test('10,000 transactions stay fast', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => tx(`202${i % 5}-0${(i % 9) + 1}-1${i % 10}`, -(i + 1), i % 3 ? 'groceries' : 'health'))
    const calculate = monthCalculator(data(many, ['2023-01', '2023-02', '2023-03']))
    const start = performance.now()
    calculate('2024-05')
    expect(performance.now() - start).toBeLessThan(200)
  })
})
