import AxeBuilder from '@axe-core/playwright'
import { devices, expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cents, importFile, importHalfYear, total } from './helpers'

async function saveBackup(page: Page): Promise<string> {
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save a backup' }).first().click()
  const download = await waiting
  expect(download.suggestedFilename()).toMatch(/^expenses-backup-\d{4}-\d\d-\d\d\.json$/)
  return download.path()
}
const restore = (page: Page, buffer: Buffer | string) =>
  page.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(buffer) })
const planned = (page: Page) => page.getByTestId('planned')

test('moves everything from a computer to a phone', async ({ page, browser, browserName, baseURL }) => {
  await importHalfYear(page)
  await expect(page.getByRole('heading', { name: 'Save a backup now' })).toBeVisible()
  const file = await saveBackup(page)
  await expect(page.getByRole('heading', { name: 'Backup saved' })).toBeVisible()
  await page.goto('./#/month/2026-06')
  await expect(page.locator('.bars')).toBeVisible()
  const before = await total(page)

  const { defaultBrowserType: _, ...device } = devices[browserName === 'webkit' ? 'iPhone 15' : 'Pixel 7']
  const { isMobile, ...plain } = device
  const context = await browser.newContext({ ...plain, ...(browserName === 'firefox' ? {} : { isMobile }), baseURL: baseURL!, locale: 'en-GB' })
  const phone = await context.newPage()
  await phone.goto('./#/import')
  await phone.getByRole('link', { name: 'Restore a backup' }).click()
  await restore(phone, readFileSync(file))
  await expect(phone.getByRole('dialog')).toContainText('31 transactions in 1 account')
  await phone.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(phone.getByText('31 transactions restored.')).toBeVisible()
  await phone.goto('./#/month/2026-06')
  await expect(phone.locator('.figure.main strong')).toHaveText(before!)
  await context.close()
})

test('refuses a damaged backup and changes nothing', async ({ page }) => {
  await importFile(page, 'german-signed.csv')
  const json = readFileSync(await saveBackup(page), 'utf8')
  await page.goto('./#/settings')
  await restore(page, json.replace('-2340', '-9340'))
  await expect(page.getByRole('alert')).toHaveText(/damaged.*Nothing was changed\.$/)
  await expect(page.getByText('9 transactions in 1 account')).toBeVisible()
  await restore(page, json)
  await expect(page.getByRole('dialog')).toContainText('It replaces everything on this device, including 9 transactions.')
  await page.getByRole('button', { name: 'Cancel' }).click()
})

test('reminds of a backup until there is one', async ({ page }) => {
  await importFile(page, 'german-signed.csv')
  await page.goto('./#/month')
  await page.goto('./#/import')
  await expect(page.getByText('Your latest import is not in a backup.')).toBeVisible()
  await saveBackup(page)
  await expect(page.getByText('Your latest import is not in a backup.')).toHaveCount(0)
})

test('deletes everything after a question', async ({ page }) => {
  await importFile(page, 'german-signed.csv')
  await page.goto('./#/settings')
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete everything' }).click()
  await expect(page.getByRole('heading', { name: 'Everything was deleted' })).toBeVisible()
  expect(await page.evaluate(async () => [(await indexedDB.databases()).length, (await caches.keys()).length])).toEqual([0, 0])
  await page.getByRole('button').click()
  await expect(page.getByText('0 transactions in 0 accounts')).toBeVisible()
  await page.goto('./#/transactions')
  await expect(page.locator('.tr')).toHaveCount(0)
})

test('changes categories, rules and accounts', async ({ page }) => {
  await importFile(page, 'german-signed.csv')
  await page.goto('./#/settings')
  await page.getByRole('button', { name: 'Add a category' }).click()
  await page.getByLabel('Name').fill('Pets')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Pets' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit Phone', exact: false }).click()
  await page.getByLabel('Merge into').selectOption('Pets')
  await page.getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(page.getByText('Merged into Pets')).toBeVisible()
  await page.goto('./#/month/2026-03')
  await expect(page.locator('.bars').getByRole('link', { name: /Pets/ })).toContainText('€39.99')

  await page.goto('./#/transactions')
  await page.getByRole('button', { name: /change the category of Erika Mustermann/ }).click()
  await page.getByRole('dialog').getByRole('combobox').selectOption('Shopping')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.goto('./#/settings')
  await page.getByRole('button', { name: 'Edit the rule for Erika Mustermann' }).click()
  await page.getByRole('dialog').getByLabel('Category').selectOption('Pets')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Rule saved. 1 transaction changed.')).toBeVisible()
  await page.locator('section', { has: page.locator('#accounts') }).getByRole('button', { name: /^Edit/ }).click()
  await page.getByLabel('Name of the account').fill('Household')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Household' })).toBeVisible()
})

