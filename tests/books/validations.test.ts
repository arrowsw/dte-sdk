import { normalizeBookEntry } from '../../src/books/entry'
import { buildPurchaseSalesBookXml, createPurchaseSalesBook } from '../../src/books/purchase-sales'
import type { DteError } from '../../src/errors'
import type {
  BookEntryInput,
  BookTotalsInput,
  BookWarning,
  PurchaseSalesBookInput,
  PurchaseSalesCoverInput,
} from '../../src/model/book'
import { purchaseCover, saleCover, SUPPLIER_RUT } from '../support/book-fixtures'
import { RECEIVER_RUT } from '../support/fixtures'

// The numbers are those of "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328" of the SII: 1 to 20 for a line of a
// purchase book, 21 to 41 for a line of a sales book and 42 to 54 for a row of the summary of a sales book.

const failure = (input: PurchaseSalesBookInput): { code: string; details: unknown } => {
  try {
    createPurchaseSalesBook(input)
  } catch (error) {
    return { code: (error as DteError).code, details: (error as DteError).details }
  }
  throw new Error('expected a DteError')
}

const told = (input: PurchaseSalesBookInput): readonly BookWarning[] => createPurchaseSalesBook(input).warnings ?? []

type Fields = Partial<BookEntryInput>

// A row of the summary of type 33 with nothing in it.
const nothing = { type: 33, documentCount: 0, exemptAmount: 0, netAmount: 0, vatAmount: 0, totalAmount: 0 }

// A line of each side the SII objects to nothing of: an invoice of the period with its net amount and its VAT.
const bought = (fields: Fields = {}): BookEntryInput => ({
  type: 33,
  folio: 1,
  date: '2026-10-05',
  counterpartyRut: SUPPLIER_RUT,
  netAmount: 100000,
  vatAmount: 19000,
  ...fields,
})

const sold = (fields: Fields = {}): BookEntryInput => ({ ...bought(), counterpartyRut: RECEIVER_RUT, ...fields })

// The same line with no amount of its own.
const bare = (fields: Fields): Fields => ({ netAmount: undefined, vatAmount: undefined, ...fields })

const purchases = (
  entries: readonly BookEntryInput[],
  cover: Partial<PurchaseSalesCoverInput> = {},
  rest: Partial<PurchaseSalesBookInput> = {},
): PurchaseSalesBookInput => ({ cover: { ...purchaseCover, ...cover }, entries, ...rest })

const sales = (
  entries: readonly BookEntryInput[],
  cover: Partial<PurchaseSalesCoverInput> = {},
): PurchaseSalesBookInput => ({ cover: { ...saleCover, ...cover }, entries })

// A book with common-use VAT states its proportionality factor.
const shared = { commonUseVatFactor: 0.5 } as const

const special = { kind: 'special', notificationFolio: 3 } as const

const purchase = { operation: 'purchase', submission: 'total', index: 0 } as const

describe('what a purchase line is written with', () => {
  const written = (input: BookEntryInput) => normalizeBookEntry(input, purchase).entry

  // The format's field 15 of the purchase detail: "Si en un documento no hay IVA recuperable debe venir con cero".
  test('a net amount without its VAT is written with a VAT of zero (validation 1)', () => {
    expect(written({ type: 61, folio: 1, netAmount: 100 })).toEqual({
      type: 61,
      folio: 1,
      netAmount: 100,
      vatAmount: 0,
      totalAmount: 100,
    })
    expect(written({ type: 61, folio: 1, netAmount: 100, taxRate: 19 })).toMatchObject({ netAmount: 100, vatAmount: 0 })
  })

  test('a VAT without its net amount is written with a net amount of zero (validation 2)', () => {
    expect(written({ type: 61, folio: 1, vatAmount: 19 })).toEqual({
      type: 61,
      folio: 1,
      netAmount: 0,
      vatAmount: 19,
      totalAmount: 19,
    })
  })

  test('a line with no net, exempt or VAT amount is written with a net amount and a VAT of zero (validation 6)', () => {
    expect(written({ type: 61, folio: 1 })).toEqual({ type: 61, folio: 1, netAmount: 0, vatAmount: 0, totalAmount: 0 })
    expect(written({ type: 914, folio: 1, otherTaxes: [{ code: 28, amount: 5 }] })).toMatchObject({
      netAmount: 0,
      vatAmount: 0,
      totalAmount: 5,
    })
  })

  test.each([30, 33, 40, 43, 45, 46])(
    'a document of type %i with its exempt amount alone is written with a net amount and a VAT of zero (validation 11)',
    (type) => {
      expect(written({ type, folio: 1, exemptAmount: 500 })).toEqual({
        type,
        folio: 1,
        exemptAmount: 500,
        netAmount: 0,
        vatAmount: 0,
        totalAmount: 500,
      })
    },
  )

  test.each([29, 32, 34, 55, 56, 60, 61, 108, 901, 914])(
    'a document of type %i with its exempt amount alone is written as given',
    (type) => {
      expect(written({ type, folio: 1, exemptAmount: 500 })).toEqual({
        type,
        folio: 1,
        exemptAmount: 500,
        totalAmount: 500,
      })
    },
  )

  test('an exempt amount beside a net amount, a VAT or a rate does not leave the other two out', () => {
    expect(written({ type: 61, folio: 1, exemptAmount: 500, netAmount: 100 })).toMatchObject({ vatAmount: 0 })
    expect(written({ type: 61, folio: 1, exemptAmount: 500, vatAmount: 19 })).toMatchObject({ netAmount: 0 })
    // With a rate and no net amount the SII took the two as explicit zeros, on any type.
    expect(written({ type: 55, folio: 1, exemptAmount: 500, taxRate: 19 })).toEqual({
      type: 55,
      folio: 1,
      taxRate: 19,
      exemptAmount: 500,
      netAmount: 0,
      vatAmount: 0,
      totalAmount: 500,
    })
  })

  test('a zero the caller states is kept, and a voided line still carries its type and its folio alone', () => {
    expect(written({ type: 34, folio: 1, exemptAmount: 0 })).toEqual({
      type: 34,
      folio: 1,
      exemptAmount: 0,
      totalAmount: 0,
    })
    expect(written({ type: 33, folio: 1, voided: true })).toEqual({ type: 33, folio: 1, voided: true })
  })

  test('the zeros reach the XML of the book', () => {
    const book = createPurchaseSalesBook(purchases([bought(bare({ type: 61, netAmount: 100 }))]))
    expect(buildPurchaseSalesBookXml(book)).toContain('<MntNeto>100</MntNeto>\n<MntIVA>0</MntIVA>')
  })
})

