import { useEffect, useState } from 'react'
import { db } from '../data/db'
import {
  canMerge, deleteRule, mergeCategory, mergeTargets, removeEmptyAccount, renameAccount, resetThresholds, saveCategory, saveThresholds,
  setRuleCategory, unmergeCategory,
} from '../data/manage'
import { fullDate } from '../domain/dates'
import { THRESHOLDS, validThreshold } from '../domain/savings/thresholds'
import type { Account, Category, MerchantRule } from '../domain/types'
import { isInstalled } from '../pwa/device'
import { requestPersistence, storageStatus, type StorageCheck, type StorageStatus } from '../pwa/storage'
import { BackupButton, BackupCard } from './BackupCard'
import { useData } from './data'
import { Header, Modal, plural } from './parts'

const STATUS: Record<StorageStatus, string> = {
  kept: 'The browser keeps your data until you delete it.',
  notKept: 'The browser may delete your data when space runs low, or after a long time without a visit.',
  unknown: 'This browser does not say whether it keeps your data.',
}
const reason = (e: unknown) => (e instanceof Error && e.name === 'Error' ? e.message : 'This could not be saved. Try again.')

export function SettingsScreen() {
  return (
    <>
      <Header title="Settings">Everything here applies to this device only.</Header>
      <BackupCard />
      <Categories />
      <Rules />
      <Accounts />
      <SavingsRules />
      <Storage />
      <DeleteCard />
    </>
  )
}

function Categories() {
  const { active, categories, name, announce } = useData()
  const [editing, setEditing] = useState<Category | 'new'>()
  const merged = categories.filter((c) => c.mergedInto)
  return (
    <section className="card" aria-labelledby="categories">
      <div className="between"><h2 id="categories">Categories</h2><button type="button" onClick={() => setEditing('new')}>Add a category</button></div>
      <p className="muted small">Essential categories are compared on price and never suggested for cutting.</p>
      <ul className="rows cols">
        {active.map((c) => (
          <li key={c.id}>
            <div><div className="wrap">{c.name}</div>
              {(c.essential || c.kind !== 'expense') && <div className="muted small">{c.essential ? 'Essential' : c.kind === 'income' ? 'Money in' : 'Not counted'}</div>}</div>
            <button type="button" className="quiet" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>Edit</button>
          </li>
        ))}
        {merged.map((c) => (
          <li key={c.id}>
            <div><div className="wrap">{c.name}</div><div className="muted small">Merged into {name(c.id)}</div></div>
            <button type="button" className="quiet" aria-label={`Separate ${c.name} again`}
              onClick={() => void unmergeCategory(db, c.id).then(() => announce(`${c.name} is separate again.`))}>Separate</button>
          </li>
        ))}
      </ul>
      {editing && <CategoryDialog category={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)} />}
    </section>
  )
}

