/** Reads facts from the booking text. Runs before masking, on the original text. */

const IBAN_LENGTH: Record<string, number> = {
  AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27,
  GB: 22, GR: 27, HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27,
  MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27,
}

export function isIban(text: string): boolean {
  const s = text.replace(/\s/g, '').toUpperCase()
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s) || IBAN_LENGTH[s.slice(0, 2)] !== s.length) return false
  let rest = 0
  for (const c of s.slice(4) + s.slice(0, 4)) {
    const value = parseInt(c, 36)
    rest = (rest * (value > 9 ? 100 : 10) + value) % 97
  }
  return rest === 1
}

/** Finds IBANs, also with spaces or line breaks inside them. */
export function findIbans(text: string): { start: number; end: number; iban: string }[] {
  const found: { start: number; end: number; iban: string }[] = []
  const start = /(?<![A-Z0-9])[A-Z]{2}\d{2}/g
  for (let m = start.exec(text); m; m = start.exec(text)) {
    const length = IBAN_LENGTH[m[0].slice(0, 2)]
    if (!length) continue
    let iban = ''
    let i = m.index
    while (i < text.length && iban.length < length) {
      const c = text[i]!
      if (/[A-Z0-9]/.test(c)) iban += c
      else if (!/\s/.test(c)) break
      i++
    }
    if (iban.length === length && isIban(iban) && !/[A-Z0-9]/.test(text[i] ?? '')) {
      found.push({ start: m.index, end: i, iban })
      start.lastIndex = i
    }
  }
  return found
}

const LABEL_END = String.raw`(?=\s*(?:,|End-to-End|Kundenref|Mandat|Gl(?:ä|ae)ubiger|Creditor|SEPA|$))`
const squeeze = (s: string | undefined) => s?.replace(/\s/g, '') || undefined

export function findMandate(text: string): string | undefined {
  const m = new RegExp(String.raw`(?:Mandats?-?\s?(?:ref(?:erenz)?|ID)|Mandate(?:\s(?:ref(?:erence)?|ID))?)\b\.?:?\s*(\S.*?)${LABEL_END}`, 'i').exec(text)
  return squeeze(m?.[1])
}

export function findCreditorId(text: string): string | undefined {
  const m = /(?:Gl(?:ä|ae)ubiger|Creditor)[- ]?ID:?\s*([A-Z]{2}\d{2}\s?[A-Z0-9]{3}[A-Z0-9]+)/i.exec(text)
  return squeeze(m?.[1])
}

/** The date a card was used, when it is plausible for the booking date. */
export function findPurchaseDate(text: string, bookingDate: string): string | undefined {
  const plausible = (iso: string) => {
    const days = (Date.parse(bookingDate) - Date.parse(iso)) / 86_400_000
    return days >= 0 && days <= 60
  }
  const stamp = /(?<!\d)(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}/.exec(text)
  if (stamp && plausible(stamp[1]!)) return stamp[1]
  // Direct debits started with a card: "ELV12345678 12.03 10.45", sometimes with line breaks inside.
  const elv = /ELV\s?\d{6,}\s+(\d\s?\d)\s?\.\s?(\d\s?\d)\s+\d/.exec(text)
  if (elv) {
    const year = Number(bookingDate.slice(0, 4))
    for (const y of [year, year - 1]) {
      const iso = `${y}-${squeeze(elv[2])}-${squeeze(elv[1])}`
      if (!Number.isNaN(Date.parse(iso)) && plausible(iso)) return iso
    }
  }
  return undefined
}
