import {
  CUSTOMS_COUNTRIES,
  CUSTOMS_PACKAGE_TYPES,
  CUSTOMS_PAYMENT_TERMS,
  CUSTOMS_PORTS,
  CUSTOMS_SALE_CLAUSES,
  CUSTOMS_SALE_MODES,
  CUSTOMS_TRANSPORT_ROUTES,
  CUSTOMS_UNITS,
  unknownCustomsCodes,
  type CustomsEntry,
  type CustomsTableName,
} from '../src/catalogs'
import { createDocument } from '../src/document/create'
import type { Customs, Document, DocumentInput } from '../src'
import { exportInput, invoiceInput } from './support/received-fixtures'

// Every code of the customs area below is a row of its table of Anexo 51 of the Compendio de Normas Aduaneras.
const knownCustoms: Customs = {
  saleModality: 1,
  saleClause: 2,
  saleClauseTotal: 1234.5,
  transportRoute: 1,
  loadingPort: 906,
  unloadingPort: 211,
  tare: 2200,
  tareUnit: 6,
  grossWeight: 18450.75,
  grossWeightUnit: 6,
  netWeight: 16250.5,
  netWeightUnit: 6,
  totalPackages: 801,
  packages: [
    { code: 13, count: 800, marks: 'ANDES MIAMI 1-800' },
    { code: 75, count: 1, containerId: 'MSCU1234565', seal: 'SL-0098', sealIssuer: 'Aduana de Chile' },
  ],
  receiverCountry: 225,
  destinationCountry: 225,
}

// Codes inside the range the schema admits for their field that no row of their table has.
const GAP = { mode: 98, clause: 98, route: 2, port: 9998, unit: 1, country: 996, payment: 3, pack: 6 } as const

const receiverWith = (foreign?: { readonly nationality?: string }) => ({
  rut: '55555555-5',
  businessName: 'Andes Trading LLC',
  address: '1200 Harbor Blvd',
  city: 'Miami',
  ...(foreign === undefined ? {} : { foreign }),
})

const exportWith = (customs: Customs, overrides: Partial<DocumentInput> = {}) =>
  createDocument(exportInput(1, { transport: { customs }, options: { exportPaymentTerms: '1' }, ...overrides }))

