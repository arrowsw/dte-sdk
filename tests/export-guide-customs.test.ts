import { bookEntryFromDocument, guideEntryFromDocument } from '../src/books/from-document'
import { FINAL_CONSUMER_RUT, FOREIGN_RECEIVER_RUT } from '../src/catalogs/codes'
import type { DocumentType } from '../src/catalogs/document-types'
import { unknownCustomsCodes } from '../src/catalogs/unknown-customs-codes'
import { createDocument, FIELD_LIMITS, findTextProblems } from '../src/document/create'
import { verifyDocumentSignature } from '../src/document/sign'
import { DteError } from '../src/errors'
import { fromSiiDocument, toSiiDocument } from '../src/model/codec'
import type { CustomsInput, Document, DocumentInput, LineItemInput, PackageType } from '../src/model/document'
import type { SiiDocumento } from '../src/model/sii'
import { parsePrintableDocuments } from '../src/pdf/parse'
import { renderPrintedSample } from '../src/pdf/render'
import { FIXED_NOW, ISSUER_RUT, PRINCIPAL_RUT, RECEIVER_RUT, REQUESTER_RUT } from './support/fixtures'
import { pdfText } from './support/pdf'
import { issue } from './support/printed-fixtures'

// Signing several documents and rendering one is slow on instrumented CI runners, as in the print suites.
jest.setTimeout(30_000)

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
const foreign = { rut: FOREIGN_RECEIVER_RUT, businessName: 'Andes Trading LLC', address: '1200 Harbor Blvd' }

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

const ID = 'EXP-7'
const pallet: LineItemInput = { name: 'Pallet de uva', quantity: 3, unit: 'UN', unitPrice: 9500 }

// Every element of the area, as a dispatch guide for export may carry it. The codes are illustrative, the names
// invented, and the carrier's RUT given with dots.
const wholeCustoms: CustomsInput = {
  saleModality: 1,
  saleClause: 2,
  saleClauseTotal: 12500.5,
  transportRoute: 1,
  transportName: 'MV Pacific Star',
  carrierRut: '12.345.678-5',
  carrierName: 'Naviera del Sur',
  carrierAdditionalId: 'NV-1',
  booking: 'BK-778899',
  operator: 'OP-1',
  loadingPort: 906,
  loadingPortAdditionalId: 'SAI',
  unloadingPort: 211,
  unloadingPortAdditionalId: 'MIA',
  tare: 2200,
  tareUnit: 6,
  grossWeight: 18450.75,
  grossWeightUnit: 6,
  netWeight: 16250.5,
  netWeightUnit: 6,
  totalItems: 2,
  totalPackages: 801,
  packages: [
    { code: 13, count: 800, marks: 'ANDES MIAMI 1-800' },
    { code: 75, count: 1, marks: 'CONT 1', containerId: 'MSCU1234565', seal: 'SL-0098', sealIssuer: 'Aduana de Chile' },
  ],
  freight: 1250.1234,
  insurance: 75.5,
  receiverCountry: 225,
  destinationCountry: 225,
}
const wholeAduana = {
  CodModVenta: 1,
  CodClauVenta: 2,
  TotClauVenta: 12500.5,
  CodViaTransp: 1,
  NombreTransp: 'MV Pacific Star',
  RUTCiaTransp: RECEIVER_RUT,
  NomCiaTransp: 'Naviera del Sur',
  IdAdicTransp: 'NV-1',
  Booking: 'BK-778899',
  Operador: 'OP-1',
  CodPtoEmbarque: 906,
  IdAdicPtoEmb: 'SAI',
  CodPtoDesemb: 211,
  IdAdicPtoDesemb: 'MIA',
  Tara: 2200,
  CodUnidMedTara: 6,
  PesoBruto: 18450.75,
  CodUnidPesoBruto: 6,
  PesoNeto: 16250.5,
  CodUnidPesoNeto: 6,
  TotItems: 2,
  TotBultos: 801,
  TipoBultos: [
    { CodTpoBultos: 13, CantBultos: 800, Marcas: 'ANDES MIAMI 1-800' },
    {
      CodTpoBultos: 75,
      CantBultos: 1,
      Marcas: 'CONT 1',
      IdContainer: 'MSCU1234565',
      Sello: 'SL-0098',
      EmisorSello: 'Aduana de Chile',
    },
  ],
  MntFlete: 1250.1234,
  MntSeguro: 75.5,
  CodPaisRecep: 225,
  CodPaisDestin: 225,
}
const ports: CustomsInput = { loadingPort: 906, unloadingPort: 211 }

// The smallest document of each type, as the other suites build it; a dispatch guide of the transfer type given, with
// what a transfer for export asks of it (Formato DTE 2.5, field 38 of the header and fields 23 and 28 of the detail),
// and the issuer as the receiver of an internal transfer.
const inputOf = (type: DocumentType, overrides: Partial<DocumentInput> = {}, transferType = 1): DocumentInput => {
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
          : type === 52
            ? {
                ...common,
                issuer: transferType >= 8 ? { ...issuer, exportGuide: { exceptionalTransferCode: 1 } } : issuer,
                receiver: transferType === 5 ? { ...receiver, rut: ISSUER_RUT } : receiver,
                items: [transferType === 9 ? { ...pallet, otherCurrency: { unitPrice: 10, currency: 'USD' } } : pallet],
                options: { transferType } as DocumentInput['options'],
              }
            : {
                ...common,
                receiver,
                items: [type === 43 ? { ...pallet, settledDocumentType: '33' } : pallet],
                references:
                  type === 56 || type === 61
                    ? [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }]
                    : undefined,
              }
  return { ...document, ...overrides }
}

