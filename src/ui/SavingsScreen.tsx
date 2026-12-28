import { useMemo, useState } from 'react'
import { db } from '../data/db'
import { decide } from '../data/manage'
import { writeFilters } from '../domain/filter'
import { formatEur, formatWhole } from '../domain/money'
import type { Suggestion } from '../domain/savings'
import { plannedTotal } from '../domain/savings/total'
import { whatIfCategories, whatIfSaving } from '../domain/savings/whatIf'
import type { Decision } from '../domain/types'
import { useData, useSavings } from './data'
import { Header, plural } from './parts'

const CHOICES: [Decision['choice'], string][] = [['cut', 'Plan to cut'], ['keep', 'Keep'], ['notRelevant', 'Not relevant']]
const open = (s: Suggestion) => writeFilters({ suggestion: s.fingerprint })

export function SavingsScreen() {
  const data = useData()
  const { transactions, decisions } = data
  const { suggestions, notes, completeMonths } = useSavings()
  const choice = useMemo(() => new Map(decisions.map((d) => [d.fingerprint, d.choice])), [decisions])

  if (transactions.length === 0) {
    return (
      <>
        <Header title="Savings" />
        <div className="card empty"><h2>No suggestions yet</h2><p>Import a CSV file from your bank to see where you could save.</p>
          <a className="button primary" href="#/import">Import a file</a></div>
      </>
    )
  }

  const shown = suggestions.filter((s) => choice.get(s.fingerprint) !== 'notRelevant')
  const aside = suggestions.filter((s) => choice.get(s.fingerprint) === 'notRelevant')
  const planned = suggestions.filter((s) => choice.get(s.fingerprint) === 'cut')
  const row = (s: Suggestion) => (
    <li key={s.fingerprint} className="suggestion">
      <div className="top"><h3 className="wrap">{s.title}</h3><span className="amount">{formatEur(s.saving!)} <small>{s.once ? 'once' : 'a year'}</small></span></div>
      <p className="muted">{s.detail}</p>
      <div className="between">
        <div className="segments" role="group" aria-label={`Decision on ${s.title}`}>
          {CHOICES.map(([value, label]) => (
            <button type="button" key={value} aria-pressed={choice.get(s.fingerprint) === value} onClick={() => void decide(db, s.fingerprint, value)}>{label}</button>
          ))}
        </div>
        <a className="more" href={open(s)} aria-label={`See ${plural(s.ids.length, 'transaction')} of ${s.title}`}>See {plural(s.ids.length, 'transaction')}</a>
      </div>
    </li>
  )

  return (
    <>
      <Header title="Savings">Ranked by what each could save in a year.</Header>
      {completeMonths < 3 && (
        <div className="notice"><span><strong>{completeMonths === 0 ? 'No complete month so far.' : `${plural(completeMonths, 'complete month')} so far.`}</strong> Contracts
          and price rises need at least three complete months, so import older files from your bank as well.</span>
          <a href="#/import">Import a file</a></div>
      )}
      <div className="two">
        <div className="stack">
          <section className="card" aria-label="Suggestions">
            {shown.length > 0 ? <ul className="suggestions">{shown.map(row)}</ul> : (
              <div className="empty"><h2>{aside.length ? 'Nothing left to decide' : 'Nothing found to save'}</h2>
                <p className="muted">{aside.length ? 'You marked every suggestion as not relevant.' : completeMonths < 3 ? 'More months will show more.' : 'The savings rules found nothing in your transactions. You can change them in Settings.'}</p></div>
            )}
          </section>
          {notes.length > 0 && (
            <section className="card" aria-labelledby="notes">
              <h2 id="notes">Worth a look, no saving counted</h2>
              <ul className="rows links">
                {notes.map((s) => (
                  <li key={s.fingerprint}><a href={open(s)}><span><span className="wrap">{s.title}</span><span className="muted small block">{s.detail}</span></span>
                    <span className="amount">{formatEur(s.cost)}</span></a></li>
                ))}
              </ul>
            </section>
          )}
          {aside.length > 0 && (
            <details className="card"><summary><h2>Not relevant ({aside.length})</h2></summary><ul className="suggestions">{aside.map(row)}</ul></details>
          )}
        </div>
        <div className="stack">
          <section className="card planned" aria-labelledby="planned">
            <h2 id="planned" className="muted">Planned savings</h2>
            <strong data-testid="planned">{formatEur(plannedTotal(planned, transactions))}</strong>
            <p className="muted small">{planned.some((s) => s.once) ? 'in a year, with one-time savings' : 'a year'}, from {planned.length} of {plural(suggestions.length, 'suggestion')}. Each transaction counts once.</p>
          </section>
          <WhatIf />
        </div>
      </div>
    </>
  )
}

function WhatIf() {
  const data = useData()
  const { transactions, categories, complete, name } = data
  const options = useMemo(() => whatIfCategories({ transactions, categories, complete }), [transactions, categories, complete])
  const [wanted, setWanted] = useState('eating-out')
  const [percent, setPercent] = useState(25)
  const chosen = options.find((o) => o.categoryId === wanted) ?? options[0]
  if (!chosen) return null
  return (
    <section className="card what-if" aria-labelledby="what-if">
      <h2 id="what-if">What if I spent less?</h2>
      <label><span>Category</span>
        <select value={chosen.categoryId} onChange={(e) => setWanted(e.target.value)}>
          {[...options].sort((a, b) => name(a.categoryId).localeCompare(name(b.categoryId))).map((o) => <option key={o.categoryId} value={o.categoryId}>{name(o.categoryId)}</option>)}
        </select></label>
      <label><span className="between"><span>Reduce by</span><strong>{percent}%</strong></span>
        <input type="range" min={5} max={100} step={5} value={percent} aria-label="Reduce by" aria-valuetext={`${percent}%`} onChange={(e) => setPercent(Number(e.target.value))} /></label>
      <p role="status">Saves about <strong>€{formatWhole(whatIfSaving(chosen.monthly, percent))} a year</strong></p>
      <p className="muted small">Based on {formatEur(chosen.monthly)} {chosen.basis} × 12. Not part of the planned savings.</p>
    </section>
  )
}
