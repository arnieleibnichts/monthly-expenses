import { expect, test } from '@playwright/test'
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { importFile, total } from './helpers'

const base = process.env.BASE_PATH ?? ''

test('has a manifest at the base path, a policy and a noindex tag', async ({ page, request }) => {
  await page.goto('./')
  const href = await page.locator('link[rel=manifest]').getAttribute('href')
  const manifest = await (await request.get(new URL(href!, page.url()).href)).json()
  expect(manifest).toMatchObject({ id: `${base}/`, start_url: `${base}/`, scope: `${base}/`, display: 'standalone' })
  for (const icon of [...manifest.icons.map((i: { src: string }) => i.src), 'apple-touch-icon.png']) {
    expect((await request.get(new URL(icon, page.url()).href)).headers()['content-type']).toBe('image/png')
  }
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/)
  await expect(page.locator('meta[http-equiv=Content-Security-Policy]')).toHaveAttribute('content', /default-src 'none'/)
})

test('refuses to run inside a frame', async ({ page, baseURL }) => {
  await page.route('**/framing-test', (r) => r.fulfill({ contentType: 'text/html', body: `<iframe src="${baseURL}"></iframe>` }))
  await page.goto(new URL('/framing-test', baseURL).href)
  await expect(page.frameLocator('iframe').getByText('does not run inside another page')).toBeVisible()
})

test('opens, imports and calculates with the network off', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright cannot start a page from a service worker offline outside Chromium.')
  await page.goto('./')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  await page.reload()
  expect(await page.evaluate(async () => { await document.fonts.load('16px Inter'); return document.fonts.check('16px Inter') })).toBe(true)
  await importFile(page, 'german-signed.csv')
  await page.goto('./#/month/2026-03')
  await expect(page.locator('.figure.main strong')).toHaveText('€1,389.46')
  await page.goto('./#/settings')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save a backup' }).click()
  const file = await (await download).path()
  await page.getByLabel('Backup file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: readFileSync(file) })
  await page.getByRole('button', { name: 'Replace my data' }).click()
  await expect(page.getByText('9 transactions restored.')).toBeVisible()
})

test('an update waits for the button and keeps the data', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright reports waiting service workers reliably only in Chromium.')
  // A server of its own, so that the app can be changed while it is open.
  const folder = mkdtempSync(join(tmpdir(), 'app-'))
  cpSync('dist', folder, { recursive: true })
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname.slice(base.length)
    try {
      const file = path === '/' ? '/index.html' : path
      const body = readFileSync(join(folder, file))
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body)
    } catch { res.writeHead(404).end() }
  })
  await new Promise<void>((done) => server.listen(0, done))
  try {
    await page.goto(`http://localhost:${(server.address() as AddressInfo).port}${base}/#/settings`)
    await expect(page.getByText(/^Saved on/)).toBeVisible()
    // Relative addresses go to the usual server, so this import uses the address of this one.
    const address = page.url().split('#')[0]!
    await page.goto(`${address}#/import`)
    await page.locator('input[type=file]').setInputFiles('tests/fixtures/german-signed.csv')
    await page.getByRole('button', { name: 'Add 9 transactions' }).click()
    await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible()
    await page.goto(`${address}#/month/2026-03`)
    await expect(page.locator('.bars')).toBeVisible()
    const spent = await total(page)
    await page.goto(`${address}#/settings`)
    const record = await page.getByText(/^Saved on/).textContent()
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await page.reload()
    await page.evaluate(() => { (window as { before?: boolean }).before = true })
    appendFileSync(join(folder, 'sw.js'), '\n// A new version.')
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
    await expect(page.getByText('New version available.')).toBeVisible()
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => (window as { before?: boolean }).before)).toBe(true)
    await page.getByRole('button', { name: 'Update' }).click()
    await page.waitForFunction(() => !(window as { before?: boolean }).before)
    await expect(page.getByText(record!)).toBeVisible()
    await expect(page.getByText('New version available.')).toHaveCount(0)
    await page.goto(`${address}#/month/2026-03`)
    await expect(page.locator('.figure.main strong')).toHaveText(spent!)
  } finally {
    server.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
