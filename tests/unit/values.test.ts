import { describe, expect, test } from 'vitest'
import { addDays, addMonths, detectDateOrder, monthEnd, parseDate } from '../../src/domain/dates'
import { detectDecimal, formatEur, parseAmount, parseTypedAmount } from '../../src/domain/money'

describe('amounts', () => {
  test.each([
    ['-18,3', ',', -1830], ['1.234,56', ',', 123456], ['-1.234.567,00', ',', -123456700], ['7', ',', 700], ['1.234', ',', 123400],
    ['1,234.56', '.', 123456], ['-0.05', '.', -5], ['+5.00', '.', 500], ['18,30-', ',', -1830], ['−3,50 €', ',', -350], ['EUR 10,00', ',', 1000], ['(4.20)', '.', -420],
    ['0,00', ',', 0],
  ] as const)('%s', (text, decimal, cents) => expect(parseAmount(text, decimal)).toBe(cents))
  test.each([['1,234.56', ','], ['1.234,56', '.'], ['12,345', ','], ['12.3.4', ','], ['abc', ','], ['', ',']] as const)('%s is unreadable', (text, decimal) =>
    expect(parseAmount(text, decimal)).toBeNull())
  test('0.29 stays exact', () => expect(parseAmount('0.29', '.')).toBe(29))
  test('number style', () => {
    expect(detectDecimal(['-9', '-18,3'])).toBe(',')
    expect(detectDecimal(['1,234.56', '7'])).toBe('.')
    expect(detectDecimal(['7'])).toBe(',')
    expect(parseTypedAmount('12.5')).toBe(1250)
    expect(parseTypedAmount('12,5')).toBe(1250)
  })
  test('formatting', () => {
    expect(formatEur(203517)).toBe('€2,035.17')
    expect(formatEur(-5)).toBe('−€0.05')
    expect(formatEur(123456789, { sign: true })).toBe('+€1,234,567.89')
  })
})

describe('dates', () => {
  test.each([
    ['31.03.2026', 'DMY', '2026-03-31'], ['1.3.26', 'DMY', '2026-03-01'], ['03/31/2026', 'MDY', '2026-03-31'], ['2026-03-31', 'YMD', '2026-03-31'],
    ['2026-03-31 08:00:00', 'DMY', '2026-03-31'], ['20260331', 'YMD', '2026-03-31'], ['31 Mar 2026', 'YMD', '2026-03-31'], ['29.02.2024', 'DMY', '2024-02-29'],
  ] as const)('%s', (text, order, iso) => expect(parseDate(text, order)).toBe(iso))
  test.each(['31.02.2026', '29.02.2026', '00.01.2026', 'hello', ''])('%s is not a date', (text) => expect(parseDate(text, 'DMY')).toBeNull())
  test('the order is asked for when it is unclear, never guessed', () => {
    expect(detectDateOrder(['01.02.2026', '03.04.2026'])).toBeNull()
    expect(detectDateOrder(['01.02.2026', '13.04.2026'])).toBe('DMY')
    expect(detectDateOrder(['01/02/2026', '04/13/2026'])).toBe('MDY')
    expect(detectDateOrder(['2026-01-02'])).toBe('YMD')
    expect(detectDateOrder([])).toBeNull()
  })
  test('month arithmetic', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12')
    expect(addMonths('2025-11', 14)).toBe('2027-01')
    expect(monthEnd('2024-02')).toBe('2024-02-29')
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
  })
})
