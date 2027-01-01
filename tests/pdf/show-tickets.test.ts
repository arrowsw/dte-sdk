import { ticketLines } from '../../src/pdf/draw'
import { parsePrintableDocuments, type PrintableDocument } from '../../src/pdf/parse'
import { renderPrintedSample, type RenderPrintedSampleOptions } from '../../src/pdf/render'
import { FIXED_NOW, PRINCIPAL_RUT } from '../support/fixtures'
import { pdfText } from '../support/pdf'
import { envelopeXml, issue, issuer } from '../support/printed-fixtures'

// Formato Boletas Electrónicas 4.2, the area INFO TICKET of the detail (page 14): the folio, the name, the kind and the
// code of the event, its date and time, its venue, the section, the row and the seat are marked I, "Debe estar
// impresa"; the date and time the ticket was generated, the kind of the item and the principal are marked N.

// Issuing and rendering several documents per test is slow on instrumented CI runners, as in the other PDF suites.
jest.setTimeout(30_000)

const ticket = {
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
const receipt = issue({
  type: 39,
  folio: 61,
  issueDate: '2026-11-15',
  issuer,
  items: [
    {
      name: 'TICKET Festival de Cuerdas del Valle',
      description: 'Entrada numerada',
      showItem: '01',
      principalRut: PRINCIPAL_RUT,
      ticket,
      unitPrice: 18000,
    },
    { name: 'VALOR SERVICIO - COMISION', showItem: '02', unitPrice: 1500 },
  ],
  options: { serviceIndicator: 4 },
  pricesIncludeVat: true,
})
const doc: PrintableDocument = parsePrintableDocuments(envelopeXml([receipt], 'receipt'))[0]
const escaped = (words: string): string => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// The words in a row, whether a line break or a space separates them: the roll wraps what the sheet prints on a line.
const flowing = (words: string): RegExp => new RegExp(words.split(' ').map(escaped).join('\\s+'))

describe('reading the ticket of a line', () => {
  test('the fields the format marks to be printed, as written', () => {
    expect(doc.items[0].ticket).toEqual({
      folio: '104233',
      eventName: 'Festival de Cuerdas del Valle',
      type: 'General',
      eventCode: 'FCV26',
      eventAt: '2026-12-19T21:30:00',
      venue: 'Sala Los Aromos, Av. Los Aromos 1540',
      section: 'Platea Baja',
      row: 'F',
      seat: '12',
    })
  })

  test('a line without one has no ticket, and what the format does not mark is not read', () => {
    expect(doc.items[1]).not.toHaveProperty('ticket')
    expect(JSON.stringify(doc)).not.toContain('2026-11-15T10:42:07')
    expect(JSON.stringify(doc)).not.toContain(PRINCIPAL_RUT)
  })

  // An empty element, text alone, a repeated element or one whose children the schema does not declare carries no
  // field the format marks to print: each is a ticket of empty fields, which prints nothing.
  test.each([
    ['an empty element', '<InfoTicket/>'],
    ['text alone', '<InfoTicket>Festival</InfoTicket>'],
    [
      'a repeated element',
      '<InfoTicket><FolioTicket>1</FolioTicket></InfoTicket><InfoTicket><FolioTicket>2</FolioTicket></InfoTicket>',
    ],
    ['an element whose children the schema does not declare', '<InfoTicket><Puerta>3</Puerta></InfoTicket>'],
  ])('an InfoTicket that is %s is read with every field empty', async (_name, written) => {
    const xml = envelopeXml([receipt], 'receipt').replace(/<InfoTicket>.*<\/InfoTicket>/, written)
    const [line] = parsePrintableDocuments(xml)[0].items
    expect(line.ticket).toEqual({
      folio: '',
      eventName: '',
      type: '',
      eventCode: '',
      eventAt: '',
      venue: '',
      section: '',
      row: '',
      seat: '',
    })
    const printed = await pdfText(await renderPrintedSample({ ...doc, items: [line] }, { now: () => FIXED_NOW }))
    for (const words of ['Ticket N°', 'Evento:', 'Lugar:', 'Ubicación:']) expect(printed).not.toContain(words)
  })

  // The reading does not look at the type: an invoice whose line carries one, which its schema does not declare.
  test('an InfoTicket on the line of an invoice is read too', () => {
    const invoice = issue({
      type: 33,
      folio: 62,
      issueDate: '2026-11-15',
      issuer,
      receiver: {
        rut: PRINCIPAL_RUT,
        businessName: 'Cliente',
        businessActivity: 'Comercio',
        address: 'Calle 1',
        commune: 'Santiago',
      },
      items: [{ name: 'Servicio', unitPrice: 1000 }],
    })
    const xml = envelopeXml([invoice]).replace(
      '<NmbItem>Servicio</NmbItem>',
      '<NmbItem>Servicio</NmbItem><InfoTicket><FolioTicket>7</FolioTicket><TpoTicket>General</TpoTicket></InfoTicket>',
    )
    expect(parsePrintableDocuments(xml)[0].items[0].ticket).toMatchObject({ folio: '7', type: 'General' })
  })

  test('a ticket in part is read in part, what it lacks empty', () => {
    const xml = envelopeXml([receipt], 'receipt').replace(/<FchEvento>.*<\/AsntoUbicEvento>/, '')
    expect(parsePrintableDocuments(xml)[0].items[0].ticket).toEqual({
      folio: '104233',
      eventName: 'Festival de Cuerdas del Valle',
      type: 'General',
      eventCode: 'FCV26',
      eventAt: '',
      venue: '',
      section: '',
      row: '',
      seat: '',
    })
  })
})

// The lines both papers print, each wrapped to its width: one for each part the ticket has, and none empty.
describe('the lines of a ticket', () => {
  test('a whole ticket gives five', () => {
    expect(ticketLines(doc.items[0])).toEqual([
      'Ticket N° 104233 - General',
      'Evento: Festival de Cuerdas del Valle - Código FCV26',
      'Fecha Evento: 19 de diciembre de 2026, 21:30 h',
      'Lugar: Sala Los Aromos, Av. Los Aromos 1540',
      'Ubicación: Platea Baja - Fila F - Asiento 12',
    ])
  })

  test('a ticket in part gives a line for each part it has, and no empty one', () => {
    const [line] = doc.items
    const partial = { ...line.ticket!, type: '', eventCode: '', eventAt: '', venue: '', row: '', seat: '' }
    expect(ticketLines({ ...line, ticket: partial })).toEqual([
      'Ticket N° 104233',
      'Evento: Festival de Cuerdas del Valle',
      'Ubicación: Platea Baja',
    ])
    const empty = {
      folio: '',
      eventName: '',
      type: '',
      eventCode: '',
      eventAt: '',
      venue: '',
      section: '',
      row: '',
      seat: '',
    }
    expect(ticketLines({ ...line, ticket: empty })).toEqual([])
    expect(ticketLines(doc.items[1])).toEqual([])
  })

  test('a ticket without its folio gives its kind without N°', () => {
    const [line] = doc.items
    expect(ticketLines({ ...line, ticket: { ...line.ticket!, folio: '' } })[0]).toBe('Ticket General')
    expect(ticketLines({ ...line, ticket: { ...line.ticket!, type: '' } })[0]).toBe('Ticket N° 104233')
  })

  // The form the format writes, `AAAA-MM-DDThh:mm:ss` with a real date and time, prints with its month in words and to
  // the minute; anything else prints whole, as written, a zone or a fraction of a second among them.
  test.each([
    ['2026-12-19T00:00:00', '19 de diciembre de 2026, 00:00 h'],
    ['2028-02-29T23:59:59', '29 de febrero de 2028, 23:59 h'],
    ['2026-12-19T21:30:00Z', '2026-12-19T21:30:00Z'],
    ['2026-12-19T21:30:00-03:00', '2026-12-19T21:30:00-03:00'],
    ['2026-12-19T21:30:00.5', '2026-12-19T21:30:00.5'],
    ['2026-13-45T21:30:00', '2026-13-45T21:30:00'],
    ['2026-02-29T21:30:00', '2026-02-29T21:30:00'],
    ['2026-12-19T24:00:00', '2026-12-19T24:00:00'],
    ['2026-12-19T21:60:00', '2026-12-19T21:60:00'],
    ['2026-12-19T21:30:60', '2026-12-19T21:30:60'],
    ['2026-12-19T21:30', '2026-12-19T21:30'],
    ['2026-12-19', '2026-12-19'],
    ['2026-12-19 21:30:00', '2026-12-19 21:30:00'],
  ])('an event at %p prints its date and time as %p', (eventAt, printed) => {
    const [line] = doc.items
    expect(ticketLines({ ...line, ticket: { ...line.ticket!, eventAt } })[2]).toBe(`Fecha Evento: ${printed}`)
  })

  // `DTE_v10.xsd` takes a line break or a tab in these texts, and the font of the sample has neither.
  test('a line break or a tab in a text of the ticket is drawn as a space, on the sheet and on the roll', async () => {
    const broken = {
      ...ticket,
      eventName: 'Festival\nde Cuerdas del Valle',
      venue: 'Sala\tLos Aromos, Av. Los Aromos 1540',
      section: 'Platea\r\nBaja',
    }
    const line = { name: 'TICKET', showItem: '01' as const, ticket: broken, unitPrice: 18000 }
    const signed = issue({
      type: 39,
      folio: 62,
      issueDate: '2026-11-15',
      issuer,
      items: [line],
      options: { serviceIndicator: 4 },
      pricesIncludeVat: true,
    })
    const printable = parsePrintableDocuments(envelopeXml([signed], 'receipt'))[0]
    expect(printable.items[0].ticket?.venue).toBe('Sala\tLos Aromos, Av. Los Aromos 1540')
    expect(ticketLines(printable.items[0])).toEqual(ticketLines(doc.items[0]))
    for (const paper of ['sheet', 'roll'] as const) {
      const printed = await pdfText(await renderPrintedSample(printable, { now: () => FIXED_NOW, paper }))
      expect(printed).toMatch(flowing('Lugar: Sala Los Aromos, Av. Los Aromos 1540'))
    }
  })
})

describe.each(['sheet', 'roll'] as const)('printing the ticket of a line on a %s', (paper) => {
  const text = async (printable: PrintableDocument, options: RenderPrintedSampleOptions = {}): Promise<string> =>
    pdfText(await renderPrintedSample(printable, { now: () => FIXED_NOW, paper, ...options }))

  test('each field marked I, under the name of the item and before its description', async () => {
    const printed = await text(doc)
    const lines = [
      'Ticket N° 104233 - General',
      'Evento: Festival de Cuerdas del Valle - Código FCV26',
      'Fecha Evento: 19 de diciembre de 2026, 21:30 h',
      'Lugar: Sala Los Aromos, Av. Los Aromos 1540',
      'Ubicación: Platea Baja - Fila F - Asiento 12',
    ]
    for (const line of lines) expect(printed).toMatch(flowing(line))
    const at = (words: string): number => printed.search(flowing(words))
    expect(at('TICKET Festival')).toBeLessThan(at('Ticket N°'))
    expect(at('Ticket N°')).toBeLessThan(at('Evento:'))
    expect(at('Evento:')).toBeLessThan(at('Fecha Evento:'))
    expect(at('Fecha Evento:')).toBeLessThan(at('Lugar:'))
    expect(at('Lugar:')).toBeLessThan(at('Ubicación:'))
    expect(at('Ubicación:')).toBeLessThan(at('Entrada numerada'))
  })

  test('nothing the format marks N: neither the generation of the ticket nor the principal', async () => {
    const printed = await text(doc)
    for (const words of ['10:42', 'Mandante', '11.111.111-1', PRINCIPAL_RUT]) expect(printed).not.toContain(words)
  })

  test('a ticket in part prints what it has', async () => {
    const [line] = doc.items
    const partial = { ...line, ticket: { ...line.ticket!, type: '', eventCode: '', row: '', seat: '', eventAt: '' } }
    const printed = await text({ ...doc, items: [partial] })
    expect(printed).toMatch(flowing('Ticket N° 104233'))
    expect(printed).toMatch(flowing('Evento: Festival de Cuerdas del Valle'))
    expect(printed).toMatch(flowing('Ubicación: Platea Baja'))
    for (const words of ['General', 'Código FCV26', 'Fila', 'Asiento', 'Fecha Evento'])
      expect(printed).not.toContain(words)
  })

  test('an event whose date and time is not in the form of the format prints as written', async () => {
    const [line] = doc.items
    const odd = { ...line, ticket: { ...line.ticket!, eventAt: 'sábado 19' } }
    expect(await text({ ...doc, items: [odd] })).toMatch(flowing('Fecha Evento: sábado 19'))
  })

  test('a received ticket with no folio and a zone prints its kind without N° and its time whole', async () => {
    const xml = envelopeXml([receipt], 'receipt')
      .replace('<FolioTicket>104233</FolioTicket>', '')
      .replace('<FchEvento>2026-12-19T21:30:00</FchEvento>', '<FchEvento>2026-12-19T21:30:00Z</FchEvento>')
    const printed = await text(parsePrintableDocuments(xml)[0])
    expect(printed).toMatch(flowing('Ticket General'))
    expect(printed).toMatch(flowing('Fecha Evento: 2026-12-19T21:30:00Z'))
    for (const words of ['Ticket N°', '19 de diciembre de 2026', '21:30 h']) expect(printed).not.toContain(words)
  })

  test('none of it on a line without a ticket', async () => {
    const printed = await text({ ...doc, items: [doc.items[1]] })
    for (const words of ['Ticket N°', 'Evento:', 'Lugar:', 'Ubicación:']) expect(printed).not.toContain(words)
  })
})
