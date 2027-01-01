import { createFolioConsumption } from '../../src/books/folio-consumption'
import {
  bookEntryFromDocument,
  folioConsumptionEntryFromDocument,
  guideEntryFromDocument,
} from '../../src/books/from-document'
import { createGuideBook } from '../../src/books/guide'
import { createPurchaseSalesBook, signPurchaseSalesBook } from '../../src/books/purchase-sales'
import { FOREIGN_RECEIVER_RUT } from '../../src/catalogs/codes'
import { createDocument } from '../../src/document/create'
import { verifyReceivedDocuments } from '../../src/document/verify-received'
import type { BookEntryInput, BookTotals } from '../../src/model/book'
import type { Document, DocumentInput, Withholding } from '../../src/model/document'
import { certificate, guideCover, reportCover, saleCover, purchaseCover, SUPPLIER_RUT } from '../support/book-fixtures'
import { FIXED_NOW, ISSUER_RUT, RECEIVER_RUT } from '../support/fixtures'
import { validateAgainstXsd } from '../support/xsd'
import { parseXml } from '../../src/xml/parse'
import { resignedDocument } from '../support/assignment-fixtures'
import { invoice as printed } from '../support/printed-fixtures'

const issuer = {
  rut: ISSUER_RUT,
  businessName: 'Comercial Andina SpA',
  businessActivity: 'Software',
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
const base: DocumentInput = {
  type: 33,
  folio: 10,
  issueDate: '2026-10-15',
  issuer,
  receiver,
  items: [{ name: 'Plan anual', quantity: 2, unitPrice: 50000 }],
}
const sale = { bookRut: ISSUER_RUT, operation: 'sale' } as const
const expectCodeOf = (run: () => unknown, code: string): void => {
  expect(run).toThrow(expect.objectContaining({ code }))
}
const purchase = { bookRut: RECEIVER_RUT, operation: 'purchase' } as const

describe('bookEntryFromDocument', () => {
  test('on a sale, the counterparty is the receiver', () => {
    expect(bookEntryFromDocument(createDocument(base), sale)).toEqual({
      type: 33,
      folio: 10,
      taxRate: 19,
      date: '2026-10-15',
      counterpartyRut: RECEIVER_RUT,
      counterpartyName: 'Comercializadora Rapel Ltda',
      netAmount: 100000,
      vatAmount: 19000,
      totalAmount: 119000,
    })
  })

  test('on a purchase received, the counterparty is the issuer', () => {
    expect(bookEntryFromDocument(createDocument(base), purchase)).toMatchObject({
      counterpartyRut: ISSUER_RUT,
      counterpartyName: 'Comercial Andina SpA',
    })
  })

  // `ReceivedDocument.xml` writes a U+0085 and a U+2028 as references, which `parseXml` keeps as they are written.
  test.each([
    ['NEL', '\u0085', 'BazarSur'],
    ['LS', '\u2028', 'Bazar Sur'],
  ])('a name with a %s reads the same from a received file and from its document’s xml', (_label, character, name) => {
    const signed = resignedDocument(printed.xml, (xml) =>
      xml.replace(/<RznSoc>[^<]*</, `<RznSoc>Bazar${character}Sur<`),
    )
    const [received] = verifyReceivedDocuments(signed).documents
    const issued = createDocument(base)
    const counterparty = (xml: string) => {
      const { RznSoc } = (parseXml(xml) as { DTE: { Documento: { Encabezado: { Emisor: { RznSoc: string } } } } }).DTE
        .Documento.Encabezado.Emisor
      const issuer = { ...issued.header.issuer, businessName: RznSoc }
      const document = { ...issued, header: { ...issued.header, issuer } }
      return bookEntryFromDocument(document, purchase).counterpartyName
    }
    expect(counterparty(signed)).toBe(name)
    expect(counterparty(received.xml)).toBe(name)
  })

  test('a purchase invoice issued by the book owner points to the supplier, with the withheld VAT', () => {
    const document = createDocument({
      ...base,
      type: 46,
      receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
    })
    const issued = bookEntryFromDocument(document, { bookRut: ISSUER_RUT, operation: 'purchase' })
    expect(issued).toMatchObject({
      counterpartyRut: SUPPLIER_RUT,
      netAmount: 100000,
      vatAmount: 19000,
      otherTaxes: [{ code: 15, rate: 19, amount: 19000 }],
      totalAmount: 100000,
    })
    // `IVARetTotal` is a field of the sales detail: the purchase line of who issued the invoice does not carry it.
    expect(issued.totalVatWithheld).toBeUndefined()
    expect(createPurchaseSalesBook({ cover: purchaseCover, entries: [issued] }).totalMismatches).toEqual([])
  })

  test('the supplier who receives a purchase invoice reports the withheld VAT in the field of the sales detail', () => {
    const document = createDocument({
      ...base,
      type: 46,
      receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
    })
    const received = bookEntryFromDocument(document, { bookRut: SUPPLIER_RUT, operation: 'sale' })
    expect(received).toMatchObject({ counterpartyRut: ISSUER_RUT, totalVatWithheld: 19000, totalAmount: 100000 })
    expect(received.otherTaxes).toBeUndefined()
    expect(
      createPurchaseSalesBook({ cover: { ...saleCover, issuerRut: SUPPLIER_RUT }, entries: [received] })
        .totalMismatches,
    ).toEqual([])
  })

  test('on a sale line every withholding of VAT takes a field of the sales detail, and none stays in the other taxes', () => {
    const invoice = (withholdings: readonly Withholding[], totalAmount: number) =>
      createDocument({
        ...base,
        type: 46,
        receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
        totals: { netAmount: 100000, vatRate: 19, vatAmount: 19000, withholdings, totalAmount },
      })
    const supplierBook = { bookRut: SUPPLIER_RUT, operation: 'sale' } as const
    const cover = { ...saleCover, issuerRut: SUPPLIER_RUT }

    // Timber (code 33) withholds 8 points of the 19: the supplier is paid the total less that part.
    const partial = invoice([{ taxCode: 33, rate: 8, amount: 8000 }], 111000)
    const received = bookEntryFromDocument(partial, supplierBook)
    expect(received).toMatchObject({ partialVatWithheld: 8000, totalAmount: 111000 })
    expect(received.otherTaxes).toBeUndefined()
    expect(received.totalVatWithheld).toBeUndefined()
    expect(createPurchaseSalesBook({ cover, entries: [received] }).totalMismatches).toEqual([])

    // Who issued it reports the same withholding under its code, and both books add up.
    const issued = bookEntryFromDocument(partial, { bookRut: ISSUER_RUT, operation: 'purchase' })
    expect(issued).toMatchObject({ otherTaxes: [{ code: 33, rate: 8, amount: 8000 }], totalAmount: 111000 })
    expect(issued.partialVatWithheld).toBeUndefined()
    expect(createPurchaseSalesBook({ cover: purchaseCover, entries: [issued] }).totalMismatches).toEqual([])

    // The whole VAT withheld under a code by product is a whole withholding all the same.
    const whole = bookEntryFromDocument(invoice([{ taxCode: 39, rate: 19, amount: 19000 }], 100000), supplierBook)
    expect(whole).toMatchObject({ totalVatWithheld: 19000, totalAmount: 100000 })
    expect(whole.partialVatWithheld).toBeUndefined()
    expect(whole.otherTaxes).toBeUndefined()
    expect(createPurchaseSalesBook({ cover, entries: [whole] }).totalMismatches).toEqual([])

    // A tax that withholds no VAT stays in the other taxes beside it.
    const mixed = bookEntryFromDocument(
      invoice(
        [
          { taxCode: 33, rate: 8, amount: 8000 },
          { taxCode: 24, rate: 31.5, amount: 500 },
        ],
        111500,
      ),
      supplierBook,
    )
    expect(mixed).toMatchObject({ partialVatWithheld: 8000, otherTaxes: [{ code: 24, rate: 31.5, amount: 500 }] })
    expect(createPurchaseSalesBook({ cover, entries: [mixed] }).totalMismatches).toEqual([])

    // A document read with no rate of the tax is measured against the rate in force.
    const { header } = invoice([{ taxCode: 39, rate: 19, amount: 19000 }], 100000)
    const bare = { ...partial, header: { ...header, totals: { ...header.totals, vatRate: undefined } } }
    expect(bookEntryFromDocument(bare, supplierBook)).toMatchObject({ totalVatWithheld: 19000 })
  })

  test('the book RUT is compared normalized', () => {
    expect(
      bookEntryFromDocument(createDocument(base), { bookRut: '76.543.210-3', operation: 'sale' }).counterpartyRut,
    ).toBe(RECEIVER_RUT)
  })

  test('a long name is truncated, because the document admits more than the book', () => {
    const document = createDocument({ ...base, receiver: { ...receiver, businessName: 'N'.repeat(80) } })
    expect(bookEntryFromDocument(document, sale).counterpartyName).toBe('N'.repeat(50))
  })

  test('other withholdings, third-party VAT, commissions and the rest of the totals travel', () => {
    const document = createDocument({
      ...base,
      type: 43,
      items: [{ name: 'Liquidación', unitPrice: 100, settledDocumentType: '33' }],
      totals: {
        netAmount: 100,
        vatRate: 19,
        vatAmount: 19,
        ownVatAmount: 9,
        thirdPartyVatAmount: 10,
        withholdings: [{ taxCode: 24, rate: 31.5, amount: 5 }],
        commissions: { netValue: 1, exemptValue: 2, vatValue: 3 },
        totalAmount: 118,
        periodAmount: 118,
      },
    })
    expect(bookEntryFromDocument(document, sale)).toMatchObject({
      ownVatAmount: 9,
      thirdPartyVatAmount: 10,
      otherTaxes: [{ code: 24, rate: 31.5, amount: 5 }],
      settlement: { issuerRut: ISSUER_RUT, netValue: 1, exemptValue: 2, vatValue: 3 },
      periodAmount: 118,
    })
    // A settlement invoice has no non-billable amount in its totals, so an invoice carries this one.
    const invoice = createDocument({
      ...base,
      totals: { netAmount: 100, vatRate: 19, vatAmount: 19, totalAmount: 119, nonBillableAmount: 7 },
    })
    expect(bookEntryFromDocument(invoice, sale)).toMatchObject({ nonBillableAmount: 7 })
  })

  test('a settlement invoice whose totals are worked out carries the sums of its commissions', () => {
    const document = createDocument({
      ...base,
      type: 43,
      items: [{ name: 'Liquidación', unitPrice: 10000, settledDocumentType: '33' }],
      commissions: [
        { kind: 'commission', description: 'Comisión', netValue: 1000 },
        { kind: 'otherCharge', description: 'Flete', exemptValue: 500 },
      ],
    })
    expect(bookEntryFromDocument(document, sale)).toMatchObject({
      netAmount: 10000,
      vatAmount: 1900,
      settlement: { issuerRut: ISSUER_RUT, netValue: 1000, exemptValue: 500, vatValue: 190 },
      totalAmount: 10210,
    })
  })

  test('zero amounts stay absent', () => {
    const entry = bookEntryFromDocument(
      createDocument({ ...base, type: 34, items: [{ name: 'Curso', unitPrice: 500 }] }),
      purchase,
    )
    expect(entry).toMatchObject({ exemptAmount: 500, totalAmount: 500 })
    expect(entry).not.toHaveProperty('netAmount')
    expect(entry).not.toHaveProperty('vatAmount')
  })

  // The format's field 37 of the sales detail: "IVA no retenido= Monto IVA -IVA retenido parcial- IVA Retenido Total".
  // The SII's validation 37 holds the VAT of a sale line to the three together when one of them is above zero.
  test('a sale line whose VAT was withheld in part carries the VAT that was not, and the book is told nothing', () => {
    const invoice = (withholdings: readonly Withholding[], totalAmount: number) =>
      createDocument({
        ...base,
        type: 46,
        receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
        totals: { netAmount: 100000, vatRate: 19, vatAmount: 19000, withholdings, totalAmount },
      })
    const supplierBook = { bookRut: SUPPLIER_RUT, operation: 'sale' } as const
    const told = (entry: ReturnType<typeof bookEntryFromDocument>) =>
      createPurchaseSalesBook({ cover: { ...saleCover, issuerRut: SUPPLIER_RUT }, entries: [entry] }).warnings

    const timber = invoice([{ taxCode: 33, rate: 8, amount: 8000 }], 111000)
    const partial = bookEntryFromDocument(timber, supplierBook)
    expect(partial).toMatchObject({ vatAmount: 19000, partialVatWithheld: 8000, vatNotWithheld: 11000 })
    expect(told(partial)).toBeUndefined()

    // Two withholdings by product leave what neither took.
    const two = bookEntryFromDocument(
      invoice(
        [
          { taxCode: 33, rate: 8, amount: 8000 },
          { taxCode: 34, rate: 4, amount: 4000 },
        ],
        107000,
      ),
      supplierBook,
    )
    expect(two).toMatchObject({ partialVatWithheld: 12000, vatNotWithheld: 7000 })
    expect(told(two)).toBeUndefined()

    // More withheld than the VAT, as totals given by hand may bring it, leaves nothing to write either.
    const over = invoice(
      [
        { taxCode: 33, rate: 8, amount: 8000 },
        { taxCode: 34, rate: 4, amount: 12000 },
      ],
      99000,
    )
    expect('vatNotWithheld' in bookEntryFromDocument(over, supplierBook)).toBe(false)

    // The whole VAT withheld leaves nothing, and nothing is written.
    const whole = bookEntryFromDocument(invoice([{ taxCode: 15, rate: 19, amount: 19000 }], 100000), supplierBook)
    expect(whole).toMatchObject({ totalVatWithheld: 19000 })
    expect('vatNotWithheld' in whole).toBe(false)
    expect(told(whole)).toBeUndefined()

    // A purchase line carries the withholding under its code, and the same VAT not withheld (field 26 of the purchase
    // detail).
    expect(bookEntryFromDocument(timber, { bookRut: ISSUER_RUT, operation: 'purchase' })).toMatchObject({
      otherTaxes: [{ code: 33, rate: 8, amount: 8000 }],
      vatNotWithheld: 11000,
    })
    // A document that withholds nothing carries none either.
    expect('vatNotWithheld' in bookEntryFromDocument(createDocument(base), sale)).toBe(false)
  })

  // Formato DTE 2.5, field 118: the document carries "IVA - IVA Retenido por producto"; the format of the books, field
  // 37 of the sales detail: "IVA no retenido= Monto IVA -IVA retenido parcial- IVA Retenido Total".
  test.each([46, 56, 61] as const)(
    'a %i the library works out, its sale line and its purchase line carry one VAT not withheld',
    (type) => {
      const document = createDocument({
        ...base,
        type,
        receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
        items: [
          { name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] },
          { name: 'Novillo', quantity: 2, unitPrice: 50000, additionalTaxCodes: [32] },
          { name: 'Flete', unitPrice: 5000 },
        ],
        withholdVat: false,
        references: type === 46 ? undefined : [{ documentType: 46, folio: 7, date: '2026-10-01', code: 3 }],
      })
      const entry = bookEntryFromDocument(document, { bookRut: SUPPLIER_RUT, operation: 'sale' })
      // 19 % of 115.000 is 21.850; 4 % of 10.000 is 400, and 8 % of 100.000 is 8.000.
      expect(document.header.totals).toMatchObject({ vatAmount: 21850, vatNotWithheld: 13450, totalAmount: 128450 })
      expect(entry).toMatchObject({ vatAmount: 21850, partialVatWithheld: 8400, vatNotWithheld: 13450 })
      expect(entry.vatNotWithheld).toBe(document.header.totals.vatNotWithheld)
      // The purchase line of the one who issued it carries the withholdings among its other taxes and the same VAT not
      // withheld (`IVANoRetenido`, field 26 of the purchase detail of the format of the books, page 37).
      const bought = bookEntryFromDocument(document, { bookRut: document.header.issuer.rut, operation: 'purchase' })
      expect(bought.vatNotWithheld).toBe(13450)
      expect(bought.otherTaxes).toEqual([
        { code: 34, rate: 4, amount: 400 },
        { code: 32, rate: 8, amount: 8000 },
      ])
      const book = createPurchaseSalesBook({ cover: { ...saleCover, issuerRut: SUPPLIER_RUT }, entries: [entry] })
      expect(book.warnings).toBeUndefined()
      expect(book.totalMismatches).toEqual([])
    },
  )

  test('a purchase invoice that withholds the whole VAT carries none, and neither does its sale line', () => {
    const document = createDocument({
      ...base,
      type: 46,
      receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
    })
    const entry = bookEntryFromDocument(document, { bookRut: SUPPLIER_RUT, operation: 'sale' })
    expect('vatNotWithheld' in document.header.totals).toBe(false)
    expect(entry).toMatchObject({ vatAmount: 19000, totalVatWithheld: 19000 })
    expect('vatNotWithheld' in entry).toBe(false)
  })

  // "Formato de Información Electrónica de Compras y Ventas" 3.0, field 26 of the purchase detail (page 37):
  // `IVANoRetenido`, "Corresponde a la diferencia entre el IVA total y el IVA Retenido parcial. Se usa sólo en Facturas
  // de Compra emitidas y Notas de Crédito y Débito asociadas", conditional, and outside the total of field 25. The SII's
  // "Ejemplos de Registro de la Información de Compras" 3.1, section 2.2 (page 7), books a purchase invoice issued with
  // a net amount of 100.000, a VAT of 19.000 and 10 % withheld under code 36 with "9.000" of VAT not withheld and a
  // total of 109.000; section 2.1 (page 6), one that withholds the whole VAT, with no VAT not withheld.
  describe('the VAT not withheld of a purchase line', () => {
    const supplier = { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' }
    const issued = { bookRut: ISSUER_RUT, operation: 'purchase' } as const
    const supplierBook = { bookRut: SUPPLIER_RUT, operation: 'sale' } as const
    const issuedCover = { cover: purchaseCover }
    const refused = expect.objectContaining({ code: 'INVALID_OPTION', details: { field: 'creditNoteSign' } })
    const byHand = (
      withholdings: readonly Withholding[],
      totalAmount: number,
      more: Partial<NonNullable<DocumentInput['totals']>> = {},
      type: 46 | 56 | 61 = 46,
    ) =>
      createDocument({
        ...base,
        type,
        receiver: supplier,
        references: type === 46 ? undefined : [{ documentType: 46, folio: 7, date: '2026-10-01', code: 3 }],
        totals: { netAmount: 100000, vatRate: 19, vatAmount: 19000, withholdings, totalAmount, ...more },
      })
    const fromLines = (type: 46 | 56 | 61, items: DocumentInput['items']) =>
      createDocument({
        ...base,
        type,
        receiver: supplier,
        items,
        withholdVat: false,
        references: type === 46 ? undefined : [{ documentType: 46, folio: 7, date: '2026-10-01', code: 3 }],
      })
    const rice = fromLines(46, [{ name: 'Arroz', quantity: 1, unitPrice: 100000, additionalTaxCodes: [36] }])
    const timber = (type: 46 | 56 | 61) =>
      fromLines(type, [{ name: 'Madera', quantity: 1, unitPrice: 100000, additionalTaxCodes: [33] }])
    const wheatAndCattle = fromLines(46, [
      { name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] },
      { name: 'Novillo', quantity: 2, unitPrice: 50000, additionalTaxCodes: [32] },
    ])

    test("a purchase invoice issued with part of its VAT withheld is booked as the SII's example books it", () => {
      expect(rice.header.totals).toMatchObject({
        netAmount: 100000,
        vatAmount: 19000,
        withholdings: [{ taxCode: 36, rate: 10, amount: 10000 }],
        vatNotWithheld: 9000,
        totalAmount: 109000,
      })
      const entry = bookEntryFromDocument(rice, issued)
      expect(entry).toEqual({
        type: 46,
        folio: 10,
        taxRate: 19,
        date: '2026-10-15',
        counterpartyRut: SUPPLIER_RUT,
        counterpartyName: 'Hortalizas del Maule Ltda',
        netAmount: 100000,
        vatAmount: 19000,
        otherTaxes: [{ code: 36, rate: 10, amount: 10000 }],
        totalAmount: 109000,
        vatNotWithheld: 9000,
      })
      // It stays out of the total (field 25), and the book adds it up by type (`TotIVANoRetenido`, field 26 of the
      // summary of the period, page 34).
      const book = createPurchaseSalesBook({ ...issuedCover, entries: [entry] })
      expect(book.totalMismatches).toEqual([])
      expect(book.warnings).toBeUndefined()
      expect(book.entries[0]).toMatchObject({ totalAmount: 109000, vatNotWithheld: 9000 })
      expect(book.periodTotals).toEqual([
        {
          type: 46,
          documentCount: 1,
          exemptAmount: 0,
          netAmount: 100000,
          vatAmount: 19000,
          otherTaxes: [{ code: 36, amount: 10000 }],
          totalAmount: 109000,
          vatNotWithheld: 9000,
        },
      ])
    })

    // Formato DTE 2.5, field 118: "IVA - IVA Retenido por producto"; field 37 of the sales detail: "Monto IVA -IVA
    // retenido parcial- IVA Retenido Total"; field 26 of the purchase detail: "la diferencia entre el IVA total y el
    // IVA Retenido parcial".
    test.each<[string, Document, number]>([
      ["the SII's example, code 36 at 10 %", rice, 9000],
      ['a purchase invoice with two codes, 34 and 32', wheatAndCattle, 12500],
      ['a debit note of a purchase invoice (56)', timber(56), 11000],
      ['a credit note of a purchase invoice (61)', timber(61), 11000],
      [
        'totals given by hand with it',
        byHand([{ taxCode: 36, rate: 10, amount: 10000 }], 109000, { vatNotWithheld: 9000 }),
        9000,
      ],
    ])(
      '%s carries one VAT not withheld in the document, its sale line and its purchase line',
      (_, document, amount) => {
        expect(document.header.totals.vatNotWithheld).toBe(amount)
        expect(document.warnings).toBeUndefined()
        expect(bookEntryFromDocument(document, supplierBook).vatNotWithheld).toBe(amount)
        expect(bookEntryFromDocument(document, issued).vatNotWithheld).toBe(amount)
      },
    )

    test.each<[string, readonly Withholding[], number, number | undefined]>([
      ['code 49, which withholds nothing, leaves the whole VAT', [{ taxCode: 49, amount: 0 }], 119000, 19000],
      ['code 15, the whole VAT withheld, leaves none', [{ taxCode: 15, rate: 19, amount: 19000 }], 100000, undefined],
      [
        'a code by product at the rate of the VAT leaves none',
        [{ taxCode: 30, rate: 19, amount: 19000 }],
        100000,
        undefined,
      ],
      [
        'two codes leave what neither took',
        [
          { taxCode: 33, rate: 8, amount: 8000 },
          { taxCode: 34, rate: 4, amount: 4000 },
        ],
        107000,
        7000,
      ],
      [
        'more withheld than the VAT leaves none',
        [
          { taxCode: 33, rate: 8, amount: 8000 },
          { taxCode: 34, rate: 4, amount: 12000 },
        ],
        99000,
        undefined,
      ],
      [
        'a withholding of a sale (46) is none of the VAT of a purchase',
        [{ taxCode: 46, rate: 19, amount: 19000 }],
        100000,
        undefined,
      ],
      [
        'a withholding of a sale (53) is none of the VAT of a purchase',
        [{ taxCode: 53, rate: 0.5, amount: 500 }],
        118500,
        undefined,
      ],
      [
        'a withholding of a sale beside one of a purchase is not taken off',
        [
          { taxCode: 33, rate: 8, amount: 8000 },
          { taxCode: 46, rate: 1, amount: 1000 },
        ],
        110000,
        11000,
      ],
    ])('%s, on the purchase line as on the sale line', (_, withholdings, totalAmount, amount) => {
      const document = byHand(withholdings, totalAmount)
      const entry = bookEntryFromDocument(document, issued)
      expect(entry.vatNotWithheld).toBe(amount)
      expect('vatNotWithheld' in entry).toBe(amount !== undefined)
      // The withholdings stay among its other taxes, and its total is the document's, as before.
      expect(entry.otherTaxes).toEqual(
        withholdings.map(({ taxCode, rate, amount: withheld }) =>
          rate === undefined ? { code: taxCode, amount: withheld } : { code: taxCode, rate, amount: withheld },
        ),
      )
      expect(entry.totalAmount).toBe(totalAmount)
      expect(bookEntryFromDocument(document, supplierBook).vatNotWithheld).toBe(amount)
    })

    // The line works it out from the VAT and the withholdings, as the sale line does, whatever the totals carry.
    test('totals given by hand with no VAT not withheld, or another one, give the line what the withholdings leave', () => {
      const withholdings = [{ taxCode: 36, rate: 10, amount: 10000 }]
      const without = byHand(withholdings, 109000)
      expect('vatNotWithheld' in without.header.totals).toBe(false)
      expect(without.warnings).toEqual([{ rule: 'vatNotWithheld', field: 'totals.vatNotWithheld' }])
      expect(bookEntryFromDocument(without, issued).vatNotWithheld).toBe(9000)
      const other = byHand(withholdings, 109000, { vatNotWithheld: 5000 })
      expect(other.header.totals.vatNotWithheld).toBe(5000)
      expect(other.warnings).toEqual([{ rule: 'vatNotWithheld', field: 'totals.vatNotWithheld' }])
      expect(bookEntryFromDocument(other, issued).vatNotWithheld).toBe(9000)
      expect(bookEntryFromDocument(other, supplierBook).vatNotWithheld).toBe(9000)
      // Code 49 given with the whole VAT or without it, both taken by the document, books the whole VAT.
      for (const more of [{}, { vatNotWithheld: 19000 }]) {
        const unwithheld = byHand([{ taxCode: 49, amount: 0 }], 119000, more)
        expect(unwithheld.warnings).toBeUndefined()
        expect(bookEntryFromDocument(unwithheld, issued).vatNotWithheld).toBe(19000)
      }
    })

    test('a document without VAT, or without a withholding of a purchase, carries none', () => {
      const exempt = createDocument({
        ...base,
        type: 46,
        receiver: supplier,
        items: [{ name: 'Curso', unitPrice: 1000, exempt: true }],
        totals: { exemptAmount: 1000, withholdings: [{ taxCode: 49, amount: 0 }], totalAmount: 1000 },
      })
      const entry = bookEntryFromDocument(exempt, issued)
      expect(entry).toMatchObject({ exemptAmount: 1000, otherTaxes: [{ code: 49, amount: 0 }], totalAmount: 1000 })
      expect('vatNotWithheld' in entry).toBe(false)
      expect('vatNotWithheld' in bookEntryFromDocument(byHand([], 119000), issued)).toBe(false)
    })

    // Beside a withholding of a sale, or a code whose side of the total the table does not give, the document holds
    // nothing, so one given by hand that is not what the withholdings of a purchase leave is kept without a word. Both
    // lines write what they leave.
    test.each<[string, Withholding, number]>([
      ['a withholding of a sale (46)', { taxCode: 46, rate: 1, amount: 1000 }, 110000],
      ['code 40, which the table does not give', { taxCode: 40, rate: 1, amount: 1000 }, 112000],
      ['code 16, which the table does not give', { taxCode: 16, rate: 1, amount: 1000 }, 112000],
    ])('beside %s, another one given by hand is not told, and both lines write the formula', (_, other, total) => {
      const document = byHand([{ taxCode: 33, rate: 8, amount: 8000 }, other], total, { vatNotWithheld: 5000 })
      expect(document.header.totals.vatNotWithheld).toBe(5000)
      expect(document.warnings).toBeUndefined()
      expect(bookEntryFromDocument(document, issued).vatNotWithheld).toBe(11000)
      expect(bookEntryFromDocument(document, supplierBook).vatNotWithheld).toBe(11000)
    })

    // `OtrosImp` takes a withholding without its rate (`TasaImp` is optional there), and the amount it takes off needs
    // none; the sale line must tell it whole or partial, and refuses it.
    test('a withholding without its rate is taken off on the purchase line, and refused on the sale line', () => {
      const document = byHand([{ taxCode: 33, amount: 8000 }], 111000)
      expect(bookEntryFromDocument(document, issued)).toMatchObject({
        otherTaxes: [{ code: 33, amount: 8000 }],
        totalAmount: 111000,
        vatNotWithheld: 11000,
      })
      expect(() => bookEntryFromDocument(document, supplierBook)).toThrow(
        expect.objectContaining({ code: 'MISSING_FIELD', details: { field: 'totals.withholdings', taxCode: 33 } }),
      )
    })

    // A withholding below zero, which totals given by hand may carry, leaves more than the VAT, on both lines. The
    // purchase line keeps it in `OtrosImp`, whose `MntImp` is a `ValorType`, and its book builds, signs and validates
    // without a word; the sales book refuses the sale line's `IVARetParcial`, a `MontoType`, below zero.
    test('a withholding below zero leaves more than the VAT, and the purchase book builds where the sales book does not', async () => {
      const document = byHand([{ taxCode: 33, rate: 8, amount: -8000 }], 127000)
      expect(document.warnings).toEqual([{ rule: 'vatNotWithheld', field: 'totals.vatNotWithheld' }])
      const entry = bookEntryFromDocument(document, issued)
      expect(entry).toMatchObject({
        vatAmount: 19000,
        otherTaxes: [{ code: 33, rate: 8, amount: -8000 }],
        totalAmount: 127000,
        vatNotWithheld: 27000,
      })
      const book = createPurchaseSalesBook({ ...issuedCover, entries: [entry] })
      expect(book.totalMismatches).toEqual([])
      expect(book.warnings).toBeUndefined()
      const { xml } = signPurchaseSalesBook(book, certificate)
      expect(xml).toContain('<MntIVA>19000</MntIVA>')
      expect(xml).toContain('<IVANoRetenido>27000</IVANoRetenido>')
      expect(await validateAgainstXsd(xml, 'LibroCV')).toEqual([])
      const sold = bookEntryFromDocument(document, supplierBook)
      expect(sold).toMatchObject({ partialVatWithheld: -8000, vatNotWithheld: 27000 })
      expect(() =>
        createPurchaseSalesBook({ cover: { ...saleCover, issuerRut: SUPPLIER_RUT }, entries: [sold] }),
      ).toThrow(expect.objectContaining({ code: 'INVALID_AMOUNT', details: { field: 'partialVatWithheld', index: 0 } }))
    })

    // The totals of a period, kept and passed back as `previousTotals`, carry the VAT not withheld only from the books
    // that wrote it. Kept from a book whose purchase line did not carry it, an adjustment that removes or corrects such
    // a line takes off what they never added, and `TotIVANoRetenido` of the summary of the period, a `MontoType` of
    // `LibroCV_v10.xsd`, would fall below zero (-11 000 removed, -5 500 corrected): the book is refused. Kept with it,
    // or built again, they build, and the removal alone leaves the row at zero.
    test('totals kept without it refuse an adjustment that takes it below zero, and kept with it build', async () => {
      const adjustment = { cover: { ...purchaseCover, submission: 'adjustment' as const } }
      const kept = {
        type: 46,
        documentCount: 1,
        exemptAmount: 0,
        netAmount: 100000,
        vatAmount: 19000,
        otherTaxes: [{ code: 33, amount: 8000 }],
        totalAmount: 111000,
      }
      const now = createPurchaseSalesBook({ ...issuedCover, entries: [bookEntryFromDocument(timber(46), issued)] })
      expect(now.periodTotals).toEqual([{ ...kept, vatNotWithheld: 11000 }])
      const removed = { ...bookEntryFromDocument(timber(46), issued), adjustment: 'remove' as const }
      const halved = fromLines(46, [{ name: 'Madera', quantity: 1, unitPrice: 50000, additionalTaxCodes: [33] }])
      const added = { ...bookEntryFromDocument(halved, issued), adjustment: 'add' as const }
      expect([removed.vatNotWithheld, added.vatNotWithheld]).toEqual([11000, 5500])
      const adjusted = (previous: BookTotals, entries: readonly BookEntryInput[]) => {
        const book = createPurchaseSalesBook({ ...adjustment, entries, previousTotals: [previous] })
        return { row: book.periodTotals?.[0], xml: signPurchaseSalesBook(book, certificate).xml }
      }
      for (const [entries, actual, withIt] of [
        [[removed], -11000, 0],
        [[removed, added], -5500, 5500],
      ] as const) {
        expect(() => adjusted(kept, entries)).toThrow(
          expect.objectContaining({ code: 'INVALID_AMOUNT', details: { field: 'vatNotWithheld', type: 46, actual } }),
        )
        const whole = adjusted({ ...kept, vatNotWithheld: 11000 }, entries)
        expect(whole.row?.vatNotWithheld).toBe(withIt)
        expect(await validateAgainstXsd(whole.xml, 'LibroCV')).toEqual([])
      }
      const zero = adjusted({ ...kept, vatNotWithheld: 11000 }, [removed])
      expect(zero.row).toEqual({
        type: 46,
        documentCount: 0,
        exemptAmount: 0,
        netAmount: 0,
        vatAmount: 0,
        otherTaxes: [{ code: 33, amount: 0 }],
        totalAmount: 0,
        vatNotWithheld: 0,
      })
      const period = zero.xml.slice(zero.xml.indexOf('<ResumenPeriodo>'), zero.xml.indexOf('</ResumenPeriodo>'))
      expect(period).toContain('<TotDoc>0</TotDoc>')
      expect(period).not.toContain('<TotIVANoRetenido>')
      // With no totals kept at all, the count of documents is the first total below zero: -1.
      expect(() => createPurchaseSalesBook({ ...adjustment, entries: [removed] })).toThrow(
        expect.objectContaining({ code: 'INVALID_AMOUNT', details: { field: 'documentCount', type: 46, actual: -1 } }),
      )
    })

    // The field is "sólo en Facturas de Compra emitidas y Notas de Crédito y Débito asociadas": a purchase invoice,
    // paper or electronic, and the debit and credit notes of the purchase book (45, 46, 55, 56, 60, 61). The line is
    // read off the totals of a document, whatever built it: the type is all that changes here.
    const typed = (type: number): Document => {
      const { header } = byHand([{ taxCode: 33, rate: 8, amount: 8000 }], 111000)
      return { ...createDocument(base), header: { ...header, type } } as Document
    }

    test.each([45, 46, 55, 56, 60, 61])('a purchase line of a document of type %i carries it', (type) => {
      expect(bookEntryFromDocument(typed(type), issued)).toMatchObject({
        type,
        otherTaxes: [{ code: 33, rate: 8, amount: 8000 }],
        totalAmount: 111000,
        vatNotWithheld: 11000,
      })
    })

    // The codes the sale line books in `IVARetTotal` and `IVARetParcial` (the format's table 7 of withheld VAT).
    test.each([15, 30, 31, 32, 33, 34, 36, 37, 38, 39, 41, 47, 48, 49, 301, 321, 331, 341, 361, 371, 481])(
      'a withholding of the VAT by code %i is taken off on the purchase line as on the sale line',
      (taxCode) => {
        const document = byHand([{ taxCode, rate: 8, amount: 8000 }], 111000)
        expect(bookEntryFromDocument(document, issued)).toMatchObject({
          otherTaxes: [{ code: taxCode, rate: 8, amount: 8000 }],
          vatNotWithheld: 11000,
        })
        expect(bookEntryFromDocument(document, supplierBook).vatNotWithheld).toBe(11000)
      },
    )

    test.each([17, 24, 28])('a tax of code %i withholds nothing and gives no VAT not withheld', (taxCode) => {
      const entry = bookEntryFromDocument(byHand([{ taxCode, rate: 5, amount: 5000 }], 124000), issued)
      expect(entry.otherTaxes).toEqual([{ code: taxCode, rate: 5, amount: 5000 }])
      expect('vatNotWithheld' in entry).toBe(false)
    })

    test('a note is held by its type, whatever document it references', () => {
      const note = createDocument({
        ...base,
        type: 61,
        receiver: supplier,
        references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 3, reason: 'Devolución' }],
        totals: {
          netAmount: 100000,
          vatRate: 19,
          vatAmount: 19000,
          withholdings: [{ taxCode: 33, rate: 8, amount: 8000 }],
          totalAmount: 111000,
        },
      })
      expect(bookEntryFromDocument(note, issued).vatNotWithheld).toBe(11000)
      expect(bookEntryFromDocument(note, supplierBook).vatNotWithheld).toBe(11000)
    })

    // Field 26 gives the field to the purchase invoices the book owner issued and to their notes ("Facturas de Compra
    // emitidas y Notas de Crédito y Débito asociadas"): a note its supplier issued is one it received, and its purchase
    // line is what it was, with either sign. The supplier's sale line is not touched.
    test("a supplier's note carries none on the purchase side, and is negated as before", () => {
      const note = createDocument({
        ...base,
        type: 61,
        issuer: { ...issuer, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
        receiver: { ...receiver, rut: ISSUER_RUT, businessName: 'Comercial Andina SpA' },
        references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 1 }],
        totals: {
          netAmount: 100000,
          vatRate: 19,
          vatAmount: 19000,
          withholdings: [{ taxCode: 15, rate: 19, amount: 9500 }],
          totalAmount: 109500,
        },
      })
      const line = {
        type: 61,
        folio: 10,
        taxRate: 19,
        date: '2026-10-15',
        counterpartyRut: SUPPLIER_RUT,
        counterpartyName: 'Hortalizas del Maule Ltda',
      }
      const entry = bookEntryFromDocument(note, issued)
      expect(entry).toEqual({
        ...line,
        netAmount: 100000,
        vatAmount: 19000,
        otherTaxes: [{ code: 15, rate: 19, amount: 9500 }],
        totalAmount: 109500,
      })
      expect(bookEntryFromDocument(note, { ...issued, creditNoteSign: 'negative' })).toEqual({
        ...line,
        netAmount: -100000,
        vatAmount: -19000,
        otherTaxes: [{ code: 15, rate: 19, amount: -9500 }],
        totalAmount: -109500,
      })
      const book = createPurchaseSalesBook({ ...issuedCover, entries: [entry] })
      expect(book.periodTotals).toEqual([
        {
          type: 61,
          documentCount: 1,
          exemptAmount: 0,
          netAmount: 100000,
          vatAmount: 19000,
          otherTaxes: [{ code: 15, amount: 9500 }],
          totalAmount: 109500,
        },
      ])
      expect(signPurchaseSalesBook(book, certificate).xml).not.toContain('IVANoRetenido')
      expect(bookEntryFromDocument(note, supplierBook)).toMatchObject({ totalVatWithheld: 9500, vatNotWithheld: 9500 })
    })

    // The receiver of a purchase invoice or of a note of one did not issue it: on the purchase side it books what it
    // booked before, and the one who issued it the VAT not withheld.
    test.each([46, 56, 61] as const)('a %i booked on the purchase side by its receiver carries none', (type) => {
      const received = { bookRut: SUPPLIER_RUT, operation: 'purchase' } as const
      const entry = bookEntryFromDocument(timber(type), received)
      expect(entry).toMatchObject({
        type,
        counterpartyRut: ISSUER_RUT,
        vatAmount: 19000,
        otherTaxes: [{ code: 33, rate: 8, amount: 8000 }],
        totalAmount: 111000,
      })
      expect('vatNotWithheld' in entry).toBe(false)
      expect(bookEntryFromDocument(timber(type), issued).vatNotWithheld).toBe(11000)
    })

    test('a credit note booked on the purchase side by its receiver is negated as before', () => {
      const negated = bookEntryFromDocument(timber(61), {
        bookRut: SUPPLIER_RUT,
        operation: 'purchase',
        creditNoteSign: 'negative',
      })
      expect(negated).toMatchObject({
        netAmount: -100000,
        vatAmount: -19000,
        otherTaxes: [{ code: 33, rate: 8, amount: -8000 }],
        totalAmount: -111000,
      })
      expect('vatNotWithheld' in negated).toBe(false)
      expect(() => bookEntryFromDocument(timber(61), { ...issued, creditNoteSign: 'negative' })).toThrow(refused)
    })

    test.each([30, 33, 34, 40, 43, 103, 104, 106])(
      'a purchase line of a document of type %i carries none, and its withholding as before',
      (type) => {
        const entry = bookEntryFromDocument(typed(type), issued)
        expect(entry).toMatchObject({ type, otherTaxes: [{ code: 33, rate: 8, amount: 8000 }], totalAmount: 111000 })
        expect('vatNotWithheld' in entry).toBe(false)
      },
    )

    // `IVANoRetenido` is a `MontoType` of `LibroCV_v10.xsd`, from zero up, as it is on a sale line, and the format has
    // the amounts of a purchase line negative on a settlement and a settlement invoice alone (fields 13 to 15 and 25).
    test('a credit note whose purchase line writes it takes no negative sign, as its sale line does not', () => {
      const note = timber(61)
      expect(bookEntryFromDocument(note, issued)).toMatchObject({
        vatAmount: 19000,
        otherTaxes: [{ code: 33, rate: 8, amount: 8000 }],
        totalAmount: 111000,
        vatNotWithheld: 11000,
      })
      expect(() => bookEntryFromDocument(note, { ...issued, creditNoteSign: 'negative' })).toThrow(refused)
      expect(() => bookEntryFromDocument(note, { ...supplierBook, creditNoteSign: 'negative' })).toThrow(refused)
      // Code 49 with a VAT leaves the whole VAT not withheld: refused too.
      const unwithheld = byHand([{ taxCode: 49, amount: 0 }], 119000, {}, 61)
      expect(() => bookEntryFromDocument(unwithheld, { ...issued, creditNoteSign: 'negative' })).toThrow(refused)
      // A debit note takes no sign, and a credit note that writes none is negated as before.
      expect(bookEntryFromDocument(timber(56), { ...issued, creditNoteSign: 'negative' })).toMatchObject({
        vatAmount: 19000,
        vatNotWithheld: 11000,
      })
      const whole = byHand([{ taxCode: 15, rate: 19, amount: 19000 }], 100000, {}, 61)
      expect(bookEntryFromDocument(whole, { ...issued, creditNoteSign: 'negative' })).toEqual(
        expect.objectContaining({
          vatAmount: -19000,
          otherTaxes: [{ code: 15, rate: 19, amount: -19000 }],
          totalAmount: -100000,
        }),
      )
      expect('vatNotWithheld' in bookEntryFromDocument(whole, { ...issued, creditNoteSign: 'negative' })).toBe(false)
      // Without VAT there is none that was not withheld, and the line is negated as before.
      const exempt = createDocument({
        ...base,
        type: 61,
        receiver: supplier,
        items: [{ name: 'Curso', unitPrice: 100000, exempt: true }],
        references: [{ documentType: 46, folio: 7, date: '2026-10-01', code: 3 }],
        totals: { exemptAmount: 100000, withholdings: [{ taxCode: 49, amount: 0 }], totalAmount: 100000 },
      })
      const negated = bookEntryFromDocument(exempt, { ...issued, creditNoteSign: 'negative' })
      expect(negated).toMatchObject({
        exemptAmount: -100000,
        otherTaxes: [{ code: 49, amount: 0 }],
        totalAmount: -100000,
      })
      expect('vatNotWithheld' in negated).toBe(false)
    })

    // A line written by hand is taken as given: no validation of a purchase line (1 to 20) names the field.
    test('a purchase line written by hand with it is built on any type, and nothing is told', () => {
      const entries = [
        { type: 46, folio: 1, date: '2026-10-15', counterpartyRut: SUPPLIER_RUT, netAmount: 100000, vatAmount: 19000 },
        { type: 33, folio: 2, date: '2026-10-15', counterpartyRut: SUPPLIER_RUT, netAmount: 100000, vatAmount: 19000 },
      ].map((entry) => ({ ...entry, vatNotWithheld: 9000 }))
      const book = createPurchaseSalesBook({ ...issuedCover, entries })
      expect(book.entries.map((entry) => entry.vatNotWithheld)).toEqual([9000, 9000])
      expect(book.entries.map((entry) => entry.totalAmount)).toEqual([119000, 119000])
      expect(book.warnings).toBeUndefined()
    })

    test('a credit note refused for something else keeps its error', () => {
      const note = timber(61)
      const negative = { ...issued, creditNoteSign: 'negative' } as const
      expect(() => bookEntryFromDocument(note, { ...negative, exchangeRate: 1 })).toThrow(
        expect.objectContaining({ code: 'INVALID_OPTION', details: { field: 'exchangeRate' } }),
      )
      expect(() => bookEntryFromDocument(note, { ...negative, bookRut: '1-1' })).toThrow(
        expect.objectContaining({ code: 'INVALID_RUT' }),
      )
    })

    test.each<[string, readonly Document[], readonly number[]]>([
      [
        'a purchase invoice withholding part of its VAT, its debit note and its credit note',
        [rice, timber(56), timber(61)],
        [9000, 11000, 11000],
      ],
      ['code 49', [byHand([{ taxCode: 49, amount: 0 }], 119000)], [19000]],
      ['two codes', [wheatAndCattle], [12500]],
    ])('a signed purchase book with %s validates against the schema', async (_, documents, amounts) => {
      const entries = documents.map((document, index) => ({
        ...bookEntryFromDocument(document, issued),
        folio: index + 1,
      }))
      for (const submission of ['total', 'partial'] as const) {
        const cover = { ...purchaseCover, submission, ...(submission === 'partial' ? { segmentNumber: 1 } : {}) }
        const book = createPurchaseSalesBook({ cover, entries })
        expect(book.totalMismatches).toEqual([])
        const { xml } = signPurchaseSalesBook(book, certificate)
        for (const amount of amounts) {
          expect(xml).toContain(`<IVANoRetenido>${amount}</IVANoRetenido>`)
          expect(xml).toContain(`<TotIVANoRetenido>${amount}</TotIVANoRetenido>`)
        }
        expect(await validateAgainstXsd(xml, 'LibroCV')).toEqual([])
      }
    })
  })

  // Field 2 of the purchase detail, `Emisor` (page 35): "Sólo aplica para Nota de Débito o de Crédito emitida por el
  // contribuyente que genera el libro. Se debe anotar un 1 si la Nota de Débito o Crédito afecta a una Factura de
  // Compra." The SII's "Ejemplos de Registro de la Información de Compras" 3.1 books a debit note of a purchase invoice
  // with a 1 in the column "Notas de Débito o Crédito por Facturas de Compra" (section 2.4, page 9), and its examples of
  // the purchase register of 2017 add (page 8): "en caso que no se informe el campo “Notas de Débito o Crédito por
  // Facturas de Compra”, la Nota de Débito o Crédito emitida, se entenderá consignada en el Registro de Compras como
  // recibida y no como emitida". A note is taken by who issued it and by its type, as the VAT not withheld is.
  describe('a note the book owner issued, on the purchase side', () => {
    const supplier = { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' }
    const issued = { bookRut: ISSUER_RUT, operation: 'purchase' } as const
    const negative = { ...issued, creditNoteSign: 'negative' } as const
    const withheld: Record<string, readonly Withholding[]> = {
      'no withholding': [],
      'the whole VAT withheld': [{ taxCode: 15, rate: 19, amount: 19000 }],
      'part of the VAT withheld': [{ taxCode: 33, rate: 8, amount: 8000 }],
    }
    const note = (type: 46 | 56 | 61, withholdings: readonly Withholding[] = []) =>
      createDocument({
        ...base,
        type,
        receiver: supplier,
        references: type === 46 ? undefined : [{ documentType: 46, folio: 7, date: '2026-10-01', code: 3 }],
        totals: {
          netAmount: 100000,
          vatRate: 19,
          vatAmount: 19000,
          withholdings,
          totalAmount: withholdings.reduce((total, { amount }) => total - amount, 119000),
        },
      })
    const typed = (type: number): Document => {
      const { header } = note(61)
      return { ...note(61), header: { ...header, type } } as Document
    }
    const cases = Object.entries(withheld).flatMap(([name, withholdings]) =>
      ([56, 61] as const).map((type) => [type, name, withholdings] as const),
    )

    test.each(cases)('its %i with %s carries `issuedByBookOwner`', (type, _, withholdings) => {
      const entry = bookEntryFromDocument(note(type, withholdings), issued)
      expect(entry).toMatchObject({ type, counterpartyRut: SUPPLIER_RUT, vatAmount: 19000 })
      expect(entry.issuedByBookOwner).toBe(true)
    })

    test('with a negative sign, its credit note is negated with it, unless its line writes a VAT not withheld', () => {
      for (const withholdings of [[], [{ taxCode: 15, rate: 19, amount: 19000 }]]) {
        const entry = bookEntryFromDocument(note(61, withholdings), negative)
        expect(entry).toMatchObject({ netAmount: -100000, vatAmount: -19000, issuedByBookOwner: true })
        expect(entry.issuedByBookOwner).toBe(true)
      }
      expect(() => bookEntryFromDocument(note(61, withheld['part of the VAT withheld']), negative)).toThrow(
        expect.objectContaining({ code: 'INVALID_OPTION', details: { field: 'creditNoteSign' } }),
      )
      // A debit note takes no sign.
      const debit = bookEntryFromDocument(note(56), negative)
      expect(debit).toMatchObject({ netAmount: 100000, vatAmount: 19000 })
      expect(debit.issuedByBookOwner).toBe(true)
    })

    // The notes of a purchase invoice, those field 26 gives the VAT not withheld to: debit (55, 56) and credit (60, 61).
    test.each([55, 56, 60, 61])('its note of type %i carries it', (type) => {
      expect(bookEntryFromDocument(typed(type), issued).issuedByBookOwner).toBe(true)
    })

    // An export note (104, 106, 111, 112) is on an export invoice, never on a purchase invoice, which is what field 2
    // asks the 1 for. Validation 19 still lets a line written by hand carry it, and the book writes it.
    test.each([104, 106, 111, 112])('its export note of type %i carries none, and takes it by hand', (type) => {
      // Those of 111 and 112 are booked in pesos with an exchange rate.
      const options = type > 110 ? { ...issued, exchangeRate: 1 } : issued
      const entry = bookEntryFromDocument(typed(type), options)
      expect(entry.type).toBe(type)
      expect('issuedByBookOwner' in entry).toBe(false)
      const book = createPurchaseSalesBook({ cover: purchaseCover, entries: [{ ...entry, issuedByBookOwner: true }] })
      expect(book.entries[0].issuedByBookOwner).toBe(true)
      expect(signPurchaseSalesBook(book, certificate).xml).toContain('<Emisor>1</Emisor>')
    })

    // Validation 19 refuses it on what is not a note.
    test.each([33, 34, 45, 46, 103])('its document of type %i, which is not a note, carries none', (type) => {
      expect('issuedByBookOwner' in bookEntryFromDocument(typed(type), issued)).toBe(false)
    })

    test('its purchase invoice carries none', () => {
      const entry = bookEntryFromDocument(note(46, withheld['part of the VAT withheld']), issued)
      expect(entry).toMatchObject({ type: 46, vatNotWithheld: 11000 })
      expect('issuedByBookOwner' in entry).toBe(false)
    })

    test('spread as `false`, it is not written, and the note is booked as received', () => {
      const entry = { ...bookEntryFromDocument(note(61), issued), issuedByBookOwner: false }
      const { xml } = signPurchaseSalesBook(
        createPurchaseSalesBook({ cover: purchaseCover, entries: [entry] }),
        certificate,
      )
      expect(xml).toContain('<TpoDoc>61</TpoDoc>')
      expect(xml).not.toContain('<Emisor>')
    })

    test('a note its supplier issued, or one booked by its receiver or on the sale side, carries none', () => {
      const received = createDocument({
        ...base,
        type: 61,
        issuer: { ...issuer, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
        receiver: { ...receiver, rut: ISSUER_RUT, businessName: 'Comercial Andina SpA' },
        references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 1 }],
      })
      expect('issuedByBookOwner' in bookEntryFromDocument(received, issued)).toBe(false)
      expect('issuedByBookOwner' in bookEntryFromDocument(received, negative)).toBe(false)
      for (const options of [
        { bookRut: SUPPLIER_RUT, operation: 'purchase' },
        { bookRut: SUPPLIER_RUT, operation: 'sale' },
        { bookRut: ISSUER_RUT, operation: 'sale' },
      ] as const)
        expect('issuedByBookOwner' in bookEntryFromDocument(note(61), options)).toBe(false)
    })

    test('a signed purchase book with its purchase invoice and its notes writes `Emisor` on the notes alone, and validates against the schema', async () => {
      const entries = [
        note(46, withheld['part of the VAT withheld']),
        ...cases.map(([type, , w]) => note(type, w)),
      ].map((document, index) => ({ ...bookEntryFromDocument(document, issued), folio: index + 1 }))
      for (const submission of ['total', 'partial'] as const) {
        const cover = { ...purchaseCover, submission, ...(submission === 'partial' ? { segmentNumber: 1 } : {}) }
        const book = createPurchaseSalesBook({ cover, entries })
        expect(book.entries.map((entry) => entry.issuedByBookOwner)).toEqual([
          undefined,
          true,
          true,
          true,
          true,
          true,
          true,
        ])
        const { xml } = signPurchaseSalesBook(book, certificate)
        const details = xml.match(/<Detalle>[\s\S]*?<\/Detalle>/g) ?? []
        expect(details.map((detail) => /<Emisor>1<\/Emisor>/.test(detail))).toEqual([
          false,
          true,
          true,
          true,
          true,
          true,
          true,
        ])
        expect(await validateAgainstXsd(xml, 'LibroCV')).toEqual([])
      }
    })
  })

  // The format's sales detail keeps `IVARetTotal`, `IVARetParcial` and `IVANoRetenido` for "Facturas de compra recibidas
  // cod (45, 46) y Notas de Crédito y Débito asociadas", and has an issued sale invoice carry a withholding by a change
  // of subject in the other taxes ("Se debe usar códigos por Retención anticipo por Cambio de sujeto en facturas de
  // venta emitidas"). The SII's validation 31 rejects the three fields on any type but a settlement, a settlement
  // invoice, a purchase invoice and a note.
  test.each<[string, Withholding, number]>([
    ['the whole VAT', { taxCode: 15, rate: 19, amount: 19000 }, 100000],
    ['a part of the VAT', { taxCode: 33, rate: 8, amount: 8000 }, 111000],
  ])(
    'a sale line of an invoice (33) that withholds %s keeps the withholding in its other taxes, and builds a book',
    (_name, withholding, totalAmount) => {
      const invoice = createDocument({
        ...base,
        totals: { netAmount: 100000, vatRate: 19, vatAmount: 19000, withholdings: [withholding], totalAmount },
      })
      const entry = bookEntryFromDocument(invoice, sale)
      expect(entry.otherTaxes).toEqual([
        { code: withholding.taxCode, rate: withholding.rate, amount: withholding.amount },
      ])
      for (const field of ['totalVatWithheld', 'partialVatWithheld', 'vatNotWithheld'])
        expect(field in entry).toBe(false)
      const book = createPurchaseSalesBook({ cover: saleCover, entries: [entry], strictTotals: true })
      expect(book.warnings).toBeUndefined()
      // The total of the sale line is the document's, which takes the withholding off (the SII's validation 33, "menos
      // las Retenciones"): `tests/books/sale-withholding.test.ts`.
      expect(book.totalMismatches).toEqual([])
      // Without its rate it travels the same way: it takes neither field, so nothing asks which of the two it is.
      const bare = createDocument({
        ...base,
        totals: {
          netAmount: 100000,
          vatRate: 19,
          vatAmount: 19000,
          withholdings: [{ taxCode: withholding.taxCode, amount: withholding.amount }],
          totalAmount,
        },
      })
      expect(bookEntryFromDocument(bare, sale).otherTaxes).toEqual([
        { code: withholding.taxCode, amount: withholding.amount },
      ])
    },
  )

  // The export notes (111, 112) are among them too; their totals are read in pesos, which this document has none of.
  test.each([40, 43, 45, 46, 55, 56, 60, 61, 103, 104, 106])(
    'a sale line of a document of type %i takes its withholding in the fields of the sales detail',
    (type) => {
      const { header } = createDocument({
        ...base,
        type: 46,
        receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
        totals: {
          netAmount: 100000,
          vatRate: 19,
          vatAmount: 19000,
          withholdings: [{ taxCode: 33, rate: 8, amount: 8000 }],
          totalAmount: 111000,
        },
      })
      // The line is read off the totals of a document, whatever built it: the type is all that changes here.
      const document = { ...createDocument(base), header: { ...header, type } } as Document
      const entry = bookEntryFromDocument(document, { bookRut: SUPPLIER_RUT, operation: 'sale' })
      expect(entry).toMatchObject({ type, partialVatWithheld: 8000, vatNotWithheld: 11000 })
      expect(entry.otherTaxes).toBeUndefined()
    },
  )

  // The SII's validations 34 and 53: the amount of the period is the total and the amount that is not billable.
  test('a negative credit note negates its amount of the period and the one that is not billable with its total', () => {
    const note = createDocument({
      ...base,
      type: 61,
      references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 1, reason: 'Anula factura' }],
      totals: {
        netAmount: 100000,
        vatRate: 19,
        vatAmount: 19000,
        totalAmount: 119000,
        nonBillableAmount: 10,
        periodAmount: 119010,
      },
    })
    expect(bookEntryFromDocument(note, sale)).toMatchObject({
      totalAmount: 119000,
      nonBillableAmount: 10,
      periodAmount: 119010,
    })
    const negative = bookEntryFromDocument(note, { ...sale, creditNoteSign: 'negative' })
    expect(negative).toMatchObject({ totalAmount: -119000, nonBillableAmount: -10, periodAmount: -119010 })
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [negative] }).warnings).toBeUndefined()
    // An amount in zero stays as the document carries it.
    const flat = { ...note, header: { ...note.header, totals: { ...note.header.totals, nonBillableAmount: 0 } } }
    expect(bookEntryFromDocument(flat, { ...sale, creditNoteSign: 'negative' }).nonBillableAmount).toBe(0)
  })

  // The own VAT and the VAT of third parties are the VAT, split (validation 36): they take its sign.
  test('the own VAT and the VAT of third parties of a credit note take the sign of its VAT', () => {
    const note = createDocument({
      ...base,
      type: 61,
      items: [{ name: 'Plan anual', quantity: 2, unitPrice: 50000 }],
      references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 1, reason: 'Anula factura' }],
      totals: {
        netAmount: 100000,
        vatRate: 19,
        vatAmount: 19000,
        ownVatAmount: 4000,
        thirdPartyVatAmount: 15000,
        totalAmount: 119000,
      },
    })
    expect(bookEntryFromDocument(note, sale)).toMatchObject({ ownVatAmount: 4000, thirdPartyVatAmount: 15000 })
    const negative = bookEntryFromDocument(note, { ...sale, creditNoteSign: 'negative' })
    expect(negative).toMatchObject({ vatAmount: -19000, ownVatAmount: -4000, thirdPartyVatAmount: -15000 })
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [negative] }).warnings).toBeUndefined()
    // One left out stays out, and one of zero stays as the document carries it.
    const own = { ...note.header.totals, ownVatAmount: 0, thirdPartyVatAmount: undefined }
    const alone = bookEntryFromDocument(
      { ...note, header: { ...note.header, totals: own } },
      { ...sale, creditNoteSign: 'negative' },
    )
    expect(alone.ownVatAmount).toBe(0)
    expect(alone).not.toHaveProperty('thirdPartyVatAmount')
    const thirdParty = { ...note.header.totals, ownVatAmount: undefined, thirdPartyVatAmount: 0 }
    const other = bookEntryFromDocument(
      { ...note, header: { ...note.header, totals: thirdParty } },
      { ...sale, creditNoteSign: 'negative' },
    )
    expect(other.thirdPartyVatAmount).toBe(0)
    expect(other).not.toHaveProperty('ownVatAmount')
    // The sign is the one of the line: a purchase line takes it as a sale line does, and a document that is not a
    // credit note keeps its own.
    const bought = bookEntryFromDocument(note, {
      bookRut: RECEIVER_RUT,
      operation: 'purchase',
      creditNoteSign: 'negative',
    })
    expect(bought).toMatchObject({ vatAmount: -19000, ownVatAmount: -4000, thirdPartyVatAmount: -15000 })
    const invoice = createDocument({ ...base, totals: note.header.totals })
    expect(bookEntryFromDocument(invoice, { ...sale, creditNoteSign: 'negative' })).toMatchObject({
      vatAmount: 19000,
      ownVatAmount: 4000,
      thirdPartyVatAmount: 15000,
    })
  })

  test('a split of a document that does not add up to its VAT is told by the sales book it is booked in', () => {
    const document = createDocument({
      ...base,
      totals: { netAmount: 100000, vatRate: 19, vatAmount: 19000, ownVatAmount: 4000, totalAmount: 119000 },
    })
    expect(document.warnings).toEqual([{ rule: 'vatSplit', field: 'totals.ownVatAmount' }])
    const book = createPurchaseSalesBook({ cover: saleCover, entries: [bookEntryFromDocument(document, sale)] })
    expect(book.warnings).toEqual([{ validation: 36, field: 'entries[0].ownVatAmount' }])
  })

  test('a credit note stays positive by default and negates the four amounts on request', () => {
    const note = createDocument({
      ...base,
      type: 61,
      items: [
        { name: 'Plan anual', quantity: 1, unitPrice: 1000 },
        { name: 'Curso', unitPrice: 500, exempt: true },
      ],
      references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 1, reason: 'Anula factura' }],
    })
    expect(bookEntryFromDocument(note, sale)).toMatchObject({ netAmount: 1000, totalAmount: 1690 })
    expect(bookEntryFromDocument(note, { ...sale, creditNoteSign: 'negative' })).toMatchObject({
      netAmount: -1000,
      vatAmount: -190,
      exemptAmount: -500,
      totalAmount: -1690,
    })
    expect(bookEntryFromDocument(createDocument(base), { ...sale, creditNoteSign: 'negative' }).netAmount).toBe(100000)
  })

  test('a negative credit note negates its other taxes too, and its line adds up', () => {
    const note = createDocument({
      ...base,
      type: 61,
      items: [{ name: 'Vino tinto reserva', quantity: 3, unitPrice: 1234, additionalTaxCodes: [25] }],
      references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 3, reason: 'Devolución' }],
    })
    const entry = bookEntryFromDocument(note, { ...sale, creditNoteSign: 'negative' })
    expect(entry).toMatchObject({
      netAmount: -3702,
      vatAmount: -703,
      otherTaxes: [{ code: 25, rate: 20.5, amount: -759 }],
      totalAmount: -5164,
    })
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [entry] }).totalMismatches).toEqual([])
  })

  // `IVARetTotal` and `IVARetParcial` are a `MontoType` of `LibroCV_v10.xsd`, from zero up: a withholding of a credit
  // note booked in its own field cannot be negated.
  test('a negative sign is refused on a credit note whose withholding takes a field of the sales detail', () => {
    const note = createDocument({
      ...base,
      type: 61,
      withholdVat: true,
      items: [{ name: 'Chatarra', quantity: 10, unitPrice: 1000 }],
      references: [{ documentType: 46, folio: '10', date: '2026-10-15', code: 3, reason: 'Devolución' }],
    })
    expect(() => bookEntryFromDocument(note, { ...sale, creditNoteSign: 'negative' })).toThrow(
      expect.objectContaining({ code: 'INVALID_OPTION', details: { field: 'creditNoteSign' } }),
    )
    expect(bookEntryFromDocument(note, { ...purchase, creditNoteSign: 'negative' })).toMatchObject({
      otherTaxes: [{ code: 15, rate: 19, amount: -1900 }],
      totalAmount: -10000,
    })
  })

  test('a specific tax with no rate books with none, and a withholding with none is refused on a sale', () => {
    const diesel = createDocument({
      ...base,
      items: [{ name: 'Petróleo diésel', quantity: 100, unitPrice: 800, additionalTaxCodes: [28] }],
      additionalTaxes: [{ taxCode: 28, amount: 6400 }],
    })
    const entry = bookEntryFromDocument(diesel, sale)
    expect(entry.otherTaxes).toEqual([{ code: 28, amount: 6400 }])
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [entry] }).totalMismatches).toEqual([])
    const partial = createDocument({
      ...base,
      type: 46,
      receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
      totals: {
        netAmount: 100000,
        vatRate: 19,
        vatAmount: 19000,
        withholdings: [{ taxCode: 33, amount: 8000 }],
        totalAmount: 111000,
      },
    })
    expect(() => bookEntryFromDocument(partial, { bookRut: SUPPLIER_RUT, operation: 'sale' })).toThrow(
      expect.objectContaining({ code: 'MISSING_FIELD', details: { field: 'totals.withholdings', taxCode: 33 } }),
    )
  })

  // Code 49, a purchase invoice without withholding, comes with an amount of zero and without the rate of 0 the table
  // gives it, which `TasaImp` does not hold: it withholds nothing, so it is neither whole nor partial.
  test('a withholding of zero adds to neither field of a sale line, and is not asked for its rate', () => {
    const unwithheld = createDocument({
      ...base,
      type: 46,
      receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
      totals: {
        netAmount: 100000,
        vatRate: 19,
        vatAmount: 19000,
        withholdings: [{ taxCode: 49, amount: 0 }],
        totalAmount: 119000,
      },
    })
    const received = bookEntryFromDocument(unwithheld, { bookRut: SUPPLIER_RUT, operation: 'sale' })
    expect(received).toMatchObject({ netAmount: 100000, vatAmount: 19000, totalAmount: 119000 })
    expect(received.totalVatWithheld).toBeUndefined()
    expect(received.partialVatWithheld).toBeUndefined()
    expect(received.otherTaxes).toBeUndefined()
    const cover = { ...saleCover, issuerRut: SUPPLIER_RUT }
    expect(createPurchaseSalesBook({ cover, entries: [received] }).totalMismatches).toEqual([])
    // Nothing was withheld, so the whole VAT is the VAT that was not.
    expect(received.vatNotWithheld).toBe(19000)
    // Who issued it reports the code among its other taxes, as it did.
    const issued = bookEntryFromDocument(unwithheld, { bookRut: ISSUER_RUT, operation: 'purchase' })
    expect(issued.otherTaxes).toEqual([{ code: 49, amount: 0 }])
  })

  // Only an amount of zero adds to neither field: any other is told whole or partial by its rate.
  test('a withholding below zero, or whose amount is no number, is still asked for its rate, and one of -0 is not', () => {
    const invoice = (withholdings: readonly Withholding[], totalAmount: number) =>
      createDocument({
        ...base,
        type: 46,
        receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
        totals: { netAmount: 100000, vatRate: 19, vatAmount: 19000, withholdings, totalAmount },
      })
    const supplierBook = { bookRut: SUPPLIER_RUT, operation: 'sale' } as const
    const asked = (taxCode: number) =>
      expect.objectContaining({ code: 'MISSING_FIELD', details: { field: 'totals.withholdings', taxCode } })
    expect(() => bookEntryFromDocument(invoice([{ taxCode: 33, amount: -8000 }], 127000), supplierBook)).toThrow(
      asked(33),
    )
    const { header } = invoice([{ taxCode: 49, amount: 0 }], 119000)
    const unread = {
      header: { ...header, totals: { ...header.totals, withholdings: [{ taxCode: 49, amount: Number.NaN }] } },
    }
    expect(() => bookEntryFromDocument({ ...invoice([], 119000), ...unread }, supplierBook)).toThrow(asked(49))
    const minus = bookEntryFromDocument(invoice([{ taxCode: 49, amount: -0 }], 119000), supplierBook)
    expect(minus).toMatchObject({ vatAmount: 19000, totalAmount: 119000 })
    expect(minus.partialVatWithheld).toBeUndefined()
  })

  // `IVARetTotal`, `IVARetParcial` and `IVANoRetenido` hold no amount below zero: a credit note whose line writes one
  // of them takes no negative sign, and one whose line writes none does.
  test('a credit note whose withholding is zero takes a negative sign only when its line writes no VAT not withheld', () => {
    const note = (totals: DocumentInput['totals']) =>
      createDocument({
        ...base,
        type: 61,
        receiver: { ...receiver, rut: SUPPLIER_RUT, businessName: 'Hortalizas del Maule Ltda' },
        references: [{ documentType: 46, folio: '10', date: '2026-10-15', code: 3, reason: 'Devolución' }],
        totals,
      })
    const supplierBook = { bookRut: SUPPLIER_RUT, operation: 'sale' } as const
    const refused = expect.objectContaining({ code: 'INVALID_OPTION', details: { field: 'creditNoteSign' } })
    const unwithheld = [{ taxCode: 49, amount: 0 }]
    // Its VAT was not withheld, and the line carries it as such.
    const taxed = note({
      netAmount: 100000,
      vatRate: 19,
      vatAmount: 19000,
      withholdings: unwithheld,
      totalAmount: 119000,
    })
    expect(bookEntryFromDocument(taxed, supplierBook)).toMatchObject({ vatNotWithheld: 19000, totalAmount: 119000 })
    expect(() => bookEntryFromDocument(taxed, { ...supplierBook, creditNoteSign: 'negative' })).toThrow(refused)
    // Without VAT there is none that was not withheld: the line writes none of the three fields.
    const exempt = note({ exemptAmount: 100000, withholdings: unwithheld, totalAmount: 100000 })
    const negated = bookEntryFromDocument(exempt, { ...supplierBook, creditNoteSign: 'negative' })
    expect(negated).toMatchObject({ exemptAmount: -100000, totalAmount: -100000 })
    expect(negated.totalVatWithheld).toBeUndefined()
    expect(negated.partialVatWithheld).toBeUndefined()
    expect(negated.vatNotWithheld).toBeUndefined()
    const cover = { ...saleCover, issuerRut: SUPPLIER_RUT }
    expect(createPurchaseSalesBook({ cover, entries: [negated] }).totalMismatches).toEqual([])
  })

  test('its result builds a book without mismatches', () => {
    const entries = [bookEntryFromDocument(createDocument(base), sale)]
    expect(createPurchaseSalesBook({ cover: saleCover, entries }).totalMismatches).toEqual([])
    const received = [bookEntryFromDocument(createDocument(base), purchase)]
    const cover = { ...purchaseCover, issuerRut: RECEIVER_RUT }
    expect(createPurchaseSalesBook({ cover, entries: received }).totalMismatches).toEqual([])
  })

  // The total of a document with a deposit guarantee includes it (Formato DTE 2.5, field 124), and so does the total
  // of a book line, through `DepEnvase`.
  test('the deposit guarantee travels as the container deposit, and the book adds up', () => {
    const document = createDocument({
      ...base,
      items: [...base.items, { name: 'Garantía de envases', quantity: 24, unitPrice: 150, exemptIndicator: 3 }],
    })
    expect(document.header.totals).toMatchObject({ depositGuarantee: 3600, totalAmount: 122600 })
    const entry = bookEntryFromDocument(document, sale)
    expect(entry).toMatchObject({ containerDeposit: 3600, totalAmount: 122600 })
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [entry] }).totalMismatches).toEqual([])
    expect(bookEntryFromDocument(createDocument(base), sale)).not.toHaveProperty('containerDeposit')
  })

  // `DepEnvase` is a `MontoType` of `LibroCV_v10.xsd`, from zero up, so a credit note's guarantee cannot be negated.
  test('a negative sign is refused on a credit note with a deposit guarantee, and a positive one adds up', () => {
    const note = createDocument({
      ...base,
      type: 61,
      items: [
        { name: 'Cerveza retornable', quantity: 24, unitPrice: 900 },
        { name: 'Garantía de envases', quantity: 24, unitPrice: 150, exemptIndicator: 3 },
      ],
      references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 3, reason: 'Devolución' }],
    })
    for (const side of [sale, purchase])
      expect(() => bookEntryFromDocument(note, { ...side, creditNoteSign: 'negative' })).toThrow(
        expect.objectContaining({ code: 'INVALID_OPTION', details: { field: 'creditNoteSign' } }),
      )
    const entry = bookEntryFromDocument(note, sale)
    expect(entry).toMatchObject({ containerDeposit: 3600, totalAmount: 29304 })
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [entry] }).totalMismatches).toEqual([])
    const received = bookEntryFromDocument(note, purchase)
    const cover = { ...purchaseCover, issuerRut: RECEIVER_RUT }
    expect(createPurchaseSalesBook({ cover, entries: [received] }).totalMismatches).toEqual([])
  })

  // A guarantee of zero is none, so it leaves nothing to negate.
  test('a negative sign books a credit note whose given deposit guarantee is zero, on both sides', () => {
    const note = createDocument({
      ...base,
      type: 61,
      items: [{ name: 'Cerveza retornable', quantity: 24, unitPrice: 900 }],
      references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 3, reason: 'Devolución' }],
      totals: { netAmount: 21600, vatRate: 19, vatAmount: 4104, depositGuarantee: 0, totalAmount: 25704 },
    })
    expect(note.header.totals.depositGuarantee).toBe(0)
    for (const side of [sale, purchase]) {
      const entry = bookEntryFromDocument(note, { ...side, creditNoteSign: 'negative' })
      expect(entry).toMatchObject({ netAmount: -21600, vatAmount: -4104, totalAmount: -25704 })
      expect(entry).not.toHaveProperty('containerDeposit')
    }
  })

  // "Formato de Información de Compras y Ventas": the sales detail has the credit of construction companies (`CredEC`,
  // field 30) and takes it off its total (field 36, "- Crédito empresas constructoras"), as the SII's validation 33 of
  // a sales line does. The purchase detail has no field for it: its total is "Monto Neto + Monto Exento + IVA
  // recuperable + ..." with no credit (field 25), as validation 16 of a purchase line is, and the VAT is booked whole
  // ("En el caso de una compra con crédito Empresa constructora, se debe registrar el 100% del IVA", field 15).
  describe('the credit of construction companies', () => {
    const credited = createDocument({ ...base, constructionCredit: 12350 })
    const receivedCover = { ...purchaseCover, issuerRut: RECEIVER_RUT }

    test('a sale line carries it and takes it off its total, as the document does, and the book adds up', () => {
      expect(credited.header.totals).toMatchObject({ vatAmount: 19000, constructionCredit: 12350, totalAmount: 106650 })
      const entry = bookEntryFromDocument(credited, sale)
      expect(entry).toMatchObject({
        netAmount: 100000,
        vatAmount: 19000,
        constructionCredit: 12350,
        totalAmount: 106650,
      })
      const book = createPurchaseSalesBook({ cover: saleCover, entries: [entry] })
      expect(book.totalMismatches).toEqual([])
      expect(book.periodTotals?.[0]).toMatchObject({ constructionCredit: 12350, totalAmount: 106650 })
      expect(bookEntryFromDocument(createDocument(base), sale)).not.toHaveProperty('constructionCredit')
    })

    test('a purchase line books the whole VAT and a total without it, and the book adds up', () => {
      const entry = bookEntryFromDocument(credited, purchase)
      expect(entry).not.toHaveProperty('constructionCredit')
      expect(entry).toMatchObject({ netAmount: 100000, vatAmount: 19000, totalAmount: 119000 })
      expect(createPurchaseSalesBook({ cover: receivedCover, entries: [entry] }).totalMismatches).toEqual([])
    })

    // `parseXml` gives every amount as a text and `fromSiiDocument` keeps it, though the model types a number.
    test('a purchase line of a document whose amounts are texts keeps its total, and adds a credit as a number', () => {
      const asTexts = (document: Document): Document => {
        const totals = Object.entries(document.header.totals).map(([key, value]) => [
          key,
          typeof value === 'number' ? String(value) : value,
        ])
        return { ...document, header: { ...document.header, totals: Object.fromEntries(totals) } }
      }
      expect(bookEntryFromDocument(asTexts(createDocument(base)), purchase).totalAmount).toBe('119000')
      expect(bookEntryFromDocument(asTexts(credited), purchase).totalAmount).toBe(119000)
    })

    // `CredEC` of the book is a `MontoType` of `LibroCV_v10.xsd`, from zero up, so a sale line cannot carry it negated.
    test('a negative sign is refused on a sale line of a credit note with it, and taken on a purchase line', () => {
      const note = createDocument({
        ...base,
        type: 61,
        constructionCredit: 12350,
        references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 3, reason: 'Devolución' }],
      })
      expect(() => bookEntryFromDocument(note, { ...sale, creditNoteSign: 'negative' })).toThrow(
        expect.objectContaining({ code: 'INVALID_OPTION', details: { field: 'creditNoteSign' } }),
      )
      const received = bookEntryFromDocument(note, { ...purchase, creditNoteSign: 'negative' })
      expect(received).toMatchObject({ netAmount: -100000, vatAmount: -19000, totalAmount: -119000 })
      expect(createPurchaseSalesBook({ cover: receivedCover, entries: [received] }).totalMismatches).toEqual([])
      expect(bookEntryFromDocument(note, sale)).toMatchObject({ constructionCredit: 12350, totalAmount: 106650 })
    })

    test('a credit of zero is none, on both sides', () => {
      const totals = { netAmount: 100000, vatRate: 19, vatAmount: 19000, constructionCredit: 0, totalAmount: 119000 }
      const document = createDocument({ ...base, totals })
      for (const side of [sale, purchase]) {
        const entry = bookEntryFromDocument(document, side)
        expect(entry).not.toHaveProperty('constructionCredit')
        expect(entry.totalAmount).toBe(119000)
      }
    })

    // The signed book, with the credit on a sale line and in the summary, is what `LibroCV_v10.xsd` takes.
    test('a sales book with it validates against the schema', async () => {
      const book = createPurchaseSalesBook({ cover: saleCover, entries: [bookEntryFromDocument(credited, sale)] })
      const { xml } = signPurchaseSalesBook(book, certificate)
      expect(xml).toContain('<CredEC>12350</CredEC>')
      expect(xml).toContain('<TotCredEC>12350</TotCredEC>')
      expect(await validateAgainstXsd(xml, 'LibroCV')).toEqual([])
    })
  })

  test('rejects an invalid book RUT', () => {
    expectCodeOf(() => bookEntryFromDocument(createDocument(base), { ...sale, bookRut: '1-1' }), 'INVALID_RUT')
  })
})

