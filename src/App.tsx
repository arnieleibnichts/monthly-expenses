import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { db } from './data/db'
import { needsCategory } from './domain/filter'
import { deleteEverything } from './pwa/files'
import { ensureStorageCheck } from './pwa/storage'
import { applyUpdate, startUpdates, type UpdateState } from './pwa/update'
import { DataContext, useAppData } from './ui/data'
import { ImportScreen } from './ui/ImportScreen'
import { MonthScreen } from './ui/MonthScreen'
import { Icon, type IconName } from './ui/parts'
import { replace, useRoute } from './ui/router'
import { SavingsScreen } from './ui/SavingsScreen'
import { SettingsScreen } from './ui/SettingsScreen'
import { TransactionsScreen } from './ui/TransactionsScreen'

const TABS: { screen: IconName; label: string }[] = [
  { screen: 'import', label: 'Import' },
  { screen: 'transactions', label: 'Transactions' },
  { screen: 'month', label: 'Month' },
  { screen: 'savings', label: 'Savings' },
]

type DbProblem = 'outdated' | 'blocked' | 'failed' | 'deleting' | 'deleted' | 'notDeleted'

const PROBLEMS: Record<DbProblem, string> = {
  outdated: 'A newer version of this app is open in another tab. Reload this tab to go on.',
  blocked: 'An older version of this app is open in another tab. Close it, then reload this one.',
  deleting: 'This takes a moment.',
  notDeleted: 'Not everything could be deleted. Close other tabs with this app, reload this one and try again.',
  deleted: 'All data and stored files of this app were removed from this device. Backup files you saved elsewhere remain.',
  failed: 'The browser did not let the app open its storage. Private windows often block it. Try a normal window.',
}

const TITLES: Partial<Record<DbProblem, string>> = { deleting: 'Deleting everything…', deleted: 'Everything was deleted' }

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="card" role="alert">
        <h1>Something went wrong</h1>
        <p>Your saved transactions are not affected. Reload the app to go on.</p>
        <button type="button" className="primary" onClick={() => location.reload()}>Reload</button>
      </div>
    )
  }
}

export function App() {
  const route = useRoute()
  const [update, setUpdate] = useState<UpdateState>('none')
  const [problem, setProblem] = useState<DbProblem>()
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const onError = useCallback((error: unknown) => {
    const name = (error as { name?: string })?.name
    setProblem((p) => p ?? (name === 'VersionError' ? 'outdated' : 'failed'))
  }, [])
  const data = useAppData(onError)

  useEffect(() => {
    void startUpdates(setUpdate).catch(() => undefined)
    const outdated = (event: IDBVersionChangeEvent) => {
      db.close()
      // Without a new version, another tab is deleting the database.
      setProblem(event.newVersion === null ? 'deleted' : 'outdated')
    }
    const blocked = () => setProblem('blocked')
    db.on('versionchange', outdated)
    db.on('blocked', blocked)
    ensureStorageCheck(db).catch(onError)
    return () => {
      db.on('versionchange').unsubscribe(outdated)
      db.on('blocked').unsubscribe(blocked)
    }
  }, [onError])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 6000)
    return () => clearTimeout(timer)
  }, [message])

  const deleteAll = useCallback(async () => {
    setProblem('deleting')
    try {
      await deleteEverything(db)
      setProblem('deleted')
    } catch {
      setProblem('notDeleted')
    }
  }, [])
  const context = useMemo(() => (data ? { ...data, announce: setMessage, setSaving, deleteAll } : null), [data, deleteAll])
  const open = useMemo(() => data?.transactions.filter(needsCategory).length ?? 0, [data])
  const known = [...TABS.map((t) => t.screen as string), 'settings'].includes(route.screen)
  const screen = known ? route.screen : ''

  // Without a screen in the address, start with the month, or with the import on the first visit.
  const hasData = data && data.transactions.length > 0
  useEffect(() => {
    if (!known && hasData !== undefined) replace(hasData ? '#/month' : '#/import')
  }, [known, hasData])
  useEffect(() => { scrollTo(0, 0) }, [screen])

  const nav = (
    <nav aria-label="Main">
      {TABS.map((t) => (
        <a key={t.screen} href={`#/${t.screen}`} aria-current={screen === t.screen ? 'page' : undefined}>
          <Icon name={t.screen} />
          <span>{t.label}</span>
          {t.screen === 'transactions' && open > 0 && (
            <b><span aria-hidden="true">{open > 99 ? '99+' : open}</span><span className="sr-only">{open} without a category</span></b>
          )}
        </a>
      ))}
    </nav>
  )

  return (
    <div className="app">
      <div className="side">
        <div className="brand">Monthly expenses and savings</div>
        {nav}
        <a className="gear" href="#/settings" aria-label="Settings" aria-current={screen === 'settings' ? 'page' : undefined}>
          <Icon name="settings" /><span>Settings</span>
        </a>
      </div>
      <main>
        {update !== 'none' && !problem && (
          <div className="notice" role="status">
            <span>{update === 'ready' ? 'New version available.' : 'The app was updated in another tab.'}</span>
            <button type="button" className="primary" disabled={saving} onClick={applyUpdate}>{update === 'ready' ? 'Update' : 'Reload'}</button>
          </div>
        )}
        {problem ? (
          <div className="card" role="alert">
            <h1>{TITLES[problem] ?? 'The app cannot go on in this tab'}</h1>
            <p>{PROBLEMS[problem]}</p>
            <button type="button" className="primary" disabled={problem === 'deleting'} onClick={() => location.reload()}>{problem === 'deleted' ? 'Start again' : 'Reload'}</button>
          </div>
        ) : context ? (
          <DataContext.Provider value={context}>
            <Boundary key={screen}>
              {screen === 'import' && <ImportScreen />}
              {screen === 'transactions' && <TransactionsScreen route={route} />}
              {screen === 'month' && <MonthScreen month={route.rest[0]} />}
              {screen === 'savings' && <SavingsScreen />}
              {screen === 'settings' && <SettingsScreen />}
            </Boundary>
          </DataContext.Provider>
        ) : <p className="muted">Opening your data…</p>}
        <div className="toast" role="status" data-shown={message ? '' : undefined}>{message}</div>
      </main>
    </div>
  )
}
