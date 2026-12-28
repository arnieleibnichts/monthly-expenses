import { DB_NAME, type ExpensesDb } from '../data/db'
import { isIos } from './device'

/** Hands a file to the user. Returns false when they closed the share sheet without saving. */
export async function saveFile(name: string, content: string): Promise<boolean> {
  const file = new File([content], name, { type: 'application/json' })
  // An app on the iPhone Home Screen has no downloads list, but the share sheet offers "Save to Files".
  if (isIos() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (error) {
      if ((error as { name?: string }).name === 'AbortError') return false
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return true
}

/** Removes the database and the app's cached files. Other sites on the same address are not touched. */
export async function deleteEverything(database: ExpensesDb): Promise<void> {
  await database.delete()
  if ('caches' in window) {
    for (const name of await caches.keys()) if (name.startsWith(`${DB_NAME}-`)) await caches.delete(name)
  }
  const registration = await navigator.serviceWorker?.getRegistration(import.meta.env.BASE_URL)
  await registration?.unregister()
}
