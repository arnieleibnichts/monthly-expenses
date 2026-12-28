// Reports the size of the built app and fails when it passes the target of 1 MB.
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const LIMIT = 1_000_000
const files = readdirSync('dist', { recursive: true }).map((f) => join('dist', f)).filter((f) => statSync(f).isFile())
const total = files.reduce((n, f) => n + statSync(f).size, 0)
const text = `The built app is ${(total / 1000).toFixed(0)} kB in ${files.length} files. The target is under ${LIMIT / 1000} kB.`
console.log(text)
if (process.env.GITHUB_STEP_SUMMARY) (await import('node:fs')).appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
if (total >= LIMIT) process.exit(1)
