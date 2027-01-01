import { buildDocumentXml } from '../src/document/build-xml'
import { createDocument, FIELD_LIMITS, findTextProblems } from '../src/document/create'
import { fromSiiDocument, toSiiDocument } from '../src/model/codec'
import { DteError } from '../src/errors'
import { calculateLineAmount } from '../src/totals/calculate'
import type { Currency } from '../src/catalogs/codes'
import { FOREIGN_RECEIVER_RUT } from '../src/catalogs/codes'
import type { DocumentType } from '../src/catalogs/document-types'
import type { DocumentInput, LineItemInput, PackageType } from '../src/model/document'
import { FIXED_NOW, ISSUER_RUT, PRINCIPAL_RUT, RECEIVER_RUT, REQUESTER_RUT } from './support/fixtures'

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
  businessName: "Comercializadora 'Rapel' Ltda",
  businessActivity: 'Comercio',
  address: 'Pasaje Los Olmos 88',
  commune: 'Providencia',
}
const items = [
  { name: 'Plan anual', quantity: 1, unitPrice: 100000 },
  { name: 'Horas de consultoría', quantity: 3, unitPrice: 15000 },
]

// Formato DTE 2.5, field 7: a dispatch guide states its transfer. The tests that issue one on the way to something else
// issue a sale.
const saleGuide = (type: DocumentInput['type']): DocumentInput['options'] =>
  type === 52 ? { transferType: 1 } : undefined

// Formato DTE 2.5, page 10: a credit note and a debit note name the document they change. The tests that issue one on
// the way to something else reference an invoice.
const changedDocument = (type: DocumentInput['type']): DocumentInput['references'] =>
  type === 56 || type === 61 ? [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }] : undefined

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

describe('createDocument', () => {
  test('invoice: normalizes parties, numbers lines, computes totals and id', () => {
    const doc = createDocument({ type: 33, folio: 7, issueDate: '2026-11-15', issuer, receiver, items })
    expect(doc.id).toBe('DTE_T33F7')
    expect(doc.header.type).toBe(33)
    expect(doc.header.folio).toBe(7)
    expect(doc.header.issueDate).toBe('2026-11-15')
    expect(doc.header.issuer).toEqual({ ...issuer, city: 'Santiago' })
    expect(doc.header.receiver.businessName).toBe('Comercializadora Rapel Ltda')
    expect(doc.header.options).toEqual({})
    expect(doc.items).toEqual([
      { lineNumber: 1, name: 'Plan anual', quantity: 1, unitPrice: 100000, amount: 100000 },
      { lineNumber: 2, name: 'Horas de consultoría', quantity: 3, unitPrice: 15000, amount: 45000 },
    ])
    expect(doc.header.totals).toEqual({ netAmount: 145000, vatRate: 19, vatAmount: 27550, totalAmount: 172550 })
    expect(doc.references).toEqual([])
    expect(doc.globalAdjustments).toEqual([])
    expect(doc.subtotals).toEqual([])
    expect(doc.commissions).toEqual([])
  })

  test('issueDate defaults to today in Chile (injectable clock)', () => {
    expect(createDocument({ type: 33, folio: 1, issuer, receiver, items }, { now: FIXED_NOW }).header.issueDate).toBe(
      '2026-11-15',
    )
  })

  test('receipt without receiver uses the final consumer and IndServicio 3', () => {
    const doc = createDocument({
      type: 39,
      folio: 1,
      issuer,
      items: [{ name: 'Café', unitPrice: 1000 }],
      pricesIncludeVat: true,
    })
    expect(doc.header.receiver).toEqual({
      rut: '66666666-6',
      businessName: 'Consumidor Final',
      address: 'Sin Direccion',
      commune: 'Santiago',
    })
    expect(doc.header.options).toEqual({ serviceIndicator: 3 })
    expect(doc.header.totals).toEqual({ netAmount: 840, vatAmount: 160, totalAmount: 1000 })
  })

  test('receipt with a partial receiver keeps what was given', () => {
    const doc = createDocument({
      type: 41,
      folio: 2,
      issuer,
      receiver: { rut: RECEIVER_RUT, businessName: 'Ana' },
      items: [{ name: 'Clase', unitPrice: 5000 }],
    })
    expect(doc.header.receiver).toEqual({ rut: RECEIVER_RUT, businessName: 'Ana' })
    expect(doc.items[0].exemptIndicator).toBe(1)
    expect(doc.header.totals).toEqual({ exemptAmount: 5000, totalAmount: 5000 })
  })

  test('VAT-included prices set grossAmounts on invoices but not on receipts', () => {
    const invoice = createDocument({
      type: 33,
      folio: 1,
      issuer,
      receiver,
      items: [{ name: 'P', quantity: 2, unitPrice: 1000 }],
      pricesIncludeVat: true,
    })
    expect(invoice.header.options).toEqual({ grossAmounts: 1 })
    expect(invoice.header.totals).toEqual({ netAmount: 1681, vatRate: 19, vatAmount: 319, totalAmount: 2000 })
    const exemptOnly = createDocument({
      type: 34,
      folio: 1,
      issuer,
      receiver,
      items: [{ name: 'E', unitPrice: 500 }],
      pricesIncludeVat: true,
    })
    expect(exemptOnly.header.options).toEqual({})
  })

  test('explicit options are kept and serviceIndicator is not overridden', () => {
    const doc = createDocument({
      type: 39,
      folio: 1,
      issuer,
      items: [{ name: 'X', unitPrice: 100 }],
      options: { serviceIndicator: 1, dueDate: '2026-12-01' },
    })
    // Its lines are net, so it says so.
    expect(doc.header.options).toEqual({ serviceIndicator: 1, dueDate: '2026-12-01', netAmountsIndicator: 2 })
  })

  test('references, adjustments, transport, subtotals and explicit totals', () => {
    const doc = createDocument({
      type: 61,
      folio: 9,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Devolución', unitPrice: 1000 }],
      references: [{ documentType: 33, folio: 7, date: '2026-11-01', code: 1, reason: "Anula 'factura'" }],
      globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 10, description: 'Desc. global' }],
      transport: {
        licensePlate: 'ABCD12',
        carrierRut: '12.345.678-5',
        driver: { rut: RECEIVER_RUT, name: 'Juan' },
        destinationAddress: 'Bodega 1',
        destinationCommune: 'Maipú',
      },
      subtotals: [{ number: 1, description: 'Devoluciones', totalAmount: 1000 }],
      totals: { netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 },
    })
    expect(doc.references).toEqual([
      { lineNumber: 1, documentType: 33, folio: '7', date: '2026-11-01', code: 1, reason: 'Anula factura' },
    ])
    expect(doc.globalAdjustments).toEqual([
      { lineNumber: 1, kind: 'discount', valueType: 'percent', value: 10, description: 'Desc. global' },
    ])
    expect(doc.header.transport).toEqual({
      licensePlate: 'ABCD12',
      carrierRut: '12345678-5',
      driver: { rut: '12345678-5', name: 'Juan' },
      destinationAddress: 'Bodega 1',
      destinationCommune: 'Maipú',
    })
    expect(doc.subtotals).toEqual([{ number: 1, description: 'Devoluciones', totalAmount: 1000 }])
    expect(doc.header.totals).toEqual({ netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 })
  })

  test('invoices need a receiver commune; items take surcharges; references may name a RUT; transport may omit the driver', () => {
    expectError(
      () =>
        createDocument({
          type: 33,
          folio: 1,
          issuer,
          items,
          receiver: {
            rut: RECEIVER_RUT,
            businessName: 'Cliente',
            businessActivity: 'Comercio',
            address: 'Pasaje Los Olmos 88',
          },
        }),
      'MISSING_FIELD',
      { field: 'receiver.commune' },
    )
    const doc = createDocument({
      type: 33,
      folio: 2,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Con recargo', quantity: 1, unitPrice: 1000, surchargePercent: 10 }],
      references: [{ documentType: 33, folio: 5, date: '2026-11-01', otherRut: '12.345.678-5' }],
      transport: { licensePlate: 'ABCD12' },
    })
    expect(doc.items[0]).toMatchObject({ surchargePercent: 10, surchargeAmount: 100, amount: 1100 })
    expect(doc.references[0]).toMatchObject({ otherRut: '12345678-5' })
    expect(doc.header.transport).toEqual({ licensePlate: 'ABCD12' })
  })

  test('settlement invoice (43) requires settledDocumentType per line and keeps commissions', () => {
    const doc = createDocument({
      type: 43,
      folio: 1,
      issuer,
      receiver,
      items: [{ name: 'Venta liquidada', unitPrice: 10000, settledDocumentType: '33' }],
      commissions: [{ kind: 'commission', description: 'Comisión 10%', rate: 10, netValue: 1000, vatValue: 190 }],
    })
    expect(doc.items[0].settledDocumentType).toBe('33')
    expect(doc.commissions).toEqual([
      {
        lineNumber: 1,
        kind: 'commission',
        description: 'Comisión 10%',
        rate: 10,
        netValue: 1000,
        exemptValue: 0,
        vatValue: 190,
      },
    ])
    expectError(
      () => createDocument({ type: 43, folio: 1, issuer, receiver, items: [{ name: 'X', unitPrice: 1 }] }),
      'MISSING_FIELD',
      { field: 'items[0].settledDocumentType' },
    )
  })

  test('line with explicit amount and reference fields', () => {
    const doc = createDocument({
      type: 52,
      folio: 1,
      issuer,
      receiver,
      items: [{ name: 'Pallet', quantity: 2, unit: 'UN', amount: 0, codes: [{ type: 'INT1', value: 'P-1' }] }],
      options: { transferType: 5 },
    })
    expect(doc.items[0]).toEqual({
      lineNumber: 1,
      codes: [{ type: 'INT1', value: 'P-1' }],
      name: 'Pallet',
      quantity: 2,
      unit: 'UN',
      amount: 0,
    })
    expect(doc.header.totals).toEqual({ vatRate: 19, totalAmount: 0 })
  })

  describe('validation', () => {
    test.each([
      [{ type: 99 }, 'INVALID_DOCUMENT_TYPE', { type: 99 }],
      [{ folio: 0 }, 'INVALID_FOLIO', { folio: 0 }],
      [{ folio: 1.5 }, 'INVALID_FOLIO', { folio: 1.5 }],
      [{ issueDate: '15-11-2026x' }, 'INVALID_DATE', { field: 'issueDate' }],
      [{ issuer: { ...issuer, rut: '76543210-K' } }, 'INVALID_RUT', { field: 'issuer.rut' }],
      [{ issuer: { ...issuer, businessName: '' } }, 'MISSING_FIELD', { field: 'issuer.businessName' }],
      [{ issuer: { ...issuer, businessName: 'x'.repeat(101) } }, 'FIELD_TOO_LONG', { field: 'RznSoc', maxLength: 100 }],
      [{ receiver: undefined }, 'MISSING_FIELD', { field: 'receiver' }],
      [{ receiver: { ...receiver, address: undefined } }, 'MISSING_FIELD', { field: 'receiver.address' }],
      [
        { receiver: { ...receiver, businessActivity: 'x'.repeat(41) } },
        'FIELD_TOO_LONG',
        { field: 'GiroRecep', maxLength: 40 },
      ],
      [{ items: [] }, 'MISSING_FIELD', { field: 'items' }],
      [{ items: [{ name: '', unitPrice: 1 }] }, 'MISSING_FIELD', { field: 'items[0].name' }],
      [
        { items: [{ name: 'x'.repeat(81), unitPrice: 1 }] },
        'FIELD_TOO_LONG',
        { field: 'NmbItem', maxLength: 80, length: 81 },
      ],
      [{ items: [{ name: 'ok', unitPrice: Number.NaN }] }, 'INVALID_AMOUNT', { field: 'items[0].unitPrice' }],
      [{ items: [{ name: 'ok', quantity: Infinity }] }, 'INVALID_AMOUNT', { field: 'items[0].quantity' }],
      [{ references: [{ documentType: 33, folio: 1, date: 'ayer' }] }, 'INVALID_DATE', { field: 'references[0].date' }],
      [
        { references: [{ documentType: 33, folio: 1, date: '2026-01-01', reason: 'x'.repeat(91) }] },
        'FIELD_TOO_LONG',
        { field: 'RazonRef' },
      ],
      [{ transport: { carrierRut: 'nope' } }, 'INVALID_RUT', { field: 'transport.carrierRut' }],
    ] as const)('%p → %s', (override, code, details) => {
      expectError(
        () =>
          createDocument({
            type: 33,
            folio: 1,
            issueDate: '2026-11-15',
            issuer,
            receiver,
            items,
            ...override,
          } as unknown as DocumentInput),
        code,
        details,
      )
    })
  })

  test('FIELD_LIMITS exposes the schema limits used', () => {
    expect(FIELD_LIMITS.NmbItem).toBe(80)
    expect(FIELD_LIMITS.RznSoc).toBe(100)
    expect(FIELD_LIMITS.GiroRecep).toBe(40)
    expect(FIELD_LIMITS.DscItem).toBe(1000)
    expect(FIELD_LIMITS.PatenteCarro).toBe(8)
  })
})

describe('the transport fields of 2026', () => {
  const guide = (transport: DocumentInput['transport'], options?: DocumentInput['options']) =>
    createDocument({
      type: 52,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items,
      options: { transferType: 1, ...options },
      transport,
    })

  test('a guide keeps the trailer plate, the departure date and time and the arrival date', () => {
    const doc = guide({
      licensePlate: 'ABCD12',
      trailerLicensePlate: 'JK1234',
      departureDate: '2026-11-15',
      departureTime: '08:30:00',
      arrivalDate: '2026-11-16',
    })
    expect(doc.header.transport).toEqual({
      licensePlate: 'ABCD12',
      trailerLicensePlate: 'JK1234',
      departureDate: '2026-11-15',
      departureTime: '08:30:00',
      arrivalDate: '2026-11-16',
    })
  })

  test('dates take the day first, a time without seconds gets them, and the plate is sanitized', () => {
    const doc = guide({
      trailerLicensePlate: ' jk-1234 ',
      departureDate: '15-11-2026',
      departureTime: '23:59',
      arrivalDate: '17/11/2026',
    })
    expect(doc.header.transport).toEqual({
      trailerLicensePlate: 'jk-1234',
      departureDate: '2026-11-15',
      departureTime: '23:59:00',
      arrivalDate: '2026-11-17',
    })
  })

  test('none of the four is required, as the schema declares them', () => {
    expect(guide({ licensePlate: 'ABCD12' }).header.transport).toEqual({ licensePlate: 'ABCD12' })
    expect(guide(undefined).header.transport).toBeUndefined()
  })

  test.each([
    [{ trailerLicensePlate: 'ABCDE1234' }, 'FIELD_TOO_LONG', { field: 'PatenteCarro', maxLength: 8, length: 9 }],
    [{ departureDate: 'mañana' }, 'INVALID_DATE', { field: 'transport.departureDate' }],
    [{ departureDate: '2026-02-30' }, 'INVALID_DATE', { field: 'transport.departureDate' }],
    [{ departureDate: '2003-03-31' }, 'INVALID_DATE', { field: 'transport.departureDate' }],
    [{ arrivalDate: '2051-01-01' }, 'INVALID_DATE', { field: 'transport.arrivalDate' }],
    [{ departureTime: '24:00:00' }, 'INVALID_TIME', { field: 'transport.departureTime' }],
    [{ departureTime: '12:60' }, 'INVALID_TIME', { field: 'transport.departureTime' }],
    [{ departureTime: '12:00:60' }, 'INVALID_TIME', { field: 'transport.departureTime' }],
    [{ departureTime: '9:30' }, 'INVALID_TIME', { field: 'transport.departureTime' }],
    [{ departureTime: '09:30:00Z' }, 'INVALID_TIME', { field: 'transport.departureTime' }],
    [{ departureTime: '' }, 'INVALID_TIME', { field: 'transport.departureTime' }],
  ] as const)('%p → %s', (transport, code, details) => {
    expectError(() => guide(transport), code, details)
  })

  test('the schema bounds both dates from 2003-04-01 to 2050-12-31', () => {
    expect(guide({ departureDate: '2003-04-01', arrivalDate: '2050-12-31' }).header.transport).toEqual({
      departureDate: '2003-04-01',
      arrivalDate: '2050-12-31',
    })
  })

  test.each([0, 10, 11, 12, '1', 1.5, Number.NaN, null])(
    'transfer type %p is outside the 1 to 9 the schema admits',
    (transferType) => {
      expectError(
        () => guide({ licensePlate: 'ABCD12' }, { transferType } as unknown as DocumentInput['options']),
        'INVALID_OPTION',
        { field: 'options.transferType' },
      )
    },
  )

  // Formato DTE 2.5, field 7: `IndTraslado` is required on a dispatch guide (code 1); `DTE_v10.xsd` makes it optional
  // because its `IdDoc` serves every type.
  test('a guide without a transfer type is refused', () => {
    expectError(() => guide({ licensePlate: 'ABCD12' }, { transferType: undefined }), 'MISSING_FIELD', {
      field: 'options.transferType',
    })
    expectError(
      () => createDocument({ type: 52, folio: 1, issueDate: '2026-11-15', issuer, receiver, items }),
      'MISSING_FIELD',
      { field: 'options.transferType' },
    )
  })

  test('transfer types 1 and 9 are the bounds the schema admits', () => {
    expect(guide({ licensePlate: 'ABCD12' }, { transferType: 1 }).header.options.transferType).toBe(1)
    // A sale for export (9) names who issues the guide and prices each line in another currency (fields 38, 23, 28).
    const exportSale = createDocument({
      type: 52,
      folio: 1,
      issueDate: '2026-11-15',
      issuer: { ...issuer, exportGuide: { exceptionalTransferCode: 1 } },
      receiver,
      items: items.map((item) => ({ ...item, otherCurrency: { unitPrice: 1, currency: 'USD' } })),
      transport: { licensePlate: 'ABCD12' },
      options: { transferType: 9 },
    })
    expect(exportSale.header.options.transferType).toBe(9)
  })

  test('a time is trimmed, and runs from 00:00 to 23:59:59', () => {
    expect(guide({ departureTime: ' 08:30 ' }).header.transport).toEqual({ departureTime: '08:30:00' })
    expect(guide({ departureTime: '00:00' }).header.transport).toEqual({ departureTime: '00:00:00' })
    expect(guide({ departureTime: '23:59:59' }).header.transport).toEqual({ departureTime: '23:59:59' })
  })
})

test('withholdVat withholds the whole VAT on a note that affects a purchase invoice', () => {
  const base = {
    folio: 1,
    issueDate: '2026-11-15',
    issuer: {
      rut: '76543210-3',
      businessName: 'Comercial Andina SpA',
      businessActivity: 'Software',
      address: 'Av. 1',
      commune: 'Santiago',
      activityCode: 620200,
    },
    receiver: {
      rut: '76543210-3',
      businessName: 'Comercial Andina SpA',
      businessActivity: 'Software',
      address: 'Av. 1',
      commune: 'Santiago',
    },
    items: [{ name: 'Chatarra', quantity: 10, unitPrice: 1000, additionalTaxCodes: [15] }],
    references: [{ documentType: 46, folio: 7, date: '2026-11-15', code: 3 as const, reason: 'DEVOLUCION' }],
  }
  const withheld = createDocument({ ...base, type: 61, withholdVat: true })
  expect(withheld.header.totals).toEqual({
    netAmount: 10000,
    vatRate: 19,
    vatAmount: 1900,
    withholdings: [{ taxCode: 15, rate: 19, amount: 1900 }],
    totalAmount: 10000,
  })
  // A line that carries code 15 claims a withholding: without the whole VAT withheld, its rate is the caller's to give.
  expectError(() => createDocument({ ...base, type: 61 }), 'MISSING_FIELD', { field: 'additionalTaxes', taxCode: 15 })
  expectError(() => createDocument({ ...base, type: 46, withholdVat: false }), 'MISSING_FIELD', {
    field: 'additionalTaxes',
    taxCode: 15,
  })
  const plain = { ...base, items: [{ name: 'Chatarra', quantity: 10, unitPrice: 1000 }] }
  expect(createDocument({ ...plain, type: 61 }).header.totals).toEqual({
    netAmount: 10000,
    vatRate: 19,
    vatAmount: 1900,
    totalAmount: 11900,
  })
  expect(createDocument({ ...plain, type: 46, withholdVat: false }).header.totals.totalAmount).toBe(11900)
})

// Formato DTE 2.5: `GrntDep` is the sum of the lines with `IndExe` 3 (field 120), `MntTotal` adds it (field 124), and
// `MontoNF` is the lines with `IndExe` 2 less the lines with `IndExe` 6 (field 125).
describe('the deposit guarantee and the non-billable amount', () => {
  const document = (type: DocumentInput['type'], extra: Partial<DocumentInput>) =>
    createDocument({ type, folio: 3, issueDate: '2026-11-15', issuer, receiver, items, ...extra })
  const crate = { name: 'Garantía de cajón', quantity: 4, unitPrice: 2500, exemptIndicator: 3 } as const

  test('an IndExe 3 line goes to GrntDep and into the total, and is written before MntTotal', () => {
    const doc = document(33, { items: [...items, crate] })
    expect(doc.header.totals).toEqual({
      netAmount: 145000,
      vatRate: 19,
      vatAmount: 27550,
      depositGuarantee: 10000,
      totalAmount: 182550,
    })
    const totales = toSiiDocument(doc).Encabezado.Totales
    expect(Object.keys(totales)).toEqual(['MntNeto', 'TasaIVA', 'IVA', 'GrntDep', 'MntTotal'])
    expect(totales).toMatchObject({ GrntDep: 10000, MntTotal: 182550 })
    expect(fromSiiDocument(toSiiDocument(doc)).header.totals).toEqual(doc.header.totals)
  })

  test.each([34, 56, 61] as const)('a %i takes it too', (type) => {
    const references = [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }] as const
    const doc = document(type, { items: [{ ...items[0], exempt: true }, crate], references })
    expect(doc.header.totals).toEqual({ exemptAmount: 100000, depositGuarantee: 10000, totalAmount: 110000 })
  })

  // The `IndExe` row admits the indicator on a guide and a purchase invoice, and the column of `GrntDep` is 0 there.
  test.each([
    [46, {}],
    [52, { options: { transferType: 1 } }],
  ] as const)('an IndExe 3 line on a %i keeps its amount and is in no total', (type, extra) => {
    const doc = document(type, { items: [items[0], crate], ...extra })
    expect(doc.items[1]).toMatchObject({ exemptIndicator: 3, amount: 10000 })
    expect(doc.items[1]).not.toHaveProperty('additionalTaxCodes')
    expect(doc.header.totals).not.toHaveProperty('depositGuarantee')
    expect(doc.header.totals).not.toHaveProperty('nonBillableAmount')
    expect(doc.header.totals).toEqual(document(type, { items: [items[0]], ...extra }).header.totals)
    expect(toSiiDocument(doc).Encabezado.Totales).not.toHaveProperty('GrntDep')
  })

  const settled = (exemptIndicator: unknown) => ({
    items: [
      { ...items[0], settledDocumentType: '33' },
      { ...items[0], settledDocumentType: '33', exemptIndicator } as unknown as LineItemInput,
    ],
  })
  const foreign = {
    currency: 'DOLAR USA' as Currency,
    receiver: { ...receiver, rut: FOREIGN_RECEIVER_RUT, city: 'Lima' },
  }
  const exportNote: Partial<DocumentInput> = {
    ...foreign,
    references: [{ documentType: 110, folio: 1, date: '2026-11-01', code: 3 }],
  }

  // The format's `IndExe` row admits the indicator on these types too; dte-sdk refuses the value 3 there.
  test.each([
    [
      43,
      {
        items: [
          { ...items[0], settledDocumentType: '33' },
          { ...crate, settledDocumentType: '33' },
        ],
      },
    ],
    [110, foreign],
    [111, exportNote],
    [112, exportNote],
  ] as const)('an IndExe 3 line is refused on a %i', (type, extra) => {
    expectError(() => document(type, { items: [items[0], crate], ...extra }), 'INVALID_OPTION', {
      field: 'items[1].exemptIndicator',
    })
  })

  // The schemas enumerate `IndExe` 1 to 6, and `null` is none of them.
  test.each([
    [33, 0, {}],
    [33, 7, {}],
    [33, null, {}],
    [52, 1.5, { options: { transferType: 1 } }],
    [52, null, { options: { transferType: 1 } }],
    [39, 7, { receiver: undefined }],
    [43, 7, settled(7)],
    [43, null, settled(null)],
    [110, 7, foreign],
    [111, null, exportNote],
  ] as const)('an IndExe outside 1 to 6 is refused on a %i: %p', (type, exemptIndicator, extra) => {
    const line = { ...items[0], exemptIndicator } as unknown as LineItemInput
    expectError(() => document(type, { items: [items[0], line], ...extra }), 'INVALID_OPTION', {
      field: 'items[1].exemptIndicator',
    })
  })

  test.each(['1', '2', '3', '4', '5', '6'])('an IndExe given as the text %p is refused on a 33', (exemptIndicator) => {
    const line = { ...items[0], exemptIndicator } as unknown as LineItemInput
    expectError(() => document(33, { items: [items[0], line] }), 'INVALID_OPTION', {
      field: 'items[1].exemptIndicator',
    })
  })

  // The checks of an export document's totals do not look at the guarantee, so this one refuses what is not a number.
  test.each([
    [110, foreign],
    [111, exportNote],
    [112, exportNote],
    [46, {}],
    [52, { options: { transferType: 1 } }],
  ] as const)('a given depositGuarantee that is not a number is refused on a %i', (type, extra) => {
    const given = type >= 110 ? { exemptAmount: 145000 } : { netAmount: 145000, vatAmount: 27550 }
    for (const depositGuarantee of [Number.NaN, null, '', false]) {
      const totals = { ...given, totalAmount: 172550, depositGuarantee } as unknown as DocumentInput['totals']
      expectError(() => document(type, { totals, ...extra }), 'INVALID_OPTION', { field: 'totals.depositGuarantee' })
    }
  })

  test('a given depositGuarantee of zero is none on an export document', () => {
    const totals = { exemptAmount: 145000, totalAmount: 145000, depositGuarantee: 0 }
    const note = document(111, { totals, ...exportNote })
    expect(note.header.totals.totalAmount).toBe(145000)
    expect(toSiiDocument(note).Encabezado.Totales).not.toHaveProperty('GrntDep')
  })

  test.each([
    [46, {}],
    [52, { options: { transferType: 1 } }],
    [39, { receiver: undefined }],
  ] as const)('a given depositGuarantee above zero is refused on a %i, and one of zero is none', (type, extra) => {
    const totals = { netAmount: 145000, vatAmount: 27550, depositGuarantee: 1, totalAmount: 172551 }
    expectError(() => document(type, { totals, ...extra }), 'INVALID_OPTION', { field: 'totals.depositGuarantee' })
    const zero = document(type, { totals: { ...totals, depositGuarantee: 0, totalAmount: 172550 }, ...extra })
    expect(zero.header.totals.totalAmount).toBe(172550)
    expect(toSiiDocument(zero).Encabezado.Totales).not.toHaveProperty('GrntDep')
  })

  test.each([33, 56, 61] as const)('a given depositGuarantee of zero writes no GrntDep on a %i', (type) => {
    const references = [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }] as const
    const totals = { netAmount: 145000, vatRate: 19, vatAmount: 27550, depositGuarantee: 0, totalAmount: 172550 }
    const sii = toSiiDocument(document(type, { totals, ...(type === 33 ? {} : { references }) }))
    expect(Object.keys(sii.Encabezado.Totales)).toEqual(['MntNeto', 'TasaIVA', 'IVA', 'MntTotal'])
    expect(fromSiiDocument(sii).header.totals).toEqual({
      netAmount: 145000,
      vatRate: 19,
      vatAmount: 27550,
      totalAmount: 172550,
    })
  })

  test('IndExe 6 lines are taken off the non-billable amount, which may be negative', () => {
    const extra = (nonBillable: number, negative: number): LineItemInput[] => [
      { name: 'Cargo ya facturado', unitPrice: nonBillable, exemptIndicator: 2 },
      { name: 'Abono ya facturado', unitPrice: negative, exemptIndicator: 6 },
    ]
    expect(document(33, { items: [...items, ...extra(1000, 400)] }).header.totals.nonBillableAmount).toBe(600)
    const negative = document(33, { items: [...items, ...extra(300, 500)] })
    expect(negative.header.totals).toMatchObject({ totalAmount: 172550, nonBillableAmount: -200 })
    expect(toSiiDocument(negative).Encabezado.Totales.MontoNF).toBe(-200)
  })
})