describe('a line of a purchase book', () => {
  const DATED = [30, 32, 33, 34, 40, 43, 45, 46, 55, 56, 60, 61]
  const exempt = (type: number, fields: Fields = {}): BookEntryInput =>
    bought(bare({ type, exemptAmount: 500, ...fields }))

  test.each(DATED)('a document of type %i without its date is refused (validation 7)', (type) => {
    const line = type === 32 || type === 34 ? exempt(type) : bought({ type })
    expect(failure(purchases([bought(), { ...line, date: undefined }]))).toEqual({
      code: 'MISSING_FIELD',
      details: { field: 'date', index: 1, validation: 7 },
    })
  })

  test.each(DATED)('a document of type %i without the RUT of its supplier is refused (validation 8)', (type) => {
    const line = type === 32 || type === 34 ? exempt(type) : bought({ type })
    expect(failure(purchases([{ ...line, counterpartyRut: undefined }]))).toEqual({
      code: 'MISSING_FIELD',
      details: { field: 'counterpartyRut', index: 0, validation: 8 },
    })
  })

  test('the date is asked for before the RUT, and neither of a type the sentences do not name nor of a voided line', () => {
    expect(failure(purchases([bought({ date: undefined, counterpartyRut: undefined })]))).toMatchObject({
      details: { field: 'date', validation: 7 },
    })
    for (const type of [29, 104, 106, 108, 111, 112, 901, 911, 914])
      expect(told(purchases([bought({ type, date: undefined, counterpartyRut: undefined })]))).toEqual([])
    expect(told(purchases([{ type: 33, folio: 1, voided: true }]))).toEqual([])
  })

  test.each([32, 34])('an exempt invoice of type %i takes an exempt amount other than zero (validation 13)', (type) => {
    for (const exemptAmount of [0, undefined])
      expect(failure(purchases([exempt(type, { exemptAmount, vatAmount: 0 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'exemptAmount', index: 0, validation: 13 },
      })
    expect(told(purchases([exempt(type)]))).toEqual([])
  })

  test.each([32, 34])(
    'an exempt invoice of type %i takes no net amount and no VAT but zero (validation 13)',
    (type) => {
      expect(failure(purchases([exempt(type, { netAmount: 1, vatAmount: 0 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'netAmount', index: 0, validation: 13 },
      })
      expect(failure(purchases([exempt(type, { netAmount: -1, vatAmount: 0 })]))).toMatchObject({
        details: { field: 'netAmount', validation: 13 },
      })
      expect(failure(purchases([exempt(type, { netAmount: 0, vatAmount: -1 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'vatAmount', index: 0, validation: 13 },
      })
      expect(failure(purchases([exempt(type, { exemptAmount: -500, netAmount: 0, vatAmount: 1 })]))).toMatchObject({
        details: { field: 'vatAmount', validation: 13 },
      })
      expect(told(purchases([exempt(type, { netAmount: 0, vatAmount: 0 })]))).toEqual([])
    },
  )

  test('the VAT of fixed assets is no more than the VAT of the document (validation 18)', () => {
    expect(failure(purchases([bought({ fixedAssetVatAmount: 19001 })]))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'fixedAssetVatAmount', index: 0, validation: 18 },
    })
    expect(told(purchases([bought({ fixedAssetVatAmount: 19000 })]))).toEqual([])
    expect(told(purchases([bought({ fixedAssetVatAmount: 0 })]))).toEqual([])
    expect(told(purchases([bought()]))).toEqual([])
  })

  test('the VAT of the document is its recoverable, its common-use and its non-recoverable VAT (validation 18)', () => {
    const line = bought({ vatAmount: undefined, commonUseVat: 9000, nonRecoverableVat: [{ code: 1, amount: 10000 }] })
    expect(told(purchases([{ ...line, fixedAssetVatAmount: 19000 }], {}, shared))).toEqual([])
    expect(failure(purchases([{ ...line, fixedAssetVatAmount: 19001 }], {}, shared))).toMatchObject({
      details: { field: 'fixedAssetVatAmount', validation: 18 },
    })
    // A credit note the caller books with amounts below zero.
    const negative = bought({ type: 61, netAmount: -100000, vatAmount: -19000 })
    expect(told(purchases([{ ...negative, fixedAssetVatAmount: 19000 }]))).toEqual([])
    expect(failure(purchases([{ ...negative, fixedAssetVatAmount: 19001 }]))).toMatchObject({
      details: { validation: 18 },
    })
  })

  test('the exception of issuer and receiver is of a credit or a debit note alone (validation 19)', () => {
    for (const type of [29, 30, 33, 46, 914])
      expect(failure(purchases([bought({ type, issuedByBookOwner: true })]))).toEqual({
        code: 'INVALID_OPTION',
        details: { field: 'issuedByBookOwner', index: 0, validation: 19 },
      })
    for (const type of [55, 56, 60, 61, 104, 106, 111, 112])
      expect(told(purchases([bought({ type, issuedByBookOwner: true })]))).toEqual([])
    expect(told(purchases([bought({ issuedByBookOwner: false })]))).toEqual([])
  })

  test.each([30, 33, 40, 43, 45, 46])('a document of type %i without its rate is told (validation 9)', (type) => {
    // A net amount and a VAT above zero take the rate of the tax when none is given, so the line has neither.
    const line = bought({ type, folio: 2, netAmount: 0, vatAmount: 0, exemptAmount: 500 })
    expect(told(purchases([bought(), line]))).toEqual([
      { validation: 9, field: 'entries[1].taxRate' },
      { validation: 12, field: 'entries[1].netAmount' },
    ])
    expect(told(purchases([{ ...line, taxRate: 19 }]))).toEqual([{ validation: 12, field: 'entries[0].netAmount' }])
  })

  test('a rate is asked of no other type (validation 9)', () => {
    for (const type of [29, 32, 34, 55, 56, 60, 61, 914])
      expect(told(purchases([bought(bare({ type, exemptAmount: 500 }))]))).toEqual([])
  })

  test.each([30, 32, 33, 34, 40, 43, 45, 46])(
    'a total of zero on a document of type %i is told (validation 10)',
    (type) => {
      const exemptType = type === 32 || type === 34
      const line = bought(exemptType ? bare({ type, exemptAmount: 500 }) : { type })
      expect(told(purchases([{ ...line, totalAmount: 0 }]))).toEqual([
        { validation: 10, field: 'entries[0].totalAmount' },
      ])
      expect(told(purchases([{ ...line, totalAmount: 1 }]))).toEqual([])
    },
  )

  test('a total of zero is told of no other type (validation 10)', () => {
    for (const type of [29, 55, 56, 60, 61, 914])
      expect(told(purchases([bought({ type, totalAmount: 0 })]))).toEqual([])
  })

  test.each([30, 33, 40, 43, 45, 46])(
    'a net amount of zero on a document of type %i is told (validation 12)',
    (type) => {
      expect(told(purchases([bought({ type, netAmount: 0, vatAmount: 0, exemptAmount: 500, taxRate: 19 })]))).toEqual([
        { validation: 12, field: 'entries[0].netAmount' },
      ])
      // Left out, it is written as zero.
      expect(told(purchases([bought(bare({ type, exemptAmount: 500, taxRate: 19 }))]))).toEqual([
        { validation: 12, field: 'entries[0].netAmount' },
      ])
      expect(told(purchases([bought({ type, netAmount: -100000, vatAmount: -19000, taxRate: 19 })]))).toEqual([])
    },
  )

  test('a net amount of zero is told of no other type (validation 12)', () => {
    for (const type of [29, 55, 56, 60, 61, 914])
      expect(told(purchases([bought({ type, netAmount: 0, vatAmount: 0, exemptAmount: 500 })]))).toEqual([])
  })

  describe('the VAT against the rate by the net amount (validation 15)', () => {
    const off = [{ validation: 15, field: 'entries[0].vatAmount' }]

    test('a VAT that no rounding of the rate by the net amount gives is told', () => {
      // 19 % of 105 is 19.95.
      expect(told(purchases([bought({ netAmount: 105, vatAmount: 18 })]))).toEqual(off)
      expect(told(purchases([bought({ netAmount: 105, vatAmount: 19 })]))).toEqual([])
      expect(told(purchases([bought({ netAmount: 105, vatAmount: 20 })]))).toEqual([])
      expect(told(purchases([bought({ netAmount: 105, vatAmount: 21 })]))).toEqual(off)
      // 19 % of 100 is 19, a whole number: nothing else is it.
      expect(told(purchases([bought({ netAmount: 100, vatAmount: 20 })]))).toEqual(off)
      expect(told(purchases([bought({ netAmount: 100, vatAmount: 18 })]))).toEqual(off)
    })

    test('below zero it is held the same way', () => {
      const note = (vatAmount: number): BookEntryInput => bought({ type: 61, netAmount: -105, vatAmount })
      expect(told(purchases([note(-19)]))).toEqual([])
      expect(told(purchases([note(-20)]))).toEqual([])
      expect(told(purchases([note(-18)]))).toEqual(off)
      expect(told(purchases([note(-21)]))).toEqual(off)
    })

    test('the VAT is the recoverable, the common-use and the non-recoverable one together, whatever the rate written', () => {
      const line = bought({ netAmount: 30000, vatAmount: undefined })
      expect(told(purchases([{ ...line, commonUseVat: 5700 }], {}, shared))).toEqual([])
      expect(told(purchases([{ ...line, nonRecoverableVat: [{ code: 1, amount: 5700 }] }]))).toEqual([])
      expect(
        told(
          purchases(
            [{ ...line, vatAmount: 1700, commonUseVat: 3000, nonRecoverableVat: [{ code: 1, amount: 1000 }] }],
            {},
            shared,
          ),
        ),
      ).toEqual([])
      expect(told(purchases([{ ...line, commonUseVat: 5701 }], {}, shared))).toEqual(off)
      expect(told(purchases([{ ...line, nonRecoverableVat: [{ code: 1, amount: 5699 }] }]))).toEqual(off)
    })

    test('a net amount written without its VAT, and a VAT without its net amount, are told', () => {
      expect(told(purchases([bought(bare({ type: 61, netAmount: 100 }))]))).toEqual(off)
      expect(told(purchases([bought(bare({ type: 61, vatAmount: 19 }))]))).toEqual(off)
      expect(told(purchases([bought(bare({ type: 61 }))]))).toEqual([])
    })

    test('it is not looked at under the tax of Law 18.211, nor before the rate was 19 %', () => {
      expect(told(purchases([bought({ type: 108, taxKind: 'freeZone', vatAmount: 1 })]))).toEqual([])
      expect(told(purchases([bought({ type: 108, taxKind: 'vat', vatAmount: 1 })]))).toEqual(off)
      const before = bought({ date: '2003-09-10', netAmount: 1000, vatAmount: 180 })
      expect(told(purchases([before], { period: '2003-09' }))).toEqual([])
      expect(told(purchases([{ ...before, date: '2003-10-10' }], { period: '2003-10' }))).toEqual(off)
    })

    test('an amount of more digits than a number holds whole is compared exactly', () => {
      // 19 % of 9,007,199,254,740,900 is 1,711,367,858,400,771.
      const netAmount = 9_007_199_254_740_900
      expect(told(purchases([bought({ netAmount, vatAmount: 1_711_367_858_400_771 })]))).toEqual([])
      expect(told(purchases([bought({ netAmount, vatAmount: 1_711_367_858_400_772 })]))).toEqual(off)
      expect(told(purchases([bought({ netAmount, vatAmount: 1_711_367_858_400_770 })]))).toEqual(off)
    })
  })

  describe('recoverable VAT of the period or of the two before it (validation 17)', () => {
    const late = [{ validation: 17, field: 'entries[0].date' }]

    test('a document with recoverable VAT dated out of them is told', () => {
      expect(told(purchases([bought({ date: '2026-07-31' })]))).toEqual(late)
      expect(told(purchases([bought({ date: '2026-08-01' })]))).toEqual([])
      expect(told(purchases([bought({ date: '2026-10-31' })]))).toEqual([])
      expect(told(purchases([bought({ date: '2026-11-01' })]))).toEqual(late)
      expect(told(purchases([bought({ date: '2025-10-05' })]))).toEqual(late)
    })

    test('the two periods before January are of the year before', () => {
      const january = { period: '2026-01' }
      expect(told(purchases([bought({ date: '2025-11-01' })], january))).toEqual([])
      expect(told(purchases([bought({ date: '2025-10-31' })], january))).toEqual(late)
      expect(told(purchases([bought({ date: '2025-01-15' })], january))).toEqual(late)
    })

    test('it is not told of a document without recoverable VAT, nor in a book that covers more than one period', () => {
      const exempt = bought(bare({ type: 34, exemptAmount: 500, date: '2026-01-05' }))
      expect(told(purchases([exempt]))).toEqual([])
      const commonUse = bought({ date: '2026-01-05', vatAmount: undefined, commonUseVat: 19000 })
      expect(told(purchases([commonUse], {}, shared))).toEqual([])
      const note = bought({ type: 61, date: '2026-01-05', netAmount: -100000, vatAmount: -19000 })
      expect(told(purchases([note]))).toEqual([])
      expect(told(purchases([bought({ date: '2026-12-05' })], special))).toEqual([])
    })
  })

  describe('a document entered twice (validation 20)', () => {
    test('the second line with the type, the folio and the RUT of an earlier one is told, each time', () => {
      expect(told(purchases([bought(), bought({ folio: 2 }), bought(), bought()]))).toEqual([
        { validation: 20, field: 'entries[2].folio' },
        { validation: 20, field: 'entries[3].folio' },
      ])
    })

    test('another type, another folio or another RUT is another document', () => {
      expect(
        told(
          purchases([bought(), bought({ type: 30 }), bought({ folio: 2 }), bought({ counterpartyRut: RECEIVER_RUT })]),
        ),
      ).toEqual([])
      // The RUT is compared as the book writes it.
      expect(told(purchases([bought(), bought({ counterpartyRut: '10.000.004-0' })]))).toEqual([
        { validation: 20, field: 'entries[1].folio' },
      ])
    })

    test('a voided folio and a line an adjustment takes out are not the document entered again', () => {
      expect(told(purchases([bought(), { type: 33, folio: 1, voided: true }]))).toEqual([])
      const adjustment = { submission: 'adjustment' } as const
      expect(told(purchases([bought({ adjustment: 'remove' }), bought({ adjustment: 'add' })], adjustment))).toEqual([])
      // Kept totals that hold both lines it takes out, so the summary of the period does not fall below zero.
      const kept = {
        previousTotals: [{ ...nothing, documentCount: 2, netAmount: 200000, vatAmount: 38000, totalAmount: 238000 }],
      }
      expect(
        told(purchases([bought({ adjustment: 'remove' }), bought({ adjustment: 'remove' })], adjustment, kept)),
      ).toEqual([{ validation: 20, field: 'entries[1].folio' }])
      // Left out, the operation of an adjustment is to add.
      expect(told(purchases([bought(), bought({ adjustment: 'add' })], adjustment))).toEqual([
        { validation: 20, field: 'entries[1].folio' },
      ])
    })
  })

  test('nothing of the sales book is held on a purchase line', () => {
    const line = bought({ date: '2026-09-05', taxKind: 'freeZone', vatNotWithheld: 5, periodAmount: 7 })
    expect(told(purchases([line]))).toEqual([])
    const settlement = { issuerRut: SUPPLIER_RUT, netValue: 100, vatValue: 50 }
    expect(told(purchases([bought({ type: 43, settlement })]))).toEqual([])
  })
})

describe('a line of a sales book', () => {
  const DATED = [30, 32, 33, 34, 40, 43, 45, 46, 55, 56, 60, 61, 101, 104, 106, 110, 111, 112]
  const EXEMPT_ONLY = [32, 34, 101, 104, 106, 110, 111, 112]
  const lineOf = (type: number): BookEntryInput =>
    EXEMPT_ONLY.includes(type) ? sold(bare({ type, exemptAmount: 500 })) : sold({ type })

  test.each(DATED)('a document of type %i without its date is refused (validation 23)', (type) => {
    expect(failure(sales([sold(), { ...lineOf(type), date: undefined }]))).toEqual({
      code: 'MISSING_FIELD',
      details: { field: 'date', index: 1, validation: 23 },
    })
  })

  test.each(DATED.filter((type) => type !== 45 && type !== 46))(
    'a document of type %i without the RUT of its receiver is refused (validation 24)',
    (type) => {
      expect(failure(sales([{ ...lineOf(type), counterpartyRut: undefined }]))).toEqual({
        code: 'MISSING_FIELD',
        details: { field: 'counterpartyRut', index: 0, validation: 24 },
      })
    },
  )

  test('a purchase invoice goes without a RUT, and a type the sentences do not name without date or RUT', () => {
    for (const type of [45, 46]) expect(told(sales([sold({ type, counterpartyRut: undefined })]))).toEqual([])
    for (const type of [29, 102, 108, 109, 901, 902, 903])
      expect(
        told(sales([sold(bare({ type, exemptAmount: 500, date: undefined, counterpartyRut: undefined }))])),
      ).toEqual([])
    expect(told(sales([{ type: 33, folio: 1, voided: true }]))).toEqual([])
    expect(failure(sales([sold({ date: undefined, counterpartyRut: undefined })]))).toMatchObject({
      details: { field: 'date', validation: 23 },
    })
  })

  test.each([30, 33])('an invoice of type %i with every amount in zero is refused (validation 28)', (type) => {
    expect(failure(sales([sold(bare({ type, taxRate: 19 }))]))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'netAmount', index: 0, validation: 28 },
    })
    expect(
      failure(sales([sold({ type, netAmount: 0, vatAmount: 0, exemptAmount: 0, totalAmount: 0, taxRate: 19 })])),
    ).toEqual({ code: 'INVALID_AMOUNT', details: { field: 'netAmount', index: 0, validation: 28 } })
  })

  test.each([30, 33])(
    'an invoice of type %i whose net amount alone is zero is built and told (validation 28)',
    (type) => {
      const zeroNet = [{ validation: 28, field: 'entries[0].netAmount' }]
      expect(told(sales([sold(bare({ type, exemptAmount: 500, taxRate: 19 }))]))).toEqual(zeroNet)
      expect(told(sales([sold({ type, netAmount: 0, vatAmount: 19, taxRate: 19 })]))).toEqual([
        ...zeroNet,
        { validation: 32, field: 'entries[0].vatAmount' },
      ])
      // A total alone, which is not the one of the formula, is an amount other than zero too.
      expect(told(sales([sold(bare({ type, totalAmount: 5, taxRate: 19 }))]))).toEqual(zeroNet)
      // And so is each of the others beside a total the caller states as zero.
      const zeroTotal = { validation: 26, field: 'entries[0].totalAmount' }
      expect(told(sales([sold(bare({ type, exemptAmount: 500, totalAmount: 0, taxRate: 19 }))]))).toEqual([
        zeroTotal,
        ...zeroNet,
      ])
      expect(told(sales([sold({ type, netAmount: 0, vatAmount: 19, totalAmount: 0, taxRate: 19 })]))).toEqual([
        zeroTotal,
        ...zeroNet,
        { validation: 32, field: 'entries[0].vatAmount' },
      ])
      expect(told(sales([sold({ type, netAmount: 100, vatAmount: 0, totalAmount: 0, taxRate: 19 })]))).toEqual([
        zeroTotal,
        { validation: 32, field: 'entries[0].vatAmount' },
      ])
    },
  )

  test('the amount other than zero is asked of an invoice alone (validation 28)', () => {
    for (const type of [29, 40, 43, 45, 46, 55, 56, 60, 61])
      expect(told(sales([sold(bare({ type, taxRate: 19, totalAmount: 1 }))]))).toEqual([])
  })

  test.each([32, 34])('an exempt invoice of type %i takes an exempt amount other than zero (validation 29)', (type) => {
    for (const exemptAmount of [0, undefined])
      expect(failure(sales([sold(bare({ type, exemptAmount }))]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'exemptAmount', index: 0, validation: 29 },
      })
    expect(told(sales([sold(bare({ type, exemptAmount: 500 }))]))).toEqual([])
  })

  test.each([32, 34])(
    'an exempt invoice of type %i takes no net amount and no VAT but zero (validation 29)',
    (type) => {
      expect(failure(sales([sold({ type, exemptAmount: 500, netAmount: 1, vatAmount: 0 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'netAmount', index: 0, validation: 29 },
      })
      expect(failure(sales([sold({ type, exemptAmount: 500, netAmount: 0, vatAmount: 1 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'vatAmount', index: 0, validation: 29 },
      })
      expect(failure(sales([sold({ type, exemptAmount: -500, netAmount: -1, vatAmount: 0 })]))).toMatchObject({
        details: { field: 'netAmount', validation: 29 },
      })
      expect(failure(sales([sold({ type, exemptAmount: 500, netAmount: 0, vatAmount: -1 })]))).toMatchObject({
        details: { field: 'vatAmount', validation: 29 },
      })
      expect(told(sales([sold({ type, exemptAmount: 500, netAmount: 0, vatAmount: 0 })]))).toEqual([])
    },
  )

  describe('the VAT withheld and the VAT not withheld (validation 31)', () => {
    const FIELDS = ['totalVatWithheld', 'partialVatWithheld', 'vatNotWithheld'] as const

    test.each(FIELDS)(
      '%s above zero is refused on a document that is not a settlement, a purchase invoice or a note',
      (field) => {
        for (const type of [29, 30, 33, 101, 110])
          expect(failure(sales([sold({ type, [field]: 19000 })]))).toEqual({
            code: 'INVALID_OPTION',
            details: { field, index: 0, validation: 31 },
          })
      },
    )

    test.each(FIELDS)(
      '%s is taken on a settlement, a purchase invoice and a note, and in zero on any type',
      (field) => {
        for (const type of [40, 43, 45, 46, 55, 56, 60, 61, 103, 104, 106, 111, 112])
          expect(told(sales([sold({ type, [field]: 19000 })]))).toEqual([])
        expect(createPurchaseSalesBook(sales([sold({ [field]: 0 })])).entries[0][field]).toBe(0)
      },
    )
  })

  describe('the month of the document and the month of the book (validation 35)', () => {
    const refused = { code: 'INVALID_DATE', details: { field: 'date', index: 0, validation: 35 } }

    test('a document dated in another month is refused', () => {
      expect(failure(sales([sold({ date: '2026-09-30' })]))).toEqual(refused)
      expect(failure(sales([sold({ date: '2026-11-01' })]))).toEqual(refused)
      expect(failure(sales([sold({ date: '2025-10-05' })]))).toEqual(refused)
      expect(told(sales([sold({ date: '2026-10-01' }), sold({ folio: 2, date: '31-10-2026' })]))).toEqual([])
    })

    test('unless it bills periodic home services, or the book covers more than one period', () => {
      expect(told(sales([sold({ date: '2026-09-30', serviceIndicator: 1 })]))).toEqual([])
      for (const serviceIndicator of [2, 3] as const)
        expect(failure(sales([sold({ date: '2026-09-30', serviceIndicator })]))).toEqual(refused)
      expect(told(sales([sold({ date: '2026-12-05' })], special))).toEqual([])
    })

    test('a document without a date, of a type that goes without one, is not held to the month', () => {
      expect(told(sales([sold(bare({ type: 109, exemptAmount: 500, date: undefined }))]))).toEqual([])
    })
  })

  // The total of a sale line has no term for the tickets (field 36 of the sales detail), which the format gives an
  // exempt invoice ("Sólo ventas con Factura Exenta"): they are a part of its exempt amount, not another amount.
  test('an exempt invoice that carries tickets carries its exempt amount too (validation 29)', () => {
    for (const field of ['domesticTickets', 'internationalTickets'] as const) {
      expect(failure(sales([sold(bare({ type: 34, [field]: 500 }))]))).toMatchObject({
        details: { field: 'exemptAmount', validation: 29 },
      })
      expect(told(sales([sold(bare({ type: 34, exemptAmount: 500, [field]: 500 }))]))).toEqual([])
    }
  })

  // The format's example of an adjustment takes a line out with every value it had (section 1.3, d).
  test('a line an adjustment takes out is held as any other', () => {
    const adjustment = { submission: 'adjustment' } as const
    expect(failure(sales([{ type: 33, folio: 1, adjustment: 'remove' }], adjustment))).toMatchObject({
      details: { field: 'date', index: 0, validation: 23 },
    })
    expect(failure(sales([sold(bare({ adjustment: 'remove' }))], adjustment))).toMatchObject({
      details: { field: 'netAmount', index: 0, validation: 28 },
    })
    // Over kept totals that hold the line, so the summary of the period does not fall below zero.
    const kept = [{ ...nothing, documentCount: 1, netAmount: 100000, vatAmount: 19000, totalAmount: 119000 }]
    expect(told({ ...sales([sold({ adjustment: 'remove' })], adjustment), previousTotals: kept })).toEqual([])
    expect(failure(purchases([{ type: 33, folio: 1, adjustment: 'remove' }], adjustment))).toMatchObject({
      details: { field: 'date', index: 0, validation: 7 },
    })
  })

  test('the exception of issuer and receiver is of a credit or a debit note alone (validation 39)', () => {
    for (const type of [29, 30, 33, 46, 110])
      expect(failure(sales([sold({ type, issuedByBookOwner: true })]))).toEqual({
        code: 'INVALID_OPTION',
        details: { field: 'issuedByBookOwner', index: 0, validation: 39 },
      })
    for (const type of [55, 56, 60, 61, 104, 106, 111, 112])
      expect(told(sales([sold({ type, issuedByBookOwner: true })]))).toEqual([])
  })

  test.each([30, 33, 40, 43, 45, 46, 103])('a document of type %i without its rate is told (validation 25)', (type) => {
    const line = sold({ type, netAmount: -100000, vatAmount: -19000 })
    expect(told(sales([line]))).toEqual([{ validation: 25, field: 'entries[0].taxRate' }])
    expect(told(sales([{ ...line, taxRate: 19 }]))).toEqual([])
  })

  test('a rate is asked of no other type (validation 25)', () => {
    for (const type of [29, 32, 34, 55, 56, 60, 61, 110])
      expect(told(sales([sold(bare({ type, exemptAmount: 500 }))]))).toEqual([])
  })

  test.each([30, 33, 45, 46, 101, 110])('a total of zero on a document of type %i is told (validation 26)', (type) => {
    const line = type > 100 ? sold(bare({ type, exemptAmount: 500 })) : sold({ type })
    expect(told(sales([{ ...line, totalAmount: 0 }]))).toEqual([{ validation: 26, field: 'entries[0].totalAmount' }])
    expect(told(sales([{ ...line, totalAmount: 1 }]))).toEqual([])
  })

  test('a total of zero is told of no other type (validation 26)', () => {
    for (const type of [29, 40, 43, 55, 56, 60, 61, 103])
      expect(told(sales([sold({ type, totalAmount: 0 })]))).toEqual([])
    for (const type of [104, 106, 111, 112])
      expect(told(sales([sold(bare({ type, exemptAmount: 500, totalAmount: 0 }))]))).toEqual([])
  })

  describe('the VAT against the rate by the net amount (validation 32)', () => {
    const off = [{ validation: 32, field: 'entries[0].vatAmount' }]

    test('a VAT that no rounding of the rate by the net amount gives is told', () => {
      expect(told(sales([sold({ netAmount: 105, vatAmount: 18 })]))).toEqual(off)
      expect(told(sales([sold({ netAmount: 105, vatAmount: 19 })]))).toEqual([])
      expect(told(sales([sold({ netAmount: 105, vatAmount: 20 })]))).toEqual([])
      expect(told(sales([sold({ netAmount: 105, vatAmount: 21 })]))).toEqual(off)
      expect(told(sales([sold({ type: 61, netAmount: -105, vatAmount: -20 })]))).toEqual([])
      expect(told(sales([sold({ type: 61, netAmount: -105, vatAmount: -21 })]))).toEqual(off)
    })

    test('a net amount written without its VAT is told, and an exempt document is not', () => {
      expect(told(sales([sold({ type: 61, vatAmount: undefined })]))).toEqual(off)
      expect(told(sales([sold(bare({ type: 34, exemptAmount: 500 }))]))).toEqual([])
    })

    test('it is the rate in force that is held, whatever the line writes, and not before it was 19 %', () => {
      expect(told(sales([sold({ taxRate: 10, vatAmount: 10000 })]))).toEqual(off)
      expect(told(sales([sold({ taxRate: 10 })]))).toEqual([])
      const before = sold({ date: '2003-09-10', netAmount: 1000, vatAmount: 180 })
      expect(told(sales([before], { period: '2003-09' }))).toEqual([])
      expect(told(sales([{ ...before, date: '2003-10-10' }], { period: '2003-10' }))).toEqual(off)
    })
  })

  test('the amount of the period is the total and the amount that is not billable (validation 34)', () => {
    const off = [{ validation: 34, field: 'entries[0].periodAmount' }]
    expect(told(sales([sold({ nonBillableAmount: 1000, periodAmount: 120000 })]))).toEqual([])
    expect(told(sales([sold({ nonBillableAmount: 1000, periodAmount: 120001 })]))).toEqual(off)
    expect(told(sales([sold({ nonBillableAmount: 1000, periodAmount: 119000 })]))).toEqual(off)
    expect(told(sales([sold({ nonBillableAmount: -1000, periodAmount: 118000 })]))).toEqual([])
    expect(told(sales([sold({ periodAmount: 119000 })]))).toEqual([])
    expect(told(sales([sold({ periodAmount: 0 })]))).toEqual(off)
    // Without the amount of the period there is nothing to hold.
    expect(told(sales([sold({ nonBillableAmount: 1000 })]))).toEqual([])
  })

  // The format's field 23 of the sales detail: "Monto IVA = IVA propio + IVA Terceros".
  describe('the own VAT, the VAT of third parties and the VAT (validation 36)', () => {
    const off = [{ validation: 36, field: 'entries[0].ownVatAmount' }]

    test('a VAT that is not the two together is told', () => {
      expect(told(sales([sold({ ownVatAmount: 4000, thirdPartyVatAmount: 15000 })]))).toEqual([])
      expect(told(sales([sold({ ownVatAmount: 4000, thirdPartyVatAmount: 15001 })]))).toEqual(off)
      expect(told(sales([sold({ ownVatAmount: 4000, thirdPartyVatAmount: 14999 })]))).toEqual(off)
    })

    test('one of them alone is held with the other as zero', () => {
      expect(told(sales([sold({ ownVatAmount: 19000 })]))).toEqual([])
      expect(told(sales([sold({ thirdPartyVatAmount: 19000 })]))).toEqual([])
      expect(told(sales([sold({ ownVatAmount: 0, thirdPartyVatAmount: 19000 })]))).toEqual([])
      expect(told(sales([sold({ ownVatAmount: 0 })]))).toEqual(off)
      expect(told(sales([sold({ thirdPartyVatAmount: 18999 })]))).toEqual(off)
    })

    test('a line without either is held to nothing, and so is a line of a purchase book', () => {
      expect(told(sales([sold()]))).toEqual([])
      expect(told(purchases([bought({ ownVatAmount: 1, thirdPartyVatAmount: 1 })]))).toEqual([])
    })

    test('amounts below zero add up as any other, as on a settlement invoice', () => {
      const settled = (fields: Fields): BookEntryInput =>
        sold({ type: 43, taxRate: 19, netAmount: -100000, vatAmount: -19000, ...fields })
      expect(told(sales([settled({ ownVatAmount: 1000, thirdPartyVatAmount: -20000 })]))).toEqual([])
      expect(told(sales([settled({ ownVatAmount: -1000, thirdPartyVatAmount: -20000 })]))).toEqual(off)
    })

    test('a document without VAT is held to a split of zero', () => {
      const exempt = (fields: Fields): BookEntryInput => sold(bare({ type: 34, exemptAmount: 500, ...fields }))
      expect(told(sales([exempt({ ownVatAmount: 0, thirdPartyVatAmount: 0 })]))).toEqual([])
      expect(told(sales([exempt({ thirdPartyVatAmount: 5 })]))).toEqual(off)
    })

    // A line of a type that only comes summed is held as any other, and its row of the summary too (validation 54),
    // as its VAT is by validations 32 and 51.
    test('a line of receipts given in the detail is told on the line and on its row', () => {
      const receipts = { type: 39, folio: 9, date: '2026-10-05', netAmount: 1000, vatAmount: 190 }
      expect(told(sales([{ ...receipts, ownVatAmount: 40, thirdPartyVatAmount: 150 }]))).toEqual([])
      expect(told(sales([{ ...receipts, ownVatAmount: 40 }]))).toEqual([
        { validation: 36, field: 'entries[0].ownVatAmount' },
        { validation: 54, field: 'periodTotals[0].ownVatAmount' },
      ])
    })
  })

  describe('the VAT withheld, the VAT not withheld and the VAT (validation 37)', () => {
    const off = [{ validation: 37, field: 'entries[0].vatAmount' }]
    const invoice = (fields: Fields): BookEntryInput => sold({ type: 46, netAmount: 20000, vatAmount: 3800, ...fields })

    test('a VAT that is not the three together is told when one of them is above zero', () => {
      expect(told(sales([invoice({ totalVatWithheld: 3800 })]))).toEqual([])
      expect(told(sales([invoice({ totalVatWithheld: 3799 })]))).toEqual(off)
      expect(told(sales([invoice({ partialVatWithheld: 1000 })]))).toEqual(off)
      expect(told(sales([invoice({ partialVatWithheld: 1000, vatNotWithheld: 2800 })]))).toEqual([])
      expect(told(sales([invoice({ vatNotWithheld: 3800 })]))).toEqual([])
      expect(told(sales([invoice({ vatNotWithheld: 3801 })]))).toEqual(off)
      expect(told(sales([invoice({ totalVatWithheld: 1000, partialVatWithheld: 800, vatNotWithheld: 2000 })]))).toEqual(
        [],
      )
    })

    test('with none of them above zero the VAT is held to nothing', () => {
      expect(told(sales([invoice({})]))).toEqual([])
      expect(told(sales([invoice({ totalVatWithheld: 0, partialVatWithheld: 0, vatNotWithheld: 0 })]))).toEqual([])
    })
  })

  describe('the VAT of the commissions of a settlement invoice (validation 38)', () => {
    const off = [{ validation: 38, field: 'entries[0].settlement.vatValue' }]
    const settled = (type: number, settlement: Partial<NonNullable<BookEntryInput['settlement']>>): BookEntryInput =>
      sold({ type, taxRate: 19, settlement: { issuerRut: SUPPLIER_RUT, ...settlement } })

    test.each([40, 43])('on a document of type %i one that is not the rate by their net value is told', (type) => {
      expect(told(sales([settled(type, { netValue: 105, vatValue: 20 })]))).toEqual([])
      expect(told(sales([settled(type, { netValue: 105, vatValue: 19 })]))).toEqual([])
      expect(told(sales([settled(type, { netValue: 105, vatValue: 21 })]))).toEqual(off)
      expect(told(sales([settled(type, { netValue: 105 })]))).toEqual(off)
      expect(told(sales([settled(type, { vatValue: 1 })]))).toEqual(off)
      expect(told(sales([settled(type, { exemptValue: 500 })]))).toEqual([])
      expect(told(sales([settled(type, { netValue: -105, vatValue: -20 })]))).toEqual([])
      expect(told(sales([sold({ type, taxRate: 19 })]))).toEqual([])
    })

    test('it is held on a settlement invoice alone', () => {
      expect(told(sales([settled(33, { netValue: 105, vatValue: 50 })]))).toEqual([])
    })
  })

  test('the tax of Law 18.211 is of a request to register an invoice alone (validation 40)', () => {
    expect(told(sales([sold({ taxKind: 'freeZone' })]))).toEqual([{ validation: 40, field: 'entries[0].taxKind' }])
    expect(told(sales([sold({ type: 108, taxKind: 'freeZone' })]))).toEqual([])
    expect(told(sales([sold({ taxKind: 'vat' })]))).toEqual([])
    // Under it the rate is the one of that law, so the VAT is not held to the rate of the VAT.
    expect(told(sales([sold({ type: 108, taxKind: 'freeZone', vatAmount: 1 })]))).toEqual([])
    expect(told(sales([sold({ type: 108, vatAmount: 1 })]))).toEqual([
      { validation: 32, field: 'entries[0].vatAmount' },
    ])
  })

  test('a document entered twice is told (validation 41)', () => {
    expect(told(sales([sold(), sold({ folio: 2 }), sold()]))).toEqual([{ validation: 41, field: 'entries[2].folio' }])
    expect(told(sales([sold(), sold({ counterpartyRut: SUPPLIER_RUT })]))).toEqual([])
    // A purchase invoice goes without a RUT: two without one are the same document.
    const open = sold({ type: 46, counterpartyRut: undefined })
    expect(told(sales([open, open]))).toEqual([{ validation: 41, field: 'entries[1].folio' }])
  })

  test('nothing of the purchase book is held on a sale line', () => {
    expect(told(sales([sold({ fixedAssetVatAmount: 99999 })]))).toEqual([])
  })
})

describe('a row of the summary of a sales book', () => {
  const rows = (
    summaryOnlyTotals: readonly BookTotalsInput[],
    rest: Partial<PurchaseSalesBookInput> = {},
  ): PurchaseSalesBookInput => ({ cover: saleCover, summaryOnlyTotals, ...rest })
  const receipts = (fields: Partial<BookTotalsInput> = {}): BookTotalsInput => ({
    type: 39,
    documentCount: 120,
    netAmount: 840000,
    vatAmount: 159600,
    totalAmount: 999600,
    ...fields,
  })
  const exemptReceipts = (fields: Partial<BookTotalsInput> = {}): BookTotalsInput => ({
    type: 41,
    documentCount: 3,
    exemptAmount: 9000,
    totalAmount: 9000,
    ...fields,
  })

  test.each([35, 39])('the row of the receipts of type %i takes a net amount above zero (validation 46)', (type) => {
    for (const netAmount of [0, -1, undefined])
      expect(failure(rows([receipts({ type, netAmount, vatAmount: 0, totalAmount: 5 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'netAmount', type, validation: 46 },
      })
    expect(told(rows([receipts({ type })]))).toEqual([])
  })

  test.each([38, 41])(
    'the row of the exempt receipts of type %i takes an exempt amount above zero (validation 47)',
    (type) => {
      for (const exemptAmount of [0, -1, undefined])
        expect(failure(rows([exemptReceipts({ type, exemptAmount })]))).toEqual({
          code: 'INVALID_AMOUNT',
          details: { field: 'exemptAmount', type, validation: 47 },
        })
      expect(told(rows([exemptReceipts({ type })]))).toEqual([])
    },
  )

  test.each([38, 41])(
    'the row of the exempt receipts of type %i takes no net amount and no VAT (validation 47)',
    (type) => {
      expect(failure(rows([exemptReceipts({ type, netAmount: 1 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'netAmount', type, validation: 47 },
      })
      expect(failure(rows([exemptReceipts({ type, vatAmount: -1 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'vatAmount', type, validation: 47 },
      })
      expect(failure(rows([exemptReceipts({ type, netAmount: -1 })]))).toMatchObject({
        details: { field: 'netAmount' },
      })
      expect(failure(rows([exemptReceipts({ type, vatAmount: 1 })]))).toMatchObject({ details: { field: 'vatAmount' } })
    },
  )

  test.each([
    [919, 'domesticTickets', 49],
    [924, 'internationalTickets', 50],
  ] as const)(
    'the row of the tickets of type %i takes an exempt amount or %s above zero',
    (type, field, validation) => {
      const refused = { code: 'INVALID_AMOUNT', details: { field, type, validation } }
      expect(failure(rows([{ type, documentCount: 4 }]))).toEqual(refused)
      expect(failure(rows([{ type, exemptAmount: 0, [field]: 0 }]))).toEqual(refused)
      expect(failure(rows([{ type, exemptAmount: -5, [field]: 0, totalAmount: -5 }]))).toEqual(refused)
      // The tickets of the other kind are not its own.
      const other = field === 'domesticTickets' ? 'internationalTickets' : 'domesticTickets'
      expect(failure(rows([{ type, [other]: 700, totalAmount: 700 }]))).toEqual(refused)
      expect(told(rows([{ type, exemptAmount: 700, totalAmount: 700 }]))).toEqual([])
      expect(told(rows([{ type, [field]: 700, totalAmount: 700 }]))).toEqual([])
    },
  )

  test.each([35, 38, 39, 41])(
    'a total that is not above zero on the row of type %i is told (validation 44)',
    (type) => {
      const row = type === 35 || type === 39 ? receipts({ type }) : exemptReceipts({ type })
      for (const totalAmount of [0, -1])
        expect(told(rows([{ ...row, totalAmount }])).filter(({ validation }) => validation === 44)).toEqual([
          { validation: 44, field: 'periodTotals[0].totalAmount' },
        ])
      expect(told(rows([row]))).toEqual([])
    },
  )

  test('a total in zero is told of the receipts alone (validation 44)', () => {
    expect(told(rows([{ type: 920, documentCount: 1 }]))).toEqual([])
  })

  describe('the VAT of the receipts against the rate by their net amount (validation 51)', () => {
    const off = [{ validation: 51, field: 'periodTotals[0].vatAmount' }]
    // 19 % of 840,000 is 159,600; each receipt rounds its own VAT, so the row may be a peso off for each.
    const vatOf = (vatAmount: number, fields: Partial<BookTotalsInput> = {}): BookTotalsInput =>
      receipts({ vatAmount, totalAmount: 840000 + vatAmount, ...fields })

    test.each([35, 39])('on the row of type %i a VAT further off than a peso for each receipt is told', (type) => {
      expect(told(rows([vatOf(159600 + 120, { type })]))).toEqual([])
      expect(told(rows([vatOf(159600 - 120, { type })]))).toEqual([])
      expect(told(rows([vatOf(159600 + 121, { type })]))).toEqual(off)
      expect(told(rows([vatOf(159600 - 121, { type })]))).toEqual(off)
    })

    test('a row that does not say how many receipts it adds up is given one peso', () => {
      expect(told(rows([vatOf(159601, { documentCount: undefined })]))).toEqual([])
      expect(told(rows([vatOf(159602, { documentCount: undefined })]))).toEqual(off)
      // A row that adds up fewer receipts than none is refused: `TotDoc` is a `nonNegativeInteger`.
      expect(failure(rows([vatOf(159602, { documentCount: -3 })]))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'documentCount', type: 39, actual: -3 },
      })
    })

    test('it is held on no other row, nor before the rate was 19 %', () => {
      expect(told(rows([{ type: 920, netAmount: 1000, vatAmount: 5, totalAmount: 1005 }]))).toEqual([])
      expect(told({ ...rows([vatOf(151200)]), cover: { ...saleCover, period: '2003-09' } })).toEqual([])
    })
  })

  describe('the total of a row against its amounts (validation 52)', () => {
    const off = [{ validation: 52, field: 'periodTotals[0].totalAmount' }]

    test('one that is not the net, the exempt, the VAT and the tickets together is told', () => {
      expect(told(rows([receipts({ totalAmount: 999601 })]))).toEqual(off)
      expect(told(rows([receipts({ exemptAmount: 400, totalAmount: 1000000 })]))).toEqual([])
      const tickets = { type: 919, domesticTickets: 700, internationalTickets: 50, exemptAmount: 20 }
      expect(told(rows([{ ...tickets, totalAmount: 770 }]))).toEqual([])
      expect(told(rows([{ ...tickets, totalAmount: 720 }]))).toEqual(off)
      expect(told(rows([{ type: 920, netAmount: 1000, vatAmount: 190 }]))).toEqual(off)
    })

    test('a row with other taxes is not held to it', () => {
      const taxed = receipts({ totalAmount: 1000000, otherTaxes: [{ code: 27, amount: 400 }] })
      expect(told(rows([taxed]))).toEqual([])
      expect(told(rows([receipts({ totalAmount: 1000000, otherTaxes: [] })]))).toEqual(off)
    })
  })

  test('the amount of the period is the total and the amount that is not billable (validation 53)', () => {
    const off = [{ validation: 53, field: 'periodTotals[0].periodAmount' }]
    expect(told(rows([receipts({ nonBillableAmount: 400, periodAmount: 1000000 })]))).toEqual([])
    expect(told(rows([receipts({ nonBillableAmount: 400, periodAmount: 999600 })]))).toEqual(off)
    expect(told(rows([receipts({ periodAmount: 999600 })]))).toEqual([])
    expect(told(rows([receipts({ periodAmount: 0 })]))).toEqual(off)
    expect(told(rows([receipts({ nonBillableAmount: 400 })]))).toEqual([])
  })

  test('the own VAT and the VAT of third parties add up to the VAT (validation 54)', () => {
    const off = [{ validation: 54, field: 'periodTotals[0].ownVatAmount' }]
    expect(told(rows([receipts({ ownVatAmount: 100000, thirdPartyVatAmount: 59600 })]))).toEqual([])
    expect(told(rows([receipts({ ownVatAmount: 100000, thirdPartyVatAmount: 59601 })]))).toEqual(off)
    expect(told(rows([receipts({ ownVatAmount: 159600 })]))).toEqual([])
    expect(told(rows([receipts({ thirdPartyVatAmount: 159600 })]))).toEqual([])
    expect(told(rows([receipts({ ownVatAmount: 0 })]))).toEqual(off)
    expect(told(rows([receipts({ thirdPartyVatAmount: 1 })]))).toEqual(off)
  })

  test('it is the row of the period that is held, with what earlier submissions carried', () => {
    const previousTotals = [
      { type: 39, documentCount: 100, exemptAmount: 0, netAmount: 800000, vatAmount: 152000, totalAmount: 952000 },
    ]
    const cover = { ...saleCover, submission: 'adjustment' } as const
    const delta = { type: 39, documentCount: -1, netAmount: -1000, vatAmount: -190, totalAmount: -1190 }
    expect(told({ cover, previousTotals, summaryOnlyTotals: [delta] })).toEqual([])
    expect(failure({ cover, summaryOnlyTotals: [delta] })).toMatchObject({ details: { type: 39, validation: 46 } })
    expect(told({ cover, previousTotals: [{ ...previousTotals[0], totalAmount: 0 }] })).toEqual([
      { validation: 44, field: 'periodTotals[0].totalAmount' },
      { validation: 52, field: 'periodTotals[0].totalAmount' },
    ])
  })

  // `previousTotals` are taken as the caller kept them, and nothing asks them to be whole numbers.
  test('a row an earlier submission carried with an amount that is not whole is compared with nothing', () => {
    const cover = { ...saleCover, submission: 'final' } as const
    const row = { type: 39, documentCount: 1, exemptAmount: 0, netAmount: 100.5, vatAmount: 900, totalAmount: 1000.5 }
    expect(told({ cover, previousTotals: [row] })).toEqual([])
    expect(
      told({ cover, previousTotals: [{ ...row, netAmount: 100, vatAmount: 900.5, totalAmount: 1000.5 }] }),
    ).toEqual([])
    expect(
      told({ cover, previousTotals: [{ ...row, documentCount: 1.5, netAmount: 100, totalAmount: 1000 }] }),
    ).toEqual([])
    expect(told({ cover, previousTotals: [{ ...row, netAmount: 100, totalAmount: 1000 }] })).toEqual([
      { validation: 51, field: 'periodTotals[0].vatAmount' },
    ])
  })

  test('the rows of the documents of the detail are not held, nor the rows of a purchase book', () => {
    const previousTotals = [
      { type: 33, documentCount: 1, exemptAmount: 0, netAmount: 10, vatAmount: 2, totalAmount: 99, periodAmount: 5 },
    ]
    expect(told({ cover: { ...saleCover, submission: 'final' }, previousTotals })).toEqual([])
    const receiptsRow = { type: 39, documentCount: 1, totalAmount: 0, periodAmount: 5, ownVatAmount: 1 }
    expect(told({ cover: purchaseCover, summaryOnlyTotals: [receiptsRow] })).toEqual([])
  })

  test('the rows are told after the lines, each by its place in the summary of the period', () => {
    const book = createPurchaseSalesBook({
      cover: saleCover,
      entries: [sold({ taxKind: 'freeZone' })],
      summaryOnlyTotals: [receipts({ totalAmount: 1 })],
    })
    expect(book.periodTotals?.map(({ type }) => type)).toEqual([33, 39])
    expect(book.warnings).toEqual([
      { validation: 40, field: 'entries[0].taxKind' },
      { validation: 52, field: 'periodTotals[1].totalAmount' },
    ])
  })
})

describe('the warnings of a book', () => {
  test('a book the SII objects to nothing of carries none', () => {
    const book = createPurchaseSalesBook(sales([sold()]))
    expect('warnings' in book).toBe(false)
    expect('warnings' in createPurchaseSalesBook({ cover: saleCover })).toBe(false)
  })

  test('they come line by line, each line by the number of the validation', () => {
    const first = bought({ type: 30, netAmount: 0, vatAmount: 5, totalAmount: 0, date: '2026-01-05' })
    expect(told(purchases([first, bought(), bought()]))).toEqual([
      { validation: 9, field: 'entries[0].taxRate' },
      { validation: 10, field: 'entries[0].totalAmount' },
      { validation: 12, field: 'entries[0].netAmount' },
      { validation: 15, field: 'entries[0].vatAmount' },
      { validation: 17, field: 'entries[0].date' },
      { validation: 20, field: 'entries[2].folio' },
    ])
    const sale = sold({
      netAmount: 0,
      vatAmount: 5,
      totalAmount: 0,
      periodAmount: 9,
      vatNotWithheld: 0,
      ownVatAmount: 4,
    })
    const settlement = { issuerRut: SUPPLIER_RUT, netValue: 100, vatValue: 50 }
    const settled = sold({
      type: 43,
      folio: 3,
      taxKind: 'freeZone',
      partialVatWithheld: 1,
      thirdPartyVatAmount: 1,
      settlement,
    })
    expect(told(sales([sale, sold({ folio: 2 }), sale, settled]))).toEqual([
      { validation: 25, field: 'entries[0].taxRate' },
      { validation: 26, field: 'entries[0].totalAmount' },
      { validation: 28, field: 'entries[0].netAmount' },
      { validation: 32, field: 'entries[0].vatAmount' },
      { validation: 34, field: 'entries[0].periodAmount' },
      { validation: 36, field: 'entries[0].ownVatAmount' },
      { validation: 25, field: 'entries[2].taxRate' },
      { validation: 26, field: 'entries[2].totalAmount' },
      { validation: 28, field: 'entries[2].netAmount' },
      { validation: 32, field: 'entries[2].vatAmount' },
      { validation: 34, field: 'entries[2].periodAmount' },
      { validation: 36, field: 'entries[2].ownVatAmount' },
      { validation: 41, field: 'entries[2].folio' },
      { validation: 36, field: 'entries[3].ownVatAmount' },
      { validation: 37, field: 'entries[3].vatAmount' },
      { validation: 38, field: 'entries[3].settlement.vatValue' },
      { validation: 40, field: 'entries[3].taxKind' },
    ])
  })

  test('what is refused is the first line the SII rejects, by the first validation it breaks', () => {
    const second = sold({ folio: 2, date: '2026-09-30', issuedByBookOwner: true, totalVatWithheld: 5 })
    expect(failure(sales([sold(), second, sold({ folio: 3, date: undefined })]))).toMatchObject({
      details: { field: 'totalVatWithheld', index: 1, validation: 31 },
    })
    expect(failure(sales([sold(), { ...second, totalVatWithheld: 0 }]))).toMatchObject({
      details: { index: 1, validation: 35 },
    })
    expect(failure(sales([sold(), { ...second, totalVatWithheld: 0, date: '2026-10-30' }]))).toMatchObject({
      details: { index: 1, validation: 39 },
    })
  })

  test('a line is refused before a row of the summary is, and a total that differs before either under strictTotals', () => {
    const input = {
      cover: saleCover,
      entries: [sold({ date: undefined, totalAmount: 1 })],
      summaryOnlyTotals: [{ type: 39, totalAmount: 5 }],
    }
    expect(failure(input)).toMatchObject({ details: { validation: 23 } })
    expect(failure({ ...input, strictTotals: true })).toMatchObject({ code: 'BOOK_TOTAL_MISMATCH' })
    expect(failure({ ...input, entries: [] })).toMatchObject({ details: { validation: 46 } })
  })

  test('a book in segments is held line by line, and has no summary of the period to hold', () => {
    const cover = { ...saleCover, submission: 'partial', segmentNumber: 1 } as const
    expect(told({ cover, entries: [sold({ taxKind: 'freeZone' })] })).toEqual([
      { validation: 40, field: 'entries[0].taxKind' },
    ])
    // The summary of a segment is not the one of the period: a row of receipts in it is held to nothing.
    const receipts = createPurchaseSalesBook({ cover, entries: [{ type: 39, folio: 1, totalAmount: 5 }] })
    expect(receipts.segmentTotals?.map(({ type, netAmount }) => [type, netAmount])).toEqual([[39, 0]])
    expect(receipts.periodTotals).toBeNull()
    expect('warnings' in receipts).toBe(false)
  })
})
