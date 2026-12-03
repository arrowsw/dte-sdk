import { FOREIGN_RECEIVER_RUT } from '../src/catalogs/codes'
import type { DocumentType } from '../src/catalogs/document-types'
import { createDocument, FIELD_LIMITS, findTextProblems } from '../src/document/create'
import { DteError } from '../src/errors'
import { fromSiiDocument, toSiiDocument } from '../src/model/codec'
import type { Document, DocumentInput, WoodHandling } from '../src/model/document'
import type { SiiDocumento } from '../src/model/sii'
import { toSiiRut } from '../src/model/rut'
import { ISSUER_RUT, PRINCIPAL_RUT, RECEIVER_RUT, SUPPLIER_RUT } from './support/fixtures'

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

// The smallest document of each type, as the other suites build it.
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
              items: [{ name: 'Trozos de pino', quantity: 30, unit: 'M3', unitPrice: 42000 }].map((item) =>
                type === 43 ? { ...item, settledDocumentType: '33' } : item,
              ),
              options: type === 52 ? { transferType: 1 } : undefined,
              references:
                type === 56 || type === 61 ? [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }] : undefined,
            }
  return { ...document, ...overrides }
}

// Invented: the rolls, the plan, the notice and the coordinates are no property's.
const wood: WoodHandling = {
  originCommune: 10203,
  originBlock: 15,
  originLot: 307,
  destinationCommune: 10305,
  destinationBlock: 2,
  destinationLot: 88,
  managementPlan: 'PM-0451/2025',
  executionNotice: 'AEF-0217',
  originLatitude: '-38.61742',
  originLongitude: '-72.85033',
  destinationLatitude: '-38.70315',
  destinationLongitude: '-72.59468',
  referenceSystem: 1,
}
// What `DTE_v10.xsd` requires of the block, and nothing else.
const required: WoodHandling = {
  originCommune: 10203,
  originBlock: 15,
  originLot: 307,
  managementPlan: 'No tiene',
  originLatitude: '-38.61742',
  originLongitude: '-72.85033',
  referenceSystem: 1,
}
const withWood = (type: DocumentType, block: unknown, overrides: Partial<DocumentInput> = {}): Document =>
  createDocument(inputOf(type, { woodHandling: block as WoodHandling, ...overrides }))
const sii = (doc: Document): SiiDocumento => toSiiDocument(doc)

const ROLL_FIELDS = [
  'originCommune',
  'originBlock',
  'originLot',
  'destinationCommune',
  'destinationBlock',
  'destinationLot',
] as const
const TEXT_FIELDS = [
  ['managementPlan', 'CodPlanConaf', 40],
  ['executionNotice', 'AvisoEjecucionFaena', 40],
  ['originLatitude', 'LatitudOrigenMadera', 30],
  ['originLongitude', 'LongitudOrigenMadera', 30],
  ['destinationLatitude', 'LatitudDestinoMadera', 30],
  ['destinationLongitude', 'LongitudDestinoMadera', 30],
] as const

