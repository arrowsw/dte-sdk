import {
  buildPurchaseSalesBookXml,
  createPurchaseSalesBook,
  signPurchaseSalesBook,
  verifyPurchaseSalesBookSignature,
} from '../../src/books/purchase-sales'
import type { DteError } from '../../src/errors'
import type { BookTotals, PurchaseSalesBook, PurchaseSalesBookInput } from '../../src/model/book'
import { encodeLatin1 } from '../../src/text/latin1'
import {
  BOOK_ID,
  certificate,
  exemptInvoice,
  invoice,
  purchaseCover,
  saleCover,
  SUPPLIER_RUT,
} from '../support/book-fixtures'
import { PURCHASE_SALES_SAMPLES } from '../support/purchase-sales-samples'
import { FIXED_NOW, fixtureText } from '../support/fixtures'
import { validateAgainstXsd } from '../support/xsd'

jest.setTimeout(30_000)

const failure = (input: PurchaseSalesBookInput): { code: string; details: unknown } => {
  try {
    createPurchaseSalesBook(input)
  } catch (error) {
    return { code: (error as DteError).code, details: (error as DteError).details }
  }
  throw new Error('expected a DteError')
}

const previous = [{ type: 33, documentCount: 1, exemptAmount: 0, netAmount: 10, vatAmount: 2, totalAmount: 12 }]

describe.each([
  'sale-total',
  'purchase-special',
  'sale-partial',
  'sale-final',
  'sale-adjustment',
  'sale-rectification',
] as const)('sample %s', (name) => {
  const { book, xml } = PURCHASE_SALES_SAMPLES[name]

  test('matches its golden XML byte for byte', () => {
    expect(xml).toBe(fixtureText(`books/${name}.xml`).trimEnd())
  })

  test('signed, it validates against the official schema and verifies', async () => {
    const signed = signPurchaseSalesBook(book, certificate)
    expect(await validateAgainstXsd(signed.xml, 'LibroCV')).toEqual([])
    expect(verifyPurchaseSalesBookSignature(signed.xml)).toMatchObject({ referenceId: BOOK_ID, valid: true })
  })
})

