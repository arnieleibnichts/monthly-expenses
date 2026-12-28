import { useMemo } from 'react'
import { db } from '../data/db'
import { DEFAULT_CATEGORIES } from '../domain/categories/defaults'
import { addMonths, isMonth, monthName, monthOf } from '../domain/dates'
import { writeFilters, type Filters } from '../domain/filter'
import { formatEur, formatWhole } from '../domain/money'
import { monthCalculator, pieSlices, type MonthResult } from '../domain/month/month'
import { CategoryBars, CategoryPie, sliceColours, Trend } from './charts'
import { useData } from './data'
import { Header } from './parts'

function comparison(r: MonthResult): string {
  if (!r.complete) return 'This month is incomplete, so it is not compared.'
  if (r.typical === null) return `A comparison needs three earlier complete months. There ${r.typicalMonths === 1 ? 'is 1' : `are ${r.typicalMonths || 'none'}`} so far.`
  const typical = `a typical month (€${formatWhole(r.typical)})`
  if (r.typical <= 0) return `Compared with ${typical}`
  const change = Math.round(((r.out.cents - r.typical) / r.typical) * 100)
  return change === 0 ? `About the same as ${typical}` : `${Math.abs(change)}% ${change > 0 ? 'above' : 'below'} ${typical}`
}

export function MonthScreen({ month: wanted }: { month: string | undefined }) {
  const data = useData()
  const { transactions, categories, complete, spread, name, accounts } = data
  const calculate = useMemo(() => monthCalculator({ transactions, categories, complete }, spread), [transactions, categories, complete, spread])
  const [first, last] = useMemo(() => {
    const months = transactions.map((t) => monthOf(t.bookingDate)).sort()
    return [months[0], months.at(-1)]
  }, [transactions])
  const month = wanted && isMonth(wanted) ? wanted : last
  const result = useMemo(() => (month ? calculate(month) : undefined), [calculate, month])

  if (!month || !result || !first || !last) {
    return (
      <>
        <Header title="Month" />
        <div className="card empty"><h2>No months to show yet</h2><p>Import a CSV file from your bank to see what you spent.</p>
          <a className="button primary" href="#/import">Import a file</a></div>
      </>
    )
  }

  const link = (f: Partial<Filters>) => writeFilters({ month, figure: 'out', spread, ...f })
  const order = [...new Set([...DEFAULT_CATEGORIES.map((c) => c.id), ...categories.map((c) => c.id)])]
  const { slices } = pieSlices(result.categories)
  const colours = sliceColours(slices.filter((s) => s.key !== 'else').map((s) => s.key), order)
  const chart = { result, colours, name, link }
  const empty = result.out.ids.length === 0 && result.in.ids.length === 0
  const hasYearly = transactions.some((t) => t.yearly)
  const previous = addMonths(month, -1)
  const next = addMonths(month, 1)

  return (
    <>
      <Header title={monthName(month)} actions={<>
        {previous >= first && <a className="button" href={`#/month/${previous}`}>Previous month</a>}
        {next <= last && <a className="button" href={`#/month/${next}`}>Next month</a>}
      </>}>{accounts.length === 1 ? accounts[0]!.name : `${accounts.length} accounts`}, by booking date</Header>

      {!result.complete && !empty && (
        <div className="notice"><span><strong>Incomplete month.</strong> Your files do not cover all of its days, so it is left out of the typical month.</span>
          <a href="#/import">Import a file</a></div>
      )}

      {empty ? (
        <div className="card empty"><h2>No transactions in {monthName(month)}</h2>
          <p>{result.complete ? 'Your files cover this month, and nothing was booked.' : 'Import a file that covers this month.'}</p>
          <a className="button" href={`#/month/${last}`}>Go to {monthName(last)}</a></div>
      ) : (
        <>
          <div className="card summary">
            <a className="figure main" href={link({})}><span className="muted">{spread ? 'Spent, yearly bills spread' : 'Spent'}</span>
              <strong>{formatEur(result.out.cents)}</strong></a>
            <a className="figure" href={link({ figure: 'nocard' })}><span className="muted">Without the card bill</span><strong>{formatEur(result.withoutCard.cents)}</strong></a>
            <a className="figure" href={link({ figure: 'in' })}><span className="muted">Money in</span><strong>{formatEur(result.in.cents)}</strong></a>
            <p className="compare">{comparison(result)}</p>
          </div>
          <div className="two month">
            <section className="card" aria-labelledby="where"><h2 id="where">Where it went</h2><CategoryBars {...chart} /></section>
            <section className="card" aria-labelledby="share"><h2 id="share">Share of spending</h2><CategoryPie {...chart} /></section>
            <section className="card" aria-labelledby="trend"><h2 id="trend">Spending by month, €</h2>
              <Trend result={result} link={(m) => link({ month: m })} /></section>
            <section className="card" aria-labelledby="payees"><h2 id="payees">Largest merchants</h2>
              <ul className="rows links">
                {result.merchants.slice(0, 5).map((m) => (
                  <li key={m.key}><a href={link({ merchant: m.key })}><span className="wrap">{m.key}</span><span className="amount">{formatEur(m.cents)}</span></a></li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
      <div className="card">
        <label className="choice"><input type="checkbox" checked={spread}
          onChange={(e) => void db.settings.put({ key: 'spreadYearly', value: e.target.checked })} />
          <span>Spread yearly bills over 12 months</span></label>
        <p className="muted small">{hasYearly ? 'One twelfth counts in the month of the booking and in each of the next 11.'
          : 'No bill is marked as yearly yet. Open a transaction to mark it.'}</p>
      </div>
    </>
  )
}
