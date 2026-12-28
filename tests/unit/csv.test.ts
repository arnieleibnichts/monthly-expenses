import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { decode } from '../../src/domain/csv/decode'
import { headerFingerprint, readTable, suggestColumns } from '../../src/domain/csv/detect'
import { maskFileName, maskText } from '../../src/domain/csv/mask'
import { countKeys, keyMaterial, selectNew } from '../../src/domain/csv/match'
import { detectStyle, ownIbans, readRows } from '../../src/domain/csv/parse'
import { findIbans, findMandate, findPurchaseDate, isIban } from '../../src/domain/csv/text'

const bytes = (s: string) => new TextEncoder().encode(s)
const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`))
const read = (data: Uint8Array) => {
  const table = readTable(data)!
  const columns = suggestColumns(table)
  const style = detectStyle(table, columns)
  return { table, columns, style, rows: readRows(table, { columns, dateOrder: style.dateOrder ?? 'DMY', decimal: style.decimal }) }
}

describe('decoding', () => {
  test('byte order mark, UTF-8 and Windows-1252', () => {
    expect(decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toEqual({ text: 'A', encoding: 'utf-8' })
    expect(decode(bytes('Währung')).text).toBe('Währung')
    expect(decode(new Uint8Array([0x57, 0xe4, 0x68, 0x80]))).toEqual({ text: 'Wäh€', encoding: 'windows-1252' })
    expect(decode(new Uint8Array([0xff, 0xfe, 0x41, 0x00])).text).toBe('A')
  })
})

describe('three bank layouts without a code change', () => {
  test('German, one signed amount', () => {
    const { table, columns, style, rows } = read(fixture('german-signed.csv'))
    expect(table.delimiter).toBe(';')
    expect(columns).toMatchObject({ bookingDate: 0, paymentType: 2, description: 3, amount: 4, currency: 5, ownIban: 6, bankCategory: 7, payer: 8, payee: 9, reference: 10 })
    expect(style).toEqual({ dateOrder: 'DMY', decimal: ',' })
    expect(ownIbans(table, columns)).toEqual(['DE89370400440532013000'])
    expect(rows.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'zero', 'ok', 'ok', 'ok', 'ok'])
    const sum = rows.reduce((n, r) => n + (r.status === 'ok' ? r.tx.amount : 0), 0)
    expect(sum).toBe(-450 - 2340 - 2340 - 3999 - 6000 + 15025 - 102107 - 21030 - 680)
  })
  test('German, debit and credit columns below introductory rows, Windows-1252', () => {
    const { table, columns, rows } = read(fixture('german-debit-credit.csv'))
    expect(table.encoding).toBe('windows-1252')
    expect(table.headers[columns.payee!]).toBe('Auftraggeber/Empfänger')
    // "Buchungstext" holds only the payment type at this bank.
    expect(table.headers[columns.description!]).toBe('Verwendungszweck')
    expect(table.headers[columns.paymentType!]).toBe('Buchungstext')
    expect(ownIbans(table, columns)).toEqual(['DE75512108001245126199'])
    expect(rows.map((r) => (r.status === 'ok' ? r.tx.amount : r.status))).toEqual([-3120, 120000, -1205, 'unreadable'])
    expect(rows[3]).toMatchObject({ row: 8, reason: 'The currency is not the euro.' })
  })
  test('English, decimal points and quotes', () => {
    const { rows, style } = read(fixture('english-points.csv'))
    expect(style).toEqual({ dateOrder: 'YMD', decimal: '.' })
    expect(rows.map((r) => (r.status === 'ok' ? r.tx.amount : r.status))).toEqual([-123456, -1399, 2000, -100210])
    expect(rows[3]).toMatchObject({ tx: { bookingText: 'Corner "Shop" & Sons' } })
  })
  test.each(['\t', '|'])('separator %j', (d) => {
    const { rows } = read(bytes([['Date', 'Payee', 'Amount'], ['2026-01-13', 'A, B', '-1.50']].map((r) => r.join(d)).join('\n')))
    expect(rows[0]).toMatchObject({ status: 'ok', tx: { amount: -150, payee: 'A, B' } })
  })
  test('unknown headers are suggested from the values', () => {
    const { columns } = read(bytes('Tag;Was;Geld\n13.01.2026;Etwas Langes hier;-1,50\n14.01.2026;Noch etwas;-2,50'))
    expect(columns).toEqual({ bookingDate: 0, amount: 2, description: 1 })
  })
  test('a file without a header', () => {
    const { table, rows } = read(bytes('13.01.2026;Laden Eins;-1,50\n14.01.2026;Laden Zwei;-2,50'))
    expect(table.headerRow).toBe(-1)
    expect(rows.map((r) => [r.row, r.status])).toEqual([[1, 'ok'], [2, 'ok']])
  })
  test('text that is not a table', () => expect(readTable(bytes('just some words'))).toBeNull())
  test('the fingerprint changes with the header', () => {
    const a = readTable(bytes('Datum;Betrag;Text\n1;2;3'))!
    const b = readTable(bytes('Datum;Betrag;Text;Neu\n1;2;3;4'))!
    expect(headerFingerprint(a)).not.toBe(headerFingerprint(b))
  })
  test('unreadable rows say why', () => {
    const { rows } = read(bytes('Datum;Text;Betrag\n13.01.2026;a;1,50\n99.01.2026;b;1,00\n14.01.2026;c;zwei\n;d;1,00\n15.01.2026;e;'))
    expect(rows.slice(1).map((r) => (r.status === 'unreadable' ? r.reason : ''))).toEqual([
      'The booking date could not be read.', 'The amount could not be read.', 'There is no booking date.', 'There is no amount.'])
  })
  test('a debit column that already has minus signs', () => {
    const { rows } = read(bytes('Date;Text;Debit;Credit\n2026-01-13;a;-1,50;\n2026-01-14;b;;2,00'))
    expect(rows.map((r) => (r.status === 'ok' ? r.tx.amount : 0))).toEqual([-150, 200])
  })
})

describe('facts in the booking text', () => {
  test('IBANs, also with spaces inside', () => {
    expect(isIban('DE89 3704 0044 0532 0130 00')).toBe(true)
    expect(isIban('DE88370400440532013000')).toBe(false)
    expect(findIbans('an DE89 3704 0044 0532 0130 00 Danke').map((f) => f.iban)).toEqual(['DE89370400440532013000'])
  })
  test('mandate, also broken by a space', () => {
    expect(findMandate('Text End-to-End-Ref.: 1 Mandatsref: AB12 34 Gläubiger-ID: DE98ZZZ09999999999 SEPA')).toBe('AB1234')
    expect(findMandate('no such thing')).toBeUndefined()
  })
  test('purchase date', () => {
    expect(findPurchaseDate('SHOP/Weg 1 2026-03-25T18:01:02 KFN 3', '2026-03-27')).toBe('2026-03-25')
    expect(findPurchaseDate('ELV11223344 30.1 2 10 .45 Der Einzug', '2027-01-02')).toBe('2026-12-30')
    expect(findPurchaseDate('SHOP 2026-04-25T18:01:02', '2026-03-27')).toBeUndefined()
  })
})

describe('masking', () => {
  test.each([
    ['Konto 532013000 EUR BLZ 370 400 44 vom 01.03.2026 bis 31.03.2026', 'Konto ••• EUR BLZ ••• vom 01.03.2026 bis 31.03.2026'],
    ['an DE89 3704 0044 0532 0130 00 Danke', 'an ••• Danke'],
    ['Karte Nr. 411111xxxxxx1111 Abrechnung vom 05.03.2026', 'Karte Nr. ••• Abrechnung vom 05.03.2026'],
    ['paid with 4111 1111 1111 1111 today', 'paid with ••• today'],
    ['REWE Beispiel/Weg 1/Koeln 2026-03-25T18:01:02', 'REWE Beispiel/Weg 1/Koeln 2026-03-25T18:01:02'],
    ['Kd-Nr.: 123, Rechnung', 'Kd-Nr.: •••, Rechnung'],
    ['Mandatsref: MREF-A1 Gläubiger-ID: DE98ZZZ09999999999', 'Mandatsref: ••• Gläubiger-ID: •••'],
    ['Zeitraum 10.2026 - 12.2026', 'Zeitraum 10.2026 - 12.2026'],
    ['P.1234567890', '•••'],
  ])('%s', (text, masked) => expect(maskText(text)).toBe(masked))
  test('no digits of any number survive in the fixture', () => {
    const { rows } = read(fixture('german-signed.csv'))
    const text = rows.flatMap((r) => (r.status === 'ok' ? [maskText(`${r.tx.bookingText} ${r.tx.reference}`)] : [])).join('\n')
    for (const secret of ['532013000', '400 44', '0099887766', '11223344556677', '998877665544', '4445', '5126199', 'ab34', '7890', '3334', '1111', '9999'])
      expect(text).not.toContain(secret)
    expect(text).toContain('Erika Mustermann')
  })
  test('file names', () => {
    expect(maskFileName('Umsaetze_DE89370400440532013000_2026-03-31.csv')).toBe('Umsaetze_•••_2026-03-31.csv')
    expect(maskFileName('export 532013000 20260331.csv')).toBe('export ••• 20260331.csv')
    expect(maskFileName('March.csv')).toBe('March.csv')
  })
})

describe('matching', () => {
  const row = { accountId: 'a', bookingDate: '2026-01-01', amount: -100, bookingText: 'SHOP  Str eet', otherText: ['x'] }
  test('spaces do not matter, everything else does', () => {
    expect(keyMaterial(row)).toBe(keyMaterial({ ...row, bookingText: 'SHO P Street' }))
    expect(keyMaterial(row)).not.toBe(keyMaterial({ ...row, amount: -101 }))
    expect(keyMaterial(row)).not.toBe(keyMaterial({ ...row, accountId: 'b' }))
  })
  test('the rule is fixed after release', () => expect(keyMaterial(row)).toBe('v1\na\n2026-01-01\n-100\nSHOPStreet'))
  test('real repeats are kept', () => {
    expect(selectNew(['a', 'a', 'b'], new Map())).toEqual([true, true, true])
    expect(selectNew(['a', 'a', 'b'], new Map([['a', 1]]))).toEqual([false, true, true])
    expect(countKeys(['a', 'a', 'b']).get('a')).toBe(2)
  })
})
