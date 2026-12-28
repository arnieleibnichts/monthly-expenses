import type { ExpensesDb } from '../data/db'

export type StorageStatus = 'kept' | 'notKept' | 'unknown'

export async function storageStatus(): Promise<StorageStatus> {
  if (!navigator.storage?.persisted) return 'unknown'
  return (await navigator.storage.persisted()) ? 'kept' : 'notKept'
}

/** Asks the browser not to delete the data by itself. Firefox shows a question, others decide alone. */
export async function requestPersistence(): Promise<StorageStatus> {
  if (!navigator.storage?.persist) return 'unknown'
  return (await navigator.storage.persist()) ? 'kept' : 'notKept'
}

export type StorageCheck = { createdAt: string; version: string }

/** An invented record from the first visit. If it is still there later, stored data survives. */
export async function ensureStorageCheck(db: ExpensesDb): Promise<void> {
  if (await db.settings.get('storageCheck')) return
  const value: StorageCheck = { createdAt: new Date().toISOString(), version: __APP_VERSION__ }
  await db.settings.put({ key: 'storageCheck', value })
}