// Formato DTE 2.5, fields 109, 110 and 119: the base of the slaughter of meat (`MntBase`), the base of the margins of
// trade (`MntMargenCom`) and the special credit of construction companies (`CredEC`), which `MntTotal` takes off
// (field 124). `DTE_v10.xsd` declares the three in `Documento` alone: `MntBase` and `MntMargenCom` after `MntExe`, and
// `CredEC` after `IVANoRet`.
describe('the totals of two sectors', () => {
  const document = (type: DocumentInput['type'], extra: Partial<DocumentInput>) =>
    createDocument({ type, folio: 4, issueDate: '2026-11-15', issuer, receiver, items, ...extra })
  const references = [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }] as const
  const sector = { slaughterBase: 40000, marginBase: 30000, constructionCredit: 17907 }

  test('worked out here, the three are written in the order of the schema and read back', () => {
    const doc = document(33, sector)
    expect(doc.header.totals).toEqual({
      netAmount: 145000,
      slaughterBase: 40000,
      marginBase: 30000,
      vatRate: 19,
      vatAmount: 27550,
      constructionCredit: 17907,
      totalAmount: 154643,
    })
    const totales = toSiiDocument(doc).Encabezado.Totales
    expect(Object.keys(totales)).toEqual(['MntNeto', 'MntBase', 'MntMargenCom', 'TasaIVA', 'IVA', 'CredEC', 'MntTotal'])
    expect(totales).toMatchObject({ MntBase: 40000, MntMargenCom: 30000, CredEC: 17907, MntTotal: 154643 })
    expect(fromSiiDocument(toSiiDocument(doc)).header.totals).toEqual(doc.header.totals)
    expect(doc).not.toHaveProperty('warnings')
  })

  test('given by hand, they are written as they come', () => {
    const totals = { netAmount: 145000, vatRate: 19, vatAmount: 27550, ...sector, totalAmount: 154643 }
    const doc = document(61, { totals, references })
    expect(doc.header.totals).toEqual(totals)
    const xml = buildDocumentXml(doc)
    expect(xml).toContain(
      '<MntNeto>145000</MntNeto><MntBase>40000</MntBase><MntMargenCom>30000</MntMargenCom><TasaIVA>19</TasaIVA>',
    )
    expect(xml).toContain('<IVA>27550</IVA><CredEC>17907</CredEC><MntTotal>154643</MntTotal>')
  })

  test.each([52, 56, 61] as const)('a %i takes them too', (type) => {
    const doc = document(type, { ...sector, options: saleGuide(type), references: changedDocument(type) })
    expect(doc.header.totals).toMatchObject({ ...sector, totalAmount: 154643 })
  })

  test('zero is none: nothing is written, and the totals read back without them', () => {
    const none = { slaughterBase: 0, marginBase: 0, constructionCredit: 0 }
    const totals = { netAmount: 145000, vatRate: 19, vatAmount: 27550, totalAmount: 172550 }
    const given = toSiiDocument(document(33, { totals: { ...totals, ...none } }))
    expect(Object.keys(given.Encabezado.Totales)).toEqual(['MntNeto', 'TasaIVA', 'IVA', 'MntTotal'])
    expect(fromSiiDocument(given).header.totals).toEqual(totals)
    expect(document(33, none).header.totals).toEqual(totals)
    // A zero is none beside explicit totals too, and on a type that takes none of the three.
    expect(document(33, { ...none, totals }).header.totals).toEqual(totals)
    const receiptTotals = { netAmount: 145000, vatAmount: 27550, totalAmount: 172550 }
    const receipt = document(39, { ...none, receiver: undefined, totals: { ...receiptTotals, ...none } })
    expect(Object.keys(toSiiDocument(receipt).Encabezado.Totales)).toEqual(['MntNeto', 'IVA', 'MntTotal'])
  })

  // The format marks the credit 0 on an exempt invoice and a purchase invoice (field 119; its changes of 2005 inhibit
  // it on the purchase invoice, "se inhibe (no aplica) para Factura de compra").
  test.each([
    [34, {}],
    [46, {}],
  ] as const)('a %i refuses a given credit, a value of any kind, and takes one of zero', (type, extra) => {
    const totals = { exemptAmount: 145000, totalAmount: 145000 }
    for (const constructionCredit of [1, Number.NaN, null, '', false]) {
      const given = { ...totals, constructionCredit } as unknown as DocumentInput['totals']
      expectError(() => document(type, { totals: given, ...extra }), 'INVALID_OPTION', {
        field: 'totals.constructionCredit',
      })
    }
    expectError(() => document(type, { constructionCredit: 1, ...extra }), 'INVALID_OPTION', {
      field: 'constructionCredit',
    })
    expect(document(type, { totals: { ...totals, constructionCredit: 0 }, ...extra }).header.totals.totalAmount).toBe(
      145000,
    )
  })

  const foreign = {
    currency: 'DOLAR USA' as Currency,
    receiver: { ...receiver, rut: FOREIGN_RECEIVER_RUT, city: 'Lima' },
  }
  const exportNote: Partial<DocumentInput> = {
    ...foreign,
    references: [{ documentType: 110, folio: 1, date: '2026-11-01', code: 3 }],
  }
  // A receipt, `Liquidacion` and `Exportaciones` declare none of the three.
  test.each([
    [39, { receiver: undefined }, { netAmount: 1000, vatAmount: 190, totalAmount: 1190 }],
    [41, { receiver: undefined }, { exemptAmount: 1000, totalAmount: 1000 }],
    [
      43,
      { items: [{ ...items[0], settledDocumentType: '33' }] },
      { netAmount: 100000, vatRate: 19, vatAmount: 19000, totalAmount: 119000 },
    ],
    [110, foreign, { exemptAmount: 1000, totalAmount: 1000 }],
    [111, exportNote, { exemptAmount: 1000, totalAmount: 1000 }],
    [112, exportNote, { exemptAmount: 1000, totalAmount: 1000 }],
  ] as const)('a %i refuses each of them, given by hand or to be worked out', (type, extra, totals) => {
    for (const field of ['slaughterBase', 'marginBase', 'constructionCredit'] as const) {
      expectError(() => document(type, { ...extra, totals: { ...totals, [field]: 1 } }), 'INVALID_OPTION', {
        field: `totals.${field}`,
      })
      expectError(() => document(type, { ...extra, [field]: 1 }), 'INVALID_OPTION', { field })
    }
  })

  test.each(['slaughterBase', 'marginBase', 'constructionCredit'] as const)(
    'a %s to be worked out is refused beside explicit totals',
    (field) => {
      const totals = { netAmount: 145000, vatRate: 19, vatAmount: 27550, totalAmount: 172550 }
      expectError(() => document(33, { [field]: 1, totals }), 'INVALID_OPTION', { field })
    },
  )

  test('a credit that leaves the total below zero is refused with it', () => {
    expectError(() => document(33, { constructionCredit: 200000 }), 'INVALID_AMOUNT', { field: 'totals.totalAmount' })
  })

  // Field 117 b: the advance VAT on the slaughter of meat is its rate by the slaughter base.
  test('the advance VAT on the slaughter of meat is worked out of the slaughter base', () => {
    const doc = document(33, {
      items: [{ name: 'Servicio de faenamiento', quantity: 10, unitPrice: 12000, additionalTaxCodes: [17] }],
      slaughterBase: 850000,
    })
    expect(doc.header.totals).toEqual({
      netAmount: 120000,
      slaughterBase: 850000,
      vatRate: 19,
      vatAmount: 22800,
      withholdings: [{ taxCode: 17, rate: 5, amount: 42500 }],
      totalAmount: 185300,
    })
    expect(doc).not.toHaveProperty('warnings')
  })

  // The format marks `MntBase` 0 on an exempt invoice (field 109): the base is written and told, and gives no tax.
  test('on an exempt invoice the advance VAT is not worked out of a base, and a given amount is held to nothing', () => {
    const slaughter = [{ name: 'Servicio de faenamiento', unitPrice: 2000, additionalTaxCodes: [17] }]
    expectError(() => document(34, { items: slaughter, slaughterBase: 2000 }), 'MISSING_FIELD', {
      field: 'additionalTaxes',
      taxCode: 17,
    })
    const given = document(34, { items: slaughter, slaughterBase: 2000, additionalTaxes: [{ taxCode: 17, amount: 7 }] })
    expect(given.header.totals).toEqual({
      exemptAmount: 2000,
      slaughterBase: 2000,
      withholdings: [{ taxCode: 17, rate: 5, amount: 7 }],
      totalAmount: 2007,
    })
    expect(given.warnings).toEqual([{ rule: 'excludedByFormat', field: 'slaughterBase' }])
    const byHand = document(34, {
      items: slaughter,
      totals: {
        exemptAmount: 2000,
        slaughterBase: 2000,
        withholdings: [{ taxCode: 17, rate: 5, amount: 7 }],
        totalAmount: 2007,
      },
    })
    expect(byHand.warnings).toEqual([{ rule: 'excludedByFormat', field: 'totals.slaughterBase' }])
  })
})

// Formato DTE 2.5, field 117: the withheld amount is the rate by the sum of the lines that carry the code of the
// withholding. A document that withholds the whole VAT and whose lines carry no code states a withholding over nothing.
describe('the lines of a document that withholds the whole VAT', () => {
  const purchase = (items: DocumentInput['items'], extra: Partial<DocumentInput> = {}) =>
    createDocument({ type: 46, folio: 7, issueDate: '2026-11-15', issuer, receiver, items, ...extra })
  const codes = (doc: ReturnType<typeof createDocument>) => doc.items.map((item) => item.additionalTaxCodes)

  test('each VAT-affected line of a purchase invoice carries code 15, and an exempt or non-billable one does not', () => {
    const doc = purchase([
      { name: 'Chatarra', quantity: 2, unitPrice: 1000 },
      { name: 'Flete', unitPrice: 500, exempt: true },
      { name: 'Envase', unitPrice: 300, exemptIndicator: 2 },
    ])
    expect(codes(doc)).toEqual([[15], undefined, undefined])
    expect(doc.header.totals.withholdings).toEqual([{ taxCode: 15, rate: 19, amount: 380 }])
    expect(toSiiDocument(doc).Detalle.map((line) => line.CodImpAdic)).toEqual([[15], undefined, undefined])
  })

  test('a note that withholds the VAT of a purchase invoice carries the code too', () => {
    const note = purchase([{ name: 'Chatarra', quantity: 2, unitPrice: 1000 }], {
      type: 61,
      withholdVat: true,
      references: [{ documentType: 46, folio: 7, date: '2026-11-15', code: 3, reason: 'DEVOLUCION' }],
    })
    expect(codes(note)).toEqual([[15]])
  })

  test('a line that brings its own codes keeps them, an empty list included', () => {
    const doc = purchase([
      { name: 'Chatarra', unitPrice: 1000, additionalTaxCodes: [15] },
      { name: 'Otro', unitPrice: 1000, additionalTaxCodes: [] },
    ])
    expect(codes(doc)).toEqual([[15], []])
    // A code the table gives a sale alone has no place on a purchase invoice, whose totals would not carry it.
    expectError(() => purchase([{ name: 'Carne', unitPrice: 1000, additionalTaxCodes: [17] }]), 'INVALID_OPTION', {
      field: 'items[0].additionalTaxCodes',
      taxCode: 17,
    })
  })

  test('without a withholding no line gets the code', () => {
    expect(codes(purchase([{ name: 'Chatarra', unitPrice: 1000 }], { withholdVat: false }))).toEqual([undefined])
    expect(codes(purchase([{ name: 'Flete', unitPrice: 500, exempt: true }]))).toEqual([undefined])
    expect(codes(purchase([{ name: 'Chatarra', unitPrice: 1000 }], { type: 33 }))).toEqual([undefined])
  })

  test('totals given by the caller leave the lines as they came', () => {
    const totals = { netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 }
    expect(codes(purchase([{ name: 'Chatarra', unitPrice: 1000 }], { totals }))).toEqual([undefined])
  })
})

// Formato DTE 2.5, fields 115 to 117 and 124: the totals carry the code of every additional tax or withholding a line
// carries (`CodImpAdic`, field 37 of the detail), with its amount, and the total adds or takes it.
describe('the additional taxes and withholdings of the lines', () => {
  const invoice = (extra: Partial<DocumentInput>) =>
    createDocument({ type: 33, folio: 1, issueDate: '2026-11-15', issuer, receiver, items, ...extra })
  const wine = { name: 'Vino tinto reserva', quantity: 10, unitPrice: 5000, additionalTaxCodes: [25] }
  const glasses = { name: 'Copas de cristal', quantity: 6, unitPrice: 2000 }

  test('a code on one line is worked out into the totals and the total, and written as ImptoReten', () => {
    const doc = invoice({ items: [wine, glasses] })
    expect(doc.header.totals).toEqual({
      netAmount: 62000,
      vatRate: 19,
      vatAmount: 11780,
      withholdings: [{ taxCode: 25, rate: 20.5, amount: 10250 }],
      totalAmount: 84030,
    })
    expect(doc.items.map((item) => item.additionalTaxCodes)).toEqual([[25], undefined])
    expect(buildDocumentXml(doc)).toContain(
      '<IVA>11780</IVA><ImptoReten><TipoImp>25</TipoImp><TasaImp>20.5</TasaImp><MontoImp>10250</MontoImp></ImptoReten><MntTotal>84030</MntTotal>',
    )
    expect(doc.warnings).toBeUndefined()
  })

  test('the amount or the rate of a code is the caller’s to give', () => {
    const diesel = { name: 'Petróleo diésel', quantity: 1000, unitPrice: 800, additionalTaxCodes: [28] }
    const doc = invoice({ items: [diesel], additionalTaxes: [{ taxCode: 28, rate: 1.5, amount: 64000 }] })
    expect(doc.header.totals.withholdings).toEqual([{ taxCode: 28, rate: 1.5, amount: 64000 }])
    expect(doc.header.totals.totalAmount).toBe(800000 + 152000 + 64000)
    expectError(() => invoice({ items: [diesel] }), 'MISSING_FIELD', { field: 'additionalTaxes', taxCode: 28 })
    // The taxes on gas are charged by volume too: a rate alone does not give their amount.
    const gas = { name: 'Gas natural comprimido', quantity: 1000, unitPrice: 800, additionalTaxCodes: [51] }
    expectError(() => invoice({ items: [gas], additionalTaxes: [{ taxCode: 51, rate: 1.93 }] }), 'MISSING_FIELD', {
      field: 'additionalTaxes',
      taxCode: 51,
    })
    const given = invoice({ items: [gas], additionalTaxes: [{ taxCode: 51, amount: 37000 }] })
    expect(given.header.totals.withholdings).toEqual([{ taxCode: 51, amount: 37000 }])
  })

  test('a specific tax given by its amount alone is written without TasaImp, and maps back', () => {
    const diesel = { name: 'Petróleo diésel', quantity: 1000, unitPrice: 800, additionalTaxCodes: [28] }
    const doc = invoice({ items: [diesel], additionalTaxes: [{ taxCode: 28, amount: 64000 }] })
    expect(doc.header.totals.withholdings).toEqual([{ taxCode: 28, amount: 64000 }])
    expect(buildDocumentXml(doc)).toContain('<ImptoReten><TipoImp>28</TipoImp><MontoImp>64000</MontoImp></ImptoReten>')
    expect(fromSiiDocument(toSiiDocument(doc)).header.totals).toEqual(doc.header.totals)
  })

  test('a sale dispatch guide and an exempt invoice carry the codes of a sale', () => {
    const guide = createDocument({
      type: 52,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [wine],
      options: { transferType: 1 },
    })
    expect(guide.header.totals.withholdings).toEqual([{ taxCode: 25, rate: 20.5, amount: 10250 }])
    const exempt = createDocument({
      type: 34,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Petróleo diésel', unitPrice: 8000, additionalTaxCodes: [28] }],
      additionalTaxes: [{ taxCode: 28, amount: 640 }],
    })
    expect(exempt.header.totals).toEqual({
      exemptAmount: 8000,
      withholdings: [{ taxCode: 28, amount: 640 }],
      totalAmount: 8640,
    })
  })

  test.each([33, 43, 52] as const)(
    'code 15 brought by a line beside withholdVat on a %p is the same document',
    (type) => {
      const line = {
        name: 'Venta',
        quantity: 2,
        unitPrice: 5000,
        ...(type === 43 ? { settledDocumentType: '33' } : {}),
      }
      const issue = (item: LineItemInput) =>
        createDocument({
          type,
          folio: 1,
          issueDate: '2026-11-15',
          issuer,
          receiver,
          items: [item],
          withholdVat: true,
          ...(type === 52 ? { options: { transferType: 1 as const } } : {}),
        })
      const implicit = issue(line)
      expect(issue({ ...line, additionalTaxCodes: [15] })).toEqual(implicit)
      expect(implicit.items[0].additionalTaxCodes).toEqual([15])
    },
  )

  // 10 % of 4 is 0.4, which rounds to 0: the line has an amount and its code, so the totals carry its tax.
  test('a tax that rounds to zero is written with its zero, and the totals given back build the same document', () => {
    const items = [{ name: 'Agua mineral', quantity: 1, unitPrice: 4, additionalTaxCodes: [27] }]
    const doc = invoice({ items })
    expect(doc.header.totals).toEqual({
      netAmount: 4,
      vatRate: 19,
      vatAmount: 1,
      withholdings: [{ taxCode: 27, rate: 10, amount: 0 }],
      totalAmount: 5,
    })
    expect(doc.items[0].additionalTaxCodes).toEqual([27])
    expect(buildDocumentXml(doc)).toContain(
      '<ImptoReten><TipoImp>27</TipoImp><TasaImp>10</TasaImp><MontoImp>0</MontoImp></ImptoReten>',
    )
    const again = invoice({ items, totals: doc.header.totals })
    expect(again).not.toHaveProperty('warnings')
    expect(buildDocumentXml(again)).toBe(buildDocumentXml(doc))
  })

  test('a line at zero keeps its code and writes no ImptoReten', () => {
    const doc = invoice({ items: [{ name: 'Muestra', quantity: 1, unitPrice: 0, additionalTaxCodes: [27] }, glasses] })
    expect(doc.items[0].additionalTaxCodes).toEqual([27])
    expect(buildDocumentXml(doc)).not.toContain('ImptoReten')
  })

  // A line with an exempt indicator pays no VAT: nothing is withheld over it, and the code it brings is not its own.
  test.each([
    ['an exempt invoice', 34, {}],
    ['an exempt line of an invoice', 33, { exempt: true }],
  ] as const)(
    'code 15 brought beside withholdVat by %s is the document of the line that brings none',
    (_name, type, extra) => {
      const issue = (codes?: number[]) =>
        createDocument({
          type,
          folio: 1,
          issueDate: '2026-11-15',
          issuer,
          receiver,
          withholdVat: true,
          items: [
            { name: 'Asesoría', unitPrice: 10000, ...extra, ...(codes ? { additionalTaxCodes: codes } : {}) },
            ...(type === 33 ? [{ name: 'Venta', unitPrice: 10000 }] : []),
          ],
        })
      const implicit = issue()
      expect(implicit.items[0]).not.toHaveProperty('additionalTaxCodes')
      expect(issue([15])).toEqual(implicit)
      expect(issue([15, 15])).toEqual(implicit)
    },
  )

  test('a line admits two codes, as the schema declares', () => {
    expect(invoice({ items: [{ ...wine, additionalTaxCodes: [25, 27] }] }).items[0].additionalTaxCodes).toEqual([
      25, 27,
    ])
    expectError(() => invoice({ items: [glasses, { ...wine, additionalTaxCodes: [25, 27, 24] }] }), 'INVALID_OPTION', {
      field: 'items[1].additionalTaxCodes',
    })
  })

  test('totals given by hand carry the code of every line, or the document is refused', () => {
    const totals = { netAmount: 62000, vatRate: 19, vatAmount: 11780, totalAmount: 73780 }
    expectError(() => invoice({ items: [wine, glasses], totals }), 'MISSING_FIELD', {
      field: 'totals.withholdings',
      taxCode: 25,
    })
    const withholdings = [{ taxCode: 25, rate: 20.5, amount: 10250 }]
    const given = invoice({ items: [wine, glasses], totals: { ...totals, withholdings, totalAmount: 84030 } })
    expect(given.header.totals.withholdings).toEqual(withholdings)
    // A line at zero adds nothing to its tax, and keeps its code without one.
    const atZero = { name: 'Vino de muestra', amount: 0, additionalTaxCodes: [25] }
    const sample = invoice({
      items: [glasses, atZero],
      totals: { ...totals, netAmount: 12000, vatAmount: 2280, totalAmount: 14280 },
    })
    expect(sample.items[1].additionalTaxCodes).toEqual([25])
  })

  test('additionalTaxes are refused beside totals given by hand, which carry the taxes themselves', () => {
    const totals = { netAmount: 50000, vatRate: 19, vatAmount: 9500, totalAmount: 59500 }
    expectError(
      () => invoice({ items: [glasses], totals, additionalTaxes: [{ taxCode: 25, rate: 20.5 }] }),
      'INVALID_OPTION',
      { field: 'additionalTaxes' },
    )
  })

  test('the totals admit 20 taxes and withholdings, the most the schema declares', () => {
    const withholdings = (count: number) =>
      Array.from({ length: count }, () => ({ taxCode: 25, rate: 20.5, amount: 1 }))
    const totals = (count: number) => ({
      netAmount: 12000,
      vatRate: 19,
      vatAmount: 2280,
      withholdings: withholdings(count),
      // Each tax adds its peso to the total (Formato DTE 2.5, field 124).
      totalAmount: 14280 + count,
    })
    expect(invoice({ items: [glasses], totals: totals(20) }).header.totals.withholdings).toHaveLength(20)
    expectError(() => invoice({ items: [glasses], totals: totals(21) }), 'INVALID_OPTION', {
      field: 'totals.withholdings',
    })
  })
})

describe('the line of a withholding agent', () => {
  const purchase = (items: DocumentInput['items'], type: DocumentInput['type'] = 46) =>
    createDocument({ type, folio: 7, issueDate: '2026-11-15', issuer, receiver, items })

  test('an empty mark writes the indicator alone, between the exemption and the name', () => {
    const doc = purchase([{ name: 'Chatarra', quantity: 2, unitPrice: 1000, withholdingAgent: {} }])
    expect(doc.items[0].withholdingAgent).toEqual({})
    const line = toSiiDocument(doc).Detalle[0]
    expect(line.Retenedor).toEqual({ IndAgente: 'R' })
    expect(Object.keys(line).slice(0, 3)).toEqual(['NroLinDet', 'Retenedor', 'NmbItem'])
    expect(fromSiiDocument(toSiiDocument(doc))).toEqual(doc)
  })

  test('the bases it declares travel with it, zero included, in the order of the schema', () => {
    const withholdingAgent = { finalConsumerPrice: 2500, slaughterBase: 0, marginBase: 150 }
    const doc = purchase(
      [
        { name: 'Flete', unitPrice: 500 },
        { name: 'Carne', unitPrice: 1000, exempt: true, withholdingAgent },
      ],
      33,
    )
    expect(doc.items[1].withholdingAgent).toEqual({ slaughterBase: 0, marginBase: 150, finalConsumerPrice: 2500 })
    const line = toSiiDocument(doc).Detalle[1]
    expect(line.Retenedor).toEqual({ IndAgente: 'R', MntBaseFaena: 0, MntMargComer: 150, PrcConsFinal: 2500 })
    expect(Object.keys(line.Retenedor!)).toEqual(['IndAgente', 'MntBaseFaena', 'MntMargComer', 'PrcConsFinal'])
    expect(Object.keys(line).slice(0, 4)).toEqual(['NroLinDet', 'IndExe', 'Retenedor', 'NmbItem'])
    expect(fromSiiDocument(toSiiDocument(doc))).toEqual(doc)
  })

  test('a line without the mark has no such element', () => {
    const doc = purchase([{ name: 'Chatarra', unitPrice: 1000 }])
    expect(doc.items[0]).not.toHaveProperty('withholdingAgent')
    expect(toSiiDocument(doc).Detalle[0]).not.toHaveProperty('Retenedor')
  })

  test.each([
    ['slaughterBase', -1],
    ['marginBase', 10.5],
    ['finalConsumerPrice', Number.NaN],
  ])('%s is a whole amount from zero up', (field, value) => {
    expectError(
      () => purchase([{ name: 'Carne', unitPrice: 1000, withholdingAgent: { [field]: value } }]),
      'INVALID_AMOUNT',
      { field: `items[0].withholdingAgent.${field}` },
    )
  })
})

describe('the decimals of a line price', () => {
  const priced = (
    unitPriceDecimals: number | undefined,
    price: { unitPrice?: number; amount?: number } = { unitPrice: 1200 },
  ) =>
    createDocument({
      type: 33,
      folio: 7,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Plan anual', quantity: 2, ...price, unitPriceDecimals }],
    })

  test('the price is written with the decimals asked for, and plain without them', () => {
    expect(toSiiDocument(priced(6)).Detalle[0].PrcItem).toBe('1200.000000')
    expect(toSiiDocument(priced(0)).Detalle[0].PrcItem).toBe('1200')
    expect(toSiiDocument(priced(undefined)).Detalle[0].PrcItem).toBe(1200)
    expect(priced(6).items[0]).toMatchObject({ unitPrice: 1200, unitPriceDecimals: 6, amount: 2400 })
  })

  test('a line without a price keeps no decimals, and a text price reads back as a number', () => {
    const bare = priced(6, { amount: 2400 })
    expect(bare.items[0].unitPriceDecimals).toBeUndefined()
    expect(toSiiDocument(bare).Detalle[0].PrcItem).toBeUndefined()
    const sii = toSiiDocument(priced(6))
    expect(fromSiiDocument(sii).items[0].unitPrice).toBe(1200)
    expect(fromSiiDocument(toSiiDocument(bare)).items[0].unitPrice).toBeUndefined()
  })

  test.each([-1, 7, 1.5, Number.NaN])('%p decimals are refused', (decimals) => {
    expectError(() => priced(decimals), 'INVALID_OPTION', { field: 'items[0].unitPriceDecimals' })
  })

  // With fewer decimals than the price has, `PrcItem` would be another price than the one the amount is worked out
  // with: 1.005 with two is 1.00 or 1.01, either of which by 1 000 is not 1 005, and 0.4 with none is zero.
  test.each([
    [1.005, 2],
    [0.4, 0],
    [1000.5, 0],
    [1 / 3, 5],
  ])('a price of %p with %p decimals is refused', (unitPrice, decimals) => {
    expectError(() => priced(decimals, { unitPrice }), 'INVALID_OPTION', { field: 'items[0].unitPriceDecimals' })
  })

  // `toFixed` writes the binary value of a number: 84301134689.0647 with six decimals would be 84301134689.064697.
  test('the price is written over its decimal digits, padded with the zeros asked for', () => {
    expect(toSiiDocument(priced(3, { unitPrice: 1.005 })).Detalle[0].PrcItem).toBe('1.005')
    expect(toSiiDocument(priced(4, { unitPrice: 1.005 })).Detalle[0].PrcItem).toBe('1.0050')
    expect(toSiiDocument(priced(6, { unitPrice: 84301134689.0647 })).Detalle[0].PrcItem).toBe('84301134689.064700')
  })
})

