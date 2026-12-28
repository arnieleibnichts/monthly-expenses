/**
 * Built-in rules. This repository is public, so the list holds only shops and providers
 * that are known across a whole country, and general words for a kind of business.
 * Nobody's personal merchants belong here: those are kept as rules in the browser.
 */
export type BuiltInRule = { name?: string; pattern: RegExp; categoryId: string; flow?: 'in' | 'out' }

const rule = (categoryId: string, names: Record<string, string>): BuiltInRule[] =>
  Object.entries(names).map(([name, pattern]) => ({
    name, categoryId, pattern: new RegExp(`(?<![A-Z0-9])(?:${pattern})(?![A-Z0-9])`),
  }))

/** Patterns see upper-case text with umlauts written out, such as MUELLER. */
const MERCHANTS: BuiltInRule[] = [
  { name: 'eBay', pattern: /(?<![A-Z0-9])EBAY(?![A-Z0-9])/, categoryId: 'income', flow: 'in' },
  ...rule('groceries', {
    EDEKA: 'EDEKA', REWE: 'REWE', Lidl: 'LIDL', ALDI: 'ALDI(?! TALK)', Kaufland: 'KAUFLAND', Netto: 'NETTO',
    PENNY: 'PENNY', NORMA: '^NORMA(?: LEBENSMITTEL.*)?$', tegut: 'TEGUT', Globus: 'GLOBUS', 'Alnatura': 'ALNATURA',
    'denns BioMarkt': 'DENNS?(?: BIOMARKT)?', nahkauf: 'NAHKAUF', SPAR: 'SPAR', Tesco: 'TESCO',
    "Sainsbury's": "SAINSBURY'?S", Carrefour: 'CARREFOUR', 'Albert Heijn': 'ALBERT HEIJN', Billa: 'BILLA',
    Flink: 'FLINK', Picnic: 'PICNIC',
  }),
  ...rule('eating-out', {
    "McDonald's": "MC ?DONALD'?S?", 'Burger King': 'BURGER KING', Starbucks: 'STARBUCKS', Subway: 'SUBWAY',
    KFC: 'KFC', "Domino's": "DOMINO'?S?", 'Vapiano': 'VAPIANO', Nordsee: 'NORDSEE', Lieferando: 'LIEFERANDO',
    Wolt: 'WOLT', 'Uber Eats': 'UBER ?EATS', "L'Osteria": "L'?OSTERIA", BackWerk: 'BACK ?WERK',
  }),
  ...rule('transport', {
    'Deutsche Bahn': 'DEUTSCHE BAHN|DB VERTRIEB|DB FERNVERKEHR|BAHN\\.DE', FlixBus: 'FLIX(?:BUS|TRAIN|MOBILITY)?',
    Uber: 'UBER', Bolt: 'BOLT', 'FREE NOW': 'FREE ?NOW', Aral: 'ARAL', Shell: 'SHELL', Esso: 'ESSO',
    TotalEnergies: 'TOTAL ?ENERGIES', JET: 'JET(?: TANKSTELLE)?', ADAC: 'ADAC', SIXT: 'SIXT', MILES: '^MILES(?: MOBILITY.*)?$',
  }),
  ...rule('phone', {
    Telekom: 'TELEKOM', congstar: 'CONGSTAR', O2: 'TELEFONICA|O2', Vodafone: 'VODAFONE', '1&1': '1&1|1 ?UND ?1', PYUR: 'PYUR|TELE COLUMBUS',
    'freenet': 'FREENET|MOBILCOM(?:-DEBITEL)?', 'ALDI TALK': 'ALDI TALK', Drillisch: 'DRILLISCH', 'NetCologne': 'NETCOLOGNE',
  }),
  ...rule('utilities', {
    Rundfunkbeitrag: 'RUNDFUNK(?:BEITRAG)?(?: ARD.*)?|ARD,? ZDF.*', 'E.ON': 'E\\.? ?ON(?: ENERGIE)?', Vattenfall: 'VATTENFALL', EnBW: 'ENBW', Yello: 'YELLO',
    'Octopus Energy': 'OCTOPUS ENERGY', LichtBlick: 'LICHTBLICK', RWE: 'RWE', eprimo: 'EPRIMO', Tibber: 'TIBBER',
  }),
  ...rule('insurance', {
    Allianz: 'ALLIANZ', 'HUK-Coburg': 'HUK(?:-?COBURG|24)?', ERGO: 'ERGO', AXA: 'AXA', Generali: 'GENERALI', 'R+V': 'R ?\\+ ?V',
    CosmosDirekt: 'COSMOS ?DIREKT', DEVK: 'DEVK', LVM: 'LVM', Debeka: 'DEBEKA', 'Zurich Versicherung': 'ZURICH (?:VERSICHERUNG|INSURANCE).*', Getsafe: 'GETSAFE',
    AOK: 'AOK', 'Techniker Krankenkasse': 'TECHNIKER KRANKENKASSE', BARMER: 'BARMER', DAK: 'DAK',
  }),
  ...rule('health', {
    dm: 'DM(?:[- ]?DROGERIE.*)?', Rossmann: 'ROSSMANN', 'Müller Drogerie': 'MUELLER DROGERIE|DROGERIE MUELLER', DocMorris: 'DOC ?MORRIS',
    'Shop Apotheke': 'SHOP[- ]APOTHEKE', Fielmann: 'FIELMANN', 'Apollo-Optik': 'APOLLO(?:-OPTIK)?',
  }),
  ...rule('subscriptions', {
    Netflix: 'NETFLIX', Spotify: 'SPOTIFY', 'Disney+': 'DISNEY ?(?:\\+|PLUS)', 'Amazon Prime': 'AMAZON PRIME|PRIME VIDEO|AMZN ?PRIME',
    Apple: 'APPLE(?:\\.COM/BILL| SERVICES)?', YouTube: 'YOUTUBE', DAZN: 'DAZN', Sky: 'SKY DEUTSCHLAND|^SKY$', WOW: '^WOW(?:TV| TV)?$', Audible: 'AUDIBLE',
    Google: 'GOOGLE', Microsoft: 'MICROSOFT', Adobe: 'ADOBE', Deezer: 'DEEZER', 'RTL+': 'RTL ?\\+',
  }),
  ...rule('shopping', {
    Amazon: 'AMAZON|AMZN', eBay: 'EBAY', Zalando: 'ZALANDO', OTTO: '^OTTO(?: PAYMENTS| VERSAND)?$', IKEA: 'IKEA', MediaMarkt: 'MEDIA ?MARKT',
    Saturn: 'SATURN', 'H&M': 'H ?& ?M|H ?\\+ ?M', 'C&A': 'C ?& ?A', "Ernsting's family": "ERNSTING'?S(?: FAM(?:ILY)?)?", Decathlon: 'DECATHLON', OBI: 'OBI',
    HORNBACH: 'HORNBACH', BAUHAUS: 'BAUHAUS', toom: 'TOOM', TEDi: 'TEDI', Action: 'ACTION', Woolworth: 'WOOLWORTH', KiK: 'KIK', Thalia: 'THALIA',
    Hugendubel: 'HUGENDUBEL', Galeria: 'GALERIA', Zara: 'ZARA', UNIQLO: 'UNIQLO', Etsy: 'ETSY', Tchibo: 'TCHIBO', Deichmann: 'DEICHMANN', Fressnapf: 'FRESSNAPF',
    'About You': 'ABOUT ?YOU', Primark: 'PRIMARK', 'Conrad Electronic': 'CONRAD ELECTRONIC', Temu: 'TEMU', Vinted: 'VINTED',
  }),
  ...rule('entertainment', { Eventim: 'EVENTIM', Ticketmaster: 'TICKETMASTER', CinemaxX: 'CINEMAXX', Steam: 'STEAM(?:GAMES| PURCHASE)?', PlayStation: 'PLAYSTATION', Nintendo: 'NINTENDO' }),
  ...rule('travel', { 'Booking.com': 'BOOKING\\.COM', Airbnb: 'AIRBNB', Lufthansa: 'LUFTHANSA', Ryanair: 'RYANAIR', easyJet: 'EASYJET', Eurowings: 'EUROWINGS', Expedia: 'EXPEDIA', TUI: 'TUI', 'Hostelworld': 'HOSTELWORLD' }),
  ...rule('donations', {
    UNICEF: 'UNICEF', 'Plan International': 'PLAN INTERNATIONAL', 'Ärzte ohne Grenzen': 'AERZTE OHNE GRENZEN', WWF: 'WWF', Greenpeace: 'GREENPEACE',
    'Deutsches Rotes Kreuz': 'DEUTSCHES ROTES KREUZ|DRK', 'Bayerisches Rotes Kreuz': 'BAYERISCHES ROTES KREUZ|BRK', Malteser: 'MALTESER', Johanniter: 'JOHANNITER', Caritas: 'CARITAS', 'Brot für die Welt': 'BROT FUER DIE WELT', 'Save the Children': 'SAVE THE CHILDREN', Betterplace: 'BETTERPLACE',
  }),
  ...rule('other', { 'Deutsche Post': 'DEUTSCHE POST', DHL: 'DHL', Hermes: 'HERMES', DPD: 'DPD' }),
]