// "Formato de Información de Compras y Ventas", version 2.2, section 1.4: every amount of a book is in pesos. An export
// document (110, 111, 112) carries its amounts in a foreign currency, and in pesos only in `OtraMoneda`.
describe('bookEntryFromDocument with an export document', () => {
  const foreign = {
    rut: FOREIGN_RECEIVER_RUT,
    businessName: 'Pacific Orchard Imports Inc',
    address: '480 Bayview Ave',
    city: 'Seattle',
  }
  const customs = { saleModality: 1, saleClause: 2, saleClauseTotal: 980, transportRoute: 1, receiverCountry: 225 }
  const exportOf = (overrides: Partial<DocumentInput> = {}): Document =>
    createDocument({
      type: 110,
      folio: 7,
      issueDate: '2026-10-20',
      issuer,
      receiver: foreign,
      currency: 'DOLAR USA',
      items: [{ name: 'Nueces con cáscara', quantity: 40, unit: 'KN', unitPrice: 24.5 }],
      transport: { customs },
      ...overrides,
    })
  const withPesos = (document: Document, otherCurrency: Document['header']['otherCurrency']): Document => ({
    ...document,
    header: { ...document.header, otherCurrency },
  })
  const expectError = (run: () => unknown, code: string, details: Record<string, unknown>): void => {
    expect(run).toThrow(expect.objectContaining({ code, details: expect.objectContaining(details) }))
  }

  test('one issued with an exchange rate enters the book with the totals it carries in pesos', () => {
    // 980 × 912.37 = 894122.6.
    const document = exportOf({ exchangeRate: 912.37 })
    expect(document.header.otherCurrency).toMatchObject({ exemptAmount: 894123, totalAmount: 894123 })
    expect(bookEntryFromDocument(document, sale)).toEqual({
      type: 110,
      folio: 7,
      date: '2026-10-20',
      counterpartyRut: FOREIGN_RECEIVER_RUT,
      counterpartyName: 'Pacific Orchard Imports Inc',
      exemptAmount: 894123,
      totalAmount: 894123,
    })
  })

  test('one with no totals in pesos is refused, with the exchange rate it needs in the details', () => {
    expectError(() => bookEntryFromDocument(exportOf(), sale), 'MISSING_FIELD', { field: 'exchangeRate', type: 110 })
  })

  test('given an exchange rate, each amount is converted once, half away from zero, and the line adds up', () => {
    // 980 × 912.37 = 894122.6, and 10.5 × 1 = 10.5: both round away from zero.
    expect(bookEntryFromDocument(exportOf(), { ...sale, exchangeRate: 912.37 })).toMatchObject({
      exemptAmount: 894123,
      totalAmount: 894123,
    })
    const note = exportOf({
      type: 112,
      items: [{ name: 'Diferencia de precio', amount: 10.5 }],
      transport: undefined,
      references: [{ documentType: 110, folio: 7, date: '2026-10-20', code: 3 }],
    })
    const entry = bookEntryFromDocument(note, { ...sale, exchangeRate: 1 })
    expect(entry).toMatchObject({ type: 112, exemptAmount: 11, totalAmount: 11 })
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [entry] }).totalMismatches).toEqual([])
  })

  test('the conversion is exact: 0.145 at 100 is 14.5, which books as 15', () => {
    // In floating point 0.145 × 100 is 14.499999999999998, which rounds to 14.
    const document = exportOf({ totals: { exemptAmount: 0.145, totalAmount: 0.145 } })
    expect(bookEntryFromDocument(document, { ...sale, exchangeRate: 100 })).toMatchObject({
      exemptAmount: 15,
      totalAmount: 15,
    })
  })

  test('the rate is checked as the document checks it, and compared with the carried one after rounding', () => {
    expectError(() => bookEntryFromDocument(exportOf(), { ...sale, exchangeRate: 999999.99995 }), 'INVALID_AMOUNT', {
      field: 'exchangeRate',
    })
    expect(() => exportOf({ exchangeRate: 999999.99995 })).toThrow(
      expect.objectContaining({ code: 'INVALID_AMOUNT', details: expect.objectContaining({ field: 'exchangeRate' }) }),
    )
    // The document writes 912.37005 as 912.3701, and the book takes the rate as the document would have written it.
    const document = exportOf({ exchangeRate: 912.3701 })
    expect(bookEntryFromDocument(document, { ...sale, exchangeRate: 912.37005 })).toMatchObject({ totalAmount: 894123 })
    expectError(() => bookEntryFromDocument(document, { ...sale, exchangeRate: 912.37004 }), 'INVALID_OPTION', {
      field: 'exchangeRate',
    })
  })

  test('a converted amount the book cannot hold is refused here, naming it', () => {
    const huge = exportOf({ totals: { exemptAmount: 99999999999.9999, totalAmount: 99999999999.9999 } })
    expectError(() => bookEntryFromDocument(huge, { ...sale, exchangeRate: 999999.9999 }), 'INVALID_AMOUNT', {
      field: 'exemptAmount',
      kind: 'converted',
    })
    const total = withPesos(huge, undefined)
    const totalOnly = { ...total, header: { ...total.header, totals: { totalAmount: 99999999999.9999 } } }
    expectError(() => bookEntryFromDocument(totalOnly, { ...sale, exchangeRate: 999999.9999 }), 'INVALID_AMOUNT', {
      field: 'totalAmount',
      kind: 'converted',
    })
  })

  test('the book RUT is checked first', () => {
    expectError(() => bookEntryFromDocument(exportOf(), { ...sale, bookRut: '1-1' }), 'INVALID_RUT', {
      field: 'bookRut',
    })
    expectError(
      () => bookEntryFromDocument(createDocument(base), { ...sale, bookRut: '1-1', exchangeRate: 1 }),
      'INVALID_RUT',
      { field: 'bookRut' },
    )
  })

  test('a negative sign negates an export credit note (112) as a credit note (61)', () => {
    const note = exportOf({
      type: 112,
      items: [{ name: 'Diferencia de precio', amount: 10.5 }],
      transport: undefined,
      references: [{ documentType: 110, folio: 7, date: '2026-10-20', code: 3 }],
    })
    const entry = bookEntryFromDocument(note, { ...sale, exchangeRate: 1, creditNoteSign: 'negative' })
    expect(entry).toMatchObject({ type: 112, exemptAmount: -11, totalAmount: -11 })
    expect(bookEntryFromDocument(note, { ...sale, exchangeRate: 1 })).toMatchObject({ totalAmount: 11 })
  })

  // Not solved here: an export without payment carries an exempt amount and a total of zero, in its currency and in
  // pesos, and its book line does not add up by the formula.
  test('an export without payment books its exempt amount in pesos and a total of zero, which the book reports', () => {
    const unpaid = exportOf({ options: { exportPaymentTerms: '21' }, exchangeRate: 912.37 })
    expect(unpaid.header.totals).toEqual({ exemptAmount: 980, totalAmount: 0 })
    expect(unpaid.header.otherCurrency).toMatchObject({ exemptAmount: 894123, totalAmount: 0 })
    const entry = bookEntryFromDocument(unpaid, sale)
    expect(entry).toMatchObject({ exemptAmount: 894123, totalAmount: 0 })
    // Converted with the option, the exempt amount and the total are each converted on their own.
    const converted = bookEntryFromDocument(exportOf({ options: { exportPaymentTerms: '21' } }), {
      ...sale,
      exchangeRate: 912.37,
    })
    expect(converted).toMatchObject({ exemptAmount: 894123, totalAmount: 0 })
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [entry] }).totalMismatches).toEqual([
      { index: 0, type: 110, folio: 7, expected: 894123, actual: 0 },
    ])
    expect(() => createPurchaseSalesBook({ cover: saleCover, entries: [entry], strictTotals: true })).toThrow(
      expect.objectContaining({ code: 'BOOK_TOTAL_MISMATCH' }),
    )
  })

  test.each([0, -1, 0.00004, 1_000_000, Number.NaN, Number.POSITIVE_INFINITY])(
    'an exchange rate of %p is refused, as the document refuses it',
    (exchangeRate) => {
      expectError(() => bookEntryFromDocument(exportOf(), { ...sale, exchangeRate }), 'INVALID_AMOUNT', {
        field: 'exchangeRate',
      })
    },
  )

  test('an exchange rate the document does not carry is refused, and the one it carries is taken', () => {
    const document = exportOf({ exchangeRate: 912.37 })
    expect(bookEntryFromDocument(document, { ...sale, exchangeRate: 912.37 })).toMatchObject({ totalAmount: 894123 })
    expectError(() => bookEntryFromDocument(document, { ...sale, exchangeRate: 912.38 }), 'INVALID_OPTION', {
      field: 'exchangeRate',
    })
    const noRate = withPesos(document, { currency: 'PESO CL', exemptAmount: 894123, totalAmount: 894123 })
    expect(bookEntryFromDocument(noRate, sale)).toMatchObject({ exemptAmount: 894123, totalAmount: 894123 })
    expectError(() => bookEntryFromDocument(noRate, { ...sale, exchangeRate: 912.37 }), 'INVALID_OPTION', {
      field: 'exchangeRate',
    })
  })

  test('a document that is not an export one refuses an exchange rate', () => {
    expectError(() => bookEntryFromDocument(createDocument(base), { ...sale, exchangeRate: 1 }), 'INVALID_OPTION', {
      field: 'exchangeRate',
    })
  })

  test('one issued in pesos takes its own totals, and refuses an exchange rate', () => {
    const document = exportOf({
      currency: 'PESO CL',
      items: [{ name: 'Nueces con cáscara', quantity: 40, unit: 'KN', unitPrice: 2450 }],
    })
    expect(bookEntryFromDocument(document, sale)).toMatchObject({ exemptAmount: 98000, totalAmount: 98000 })
    expectError(() => bookEntryFromDocument(document, { ...sale, exchangeRate: 1 }), 'INVALID_OPTION', {
      field: 'exchangeRate',
    })
  })

  test('totals in another currency, or without the exempt amount, are not totals in pesos', () => {
    const euros = withPesos(exportOf(), { currency: 'EURO', exemptAmount: 850, totalAmount: 850 })
    expectError(() => bookEntryFromDocument(euros, sale), 'MISSING_FIELD', { field: 'exchangeRate' })
    const noExempt = withPesos(exportOf(), { currency: 'PESO CL', totalAmount: 894123 })
    expectError(() => bookEntryFromDocument(noExempt, sale), 'MISSING_FIELD', { field: 'exchangeRate' })
    expect(bookEntryFromDocument(noExempt, { ...sale, exchangeRate: 912.37 })).toMatchObject({
      exemptAmount: 894123,
      totalAmount: 894123,
    })
  })

  test('totals in pesos with decimals are refused, naming the amount', () => {
    const own = exportOf({
      currency: 'PESO CL',
      items: [{ name: 'Nueces con cáscara', quantity: 1, unit: 'KN', unitPrice: 2450.5 }],
    })
    expectError(() => bookEntryFromDocument(own, sale), 'INVALID_AMOUNT', { field: 'totals.exemptAmount' })
    const ownTotal = { ...own, header: { ...own.header, totals: { totalAmount: 2450.5 } } }
    expectError(() => bookEntryFromDocument(ownTotal, sale), 'INVALID_AMOUNT', { field: 'totals.totalAmount' })
    const cents = withPesos(exportOf(), { currency: 'PESO CL', exemptAmount: 894122.6, totalAmount: 894123 })
    expectError(() => bookEntryFromDocument(cents, sale), 'INVALID_AMOUNT', { field: 'otherCurrency.exemptAmount' })
    const total = withPesos(exportOf(), { currency: 'PESO CL', exemptAmount: 894123, totalAmount: 894122.6 })
    expectError(() => bookEntryFromDocument(total, sale), 'INVALID_AMOUNT', { field: 'otherCurrency.totalAmount' })
  })

  test('a sales book with an export invoice validates against the official schema', async () => {
    const book = createPurchaseSalesBook({
      cover: saleCover,
      entries: [
        bookEntryFromDocument(createDocument(base), sale),
        bookEntryFromDocument(exportOf({ exchangeRate: 912.37 }), sale),
      ],
      now: FIXED_NOW,
    })
    expect(book.totalMismatches).toEqual([])
    expect(book.periodTotals?.find((totals) => totals.type === 110)).toMatchObject({
      exemptAmount: 894123,
      totalAmount: 894123,
    })
    expect(await validateAgainstXsd(signPurchaseSalesBook(book, certificate).xml, 'LibroCV')).toEqual([])
  }, 30_000)
})

