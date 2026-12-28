import { categorise, type CategoryContext } from '../domain/categories/categorise'
import { merchantName } from '../domain/categories/merchant'
import { headerFingerprint, readTable, suggestColumns, type Table } from '../domain/csv/detect'
import { maskFileName, maskText } from '../domain/csv/mask'
import { countKeys, keyMaterial, selectNew } from '../domain/csv/match'
import { detectStyle, ownIbans, readRows, type Layout, type RawTransaction } from '../domain/csv/parse'
import type { Account, ColumnMapping, DateOrder, DecimalMark, Columns, Import, ImportKey, Transaction } from '../domain/types'
import { createHasher, type ExpensesDb, type Hasher } from './db'

export type OpenedFile = {
  fileName: string
  table: Table
  fingerprint: string
  columns: Columns
  /** Null when day and month cannot be told apart, so the user has to choose. */
  dateOrder: DateOrder | null
  decimal: DecimalMark
  /** The saved layout, when this header was imported before. */
  known: boolean
  /** The account this file belongs to, when it can be recognised. */
  accountId: string | null
  /** The file has rows of more than one of the user's accounts. */
  severalAccounts: boolean
  hasOwnIban: boolean
}

export async function openFile(database: ExpensesDb, name: string, bytes: Uint8Array): Promise<OpenedFile | null> {
  const table = readTable(bytes)
  if (!table || table.rows.length === 0) return null
  const fingerprint = headerFingerprint(table)
  const suggested = suggestColumns(table)
  const ibans = ownIbans(table, suggested)
  const accounts = await database.accounts.toArray()
  let accountId: string | null = null
  if (ibans.length === 1) {
    const hash = await (await createHasher(database))(ibans[0]!)
    accountId = accounts.find((a) => a.ibanHash === hash)?.id ?? null
  }
  const saved = await database.mappings.where('headerFingerprint').equals(fingerprint).toArray()
  const mapping = saved.find((m) => m.accountId === accountId) ?? saved[0]
  // Without an IBAN in the file, the layout says which account it is, but only if one account uses it.
  if (!accountId && ibans.length === 0 && saved.length === 1) accountId = saved[0]!.accountId

  const columns = mapping?.columns ?? suggested
  const style = detectStyle(table, columns)
  // A saved date order is used unless the dates in this file contradict it.
  const agrees = mapping && (style.dateOrder === null || style.dateOrder === mapping.dateOrder)
  return {
    fileName: maskFileName(name),
    table, fingerprint, columns,
    dateOrder: agrees ? mapping.dateOrder : style.dateOrder,
    decimal: style.decimal,
    known: Boolean(agrees),
    accountId,
    severalAccounts: ibans.length > 1,
    hasOwnIban: ibans.length > 0,
  }
}

export type PreviewRow = Omit<Transaction, 'id' | 'importId'>
export type Unreadable = { row: number; reason: string; text: string }

export type Preview = {
  total: number
  add: PreviewRow[]
  skipped: number
  zero: number
  unreadable: Unreadable[]
  keys: Map<string, number>
  from: string
  to: string
  /** New rows that share a date and amount with a stored one. Many of these suggest changed bank texts. */
  similar: number
}

async function hashAll(values: string[], hash: Hasher): Promise<string[]> {
  return Promise.all(values.map(hash))
}

async function storedCounts(database: ExpensesDb, accountId: string): Promise<{ keys: Map<string, number>; dayAmounts: Map<string, number> }> {
  const keys = new Map<string, number>()
  const dayAmounts = new Map<string, number>()
  await database.transactions.where('[accountId+matchKey]').between([accountId, ''], [accountId, '\uffff']).each((t) => {
    keys.set(t.matchKey, (keys.get(t.matchKey) ?? 0) + 1)
    const day = `${t.bookingDate} ${t.amount}`
    dayAmounts.set(day, (dayAmounts.get(day) ?? 0) + 1)
  })
  return { keys, dayAmounts }
}

export async function categoryContext(database: ExpensesDb): Promise<CategoryContext> {
  const [categories, rules, accounts] = await Promise.all([
    database.categories.toArray(), database.merchantRules.toArray(), database.accounts.toArray(),
  ])
  return {
    categories, rules,
    ownIbans: accounts.flatMap((a) => (a.ibanHash ? [{ accountId: a.id, hash: a.ibanHash }] : [])),
  }
}