// The document with the issuer's additional identifier and the customs area given, each `undefined` to leave it out.
const withBoth = (
  type: DocumentType,
  id: unknown,
  customs: unknown,
  overrides: Partial<DocumentInput> = {},
  transferType = 1,
): Document => {
  const base = inputOf(type, {}, transferType)
  return createDocument({
    ...base,
    issuer: { ...base.issuer, additionalId: id as string },
    transport: customs === undefined ? base.transport : { ...base.transport, customs: customs as CustomsInput },
    ...overrides,
  })
}
const sii = (doc: Document): SiiDocumento => toSiiDocument(doc)
// The input `withBoth` builds, for the tests that sign it.
const withInput = (type: DocumentType, id: string, customs: CustomsInput): DocumentInput => {
  const base = inputOf(type)
  return { ...base, issuer: { ...base.issuer, additionalId: id }, transport: { customs } }
}

// Formato DTE 2.5 marks the issuer's additional identifier (field 48, page 19) `0 0 3 0 0 0 0 3 3 3` and the sub-area
// TRANSPORTE.ADUANA (page 24) `0 0 2 0 0 0 0 2 3 3`, in its columns 33, 34, 52, 61, 56, 46, 43, 110, 112, 111;
// `DTE_v10.xsd` declares `IdAdicEmisor` and `Aduana` under `Documento` (lines 505 and 750) as under `Exportaciones`, the
// same elements of the same types, and under neither `Liquidacion` nor the root of a receipt.
describe('the customs area and the issuer’s additional identifier on a dispatch guide', () => {
  test.each([1, 2, 3, 4, 5, 6, 7, 8, 9])('a guide of transfer type %p writes both, told nothing', (transferType) => {
    const doc = withBoth(52, ID, wholeCustoms, {}, transferType)
    expect(doc.header.issuer.additionalId).toBe(ID)
    expect(doc.header.transport?.customs).toEqual({ ...wholeCustoms, carrierRut: RECEIVER_RUT })
    expect(doc.warnings).toBeUndefined()
    expect(sii(doc).Encabezado.Emisor.IdAdicEmisor).toBe(ID)
    expect(sii(doc).Encabezado.Transporte?.Aduana).toEqual(wholeAduana)
  })

  test('every element of the area is written under its tag and in the order of the schema', () => {
    const aduana = sii(withBoth(52, ID, wholeCustoms, {}, 9)).Encabezado.Transporte?.Aduana ?? {}
    expect(Object.keys(aduana)).toEqual(Object.keys(wholeAduana))
    expect(Object.keys(aduana.TipoBultos?.[1] ?? {})).toEqual([
      'CodTpoBultos',
      'CantBultos',
      'Marcas',
      'IdContainer',
      'Sello',
      'EmisorSello',
    ])
  })

  // `Documento` declares `Aduana` after `CiudadDest` and before `FchSalida`, `HraSalida` and `FchLlegada`, which
  // `Exportaciones` does not declare; and `IdAdicEmisor` after `CdgVendedor` and before `RUTProveedor`.
  test('the area goes before the departure and the arrival, and the identifier after the salesperson', () => {
    const doc = withBoth(52, ID, ports, {
      issuer: { ...issuer, salespersonCode: 'V-12', additionalId: ID, supplierRut: RECEIVER_RUT },
      transport: {
        licensePlate: 'ABCD12',
        trailerLicensePlate: 'JK1234',
        carrierRut: RECEIVER_RUT,
        driver: { rut: RECEIVER_RUT, name: 'Juan Pérez' },
        destinationAddress: 'Muelle 3',
        destinationCommune: 'Valparaíso',
        destinationCity: 'Valparaíso',
        departureDate: '2026-11-15',
        departureTime: '08:30',
        arrivalDate: '2026-11-16',
        customs: ports,
      },
    })
    expect(Object.keys(sii(doc).Encabezado.Transporte ?? {})).toEqual([
      'Patente',
      'PatenteCarro',
      'RUTTrans',
      'Chofer',
      'DirDest',
      'CmnaDest',
      'CiudadDest',
      'Aduana',
      'FchSalida',
      'HraSalida',
      'FchLlegada',
    ])
    expect(Object.keys(sii(doc).Encabezado.Emisor).slice(-3)).toEqual(['CdgVendedor', 'IdAdicEmisor', 'RUTProveedor'])
  })

  test('each is written without the other, and a guide without them writes neither', () => {
    const idAlone = withBoth(52, ID, undefined)
    expect(sii(idAlone).Encabezado.Emisor.IdAdicEmisor).toBe(ID)
    expect(sii(idAlone).Encabezado).not.toHaveProperty('Transporte')
    const areaAlone = withBoth(52, undefined, ports)
    expect(areaAlone.header.issuer).not.toHaveProperty('additionalId')
    expect(sii(areaAlone).Encabezado.Transporte).toEqual({ Aduana: { CodPtoEmbarque: 906, CodPtoDesemb: 211 } })
    const neither = createDocument(inputOf(52))
    expect(neither.header).not.toHaveProperty('transport')
    expect(sii(neither).Encabezado.Emisor).not.toHaveProperty('IdAdicEmisor')
  })

  // Formato DTE 2.5, fields 84, 86, 90, 91 and 95: "En Guías: obligatorio sólo para Indicador tipo traslado = 8 y 9".
  // What an export invoice is asked for that the format does not ask of a guide is not asked either: the receiver's
  // country (field 104), the sale (74 to 76) and the route (77), each marked 3 on a guide.
  test.each([8, 9])('a guide of transfer type %p is asked for nothing of the area, with it or without it', (type) => {
    expect(createDocument(inputOf(52, {}, type)).header).not.toHaveProperty('transport')
    expect(withBoth(52, undefined, { booking: 'BK-1' }, {}, type).header.transport).toEqual({
      customs: { booking: 'BK-1' },
    })
  })
})

