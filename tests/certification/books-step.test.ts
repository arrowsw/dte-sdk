import { nextFreePeriod, previousPeriod, runBooks } from '../../src/certification/books-step'
import type { CertificationState, SentCase } from '../../src/certification/state'
import { uploadStatusChecks } from '../../src/catalogs/upload-status'
import { DteError } from '../../src/errors'
import type { BookWarning } from '../../src/model/book'
import { fullPlan } from '../support/certification-fixtures'
import {
  certificationHarness,
  estUp,
  get,
  MAULLIN,
  post,
  reception,
  repeat,
  sequence,
  stateWith,
  TODAY,
  UPL,
  UPLOAD,
} from '../support/certification-harness'
import {
  bookHistoryPage,
  DECLARATION_ANSWERS,
  declarationFormPage,
  type DeclarationRowSpec,
} from '../support/certification-pages'
import type { FakeReply, FakeRoute, RecordedRequest } from '../support/fake-sii'
import { failure } from '../support/portal'
import { page } from '../support/portal-pages'
import { siiFixture } from '../support/sii-client'
import { ATTENTION, FULL_SET_TEXT, GUIDE_BOOK_ATTENTION, SALES_BOOK_ATTENTION } from '../support/test-set-samples'

const plan = fullPlan()
const totals = (net: number) => ({
  netAmount: net,
  vatAmount: Math.round(net * 0.19),
  totalAmount: net + Math.round(net * 0.19),
})
const basicCases: SentCase[] = [
  { caseId: 'c-1', type: 33, folio: 1, issueDate: TODAY, totals: totals(1000) },
  { caseId: 'c-2', type: 61, folio: 1, issueDate: TODAY, totals: totals(500) },
]
const guideCases: SentCase[] = [1, 2, 3].map((folio) => ({
  caseId: `g-${folio}`,
  type: 52,
  folio,
  issueDate: TODAY,
  transferType: 1,
  totals: totals(100),
}))
const sets = {
  basic: { trackId: '11', date: TODAY, sentAt: 'x', cases: basicCases },
  guide: { trackId: '12', date: TODAY, sentAt: 'x', cases: guideCases },
}
const BOOK_LABELS = {
  purchaseBook: 'LIBRO DE COMPRAS',
  salesBook: 'LIBRO DE VENTAS',
  guideBook: 'LIBRO DE GUIAS',
  exemptPurchaseBook: 'LIBRO DE COMPRAS PARA EXENTOS',
} as const
type BookLabel = keyof typeof BOOK_LABELS

/** The pe_avance2 rows as `queryCertificationSets` reads them: a bold state, or a hidden `S01`. */
const rowsPage = (states: Partial<Record<BookLabel, string>> = {}): string =>
  page(
    `<table><tr><td><font>SET BASICO</font></td><td><b>REVISADO CONFORME</b></td></tr><tr><td><font>SET GUIA DE DESPACHO</font></td><td><b>REVISADO CONFORME</b></td></tr>${(
      Object.keys(BOOK_LABELS) as BookLabel[]
    )
      .map((key, index) => {
        const state = states[key]
        return `<tr><td><font>${BOOK_LABELS[key]}</font></td><td>${state === undefined ? `<input type=hidden name="EST${index + 5}" value="S01">` : `<b>${state}</b>`}</td></tr>`
      })
      .join('')}</table>`,
  )
/** The pe_avance2 declaration form: approved sets without an input, the books with one (values when given). */
const booksForm = (values: Partial<Record<BookLabel, string>> = {}): string =>
  declarationFormPage([
    { label: 'SET BASICO', state: 'REVISADO CONFORME' },
    { label: 'SET GUIA DE DESPACHO', state: 'REVISADO CONFORME' },
    ...(Object.keys(BOOK_LABELS) as BookLabel[]).map(
      (key, index): DeclarationRowSpec => ({ label: BOOK_LABELS[key], index: index + 1, value: values[key] ?? '' }),
    ),
  ])
const ALL_APPROVED = rowsPage({
  purchaseBook: 'REVISADO CONFORME',
  salesBook: 'REVISADO CONFORME',
  guideBook: 'REVISADO CONFORME',
  exemptPurchaseBook: 'REVISADO CONFORME',
})
const KEPT = booksForm({ purchaseBook: '101', salesBook: '102', guideBook: '103', exemptPurchaseBook: '104' })

const history = (...pages: readonly (string | FakeReply)[]): FakeRoute[] => [
  { url: `${UPL}/DTEauth?7`, reply: repeat({ body: page('auth') }, 10) },
  { url: `${UPL}/QEstLibro*`, reply: pages.map((reply) => (typeof reply === 'string' ? { body: reply } : reply)) },
]
const EMPTY_HISTORY = history(bookHistoryPage([]), bookHistoryPage([]))
const entry = get('pe_avance1', ...repeat(page('entry'), 400))
const avance2 = (pages: readonly string[], fallback: (call: number) => string = () => ALL_APPROVED): FakeRoute => ({
  url: `${MAULLIN}/pe_avance2`,
  method: 'POST',
  reply: sequence(pages, fallback),
})
const uploads = (...replies: readonly FakeReply[]): FakeRoute => ({ url: UPLOAD, method: 'POST', reply: [...replies] })
const fourReceipts = () => uploads(reception('101'), reception('102'), reception('103'), reception('104'))
const EST_UP_URL = 'https://maullin.sii.cl/DTEWS/QueryEstUp.jws'
const estUpAlways = (code: string): FakeRoute => ({ url: EST_UP_URL, method: 'POST', reply: () => estUp(code) })
/** The SOAP status by track id: the codes given, `EPR` for the rest. */
const estUpBy = (codes: Readonly<Record<string, string>>): FakeRoute => ({
  url: EST_UP_URL,
  method: 'POST',
  reply: (request: RecordedRequest) => estUp(codes[/<TrackId>(\d+)/.exec(request.text)![1]] ?? 'EPR'),
})
const retries = (harness: { readonly events: readonly { readonly step: string }[] }) =>
  harness.events.filter((event) => event.step === 'BOOK_PERIOD_RETRY')
const polls = (harness: { readonly steps: () => readonly string[] }): number =>
  harness.steps().filter((step) => step === 'POLLING').length
const sentBooks = (harness: { readonly fake: { readonly requests: readonly RecordedRequest[] } }) =>
  harness.fake.requests.filter((request) => request.url === UPLOAD)
const CVC_REFUSAL: FakeReply = {
  body: siiFixture('reception-schema-error.xml').replace('<ERROR>SCH-00001: Error de Esquema</ERROR>\n', ''),
}
const SCHEMA_REFUSAL: FakeReply = { body: siiFixture('reception-schema-error.xml') }
const DUPLICATE_WITHOUT_TRACK_ID: FakeReply = {
  body: siiFixture('reception-duplicate-7.xml').replace('<TRACKID>9876543210</TRACKID>\n', ''),
}
const DONE_EVENT = (success: boolean) => ({
  step: 'BOOKS_DONE',
  books: ['purchaseBook', 'salesBook', 'guideBook', 'exemptPurchaseBook'],
  success,
})
const uploadedXml = (request: RecordedRequest): string =>
  request.parts.find((part) => part.fileName !== null)?.value ?? ''
const booksState = (patch: Partial<CertificationState> = {}): CertificationState => stateWith({ plan, sets, ...patch })

test('periods: the month before, and the first free month below an occupied one', () => {
  expect(previousPeriod('2026-01')).toBe('2025-12')
  expect(previousPeriod('2026-11')).toBe('2026-10')
  expect(nextFreePeriod('2026-11', new Set(['2026-11', '2026-10']))).toBe('2026-09')
  expect(nextFreePeriod('2026-11', new Set())).toBe('2026-11')
  const everything = new Set(
    Array.from({ length: 500 }, (_, i) => {
      let p = '2026-11'
      for (let k = 0; k < i; k += 1) p = previousPeriod(p)
      return p
    }),
  )
  expect(nextFreePeriod('2026-11', everything)).toBe('1993-07')
})

test('the happy path: history, period, four books sent and kept, the SOAP look, one declaration with the sets, approval', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), KEPT, ALL_APPROVED]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    fourReceipts(),
    estUpAlways('LSO'),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(result.outcome).toBe('approved')
  const books = result.state.books
  expect(books.period).toBe('2026-11')
  expect(
    Object.fromEntries(
      Object.entries(books.results).map(([key, book]) => [
        key,
        [book.trackId, book.period, book.submission, book.approved],
      ]),
    ),
  ).toEqual({
    purchaseBook: ['101', '2026-11', 'total', true],
    salesBook: ['102', '2026-11', 'total', true],
    guideBook: ['103', '2026-11', 'total', true],
    exemptPurchaseBook: ['104', '2026-11', 'total', true],
  })
  expect(books.accumulated['2026-11'].purchase?.length).toBeGreaterThan(0)
  expect(books.accumulated['2026-11'].sale?.map((row) => row.type)).toEqual([33, 61])
  expect(await harness.store.listArtefacts()).toEqual([
    'declaracion-libros-1.html',
    'declaracion-libros-pe_avance2-1.html',
    'libro-compras-exentos.xml',
    'libro-compras.xml',
    'libro-guias.xml',
    'libro-ventas.xml',
  ])
  const sent = sentBooks(harness)
  expect(sent.map((request) => request.parts.find((part) => part.fileName !== null)?.fileName)).toEqual([
    'LibroCV.xml',
    'LibroCV.xml',
    'LibroGuia.xml',
    'LibroCVExentos.xml',
  ])
  expect(uploadedXml(sent[1])).toContain('<TipoOperacion>VENTA')
  expect(harness.posted('pe_avance3')[0]).toMatchObject({
    NUM_ENV1: '101',
    NUM_ENV2: '102',
    NUM_ENV3: '103',
    NUM_ENV4: '104',
  })
  // The SOAP look: 15 s, then three rounds with a book still in process, 15 s after each, the last one too.
  expect(harness.sleeps).toEqual([15000, 15000, 15000, 15000, 10000, 15000])
  expect(harness.steps()).toEqual([
    'BOOKS_START',
    'BOOK_SENDING',
    'BOOK_OK',
    'BOOK_SENDING',
    'BOOK_OK',
    'BOOK_SENDING',
    'BOOK_OK',
    'BOOK_SENDING',
    'BOOK_OK',
    'BOOKS_DECLARING',
    'POLLING',
    'POLLING',
    'BOOKS_DONE',
  ])
  expect(harness.events[harness.events.length - 1]).toEqual(DONE_EVENT(true))
  expect(
    harness
      .urls()
      .filter((url) => url.includes('QEstLibro'))
      .map((url) => /year=(\d+)/.exec(url)![1]),
  ).toEqual(['2026', '2025'])
})

