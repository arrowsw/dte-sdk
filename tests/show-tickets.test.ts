import { FOREIGN_RECEIVER_RUT } from '../src/catalogs/codes'
import type { DocumentType } from '../src/catalogs/document-types'
import { createDocument, FIELD_LIMITS, findTextProblems } from '../src/document/create'
import { DteError } from '../src/errors'
import { fromSiiDocument, toSiiDocument } from '../src/model/codec'
import type { Document, DocumentInput, LineItemInput, ShowTicket } from '../src/model/document'
import type { SiiDocumento } from '../src/model/sii'
import { ISSUER_RUT, PRINCIPAL_RUT, RECEIVER_RUT } from './support/fixtures'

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

// Invented: the show, the venue, its code and the seats are nobody's.
const ticket: ShowTicket = {
  folio: 104233,
  generatedAt: '2026-11-15T10:42:07',
  eventName: 'Festival de Cuerdas del Valle',
  type: 'General',
  eventCode: 'FCV26',
  eventAt: '2026-12-19T21:30:00',
  venue: 'Sala Los Aromos, Av. Los Aromos 1540',
  section: 'Platea Baja',
  row: 'F',
  seat: '12',
}
// What `EnvioBOLETA_v11.xsd` requires of `InfoTicket`, and nothing else.
const { row: _row, seat: _seat, ...required } = ticket
const ticketLine: LineItemInput = {
  name: 'TICKET Festival de Cuerdas del Valle',
  unitPrice: 18000,
  showItem: '01',
  principalRut: PRINCIPAL_RUT,
  ticket,
}
const serviceLine: LineItemInput = { name: 'VALOR SERVICIO - COMISION', unitPrice: 1500, showItem: '02' }

// A receipt of shows sold on behalf of a principal (`IndServicio` 4), as Res. Ex. SII N° 112 of 2010 has them.
const receiptOf = (type: 39 | 41, overrides: Partial<DocumentInput> = {}): DocumentInput => ({
  type,
  folio: 1,
  issueDate: '2026-11-15',
  issuer,
  items: [ticketLine, serviceLine],
  options: { serviceIndicator: 4 },
  pricesIncludeVat: type === 39 ? true : undefined,
  ...overrides,
})
const withLine = (line: Partial<LineItemInput>, overrides: Partial<DocumentInput> = {}): Document =>
  createDocument(receiptOf(39, { items: [{ ...ticketLine, ...line } as LineItemInput], ...overrides }))
const withTicket = (value: unknown): Document => withLine({ ticket: value as ShowTicket })
const sii = (doc: Document): SiiDocumento => toSiiDocument(doc)

// The smallest document of each type that is not a receipt, as the other suites build it.
const otherOf = (type: DocumentType, line: Partial<LineItemInput>): DocumentInput => {
  const common = { type, folio: 1, issueDate: '2026-11-15', issuer }
  const item = { name: 'Asesoría', unitPrice: 42000, ...line } as LineItemInput
  return type === 110
    ? {
        ...common,
        receiver: { ...foreign, city: 'Miami' },
        currency: 'DOLAR USA',
        items: [{ ...item, unitPrice: undefined, amount: 100 }],
        transport: { customs: { transportRoute: 4, receiverCountry: 225 } },
        options: { serviceIndicator: 4 },
      }
    : type === 111 || type === 112
      ? {
          ...common,
          receiver: foreign,
          currency: 'DOLAR USA',
          items: [{ ...item, unitPrice: undefined, amount: 10.5 }],
          references: [{ documentType: 110, folio: 1, date: '2026-11-10', code: 3 }],
        }
      : {
          ...common,
          receiver,
          items: [type === 43 ? { ...item, settledDocumentType: '33' } : item],
          options: type === 52 ? { transferType: 1 } : undefined,
          references:
            type === 56 || type === 61 ? [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }] : undefined,
        }
}
const NOT_RECEIPTS: readonly DocumentType[] = [33, 34, 43, 46, 52, 56, 61, 110, 111, 112]

// What reads as nothing, on every type: `undefined`, `null`, and a text `String.prototype.trim` leaves empty, which
// drops the white space of XML and the spaces of Unicode. A zero-width space and U+0085, which it keeps, are no blank.
const char = (...codes: number[]): string => String.fromCharCode(...codes)
const BLANKS: readonly (readonly [string, unknown])[] = [
  ['undefined', undefined],
  ['null', null],
  ['an empty text', ''],
  ['spaces', '   '],
  ['a no-break space', char(0xa0)],
  ['an em space and an ideographic space', char(0x2003, 0x20, 0x3000)],
  ['a byte order mark and a line separator', char(0xfeff, 0x2028)],
  ['a vertical tab and a form feed', char(0x0b, 0x0c)],
]
const NOT_BLANKS: readonly (readonly [string, string])[] = [
  ['a zero-width space', char(0x200b)],
  ['U+0085', char(0x85)],
]

