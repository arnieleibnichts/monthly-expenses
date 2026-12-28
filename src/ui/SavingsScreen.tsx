import { Header } from './parts'

export function SavingsScreen() {
  return (
    <>
      <Header title="Savings">Not available yet.</Header>
      <div className="card empty">
        <h2>Suggestions come in a later version</h2>
        <p>This screen will rank where you could save, using the transactions you import now. Files from at least three
          months will make the suggestions reliable.</p>
        <a className="button" href="#/month">See your months</a>
      </div>
    </>
  )
}
