import { describe, expect, test } from 'vitest'
import { categorise, type CategoryContext } from '../../src/domain/categories/categorise'
import { DEFAULT_CATEGORIES } from '../../src/domain/categories/defaults'
import { cleanName, looksLikePerson, merchantName } from '../../src/domain/categories/merchant'
import { BUILT_IN_RULES, findBuiltIn } from '../../src/domain/categories/rules'

const context: CategoryContext = { categories: DEFAULT_CATEGORIES, rules: [], ownIbans: [] }
const tx = (merchant: string, amount = -100, more = {}) => ({ accountId: 'a', merchant, amount, description: '', ...more })
const name = (payee: string, bookingText = '', amount = -100, more = {}) =>
  merchantName({ payee, payer: '', bookingText, reference: '', amount, paymentType: '', ...more })

describe('merchant names', () => {
  test.each([
    ['REWE SAGT DANKE 4711', 'REWE'], ['REWE Markt GmbH Koeln', 'REWE'], ['ALDI SÜD', 'ALDI'], ['ALDI TALK', 'ALDI TALK'], ['PAYPAL *SPOTIFY', 'Spotify'],
    ['SUMUP *Blumen Beispiel', 'Blumen Beispiel'], ['Schuhhaus Beispiel GmbH Musterstr. 12 Koeln DE', 'Schuhhaus Beispiel'], ['Laden 0815 BERLIN DE', 'Laden'],
    ['KOELN 112', 'Koeln 112'], ['Otto Beispiel', 'Otto Beispiel'], ['', 'Unknown'],
  ])('%s', (raw, clean) => expect(name(raw)).toBe(clean))
  test('one merchant however it is spelled', () => {
    const spellings = ['BLUMEN MUSTER 12 KOELN DE', 'Blumen Muster GmbH', 'blumen  muster', 'Blumen Muster Musterweg 3 Koeln']
    expect(new Set(spellings.map((s) => name(s))).size).toBe(1)
  })
  test('the shop name of a card payment stands before the slash', () =>
    expect(name('Cafe Muster Am Tor 3b Koeln DE', 'Cafe Muster/Am Tor 3b/K 2026-03-01T10:00:00')).toBe('Cafe Muster'))
  test('PayPal shows the shop', () =>
    expect(name('PayPal Europe S.a.r.l.', '1234 Ihr Einkauf bei Blumen Muster, Ihr')).toBe('Blumen Muster'))
  test('account numbers never end up in a name', () => expect(cleanName('Konto •••')).toBe('KONTO'))
  test('people and shops', () => {
    expect(looksLikePerson('Erika Mustermann')).toBe(true)
    expect(looksLikePerson('Blumen Shop')).toBe(false)
    expect(looksLikePerson('Beispiel')).toBe(false)
  })
})

describe('built-in rules', () => {
  test('every rule recognises its own name and uses a real category', () => {
    for (const rule of BUILT_IN_RULES) {
      expect(DEFAULT_CATEGORIES.some((c) => c.id === rule.categoryId)).toBe(true)
      if (!rule.name) continue
      expect(findBuiltIn(rule.name, rule.flow === 'in' ? 100 : -100)?.name).toBe(rule.name)
    }
  })
  test('names inside other words do not count', () => {
    expect(findBuiltIn('SPARKASSE', -1)).toBeUndefined()
    expect(findBuiltIn('ANETTOLD', -1)).toBeUndefined()
  })
})

describe('the first step that answers wins', () => {
  const own = { ...context, ownIbans: [{ accountId: 'b', hash: 'h' }, { accountId: 'a', hash: 'self' }] }
  const rule = { id: '1', pattern: 'REWE', flow: 'out' as const, categoryId: 'eating-out', createdAt: '' }
  test('own transfer before a rule', () =>
    expect(categorise(tx('REWE', -1, { ibanHashes: ['h'] }), { ...own, rules: [rule] })).toEqual({ categoryId: 'transfers', categorySource: 'transfer' }))
  test('the IBAN of the same account is no transfer', () => expect(categorise(tx('REWE', -1, { ibanHashes: ['self'] }), own).categoryId).toBe('groceries'))
  test('own rule before a built-in one', () => expect(categorise(tx('rewe'), { ...context, rules: [rule] })).toEqual({ categoryId: 'eating-out', categorySource: 'userRule' }))
  test('built-in rule before the bank', () => expect(categorise(tx('Vodafone', -1, { bankCategory: 'Wohnen' }), context).categoryId).toBe('phone'))
  test('payment type', () => {
    expect(categorise(tx('Account fee', -1, { paymentType: 'Zinsen/Entgelte', bankCategory: 'Wohnen' }), context)).toEqual({ categoryId: 'fees', categorySource: 'paymentType' })
    expect(categorise(tx('Bank', -1, { description: 'Karte Nr. ••• Abrechnung vom 05.03.2026' }), context).categoryId).toBe('card-bill')
    expect(categorise(tx('Bank', -1, { description: 'Bargeldauszahlung' }), context).categoryId).toBe('cash')
  })
  test('the bank’s category comes last', () => expect(categorise(tx('Beispielladen', -1, { bankCategory: 'Online- & Einzelhandel' }), context)).toEqual({ categoryId: 'shopping', categorySource: 'bank' }))
  test('nothing is guessed', () => expect(categorise(tx('Beispielladen', -1, { bankCategory: 'Banken & Kredite' }), context)).toEqual({ categorySource: 'none' }))
  test('people stay open unless the reference is clear', () => {
    expect(categorise(tx('Erika Mustermann', -1, { bankCategory: 'Freizeit' }), context)).toEqual({ categorySource: 'none' })
    expect(categorise(tx('Erika Mustermann', -1, { description: 'Concert tickets' }), context).categoryId).toBe('entertainment')
  })
  test('refunds follow the merchant, payouts are income', () => {
    expect(categorise(tx('REWE', 100), context).categoryId).toBe('groceries')
    expect(categorise(tx('REWE', 100), { ...context, rules: [rule] }).categoryId).toBe('eating-out')
    const ebay = { ...rule, pattern: 'eBay', categoryId: 'other' }
    expect(categorise(tx('eBay', -100), { ...context, rules: [ebay] }).categoryId).toBe('other')
    expect(categorise(tx('eBay', 100), { ...context, rules: [ebay] }).categoryId).toBe('income')
  })
})