// Formato DTE 2.5, section I (pages 49 and 50): "Datos de manejo de la madera", the marks 1 0 1 0 0 0 0 0 0 0 (the
// notice of the felling works 3 0 3 0 0 0 0 0 0 0), an invoice and a dispatch guide; `DTE_v10.xsd` declares
// `ManejoMadera` under `Documento` alone, after `Referencia` and before `Comisiones`, with its own required elements.
describe('the handling of the wood (ManejoMadera)', () => {
  test('a whole block on an invoice is written as given, after the references, in the order of the schema', () => {
    const references = [{ documentType: 52, folio: 31, date: '2026-11-14' }]
    const doc = withWood(33, wood, { references })
    expect(doc.woodHandling).toEqual(wood)
    expect(doc.warnings).toBeUndefined()
    const written = sii(doc)
    expect(Object.keys(written)).toEqual(['Encabezado', 'Detalle', 'Referencia', 'ManejoMadera'])
    expect(Object.entries(written.ManejoMadera ?? {})).toEqual([
      ['ComunaRolOrigen', 10203],
      ['MnzRolOrigen', 15],
      ['PrdRolOrigen', 307],
      ['ComunaRolDestino', 10305],
      ['MnzRolDestino', 2],
      ['PrdRolDestino', 88],
      ['CodPlanConaf', 'PM-0451/2025'],
      ['AvisoEjecucionFaena', 'AEF-0217'],
      ['LatitudOrigenMadera', '-38.61742'],
      ['LongitudOrigenMadera', '-72.85033'],
      ['LatitudDestinoMadera', '-38.70315'],
      ['LongitudDestinoMadera', '-72.59468'],
      ['SistemareferenciaMadera', 1],
    ])
  })

  test('a guide takes the block with what the schema requires and no more', () => {
    const doc = withWood(52, required)
    // Strictly: a field left out is not a key of the block.
    expect(doc.woodHandling).toStrictEqual(required)
    expect(doc.warnings).toBeUndefined()
    expect(Object.keys(sii(doc).ManejoMadera ?? {})).toEqual([
      'ComunaRolOrigen',
      'MnzRolOrigen',
      'PrdRolOrigen',
      'CodPlanConaf',
      'LatitudOrigenMadera',
      'LongitudOrigenMadera',
      'SistemareferenciaMadera',
    ])
  })

  test('the block goes before the commissions, as Documento declares them', () => {
    const doc = withWood(56, required, {
      commissions: [{ kind: 'commission', description: 'Comisión de venta', netValue: 1000 }],
    })
    expect(Object.keys(sii(doc))).toEqual(['Encabezado', 'Detalle', 'Referencia', 'ManejoMadera', 'Comisiones'])
  })

  test('a document without it carries no woodHandling and writes no ManejoMadera', () => {
    const doc = createDocument(inputOf(33))
    expect(doc).not.toHaveProperty('woodHandling')
    expect(sii(doc)).not.toHaveProperty('ManejoMadera')
  })

  test.each([33, 52] as const)('on a %p, a type the format gives it to, nothing is told', (type) => {
    expect(withWood(type, wood).warnings).toBeUndefined()
  })

  test.each([34, 46, 56, 61] as const)(
    'on a %p, where the format marks it 0 and Documento takes it, it is written and told',
    (type) => {
      const doc = withWood(type, wood)
      expect(doc.woodHandling).toEqual(wood)
      expect(sii(doc).ManejoMadera).toBeDefined()
      expect(doc.warnings).toEqual([{ rule: 'excludedByFormat', field: 'woodHandling' }])
    },
  )

  test.each([39, 41, 43, 110, 111, 112] as const)(
    'on a %p it is refused: the schema of its root declares no ManejoMadera',
    (type) => {
      expect(createDocument(inputOf(type))).not.toHaveProperty('woodHandling')
      expectError(() => withWood(type, wood), 'INVALID_OPTION', { field: 'woodHandling' })
    },
  )

  test('on a type that does not take it, the refusal comes before the block is read', () => {
    expectError(() => withWood(43, {}), 'INVALID_OPTION', { field: 'woodHandling' })
    expectError(() => withWood(39, null), 'INVALID_OPTION', { field: 'woodHandling' })
  })

  test.each([
    ['null', null],
    ['a text', 'ManejoMadera'],
    ['a number', 1],
    ['an empty list', []],
    ['a list of blocks', [{ ...wood }]],
  ])('a block given as %s is refused as a value', (_name, block) => {
    expectError(() => withWood(33, block), 'INVALID_OPTION', { field: 'woodHandling' })
  })

  test.each([
    'originCommune',
    'originBlock',
    'originLot',
    'managementPlan',
    'originLatitude',
    'originLongitude',
    'referenceSystem',
  ] as const)('the schema requires %s: a block without it is refused', (field) => {
    const { [field]: _left, ...rest } = required
    expectError(() => withWood(33, rest), 'MISSING_FIELD', { field: `woodHandling.${field}` })
  })

  test.each(['managementPlan', 'originLatitude', 'originLongitude'] as const)(
    'a %s that sanitizes to nothing is missing',
    (field) => {
      expectError(() => withWood(33, { ...required, [field]: ' "" ' }), 'MISSING_FIELD', {
        field: `woodHandling.${field}`,
      })
    },
  )

  test('an optional text that sanitizes to nothing is left out', () => {
    const doc = withWood(33, {
      ...required,
      executionNotice: '  ',
      destinationLatitude: '',
      destinationLongitude: "''",
    })
    expect(doc.woodHandling).toEqual(required)
  })

  // `ComunaRolOrigen` and the five others are each an `xs:positiveInteger` of six digits at most.
  test.each(ROLL_FIELDS)('%s is a whole number from 1 to 999999', (field) => {
    for (const value of [1, 999999]) expect(withWood(33, { ...wood, [field]: value }).woodHandling?.[field]).toBe(value)
    for (const value of [0, -1, 1.5, 1_000_000, Number.NaN, Number.POSITIVE_INFINITY, '12', null])
      expectError(() => withWood(33, { ...wood, [field]: value }), 'INVALID_OPTION', {
        field: `woodHandling.${field}`,
      })
  })

  // `SistemareferenciaMadera` is an `xs:positiveInteger` of one digit; the format gives 1, WGS84, alone.
  test('the reference system is a whole number from 1 to 9', () => {
    for (const value of [1, 9]) {
      const doc = withWood(33, { ...wood, referenceSystem: value })
      expect(doc.woodHandling?.referenceSystem).toBe(value)
      expect(sii(doc).ManejoMadera?.SistemareferenciaMadera).toBe(value)
    }
    for (const value of [0, 10, -1, 1.5, '1', null])
      expectError(() => withWood(33, { ...wood, referenceSystem: value }), 'INVALID_OPTION', {
        field: 'woodHandling.referenceSystem',
      })
  })

  test.each(TEXT_FIELDS)('%s is held to the %s of the schema, %p characters', (field, tag, limit) => {
    expect(FIELD_LIMITS[tag]).toBe(limit)
    const fits = 'x'.repeat(limit)
    expect(withWood(33, { ...wood, [field]: fits }).woodHandling?.[field]).toBe(fits)
    expectError(() => withWood(33, { ...wood, [field]: `${fits}x` }), 'FIELD_TOO_LONG', {
      field: tag,
      maxLength: limit,
      length: limit + 1,
    })
  })

  test('its texts are sanitized as every other text: a typographic minus is a hyphen, a quote is dropped', () => {
    const doc = withWood(33, {
      ...wood,
      managementPlan: ' Resolución "PM-0451" ',
      originLatitude: '−38.61742',
      destinationLongitude: '–72.59468',
    })
    expect(doc.woodHandling).toMatchObject({
      managementPlan: 'Resolución PM-0451',
      originLatitude: '-38.61742',
      destinationLongitude: '-72.59468',
    })
  })

  test('a text is held to its length once sanitized, not as it came', () => {
    const latitude = `-38.${'1'.repeat(26)}`
    expect(latitude).toHaveLength(30)
    const doc = withWood(33, { ...wood, originLatitude: `"${latitude}"`, managementPlan: ` ${'P'.repeat(40)} ` })
    expect(doc.woodHandling).toMatchObject({ originLatitude: latitude, managementPlan: 'P'.repeat(40) })
    expect(doc.warnings).toBeUndefined()
  })

  test('a character with no form in ISO-8859-1 is refused with the path of its text', () => {
    expectError(() => withWood(33, { ...wood, executionNotice: 'AEF Ω' }), 'ENCODING_UNSUPPORTED_CHAR', {
      field: 'AvisoEjecucionFaena',
    })
  })

  test('its texts are read after the transport, each problem with its path', () => {
    const input = inputOf(52, {
      issuer: { ...issuer, supplierName: 'F'.repeat(101) },
      transport: { licensePlate: 'ABCD123456' },
      woodHandling: { ...wood, managementPlan: 'P'.repeat(41), originLatitude: '-38.6 Ω' },
    })
    expect(findTextProblems(input)).toEqual({
      problems: [
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'issuer.supplierName' }),
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'transport.licensePlate' }),
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'woodHandling.managementPlan' }),
        expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path: 'woodHandling.originLatitude' }),
      ],
      stoppedBy: null,
    })
    expectError(() => createDocument(input), 'FIELD_TOO_LONG', { field: 'RznSocProveedor' })
  })

  test('it is told after the principal and the bases, as the XML has them', () => {
    const doc = withWood(46, wood, { principalRut: PRINCIPAL_RUT, marginBase: 5000 })
    expect(doc.warnings).toEqual([
      { rule: 'excludedByFormat', field: 'principalRut' },
      { rule: 'excludedByFormat', field: 'marginBase' },
      { rule: 'excludedByFormat', field: 'woodHandling' },
    ])
  })

  // Code 24, a liquor, whose rate in the table of the format is not 20.5.
  test('it is told before the warnings of the taxes', () => {
    const doc = withWood(56, required, {
      items: [{ name: 'Pisco', quantity: 1, unitPrice: 1000, additionalTaxCodes: [24] }],
      additionalTaxes: [{ taxCode: 24, rate: 20.5 }],
    })
    expect(doc.warnings).toEqual([
      { rule: 'excludedByFormat', field: 'woodHandling' },
      { rule: 'taxRate', field: 'additionalTaxes[0].rate' },
    ])
  })

  test('the codec writes no block on a receipt, whose schema has no element for it', () => {
    const doc = createDocument(inputOf(39))
    const handmade: Document = { ...doc, woodHandling: wood }
    expect(sii(handmade)).not.toHaveProperty('ManejoMadera')
    expect(sii({ ...handmade, header: { ...doc.header, type: 33 } })).toHaveProperty('ManejoMadera')
  })

  test.each([33, 52] as const)('a %p with the block reads back as it was built', (type) => {
    const doc = withWood(type, wood, { issuer: { ...issuer, supplierRut: SUPPLIER_RUT, supplierName: 'Forestal' } })
    expect(fromSiiDocument(toSiiDocument(doc))).toEqual(doc)
    expect(fromSiiDocument(toSiiDocument(withWood(type, required))).woodHandling).toStrictEqual(required)
  })

  test('a document read without the block carries no woodHandling', () => {
    expect(fromSiiDocument(toSiiDocument(createDocument(inputOf(33))))).not.toHaveProperty('woodHandling')
  })

  // What a reader of XML may give for an element that is no block: `null`, an empty element or text alone as a text,
  // a repeated element as a list. Each is read as no block, as the document was read before the block was modeled.
  test.each([
    ['null', null],
    ['an empty element', ''],
    ['text alone', 'No tiene'],
    ['a repeated element', [{ ComunaRolOrigen: 10203 }, { ComunaRolOrigen: 10305 }]],
    ['an element with no children', {}],
  ])('a ManejoMadera that is %s is read as no block', (_name, block) => {
    const written = sii(createDocument(inputOf(33)))
    const read = fromSiiDocument({ ...written, ManejoMadera: block } as unknown as SiiDocumento)
    expect(read).not.toHaveProperty('woodHandling')
    expect(read).toEqual(fromSiiDocument(written))
  })

  test('a block in part is read in part, as every other element is', () => {
    const written = sii(createDocument(inputOf(33)))
    const read = fromSiiDocument({ ...written, ManejoMadera: { ComunaRolOrigen: 10203 } } as unknown as SiiDocumento)
    expect(read.woodHandling).toStrictEqual({ originCommune: 10203 })
  })
})