/** The kind of book and the notification folio on the cover of each book sent, in the order they were sent. */
const coversSent = (harness: { readonly fake: { readonly requests: readonly RecordedRequest[] } }) =>
  sentBooks(harness).map((request) => {
    const xml = uploadedXml(request)
    return [/<TipoLibro>(\w+)</.exec(xml)?.[1], /<FolioNotificacion>(\d+)</.exec(xml)?.[1]]
  })
const happyRoutes = (): FakeRoute[] => [
  ...EMPTY_HISTORY,
  entry,
  avance2([rowsPage(), booksForm(), KEPT, ALL_APPROVED]),
  post('pe_avance3', DECLARATION_ANSWERS.success),
  fourReceipts(),
  estUpAlways('LSO'),
]

// History with 2026-10 held, then every row empty twice: a round of adjustments in 2026-11, then totals in 2026-09.
const everyRowEmptyRoutes = (): FakeRoute[] => [
  ...history(
    bookHistoryPage([['2026-10', 'COMPRA', 'Recibido', 'LIBRO', 'MENSUAL', 'a']]),
    bookHistoryPage([]),
    bookHistoryPage([]),
  ),
  entry,
  avance2([
    rowsPage(),
    booksForm(),
    booksForm(),
    booksForm(),
    booksForm(),
    booksForm(),
    booksForm({ purchaseBook: '201', salesBook: '202', guideBook: '203', exemptPurchaseBook: '204' }),
  ]),
  post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 3)),
  uploads(...[101, 102, 103, 104, 111, 112, 113, 114, 201, 202, 203, 204].map((id) => reception(String(id)))),
  estUpAlways('EPR'),
]

test('each book of the test set goes as a special book whose notification folio is the attention number of its own set', async () => {
  const harness = await certificationHarness(happyRoutes())
  const result = await runBooks(harness.deps, booksState())
  // Sent in the order purchase, sales, guide, exempt purchase.
  expect(coversSent(harness)).toEqual([
    ['ESPECIAL', ATTENTION],
    ['ESPECIAL', SALES_BOOK_ATTENTION],
    ['ESPECIAL', GUIDE_BOOK_ATTENTION],
    ['ESPECIAL', ATTENTION],
  ])
  expect(harness.warnings()).toEqual([])
  // The totals kept for an adjustment name the notification of the book they were sent with.
  expect(result.state.books.accumulated['2026-11'].notificationFolio).toEqual({
    purchase: Number(ATTENTION),
    sale: Number(SALES_BOOK_ATTENTION),
  })
})

test('monthlyBooks sends the books as before: the sales and purchase books monthly, the guide book with folio 3', async () => {
  const harness = await certificationHarness(happyRoutes())
  const result = await runBooks(harness.deps, booksState(), { monthlyBooks: true })
  expect(result.state.books.accumulated['2026-11']).not.toHaveProperty('notificationFolio')
  expect(coversSent(harness)).toEqual([
    ['MENSUAL', undefined],
    ['MENSUAL', undefined],
    ['ESPECIAL', '3'],
    ['MENSUAL', undefined],
  ])
})

test('a plan stored without the sales-book and guide-book sets reads them again from the text the state keeps; without the text those books go as before, and the run says so', async () => {
  const { salesBook, guideBook, ...older } = plan
  void salesBook
  void guideBook
  const reread = await certificationHarness(happyRoutes())
  await runBooks(reread.deps, booksState({ plan: older, setText: FULL_SET_TEXT }))
  expect(coversSent(reread).map(([, folio]) => folio)).toEqual([
    ATTENTION,
    SALES_BOOK_ATTENTION,
    GUIDE_BOOK_ATTENTION,
    ATTENTION,
  ])
  const textless = await certificationHarness(happyRoutes())
  await runBooks(textless.deps, booksState({ plan: older }))
  expect(coversSent(textless)).toEqual([
    ['ESPECIAL', ATTENTION],
    ['MENSUAL', undefined],
    ['ESPECIAL', '3'],
    ['ESPECIAL', ATTENTION],
  ])
  expect(textless.warnedWith('certification book sent without the attention number of its set')).toEqual([
    { book: 'salesBook' },
    { book: 'guideBook' },
  ])
})

test('an attention number the cover cannot carry sends the book as before, and the run says it was read and cannot be written; leading zeros are dropped', async () => {
  for (const unwritable of ['0', '12345678901', '99999999999999999999']) {
    const harness = await certificationHarness(happyRoutes())
    const odd = {
      ...plan,
      salesBook: { kind: 'salesBook' as const, attentionNumber: unwritable },
      guideBook: { kind: 'guideBook' as const, attentionNumber: unwritable },
    }
    const result = await runBooks(harness.deps, booksState({ plan: odd }))
    expect(result.outcome).toBe('approved')
    expect(coversSent(harness)).toEqual([
      ['ESPECIAL', ATTENTION],
      ['MENSUAL', undefined],
      ['ESPECIAL', '3'],
      ['ESPECIAL', ATTENTION],
    ])
    expect(
      harness.warnedWith('certification book attention number read but not writable as its notification folio'),
    ).toEqual([{ book: 'salesBook' }, { book: 'guideBook' }])
  }
  const padded = await certificationHarness(happyRoutes())
  await runBooks(
    padded.deps,
    booksState({ plan: { ...plan, salesBook: { kind: 'salesBook', attentionNumber: '0002410012' } } }),
  )
  expect(coversSent(padded)[1]).toEqual(['ESPECIAL', '2410012'])
  expect(padded.warnings()).toEqual([])
})

test('a book with no number is said once in a run, however many times it is sent', async () => {
  const { salesBook, guideBook, ...older } = plan
  void salesBook
  void guideBook
  const harness = await certificationHarness(everyRowEmptyRoutes())
  await runBooks(harness.deps, booksState({ plan: older }))
  expect(sentBooks(harness)).toHaveLength(12)
  expect(harness.warnedWith('certification book sent without the attention number of its set')).toEqual([
    { book: 'salesBook' },
    { book: 'guideBook' },
  ])
})

test('monthlyBooks holds on every book the run sends again: as an adjustment, in the next free period, and the held purchase book', async () => {
  const retried = await certificationHarness(everyRowEmptyRoutes())
  await runBooks(retried.deps, booksState(), { monthlyBooks: true })
  const monthly = [
    ['MENSUAL', undefined],
    ['MENSUAL', undefined],
    ['ESPECIAL', '3'],
    ['MENSUAL', undefined],
  ]
  // The round of adjustments in 2026-11 and the totals in 2026-09.
  expect(coversSent(retried)).toEqual([...monthly, ...monthly, ...monthly])
  const held = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), KEPT]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads(CVC_REFUSAL, ...[101, 102, 103, 104].map((id) => reception(String(id)))),
    estUpAlways('EPR'),
  ])
  await runBooks(held.deps, booksState(), { monthlyBooks: true })
  expect(uploadedXml(sentBooks(held)[1])).toContain('<TipoEnvio>AJUSTE')
  expect(coversSent(held)).toEqual([['MENSUAL', undefined], ...monthly])
})

test('totals kept for a book of another kind are not carried: a special book held by the SII adjusts without the totals of a monthly one', async () => {
  // A state stored before books went special: every sales and purchase book was monthly, so its totals name no folio.
  const stale = (patch: Partial<CertificationState> = {}) =>
    booksState({
      books: {
        occupiedPeriods: [],
        adjustmentTried: [],
        results: {},
        accumulated: {
          '2026-11': {
            purchase: [
              { type: 45, documentCount: 7, exemptAmount: 0, netAmount: 1000, vatAmount: 190, totalAmount: 1190 },
            ],
          },
        },
      },
      ...patch,
    })
  const routes = () => [
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), KEPT]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads(CVC_REFUSAL, ...[101, 102, 103, 104].map((id) => reception(String(id)))),
    estUpAlways('EPR'),
  ]
  const special = await certificationHarness(routes())
  await runBooks(special.deps, stale())
  const adjustment = uploadedXml(sentBooks(special)[1])
  expect(adjustment).toContain('<TipoEnvio>AJUSTE')
  expect(adjustment).toContain('<TipoLibro>ESPECIAL')
  expect(adjustment).not.toContain('<TpoDoc>45</TpoDoc>')
  // A monthly book still carries the totals of the monthly one before it.
  const monthly = await certificationHarness(routes())
  await runBooks(monthly.deps, stale(), { monthlyBooks: true })
  expect(uploadedXml(sentBooks(monthly)[1])).toContain('<TpoDoc>45</TpoDoc>')
  // Totals kept for a special book of the same notification carry into its adjustment.
  const same = await certificationHarness(routes())
  const earlier = stale()
  await runBooks(
    same.deps,
    stale({
      books: {
        ...earlier.books,
        accumulated: {
          '2026-11': { ...earlier.books.accumulated['2026-11'], notificationFolio: { purchase: Number(ATTENTION) } },
        },
      },
    }),
  )
  expect(uploadedXml(sentBooks(same)[1])).toContain('<TpoDoc>45</TpoDoc>')
})

