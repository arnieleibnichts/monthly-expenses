import { expect, type Page } from '@playwright/test'

export async function importFile(page: Page, file: string, whole?: string) {
  await page.goto('./#/import')
  await page.locator('input[type=file]').setInputFiles(`tests/fixtures/${file}`)
  await expect(page.getByRole('heading', { name: 'Check your file' })).toBeVisible()
  if (whole) await page.getByRole('button', { name: `It covers all of ${whole}` }).click()
  await page.getByRole('button', { name: /^Add \d+ transactions?$/ }).click()
  await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible()
}
/** Reads "−€1,234.56" as cents. */
export const cents = (text: string) => Number(text.replace(/[^\d]/g, '')) * (text.includes('−') ? -1 : 1)