function CategoryDialog({ category, onClose }: { category: Category | undefined; onClose: () => void }) {
  const { categories, announce, active } = useData()
  const [name, setName] = useState(category?.name ?? '')
  const [kind, setKind] = useState(category?.kind ?? 'expense')
  const [essential, setEssential] = useState(category?.essential ?? false)
  const [into, setInto] = useState('')
  const [error, setError] = useState('')
  const targets = category ? active.filter((c) => mergeTargets(category, categories).includes(c)) : []
  const run = async (action: () => Promise<void>, message: string) => {
    try {
      await action()
      announce(message)
      onClose()
    } catch (e) {
      setError(reason(e))
    }
  }
  return (
    <Modal title={category ? `Edit ${category.name}` : 'Add a category'} onClose={onClose}>
      <label><span>Name</span><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      {!category && (
        <label><span>Used for</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as Category['kind'])}>
            <option value="expense">Spending</option><option value="income">Money in</option>
          </select></label>
      )}
      {kind === 'expense' && (
        <label className="choice"><input type="checkbox" checked={essential} onChange={(e) => setEssential(e.target.checked)} /><span>Essential</span></label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions end">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={!name.trim()}
          onClick={() => void run(() => saveCategory(db, { ...(category ? { id: category.id } : {}), name, kind, essential }), 'Category saved.')}>Save</button>
      </div>
      {category && canMerge(category) && targets.length > 0 && (
        <fieldset className="divided">
          <legend>Merge with another category</legend>
          <p className="muted small">Its transactions then count there. You can separate them again.</p>
          <label><span>Merge into</span>
            <select value={into} onChange={(e) => setInto(e.target.value)}>
              <option value="">Choose category</option>{targets.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          <button type="button" disabled={!into} onClick={() => void run(() => mergeCategory(db, category.id, into), `${category.name} was merged.`)}>Merge</button>
        </fieldset>
      )}
    </Modal>
  )
}

function Rules() {
  const { rules, name, announce } = useData()
  const [editing, setEditing] = useState<MerchantRule>()
  const sorted = [...rules].sort((a, b) => a.pattern.localeCompare(b.pattern))
  return (
    <section className="card" aria-labelledby="rules">
      <h2 id="rules">Your merchant rules</h2>
      <p className="muted small">{rules.length ? 'They apply to past and future payments, but not to those you set one by one.'
        : 'None yet. The app adds one when you choose a category for all payments to a merchant.'}</p>
      <ul className="rows">
        {sorted.map((r) => (
          <li key={r.id}>
            <div><div className="wrap">{r.pattern}</div><div className="muted small">{r.flow === 'in' ? 'Money in' : 'Payments'}: {name(r.categoryId)}</div></div>
            <button type="button" className="quiet" aria-label={`Edit the rule for ${r.pattern}`} onClick={() => setEditing(r)}>Edit</button>
          </li>
        ))}
      </ul>
      {editing && <RuleDialog rule={editing} onClose={() => setEditing(undefined)} announce={announce} />}
    </section>
  )
}

function RuleDialog({ rule, onClose, announce }: { rule: MerchantRule; onClose: () => void; announce: (text: string) => void }) {
  const { active, resolve } = useData()
  const [category, setCategory] = useState(resolve(rule.categoryId))
  const [error, setError] = useState('')
  const run = async (action: () => Promise<number>, message: string) => {
    try {
      const changed = await action()
      announce(`${message} ${plural(changed, 'transaction')} changed.`)
      onClose()
    } catch (e) {
      setError(reason(e))
    }
  }
  return (
    <Modal title={`Rule for ${rule.pattern}`} onClose={onClose}>
      <label><span>Category</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions end">
        <button type="button" onClick={() => void run(() => deleteRule(db, rule.id), 'Rule deleted.')}>Delete rule</button>
        <button type="button" className="primary" onClick={() => void run(() => setRuleCategory(db, rule.id, category), 'Rule saved.')}>Save</button>
      </div>
    </Modal>
  )
}

function Accounts() {
  const { accounts, imports, transactions, announce } = useData()
  const [editing, setEditing] = useState<Account>()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const empty = editing && !imports.some((i) => i.accountId === editing.id)
  const run = async (action: () => Promise<void>, message: string) => {
    try {
      await action()
      announce(message)
      setEditing(undefined)
    } catch (e) {
      setError(reason(e))
    }
  }
  return (
    <section className="card" aria-labelledby="accounts">
      <h2 id="accounts">Accounts</h2>
      {accounts.length === 0 && <p className="muted small">The first import adds one.</p>}
      <ul className="rows">
        {accounts.map((a) => (
          <li key={a.id}>
            <div><div className="wrap">{a.name}</div><div className="muted small">{plural(transactions.filter((t) => t.accountId === a.id).length, 'transaction')}</div></div>
            <button type="button" className="quiet" aria-label={`Edit ${a.name}`} onClick={() => { setEditing(a); setName(a.name); setError('') }}>Edit</button>
          </li>
        ))}
      </ul>
      {editing && (
        <Modal title="Edit account" onClose={() => setEditing(undefined)}>
          <label><span>Name of the account</span><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <p className="muted small">{empty ? 'This account has no imports.' : 'To remove an account, undo its imports first.'}</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions end">
            {empty && <button type="button" onClick={() => void run(() => removeEmptyAccount(db, editing.id), 'Account removed.')}>Remove account</button>}
            <button type="button" className="primary" disabled={!name.trim()} onClick={() => void run(() => renameAccount(db, editing.id, name), 'Account saved.')}>Save</button>
          </div>
        </Modal>
      )}
    </section>
  )
}

function SavingsRules() {
  const { thresholds, announce } = useData()
  const [typed, setTyped] = useState<Record<string, string>>({})
  const value = (key: string, stored: number) => typed[key] ?? String(stored)
  const next = THRESHOLDS.map((t) => ({ t, n: Number(value(t.key, thresholds[t.key]).trim() || NaN) }))
  const wrong = next.filter(({ t, n }) => !validThreshold(t, n))
  const changed = next.some(({ t, n }) => n !== thresholds[t.key])
  const standard = THRESHOLDS.every((t) => thresholds[t.key] === t.initial)
  const save = async () => {
    await saveThresholds(db, Object.fromEntries(next.map(({ t, n }) => [t.key, n])) as typeof thresholds)
    setTyped({})
    announce('Savings rules saved.')
  }
  const reset = async () => {
    await resetThresholds(db)
    setTyped({})
    announce('Savings rules reset.')
  }
  return (
    <details className="card">
      <summary><h2>Savings rules</h2></summary>
      <p className="muted small">These numbers decide what the Savings screen suggests.</p>
      <div className="fields">
        {THRESHOLDS.map((t) => (
          <label key={t.key}><span>{t.label} ({t.unit})</span>
            <input inputMode="numeric" value={value(t.key, thresholds[t.key])} aria-invalid={wrong.some((w) => w.t === t) || undefined}
              onChange={(e) => setTyped({ ...typed, [t.key]: e.target.value })} /></label>
        ))}
      </div>
      {wrong[0] && <p className="error" role="alert">{wrong[0].t.label}: enter a whole number from {wrong[0].t.min} to {wrong[0].t.max}.</p>}
      <div className="actions">
        <button type="button" className="primary" disabled={!changed || wrong.length > 0} onClick={() => void save()}>Save rules</button>
        <button type="button" disabled={standard && !changed} onClick={() => void reset()}>Reset to standard</button>
      </div>
    </details>
  )
}

function Storage() {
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
    <section className="card" aria-labelledby="storage">
      <h2 id="storage">Storage</h2>
      <p>{status ? STATUS[status] : 'Checking…'}</p>
      {status === 'notKept' && <button type="button" onClick={ask}>Ask the browser to keep it</button>}
      <dl className="facts">
        <div><dt>Stored here</dt><dd>{plural(transactions.length, 'transaction')} in {plural(accounts.length, 'account')}</dd></div>
        <div><dt>Opened as</dt><dd>{isInstalled() ? 'Installed app' : 'Browser tab'}</dd></div>
        <div><dt>App version</dt><dd>{__APP_VERSION__}</dd></div>
        <div><dt>First opened</dt><dd>{check ? `Saved on ${fullDate(check.createdAt.slice(0, 10))} by version ${check.version}` : 'Not known'}</dd></div>
      </dl>
    </section>
  )
}

function DeleteCard() {
  const { transactions, deleteAll } = useData()
  const [asking, setAsking] = useState(false)
  return (
    <section className="card" aria-labelledby="delete">
      <h2 id="delete">Delete everything</h2>
      <p>Removes all transactions, categories, rules, decisions and settings from this device, and the app’s stored files.</p>
      <button type="button" className="danger-text" onClick={() => setAsking(true)}>Delete everything</button>
      {asking && (
        <Modal title="Delete everything?" onClose={() => setAsking(false)}>
          <p><strong>{plural(transactions.length, 'transaction')} and all your settings will be deleted from this device. This cannot be undone.</strong></p>
          <p>Backup files that you saved elsewhere remain. Delete those yourself if you no longer want them.</p>
          <div className="actions end">
            {transactions.length > 0 && <BackupButton />}
            <button type="button" onClick={() => setAsking(false)}>Cancel</button>
            <button type="button" className="danger" onClick={() => void deleteAll()}>Delete everything</button>
          </div>
        </Modal>
      )}
    </section>
  )
}