test('beforeUpload is handed every book before it is sent, and a book it refuses is left as a failed one', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), KEPT, ALL_APPROVED]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads(reception('101'), reception('103')),
    estUpAlways('LSO'),
  ])
  const seen: string[] = []
  const beforeUpload = (upload: { kind: string; name: string; xml: string }): void => {
    seen.push(`${upload.kind} ${upload.name} ${/<(LibroCompraVenta|LibroGuia)[ >]/.exec(upload.xml)?.[1]}`)
    if (upload.name === 'salesBook')
      throw new DteError('SCHEMA_INVALID', { kind: upload.kind, name: upload.name, issues })
    if (upload.name === 'exemptPurchaseBook') throw new Error('not a check of the library')
  }
  const issues = [{ message: 'Element TotMntTotal: not valid', line: 9 }]
  const result = await runBooks({ ...harness.deps, beforeUpload }, booksState())
  expect(seen).toEqual([
    'book purchaseBook LibroCompraVenta',
    'book salesBook LibroCompraVenta',
    'book guideBook LibroGuia',
    'book exemptPurchaseBook LibroCompraVenta',
  ])
  // The sales and the exempt purchase books never left: two uploads, their errors among the events, and no result
  // kept for them.
  expect(harness.urls().filter((url) => url === UPLOAD)).toHaveLength(2)
  expect(harness.events).toContainEqual({ step: 'BOOK_ERROR', book: 'salesBook', error: expect.any(String) })
  expect(harness.events).toContainEqual({
    step: 'BOOK_ERROR',
    book: 'exemptPurchaseBook',
    error: 'not a check of the library',
  })
  expect(Object.keys(result.state.books.results).sort()).toEqual(['guideBook', 'purchaseBook'])
  expect(await harness.store.listArtefacts()).toContain('libro-ventas.xml')
  // What the check said against the book reaches the caller, details and all, through the portal client's logger; an
  // error that is not the library's has no details to give.
  expect(harness.warnedWith('certification book refused before upload')).toEqual([
    { book: 'salesBook', code: 'SCHEMA_INVALID', details: { kind: 'book', name: 'salesBook', issues } },
  ])
})

// What gives a book of the run a warning: a supplier document entered twice in a purchase book (validation 20), and a
// kept case of the basic set whose VAT is not the rate of its net amount (validation 32). The guide book has none. The
// purchase book enters two documents twice, so it carries two warnings.
const entered = (key: 'purchaseBook' | 'exemptPurchaseBook') => {
  const documents = plan[key]!.documents
  return {
    ...plan[key]!,
    documents: [...documents, ...(key === 'purchaseBook' ? [0, 2] : [0]).map((i) => documents[i])],
  }
}
const enteredTwice = {
  ...plan,
  purchaseBook: entered('purchaseBook'),
  exemptPurchaseBook: entered('exemptPurchaseBook'),
}
const offVat = {
  ...sets,
  basic: {
    ...sets.basic,
    cases: [{ ...basicCases[0], totals: { netAmount: 1000, vatAmount: 200, totalAmount: 1200 } }, basicCases[1]],
  },
}
const PURCHASE_WARNINGS: readonly BookWarning[] = [
  { validation: 20, field: 'entries[6].folio' },
  { validation: 20, field: 'entries[7].folio' },
]
const EXEMPT_WARNINGS: readonly BookWarning[] = [{ validation: 20, field: 'entries[5].folio' }]
const SALES_WARNINGS: readonly BookWarning[] = [{ validation: 32, field: 'entries[0].vatAmount' }]
const warned = (harness: { readonly events: readonly { readonly step: string }[] }) =>
  harness.events.filter((event) => event.step === 'BOOK_WARNINGS')
const warningsOf = (state: CertificationState) =>
  Object.fromEntries(Object.entries(state.books.results).map(([key, sent]) => [key, sent.warnings]))

test('a book tells its warnings when it is built and keeps them on its result; one without carries none, and none stops the run', async () => {
  const harness = await certificationHarness(happyRoutes())
  // Each book's warnings are told once its artefact is kept, so the lines they name can be read in it.
  const written: string[] = []
  const store = {
    ...harness.store,
    writeArtefact: async (name: string, content: string): Promise<void> => {
      await harness.store.writeArtefact(name, content)
      written.push(name)
    },
  }
  const keptWhenTold: string[] = []
  const onProgress = (event: { readonly step: string }): void => {
    harness.deps.onProgress?.(event as Parameters<NonNullable<typeof harness.deps.onProgress>>[0])
    if (event.step === 'BOOK_WARNINGS') keptWhenTold.push(written[written.length - 1])
  }
  const result = await runBooks(
    { ...harness.deps, store, onProgress },
    booksState({ plan: enteredTwice, sets: offVat }),
  )
  expect(keptWhenTold).toEqual(['libro-compras.xml', 'libro-ventas.xml', 'libro-compras-exentos.xml'])
  expect(result.outcome).toBe('approved')
  expect(sentBooks(harness)).toHaveLength(4)
  // Each warning event comes between the book's sending and its track id; the guide book tells none.
  expect(harness.steps().slice(0, 12)).toEqual([
    'BOOKS_START',
    'BOOK_SENDING',
    'BOOK_WARNINGS',
    'BOOK_OK',
    'BOOK_SENDING',
    'BOOK_WARNINGS',
    'BOOK_OK',
    'BOOK_SENDING',
    'BOOK_OK',
    'BOOK_SENDING',
    'BOOK_WARNINGS',
    'BOOK_OK',
  ])
  expect(warned(harness)).toEqual([
    { step: 'BOOK_WARNINGS', book: 'purchaseBook', warnings: PURCHASE_WARNINGS },
    { step: 'BOOK_WARNINGS', book: 'salesBook', warnings: SALES_WARNINGS },
    { step: 'BOOK_WARNINGS', book: 'exemptPurchaseBook', warnings: EXEMPT_WARNINGS },
  ])
  // The result of a book keeps them as the book gives them, through the approval, in the state saved.
  expect(result.state.books.results.purchaseBook).toEqual({
    trackId: '101',
    date: TODAY,
    sentAt: '2026-11-15T18:30:00.000Z',
    period: '2026-11',
    submission: 'total',
    approved: true,
    warnings: PURCHASE_WARNINGS,
  })
  expect(warningsOf(result.state)).toEqual({
    purchaseBook: PURCHASE_WARNINGS,
    salesBook: SALES_WARNINGS,
    guideBook: undefined,
    exemptPurchaseBook: EXEMPT_WARNINGS,
  })
  expect(result.state.books.results.guideBook).not.toHaveProperty('warnings')
  expect(await harness.store.load()).toEqual(result.state)
  // They are not said in the portal client's logger.
  expect(harness.warnings()).toEqual([])
  // One side with warnings and the other without: each book carries its own.
  const purchaseOnly = await certificationHarness(happyRoutes())
  const one = await runBooks(purchaseOnly.deps, booksState({ plan: enteredTwice }))
  expect(warned(purchaseOnly).map((event) => (event as { book?: string }).book)).toEqual([
    'purchaseBook',
    'exemptPurchaseBook',
  ])
  expect(one.state.books.results.salesBook).not.toHaveProperty('warnings')
  const salesOnly = await certificationHarness(happyRoutes())
  const other = await runBooks(salesOnly.deps, booksState({ sets: offVat }))
  expect(warned(salesOnly)).toEqual([{ step: 'BOOK_WARNINGS', book: 'salesBook', warnings: SALES_WARNINGS }])
  expect(other.state.books.results.purchaseBook).not.toHaveProperty('warnings')
  // Books without warnings tell nothing and keep no key.
  const plain = await certificationHarness(happyRoutes())
  const clean = await runBooks(plain.deps, booksState())
  expect(warned(plain)).toEqual([])
  for (const sent of Object.values(clean.state.books.results)) expect(sent).not.toHaveProperty('warnings')
})

test('a book sent again tells its warnings at each build and keeps those of the book it sent last: a held purchase book, an adjustment, a total in the next free period', async () => {
  const held = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), KEPT]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads(CVC_REFUSAL, ...[101, 102, 103, 104].map((id) => reception(String(id)))),
    estUpAlways('EPR'),
  ])
  const adjusted = await runBooks(held.deps, booksState({ plan: enteredTwice }))
  // The total the SII holds already is built and told; the adjustment that goes in its place is built and told again.
  expect(held.steps().slice(0, 6)).toEqual([
    'BOOKS_START',
    'BOOK_SENDING',
    'BOOK_WARNINGS',
    'BOOK_SENDING',
    'BOOK_WARNINGS',
    'BOOK_OK',
  ])
  expect(warned(held).slice(0, 2)).toEqual([
    { step: 'BOOK_WARNINGS', book: 'purchaseBook', warnings: PURCHASE_WARNINGS },
    { step: 'BOOK_WARNINGS', book: 'purchaseBook', warnings: PURCHASE_WARNINGS },
  ])
  expect(adjusted.state.books.results.purchaseBook).toMatchObject({
    trackId: '101',
    submission: 'adjustment',
    warnings: PURCHASE_WARNINGS,
  })
  // Every row empty: the sales book goes as a total, as an adjustment in the same period and as a total in 2026-09.
  const retried = await certificationHarness(everyRowEmptyRoutes())
  const result = await runBooks(retried.deps, booksState({ sets: offVat }))
  expect(warned(retried)).toEqual(repeat({ step: 'BOOK_WARNINGS', book: 'salesBook', warnings: SALES_WARNINGS }, 3))
  expect(result.state.books.results.salesBook).toMatchObject({
    trackId: '202',
    period: '2026-09',
    submission: 'total',
    warnings: SALES_WARNINGS,
  })
  expect(result.state.books.results.purchaseBook).not.toHaveProperty('warnings')
})