// The three of a receipt's line, in the order `EnvioBOLETA_v11.xsd` declares them in `Detalle`: `ItemEspectaculo` and
// `RUTMandante` after `IndExe` and before `NmbItem`, and `InfoTicket` after `NmbItem` and before `DscItem`.
describe('a line of a ticket to a show (ItemEspectaculo, RUTMandante, InfoTicket)', () => {
  test.each([39, 41] as const)(
    'a %p writes the three where its schema declares them, the ticket in its order',
    (type) => {
      const doc = createDocument(receiptOf(type, { items: [{ ...ticketLine, description: 'Entrada numerada' }] }))
      expect(doc.items[0]).toMatchObject({ showItem: '01', principalRut: PRINCIPAL_RUT, ticket })
      expect(doc.warnings).toBeUndefined()
      const [line] = sii(doc).Detalle
      expect(Object.keys(line)).toEqual([
        'NroLinDet',
        ...(type === 41 ? ['IndExe'] : []),
        'ItemEspectaculo',
        'RUTMandante',
        'NmbItem',
        'InfoTicket',
        'DscItem',
        'QtyItem',
        'PrcItem',
        'MontoItem',
      ])
      expect(line.ItemEspectaculo).toBe('01')
      expect(line.RUTMandante).toBe(PRINCIPAL_RUT)
      expect(Object.entries(line.InfoTicket ?? {})).toEqual([
        ['FolioTicket', 104233],
        ['FchGenera', '2026-11-15T10:42:07'],
        ['NmbEvento', 'Festival de Cuerdas del Valle'],
        ['TpoTicket', 'General'],
        ['CdgEvento', 'FCV26'],
        ['FchEvento', '2026-12-19T21:30:00'],
        ['LugarEvento', 'Sala Los Aromos, Av. Los Aromos 1540'],
        ['UbicEvento', 'Platea Baja'],
        ['FilaUbicEvento', 'F'],
        ['AsntoUbicEvento', '12'],
      ])
    },
  )

  test('the value of the service, a line of its own, takes no ticket', () => {
    const doc = createDocument(receiptOf(39))
    expect(doc.items[1]).toMatchObject({ showItem: '02' })
    expect(doc.items[1]).not.toHaveProperty('ticket')
    expect(doc.items[1]).not.toHaveProperty('principalRut')
    expect(Object.keys(sii(doc).Detalle[1])).toEqual([
      'NroLinDet',
      'ItemEspectaculo',
      'NmbItem',
      'QtyItem',
      'PrcItem',
      'MontoItem',
    ])
  })

  test('a ticket with what the schema requires and no more', () => {
    const doc = withTicket(required)
    expect(doc.items[0].ticket).toStrictEqual(required)
    expect(Object.keys(sii(doc).Detalle[0].InfoTicket ?? {})).toEqual([
      'FolioTicket',
      'FchGenera',
      'NmbEvento',
      'TpoTicket',
      'CdgEvento',
      'FchEvento',
      'LugarEvento',
      'UbicEvento',
    ])
  })

  test('a line without any of them carries no key of them and writes none', () => {
    const doc = createDocument(receiptOf(39, { items: [{ name: 'Café', unitPrice: 1500 }], options: undefined }))
    expect(Object.keys(doc.items[0])).toEqual(['lineNumber', 'name', 'quantity', 'unitPrice', 'amount'])
    expect(Object.keys(sii(doc).Detalle[0])).toEqual(['NroLinDet', 'NmbItem', 'QtyItem', 'PrcItem', 'MontoItem'])
  })

  test('each of the three is written without the others', () => {
    const principal = createDocument(
      receiptOf(39, { items: [{ name: 'Café', unitPrice: 1500, principalRut: PRINCIPAL_RUT }], options: undefined }),
    )
    expect(Object.keys(sii(principal).Detalle[0])).toEqual([
      'NroLinDet',
      'RUTMandante',
      'NmbItem',
      'QtyItem',
      'PrcItem',
      'MontoItem',
    ])
    const alone = createDocument(
      receiptOf(39, { items: [{ name: 'Entrada', unitPrice: 9000, ticket }], options: undefined }),
    )
    expect(Object.keys(sii(alone).Detalle[0])).toEqual([
      'NroLinDet',
      'NmbItem',
      'InfoTicket',
      'QtyItem',
      'PrcItem',
      'MontoItem',
    ])
  })
})