/** General words, checked after the names. They set a category but keep the merchant's own name. */
const WORDS: BuiltInRule[] = [
  { categoryId: 'eating-out', pattern: /BAECKER|BACKSHOP|BACKSTUBE|KONDITOREI|BAKERY|(?<![A-Z])CAFE(?![A-Z])|RESTAURANT|PIZZ|IMBISS|KEBA[BP]|TRATTORIA|GASTSTAETTE|BRAUHAUS/ },
  { categoryId: 'health', pattern: /APOTHEKE|PHARMACY|ZAHNARZT|ARZTPRAXIS/ },
  { categoryId: 'insurance', pattern: /VERSICHERUNG|INSURANCE/ },
  { categoryId: 'utilities', pattern: /STADTWERKE|WASSERWERK/ },
  { categoryId: 'groceries', pattern: /SUPERMA?RKT|SUPERMARKET|METZGEREI/ },
  { categoryId: 'transport', pattern: /TANKSTELLE|VERKEHRSBETRIEB|PARKHAUS/ },
  { categoryId: 'shopping', pattern: /KIOSK|BUCHHANDLUNG|GARTENCENTER|GARTENCENTRE/ },
  { categoryId: 'subscriptions', pattern: /PRESSEVERTRIEB|ZEITSCHRIFT|(?<![A-Z])ABONNEMENT/ },
  { categoryId: 'other', pattern: /FRISEUR|HAIRDRESSER/ },
  { categoryId: 'entertainment', pattern: /(?<![A-Z])(?:KINO|CINEMA|THEATER|MUSEUM)(?![A-Z])/ },
  { categoryId: 'travel', pattern: /(?<![A-Z])(?:HOTEL|HOSTEL)(?![A-Z])/ },
]