test('a book that fails, or that the SII refuses or rejects, leaves the state with its warnings; they were told when it was built', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), KEPT, ALL_APPROVED]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads(reception('101'), reception('103')),
    estUpAlways('LSO'),
  ])
  const beforeUpload = (upload: { readonly name: string }): void => {
    if (upload.name === 'salesBook' || upload.name === 'exemptPurchaseBook') throw new Error('refused by the check')
  }
  const refused = await runBooks({ ...harness.deps, beforeUpload }, booksState({ plan: enteredTwice, sets: offVat }))
  expect(harness.steps().slice(4, 7)).toEqual(['BOOK_SENDING', 'BOOK_WARNINGS', 'BOOK_ERROR'])
  expect(warned(harness).map((event) => (event as { book?: string }).book)).toEqual([
    'purchaseBook',
    'salesBook',
    'exemptPurchaseBook',
  ])
  expect(warningsOf(refused.state)).toEqual({ purchaseBook: PURCHASE_WARNINGS, guideBook: undefined })
  // The SII refuses the purchase book for its schema and rejects the sales book sent again: both leave the results.
  const rejected = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      rowsPage(),
      booksForm(),
      booksForm(),
      booksForm(),
      booksForm({ guideBook: '113', exemptPurchaseBook: '114' }),
    ]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(...[101, 102, 103, 104, 112, 113, 114].map((id) => reception(String(id)))),
    estUpBy({ '101': 'LRS', '112': 'LNC' }),
  ])
  const left = await runBooks(rejected.deps, booksState({ plan: enteredTwice, sets: offVat }))
  expect(left.state.diagnosis?.['101']).toMatchObject({ code: 'LRS' })
  expect(left.state.diagnosis?.['112']).toMatchObject({ code: 'LNC' })
  expect(left.state.books.results).not.toHaveProperty('purchaseBook')
  // The sales book the SOAP status rejected left with its warnings; the portal then shows it approved, and it is
  // recorded so, as a book this run did not send is: with no track id and no warnings.
  expect(left.state.books.results.salesBook).toEqual({
    trackId: null,
    date: null,
    sentAt: null,
    period: '2026-11',
    submission: 'total',
    approved: true,
  })
  expect(left.state.books.results.exemptPurchaseBook).toMatchObject({ trackId: '114', warnings: EXEMPT_WARNINGS })
})

test('a book the portal shows approved is skipped unbuilt and carries no warnings, whatever an earlier run kept for it; the books sent again are built and told anew', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage({ purchaseBook: 'REVISADO CONFORME' }), booksForm(), KEPT]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads(reception('102'), reception('103'), reception('104')),
    estUpAlways('EPR'),
  ])
  // A state an earlier run left at the books, with the warnings of the books it sent.
  const earlier = { trackId: '9', date: TODAY, sentAt: 'x', period: '2026-10', submission: 'total' as const }
  const resumed = booksState({
    plan: enteredTwice,
    sets: offVat,
    books: {
      occupiedPeriods: [],
      adjustmentTried: [],
      accumulated: {},
      results: {
        purchaseBook: { ...earlier, warnings: PURCHASE_WARNINGS },
        salesBook: { ...earlier, warnings: [{ validation: 28, field: 'entries[1].netAmount' }] },
      },
    },
  })
  const result = await runBooks(harness.deps, resumed)
  expect(harness.steps()).toContain('BOOK_SKIPPED')
  expect(warned(harness).map((event) => (event as { book?: string }).book)).toEqual(['salesBook', 'exemptPurchaseBook'])
  expect(result.state.books.results.purchaseBook).toEqual({
    trackId: null,
    date: null,
    sentAt: null,
    period: '2026-11',
    submission: 'total',
    approved: true,
  })
  expect(result.state.books.results.salesBook).toMatchObject({ trackId: '102', warnings: SALES_WARNINGS })
})

test('a book the portal shows approved is skipped; without an exempt plan there are three books; with every book approved nothing is sent', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage({ salesBook: 'REVISADO CONFORME' }), booksForm(), KEPT]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads(reception('101'), reception('103')),
    estUpAlways('EPR'),
  ])
  const { exemptPurchaseBook, ...rest } = plan
  void exemptPurchaseBook
  const result = await runBooks(harness.deps, booksState({ plan: rest }))
  expect(result.outcome).toBe('approved')
  expect(Object.keys(result.state.books.results).sort()).toEqual(['guideBook', 'purchaseBook', 'salesBook'])
  expect(result.state.books.results.salesBook).toEqual({
    trackId: null,
    date: null,
    sentAt: null,
    period: '2026-11',
    submission: 'total',
    approved: true,
  })
  expect(harness.steps().filter((step) => step === 'BOOK_SKIPPED')).toHaveLength(1)
  expect(harness.sleeps).toEqual([15000, 10000, 15000])
  const done = await certificationHarness([
    ...history(
      bookHistoryPage([['2026-11', 'COMPRA', 'Recibido', 'LIBRO', 'MENSUAL', 'a']]),
      new Error('socket hang up'),
      bookHistoryPage([]),
      bookHistoryPage([]),
    ),
    entry,
    avance2([ALL_APPROVED]),
  ])
  // A state that still carries the books of an earlier run: the portal tells what stands, not the state.
  const earlier = booksState()
  const finished = await runBooks(
    done.deps,
    booksState({
      books: {
        ...earlier.books,
        period: '2026-05',
        occupiedPeriods: ['2026-05'],
        adjustmentTried: ['2026-05'],
        results: { guideBook: { trackId: '7', date: TODAY, sentAt: 'x', period: '2026-05', submission: 'total' } },
      },
    }),
  )
  expect(finished).toMatchObject({ outcome: 'approved' })
  expect(finished.state.books).toMatchObject({ period: '2026-10', occupiedPeriods: ['2026-11'], adjustmentTried: [] })
  expect(finished.state.books.results.guideBook).toMatchObject({ trackId: null, approved: true })
  expect(sentBooks(done)).toEqual([])
  // Nothing has a track id but the sets, and they are declared again; the page that answers is no form.
  expect(finished.state.lastDeclaration).toMatchObject({ scope: 'books', outcome: 'declined' })
  expect(done.sleeps).toEqual([15000, 10000])
  expect(
    done
      .urls()
      .filter((url) => url.includes('QEstLibro'))
      .map((url) => /year=(\d+)/.exec(url)![1]),
  ).toEqual(['2026', '2025', '2024'])
  expect(done.warnings()).toContain('certification book history failed')
})

test('a book that cannot be built or that the SII refuses leaves the phase incomplete', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage()]),
    uploads(reception('102'), reception('104')),
  ])
  const { guide, ...basicOnly } = sets
  void guide
  const { purchaseBook, ...noPurchasePlan } = plan
  void purchaseBook
  const result = await runBooks(
    harness.deps,
    booksState({ sets: basicOnly, plan: noPurchasePlan, setReadDate: '2026-09-30' }),
  )
  expect(result).toMatchObject({ outcome: 'incomplete', detail: 'purchaseBook, guideBook' })
  expect(harness.steps().filter((step) => step === 'BOOK_ERROR')).toHaveLength(2)
  expect(result.state.books.results.purchaseBook).toBeUndefined()
  // The exempt purchase book of the set dates the period.
  expect(result.state.books.period).toBe('2026-09')
  expect(harness.events[harness.events.length - 1]).toEqual(DONE_EVENT(false))
  const refused = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage()]),
    uploads(reception('101'), reception('104')),
  ])
  const noSets = await runBooks(refused.deps, booksState({ sets: {} }))
  expect(noSets).toMatchObject({ outcome: 'incomplete', detail: 'salesBook, guideBook' })
  expect(noSets.state.books.period).toBe('2026-11')
  // A set that brought no purchase book dates nothing: the current UTC month.
  const { exemptPurchaseBook, ...noBooksPlan } = noPurchasePlan
  void exemptPurchaseBook
  const undated = await certificationHarness([...EMPTY_HISTORY, entry, avance2([rowsPage()]), fourReceipts()])
  const fallback = await runBooks(undated.deps, booksState({ plan: noBooksPlan, setReadDate: '2026-09-30' }))
  expect(fallback).toMatchObject({ outcome: 'incomplete', detail: 'purchaseBook' })
  expect(fallback.state.books.period).toBe('2026-11')
})

test('a purchase book the SII already holds goes again as an adjustment, once', async () => {
  for (const held of [CVC_REFUSAL, DUPLICATE_WITHOUT_TRACK_ID]) {
    const harness = await certificationHarness([
      ...EMPTY_HISTORY,
      entry,
      avance2([rowsPage(), booksForm(), KEPT]),
      post('pe_avance3', DECLARATION_ANSWERS.success),
      uploads(held, ...[101, 102, 103, 104].map((id) => reception(String(id)))),
      estUpAlways('EPR'),
    ])
    const result = await runBooks(harness.deps, booksState())
    expect(result.outcome).toBe('approved')
    expect(result.state.books.results.purchaseBook).toMatchObject({ trackId: '101', submission: 'adjustment' })
    const sent = sentBooks(harness)
    expect(sent).toHaveLength(5)
    expect(uploadedXml(sent[0])).toContain('<TipoEnvio>TOTAL')
    expect(uploadedXml(sent[1])).toContain('<TipoEnvio>AJUSTE')
    expect(result.state.books.accumulated['2026-11'].purchase).toBeUndefined()
    expect(result.state.books.accumulated['2026-11'].sale).toBeDefined()
    expect(harness.steps().filter((step) => step === 'BOOK_SENDING')).toHaveLength(5)
    expect(harness.steps()).not.toContain('BOOK_ERROR')
  }
  // The adjustment is refused too: the book is not sent a third time.
  const twice = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage()]),
    uploads(CVC_REFUSAL, CVC_REFUSAL, ...[102, 103, 104].map((id) => reception(String(id)))),
  ])
  expect(await runBooks(twice.deps, booksState())).toMatchObject({ outcome: 'incomplete', detail: 'purchaseBook' })
  expect(sentBooks(twice)).toHaveLength(5)
})

test('a purchase book refused for anything but being held already is not sent again', async () => {
  const refusals: readonly FakeReply[] = [
    SCHEMA_REFUSAL,
    { status: 500, body: 'down' },
    { body: siiFixture('reception-ok.xml').replace('<STATUS>0', '<STATUS>3') },
    new Error('socket hang up'),
  ]
  for (const refusal of refusals) {
    const harness = await certificationHarness([
      ...EMPTY_HISTORY,
      entry,
      avance2([rowsPage()]),
      uploads(refusal, ...[102, 103, 104].map((id) => reception(String(id)))),
    ])
    const result = await runBooks(harness.deps, booksState())
    expect(result).toMatchObject({ outcome: 'incomplete', detail: 'purchaseBook' })
    expect(sentBooks(harness)).toHaveLength(4)
    expect(harness.steps().filter((step) => step === 'BOOK_ERROR')).toHaveLength(1)
  }
})

