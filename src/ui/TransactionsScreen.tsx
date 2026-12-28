import { useEffect, useMemo, useRef, useState } from 'react'
import { dayAndMonth, fullDate, isMonth, monthName, monthOf } from '../domain/dates'
import { filterTransactions, needsCategory, readFilters, writeFilters, type Filters } from '../domain/filter'
import { formatEur } from '../domain/money'
import { UNCATEGORISED } from '../domain/month/month'
import type { Transaction } from '../domain/types'
import { useData, useSavings } from './data'
import { Header, plural } from './parts'
import { go, replace, type Route } from './router'
import { TransactionDialog } from './TransactionDialog'

const useNarrow = () => {
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 760px)').matches)
  useEffect(() => {
    const query = matchMedia('(max-width: 760px)')
    const listen = () => setNarrow(query.matches)
    query.addEventListener('change', listen)
    return () => query.removeEventListener('change', listen)
  }, [])
  return narrow
}

/** Only the rows near the visible part of the page are drawn. */
function useWindow(count: number, height: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 30 })
  useEffect(() => {
    const measure = () => {
      const top = -(ref.current?.getBoundingClientRect().top ?? 0)
      const start = Math.max(0, Math.floor(top / height) - 10)
      const end = Math.min(count, Math.ceil((top + innerHeight) / height) + 10)
      setRange((r) => (r.start === start && r.end === end ? r : { start, end }))
    }
    measure()
    addEventListener('scroll', measure, { passive: true })
    addEventListener('resize', measure)
    return () => {
      removeEventListener('scroll', measure)
      removeEventListener('resize', measure)
    }
  }, [count, height])
  return { ref, ...range }
}

export function TransactionsScreen({ route }: { route: Route }) {
  const data = useData()
  const { transactions, active, name, resolve } = data
  const filters = useMemo(() => readFilters(new URLSearchParams(route.href.split('?')[1] ?? '')), [route.href])
  const savings = useSavings()
  const suggestion = filters.suggestion ? [...savings.suggestions, ...savings.notes].find((s) => s.fingerprint === filters.suggestion) : undefined
  const { transactions: list, figureCents } = useMemo(() => filterTransactions(data, filters, resolve, suggestion?.ids), [data, filters, resolve, suggestion])
  const [editing, setEditing] = useState<string>()
  const narrow = useNarrow()
  const height = narrow ? 76 : 56
  const { ref, start, end } = useWindow(list.length, height)

  const open = useMemo(() => transactions.filter(needsCategory).length, [transactions])
  const months = useMemo(() => [...new Set(transactions.map((t) => monthOf(t.bookingDate)))].sort().reverse(), [transactions])
  const year = String(new Date().getFullYear())
  const day = (iso: string) => (iso.startsWith(year) ? dayAndMonth(iso) : fullDate(iso))
  const change = (next: Partial<Filters>) => go(writeFilters({ ...filters, figure: '', merchant: '', spread: false, suggestion: '', ...next }))
  const edited = transactions.find((t) => t.id === editing)

  if (transactions.length === 0) {
    return (
      <>
        <Header title="Transactions" />
        <div className="card empty"><h2>No transactions yet</h2><p>Import a CSV file from your bank to see them here.</p>
          <a className="button primary" href="#/import">Import a file</a></div>
      </>
    )
  }

  const figureName = filters.merchant || (filters.category
    ? filters.category.split(',').length > 1 ? 'Everything else' : name(filters.category)
    : filters.figure === 'in' ? 'Money in' : filters.figure === 'nocard' ? 'Spent without the card bill' : 'Spent')
  const label = (t: Transaction) => t.splits?.length ? `Split in ${t.splits.length}` : needsCategory(t) ? 'Choose category' : name(t.categoryId!)

  return (
    <>
      <Header title="Transactions">
        {open === 0 ? 'Every transaction has a category.' : `${open.toLocaleString('en-GB')} of ${transactions.length.toLocaleString('en-GB')} ${open === 1 ? 'needs' : 'need'} a category.`}
      </Header>
      <div className="filters">
        <input type="search" aria-label="Search merchant, text or amount" placeholder="Search merchant or amount" value={filters.q}
          onChange={(e) => replace(writeFilters({ ...filters, q: e.target.value }))} />
        <select aria-label="Month" value={filters.month} onChange={(e) => change({ month: e.target.value, category: filters.figure ? '' : filters.category })}>
          <option value="">All months</option>
          {isMonth(filters.month) && !months.includes(filters.month) && <option value={filters.month}>{monthName(filters.month)}</option>}
          {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
        </select>
        <select aria-label="Category" value={filters.category} onChange={(e) => change({ category: e.target.value })}>
          <option value="">All categories</option>
          <option value={UNCATEGORISED}>Uncategorised</option>
          {filters.category.includes(',') && <option value={filters.category}>Everything else</option>}
          {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {filters.suggestion && (
        <div className="notice" data-testid="suggestion">
          <span>{suggestion ? <>{suggestion.title}: {plural(suggestion.ids.length, 'transaction')}</> : 'This suggestion no longer exists.'}</span>
          <a href="#/savings">Back to Savings</a>
        </div>
      )}
      {figureCents !== null && (
        <div className="notice" data-testid="figure">
          <span>{figureName}, {monthName(filters.month)}{filters.spread && ', yearly bills spread'}: <strong>{formatEur(figureCents)}</strong> from {plural(list.length, 'transaction')}</span>
          <a href="#/transactions">Show all</a>
        </div>
      )}

      <div className="card table" role="table" aria-label="Transactions" aria-rowcount={list.length + 1}>
        <div role="rowgroup">
          <div className="tr th" role="row" aria-rowindex={1}>
            <span role="columnheader">Booked</span><span role="columnheader">Purchased</span><span role="columnheader">Merchant</span>
            <span role="columnheader">Category</span><span role="columnheader" className="amount">Amount</span>
          </div>
        </div>
        <div ref={ref} role="rowgroup" style={{ height: list.length * height, position: 'relative' }}>
          {list.slice(start, end).map((t, i) => (
            <div key={t.id} className="tr" role="row" aria-rowindex={start + i + 2} style={{ height, transform: `translateY(${(start + i) * height}px)` }}
              onClick={() => setEditing(t.id)}>
              <span role="cell" className="booked">{day(t.bookingDate)}</span>
              <span role="cell" className="bought">{t.purchaseDate ? day(t.purchaseDate) : <span className="sr-only">Same day or not known</span>}</span>
              <span role="cell" className="who" title={t.merchant}>{t.merchant}</span>
              <span role="cell" className="what">
                <button type="button" className={needsCategory(t) ? 'chip open' : 'chip'} aria-label={`${label(t)}, change the category of ${t.merchant}`}>
                  {needsCategory(t) && <span aria-hidden="true">! </span>}{label(t)}
                </button>
              </span>
              <span role="cell" className="amount">{formatEur(t.amount, { sign: true })}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="muted small" role="status">
        {list.length === 0 ? 'No transactions match. Change the search or the filters.' : `Showing ${list.length.toLocaleString('en-GB')} of ${transactions.length.toLocaleString('en-GB')}`}
      </p>
      {edited && <TransactionDialog key={edited.id} tx={edited} onClose={() => setEditing(undefined)} />}
    </>
  )
}