describe('createPurchaseSalesBook', () => {
  // `LibroCV_v10.xsd` types the `ID` of `EnvioLibro` as `xs:ID`, a name.
  test.each(['1LCV', 'a b', 'x<y', 'a"b', ''])('an id of %j is refused, and a name is kept', (id) => {
    expect(failure({ cover: saleCover, entries: [invoice], id })).toEqual({
      code: 'INVALID_OPTION',
      details: { field: 'id' },
    })
    expect(createPurchaseSalesBook({ cover: saleCover, entries: [invoice], id: 'LCV_2026-10.a' }).id).toBe(
      'LCV_2026-10.a',
    )
  })

  test('an id of null is one left out, as before: an id is generated', () => {
    const id = null as unknown as undefined
    expect(createPurchaseSalesBook({ ...{ cover: saleCover, entries: [invoice], now: FIXED_NOW }, id }).id).toBe(
      'LCV_15_11_2026_15_30_00_000',
    )
  })

  test('defaults to a monthly total and generates the id and timestamp in Chile time', () => {
    const book = createPurchaseSalesBook({ cover: saleCover, entries: [invoice], now: FIXED_NOW })
    expect(book.cover).toMatchObject({ kind: 'monthly', submission: 'total', operation: 'sale' })
    expect(book.id).toBe('LCV_15_11_2026_15_30_00_000')
    expect(book.signedAt).toBe('2026-11-15T15:30:00')
    expect(book.totalMismatches).toEqual([])
    expect(book).not.toHaveProperty('commonUseVatFactor')
    expect(book).not.toHaveProperty('additionalTaxFactors')
  })

  test('a period without movement is the cover alone', () => {
    const book = createPurchaseSalesBook({ cover: saleCover, id: BOOK_ID, now: FIXED_NOW })
    expect(book).toMatchObject({ entries: [], segmentTotals: null, periodTotals: null })
    const xml = buildPurchaseSalesBookXml(book)
    expect(xml).not.toContain('Resumen')
    expect(xml).not.toContain('Detalle')
    expect(xml).toContain('</Caratula>\n<TmstFirma>')
  })

  test('a total has a period summary and no segment summary', () => {
    const book = createPurchaseSalesBook({ cover: saleCover, entries: [invoice, exemptInvoice] })
    expect(book.segmentTotals).toBeNull()
    expect(book.periodTotals?.map((row) => row.type)).toEqual([33, 34])
  })

  test('a partial has a segment summary and no period summary', () => {
    const { book } = PURCHASE_SALES_SAMPLES['sale-partial']
    expect(book.periodTotals).toBeNull()
    expect(book.segmentTotals?.map((row) => row.type)).toEqual([33, 61])
    expect(buildPurchaseSalesBookXml(book)).toContain('<NroSegmento>1</NroSegmento>')
  })

  test('a final adds previous and summary-only totals and has no segment summary', () => {
    const { book } = PURCHASE_SALES_SAMPLES['sale-final']
    expect(book.segmentTotals).toBeNull()
    expect(book.periodTotals?.map((row) => [row.type, row.totalAmount])).toEqual([
      [33, 476000],
      [61, 11900],
      [39, 999600],
    ])
  })

  test('an adjustment signs its segment and carries it to the period', () => {
    const { book } = PURCHASE_SALES_SAMPLES['sale-adjustment']
    expect(book.segmentTotals).toEqual([
      { type: 33, documentCount: 0, exemptAmount: 0, netAmount: -10000, vatAmount: -1900, totalAmount: -11900 },
    ])
    expect(book.periodTotals?.[0]).toEqual({
      type: 33,
      documentCount: 4,
      exemptAmount: 0,
      netAmount: 390000,
      vatAmount: 74100,
      totalAmount: 464100,
    })
  })

  test('an adjustment without lines has no segment summary, and without previous totals the period equals the segment', () => {
    const noLines = createPurchaseSalesBook({
      cover: { ...saleCover, submission: 'adjustment' },
      previousTotals: previous,
      summaryOnlyTotals: [{ type: 39, documentCount: 1, netAmount: 100, vatAmount: 19, totalAmount: 119 }],
    })
    expect(noLines.segmentTotals).toBeNull()
    expect(noLines.periodTotals?.map((row) => row.type)).toEqual([33, 39])
    const noPrevious = createPurchaseSalesBook({
      cover: { ...saleCover, submission: 'adjustment' },
      entries: [invoice],
    })
    expect(noPrevious.periodTotals).toEqual(noPrevious.segmentTotals)
  })

  test('the book kinds reach the cover', () => {
    const { xml } = PURCHASE_SALES_SAMPLES['sale-rectification']
    expect(xml).toContain('<TipoLibro>RECTIFICA</TipoLibro>')
    expect(xml).toContain('<CodAutRec>AUT123</CodAutRec>')
    const special = PURCHASE_SALES_SAMPLES['purchase-special'].xml
    expect(special).toContain('<TipoOperacion>COMPRA</TipoOperacion>')
    expect(special).toContain('<FolioNotificacion>2</FolioNotificacion>')
  })

  test('the proportionality factor reaches only the period summary, with its credit on the total', () => {
    const entry = {
      type: 33,
      folio: 1,
      date: '2026-10-05',
      counterpartyRut: SUPPLIER_RUT,
      netAmount: 10,
      commonUseVat: 1,
    } as const
    const period = createPurchaseSalesBook({
      cover: purchaseCover,
      entries: [entry, { ...entry, folio: 2 }, { ...entry, folio: 3 }],
      commonUseVatFactor: 0.5,
    })
    expect(period.commonUseVatFactor).toBe(0.5)
    const xml = buildPurchaseSalesBookXml(period)
    expect(xml).toContain(
      '<TotIVAUsoComun>3</TotIVAUsoComun>\n<FctProp>0.5</FctProp>\n<TotCredIVAUsoComun>2</TotCredIVAUsoComun>',
    )
    const segment = buildPurchaseSalesBookXml(
      createPurchaseSalesBook({
        cover: { ...purchaseCover, submission: 'partial', segmentNumber: 1 },
        entries: [entry],
      }),
    )
    expect(segment).toContain('<TotIVAUsoComun>1</TotIVAUsoComun>')
    expect(segment).not.toContain('FctProp')
  })

  test('additional tax factors produce the credit of each code', () => {
    const book = createPurchaseSalesBook({
      cover: purchaseCover,
      entries: [
        {
          type: 33,
          folio: 1,
          date: '2026-10-05',
          counterpartyRut: SUPPLIER_RUT,
          netAmount: 100,
          vatAmount: 19,
          otherTaxes: [
            { code: 24, rate: 31.5, amount: 31 },
            { code: 28, rate: 1, amount: 5 },
          ],
        },
      ],
      additionalTaxFactors: { 24: 0.5 },
    })
    expect(book.additionalTaxFactors).toEqual({ 24: 0.5 })
    const xml = buildPurchaseSalesBookXml(book)
    expect(xml).toContain(
      '<CodImp>24</CodImp>\n<TotMntImp>31</TotMntImp>\n<FctImpAdic>0.5</FctImpAdic>\n<TotCredImp>16</TotCredImp>',
    )
    expect(xml).toContain('<CodImp>28</CodImp>\n<TotMntImp>5</TotMntImp>\n</TotOtrosImp>')
  })

  test('total mismatches are reported by default and thrown with strictTotals', () => {
    const entries = [{ ...invoice, totalAmount: 1 }]
    expect(createPurchaseSalesBook({ cover: saleCover, entries }).totalMismatches).toEqual([
      { index: 0, type: 33, folio: 101, expected: 119000, actual: 1 },
    ])
    expect(failure({ cover: saleCover, entries, strictTotals: true })).toEqual({
      code: 'BOOK_TOTAL_MISMATCH',
      details: { index: 0, expected: 119000, actual: 1 },
    })
    expect(
      createPurchaseSalesBook({ cover: saleCover, entries: [invoice], strictTotals: true }).totalMismatches,
    ).toEqual([])
  })

  test.each([
    [{ cover: { ...saleCover, kind: 'special' } }, 'MISSING_FIELD', { field: 'cover.notificationFolio' }],
    [{ cover: { ...saleCover, kind: 'rectification' } }, 'MISSING_FIELD', { field: 'cover.rectificationCode' }],
    [{ cover: { ...saleCover, submission: 'partial', segmentNumber: 1 } }, 'MISSING_FIELD', { field: 'entries' }],
    [{ cover: { ...saleCover, submission: 'final' } }, 'MISSING_FIELD', { field: 'previousTotals' }],
    [
      { cover: { ...saleCover, submission: 'final' }, previousTotals: [] },
      'MISSING_FIELD',
      { field: 'previousTotals' },
    ],
    [
      { cover: { ...saleCover, submission: 'final' }, previousTotals: previous, entries: [invoice] },
      'INVALID_OPTION',
      { field: 'entries' },
    ],
    [{ cover: saleCover, previousTotals: previous }, 'INVALID_OPTION', { field: 'previousTotals' }],
    [
      {
        cover: { ...saleCover, submission: 'partial', segmentNumber: 1 },
        entries: [invoice],
        summaryOnlyTotals: [{ type: 39 }],
      },
      'INVALID_OPTION',
      { field: 'summaryOnlyTotals' },
    ],
    [
      { cover: purchaseCover, entries: [{ type: 33, folio: 1, commonUseVat: 1 }] },
      'MISSING_FIELD',
      { field: 'commonUseVatFactor' },
    ],
    [{ cover: saleCover, commonUseVatFactor: 0 }, 'INVALID_OPTION', { field: 'commonUseVatFactor' }],
    [{ cover: saleCover, commonUseVatFactor: 100 }, 'INVALID_OPTION', { field: 'commonUseVatFactor' }],
    [{ cover: saleCover, commonUseVatFactor: 0.1234 }, 'INVALID_OPTION', { field: 'commonUseVatFactor' }],
    [{ cover: saleCover, additionalTaxFactors: { 24: 0 } }, 'INVALID_OPTION', { field: 'additionalTaxFactors' }],
    [{ cover: saleCover, additionalTaxFactors: { 24: 1.5 } }, 'INVALID_OPTION', { field: 'additionalTaxFactors' }],
    [{ cover: saleCover, additionalTaxFactors: { 24: 0.12345 } }, 'INVALID_OPTION', { field: 'additionalTaxFactors' }],
  ] as const)('rejects %j', (input, code, details) => {
    expect(failure(input as PurchaseSalesBookInput)).toEqual({ code, details })
  })

  test('rejects a rectification code over the limit', () => {
    expect(
      failure({ cover: { ...saleCover, kind: 'rectification', rectificationCode: 'x'.repeat(11) } }),
    ).toMatchObject({ code: 'FIELD_TOO_LONG', details: { field: 'CodAutRec' } })
  })

  test('a rectification code outside a rectification book does not travel', () => {
    const book = createPurchaseSalesBook({ cover: { ...saleCover, rectificationCode: 'AUT123' } })
    expect(book.cover).not.toHaveProperty('rectificationCode')
  })
})