// An area that would write no element of its own: given empty, or whose every value reads as nothing.
const NOTHING: readonly [string, object][] = [
  ['given empty', {}],
  [
    'with texts that sanitize to nothing',
    { transportName: '   ', carrierName: ' "" ', booking: '\u0001', operator: "''" },
  ],
  ['with texts of null', { transportName: null, loadingPortAdditionalId: null }],
  ['with an empty list of packages', { packages: [] }],
  ['with its keys left undefined', { loadingPort: undefined, transportName: undefined, packages: undefined }],
  ['with keys the area does not have', { port: 906, Aduana: { CodPtoEmbarque: 906 } }],
]

// As a blank identifier is none on every type, before the type is looked at.
describe('an area that writes nothing', () => {
  test.each([33, 34, 46, 52, 56, 61] as const)('on a %p is none, neither written nor told', (type) => {
    for (const [, customs] of NOTHING) {
      const alone = withBoth(type, undefined, customs)
      expect(alone.header.transport).toStrictEqual({})
      expect(sii(alone).Encabezado.Transporte).toStrictEqual({})
      expect(alone.warnings?.filter(({ field }) => field === 'transport.customs') ?? []).toEqual([])
      const beside = withBoth(type, ID, undefined, { transport: { licensePlate: 'ABCD12', customs: customs as never } })
      expect(beside.header.transport).toStrictEqual({ licensePlate: 'ABCD12' })
      expect(sii(beside).Encabezado.Transporte).toStrictEqual({ Patente: 'ABCD12' })
      expect(beside.warnings?.map(({ field }) => field) ?? []).toEqual(type === 52 ? [] : ['issuer.additionalId'])
    }
  })

  test.each([33, 52] as const)('on a %p reads back as it was built', (type) => {
    for (const [, customs] of NOTHING) {
      const { warnings: _told, ...doc } = withBoth(type, undefined, customs)
      expect(fromSiiDocument(toSiiDocument(doc))).toStrictEqual(doc)
    }
  })

  // The shape of the area, of its packages and of each value is checked before: what is refused stays refused.
  test.each([33, 52] as const)('on a %p is held to the shapes first', (type) => {
    for (const [customs, code, field] of [
      [new Date(0), 'INVALID_OPTION', 'transport.customs'],
      [{ transportName: {} }, 'INVALID_OPTION', 'transport.customs.transportName'],
      [{ transportName: '   ', packages: null }, 'INVALID_OPTION', 'transport.customs.packages'],
      [{ packages: [null] }, 'INVALID_OPTION', 'transport.customs.packages[0]'],
      [{ saleModality: null }, 'INVALID_OPTION', 'transport.customs.saleModality'],
      [{ carrierRut: '' }, 'INVALID_RUT', 'transport.customs.carrierRut'],
      [{ freight: 0 }, 'INVALID_AMOUNT', 'transport.customs.freight'],
    ] as const)
      expectError(() => withBoth(type, undefined, customs), code, { field })
  })

  test('an area with an element of its own is written, a total of packages beside an empty list among them', () => {
    expect(sii(withBoth(52, undefined, { totalPackages: 1, packages: [] })).Encabezado.Transporte).toEqual({
      Aduana: { TotBultos: 1, TipoBultos: [] },
    })
    expect(withBoth(33, undefined, { transportName: ' MV ', booking: '  ' }).warnings).toEqual([
      { rule: 'excludedByFormat', field: 'transport.customs' },
    ])
  })

  // Nothing changes on the export documents: a 111 and a 112 write an empty area, and a 110 asks for its fields.
  test.each([111, 112] as const)('on a %p is written as an empty Aduana, as before', (type) => {
    for (const [, customs] of NOTHING) {
      const doc = withBoth(type, undefined, customs)
      const kept = 'packages' in customs && Array.isArray(customs.packages) ? { packages: [] } : {}
      expect(doc.header.transport).toStrictEqual({ customs: kept })
      expect(sii(doc).Encabezado.Transporte).toStrictEqual({ Aduana: 'packages' in kept ? { TipoBultos: [] } : {} })
    }
  })

  test('on a 110 is asked for the receiver’s country, as before', () => {
    for (const [, customs] of NOTHING)
      expectError(() => withBoth(110, undefined, customs), 'MISSING_FIELD', {
        field: 'transport.customs.receiverCountry',
      })
  })

  test.each([39, 41] as const)('on a %p is refused as every area is: a receipt declares none', (type) => {
    for (const [, customs] of NOTHING)
      expectError(() => withBoth(type, undefined, customs), 'INVALID_OPTION', { field: 'transport.customs' })
  })
})