test('with the mandatory books approved and the exempt one refused, the sets are declared alone and the wait runs out', async () => {
  const exemptLeft = rowsPage({
    purchaseBook: 'REVISADO CONFORME',
    salesBook: 'REVISADO CONFORME',
    guideBook: 'REVISADO CONFORME',
  })
  const form = declarationFormPage([
    { label: 'SET BASICO', state: 'REVISADO CONFORME' },
    { label: 'SET GUIA DE DESPACHO', state: 'REVISADO CONFORME' },
    { label: 'LIBRO DE COMPRAS', state: 'REVISADO CONFORME' },
    { label: 'LIBRO DE VENTAS', state: 'REVISADO CONFORME' },
    { label: 'LIBRO DE GUIAS', state: 'REVISADO CONFORME' },
    { label: 'LIBRO DE COMPRAS PARA EXENTOS', index: 1 },
  ])
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([exemptLeft, form, form], () => exemptLeft),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads({ status: 500, body: 'down' }),
  ])
  const result = await runBooks(harness.deps, booksState())
  // The exempt book was never sent, so its row never leaves S01: nothing to send again when the wait runs out.
  expect(result).toMatchObject({ outcome: 'timedOut', detail: 'exemptPurchaseBook' })
  expect(harness.steps().filter((step) => step === 'BOOK_SKIPPED')).toHaveLength(3)
  expect(harness.posted('pe_avance3')).toHaveLength(1)
  expect(harness.sleeps).toEqual([15000, 10000, ...repeat(15000, 40)])
  expect(retries(harness)).toEqual([])
  expect(harness.events[harness.events.length - 1]).toEqual(DONE_EVENT(true))
  // With no set either there is nothing at all to declare.
  const nothing = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([exemptLeft]),
    uploads({ status: 500, body: 'down' }),
  ])
  const none = await runBooks(nothing.deps, booksState({ sets: {} }))
  expect(none).toMatchObject({ outcome: 'rejected', detail: 'No hay libros para declarar' })
  expect(nothing.sleeps).toEqual([15000])
  expect(nothing.posted('pe_avance3')).toEqual([])
})

test('every row empty: the books go again as adjustments in the same period, then in the next free one', async () => {
  const resent = booksForm({ purchaseBook: '201', salesBook: '202', guideBook: '203', exemptPurchaseBook: '204' })
  const harness = await certificationHarness([
    ...history(
      bookHistoryPage([['2026-10', 'COMPRA', 'Recibido', 'LIBRO', 'MENSUAL', 'a']]),
      bookHistoryPage([]),
      bookHistoryPage([]),
    ),
    entry,
    avance2([rowsPage(), booksForm(), booksForm(), booksForm(), booksForm(), booksForm(), resent]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 3)),
    uploads(...[101, 102, 103, 104, 111, 112, 113, 114, 201, 202, 203, 204].map((id) => reception(String(id)))),
    estUpAlways('EPR'),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(result.outcome).toBe('approved')
  expect(retries(harness)).toEqual([
    { step: 'BOOK_PERIOD_RETRY', period: '2026-11', attempt: 1 },
    { step: 'BOOK_PERIOD_RETRY', period: '2026-09', attempt: 2 },
  ])
  expect(result.state.books).toMatchObject({
    period: '2026-09',
    adjustmentTried: ['2026-11'],
    occupiedPeriods: ['2026-10', '2026-11'],
  })
  const sent = sentBooks(harness)
  expect(sent).toHaveLength(12)
  // Every book of the round goes as an adjustment: the guide book and the exempt purchase book too.
  expect(sent.slice(4, 8).every((request) => uploadedXml(request).includes('<TipoEnvio>AJUSTE'))).toBe(true)
  expect(uploadedXml(sent[8])).toContain('<TipoEnvio>TOTAL')
  expect(uploadedXml(sent[8])).toContain('<PeriodoTributario>2026-09')
  expect(Object.values(result.state.books.results).every((book) => book.period === '2026-09' && book.approved)).toBe(
    true,
  )
  expect(harness.steps().filter((step) => step === 'BOOKS_DECLARING')).toHaveLength(1)
})

test('every row empty with only the sales totals kept is still an adjustment; with none kept, the next free period at once', async () => {
  const resent = booksForm({ purchaseBook: '111', salesBook: '112', guideBook: '113', exemptPurchaseBook: '114' })
  const held = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), booksForm(), booksForm(), resent]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(CVC_REFUSAL, ...[101, 102, 103, 104, 111, 112, 113, 114].map((id) => reception(String(id)))),
    estUpAlways('EPR'),
  ])
  expect((await runBooks(held.deps, booksState())).outcome).toBe('approved')
  expect(retries(held)).toEqual([{ step: 'BOOK_PERIOD_RETRY', period: '2026-11', attempt: 1 }])
  expect(
    sentBooks(held)
      .slice(5)
      .every((request) => uploadedXml(request).includes('<PeriodoTributario>2026-11')),
  ).toBe(true)
  const twoApproved = rowsPage({ purchaseBook: 'REVISADO CONFORME', salesBook: 'REVISADO CONFORME' })
  const none = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      twoApproved,
      booksForm(),
      booksForm(),
      booksForm(),
      booksForm({ guideBook: '203', exemptPurchaseBook: '204' }),
    ]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(...[103, 104, 203, 204].map((id) => reception(String(id)))),
    estUpAlways('EPR'),
  ])
  const result = await runBooks(none.deps, booksState())
  expect(result.outcome).toBe('approved')
  expect(retries(none)).toEqual([{ step: 'BOOK_PERIOD_RETRY', period: '2026-10', attempt: 1 }])
  expect(result.state.books).toMatchObject({ period: '2026-10', occupiedPeriods: ['2026-11'], adjustmentTried: [] })
  expect(uploadedXml(sentBooks(none)[2])).toContain('<TipoEnvio>TOTAL')
})

test('a book the SOAP status rejects after a resend leaves the results and its period is occupied', async () => {
  const after = booksForm({ purchaseBook: '111', salesBook: '112', exemptPurchaseBook: '114' })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), booksForm(), booksForm(), after]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(...[101, 102, 103, 104, 111, 112, 113, 114].map((id) => reception(String(id)))),
    estUpBy({ '113': 'LNC' }),
  ])
  const result = await runBooks(harness.deps, booksState())
  // The portal shows the guide book approved all the same: it is recorded as approved, with no track id of this run.
  expect(result.outcome).toBe('approved')
  expect(retries(harness)).toEqual([{ step: 'BOOK_PERIOD_RETRY', period: '2026-11', attempt: 1 }])
  expect(result.state.books.occupiedPeriods).toEqual(['2026-11'])
  expect(result.state.diagnosis?.['113']).toMatchObject({ code: 'LNC', status: 'rejected' })
  expect(result.state.diagnosis?.['111']).toMatchObject({ code: 'EPR', status: 'accepted' })
  expect(result.state.books.results.guideBook).toEqual({
    trackId: null,
    date: null,
    sentAt: null,
    period: '2026-11',
    submission: 'total',
    approved: true,
  })
  // The second declaration leaves the rejected book out.
  expect(harness.posted('pe_avance3')[1]).toMatchObject({ NUM_ENV1: '111', NUM_ENV2: '112', NUM_ENV4: '114' })
  expect(harness.posted('pe_avance3')[1].NUM_ENV3).toBe('')
  expect(polls(harness)).toBe(3)
})

test('the SOAP cross-check of the wait ends it; the book goes as an adjustment, and in a free period when that declaration does not stand', async () => {
  const declared = rowsPage({
    purchaseBook: 'S21',
    salesBook: 'REVISADO CONFORME',
    guideBook: 'REVISADO CONFORME',
    exemptPurchaseBook: 'REVISADO CONFORME',
  })
  const seen: Record<string, number> = {}
  const soap: FakeRoute = {
    url: EST_UP_URL,
    method: 'POST',
    reply: (request: RecordedRequest) => {
      const id = /<TrackId>(\d+)/.exec(request.text)![1]
      seen[id] = (seen[id] ?? 0) + 1
      // The fourth answer about the purchase book never arrives: the cross-check lets it pass and asks again later.
      if (id === '101' && seen[id] === 4) return new Error('socket hang up')
      return estUp(id !== '101' ? 'EPR' : seen[id] > 4 ? 'LNC' : 'LSO', id)
    },
  }
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      rowsPage(),
      booksForm(),
      KEPT,
      // A page that does not even list the purchase book: it is neither approved nor refused.
      page('<table><tr><td><font>LIBRO DE VENTAS</font></td><td><b>REVISADO CONFORME</b></td></tr></table>'),
      declared,
      declared,
      declared,
      booksForm(),
      booksForm(),
      booksForm({ purchaseBook: '202', salesBook: '102', guideBook: '103', exemptPurchaseBook: '104' }),
    ]),
    post('pe_avance3', DECLARATION_ANSWERS.success, DECLARATION_ANSWERS.inconsistent, DECLARATION_ANSWERS.success),
    uploads(...[101, 102, 103, 104, 201, 202].map((id) => reception(String(id)))),
    soap,
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(result.outcome).toBe('approved')
  expect(result.state.diagnosis?.['101']).toMatchObject({ code: 'LNC', status: 'rejected' })
  expect(retries(harness)).toEqual([
    { step: 'BOOK_PERIOD_RETRY', period: '2026-11', attempt: 1 },
    { step: 'BOOK_PERIOD_RETRY', period: '2026-10', attempt: 2 },
  ])
  const sent = sentBooks(harness)
  expect(sent).toHaveLength(6)
  expect(uploadedXml(sent[4])).toContain('<TipoEnvio>AJUSTE')
  expect(uploadedXml(sent[5])).toContain('<TipoEnvio>TOTAL')
  expect(result.state.books.results.purchaseBook).toMatchObject({
    trackId: '202',
    period: '2026-10',
    submission: 'total',
    approved: true,
  })
  expect(result.state.books.occupiedPeriods).toEqual(['2026-11'])
  // One declaration poll each, four polls of the first wait, one of the last.
  expect(polls(harness)).toBe(3 + 4 + 1)
})