// `ItemEspectaculo` is an `xs:positiveInteger` of `EnvioBOLETA_v11.xsd` with `maxInclusive` 2 and the enumeration
// `01`, `02`; Formato Boletas Electrónicas 4.2 (field 5 of the detail) gives the two codes as `01` TICKET and `02`
// VALOR SERVICIO, of length 2.
describe('the kind of the item (ItemEspectaculo)', () => {
  test.each([
    ['01', '01'],
    ['02', '02'],
    [1, '01'],
    [2, '02'],
    ['1', '01'],
    ['2', '02'],
    [' 01 ', '01'],
    ['+1', '01'],
    ['+02', '02'],
    ['0001', '01'],
    ['\t2\n', '02'],
  ])('%p, which the schema reads as 1 or 2, is written as the code of the format, %p', (given, written) => {
    const doc = withLine({ showItem: given as '01', ticket: given === 2 || written === '02' ? undefined : ticket })
    expect(doc.items[0].showItem).toBe(written)
    expect(sii(doc).Detalle[0].ItemEspectaculo).toBe(written)
  })

  test.each(
    [0, 3, '0', '00', '012', '3', 'A', '1.0', '-1', -1, 1.5, Number.NaN, true, {}, [1], ['01']].map((given) => [given]),
  )('%p is refused, as the schema would reject it', (given) => {
    expectError(() => withLine({ showItem: given as '01' }), 'INVALID_OPTION', { field: 'items[0].showItem' })
  })

  test.each(NOT_BLANKS)('%s, which is no blank, is refused', (_name, given) => {
    expectError(() => withLine({ showItem: given as '01' }), 'INVALID_OPTION', { field: 'items[0].showItem' })
  })

  test.each(BLANKS)('%s is no kind, on a receipt and on an invoice', (_name, given) => {
    const doc = withLine({ showItem: given as '01', ticket: undefined }, { options: undefined })
    expect(doc.items[0]).not.toHaveProperty('showItem')
    expect(sii(doc).Detalle[0]).not.toHaveProperty('ItemEspectaculo')
    expect(createDocument(otherOf(33, { showItem: given as '01' })).items[0]).not.toHaveProperty('showItem')
    // On a receipt of shows it is a line without its kind, which is told.
    expect(withLine({ showItem: given as '01' }).warnings).toEqual([
      { rule: 'requiredByFormat', field: 'items[0].showItem' },
    ])
  })

  // Formato Boletas Electrónicas 4.2, field 5 of the detail: "Obligatorio si el 'Indicador Servicio' es 4", the
  // receipt of a show issued on behalf of third parties (field 5 of the header). The schema leaves it optional.
  test('on a receipt of shows (IndServicio 4) a line without its kind is written as given and told', () => {
    const doc = createDocument(receiptOf(39, { items: [ticketLine, { name: 'Estacionamiento', unitPrice: 2000 }] }))
    expect(doc.items[1]).not.toHaveProperty('showItem')
    expect(Object.keys(sii(doc).Detalle[1])).toEqual(['NroLinDet', 'NmbItem', 'QtyItem', 'PrcItem', 'MontoItem'])
    expect(doc.header.options.serviceIndicator).toBe(4)
    expect(doc.warnings).toEqual([{ rule: 'requiredByFormat', field: 'items[1].showItem' }])
    const exempt = createDocument(receiptOf(41, { items: [{ name: 'Entrada liberada', unitPrice: 1000 }] }))
    expect(exempt.items[0]).not.toHaveProperty('showItem')
    expect(exempt.warnings).toEqual([{ rule: 'requiredByFormat', field: 'items[0].showItem' }])
  })

  test('on any other receipt a line takes it or not, and nothing is told', () => {
    for (const serviceIndicator of [undefined, 1, 2, 3] as const) {
      const options = serviceIndicator === undefined ? undefined : { serviceIndicator }
      const doc = createDocument(
        receiptOf(39, { options, items: [ticketLine, { name: 'Estacionamiento', unitPrice: 2000 }] }),
      )
      expect(doc.items.map((item) => item.showItem)).toEqual(['01', undefined])
      expect(doc.warnings).toBeUndefined()
    }
  })

  // Formato Boletas Electrónicas 4.2, the area INFO TICKET: "Obligatorio si el 'Ítem Espectáculo' es 01". The schema
  // leaves it optional.
  test('a ticket (01) without its ticket is written as given and told, on a receipt of shows or not', () => {
    for (const options of [{ serviceIndicator: 4 as const }, undefined]) {
      const doc = withLine({ ticket: undefined }, { options })
      expect(doc.items[0].showItem).toBe('01')
      expect(doc.items[0]).not.toHaveProperty('ticket')
      expect(sii(doc).Detalle[0]).not.toHaveProperty('InfoTicket')
      expect(doc.warnings).toEqual([{ rule: 'requiredByFormat', field: 'items[0].ticket' }])
    }
  })

  test('a value of the service (02), or a line with no kind, takes a ticket or not, and nothing is told', () => {
    for (const showItem of ['02', undefined] as const) {
      const options = showItem === undefined ? undefined : { serviceIndicator: 4 as const }
      expect(withLine({ showItem, ticket }, { options }).items[0].ticket).toEqual(ticket)
      expect(withLine({ showItem, ticket: undefined }, { options }).items[0]).not.toHaveProperty('ticket')
      expect(withLine({ showItem, ticket }, { options }).warnings).toBeUndefined()
    }
  })
})

