import { useEffect, useRef, useState } from 'react'
import { db } from '../data/db'
import { openFile, undoImport, type OpenedFile } from '../data/importer'
import { dayAndMonth, fullDate, monthName, monthOf } from '../domain/dates'
import type { Import } from '../domain/types'
import { isInstalled, isIos } from '../pwa/device'
import { requestPersistence } from '../pwa/storage'
import { BackupButton, PRIVATE_NOTE } from './BackupCard'
import { useData } from './data'
import { ImportReview } from './ImportReview'
import { Header, Modal, plural } from './parts'

const MAX_BYTES = 20 * 1024 * 1024

type Step =
  | { name: 'start'; error?: string }
  | { name: 'reading' }
  | { name: 'review'; file: OpenedFile }
  | { name: 'done'; record: Import; open: number }

export function ImportScreen() {
  const { imports, accounts, transactions, backupDue, announce } = useData()
  const [step, setStep] = useState<Step>({ name: 'start' })
  const [dragging, setDragging] = useState(false)
  const [undoing, setUndoing] = useState<Import>()
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => { scrollTo(0, 0) }, [step.name])

  const read = async (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_BYTES) return setStep({ name: 'start', error: 'This file is larger than 20 MB. Choose a shorter period at your bank.' })
    setStep({ name: 'reading' })
    try {
      const opened = await openFile(db, file.name, new Uint8Array(await file.arrayBuffer()))
      setStep(opened
        ? { name: 'review', file: opened }
        : { name: 'start', error: 'No table was found in this file. Choose the CSV export from your bank.' })
    } catch {
      setStep({ name: 'start', error: 'The file could not be opened. Try to export it again.' })
    }
  }
  const choose = () => input.current?.click()
  const picker = (
    <input ref={input} type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" tabIndex={-1} aria-label="Bank CSV file"
      onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
  )

  if (step.name === 'review') {
    return (
      <>
        {picker}
        <ImportReview key={step.file.fingerprint + step.file.fileName} file={step.file} onChooseOther={choose}
          onSaved={(record, open) => {
            setStep({ name: 'done', record, open })
            void requestPersistence().catch(() => undefined)
          }} />
      </>
    )
  }

  const undo = async (item: Import) => {
    setUndoing(undefined)
    const { removed, kept } = await undoImport(db, item.id)
    if (step.name === 'done') setStep({ name: 'start' })
    announce(`${plural(removed, 'transaction')} removed.${kept ? ` ${kept} stayed, because another import has them too.` : ''}`)
  }

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Account'
  const past = [...imports].sort((a, b) => b.importedAt.localeCompare(a.importedAt))

  return (
    <>
      {picker}
      {step.name === 'done' ? (
        <>
          <Header title="Import finished" actions={<button type="button" onClick={choose}>Import another file</button>} />
          <div className="card">
            <h2>{step.record.added ? `${plural(step.record.added, 'transaction')} added` : 'No new transactions in this file'}</h2>
            <p className="muted">{counts(step.record)}</p>
            <div className="actions">
              {step.open > 0 && <a className="button primary" href="#/transactions">Choose categories for {step.open}</a>}
              <a className={step.open > 0 ? 'button' : 'button primary'} href={`#/month/${monthOf(step.record.coversTo)}`}>See {monthName(step.record.coversTo)}</a>
            </div>
          </div>
          <div className="card">
            <h2>{backupDue ? 'Save a backup now' : 'Backup saved'}</h2>
            <p className="muted">Your transactions are stored in this browser only, and clearing its data erases them. {PRIVATE_NOTE}</p>
            {backupDue && <BackupButton />}
          </div>
        </>
      ) : (
        <>
          <Header title="Import">Add a CSV file with transactions from your bank.</Header>
          {backupDue && (
            <div className="notice"><span><strong>Your latest import is not in a backup.</strong> The file is not encrypted, so keep it in a private place.</span>
              <BackupButton /></div>
          )}
          {imports.length === 0 && isIos() && !isInstalled() && (
            <div className="notice"><span><strong>Add this app to your Home Screen first.</strong> Tap Share, then “Add to Home Screen”,
              and open it from there. Safari can delete the data of a website you have not used for a week.</span></div>
          )}
          <div className="card drop" data-dragging={dragging || undefined}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); void read(e.dataTransfer.files[0]) }}>
            <h2>Add the file from your bank</h2>
            <p className="muted">Drop it here or choose it. It is read on this device and never uploaded. Account and contract numbers are removed before anything is saved.</p>
            <button type="button" className="primary" onClick={choose} disabled={step.name === 'reading'}>
              {step.name === 'reading' ? 'Reading…' : 'Choose a CSV file'}
            </button>
            {step.name === 'start' && step.error && <p className="error" role="alert">{step.error}</p>}
            {imports.length === 0 && <p className="small"><a href="#/settings">Restore a backup</a> to bring your data from another device.</p>}
          </div>
        </>
      )}

      {past.length > 0 && (
        <section className="card" aria-labelledby="past">
          <h2 id="past">Past imports</h2>
          <ul className="rows">
            {past.map((item) => (
              <li key={item.id}>
                <div>
                  <div className="wrap">{item.fileName}</div>
                  <div className="muted small">{accountName(item.accountId)}, {dayAndMonth(item.coversFrom)} to {fullDate(item.coversTo)}. Imported {fullDate(item.importedAt.slice(0, 10))}.</div>
                  <div className="muted small">{counts(item)}</div>
                </div>
                <button type="button" onClick={() => setUndoing(item)} aria-label={`Undo import of ${item.fileName}`}>Undo</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {undoing && (
        <Modal title="Undo this import?" onClose={() => setUndoing(undefined)}>
          <p>This removes the transactions of <strong className="wrap">{undoing.fileName}</strong> and the categories you chose for them.
            Transactions that another import also contains stay. {transactions.length > 0 && 'You can import the file again later.'}</p>
          <div className="actions end">
            <button type="button" onClick={() => setUndoing(undefined)}>Keep it</button>
            <button type="button" className="danger" onClick={() => void undo(undoing)}>Undo import</button>
          </div>
        </Modal>
      )}
    </>
  )
}

const counts = (i: Import) =>
  `${i.added} added, ${i.skipped} already there, ${plural(i.zeroAmount, 'bank notice')} left out, ${i.unreadable} unreadable`
