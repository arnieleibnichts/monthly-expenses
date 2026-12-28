import type { RawTransaction } from '../csv/parse'
import { maskText } from '../csv/mask'
import { findBuiltIn, plain } from './rules'

const CITIES = ['BERLIN', 'HAMBURG', 'MUENCHEN', 'MUNCHEN', 'MUNICH', 'KOELN', 'KOLN', 'FRANKFURT', 'STUTTGART', 'DUESSELDORF', 'LEIPZIG',
  'DORTMUND', 'ESSEN', 'BREMEN', 'DRESDEN', 'HANNOVER', 'NUERNBERG', 'NURNBERG', 'DUISBURG', 'BOCHUM', 'WUPPERTAL', 'BIELEFELD', 'BONN',
  'MUENSTER', 'MANNHEIM', 'KARLSRUHE', 'AUGSBURG', 'WIESBADEN', 'KIEL', 'AACHEN', 'MAINZ', 'FREIBURG', 'WIEN', 'ZUERICH', 'LONDON', 'PARIS']
const CITY = new RegExp(`[\\s.,-]+(?:${CITIES.join('|')})(?:[\\s,]+(?:DE|DEU|GERMANY))?$`)
const PROVIDER = /^(?:PAYPAL ?\*|SUMUP ?[*.]? ?|ZETTLE[ _]?\*?|IZ ?\*|SQ ?\*|KLARNA ?\*|STRIPE ?\*|NYX ?\*|SP ?\*|VPAY |VISA |GOOGLE PAY |APPLE PAY )\s*/
const STREET = /\s+(?:\S*(?:STRASSE|STR\.?)|\S{3,}(?:WEG|PLATZ|ALLEE|GASSE|DAMM)|\S+\s+(?:STRASSE|STR\.?|WEG|PLATZ|ALLEE))\s+\d.*$/
const LEGAL = /\s+(?:GMBH|AG|SE|KG|OHG|UG|MBH|E\.? ?V\.?|S\.? ?A\.? ?R\.? ?L\.?|LTD\.?|LIMITED|INC\.?|B\.?V\.?|PLC)(?![A-Z]).*$/

export function cleanName(raw: string): string {
  const start = plain(raw).replace(/•+/g, ' ').replace(/\s+/g, ' ').trim()
  let s = start.replace(PROVIDER, '')
  s = s.replace(/\bSAGT DANKE\b.*/, '').replace(STREET, '').replace(/[\s,]+(?:DE|DEU)(?: \d+)?$/, '')
  s = s.replace(CITY, '').replace(LEGAL, '')
  s = s.replace(/^\d{2,}\s+/, '').replace(/\s+(?:NR\.? ?)?#?\d{2,}(?=\s|$)/g, '')
  s = s.replace(CITY, '').replace(/[\s,.*/-]+$/, '').trim()
  // "KOELN 112" is a branch, not a city, so keep what tells it apart.
  return !s || CITIES.includes(s) ? start : s
}

const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s\-/.&(+])([a-z])/g, (_, before: string, c: string) => before + c.toUpperCase())

const ACCOUNT_FEE = /KONTOFUEHRUNG|KONTOGEBUEHR|ACCOUNT FEE/
const CARD_BILL =
  /(?:KARTE NR|KREDITKARTE).*ABRECHNUNG|ABRECHNUNG.*KREDITKARTE|CREDIT CARD (?:BILL|STATEMENT)|(?:MASTERCARD|VISA).{0,20}(?:ABRECHNUNG|STATEMENT)/
const CASH = /BARGELD|GELDAUTOMAT|BARAUSZAHLUNG|CASH WITHDRAWAL|(?<![A-Z])ATM(?![A-Z])|(?<![A-Z])GAA(?![A-Z])/
const FEES = /ZINSEN|ENTGELT|GEBUEHR|INTEREST|BANK FEE|(?<![A-Z])FEES?(?![A-Z])/
const PAY = /LOHN|GEHALT|SALARY|BEZUEGE|WAGES/

/** What the payment itself says it is. Used for the merchant name and for the category. */
export function paymentKind(paymentType: string | undefined, text: string): 'fee' | 'interest' | 'cash' | 'cardBill' | 'pay' | undefined {
  const type = plain(paymentType ?? '')
  const body = plain(text)
  if (CARD_BILL.test(`${type} ${body}`)) return 'cardBill'
  if (CASH.test(type) || CASH.test(body)) return 'cash'
  if (ACCOUNT_FEE.test(type) || ACCOUNT_FEE.test(body)) return 'fee'
  if (FEES.test(type)) return 'interest'
  if (PAY.test(type)) return 'pay'
  return undefined
}

/** A name that groups all payments to one merchant, however the bank spells it. */
export function merchantName(tx: Pick<RawTransaction, 'payee' | 'payer' | 'bookingText' | 'reference' | 'amount' | 'paymentType'>): string {
  const kind = paymentKind(tx.paymentType, `${tx.bookingText} ${tx.reference}`)
  if (tx.amount < 0 && kind === 'fee') return 'Account fee'
  if (kind === 'cardBill') return 'Credit card bill'
  if (tx.amount < 0 && kind === 'cash') return 'Cash withdrawal'

  let name = tx.amount < 0 ? tx.payee || tx.payer : tx.payer || tx.payee
  // Card payments: "SHOP NAME/Street 1/City 2026-03-14T10:20:30".
  const slash = /^([^/]{2,}?)\/.*\d{4}-\d{2}-\d{2}T/.exec(tx.bookingText)?.[1]
  if (slash && (!name || plain(name).startsWith(plain(slash)))) name = slash
  if (!name) name = tx.bookingText.split(/\s{2,}|\/|\d{4}-\d{2}-\d{2}/)[0] || tx.reference
  if (/PAYPAL/i.test(name)) {
    const shop = /(?:Ihr Einkauf bei|Your purchase at)\s+([^,/]+)/i.exec(`${tx.bookingText} ${tx.reference}`)?.[1]
    if (shop) name = shop
  }
  const cleaned = cleanName(maskText(name))
  const known = findBuiltIn(cleaned, tx.amount)?.name ?? findBuiltIn(name, tx.amount)?.name
  return known ?? (titleCase(cleaned).slice(0, 60).trim() || 'Unknown')
}

const BUSINESS = /(?<![A-Z])(?:GMBH|AG|SE|KG|OHG|UG|LTD|INC|BANK|SHOP|STORE|MARKT|MARKET|HANDEL|SERVICES?|ONLINE|MEDIA|GROUP|CENTER|CLUB|VEREIN|VERLAG|STADT|GEMEINDE|AMT|FINANZAMT|SCHULE|KITA|STUDIO|SALON|BAR|HAUS|CO|COM)(?![A-Z])|\d|[&+.@]/

/** Two or three plain words without any sign of a business are treated as a person's name. */
export function looksLikePerson(merchant: string): boolean {
  const text = plain(merchant)
  const words = text.split(' ')
  return words.length >= 2 && words.length <= 3 && words.every((w) => /^[A-Z][A-Z'-]+$/.test(w)) && !BUSINESS.test(text)
}
