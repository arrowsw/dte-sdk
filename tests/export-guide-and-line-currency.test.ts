import { createDocument, findTextProblems } from '../src/document/create'
import { fromSiiDocument, toSiiDocument } from '../src/model/codec'
import { DteError } from '../src/errors'
import { FOREIGN_RECEIVER_RUT } from '../src/catalogs/codes'
import type { DocumentInput, ExportGuideIssuer, LineItemInput, LineOtherCurrency } from '../src/model/document'
import { ISSUER_RUT, RECEIVER_RUT } from './support/fixtures'

const issuer = {
  rut: ISSUER_RUT,
  businessName: 'Comercial Andina SpA',
  businessActivity: 'Servicios informáticos',
  address: 'Av. Los Aromos 1540',
  commune: 'Santiago',
  activityCode: 620200,
}
const receiver = {
  rut: RECEIVER_RUT,
  businessName: 'Comercializadora Rapel Ltda',
  businessActivity: 'Comercio',
  address: 'Pasaje Los Olmos 88',
  commune: 'Providencia',
}
const foreign = {
  rut: FOREIGN_RECEIVER_RUT,
  businessName: 'Andes Trading LLC',
  address: '1200 Harbor Blvd',
  city: 'Miami',
}
const customs = { saleModality: 1, saleClause: 2, saleClauseTotal: 300, transportRoute: 1, receiverCountry: 225 }

const expectError = (fn: () => unknown, code: string, details?: Record<string, unknown>) => {
  try {
    fn()
    throw new Error('expected DteError')
  } catch (err) {
    expect(err).toBeInstanceOf(DteError)
    expect((err as DteError).code).toBe(code)
    if (details) expect((err as DteError).details).toMatchObject(details)
  }
}

const dollars: LineOtherCurrency = { unitPrice: 10, currency: 'USD' }
const pallet: LineItemInput = { name: 'Pallet de uva', quantity: 3, unit: 'UN', unitPrice: 9500 }

const guide = (
  exportGuide: ExportGuideIssuer | undefined,
  transferType: number,
  lines: readonly LineItemInput[] = [{ ...pallet, otherCurrency: dollars }],
) =>
  createDocument({
    type: 52,
    folio: 1,
    issueDate: '2026-11-15',
    issuer: { ...issuer, exportGuide },
    receiver,
    items: lines,
    options: { transferType } as DocumentInput['options'],
  })

const documentOf = (type: DocumentInput['type'], line: LineItemInput, overrides: Partial<DocumentInput> = {}) =>
  createDocument({
    type,
    folio: 1,
    issueDate: '2026-11-15',
    issuer,
    receiver,
    items: [line],
    ...(type === 52 ? { options: { transferType: 1 } } : {}),
    ...(type === 56 || type === 61
      ? { references: [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }] }
      : {}),
    ...overrides,
  })