export const BUILT_IN_RULES = [...MERCHANTS, ...WORDS]

export function plain(text: string): string {
  return text.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß|ẞ/g, 'SS')
    .replace(/’/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()
}

export function findBuiltIn(merchant: string, amount: number): BuiltInRule | undefined {
  const text = plain(merchant)
  const flow = amount < 0 ? 'out' : 'in'
  return BUILT_IN_RULES.find((r) => (!r.flow || r.flow === flow) && r.pattern.test(text))
}

/** The bank's own category, translated. Too broad ones, such as "Banken & Kredite", are left out. */
const BANK: [RegExp, string, ('in' | 'out')?][] = [
  [/EINNAHME|EINKOMMEN|GEHALT|INCOME|SALARY/, 'income', 'in'],
  [/VERSICHERUNG|INSURANCE/, 'insurance'],
  [/RESTAURANT|GASTRONOMIE|EATING|DINING/, 'eating-out'],
  [/LEBENSHALTUNG|LEBENSMITTEL|SUPERMARKT|GROCER/, 'groceries'],
  [/TELEFON|INTERNET|KOMMUNIKATION|PHONE/, 'phone'],
  [/ENERGIE|NEBENKOSTEN|UTILIT/, 'utilities'],
  [/WOHNEN|MIETE|HOUSING|RENT(?![A-Z])/, 'housing'],
  [/MOBILITAET|VERKEHR|AUTO|TRANSPORT/, 'transport'],
  [/GESUNDHEIT|HEALTH/, 'health'],
  [/REISE|URLAUB|TRAVEL|HOLIDAY/, 'travel'],
  [/FREIZEIT|UNTERHALTUNG|ENTERTAINMENT|LEISURE/, 'entertainment'],
  [/EINZELHANDEL|SHOPPING|EINKAUF/, 'shopping'],
  [/SPENDE|DONATION|CHARIT/, 'donations'],
  [/BARGELD|CASH/, 'cash'],
]

export function translateBankCategory(name: string | undefined, amount: number): string | undefined {
  if (!name) return undefined
  const flow = amount < 0 ? 'out' : 'in'
  return BANK.find(([pattern, , only]) => (!only || only === flow) && pattern.test(plain(name)))?.[1]
}