describe('guideEntryFromDocument', () => {
  const guide: DocumentInput = {
    ...base,
    type: 52,
    options: { transferType: 1 },
  }

  test('a sale carries receiver and amounts', () => {
    expect(guideEntryFromDocument(createDocument(guide))).toEqual({
      folio: 10,
      transferType: 1,
      date: '2026-10-15',
      totalAmount: 119000,
      receiverRut: RECEIVER_RUT,
      receiverName: 'Comercializadora Rapel Ltda',
      netAmount: 100000,
      taxRate: 19,
      vatAmount: 19000,
    })
  })

  // `createDocument` requires the transfer on a guide; a guide read from XML may come without it.
  test('the transfer defaults to a sale', () => {
    const issued = createDocument(guide)
    const document = { ...issued, header: { ...issued.header, options: {} } }
    expect(guideEntryFromDocument(document).transferType).toBe(1)
  })

  test('a non-sale reports its total alone', () => {
    const document = createDocument({ ...guide, options: { transferType: 5 } })
    expect(guideEntryFromDocument(document)).toEqual({
      folio: 10,
      transferType: 5,
      date: '2026-10-15',
      totalAmount: 119000,
    })
  })

  test('a long name is truncated', () => {
    const document = createDocument({ ...guide, receiver: { ...receiver, businessName: 'N'.repeat(80) } })
    expect(guideEntryFromDocument(document).receiverName).toBe('N'.repeat(50))
  })

  test('its result builds a book', () => {
    const book = createGuideBook({ cover: guideCover, entries: [guideEntryFromDocument(createDocument(guide))] })
    expect(book.periodTotals).toMatchObject({ saleGuides: 1, saleGuidesAmount: 119000 })
  })

  test('a transfer the book does not admit fails at the book', () => {
    // A transfer for export names who issues the guide (Formato DTE 2.5, field 38).
    const document = createDocument({
      ...guide,
      issuer: { ...guide.issuer, exportGuide: { exceptionalTransferCode: 1 } },
      options: { transferType: 8 },
    })
    expectCodeOf(
      () => createGuideBook({ cover: guideCover, entries: [guideEntryFromDocument(document)] }),
      'INVALID_OPTION',
    )
  })

  test('rejects a document that is not a guide', () => {
    expectCodeOf(() => guideEntryFromDocument(createDocument(base)), 'INVALID_DOCUMENT_TYPE')
  })
})

