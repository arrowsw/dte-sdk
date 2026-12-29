import {
  buildDdString,
  buildDocumentXml,
  buildEnvelopeXml,
  buildXml,
  createDocument,
  createEnvelope,
  createGoodsReceipts,
  createGuideBook,
  createPurchaseSalesBook,
  createReceptionAnswer,
  createResultAnswer,
  findTextProblems,
  bookEntryFromDocument,
  guideEntryFromDocument,
  parseCaf,
  readReceivedEnvelope,
  signDocument,
  signEnvelope,
  signGuideBook,
  signPurchaseSalesBook,
  stampDocument,
  unstable_createAssignment,
  type AnswerInput,
  type AssignmentInput,
  type BookEntryInput,
  type Document,
  type DocumentInput,
  type GuideBook,
  type PurchaseSalesBook,
} from '../src'
import { DteError } from '../src/errors'
import { firstAssignment, issuerParty, resignedDocument } from './support/assignment-fixtures'
import { guideCover, invoice as bookLine, saleCover } from './support/book-fixtures'
import { FIXED_NOW, fixtureText, ISSUER_RUT } from './support/fixtures'
import { certificate, envelopeXml, invoice, issuer, receiver } from './support/printed-fixtures'

// U+0080 to U+009F, the C1 set: ISO/IEC 8859-1 gives them no character, and a text has one when it was decoded with
// another encoding than its own. No text the library writes takes one, whichever way it comes in. U+007F, which nobody
// sees, is dropped.
const char = (code: number): string => String.fromCharCode(code)
const C1 = Array.from({ length: 0x20 }, (_, index) => 0x80 + index)

const caf = parseCaf(fixtureText('caf-33.xml'))
const input = (overrides: Partial<DocumentInput> = {}): DocumentInput => ({
  type: 33,
  folio: 7,
  issueDate: '2026-11-15',
  issuer,
  receiver,
  items: [{ name: 'Plan anual', unitPrice: 1000 }],
  ...overrides,
})
const written = (document: Document): string =>
  signDocument(stampDocument(document, caf, { now: FIXED_NOW }), certificate, { now: FIXED_NOW }).xml
const cover = { issuerRut: ISSUER_RUT, senderRut: ISSUER_RUT, resolutionDate: '2026-01-01', resolutionNumber: 0 }
const received = envelopeXml([invoice])
const answer: AnswerInput = { companyRut: receiver.rut, certificate, now: FIXED_NOW }
const saleBook = (entry: Partial<BookEntryInput>): PurchaseSalesBook =>
  createPurchaseSalesBook({ cover: saleCover, entries: [{ ...bookLine, ...entry }], now: FIXED_NOW })
const guideBook = (receiverName: string): GuideBook =>
  createGuideBook({
    cover: guideCover,
    entries: [{ folio: 1, transferType: 1, receiverRut: receiver.rut, receiverName, totalAmount: 1190 }],
    now: FIXED_NOW,
  })
const assignment = (overrides: Partial<AssignmentInput>): string =>
  unstable_createAssignment(firstAssignment(overrides))

