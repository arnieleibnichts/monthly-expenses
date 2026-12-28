import { describe, expect, test } from 'vitest'
import { DEFAULT_CATEGORIES } from '../../src/domain/categories/defaults'
import { addDays, addMonths } from '../../src/domain/dates'
import { filterTransactions, NO_FILTERS, readFilters, writeFilters } from '../../src/domain/filter'
import { findSavings, type Suggestion } from '../../src/domain/savings'
import { DEFAULT_THRESHOLDS, readThresholds, type Thresholds } from '../../src/domain/savings/thresholds'
import { plannedTotal } from '../../src/domain/savings/total'
import { whatIfCategories, whatIfSaving } from '../../src/domain/savings/whatIf'
import type { Transaction } from '../../src/domain/types'

let n = 0
const tx = (bookingDate: string, amount: number, categoryId: string | undefined, merchant: string, more: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`, accountId: 'a', importId: 'i', bookingDate, amount, currency: 'EUR', description: '', merchant,
  categorySource: categoryId ? 'builtInRule' : 'none', matchKey: '', ...(categoryId ? { categoryId } : {}), ...more,
})
const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']
const monthly = (amounts: number[], categoryId: string | undefined, merchant: string, more: Partial<Transaction> = {}, day = '05') =>
  amounts.map((a, i) => tx(`${months[months.length - amounts.length + i]}-${day}`, a, categoryId, merchant, more))
const data = (transactions: Transaction[], complete = months, coversTo = '2026-06-30') =>
  ({ transactions, categories: DEFAULT_CATEGORIES, complete: new Set(complete), imports: [{ accountId: 'a', coversTo }] })
const find = (transactions: Transaction[], complete?: string[], thresholds: Partial<Thresholds> = {}, coversTo?: string) =>
  findSavings(data(transactions, complete, coversTo), { ...DEFAULT_THRESHOLDS, ...thresholds })
const brief = (list: Suggestion[], rule?: string) => list.filter((s) => !rule || s.rule === rule).map((s) => [s.title, s.saving])

describe('recurring payments', () => {
  test('the latest charge times the payments in a year', () => {
    const { suggestions } = find(monthly([-900, -900, -999], 'subscriptions', 'Netflix', { mandateHash: 'm' }))
    expect(brief(suggestions, 'recurring')).toEqual([['Netflix', 999 * 12]])
    expect(suggestions.find((s) => s.rule === 'recurring')!.detail).toBe('€9.99 a month × 12, if you cancel it.')
  })
  test.each([
    [6, 0], [5, 52, 7], [8, 52], [9, 0], [25, 0], [26, 12], [35, 12], [36, 0], [84, 4], [98, 4], [99, 0], [175, 2], [190, 2], [191, 0], [350, 1], [380, 1], [381, 0],
  ].map(([gap, perYear, real]) => [real ?? (gap === 6 ? 5 : gap!), perYear!] as const))('a gap of %i days gives %i payments a year', (gap, perYear) => {
    const end = '2026-06-28'
    const list = [2, 1, 0].map((i) => tx(addDays(end, -gap * i), -1000, 'subscriptions', 'Club', { mandateHash: 'm' }))
    expect(brief(find(list).suggestions, 'recurring')).toEqual(perYear ? [['Club', 1000 * perYear]] : [])
  })
  test('without a mandate the amounts must be alike', () => {
    expect(brief(find(monthly([-1000, -1090, -1100], 'shopping', 'Box')).suggestions, 'recurring')).toEqual([['Box', 13200]])
    expect(brief(find(monthly([-1000, -1000, -1200], 'shopping', 'Box')).suggestions, 'recurring')).toEqual([])
    expect(brief(find(monthly([-1000, -1000, -1200], 'shopping', 'Box'), undefined, { amountLimit: 20 }).suggestions, 'recurring')).toHaveLength(1)
  })
  test('two payments are not enough, and the bank’s marker proves nothing', () => {
    const list = monthly([-1000, -1000], 'shopping', 'Shop', { description: 'SEPA-BASISLASTSCHRIFT wiederholend', mandateHash: 'm' })
    expect(find(list)).toMatchObject({ suggestions: [], notes: [] })
    expect(find(list, ['2026-06'])).toMatchObject({ suggestions: [], notes: [] })
  })
  test('two contracts with one provider stay apart', () => {
    const list = [...monthly([-500, -500, -500], 'phone', 'Telekom', { mandateHash: 'a' }), ...monthly([-2000, -2000, -2000], 'phone', 'Telekom', { mandateHash: 'b' })]
    expect(brief(find(list).suggestions, 'recurring')).toEqual([['Telekom', 24000], ['Telekom', 6000]])
  })
  test('one mandate for many shops is not one contract', () => {
    const list = ['A', 'B', 'C'].map((m, i) => tx(`${months[i + 3]}-05`, -1000, 'shopping', `Shop ${m}`, { mandateHash: 'paypal' }))
    expect(find(list).suggestions).toEqual([])
  })
  test('a contract that ended is no longer suggested', () => {
    const list = monthly([-900, -900, -900], 'subscriptions', 'Netflix').map((t, i) => ({ ...t, bookingDate: `${months[i]}-05` }))
    expect(find(list).suggestions).toEqual([])
    expect(brief(find(list, undefined, {}, '2026-03-31').suggestions, 'recurring')).toHaveLength(1)
  })
  test('a double charge does not hide the contract', () => {
    const list = monthly([-900, -900, -900], 'subscriptions', 'Netflix')
    list.splice(1, 0, tx('2026-05-06', -900, 'subscriptions', 'Netflix'))
    expect(brief(find(list).suggestions, 'recurring')).toEqual([['Netflix', 10800]])
  })
  test('essentials and loans get a note without a saving', () => {
    const list = [...monthly([-900, -900, -900], 'insurance', 'Allianz'), ...monthly([-9000, -9000, -9000], 'other', 'Bank', { description: 'Ratenkredit Rate' })]
    const { suggestions, notes } = find(list)
    expect(suggestions).toEqual([])
    expect(notes.map((x) => [x.title, x.saving])).toEqual([['Bank', null], ['Allianz', null]])
    expect(notes[1]!.detail).toContain('Compare prices')
  })
  test('with less than three months, contracts are only likely', () => {
    const { suggestions, notes } = find(monthly([-900], 'subscriptions', 'Netflix', { mandateHash: 'm' }), ['2026-06'])
    expect(suggestions).toEqual([])
    expect(notes).toMatchObject([{ title: 'Netflix', saving: null, detail: expect.stringContaining('Likely recurring') }])
  })
  test('transfers, income and the card bill never appear', () => {
    const list = [
      ...monthly([-900, -900, -900], 'transfers', 'Me'), ...monthly([900, 900, 900], 'income', 'Job'),
      ...monthly([-900, -900, -2000], 'card-bill', 'Credit card bill', { mandateHash: 'c' }),
      ...Array.from({ length: 9 }, (_, i) => tx(`2026-06-1${i}`, -500, 'card-bill', 'Credit card bill')),
    ]
    expect(find(list)).toMatchObject({ suggestions: [], notes: [] })
  })
})

describe('price rises', () => {
  test('only above the limit', () => {
    expect(brief(find(monthly([-1000, -1000, -1030], 'subscriptions', 'X')).suggestions, 'priceRise')).toEqual([])
    expect(brief(find(monthly([-1000, -1000, -1031], 'subscriptions', 'X')).suggestions, 'priceRise')).toEqual([['X costs more', 31 * 12]])
    expect(brief(find(monthly([-1000, -1000, -1031], 'subscriptions', 'X'), undefined, { priceRise: 5 }).suggestions, 'priceRise')).toEqual([])
  })
})

test('a bill that goes up and down with use has no price rise', () => {
  expect(brief(find(monthly([-1400, -900, -1200], 'phone', 'X', { mandateHash: 'm' })).suggestions, 'priceRise')).toEqual([])
})

test('two contracts with one provider get different titles', () => {
  const list = [...monthly([-500, -500, -500], 'phone', 'Telekom', { mandateHash: 'a', description: 'Festnetz' }), ...monthly([-2000, -2000, -2000], 'phone', 'Telekom', { mandateHash: 'b', description: 'Mobilfunk' })]
  expect(brief(find(list).suggestions, 'recurring').map((x) => x[0])).toEqual(['Telekom (mobile)', 'Telekom (home phone or internet)'])
})

describe('overlapping contracts', () => {
  const video = [...monthly([-1500, -1500, -1500], 'subscriptions', 'Netflix'), ...monthly([-900, -900, -900], 'subscriptions', 'Disney+')]
  test('the yearly cost of the cheaper one', () => {
    const found = find(video).suggestions.find((s) => s.rule === 'overlap')!
    expect(found).toMatchObject({ title: 'Two video services', saving: 10800 })
    expect([found.ids.length, found.counted.length]).toEqual([6, 3])
  })
  test('only of the same kind', () => {
    const music = monthly([-1000, -1000, -1000], 'subscriptions', 'Spotify')
    expect(brief(find([...video.slice(0, 3), ...music]).suggestions, 'overlap')).toEqual([])
    const phone = (description: string, mandateHash: string) => monthly([-1000, -1000, -1000], 'phone', 'Telekom', { description, mandateHash })
    expect(brief(find([...phone('Mobilfunk', 'a'), ...phone('Festnetz', 'b')]).suggestions, 'overlap')).toEqual([])
    expect(brief(find([...phone('Mobilfunk', 'a'), ...phone('Mobilfunk', 'b')]).suggestions, 'overlap')).toEqual([['Two mobile contracts', 12000]])
  })
  test('without a saving while the history is short', () => {
    const list = ['a', 'b'].flatMap((m) => monthly([-1000], 'phone', 'O2', { mandateHash: m }))
    expect(find(list, ['2026-06']).notes.filter((s) => s.rule === 'overlap')).toMatchObject([{ saving: null, title: 'Two mobile contracts' }])
  })
})

describe('broadcasting fee', () => {
  const fee = (mandateHash: string, ...dates: string[]) => dates.map((d) => tx(d, -5508, 'utilities', 'Rundfunkbeitrag', { mandateHash }))
  test('two contribution numbers are one too many', () => {
    const list = [...fee('a', '2026-01-15', '2026-04-15'), ...fee('b', '2026-03-16', '2026-06-15')]
    expect(find(list).suggestions).toMatchObject([{ title: 'Two broadcasting fees', saving: 22032, once: false }])
    expect(find(list, months, {}, '2026-09-30').suggestions).toEqual([])
  })
  test('a changed mandate or a single one is fine', () => {
    expect(find(fee('a', '2026-01-15', '2026-04-15')).suggestions).toEqual([])
    expect(find([...fee('a', '2026-01-15'), ...fee('b', '2026-04-15')]).suggestions).toEqual([])
  })
})

describe('category above normal', () => {
  const list = (last: number, category = 'eating-out') => months.map((m, i) => tx(`${m}-1${i}`, i === 5 ? -last : -10_000 - 10 * i, category, `Place ${i}`))
  test('the excess, once, from 20% on', () => {
    expect(brief(find(list(12_020)).suggestions, 'aboveNormal')).toEqual([])
    expect(find(list(12_030)).suggestions).toMatchObject([{ title: 'Eating out in June 2026', saving: 2010, once: true }])
  })
  test('needs three earlier complete months', () => {
    expect(find(list(50_000), months.slice(3)).suggestions).toEqual([])
    expect(find(list(50_000), months.slice(2)).suggestions).toHaveLength(1)
  })
  test('essentials get a note', () => expect(find(list(50_000, 'groceries'))).toMatchObject({ suggestions: [], notes: [{ saving: null }] }))
})

describe('fees', () => {
  test('the monthly average times twelve, less refunds', () => {
    const list = [...monthly([-600, -600, -600, -600, -600, -600], 'fees', 'Account fee'), tx('2026-06-20', 600, 'fees', 'Account fee')]
    expect(brief(find(list).suggestions)).toEqual([['Account fee', 6000]])
  })
  test('already after one month', () => expect(brief(find(monthly([-1290], 'fees', 'Account fee'), ['2026-06']).suggestions)).toEqual([['Account fee', 15480]]))
  test('not when it stopped', () => expect(find([tx('2026-01-31', -600, 'fees', 'Account fee')]).suggestions).toEqual([]))
})

describe('possible duplicates', () => {
  const pair = (a: string, b: string, more: Partial<Transaction> = {}) => [tx(a, -1999, 'shopping', 'Shop', more), tx(b, -1999, 'shopping', 'Shop', more)]
  test('within two days, by purchase date', () => {
    expect(find(pair('2026-06-10', '2026-06-12')).suggestions).toMatchObject([{ rule: 'duplicate', saving: 1999, once: true }])
    expect(find(pair('2026-06-10', '2026-06-13')).suggestions).toEqual([])
    const bought = [tx('2026-06-15', -1999, 'shopping', 'Shop', { purchaseDate: '2026-06-10' }), tx('2026-06-15', -1999, 'shopping', 'Shop', { purchaseDate: '2026-06-14' })]
    expect(find(bought).suggestions).toEqual([])
  })
  test('two contracts at the same price are not a duplicate', () => {
    const [a, b] = pair('2026-06-10', '2026-06-10')
    expect(find([{ ...a!, mandateHash: 'a' }, { ...b!, mandateHash: 'b' }]).suggestions).toEqual([])
  })
  test('the same price again and again is a habit, but twice on one day is not', () => {
    const stamp = (d: string) => tx(d, -799, 'other', 'Post', { purchaseDate: d })
    expect(find([stamp('2026-02-03'), stamp('2026-06-10'), stamp('2026-06-12')]).suggestions).toEqual([])
    expect(find([stamp('2026-02-03'), stamp('2026-06-10'), stamp('2026-06-10')]).suggestions).toHaveLength(1)
    expect(find([stamp('2026-06-10'), stamp('2026-06-12')]).suggestions).toHaveLength(1)
  })
  test('three charges still save one', () => {
    const found = find([...pair('2026-06-10', '2026-06-10'), tx('2026-06-11', -1999, 'shopping', 'Shop')]).suggestions
    expect(found).toMatchObject([{ saving: 1999, title: 'Shop, charged 3 times?' }])
  })
})

describe('frequent small purchases', () => {
  const visits = (count: number, category = 'eating-out') => Array.from({ length: count }, (_, i) => tx(`2026-06-${10 + i}`, -300 - i, category, 'Bakery'))
  test('eight in a month, half of the average', () => {
    expect(find(visits(7)).suggestions).toEqual([])
    // 300 + ... + 307 = 2,428 cents over six months, times twelve, half of it.
    expect(brief(find(visits(8)).suggestions)).toEqual([['Frequent purchases at Bakery', 2428]])
  })
  test('groceries get a note', () => expect(find(visits(9, 'groceries'))).toMatchObject({ suggestions: [], notes: [{ title: 'Frequent purchases at Bakery' }] }))
})

describe('planned total', () => {
  test('a cancelled subscription does not also count its price rise', () => {
    const list = monthly([-1000, -1000, -1200], 'subscriptions', 'Netflix', { mandateHash: 'm' })
    const { suggestions } = find(list)
    expect(suggestions.map((s) => s.rule)).toEqual(['recurring', 'priceRise'])
    expect(plannedTotal(suggestions, list)).toBe(14400)
    expect(plannedTotal([suggestions[1]!], list)).toBe(2400)
  })
  test('a contract cancelled as the cheaper of two counts once', () => {
    const list = [...monthly([-1500, -1500, -1500], 'subscriptions', 'Netflix'), ...monthly([-900, -900, -900], 'subscriptions', 'Disney+')]
    expect(plannedTotal(find(list).suggestions, list)).toBe(18000 + 10800)
  })
  test('a partly used suggestion counts its remaining share', () => {
    const s = (fingerprint: string, saving: number, counted: string[]) => ({ fingerprint, saving, counted }) as Suggestion
    const list = [{ id: 'a', amount: -100 }, { id: 'b', amount: -300 }]
    expect(plannedTotal([s('x', 1000, ['a']), s('y', 400, ['a', 'b'])], list)).toBe(1300)
  })
})

describe('what if', () => {
  test('typical month × percentage × 12, for flexible categories', () => {
    const list = months.flatMap((m, i) => [tx(`${m}-10`, -1000 * (i + 1), 'eating-out', 'A'), tx(`${m}-11`, -5000, 'groceries', 'B')])
    expect(whatIfCategories(data(list))).toEqual([{ categoryId: 'eating-out', monthly: 3500, basis: 'in a typical month' }])
    expect(whatIfCategories(data(list, ['2026-06']))).toMatchObject([{ monthly: 6000, basis: 'in June 2026' }])
    expect(whatIfSaving(3500, 25)).toBe(10500)
  })
})

test('stored thresholds that make no sense are ignored', () => {
  expect(readThresholds({ priceRise: 7, minPayments: 1, smallShare: 'x' })).toEqual({ ...DEFAULT_THRESHOLDS, priceRise: 7 })
  expect(readThresholds(undefined)).toEqual(DEFAULT_THRESHOLDS)
})

test('a suggestion opens exactly its transactions', () => {
  const list = [...monthly([-900, -900, -999], 'subscriptions', 'Netflix & more', { mandateHash: 'm' }), tx('2026-06-01', -1, 'other', 'Else')]
  const d = data(list)
  const [first] = findSavings(d, DEFAULT_THRESHOLDS).suggestions
  const filters = readFilters(new URLSearchParams(writeFilters({ suggestion: first!.fingerprint }).split('?')[1]))
  expect(filters.suggestion).toBe(first!.fingerprint)
  expect(filterTransactions(d, { ...NO_FILTERS, ...filters }, undefined, first!.ids).transactions.map((t) => t.id).sort()).toEqual([...first!.ids].sort())
})

test('years of transactions stay fast', () => {
  const many = Array.from({ length: 10_000 }, (_, i) => tx(`${addMonths('2024-01', i % 30)}-${10 + (i % 18)}`, -(100 + (i % 400)), i % 3 ? 'shopping' : 'eating-out', `Shop ${i % 90}`))
  const start = performance.now()
  find(many, Array.from({ length: 30 }, (_, i) => addMonths('2024-01', i)))
  expect(performance.now() - start).toBeLessThan(600)
})