test('a refused book with no totals kept goes to the next free period; a declaration that then fails ends the search', async () => {
  const twoApproved = rowsPage({ purchaseBook: 'REVISADO CONFORME', salesBook: 'REVISADO CONFORME' })
  const guideClosed = rowsPage({
    purchaseBook: 'REVISADO CONFORME',
    salesBook: 'REVISADO CONFORME',
    guideBook: 'LNC',
    exemptPurchaseBook: 'REVISADO CONFORME',
  })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      twoApproved,
      booksForm(),
      booksForm({ guideBook: '103', exemptPurchaseBook: '104' }),
      guideClosed,
      booksForm(),
    ]),
    post('pe_avance3', DECLARATION_ANSWERS.success, DECLARATION_ANSWERS.inconsistent),
    uploads(reception('103'), reception('104'), { status: 500, body: 'down' }),
    estUpAlways('EPR'),
  ])
  const result = await runBooks(harness.deps, booksState({ setReadDate: '2026-09-30' }))
  expect(result).toMatchObject({ outcome: 'rejected', detail: 'FECHA DE ENVIO NO CORRESPONDE AL ENVIO 123' })
  expect(retries(harness)).toEqual([{ step: 'BOOK_PERIOD_RETRY', period: '2026-08', attempt: 1 }])
  const sent = sentBooks(harness)
  expect(uploadedXml(sent[0])).toContain('<PeriodoTributario>2026-09')
  expect(uploadedXml(sent[2])).toContain('<PeriodoTributario>2026-08')
  expect(uploadedXml(sent[2])).toContain('<TipoEnvio>TOTAL')
  // The resend could not be uploaded: the book leaves the results and no SOAP status is asked for it.
  expect(result.state.books.results.guideBook).toBeUndefined()
  expect(result.state.books.results.exemptPurchaseBook).toMatchObject({ trackId: '104', approved: true })
  expect(result.state.books).toMatchObject({ period: '2026-08', occupiedPeriods: ['2026-09'] })
  expect(harness.sleeps).toEqual([15000, 10000, 15000, 10000])
})

test('the period retries stop after 24 rounds of "every row empty"', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage()], () => booksForm()),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 25)),
    uploads(...repeat(reception('9'), 4 + 24 * 4)),
    estUpAlways('EPR'),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(result).toMatchObject({ outcome: 'rejected', detail: expect.stringMatching(/^notSaved: /) })
  // Each period is tried twice: an adjustment, then the next free period as a total submission.
  expect(retries(harness)).toHaveLength(24)
  expect(result.state.books.adjustmentTried).toHaveLength(12)
  expect(result.state.books.period).toBe('2025-11')
})

test('a status service that keeps failing: three rounds before the declaration, and after a resend each book is given up at its fifth failure', async () => {
  const thrown = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), KEPT, ALL_APPROVED]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    fourReceipts(),
    { url: EST_UP_URL, method: 'POST' as const, reply: () => new Error('socket hang up') },
  ])
  expect((await runBooks(thrown.deps, booksState())).outcome).toBe('approved')
  expect(thrown.warnings().filter((message) => message === 'certification book status failed')).toHaveLength(12)
  expect(thrown.sleeps).toEqual([15000, 15000, 15000, 15000, 10000, 15000])
  const unanswered = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      rowsPage(),
      booksForm(),
      booksForm(),
      booksForm(),
      booksForm({ purchaseBook: '111', salesBook: '112', guideBook: '113', exemptPurchaseBook: '114' }),
    ]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(...[101, 102, 103, 104, 111, 112, 113, 114].map((id) => reception(String(id)))),
    { url: EST_UP_URL, method: 'POST' as const, reply: () => ({ status: 500, body: 'down' }) },
  ])
  const result = await runBooks(unanswered.deps, booksState())
  expect(result.outcome).toBe('approved')
  expect(result.state.diagnosis).toEqual({})
  // 60 s before the declaration; after the resend 15 s and five rounds, the last one leaving no book to wait for.
  expect(unanswered.sleeps).toEqual([...repeat(15000, 4), 10000, ...repeat(15000, 5), 10000, 15000])
  expect(unanswered.urls().filter((url) => url === EST_UP_URL)).toHaveLength(3 * 4 + 5 * 4)
})

test('a declaration the portal does not take ends the phase as rejected, with the books sent', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm()]),
    post('pe_avance3', DECLARATION_ANSWERS.contentMismatch),
    fourReceipts(),
    estUpAlways('LSO'),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(result).toMatchObject({ outcome: 'rejected', detail: 'contentMismatch' })
  expect(harness.events[harness.events.length - 1]).toEqual(DONE_EVENT(true))
  expect(polls(harness)).toBe(1)
})

test('books the SOAP status rejected or the declaration named with content errors are not awaited: they go again', async () => {
  const code = 'LNC'
  const waitPage = rowsPage({ purchaseBook: 'EN REVISION', salesBook: 'REVISADO CONFORME', guideBook: 'S21' })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      rowsPage(),
      booksForm(),
      KEPT,
      waitPage,
      booksForm(),
      booksForm(),
      booksForm(),
      booksForm({ purchaseBook: '101', salesBook: '102', guideBook: '204', exemptPurchaseBook: '104' }),
    ]),
    post('pe_avance3', DECLARATION_ANSWERS.contentErrors, ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(...[101, 102, 103, 104, 203, 204].map((id) => reception(String(id)))),
    estUpBy({ '103': code }),
  ])
  const result = await runBooks(harness.deps, booksState())
  // Only the sales book is awaited. The guide book stands as closed whatever the page says and goes to a free
  // period; its declaration comes back with every row empty, so the next round moves on. The purchase books the
  // declaration named keep the state the page gives them, which is not one that is sent again.
  expect(retries(harness)).toEqual([
    { step: 'BOOK_PERIOD_RETRY', period: '2026-10', attempt: 1 },
    { step: 'BOOK_PERIOD_RETRY', period: '2026-09', attempt: 2 },
  ])
  const sent = sentBooks(harness)
  expect(sent.map((request) => request.parts.find((part) => part.fileName !== null)?.fileName)).toEqual([
    'LibroCV.xml',
    'LibroCV.xml',
    'LibroGuia.xml',
    'LibroCVExentos.xml',
    'LibroGuia.xml',
    'LibroGuia.xml',
  ])
  expect(uploadedXml(sent[5])).toContain('<PeriodoTributario>2026-09')
  expect(result).toMatchObject({ outcome: 'rejected', detail: 'purchaseBook, exemptPurchaseBook' })
  expect(result.state.books.results.guideBook).toMatchObject({ trackId: '204', period: '2026-09', approved: true })
  expect(result.state.diagnosis?.['103']).toMatchObject({ code, status: 'rejected' })
  expect(polls(harness)).toBe(3 + 1 + 1)
})

// `LRS` (the schema), `LRF` (the signature) and `LRC` (the cover) refuse what a book sent again would carry unchanged:
// its file, and on its cover the kind of book and the notification folio. Such a book is not sent again.
const REFUSED = 'certification book refused, not sent again'
const REFUSALS = ['LRS', 'LRF', 'LRC'] as const

test.each(REFUSALS)(
  'a special book the first status check finds refused (%s) is not sent again nor declared: it stops with its diagnosis and what to look at',
  async (code) => {
    const waitPage = rowsPage({ purchaseBook: 'EN REVISION', salesBook: 'REVISADO CONFORME', guideBook: 'S21' })
    const harness = await certificationHarness([
      ...EMPTY_HISTORY,
      entry,
      avance2([rowsPage(), booksForm(), KEPT, waitPage]),
      post('pe_avance3', DECLARATION_ANSWERS.contentErrors),
      uploads(...[101, 102, 103, 104].map((id) => reception(String(id)))),
      estUpBy({ '103': code }),
    ])
    const result = await runBooks(harness.deps, booksState())
    // The refused book went as a special book, and nothing a book sent again changes would change what was refused.
    expect(coversSent(harness)[2]).toEqual(['ESPECIAL', GUIDE_BOOK_ATTENTION])
    expect(retries(harness)).toEqual([])
    expect(sentBooks(harness)).toHaveLength(4)
    expect(result.state.books.occupiedPeriods).toEqual([])
    expect(result.state.diagnosis?.['103']).toMatchObject({ code, status: 'rejected' })
    expect(harness.warnedWith(REFUSED)).toEqual([
      { book: 'guideBook', trackId: '103', code, checks: uploadStatusChecks(code) },
    ])
    // It leaves the results at once, so no declaration names the track id the SII refused.
    expect(result.state.books.results.guideBook).toBeUndefined()
    expect(harness.posted('pe_avance3')[0]).toMatchObject({ NUM_ENV1: '101', NUM_ENV2: '102', NUM_ENV4: '104' })
    expect(harness.posted('pe_avance3')[0].NUM_ENV3).toBe('')
    expect(result).toMatchObject({ outcome: 'rejected', detail: 'purchaseBook, guideBook, exemptPurchaseBook' })
  },
)

