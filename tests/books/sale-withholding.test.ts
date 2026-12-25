import { expectedBookEntryTotal } from '../../src/books/entry'
import { bookEntryFromDocument } from '../../src/books/from-document'
import { createPurchaseSalesBook, signPurchaseSalesBook } from '../../src/books/purchase-sales'
import { ADDITIONAL_TAXES, type AdditionalTaxCode } from '../../src/catalogs/additional-taxes'
import { BOOK_DOCUMENT_TYPES } from '../../src/catalogs/book-codes'
import { createDocument } from '../../src/document/create'
import type { BookEntryInput, PurchaseSalesBook } from '../../src/model/book'
import type { Document, Withholding } from '../../src/model/document'
import { certificate, purchaseCover, saleCover, SUPPLIER_RUT } from '../support/book-fixtures'
import { ISSUER_RUT, RECEIVER_RUT } from '../support/fixtures'
import { validateAgainstXsd } from '../support/xsd'

// The withholding of a document and the sale line of the sales book. Formato DTE 2.5, field 124 of the totals (page
// 32), takes "IVA Retenido productos (en caso de facturas de compra)" off the total; `createDocument` takes a
// withholding of the VAT off the total of totals given by hand on every type, and takes any total beside a withholding
// the table of codes gives a sale (46, 53). "Formato de Información Electrónica de Compras y Ventas" 3.0, field 36 of
// the sales detail (page 25), adds the "Retención anticipo" and takes off the VAT withheld "en caso de facturas de
// compra, Notas de Crédito y Débito asociadas"; the SII's validation 33 of "Nuevas validaciones a la IECV, DTE y DJ
// 3327 y 3328" (page 3) has the total of a line "menos las Retenciones".