// Formato DTE 2.5, fields 38 to 40 of the header: `GuiaExport`, who issues a dispatch guide that goes with an export or
// another exceptional transfer. `DTE_v10.xsd` declares it in the `Emisor` of `Documento`, every field optional.
describe('who issues a dispatch guide for export (GuiaExport)', () => {
  test.each([1, 2, 3] as const)('a guide of an export names its issuer with code %p', (code) => {
    const doc = guide({ exceptionalTransferCode: code }, 8)
    expect(doc.header.issuer.exportGuide).toEqual({ exceptionalTransferCode: code })
    expect(toSiiDocument(doc).Encabezado.Emisor.GuiaExport).toEqual({ CdgTraslado: code })
  })

  test('a taxpayer the SII authorised carries the number and the date of its resolution', () => {
    const exportGuide = {
      exceptionalTransferCode: 4,
      authorizationFolio: 1234,
      authorizationDate: '2025-03-10',
    } as const
    const doc = guide(exportGuide, 9)
    expect(doc.header.issuer.exportGuide).toEqual(exportGuide)
    expect(toSiiDocument(doc).Encabezado.Emisor.GuiaExport).toEqual({
      CdgTraslado: 4,
      FolioAut: 1234,
      FchAut: '2025-03-10',
    })
  })

  // `GuiaExport` comes after `Acteco` and before `Sucursal` in the sequence of `Emisor`.
  test('it is written between the activity code and the branch', () => {
    const doc = createDocument({
      type: 52,
      folio: 1,
      issueDate: '2026-11-15',
      issuer: { ...issuer, branch: 'Casa matriz', exportGuide: { exceptionalTransferCode: 1 } },
      receiver,
      items: [pallet],
      options: { transferType: 8 },
    })
    const keys = Object.keys(toSiiDocument(doc).Encabezado.Emisor)
    expect(keys.slice(keys.indexOf('Acteco'), keys.indexOf('Sucursal') + 1)).toEqual([
      'Acteco',
      'GuiaExport',
      'Sucursal',
    ])
  })

  test('a guide read back from its SII shape carries it', () => {
    const exportGuide = { exceptionalTransferCode: 4, authorizationFolio: 0, authorizationDate: '2003-04-01' } as const
    const doc = guide(exportGuide, 8)
    const back = fromSiiDocument(toSiiDocument(doc))
    expect(back.header.issuer.exportGuide).toEqual(exportGuide)
    expect(back).toEqual(doc)
  })

  // What the model does not carry is not a key of what is written, nor of what is read back.
  test('a guide with the code alone writes and reads the code alone', () => {
    const written = toSiiDocument(guide({ exceptionalTransferCode: 1 }, 8))
    expect(written.Encabezado.Emisor.GuiaExport).toStrictEqual({ CdgTraslado: 1 })
    expect(fromSiiDocument(written).header.issuer.exportGuide).toStrictEqual({ exceptionalTransferCode: 1 })
  })

  // Field 38: "Obligatorio si Indicador tipo de traslado con valor 8 y 9".
  test.each([8, 9])('a guide with transfer type %p and no code of its issuer is refused', (transferType) => {
    const field = 'issuer.exportGuide.exceptionalTransferCode'
    expectError(() => guide(undefined, transferType), 'MISSING_FIELD', { field })
    expectError(() => guide({}, transferType), 'MISSING_FIELD', { field })
    expectError(
      () => guide({ authorizationFolio: 1, authorizationDate: '2025-03-10' }, transferType),
      'MISSING_FIELD',
      {
        field,
      },
    )
  })

  test.each([1, 2, 3, 4, 5, 6, 7])('a guide with transfer type %p needs none', (transferType) => {
    expect(guide(undefined, transferType).header.issuer).not.toHaveProperty('exportGuide')
  })

  test('an empty one writes nothing', () => {
    const doc = guide({}, 1)
    expect(doc.header.issuer).not.toHaveProperty('exportGuide')
    expect(toSiiDocument(doc).Encabezado.Emisor).not.toHaveProperty('GuiaExport')
  })

  // Fields 39 and 40: "Campo obligatorio cuando se indique 4 en el Código Emisor Traslado Excepcional".
  test('code 4 without the number or the date of the resolution is refused', () => {
    expectError(() => guide({ exceptionalTransferCode: 4, authorizationDate: '2025-03-10' }, 1), 'MISSING_FIELD', {
      field: 'issuer.exportGuide.authorizationFolio',
    })
    expectError(() => guide({ exceptionalTransferCode: 4, authorizationFolio: 1234 }, 1), 'MISSING_FIELD', {
      field: 'issuer.exportGuide.authorizationDate',
    })
  })

  test('another code may carry the resolution too, and a guide that is no export a code', () => {
    const exportGuide = {
      exceptionalTransferCode: 1,
      authorizationFolio: 999999,
      authorizationDate: '2050-12-31',
    } as const
    expect(guide(exportGuide, 1).header.issuer.exportGuide).toEqual(exportGuide)
  })

  test.each([0, 5, 1.5, -1, Number.NaN, '1'])('a code of %p, outside 1 to 4, is refused', (code) => {
    expectError(() => guide({ exceptionalTransferCode: code as 1 }, 8), 'INVALID_OPTION', {
      field: 'issuer.exportGuide.exceptionalTransferCode',
    })
  })

  // `NroResolType`: a whole number of at most six digits, from zero.
  test.each([-1, 1.5, 1000000, Number.NaN, '12'])('a resolution number of %p is refused', (folio) => {
    expectError(
      () =>
        guide({ exceptionalTransferCode: 4, authorizationFolio: folio as number, authorizationDate: '2025-03-10' }, 8),
      'INVALID_OPTION',
      { field: 'issuer.exportGuide.authorizationFolio' },
    )
  })

  // Field 40: "Fecha válida entre 2003-04-01 y 2050-12-31".
  test.each(['2003-03-31', '2051-01-01', '2025-02-30', '31-03-2003', 'ayer'])(
    'a resolution dated %p is refused',
    (date) => {
      expectError(
        () => guide({ exceptionalTransferCode: 4, authorizationFolio: 1234, authorizationDate: date }, 8),
        'INVALID_DATE',
        { field: 'issuer.exportGuide.authorizationDate' },
      )
    },
  )

  test('a date written as a resolution shows it is written as the schema holds it', () => {
    const doc = guide({ exceptionalTransferCode: 4, authorizationFolio: 1234, authorizationDate: '10/03/2025' }, 8)
    expect(doc.header.issuer.exportGuide?.authorizationDate).toBe('2025-03-10')
  })

  // "Sólo para Guía de Despacho": the three fields are code 0 on every other type.
  // `-0` is a whole number from zero, and the XML would write it with its sign.
  test('a resolution number of -0 is written 0', () => {
    const doc = guide({ exceptionalTransferCode: 4, authorizationFolio: -0, authorizationDate: '2025-03-10' }, 8)
    expect(doc.header.issuer.exportGuide?.authorizationFolio).toBe(0)
  })

  // The code is asked for once the texts of the issuer and of the receiver are read, so a guide that lacks it is still
  // told of the texts it must fix there.
  test('a guide that lacks the code is still told of the texts of its issuer and of its receiver', () => {
    const long = 'A'.repeat(150)
    const found = findTextProblems({
      type: 52,
      folio: 1,
      issueDate: '2026-11-15',
      issuer: { ...issuer, businessName: long },
      receiver: { ...receiver, businessName: long },
      items: [pallet],
      options: { transferType: 8 },
    })
    expect(found.problems.map(({ path }) => path)).toEqual(['issuer.businessName', 'receiver.businessName'])
    expect(found.stoppedBy).toEqual({
      code: 'MISSING_FIELD',
      details: { field: 'issuer.exportGuide.exceptionalTransferCode' },
    })
  })

  // `IndTraslado` 8 and 9 ask a dispatch guide for these fields, and no other document.
  test('an invoice that carries a transfer type of 8 or 9 is asked for neither', () => {
    for (const transferType of [8, 9] as const) {
      const doc = documentOf(33, pallet, { options: { transferType } })
      expect(doc.header.issuer.exportGuide).toBeUndefined()
      expect(doc.items[0].otherCurrency).toBeUndefined()
    }
  })

  test.each([33, 34, 46, 56, 61] as const)('it is refused on a %p', (type) => {
    expectError(
      () => documentOf(type, pallet, { issuer: { ...issuer, exportGuide: { exceptionalTransferCode: 1 } } }),
      'INVALID_OPTION',
      { field: 'issuer.exportGuide' },
    )
  })

  test('it is refused on an export invoice, a settlement invoice and a receipt', () => {
    const withGuide = { ...issuer, exportGuide: { exceptionalTransferCode: 1 } } as const
    expectError(
      () =>
        documentOf(110, pallet, {
          issuer: withGuide,
          receiver: foreign,
          currency: 'DOLAR USA',
          transport: { customs },
        }),
      'INVALID_OPTION',
      { field: 'issuer.exportGuide' },
    )
    expectError(
      () =>
        documentOf(
          43,
          { name: 'Venta por cuenta de terceros', unitPrice: 10000, settledDocumentType: '33' },
          { issuer: withGuide },
        ),
      'INVALID_OPTION',
      { field: 'issuer.exportGuide' },
    )
    expectError(() => documentOf(39, { name: 'Café', unitPrice: 1500 }, { issuer: withGuide }), 'INVALID_OPTION', {
      field: 'issuer.exportGuide',
    })
  })
})

