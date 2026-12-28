// Stops real bank data from reaching this public repository.
// Usage: node scripts/check-private-data.mjs [--staged] [folder]
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The only IBANs that may appear. All are invented or published examples. */
const INVENTED = new Set([
  'DE89370400440532013000', 'DE75512108001245126199', 'GB29NWBK60161331926819', 'NL91ABNA0417164300',
])
const LENGTHS = { AT: 20, BE: 16, CH: 21, CZ: 24, DE: 22, DK: 18, ES: 24, FR: 27, GB: 22, IE: 22, IT: 27, LU: 20, NL: 18, PL: 28, PT: 25, SE: 24 }

function isIban(s) {
  let rest = 0
  for (const c of s.slice(4) + s.slice(0, 4)) {
    const v = parseInt(c, 36)
    rest = (rest * (v > 9 ? 100 : 10) + v) % 97
  }
  return rest === 1
}

export function findUnknownIbans(text) {
  const found = new Set()
  for (const m of text.matchAll(/(?<![A-Za-z0-9])([A-Z]{2})\d{2}/g)) {
    const length = LENGTHS[m[1]]
    if (!length) continue
    const s = text.slice(m.index, m.index + length * 2).replace(/[ \t\u00a0]/g, '').slice(0, length)
    if (s.length === length && /^[A-Z0-9]+$/.test(s) && isIban(s) && !INVENTED.has(s)) found.add(s)
  }
  return [...found]
}

export function problemsWithPath(path) {
  if (/(^|\/)private\//.test(path)) return ['the private folder must not be committed']
  if (/(^|\/)expenses-backup-/i.test(path)) return ['backup files must not be committed']
  if (/\.csv$/i.test(path) && !/^tests\/fixtures\/[^/]+\.csv$/.test(path)) return ['CSV files belong in tests/fixtures, with invented data only']
  return []
}

function main() {
  const args = process.argv.slice(2)
  const staged = args.includes('--staged')
  const cwd = args.find((a) => !a.startsWith('--')) ?? process.cwd()
  const git = (...a) => execFileSync('git', a, { cwd, maxBuffer: 1 << 28 })
  const list = staged
    ? git('diff', '--cached', '--name-only', '--diff-filter=d', '-z')
    : git('ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate', '-z')
  const failures = []
  for (const path of list.toString().split('\0').filter(Boolean)) {
    let bytes
    try {
      bytes = staged ? git('show', `:${path}`) : readFileSync(join(cwd, path))
    } catch {
      continue // Deleted in the working folder.
    }
    const problems = problemsWithPath(path)
    // The lock file holds only package names and checksums. Files with a zero byte are not text.
    if (path !== 'package-lock.json' && !bytes.includes(0)) {
      const ibans = findUnknownIbans(bytes.toString('utf8'))
      if (ibans.length) problems.push(`it has ${ibans.length} IBAN(s) that are not on the list of invented ones`)
    }
    for (const p of problems) failures.push(`${path}: ${p}`)
  }
  if (failures.length) {
    console.error(`Private data check failed:\n  ${failures.join('\n  ')}`)
    process.exit(1)
  }
  console.log('Private data check passed.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
