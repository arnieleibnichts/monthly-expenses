import * as z from 'zod/mini'
import { isIsoDate } from '../domain/dates'
import type { ExpensesDb } from './db'

// The content security policy forbids code made from text, which Zod would otherwise try.
z.config({ jitless: true })

const FORMAT = 'monthly-expenses-backup'
/** Raise this with every change to what a backup holds, and keep reading the older ones. */
const VERSION = 1

const text = z.string()
const id = z.string().check(z.minLength(1))
const cents = z.int()
const count = z.int().check(z.minimum(0))
const day = z.string().check(z.refine(isIsoDate))
const kind = z.enum(['expense', 'income', 'transfer'])

const CONTENT = z.strictObject({
  accounts: z.array(z.strictObject({ id, name: text, ibanHash: z.optional(text) })),
  categories: z.array(z.strictObject({ id, name: text, kind, essential: z.boolean(), mergedInto: z.optional(id) })),
  merchantRules: z.array(z.strictObject({ id, pattern: text, flow: z.enum(['out', 'in']), categoryId: id, createdAt: text })),
  mappings: z.array(z.strictObject({
    id, accountId: id, headerFingerprint: text, delimiter: text, encoding: text, headerRow: z.int(),
    dateOrder: z.enum(['DMY', 'MDY', 'YMD']), decimal: z.enum([',', '.']), columns: z.record(z.string(), count),
  })),
  imports: z.array(z.strictObject({
    id, accountId: id, importedAt: text, fileName: text, coversFrom: day, coversTo: day,
    added: count, skipped: count, unreadable: count, zeroAmount: count,
  })),
  importKeys: z.array(z.strictObject({ importId: id, key: text, count })),
  transactions: z.array(z.strictObject({
    id, accountId: id, importId: id, bookingDate: day, purchaseDate: z.optional(day), amount: cents, currency: z.literal('EUR'),
    paymentType: z.optional(text), description: text, merchant: text, bankCategory: z.optional(text), categoryId: z.optional(id),
    categorySource: z.enum(['user', 'transfer', 'userRule', 'builtInRule', 'paymentType', 'bank', 'none']),
    splits: z.optional(z.array(z.strictObject({ categoryId: id, amount: cents }))),
    yearly: z.optional(z.boolean()), mandateHash: z.optional(text), ibanHashes: z.optional(z.array(text)), matchKey: text,
  })),
  decisions: z.array(z.strictObject({ fingerprint: text, choice: z.enum(['cut', 'keep', 'notRelevant']), decidedAt: text })),
  settings: z.array(z.strictObject({ key: text, value: z.unknown() })),
})
type Content = z.infer<typeof CONTENT>

const FILE = z.object({ format: z.literal(FORMAT), version: z.int(), createdAt: z.string(), checksum: z.string(), content: z.unknown() })

/** These describe this device and not the data, so they stay out of the file and survive a restore. */
const DEVICE_SETTINGS = ['storageCheck', 'lastBackup']

async function sha256(value: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')
}

export type Backup = { json: string; createdAt: string }

/** Everything in the database, including the hashing key, so that matching still works after a restore. */
export async function createBackup(database: ExpensesDb): Promise<Backup> {
  const content = await database.transaction('r', database.tables, async () => {
    const tables: Record<string, unknown[]> = {}
    for (const table of database.tables) tables[table.name] = await table.toArray()
    tables.settings = (tables.settings as { key: string }[]).filter((s) => !DEVICE_SETTINGS.includes(s.key))
    return tables
  })
  const createdAt = new Date().toISOString()
  const checksum = await sha256(JSON.stringify(content))
  return { json: JSON.stringify({ format: FORMAT, version: VERSION, createdAt, checksum, content }), createdAt }
}

export type CheckedBackup = { createdAt: string; content: Content }
export class BackupError extends Error {}

/** Checks a whole file. Nothing is stored here. */
export async function readBackup(json: string): Promise<CheckedBackup> {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw new BackupError('This file is damaged or is not a backup.')
  }
  const file = FILE.safeParse(data)
  if (!file.success) throw new BackupError('This is not a backup of this app.')
  if (file.data.version > VERSION) throw new BackupError('This backup was made by a newer version of the app. Update the app first.')
  const damaged = new BackupError('This backup is damaged, so it was not used.')
  if (await sha256(JSON.stringify(file.data.content)) !== file.data.checksum) throw damaged
  const content = CONTENT.safeParse(file.data.content)
  if (!content.success || !isConsistent(content.data)) throw damaged
  return { createdAt: file.data.createdAt, content: content.data }
}

/** Every reference has a target, every name is used once and every split adds up. */
function isConsistent(c: Content): boolean {
  const unique = (values: string[]) => new Set(values).size === values.length
  const accounts = new Set(c.accounts.map((a) => a.id))
  const imports = new Set(c.imports.map((i) => i.id))
  const categories = new Set(c.categories.map((x) => x.id))
  const known = (categoryId: string | undefined) => categoryId === undefined || categories.has(categoryId)
  return [c.accounts, c.categories, c.merchantRules, c.mappings, c.imports, c.transactions].every((t) => unique(t.map((row) => row.id)))
    && unique(c.settings.map((s) => s.key)) && unique(c.decisions.map((d) => d.fingerprint))
    && unique(c.importKeys.map((k) => `${k.importId} ${k.key}`))
    && c.settings.some((s) => s.key === 'hashKey' && typeof s.value === 'string' && /^[0-9a-f]{64}$/.test(s.value))
    && c.categories.every((x) => known(x.mergedInto)) && c.merchantRules.every((r) => known(r.categoryId))
    && c.imports.every((i) => accounts.has(i.accountId)) && c.mappings.every((m) => accounts.has(m.accountId))
    && c.importKeys.every((k) => imports.has(k.importId))
    && c.transactions.every((t) => accounts.has(t.accountId) && imports.has(t.importId) && known(t.categoryId)
      && (t.splits ?? []).every((s) => known(s.categoryId))
      && (!t.splits?.length || t.splits.reduce((n, s) => n + s.amount, 0) === t.amount))
}

/** Replaces all data in one database transaction, so a failure leaves everything as it was. */
export async function restoreBackup(database: ExpensesDb, backup: CheckedBackup): Promise<void> {
  await database.transaction('rw', database.tables, async () => {
    const device = (await database.settings.bulkGet(DEVICE_SETTINGS)).filter((s) => s && s.key !== 'lastBackup')
    for (const table of database.tables) {
      await table.clear()
      await table.bulkAdd(backup.content[table.name as keyof Content] ?? [])
    }
    await database.settings.bulkPut(device.map((s) => s!))
    await database.settings.put({ key: 'lastBackup', value: backup.createdAt })
  })
}

export const markBackedUp = (database: ExpensesDb, createdAt: string) => database.settings.put({ key: 'lastBackup', value: createdAt })
