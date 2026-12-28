import Papa from 'papaparse'
import { detectDecimal, parseAmount } from '../money'
import { looksLikeDate } from '../dates'
import type { Columns, Field } from '../types'
import { decode } from './decode'

const DELIMITERS = [';', ',', '\t', '|']

/** Header names by field, best match first. Compared after `normalise`. */
const HEADERS: Record<Field, string[]> = {
  bookingDate: ['buchungstag', 'buchungsdatum', 'buchung', 'datum', 'booking date', 'posting date',
    'posted date', 'date posted', 'transaction date', 'date', 'completed date', 'valuta', 'wertstellung',
    'wertstellungsdatum', 'value date'],
  purchaseDate: ['kaufdatum', 'belegdatum', 'umsatzdatum', 'purchase date', 'transaction date', 'started date'],
  amount: ['betrag', 'betrag (eur)', 'betrag (€)', 'betrag eur', 'betrag in eur', 'umsatz', 'umsatz in eur',
    'amount', 'amount (eur)', 'amount eur', 'transaction amount', 'value'],
  debit: ['soll', 'belastung', 'ausgang', 'lastschrift', 'debit', 'debit amount', 'paid out', 'money out',
    'withdrawal', 'withdrawals'],
  credit: ['haben', 'gutschrift', 'eingang', 'credit', 'credit amount', 'paid in', 'money in', 'deposit',
    'deposits'],
  payee: ['empfänger', 'zahlungsempfänger', 'zahlungsempfänger*in', 'begünstigter/zahlungspflichtiger',
    'beguenstigter/zahlungspflichtiger', 'auftraggeber/empfänger', 'empfänger/auftraggeber',
    'name zahlungsbeteiligter', 'empfänger/zahlungspflichtiger', 'auftraggeber / begünstigter', 'payee',
    'merchant', 'merchant name', 'counterparty', 'beneficiary', 'partner name', 'name', 'recipient'],
  payer: ['sender', 'zahlungspflichtiger', 'zahlungspflichtige*r', 'auftraggeber', 'payer'],
  description: ['buchungstext', 'verwendungszweck', 'vorgang/verwendungszweck', 'beschreibung', 'description',
    'details', 'transaction details', 'narrative', 'memo', 'text', 'transaction description'],
  reference: ['verwendungszweck', 'reference', 'payment reference', 'referenz', 'notes'],
  paymentType: ['umsatzart', 'umsatztyp', 'vorgang', 'buchungsart', 'transaktionstyp', 'transaction type',
    'payment type', 'type'],
  bankCategory: ['kategorie', 'category', 'spending category'],
  currency: ['währung', 'waehrung', 'currency', 'whg'],
  ownIban: ['iban kontoinhaber', 'auftragskonto', 'iban auftragskonto', 'eigene iban', 'account iban',
    'own iban', 'kontonummer', 'account number', 'account'],
  otherIban: ['iban zahlungsbeteiligter', 'kontonummer/iban', 'iban', 'iban des zahlungsbeteiligten',
    'counterparty iban', 'partner iban', 'kontonummer / iban'],
  mandate: ['mandatsreferenz', 'mandate reference', 'mandate'],
  creditorId: ['gläubiger-id', 'gläubiger id', 'glaeubiger id', 'glaeubiger-id', 'creditor id'],
}