// Formato Boletas Electrónicas 4.2 asks the kind of every line of a receipt of shows and the ticket of a ticket (01),
// which the schema leaves optional: a line without them is written as given and told (`requiredByFormat`), and a
// receipt of shows refused for anything else keeps that refusal.
describe('what the format asks across fields (requiredByFormat)', () => {
  const parking: LineItemInput = { name: 'Estacionamiento', unitPrice: 2000 }
  const shows = (items: readonly LineItemInput[], overrides: Partial<DocumentInput> = {}): DocumentInput =>
    receiptOf(39, { items: [...items], ...overrides })
  const told = (index: number, field: string) => ({ rule: 'requiredByFormat', field: `items[${index}].${field}` })

  test.each([
    ['a name too long', [{ ...parking, name: 'N'.repeat(90) }], {}, 'FIELD_TOO_LONG', { field: 'NmbItem' }],
    [
      'a name with a character that has no form in ISO-8859-1',
      [{ ...parking, name: 'Estacionamiento Ω' }],
      {},
      'ENCODING_UNSUPPORTED_CHAR',
      { field: 'NmbItem' },
    ],
    [
      'a price of a later line',
      [parking, { ...parking, unitPrice: -5 }],
      {},
      'INVALID_AMOUNT',
      { field: 'items[1].unitPrice' },
    ],
    [
      'a description too long on a ticket (01) without its ticket',
      [{ ...ticketLine, ticket: undefined, description: 'D'.repeat(1001) }],
      {},
      'FIELD_TOO_LONG',
      { field: 'DscItem' },
    ],
    [
      'totals that do not add up',
      [parking],
      { totals: { netAmount: 1681, vatAmount: 319, totalAmount: 3000 } },
      'TOTAL_MISMATCH',
      { field: 'totals.totalAmount', expected: 2000, actual: 3000 },
    ],
    [
      'references of an invoice',
      [parking],
      { references: [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }] },
      'INVALID_OPTION',
      { field: 'references' },
    ],
  ] as const)(
    'a receipt of shows without what the format asks, refused for %s, keeps that refusal',
    (_name, items, overrides, code, details) => {
      expectError(
        () => createDocument(shows(items as readonly LineItemInput[], overrides as Partial<DocumentInput>)),
        code,
        details,
      )
    },
  )

  test('findTextProblems reads every text of such a receipt, and nothing stops it', () => {
    expect(findTextProblems(shows([{ ...parking, name: 'N'.repeat(81), description: 'D'.repeat(1001) }]))).toEqual({
      problems: [
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'items[0].name' }),
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'items[0].description' }),
      ],
      stoppedBy: null,
    })
  })

  // A line lacks one of the two at most: the ticket is asked of a ticket (01) alone, which has its kind.
  test('line by line, and on a line the kind before its seat', () => {
    const bare: LineItemInput = { ...ticketLine, ticket: undefined }
    const seated: LineItemInput = { ...parking, ticket: { ...ticket, seat: 'B' } }
    const doc = createDocument(shows([bare, seated, parking, { ...bare, showItem: '02' }, serviceLine]))
    expect(doc.warnings).toEqual([
      told(0, 'ticket'),
      told(1, 'showItem'),
      { rule: 'numericSeat', field: 'items[1].ticket.seat' },
      told(2, 'showItem'),
    ])
  })

  test('they are told before the threshold of 135 UF and the totals given by hand', () => {
    const above = createDocument(
      shows([{ ...ticketLine, unitPrice: 6000000, ticket: undefined }, parking], { ufValue: 38416.69 }),
    )
    expect(above.warnings).toEqual([
      told(0, 'ticket'),
      told(1, 'showItem'),
      { rule: 'receiptAboveThreshold', field: 'options.paymentMedium' },
      { rule: 'receiptAboveThreshold', field: 'receiver.rut' },
    ])
    const byHand = createDocument(
      shows([parking], { pricesIncludeVat: undefined, totals: { netAmount: 1500, vatAmount: 285, totalAmount: 1785 } }),
    )
    expect(byHand.warnings).toEqual([told(0, 'showItem'), { rule: 'amountFromLines', field: 'totals.netAmount' }])
  })
})