function describe(tx: RawTransaction): string {
  const squeeze = (s: string) => s.replace(/\s/g, '')
  const parts = [tx.bookingText]
  if (tx.reference && !squeeze(tx.bookingText).includes(squeeze(tx.reference))) parts.push(tx.reference)
  return maskText(parts.filter(Boolean).join(' · ') || tx.payee || tx.payer)
}

/** Reads the whole file for one account. Nothing is saved here. */
export async function buildPreview(database: ExpensesDb, table: Table, layout: Layout, accountId: string): Promise<Preview> {
  const results = readRows(table, layout)
  const hash = await createHasher(database)
  const context = await categoryContext(database)
  const raw = results.flatMap((r) => (r.status === 'ok' ? [r.tx] : []))
  const keys = await hashAll(raw.map((t) => keyMaterial({
    accountId, bookingDate: t.bookingDate, amount: t.amount, bookingText: t.bookingText,
    otherText: [t.payee, t.payer, t.reference],
  })), hash)
  const stored = await storedCounts(database, accountId)
  const isNew = selectNew(keys, stored.keys)
  // Stored rows that this file repeats exactly are not "similar", so take them out first.
  raw.forEach((t, i) => {
    const day = `${t.bookingDate} ${t.amount}`
    if (!isNew[i]) stored.dayAmounts.set(day, (stored.dayAmounts.get(day) ?? 0) - 1)
  })

  let similar = 0
  const add: PreviewRow[] = []
  for (const [i, t] of raw.entries()) {
    if (!isNew[i]) continue
    const day = `${t.bookingDate} ${t.amount}`
    const left = stored.dayAmounts.get(day) ?? 0
    if (left > 0) {
      similar++
      stored.dayAmounts.set(day, left - 1)
    }
    const row: PreviewRow = {
      accountId, bookingDate: t.bookingDate, amount: t.amount, currency: 'EUR',
      description: describe(t), merchant: merchantName(t), matchKey: keys[i]!, categorySource: 'none',
    }
    if (t.purchaseDate) row.purchaseDate = t.purchaseDate
    if (t.paymentType) row.paymentType = maskText(t.paymentType)
    if (t.bankCategory) row.bankCategory = maskText(t.bankCategory)
    if (t.mandate) row.mandateHash = await hash(t.mandate)
    if (t.ibans.length) row.ibanHashes = await hashAll(t.ibans, hash)
    add.push({ ...row, ...categorise(row, context) })
  }
  const dates = raw.map((t) => t.bookingDate).sort()
  return {
    total: results.length,
    add,
    skipped: raw.length - add.length,
    zero: results.filter((r) => r.status === 'zero').length,
    unreadable: results.flatMap((r, i) => (r.status === 'unreadable'
      ? [{ row: r.row, reason: r.reason, text: maskText(table.rows[i]!.filter(Boolean).join(' ')).slice(0, 80) }]
      : [])),
    keys: countKeys(keys),
    from: dates[0] ?? '',
    to: dates.at(-1) ?? '',
    similar,
  }
}

export type SaveRequest = {
  opened: OpenedFile
  layout: Layout
  preview: Preview
  account: { id: string; name: string; isNew: boolean }
  coversFrom: string
  coversTo: string
}