describe('folioConsumptionEntryFromDocument', () => {
  const receipt: DocumentInput = {
    type: 39,
    folio: 3,
    issueDate: '2026-10-15',
    issuer,
    items: [{ name: 'Café', quantity: 1, unitPrice: 1000 }],
    pricesIncludeVat: true,
  }

  test('a receipt carries its folio, date and exact totals', () => {
    expect(folioConsumptionEntryFromDocument(createDocument(receipt))).toEqual({
      type: 39,
      folio: 3,
      issueDate: '2026-10-15',
      netAmount: 840,
      vatAmount: 160,
      totalAmount: 1000,
    })
  })

  test('an exempt receipt carries its exempt amount', () => {
    const document = createDocument({ ...receipt, type: 41, pricesIncludeVat: undefined })
    expect(folioConsumptionEntryFromDocument(document)).toEqual({
      type: 41,
      folio: 3,
      issueDate: '2026-10-15',
      exemptAmount: 1000,
      totalAmount: 1000,
    })
  })

  test('its result builds a report', () => {
    const report = createFolioConsumption({
      cover: reportCover,
      entries: [folioConsumptionEntryFromDocument(createDocument(receipt))],
    })
    expect(report.cover.from).toBe('2026-10-15')
    expect(report.summaries[0]).toMatchObject({ netAmount: 840, vatAmount: 160, totalAmount: 1000 })
  })

  // A credit note that takes back a receipt, with a taxed line and an exempt one, so its line carries every amount.
  const creditNote: DocumentInput = {
    ...base,
    type: 61,
    folio: 7,
    items: [
      { name: 'Café', quantity: 1, unitPrice: 1000 },
      { name: 'Libro', unitPrice: 500, exempt: true },
    ],
    references: [{ documentType: 39, folio: '3', date: '2026-10-15', code: 1, reason: 'Anula boleta' }],
  }

  test('a credit note carries its folio, date, net, VAT, exempt amount and total', () => {
    expect(folioConsumptionEntryFromDocument(createDocument(creditNote))).toEqual({
      type: 61,
      folio: 7,
      issueDate: '2026-10-15',
      netAmount: 1000,
      vatAmount: 190,
      exemptAmount: 500,
      totalAmount: 1690,
    })
  })

  test('the line of a credit note builds a report beside the line of a receipt', () => {
    const report = createFolioConsumption({
      cover: reportCover,
      entries: [receipt, creditNote].map((input) => folioConsumptionEntryFromDocument(createDocument(input))),
    })
    expect(report.summaries.map(({ type }) => type)).toEqual([39, 61])
    expect(report.summaries[1]).toMatchObject({
      netAmount: 1000,
      vatAmount: 190,
      exemptAmount: 500,
      totalAmount: 1690,
      issuedCount: 1,
      usedRanges: [{ from: 7, to: 7 }],
    })
  })

  test('a non-billable amount stays out of the line of a credit note, as it stays out of its total', () => {
    const note = createDocument({
      ...creditNote,
      items: [...creditNote.items, { name: 'Propina', unitPrice: 300, exemptIndicator: 2 }],
    })
    expect(note.header.totals.nonBillableAmount).toBe(300)
    expect(folioConsumptionEntryFromDocument(note)).toMatchObject({
      netAmount: 1000,
      exemptAmount: 500,
      totalAmount: 1690,
    })
  })

  // Field 6 of the format of the report: the total of a summary is the sum of its net, its VAT and its exempt amount. A
  // receipt always adds up; a credit note may carry what a receipt cannot, and then its total is something else.
  test.each<[string, Partial<DocumentInput>, { expected: number; actual: number }]>([
    [
      'withholds its VAT',
      {
        withholdVat: true,
        references: [{ documentType: 46, folio: '7', date: '2026-10-15', code: 3, reason: 'Devolución' }],
      },
      { expected: 1690, actual: 1500 },
    ],
    [
      'carries a deposit guarantee',
      { items: [...creditNote.items, { name: 'Envase', unitPrice: 300, exemptIndicator: 3 }] },
      { expected: 1690, actual: 1990 },
    ],
    [
      'carries another tax',
      {
        items: [{ name: 'Bebida', quantity: 1, unitPrice: 1000, additionalTaxCodes: [27] }],
        totals: {
          netAmount: 1000,
          vatRate: 19,
          vatAmount: 190,
          withholdings: [{ taxCode: 27, rate: 18, amount: 180 }],
          totalAmount: 1370,
        },
      },
      { expected: 1190, actual: 1370 },
    ],
    ['carries a credit of construction companies', { constructionCredit: 123 }, { expected: 1690, actual: 1567 }],
  ])('refuses a credit note that %s, whose line would not add up', (_name, extra, amounts) => {
    const note = createDocument({ ...creditNote, ...extra })
    expect(() => folioConsumptionEntryFromDocument(note)).toThrow(
      expect.objectContaining({ code: 'BOOK_TOTAL_MISMATCH', details: { field: 'totalAmount', ...amounts } }),
    )
  })

  test.each<[string, DocumentInput]>([
    ['an invoice', base],
    [
      'a debit note',
      {
        ...base,
        type: 56,
        references: [{ documentType: 33, folio: '10', date: '2026-10-15', code: 3, reason: 'Corrige monto' }],
      },
    ],
  ])('rejects %s, which the report does not take', (_name, input) => {
    expect(() => folioConsumptionEntryFromDocument(createDocument(input))).toThrow(
      expect.objectContaining({ code: 'INVALID_DOCUMENT_TYPE', details: { field: 'type', type: input.type } }),
    )
  })
})