// `RUTMandante` of `Detalle` is a `RUTType` of the receipts schema, "Rut de la Empresa Mandante de la Boleta",
// optional (Formato Boletas Electrónicas 4.2, field 6 of the detail, marked 3).
describe('the principal of a line (RUTMandante)', () => {
  test('is taken in any shape and checked with rut.ts', () => {
    expect(withLine({ principalRut: '11.111.111-1' }).items[0].principalRut).toBe(PRINCIPAL_RUT)
    expect(withLine({ principalRut: '111111111' }).items[0].principalRut).toBe(PRINCIPAL_RUT)
    expectError(() => withLine({ principalRut: '12345678-9' }), 'INVALID_RUT', { field: 'items[0].principalRut' })
  })

  // Field 6 validates a "Cuerpo numérico entre 100.000 y 99 millones"; the library's check of every RUT takes a body of
  // seven or eight digits (tests/rut.test.ts).
  test('a body of seven digits is taken, as it is of every RUT the library checks', () => {
    expect(withLine({ principalRut: '7.654.321-6' }).items[0].principalRut).toBe('7654321-6')
  })

  test.each(BLANKS)('%s is none, on a receipt and on an invoice', (_name, given) => {
    expect(withLine({ principalRut: given as string }).items[0]).not.toHaveProperty('principalRut')
    expect(createDocument(otherOf(33, { principalRut: given as string })).items[0]).not.toHaveProperty('principalRut')
  })

  test.each(NOT_BLANKS)('%s, which is no blank, is no RUT', (_name, given) => {
    expectError(() => withLine({ principalRut: given }), 'INVALID_RUT', { field: 'items[0].principalRut' })
  })

  test.each([[{}], [[PRINCIPAL_RUT]], [11111111]])('%p, which is no RUT, is refused', (given) => {
    expectError(() => withLine({ principalRut: given as unknown as string }), 'INVALID_RUT', {
      field: 'items[0].principalRut',
    })
  })
})

// `DTE_v10.xsd` declares none of the three in the `Detalle` of `Documento`, `Liquidacion` or `Exportaciones`.
describe('on a type whose schema has no element for them', () => {
  test.each(NOT_RECEIPTS)('a %p refuses each before it is read', (type) => {
    expectError(() => createDocument(otherOf(type, { showItem: '01' })), 'INVALID_OPTION', {
      field: 'items[0].showItem',
    })
    expectError(() => createDocument(otherOf(type, { principalRut: 'no es un RUT' })), 'INVALID_OPTION', {
      field: 'items[0].principalRut',
    })
    expectError(() => createDocument(otherOf(type, { ticket: { ...ticket, folio: 0 } })), 'INVALID_OPTION', {
      field: 'items[0].ticket',
    })
  })

  test.each([[{}], [[]], ['x'], ['']])('a ticket of %p on an invoice is refused as a ticket given', (given) => {
    expectError(() => createDocument(otherOf(33, { ticket: given as ShowTicket })), 'INVALID_OPTION', {
      field: 'items[0].ticket',
    })
  })

  // A record of a line shared by receipts and invoices may carry the key `null`, as it may the kind and the principal.
  test.each(NOT_RECEIPTS)('a %p takes null as no ticket, before its type is looked at', (type) => {
    const doc = createDocument(otherOf(type, { ticket: null as unknown as ShowTicket }))
    expect(doc.items[0]).not.toHaveProperty('ticket')
  })

  test('the codec writes none of them for any type but a receipt', () => {
    const doc = createDocument(receiptOf(39))
    const handmade: Document = { ...doc, header: { ...doc.header, type: 33 } }
    const [line] = sii(handmade).Detalle
    for (const tag of ['ItemEspectaculo', 'RUTMandante', 'InfoTicket']) expect(line).not.toHaveProperty(tag)
  })
})

