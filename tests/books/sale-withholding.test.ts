import { expectedBookEntryTotal } from '../../src/books/entry'
import { bookEntryFromDocument } from '../../src/books/from-document'
import { createPurchaseSalesBook, signPurchaseSalesBook } from '../../src/books/purchase-sales'
import { ADDITIONAL_TAXES, type AdditionalTaxCode } from '../../src/catalogs/additional-taxes'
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
      for (const { taxCode, rate, amount } of [wholeVat, timber])
        expect(expectedBookEntryTotal(line(type, { otherTaxes: [{ code: taxCode, rate, amount }] }), 'sale')).toBe(
          119000 + amount,
        )
    },
  )

  // Code 60, the tax withheld on a starting invoice (29), comes off both sides.
  test('the tax withheld on a starting invoice (60) comes off a sale line and a purchase line', () => {
    const starting = line(29, { otherTaxes: [{ code: 60, rate: 10, amount: 10000 }] })
    expect(expectedBookEntryTotal(starting, 'sale')).toBe(109000)
    expect(expectedBookEntryTotal(starting, 'purchase')).toBe(109000)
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
