import { useEffect, useMemo, useState } from 'react'
import { db } from '../data/db'
import { buildPreview, saveImport, type OpenedFile, type Preview } from '../data/importer'
import { columnValues } from '../domain/csv/detect'
import { detectStyle, missingColumns } from '../domain/csv/parse'
import { dayAndMonth, fullDate, isIsoDate, monthEnd, monthName, monthOf, parseDate } from '../domain/dates'
import { formatEur } from '../domain/money'
import type { Columns, DateOrder, Field, Import } from '../domain/types'
import { useData } from './data'
import { Header, plural } from './parts'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const MORE: [Field, string][] = [
  ['payer', 'Payer, for money in'], ['paymentType', 'Payment type'], ['purchaseDate', 'Purchase date'],
  ['currency', 'Currency'], ['ownIban', 'Your account’s IBAN'], ['otherIban', 'The other side’s IBAN'],
]

type Props = {
  file: OpenedFile
  onChooseOther: () => void
  onSaved: (record: Import, withoutCategory: number) => void
}

export function ImportReview({ file, onChooseOther, onSaved }: Props) {
  const { accounts, setSaving } = useData()
  const { table } = file
  const [columns, setColumns] = useState<Columns>(file.columns)
  const [separate, setSeparate] = useState(file.columns.debit !== undefined)
  const [chosenOrder, setChosenOrder] = useState<DateOrder>()
  const [newId] = useState(() => crypto.randomUUID())
  const [accountId, setAccountId] = useState(file.accountId ?? (accounts.length === 0 || file.hasOwnIban ? newId : ''))
  const [name, setName] = useState(accounts.length ? `Account ${accounts.length + 1}` : 'Main account')
  const [preview, setPreview] = useState<Preview>()
  const [period, setPeriod] = useState<{ from: string; to: string }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const style = useMemo(() => detectStyle(table, columns), [table, columns])
  const dateOrder = chosenOrder ?? (columns.bookingDate === file.columns.bookingDate ? file.dateOrder : null) ?? style.dateOrder
  const missing = missingColumns(columns)
  const askOrder = !missing && style.dateOrder === null && !file.known && columnValues(table, columns.bookingDate).length > 0

  useEffect(() => {
    setPreview(undefined)
    if (missing || !dateOrder || !accountId) return
    let current = true
    buildPreview(db, table, { columns, dateOrder, decimal: style.decimal }, accountId).then(
      (p) => { if (current) { setPreview(p); setError('') } },
      () => { if (current) setError('The file could not be read with these columns.') },
    )
    return () => { current = false }
  }, [table, columns, dateOrder, style.decimal, accountId, missing])

  const from = period?.from ?? preview?.from ?? ''
  const to = period?.to ?? preview?.to ?? ''
  const now = today()
  const periodError = !preview?.from ? ''
    : !isIsoDate(from) || !isIsoDate(to) ? 'Enter both dates.'
      : from > preview.from || to < preview.to ? `The file has bookings from ${fullDate(preview.from)} to ${fullDate(preview.to)}, so the period must include them.`
        : to > now && to > preview.to ? 'The period cannot end in the future.' : ''
  const wholeFrom = preview?.from ? `${monthOf(preview.from)}-01` : ''
  const wholeTo = preview?.to ? monthEnd(monthOf(preview.to)) : ''
  const offerWhole = Boolean(preview?.from) && wholeTo <= now && (from !== wholeFrom || to !== wholeTo)

  const hasRows = preview && preview.total > preview.unreadable.length + preview.zero
  const ready = Boolean(hasRows && !periodError && !busy && !file.severalAccounts && (accountId !== newId || name.trim()))

  const save = async () => {
    if (!preview || !dateOrder) return
    setBusy(true)
    setSaving(true)
    setError('')
    try {
      const record = await saveImport(db, {
        opened: file, layout: { columns, dateOrder, decimal: style.decimal }, preview,
        account: { id: accountId, name: name.trim() || 'Account', isNew: accountId === newId }, coversFrom: from, coversTo: to,
      })
      onSaved(record, preview.add.filter((t) => !t.categoryId).length)
    } catch (e) {
      setError(e instanceof Error && e.message.startsWith('The stored') ? e.message : 'Nothing was saved. The browser may be out of space.')
      setBusy(false)
    } finally {
      setSaving(false)
    }
  }

  const pick = (field: Field, label: string, optional = true) => (
    <label key={field}>
      <span>{label}</span>
      <select value={columns[field] ?? ''} onChange={(e) => {
        const next = { ...columns }
        if (e.target.value === '') delete next[field]
        else next[field] = Number(e.target.value)
        setColumns(next)
      }}>
        <option value="">{optional ? 'Not in this file' : 'Choose a column'}</option>
        {table.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
      </select>
    </label>
  )
  const switchAmounts = (two: boolean) => {
    setSeparate(two)
    const { amount: _a, debit: _d, credit: _c, ...rest } = columns
    setColumns(two || file.columns.amount === undefined ? rest : { ...rest, amount: file.columns.amount })
  }
  const sample = columnValues(table, columns.bookingDate)[0] ?? ''
  const count = preview?.add.length ?? 0

  return (
    <>
      <Header title="Check your file" actions={<>
        <button type="button" onClick={onChooseOther} disabled={busy}>Choose another file</button>
        <button type="button" className="primary" onClick={() => void save()} disabled={!ready}>
          {busy ? 'Saving…' : preview && hasRows && count === 0 ? 'Save the period only' : `Add ${plural(count, 'transaction')}`}
        </button>
      </>}>Nothing is saved until you add the transactions.</Header>

      {error && <p className="notice error" role="alert">{error}</p>}
      {file.severalAccounts && (
        <p className="notice error" role="alert">This file has rows of more than one account. Export each account to its own file, so that transfers between them are recognised.</p>
      )}

      <div className="card between">
        <div>
          <h2 className="wrap flat">{file.fileName}</h2>
          <p className="muted">Read on this device only.</p>
        </div>
        <p aria-live="polite" className="counts">
          {preview
            ? <><b>{preview.total}</b> rows found, <b>{count}</b> to add, <b>{preview.skipped}</b> already imported, <b>{preview.zero}</b> {preview.zero === 1 ? 'bank notice' : 'bank notices'} left out, <b>{preview.unreadable.length}</b> unreadable</>
            : missing ?? (askOrder && !dateOrder ? 'Say how the dates are written.' : !accountId ? 'Choose the account.' : 'Reading…')}
        </p>
      </div>
      {preview && preview.similar >= 3 && preview.similar >= count * 0.25 && (
        <p className="notice" role="status">
          {preview.similar} of the new rows have the same date and amount as transactions you already have. Your bank may have changed its
          texts, or this file may belong to another account. Check the rows before you add them.
        </p>
      )}

      <div className="two">
        <div className="stack">
          {askOrder && (
            <fieldset className="card">
              <legend>How are the dates written?</legend>
              <p className="muted">Every date in this file could be read in two ways. The first one is {sample}.</p>
              {(['DMY', 'MDY'] as const).map((order) => {
                const read = parseDate(sample, order)
                return (
                  <label className="choice" key={order}>
                    <input type="radio" name="order" checked={dateOrder === order} onChange={() => setChosenOrder(order)} />
                    <span>{order === 'DMY' ? 'Day first' : 'Month first'}{read && `: ${fullDate(read)}`}</span>
                  </label>
                )
              })}
            </fieldset>
          )}

          <div className="card">
            <h2>Account and period</h2>
            <div className="fields">
              <label>
                <span>Account</span>
                <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {!accountId && <option value="">Choose an account</option>}
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  <option value={newId}>New account</option>
                </select>
              </label>
              {accountId === newId && (
                <label><span>Name of the account</span><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
              )}
            </div>
            {preview?.from && (
              <>
                <div className="fields">
                  <label><span>File covers from</span><input type="date" value={from} max={preview.from} onChange={(e) => setPeriod({ from: e.target.value, to })} /></label>
                  <label><span>File covers until</span><input type="date" value={to} min={preview.to} onChange={(e) => setPeriod({ from, to: e.target.value })} /></label>
                </div>
                {periodError ? <p className="error" role="alert">{periodError}</p>
                  : <p className="muted small">These are the first and last booking. A month is complete only when files cover all its days.</p>}
                {offerWhole && (
                  <button type="button" onClick={() => setPeriod({ from: wholeFrom, to: wholeTo })}>
                    It covers all of {monthOf(preview.from) === monthOf(preview.to) ? monthName(preview.from) : `${monthName(preview.from)} to ${monthName(preview.to)}`}
                  </button>
                )}
              </>
            )}
          </div>

          <details className="card" open={!file.known}>
            <summary><h2>Match the columns</h2></summary>
            <p className="muted">{file.known ? 'Matched as last time.' : 'Check the suggestions. Your choices are remembered for this account.'}</p>
            <div className="fields">
              {pick('bookingDate', 'Booking date', false)}
              {pick('payee', 'Merchant')}
              {!separate && pick('amount', 'Amount', false)}
              {separate && pick('debit', 'Debit, money out', false)}
              {separate && pick('credit', 'Credit, money in', false)}
              {pick('description', 'Description')}
              {pick('reference', 'Reference')}
              {pick('bankCategory', 'Bank’s category')}
            </div>
            <label className="choice"><input type="checkbox" checked={separate} onChange={(e) => switchAmounts(e.target.checked)} />
              <span>Money out and money in are in two columns</span></label>
            <details>
              <summary>More columns</summary>
              <div className="fields">{MORE.map(([field, label]) => pick(field, label))}</div>
            </details>
          </details>
        </div>

        <div className="stack">
          <div className="card">
            <h2>Preview</h2>
            {count > 0 ? (
              <ul className="rows">
                {preview!.add.slice(0, 5).map((t, i) => (
                  <li key={i}>
                    <div><div className="wrap">{t.merchant}</div><div className="muted small">Booked {dayAndMonth(t.bookingDate)}</div></div>
                    <div className="amount">{formatEur(t.amount, { sign: true })}</div>
                  </li>
                ))}
                {count > 5 && <li className="muted">and {count - 5} more</li>}
              </ul>
            ) : <p className="muted">{preview ? 'There is nothing new to add.' : 'The first rows appear here.'}</p>}
          </div>
          {preview && preview.unreadable.length > 0 && (
            <div className="card">
              <h2>Unreadable rows</h2>
              <p className="muted">These rows are not added.</p>
              <ul className="rows">
                {preview.unreadable.slice(0, 20).map((u) => (
                  <li key={u.row}><div><div>Row {u.row}: {u.reason}</div><div className="muted small wrap">{u.text}</div></div></li>
                ))}
                {preview.unreadable.length > 20 && <li className="muted">and {preview.unreadable.length - 20} more</li>}
              </ul>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
