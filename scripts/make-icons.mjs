// Draws the PNG icons from public/icon.svg. Run by hand when the icon changes.
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'

const svg = readFileSync('public/icon.svg', 'utf8')
const square = svg.replace(' rx="112"', '')
const padded = square.replace('<g fill="#fff">', '<g fill="#fff" transform="translate(51 51) scale(.8)">')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
for (const [name, size, source] of [
  ['icon-192', 192, svg], ['icon-512', 512, svg], ['icon-maskable-512', 512, padded], ['apple-touch-icon', 180, square],
]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${source}`)
  await page.screenshot({ path: `public/${name}.png`, omitBackground: true })
}
await browser.close()
