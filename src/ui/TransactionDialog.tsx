import { useMemo, useState } from 'react'
import { db } from '../data/db'
import { setCategory, setMerchantCategory, setSplits, setYearly } from '../data/corrections'
import { samePattern } from '../domain/categories/categorise'
import { fullDate } from '../domain/dates'
import { formatEur, parseTypedAmount } from '../domain/money'
import type { Transaction } from '../domain/types'
import { useData } from './data'
import { Modal, plural } from './parts'

const typed = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`

export function TransactionDialog({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  const { transactions, accounts, active, resolve, announce } = useData()
  const size = Math.abs(tx.amount)
  const [splitting, setSplitting] = useState(Boolean(tx.splits?.length))
  const [category, setCategoryId] = useState(tx.categoryId ? resolve(tx.categoryId) : '')
  const [everywhere, setEverywhere] = useState(tx.categorySource !== 'user')
  const [yearly, setYearlyMark] = useState(Boolean(tx.yearly))
  const [parts, setParts] = useState(() => tx.splits?.map((s) => ({ category: resolve(s.categoryId), amount: typed(Math.abs(s.amount)) }))
    ?? [{ category: tx.categoryId ? resolve(tx.categoryId) : '', amount: '' }, { category: '', amount: '' }])
  const [error, setError] = useState('')

  const others = useMemo(() => transactions.filter((t) =>
    t.id !== tx.id && t.categorySource !== 'user' && (t.amount < 0) === (tx.amount < 0) && samePattern(t.merchant, tx.merchant)).length, [transactions, tx])

  const amounts = parts.map((p) => parseTypedAmount(p.amount))
  const left = size - amounts.reduce<number>((n, a) => n + (a ?? 0), 0)
  const splitReady = left === 0 && parts.length > 1 && parts.every((p, i) => p.category && (amounts[i] ?? 0) > 0)
  const categoryChanged = category !== (tx.categoryId ? resolve(tx.categoryId) : '') || Boolean(tx.splits?.length)
  const ready = splitting ? splitReady : Boolean(category) || yearly !== Boolean(tx.yearly)

  const save = async () => {
    try {
      if (yearly !== Boolean(tx.yearly)) await setYearly(db, tx.id, yearly)
      if (splitting) {
        await setSplits(db, tx.id, parts.map((p, i) => ({ categoryId: p.category, amount: Math.sign(tx.amount) * amounts[i]! })))
        announce('Split saved.')
      } else if (category && everywhere && (categoryChanged || tx.categorySource !== 'userRule')) {
        await setMerchantCategory(db, tx.id, category)
        announce(`Saved for all payments ${tx.amount < 0 ? 'to' : 'from'} ${tx.merchant}.`)
      } else if (category && !everywhere && (categoryChanged || tx.categorySource !== 'user')) {
        await setCategory(db, tx.id, category)
        announce('Category saved.')
      } else announce('Saved.')
      onClose()
    } catch {
      setError('This could not be saved. Try again.')
    }
  }

  const options = active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)
  const set = (i: number, next: Partial<(typeof parts)[number]>) => setParts(parts.map((p, j) => (i === j ? { ...p, ...next } : p)))

  return (
    <Modal title={tx.merchant} onClose={onClose}>
      <p className="big-amount">{formatEur(tx.amount, { sign: true })}</p>
      <dl className="facts">
        <div><dt>Booked</dt><dd>{fullDate(tx.bookingDate)}</dd></div>
        {tx.purchaseDate && <div><dt>Purchased</dt><dd>{fullDate(tx.purchaseDate)}</dd></div>}
        <div><dt>Account</dt><dd>{accounts.find((a) => a.id === tx.accountId)?.name}</dd></div>
        <div><dt>Bank’s text</dt><dd className="wrap">{tx.description}</dd></div>
      </dl>

      {splitting ? (
        <fieldset>
          <legend>Split into parts</legend>
          {parts.map((p, i) => (
            <div className="split" key={i}>
              <select aria-label={`Category of part ${i + 1}`} value={p.category} onChange={(e) => set(i, { category: e.target.value })}>
                <option value="">Choose category</option>{options}
              </select>
              <input aria-label={`Amount of part ${i + 1} in euros`} inputMode="decimal" placeholder="0.00" value={p.amount}
                onChange={(e) => set(i, { amount: e.target.value })} />
              {parts.length > 2 && <button type="button" className="quiet" aria-label={`Remove part ${i + 1}`} onClick={() => setParts(parts.filter((_, j) => j !== i))}>Remove</button>}
            </div>
          ))}
          <p role="status" className={left === 0 ? 'muted' : 'error'}>
            {left === 0 ? 'The parts add up.' : left > 0 ? `${formatEur(left)} left to assign.` : `${formatEur(-left)} too much.`}
          </p>
          <div className="actions">
            <button type="button" onClick={() => setParts([...parts, { category: '', amount: left > 0 ? typed(left) : '' }])}>Add a part</button>
            <button type="button" onClick={() => setSplitting(false)}>Use one category</button>
          </div>
        </fieldset>
      ) : (
        <>
          <label><span>Category</span>
            <select value={category} onChange={(e) => setCategoryId(e.target.value)}><option value="" disabled>Choose category</option>{options}</select>
          </label>
          <fieldset>
            <legend>Use it for</legend>
            <label className="choice"><input type="radio" name="scope" checked={everywhere} onChange={() => setEverywhere(true)} />
              <span>All payments {tx.amount < 0 ? 'to' : 'from'} {tx.merchant}, also future ones{others > 0 && ` (${plural(others, 'other')} now)`}</span></label>
            <label className="choice"><input type="radio" name="scope" checked={!everywhere} onChange={() => setEverywhere(false)} />
              <span>This transaction only</span></label>
          </fieldset>
          <button type="button" onClick={() => setSplitting(true)}>Split across categories</button>
        </>
      )}
      {tx.amount < 0 && (
        <label className="choice"><input type="checkbox" checked={yearly} onChange={(e) => setYearlyMark(e.target.checked)} />
          <span>This is a yearly bill. It can be spread over 12 months on the Month screen.</span></label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions end">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={!ready} onClick={() => void save()}>Save</button>
      </div>
    </Modal>
  )
}
