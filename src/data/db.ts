import Dexie, { type EntityTable, type Table } from 'dexie'
import { DEFAULT_CATEGORIES } from '../domain/categories/defaults'
import type {
  Account, Category, ColumnMapping, Decision, Import, ImportKey, MerchantRule, Setting, Transaction,
} from '../domain/types'

export const DB_NAME = 'monthly-expenses'

const V2 = {
  accounts: 'id',
  categories: 'id',
  merchantRules: 'id',
  mappings: 'id, accountId, headerFingerprint',
  imports: 'id, accountId',
  importKeys: '[importId+key], key, importId',
  transactions: 'id, bookingDate, merchant, importId, mandateHash, [accountId+matchKey]',
  decisions: 'fingerprint',
  settings: 'key',
}

export class ExpensesDb extends Dexie {
  accounts!: EntityTable<Account, 'id'>
  categories!: EntityTable<Category, 'id'>
  merchantRules!: EntityTable<MerchantRule, 'id'>
  mappings!: EntityTable<ColumnMapping, 'id'>
  imports!: EntityTable<Import, 'id'>
  importKeys!: Table<ImportKey, [string, string]>
  transactions!: EntityTable<Transaction, 'id'>
  decisions!: EntityTable<Decision, 'fingerprint'>
  settings!: EntityTable<Setting, 'key'>

  constructor(name = DB_NAME) {
    super(name)
    // Version 1 held only the settings, to test storage before any feature existed.
    this.version(1).stores({ settings: 'key' })
    this.version(2).stores(V2).upgrade(() => this.seed())
    this.on('populate', () => this.seed())
  }

  private async seed() {
    await this.categories.bulkPut(DEFAULT_CATEGORIES)
    const secret = crypto.getRandomValues(new Uint8Array(32))
    await this.settings.put({ key: 'hashKey', value: Array.from(secret, (b) => b.toString(16).padStart(2, '0')).join('') })
  }
}

export const db = new ExpensesDb()

export type Hasher = (text: string) => Promise<string>

/** A keyed hash with the secret that never leaves this browser. */
export async function createHasher(database: ExpensesDb): Promise<Hasher> {
  const secret = (await database.settings.get('hashKey'))?.value
  if (typeof secret !== 'string') throw new Error('The hashing key is missing.')
  const bytes = Uint8Array.from(secret.match(/../g)!, (h) => parseInt(h, 16))
  const key = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const encoder = new TextEncoder()
  return async (text) => {
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
    let hex = ''
    for (const b of signature) hex += b.toString(16).padStart(2, '0')
    return hex
  }
}
