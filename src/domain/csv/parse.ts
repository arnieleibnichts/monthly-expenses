import { detectDateOrder, parseDate } from '../dates'
import { detectDecimal, parseAmount } from '../money'
import type { Columns, DateOrder, DecimalMark } from '../types'
import { columnValues, type Table } from './detect'
import { findCreditorId, findIbans, findMandate, findPurchaseDate, isIban } from './text'

export type Layout = { columns: Columns; dateOrder: DateOrder; decimal: DecimalMark }

/** A row before masking. It must never be stored or shown as it is. */
export type RawTransaction = {
  bookingDate: string
  purchaseDate?: string
  amount: number
  payee: string
  payer: string
  bookingText: string
  reference: string
  paymentType: string
  bankCategory: string
  mandate?: string
  ibans: string[]
}

export type RowResult =
  | { row: number; status: 'ok'; tx: RawTransaction }
  | { row: number; status: 'zero' }
  | { row: number; status: 'unreadable'; reason: string }

export const amountColumns = (c: Columns) =>
  [c.amount, c.debit, c.credit].filter((x): x is number => x !== undefined)

export function detectStyle(table: Table, columns: Columns): { dateOrder: DateOrder | null; decimal: DecimalMark } {
  return {
    dateOrder: detectDateOrder(columnValues(table, columns.bookingDate)),
    decimal: detectDecimal(amountColumns(columns).flatMap((c) => columnValues(table, c))),
  }
}

/** What is still missing before the file can be read, or null when nothing is. */
export function missingColumns(columns: Columns): string | null {
  if (columns.bookingDate === undefined) return 'Choose the column with the booking date.'
  if (amountColumns(columns).length === 0) return 'Choose the column with the amount, or the debit and credit columns.'
  if (columns.amount === undefined && (columns.debit === undefined || columns.credit === undefined))
    return 'Choose both the debit and the credit column.'
  if (columns.description === undefined && columns.payee === undefined)
    return 'Choose the column with the description or the merchant.'
  return null
}

/** The account's own IBAN, from its column or from the rows above the header. */
export function ownIbans(table: Table, columns: Columns): string[] {
  const own = columnValues(table, columns.ownIban).filter(isIban).map((v) => v.replace(/\s/g, ''))
  const intro = own.length ? [] : table.intro.flatMap((r) => findIbans(r.join(' ')).map((f) => f.iban))
  return [...new Set([...own, ...intro])]
}

export function readRows(table: Table, { columns, dateOrder, decimal }: Layout): RowResult[] {
  // A debit column holds either positive amounts or amounts that already have a minus sign.
  const debits = columnValues(table, columns.debit).map((v) => parseAmount(v, decimal) ?? 0)
  const debitSign = debits.filter((d) => d < 0).length > debits.length / 2 ? 1 : -1

  return table.rows.map((cells, index): RowResult => {
    const row = table.rowNumbers[index]!
    const cell = (c: number | undefined) => (c === undefined ? '' : (cells[c] ?? '').trim())
    const bad = (reason: string): RowResult => ({ row, status: 'unreadable', reason })

    const dateText = cell(columns.bookingDate)
    if (!dateText) return bad('There is no booking date.')
    const bookingDate = parseDate(dateText, dateOrder)
    if (!bookingDate) return bad('The booking date could not be read.')

    let amount: number | null
    if (columns.amount !== undefined) {
      if (!cell(columns.amount)) return bad('There is no amount.')
      amount = parseAmount(cell(columns.amount), decimal)
    } else {
      const debitText = cell(columns.debit)
      const creditText = cell(columns.credit)
      if (!debitText && !creditText) return bad('There is no amount.')
      const debit = debitText ? parseAmount(debitText, decimal) : 0
      const credit = creditText ? parseAmount(creditText, decimal) : 0
      if (debit && credit) return bad('Both the debit and the credit column have an amount.')
      amount = debit === null || credit === null ? null : debit ? debit * debitSign : credit
    }
    if (amount === null) return bad('The amount could not be read.')

    const currency = cell(columns.currency).toUpperCase()
    if (currency && currency !== 'EUR' && currency !== '€') return bad('The currency is not the euro.')
    if (amount === 0) return { row, status: 'zero' }

    const bookingText = cell(columns.description)
    const reference = cell(columns.reference)
    const all = `${bookingText} ${reference}`
    const mandate = cell(columns.mandate) || findMandate(bookingText) || findMandate(reference)
    const creditor = cell(columns.creditorId) || findCreditorId(all) || ''
    const otherIban = cell(columns.otherIban)
    const purchaseText = cell(columns.purchaseDate)
    const purchaseDate =
      (purchaseText && parseDate(purchaseText, dateOrder)) ||
      findPurchaseDate(bookingText, bookingDate) ||
      findPurchaseDate(reference, bookingDate)

    const tx: RawTransaction = {
      bookingDate, amount, bookingText, reference,
      payee: cell(columns.payee),
      payer: cell(columns.payer),
      paymentType: cell(columns.paymentType),
      bankCategory: cell(columns.bankCategory),
      ibans: [...new Set([
        ...(isIban(otherIban) ? [otherIban.replace(/\s/g, '')] : []),
        ...findIbans(all).map((f) => f.iban),
      ])],
    }
    if (purchaseDate) tx.purchaseDate = purchaseDate
    if (mandate) tx.mandate = `${creditor.replace(/\s/g, '')}|${mandate.replace(/\s/g, '')}`
    return { row, status: 'ok', tx }
  })
}