// `DTE_v10.xsd` and `EnvioBOLETA_v11.xsd` give `QtyItem`, `PrcItem`, `QtyRef` and `PrcRef` twelve digits and six
// decimals, and `DescuentoPct`, `RecargoPct`, `TasaComision` and `ValorDR` two decimals. A number with more decimals,
// which plain arithmetic gives (0.1 + 0.2), fails the schema and with it the whole envelope.
describe('the decimals the schema admits', () => {
  const line = (item: DocumentInput['items'][number], extra: Partial<DocumentInput> = {}) =>
    createDocument({ type: 33, folio: 7, issueDate: '2026-11-15', issuer, receiver, items: [item], ...extra })

  test('a quantity and a price are rounded to six decimals, and the amount is worked out from what is written', () => {
    const doc = line({ name: 'Granel', quantity: 1 / 3, unitPrice: 100 / 3 })
    expect(doc.items[0]).toMatchObject({ quantity: 0.333333, unitPrice: 33.333333, amount: 11 })
    expect(toSiiDocument(doc).Detalle[0]).toMatchObject({ QtyItem: 0.333333, PrcItem: 33.333333, MontoItem: 11 })
    expect(line({ name: 'Granel', quantity: 0.1 + 0.2, unitPrice: 1000 }).items[0]).toMatchObject({
      quantity: 0.3,
      amount: 300,
    })
    // 1.0000004 × 3 000 000 is 3 000 001.2, but the quantity is written as 1: the amount is the one of what is
    // written, so the SII, which multiplies `QtyItem` by `PrcItem`, finds the same number.
    expect(line({ name: 'Granel', quantity: 1.0000004, unitPrice: 3_000_000 }).items[0]).toMatchObject({
      quantity: 1,
      amount: 3_000_000,
    })
  })

  test('QtyRef and PrcRef are rounded to six decimals', () => {
    const doc = line({ name: 'Caja', quantity: 1, unitPrice: 1000, referenceQuantity: 2 / 3, referencePrice: 1000 / 7 })
    expect(doc.items[0]).toMatchObject({ referenceQuantity: 0.666667, referencePrice: 142.857143 })
  })

  test('a discount and a surcharge percent are rounded to two decimals, and their amounts follow', () => {
    const discounted = line({ name: 'Lote', quantity: 3, unitPrice: 1_000_000, discountPercent: 100 / 3 })
    expect(discounted.items[0]).toMatchObject({ discountPercent: 33.33, discountAmount: 999_900, amount: 2_000_100 })
    const surcharged = line({ name: 'Lote', quantity: 3, unitPrice: 1_000_000, surchargePercent: 100 / 3 })
    expect(surcharged.items[0]).toMatchObject({ surchargePercent: 33.33, surchargeAmount: 999_900, amount: 3_999_900 })
  })

  test('the value of a global adjustment and the rate of a commission are rounded to two decimals', () => {
    const doc = line(
      { name: 'Lote', quantity: 3, unitPrice: 1_000_000 },
      {
        globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 100 / 3 }],
        commissions: [{ kind: 'commission', description: 'Comisión', rate: 10 / 3, netValue: 1000 }],
      },
    )
    expect(doc.globalAdjustments[0].value).toBe(33.33)
    expect(doc.commissions[0].rate).toBe(3.33)
    // 3 000 000 less 33.33 %.
    expect(doc.header.totals.netAmount).toBe(2_000_100)
  })

  test.each([
    ['quantity', { quantity: 1e12, unitPrice: 1 }],
    ['unitPrice', { quantity: 1, unitPrice: 1e12 }],
    ['referenceQuantity', { quantity: 1, unitPrice: 1, referenceQuantity: 1e12 }],
    ['referencePrice', { quantity: 1, unitPrice: 1, referencePrice: 1e12 }],
    ['discountPercent', { quantity: 1, unitPrice: 1, discountPercent: 1000 }],
    ['surchargePercent', { quantity: 1, unitPrice: 1, surchargePercent: 1000 }],
  ])('a %s with more digits than its type holds is refused', (field, item) => {
    expectError(() => line({ name: 'Lote', ...item }), 'INVALID_AMOUNT', { field: `items[0].${field}` })
  })

  // From 10^21 up a number has no decimal digits to round, and what is not a finite number has none at all: either is
  // refused on its field before it is rounded.
  test.each([1e21, -1e21, Number.POSITIVE_INFINITY, Number.NaN, '5'])('a quantity of %p is refused', (quantity) => {
    expectError(() => line({ name: 'Lote', quantity: quantity as number, unitPrice: 1 }), 'INVALID_AMOUNT', {
      field: 'items[0].quantity',
    })
  })

  test('so is a global adjustment value of 10^21', () => {
    const adjusted = { globalAdjustments: [{ kind: 'discount', valueType: 'amount', value: 1e21 }] } as const
    expectError(() => line({ name: 'Lote', unitPrice: 1 }, adjusted), 'INVALID_AMOUNT', {
      field: 'globalAdjustments[0].value',
    })
  })

  // A discount of 999.99 % leaves the line below zero, which `MontoItem` does not admit: the surcharge, of the same
  // type, takes the largest percentage.
  test('the largest values the schema admits pass', () => {
    const doc = line({ name: 'Lote', quantity: 999_999_999_999.999, unitPrice: 0.000001, surchargePercent: 999.99 })
    expect(doc.items[0]).toMatchObject({ quantity: 999_999_999_999.999, unitPrice: 0.000001, surchargePercent: 999.99 })
  })

  test('a global adjustment value and a commission rate out of range are refused', () => {
    const adjusted = { globalAdjustments: [{ kind: 'discount', valueType: 'amount', value: 1e16 }] } as const
    expectError(() => line({ name: 'Lote', unitPrice: 1 }, adjusted), 'INVALID_AMOUNT', {
      field: 'globalAdjustments[0].value',
    })
    const charged = { commissions: [{ kind: 'commission', description: 'Comisión', rate: 1000, netValue: 1 }] } as const
    expectError(() => line({ name: 'Lote', unitPrice: 1 }, charged), 'INVALID_AMOUNT', {
      field: 'commissions[0].rate',
    })
  })
})

// `DTE_v10.xsd` and `EnvioBOLETA_v11.xsd` admit 20 `DscRcgGlobal` in a document, and their `ValorDR` is a decimal of
// two places from 0.01 up (`Dec16_2Type`, and `Dec1Type` on a receipt): whether it takes off or adds is `TpoMov`'s to
// say, never the sign of the value.
describe('the global discounts and surcharges the schema admits', () => {
  type Adjustments = NonNullable<DocumentInput['globalAdjustments']>
  const adjusted = (globalAdjustments: Adjustments, type: DocumentInput['type'] = 33) =>
    createDocument({
      type,
      folio: 7,
      issueDate: '2026-11-15',
      issuer,
      receiver: type === 39 ? undefined : receiver,
      items: [{ name: 'Lote', unitPrice: 100000 }],
      globalAdjustments,
    })
  const discount = (value: number, valueType: 'amount' | 'percent' = 'amount') =>
    ({ kind: 'discount', valueType, value }) as const

  test.each([-5, -0.5, 0, 0.004])('a value of %p is refused: ValorDR starts at 0.01', (value) => {
    for (const type of [33, 39] as const)
      for (const valueType of ['amount', 'percent'] as const)
        expectError(() => adjusted([discount(1000), discount(value, valueType)], type), 'INVALID_AMOUNT', {
          field: 'globalAdjustments[1].value',
        })
  })

  test('a negative value is no surcharge: the total is never raised by a discount', () => {
    expectError(() => adjusted([discount(-5)]), 'INVALID_AMOUNT', { field: 'globalAdjustments[0].value' })
    expect(adjusted([{ kind: 'surcharge', valueType: 'amount', value: 5 }]).header.totals.netAmount).toBe(100005)
  })

  test('0.01 is written, and so is a value its two decimals bring to it', () => {
    expect(adjusted([discount(0.01, 'percent')]).globalAdjustments[0].value).toBe(0.01)
    expect(adjusted([discount(0.005, 'percent')]).globalAdjustments[0].value).toBe(0.01)
  })

  test('a document carries 20 of them, and a 21st is refused', () => {
    const many = (count: number): Adjustments => Array.from({ length: count }, () => discount(1))
    expect(adjusted(many(20)).globalAdjustments).toHaveLength(20)
    expect(adjusted(many(20), 39).globalAdjustments).toHaveLength(20)
    expectError(() => adjusted(many(21)), 'INVALID_OPTION', { field: 'globalAdjustments' })
    expectError(() => adjusted(many(21), 39), 'INVALID_OPTION', { field: 'globalAdjustments' })
  })
})

// Formato DTE 2.5, fields 30 and 34 of the detail: "Si va el descuento en %, debe ir el monto correspondiente", and the
// same of a surcharge. `DescuentoMonto` and `RecargoMonto` are `MntImpType` in `DTE_v10.xsd`, a positive integer, so a
// percent whose share of the line rounds to no peso has no amount to go with it. The receipts schema takes an amount of
// zero, and a receipt follows the same rule all the same.
describe('a line percent goes with its amount', () => {
  const line = (item: LineItemInput, type: 33 | 34 | 52 = 33) =>
    createDocument({
      type,
      folio: 7,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [item],
      options: saleGuide(type),
    })
  const receipt = (item: LineItemInput, type: 39 | 41 = 39) =>
    createDocument({ type, folio: 1, issueDate: '2026-11-15', issuer, items: [item], pricesIncludeVat: type === 39 })

  test.each<[string, LineItemInput, string]>([
    ['a discount', { name: 'Clip', quantity: 1, unitPrice: 49, discountPercent: 1 }, 'discountPercent'],
    ['a surcharge', { name: 'Clip', quantity: 1, unitPrice: 49, surchargePercent: 1 }, 'surchargePercent'],
    [
      'a discount on a line with an amount and no price',
      { name: 'Ajuste', amount: 100, discountPercent: 5 },
      'discountPercent',
    ],
    [
      'a surcharge on a line priced at zero',
      { name: 'Regalo', quantity: 1, unitPrice: 0, surchargePercent: 10 },
      'surchargePercent',
    ],
  ])('%s in percent whose amount rounds to no peso is refused', (_label, item, field) => {
    // 1 % of 49 is 0.49, which rounds to 0.
    expectError(() => line(item), 'INVALID_AMOUNT', { field: `items[0].${field}` })
  })

  test.each([34, 52] as const)('the same line is refused on a %s', (type) => {
    const item = { name: 'Clip', quantity: 1, unitPrice: 49, discountPercent: 1 }
    expectError(() => line(item, type), 'INVALID_AMOUNT', { field: 'items[0].discountPercent' })
  })

  test.each([39, 41] as const)('and on a receipt (%s)', (type) => {
    const item = { name: 'Clip', quantity: 1, unitPrice: 49, surchargePercent: 1 }
    expectError(() => receipt(item, type), 'INVALID_AMOUNT', { field: 'items[0].surchargePercent' })
  })

  // `PctType` starts at 0.01 in `SiiTypes_v10.xsd`, so `<DescuentoPct>0</DescuentoPct>` fails the schema.
  test.each([33, 34, 52] as const)('a percent of zero is left out of a %s: it is no discount or surcharge', (type) => {
    const doc = line({ name: 'Clip', quantity: 1, unitPrice: 49, discountPercent: 0, surchargePercent: -0 }, type)
    expect(doc.items[0]).not.toHaveProperty('discountPercent')
    expect(doc.items[0]).not.toHaveProperty('surchargePercent')
    expect(doc.items[0].amount).toBe(49)
    expect(toSiiDocument(doc).Detalle[0]).not.toHaveProperty('DescuentoPct')
  })

  test.each([39, 41] as const)('and of a receipt (%s)', (type) => {
    const doc = receipt({ name: 'Clip', quantity: 1, unitPrice: 49, discountPercent: 0 }, type)
    expect(doc.items[0]).not.toHaveProperty('discountPercent')
  })

  test.each<[string, LineItemInput, string]>([
    ['a negative discount', { name: 'Clip', quantity: 1, unitPrice: 1000, discountPercent: -5 }, 'discountPercent'],
    ['a negative surcharge', { name: 'Clip', quantity: 1, unitPrice: 1000, surchargePercent: -5 }, 'surchargePercent'],
    // 0.004 is written to two decimals as 0: a percent asked for with no share of the line.
    [
      'a discount its two decimals bring to zero',
      { name: 'Clip', unitPrice: 1e6, discountPercent: 0.004 },
      'discountPercent',
    ],
    [
      'a negative one they bring to zero',
      { name: 'Clip', unitPrice: 1e6, surchargePercent: -0.004 },
      'surchargePercent',
    ],
  ])('%s is refused', (_label, item, field) => {
    expectError(() => line(item), 'INVALID_AMOUNT', { field: `items[0].${field}` })
  })

  test('a percent whose amount rounds to one peso is written with it', () => {
    // 1 % of 50 is 0.5, which rounds half away from zero to 1.
    const doc = line({ name: 'Clip', quantity: 1, unitPrice: 50, discountPercent: 1, surchargePercent: 1 })
    expect(doc.items[0]).toMatchObject({ discountAmount: 1, surchargeAmount: 1, amount: 50 })
    expect(toSiiDocument(doc).Detalle[0]).toMatchObject({
      DescuentoPct: 1,
      DescuentoMonto: 1,
      RecargoPct: 1,
      RecargoMonto: 1,
    })
  })

  // 9.2 % of 375 is 34.5, which binary floating point works out as 34.49999999999999; 0.145 by 100 is 14.5, which it
  // works out as 14.499999999999998.
  test('a share and a base that are a half in decimal digits round half away from zero', () => {
    const discounted = line({ name: 'Clip', quantity: 1, unitPrice: 375, discountPercent: 9.2 })
    expect(discounted.items[0]).toMatchObject({ discountAmount: 35, amount: 340 })
    expect(toSiiDocument(discounted).Detalle[0]).toMatchObject({ DescuentoMonto: 35, MontoItem: 340 })
    const weighed = line({ name: 'Granel', quantity: 0.145, unitPrice: 100 })
    expect(weighed.items[0].amount).toBe(15)
  })

  // 1.005 is 1.00499999999999989… in binary floating point, 0.015 is 0.01499999999999999… and 1.0000015 is
  // 1.00000149999999…: each is a half past the decimals its schema type holds in decimal digits, and a hair below it
  // in binary. Each is written rounded half away from zero, and the line is worked out with what is written.
  test.each<[string, LineItemInput, Record<string, number>]>([
    [
      'a discount percent',
      { name: 'Clip', unitPrice: 10000, discountPercent: 1.005 },
      { discountPercent: 1.01, discountAmount: 101, amount: 9899 },
    ],
    [
      'a surcharge percent',
      { name: 'Clip', unitPrice: 10000, surchargePercent: 0.015 },
      { surchargePercent: 0.02, surchargeAmount: 2, amount: 10002 },
    ],
    [
      'a quantity',
      { name: 'Granel', quantity: 1.0000015, unitPrice: 1000000 },
      { quantity: 1.000002, amount: 1000002 },
    ],
  ])(
    '%s a half past its decimals is written rounded half away from zero, with its amounts',
    (_label, item, written) => {
      const [first] = line(item).items
      expect(first).toMatchObject(written)
      const computed = calculateLineAmount(item)
      expect([first.discountAmount ?? 0, first.surchargeAmount ?? 0, first.amount]).toEqual([
        computed.discountAmount,
        computed.surchargeAmount,
        computed.amount,
      ])
    },
  )

  test('and so is a percent on a receipt line with a price', () => {
    const doc = receipt({ name: 'Café', quantity: 1, unitPrice: 10000, discountPercent: 1.005 })
    expect(doc.items[0]).toMatchObject({ discountPercent: 1.01, discountAmount: 101, amount: 9899 })
    expect(toSiiDocument(doc).Detalle[0]).toMatchObject({ DescuentoPct: 1.01, DescuentoMonto: 101, MontoItem: 9899 })
  })

  // `EnvioBOLETA_v11.xsd` restricts a receipt's `DescuentoPct` and `RecargoPct` to 100.00 at most, where the
  // `PctType` of `DTE_v10.xsd` goes up to 999.99.
  test.each<[39 | 41, keyof LineItemInput]>([
    [39, 'surchargePercent'],
    [41, 'surchargePercent'],
    [39, 'discountPercent'],
    [41, 'discountPercent'],
  ])('a receipt (%s) refuses a %s above 100', (type, field) => {
    expectError(
      () => receipt({ name: 'Café', quantity: 1, unitPrice: 1500, [field]: 100.01 }, type),
      'INVALID_AMOUNT',
      {
        field: `items[0].${field}`,
      },
    )
  })

  // The cap is on the percent as it is written, with two decimals: 100.004 is written 100, and 100.005, a hair below
  // its half in binary, is written 100.01.
  test('a receipt takes a percent its two decimals write as 100, and refuses one they write above it', () => {
    const doc = receipt({ name: 'Café', quantity: 1, unitPrice: 1500, discountPercent: 100.004 })
    expect(doc.items[0]).toMatchObject({ discountPercent: 100, discountAmount: 1500, amount: 0 })
    expectError(
      () => receipt({ name: 'Café', quantity: 1, unitPrice: 1500, discountPercent: 100.005 }),
      'INVALID_AMOUNT',
      { field: 'items[0].discountPercent' },
    )
  })

  // `PctType` stops at 999.99: 999.995 is below it, and its two decimals write it 1000.
  test('a percent its two decimals write past 999.99 is refused', () => {
    expectError(
      () => line({ name: 'Café', quantity: 1, unitPrice: 1500, surchargePercent: 999.995 }),
      'INVALID_AMOUNT',
      { field: 'items[0].surchargePercent' },
    )
    const doc = line({ name: 'Café', quantity: 1, unitPrice: 1500, surchargePercent: 999.994 })
    expect(doc.items[0]).toMatchObject({ surchargePercent: 999.99 })
  })

  test('a receipt takes a percent of 100, and any other type one above it', () => {
    const doc = receipt({ name: 'Café', quantity: 1, unitPrice: 1500, surchargePercent: 100 })
    expect(doc.items[0]).toMatchObject({ surchargePercent: 100, surchargeAmount: 1500, amount: 3000 })
    const invoice = line({ name: 'Café', quantity: 1, unitPrice: 1500, surchargePercent: 150 })
    expect(invoice.items[0]).toMatchObject({ surchargePercent: 150, surchargeAmount: 2250, amount: 3750 })
  })
})

// Formato DTE 2.5, field 38 of the detail: `MontoItem` is "(Precio Unitario * Cantidad) – Monto Descuento + Monto
// Recargo". It must be zero on a line that is not a sale (`IndExe` 4 or 5) and on a credit note that corrects a text,
// may be zero on a dispatch guide that is not a sale, and may be negative on a settlement invoice.
describe('a given amount on a priced line', () => {
  const line = (item: LineItemInput, type: DocumentInput['type'] = 33, options?: DocumentInput['options']) =>
    createDocument({ type, folio: 7, issueDate: '2026-11-15', issuer, receiver, items: [item], options })

  test.each<[string, LineItemInput, number]>([
    ['a discount', { name: 'Clip', unitPrice: 1000, amount: 100, discountPercent: 10 }, 900],
    ['a surcharge', { name: 'Clip', unitPrice: 1000, amount: 1000, surchargePercent: 10 }, 1100],
    ['a quantity', { name: 'Clip', quantity: 2, unitPrice: 1000, amount: 1500 }, 2000],
    ['a zero next to a percent', { name: 'Clip', unitPrice: 1000, amount: 0, discountPercent: 10 }, 900],
    ['a zero and no percent', { name: 'Clip', unitPrice: 1000, amount: 0 }, 1000],
  ])('that does not add up with %s is refused', (_label, item, expected) => {
    expectError(() => line(item), 'TOTAL_MISMATCH', { field: 'items[0].amount', expected, actual: item.amount })
  })

  test('one that adds up is taken, as if it were not given', () => {
    const item = { name: 'Clip', quantity: 2, unitPrice: 1000, discountPercent: 10 }
    expect(line({ ...item, amount: 1800 }).items).toEqual(line(item).items)
  })

  test('a zero is refused on a guide whose transfer is a sale', () => {
    expectError(
      () => line({ name: 'Pallet', quantity: 3, unitPrice: 1000, amount: 0 }, 52, { transferType: 1 }),
      'TOTAL_MISMATCH',
      {
        field: 'items[0].amount',
        expected: 3000,
        actual: 0,
      },
    )
  })

  test.each([2, 5, 6] as const)('a zero is taken on a guide whose transfer is not a sale (%s)', (transferType) => {
    const guide = line({ name: 'Pallet', quantity: 3, unitPrice: 1000, amount: 0 }, 52, { transferType })
    expect(guide.items[0]).toMatchObject({ quantity: 3, unitPrice: 1000, amount: 0 })
    expect(toSiiDocument(guide).Detalle[0]).toMatchObject({ PrcItem: 1000, MontoItem: 0 })
    expect(line({ name: 'Pallet', quantity: 3, unitPrice: 1000 }, 52, { transferType }).items[0].amount).toBe(3000)
  })

  // A sale for export (9) is no sale here either. It names who issues the guide and prices its line in another
  // currency (Formato DTE 2.5, fields 38 of the header and 23 and 28 of the detail).
  test('a zero is taken on a guide of a sale for export (9)', () => {
    const exportSale = (item: LineItemInput) =>
      createDocument({
        type: 52,
        folio: 7,
        issueDate: '2026-11-15',
        issuer: { ...issuer, exportGuide: { exceptionalTransferCode: 1 } },
        receiver,
        items: [{ ...item, otherCurrency: { unitPrice: 1, currency: 'USD' } }],
        options: { transferType: 9 },
      })
    const guide = exportSale({ name: 'Pallet', quantity: 3, unitPrice: 1000, amount: 0 })
    expect(guide.items[0]).toMatchObject({ quantity: 3, unitPrice: 1000, amount: 0 })
    expect(toSiiDocument(guide).Detalle[0]).toMatchObject({ PrcItem: 1000, MontoItem: 0 })
    expect(exportSale({ name: 'Pallet', quantity: 3, unitPrice: 1000 }).items[0].amount).toBe(3000)
  })

  test('but not next to a percent, whose discount would add up with nothing', () => {
    const item = { name: 'Pallet', quantity: 3, unitPrice: 1000, amount: 0, discountPercent: 10 }
    expectError(() => line(item, 52, { transferType: 5 }), 'TOTAL_MISMATCH', { expected: 2700, actual: 0 })
  })

  test('a line with no price takes its amount as it comes', () => {
    expect(line({ name: 'Glosa', quantity: 2, amount: 1500 }).items[0]).toMatchObject({ quantity: 2, amount: 1500 })
  })

  test('a zero given as -0 is written 0, not -0', () => {
    for (const item of [
      { name: 'Pallet', quantity: 3, unitPrice: 1000, amount: -0 },
      { name: 'Glosa', amount: -0 },
    ]) {
      const guide = line(item, 52, { transferType: 5 })
      expect(guide.items[0].amount).toBe(0)
      expect(toSiiDocument(guide).Detalle[0].MontoItem).toBe(0)
    }
  })

  // 123 456 789 by 123 456 789 is 15 241 578 750 190 521, which has no number of its own: the nearest one ends in 520.
  test('an amount with more digits than a number holds is refused on the line amount', () => {
    expectError(() => line({ name: 'Clip', quantity: 123456789, unitPrice: 123456789 }), 'INVALID_AMOUNT', {
      field: 'items[0].amount',
      value: '15241578750190521',
    })
  })
})

describe('a line that must be zero', () => {
  const sale = { name: 'Bebida', quantity: 1, unitPrice: 990 }
  const issue = (
    type: DocumentInput['type'],
    items: readonly LineItemInput[],
    overrides: Partial<DocumentInput> = {},
  ) => createDocument({ type, folio: 7, issueDate: '2026-11-15', issuer, receiver, items, ...overrides })
  const correction = { documentType: 33, folio: 5, date: '2026-11-01', code: 2 as const, reason: 'Corrige giro' }

  test.each<[string, LineItemInput, DocumentInput['type'], DocumentInput['options']]>([
    [
      'that is not a sale (IndExe 4), on an invoice',
      { name: 'Envase', quantity: 2, unitPrice: 1000, exemptIndicator: 4 },
      33,
      undefined,
    ],
    [
      'that is not a sale, on a guide that is one',
      { name: 'Envase', quantity: 2, unitPrice: 1000, exemptIndicator: 4 },
      52,
      { transferType: 1 },
    ],
    [
      'to take off an earlier guide (IndExe 5)',
      { name: 'Envase', quantity: 2, unitPrice: 1000, exemptIndicator: 5 },
      52,
      { transferType: 5 },
    ],
  ])('a line %s is written at zero, with its price and quantity', (_label, item, type, options) => {
    const written = issue(type, [sale, item], { options })
    expect(written.items[1]).toMatchObject({ quantity: 2, unitPrice: 1000, amount: 0 })
    expect(toSiiDocument(written).Detalle[1]).toMatchObject({ PrcItem: 1000, MontoItem: 0 })
    expect(issue(type, [sale, { ...item, amount: 0 }], { options }).items[1].amount).toBe(0)
    expectError(() => issue(type, [sale, { ...item, amount: 2000 }], { options }), 'TOTAL_MISMATCH', {
      field: 'items[1].amount',
      expected: 0,
      actual: 2000,
    })
  })

  test.each(['discountPercent', 'surchargePercent'] as const)('a %s on such a line is refused', (field) => {
    const item = { name: 'Envase', unitPrice: 1000, exemptIndicator: 4 as const, [field]: 10 }
    expectError(() => issue(33, [sale, item]), 'INVALID_AMOUNT', { field: `items[1].${field}` })
  })

  test('every line of a credit note that corrects a text is zero, and so is its total', () => {
    const note = issue(61, [{ name: 'Clip', quantity: 2, unitPrice: 1000 }, { name: 'Glosa' }], {
      references: [correction],
    })
    expect(note.items.map((item) => [item.unitPrice, item.amount])).toEqual([
      [1000, 0],
      [undefined, 0],
    ])
    expect(note.header.totals.totalAmount).toBe(0)
    expectError(() => issue(61, [{ name: 'Glosa', amount: 500 }], { references: [correction] }), 'TOTAL_MISMATCH', {
      field: 'items[0].amount',
      expected: 0,
      actual: 500,
    })
  })

  test.each<[string, Partial<DocumentInput>]>([
    ['globalAdjustments[0]', { globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 10 }] }],
    ['commissions[0]', { commissions: [{ kind: 'commission', description: 'Comisión', netValue: 100 }] }],
  ])('a credit note that corrects a text refuses %s: it has nothing to apply it to', (field, extra) => {
    const lines = [{ name: 'Clip', quantity: 2, unitPrice: 1000 }]
    expectError(() => issue(61, lines, { references: [correction], ...extra }), 'INVALID_OPTION', { field })
    const empty = { globalAdjustments: [], commissions: [] }
    expect(issue(61, lines, { references: [correction], ...empty }).header.totals.totalAmount).toBe(0)
  })

  test.each<[string, DocumentInput['type'], 1 | 2 | 3]>([
    ['a credit note that corrects amounts', 61, 3],
    ['a debit note that corrects a text', 56, 2],
  ])('%s keeps the amounts of its lines', (_label, type, code) => {
    const note = issue(type, [{ name: 'Clip', quantity: 2, unitPrice: 1000 }], {
      references: [{ ...correction, code }],
    })
    expect(note.items[0].amount).toBe(2000)
  })
})

