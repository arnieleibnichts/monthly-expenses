import { useEffect, useState } from 'react'
import { db } from '../data/db'
import { fullDate } from '../domain/dates'
import { isInstalled } from '../pwa/device'
import { requestPersistence, storageStatus, type StorageCheck, type StorageStatus } from '../pwa/storage'
import { Header, plural } from './parts'
import { useData } from './data'

const STATUS: Record<StorageStatus, string> = {
  kept: 'The browser keeps your data until you delete it.',
  notKept: 'The browser may delete your data when space runs low, or after a long time without a visit.',
  unknown: 'This browser does not say whether it keeps your data.',
}

export function SettingsScreen() {
  const { transactions, accounts, announce } = useData()
  const [status, setStatus] = useState<StorageStatus>()
  const [check, setCheck] = useState<StorageCheck>()
  useEffect(() => {
    void storageStatus().then(setStatus)
    void db.settings.get('storageCheck').then((s) => setCheck(s?.value as StorageCheck | undefined))
  }, [])
  const ask = async () => {
    const next = await requestPersistence()
    setStatus(next)
    announce(next === 'kept' ? 'The browser will keep your data.' : 'The browser did not agree. Installing the app often helps.')
  }
  return (
    <>
      <Header title="Settings">What this device stores.</Header>
      <div className="card">
        <h2>Storage</h2>
        <p>{status ? STATUS[status] : 'Checking…'}</p>
        {status === 'notKept' && <button type="button" onClick={ask}>Ask the browser to keep it</button>}
        <dl className="facts">
          <div><dt>Stored here</dt><dd>{plural(transactions.length, 'transaction')} in {plural(accounts.length, 'account')}</dd></div>
          <div><dt>Opened as</dt><dd>{isInstalled() ? 'Installed app' : 'Browser tab'}</dd></div>
          <div><dt>App version</dt><dd>{__APP_VERSION__}</dd></div>
          <div><dt>Test record</dt><dd>{check ? `Saved on ${fullDate(check.createdAt.slice(0, 10))} by version ${check.version}` : 'None'}</dd></div>
        </dl>
        <p className="muted small">The test record is saved on the first visit. If its date and version stay the same after an update, your data survived.</p>
      </div>
      <div className="card">
        <h2>Backup</h2>
        <p>Backup files are not available yet. Clearing this browser’s data erases your transactions, so keep the CSV files from your bank.</p>
      </div>
    </>
  )
}