describe('on every other type of Documento, and on the types whose roots do not declare them', () => {
  // Formato DTE 2.5, page 10: "0: No corresponde. Significa que el dato no debe ir en un determinado documento";
  // page 11: "No se rechazan documentos por errores de contenido".
  test.each([33, 34, 46, 56, 61] as const)(
    'on a %p, where the format marks both 0, both are written and told',
    (type) => {
      const doc = withBoth(type, ID, wholeCustoms)
      expect(doc.header.issuer.additionalId).toBe(ID)
      expect(sii(doc).Encabezado.Emisor.IdAdicEmisor).toBe(ID)
      expect(sii(doc).Encabezado.Transporte?.Aduana).toEqual(wholeAduana)
      expect(doc.warnings).toEqual([
        { rule: 'excludedByFormat', field: 'issuer.additionalId' },
        { rule: 'excludedByFormat', field: 'transport.customs' },
      ])
      expect(withBoth(type, ID, undefined).warnings).toEqual([
        { rule: 'excludedByFormat', field: 'issuer.additionalId' },
      ])
      expect(withBoth(type, undefined, ports).warnings).toEqual([
        { rule: 'excludedByFormat', field: 'transport.customs' },
      ])
    },
  )

  test('they are told in the order of the XML, with the principal, the requester, the bases and the wood', () => {
    const wood = {
      originCommune: 10203,
      originBlock: 15,
      originLot: 307,
      managementPlan: 'No tiene',
      originLatitude: '-38.61742',
      originLongitude: '-72.85033',
      referenceSystem: 1,
    }
    expect(
      withBoth(46, ID, ports, { principalRut: PRINCIPAL_RUT, marginBase: 5000, woodHandling: wood }).warnings,
    ).toEqual([
      { rule: 'excludedByFormat', field: 'issuer.additionalId' },
      { rule: 'excludedByFormat', field: 'principalRut' },
      { rule: 'excludedByFormat', field: 'transport.customs' },
      { rule: 'excludedByFormat', field: 'marginBase' },
      { rule: 'excludedByFormat', field: 'woodHandling' },
    ])
    // On a guide the requester alone is told.
    expect(withBoth(52, ID, ports, { requesterRut: REQUESTER_RUT }).warnings).toEqual([
      { rule: 'excludedByFormat', field: 'requesterRut' },
    ])
  })

  test('they are told after the generic receiver and before the warnings of the taxes', () => {
    expect(withBoth(33, ID, ports, { receiver: { ...receiver, rut: FINAL_CONSUMER_RUT } }).warnings).toEqual([
      { rule: 'genericReceiver', field: 'receiver.rut' },
      { rule: 'excludedByFormat', field: 'issuer.additionalId' },
      { rule: 'excludedByFormat', field: 'transport.customs' },
    ])
    // Code 24, a liquor, whose rate in the table of the format is not 20.5.
    expect(
      withBoth(56, undefined, ports, {
        items: [{ name: 'Pisco', quantity: 1, unitPrice: 1000, additionalTaxCodes: [24] }],
        additionalTaxes: [{ taxCode: 24, rate: 20.5 }],
      }).warnings,
    ).toEqual([
      { rule: 'excludedByFormat', field: 'transport.customs' },
      { rule: 'taxRate', field: 'additionalTaxes[0].rate' },
    ])
  })

  test.each([39, 41, 43] as const)('on a %p the identifier is refused, as before: its root declares none', (type) => {
    expectError(() => withBoth(type, ID, undefined), 'INVALID_OPTION', { field: 'issuer.additionalId' })
  })

  test.each([39, 41] as const)('on a %p the area is refused, as before: a receipt declares none', (type) => {
    expectError(() => withBoth(type, undefined, ports), 'INVALID_OPTION', { field: 'transport.customs' })
  })

  test('on a settlement invoice the transport that carries it is refused, as before', () => {
    expectError(() => withBoth(43, undefined, ports), 'INVALID_OPTION', { field: 'transport' })
  })

  test.each([110, 111, 112] as const)('on a %p both are written as before, told nothing new', (type) => {
    const doc = withBoth(type, ID, { ...ports, receiverCountry: 225, transportRoute: 4 })
    expect(sii(doc).Encabezado.Emisor.IdAdicEmisor).toBe(ID)
    expect(sii(doc).Encabezado.Transporte?.Aduana).toEqual({
      CodViaTransp: 4,
      CodPtoEmbarque: 906,
      CodPtoDesemb: 211,
      CodPaisRecep: 225,
    })
    expect(doc.warnings).toEqual([{ rule: 'exportWithoutPesos', field: 'exchangeRate' }])
  })
})