// Formato DTE 2.5, field 22 of the detail: "Para documentos de traslados que no importen venta podrá omitirse el valor
// unitario". `PrcItem` is a `Dec12_6Type` in `SiiTypes_v10.xsd`, and a `Dec5Type` with the same limits in
// `EnvioBOLETA_v11.xsd`: both start at 0.000001.
describe('the unit price of a line', () => {
  const sale = { name: 'Bebida', quantity: 1, unitPrice: 990 }
  const issue = (items: readonly LineItemInput[], type: DocumentInput['type'] = 33) =>
    createDocument({ type, folio: 7, issueDate: '2026-11-15', issuer, receiver, items, options: saleGuide(type) })

  test('a price of zero is no price: the line is written without one, with the amount it brings', () => {
    const written = issue([sale, { name: 'Regalo', quantity: 2, unitPrice: 0, unitPriceDecimals: 2 }])
    expect(written.items[1]).toEqual({ lineNumber: 2, name: 'Regalo', quantity: 2, amount: 0 })
    expect(toSiiDocument(written).Detalle[1]).not.toHaveProperty('PrcItem')
    expect(issue([{ name: 'Ajuste', unitPrice: 0, amount: 500 }]).items[0]).toMatchObject({ amount: 500 })
    expect(issue([{ name: 'Ajuste', unitPrice: -0, amount: 500 }]).items[0]).not.toHaveProperty('unitPrice')
  })

  test('so a line with a price of zero and no quantity is written with none, except on a guide', () => {
    expect(issue([sale, { name: 'Regalo', unitPrice: 0 }]).items[1]).not.toHaveProperty('quantity')
    expect(issue([{ name: 'Regalo', unitPrice: 0 }], 52).items[0]).toMatchObject({ quantity: 1, amount: 0 })
  })

  test.each([-1, -0.5, 0.0000004, -0.0000004])('a price of %p is refused', (unitPrice) => {
    expectError(() => issue([{ name: 'Clip', quantity: 1, unitPrice }]), 'INVALID_AMOUNT', {
      field: 'items[0].unitPrice',
    })
  })

  test('a settlement invoice (43) writes a negative line as an amount, not a price', () => {
    const settle = (item: LineItemInput) =>
      createDocument({
        type: 43,
        folio: 1,
        issueDate: '2026-11-15',
        issuer,
        receiver,
        items: [{ name: 'Venta liquidada', unitPrice: 10000, settledDocumentType: '33' }, item],
        commissions: [{ kind: 'commission', description: 'Comisión', netValue: 1000 }],
      })
    expect(
      settle({ name: 'Ajuste', amount: -300, exemptIndicator: 2, settledDocumentType: '33' }).items[1].amount,
    ).toBe(-300)
    expectError(
      () => settle({ name: 'Ajuste', quantity: 1, unitPrice: -300, exemptIndicator: 2, settledDocumentType: '33' }),
      'INVALID_AMOUNT',
      { field: 'items[1].unitPrice' },
    )
  })
})

// `QtyItem`, `QtyRef` and `PrcRef` are each a `Dec12_6Type` in `SiiTypes_v10.xsd`, and a receipt's `QtyItem` a
// `Dec5Type` of `EnvioBOLETA_v11.xsd` with the same limits: both start at 0.000001.
describe('the quantity of a line', () => {
  const issue = (type: DocumentInput['type'], item: LineItemInput, overrides: Partial<DocumentInput> = {}) =>
    createDocument({ type, folio: 7, issueDate: '2026-11-15', issuer, receiver, items: [item], ...overrides })
  const correction = { documentType: 33, folio: 5, date: '2026-11-01', code: 2 as const }

  test.each([0, -0, -1, 0.0000004, -0.0000004])('a quantity of %p is refused', (quantity) => {
    expectError(() => issue(33, { name: 'Clip', quantity, unitPrice: 1000 }), 'INVALID_AMOUNT', {
      field: 'items[0].quantity',
    })
  })

  test.each<[string, DocumentInput['type'], LineItemInput, Partial<DocumentInput>]>([
    ['a line that is not a sale', 33, { name: 'Envase', quantity: -1, unitPrice: 1000, exemptIndicator: 4 }, {}],
    [
      'a credit note that corrects a text',
      61,
      { name: 'Clip', quantity: -1, unitPrice: 1000 },
      {
        references: [correction],
      },
    ],
    ['a line without a price', 33, { name: 'Glosa', quantity: 0, amount: 500 }, {}],
    [
      'a guide that is not a sale',
      52,
      { name: 'Pallet', quantity: 0, unitPrice: 1000, amount: 0 },
      {
        options: { transferType: 5 },
      },
    ],
    [
      'a priced line of a settlement invoice',
      43,
      { name: 'Venta', quantity: -1, unitPrice: 300, settledDocumentType: '33' },
      {},
    ],
    [
      'a line of a settlement invoice with no price',
      43,
      { name: 'Ajuste', quantity: -1, amount: -300, settledDocumentType: '33' },
      {},
    ],
    ['a receipt', 39, { name: 'Pan', quantity: 0, unitPrice: 1000 }, { receiver: undefined }],
  ])('so is one on %s', (_label, type, item, overrides) => {
    expectError(() => issue(type, item, overrides), 'INVALID_AMOUNT', { field: 'items[0].quantity' })
  })

  test.each(['referenceQuantity', 'referencePrice'] as const)('a %s at or below zero is refused', (field) => {
    for (const value of [0, -1, 0.0000004])
      expectError(() => issue(33, { name: 'Caja', quantity: 1, unitPrice: 1000, [field]: value }), 'INVALID_AMOUNT', {
        field: `items[0].${field}`,
      })
  })
})

// The `CodRef` row of Formato DTE 2.5: a credit note that cancels the document it references or corrects a text of
// it, and a debit note that cancels a credit note, "DEBEN TENER UN ÚNICO DOCUMENTO DE REFERENCIA".
describe('a note that cancels a document or corrects a text', () => {
  const note = (type: DocumentInput['type'], references: DocumentInput['references']) =>
    createDocument({
      type,
      folio: 7,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Clip', quantity: 1, unitPrice: 1000 }],
      references,
    })
  const reference = (code: 1 | 2 | 3 | undefined, folio: number, documentType = 33) =>
    code === undefined ? { documentType, folio, date: '2026-11-01' } : { documentType, folio, date: '2026-11-01', code }

  test.each<[string, DocumentInput['type'], (1 | 2 | 3 | undefined)[], string]>([
    ['a credit note that corrects a text, after another', 61, [3, 2], 'references[0]'],
    ['a credit note that corrects a text, before another', 61, [2, 3], 'references[1]'],
    ['a credit note that cancels, next to one with no code', 61, [1, undefined], 'references[1]'],
    ['a credit note that cancels two documents', 61, [1, 1], 'references[1]'],
    ['a debit note that cancels a credit note', 56, [1, 3], 'references[1]'],
  ])('%s is refused on the other reference', (_label, type, codes, field) => {
    const references = codes.map((code, index) => reference(code, 8 + index, type === 56 ? 61 : 33))
    expectError(() => note(type, references), 'INVALID_OPTION', { field })
  })

  test('the reference of a certification set is not a document, and other notes keep every reference', () => {
    const set = { documentType: 'SET' as const, folio: 1, date: '2026-11-15', reason: 'CASO 1' }
    expect(note(61, [set, reference(2, 8)]).items[0].amount).toBe(0)
    expect(note(61, [set, reference(1, 8)]).references).toHaveLength(2)
    expect(note(56, [reference(2, 8), reference(3, 9)]).references).toHaveLength(2)
    expect(note(61, [reference(3, 8), reference(3, 9)]).references).toHaveLength(2)
    expect(note(33, [reference(1, 8), reference(1, 9)]).references).toHaveLength(2)
  })

  test('a SET reference with code 2 makes no note one that corrects a text: its lines keep their amounts', () => {
    const set = { documentType: 'SET' as const, folio: 1, date: '2026-11-15', code: 2 as const, reason: 'CASO 1' }
    const written = note(61, [set, reference(3, 8)])
    expect(written.items[0].amount).toBe(1000)
    expect(written.header.totals.totalAmount).toBe(1190)
  })
})

// Formato DTE 2.5, "OBLIGATORIEDAD DE LA ZONA SEGÚN TIPO DE DOCUMENTO" (page 10): the zone "Información Referencia" is
// code 1, "Dato obligatorio. El dato debe estar en el documento siempre", on a credit note and on a debit note, and
// code 2 on every other type. The schema leaves `Referencia` optional, since one `Documento` serves every type.
describe('a note names the document it changes', () => {
  const note = (type: DocumentInput['type'], references?: DocumentInput['references']) =>
    createDocument({
      type,
      folio: 7,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Clip', quantity: 1, unitPrice: 1000 }],
      options: saleGuide(type),
      references,
    })
  const set = { documentType: 'SET' as const, folio: 1, date: '2026-11-15', reason: 'CASO 1' }

  test.each<DocumentInput['type']>([61, 56])('a %p with no reference is refused', (type) => {
    expectError(() => note(type), 'MISSING_FIELD', { field: 'references' })
    expectError(() => note(type, []), 'MISSING_FIELD', { field: 'references' })
  })

  test('the reference of a certification set names no document, so a note with it alone is refused', () => {
    expectError(() => note(61, [set]), 'MISSING_FIELD', { field: 'references' })
    expect(note(61, [set, { documentType: 33, folio: 8, date: '2026-11-01', code: 3 }]).references).toHaveLength(2)
  })

  test.each<DocumentInput['type']>([33, 34, 46, 52])('a %p needs no reference', (type) => {
    expect(note(type).references).toEqual([])
  })
})

// `CdgSIISucur` is a positive integer of at most nine digits in `DTE_v10.xsd` and `EnvioBOLETA_v11.xsd`.
describe("the issuer's SII branch code", () => {
  const branch = (siiBranchCode: number, type: DocumentInput['type'] = 33) =>
    createDocument({ type, folio: 7, issuer: { ...issuer, siiBranchCode }, receiver, items })

  test.each([0, 1.5, -3, 1_000_000_000, Number.NaN])('%p is refused', (code) => {
    expectError(() => branch(code), 'INVALID_OPTION', { field: 'issuer.siiBranchCode' })
    expectError(() => branch(code, 39), 'INVALID_OPTION', { field: 'issuer.siiBranchCode' })
  })

  test('1 and 999 999 999 are the bounds the schema admits', () => {
    expect(branch(1).header.issuer.siiBranchCode).toBe(1)
    expect(branch(999_999_999).header.issuer.siiBranchCode).toBe(999_999_999)
  })
})

describe('the quantity of a priced line', () => {
  const line = (item: DocumentInput['items'][number], type: DocumentInput['type'] = 33) =>
    createDocument({
      type,
      folio: 7,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [item],
      options: saleGuide(type),
      references: changedDocument(type),
    })

  test('a line with a price and no quantity is written with the quantity it is computed with, 1', () => {
    const doc = line({ name: 'Plan anual', unitPrice: 100000 })
    expect(doc.items[0]).toMatchObject({ quantity: 1, unitPrice: 100000, amount: 100000 })
    expect(toSiiDocument(doc).Detalle[0]).toMatchObject({ QtyItem: 1, PrcItem: 100000, MontoItem: 100000 })
    expect(toSiiDocument(line({ name: 'Flete', unitPrice: 5000 }, 52)).Detalle[0].QtyItem).toBe(1)
    expect(toSiiDocument(line({ name: 'Pan', unitPrice: 1190 }, 39)).Detalle[0].QtyItem).toBe(1)
  })

  // Formato DTE 2.5, field 15: `QtyItem` is required on a dispatch guide, priced or not.
  test('a line of a dispatch guide with no quantity is written with 1, even without a price', () => {
    const guide = line({ name: 'Pallet', amount: 0 }, 52)
    expect(guide.items[0]).toMatchObject({ quantity: 1, amount: 0 })
    expect(toSiiDocument(guide).Detalle[0].QtyItem).toBe(1)
    expect(line({ name: 'Pallet', quantity: 3, amount: 0 }, 52).items[0].quantity).toBe(3)
  })

  test('a line without a price gets no quantity of its own', () => {
    expect(line({ name: 'Glosa', amount: 500 }).items[0].quantity).toBeUndefined()
    // A line of nothing on an invoice leaves it without VAT, so these are credit notes.
    expect(line({ name: 'Glosa' }, 61).items[0].quantity).toBeUndefined()
    expect(line({ name: 'Pallet', quantity: 2, amount: 0 }, 61).items[0].quantity).toBe(2)
  })
})

// Formato DTE 2.5, section F and fields 121 to 124. `DTE_v10.xsd` asks every commission line for `ValComNeto` and
// `ValComExe`, and admits 20 of them.
describe('commissions and other charges', () => {
  const settle = (overrides: Partial<DocumentInput> = {}) =>
    createDocument({
      type: 43,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Venta liquidada', unitPrice: 10000, settledDocumentType: '33' }],
      commissions: [{ kind: 'commission', description: 'Comisión 10%', rate: 10, netValue: 1000 }],
      ...overrides,
    })
  const charge = { kind: 'otherCharge', description: 'Flete' } as const

  // `TasaComision` is a `PctType` of `SiiTypes_v10.xsd`, which starts at 0.01, as a line percent is.
  test('a commission rate of zero is left out, and one below zero or that its two decimals bring to zero is refused', () => {
    const charged = (rate: number) =>
      settle({ commissions: [{ kind: 'commission', description: 'Comisión', rate, netValue: 1000 }] })
    expect(charged(0).commissions[0]).not.toHaveProperty('rate')
    expect(charged(0.005).commissions[0].rate).toBe(0.01)
    expect(charged(999.99).commissions[0].rate).toBe(999.99)
    for (const rate of [-5, -0.004, 0.004])
      expectError(() => charged(rate), 'INVALID_AMOUNT', { field: 'commissions[0].rate' })
  })

  // Formato DTE 2.5, fields 113 and 114: the VAT may be split in own and third-party, each within the VAT.
  describe('the VAT split in own and third-party (`splitVat`)', () => {
    test("the VAT of the commissions is the own VAT and the rest is the third parties'", () => {
      const doc = settle({ splitVat: true })
      expect(doc.header.totals).toEqual({
        netAmount: 10000,
        vatRate: 19,
        vatAmount: 1900,
        ownVatAmount: 190,
        thirdPartyVatAmount: 1710,
        commissions: { netValue: 1000, vatValue: 190 },
        totalAmount: 10710,
      })
      expect(toSiiDocument(doc).Encabezado.Totales).toMatchObject({ IVA: 1900, IVAProp: 190, IVATerc: 1710 })
      // Left out, the totals are as they were.
      expect(settle().header.totals.ownVatAmount).toBeUndefined()
      expect(settle({ splitVat: false }).header.totals.thirdPartyVatAmount).toBeUndefined()
    })

    test("without commissions the whole VAT is the third parties', and commissions with the whole VAT leave them none", () => {
      expect(settle({ splitVat: true, commissions: [] }).header.totals).toMatchObject({
        vatAmount: 1900,
        ownVatAmount: 0,
        thirdPartyVatAmount: 1900,
      })
      const whole = settle({
        splitVat: true,
        commissions: [{ kind: 'commission', description: 'Todo', netValue: 10000 }],
      })
      expect(whole.header.totals).toMatchObject({ vatAmount: 1900, ownVatAmount: 1900, thirdPartyVatAmount: 0 })
    })

    test('a document without VAT, or whose commissions carry a VAT below zero or above the VAT, has no split', () => {
      const exempt = settle({
        splitVat: true,
        items: [{ name: 'Venta exenta', unitPrice: 10000, settledDocumentType: '34', exemptIndicator: 1 }],
      })
      expect(exempt.header.totals.vatAmount).toBeUndefined()
      expect(exempt.header.totals.ownVatAmount).toBeUndefined()
      const negative = settle({
        splitVat: true,
        commissions: [{ kind: 'commission', description: 'Rebaja', netValue: -1000 }],
      })
      expect(negative.header.totals.commissions).toEqual({ netValue: -1000, vatValue: -190 })
      expect(negative.header.totals.ownVatAmount).toBeUndefined()
      expect(negative.header.totals.thirdPartyVatAmount).toBeUndefined()
      const over = settle({
        splitVat: true,
        commissions: [{ kind: 'commission', description: 'Mayor', netValue: 10010 }],
      })
      expect(over.header.totals.commissions?.vatValue).toBe(1902)
      expect(over.header.totals.ownVatAmount).toBeUndefined()
    })

    test('it is refused on any other type and with explicit totals', () => {
      expectError(
        () =>
          createDocument({
            type: 33,
            folio: 1,
            issuer,
            receiver,
            items: [{ name: 'X', unitPrice: 1000 }],
            splitVat: true,
          }),
        'INVALID_OPTION',
        { field: 'splitVat' },
      )
      expectError(
        () =>
          settle({ splitVat: true, totals: { netAmount: 10000, vatRate: 19, vatAmount: 1900, totalAmount: 11900 } }),
        'INVALID_OPTION',
        {
          field: 'splitVat',
        },
      )
      // False is none, wherever it is given.
      expect(() =>
        createDocument({
          type: 33,
          folio: 1,
          issuer,
          receiver,
          items: [{ name: 'X', unitPrice: 1000 }],
          splitVat: false,
        }),
      ).not.toThrow()
    })
  })

  test('the totals carry the sums of the lines and take them off the total', () => {
    const doc = settle()
    expect(doc.commissions).toEqual([
      {
        lineNumber: 1,
        kind: 'commission',
        description: 'Comisión 10%',
        rate: 10,
        netValue: 1000,
        exemptValue: 0,
        vatValue: 190,
      },
    ])
    expect(doc.header.totals).toEqual({
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      commissions: { netValue: 1000, vatValue: 190 },
      totalAmount: 10710,
    })
    const sii = toSiiDocument(doc)
    expect(sii.Encabezado.Totales).toEqual({
      MntNeto: 10000,
      TasaIVA: 19,
      IVA: 1900,
      Comisiones: { ValComNeto: 1000, ValComIVA: 190 },
      MntTotal: 10710,
    })
    expect(sii.Comisiones).toEqual([
      {
        NroLinCom: 1,
        TipoMovim: 'C',
        Glosa: 'Comisión 10%',
        TasaComision: 10,
        ValComNeto: 1000,
        ValComExe: 0,
        ValComIVA: 190,
      },
    ])
  })

  test('a line gets the value it lacks as zero, and no VAT when its net by the rate rounds to none', () => {
    const doc = settle({
      commissions: [
        { ...charge, exemptValue: 500 },
        { ...charge, netValue: 2 },
      ],
    })
    expect(doc.commissions).toEqual([
      { lineNumber: 1, ...charge, netValue: 0, exemptValue: 500 },
      { lineNumber: 2, ...charge, netValue: 2, exemptValue: 0 },
    ])
    expect(doc.header.totals).toMatchObject({ commissions: { netValue: 2, exemptValue: 500 }, totalAmount: 11398 })
  })

  test("a line's own VAT value is kept, zero included, and is what the summary adds up", () => {
    const none = settle({ commissions: [{ ...charge, netValue: 1000, vatValue: 0 }] })
    expect(none.commissions[0]).toMatchObject({ netValue: 1000, exemptValue: 0, vatValue: 0 })
    expect(none.header.totals).toMatchObject({ commissions: { netValue: 1000 }, totalAmount: 10900 })
    const own = settle({ commissions: [{ ...charge, netValue: 1000, vatValue: 200 }] })
    expect(own.header.totals).toMatchObject({ commissions: { netValue: 1000, vatValue: 200 }, totalAmount: 10700 })
  })

  test('the VAT of the summary is worked out once, over the total net value, and each line keeps its own', () => {
    const each = { ...charge, netValue: 1003 }
    const doc = settle({ commissions: [each, each, each] })
    expect(doc.commissions.map(({ vatValue }) => vatValue)).toEqual([191, 191, 191])
    expect(doc.header.totals).toMatchObject({ commissions: { netValue: 3009, vatValue: 572 } })
    // A line that states its VAT makes the summary the sum of the lines.
    const stated = settle({ commissions: [{ ...each, vatValue: 191 }, each, each] })
    expect(stated.header.totals).toMatchObject({ commissions: { netValue: 3009, vatValue: 573 } })
  })

  test('the total of a settlement invoice may be zero or negative', () => {
    const items = [{ name: 'Venta liquidada', unitPrice: 1000, settledDocumentType: '33' }]
    expect(settle({ items, commissions: [{ ...charge, netValue: 1000 }] }).header.totals.totalAmount).toBe(0)
    expect(settle({ items, commissions: [{ ...charge, netValue: 2000 }] }).header.totals.totalAmount).toBe(-1190)
  })

  test('a negative line and a negative charge keep their sign', () => {
    const doc = settle({
      items: [{ name: 'Nota de crédito liquidada', amount: -1000, settledDocumentType: '61' }],
      commissions: [{ kind: 'commission', description: 'Reverso', netValue: -100 }],
    })
    expect(doc.commissions[0]).toMatchObject({ netValue: -100, exemptValue: 0, vatValue: -19 })
    expect(doc.header.totals).toEqual({
      netAmount: -1000,
      vatRate: 19,
      vatAmount: -190,
      commissions: { netValue: -100, vatValue: -19 },
      totalAmount: -1071,
    })
  })

  test('totals given by the caller still rule, with the own and third-party VAT they carry', () => {
    const totals = {
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      ownVatAmount: 190,
      thirdPartyVatAmount: 1710,
      commissions: { netValue: 1000, exemptValue: 0, vatValue: 189 },
      totalAmount: 10711,
    }
    const doc = settle({ totals })
    expect(doc.header.totals).toBe(totals)
    expect(toSiiDocument(doc).Encabezado.Totales).toEqual({
      MntNeto: 10000,
      TasaIVA: 19,
      IVA: 1900,
      IVAProp: 190,
      IVATerc: 1710,
      Comisiones: { ValComNeto: 1000, ValComExe: 0, ValComIVA: 189 },
      MntTotal: 10711,
    })
  })

  test('a purchase invoice takes its commission off the total too', () => {
    const doc = createDocument({
      type: 46,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Chatarra', unitPrice: 1000 }],
      commissions: [{ kind: 'commission', description: 'Comisión', netValue: 100 }],
    })
    expect(doc.header.totals).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      withholdings: [{ taxCode: 15, rate: 19, amount: 190 }],
      commissions: { netValue: 100, vatValue: 19 },
      totalAmount: 881,
    })
  })

  test('a line with neither a net nor an exempt value is refused', () => {
    expectError(() => settle({ commissions: [{ ...charge, rate: 10 }] }), 'MISSING_FIELD', {
      field: 'commissions[0].netValue',
    })
    expectError(
      () =>
        settle({
          commissions: [
            { ...charge, netValue: 1 },
            { ...charge, vatValue: 19 },
          ],
        }),
      'MISSING_FIELD',
      {
        field: 'commissions[1].netValue',
      },
    )
  })

  test.each(['netValue', 'exemptValue', 'vatValue'] as const)(
    'a %s that is not a finite number is refused',
    (field) => {
      for (const value of [Number.NaN, Number.POSITIVE_INFINITY, '100' as unknown as number])
        expectError(() => settle({ commissions: [{ ...charge, netValue: 1, [field]: value }] }), 'INVALID_AMOUNT', {
          field: `commissions[0].${field}`,
        })
    },
  )

  describe('the VAT not withheld (IVANoRet)', () => {
    // Formato DTE 2.5, field 118: the VAT less the VAT withheld by product, on a purchase invoice that withholds part
    // of the VAT and on the notes that reference one.
    const partial = (vatNotWithheld: number | undefined) => ({
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      withholdings: [{ taxCode: 34, rate: 4, amount: 400 }],
      vatNotWithheld,
      totalAmount: 11500,
    })
    const purchase = (type: 33 | 46 | 56 | 61, vatNotWithheld: number | undefined) =>
      createDocument({
        type,
        folio: 1,
        issueDate: '2026-11-15',
        issuer,
        receiver,
        items: [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }],
        references: type === 46 || type === 33 ? [] : [{ documentType: 46, folio: 7, date: '2026-11-01', code: 3 }],
        totals: partial(vatNotWithheld),
      })

    test.each([46, 56, 61] as const)('a %p carries it, written after the withholdings', (type) => {
      const doc = purchase(type, 1500)
      expect(doc.header.totals.vatNotWithheld).toBe(1500)
      expect(buildDocumentXml(doc)).toContain('</ImptoReten><IVANoRet>1500</IVANoRet><MntTotal>11500</MntTotal>')
      expect(fromSiiDocument(toSiiDocument(doc)).header.totals).toEqual(doc.header.totals)
    })

    test.each([46, 56, 61] as const)(
      'a %p whose totals are worked out carries it, written after the withholdings',
      (type) => {
        const doc = createDocument({
          type,
          folio: 1,
          issueDate: '2026-11-15',
          issuer,
          receiver,
          items: [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }],
          references: type === 46 ? [] : [{ documentType: 46, folio: 7, date: '2026-11-01', code: 3 }],
          withholdVat: false,
        })
        expect(doc.header.totals).toEqual(partial(1500))
        expect(doc.warnings).toBeUndefined()
        expect(buildDocumentXml(doc)).toContain(
          '<TasaImp>4</TasaImp><MontoImp>400</MontoImp></ImptoReten><IVANoRet>1500</IVANoRet><MntTotal>11500</MntTotal>',
        )
        expect(fromSiiDocument(toSiiDocument(doc)).header.totals).toEqual(doc.header.totals)
      },
    )

    // Field 118 gives it to notes "que referencian facturas de compra"; a note is taken by its type, as the totals
    // given by hand on it are, and what it references is not looked at.
    test('a note that references a document of another type works it out all the same', () => {
      const doc = createDocument({
        type: 61,
        folio: 1,
        issueDate: '2026-11-15',
        issuer,
        receiver,
        items: [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }],
        references: [{ documentType: 33, folio: 7, date: '2026-11-01', code: 3 }],
      })
      expect(doc.header.totals).toEqual(partial(1500))
    })

    // Field 137, `IVANoRetOtrMnda`, is of `OtraMoneda`. The format leaves it optional on a 46, 56 and 61 (page 35) and the
    // schema takes `OtraMoneda` under `Documento`; the library writes `OtraMoneda` on an export document alone, which
    // takes no code, and takes an exchange rate on no other type.
    test('the library writes no VAT not withheld in another currency: no type takes both a code and an exchange rate', () => {
      const lines = [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }]
      expectError(
        () => createDocument({ type: 46, folio: 1, issuer, receiver, items: lines, exchangeRate: 950 }),
        'INVALID_OPTION',
        { field: 'exchangeRate' },
      )
      expectError(
        () =>
          createDocument({
            type: 110,
            folio: 1,
            issuer,
            receiver: { ...receiver, rut: FOREIGN_RECEIVER_RUT, city: 'Lima' },
            currency: 'DOLAR USA',
            exchangeRate: 950,
            items: [{ ...lines[0], unit: 'KN' }],
            transport: {
              customs: {
                saleModality: 1,
                saleClause: 2,
                saleClauseTotal: 10000,
                transportRoute: 1,
                receiverCountry: 225,
              },
            },
          }),
        'INVALID_OPTION',
        { field: 'items[0].additionalTaxCodes' },
      )
    })

    test('a zero is none, on any type: the format does not register it', () => {
      expect(buildDocumentXml(purchase(46, 0))).not.toContain('IVANoRet')
      expect(buildDocumentXml(purchase(33, 0))).not.toContain('IVANoRet')
      expect(buildDocumentXml(purchase(46, undefined))).not.toContain('IVANoRet')
    })

    test('any other type has no element for it', () => {
      expectError(() => purchase(33, 1500), 'INVALID_OPTION', { field: 'totals.vatNotWithheld' })
    })

    test.each([1500.5, -1, Number.NaN])('%p is not a whole number above zero', (amount) => {
      expectError(() => purchase(46, amount), 'INVALID_AMOUNT', { field: 'totals.vatNotWithheld' })
    })

    // `MntImpType` holds 18 digits, as the other amounts of the totals do.
    test.each([46, 56, 61] as const)('a %i holds it to 18 digits', (type) => {
      // The largest number below 10^18.
      expect(buildDocumentXml(purchase(type, 999999999999999872))).toContain('<IVANoRet>999999999999999900</IVANoRet>')
      for (const amount of [1e18, 1e20, 1e21, 1e300])
        expectError(() => purchase(type, amount), 'INVALID_AMOUNT', { field: 'totals.vatNotWithheld' })
    })

    test('one of more digits is refused where a decimal one is, before the lines and the total are looked at', () => {
      const wrong = (vatNotWithheld: number, totalAmount: number, unitPrice: number) => () =>
        createDocument({
          type: 46,
          folio: 1,
          issuer,
          receiver,
          items: [{ name: 'Trigo', quantity: 10, unitPrice }],
          totals: { ...partial(vatNotWithheld), totalAmount },
        })
      expectError(wrong(1500, 1, 1000), 'TOTAL_MISMATCH', {
        field: 'totals.totalAmount',
        expected: 11500,
        actual: 1,
      })
      for (const amount of [1500.5, 1e18]) {
        expectError(wrong(amount, 1, 1000), 'INVALID_AMOUNT', { field: 'totals.vatNotWithheld' })
        expectError(wrong(amount, 11500, -1), 'INVALID_AMOUNT', { field: 'totals.vatNotWithheld' })
      }
    })
  })

  test('a document admits 30 payment installments, the most the format gives it', () => {
    const payments = (count: number) => Array.from({ length: count }, () => ({ date: '2026-12-01', amount: 1000 }))
    const invoice = (count: number) =>
      createDocument({
        type: 33,
        folio: 1,
        issueDate: '2026-11-15',
        issuer,
        receiver,
        items: [{ name: 'Servicio', unitPrice: 1000 }],
        options: { payments: payments(count) },
      })
    expect(invoice(30).header.options.payments).toHaveLength(30)
    expectError(() => invoice(31), 'INVALID_OPTION', { field: 'options.payments' })
  })

  test('the schema admits 20 lines, on any type', () => {
    const lines = (count: number) => Array.from({ length: count }, () => ({ ...charge, netValue: 10 }))
    expect(settle({ commissions: lines(20) }).commissions).toHaveLength(20)
    expectError(() => settle({ commissions: lines(21) }), 'INVALID_OPTION', { field: 'commissions' })
    expectError(
      () =>
        createDocument({
          type: 46,
          folio: 1,
          issuer,
          receiver,
          items: [{ name: 'Chatarra', unitPrice: 1000 }],
          commissions: lines(21),
        }),
      'INVALID_OPTION',
      { field: 'commissions' },
    )
  })
})