const issuer = {
  rut: ISSUER_RUT,
  businessName: 'Comercial Andina SpA',
  businessActivity: 'Venta de madera',
  address: 'Av. Los Aromos 1540',
  commune: 'Ñuñoa',
  activityCode: 620200,
}
const receiver = {
  rut: RECEIVER_RUT,
  businessName: 'Comercializadora Rapel Ltda',
  businessActivity: 'Comercio',
  address: 'Pasaje Los Olmos 88',
  commune: 'Providencia',
}
// A purchase invoice is issued by the buyer to its supplier, who books it on the sale side.
const supplier = { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' }

type Built = 33 | 34 | 43 | 46 | 56 | 61

// Totals given by hand: 100.000 net with its VAT of 19.000, or 100.000 exempt on an exempt invoice (34).
const byHand = (type: Built, withholdings: readonly Withholding[], totalAmount: number): Document =>
  createDocument({
    type,
    folio: 10,
    issueDate: '2026-10-15',
    issuer,
    receiver: type === 46 ? supplier : receiver,
    items: [{ name: 'Madera', quantity: 1, unitPrice: 100000, ...(type === 43 ? { settledDocumentType: '33' } : {}) }],
    references:
      type === 56 || type === 61
        ? [{ documentType: 33, folio: '9', date: '2026-10-01', code: 3, reason: 'Ajuste' }]
        : undefined,
    totals:
      type === 34
        ? { exemptAmount: 100000, withholdings, totalAmount }
        : { netAmount: 100000, vatRate: 19, vatAmount: 19000, withholdings, totalAmount },
  })

// What the document charges before its withholdings: its net, its VAT and its exempt amount.
const chargedBy = (type: Built): number => (type === 34 ? 100000 : 119000)

// Who sells: the issuer, but on a purchase invoice its supplier, the receiver.
const sellerOf = (type: number): string => (type === 46 ? SUPPLIER_RUT : ISSUER_RUT)
const saleLine = (document: Document): BookEntryInput =>
  bookEntryFromDocument(document, { bookRut: sellerOf(document.header.type), operation: 'sale' })
const purchaseLine = (document: Document): BookEntryInput =>
  bookEntryFromDocument(document, {
    bookRut: document.header.type === 46 ? ISSUER_RUT : RECEIVER_RUT,
    operation: 'purchase',
  })

const salesBook = (entries: readonly BookEntryInput[], strictTotals = false): PurchaseSalesBook =>
  createPurchaseSalesBook({
    cover: { ...saleCover, issuerRut: sellerOf(entries[0].type) },
    entries,
    strictTotals,
  })
const purchaseBook = (entries: readonly BookEntryInput[], strictTotals = false): PurchaseSalesBook =>
  createPurchaseSalesBook({ cover: purchaseCover, entries, strictTotals })

const schemaErrorsOf = async (book: PurchaseSalesBook): Promise<readonly string[]> =>
  validateAgainstXsd(signPurchaseSalesBook(book, certificate).xml, 'LibroCV')

const wholeVat: Withholding = { taxCode: 15, rate: 19, amount: 19000 }
const timber: Withholding = { taxCode: 33, rate: 8, amount: 8000 }
const gold: Withholding = { taxCode: 46, rate: 19, amount: 19000 }
const vendors: Withholding = { taxCode: 53, rate: 0.5, amount: 500 }
const withheld = { 15: wholeVat, 33: timber, 46: gold, 53: vendors } as const

// A line given by hand: 100.000 net with its VAT.
const line = (type: number, more: Partial<BookEntryInput> = {}): BookEntryInput => ({
  type,
  folio: 7,
  date: '2026-10-15',
  counterpartyRut: RECEIVER_RUT,
  netAmount: 100000,
  vatAmount: 19000,
  ...more,
})

// Validation 31 gives `IVARetTotal`, `IVARetParcial` and `IVANoRetenido` to settlements, settlement invoices,
// purchase invoices and credit and debit notes.
const TAKING_THE_FIELDS = [40, 43, 45, 46, 55, 56, 60, 61, 103, 104, 106, 111, 112]

describe('what a withholding does to a line, and stays as it was', () => {
  test.each<[Built, 15 | 33]>([
    [33, 15],
    [33, 33],
    [34, 15],
    [34, 33],
  ])('the purchase line of a %i that withholds under code %i adds up', async (type, code) => {
    const withholding = withheld[code]
    const document = byHand(type, [withholding], chargedBy(type) - withholding.amount)
    const entry = purchaseLine(document)
    expect(entry).toMatchObject({
      otherTaxes: [{ code: withholding.taxCode, rate: withholding.rate, amount: withholding.amount }],
      totalAmount: document.header.totals.totalAmount,
    })
    const book = purchaseBook([entry], true)
    expect(book.totalMismatches).toEqual([])
    expect(await schemaErrorsOf(book)).toEqual([])
  })

  test.each<[Built, 15 | 33, 'totalVatWithheld' | 'partialVatWithheld']>([
    [43, 15, 'totalVatWithheld'],
    [43, 33, 'partialVatWithheld'],
    [46, 15, 'totalVatWithheld'],
    [46, 33, 'partialVatWithheld'],
    [56, 15, 'totalVatWithheld'],
    [56, 33, 'partialVatWithheld'],
    [61, 15, 'totalVatWithheld'],
    [61, 33, 'partialVatWithheld'],
  ])('the sale line of a %i that withholds under code %i carries it in %s and adds up', async (type, code, field) => {
    const withholding = withheld[code]
    const document = byHand(type, [withholding], 119000 - withholding.amount)
    const entry = saleLine(document)
    expect(entry).toMatchObject({ [field]: withholding.amount, totalAmount: 119000 - withholding.amount })
    expect(entry.otherTaxes).toBeUndefined()
    const book = salesBook([entry], true)
    expect(book.totalMismatches).toEqual([])
    expect(await schemaErrorsOf(book)).toEqual([])
  })

  // The sales detail keeps the withheld VAT of these types in its own fields: "No se debe usar códigos de IVA Retenido
  // (según tipo de producto códigos 30 al 41) en Facturas de Compra recibidas. Estos datos van sólo en los Campos IVA
  // Retenido Total e IVA Retenido parcial" (the format, page 23). `bookEntryFromDocument` writes none in `otherTaxes`
  // there; one a line given by hand leaves there is added as any other tax.
  test.each(TAKING_THE_FIELDS)(
    'a code of withheld VAT left in the other taxes of a sale line of a %i is added',
    (type) => {
      for (const { taxCode, rate, amount } of [wholeVat, timber]) {
        const otherTaxes = [{ code: taxCode, rate, amount }]
        expect(expectedBookEntryTotal(line(type, { otherTaxes }), 'sale')).toBe(119000 + amount)
        // Only a withholding of a sale takes either total: one that takes this code off is held to the one that adds it.
        expect(expectedBookEntryTotal(line(type, { otherTaxes, totalAmount: 119000 - amount }), 'sale')).toBe(
          119000 + amount,
        )
      }
    },
  )

  // Code 60, the tax withheld on a starting invoice (29), comes off both sides.
  test('the tax withheld on a starting invoice (60) comes off a sale line and a purchase line', () => {
    const starting = line(29, { otherTaxes: [{ code: 60, rate: 10, amount: 10000 }] })
    expect(expectedBookEntryTotal(starting, 'sale')).toBe(109000)
    expect(expectedBookEntryTotal(starting, 'purchase')).toBe(109000)
    // It has one side: a total that adds it, or takes it off twice, is held to the one that takes it off.
    for (const totalAmount of [129000, 89000])
      expect(expectedBookEntryTotal({ ...starting, totalAmount }, 'sale')).toBe(109000)
  })

  // Every code of the table that is not a withholding adds to the total (field 124 of Formato DTE 2.5, field 36 of the
  // sales detail), and so does a code `SiiTypes_v10.xsd` lists and the table does not describe (16, 40, 54, 55), whose
  // side of the total nothing states.
  const added = [
    ...(Object.keys(ADDITIONAL_TAXES) as unknown as AdditionalTaxCode[]).filter(
      (code) => ADDITIONAL_TAXES[code].kind !== 'withholding',
    ),
    16,
    40,
    54,
    55,
  ].map(Number)

  test.each(added)('a tax of code %i adds to the total of a sale line and of a purchase line', (code) => {
    for (const type of [33, 34, 46, 61]) {
      const entry = line(type, { otherTaxes: [{ code, rate: 10, amount: 10000 }] })
      expect(expectedBookEntryTotal(entry, 'sale')).toBe(129000)
      expect(expectedBookEntryTotal(entry, 'purchase')).toBe(129000)
      // A total that takes it off is held to the one that adds it: only a withholding of a sale takes either.
      expect(expectedBookEntryTotal({ ...entry, totalAmount: 109000 }, 'sale')).toBe(129000)
    }
  })

  // The purchase side is not part of this: a purchase line adds a withholding of a sale, and the document that takes
  // it off is reported, as before.
  test.each([46, 53] as const)('a withholding of a sale (%i) adds to a purchase line', (code) => {
    const withholding = withheld[code]
    const added = byHand(33, [withholding], 119000 + withholding.amount)
    expect(purchaseBook([purchaseLine(added)], true).totalMismatches).toEqual([])
    const taken = byHand(33, [withholding], 119000 - withholding.amount)
    expect(purchaseBook([purchaseLine(taken)]).totalMismatches).toEqual([
      { index: 0, type: 33, folio: 10, expected: 119000 + withholding.amount, actual: 119000 - withholding.amount },
    ])
  })
})

// The codes of withheld VAT of the table of codes (Formato DTE 2.5, section 4; table 7 of the format of the books): 15
// and the codes by product with their codes of total withholding. The table gives them to a purchase invoice and its
// notes; the sales detail has an issued sale invoice carry one by a change of subject in its other taxes (page 23).
const VAT_WITHHOLDINGS = [15, 30, 31, 32, 33, 34, 36, 37, 38, 39, 41, 47, 48, 49, 301, 321, 331, 341, 361, 371, 481]

describe('the VAT an invoice withholds, on its sale line', () => {
  test.each<[33 | 34, 15 | 33]>([
    [33, 15],
    [33, 33],
    [34, 15],
    [34, 33],
  ])(
    'the sale line of a %i that withholds under code %i holds the total of the document and adds up',
    async (type, code) => {
      const withholding = withheld[code]
      const total = chargedBy(type) - withholding.amount
      const document = byHand(type, [withholding], total)
      expect(document.header.totals.totalAmount).toBe(total)
      const entry = saleLine(document)
      expect(entry).toMatchObject({
        otherTaxes: [{ code, rate: withholding.rate, amount: withholding.amount }],
        totalAmount: total,
      })
      for (const field of ['totalVatWithheld', 'partialVatWithheld', 'vatNotWithheld'])
        expect(field in entry).toBe(false)
      for (const strictTotals of [false, true]) {
        const book = salesBook([entry], strictTotals)
        expect(book.totalMismatches).toEqual([])
        expect(book.warnings).toBeUndefined()
        // The summary adds up each tax by its code (`TotOtrosImp`) and the totals of the lines (`TotMntTotal`).
        expect(book.periodTotals).toEqual([
          expect.objectContaining({ type, totalAmount: total, otherTaxes: [{ code, amount: withholding.amount }] }),
        ])
        expect(await schemaErrorsOf(book)).toEqual([])
      }
    },
  )

  test.each<[33 | 34, 15 | 33]>([
    [33, 15],
    [33, 33],
    [34, 15],
    [34, 33],
  ])('a sale line of a %i given by hand with a withholding under code %i adds up the same way', async (type, code) => {
    const { rate, amount } = withheld[code]
    const amounts = type === 34 ? { netAmount: 0, vatAmount: 0, exemptAmount: 100000 } : {}
    const total = chargedBy(type) - amount
    const given = line(type, { ...amounts, otherTaxes: [{ code, rate, amount }] })
    // With its total, it is held to it; without, it is written with it.
    for (const entry of [{ ...given, totalAmount: total }, given]) {
      const book = salesBook([entry], true)
      expect(book.totalMismatches).toEqual([])
      expect(book.entries[0].totalAmount).toBe(total)
      expect(book.periodTotals?.[0].totalAmount).toBe(total)
      expect(await schemaErrorsOf(book)).toEqual([])
    }
    // A segment of a book sent in parts adds it up the same way.
    const partial = createPurchaseSalesBook({
      cover: { ...saleCover, submission: 'partial', segmentNumber: 1 },
      entries: [given],
      strictTotals: true,
    })
    expect(partial.segmentTotals?.[0]).toMatchObject({ totalAmount: total, otherTaxes: [{ code, amount }] })
  })

  // `withholdVat` withholds the whole VAT of any type that carries one: the library works out code 15 and a total
  // without the VAT, as it does on a purchase invoice.
  test('an invoice whose totals the library works out withholding the whole VAT adds up on its sale line', async () => {
    const document = createDocument({
      type: 33,
      folio: 10,
      issueDate: '2026-10-15',
      issuer,
      receiver,
      items: [{ name: 'Madera', quantity: 1, unitPrice: 100000 }],
      withholdVat: true,
    })
    expect(document.header.totals).toMatchObject({ withholdings: [wholeVat], totalAmount: 100000 })
    const entry = saleLine(document)
    expect(entry).toMatchObject({ otherTaxes: [{ code: 15, rate: 19, amount: 19000 }], totalAmount: 100000 })
    const book = salesBook([entry], true)
    expect(book.totalMismatches).toEqual([])
    expect(await schemaErrorsOf(book)).toEqual([])
  })

  // Field 36 of the sales detail adds the "Retención anticipo": a line written that way is no longer the total of
  // its document.
  test('a sale line whose total adds the withholding is reported, and refused with strictTotals', () => {
    const entry = line(33, { otherTaxes: [{ code: 33, rate: 8, amount: 8000 }], totalAmount: 127000 })
    expect(salesBook([entry]).totalMismatches).toEqual([
      { index: 0, type: 33, folio: 7, expected: 111000, actual: 127000 },
    ])
    expect(() => salesBook([entry], true)).toThrow(
      expect.objectContaining({ code: 'BOOK_TOTAL_MISMATCH', details: { index: 0, expected: 111000, actual: 127000 } }),
    )
  })

  test.each(VAT_WITHHOLDINGS)(
    'a withholding of the VAT under code %i comes off the sale line of an invoice',
    (code) => {
      const entry = line(33, { otherTaxes: [{ code, rate: 8, amount: 8000 }] })
      expect(expectedBookEntryTotal(entry, 'sale')).toBe(111000)
      expect(expectedBookEntryTotal(entry, 'purchase')).toBe(111000)
    },
  )

  // On a type that takes none of the fields of validation 31, the withheld VAT has no place but the other taxes of the
  // line, and it comes off there: an invoice, an exempt invoice, paper or electronic, and every other type the book
  // takes.
  const keepingItInTheOtherTaxes = BOOK_DOCUMENT_TYPES.filter((type) => !TAKING_THE_FIELDS.includes(type))

  test('the types that keep the withheld VAT in the other taxes are every type of the book but those of validation 31', () => {
    expect(keepingItInTheOtherTaxes).toEqual([
      29, 30, 32, 33, 34, 35, 38, 39, 41, 48, 53, 101, 102, 105, 108, 109, 110, 175, 180, 185, 500, 501, 900, 901, 902,
      903, 904, 905, 906, 907, 909, 910, 911, 914, 918, 919, 920, 921, 922, 924,
    ])
  })

  // The exempt invoices, the exempt receipts and the tickets carry an exempt amount, as their validations ask (29, 47,
  // 49, 50); every other line its net and its VAT.
  test('a book with a line of each of those types, each with a withholding, adds up and validates', async () => {
    const exempt = [32, 34, 38, 41, 919, 924]
    const entries = keepingItInTheOtherTaxes.map((type, index) => ({
      ...line(type, exempt.includes(type) ? { netAmount: undefined, vatAmount: undefined, exemptAmount: 100000 } : {}),
      folio: index + 1,
      otherTaxes: [{ code: 33, rate: 8, amount: 8000 }],
    }))
    const book = salesBook(entries, true)
    expect(book.entries.map((entry) => entry.totalAmount)).toEqual(
      keepingItInTheOtherTaxes.map((type) => (exempt.includes(type) ? 92000 : 111000)),
    )
    expect(book.warnings).toBeUndefined()
    expect(await schemaErrorsOf(book)).toEqual([])
  })

  test.each(keepingItInTheOtherTaxes)('a code of withheld VAT comes off a sale line of a %i', (type) => {
    for (const { taxCode, rate, amount } of [wholeVat, timber])
      expect(expectedBookEntryTotal(line(type, { otherTaxes: [{ code: taxCode, rate, amount }] }), 'sale')).toBe(
        119000 - amount,
      )
  })

  test('beside another tax, without its rate and below zero, it comes off as the document takes it off', () => {
    const cases: readonly [readonly Withholding[], number][] = [
      [[timber, { taxCode: 24, rate: 31.5, amount: 5000 }], 116000],
      [[{ taxCode: 33, amount: 8000 }], 111000],
      [[{ ...timber, amount: -8000 }], 127000],
      [[timber, wholeVat], 92000],
    ]
    for (const [withholdings, total] of cases) {
      const document = byHand(33, withholdings, total)
      expect(document.header.totals.totalAmount).toBe(total)
      const book = salesBook([saleLine(document)], true)
      expect(book.totalMismatches).toEqual([])
      expect(book.entries[0].totalAmount).toBe(total)
    }
  })
})

// The table of codes gives a sale two withholdings, the VAT on gold (46, "Retención del 100% del IVA") and the tax of
// the newspaper vendors (53), on invoices and their notes (30, 33, 55, 56, 60, 61). Field 124 of Formato DTE 2.5 takes
// the VAT withheld off "en caso de facturas de compra" alone, so neither has a side of the total the format states,
// and `createDocument` takes totals given by hand beside either whatever their total.
describe('a withholding of a sale, on its sale line', () => {
  const sides = [
    ['added', 1],
    ['taken off', -1],
  ] as const
  const cases = ([33, 34, 43, 46, 56, 61] as const).flatMap((type) =>
    ([46, 53] as const).flatMap((code) => sides.map(([side, sign]) => [type, code, side, sign] as const)),
  )

  test.each(cases)(
    'the sale line of a %i with code %i %s holds the total of the document and adds up',
    async (type, code, _side, sign) => {
      const withholding = withheld[code]
      const total = chargedBy(type) + sign * withholding.amount
      const document = byHand(type, [withholding], total)
      expect(document.header.totals.totalAmount).toBe(total)
      const entry = saleLine(document)
      expect(entry).toMatchObject({
        otherTaxes: [{ code, rate: withholding.rate, amount: withholding.amount }],
        totalAmount: total,
      })
      const book = salesBook([entry], true)
      expect(book.totalMismatches).toEqual([])
      expect(book.periodTotals).toEqual([
        expect.objectContaining({ type, totalAmount: total, otherTaxes: [{ code, amount: withholding.amount }] }),
      ])
      expect(await schemaErrorsOf(book)).toEqual([])
    },
  )

  test.each([46, 53] as const)('a sale line given by hand with code %i holds either total', async (code) => {
    const { rate, amount } = withheld[code]
    const given = line(33, { otherTaxes: [{ code, rate, amount }] })
    for (const total of [119000 + amount, 119000 - amount]) {
      const book = salesBook([{ ...given, totalAmount: total }], true)
      expect(book.totalMismatches).toEqual([])
      expect(await schemaErrorsOf(book)).toEqual([])
      expect(salesBook([{ ...given, totalAmount: total }], false).totalMismatches).toEqual([])
    }
    // Without a total, it is written with the one that adds it, as before.
    expect(salesBook([given], true).entries[0].totalAmount).toBe(119000 + amount)
    // A total that is neither is reported against the one that adds it.
    expect(salesBook([{ ...given, totalAmount: 119000 }]).totalMismatches).toEqual([
      { index: 0, type: 33, folio: 7, expected: 119000 + amount, actual: 119000 },
    ])
    expect(() => salesBook([{ ...given, totalAmount: 119000 }], true)).toThrow(
      expect.objectContaining({
        code: 'BOOK_TOTAL_MISMATCH',
        details: { index: 0, expected: 119000 + amount, actual: 119000 },
      }),
    )
  })

  test('two withholdings of a sale are held both added or both taken off', () => {
    const given = line(33, {
      otherTaxes: [
        { code: 46, rate: 19, amount: 19000 },
        { code: 53, rate: 0.5, amount: 500 },
      ],
    })
    for (const total of [138500, 99500])
      expect(salesBook([{ ...given, totalAmount: total }], true).totalMismatches).toEqual([])
    for (const total of [137500, 100500])
      expect(salesBook([{ ...given, totalAmount: total }]).totalMismatches).toEqual([
        { index: 0, type: 33, folio: 7, expected: 138500, actual: total },
      ])
  })

  test('beside a withholding of the VAT, which comes off, it is held either way', () => {
    for (const total of [100500, 99500]) {
      const document = byHand(33, [wholeVat, vendors], total)
      const book = salesBook([saleLine(document)], true)
      expect(book.totalMismatches).toEqual([])
      expect(book.entries[0].totalAmount).toBe(total)
    }
  })

  test('a credit note negated holds its total either way', () => {
    for (const total of [119500, 118500]) {
      const note = byHand(61, [vendors], total)
      const entry = bookEntryFromDocument(note, { bookRut: ISSUER_RUT, operation: 'sale', creditNoteSign: 'negative' })
      expect(entry).toMatchObject({ otherTaxes: [{ code: 53, rate: 0.5, amount: -500 }], totalAmount: -total })
      expect(salesBook([entry], true).totalMismatches).toEqual([])
    }
  })
})
