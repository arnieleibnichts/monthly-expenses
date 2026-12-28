import { expect, type Page } from '@playwright/test'

export async function importFile(page: Page, file: string, whole?: string) {
  await page.goto('./#/import')
  await page.locator('input[type=file]').setInputFiles(`tests/fixtures/${file}`)
  await expect(page.getByRole('heading', { name: 'Check your file' })).toBeVisible()
  if (whole) await page.getByRole('button', { name: `It covers all of ${whole}` }).click()
  await page.getByRole('button', { name: /^Add \d+ transactions?$/ }).click()
  await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible()
}
/** Six invented months with two contracts, one of which became more expensive. */
export function halfYear(): { name: string; mimeType: string; buffer: Buffer } {
  const rows = [1, 2, 3, 4, 5, 6].flatMap((m) => [
    `2026-0${m}-01,<b>Gym</b>,-${m > 5 ? '14.99' : '13.99'}`, `2026-0${m}-05,Disney Plus,-9.99`,
    `2026-0${m}-10,Pizzeria Beispiel,-${40 + m}.00`, `2026-0${m}-12,REWE Beispiel,-80.00`, `2026-0${m}-28,Account fee,-5.00`,
  ])
  return { name: 'half-year.csv', mimeType: 'text/csv', buffer: Buffer.from(['Date,Payee,Amount', ...rows, '2026-06-30,Shop,-1.00'].join('\n')) }
}
export async function importHalfYear(page: Page) {
  await page.goto('./#/import')
  await page.locator('input[type=file]').setInputFiles(halfYear())
  await page.getByRole('button', { name: 'Add 31 transactions' }).click()
  await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible()
}
export const total = (page: Page) => page.locator('.figure.main strong').textContent()

/** Reads "−€1,234.56" as cents. */
export const cents = (text: string) => Number(text.replace(/[^\d]/g, '')) * (text.includes('−') ? -1 : 1)