// `LibroCV_v10.xsd` types the totals of `TotalesPeriodo` (the format, sections 2.3 and 3.3): the count of documents
// `nonNegativeInteger`, the other counts `positiveInteger`, and each amount `MontoType`, a `nonNegativeInteger`, or
// `ValorType`, an `integer`. The summary of a segment types every count `integer` and every amount `ValorType`, and the
// format lets each of them be negative in an adjustment ("todos los campos numéricos del Resumen Segmento pueden ser
// negativos", page 10). The summary of the period is the totals kept from earlier submissions plus the signed lines
// ("considerando el signo", page 10), and a book whose summary carries a total below what its type admits is refused.
describe('the summary of the period below what the schema admits', () => {
  const zeroRow: BookTotals = {
    type: 33,
    documentCount: 1,
    exemptAmount: 0,
    netAmount: 0,
    vatAmount: 0,
    totalAmount: 0,
  }
  type Case = {
    readonly field: string
    readonly tag: string
    readonly row: (value: number) => Partial<BookTotals>
    readonly book?: Partial<PurchaseSalesBookInput>
    readonly details?: Record<string, unknown>
  }
  const plain = (field: keyof BookTotals, tag: string): Case => ({ field, tag, row: (value) => ({ [field]: value }) })
  // Every total of `TotalesPeriodo` the library writes whose type starts at zero or at one.
  const FROM_ZERO: readonly Case[] = [
    plain('documentCount', 'TotDoc'),
    plain('voidedCount', 'TotAnulado'),
    plain('fixedAssetNetAmount', 'TotMntActivoFijo'),
    plain('fixedAssetVatAmount', 'TotMntIVAActivoFijo'),
    {
      field: 'nonRecoverableVat.count',
      tag: 'TotOpIVANoRec',
      row: (count) => ({ nonRecoverableVat: [{ code: 1, count, amount: 10 }] }),
    },
    {
      field: 'nonRecoverableVat.amount',
      tag: 'TotMntIVANoRec',
      row: (amount) => ({ nonRecoverableVat: [{ code: 1, count: 1, amount }] }),
    },
    plain('commonUseVatCount', 'TotOpIVAUsoComun'),
    plain('commonUseVat', 'TotIVAUsoComun'),
    {
      field: 'commonUseCredit',
      tag: 'TotCredIVAUsoComun',
      row: (commonUseCredit) => ({ commonUseVatCount: 1, commonUseVat: 10, commonUseCredit }),
      book: { commonUseVatFactor: 0.5 },
    },
    plain('lateVat', 'TotIVAFueraPlazo'),
    plain('freeZoneTax', 'TotLey18211'),
    {
      field: 'otherTaxes.amount',
      tag: 'TotCredImp',
      row: (amount) => ({ otherTaxes: [{ code: 24, amount }] }),
      book: { additionalTaxFactors: { 24: 1 } },
      details: { taxCode: 24 },
    },
    plain('nonCreditableTax', 'TotImpSinCredito'),
    plain('totalVatWithheld', 'TotIVARetTotal'),
    plain('partialVatWithheld', 'TotIVARetParcial'),
    plain('constructionCredit', 'TotCredEC'),
    plain('containerDeposit', 'TotDepEnvase'),
    plain('vatNotWithheld', 'TotIVANoRetenido'),
    plain('domesticTickets', 'TotPsjNac'),
    plain('internationalTickets', 'TotPsjInt'),
    plain('cigars', 'TotTabPuros'),
    plain('cigarettes', 'TotTabCigarrillos'),
    plain('processedTobacco', 'TotTabElaborado'),
    plain('vehicleTax', 'TotImpVehiculo'),
  ]
  // The totals of `TotalesPeriodo` typed `ValorType`, which may be negative.
  const SIGNED: readonly Case[] = [
    plain('exemptAmount', 'TotMntExe'),
    plain('netAmount', 'TotMntNeto'),
    plain('vatAmount', 'TotMntIVA'),
    plain('ownVatAmount', 'TotIVAPropio'),
    plain('thirdPartyVatAmount', 'TotIVATerceros'),
    { field: 'otherTaxes.amount', tag: 'TotMntImp', row: (amount) => ({ otherTaxes: [{ code: 24, amount }] }) },
    { field: 'settlement.netValue', tag: 'TotValComNeto', row: (netValue) => ({ settlement: { netValue } }) },
    { field: 'settlement.exemptValue', tag: 'TotValComExe', row: (exemptValue) => ({ settlement: { exemptValue } }) },
    { field: 'settlement.vatValue', tag: 'TotValComIVA', row: (vatValue) => ({ settlement: { vatValue } }) },
    plain('totalAmount', 'TotMntTotal'),
    plain('nonBillableAmount', 'TotMntNoFact'),
    plain('periodAmount', 'TotMntPeriodo'),
  ]
  const covers = [
    ['sales', saleCover],
    ['purchase', purchaseCover],
  ] as const
  // A final submission carries the kept totals as its summary of the period, whatever they hold.
  const finalOf = (
    cover: PurchaseSalesBookInput['cover'],
    { row, book }: Case,
    value: number,
  ): PurchaseSalesBookInput => ({
    cover: { ...cover, submission: 'final' },
    previousTotals: [{ ...zeroRow, ...row(value) }],
    ...book,
  })
  // The book as it would be written, past every check, to hold the schema itself to each total.
  const written = (cover: PurchaseSalesBookInput['cover'], item: Case, value: number): PurchaseSalesBook => {
    const input = finalOf(cover, item, 0)
    return { ...createPurchaseSalesBook(input), periodTotals: [{ ...zeroRow, ...item.row(value) }] }
  }

  test.each(FROM_ZERO.map((item) => [item.tag, item] as const))(
    'LibroCV_v10.xsd refuses %s below zero and takes it at zero',
    async (tag, item) => {
      const at = async (value: number) =>
        validateAgainstXsd(signPurchaseSalesBook(written(purchaseCover, item, value), certificate).xml, 'LibroCV')
      expect(await at(-1)).toEqual([expect.stringContaining(`Element '{http://www.sii.cl/SiiDte}${tag}': '-1'`)])
      expect(await at(0)).toEqual([])
    },
  )

  describe.each(covers)('a %s book', (_side, cover) => {
    test.each(FROM_ZERO.map((item) => [item.tag, item] as const))(
      'whose summary of the period carries %s below zero is refused, with the field and the type',
      (_tag, item) => {
        expect(failure(finalOf(cover, item, -1))).toEqual({
          code: 'INVALID_AMOUNT',
          details: { field: item.field, type: 33, ...item.details, actual: -1 },
        })
        expect(createPurchaseSalesBook(finalOf(cover, item, 0)).periodTotals).toHaveLength(1)
      },
    )

    test.each(SIGNED.map((item) => [item.tag, item] as const))(
      'whose summary of the period carries %s below zero, a ValorType, builds and validates',
      async (tag, item) => {
        const book = createPurchaseSalesBook(finalOf(cover, item, -1))
        const { xml } = signPurchaseSalesBook(book, certificate)
        expect(xml).toContain(`<${tag}>-1</${tag}>`)
        expect(await validateAgainstXsd(xml, 'LibroCV')).toEqual([])
      },
    )

    test('an adjustment that removes a line over no kept totals is refused: its count of documents would be -1', () => {
      const line = cover.operation === 'sale' ? invoice : { ...invoice, counterpartyRut: SUPPLIER_RUT }
      const adjustment = { cover: { ...cover, submission: 'adjustment' as const } }
      expect(failure({ ...adjustment, entries: [{ ...line, adjustment: 'remove' }] })).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'documentCount', type: 33, actual: -1 },
      })
    })
  })

  test('every row is held: the first that carries a total below zero names its type', () => {
    const rows = [zeroRow, { ...zeroRow, type: 61, vatNotWithheld: -1 }, { ...zeroRow, type: 56, lateVat: -1 }]
    expect(failure({ cover: { ...purchaseCover, submission: 'final' }, previousTotals: rows })).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'vatNotWithheld', type: 61, actual: -1 },
    })
  })

  // The value is the one the book would write: of a tax with a factor, the credit and not the tax.
  test('the message names the field, the type of the row and the value', () => {
    const final = { cover: { ...purchaseCover, submission: 'final' as const } }
    const refused =
      (row: Partial<BookTotals>, book: Partial<PurchaseSalesBookInput> = {}) =>
      () =>
        createPurchaseSalesBook({ ...final, previousTotals: [{ ...zeroRow, ...row }], ...book })
    expect(refused({ documentCount: -3 })).toThrow('(field=documentCount, type=33, actual=-3)')
    expect(refused({ otherTaxes: [{ code: 24, amount: -100 }] }, { additionalTaxFactors: { 24: 0.5 } })).toThrow(
      '(field=otherTaxes.amount, type=33, actual=-50)',
    )
  })

  // Nothing tells a removal the kept totals do not hold but a total it takes below zero.
  test('kept totals that lack a field of the line build when the summary of the period does not fall below zero', () => {
    const line = { ...invoice, counterpartyRut: SUPPLIER_RUT }
    const book = createPurchaseSalesBook({
      cover: { ...purchaseCover, submission: 'adjustment' },
      entries: [
        { ...line, lateVat: 10, adjustment: 'remove' },
        { ...line, lateVat: 15, adjustment: 'add' },
      ],
      previousTotals: [{ ...zeroRow, netAmount: 100000, vatAmount: 19000, totalAmount: 119000 }],
    })
    expect(book.periodTotals?.[0]).toMatchObject({ documentCount: 1, lateVat: 5 })
    expect(book.warnings).toBeUndefined()
  })

  // `TotCredIVAUsoComun` is written beside a common-use VAT alone, and `TotCredImp` as the codec rounds the factor by
  // the tax: neither is held where the book does not write it below zero.
  test('a credit the book does not write below zero is not refused', async () => {
    const final = { cover: { ...purchaseCover, submission: 'final' as const } }
    const withoutVat = createPurchaseSalesBook({ ...final, previousTotals: [{ ...zeroRow, commonUseCredit: -1 }] })
    expect(buildPurchaseSalesBookXml(withoutVat)).not.toContain('TotCredIVAUsoComun')
    const roundsToZero = createPurchaseSalesBook({
      ...final,
      previousTotals: [{ ...zeroRow, otherTaxes: [{ code: 24, amount: -1 }] }],
      additionalTaxFactors: { 24: 0.4 },
    })
    const { xml } = signPurchaseSalesBook(roundsToZero, certificate)
    expect(xml).toContain('<TotMntImp>-1</TotMntImp>\n<FctImpAdic>0.4</FctImpAdic>\n<TotCredImp>')
    expect(await validateAgainstXsd(xml, 'LibroCV')).toEqual([])
  })

  test('a removal over the totals that kept the line leaves the period at zero and the segment below it', async () => {
    const adjustment = { cover: { ...saleCover, submission: 'adjustment' as const } }
    const kept = createPurchaseSalesBook({ cover: saleCover, entries: [invoice] }).periodTotals!
    const zero = createPurchaseSalesBook({
      ...adjustment,
      entries: [{ ...invoice, adjustment: 'remove' }],
      previousTotals: kept,
    })
    expect(zero.periodTotals).toEqual([
      { type: 33, documentCount: 0, exemptAmount: 0, netAmount: 0, vatAmount: 0, totalAmount: 0 },
    ])
    expect(zero.segmentTotals).toEqual([
      { type: 33, documentCount: -1, exemptAmount: 0, netAmount: -100000, vatAmount: -19000, totalAmount: -119000 },
    ])
    const { xml } = signPurchaseSalesBook(zero, certificate)
    expect(xml).toContain('<TotDoc>-1</TotDoc>')
    expect(xml).toContain('<TotDoc>0</TotDoc>')
    expect(await validateAgainstXsd(xml, 'LibroCV')).toEqual([])
  })

  test('a partial submission has no summary of the period, and its segment may go below zero', () => {
    const book = createPurchaseSalesBook({
      cover: { ...saleCover, submission: 'partial', segmentNumber: 1 },
      entries: [{ ...invoice, netAmount: -100, vatAmount: -19 }],
    })
    expect(book.periodTotals).toBeNull()
    expect(book.segmentTotals?.[0]).toMatchObject({ netAmount: -100, totalAmount: -119 })
  })

  // The check comes after every other one, so a book refused for something else keeps its error.
  test.each([
    [
      'a line the SII rejects',
      {
        cover: { ...purchaseCover, submission: 'adjustment' },
        entries: [
          { type: 33, folio: 1, counterpartyRut: SUPPLIER_RUT, netAmount: 10, vatAmount: 2, adjustment: 'remove' },
        ],
      },
      'MISSING_FIELD',
      { field: 'date', index: 0, validation: 7 },
    ],
    [
      'a row of receipts the SII rejects',
      {
        cover: { ...saleCover, submission: 'final' },
        summaryOnlyTotals: [{ type: 39, documentCount: -1, netAmount: -100, vatAmount: -19, totalAmount: -119 }],
      },
      'INVALID_AMOUNT',
      { field: 'netAmount', type: 39, validation: 46 },
    ],
    [
      'a line total off the formula with strictTotals',
      {
        cover: { ...saleCover, submission: 'adjustment' },
        entries: [{ ...invoice, totalAmount: 1, adjustment: 'remove' }],
        strictTotals: true,
      },
      'BOOK_TOTAL_MISMATCH',
      { index: 0, expected: 119000, actual: 1 },
    ],
    [
      'a common-use VAT without its factor',
      {
        cover: { ...purchaseCover, submission: 'final' },
        previousTotals: [{ ...zeroRow, documentCount: -1, commonUseVat: 10 }],
      },
      'MISSING_FIELD',
      { field: 'commonUseVatFactor' },
    ],
    [
      'an id the XML does not take',
      {
        cover: { ...saleCover, submission: 'adjustment' },
        entries: [{ ...invoice, adjustment: 'remove' }],
        id: '1 bad',
      },
      'INVALID_OPTION',
      { field: 'id' },
    ],
  ] as const)('%s keeps its error', (_case, input, code, details) => {
    expect(failure(input as PurchaseSalesBookInput)).toEqual({ code, details })
  })

  test('a `now` that is no date keeps its error', () => {
    const removal = { ...invoice, adjustment: 'remove' as const }
    const input = { cover: { ...saleCover, submission: 'adjustment' as const }, entries: [removal], id: BOOK_ID }
    expect(() => createPurchaseSalesBook({ ...input, now: new Date(NaN) })).toThrow(RangeError)
  })
})