test.each(REFUSALS)(
  'a special book the cross-check of the wait finds refused (%s) ends the wait and is not sent again',
  async (code) => {
    const declared = rowsPage({
      purchaseBook: 'S21',
      salesBook: 'REVISADO CONFORME',
      guideBook: 'REVISADO CONFORME',
      exemptPurchaseBook: 'REVISADO CONFORME',
    })
    const seen: Record<string, number> = {}
    const soap: FakeRoute = {
      url: EST_UP_URL,
      method: 'POST',
      reply: (request: RecordedRequest) => {
        const id = /<TrackId>(\d+)/.exec(request.text)![1]
        seen[id] = (seen[id] ?? 0) + 1
        return estUp(id !== '101' ? 'EPR' : seen[id] > 3 ? code : 'LSO', id)
      },
    }
    const harness = await certificationHarness([
      ...EMPTY_HISTORY,
      entry,
      avance2([rowsPage(), booksForm(), KEPT, declared, declared]),
      post('pe_avance3', DECLARATION_ANSWERS.success),
      uploads(...[101, 102, 103, 104].map((id) => reception(String(id)))),
      soap,
    ])
    const result = await runBooks(harness.deps, booksState())
    expect(coversSent(harness)[0]).toEqual(['ESPECIAL', ATTENTION])
    expect(result).toMatchObject({ outcome: 'rejected', detail: 'purchaseBook' })
    expect(result.state.diagnosis?.['101']).toMatchObject({ code, status: 'rejected' })
    expect(result.state.books.results.purchaseBook).toBeUndefined()
    expect(result.state.books.occupiedPeriods).toEqual([])
    expect(retries(harness)).toEqual([])
    expect(sentBooks(harness)).toHaveLength(4)
    expect(harness.warnedWith(REFUSED)).toEqual([
      { book: 'purchaseBook', trackId: '101', code, checks: uploadStatusChecks(code) },
    ])
    expect(polls(harness)).toBe(1 + 2)
    // The totals of the refused purchase book leave with it; the sales book, which the SII took, keeps its own.
    const accumulated = result.state.books.accumulated['2026-11']
    expect(accumulated).not.toHaveProperty('purchase')
    expect(accumulated.sale).toBeDefined()
    expect(accumulated.notificationFolio).toEqual({ sale: Number(SALES_BOOK_ATTENTION) })
  },
)

test.each(REFUSALS)(
  'a special book refused (%s) after a resend leaves the results, its period is not taken, and it goes no further',
  async (code) => {
    const after = booksForm({ purchaseBook: '111', salesBook: '112', exemptPurchaseBook: '114' })
    const harness = await certificationHarness([
      ...EMPTY_HISTORY,
      entry,
      avance2([rowsPage(), booksForm(), booksForm(), booksForm(), after]),
      post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
      uploads(...[101, 102, 103, 104, 111, 112, 113, 114].map((id) => reception(String(id)))),
      estUpBy({ '113': code }),
    ])
    const result = await runBooks(harness.deps, booksState())
    // The adjustment of the guide book is a special book too, with the same notification folio.
    expect(coversSent(harness)[6]).toEqual(['ESPECIAL', GUIDE_BOOK_ATTENTION])
    expect(uploadedXml(sentBooks(harness)[6])).toContain('<TipoEnvio>AJUSTE')
    expect(retries(harness)).toEqual([{ step: 'BOOK_PERIOD_RETRY', period: '2026-11', attempt: 1 }])
    expect(result.state.books.occupiedPeriods).toEqual([])
    expect(result.state.diagnosis?.['113']).toMatchObject({ code, status: 'rejected' })
    expect(harness.posted('pe_avance3')[1].NUM_ENV3).toBe('')
    expect(harness.warnedWith(REFUSED)).toEqual([
      { book: 'guideBook', trackId: '113', code, checks: uploadStatusChecks(code) },
    ])
  },
)

test.each(REFUSALS)(
  'with every book refused (%s) and every row empty, the run stops: no period is tried, none is taken',
  async (code) => {
    // The refused books leave the declaration; the basic set still has its row, and it comes back empty every time.
    const setRowEmpty = declarationFormPage([
      { label: 'SET BASICO', index: 1, value: '' },
      { label: 'SET GUIA DE DESPACHO', state: 'REVISADO CONFORME' },
      ...(Object.keys(BOOK_LABELS) as BookLabel[]).map(
        (key, index): DeclarationRowSpec => ({ label: BOOK_LABELS[key], index: index + 2, value: '' }),
      ),
    ])
    const harness = await certificationHarness([
      ...EMPTY_HISTORY,
      entry,
      avance2([rowsPage()], () => setRowEmpty),
      post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 30)),
      fourReceipts(),
      estUpAlways(code),
    ])
    const result = await runBooks(harness.deps, booksState())
    expect(retries(harness)).toEqual([])
    expect(harness.posted('pe_avance3')).toHaveLength(1)
    expect(result.state.lastDeclaration).toMatchObject({ outcome: 'allRejected' })
    expect(result.state.books).toMatchObject({ period: '2026-11', occupiedPeriods: [], results: {} })
    expect(sentBooks(harness)).toHaveLength(4)
    expect(harness.warnedWith(REFUSED)).toHaveLength(4)
    expect(result.outcome).toBe('rejected')
  },
)

test('a refused adjustment of the sales book leaves the totals of its total submission, which the SII took', async () => {
  const after = booksForm({ purchaseBook: '111', guideBook: '113', exemptPurchaseBook: '114' })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), booksForm(), booksForm(), after]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(...[101, 102, 103, 104, 111, 112, 113, 114].map((id) => reception(String(id)))),
    estUpBy({ '112': 'LRS' }),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(uploadedXml(sentBooks(harness)[5])).toContain('<TipoEnvio>AJUSTE')
  expect(result.state.diagnosis?.['112']).toMatchObject({ code: 'LRS', status: 'rejected' })
  expect(result.state.books.accumulated['2026-11']).toMatchObject({
    notificationFolio: { purchase: Number(ATTENTION), sale: Number(SALES_BOOK_ATTENTION) },
  })
  expect(result.state.books.accumulated['2026-11'].sale).toBeDefined()
})

test('every row empty decides on an adjustment from the books it sends: a refused monthly sales book carries none', async () => {
  const { salesBook, ...older } = plan
  void salesBook
  const resent = booksForm({ purchaseBook: '111', guideBook: '113', exemptPurchaseBook: '114' })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage(), booksForm(), booksForm(), booksForm(), resent]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(CVC_REFUSAL, ...[101, 102, 103, 104, 111, 113, 114].map((id) => reception(String(id)))),
    estUpBy({ '102': 'LRS' }),
  ])
  const result = await runBooks(harness.deps, booksState({ plan: older }))
  // A book with no attention number goes as a regular one, and is refused all the same.
  expect(coversSent(harness)[2]).toEqual(['MENSUAL', undefined])
  expect(result.state.diagnosis?.['102']).toMatchObject({ code: 'LRS', status: 'rejected' })
  expect(harness.warnedWith(REFUSED)).toHaveLength(1)
  // The sales book's totals are kept, but it is not sent again; the purchase book went as an adjustment and keeps
  // none, so the books sent again go as totals in the next free period.
  expect(retries(harness)).toEqual([{ step: 'BOOK_PERIOD_RETRY', period: '2026-10', attempt: 1 }])
  const sent = sentBooks(harness)
  expect(sent).toHaveLength(8)
  for (const request of sent.slice(5)) {
    expect(uploadedXml(request)).toContain('<TipoEnvio>TOTAL')
    expect(uploadedXml(request)).toContain('<PeriodoTributario>2026-10')
  }
  expect(result.state.books.occupiedPeriods).toEqual(['2026-11'])
  // The refused sales book was the only one whose totals 2026-11 kept: the period keeps none.
  expect(result.state.books.accumulated).not.toHaveProperty('2026-11')
})

test('a declaration that never stands is diagnosed: the envelope it names first, then the others as they are declared', async () => {
  const basicErrors = page('<table><tr><td>SET BASICO</td><td>ENVIO CON ERRORES O REPAROS</td></tr></table>')
  const partlyKept = booksForm({ purchaseBook: '101' })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([rowsPage()], () => partlyKept),
    post('pe_avance3', ...repeat(basicErrors, 10)),
    fourReceipts(),
    estUpAlways('EPR'),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(result.outcome).toBe('rejected')
  expect(harness.posted('pe_avance3')).toHaveLength(10)
  const asked = harness.fake.requests
    .filter((request) => request.url === EST_UP_URL)
    .map((request) => /<TrackId>(\d+)/.exec(request.text)![1])
  // The look before the declaration asks in the order the books were sent: purchases, sales, guides, exempt. The
  // diagnosis asks for the basic set the answer names, then for the rest as the declaration lists them: the other
  // set, then the sales book before the purchase book.
  expect(asked).toEqual(['101', '102', '103', '104', '11', '12', '102', '101', '103', '104'])
})

test('with every book left out of the wait there is no wait: the books named stand as closed and go again', async () => {
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      rowsPage(),
      booksForm(),
      KEPT,
      booksForm(),
      booksForm({ purchaseBook: '201', salesBook: '202', guideBook: '203', exemptPurchaseBook: '204' }),
    ]),
    post('pe_avance3', DECLARATION_ANSWERS.contentErrors, DECLARATION_ANSWERS.success),
    uploads(...[101, 102, 103, 104, 201, 202, 203, 204].map((id) => reception(String(id)))),
    estUpBy({ '102': 'RCH', '103': 'LNC' }),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(result.outcome).toBe('approved')
  expect(retries(harness)).toEqual([{ step: 'BOOK_PERIOD_RETRY', period: '2026-11', attempt: 1 }])
  const sent = sentBooks(harness)
  expect(sent).toHaveLength(8)
  expect(sent.slice(4).every((request) => uploadedXml(request).includes('<PeriodoTributario>2026-11'))).toBe(true)
  // 15 s and one round of SOAP, the declaration, the SOAP of the resend, the declaration, one poll of the wait.
  expect(harness.sleeps).toEqual([15000, 10000, 15000, 10000, 15000])
})

test('books left out of the first wait are awaited afterwards in the order they were closed: the rejected ones, then the named ones', async () => {
  const declared = rowsPage({ purchaseBook: 'S21', salesBook: 'S21', guideBook: 'S21', exemptPurchaseBook: 'S21' })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      rowsPage(),
      booksForm(),
      KEPT,
      booksForm(),
      booksForm({ purchaseBook: '201', salesBook: '202', guideBook: '203', exemptPurchaseBook: '204' }),
      declared,
      declared,
    ]),
    post('pe_avance3', DECLARATION_ANSWERS.contentErrors, DECLARATION_ANSWERS.success),
    uploads(...[101, 102, 103, 104, 201, 202, 203, 204].map((id) => reception(String(id)))),
    estUpBy({ '102': 'RCH', '103': 'LNC' }),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(result.outcome).toBe('approved')
  const asked = harness.fake.requests
    .filter((request) => request.url === EST_UP_URL)
    .map((request) => /<TrackId>(\d+)/.exec(request.text)![1])
  // No book is awaited at first, so no page gives an order: the sales and guide books the status rejected come first,
  // then the exempt and the purchase book as the declaration names them. The second poll asks in that order.
  expect(asked.slice(-4)).toEqual(['202', '203', '204', '201'])
})