// `DTE_v10.xsd` gives a settlement invoice a root of its own, `Liquidacion`, which declares less than `Documento`
// does: no transport, no global or line discounts and surcharges, no `MontoNF`, no `RUTOtr`, and five fields fewer in
// `IdDoc`. It asks the receiver for `GiroRecep` and admits 60 lines. `TpoDocLiq` exists only on its lines.
describe('what the schema admits on a settlement invoice (43)', () => {
  const line = { name: 'Venta liquidada', unitPrice: 10000, settledDocumentType: '33' }
  const settle = (overrides: Partial<DocumentInput> = {}) =>
    createDocument({
      type: 43,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [line],
      commissions: [{ kind: 'commission', description: 'Comisión', netValue: 1000 }],
      ...overrides,
    })

  test('a quantity a half past its six decimals is written rounded half away from zero, with its amount', () => {
    const items = [{ ...line, quantity: 1.0000015, unitPrice: 1000000 }]
    expect(settle({ items }).items[0]).toMatchObject({ quantity: 1.000002, amount: 1000002 })
  })

  test('the receiver needs a business activity', () => {
    expectError(() => settle({ receiver: { ...receiver, businessActivity: undefined } }), 'MISSING_FIELD', {
      field: 'receiver.businessActivity',
    })
    expectError(() => settle({ receiver: { ...receiver, businessActivity: ' ' } }), 'MISSING_FIELD', {
      field: 'receiver.businessActivity',
    })
  })

  test.each<[string, Partial<DocumentInput>]>([
    ['globalAdjustments', { globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 5 }] }],
    ['transport', { transport: { licensePlate: 'ABCD12' } }],
    ['transport', { transport: {} }],
    ['items[0].discountPercent', { items: [{ ...line, discountPercent: 10 }] }],
    ['items[1].surchargePercent', { items: [line, { ...line, surchargePercent: 10 }] }],
    ['items[0].discountPercent', { items: [{ ...line, discountPercent: 0 }] }],
    ['items[1].withholdingAgent', { items: [line, { ...line, withholdingAgent: {} }] }],
    [
      'references[1].otherRut',
      {
        references: [
          { documentType: 33, folio: 8, date: '2026-11-10' },
          { documentType: 33, folio: 9, date: '2026-11-10', otherRut: RECEIVER_RUT },
        ],
      },
    ],
    ['options.noDebitReduction', { options: { noDebitReduction: 1 } }],
    ['options.dispatchType', { options: { dispatchType: 1 } }],
    ['options.transferType', { options: { transferType: 1 } }],
    ['options.printFormat', { options: { printFormat: 'T' } }],
    ['options.exportPaymentTerms', { options: { exportPaymentTerms: '1' } }],
    ['options.netAmountsIndicator', { options: { netAmountsIndicator: 2 } }],
    [
      'totals.nonBillableAmount',
      { totals: { netAmount: 10000, vatRate: 19, vatAmount: 1900, totalAmount: 11900, nonBillableAmount: 5 } },
    ],
  ])('%s is refused: Liquidacion does not declare what it writes', (field, overrides) => {
    expectError(() => settle(overrides), 'INVALID_OPTION', { field })
  })

  test('what Liquidacion does declare still passes', () => {
    const doc = settle({
      // A negative line has no price: `PrcItem` is above zero, and field 38 makes the amount its price by its quantity.
      items: [line, { name: 'No facturable', amount: -300, exemptIndicator: 2, settledDocumentType: '33' }],
      references: [{ documentType: 33, folio: 9, date: '2026-11-10', reason: 'Factura liquidada' }],
      subtotals: [{ number: 1, description: 'Ventas', totalAmount: 10000, lines: [1] }],
      globalAdjustments: [],
      options: {
        serviceIndicator: 3,
        paymentTerms: 2,
        billingPeriod: { from: '2026-11-01', to: '2026-11-30' },
        dueDate: '2026-12-15',
      },
    })
    expect(doc.header.options).toEqual({
      serviceIndicator: 3,
      paymentTerms: 2,
      billingPeriod: { from: '2026-11-01', to: '2026-11-30' },
      dueDate: '2026-12-15',
    })
    // The non-billable line stays out of the totals: `Liquidacion` has no `MontoNF` to report it in.
    expect(doc.header.totals).toEqual({
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      commissions: { netValue: 1000, vatValue: 190 },
      totalAmount: 10710,
    })
  })

  test('it admits 60 lines', () => {
    const lines = (count: number) => Array.from({ length: count }, () => line)
    expect(settle({ items: lines(60) }).items).toHaveLength(60)
    expectError(() => settle({ items: lines(61) }), 'INVALID_OPTION', { field: 'items' })
  })

  test('commissions are not required: the schema declares them from none to 20', () => {
    expect(settle({ commissions: undefined }).header.totals).toEqual({
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      totalAmount: 11900,
    })
  })

  test.each([33, 34, 39, 46, 52, 56, 61] as const)(
    'a settledDocumentType on a %p is refused: only Liquidacion declares TpoDocLiq',
    (type) => {
      expectError(
        () =>
          createDocument({
            type,
            folio: 1,
            issuer,
            receiver,
            items: [{ ...line, exempt: type === 34 }],
            options: saleGuide(type),
            references: changedDocument(type),
          }),
        'INVALID_OPTION',
        { field: 'items[0].settledDocumentType' },
      )
    },
  )
})

// `EnvioBOLETA_v11.xsd` gives a receipt a shape of its own, which declares much less than the invoice's `Documento`:
// nine fields in `IdDoc`, no transport, no commissions, no withholdings, eight totals and a shorter line. Its issuer
// and its receiver are the exception: what they carry that the codec does not write on a receipt is left out.
describe('what the schema admits on a receipt (39, 41)', () => {
  const coffee = { name: 'Café', quantity: 2, unitPrice: 1500 }
  const receipt = (overrides: Partial<DocumentInput> = {}, type: 39 | 41 = 39) =>
    createDocument({
      type,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      items: [coffee],
      pricesIncludeVat: type === 39,
      ...overrides,
    })
  const totals = { netAmount: 2521, vatAmount: 479, totalAmount: 3000 }

  test.each<[string, Partial<DocumentInput>]>([
    ['transport', { transport: { licensePlate: 'ABCD12' } }],
    ['transport', { transport: {} }],
    ['commissions', { commissions: [{ kind: 'commission', description: 'Comisión', netValue: 100 }] }],
    ['withholdVat', { withholdVat: true }],
    ['options.noDebitReduction', { options: { noDebitReduction: 1 } }],
    ['options.dispatchType', { options: { dispatchType: 1 } }],
    ['options.transferType', { options: { transferType: 1 } }],
    ['options.printFormat', { options: { printFormat: 'T' } }],
    ['options.grossAmounts', { options: { grossAmounts: 1 } }],
    ['options.purchaseTransactionType', { options: { purchaseTransactionType: 1 } }],
    ['options.saleTransactionType', { options: { saleTransactionType: 1 } }],
    ['options.paymentTerms', { options: { paymentTerms: 1 } }],
    ['options.exportPaymentTerms', { options: { exportPaymentTerms: '1' } }],
    ['options.settlementDate', { options: { settlementDate: '2026-11-15' } }],
    ['options.settledAmount', { options: { settledAmount: 3000 } }],
    ['options.outstandingBalance', { options: { outstandingBalance: 0 } }],
    ['options.payments', { options: { payments: [{ date: '2026-12-01', amount: 3000 }] } }],
    ['options.paymentAccountType', { options: { paymentAccountType: 'CORRIENTE' } }],
    ['options.paymentAccountNumber', { options: { paymentAccountNumber: '123' } }],
    ['options.paymentBank', { options: { paymentBank: 'Banco' } }],
    ['options.paymentTermsCode', { options: { paymentTermsCode: 'A' } }],
    ['options.paymentTermsNote', { options: { paymentTermsNote: '30 días' } }],
    ['options.paymentTermsDays', { options: { paymentTermsDays: 30 } }],
    ['totals.vatRate', { totals: { ...totals, vatRate: 19 } }],
    ['totals.ownVatAmount', { totals: { ...totals, ownVatAmount: 100 } }],
    ['totals.thirdPartyVatAmount', { totals: { ...totals, thirdPartyVatAmount: 100 } }],
    ['totals.withholdings', { totals: { ...totals, withholdings: [{ taxCode: 15, rate: 19, amount: 479 }] } }],
    ['totals.commissions', { totals: { ...totals, commissions: { netValue: 100 } } }],
    ['items[0].referenceQuantity', { items: [{ ...coffee, referenceQuantity: 2 }] }],
    ['items[1].referenceUnit', { items: [coffee, { ...coffee, referenceUnit: 'KG' }] }],
    ['items[0].referencePrice', { items: [{ ...coffee, referencePrice: 0 }] }],
    ['items[0].additionalTaxCodes', { items: [{ ...coffee, additionalTaxCodes: [27] }] }],
    ['items[0].withholdingAgent', { items: [{ ...coffee, withholdingAgent: {} }] }],
  ])('%s is refused: a receipt does not declare what it writes', (field, overrides) => {
    expectError(() => receipt(overrides), 'INVALID_OPTION', { field })
    expectError(() => receipt(overrides, 41), 'INVALID_OPTION', { field })
  })

  test('its IdDoc declares five options, and any other is refused, one this model does not know included', () => {
    const unknown = { loyaltyPoints: 10 } as DocumentInput['options']
    expectError(() => receipt({ options: unknown }), 'INVALID_OPTION', { field: 'options.loyaltyPoints' })
    expect(
      receipt({ options: { ...unknown, loyaltyPoints: undefined } as DocumentInput['options'] }).header.options,
    ).toEqual({ serviceIndicator: 3 })
  })

  test.each([3, 4, 5] as const)('an exempt indicator of %p is refused: a receipt admits 1, 2 and 6', (indicator) => {
    expectError(() => receipt({ items: [coffee, { ...coffee, exemptIndicator: indicator }] }), 'INVALID_OPTION', {
      field: 'items[1].exemptIndicator',
    })
  })

  test('a net amounts indicator other than 2 is refused: it is the one value its schema admits', () => {
    expectError(() => receipt({ options: { netAmountsIndicator: 1 as 2 } }), 'INVALID_OPTION', {
      field: 'options.netAmountsIndicator',
    })
    expect(receipt({ options: { netAmountsIndicator: 2 } }).header.options).toEqual({
      serviceIndicator: 3,
      netAmountsIndicator: 2,
    })
  })

  test('what a receipt does declare still passes', () => {
    const doc = receipt({
      receiver: { rut: RECEIVER_RUT, businessName: 'Ana Rojas', address: 'Pasaje Los Olmos 88', commune: 'Ñuñoa' },
      softwareProviderRut: '76.543.210-3',
      items: [
        { ...coffee, discountPercent: 10, codes: [{ type: 'INT1', value: 'C-1' }] },
        { name: 'Propina', unitPrice: 300, exemptIndicator: 1 },
        { name: 'Envase', unitPrice: 500, exemptIndicator: 2 },
        { name: 'Recaudación de terceros', unitPrice: 700, exemptIndicator: 6 },
      ],
      globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 5 }],
      subtotals: [{ number: 1, totalAmount: 2700, lines: [1] }],
      receiptReferences: [{ code: 'SET', reason: 'CASO-1' }],
      options: {
        serviceIndicator: 2,
        billingPeriod: { from: '2026-11-01', to: '2026-11-30' },
        dueDate: '2026-12-10',
        paymentMedium: '1',
      },
    })
    expect(doc.header.softwareProviderRut).toBe(ISSUER_RUT)
    expect(doc.header.options).toEqual({
      serviceIndicator: 2,
      billingPeriod: { from: '2026-11-01', to: '2026-11-30' },
      dueDate: '2026-12-10',
      paymentMedium: '1',
    })
    expect(doc.items.map((item) => item.exemptIndicator)).toEqual([undefined, 1, 2, 6])
    expect(doc.header.totals).toEqual({
      netAmount: 2155,
      exemptAmount: 300,
      vatAmount: 410,
      totalAmount: 2865,
      nonBillableAmount: -200,
    })
  })

  test('totals given by the caller keep the amounts a receipt declares', () => {
    const given = { ...totals, nonBillableAmount: 500, periodAmount: 3500, previousBalance: -200, amountDue: 3300 }
    expect(receipt({ pricesIncludeVat: undefined, totals: given }).header.totals).toEqual(given)
  })

  test('an empty list or a withholding turned off writes nothing, so it is not refused', () => {
    const doc = receipt({
      commissions: [],
      withholdVat: false,
      options: { payments: [] },
      items: [{ ...coffee, additionalTaxCodes: [] }],
    })
    expect(doc.commissions).toEqual([])
    expect(doc.header.totals).toEqual(totals)
    expect(receipt({ pricesIncludeVat: undefined, totals: { ...totals, withholdings: [] } }).header.totals).toEqual({
      ...totals,
      withholdings: [],
    })
  })

  test('what the issuer and the receiver carry that is not written on a receipt is kept in the document, not refused', () => {
    const everything = {
      ...issuer,
      branch: 'Casa Matriz',
      phone: '+56 2 2345 6789',
      email: 'ventas@example.cl',
      salespersonCode: 'V-1',
    }
    const doc = receipt({
      issuer: everything,
      receiver: { rut: RECEIVER_RUT, businessName: 'Ana Rojas', businessActivity: 'Particular' },
    })
    expect(doc.header.issuer).toMatchObject({ branch: 'Casa Matriz', activityCode: 620200, salespersonCode: 'V-1' })
    expect(doc.header.receiver.businessActivity).toBe('Particular')
  })

  test("the software provider's RUT is checked with rut.ts and left out when not given", () => {
    expectError(() => receipt({ softwareProviderRut: '76543210-K' }), 'INVALID_RUT', { field: 'softwareProviderRut' })
    expect(receipt().header).not.toHaveProperty('softwareProviderRut')
    expect(receipt({ softwareProviderRut: ISSUER_RUT }, 41).header.softwareProviderRut).toBe(ISSUER_RUT)
  })

  test.each([33, 34, 43, 46, 52, 56, 61] as const)(
    'a net amounts indicator or a software provider on a %p is refused: only a receipt declares them',
    (type) => {
      const document = {
        type,
        folio: 1,
        issuer,
        receiver,
        items: [{ name: 'Plan anual', unitPrice: 1000, settledDocumentType: type === 43 ? '33' : undefined }],
        options: saleGuide(type),
        references: changedDocument(type),
      }
      expectError(() => createDocument({ ...document, options: { netAmountsIndicator: 2 } }), 'INVALID_OPTION', {
        field: 'options.netAmountsIndicator',
      })
      expectError(() => createDocument({ ...document, softwareProviderRut: ISSUER_RUT }), 'INVALID_OPTION', {
        field: 'softwareProviderRut',
      })
      expect(createDocument(document).header).not.toHaveProperty('softwareProviderRut')
    },
  )
})

// Formato DTE 2.5, fields 49 and 66: `RUTMandante`, the principal on whose behalf a document is issued, and
// `RUTSolicita`, whoever asks for an invoice in a sale to the public. `DTE_v10.xsd` declares both under `Documento`
// alone, between the issuer and the receiver and between the receiver and the transport; `Liquidacion`,
// `Exportaciones` and the header of a receipt declare neither. The format marks the principal 0 on a purchase invoice
// (46) and the requester 0 on a dispatch guide (52), "no debe ir".
describe('the principal and the requester of a document (RUTMandante, RUTSolicita)', () => {
  const foreign = { rut: FOREIGN_RECEIVER_RUT, businessName: 'Andes Trading LLC', address: '1200 Harbor Blvd' }
  // The smallest document of each type, as the other tests here build it.
  const inputOf = (type: DocumentType, overrides: Partial<DocumentInput> = {}): DocumentInput => {
    const common = { type, folio: 1, issueDate: '2026-11-15', issuer }
    const document: DocumentInput =
      type === 39 || type === 41
        ? { ...common, items: [{ name: 'Café', unitPrice: 1500 }] }
        : type === 110
          ? {
              ...common,
              receiver: { ...foreign, city: 'Miami' },
              currency: 'DOLAR USA',
              items: [{ name: 'Asesoría', amount: 100 }],
              transport: { customs: { transportRoute: 4, receiverCountry: 225 } },
              options: { serviceIndicator: 4 },
            }
          : type === 111 || type === 112
            ? {
                ...common,
                receiver: foreign,
                currency: 'DOLAR USA',
                items: [{ name: 'Diferencia', amount: 10.5 }],
                references: [{ documentType: 110, folio: 1, date: '2026-11-10', code: 3 }],
              }
            : {
                ...common,
                receiver,
                items: [{ name: 'Plan anual', unitPrice: 100000, settledDocumentType: type === 43 ? '33' : undefined }],
                options: saleGuide(type),
                references: changedDocument(type),
              }
    return { ...document, ...overrides }
  }

  test('each is taken in any shape, checked with rut.ts and written in the shape of the SII', () => {
    const doc = createDocument(inputOf(33, { principalRut: '11.111.111-1', requesterRut: ' 10000004-0 ' }))
    expect(doc.header.principalRut).toBe(PRINCIPAL_RUT)
    expect(doc.header.requesterRut).toBe(REQUESTER_RUT)
    expect(doc.warnings).toBeUndefined()
  })

  test('neither is in the header when it is not given', () => {
    const { header } = createDocument(inputOf(33))
    expect(header).not.toHaveProperty('principalRut')
    expect(header).not.toHaveProperty('requesterRut')
  })

  test.each([
    ['principalRut', { principalRut: '12345678-9' }],
    ['principalRut', { principalRut: '' }],
    ['requesterRut', { requesterRut: '76543210-K' }],
    ['requesterRut', { requesterRut: 'no' }],
  ] as const)('a %s that is not a RUT is refused with its field', (field, overrides) => {
    expectError(() => createDocument(inputOf(33, overrides)), 'INVALID_RUT', { field })
  })

  // Every type `Documento` serves takes both. The format marks the principal 0 on a purchase invoice and the
  // requester 0 on a dispatch guide: those two are written all the same, and told.
  test.each([33, 34, 46, 52, 56, 61] as const)('a principal on a %p is written', (type) => {
    const doc = createDocument(inputOf(type, { principalRut: PRINCIPAL_RUT }))
    expect(doc.header.principalRut).toBe(PRINCIPAL_RUT)
    expect(doc.warnings).toEqual(type === 46 ? [{ rule: 'excludedByFormat', field: 'principalRut' }] : undefined)
  })

  test.each([33, 34, 46, 52, 56, 61] as const)('a requester on a %p is written', (type) => {
    const doc = createDocument(inputOf(type, { requesterRut: REQUESTER_RUT }))
    expect(doc.header.requesterRut).toBe(REQUESTER_RUT)
    expect(doc.warnings).toEqual(type === 52 ? [{ rule: 'excludedByFormat', field: 'requesterRut' }] : undefined)
  })

  test.each([39, 41, 43, 110, 111, 112] as const)(
    'a principal on a %p is refused: the schema of its root declares no RUTMandante in the header',
    (type) => {
      expect(createDocument(inputOf(type)).header).not.toHaveProperty('principalRut')
      expectError(() => createDocument(inputOf(type, { principalRut: PRINCIPAL_RUT })), 'INVALID_OPTION', {
        field: 'principalRut',
      })
    },
  )

  test.each([39, 41, 43, 110, 111, 112] as const)(
    'a requester on a %p is refused: the schema of its root declares no RUTSolicita',
    (type) => {
      expect(createDocument(inputOf(type)).header).not.toHaveProperty('requesterRut')
      expectError(() => createDocument(inputOf(type, { requesterRut: REQUESTER_RUT })), 'INVALID_OPTION', {
        field: 'requesterRut',
      })
    },
  )

  test('on a type that does not take it, the refusal comes before the RUT is read', () => {
    expectError(() => createDocument(inputOf(43, { principalRut: 'no' })), 'INVALID_OPTION', { field: 'principalRut' })
    expectError(() => createDocument(inputOf(110, { requesterRut: 'no' })), 'INVALID_OPTION', { field: 'requesterRut' })
  })

  // A `null` from a caller without types is a value given, not one left out: it is no RUT where the field is taken,
  // and a field the root does not declare where it is not.
  test.each(['principalRut', 'requesterRut'] as const)('a %s of null is given, and refused as a value', (field) => {
    const given = { [field]: null as unknown as string }
    expectError(() => createDocument(inputOf(33, given)), 'INVALID_RUT', { field })
    expectError(() => createDocument(inputOf(43, given)), 'INVALID_OPTION', { field })
  })
})

// What an e-mail is refused for, and where: the printable ISO-8859-1 is U+0020 to U+007E and U+00A0 to U+00FF, and
// each edge of the two ranges is held. Each row is the name, the e-mail, the index of the character and its code point.
const UNWRITABLE_IN_AN_EMAIL: readonly (readonly [string, string, number, number])[] = [
  ['a typographic apostrophe', 'o\u2019brien@example.cl', 1, 0x2019],
  ['an en dash', 'ana\u2013rojas@example.cl', 3, 0x2013],
  ['a Greek letter', '\u03a9@example.cl', 0, 0x3a9],
  ['an emoji', 'ana\u{1F600}@example.cl', 3, 0x1f600],
  ['the first character past ISO-8859-1', 'ana\u0100@example.cl', 3, 0x100],
  ['a zero-width space before it, which is no white space', '\u200bana@example.cl', 0, 0x200b],
  ['a control character', 'ana\u0007@example.cl', 3, 7],
  ['a tab inside it', 'ana\t@example.cl', 3, 9],
  ['a line break inside it', 'ana\n@example.cl', 3, 10],
  ['a vertical tab inside it', 'ana\u000b@example.cl', 3, 0xb],
  ['a carriage return inside it', 'ana\r@example.cl', 3, 0xd],
  ['the last control character before the space', 'ana\u001f@example.cl', 3, 0x1f],
  ['the delete character', 'ana\u007f@example.cl', 3, 0x7f],
  ['the first control character of the upper half', 'ana\u0080@example.cl', 3, 0x80],
  ['a control character of the upper half', 'ana\u0085@example.cl', 3, 0x85],
  ['the last control character of the upper half', 'ana\u009f@example.cl', 3, 0x9f],
]
// Values that are no text, which an e-mail refuses rather than writing them as another text.
const NOT_A_TEXT: readonly (readonly [unknown])[] = [
  [['a@example.cl', 'b@example.cl']],
  [{ a: 'b' }],
  [5],
  [true],
  [new String('a@example.cl')],
  [Symbol('a@example.cl')],
  [() => 'a@example.cl'],
]