// As `issuer.supplierName`: an issuer's record that carries the key with nothing in it serves every type.
describe('a blank identifier and a value of another shape', () => {
  test.each([33, 39, 41, 43, 52, 110] as const)('an identifier that reads as nothing is none on a %p', (type) => {
    for (const id of ['', '   ', '""', null]) {
      const doc = withBoth(type, id, undefined)
      expect(doc.header.issuer).not.toHaveProperty('additionalId')
      expect(sii(doc).Encabezado.Emisor).not.toHaveProperty('IdAdicEmisor')
      expect(doc.warnings?.filter(({ field }) => field === 'issuer.additionalId') ?? []).toEqual([])
    }
  })

  // `String` would write an object as `[object Object]`, a list as its items joined by commas, a `String` object or an
  // object with a `toString` of its own as what that gives, a date as its words, a function as its source and a
  // symbol as its description.
  const NO_TEXTS: readonly unknown[] = [
    {},
    { id: ID },
    [],
    [ID],
    Object(ID),
    { toString: () => ID },
    new Date(0),
    () => ID,
    function named() {
      return ID
    },
    Symbol(ID),
  ]

  test.each([33, 39, 43, 52, 110, 111, 112] as const)(
    'an identifier that is an object, a list, a function or a symbol is refused on a %p',
    (type) => {
      for (const id of NO_TEXTS)
        expectError(() => withBoth(type, id, undefined), 'INVALID_OPTION', { field: 'issuer.additionalId' })
    },
  )

  test('an identifier given as a number, a bigint or a boolean is written as its text, as every text is read', () => {
    expect(withBoth(52, 7, undefined).header.issuer.additionalId).toBe('7')
    expect(withBoth(52, 7n, undefined).header.issuer.additionalId).toBe('7')
    expect(withBoth(52, false, undefined).header.issuer.additionalId).toBe('false')
    expect(sii(withBoth(52, true, undefined)).Encabezado.Emisor.IdAdicEmisor).toBe('true')
    expect(withBoth(52, undefined, { booking: 778899 }).header.transport?.customs).toEqual({ booking: '778899' })
  })

  test.each([52, 33, 110, 111, 112] as const)(
    'a text of the area or of a package that is an object, a list, a function or a symbol is refused on a %p',
    (type) => {
      const area = { ...ports, receiverCountry: 225, transportRoute: 4 }
      for (const field of [
        'transportName',
        'carrierName',
        'carrierAdditionalId',
        'booking',
        'operator',
        'loadingPortAdditionalId',
        'unloadingPortAdditionalId',
      ])
        for (const value of NO_TEXTS)
          expectError(() => withBoth(type, undefined, { ...area, [field]: value }), 'INVALID_OPTION', {
            field: `transport.customs.${field}`,
          })
      for (const field of ['marks', 'containerId', 'seal', 'sealIssuer'])
        for (const value of NO_TEXTS)
          expectError(
            () => withBoth(type, undefined, { ...area, totalPackages: 1, packages: [{ code: 75, [field]: value }] }),
            'INVALID_OPTION',
            { field: `transport.customs.packages[0].${field}` },
          )
    },
  )

  test.each([52, 33, 110, 112, 39] as const)('an area that is not an object is refused on a %p', (type) => {
    for (const customs of [null, [], [{ loadingPort: 906 }], 'Aduana', 906, true])
      expectError(() => withBoth(type, undefined, customs), 'INVALID_OPTION', { field: 'transport.customs' })
  })

  test.each([52, 110] as const)('packages that are not a list are refused on a %p', (type) => {
    for (const packages of [null, { code: 13, count: 1 }, 'TipoBultos', 13])
      expectError(
        () => withBoth(type, undefined, { ...ports, receiverCountry: 225, transportRoute: 4, packages }),
        'INVALID_OPTION',
        { field: 'transport.customs.packages' },
      )
  })

  test.each([52, 110] as const)('a package that is not an object is refused on a %p', (type) => {
    for (const pack of [null, [], 'TipoBultos', 13])
      expectError(
        () =>
          withBoth(type, undefined, {
            ...ports,
            receiverCountry: 225,
            transportRoute: 4,
            totalPackages: 1,
            packages: [pack],
          }),
        'INVALID_OPTION',
        { field: 'transport.customs.packages[0]' },
      )
  })

  // An object whose tag, as `Object.prototype.toString` gives it, is not `Object`: a date, a `String`, `Number` or
  // `Boolean` object, a map, a set, a pattern, an error, a promise, a function. Each would be read as an area or a
  // package with no field in it.
  const BUILT_INS: readonly unknown[] = [
    new Date(0),
    Object('Aduana'),
    Object(906),
    Object(true),
    new Map([['loadingPort', 906]]),
    new Set([906]),
    /906/,
    new Error('906'),
    Promise.resolve(906),
    () => ports,
  ]
  const exportArea = { ...ports, receiverCountry: 225, transportRoute: 4 }

  test.each([52, 33, 110, 111, 112] as const)(
    'an area or a package that is a built-in object other than a plain one is refused on a %p',
    (type) => {
      for (const value of BUILT_INS) {
        expectError(() => withBoth(type, undefined, value), 'INVALID_OPTION', { field: 'transport.customs' })
        expectError(
          () => withBoth(type, undefined, { ...exportArea, totalPackages: 1, packages: [value] }),
          'INVALID_OPTION',
          { field: 'transport.customs.packages[0]' },
        )
      }
    },
  )

  // What the rest of the library reads: an object made by a class of the caller's, as a layer of validation may give
  // one, or with no prototype, is read as its fields.
  test.each([52, 33, 110, 111, 112] as const)(
    'an area or a package made by a class, or with no prototype, is read as its fields on a %p',
    (type) => {
      class Area {
        readonly loadingPort = 906
        readonly receiverCountry = 225
        readonly transportRoute = 4
        get unloadingPort(): number {
          return 211
        }
      }
      class Pack {
        readonly code = 75
        readonly count = 1
      }
      const area = new Area() as unknown as CustomsInput
      expect(withBoth(type, undefined, area).header.transport?.customs).toEqual(exportArea)
      const bare = Object.assign(Object.create(null) as object, exportArea)
      expect(withBoth(type, undefined, bare).header.transport?.customs).toEqual(exportArea)
      const packed = {
        ...exportArea,
        totalPackages: 2,
        packages: [new Pack(), Object.assign(Object.create(null), { code: 75 })],
      }
      expect(withBoth(type, undefined, packed).header.transport?.customs?.packages).toEqual([
        { code: 75, count: 1 },
        { code: 75 },
      ])
    },
  )

  // `map` would pass over a hole and write the list with it. A list of three packages with a hole at one place, as
  // `[pack, , pack]` writes one.
  test.each([52, 33, 110, 111, 112] as const)('a hole in the package types is refused on a %p', (type) => {
    for (const at of [0, 1, 2]) {
      const packages: PackageType[] = new Array(3)
      for (const index of [0, 1, 2]) if (index !== at) packages[index] = { code: 75, count: 1 }
      expect(at in packages).toBe(false)
      expectError(() => withBoth(type, undefined, { ...exportArea, totalPackages: 3, packages }), 'INVALID_OPTION', {
        field: `transport.customs.packages[${at}]`,
      })
    }
  })
})