test('with no book left to declare after a resend the search goes on to the next free period', async () => {
  const mandatory = {
    purchaseBook: 'REVISADO CONFORME',
    salesBook: 'REVISADO CONFORME',
    guideBook: 'REVISADO CONFORME',
  }
  const exemptForm = (value = ''): string =>
    declarationFormPage([
      { label: 'LIBRO DE COMPRAS', state: 'REVISADO CONFORME' },
      { label: 'LIBRO DE VENTAS', state: 'REVISADO CONFORME' },
      { label: 'LIBRO DE GUIAS', state: 'REVISADO CONFORME' },
      { label: 'LIBRO DE COMPRAS PARA EXENTOS', index: 1, value },
    ])
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      rowsPage(mandatory),
      exemptForm(),
      exemptForm('104'),
      rowsPage({ ...mandatory, exemptPurchaseBook: 'LRH' }),
      exemptForm(),
      exemptForm('206'),
    ]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 2)),
    uploads(reception('104'), reception('205'), reception('206')),
    estUpBy({ '205': 'LNC' }),
  ])
  const result = await runBooks(harness.deps, booksState({ sets: {} }))
  expect(result.outcome).toBe('approved')
  expect(retries(harness)).toEqual([
    { step: 'BOOK_PERIOD_RETRY', period: '2026-10', attempt: 1 },
    { step: 'BOOK_PERIOD_RETRY', period: '2026-09', attempt: 2 },
  ])
  // The period of the book the SOAP status rejected is occupied too.
  expect(result.state.books).toMatchObject({ period: '2026-09', occupiedPeriods: ['2026-11', '2026-10'] })
  expect(result.state.books.results.exemptPurchaseBook).toMatchObject({ trackId: '206', period: '2026-09' })
  expect(harness.posted('pe_avance3')).toHaveLength(2)
})

test('a page that cannot be read never stops the phase; a failure that is no portal answer does', async () => {
  const route = (...replies: readonly FakeReply[]): FakeRoute => ({
    url: `${MAULLIN}/pe_avance2`,
    method: 'POST',
    reply: [...replies],
  })
  const down: FakeReply = new DteError('TRANSPORT_FAILED', { reason: 'ECONNRESET' })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    route(down, { body: booksForm() }, { body: KEPT }, down, { body: ALL_APPROVED }),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    fourReceipts(),
    estUpAlways('EPR'),
  ])
  const result = await runBooks(harness.deps, booksState())
  // Without the first page no book counts as approved: every book is sent.
  expect(result.outcome).toBe('approved')
  expect(sentBooks(harness)).toHaveLength(4)
  expect(harness.warnings().filter((message) => message === 'certification book states failed')).toHaveLength(2)
  expect(harness.sleeps).toEqual([15000, 10000, 15000, 15000])
  expect(polls(harness)).toBe(1 + 2)
  const broken = await certificationHarness([...EMPTY_HISTORY, entry, route(new Error('boom'))])
  await expect(runBooks(broken.deps, booksState())).rejects.toThrow('boom')
})

test('a row is a book when its name holds the book name; it is sent again only under its exact name', async () => {
  const row = (name: string, state: string): string => `<tr><td><font>${name}</font></td><td><b>${state}</b></td></tr>`
  // The exempt row comes first and is not the purchase book's; the sales row carries more than its name.
  const first = page(
    `<table>${row('LIBRO DE COMPRAS PARA EXENTOS', 'REVISADO CONFORME')}${row('LIBRO DE COMPRAS', 'S01')}${row('LIBRO DE VENTAS (IECV)', 'S01')}${row('LIBRO DE GUIAS', 'REVISADO CONFORME')}</table>`,
  )
  const stuck = page(
    `<table>${row('LIBRO DE COMPRAS PARA EXENTOS', 'REVISADO CONFORME')}${row('LIBRO DE COMPRAS', 'S25')}${row('LIBRO DE VENTAS (IECV)', 'S21')}${row('LIBRO DE GUIAS', 'REVISADO CONFORME')}</table>`,
  )
  const form = declarationFormPage([
    { label: 'LIBRO DE COMPRAS', index: 1, value: '101' },
    { label: 'LIBRO DE VENTAS', index: 2, value: '102' },
  ])
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([first, form, form], () => stuck),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    uploads(reception('101'), reception('102')),
    estUpAlways('EPR'),
  ])
  const result = await runBooks(harness.deps, booksState())
  expect(harness.steps().filter((step) => step === 'BOOK_SKIPPED')).toHaveLength(2)
  expect(sentBooks(harness)).toHaveLength(2)
  // The sales book stays declared for the whole wait, and its row is not one the search knows by name.
  expect(result).toMatchObject({ outcome: 'timedOut', detail: 'salesBook' })
  expect(result.state.books.results.purchaseBook).toMatchObject({ trackId: '101', approved: true })
  expect(retries(harness)).toEqual([])
  expect(polls(harness)).toBe(1 + 40)
})

test('a failed row of a book this run does not send keeps the search going: it is awaited, in the order of the page, and declared again', async () => {
  const kept = (purchase: string): string => booksForm({ purchaseBook: purchase, salesBook: '102', guideBook: '103' })
  const conforming = { salesBook: 'REVISADO CONFORME', guideBook: 'REVISADO CONFORME' }
  const closed = rowsPage({ ...conforming, purchaseBook: 'LNC', exemptPurchaseBook: 'S21' })
  const exemptDeclared = rowsPage({ ...conforming, purchaseBook: 'REVISADO CONFORME', exemptPurchaseBook: 'S21' })
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([
      rowsPage({ exemptPurchaseBook: 'S21' }),
      booksForm(),
      kept('101'),
      closed,
      booksForm(),
      kept('201'),
      ...repeat(exemptDeclared, 40),
      booksForm(),
      kept('201'),
    ]),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 3)),
    uploads(...[101, 102, 103, 201].map((id) => reception(String(id)))),
    estUpAlways('EPR'),
  ])
  const { exemptPurchaseBook, ...rest } = plan
  void exemptPurchaseBook
  const result = await runBooks(harness.deps, booksState({ plan: rest }))
  expect(result.outcome).toBe('approved')
  // The closed purchase book goes again as an adjustment. The row of the exempt book, which this run does not send,
  // stands declared: it is awaited with the purchase book until the polls run out, and then alone, after a round that
  // moves the period, sends nothing and declares again.
  expect(retries(harness)).toEqual([
    { step: 'BOOK_PERIOD_RETRY', period: '2026-11', attempt: 1 },
    { step: 'BOOK_PERIOD_RETRY', period: '2026-10', attempt: 2 },
  ])
  expect(sentBooks(harness)).toHaveLength(4)
  expect(harness.posted('pe_avance3')).toHaveLength(3)
  expect(polls(harness)).toBe(3 + 1 + 40 + 1)
  expect(Object.keys(result.state.books.results).sort()).toEqual(['guideBook', 'purchaseBook', 'salesBook'])
})

test('the books a second wait looks at come in the order of the page, and so does the status asked for them', async () => {
  // The page lists the guide book before the sales book; both stand declared when the first wait ends.
  const row = (name: string, cell: string): string => `<tr><td><font>${name}</font></td><td>${cell}</td></tr>`
  const names = ['LIBRO DE COMPRAS', 'LIBRO DE GUIAS', 'LIBRO DE VENTAS']
  const rows = (...states: readonly string[]): string =>
    page(`<table>${names.map((name, index) => row(name, `<b>${states[index]}</b>`)).join('')}</table>`)
  const start = page(
    `<table>${names.map((name, index) => row(name, `<input type=hidden name="EST${index + 1}" value="S01">`)).join('')}</table>`,
  )
  const form = declarationFormPage(names.map((label, index) => ({ label, index: index + 1, value: '1' })))
  const stillDeclared = rows('S25', 'S21', 'S21')
  let guideAsked = 0
  const harness = await certificationHarness([
    ...EMPTY_HISTORY,
    entry,
    avance2([start, form, form, rows('LNC', 'S21', 'S21'), form, form, stillDeclared, stillDeclared, form, form], () =>
      rows('S25', 'S25', 'S25'),
    ),
    post('pe_avance3', ...repeat(DECLARATION_ANSWERS.success, 3)),
    uploads(...[101, 102, 103, 201, 202, 203, 302, 303].map((id) => reception(String(id)))),
    {
      url: EST_UP_URL,
      method: 'POST',
      // The guide book sent again is accepted when its resend is looked at, and rejected when the wait asks again.
      reply: (request: RecordedRequest) => {
        if (!request.text.includes('<TrackId>203')) return estUp('EPR')
        guideAsked += 1
        return estUp(guideAsked === 1 ? 'EPR' : 'RCH')
      },
    },
  ])
  const { exemptPurchaseBook, ...rest } = plan
  void exemptPurchaseBook
  const result = await runBooks(harness.deps, booksState({ plan: rest }))
  expect(result.outcome).toBe('approved')
  const asked = harness.fake.requests
    .filter((request) => request.url === EST_UP_URL)
    .map((request) => /<TrackId>(\d+)/.exec(request.text)![1])
  // Sent books are looked at in the order they are sent. At its second poll the second wait asks for the guide book
  // (203) before the sales book, as the page lists them, and that rejection ends the wait: the sales book (202) is
  // not asked for again. Both go once more, in a free period.
  expect(asked).toEqual(['101', '102', '103', '201', '202', '203', '203', '302', '303'])
  expect(retries(harness)).toEqual([
    { step: 'BOOK_PERIOD_RETRY', period: '2026-11', attempt: 1 },
    { step: 'BOOK_PERIOD_RETRY', period: '2026-10', attempt: 2 },
  ])
})

test('without a plan there is nothing to run', async () => {
  const harness = await certificationHarness([])
  expect((await failure(runBooks(harness.deps, stateWith()))).details).toEqual({ field: 'plan' })
})