// `EnvioBOLETA_v11.xsd` makes a receipt's `MedioPago` an `xs:positiveInteger` from 1 to 5, and declares in its
// `Receptor` the buyer's e-mail, phone and postal address (`CorreoRecep`, `TelefonoRecep`, `DirPostal`, `CmnaPostal`,
// `CiudadPostal`), which Formato Boletas Electrónicas 4.2 describes as fields 22, 23 and 27 to 29 of the header. No
// root of `DTE_v10.xsd` declares a phone of the receiver. The value of the UF sets the threshold of a receipt alone.
describe("a receipt's payment medium, its buyer and the value of the UF", () => {
  const coffee = { name: 'Café', quantity: 2, unitPrice: 1500 }
  const receipt = (overrides: Partial<DocumentInput> = {}, type: 39 | 41 = 39) =>
    createDocument({ type, folio: 1, issueDate: '2026-11-15', issuer, items: [coffee], ...overrides })
  const buyer = { rut: RECEIVER_RUT, businessName: 'Ana Rojas' }
  const medium = (value: unknown, type: 39 | 41 = 39) => receipt({ options: { paymentMedium: value as string } }, type)

  // `xs:positiveInteger` reads white space around the number, a `+` and leading zeros: the schema takes each.
  test.each<[unknown, string]>([
    ['1', '1'],
    ['2', '2'],
    ['3', '3'],
    ['4', '4'],
    ['5', '5'],
    [' 1', '1'],
    ['1 ', '1'],
    ['\t2\r\n', '2'],
    ['01', '1'],
    ['005', '5'],
    ['+3', '3'],
    [' +04 ', '4'],
    [1, '1'],
    [5, '5'],
  ])('the payment medium %p, which the schema reads as one of the five, is written as %p', (value, digit) => {
    for (const type of [39, 41] as const) {
      const doc = medium(value, type)
      expect(doc.header.options.paymentMedium).toBe(digit)
      expect(toSiiDocument(doc).Encabezado.IdDoc.MedioPago).toBe(digit)
    }
  })

  test.each<unknown>([
    'EF',
    'TC',
    'Efectivo',
    '',
    ' ',
    '0',
    '00',
    '6',
    '10',
    '-1',
    '1.0',
    '1 1',
    '+',
    ' 1',
    null,
    0,
    6,
    1.5,
    -1,
    Number.NaN,
  ])('the payment medium %p is refused: the schema takes a whole number from 1 to 5', (value) => {
    for (const type of [39, 41] as const)
      expectError(() => medium(value, type), 'INVALID_OPTION', { field: 'options.paymentMedium' })
  })

  test('an invoice keeps the payment media of Formato DTE 2.5, written as given', () => {
    const invoice = createDocument({ type: 33, folio: 1, issuer, receiver, items, options: { paymentMedium: 'EF' } })
    expect(invoice.header.options.paymentMedium).toBe('EF')
  })

  test("the buyer's phone and postal address are kept as texts, the phone held to the 20 characters of its schema", () => {
    const named = {
      ...buyer,
      phone: ' +56 9 1234 5678 ',
      postalAddress: 'Casilla 12',
      postalCommune: 'Ñuñoa',
      postalCity: 'Santiago',
    }
    expect(receipt({ receiver: named }).header.receiver).toEqual({ ...named, phone: '+56 9 1234 5678' })
    expect(receipt({ receiver: { ...buyer, phone: '9'.repeat(20) } }, 41).header.receiver.phone).toHaveLength(20)
    expect(receipt({ receiver: { ...buyer, phone: '' } }).header.receiver).toEqual(buyer)
    expectError(() => receipt({ receiver: { ...buyer, phone: '9'.repeat(21) } }), 'FIELD_TOO_LONG', {
      field: 'TelefonoRecep',
    })
  })

  // An address that is changed is another address: a receipt's e-mail is never cleaned into another one. It is
  // trimmed and composed (NFC), so a letter written with a combining accent takes the form ISO-8859-1 has for it, and
  // an empty one is none.
  test("the buyer's e-mail is written as the address it is, held to the 80 characters of the schema's MailType", () => {
    const written = (email: string) => {
      const doc = receipt({ receiver: { ...buyer, email } })
      expect(toSiiDocument(doc).Encabezado.Receptor.CorreoRecep).toBe(doc.header.receiver.email)
      return doc.header.receiver.email
    }
    expect(written(`"ana rojas"+o'brien~1@example.cl`)).toBe(`"ana rojas"+o'brien~1@example.cl`)
    // The first and the last printable characters of the upper half of ISO-8859-1 are written too.
    expect(written('ana\u00a0rojas.\u00ff@example.cl')).toBe('ana\u00a0rojas.\u00ff@example.cl')
    expect(written(' ana@example.cl ')).toBe('ana@example.cl')
    expect(written('jose\u0301@example.cl')).toBe('jos\u00e9@example.cl')
    // Every white space around it is dropped, not the plain space alone.
    expect(written('\u3000\u00a0\ufeffana@example.cl\t\u2028')).toBe('ana@example.cl')
    // Composing writes a character Unicode holds to be the same as another as that one: the Kelvin sign is a `K`.
    expect(written('ana@\u212aelvin.cl')).toBe('ana@Kelvin.cl')
    expect(written(`${'a'.repeat(69)}@example.cl`)).toHaveLength(80)
    // Its length is that of what is written: 81 with the space before it, and 149 with each accent given apart.
    expect(written(` ${'a'.repeat(69)}@example.cl`)).toHaveLength(80)
    expect(written(`${'e\u0301'.repeat(69)}@example.cl`)).toBe(`${'\u00e9'.repeat(69)}@example.cl`)
    const long = `${'a'.repeat(70)}@example.cl`
    expectError(() => receipt({ receiver: { ...buyer, email: long } }, 41), 'FIELD_TOO_LONG', {
      field: 'CorreoRecep',
      maxLength: 80,
    })
    expect(
      findTextProblems({ type: 39, folio: 1, issuer, receiver: { ...buyer, email: long }, items }).problems,
    ).toEqual([expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'receiver.email' })])
  })

  test.each([[''], [' '], [' \t'], [null], [undefined]])(
    'an e-mail of %p is none, and the receipt has no CorreoRecep',
    (email) => {
      const doc = receipt({ receiver: { ...buyer, email: email as unknown as string } })
      expect(doc.header.receiver).toEqual(buyer)
      expect(toSiiDocument(doc).Encabezado.Receptor).not.toHaveProperty('CorreoRecep')
    },
  )

  // The envelope is encoded in ISO-8859-1 when it is uploaded, after its folio is stamped: an e-mail it cannot carry
  // is refused when the receipt is built, as a text problem, and is not written as another address. So is one with a
  // control character, a tab and a line break among them: what is taken is the printable ISO-8859-1, U+0020 to U+007E
  // and U+00A0 to U+00FF.
  test.each(UNWRITABLE_IN_AN_EMAIL)(
    'an e-mail with %s is refused before stamping',
    (_name, email, index, codePoint) => {
      expectError(() => receipt({ receiver: { ...buyer, email } }), 'ENCODING_UNSUPPORTED_CHAR', {
        field: 'CorreoRecep',
        index,
        codePoint,
      })
      expect(findTextProblems({ type: 39, folio: 1, issuer, receiver: { ...buyer, email }, items }).problems).toEqual([
        expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path: 'receiver.email' }),
      ])
    },
  )

  test('the character an e-mail cannot write is told before its length', () => {
    const email = `${'a'.repeat(80)}\u03a9@example.cl`
    expectError(() => receipt({ receiver: { ...buyer, email } }), 'ENCODING_UNSUPPORTED_CHAR', { index: 80 })
    // One problem for an address, as for any other text.
    expect(findTextProblems({ type: 39, folio: 1, issuer, receiver: { ...buyer, email }, items }).problems).toEqual([
      expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path: 'receiver.email' }),
    ])
  })

  // `index` counts on the composed text, as it does for every other text: the white space dropped before the address
  // counts, the white space dropped after it does not, and a letter given with a combining accent counts once.
  test('the place of the character an e-mail cannot write counts on the composed text', () => {
    expectError(() => receipt({ receiver: { ...buyer, email: '  \u03a9@example.cl ' } }), 'ENCODING_UNSUPPORTED_CHAR', {
      field: 'CorreoRecep',
      index: 2,
      codePoint: 0x3a9,
    })
    const composed = '\u3000jose\u0301\u2019s@example.cl\u00a0\u00a0'
    expectError(() => receipt({ receiver: { ...buyer, email: composed } }), 'ENCODING_UNSUPPORTED_CHAR', {
      index: 5,
      codePoint: 0x2019,
    })
    // The same character at the same place of the contact, which is cleaned, and of the e-mail, which is not.
    const receiverOfBoth = { ...buyer, contact: '  \u03a9 x ', email: '  \u03a9@example.cl ' }
    expect(findTextProblems({ type: 39, folio: 1, issuer, receiver: receiverOfBoth, items }).problems).toEqual([
      expect.objectContaining({ path: 'receiver.contact', details: expect.objectContaining({ index: 2 }) }),
      expect.objectContaining({ path: 'receiver.email', details: expect.objectContaining({ index: 2 }) }),
    ])
  })

  test.each(NOT_A_TEXT)('an e-mail that is not a text (%p) is refused', (email) => {
    expectError(() => receipt({ receiver: { ...buyer, email: email as unknown as string } }), 'INVALID_OPTION', {
      field: 'receiver.email',
    })
  })

  // It was written as given, unchecked, and failed the schema after its folio was stamped.
  test("an invoice's e-mail is held to the same 80 characters", () => {
    const email = `o'brien.${'x'.repeat(80)}@example.cl`
    const invoice = { type: 33, folio: 1, issuer, receiver: { ...receiver, email }, items } as const
    expectError(() => createDocument(invoice), 'FIELD_TOO_LONG', { field: 'CorreoRecep', maxLength: 80, length: 99 })
  })

  // One record of a buyer serves an invoice and a receipt, as the issuer's phone is left out of a receipt.
  test.each([33, 34, 43, 46, 52, 56, 61] as const)(
    "a buyer's phone on a %p is left out without a word, and a value of the UF is refused",
    (type) => {
      const document = {
        type,
        folio: 1,
        issuer,
        receiver,
        items: [{ name: 'Plan anual', unitPrice: 1000, settledDocumentType: type === 43 ? '33' : undefined }],
        options: saleGuide(type),
        references: changedDocument(type),
      }
      for (const phone of ['+56 9 1234 5678', '', 'Ω'.repeat(30)]) {
        const doc = createDocument({ ...document, receiver: { ...receiver, phone } })
        expect(doc).toEqual(createDocument(document))
        expect(doc.header.receiver).not.toHaveProperty('phone')
      }
      expectError(() => createDocument({ ...document, ufValue: 38416.69 }), 'INVALID_OPTION', { field: 'ufValue' })
    },
  )

  // The UF is a figure of five digits; the threshold of 135 UF in pesos has seven.
  test.each([0, -1, 0.004, 0.005, 9999.99, 9999.994, 1_000_000, 999999.995, 5186253.15, Number.NaN, Infinity])(
    'a value of the UF of %p is refused: it is no UF',
    (ufValue) => {
      expectError(() => receipt({ ufValue }), 'INVALID_AMOUNT', { field: 'ufValue' })
    },
  )

  test.each([10000, 9999.995, 38416.69, 999999.99])('a value of the UF of %p is taken', (ufValue) => {
    expect(receipt({ ufValue })).toEqual(receipt())
  })

  test('a value of the UF changes nothing of a receipt below the threshold', () => {
    expect(receipt({ ufValue: 38416.69 })).toEqual(receipt())
    expect(receipt({ ufValue: 38416.69, receiver: buyer }, 41)).toEqual(receipt({ receiver: buyer }, 41))
  })
})

// `DTE_v10.xsd` declares the issuer's phone and e-mail and the receiver's e-mail in each of its three roots,
// `Documento`, `Liquidacion` and `Exportaciones`, with the same types: `Telefono` a `FonoType` held to 20 characters,
// and `CorreoEmisor` and `CorreoRecep` a `MailType` of 80 (Formato DTE 2.5, fields 35, 36 and 59 of the header, optional
// on every type). The envelope is encoded in ISO-8859-1 when it is uploaded, after the folio is stamped: each is checked
// before, as a receipt's e-mail and phone are.
describe("the issuer's phone and e-mail and the receiver's e-mail on every type but a receipt", () => {
  const TYPES = [33, 34, 46, 52, 56, 61, 43, 110, 111, 112] as const
  type Contact = { readonly issuer?: Record<string, unknown>; readonly receiver?: Record<string, unknown> }
  const foreign = { rut: FOREIGN_RECEIVER_RUT, businessName: 'Andes Trading LLC', address: '1200 Harbor Blvd' }
  // The smallest document of each type: an invoice, an exempt invoice, a purchase invoice, a guide, the two notes, a
  // settlement invoice and the three export documents.
  const documentOf = (type: (typeof TYPES)[number], contact: Contact = {}): DocumentInput => {
    const exported = type >= 110
    const document: DocumentInput =
      type === 110
        ? {
            type,
            folio: 1,
            issueDate: '2026-11-15',
            issuer,
            receiver: { ...foreign, city: 'Miami' },
            currency: 'DOLAR USA',
            items: [{ name: 'Asesoría', amount: 100 }],
            transport: { customs: { transportRoute: 4, receiverCountry: 225 } },
            options: { serviceIndicator: 4 },
          }
        : exported
          ? {
              type,
              folio: 1,
              issueDate: '2026-11-15',
              issuer,
              receiver: foreign,
              currency: 'DOLAR USA',
              items: [{ name: 'Diferencia', amount: 10.5 }],
              references: [{ documentType: 110, folio: 1, date: '2026-11-10', code: 3 }],
            }
          : {
              type,
              folio: 1,
              issueDate: '2026-11-15',
              issuer,
              receiver,
              items: [{ name: 'Plan anual', unitPrice: 100000, settledDocumentType: type === 43 ? '33' : undefined }],
              options: saleGuide(type),
              references: changedDocument(type),
            }
    return {
      ...document,
      issuer: { ...document.issuer, ...contact.issuer },
      receiver: { ...document.receiver!, ...contact.receiver },
    } as DocumentInput
  }
  const all = (phone: unknown, email: unknown, receiverEmail: unknown = email): Contact => ({
    issuer: { phone, email },
    receiver: { email: receiverEmail },
  })
  const EMAILS = [
    ['issuer', 'issuer.email', 'CorreoEmisor'],
    ['receiver', 'receiver.email', 'CorreoRecep'],
  ] as const
  const at = (party: 'issuer' | 'receiver', email: unknown): Contact => ({ [party]: { email } })

  test.each(TYPES)(
    'a %p writes the phone sanitized and each e-mail as the address it is, trimmed and composed',
    (type) => {
      const doc = createDocument(
        documentOf(
          type,
          all(' +56 2 2345\u20136789 ', ` "ventas" o'brien@example.cl\u00a0`, 'jose\u0301@ex\u212aample.cl\t'),
        ),
      )
      expect(doc.header.issuer).toMatchObject({ phone: '+56 2 2345-6789', email: `"ventas" o'brien@example.cl` })
      expect(doc.header.receiver.email).toBe('jos\u00e9@exKample.cl')
      const { Emisor, Receptor } = toSiiDocument(doc).Encabezado
      expect(Emisor).toMatchObject({ Telefono: '+56 2 2345-6789', CorreoEmisor: `"ventas" o'brien@example.cl` })
      expect(Receptor.CorreoRecep).toBe('jos\u00e9@exKample.cl')
    },
  )

  test.each(TYPES)('a %p holds the phone to 20 characters and each e-mail to 80, as written', (type) => {
    const phone = '9'.repeat(20)
    const email = `${'a'.repeat(69)}@example.cl`
    // Its length is that of what is written: the white space around it is not written, and an accent given apart is
    // one character with its letter.
    for (const contact of [all(phone, email), all(` ${phone} `, ` ${email}\u3000`), all('e\u0301'.repeat(20), email)]) {
      const doc = createDocument(documentOf(type, contact))
      expect(
        [doc.header.issuer.phone, doc.header.issuer.email, doc.header.receiver.email].map((t) => t?.length),
      ).toEqual([20, 80, 80])
    }
    expectError(() => createDocument(documentOf(type, { issuer: { phone: `${phone}9` } })), 'FIELD_TOO_LONG', {
      field: 'Telefono',
      maxLength: 20,
      length: 21,
    })
    for (const [party, , field] of EMAILS)
      expectError(() => createDocument(documentOf(type, at(party, `a${email}`))), 'FIELD_TOO_LONG', {
        field,
        maxLength: 80,
        length: 81,
      })
    // The three are told at once, with every other text problem.
    expect(findTextProblems(documentOf(type, all(`${phone}9`, `a${email}`))).problems).toEqual([
      expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'issuer.phone' }),
      expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'issuer.email' }),
      expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'receiver.email' }),
    ])
  })

  test.each(TYPES)('on a %p each that reads as nothing is none, and nothing is written for it', (type) => {
    for (const value of [undefined, null, '', ' ', ' \t\u00a0']) {
      const doc = createDocument(documentOf(type, all(value, value)))
      expect(doc).toEqual(createDocument(documentOf(type)))
      const { Emisor, Receptor } = toSiiDocument(doc).Encabezado
      expect(Emisor).not.toHaveProperty('Telefono')
      expect(Emisor).not.toHaveProperty('CorreoEmisor')
      expect(Receptor).not.toHaveProperty('CorreoRecep')
    }
  })

  test.each(UNWRITABLE_IN_AN_EMAIL)(
    'an e-mail with %s is refused before stamping on every type',
    (_name, email, index, codePoint) => {
      for (const type of TYPES)
        for (const [party, path, field] of EMAILS) {
          const input = documentOf(type, at(party, email))
          expectError(() => createDocument(input), 'ENCODING_UNSUPPORTED_CHAR', { field, index, codePoint })
          expect(findTextProblems(input)).toEqual({
            problems: [expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path })],
            stoppedBy: null,
          })
        }
    },
  )

  test.each(NOT_A_TEXT)('an e-mail that is not a text (%p) is refused on every type', (email) => {
    for (const type of TYPES)
      for (const [party, path] of EMAILS)
        expectError(() => createDocument(documentOf(type, at(party, email))), 'INVALID_OPTION', { field: path })
  })

  // The phone is read as every other text is: `sanitizeText` drops the quotes, writes a dash as a hyphen, a sign or a
  // letter outside ISO-8859-1 in the form it has there, and refuses one that has none.
  test.each(TYPES)("a %p's phone is sanitized as every other text is", (type) => {
    const phoneOf = (phone: unknown) => createDocument(documentOf(type, { issuer: { phone } })).header.issuer.phone
    expect(phoneOf(`'+56 (2) "2345 6789"`)).toBe('+56 (2) 2345 6789')
    expect(phoneOf('2345\u20116789\u202fanexo\u200b 12')).toBe('2345-6789 anexo 12')
    expect(phoneOf('\uff12\uff13\uff14\uff15 Tele\u0301fono')).toBe('2345 Teléfono')
    expect(phoneOf('2345\u00076789')).toBe('23456789')
    expectError(() => phoneOf('\u03a9 2345'), 'ENCODING_UNSUPPORTED_CHAR', { field: 'Telefono', index: 0 })
    expect(findTextProblems(documentOf(type, { issuer: { phone: '2345 \u03a9' } })).problems).toEqual([
      expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path: 'issuer.phone' }),
    ])
  })

  // A number, a bigint or a boolean is written as its text, as every other text of the input; an object, a function or
  // a symbol, which `String` would write as another text, is refused.
  test.each(TYPES)("a %p's phone that is not a text is written as its text, or refused", (type) => {
    const phoneOf = (phone: unknown) => createDocument(documentOf(type, { issuer: { phone } })).header.issuer.phone
    expect(phoneOf(56223456789)).toBe('56223456789')
    expect(phoneOf(BigInt(23456789))).toBe('23456789')
    expect(phoneOf(false)).toBe('false')
    for (const phone of [{ a: 'b' }, new String('2345'), () => '2345', Symbol('2345')])
      expectError(() => phoneOf(phone), 'INVALID_OPTION', { field: 'issuer.phone' })
  })

  // `DTE_v10.xsd` takes `Telefono` twice (Formato DTE 2.5, field 35, "Hasta 2 Repeticiones"): a list of up to two.
  test.each(TYPES)("a %p takes the issuer's two phones given as a list, and no third", (type) => {
    const withPhones = (phone: unknown) => documentOf(type, { issuer: { phone } })
    const phoneOf = (phone: unknown) => createDocument(withPhones(phone)).header.issuer.phone
    expect(phoneOf(['2345 6789', '2345 6780'])).toEqual(['2345 6789', '2345 6780'])
    expect(phoneOf([`'2345' 6789`, 23456780])).toEqual(['2345 6789', '23456780'])
    // One alone is a text, and one that reads as nothing is none.
    expect(phoneOf(['2345 6789'])).toBe('2345 6789')
    expect(phoneOf(['', '2345 6780'])).toBe('2345 6780')
    expect(phoneOf([null, undefined])).toBeUndefined()
    expect(phoneOf([])).toBeUndefined()
    // A hole counts as a phone left out.
    expect(phoneOf(Object.assign(new Array(2), { 1: '2345 6780' }))).toBe('2345 6780')
    expectError(() => phoneOf(['1', '2', '3']), 'INVALID_OPTION', { field: 'issuer.phone' })
    expectError(() => phoneOf(['2345 6789', { a: 'b' }]), 'INVALID_OPTION', { field: 'issuer.phone[1]' })
    expectError(() => phoneOf([['2345 6789']]), 'INVALID_OPTION', { field: 'issuer.phone[0]' })
    expectError(() => phoneOf(['2345 6789', '9'.repeat(21)]), 'FIELD_TOO_LONG', { field: 'Telefono' })
    expect(findTextProblems(withPhones(['2345 \u03a9', '9'.repeat(21)])).problems).toEqual([
      expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path: 'issuer.phone[0]' }),
      expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'issuer.phone[1]' }),
    ])
  })

  // A document with two `Telefono` is read with the two as a list, and is built again with both.
  test.each(TYPES)('a %p read back with two phones is built again with the two', (type) => {
    const two = ['2345 6789', '2345 6780']
    const doc = createDocument(documentOf(type, { issuer: { phone: two } }))
    const read = fromSiiDocument(toSiiDocument(doc))
    expect(read.header.issuer.phone).toEqual(two)
    expect(createDocument({ ...documentOf(type), issuer: read.header.issuer }).header.issuer.phone).toEqual(two)
  })

  test.each(TYPES)('a %p read back from the SII shape is built again with the same three', (type) => {
    const doc = createDocument(documentOf(type, all('9'.repeat(20), `${'a'.repeat(69)}@example.cl`, 'b@example.cl')))
    const read = fromSiiDocument(toSiiDocument(doc))
    const again = createDocument({ ...documentOf(type), issuer: read.header.issuer, receiver: read.header.receiver })
    expect([again.header.issuer.phone, again.header.issuer.email, again.header.receiver.email]).toEqual([
      '9'.repeat(20),
      `${'a'.repeat(69)}@example.cl`,
      'b@example.cl',
    ])
  })

  // A receipt's `Emisor` has no element for the two: it carries them as they come, unread, and the codec leaves them
  // out; only its receiver's e-mail and phone are held, as before.
  test.each([39, 41] as const)("a %p leaves the issuer's phone and e-mail as they come, unread", (type) => {
    const odd = { ...issuer, phone: '\u03a9'.repeat(30), email: { a: 'b' } as unknown as string }
    const doc = createDocument({ type, folio: 1, issueDate: '2026-11-15', issuer: odd, items })
    expect(doc.header.issuer).toMatchObject({ phone: odd.phone, email: odd.email })
    expect(toSiiDocument(doc).Encabezado.Emisor).not.toHaveProperty('Telefono')
    expect(toSiiDocument(doc).Encabezado.Emisor).not.toHaveProperty('CorreoEmisor')
  })

  test('FIELD_LIMITS gives the phone and the e-mails the lengths of their schema', () => {
    expect([FIELD_LIMITS.Telefono, FIELD_LIMITS.CorreoEmisor, FIELD_LIMITS.CorreoRecep]).toEqual([20, 80, 80])
  })
})