test('suggests savings, counts the plan and opens the transactions', async ({ page }) => {
  await importHalfYear(page)
  await page.goto('./#/savings')
  // The merchant's name holds HTML, which must stay text.
  await expect(page.getByRole('heading', { name: '<b>gym</B>', exact: true })).toBeVisible()
  await expect(planned(page)).toHaveText('€0.00')
  const group = (name: string) => page.getByRole('group', { name: `Decision on ${name}`, exact: true })
  await group('<b>gym</B>').getByRole('button', { name: 'Plan to cut' }).click()
  await expect(planned(page)).toHaveText('€179.88')
  // Cancelling already includes the higher price.
  await group('<b>gym</B> costs more').getByRole('button', { name: 'Plan to cut' }).click()
  await expect(planned(page)).toHaveText('€179.88')
  await group('Disney+').getByRole('button', { name: 'Not relevant' }).click()
  await expect(page.getByRole('heading', { name: 'Not relevant (1)' })).toBeVisible()
  await page.reload()
  await expect(planned(page)).toHaveText('€179.88')

  await page.getByRole('link', { name: 'See 6 transactions of <b>gym</B>', exact: true }).click()
  await expect(page.getByTestId('suggestion')).toBeVisible()
  const rows = await page.locator('.tr:not(.th) .amount').allTextContents()
  expect(rows.reduce((n, r) => n + cents(r), 0)).toBe(-(5 * 1399 + 1499))

  await page.goto('./#/savings')
  const what = page.locator('.what-if')
  await what.getByRole('combobox').selectOption('Eating out')
  await expect(what.getByRole('status')).toHaveText('Saves about €131 a year')
  await what.getByRole('slider').fill('50')
  await expect(what.getByRole('status')).toHaveText('Saves about €261 a year')
})

test('savings rules can be changed and reset', async ({ page }) => {
  await importHalfYear(page)
  await page.goto('./#/settings')
  await page.getByText('Savings rules', { exact: true }).click()
  const rise = page.getByLabel(/price rise/i)
  await rise.fill('0.5')
  await expect(page.getByRole('alert')).toContainText('enter a whole number')
  await rise.fill('50')
  await page.getByRole('button', { name: 'Save rules' }).click()
  await page.goto('./#/savings')
  await expect(page.getByRole('heading', { name: 'Disney+' })).toBeVisible()
  await expect(page.getByText('costs more')).toHaveCount(0)
  await page.goto('./#/settings')
  await page.getByText('Savings rules', { exact: true }).click()
  await page.getByRole('button', { name: 'Reset to standard' }).click()
  await page.goto('./#/savings')
  await expect(page.getByText('costs more').first()).toBeVisible()
})

test('new screens are accessible, fit and have large enough targets', async ({ page }) => {
  const check = async (name: string) => {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(violations.map((v) => `${name}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} is too wide`).toBeLessThanOrEqual(0)
    const small = await page.locator('button:visible, select:visible, a.button:visible, input:visible:not(.sr-only)').evaluateAll((all) => all
      .map((e) => (e.closest('label.choice') ?? e).getBoundingClientRect().height < 43.5 ? e.outerHTML.slice(0, 90) : '').filter(Boolean))
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) expect(small, name).toEqual([])
  }
  await importHalfYear(page)
  await check('import finished')
  await page.goto('./#/savings')
  await page.getByRole('button', { name: 'Not relevant' }).last().click()
  await check('savings')
  await page.goto('./#/settings')
  await page.getByText('Savings rules', { exact: true }).click()
  await check('settings')
  await page.getByRole('button', { name: 'Edit Eating out' }).click()
  await check('category')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await check('delete')
})

test('reads 5,000 rows in under two seconds on a slow processor', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can slow the processor down.')
  await page.goto('./#/import')
  await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 })
  const rows = Array.from({ length: 5000 }, (_, i) => `2026-0${(i % 9) + 1}-1${i % 10},Shop ${i % 300},-${i + 1}.00`)
  const start = Date.now()
  await page.locator('input[type=file]').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.from(['Date,Payee,Amount', ...rows].join('\n')) })
  await expect(page.getByRole('button', { name: 'Add 5,000 transactions' })).toBeVisible()
  const took = Date.now() - start
  test.info().annotations.push({ type: 'preview', description: `${took} ms` })
  console.log(`Preview of 5,000 rows: ${took} ms`)
  expect(took).toBeLessThan(process.env.CI ? 4000 : 2000)
})
