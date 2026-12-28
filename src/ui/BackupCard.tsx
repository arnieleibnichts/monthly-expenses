import { useRef, useState } from 'react'
import { BackupError, createBackup, markBackedUp, readBackup, restoreBackup, type CheckedBackup } from '../data/backup'
import { db } from '../data/db'
import { fullDate } from '../domain/dates'
import { saveFile } from '../pwa/files'
import { requestPersistence } from '../pwa/storage'
import { useData } from './data'
import { Modal, plural } from './parts'

const localDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE')

export function useSaveBackup() {
  const { announce } = useData()
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const { json, createdAt } = await createBackup(db)
      if (!(await saveFile(`expenses-backup-${localDay(createdAt)}.json`, json))) return
      await markBackedUp(db, createdAt)
      announce('Backup file created. Check that it arrived where you want it.')
    } catch {
      announce('The backup could not be made. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return { save, busy }
}

export function BackupButton({ primary = false }: { primary?: boolean }) {
  const { save, busy } = useSaveBackup()
  return <button type="button" className={primary ? 'primary' : undefined} disabled={busy} onClick={() => void save()}>Save a backup</button>
}

export const PRIVATE_NOTE = 'The file is not encrypted. Anyone who opens it can read your transactions, so keep it in a private place, such as a locked drive or your password manager.'

export function BackupCard() {
  const { transactions, lastBackup, backupDue, announce, setSaving } = useData()
  const [backup, setBackup] = useState<CheckedBackup>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const open = async (file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      setBackup(await readBackup(await file.text()))
    } catch (e) {
      setError(`${e instanceof BackupError ? e.message : 'The file could not be opened.'} Nothing was changed.`)
    }
  }
  const restore = async () => {
    setBusy(true)
    setSaving(true)
    try {
      await restoreBackup(db, backup!)
      announce(`${plural(backup!.content.transactions.length, 'transaction')} restored.`)
      void requestPersistence().catch(() => undefined)
    } catch {
      setError('The backup could not be restored. Nothing was changed.')
    } finally {
      setBackup(undefined)
      setBusy(false)
      setSaving(false)
    }
  }

  return (
    <section className="card" aria-labelledby="backup">
      <h2 id="backup">Backup</h2>
      <p>{lastBackup ? `Last backup: ${fullDate(localDay(lastBackup))}.` : 'No backup yet.'}
        {backupDue && ' Your latest import is not in a backup.'} Clearing this browser’s data erases everything that is not in a backup file.</p>
      <p className="muted small">{PRIVATE_NOTE}</p>
      <div className="actions">
        <BackupButton primary={backupDue} />
        <button type="button" onClick={() => input.current?.click()}>Restore a backup</button>
      </div>
      <input ref={input} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label="Backup file"
        onChange={(e) => { void open(e.target.files?.[0]); e.target.value = '' }} />
      {error && <p className="error" role="alert">{error}</p>}
      {backup && (
        <Modal title="Restore this backup?" onClose={() => !busy && setBackup(undefined)}>
          <p>It was made on {fullDate(localDay(backup.createdAt))} and holds {plural(backup.content.transactions.length, 'transaction')} in {plural(backup.content.accounts.length, 'account')}.</p>
          <p>{transactions.length > 0
            ? <strong>It replaces everything on this device, including {plural(transactions.length, 'transaction')}.</strong>
            : 'This device has no transactions yet.'}</p>
          <div className="actions end">
            <button type="button" disabled={busy} onClick={() => setBackup(undefined)}>Cancel</button>
            <button type="button" className={transactions.length > 0 ? 'danger' : 'primary'} disabled={busy} onClick={() => void restore()}>
              {transactions.length > 0 ? 'Replace my data' : 'Restore'}</button>
          </div>
        </Modal>
      )}
    </section>
  )
}