// Res. Ex. SII N° 75 of 2024, resolutivo 1°, number 1: "en formato Grados Decimales (DD) estándar WGS84 en su modalidad
// decimal", and its note 1, "grados sexagesimales en notación decimal"; Formato DTE 2.5, page 50, "en el estándar WGS84
// en su modalidad decimal". The schema takes any text of 30 characters, so a coordinate that is not a decimal number
// written with a point, within the notation's own range, is written and told.
describe('the coordinates in decimal degrees (decimalDegrees)', () => {
  const COORDINATES = ['originLatitude', 'originLongitude', 'destinationLatitude', 'destinationLongitude'] as const
  const told = (field: string) => ({ rule: 'decimalDegrees', field: `woodHandling.${field}` })

  test.each(COORDINATES)('a %s in decimal degrees within its range is told nothing', (field) => {
    const limit = field.endsWith('Latitude') ? '90' : '180'
    for (const value of [`-${limit}`, limit, `+${limit}.0`, '0', '-38.61742', '12', '007.5']) {
      const doc = withWood(33, { ...wood, [field]: value })
      expect(doc.woodHandling?.[field]).toBe(value)
      expect(doc.warnings).toBeUndefined()
    }
  })

  test.each(COORDINATES)('a %s that is not, or is out of range, is written and told', (field) => {
    const limit = field.endsWith('Latitude') ? 90 : 180
    for (const value of [
      '-38,61742',
      'ninety',
      '38.',
      '.5',
      '1e1',
      '- 38.6',
      '38.6S',
      `-${limit}.000001`,
      `${limit + 1}`,
      `+${limit}.5`,
    ]) {
      const doc = withWood(33, { ...wood, [field]: value })
      expect(doc.woodHandling?.[field]).toBe(value)
      expect(doc.warnings).toEqual([told(field)])
    }
  })

  test('a coordinate in degrees, minutes and seconds, which sanitizing changes, is told', () => {
    for (const value of ['38°36\'02.7"S', '38°36′02.7″S']) {
      const input = inputOf(33, { woodHandling: { ...wood, originLatitude: value } })
      expect(findTextProblems(input)).toEqual({ problems: [], stoppedBy: null })
      const doc = createDocument(input)
      expect(doc.woodHandling?.originLatitude).toBe('38°3602.7S')
      expect(doc.warnings).toEqual([told('originLatitude')])
    }
  })

  test('a typographic minus, which sanitizing writes as a hyphen, gives a decimal number', () => {
    expect(withWood(33, { ...wood, originLatitude: '−38.61742' }).warnings).toBeUndefined()
  })

  test('the four are told in the order of the block', () => {
    const doc = withWood(33, {
      ...wood,
      originLatitude: '-91',
      originLongitude: '-181',
      destinationLatitude: '91',
      destinationLongitude: '181',
    })
    expect(doc.warnings).toEqual(COORDINATES.map(told))
  })

  test('each coordinate is told, in the order of the block, after the block itself', () => {
    const doc = withWood(46, { ...wood, originLatitude: '-91', destinationLongitude: '72,59' })
    expect(doc.warnings).toEqual([
      { rule: 'excludedByFormat', field: 'woodHandling' },
      told('originLatitude'),
      told('destinationLongitude'),
    ])
  })
})