// What the schema and Formato DTE 2.5 hold the area to on an export document, held on a guide too.
describe('the values of the area on a guide', () => {
  const guideWith = (customs: object): Document => withBoth(52, undefined, { ...ports, ...customs })

  test('codes, counts, weights to two decimals, amounts to four, texts and the RUT, as on an export document', () => {
    const doc = guideWith({
      saleClauseTotal: 1234.567,
      transportName: '  MV "Pacific" Star ',
      carrierRut: '12.345.678-5',
      grossWeight: 18450.756,
      grossWeightUnit: 6,
      freight: 1250.123456,
      insurance: 75.5,
    })
    expect(doc.header.transport?.customs).toEqual({
      ...ports,
      saleClauseTotal: 1234.57,
      transportName: 'MV Pacific Star',
      carrierRut: RECEIVER_RUT,
      grossWeight: 18450.76,
      grossWeightUnit: 6,
      freight: 1250.1235,
      insurance: 75.5,
    })
  })

  test.each<[string, object]>([
    ['saleModality', { saleModality: 100 }],
    ['saleClause', { saleClause: 0 }],
    ['transportRoute', { transportRoute: 1.5 }],
    ['loadingPort', { loadingPort: 10000 }],
    ['unloadingPort', { unloadingPort: '211' }],
    ['tare', { tare: 10_000_000 }],
    ['tareUnit', { tare: 1, tareUnit: 100 }],
    ['totalItems', { totalItems: 0 }],
    ['totalPackages', { totalPackages: -1 }],
    ['receiverCountry', { receiverCountry: 1000 }],
    ['destinationCountry', { destinationCountry: null }],
    ['packages', { totalPackages: 11, packages: Array.from({ length: 11 }, () => ({ code: 75, count: 1 })) }],
    ['packages[0].code', { totalPackages: 1, packages: [{ code: 1000, marks: 'S/M' }] }],
    ['packages[0].count', { totalPackages: 1, packages: [{ code: 75, count: 0 }] }],
  ])('a %s its schema type does not admit is refused', (field, customs) => {
    expectError(() => guideWith(customs), 'INVALID_OPTION', { field: `transport.customs.${field}` })
  })

  // `TipoBultos` occurs up to 10 times in the schema.
  test.each([52, 110] as const)('ten package types are written on a %p, and an eleventh is refused', (type) => {
    const packed = (count: number) => ({
      ...ports,
      receiverCountry: 225,
      transportRoute: 4,
      totalPackages: count,
      packages: Array.from({ length: count }, (_, index) => ({ code: 75, count: 1, seal: `S-${index}` })),
    })
    const written = sii(withBoth(type, undefined, packed(10))).Encabezado.Transporte?.Aduana?.TipoBultos
    expect(written?.map(({ Sello }) => Sello)).toEqual(Array.from({ length: 10 }, (_, index) => `S-${index}`))
    expectError(() => withBoth(type, undefined, packed(11)), 'INVALID_OPTION', { field: 'transport.customs.packages' })
  })

  test.each([
    ['saleClauseTotal', 0.001],
    ['freight', 0],
    ['insurance', -1],
    ['grossWeight', 100_000_000],
    ['netWeight', Number.NaN],
  ] as const)('a %s of %p is refused', (field, value) => {
    expectError(() => guideWith({ [field]: value }), 'INVALID_AMOUNT', { field: `transport.customs.${field}` })
  })

  test('a carrier RUT that is not a RUT is refused with its field', () => {
    expectError(() => guideWith({ carrierRut: '12345678-9' }), 'INVALID_RUT', {
      field: 'transport.customs.carrierRut',
    })
  })

  test.each([
    ['transportName', 'NombreTransp', 40],
    ['carrierName', 'NomCiaTransp', 40],
    ['carrierAdditionalId', 'IdAdicTransp', 20],
    ['booking', 'Booking', 20],
    ['operator', 'Operador', 20],
    ['loadingPortAdditionalId', 'IdAdicPtoEmb', 20],
    ['unloadingPortAdditionalId', 'IdAdicPtoDesemb', 20],
  ] as const)('%s is held to the %s of the schema, %p characters, once sanitized', (field, tag, limit) => {
    expect(FIELD_LIMITS[tag]).toBe(limit)
    const fits = 'x'.repeat(limit)
    expect(guideWith({ [field]: `"${fits}"` }).header.transport?.customs?.[field]).toBe(fits)
    expectError(() => guideWith({ [field]: `${fits}x` }), 'FIELD_TOO_LONG', {
      field: tag,
      maxLength: limit,
      length: limit + 1,
    })
  })

  test.each([
    ['marks', 'Marcas', 255],
    ['containerId', 'IdContainer', 25],
    ['seal', 'Sello', 20],
    ['sealIssuer', 'EmisorSello', 70],
  ] as const)('a package’s %s is held to the %s of the schema, %p characters', (field, tag, limit) => {
    const pack = (value: string) => ({ totalPackages: 1, packages: [{ code: 75, count: 1, [field]: value }] })
    expect(guideWith(pack('x'.repeat(limit))).header.transport?.customs?.packages?.[0]?.[field]).toHaveLength(limit)
    expectError(() => guideWith(pack('x'.repeat(limit + 1))), 'FIELD_TOO_LONG', { field: tag, maxLength: limit })
  })

  test('the identifier is held to the 20 characters of IdAdicEmisor, once sanitized', () => {
    expect(FIELD_LIMITS.IdAdicEmisor).toBe(20)
    expect(withBoth(52, ` "${'E'.repeat(20)}" `, undefined).header.issuer.additionalId).toBe('E'.repeat(20))
    expectError(() => withBoth(52, 'E'.repeat(21), undefined), 'FIELD_TOO_LONG', {
      field: 'IdAdicEmisor',
      maxLength: 20,
      length: 21,
    })
  })
})