/** Saves everything in one database transaction, so an import is complete or absent. */
export async function saveImport(database: ExpensesDb, request: SaveRequest): Promise<Import> {
  const { opened, layout, preview, account } = request
  const ibans = ownIbans(opened.table, layout.columns)
  const ibanHash = ibans.length === 1 ? await (await createHasher(database))(ibans[0]!) : undefined
  const record: Import = {
    id: crypto.randomUUID(), accountId: account.id, importedAt: new Date().toISOString(),
    fileName: opened.fileName, coversFrom: request.coversFrom, coversTo: request.coversTo,
    added: preview.add.length, skipped: preview.skipped, unreadable: preview.unreadable.length, zeroAmount: preview.zero,
  }
  await database.transaction('rw', database.tables, async () => {
    const stored = await storedCounts(database, account.id)
    const fresh = [...preview.keys].reduce((n, [key, count]) => n + Math.max(0, count - (stored.keys.get(key) ?? 0)), 0)
    if (fresh !== preview.add.length) throw new Error('The stored transactions changed in another tab. Open the file again.')

    const existing = await database.accounts.get(account.id)
    const saved: Account = existing ?? { id: account.id, name: account.name }
    const newIban = Boolean(ibanHash && !saved.ibanHash)
    if (newIban) saved.ibanHash = ibanHash!
    await database.accounts.put(saved)

    const old = await database.mappings.where('headerFingerprint').equals(opened.fingerprint)
      .and((m) => m.accountId === account.id).first()
    const mapping: ColumnMapping = {
      id: old?.id ?? crypto.randomUUID(), accountId: account.id, headerFingerprint: opened.fingerprint,
      delimiter: opened.table.delimiter, encoding: opened.table.encoding, headerRow: opened.table.headerRow, ...layout,
    }
    await database.mappings.put(mapping)
    await database.imports.add(record)
    await database.importKeys.bulkAdd([...preview.keys].map(([key, count]): ImportKey => ({ importId: record.id, key, count })))
    await database.transactions.bulkAdd(preview.add.map((row): Transaction => ({ ...row, id: crypto.randomUUID(), importId: record.id })))
    // A new own account can turn earlier payments into transfers.
    if (newIban) await recategorise(database)
  })
  return record
}

/** Works out all categories again, except those set by hand. Returns how many changed. */
export async function recategorise(database: ExpensesDb): Promise<number> {
  const context = await categoryContext(database)
  const changed: Transaction[] = []
  await database.transactions.each((t) => {
    if (t.categorySource === 'user') return
    const next = categorise(t, context)
    if (next.categoryId === t.categoryId && next.categorySource === t.categorySource) return
    const { categoryId: _old, ...rest } = t
    changed.push({ ...rest, ...next })
  })
  await database.transactions.bulkPut(changed)
  return changed.length
}

/**
 * Removes an import. A transaction that another import also contained stays, and
 * is handed over to that import. Works for overlapping imports in either order.
 */
export async function undoImport(database: ExpensesDb, importId: string): Promise<{ removed: number; kept: number }> {
  return database.transaction('rw', database.imports, database.importKeys, database.transactions, async () => {
    const record = await database.imports.get(importId)
    if (!record) return { removed: 0, kept: 0 }
    let removed = 0
    let kept = 0
    const keys = await database.importKeys.where('importId').equals(importId).toArray()
    const others = new Map<string, ImportKey[]>()
    await database.importKeys.where('key').anyOf(keys.map((k) => k.key)).each((k) => {
      if (k.importId !== importId) others.set(k.key, [...(others.get(k.key) ?? []), k])
    })
    const byKey = new Map<string, Transaction[]>()
    await database.transactions.where('[accountId+matchKey]').anyOf(keys.map((k) => [record.accountId, k.key])).each((t) => {
      byKey.set(t.matchKey, [...(byKey.get(t.matchKey) ?? []), t])
    })
    const remove: string[] = []
    const move: Transaction[] = []
    for (const { key } of keys) {
      const rest = others.get(key) ?? []
      const needed = rest.reduce((max, k) => Math.max(max, k.count), 0)
      // Keep the ones the user worked on, then those that belong to other imports.
      const worked = (t: Transaction) => (t.categorySource === 'user' || t.yearly ? 0 : 1)
      const list = (byKey.get(key) ?? []).sort((a, b) =>
        worked(a) - worked(b) || Number(a.importId === importId) - Number(b.importId === importId))
      list.forEach((t, i) => {
        if (i >= needed) remove.push(t.id)
        else if (t.importId === importId) {
          kept++
          move.push({ ...t, importId: rest[0]!.importId })
        }
      })
    }
    removed = remove.length
    await database.transactions.bulkDelete(remove)
    await database.transactions.bulkPut(move)
    await database.importKeys.where('importId').equals(importId).delete()
    await database.imports.delete(importId)
    return { removed, kept }
  })
}