describe('signPurchaseSalesBook', () => {
  const { book } = PURCHASE_SALES_SAMPLES['sale-total']
  const signed = signPurchaseSalesBook(book, certificate)

  test('inserts the signature between the closing tags, referencing the ID', () => {
    expect(
      signed.xml.startsWith(PURCHASE_SALES_SAMPLES['sale-total'].xml.slice(0, -'</LibroCompraVenta>'.length)),
    ).toBe(true)
    expect(signed.xml).toContain('</EnvioLibro><Signature xmlns="http://www.w3.org/2000/09/xmldsig#">')
    expect(signed.xml.endsWith('</Signature></LibroCompraVenta>')).toBe(true)
    expect(signed.xml).toContain(`<Reference URI="#${BOOK_ID}">`)
    expect(signed).toMatchObject({ id: BOOK_ID, signature: { digestValue: expect.any(String) } })
  })

  test('no line goes over the limit of the SII', () => {
    expect(Math.max(...signed.xml.split('\n').map((line) => line.length))).toBeLessThan(4090)
  })

  test('the XML is ISO-8859-1 text', () => {
    expect(() => encodeLatin1(signed.xml)).not.toThrow()
  })

  test('a tampered book does not verify', () => {
    const tampered = signed.xml.replace('<MntNeto>100000</MntNeto>', '<MntNeto>100001</MntNeto>')
    expect(verifyPurchaseSalesBookSignature(tampered)).toMatchObject({ digestValid: false, valid: false })
  })
})