// Each way a text comes in, with the name its refusal gives it: what is written of a text, and signed where it is.
const WRITERS: readonly (readonly [string, string, (text: string) => string])[] = [
  ['a text of a document', 'NmbItem', (t) => written(createDocument(input({ items: [{ name: t, unitPrice: 1 }] })))],
  [
    'a text of its options',
    'TermPagoGlosa',
    (t) => written(createDocument(input({ options: { paymentTermsNote: t } }))),
  ],
  [
    'a text of a document put together by hand',
    'DirRecep',
    (t) => {
      const document = createDocument(input())
      const { header } = document
      return written({ ...document, header: { ...header, receiver: { ...header.receiver, address: t } } })
    },
  ],
  [
    'the time of its signature',
    'TmstFirma',
    (t) => signDocument(stampDocument(createDocument(input()), caf), certificate, { signedAt: t }).xml,
  ],
  ['the time of its stamp', 'TSTED', (t) => stampDocument(createDocument(input()), caf, { stampedAt: t }).ted.xml],
  [
    'the time of its envelope',
    'TmstFirmaEnv',
    (t) =>
      signEnvelope(createEnvelope({ kind: 'dte', documents: [invoice], cover: { ...cover, signedAt: t } }), certificate)
        .xml,
  ],
  [
    'a name in a purchase and sales book',
    'RznSoc',
    (t) => signPurchaseSalesBook(saleBook({ counterpartyName: t }), certificate).xml,
  ],
  ['a name in a guide book', 'RznSoc', (t) => signGuideBook(guideBook(t), certificate).xml],
  [
    'the time of a book put together by hand',
    'TmstFirma',
    (t) => signPurchaseSalesBook({ ...saleBook({}), signedAt: t }, certificate).xml,
  ],
  [
    'the contact of an answer: its name',
    'NmbContacto',
    (t) => createReceptionAnswer(received, { ...answer, contact: { name: t } }),
  ],
  ['its phone', 'FonoContacto', (t) => createReceptionAnswer(received, { ...answer, contact: { phone: t } })],
  ['its mail', 'MailContacto', (t) => createReceptionAnswer(received, { ...answer, contact: { mail: t } })],
  ['the name of the file answered', 'NmbEnvio', (t) => createReceptionAnswer(received, { ...answer, envelopeName: t })],
  [
    'the id of the envelope answered',
    'EnvioDTEID',
    (t) => createReceptionAnswer({ ...readReceivedEnvelope(received), setId: t }, answer),
  ],
  [
    'the gloss of an envelope',
    'RecepEnvGlosa',
    (t) => createReceptionAnswer(received, { ...answer, envelope: { state: 99, gloss: t } }),
  ],
  [
    'the gloss of a document received',
    'RecepDTEGlosa',
    (t) => createReceptionAnswer(received, { ...answer, documents: () => ({ state: 99, gloss: t }) }),
  ],
  [
    'the gloss of a commercial result',
    'EstadoDTEGlosa',
    (t) => createResultAnswer(received, { ...answer, documents: () => ({ state: 2, gloss: t }) }),
  ],
  [
    'the place of a receipt of goods',
    'Recinto',
    (t) => createGoodsReceipts(received, { ...answer, documents: () => ({ place: t }) }),
  ],
  ['a text of an assignment', 'Cesionario.Direccion', (t) => assignment({ assignee: { ...issuerParty, address: t } })],
]

const refusal = (run: () => unknown): Pick<DteError, 'code' | 'details'> => {
  try {
    run()
  } catch (error) {
    if (!(error instanceof DteError)) throw error
    return { code: error.code, details: error.details }
  }
  throw new Error('expected a DteError')
}

describe.each(WRITERS)('%s (%s)', (_label, field, write) => {
  test('refuses every character from U+0080 to U+009F, with its place', () => {
    for (const codePoint of C1)
      expect(refusal(() => write(`Bodega${char(codePoint)}norte`))).toMatchObject({
        code: 'ENCODING_UNSUPPORTED_CHAR',
        details: { field, index: 6, codePoint },
      })
  })

  test('writes the characters around them', () => {
    expect(write(`Bodega ~\u00a0¡norte`)).toContain('>Bodega ~\u00a0¡norte<')
  })
})

describe('U+007F', () => {
  // The time of a stamp goes into the DD as it is given.
  test.each(WRITERS.filter(([, field]) => field !== 'TSTED'))('is dropped from %s (%s)', (_label, _field, write) => {
    const xml = write('Bodega\u007f norte')
    expect(xml).toContain('>Bodega norte<')
    expect(xml).not.toContain('\u007f')
  })
})

describe('a text decoded with another encoding than its own', () => {
  // The upper-case letters of Spanish with an accent, in UTF-8 read as ISO-8859-1, and what a text editor writes, in
  // Windows-1252 read the same way: no single reading of a U+0080 to U+009F is right for both.
  test.each([
    ['MUÑOZ in UTF-8', Buffer.from('MUÑOZ', 'utf8').toString('latin1'), 3, 0x91],
    ['Plan anual… in Windows-1252', Buffer.from([...Buffer.from('Plan anual'), 0x85]).toString('latin1'), 10, 0x85],
    ['€ in Windows-1252', '\u0080 5', 0, 0x80],
  ])('%s is refused, not signed as another text', (_label, name, index, codePoint) => {
    const document = input({ items: [{ name, unitPrice: 1000 }] })
    const details = { field: 'NmbItem', index, codePoint }
    expect(refusal(() => createDocument(document)).details).toMatchObject(details)
    expect(findTextProblems(document)).toEqual({
      problems: [{ code: 'ENCODING_UNSUPPORTED_CHAR', path: 'items[0].name', details }],
      stoppedBy: null,
    })
  })
})