// `DTE_v10.xsd` gives an export document a root of its own, `Exportaciones`: its totals are a currency, an exempt
// amount and a total with four decimals, it declares the foreign receiver and the customs area, and it declares less
// than `Documento` in `IdDoc`, the totals, the transport and a line. What it does not declare is refused; what Formato
// DTE 2.5 asks of an export invoice is required.
describe('what the schema admits on an export document (110, 111, 112)', () => {
  const foreign = {
    rut: FOREIGN_RECEIVER_RUT,
    businessName: 'Andes Trading LLC',
    address: '1200 Harbor Blvd',
    city: 'Miami',
  }
  const customs = { saleModality: 1, saleClause: 2, saleClauseTotal: 1234.5, transportRoute: 1, receiverCountry: 225 }
  const line = { name: 'Uva de mesa', quantity: 100, unit: 'KN', unitPrice: 12.345 }
  const exportOf = (overrides: Partial<DocumentInput> = {}) =>
    createDocument({
      type: 110,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      receiver: foreign,
      currency: 'DOLAR USA',
      items: [line],
      transport: { customs },
      ...overrides,
    })
  const note = (type: 111 | 112, overrides: Partial<DocumentInput> = {}) =>
    exportOf({
      type,
      receiver: { ...foreign, city: undefined },
      items: [{ name: 'Diferencia', amount: 10.5 }],
      transport: undefined,
      references: [{ documentType: 110, folio: 1, date: '2026-11-10', code: 3 }],
      ...overrides,
    })
  // Without an exchange rate an export document carries no totals in pesos, and is told so.
  const withoutPesos = { rule: 'exportWithoutPesos', field: 'exchangeRate' } as const

  // Formato DTE 2.5, page 10: the zone "Información Referencia" is code 1 on the notes of export too.
  test.each([111, 112] as const)('a %p with no reference is refused, and an export invoice needs none', (type) => {
    expectError(() => note(type, { references: undefined }), 'MISSING_FIELD', { field: 'references' })
    expectError(() => note(type, { references: [] }), 'MISSING_FIELD', { field: 'references' })
    expect(exportOf().references).toEqual([])
  })

  test('an export invoice is exempt as a whole, in its currency, with the decimals of its amounts', () => {
    const doc = exportOf()
    expect(doc.id).toBe('DTE_T110F1')
    expect(doc.header.currency).toBe('DOLAR USA')
    expect(doc.items[0]).toEqual({ lineNumber: 1, ...line, amount: 1234.5 })
    expect(doc.header.totals).toEqual({ exemptAmount: 1234.5, totalAmount: 1234.5 })
    expect(doc.header.receiver).toEqual(foreign)
    expect(doc.header.transport).toEqual({ customs })
    expect(doc.header.otherCurrency).toBeUndefined()
    expect(doc.warnings).toEqual([withoutPesos])
  })

  test('with an exchange rate it carries its totals in pesos, each rounded half away from zero to a whole peso', () => {
    // 1234.5 × 950.25 = 1173083.625.
    expect(exportOf({ exchangeRate: 950.25 }).header.otherCurrency).toEqual({
      currency: 'PESO CL',
      exchangeRate: 950.25,
      exemptAmount: 1173084,
      totalAmount: 1173084,
    })
    expect(exportOf({ exchangeRate: 950.123456 }).header.otherCurrency?.exchangeRate).toBe(950.1235)
  })

  test.each([0, -1, 1_000_000, Number.NaN])('an exchange rate of %p is refused', (exchangeRate) => {
    expectError(() => exportOf({ exchangeRate }), 'INVALID_AMOUNT', { field: 'exchangeRate' })
  })

  test('a line is its quantity by its price to four decimals, and the share of a percent has the same four', () => {
    const doc = exportOf({
      items: [
        { name: 'Vino', quantity: 3, unit: 'BOT', unitPrice: 1234.565, surchargePercent: 3 },
        { name: 'Pisco', quantity: 1 / 3, unit: 'BOT', unitPrice: 100, discountPercent: 10 },
        { name: 'Flete interno', quantity: 1, unit: 'U', amount: 10.123456 },
        { name: 'Queso', quantity: 2, unit: 'KN', unitPrice: 50, discountPercent: 10 },
      ],
    })
    expect(
      doc.items.map(({ amount, discountAmount, surchargeAmount }) => ({ amount, discountAmount, surchargeAmount })),
    ).toEqual([
      // 3 × 1234.565 = 3703.695, and its 3 % is 111.11085: 111.1109 in the amount, and no `RecargoMonto`.
      { amount: 3814.8059, discountAmount: undefined, surchargeAmount: undefined },
      // 0.333333 × 100 = 33.3333, and its 10 % is 3.33333: 3.3333 in the amount, and no `DescuentoMonto`.
      { amount: 30, discountAmount: undefined, surchargeAmount: undefined },
      { amount: 10.1235, discountAmount: undefined, surchargeAmount: undefined },
      // A share that is a whole number is written: 10 % of 100.
      { amount: 90, discountAmount: 10, surchargeAmount: undefined },
    ])
    expect(doc.header.totals).toEqual({ exemptAmount: 3944.9294, totalAmount: 3944.9294 })
  })

  test('a share with decimals is written as its percent alone, which the format admits on an export document', () => {
    // Formato DTE 2.5, fields 30 and 34 of the detail: the amount of a percent is optional on the three export
    // documents, and its element holds whole numbers only. A service of 94 with 10 % on the line is 103.4.
    const doc = exportOf({
      items: [{ name: 'Asesoría', quantity: 1, unit: 'U', unitPrice: 94, surchargePercent: 10 }],
    })
    expect(doc.items[0]).toMatchObject({ unitPrice: 94, surchargePercent: 10, amount: 103.4 })
    expect(doc.items[0].surchargeAmount).toBeUndefined()
    expect(doc.header.totals).toEqual({ exemptAmount: 103.4, totalAmount: 103.4 })
    const xml = buildDocumentXml(doc)
    expect(xml).toContain('<PrcItem>94</PrcItem><RecargoPct>10</RecargoPct><MontoItem>103.4</MontoItem>')
    expect(xml).not.toContain('RecargoMonto')
    // The format asks a percent for its amount (field 34): the caller is told it went without one.
    expect(doc.warnings).toEqual([{ formatField: 34, field: 'items[0].surchargePercent' }, withoutPesos])
  })

  // `DescuentoMonto` and `RecargoMonto` hold whole numbers only. A line may ask for the share of its percent as one,
  // written beside the percent as the same fields say ("Si va el descuento en %, debe ir el monto correspondiente"),
  // with the line's amount worked out with it: 5 % of 1036 by 194 is 10049.2, written 10049.
  test('with wholeShares the share of a percent is a whole number, written as its amount, and the line follows it', () => {
    const goods = { name: 'Ciruelas', quantity: 1036, unit: 'KN', unitPrice: 194, discountPercent: 5 }
    const whole = exportOf({ items: [{ ...goods, wholeShares: true }] })
    expect(whole.items[0]).toMatchObject({ discountPercent: 5, discountAmount: 10049, amount: 190935 })
    expect(whole.warnings).toEqual([withoutPesos])
    expect(buildDocumentXml(whole)).toContain(
      '<DescuentoPct>5</DescuentoPct><DescuentoMonto>10049</DescuentoMonto><MontoItem>190935</MontoItem>',
    )
    const exact = exportOf({ items: [goods] })
    expect(exact.items[0]).toMatchObject({ discountPercent: 5, amount: 190934.8 })
    expect(exact.items[0].discountAmount).toBeUndefined()
    // A surcharge too: 10 % of 94 is 9.4, written 9.
    const service = exportOf({
      items: [{ name: 'Asesoría', quantity: 1, unit: 'U', unitPrice: 94, surchargePercent: 10, wholeShares: true }],
    })
    expect(service.items[0]).toMatchObject({ surchargeAmount: 9, amount: 103 })
    // A share that rounds to none is still refused: the percent would be written with no amount.
    expectError(
      () =>
        exportOf({
          items: [{ name: 'Clip', quantity: 1, unit: 'U', unitPrice: 4, discountPercent: 10, wholeShares: true }],
        }),
      'INVALID_AMOUNT',
      { field: 'items[0].discountPercent' },
    )
  })

  test('each percent written without its amount is listed in the warnings, and one written with it is not', () => {
    const doc = exportOf({
      items: [
        // 10 % of 100 is a whole 10, written; 3.3 % of 100 is 3.3, left to its percent.
        { name: 'Queso', quantity: 2, unit: 'KN', unitPrice: 50, discountPercent: 10, surchargePercent: 3.3 },
        // 5 % of 25 is 1.25, left to its percent.
        { name: 'Vino', quantity: 1, unit: 'BOT', unitPrice: 25, discountPercent: 5 },
        { name: 'Pisco', quantity: 1, unit: 'BOT', unitPrice: 40 },
      ],
    })
    expect(
      doc.items.map(({ discountAmount, surchargeAmount, amount }) => [discountAmount, surchargeAmount, amount]),
    ).toEqual([
      [10, undefined, 93.3],
      [undefined, undefined, 23.75],
      [undefined, undefined, 40],
    ])
    expect(doc.warnings).toEqual([
      { formatField: 34, field: 'items[0].surchargePercent' },
      { formatField: 30, field: 'items[1].discountPercent' },
      withoutPesos,
    ])
    const whole = exportOf({ items: [{ name: 'Queso', quantity: 2, unit: 'KN', unitPrice: 50, discountPercent: 10 }] })
    expect(whole.warnings).toEqual([withoutPesos])
  })

  test.each<[string, LineItemInput]>([
    ['a negative amount', { name: 'Ajuste', quantity: 1, unit: 'U', amount: -1 }],
    ['an amount past 14 digits', { name: 'Ajuste', quantity: 1, unit: 'U', amount: 1e14 }],
    ['a quantity by a price past 14 digits', { name: 'Granel', quantity: 1_000_000, unit: 'KN', unitPrice: 1e8 }],
    ['a discount above the line', { name: 'Granel', quantity: 1, unit: 'KN', unitPrice: 10, discountPercent: 200 }],
  ])('%s is refused: MontoItem is a decimal from zero up', (_label, item) => {
    expectError(() => exportOf({ items: [item] }), 'INVALID_AMOUNT', { field: 'items[0].amount' })
  })

  test('an amount of a number too large to be written in digits is refused', () => {
    const item = { name: 'Ajuste', quantity: 1, unit: 'U', amount: 1e21 }
    expectError(() => exportOf({ items: [item] }), 'INVALID_AMOUNT', { field: 'items[0].amount' })
  })

  test('so is a base with more digits than a number holds, on the line amount', () => {
    const item = { name: 'Uva de mesa', quantity: 123456789, unit: 'KN', unitPrice: 123456789 }
    expectError(() => exportOf({ items: [item] }), 'INVALID_AMOUNT', {
      field: 'items[0].amount',
      value: '15241578750190521.0000',
    })
  })

  // Formato DTE 2.5, field 38 of the detail, on an export credit note as on a 61: every line of one that corrects a
  // text is zero.
  test('every line of an export credit note that corrects a text is zero, and so are its totals', () => {
    const correction = { documentType: 110, folio: 1, date: '2026-11-10', code: 2 as const }
    const priced = { name: 'Uva de mesa', quantity: 100, unit: 'KN', unitPrice: 12.345 }
    const doc = note(112, { items: [priced], references: [correction] })
    expect(doc.items[0]).toMatchObject({ unitPrice: 12.345, amount: 0 })
    expect(doc.header.totals).toMatchObject({ totalAmount: 0 })
    expectError(() => note(112, { references: [correction] }), 'TOTAL_MISMATCH', {
      field: 'items[0].amount',
      expected: 0,
      actual: 10.5,
    })
    expect(note(111, { items: [priced], references: [correction] }).items[0].amount).toBe(1234.5)
  })

  test.each<[111 | 112, 1 | 2]>([
    [112, 1],
    [112, 2],
    [111, 1],
  ])('a %s with a reference of code %s and another is refused on the other', (type, code) => {
    const references = [
      { documentType: 110, folio: 1, date: '2026-11-10', code },
      { documentType: 110, folio: 2, date: '2026-11-10', code: 3 as const },
    ]
    expectError(() => note(type, { references }), 'INVALID_OPTION', { field: 'references[1]' })
  })

  test('a quantity at or below zero is refused on an export line too', () => {
    expectError(() => exportOf({ items: [{ ...line, quantity: 0 }] }), 'INVALID_AMOUNT', { field: 'items[0].quantity' })
  })

  // An export line's amount is written with four decimals, so a given one is compared as it is written.
  test.each([
    [0.00001, undefined],
    [0.00005, 0.0001],
    [1e15, 1e15],
  ])(
    'a given amount of %p on a line of an export credit note that corrects a text is compared as %p',
    (amount, actual) => {
      const correction = { documentType: 110, folio: 1, date: '2026-11-10', code: 2 as const }
      const items = [{ name: 'Uva de mesa', quantity: 100, unit: 'KN', unitPrice: 12.345, amount }]
      if (actual === undefined) expect(note(112, { items, references: [correction] }).items[0].amount).toBe(0)
      else
        expectError(() => note(112, { items, references: [correction] }), 'TOTAL_MISMATCH', {
          field: 'items[0].amount',
          expected: 0,
          actual,
        })
    },
  )

  // Formato DTE 2.5, field 38 of the detail, as on any other type: a given amount is the one the price gives, to the
  // four decimals the schema holds, and a zero is no exception.
  test('a given amount on a priced line is the quantity by the price, or it is refused', () => {
    const priced = { name: 'Uva de mesa', quantity: 100, unit: 'KN', unitPrice: 12.345 }
    expect(exportOf({ items: [{ ...priced, amount: 1234.50001 }] }).items[0].amount).toBe(1234.5)
    for (const amount of [1234.6, 0])
      expectError(() => exportOf({ items: [{ ...priced, amount }] }), 'TOTAL_MISMATCH', {
        field: 'items[0].amount',
        expected: 1234.5,
        actual: amount,
      })
  })

  // 150 000 000 000 guaranies and 120 000 000 000 pesos are exports of some twenty and some hundred million dollars.
  test.each([
    ['eleven digits and four decimals', 99999999999.9999],
    ['a whole amount of twelve digits', 150_000_000_000],
    ['twelve digits and a decimal', 123_456_789_012.5],
    ['the largest whole amount of the schema', 99_999_999_999_999],
  ])('an amount of %s is written as it is given, up to what the schema admits', (_label, amount) => {
    const doc = exportOf({ items: [{ name: 'Granel', quantity: 1, unit: 'KN', amount }] })
    expect(doc.items[0].amount).toBe(amount)
    expect(doc.header.totals).toEqual({ exemptAmount: amount, totalAmount: amount })
    expectError(() => exportOf({ totals: { totalAmount: 1e14 } }), 'INVALID_AMOUNT', { field: 'totals.totalAmount' })
  })

  test('an amount worked out with more digits than a number holds is refused, and not written as another', () => {
    // 1 000 001 by 3 000 000.0001 is 3 000 003 000 100.0001, and the nearest number is 3 000 003 000 100.
    const line = { name: 'Granel', quantity: 1_000_001, unit: 'KN', unitPrice: 3_000_000.0001 }
    expectError(() => exportOf({ items: [line] }), 'INVALID_AMOUNT', { value: '3000003000100.0001' })
    // Two amounts a number holds, and a sum it does not.
    const lines = [
      { name: 'Granel', quantity: 1, unit: 'KN', amount: 3_000_003_000_100 },
      { name: 'Ajuste', quantity: 1, unit: 'U', amount: 0.0001 },
    ]
    expectError(() => exportOf({ items: lines }), 'INVALID_AMOUNT', { value: '3000003000100.0001' })
  })

  test.each<[string, LineItemInput, string]>([
    [
      'a discount',
      { name: 'Muestra', quantity: 1, unit: 'U', unitPrice: 0.0004, discountPercent: 10 },
      'discountPercent',
    ],
    [
      'a surcharge',
      { name: 'Muestra', quantity: 1, unit: 'U', unitPrice: 0.0004, surchargePercent: 10 },
      'surchargePercent',
    ],
    [
      'a discount on a line with an amount and no price',
      { name: 'Ajuste', quantity: 1, unit: 'U', amount: 100, discountPercent: 5 },
      'discountPercent',
    ],
  ])('%s in percent whose share is zero is refused: a percent that changes nothing', (_label, item, field) => {
    // The share of a percent has the four decimals of the line's amount: 10 % of 0.0004 is none of them, and so is any
    // percent of a line with no price.
    expectError(() => exportOf({ items: [item] }), 'INVALID_AMOUNT', { field: `items[0].${field}` })
  })

  test('an adjustment given as an amount carries it in pesos too, when the document brings its exchange rate', () => {
    // Formato DTE 2.5, field 6 of the global discounts and surcharges: `ValorDROtrMnda`, required on the three export
    // documents, "aplica en montos de desctos. o recargos".
    const globalAdjustments = [
      { kind: 'surcharge', valueType: 'amount', value: 150.25, description: 'Flete', exemptIndicator: 1 },
      { kind: 'discount', valueType: 'percent', value: 3.33, exemptIndicator: 1 },
    ] as const
    const priced = exportOf({ globalAdjustments, exchangeRate: 950.5 })
    // 150.25 × 950.5 = 142812.625, a whole 142813.
    expect(priced.globalAdjustments.map((adjustment) => adjustment.otherCurrencyValue)).toEqual([142813, undefined])
    const xml = buildDocumentXml(priced)
    expect(xml).toContain('<ValorDR>150.25</ValorDR><ValorDROtrMnda>142813</ValorDROtrMnda><IndExeDR>1</IndExeDR>')
    expect(xml).toContain('<ValorDR>3.33</ValorDR><IndExeDR>1</IndExeDR>')
    expect(fromSiiDocument(toSiiDocument(priced)).globalAdjustments).toEqual(priced.globalAdjustments)
    // Without the rate there is no other currency to write it in.
    const bare = exportOf({ globalAdjustments })
    expect(bare.globalAdjustments.every((adjustment) => adjustment.otherCurrencyValue === undefined)).toBe(true)
    expect(buildDocumentXml(bare)).not.toContain('ValorDROtrMnda')
  })

  test('the global adjustments apply to the exempt amount, in order', () => {
    const doc = exportOf({
      globalAdjustments: [
        { kind: 'surcharge', valueType: 'amount', value: 150.25, description: 'Flete', exemptIndicator: 1 },
        { kind: 'discount', valueType: 'percent', value: 3.33, exemptIndicator: 1 },
      ],
    })
    // 1234.5 + 150.25 = 1384.75; its 3.33 % is 46.112175, 46.1122 to four decimals.
    expect(doc.header.totals).toEqual({ exemptAmount: 1338.6378, totalAmount: 1338.6378 })
    expectError(
      () =>
        exportOf({ globalAdjustments: [{ kind: 'discount', valueType: 'amount', value: 2000, exemptIndicator: 1 }] }),
      'INVALID_AMOUNT',
      { field: 'totals.exemptAmount' },
    )
  })

  test('non-billable lines are not totalled: Exportaciones has no MontoNF', () => {
    const doc = exportOf({ items: [line, { ...line, name: 'Muestra', exemptIndicator: 2 }, { ...line, exempt: true }] })
    expect(doc.items.map((item) => item.exemptIndicator)).toEqual([undefined, 2, 1])
    expect(doc.header.totals).toEqual({ exemptAmount: 2469, totalAmount: 2469 })
  })

  test('an export without payment (FmaPagExp 21) has a total of zero', () => {
    expect(exportOf({ options: { exportPaymentTerms: '21' } }).header.totals).toEqual({
      exemptAmount: 1234.5,
      totalAmount: 0,
    })
    expect(exportOf({ options: { exportPaymentTerms: '2' } }).header.options).toEqual({ exportPaymentTerms: '2' })
  })

  test('totals given by the caller are checked: four decimals, from zero up, and a total that is the exempt amount', () => {
    expect(exportOf({ totals: { exemptAmount: 99.5, totalAmount: 99.5 } }).header.totals).toEqual({
      exemptAmount: 99.5,
      totalAmount: 99.5,
    })
    expect(exportOf({ totals: { totalAmount: 0 } }).header.totals).toEqual({ totalAmount: 0 })
    expect(exportOf({ totals: { totalAmount: 0 }, exchangeRate: 950 }).header.otherCurrency).toEqual({
      currency: 'PESO CL',
      exchangeRate: 950,
      exemptAmount: 0,
      totalAmount: 0,
    })
    expectError(() => exportOf({ totals: { exemptAmount: 99.5, totalAmount: 100 } }), 'TOTAL_MISMATCH', {
      field: 'totals.totalAmount',
      expected: 99.5,
      actual: 100,
    })
    expectError(
      () => exportOf({ options: { exportPaymentTerms: '21' }, totals: { exemptAmount: 5, totalAmount: 5 } }),
      'TOTAL_MISMATCH',
      { expected: 0, actual: 5 },
    )
    expectError(() => exportOf({ totals: { exemptAmount: 1.00001, totalAmount: 1.00001 } }), 'INVALID_AMOUNT', {
      field: 'totals.exemptAmount',
    })
    expectError(() => exportOf({ totals: { exemptAmount: 1, totalAmount: -1 } }), 'INVALID_AMOUNT', {
      field: 'totals.totalAmount',
    })
    expectError(() => exportOf({ totals: { totalAmount: 1e14 } }), 'INVALID_AMOUNT', { field: 'totals.totalAmount' })
  })

  test.each<[string, Partial<DocumentInput>]>([
    ['pricesIncludeVat', { pricesIncludeVat: true }],
    ['withholdVat', { withholdVat: true }],
    ['commissions', { commissions: [{ kind: 'commission', description: 'Comisión', netValue: 10 }] }],
    ['options.noDebitReduction', { options: { noDebitReduction: 1 } }],
    ['options.transferType', { options: { transferType: 9 } }],
    ['options.printFormat', { options: { printFormat: 'T' } }],
    ['options.grossAmounts', { options: { grossAmounts: 1 } }],
    ['options.purchaseTransactionType', { options: { purchaseTransactionType: 1 } }],
    ['options.saleTransactionType', { options: { saleTransactionType: 1 } }],
    ['options.netAmountsIndicator', { options: { netAmountsIndicator: 2 } }],
    ['options.serviceIndicator', { options: { serviceIndicator: 1 } }],
    ['options.serviceIndicator', { options: { serviceIndicator: 2 } }],
    ['options.exportPaymentTerms', { options: { exportPaymentTerms: 'A1' } }],
    ['options.exportPaymentTerms', { options: { exportPaymentTerms: '100' } }],
    ['options.exportPaymentTerms', { options: { exportPaymentTerms: '00' } }],
    ['totals.netAmount', { totals: { netAmount: 10, exemptAmount: 0, totalAmount: 10 } }],
    ['totals.vatRate', { totals: { vatRate: 19, totalAmount: 0 } }],
    ['totals.vatAmount', { totals: { vatAmount: 0, totalAmount: 0 } }],
    ['totals.withholdings', { totals: { withholdings: [{ taxCode: 15, rate: 19, amount: 1 }], totalAmount: 0 } }],
    ['totals.commissions', { totals: { commissions: { netValue: 1 }, totalAmount: 0 } }],
    ['totals.nonBillableAmount', { totals: { nonBillableAmount: 1, totalAmount: 0 } }],
    ['totals.periodAmount', { totals: { periodAmount: 0, totalAmount: 0 } }],
    ['totals.amountDue', { totals: { amountDue: 0, totalAmount: 0 } }],
    ['transport.trailerLicensePlate', { transport: { trailerLicensePlate: 'JK1234', customs } }],
    ['transport.departureDate', { transport: { departureDate: '2026-11-15', customs } }],
    ['transport.departureTime', { transport: { departureTime: '08:30', customs } }],
    ['transport.arrivalDate', { transport: { arrivalDate: '2026-11-16', customs } }],
    ['items[0].withholdingAgent', { items: [{ ...line, withholdingAgent: {} }] }],
    ['items[0].additionalTaxCodes', { items: [{ ...line, additionalTaxCodes: [27] }] }],
    [
      'globalAdjustments[0].exemptIndicator',
      { globalAdjustments: [{ kind: 'discount', valueType: 'amount', value: 1 }] },
    ],
    [
      'globalAdjustments[0].exemptIndicator',
      { globalAdjustments: [{ kind: 'discount', valueType: 'amount', value: 1, exemptIndicator: 2 }] },
    ],
    ['currency', { currency: 'DOLLAR' as Currency }],
    ['receiver.rut', { receiver: { ...foreign, rut: RECEIVER_RUT } }],
    ['items[0].settledDocumentType', { items: [{ ...line, settledDocumentType: '33' }] }],
    [
      'transport.customs.packages',
      {
        transport: {
          customs: {
            ...customs,
            totalPackages: 11,
            packages: Array.from({ length: 11 }, () => ({ code: 13, count: 1 })),
          },
        },
      },
    ],
    ['transport.customs.saleModality', { transport: { customs: { ...customs, saleModality: 100 } } }],
    ['transport.customs.saleClause', { transport: { customs: { ...customs, saleClause: 0 } } }],
    ['transport.customs.transportRoute', { transport: { customs: { ...customs, transportRoute: 1.5 } } }],
    ['transport.customs.loadingPort', { transport: { customs: { ...customs, loadingPort: 10000 } } }],
    ['transport.customs.receiverCountry', { transport: { customs: { ...customs, receiverCountry: 1000 } } }],
    [
      'transport.customs.packages[0].code',
      { transport: { customs: { ...customs, totalPackages: 1, packages: [{ code: 1000 }] } } },
    ],
  ])('%s is refused: Exportaciones does not declare or admit what it writes', (field, overrides) => {
    expectError(() => exportOf(overrides), 'INVALID_OPTION', { field })
  })

  test.each<[string, Partial<DocumentInput>]>([
    ['currency', { currency: undefined }],
    ['receiver.city', { receiver: { ...foreign, city: undefined } }],
    ['receiver.address', { receiver: { ...foreign, address: undefined } }],
    ['options.paymentTermsNote', { options: { paymentTermsCode: 'FRF' } }],
    ['transport.customs.receiverCountry', { transport: undefined }],
    ['transport.customs.receiverCountry', { transport: { customs: { ...customs, receiverCountry: undefined } } }],
    ['transport.customs.saleModality', { transport: { customs: { ...customs, saleModality: undefined } } }],
    ['transport.customs.saleClause', { transport: { customs: { ...customs, saleClause: undefined } } }],
    ['transport.customs.saleClauseTotal', { transport: { customs: { ...customs, saleClauseTotal: undefined } } }],
    ['transport.customs.transportRoute', { transport: { customs: { ...customs, transportRoute: undefined } } }],
    ['transport.customs.tareUnit', { transport: { customs: { ...customs, tare: 100 } } }],
    ['transport.customs.grossWeightUnit', { transport: { customs: { ...customs, grossWeight: 100.5 } } }],
    ['transport.customs.netWeightUnit', { transport: { customs: { ...customs, netWeight: 90.25 } } }],
    ['transport.customs.totalPackages', { transport: { customs: { ...customs, packages: [{ code: 13, count: 2 }] } } }],
    // Field 15 of the header: the settlement date, when the export is paid in advance (`FmaPagExp` 32, ANTICIPO).
    ['options.settlementDate', { options: { exportPaymentTerms: '32' } }],
    // Field 98: the marks of a package that is not a container.
    [
      'transport.customs.packages[0].marks',
      { transport: { customs: { ...customs, totalPackages: 2, packages: [{ code: 80, count: 2 }] } } },
    ],
    [
      'transport.customs.packages[1].marks',
      {
        transport: {
          customs: {
            ...customs,
            totalPackages: 2,
            packages: [
              { code: 74, count: 1, containerId: 'MSCU1234567' },
              { code: 22, count: 1, marks: ' ' },
            ],
          },
        },
      },
    ],
    [
      'transport.customs.packages[0].marks',
      { transport: { customs: { ...customs, totalPackages: 1, packages: [{ count: 1 }] } } },
    ],
    ['items[0].quantity', { items: [{ name: 'Granel', unit: 'KN', amount: 10 }] }],
    ['items[0].unit', { items: [{ name: 'Granel', quantity: 1, unitPrice: 10 }] }],
  ])('%s is required on an export invoice', (field, overrides) => {
    expectError(() => exportOf(overrides), 'MISSING_FIELD', { field })
  })

  test.each([
    [3, 'transport.customs.transportRoute'],
    [4, undefined],
    [5, 'transport.customs.transportRoute'],
    [6, 'items[0].quantity'],
  ] as const)('service indicator %p excuses what Formato DTE 2.5 says it excuses', (serviceIndicator, required) => {
    const bare = {
      transport: { customs: { receiverCountry: 225 } },
      items: [{ name: 'Servicio', amount: 100 }],
      options: { serviceIndicator },
    }
    if (required === undefined) expect(exportOf(bare).header.totals.totalAmount).toBe(100)
    else expectError(() => exportOf(bare), 'MISSING_FIELD', { field: required })
  })

  test('an export paid in advance carries its settlement date, and any other payment asks for none', () => {
    const paid = exportOf({ options: { exportPaymentTerms: '32', settlementDate: '2026-11-10' } })
    expect(paid.header.options).toEqual({ exportPaymentTerms: '32', settlementDate: '2026-11-10' })
    expect(toSiiDocument(paid).Encabezado.IdDoc).toMatchObject({ FmaPagExp: '32', FchCancel: '2026-11-10' })
    // Only the payment the customs table calls ANTICIPO: a mix of advance and collection is another code.
    for (const terms of ['1', '11', '50', '70'])
      expect(exportOf({ options: { exportPaymentTerms: terms } }).header.options).toEqual({ exportPaymentTerms: terms })
    // And only the invoice: the format asks it of no note.
    expect(note(112, { options: { exportPaymentTerms: '32' } }).header.options).toEqual({ exportPaymentTerms: '32' })
    expect(note(111, { options: { exportPaymentTerms: '32' } }).header.options).toEqual({ exportPaymentTerms: '32' })
  })

  test('a container needs no marks, and neither does a package of an export note', () => {
    const packed = (packages: readonly PackageType[]) =>
      exportOf({ transport: { customs: { ...customs, totalPackages: packages.length, packages } } })
    for (const code of [73, 74, 75, 76, 78])
      expect(packed([{ code, count: 1, containerId: 'MSCU1234567' }]).header.transport?.customs?.packages).toEqual([
        { code, count: 1, containerId: 'MSCU1234567' },
      ])
    // 77 is a tank that is no container, by the words of the table itself.
    expectError(() => packed([{ code: 77, count: 1 }]), 'MISSING_FIELD', {
      field: 'transport.customs.packages[0].marks',
    })
    expect(packed([{ code: 80, count: 4, marks: 'S/M' }]).header.transport?.customs?.packages).toEqual([
      { code: 80, count: 4, marks: 'S/M' },
    ])
    expect(
      note(112, { transport: { customs: { totalPackages: 1, packages: [{ code: 80, count: 1 }] } } }).header.transport,
    ).toEqual({ customs: { totalPackages: 1, packages: [{ code: 80, count: 1 }] } })
  })

  test('service indicator 6 is excused of nothing: the sale clause is asked for too', () => {
    expectError(
      () => exportOf({ transport: { customs: { receiverCountry: 225 } }, options: { serviceIndicator: 6 } }),
      'MISSING_FIELD',
      { field: 'transport.customs.saleModality' },
    )
    expect(exportOf({ options: { serviceIndicator: 6 } }).header.options).toEqual({ serviceIndicator: 6 })
  })

  test.each([111, 112] as const)(
    'an export note (%p) asks for none of it, and its commune is not asked either',
    (type) => {
      const doc = note(type)
      expect(doc.header.totals).toEqual({ exemptAmount: 10.5, totalAmount: 10.5 })
      expect(doc.header.receiver.commune).toBeUndefined()
      expect(note(type, { transport: { customs: { totalPackages: 1 } } }).header.transport).toEqual({
        customs: { totalPackages: 1 },
      })
      expectError(() => note(type, { transport: { customs: { packages: [{ code: 13 }] } } }), 'MISSING_FIELD', {
        field: 'transport.customs.totalPackages',
      })
      expectError(() => note(type, { options: { paymentTermsCode: 'FRF' } }), 'MISSING_FIELD', {
        field: 'options.paymentTermsNote',
      })
    },
  )

  test('the customs area is normalized: codes, counts, weights to two decimals, amounts to four, texts and the RUT', () => {
    const doc = exportOf({
      transport: {
        licensePlate: 'ABCD12',
        customs: {
          ...customs,
          saleClauseTotal: 1234.567,
          transportName: '  MV Pacific Star ',
          carrierRut: '12.345.678-5',
          carrierName: 'Naviera del Sur',
          carrierAdditionalId: 'NV-1',
          booking: 'BK-1',
          operator: 'OP-1',
          loadingPort: 906,
          loadingPortAdditionalId: 'SAI',
          unloadingPort: 211,
          unloadingPortAdditionalId: 'MIA',
          tare: 2200,
          tareUnit: 6,
          grossWeight: 18450.756,
          grossWeightUnit: 6,
          netWeight: 16250.5,
          netWeightUnit: 6,
          totalItems: 1,
          totalPackages: 1,
          packages: [
            { code: 75, count: 1, marks: 'CONT 1', containerId: 'MSCU1234565', seal: 'SL-1', sealIssuer: 'Aduana' },
          ],
          freight: 1250.123456,
          insurance: 75.5,
          destinationCountry: 225,
        },
      },
    })
    expect(doc.header.transport).toEqual({
      licensePlate: 'ABCD12',
      customs: {
        ...customs,
        saleClauseTotal: 1234.57,
        transportName: 'MV Pacific Star',
        carrierRut: RECEIVER_RUT,
        carrierName: 'Naviera del Sur',
        carrierAdditionalId: 'NV-1',
        booking: 'BK-1',
        operator: 'OP-1',
        loadingPort: 906,
        loadingPortAdditionalId: 'SAI',
        unloadingPort: 211,
        unloadingPortAdditionalId: 'MIA',
        tare: 2200,
        tareUnit: 6,
        grossWeight: 18450.76,
        grossWeightUnit: 6,
        netWeight: 16250.5,
        netWeightUnit: 6,
        totalItems: 1,
        totalPackages: 1,
        packages: [
          { code: 75, count: 1, marks: 'CONT 1', containerId: 'MSCU1234565', seal: 'SL-1', sealIssuer: 'Aduana' },
        ],
        freight: 1250.1235,
        insurance: 75.5,
        destinationCountry: 225,
      },
    })
  })

  test.each([
    ['freight', 0],
    ['insurance', -1],
    ['saleClauseTotal', 0.001],
    ['grossWeight', 100_000_000],
  ] as const)('a %s of %p is refused', (field, value) => {
    expectError(() => exportOf({ transport: { customs: { ...customs, [field]: value } } }), 'INVALID_AMOUNT', {
      field: `transport.customs.${field}`,
    })
  })

  test('the issuer, the foreign receiver and a reference carry the identifiers only Exportaciones declares', () => {
    const doc = exportOf({
      issuer: { ...issuer, additionalBranchCode: ' CL-01 ', additionalId: 'EXP-7' },
      receiver: {
        ...foreign,
        commune: 'Florida',
        foreign: { id: '59-1234567', nationality: '225', additionalId: 'VAT-1' },
      },
      references: [{ documentType: 807, folio: '123', date: '2026-11-10', otherAdditionalId: 'DUS-1' }],
    })
    expect(doc.header.issuer).toMatchObject({ additionalBranchCode: 'CL-01', additionalId: 'EXP-7' })
    expect(doc.header.receiver).toMatchObject({
      commune: 'Florida',
      foreign: { id: '59-1234567', nationality: '225', additionalId: 'VAT-1' },
    })
    expect(doc.references[0].otherAdditionalId).toBe('DUS-1')
    expect(exportOf({ receiver: { ...foreign, foreign: { id: ' ' } } }).header.receiver.foreign).toBeUndefined()
    expectError(() => exportOf({ receiver: { ...foreign, foreign: { nationality: 'USA1' } } }), 'FIELD_TOO_LONG', {
      field: 'Nacionalidad',
    })
  })

  // The issuer's additional identifier and the customs area, which `Documento` declares too, are written on an invoice
  // and told (tests/export-guide-customs.test.ts).
  test.each<[string, Partial<DocumentInput>]>([
    ['currency', { currency: 'DOLAR USA' }],
    ['exchangeRate', { exchangeRate: 950 }],
    ['issuer.additionalBranchCode', { issuer: { ...issuer, additionalBranchCode: 'CL-01' } }],
    ['receiver.foreign', { receiver: { ...receiver, foreign: {} } }],
    [
      'references[0].otherAdditionalId',
      { references: [{ documentType: 33, folio: 1, date: '2026-11-10', otherAdditionalId: 'X' }] },
    ],
    ['options.serviceIndicator', { options: { serviceIndicator: 5 } }],
    ['options.serviceIndicator', { options: { serviceIndicator: 6 } }],
  ])('%s is refused on an invoice: only Exportaciones declares or admits it', (field, overrides) => {
    expectError(() => createDocument({ type: 33, folio: 1, issuer, receiver, items, ...overrides }), 'INVALID_OPTION', {
      field,
    })
  })

  test('a receipt refuses them too', () => {
    expectError(() => createDocument({ type: 39, folio: 1, issuer, items, currency: 'EURO' }), 'INVALID_OPTION', {
      field: 'currency',
    })
  })

  test('it admits 60 lines', () => {
    expect(exportOf({ items: Array.from({ length: 60 }, () => line) }).items).toHaveLength(60)
    expectError(() => exportOf({ items: Array.from({ length: 61 }, () => line) }), 'INVALID_OPTION', { field: 'items' })
  })

  // Formato DTE 2.5 leaves `OtraMoneda` optional on the three export documents; in the field, the SII has rejected one
  // that came without it.
  test.each([110, 111, 112] as const)(
    'a %p without an exchange rate is built as before and listed in the warnings',
    (type) => {
      const doc = type === 110 ? exportOf() : note(type)
      expect(doc.header.otherCurrency).toBeUndefined()
      expect(doc.warnings).toEqual([withoutPesos])
      const inPesos = type === 110 ? exportOf({ exchangeRate: 950 }) : note(type, { exchangeRate: 950 })
      expect(inPesos.warnings).toBeUndefined()
    },
  )
})