// The conditions the format gives a guide that it gives an export invoice too, cited in `assertCustoms`.
describe('what the format asks of the area on a guide', () => {
  test('packages only with their total, on a guide and on every type of Documento', () => {
    for (const type of [52, 33] as const)
      expectError(() => withBoth(type, undefined, { packages: [{ code: 75, count: 1 }] }), 'MISSING_FIELD', {
        field: 'transport.customs.totalPackages',
      })
  })

  // Formato DTE 2.5 marks the three units 2 on a guide as on an export invoice (fields 89, 91 and 93, page 27); field
  // 91 gives a guide a condition of its own, "En Guías: obligatorio sólo para Indicador tipo traslado = 8 y 9".
  test.each([1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'on a guide of transfer type %p the tare and the net weight are asked for their units',
    (transferType) => {
      for (const [unit, weight] of [
        ['tareUnit', { tare: 100 }],
        ['netWeightUnit', { netWeight: 90.25 }],
      ] as const)
        expectError(() => withBoth(52, undefined, weight, {}, transferType), 'MISSING_FIELD', {
          field: `transport.customs.${unit}`,
        })
    },
  )

  test.each([8, 9])('on a guide of transfer type %p the gross weight is asked for its unit', (transferType) => {
    expectError(() => withBoth(52, undefined, { grossWeight: 100.5 }, {}, transferType), 'MISSING_FIELD', {
      field: 'transport.customs.grossWeightUnit',
    })
  })

  test.each([1, 2, 3, 4, 5, 6, 7])(
    'on a guide of transfer type %p the gross weight is written without its unit',
    (transferType) => {
      const doc = withBoth(52, undefined, { grossWeight: 100.5 }, {}, transferType)
      expect(sii(doc).Encabezado.Transporte?.Aduana).toEqual({ PesoBruto: 100.5 })
      expect(doc.warnings).toBeUndefined()
    },
  )

  test('on any other type of Documento no weight is asked for its unit', () => {
    for (const weight of [{ tare: 100 }, { grossWeight: 100.5 }, { netWeight: 90.25 }])
      expect(withBoth(33, undefined, weight).header.transport?.customs).toEqual(weight)
  })

  test('on a guide a package that is not a container is asked for its marks', () => {
    const packed = (type: DocumentType, code: number) =>
      withBoth(type, undefined, { totalPackages: 1, packages: [{ code, count: 1 }] })
    for (const code of [73, 74, 75, 76, 78])
      expect(packed(52, code).header.transport?.customs?.packages).toHaveLength(1)
    for (const code of [13, 77])
      expectError(() => packed(52, code), 'MISSING_FIELD', { field: 'transport.customs.packages[0].marks' })
    expect(packed(33, 13).header.transport?.customs?.packages).toEqual([{ code: 13, count: 1 }])
  })

  test('an export invoice is asked for what it was asked for before, in the order it was', () => {
    expectError(() => withBoth(110, undefined, { tare: 1 }), 'MISSING_FIELD', {
      field: 'transport.customs.receiverCountry',
    })
    expectError(() => withBoth(110, undefined, { tare: 1, receiverCountry: 225, transportRoute: 4 }), 'MISSING_FIELD', {
      field: 'transport.customs.tareUnit',
    })
  })
})

describe('the texts of the area and the identifier', () => {
  test('are read with the issuer and after the transport, each problem with its path', () => {
    const input = inputOf(52, {
      issuer: { ...issuer, additionalId: 'E'.repeat(21) },
      transport: {
        licensePlate: 'ABCD123456',
        customs: {
          transportName: 'T'.repeat(41),
          totalPackages: 1,
          packages: [{ code: 13, count: 1, marks: 'Marca Ω' }],
        },
      },
      woodHandling: {
        originCommune: 10203,
        originBlock: 15,
        originLot: 307,
        managementPlan: 'P'.repeat(41),
        originLatitude: '-38.61742',
        originLongitude: '-72.85033',
        referenceSystem: 1,
      },
    })
    expect(findTextProblems(input)).toEqual({
      problems: [
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'issuer.additionalId' }),
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'transport.licensePlate' }),
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'transport.customs.transportName' }),
        expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path: 'transport.customs.packages[0].marks' }),
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'woodHandling.managementPlan' }),
      ],
      stoppedBy: null,
    })
    expectError(() => createDocument(input), 'FIELD_TOO_LONG', { field: 'IdAdicEmisor' })
  })

  test('a signed guide carries them where its schema declares them, its letters as given', () => {
    const signed = issue(withInput(52, 'Año-7', { transportName: 'Ñandú del Sur', ...ports }))
    expect(verifyDocumentSignature(signed.xml).valid).toBe(true)
    expect(signed.xml).toContain('<IdAdicEmisor>Año-7</IdAdicEmisor></Emisor>')
    expect(signed.xml).toContain(
      '<Aduana><NombreTransp>Ñandú del Sur</NombreTransp><CodPtoEmbarque>906</CodPtoEmbarque>',
    )
  })
})