// `DTE_v10.xsd`, `Documento/Encabezado/Emisor`: `RUTProveedor` and `RznSocProveedor`, after `IdAdicEmisor`, both
// optional, "RUT del Proveedor de madera" and "Nombre o Razon Social del Proveedor de madera". `Liquidacion`,
// `Exportaciones` and the issuer of a receipt declare neither.
describe('the supplier the issuer names (RUTProveedor, RznSocProveedor)', () => {
  const named = (type: DocumentType, supplier: Record<string, unknown>): Document =>
    createDocument(inputOf(type, { issuer: { ...issuer, ...supplier } as DocumentInput['issuer'] }))

  test('the RUT is taken in any shape, checked with rut.ts, and the name is sanitized', () => {
    const doc = named(33, { supplierRut: '18.264.950-3', supplierName: ' Forestal "Los Coigües" Ltda ' })
    expect(doc.header.issuer).toMatchObject({ supplierRut: SUPPLIER_RUT, supplierName: 'Forestal Los Coigües Ltda' })
    expect(doc.warnings).toBeUndefined()
  })

  test('neither is in the issuer when it is not given', () => {
    const doc = createDocument(inputOf(33))
    expect(doc.header.issuer).not.toHaveProperty('supplierRut')
    expect(doc.header.issuer).not.toHaveProperty('supplierName')
    expect(sii(doc).Encabezado.Emisor).not.toHaveProperty('RUTProveedor')
    expect(sii(doc).Encabezado.Emisor).not.toHaveProperty('RznSocProveedor')
  })

  test.each([33, 34, 46, 52, 56, 61] as const)('on a %p both are written last in the issuer, told nothing', (type) => {
    const doc = named(type, { supplierRut: SUPPLIER_RUT, supplierName: 'Forestal Los Coigües Ltda' })
    expect(doc.warnings).toBeUndefined()
    const emisor = Object.entries(sii(doc).Encabezado.Emisor)
    expect(emisor.slice(-3)).toEqual([
      ['CiudadOrigen', 'Santiago'],
      ['RUTProveedor', SUPPLIER_RUT],
      ['RznSocProveedor', 'Forestal Los Coigües Ltda'],
    ])
  })

  test('both follow the salesperson code, which comes before them in the issuer', () => {
    const doc = named(33, { salespersonCode: 'V-12', supplierRut: SUPPLIER_RUT, supplierName: 'Forestal' })
    expect(Object.keys(sii(doc).Encabezado.Emisor).slice(-3)).toEqual([
      'CdgVendedor',
      'RUTProveedor',
      'RznSocProveedor',
    ])
  })

  test('each is written without the other', () => {
    const rutAlone = sii(named(33, { supplierRut: SUPPLIER_RUT })).Encabezado.Emisor
    expect(rutAlone).toHaveProperty('RUTProveedor', SUPPLIER_RUT)
    expect(rutAlone).not.toHaveProperty('RznSocProveedor')
    const nameAlone = sii(named(33, { supplierName: 'Forestal' })).Encabezado.Emisor
    expect(nameAlone).toHaveProperty('RznSocProveedor', 'Forestal')
    expect(nameAlone).not.toHaveProperty('RUTProveedor')
  })

  test('an empty name is none', () => {
    expect(named(33, { supplierName: ' ' }).header.issuer).not.toHaveProperty('supplierName')
  })

  // An issuer's record that carries the key with nothing in it serves every type: a name that reads as nothing is
  // none before the type is looked at.
  test.each([39, 41, 43, 110, 111, 112, 33] as const)('a blank name on a %p is none, not refused', (type) => {
    for (const name of ['', '   ', '""', null]) {
      const doc = named(type, { supplierName: name })
      expect(doc.header.issuer).not.toHaveProperty('supplierName')
    }
  })

  test('a name sanitizing refuses is not blank: refused where the root has no element for it', () => {
    expectError(() => named(39, { supplierName: 'Ω' }), 'INVALID_OPTION', { field: 'issuer.supplierName' })
    expectError(() => named(33, { supplierName: 'Ω' }), 'ENCODING_UNSUPPORTED_CHAR', { field: 'RznSocProveedor' })
  })

  test('an error a name throws of its own is thrown as it was', () => {
    const mine = new Error('mine')
    const throwing = {
      toString: () => {
        throw mine
      },
    }
    for (const type of [33, 39] as const) expect(() => named(type, { supplierName: throwing })).toThrow(mine)
  })

  // As `principalRut`, `requesterRut` and `softwareProviderRut`: a blank RUT is a value given, no RUT where the field
  // is taken and a field the root does not declare where it is not.
  test('a blank RUT is a value given', () => {
    expectError(() => named(33, { supplierRut: '' }), 'INVALID_RUT', { field: 'issuer.supplierRut' })
    expectError(() => named(39, { supplierRut: '' }), 'INVALID_OPTION', { field: 'issuer.supplierRut' })
    expectError(() => createDocument(inputOf(43, { principalRut: '' })), 'INVALID_OPTION', { field: 'principalRut' })
    expectError(() => createDocument(inputOf(33, { principalRut: '' })), 'INVALID_RUT', { field: 'principalRut' })
  })

  test.each([39, 41, 43, 110, 111, 112] as const)(
    'on a %p each is refused: the issuer of its root declares neither',
    (type) => {
      expectError(() => named(type, { supplierRut: SUPPLIER_RUT }), 'INVALID_OPTION', { field: 'issuer.supplierRut' })
      expectError(() => named(type, { supplierName: 'Forestal' }), 'INVALID_OPTION', { field: 'issuer.supplierName' })
    },
  )

  test('on a type that does not take it, the refusal comes before the RUT is read', () => {
    expectError(() => named(43, { supplierRut: 'no' }), 'INVALID_OPTION', { field: 'issuer.supplierRut' })
  })

  test.each([['12345678-9'], [''], ['no']])('a supplierRut %p that is not a RUT is refused with its field', (rut) => {
    expectError(() => named(33, { supplierRut: rut }), 'INVALID_RUT', { field: 'issuer.supplierRut' })
  })

  // A `null` from a caller without types is a value given: no RUT where the field is taken, and a field the root does
  // not declare where it is not.
  test('a supplierRut of null is given, and refused as a value', () => {
    expectError(() => named(33, { supplierRut: null }), 'INVALID_RUT', { field: 'issuer.supplierRut' })
    expectError(() => named(43, { supplierRut: null }), 'INVALID_OPTION', { field: 'issuer.supplierRut' })
  })

  test('the name is held to the 100 characters of RznSocLargaType', () => {
    expect(FIELD_LIMITS.RznSocProveedor).toBe(100)
    expect(named(33, { supplierName: 'F'.repeat(100) }).header.issuer.supplierName).toHaveLength(100)
    expectError(() => named(33, { supplierName: 'F'.repeat(101) }), 'FIELD_TOO_LONG', {
      field: 'RznSocProveedor',
      maxLength: 100,
    })
  })

  test('the codec writes neither on a receipt, whose issuer has no element for them', () => {
    const doc = createDocument(inputOf(39))
    const supplier = { supplierRut: toSiiRut(SUPPLIER_RUT), supplierName: 'Forestal' }
    const handmade: Document = { ...doc, header: { ...doc.header, issuer: { ...doc.header.issuer, ...supplier } } }
    expect(sii(handmade).Encabezado.Emisor).not.toHaveProperty('RUTProveedor')
    expect(sii(handmade).Encabezado.Emisor).not.toHaveProperty('RznSocProveedor')
  })

  test('fromSiiDocument reads the RUT in any shape and refuses one that is not a RUT', () => {
    const written = sii(named(33, { supplierName: 'Forestal' }))
    const withRut = (rut: string): SiiDocumento => ({
      ...written,
      Encabezado: { ...written.Encabezado, Emisor: { ...written.Encabezado.Emisor, RUTProveedor: rut } },
    })
    expect(fromSiiDocument(withRut('18.264.950-3')).header.issuer).toMatchObject({
      supplierRut: SUPPLIER_RUT,
      supplierName: 'Forestal',
    })
    expectError(() => fromSiiDocument(withRut('12345678-9')), 'INVALID_RUT', { field: 'Emisor.RUTProveedor' })
    // An empty element, a repeated one and `null` are no RUT either, as for every RUT read.
    for (const rut of ['', [SUPPLIER_RUT, SUPPLIER_RUT], null])
      expectError(() => fromSiiDocument(withRut(rut as string)), 'INVALID_RUT', { field: 'Emisor.RUTProveedor' })
  })
})