describe('unknownCustomsCodes', () => {
  test('an export document whose every code is in its table has none unknown', () => {
    const document = exportWith(knownCustoms, { receiver: receiverWith({ nationality: '225' }) })
    expect(unknownCustomsCodes(document)).toEqual([])
  })

  test.each([
    ['saleModality', GAP.mode, 'saleModes'],
    ['saleClause', GAP.clause, 'saleClauses'],
    ['transportRoute', GAP.route, 'transportRoutes'],
    ['loadingPort', GAP.port, 'ports'],
    ['unloadingPort', GAP.port, 'ports'],
    ['tareUnit', GAP.unit, 'units'],
    ['grossWeightUnit', GAP.unit, 'units'],
    ['netWeightUnit', GAP.unit, 'units'],
    ['receiverCountry', GAP.country, 'countries'],
    ['destinationCountry', GAP.country, 'countries'],
  ] as const)('%s alone unknown gives its entry', (key, code, table) => {
    const document = exportWith({ ...knownCustoms, [key]: code })
    expect(unknownCustomsCodes(document)).toEqual([{ field: `transport.customs.${key}`, code, table }])
  })

  test('a package type alone unknown gives its entry, by its index', () => {
    const document = exportWith({
      ...knownCustoms,
      packages: [
        { code: 13, count: 800, marks: 'A' },
        { code: GAP.pack, count: 1, marks: 'B' },
      ],
    })
    expect(unknownCustomsCodes(document)).toEqual([
      { field: 'transport.customs.packages[1].code', code: GAP.pack, table: 'packageTypes' },
    ])
  })

  test('a package without a code is left alone', () => {
    const document = exportWith({ ...knownCustoms, packages: [{ count: 1, marks: 'A' }] })
    expect(unknownCustomsCodes(document)).toEqual([])
  })

  test('the nationality of the foreign receiver, a number in text, is held to the countries', () => {
    const unknown = exportWith(knownCustoms, { receiver: receiverWith({ nationality: String(GAP.country) }) })
    expect(unknownCustomsCodes(unknown)).toEqual([
      { field: 'receiver.foreign.nationality', code: String(GAP.country), table: 'countries' },
    ])
    expect(unknownCustomsCodes(exportWith(knownCustoms, { receiver: receiverWith({ nationality: '225' }) }))).toEqual(
      [],
    )
    expect(unknownCustomsCodes(exportWith(knownCustoms, { receiver: receiverWith({}) }))).toEqual([])
  })

  test('a nationality that is not made of digits is unknown, reported as the text it is', () => {
    const document = exportWith(knownCustoms, { receiver: receiverWith({ nationality: 'US' }) })
    expect(unknownCustomsCodes(document)).toEqual([
      { field: 'receiver.foreign.nationality', code: 'US', table: 'countries' },
    ])
  })

  test('the export payment terms, a number in text, are held to the payment forms', () => {
    const unknown = exportWith(knownCustoms, { options: { exportPaymentTerms: String(GAP.payment) } })
    expect(unknownCustomsCodes(unknown)).toEqual([
      { field: 'options.exportPaymentTerms', code: String(GAP.payment), table: 'paymentTerms' },
    ])
    expect(unknownCustomsCodes(exportWith(knownCustoms, { options: { exportPaymentTerms: '21' } }))).toEqual([])
  })

  test('several unknown come in the order of the fields, the packages in theirs', () => {
    const document = exportWith(
      {
        ...knownCustoms,
        destinationCountry: 996,
        receiverCountry: 995,
        netWeightUnit: 1,
        loadingPort: 9998,
        saleModality: 98,
        packages: [
          { code: 6, count: 1, marks: 'A' },
          { code: 13, count: 1, marks: 'B' },
          { code: 7, count: 1, marks: 'C' },
        ],
      },
      { receiver: receiverWith({ nationality: '996' }), options: { exportPaymentTerms: '3' } },
    )
    expect(unknownCustomsCodes(document).map((entry) => `${entry.field}=${entry.code}`)).toEqual([
      'transport.customs.saleModality=98',
      'transport.customs.loadingPort=9998',
      'transport.customs.netWeightUnit=1',
      'transport.customs.packages[0].code=6',
      'transport.customs.packages[2].code=7',
      'transport.customs.receiverCountry=995',
      'transport.customs.destinationCountry=996',
      'receiver.foreign.nationality=996',
      'options.exportPaymentTerms=3',
    ])
  })

  test('a document that is no export has none, and an export without the optional fields has none', () => {
    expect(unknownCustomsCodes(createDocument(invoiceInput(1)))).toEqual([])
    const bare = createDocument(
      exportInput(1, {
        transport: { customs: { transportRoute: 4, receiverCountry: 225 } },
        options: { serviceIndicator: 4 },
      }),
    )
    expect(unknownCustomsCodes(bare)).toEqual([])
  })

  // Every field that carries a code of a customs table, in the order the function asks them, with its table, its rows
  // and a document that carries a given code there. The document is one `createDocument` built, with that one field
  // set: `createDocument` itself would ask a container for no marks, or an advance payment for its date.
  const built = exportWith(knownCustoms, { receiver: receiverWith({ nationality: '225' }) })
  const inCustoms = (customs: object): Document => ({
    ...built,
    header: {
      ...built.header,
      transport: { ...built.header.transport, customs: { ...built.header.transport?.customs, ...customs } },
    },
  })
  const inHeader = (part: 'receiver' | 'options', value: object): Document => ({
    ...built,
    header: { ...built.header, [part]: { ...built.header[part], ...value } },
  })
  type Field = {
    readonly field: string
    readonly table: CustomsTableName
    readonly rows: readonly CustomsEntry[]
    readonly carried: (code: number) => number | string
    readonly put: (code: unknown) => Document
  }
  const number = (code: number): number => code
  const customsField = (key: keyof Customs, table: CustomsTableName, rows: readonly CustomsEntry[]): Field => ({
    field: `transport.customs.${key}`,
    table,
    rows,
    carried: number,
    put: (code) => inCustoms({ [key]: code }),
  })
  const FIELDS: readonly Field[] = [
    customsField('saleModality', 'saleModes', CUSTOMS_SALE_MODES),
    customsField('saleClause', 'saleClauses', CUSTOMS_SALE_CLAUSES),
    customsField('transportRoute', 'transportRoutes', CUSTOMS_TRANSPORT_ROUTES),
    customsField('loadingPort', 'ports', CUSTOMS_PORTS),
    customsField('unloadingPort', 'ports', CUSTOMS_PORTS),
    customsField('tareUnit', 'units', CUSTOMS_UNITS),
    customsField('grossWeightUnit', 'units', CUSTOMS_UNITS),
    customsField('netWeightUnit', 'units', CUSTOMS_UNITS),
    {
      field: 'transport.customs.packages[0].code',
      table: 'packageTypes',
      rows: CUSTOMS_PACKAGE_TYPES,
      carried: number,
      put: (code) => inCustoms({ packages: [{ code, count: 1 }] }),
    },
    customsField('receiverCountry', 'countries', CUSTOMS_COUNTRIES),
    customsField('destinationCountry', 'countries', CUSTOMS_COUNTRIES),
    {
      field: 'receiver.foreign.nationality',
      table: 'countries',
      rows: CUSTOMS_COUNTRIES,
      carried: String,
      put: (code) => inHeader('receiver', { foreign: { nationality: String(code) } }),
    },
    {
      field: 'options.exportPaymentTerms',
      table: 'paymentTerms',
      rows: CUSTOMS_PAYMENT_TERMS,
      carried: String,
      put: (code) => inHeader('options', { exportPaymentTerms: String(code) }),
    },
  ]
  const EVERY_CODE = [
    CUSTOMS_COUNTRIES,
    CUSTOMS_PORTS,
    CUSTOMS_TRANSPORT_ROUTES,
    CUSTOMS_SALE_CLAUSES,
    CUSTOMS_PAYMENT_TERMS,
    CUSTOMS_PACKAGE_TYPES,
    CUSTOMS_UNITS,
    CUSTOMS_SALE_MODES,
  ].flatMap((table) => table.map((row) => row.code))

  test.each(FIELDS)('$field takes every row of its table', ({ rows, put }) => {
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(unknownCustomsCodes(put(row.code))).toEqual([])
  })

  test.each(FIELDS)('$field is held to its own table: a code only another table has is unknown', (entry) => {
    const own = new Set(entry.rows.map((row) => row.code))
    const foreign = [...new Set(EVERY_CODE)].filter((code) => !own.has(code))
    expect(foreign.length).toBeGreaterThan(0)
    for (const code of foreign)
      expect(unknownCustomsCodes(entry.put(code))).toEqual([
        { field: entry.field, code: entry.carried(code), table: entry.table },
      ])
  })

  test('every field unknown at once comes in the order of the fields', () => {
    const none = Math.max(...EVERY_CODE) + 1
    const document: Document = {
      ...built,
      header: {
        ...built.header,
        transport: {
          ...built.header.transport,
          customs: {
            saleModality: none,
            saleClause: none,
            transportRoute: none,
            loadingPort: none,
            unloadingPort: none,
            tareUnit: none,
            grossWeightUnit: none,
            netWeightUnit: none,
            packages: [{ code: none, count: 1 }],
            receiverCountry: none,
            destinationCountry: none,
          },
        },
        receiver: { ...built.header.receiver, foreign: { nationality: String(none) } },
        options: { ...built.header.options, exportPaymentTerms: String(none) },
      },
    }
    expect(unknownCustomsCodes(document).map((entry) => entry.field)).toEqual(FIELDS.map((entry) => entry.field))
  })

  test('a code written as text is looked up as the number its digits make, and reported as it is written', () => {
    const [mode] = CUSTOMS_SALE_MODES
    const none = Math.max(...EVERY_CODE) + 1
    // A number field that carries its code as text, as a document mapped by hand from a parsed file may.
    expect(unknownCustomsCodes(FIELDS[0].put(String(mode.code)))).toEqual([])
    expect(unknownCustomsCodes(FIELDS[0].put(`0${mode.code}`))).toEqual([])
    expect(unknownCustomsCodes(FIELDS[0].put(String(none)))).toEqual([
      { field: 'transport.customs.saleModality', code: String(none), table: 'saleModes' },
    ])
    // A text that only reads as the number, without being its digits, is no code.
    expect(unknownCustomsCodes(FIELDS[0].put(`${mode.code}e0`))).toEqual([
      { field: 'transport.customs.saleModality', code: `${mode.code}e0`, table: 'saleModes' },
    ])
    expect(CUSTOMS_COUNTRIES.some((row) => row.code === 0)).toBe(false)
    expect(unknownCustomsCodes(inHeader('receiver', { foreign: { nationality: '00' } }))).toEqual([
      { field: 'receiver.foreign.nationality', code: '00', table: 'countries' },
    ])
  })

  test('a field that carries null is left alone, as an absent one', () => {
    expect(unknownCustomsCodes(FIELDS[0].put(null))).toEqual([])
    expect(unknownCustomsCodes(inHeader('receiver', { foreign: { nationality: undefined } }))).toEqual([])
  })

  test('it does not change the document', () => {
    const document = exportWith({ ...knownCustoms, loadingPort: GAP.port })
    const before = JSON.stringify(document)
    unknownCustomsCodes(document)
    expect(JSON.stringify(document)).toBe(before)
  })
})