// `InfoTicket` of `EnvioBOLETA_v11.xsd`: `FolioTicket` an `xs:positiveInteger` of 6 digits; `FchGenera` and `FchEvento`
// an `xs:dateTime` from 2010-03-10T00:00:00 to 2050-12-31T23:59:59; `NmbEvento` 80, `TpoTicket` 10, `CdgEvento` 5,
// `LugarEvento` 80, `UbicEvento` 20, `FilaUbicEvento` 3 and `AsntoUbicEvento` 3 characters; the last two optional.
describe('the ticket (InfoTicket)', () => {
  test.each([[[]], [[ticket]], ['Festival'], [''], ['  '], [104233], [true]])(
    '%p, which is no object, is refused',
    (given) => {
      expectError(() => withTicket(given), 'INVALID_OPTION', { field: 'items[0].ticket' })
    },
  )

  test('null is no ticket: none is written, and a ticket (01) without one is told', () => {
    const doc = withLine({ showItem: '02', ticket: null as unknown as ShowTicket })
    expect(doc.items[0]).not.toHaveProperty('ticket')
    expect(sii(doc).Detalle[0]).not.toHaveProperty('InfoTicket')
    const plain = withLine({ showItem: undefined, ticket: null as unknown as ShowTicket }, { options: undefined })
    expect(plain.items[0]).not.toHaveProperty('ticket')
    const ticketWithout = withTicket(null)
    expect(ticketWithout.items[0]).not.toHaveProperty('ticket')
    expect(ticketWithout.warnings).toEqual([{ rule: 'requiredByFormat', field: 'items[0].ticket' }])
  })

  test.each(['folio', 'generatedAt', 'eventName', 'type', 'eventCode', 'eventAt', 'venue', 'section'] as const)(
    'its %s is required',
    (field) => {
      const { [field]: _left, ...rest } = ticket
      expectError(() => withTicket(rest), 'MISSING_FIELD', { field: `items[0].ticket.${field}` })
    },
  )

  test('the first field missing in the order of the schema is the one refused', () => {
    expectError(() => withTicket({}), 'MISSING_FIELD', { field: 'items[0].ticket.folio' })
    expectError(() => withTicket({ folio: 1 }), 'MISSING_FIELD', { field: 'items[0].ticket.generatedAt' })
    const { eventCode: _code, venue: _venue, ...rest } = ticket
    expectError(() => withTicket(rest), 'MISSING_FIELD', { field: 'items[0].ticket.eventCode' })
  })

  test.each(['eventName', 'type', 'eventCode', 'venue', 'section'] as const)(
    'its %s is required not empty, as every required text',
    (field) => {
      for (const value of ['', '   ', '""', null])
        expectError(() => withTicket({ ...ticket, [field]: value }), 'MISSING_FIELD', {
          field: `items[0].ticket.${field}`,
        })
    },
  )

  test.each([[{}], [['Platea']], [12], [true]])('a text of it given as %p, which is no text, is refused', (given) => {
    for (const field of ['eventName', 'type', 'eventCode', 'venue', 'section', 'row', 'seat'] as const)
      expectError(() => withTicket({ ...ticket, [field]: given }), 'INVALID_OPTION', {
        field: `items[0].ticket.${field}`,
      })
  })

  test.each(['row', 'seat'] as const)('its %s, optional, is left out when it reads as nothing', (field) => {
    for (const value of [undefined, '', '  ', "''", null]) {
      const doc = withTicket({ ...ticket, [field]: value })
      expect(doc.items[0].ticket).not.toHaveProperty(field)
    }
  })

  test('the folio is a whole number from 1 to 999999', () => {
    for (const folio of [1, 999999, 7]) expect(withTicket({ ...ticket, folio }).items[0].ticket?.folio).toBe(folio)
    for (const folio of [0, -1, 1000000, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '104233', null, true])
      expectError(() => withTicket({ ...ticket, folio }), 'INVALID_OPTION', { field: 'items[0].ticket.folio' })
  })

  // The format writes both `(AAAA-MM-DDThh:mm:ss)` and the schema's annotation the same.
  test.each(['generatedAt', 'eventAt'] as const)('its %s is a date and time AAAA-MM-DDThh:mm:ss in range', (field) => {
    for (const [given, written] of [
      ['2010-03-10T00:00:00', '2010-03-10T00:00:00'],
      ['2050-12-31T23:59:59', '2050-12-31T23:59:59'],
      ['2028-02-29T23:59:59', '2028-02-29T23:59:59'],
      [' 2026-12-19T21:30:00\n', '2026-12-19T21:30:00'],
    ])
      expect(withTicket({ ...ticket, [field]: given }).items[0].ticket?.[field]).toBe(written)
    for (const given of [
      '2010-03-09T23:59:59',
      '2051-01-01T00:00:00',
      '2026-12-19T21:30',
      '2026-12-19',
      '2026-12-19 21:30:00',
      '2026-12-19T21:30:00-03:00',
      '2026-12-19T21:30:00Z',
      '2026-12-19T21:30:00.5',
      '2026-02-29T21:30:00',
      '2026-12-19T24:00:00',
      '2026-12-19T21:60:00',
      // Seconds out of range, which the schema rejects as it does the minutes.
      '2026-12-19T21:30:60',
      '2026-12-19T21:30:99',
      '19-12-2026T21:30:00',
      '',
      null,
      20261219,
      new Date('2026-12-19T21:30:00Z'),
      // A list, or an object, whose text would be a date and time of the form: neither is a text.
      ['2026-12-19T21:30:00'],
      { toString: () => '2026-12-19T21:30:00' },
    ])
      expectError(() => withTicket({ ...ticket, [field]: given }), 'INVALID_DATE', {
        field: `items[0].ticket.${field}`,
      })
  })

  test('its texts are sanitized as every other text: a quote is dropped, a typographic dash is a hyphen', () => {
    const doc = withTicket({ ...ticket, eventName: 'Noche de “Tango” — Valle', venue: "Sala O'Higgins", row: 'F’' })
    expect(doc.items[0].ticket).toMatchObject({ eventName: 'Noche de Tango - Valle', venue: 'Sala OHiggins', row: 'F' })
  })

  test.each([
    ['eventName', 'NmbEvento', 80],
    ['type', 'TpoTicket', 10],
    ['eventCode', 'CdgEvento', 5],
    ['venue', 'LugarEvento', 80],
    ['section', 'UbicEvento', 20],
    ['row', 'FilaUbicEvento', 3],
    ['seat', 'AsntoUbicEvento', 3],
  ] as const)('its %s is held to the %s characters of %s once sanitized', (field, tag, limit) => {
    expect(FIELD_LIMITS[tag]).toBe(limit)
    expect(withTicket({ ...ticket, [field]: '1'.repeat(limit) }).items[0].ticket?.[field]).toBe('1'.repeat(limit))
    expect(withTicket({ ...ticket, [field]: `"${'1'.repeat(limit)}"` }).items[0].ticket?.[field]).toBe(
      '1'.repeat(limit),
    )
    expectError(() => withTicket({ ...ticket, [field]: '1'.repeat(limit + 1) }), 'FIELD_TOO_LONG', {
      field: tag,
      maxLength: limit,
      length: limit + 1,
    })
  })

  test('a character with no form in ISO-8859-1 is refused with the path of its text', () => {
    expectError(() => withTicket({ ...ticket, eventName: 'Ω Gala' }), 'ENCODING_UNSUPPORTED_CHAR', {
      field: 'NmbEvento',
      problems: [expect.objectContaining({ path: 'items[0].ticket.eventName' })],
    })
  })

  test('its texts are read with the line, after its name and before its description, each with its path', () => {
    const input = receiptOf(39, {
      items: [
        {
          ...ticketLine,
          name: 'N'.repeat(81),
          description: 'D'.repeat(1001),
          ticket: { ...ticket, eventName: 'E'.repeat(81), seat: 'Ω12' },
        },
      ],
    })
    expect(findTextProblems(input)).toEqual({
      problems: [
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'items[0].name' }),
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'items[0].ticket.eventName' }),
        expect.objectContaining({ code: 'ENCODING_UNSUPPORTED_CHAR', path: 'items[0].ticket.seat' }),
        expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'items[0].description' }),
      ],
      stoppedBy: null,
    })
    expectError(() => createDocument(input), 'FIELD_TOO_LONG', { field: 'NmbItem' })
  })

  test('a refusal of the kind or the principal comes before the texts of the line are read', () => {
    const line = { ...ticketLine, name: 'N'.repeat(81) }
    expect(findTextProblems(receiptOf(39, { items: [{ ...line, showItem: '3' as '01' }] }))).toEqual({
      problems: [],
      stoppedBy: { code: 'INVALID_OPTION', details: { field: 'items[0].showItem' } },
    })
    expect(findTextProblems(receiptOf(39, { items: [{ ...line, principalRut: '12345678-9' }] }))).toEqual({
      problems: [],
      stoppedBy: { code: 'INVALID_RUT', details: { field: 'items[0].principalRut' } },
    })
    expect(findTextProblems(otherOf(33, { name: 'N'.repeat(81), principalRut: PRINCIPAL_RUT }))).toEqual({
      problems: [],
      stoppedBy: { code: 'INVALID_OPTION', details: { field: 'items[0].principalRut' } },
    })
  })

  test('a refusal of the ticket on another type comes after the name of its line is read', () => {
    expect(findTextProblems(otherOf(33, { name: 'N'.repeat(81), ticket }))).toEqual({
      problems: [expect.objectContaining({ code: 'FIELD_TOO_LONG', path: 'items[0].name' })],
      stoppedBy: { code: 'INVALID_OPTION', details: { field: 'items[0].ticket' } },
    })
  })
})

