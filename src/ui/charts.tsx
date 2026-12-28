import { monthName, shortMonth } from '../domain/dates'
import { formatEur, formatWhole } from '../domain/money'
import { EVERYTHING_ELSE, pieSlices, type MonthResult } from '../domain/month/month'

/** Checked for colour blindness in every combination. Names and amounts always stand beside them. */
const COLOURS = ['#2a78d6', '#d9480f', '#008a5e', '#d99a00', '#b8359a']
const REST = '#93a19d'

/**
 * Colours for the five largest categories. Each category has a preferred colour from its
 * fixed place in the list, so it usually looks the same from month to month.
 */
export function sliceColours(keys: string[], order: string[]): Map<string, string> {
  const free = [...COLOURS]
  const colours = new Map<string, string>()
  const wants = (key: string) => COLOURS[Math.max(0, order.indexOf(key)) % COLOURS.length]!
  const waiting: string[] = []
  for (const key of keys) {
    const at = free.indexOf(wants(key))
    if (at < 0) waiting.push(key)
    else colours.set(key, free.splice(at, 1)[0]!)
  }
  for (const key of waiting) colours.set(key, free.shift() ?? REST)
  return colours
}

type ChartProps = {
  result: MonthResult
  colours: Map<string, string>
  name: (id: string) => string
  link: (filter: { category?: string }) => string
}

export function CategoryBars({ result, colours, name, link }: ChartProps) {
  const largest = Math.max(1, ...result.categories.map((c) => c.cents))
  return (
    <>
      <ul className="bars">
        {result.categories.map((c) => (
          <li key={c.key}>
            <a href={link({ category: c.key })}>
              <span className="bar-name">{name(c.key)}</span>
              <svg className="bar" aria-hidden="true" width="100%" height="12">
                {c.cents > 0 && <rect width={`${Math.max(1.5, (c.cents / largest) * 100)}%`} height="12" rx="3" fill={colours.get(c.key) ?? REST} />}
              </svg>
              <span className="amount">{formatEur(c.cents)}</span>
            </a>
          </li>
        ))}
      </ul>
      <table className="sr-only">
        <caption>Spending by category, {monthName(result.month)}</caption>
        <thead><tr><th scope="col">Category</th><th scope="col">Spent</th></tr></thead>
        <tbody>{result.categories.map((c) => <tr key={c.key}><th scope="row">{name(c.key)}</th><td>{formatEur(c.cents)}</td></tr>)}</tbody>
      </table>
    </>
  )
}

const point = (turn: number, radius: number) => {
  const angle = turn * 2 * Math.PI - Math.PI / 2
  return `${(110 + radius * Math.cos(angle)).toFixed(2)} ${(105 + radius * Math.sin(angle)).toFixed(2)}`
}

export function CategoryPie({ result, colours, name, link }: ChartProps) {
  const { slices, refunds } = pieSlices(result.categories)
  const sum = slices.reduce((n, s) => n + s.cents, 0)
  if (sum === 0) return <p className="muted">There is no spending to show.</p>
  let turn = 0
  const drawn = slices.map((s) => {
    const share = s.cents / sum
    const from = turn
    turn += share
    return {
      ...s, share, from, to: turn,
      label: s.key === EVERYTHING_ELSE ? 'Everything else' : name(s.key),
      colour: colours.get(s.key) ?? REST,
      href: link({ category: s.categoryIds.join(',') }),
    }
  })
  return (
    <>
      <div className="pie">
        <svg viewBox="0 0 220 210" role="group" aria-label="Share of spending">
          {drawn.map((s) => (
            <a key={s.key} href={s.href} aria-label={`${s.label}, ${Math.round(s.share * 100)}%, ${formatEur(s.cents)}`}>
              {s.share > 0.9999
                ? <circle cx="110" cy="105" r="80" fill={s.colour} />
                : <path d={`M110 105L${point(s.from, 80)}A80 80 0 ${s.share > 0.5 ? 1 : 0} 1 ${point(s.to, 80)}Z`} fill={s.colour} stroke="#fff" strokeWidth="2" />}
            </a>
          ))}
          {drawn.filter((s) => s.share >= 0.03).map((s) => {
            const [x, y] = point((s.from + s.to) / 2, 95).split(' ')
            return <text key={s.key} x={x} y={Number(y) + 4.5} textAnchor="middle" aria-hidden="true">{Math.round(s.share * 100)}%</text>
          })}
        </svg>
        <ul className="legend">
          {drawn.map((s) => (
            <li key={s.key}><a href={s.href}>
              <svg width="12" height="12" aria-hidden="true"><rect width="12" height="12" rx="3" fill={s.colour} /></svg>
              <span>{s.label}</span><span className="amount">{formatEur(s.cents)}</span>
            </a></li>
          ))}
        </ul>
      </div>
      {refunds.length > 0 && <p className="muted small">{refunds.map(name).join(', ')} had more refunds than spending, so {refunds.length === 1 ? 'it has' : 'they have'} no slice.</p>}
      <table className="sr-only">
        <caption>Share of spending, {monthName(result.month)}</caption>
        <thead><tr><th scope="col">Category</th><th scope="col">Share</th><th scope="col">Spent</th></tr></thead>
        <tbody>{drawn.map((s) => <tr key={s.key}><th scope="row">{s.label}</th><td>{Math.round(s.share * 100)}%</td><td>{formatEur(s.cents)}</td></tr>)}</tbody>
      </table>
    </>
  )
}

const short = (cents: number) => (Math.abs(cents) >= 1_000_000 ? `${(cents / 100_000).toFixed(1)}k` : formatWhole(cents))

export function Trend({ result, link }: { result: MonthResult; link: (month: string) => string }) {
  const { trend } = result
  const width = 360
  const height = 170
  const base = 140
  const step = width / Math.max(6, trend.length)
  const bar = Math.min(28, step - 6)
  const largest = Math.max(1, ...trend.map((t) => t.cents))
  const incomplete = trend.some((t) => !t.complete)
  return (
    <>
      <svg className="trend" viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Spending by month">
        <line x1="0" x2={width} y1={base} y2={base} />
        {trend.map((t, i) => {
          const h = Math.max(t.cents > 0 ? 3 : 0, (Math.max(0, t.cents) / largest) * 112)
          const x = i * step + (step - bar) / 2
          const middle = x + bar / 2
          const shown = t.month === result.month
          return (
            <a key={t.month} href={link(t.month)} aria-label={`${monthName(t.month)}, ${formatEur(t.cents)}${t.complete ? '' : ', incomplete month'}`}
              className={[shown && 'shown', !t.complete && 'part'].filter(Boolean).join(' ') || undefined}>
              <rect className="hit" x={i * step} y="0" width={step} height={height} />
              <rect className="column" x={x} y={base - h} width={bar} height={h} rx="3" />
              <text x={middle} y={base - h - 6}>{short(t.cents)}</text>
              <text className="tick" x={middle} y={base + 18}>{shortMonth(t.month)}</text>
            </a>
          )
        })}
      </svg>
      {incomplete && <p className="muted small">Dashed columns are incomplete months.</p>}
      <table className="sr-only">
        <caption>Spending by month</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Spent</th><th scope="col">Complete</th></tr></thead>
        <tbody>{trend.map((t) => <tr key={t.month}><th scope="row">{monthName(t.month)}</th><td>{formatEur(t.cents)}</td><td>{t.complete ? 'Yes' : 'No'}</td></tr>)}</tbody>
      </table>
    </>
  )
}
