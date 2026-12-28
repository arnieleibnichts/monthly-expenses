import { findIbans } from './text'

export const MASK = '•••'

/** Dates stay readable: 2026-03-14, 2026-03-14T10:20:30, 14.03.2026, 14.03.26, 03.2026. */
const DATE =
  /(?<!\d)(?:(?:19|20)\d{2}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?|\d{1,2}\s?[./]\s?\d{1,2}\s?[./]\s?(?:20\d{2}|\d{2})|(?:0?[1-9]|1[0-2])\.20\d{2})(?!\d)/g

const digitCount = (s: string) => s.replace(/\D/g, '').length

/** Labels whose value is an account, card, customer or contract number, however short it is. */
const LABELLED =
  /((?:Kd-?\s?Nr|Kunden(?:nummer|nr|konto|referenz)|Vertrags?(?:konto|nummer|nr)?|R\s?G-?(?:Nr)?|Rechnungs?(?:nummer|-?nr)|Beleg\s?-?(?:nr|nummer)|Beitrags\s?-?(?:nr|nummer)|Zahlbeleg|Mandats?-?\s?(?:ref(?:erenz)?|ID)|End-to-End-Ref|Gl(?:ä|ae)ubiger-?\s?ID|Creditor ID|Card-ID|Karte\s?Nr|KFN|VJ|Konto(?:nummer|nr)?|BLZ|Customer (?:no|number|ID)|Contract(?: (?:no|number))?|Account (?:no|number)|Card(?: (?:no|number|ending))|Invoice(?: (?:no|number))?|Mandate(?: (?:ref(?:erence)?|ID))?)(?![a-zäöü])\s?\.?\s?:?\s+)([^\s,]*\d[^\s,]*(?:\s\d[\d/]*(?![^\s,;]))*)/gi

function maskWords(text: string): string {
  return text
    .replace(/(?<![\w•])\d(?:[ -]?[\dxX*]){12,18}(?!\w)/g, MASK)
    .replace(LABELLED, (_, label: string) => label + MASK)
    .replace(/[^\s,;/()]+/g, (word) => (digitCount(word) >= 5 ? MASK : word))
}

function outside(text: string, spans: { start: number; end: number }[], change: (s: string) => string, keep: (s: string) => string): string {
  let out = ''
  let at = 0
  for (const { start, end } of spans) {
    out += change(text.slice(at, start)) + keep(text.slice(start, end))
    at = end
  }
  return out + change(text.slice(at))
}

const keepDates = (text: string, change: (s: string) => string) =>
  outside(text, [...text.matchAll(DATE)].map((m) => ({ start: m.index, end: m.index + m[0].length })), change, (s) => s)

/** Removes account, card, customer and contract numbers. Shop and person names stay. */
export function maskText(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  // The value after these labels ends at the next label, because banks break it with spaces.
  const labelled = clean.replace(
    /((?:Mandatsref|End-to-End-Ref|Gläubiger-ID)\.?:\s*)(.+?)(?=\s(?:End-to-End-Ref|Kundenreferenz|Mandatsref|Gläubiger-ID|SEPA)|$)/g,
    (_, label: string) => label + MASK,
  )
  const masked = outside(labelled, findIbans(labelled), (part) => keepDates(part, maskWords), () => MASK)
  return masked.replace(/•••(?:[\s/-]*•••)+/g, MASK)
}

export function maskFileName(name: string): string {
  const dot = name.lastIndexOf('.')
  const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  const spaced = outside(base, findIbans(base.replace(/_/g, ' ')), (part) =>
    keepDates(part, (s) => s.replace(/[^\s_.()-]+/g, (word) =>
      digitCount(word) >= 5 && !/^20\d{2}(?:0[1-9]|1[0-2])(?:[0-2]\d|3[01])$/.test(word) ? MASK : word)), () => MASK)
  return spaced + extension
}