// `DTE_v10.xsd` declares `Referencia` from none to 40 under `Documento`, `Liquidacion` and `Exportaciones`, and
// `EnvioBOLETA_v11.xsd` the same 40 under a receipt's own `Documento`.
describe('the references a document admits', () => {
  const invoice = (overrides: Partial<DocumentInput> = {}) =>
    createDocument({ type: 33, folio: 1, issueDate: '2026-11-15', issuer, receiver, items, ...overrides })
  const cited = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ documentType: 52, folio: index + 1, date: '2026-11-01' }))

  test('an invoice admits 40 references and refuses a 41st', () => {
    expect(invoice({ references: cited(40) }).references).toHaveLength(40)
    expectError(() => invoice({ references: cited(41) }), 'INVALID_OPTION', { field: 'references' })
  })

  test('a settlement invoice and an export document hold to the same 40', () => {
    const settlement: Partial<DocumentInput> = {
      type: 43,
      items: [{ name: 'Venta liquidada', unitPrice: 10000, settledDocumentType: '33' }],
    }
    expect(invoice({ ...settlement, references: cited(40) }).references).toHaveLength(40)
    expectError(() => invoice({ ...settlement, references: cited(41) }), 'INVALID_OPTION', { field: 'references' })
    const exported: Partial<DocumentInput> = {
      type: 111,
      receiver: { rut: FOREIGN_RECEIVER_RUT, businessName: 'Andes Trading LLC', address: '1200 Harbor Blvd' },
      currency: 'DOLAR USA',
      items: [{ name: 'Diferencia', amount: 10.5 }],
      exchangeRate: 950,
    }
    expect(invoice({ ...exported, references: cited(40) }).references).toHaveLength(40)
    expectError(() => invoice({ ...exported, references: cited(41) }), 'INVALID_OPTION', { field: 'references' })
  })

  test('a receipt admits 40 references of its own and refuses a 41st', () => {
    const own = (count: number) => Array.from({ length: count }, (_, index) => ({ code: 'CAJA', reason: `R${index}` }))
    const receipt = (count: number) =>
      createDocument({
        type: 39,
        folio: 1,
        issueDate: '2026-11-15',
        issuer,
        items: [{ name: 'Café', unitPrice: 1500 }],
        pricesIncludeVat: true,
        receiptReferences: own(count),
      })
    expect(receipt(40).receiptReferences).toHaveLength(40)
    expectError(() => receipt(41), 'INVALID_OPTION', { field: 'receiptReferences' })
  })

  // Formato DTE 2.5, page 46, field 4 of the references (`FolioRef`): "Debe ser cero sólo si el documento tiene
  // encendido el Indicador de referencia global".
  test('a global reference with a folio other than zero is built and listed in the warnings', () => {
    const global = (folio: number | string) =>
      invoice({ references: [{ documentType: 52, folio, date: '2026-11-01', global: true }] })
    const doc = global(5)
    expect(doc.references[0]).toMatchObject({ global: true, folio: '5' })
    expect(doc.warnings).toEqual([{ rule: 'globalReferenceFolio', field: 'references[0].folio' }])
    expect(global(0).warnings).toBeUndefined()
    expect(global('0').warnings).toBeUndefined()
    // A folio of zeros alone is zero however many it holds; one with another digit among them is not.
    expect(global('000').warnings).toBeUndefined()
    expect(global('010').warnings).toEqual([{ rule: 'globalReferenceFolio', field: 'references[0].folio' }])
    expect(invoice({ references: cited(2) }).warnings).toBeUndefined()
  })
})

// The SII's instructions for the dispatch-guide test set: "cuando una Guía de Despacho Electrónica señala un Traslado
// Interno, los datos del receptor deben coincidir con los del emisor".
describe('the receiver of an internal transfer', () => {
  const guide = (transferType: 1 | 5, rut: string) =>
    createDocument({
      type: 52,
      folio: 1,
      issueDate: '2026-11-15',
      issuer,
      receiver: { ...receiver, rut },
      items: [{ name: 'Pallet', quantity: 2, unit: 'UN', unitPrice: 1000 }],
      options: { transferType },
    })

  test('an internal transfer to another RUT is built and listed in the warnings', () => {
    const doc = guide(5, RECEIVER_RUT)
    expect(doc.header.receiver.rut).toBe(RECEIVER_RUT)
    expect(doc.warnings).toEqual([{ rule: 'internalTransferReceiver', field: 'receiver.rut' }])
  })

  test("one to the issuer's own RUT, in any shape, and a transfer of another kind carry no warning", () => {
    expect(guide(5, ISSUER_RUT).warnings).toBeUndefined()
    expect(guide(5, '76.543.210-3').warnings).toBeUndefined()
    expect(guide(1, RECEIVER_RUT).warnings).toBeUndefined()
  })
})

// Every text of a document is checked before any is refused: a caller fixing a form sees all of them at once.
describe('every text problem of a document at once', () => {
  const OMEGA = 'Ω'.codePointAt(0)
  const unsupported = (path: string, field: string, index: number) => ({
    code: 'ENCODING_UNSUPPORTED_CHAR',
    path,
    details: { field, index, codePoint: OMEGA },
  })
  const tooLong = (path: string, field: string, maxLength: number) => {
    const value = 'x'.repeat(maxLength + 1)
    const problem = { code: 'FIELD_TOO_LONG', path, details: { field, maxLength, length: maxLength + 1, value } }
    return [value, problem] as const
  }
  // What `createDocument` throws: the first problem, with its own details, and the whole list.
  const thrown = (input: DocumentInput): DteError => {
    try {
      createDocument(input)
    } catch (error) {
      return error as DteError
    }
    throw new Error('expected DteError')
  }
  const expectAll = (
    input: DocumentInput,
    problems: readonly { code: string; details: object }[],
    stoppedBy: { code: string; details: object } | null = null,
  ) => {
    const error = thrown(input)
    expect(error).toBeInstanceOf(DteError)
    expect(error.code).toBe(problems[0].code)
    expect(error.details).toEqual({ ...problems[0].details, problems })
    expect(findTextProblems(input)).toEqual({ problems, stoppedBy })
  }
  const invoiceOf = (): DocumentInput => ({ type: 33, folio: 1, issueDate: '2026-11-15', issuer, receiver, items })

  test('an invoice: the issuer, the receiver, a line, a reference, a global adjustment and the transport', () => {
    const [receiverName, receiverProblem] = tooLong('receiver.businessName', 'RznSocRecep', 100)
    const [reason, reasonProblem] = tooLong('references[0].reason', 'RazonRef', 90)
    const [glosa, glosaProblem] = tooLong('globalAdjustments[0].description', 'GlosaDR', 45)
    const [plate, plateProblem] = tooLong('transport.licensePlate', 'Patente', 8)
    expectAll(
      {
        ...invoiceOf(),
        issuer: { ...issuer, businessName: 'Comercial Ω SpA' },
        receiver: { ...receiver, businessName: receiverName },
        items: [items[0], { ...items[1], name: 'Horas Ω' }],
        references: [{ documentType: 801, folio: '45', date: '2026-11-01', reason }],
        globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 5, description: glosa }],
        transport: { licensePlate: plate },
      },
      [
        unsupported('issuer.businessName', 'RznSoc', 10),
        receiverProblem,
        unsupported('items[1].name', 'NmbItem', 6),
        reasonProblem,
        glosaProblem,
        plateProblem,
      ],
    )
  })

  test('a settlement invoice: the receiver, a line and a commission', () => {
    const [activity, activityProblem] = tooLong('receiver.businessActivity', 'GiroRecep', 40)
    const [glosa, glosaProblem] = tooLong('commissions[0].description', 'Glosa', 60)
    expectAll(
      {
        ...invoiceOf(),
        type: 43,
        receiver: { ...receiver, businessActivity: activity },
        items: [{ ...items[0], description: 'Ωmega', settledDocumentType: '33' }],
        commissions: [{ kind: 'commission', description: glosa, rate: 10, netValue: 1000 }],
      },
      [activityProblem, unsupported('items[0].description', 'DscItem', 0), glosaProblem],
    )
  })

  const foreignReceiver = {
    rut: FOREIGN_RECEIVER_RUT,
    businessName: 'Andes Trading LLC',
    address: '1200 Harbor Blvd',
    city: 'Miami',
  }
  const exportCustoms = {
    saleModality: 1,
    saleClause: 2,
    saleClauseTotal: 1250,
    transportRoute: 1,
    receiverCountry: 225,
  }
  const exportOf = (): DocumentInput => ({
    ...invoiceOf(),
    type: 110,
    receiver: foreignReceiver,
    currency: 'DOLAR USA',
    items: [{ name: 'Uva', quantity: 100, unit: 'KN', unitPrice: 12.5 }],
    transport: { customs: exportCustoms },
  })

  test('an export invoice: the foreign receiver, a line and the customs, each text once', () => {
    const [carrier, carrierProblem] = tooLong('transport.customs.carrierName', 'NomCiaTransp', 40)
    // An export invoice of goods asks each line for its unit, which is read once for that and once to be written.
    const [unit, unitProblem] = tooLong('items[0].unit', 'UnmdItem', 4)
    expectAll(
      {
        ...exportOf(),
        receiver: { ...foreignReceiver, foreign: { nationality: 'Ω' } },
        items: [{ name: 'Uva Ω', quantity: 100, unit, unitPrice: 12.5 }],
        transport: { customs: { ...exportCustoms, carrierName: carrier } },
      },
      [
        unsupported('receiver.foreign.nationality', 'Nacionalidad', 0),
        unitProblem,
        unsupported('items[0].name', 'NmbItem', 4),
        carrierProblem,
      ],
    )
  })

  const receiptOf = (): DocumentInput => ({
    type: 39,
    folio: 1,
    issueDate: '2026-11-15',
    issuer,
    items: [{ name: 'Café', unitPrice: 1500 }],
    pricesIncludeVat: true,
  })

  test('a receipt: the issuer, a line, a reference and a subtotal', () => {
    const [address, addressProblem] = tooLong('issuer.address', 'DirOrigen', 70)
    const [reason, reasonProblem] = tooLong('receiptReferences[0].reason', 'RazonRef', 90)
    const [glosa, glosaProblem] = tooLong('subtotals[0].description', 'GlosaSTI', 40)
    expectAll(
      {
        ...receiptOf(),
        issuer: { ...issuer, address },
        items: [{ name: 'Café Ω', unitPrice: 1500 }],
        receiptReferences: [{ code: 'CAJA', reason }],
        subtotals: [{ number: 1, description: glosa, totalAmount: 1500 }],
      },
      [addressProblem, unsupported('items[0].name', 'NmbItem', 5), reasonProblem, glosaProblem],
    )
  })

  // The issuer is read in the order of its schema, as the build writes it, and the receiver after its address.
  test("the issuer's phone and e-mail and the receiver's e-mail are told in the order of the build", () => {
    expectAll(
      {
        ...invoiceOf(),
        issuer: { ...issuer, businessActivity: 'Ω', phone: 'Ω', email: 'Ω', branch: 'Ω' },
        receiver: { ...receiver, address: 'Ω', contact: 'Ω', email: 'Ω', postalAddress: 'Ω' },
      },
      [
        unsupported('issuer.businessActivity', 'GiroEmis', 0),
        unsupported('issuer.phone', 'Telefono', 0),
        unsupported('issuer.email', 'CorreoEmisor', 0),
        unsupported('issuer.branch', 'Sucursal', 0),
        unsupported('receiver.address', 'DirRecep', 0),
        unsupported('receiver.contact', 'Contacto', 0),
        unsupported('receiver.email', 'CorreoRecep', 0),
        unsupported('receiver.postalAddress', 'DirPostal', 0),
      ],
    )
  })

  test('the same problem on two lines or two references is told apart by its path', () => {
    const lines = Array.from({ length: 10 }, (_, index) => ({
      name: index === 2 || index === 6 ? 'Ω' : `Línea ${index}`,
      unitPrice: 1000,
    }))
    const reference = (reason: string) => ({ documentType: 801, folio: '45', date: '2026-11-01', reason })
    expectAll({ ...invoiceOf(), items: lines, references: [reference('Ω'), reference('Ω')] }, [
      unsupported('items[2].name', 'NmbItem', 0),
      unsupported('items[6].name', 'NmbItem', 0),
      unsupported('references[0].reason', 'RazonRef', 0),
      unsupported('references[1].reason', 'RazonRef', 0),
    ])
  })

  // Each text the builder reads, set to a character with no form in ISO-8859-1 in a document that takes it, is
  // reported with its own path.
  test.each<[string, DocumentInput]>([
    ...[
      'issuer.commune',
      'issuer.businessName',
      'issuer.businessActivity',
      'issuer.phone',
      'issuer.email',
      'issuer.branch',
      'issuer.address',
      'issuer.city',
      'issuer.salespersonCode',
      'receiver.address',
      'receiver.commune',
      'receiver.city',
      'receiver.internalCode',
      'receiver.businessName',
      'receiver.businessActivity',
      'receiver.contact',
      'receiver.email',
      'receiver.postalAddress',
      'receiver.postalCommune',
      'receiver.postalCity',
      'items[0].name',
      'items[0].description',
      'items[0].referenceUnit',
      'items[0].unit',
      'references[0].reason',
      'globalAdjustments[0].description',
      'subtotals[0].description',
      'transport.licensePlate',
      'transport.trailerLicensePlate',
      'transport.driver.name',
      'transport.destinationAddress',
      'transport.destinationCommune',
      'transport.destinationCity',
    ].map((path): [string, DocumentInput] => [
      path,
      {
        ...invoiceOf(),
        references: [{ documentType: 801, folio: '45', date: '2026-11-01', reason: 'Orden' }],
        globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 5, description: 'Promo' }],
        subtotals: [{ number: 1, description: 'Bienes', totalAmount: 1 }],
        transport: { driver: { rut: RECEIVER_RUT, name: 'Juan Soto' } },
      },
    ]),
    ...['items[0].settledDocumentType', 'commissions[0].description'].map((path): [string, DocumentInput] => [
      path,
      {
        ...invoiceOf(),
        type: 43,
        items: [{ ...items[0], settledDocumentType: '33' }],
        commissions: [{ kind: 'commission', description: 'Comisión', rate: 10, netValue: 1000 }],
      },
    ]),
    ...[
      'issuer.additionalBranchCode',
      'issuer.additionalId',
      'receiver.foreign.id',
      'receiver.foreign.nationality',
      'receiver.foreign.additionalId',
      'items[0].unit',
      'references[0].otherAdditionalId',
      'transport.customs.transportName',
      'transport.customs.carrierName',
      'transport.customs.carrierAdditionalId',
      'transport.customs.booking',
      'transport.customs.operator',
      'transport.customs.loadingPortAdditionalId',
      'transport.customs.unloadingPortAdditionalId',
      'transport.customs.packages[0].marks',
      'transport.customs.packages[0].containerId',
      'transport.customs.packages[0].seal',
      'transport.customs.packages[0].sealIssuer',
    ].map((path): [string, DocumentInput] => [
      path,
      {
        ...exportOf(),
        references: [{ documentType: 807, folio: '123', date: '2026-11-10' }],
        transport: { customs: { ...exportCustoms, totalPackages: 1, packages: [{ code: 75, count: 1 }] } },
      },
    ]),
    ...[
      'receiptReferences[0].documentType',
      'receiptReferences[0].folio',
      'receiptReferences[0].code',
      'receiptReferences[0].reason',
      'subtotals[0].description',
      'receiver.phone',
    ].map((path): [string, DocumentInput] => [
      path,
      {
        ...receiptOf(),
        receiver: { rut: RECEIVER_RUT, businessName: 'Ana Rojas', email: 'ana@example.cl', phone: '+56 9 1234 5678' },
        receiptReferences: [{ code: 'CAJA', reason: 'Venta' }],
        subtotals: [{ number: 1, totalAmount: 1500 }],
      },
    ]),
  ])('the text at %s is reported with its path', (path, base) => {
    // Sets the text at `path` on a copy of the input.
    const input = structuredClone(base) as unknown as Record<string, unknown>
    const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.')
    const parent = keys.slice(0, -1).reduce<Record<string, unknown>>((node, key) => {
      node[key] ??= {}
      return node[key] as Record<string, unknown>
    }, input)
    parent[keys[keys.length - 1]] = 'Ω'
    const found = findTextProblems(input as unknown as DocumentInput)
    expect(found.problems).toEqual([expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path })])
    expect(found.stoppedBy).toBeNull()
  })

  test('one problem throws what it threw alone, with a list of one', () => {
    const [name, problem] = tooLong('issuer.businessName', 'RznSoc', 100)
    const error = thrown({ ...invoiceOf(), issuer: { ...issuer, businessName: name } })
    expect(error.code).toBe('FIELD_TOO_LONG')
    expect(error.details).toEqual({ ...problem.details, problems: [problem] })
  })

  test('texts that are fine give no problem, with every text read', () => {
    expect(findTextProblems(invoiceOf())).toEqual({ problems: [], stoppedBy: null })
  })

  test('a refusal of another kind ends the reading, and the result says what stopped it', () => {
    const badIssuer = { ...issuer, businessName: 'Ω' }
    // Met before any text, it is thrown as before, and no text is read.
    const unnumbered = { ...invoiceOf(), folio: 0, issuer: badIssuer }
    expectError(() => createDocument(unnumbered), 'INVALID_FOLIO', { folio: 0 })
    expect(findTextProblems(unnumbered)).toEqual({
      problems: [],
      stoppedBy: { code: 'INVALID_FOLIO', details: { folio: 0 } },
    })
    for (const input of [{}, { ...invoiceOf(), type: 99 }])
      expect(findTextProblems(input as DocumentInput)).toEqual({
        problems: [],
        stoppedBy: { code: 'INVALID_DOCUMENT_TYPE', details: { type: (input as { type?: number }).type } },
      })
    // Met after a text problem, it stops the reading there: the texts past it are not read.
    expectAll(
      { ...invoiceOf(), issuer: badIssuer, receiver: undefined, items: [{ ...items[0], name: 'Ω' }] },
      [unsupported('issuer.businessName', 'RznSoc', 0)],
      { code: 'MISSING_FIELD', details: { field: 'receiver' } },
    )
    expectAll(
      {
        ...invoiceOf(),
        issuer: badIssuer,
        items: [
          { ...items[0], quantity: -1 },
          { ...items[1], name: 'Ω' },
        ],
      },
      [unsupported('issuer.businessName', 'RznSoc', 0)],
      { code: 'INVALID_AMOUNT', details: { field: 'items[0].quantity' } },
    )
  })

  // What a text throws that is not a text problem is the caller's own error, and is thrown as it was.
  test('an error a text throws of its own is thrown as before, not listed', () => {
    const mine = new Error('mine')
    const throwing = {
      toString: () => {
        throw mine
      },
    } as unknown as string
    for (const businessName of [throwing, Object.create(null) as string]) {
      const input = { ...invoiceOf(), issuer: { ...issuer, businessName } }
      for (const run of [() => createDocument(input), () => findTextProblems(input)]) {
        let caught: unknown
        try {
          run()
        } catch (error) {
          caught = error
        }
        expect(caught).not.toBeInstanceOf(DteError)
        if (businessName === throwing) expect(caught).toBe(mine)
        else expect(caught).toBeInstanceOf(TypeError)
      }
    }
    expect(() => findTextProblems(null as unknown as DocumentInput)).toThrow(TypeError)
  })

  // A document built while another is being built, from a getter of its input, keeps the problems of each to itself.
  test('a document built inside the build of another keeps its problems apart', () => {
    const good = invoiceOf()
    const bad = { ...invoiceOf(), receiver: { ...receiver, businessName: 'Ω' } }
    const outer = (base: DocumentInput, inner: DocumentInput): DocumentInput => {
      const input = { ...base }
      Object.defineProperty(input, 'items', {
        get: () => {
          try {
            createDocument(inner)
          } catch {
            // the inner document's own refusal
          }
          return items
        },
      })
      return input
    }
    // A good one inside a bad one: the outer problem is still there once the inner build has ended.
    expect(findTextProblems(outer({ ...invoiceOf(), issuer: { ...issuer, businessName: 'Ω' } }, good))).toEqual({
      problems: [unsupported('issuer.businessName', 'RznSoc', 0)],
      stoppedBy: null,
    })
    // A bad one inside a good one: the inner problems do not reach the outer document.
    expect(createDocument(outer(good, bad)).header.receiver.businessName).toBe(receiver.businessName.replace(/'/g, ''))
  })
})