// Formato Boletas Electrónicas 4.2, field 17 of the detail: `AsntoUbicEvento`, "N° de Asiento correspondiente a la
// Ubicación en el evento", 3 NUM; the schema takes any text of 3. A seat that is not digits is written and told.
describe('a seat that is not a number (numericSeat)', () => {
  const told = (index: number) => ({ rule: 'numericSeat', field: `items[${index}].ticket.seat` })

  test.each(['12', '7', '007', '999'])('%p is told nothing', (seat) => {
    expect(withTicket({ ...ticket, seat }).warnings).toBeUndefined()
  })

  test.each([
    ['12A', '12A'],
    ['A', 'A'],
    ['1 2', '1 2'],
    ['-1', '-1'],
    ['1.5', '1.5'],
    ['½', '½'],
  ])('%p is written as %p and told', (seat, written) => {
    const doc = withTicket({ ...ticket, seat })
    expect(doc.items[0].ticket?.seat).toBe(written)
    expect(doc.warnings).toEqual([told(0)])
  })

  test('a seat sanitizing leaves as digits is told nothing, as it is written', () => {
    const doc = withTicket({ ...ticket, seat: '"12"' })
    expect(doc.items[0].ticket?.seat).toBe('12')
    expect(doc.warnings).toBeUndefined()
  })

  test('each line is told in its order', () => {
    const doc = createDocument(
      receiptOf(39, {
        items: [
          { ...ticketLine, ticket: { ...ticket, seat: 'B' } },
          serviceLine,
          { ...ticketLine, ticket: { ...ticket, seat: '14' } },
          { ...ticketLine, ticket: { ...ticket, seat: 'C3' } },
        ],
      }),
    )
    expect(doc.warnings).toEqual([told(0), told(3)])
  })

  test('it is told before the threshold of 135 UF and the totals given by hand', () => {
    const above = createDocument(
      receiptOf(39, {
        items: [{ ...ticketLine, unitPrice: 6000000, ticket: { ...ticket, seat: 'B' } }],
        ufValue: 38416.69,
      }),
    )
    expect(above.warnings).toEqual([
      told(0),
      { rule: 'receiptAboveThreshold', field: 'options.paymentMedium' },
      { rule: 'receiptAboveThreshold', field: 'receiver.rut' },
    ])
    const byHand = createDocument(
      receiptOf(39, {
        items: [{ ...ticketLine, ticket: { ...ticket, seat: 'B' } }],
        pricesIncludeVat: undefined,
        totals: { netAmount: 15000, vatAmount: 2850, totalAmount: 17850 },
      }),
    )
    expect(byHand.warnings).toEqual([told(0), { rule: 'amountFromLines', field: 'totals.netAmount' }])
  })
})

