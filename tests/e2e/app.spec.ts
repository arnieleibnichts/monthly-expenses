import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { cents, importFile } from './helpers'

test('imports a file, and the same file twice adds nothing', async ({ page }) => {
  await page.goto('./')
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/german-signed.csv')
  await expect(page.locator('.counts')).toHaveText('10 rows found, 9 to add, 0 already imported, 1 bank notice left out, 0 unreadable')
  await page.getByRole('button', { name: 'It covers all of March 2026' }).click()
  await page.getByRole('button', { name: 'Add 9 transactions' }).click()
  await expect(page.getByRole('heading', { name: '9 transactions added' })).toBeVisible()
  await page.getByRole('link', { name: 'See March 2026' }).click()
  await expect(page.getByRole('heading', { name: 'March 2026', level: 1 })).toBeVisible()
  await expect(page.locator('.figure.main strong')).toHaveText('€1,389.46')

  await page.goto('./#/import')
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/german-signed.csv')
  await expect(page.locator('.counts')).toHaveText(/0 to add, 9 already imported/)
  await expect(page.locator('details').first()).not.toHaveAttribute('open')
})

test('undo removes an import after a question', async ({ page }) => {
  await importFile(page, 'german-signed.csv')
  await page.getByRole('button', { name: /^Undo import of/ }).click()
  await page.getByRole('button', { name: 'Undo import', exact: true }).click()
  await expect(page.getByText('9 transactions removed.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Past imports' })).toHaveCount(0)
})

test('asks for the date order when it is unclear', async ({ page }) => {
  await page.goto('./#/import')
  await page.locator('input[type=file]').setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n03/04/2026,Shop,-1.00') })
  await expect(page.getByRole('button', { name: 'Add 0 transactions' })).toBeDisabled()
  await page.getByLabel('Month first: 4 Mar 2026').check()
  await expect(page.getByRole('button', { name: 'Add 1 transaction' })).toBeEnabled()
})

test('every figure of the month opens transactions with the same sum', async ({ page }) => {
  await importFile(page, 'german-signed.csv', 'March 2026')
  await page.goto('./#/month/2026-03')
  await expect(page.locator('.bars')).toBeVisible()
  const links = await page.locator('main a[href*="figure="]').evaluateAll((all) =>
    all.map((a) => ({ href: a.getAttribute('href')!, text: a.querySelector('strong, .amount')?.textContent ?? a.getAttribute('aria-label')!.replace(/.*€/, '€') })))
  expect(links.length).toBeGreaterThan(20)
  for (const link of links) {
    await page.goto(`./${link.href}`)
    await expect(page.getByTestId('figure').locator('strong')).toHaveText(link.text.replace(', incomplete month', ''))
    if (link.href.includes('category=') || link.href.includes('merchant=')) {
      const rows = await page.locator('.tr:not(.th) .amount').allTextContents()
      expect(Math.abs(rows.reduce((n, r) => n + cents(r), 0))).toBe(cents(link.text))
    }
  }
})

test('corrects a merchant, splits a transaction and spreads a yearly bill', async ({ page }) => {
  await importFile(page, 'german-signed.csv', 'March 2026')
  await page.getByRole('link', { name: /^Choose categories for/ }).click()
  await expect(page.getByText('1 of 9 needs a category.')).toBeVisible()
  await page.getByRole('button', { name: 'Choose category, change the category of Erika Mustermann' }).click()
  await page.getByRole('dialog').getByRole('combobox').selectOption('Shopping')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Every transaction has a category.')).toBeVisible()

  await page.getByRole('button', { name: /change the category of Vodafone/ }).click()
  await page.getByRole('button', { name: 'Split across categories' }).click()
  await page.getByLabel('Amount of part 1 in euros').fill('30')
  await expect(page.getByText('€9.99 left to assign.')).toBeVisible()
  await page.getByLabel('Category of part 2').selectOption('Subscriptions')
  await page.getByLabel('Amount of part 2 in euros').fill('9,99')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Split in 2, change the category of Vodafone' })).toBeVisible()

  await page.getByRole('button', { name: /change the category of Allianz/ }).click()
  await page.getByLabel(/yearly bill/).check()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('./#/month/2026-03')
  await expect(page.locator('.bars').getByRole('link', { name: /Subscriptions/ })).toContainText('€9.99')
  await page.getByLabel('Spread yearly bills over 12 months').click()
  await expect(page.locator('.figure.main')).toHaveText('Spent, yearly bills spread€453.48')
  await page.reload()
  await expect(page.locator('.figure.main')).toHaveText('Spent, yearly bills spread€453.48')
})

test('keeps search and filters in the address and draws only visible rows', async ({ page }) => {
  const rows = Array.from({ length: 3000 }, (_, i) => `2026-0${(i % 9) + 1}-1${i % 10},Shop ${String.fromCharCode(65 + (i % 26))},-${i + 1}.00`)
  await page.goto('./#/import')
  await page.locator('input[type=file]').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.from(['Date,Payee,Amount', ...rows].join('\n')) })
  await page.getByRole('button', { name: 'Add 3,000 transactions' }).click()
  await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible()
  await page.goto('./#/transactions')
  await expect(page.getByText('Showing 3,000 of 3,000')).toBeAttached()
  expect(await page.locator('.tr').count()).toBeLessThan(60)
  await page.getByRole('searchbox').fill('2,999.00')
  await expect(page.locator('.tr:not(.th)')).toHaveCount(1)
  await expect(page).toHaveURL(/q=2%2C999\.00/)
  await page.reload()
  await expect(page.locator('.tr:not(.th)')).toHaveCount(1)
})

test('sends nothing to any other address, and nothing about the file', async ({ page, baseURL }) => {
  const requests: string[] = []
  page.on('request', (r) => requests.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`))
  await importFile(page, 'german-signed.csv')
  await page.goto('./#/month')
  await expect(page.locator('.bars')).toBeVisible()
  await page.goto('./#/settings')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save a backup' }).click()
  await download
  await page.goto('./#/savings')
  await expect(page.getByRole('heading', { name: 'Savings', level: 1 })).toBeVisible()
  for (const r of requests) {
    expect(r.startsWith(`GET ${baseURL}`), r).toBe(true)
    expect(r).toMatch(/\/(?:|index\.html|sw\.js|workbox-[\w-]+\.js|manifest\.webmanifest|assets\/[\w.-]+|[\w-]+\.(?:png|svg))(?:\?__WB_REVISION__=\w+)?(?:#\S*)? $/)
  }
})

test('has no accessibility problems and fits every screen', async ({ page }) => {
  const check = async (name: string) => {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(violations.map((v) => `${name}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} is too wide`).toBeLessThanOrEqual(0)
  }
  await page.goto('./#/import')
  await expect(page.getByRole('heading', { name: 'Import' })).toBeVisible()
  await check('import')
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/german-debit-credit.csv')
  await expect(page.getByText('Unreadable rows')).toBeVisible()
  await check('review')
  await page.getByRole('button', { name: 'Add 3 transactions' }).click()
  await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible()
  await check('done')
  for (const [hash, title] of [['transactions', 'Transactions'], ['month', 'April 2026'], ['savings', 'Savings'], ['settings', 'Settings']] as const) {
    await page.goto(`./#/${hash}`)
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await check(hash)
  }
  await page.goto('./#/transactions')
  await page.locator('.chip').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await check('dialog')
})