// Formato DTE 2.5, fields 23 to 28 of the detail: `OtrMnda`, the price and the amount of a line in another currency.
// `DTE_v10.xsd` declares it in the `Detalle` of `Documento` and of `Exportaciones`, between `PrcItem` and `DescuentoPct`.
describe("a line's price and amount in another currency (OtrMnda)", () => {
  const whole: LineOtherCurrency = {
    unitPrice: 12.345678,
    currency: 'USD',
    conversionFactor: 950.1234,
    discount: 1.5,
    surcharge: 0.25,
  }

  test('an invoice line carries it, with its amount worked out as the format defines it', () => {
    const doc = documentOf(33, { ...pallet, otherCurrency: whole })
    // (12.345678 × 3) − 1.5 + 0.25 = 35.787034, at the four decimals of `MontoItemOtrMnda`.
    expect(doc.items[0].otherCurrency).toEqual({ ...whole, amount: 35.787 })
    expect(toSiiDocument(doc).Detalle[0].OtrMnda).toEqual({
      PrcOtrMon: 12.345678,
      Moneda: 'USD',
      FctConv: 950.1234,
      DctoOtrMnda: 1.5,
      RecargoOtrMnda: 0.25,
      MontoItemOtrMnda: 35.787,
    })
  })

  test('it is written between the price and the discount of the line', () => {
    const doc = documentOf(33, { ...pallet, discountPercent: 10, otherCurrency: dollars })
    const keys = Object.keys(toSiiDocument(doc).Detalle[0])
    expect(keys.slice(keys.indexOf('PrcItem'), keys.indexOf('DescuentoPct') + 1)).toEqual([
      'PrcItem',
      'OtrMnda',
      'DescuentoPct',
    ])
  })

  test('only a price and its currency: the amount is the price by the quantity', () => {
    const doc = documentOf(33, { ...pallet, otherCurrency: dollars })
    expect(doc.items[0].otherCurrency).toEqual({ unitPrice: 10, currency: 'USD', amount: 30 })
    expect(toSiiDocument(doc).Detalle[0].OtrMnda).toEqual({ PrcOtrMon: 10, Moneda: 'USD', MontoItemOtrMnda: 30 })
  })

  test('an amount that is given is written as given, at its four decimals', () => {
    const doc = documentOf(33, { ...pallet, otherCurrency: { ...dollars, amount: 29.99996 } })
    expect(doc.items[0].otherCurrency).toEqual({ unitPrice: 10, currency: 'USD', amount: 30 })
    const other = documentOf(33, { ...pallet, otherCurrency: { ...dollars, amount: 28.5 } })
    expect(other.items[0].otherCurrency?.amount).toBe(28.5)
  })

  test.each([33, 34, 46, 52, 56, 61] as const)('a %p takes it, with a price of six decimals', (type) => {
    const doc = documentOf(type, { ...pallet, otherCurrency: { unitPrice: 0.1234567, currency: 'EUR' } })
    expect(doc.items[0].otherCurrency).toEqual({ unitPrice: 0.123457, currency: 'EUR', amount: 0.3704 })
  })

  // In `Exportaciones` `PrcOtrMon` is a `Dec14_4Type`, where `Documento` has a `Dec12_6Type`.
  test.each([110, 111, 112] as const)('a %p takes it, with a price of four decimals', (type) => {
    const line = {
      name: 'Uva de mesa',
      quantity: 3,
      unit: 'KN',
      unitPrice: 100,
      otherCurrency: { unitPrice: 0.12345, currency: 'CLP' },
    }
    const doc = documentOf(type, line, {
      receiver: foreign,
      currency: 'DOLAR USA',
      ...(type === 110
        ? { transport: { customs } }
        : { references: [{ documentType: 110, folio: 1, date: '2026-11-10', code: 3 }] }),
    })
    expect(doc.items[0].otherCurrency).toEqual({ unitPrice: 0.1235, currency: 'CLP', amount: 0.3705 })
  })

  test('a line read back from its SII shape carries it', () => {
    const doc = documentOf(33, { ...pallet, otherCurrency: whole })
    const back = fromSiiDocument(toSiiDocument(doc))
    expect(back.items[0].otherCurrency).toEqual({ ...whole, amount: 35.787 })
    expect(back).toEqual(doc)
  })

  // A line with no quantity has nothing to work its amount out with: `Documento` lets `MontoItemOtrMnda` out, and
  // `Exportaciones` requires it.
  test('a line without a quantity leaves the amount out on an invoice, and needs it on an export document', () => {
    const service = { name: 'Asesoría', amount: 1000, otherCurrency: dollars }
    expect(documentOf(33, service).items[0].otherCurrency).toEqual(dollars)
    const diff = { name: 'Diferencia', amount: 10.5 }
    const noteOf = (otherCurrency: LineOtherCurrency) =>
      documentOf(
        111,
        { ...diff, otherCurrency },
        {
          receiver: foreign,
          currency: 'DOLAR USA',
          references: [{ documentType: 110, folio: 1, date: '2026-11-10', code: 3 }],
        },
      )
    expectError(() => noteOf(dollars), 'MISSING_FIELD', { field: 'items[0].otherCurrency.amount' })
    expect(noteOf({ ...dollars, amount: 9975 }).items[0].otherCurrency).toEqual({ ...dollars, amount: 9975 })
  })

  // Fields 23 and 28: "Obligatorio en Guías de Despacho con Indicador de tipo de Traslado de Bienes = 9".
  test('each line of a guide of a sale for export needs it', () => {
    const lines = [
      { ...pallet, otherCurrency: dollars },
      { name: 'Caja', quantity: 1, unitPrice: 100 },
    ]
    expectError(() => guide({ exceptionalTransferCode: 1 }, 9, lines), 'MISSING_FIELD', {
      field: 'items[1].otherCurrency',
    })
    expect(guide({ exceptionalTransferCode: 1 }, 9).items[0].otherCurrency).toEqual({ ...dollars, amount: 30 })
    // A transfer for export that is no sale (8) needs none.
    expect(guide({ exceptionalTransferCode: 1 }, 8, [pallet]).items[0]).not.toHaveProperty('otherCurrency')
  })

  test('it is refused on a settlement invoice and on a receipt, whose schemas declare none', () => {
    expectError(
      () => documentOf(43, { name: 'Venta', unitPrice: 10000, settledDocumentType: '33', otherCurrency: dollars }),
      'INVALID_OPTION',
      { field: 'items[0].otherCurrency' },
    )
    expectError(() => documentOf(39, { name: 'Café', unitPrice: 1500, otherCurrency: dollars }), 'INVALID_OPTION', {
      field: 'items[0].otherCurrency',
    })
    expectError(() => documentOf(41, { name: 'Café', unitPrice: 1500, otherCurrency: dollars }), 'INVALID_OPTION', {
      field: 'items[0].otherCurrency',
    })
  })

  test('a price or a currency that is missing is refused', () => {
    const line = (otherCurrency: Partial<LineOtherCurrency>) =>
      documentOf(33, { ...pallet, otherCurrency: otherCurrency as LineOtherCurrency })
    expectError(() => line({ currency: 'USD' }), 'MISSING_FIELD', { field: 'items[0].otherCurrency.unitPrice' })
    expectError(() => line({ unitPrice: 10 }), 'MISSING_FIELD', { field: 'items[0].otherCurrency.currency' })
    expectError(() => line({ unitPrice: 10, currency: '  ' }), 'MISSING_FIELD', {
      field: 'items[0].otherCurrency.currency',
    })
  })

  test.each<[keyof LineOtherCurrency, number]>([
    ['unitPrice', 0],
    ['unitPrice', -1],
    ['unitPrice', 1e12],
    ['unitPrice', Number.NaN],
    ['conversionFactor', 0],
    ['conversionFactor', 1e6],
    ['discount', -0.5],
    ['discount', 1e14],
    ['surcharge', 1e14],
    ['amount', 0],
    ['amount', -30],
    ['amount', 1e14],
  ])('a %s of %p is refused', (field, value) => {
    expectError(() => documentOf(33, { ...pallet, otherCurrency: { ...dollars, [field]: value } }), 'INVALID_AMOUNT', {
      field: `items[0].otherCurrency.${field}`,
    })
  })

  // `Dec14_4Type` starts at 0.0001: an amount the discount takes to zero or below it cannot be written.
  test('an amount worked out at zero or below it is refused', () => {
    expectError(() => documentOf(33, { ...pallet, otherCurrency: { ...dollars, discount: 30 } }), 'INVALID_AMOUNT', {
      field: 'items[0].otherCurrency.amount',
    })
    expectError(() => documentOf(33, { ...pallet, otherCurrency: { ...dollars, discount: 45 } }), 'INVALID_AMOUNT', {
      field: 'items[0].otherCurrency.amount',
    })
  })

  // The amount is worked out over the decimal digits of its parts, as a line's amount in pesos is: in floating point
  // 0.33335 × 3 is 1.0000499999999999, which rounds to 1, and 60.448055 × 50 is 3022.4027499999997.
  test.each([
    [0.33335, 3, undefined, undefined, 1.0001],
    [60.448055, 50, undefined, undefined, 3022.4028],
    [60.448055, 50, 0.0001, undefined, 3022.4027],
    [0.33335, 3, undefined, 0.0001, 1.0002],
  ])(
    'a price of %p by a quantity of %p, less %p and plus %p, is %p, with no cent left to floating point',
    (unitPrice, quantity, discount, surcharge, amount) => {
      const otherCurrency = { unitPrice, currency: 'USD', discount, surcharge }
      expect(documentOf(33, { ...pallet, quantity, otherCurrency }).items[0].otherCurrency?.amount).toBe(amount)
    },
  )

  // A number holds some fifteen significant digits: an amount of eighteen has no number that writes it back.
  test('an amount worked out with more digits than a number holds is refused', () => {
    const otherCurrency = { unitPrice: 123456789012.34567, currency: 'USD' }
    expectError(() => documentOf(33, { ...pallet, quantity: 10.000001, otherCurrency }), 'INVALID_AMOUNT', {
      field: 'items[0].otherCurrency.amount',
    })
  })

  // A discount and a surcharge of zero are none, as a line's discount percent of zero is.
  test('a discount or a surcharge of zero is none', () => {
    const doc = documentOf(33, { ...pallet, otherCurrency: { ...dollars, discount: 0, surcharge: 0 } })
    expect(doc.items[0].otherCurrency).toStrictEqual({ ...dollars, amount: 30 })
  })

  // `DctoOtrMnda` and `RecargoOtrMnda` are a `Dec14_4Type`: a fifth decimal would fail the schema.
  test('a discount and a surcharge are rounded to four decimals', () => {
    const doc = documentOf(33, { ...pallet, otherCurrency: { ...dollars, discount: 1.23456, surcharge: 0.00005 } })
    expect(doc.items[0].otherCurrency).toMatchObject({ discount: 1.2346, surcharge: 0.0001, amount: 28.7655 })
  })

  // `MontoItemOtrMnda` starts at 0.0001. Where the schema lets it out, an amount above zero that rounds to nothing is
  // left out, the caller not having given it; where it is required, it cannot be written.
  test('an amount above zero that rounds to nothing is left out where it is optional, and refused where it is not', () => {
    const tiny = { unitPrice: 0.000001, currency: 'USD' }
    expect(documentOf(33, { ...pallet, quantity: 1, otherCurrency: tiny }).items[0].otherCurrency).toStrictEqual(tiny)
    expectError(
      () => guide({ exceptionalTransferCode: 1 }, 9, [{ ...pallet, quantity: 1, otherCurrency: tiny }]),
      'INVALID_AMOUNT',
      { field: 'items[0].otherCurrency.amount' },
    )
    expectError(
      () =>
        documentOf(
          110,
          { ...pallet, quantity: 0.000001, otherCurrency: { unitPrice: 0.0001, currency: 'CLP' } },
          { receiver: foreign, currency: 'DOLAR USA', transport: { customs } },
        ),
      'INVALID_AMOUNT',
      { field: 'items[0].otherCurrency.amount' },
    )
  })

  // What the model does not carry is not a key of what is written, nor of what is read back.
  test('a line with a price and a currency alone writes and reads those two alone', () => {
    const doc = documentOf(33, { name: 'Asesoría', amount: 1000, otherCurrency: dollars })
    const written = toSiiDocument(doc)
    expect(written.Detalle[0].OtrMnda).toStrictEqual({ PrcOtrMon: 10, Moneda: 'USD' })
    expect(fromSiiDocument(written).items[0].otherCurrency).toStrictEqual(dollars)
  })

  // `Moneda` holds three characters.
  test.each(['PESO', 'DOLAR'])('a currency of more than three characters, %p, is refused', (currency) => {
    expectError(() => documentOf(33, { ...pallet, otherCurrency: { ...dollars, currency } }), 'FIELD_TOO_LONG', {
      field: 'Moneda',
    })
  })
})