describe('reading back (fromSiiDocument)', () => {
  test.each([39, 41] as const)('a %p with the three reads back as it was built', (type) => {
    const doc = createDocument(receiptOf(type))
    expect(fromSiiDocument(toSiiDocument(doc)).items).toEqual(doc.items)
    const minimal = withTicket(required)
    expect(fromSiiDocument(toSiiDocument(minimal)).items[0].ticket).toStrictEqual(required)
  })

  test('a line read without them carries no key of them', () => {
    const doc = createDocument(receiptOf(39, { items: [{ name: 'Café', unitPrice: 1500 }], options: undefined }))
    expect(Object.keys(fromSiiDocument(toSiiDocument(doc)).items[0])).toEqual(Object.keys(doc.items[0]))
  })

  const readLine = (line: Record<string, unknown>) => {
    const written = sii(
      createDocument(receiptOf(39, { items: [{ name: 'Café', unitPrice: 1500 }], options: undefined })),
    )
    return fromSiiDocument({ ...written, Detalle: [{ ...written.Detalle[0], ...line }] } as unknown as SiiDocumento)
      .items[0]
  }

  test('the kind is read as the reader of XML gives it, as IndExe is', () => {
    expect(readLine({ ItemEspectaculo: '1' }).showItem).toBe('1')
    expect(readLine({ ItemEspectaculo: '02' }).showItem).toBe('02')
    expect(readLine({ ItemEspectaculo: '' }).showItem).toBe('')
    expect(readLine({ ItemEspectaculo: ['01', '02'] }).showItem).toEqual(['01', '02'])
  })

  // The reading does not look at the type: a line of an invoice that carries them, which its schema does not declare.
  test('a line of an invoice that carries them is read with them, and written without them', () => {
    const invoice = sii(createDocument(otherOf(33, {})))
    const carrying = (line: Record<string, unknown>) =>
      ({ ...invoice, Detalle: [{ ...invoice.Detalle[0], ...line }] }) as unknown as SiiDocumento
    const read = fromSiiDocument(
      carrying({
        ItemEspectaculo: '01',
        RUTMandante: PRINCIPAL_RUT,
        InfoTicket: { FolioTicket: '7', NmbEvento: 'Gala' },
      }),
    )
    expect(read.items[0]).toMatchObject({
      showItem: '01',
      principalRut: PRINCIPAL_RUT,
      ticket: { folio: '7', eventName: 'Gala' },
    })
    for (const tag of ['ItemEspectaculo', 'RUTMandante', 'InfoTicket'])
      expect(toSiiDocument(read).Detalle[0]).not.toHaveProperty(tag)
    expectError(() => fromSiiDocument(carrying({ RUTMandante: '12345678-9' })), 'INVALID_RUT', {
      field: 'Detalle.RUTMandante',
    })
  })

  test('the principal is read in any shape and checked with rut.ts', () => {
    expect(readLine({ RUTMandante: '11.111.111-1' }).principalRut).toBe(PRINCIPAL_RUT)
    for (const rut of ['12345678-9', '', null, [PRINCIPAL_RUT, PRINCIPAL_RUT]])
      expectError(() => readLine({ RUTMandante: rut }), 'INVALID_RUT', { field: 'Detalle.RUTMandante' })
  })

  // What a reader of XML may give for an element that is no ticket: `null`, an empty element or text alone as a text,
  // a repeated element as a list, and an element with no child the schema declares.
  test.each([
    ['null', null],
    ['an empty element', ''],
    ['text alone', 'Festival'],
    ['a repeated element', [{ FolioTicket: 1 }, { FolioTicket: 2 }]],
    ['an element with no children', {}],
    ['an element whose children the schema does not declare', { Sector: 'Platea', Puerta: '3' }],
  ])('an InfoTicket that is %s is read as no ticket', (_name, value) => {
    const read = readLine({ InfoTicket: value })
    expect(read).not.toHaveProperty('ticket')
    expect(read).toEqual(readLine({}))
  })

  test('a ticket in part is read in part, and a child the schema does not declare is left out', () => {
    expect(
      readLine({ InfoTicket: { FolioTicket: '104233', Puerta: '3', AsntoUbicEvento: '12' } }).ticket,
    ).toStrictEqual({
      folio: '104233',
      seat: '12',
    })
  })
})
