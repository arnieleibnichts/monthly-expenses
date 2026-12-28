import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'

const script = resolve('scripts/check-private-data.mjs')
const folders: string[] = []
afterAll(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })))

function check(files: Record<string, string>, staged = false): number | null {
  const folder = mkdtempSync(join(tmpdir(), 'check-'))
  folders.push(folder)
  execFileSync('git', ['init', '-q'], { cwd: folder })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), text)
  }
  if (staged) execFileSync('git', ['add', '-A'], { cwd: folder })
  return spawnSync('node', [script, ...(staged ? ['--staged'] : []), folder]).status
}
// Valid, but not on the list. Built here so that this file passes the check itself.
const other = ['DE02', '1203', '0000', '0000', '2020', '51']

describe.each([false, true])('private data check, staged: %s', (staged) => {
  test('accepts invented data', () => expect(check({ 'tests/fixtures/a.csv': 'DE89370400440532013000', 'src/a.ts': 'x' }, staged)).toBe(0))
  test('refuses a CSV elsewhere', () => expect(check({ 'export.CSV': 'a;b' }, staged)).toBe(1))
  test('refuses a backup file', () => expect(check({ 'docs/expenses-backup-2026.json': '{}' }, staged)).toBe(1))
  test('refuses the private folder', () => expect(check({ 'private/a.txt': 'x' }, staged)).toBe(1))
  test('refuses an unknown IBAN', () => expect(check({ 'README.md': `x ${other.join('')} y` }, staged)).toBe(1))
  test('refuses an unknown IBAN with spaces', () => expect(check({ 'tests/fixtures/a.csv': other.join(' ') }, staged)).toBe(1))
})