export const normalise = (s: string) =>
  s.replace(/^\ufeff/, '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[:.]$/, '')

const KNOWN = new Set(Object.values(HEADERS).flat())

type Line = { cells: string[]; row: number }

/** Splits the text and drops empty rows, but remembers the row numbers a spreadsheet shows. */
const splitLines = (text: string, delimiter: string, preview = 0): Line[] =>
  Papa.parse<string[]>(text, { delimiter, preview }).data
    .map((cells, i) => ({ cells, row: i + 1 }))
    .filter((l) => l.cells.some((c) => c.trim()))

const split = (text: string, delimiter: string, preview = 0) => splitLines(text, delimiter, preview).map((l) => l.cells)

const knownCells = (row: string[]) => new Set(row.map(normalise).filter((c) => KNOWN.has(c))).size

function findHeader(rows: string[][]): number {
  return rows.findIndex((r) => knownCells(r) >= 2)
}

/** The most common number of columns, ignoring rows that did not split at all. */
function usualWidth(rows: string[][]): { width: number; rows: number } {
  const counts = new Map<number, number>()
  for (const r of rows) if (r.length > 1) counts.set(r.length, (counts.get(r.length) ?? 0) + 1)
  let best = { width: 0, rows: 0 }
  for (const [width, n] of counts) {
    if (n > best.rows || (n === best.rows && width > best.width)) best = { width, rows: n }
  }
  return best
}

function detectDelimiter(text: string): string | null {
  let best: { delimiter: string; score: number } | null = null
  for (const delimiter of DELIMITERS) {
    const sample = split(text, delimiter, 60)
    const usual = usualWidth(sample)
    if (usual.width < 2) continue
    const header = findHeader(sample)
    const score = (usual.rows / sample.length) * Math.log2(usual.width) + (header >= 0 ? knownCells(sample[header]!) * 10 : 0)
    if (!best || score > best.score) best = { delimiter, score }
  }
  return best?.delimiter ?? null
}

export type Table = {
  encoding: string
  delimiter: string
  /** -1 when the file has no header, so the columns are only numbered. */
  headerRow: number
  headers: string[]
  intro: string[][]
  rows: string[][]
  /** The number of each row in the file, for messages. */
  rowNumbers: number[]
}

/** Null when the text is not a table with at least two columns. */
export function readTable(bytes: Uint8Array): Table | null {
  const { text, encoding } = decode(bytes)
  const delimiter = detectDelimiter(text)
  if (!delimiter) return null
  const lines = splitLines(text, delimiter)
  const all = lines.map((l) => l.cells)
  const numbers = lines.map((l) => l.row)
  let headerRow = findHeader(all)
  if (headerRow < 0) {
    const { width } = usualWidth(all)
    const first = all.findIndex((r) => r.length === width)
    const isData = all[first]!.some(looksLikeDate)
    if (isData) {
      return {
        encoding, delimiter, headerRow: -1, intro: all.slice(0, first), rows: all.slice(first), rowNumbers: numbers.slice(first),
        headers: Array.from({ length: width }, (_, i) => `Column ${i + 1}`),
      }
    }
    headerRow = first
  }
  const headers = all[headerRow]!.map((h) => h.replace(/^\ufeff/, '').trim())
  return {
    encoding, delimiter, headerRow, headers,
    intro: all.slice(0, headerRow), rows: all.slice(headerRow + 1), rowNumbers: numbers.slice(headerRow + 1),
  }
}

/** Recognises the same layout next time. Holds column names only, never values. */
export function headerFingerprint(table: Table): string {
  const names = table.headerRow < 0 ? [`no header, ${table.headers.length}`] : table.headers.map(normalise)
  return [table.delimiter, ...names].join('\u001f')
}

export const columnValues = (table: Table, column: number | undefined) =>
  column === undefined ? [] : table.rows.map((r) => (r[column] ?? '').trim()).filter(Boolean)

const averageLength = (values: string[]) =>
  values.length ? values.reduce((n, v) => n + v.length, 0) / values.length : 0

/** Suggests columns from the header names first, then from the values. */
export function suggestColumns(table: Table): Columns {
  const names = table.headers.map(normalise)
  const columns: Columns = {}
  const used = new Set<number>()
  const take = (field: Field, index: number) => {
    if (index < 0 || used.has(index)) return false
    columns[field] = index
    used.add(index)
    return true
  }
  if (table.headerRow >= 0) {
    for (const field of Object.keys(HEADERS) as Field[]) {
      for (const name of HEADERS[field]) if (take(field, names.findIndex((n, i) => n === name && !used.has(i)))) break
    }
  }
  if (columns.debit !== undefined && columns.credit !== undefined && columns.amount === undefined) {
    // Separate columns are complete on their own.
  } else {
    delete columns.debit
    delete columns.credit
  }

  // Some banks put only "Lastschrift" under Buchungstext and the full text under Verwendungszweck.
  const { description, reference } = columns
  if (description !== undefined && reference !== undefined) {
    const short = averageLength(columnValues(table, description))
    const long = averageLength(columnValues(table, reference))
    if (short < 25 && long > short) {
      columns.description = reference
      delete columns.reference
      if (columns.paymentType === undefined) columns.paymentType = description
    }
  }

  const free = table.headers.map((_, i) => i).filter((i) => !Object.values(columns).includes(i))
  const share = (i: number, test: (v: string) => boolean) => {
    const values = columnValues(table, i).slice(0, 200)
    return values.length ? values.filter(test).length / values.length : 0
  }
  if (columns.bookingDate === undefined) {
    const i = free.find((c) => share(c, looksLikeDate) > 0.8)
    if (i !== undefined) columns.bookingDate = i
  }
  if (columns.amount === undefined && columns.debit === undefined) {
    const i = free.find((c) => {
      if (c === columns.bookingDate || share(c, looksLikeDate) > 0.5) return false
      const decimal = detectDecimal(columnValues(table, c))
      return share(c, (v) => /[.,]\d{1,2}\D*$/.test(v) && parseAmount(v, decimal) !== null) > 0.8
    })
    if (i !== undefined) columns.amount = i
  }
  if (columns.description === undefined && columns.payee === undefined) {
    const taken = Object.values(columns)
    const text = free.filter((c) => !taken.includes(c))
      .sort((a, b) => averageLength(columnValues(table, b)) - averageLength(columnValues(table, a)))[0]
    if (text !== undefined && averageLength(columnValues(table, text)) > 3) columns.description = text
  }
  return columns
}