describe('the pieces the library builds a file from', () => {
  test('the DD takes none in its texts, though it carries the CAF as the SII gave it', () => {
    const { ted } = stampDocument(createDocument(input()), caf, { now: FIXED_NOW })
    expect(refusal(() => buildDdString({ ...ted, receiverName: 'Rapel\u0085' }))).toEqual({
      code: 'ENCODING_UNSUPPORTED_CHAR',
      details: { field: 'RSR', index: 5, codePoint: 0x85 },
    })
    expect(refusal(() => buildDdString({ ...ted, firstItemName: '\u0085' })).details).toMatchObject({ field: 'IT1' })
    const block = caf.xml.replace(/<RS>[^<]*</, '<RS>COMERCIAL\u0085ANDINA<')
    expect(buildDdString({ ...ted, caf: block })).toContain(block)
    expect(buildDocumentXml(createDocument(input()), { ted: { ...ted, xml: `<TED>${block}</TED>` } })).toContain(block)
  })

  test('no field of the DD takes one, nor the id of an envelope put together by hand', () => {
    const { ted } = stampDocument(createDocument(input()), caf, { now: FIXED_NOW })
    const at = (field: string, index: number) => ({ field, index, codePoint: 0x85 })
    expect(refusal(() => buildDdString({ ...ted, issueDate: '2026-11-15\u0085' })).details).toEqual(at('FE', 10))
    const envelope = createEnvelope({ kind: 'dte', documents: [invoice], cover })
    expect(refusal(() => buildEnvelopeXml({ ...envelope, setId: 'S\u0085' })).details).toEqual(at('ID', 1))
  })

  test('buildXml takes none in a text, a list or an attribute, and names where it is', () => {
    const at = (value: Readonly<Record<string, unknown>>) => refusal(() => buildXml(value)).details
    expect(at({ A: { B: 'x\u0085' } })).toEqual({ field: 'B', index: 1, codePoint: 0x85 })
    expect(at({ A: { B: ['x', '\u009f'] } })).toEqual({ field: 'B', index: 0, codePoint: 0x9f })
    expect(at({ A: { '@_ID': 'x\u0080', B: 1 } })).toEqual({ field: 'ID', index: 1, codePoint: 0x80 })
    expect(buildXml({ A: { '@_ID': 'x\u007fy', B: [1, -0.5, 'z\u007f\u00a0'] } })).toBe(
      '<A ID="xy"><B>1</B><B>-0.5</B><B>z\u00a0</B></A>',
    )
  })
})

describe('a document received from another issuer', () => {
  const NAME = 'Bazar \u0093Sur\u0094 y otros'
  const signedElsewhere = resignedDocument(invoice.xml, (xml) =>
    xml.replace(/<RznSocRecep>[^<]*</, `<RznSocRecep>${NAME}<`),
  )

  // The caller cannot change what the debtor's document says, and the statement names the debtor by its RUT too.
  test('can be assigned: the sworn statement names the debtor without them, and the document stays as it was signed', () => {
    const file = assignment({ document: signedElsewhere })
    expect(file).toContain('deudor de la factura Bazar Sur y otros, RUT')
    expect(file).toContain(signedElsewhere)
  })

  test('is booked under its name without them, cut as any name is', () => {
    const document = createDocument(input())
    const named = {
      ...document,
      header: { ...document.header, issuer: { ...document.header.issuer, businessName: NAME } },
    }
    const line = bookEntryFromDocument(named, { bookRut: receiver.rut, operation: 'purchase' })
    expect(line.counterpartyName).toBe('Bazar Sur y otros')
    const guide = createDocument(input({ type: 52, options: { transferType: 1 } }))
    const to = { ...guide.header.receiver, businessName: `${NAME} ${'x'.repeat(50)}` }
    const { receiverName } = guideEntryFromDocument({ ...guide, header: { ...guide.header, receiver: to } })
    expect(receiverName).toBe(`Bazar Sur y otros ${'x'.repeat(32)}`)
  })
})