describe('what reads a document of Documento with them', () => {
  test.each([33, 52] as const)('a %p reads back from its SII shape as it was built', (type) => {
    const { warnings: _told, ...doc } = withBoth(type, ID, wholeCustoms, {}, 1)
    expect(fromSiiDocument(toSiiDocument(doc))).toEqual(doc)
  })

  test('an area in part is read in part', () => {
    const written = sii(withBoth(52, undefined, ports))
    const read = fromSiiDocument({
      ...written,
      Encabezado: { ...written.Encabezado, Transporte: { Patente: 'ABCD12', Aduana: { CodPtoEmbarque: 906 } } },
    })
    expect(read.header.transport).toStrictEqual({ licensePlate: 'ABCD12', customs: { loadingPort: 906 } })
  })

  // What a reader of XML may give for an element that is no area: `null`, an empty element or text alone as a text,
  // a repeated element as a list, an element with no children, and one whose children or attributes, as a reader that
  // keeps them gives them, are none of the area's, or whose only child is an empty list of packages: an element that
  // writes no element of the area. Each is read as no area, on every type, as `createDocument` writes none on a type of
  // `Documento`.
  const NO_AREA: readonly [string, unknown][] = [
    ['null', null],
    ['an empty element', ''],
    ['text alone', 'Aduana'],
    ['a repeated element', [{ CodPtoEmbarque: 906 }, { CodPtoEmbarque: 905 }]],
    ['an element with no children', {}],
    ['an element with an attribute alone', { '@_a': '1' }],
    ['an element with children the area does not have', { Puerto: 906, '#text': 'x' }],
    ['an element with an empty list of packages', { TipoBultos: [] }],
  ]
  const received = (type: DocumentType, aduana: unknown): SiiDocumento => {
    const written = sii(withBoth(type, undefined, { ...ports, receiverCountry: 225, transportRoute: 4 }))
    return {
      ...written,
      Encabezado: { ...written.Encabezado, Transporte: { Patente: 'ABCD12', Aduana: aduana } },
    } as unknown as SiiDocumento
  }

  test.each(NO_AREA)('an Aduana that is %s is read as no area', (_name, aduana) => {
    for (const type of [33, 52, 110, 111] as const)
      expect(fromSiiDocument(received(type, aduana)).header.transport).toStrictEqual({ licensePlate: 'ABCD12' })
  })

  // A list of packages that is not empty is an element of the area, alone as much as beside others.
  const PACKAGES_ALONE = { TipoBultos: [{ CodTpoBultos: 13, Marcas: 'ANDES' }] }

  test('an Aduana whose only child is a list of packages is read as that list', () => {
    for (const type of [33, 52, 110, 111] as const)
      expect(fromSiiDocument(received(type, PACKAGES_ALONE)).header.transport).toStrictEqual({
        licensePlate: 'ABCD12',
        customs: { packages: [{ code: 13, marks: 'ANDES' }] },
      })
  })

  // Read, written to the SII's shape and read again, a document comes back the same.
  test.each([
    ...NO_AREA,
    ['a list of packages alone', PACKAGES_ALONE],
    ['an area in part', { CodPtoEmbarque: 906, TipoBultos: [{}] }],
    ['a whole area', wholeAduana],
  ])('a document whose Aduana is %s reads the same once written again', (_name, aduana) => {
    for (const type of [33, 52, 110, 111] as const) {
      const read = fromSiiDocument(received(type, aduana))
      expect(fromSiiDocument(toSiiDocument(read))).toStrictEqual(read)
    }
  })

  // Formato DTE 2.5 marks most fields of the area I or P on every type, to be printed (page 11), and the identifier with
  // an `M` its legend does not define.
  test('the printed sample prints the area of a signed guide under its transport, and no identifier', async () => {
    const [printable] = parsePrintableDocuments(issue(withInput(52, ID, wholeCustoms)).xml)
    expect(printable.transport?.customs).toMatchObject({ loadingPort: 906, totalPackages: 801 })
    const text = await pdfText(await renderPrintedSample(printable, { now: () => FIXED_NOW }))
    const printed = [
      'Modalidad de Venta: \nA FIRME',
      'Cláusula de Venta: \nCFR',
      'Vía de Transporte: \nMARÍTIMA, FLUVIAL Y LACUSTRE',
      'Puerto de Embarque: \nSAN ANTONIO',
      'Puerto de Desembarque: \nTAMPICO',
      'Peso Bruto: \n18.450,75 KN',
      'Total Bultos: \n801',
      'Marcas: \nANDES MIAMI 1-800',
      'País Destino: \nESTADOS UNIDOS DE AMÉRICA',
    ]
    const at = printed.map((one) => text.indexOf(one))
    expect(at).not.toContain(-1)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(text.indexOf('Tipo de Traslado: ')).toBeLessThan(at[0])
    expect(text).not.toContain(ID)
  })

  test('the books of guides and of sales and purchases carry neither: their schemas declare no element for them', () => {
    const plain = createDocument(inputOf(52))
    expect(guideEntryFromDocument(withBoth(52, ID, wholeCustoms))).toEqual(guideEntryFromDocument(plain))
    const invoice = createDocument(inputOf(33))
    for (const operation of ['sale', 'purchase'] as const)
      expect(bookEntryFromDocument(withBoth(33, ID, wholeCustoms), { bookRut: ISSUER_RUT, operation })).toEqual(
        bookEntryFromDocument(invoice, { bookRut: ISSUER_RUT, operation }),
      )
  })

  test('the codes of a guide’s area are held to the customs tables as an export document’s are', () => {
    expect(unknownCustomsCodes(withBoth(52, undefined, { loadingPort: 9998 }))).toEqual([
      { field: 'transport.customs.loadingPort', code: 9998, table: 'ports' },
    ])
  })
})
