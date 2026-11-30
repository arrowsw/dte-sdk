import { unstable_listReceivedFeeReceipts } from '../../src/portal/fee-receipts'
import type { FakeReply, FakeRoute } from '../support/fake-sii'
import {
  FEE_MENU,
  FEE_REPORT,
  feeMenuPage,
  feeReportPage,
  feeRow,
  feeRows,
  type ReportOptions,
} from '../support/fee-receipt-pages'
import { ISSUER_RUT, RECEIVER_RUT } from '../support/fixtures'
import { failure, HERCULES, portalWith, signedIn, type PortalHarness } from '../support/portal'
import { AUTH_PAGE, page } from '../support/portal-pages'

const NOVEMBER = { period: '2026-11' }
const HTML = { 'Content-Type': 'text/html' }

const menuRoute = (reply: FakeReply | FakeReply[] = { headers: HTML, body: feeMenuPage() }): FakeRoute => ({
  url: FEE_MENU,
  method: 'GET',
  reply,
})

const reportReplies = (...pages: readonly ReportOptions[]): FakeRoute => ({
  url: FEE_REPORT,
  method: 'POST',
  reply: pages.map((options) => ({ headers: HTML, body: feeReportPage(options) })),
})

const reportRequests = (harness: PortalHarness): readonly string[] =>
  harness.fake.requests.filter((request) => request.url === FEE_REPORT).map((request) => request.text)

const FIRST_REQUEST =
  'rut_arrastre=76543210&dv_arrastre=3&pagina_solicitada=0&cbmesinformemensual=11&cbanoinformemensual=2026'

describe('one page', () => {
  test('the empty month: the menu, then the report of the taxpayer it names', async () => {
    const harness = await signedIn([menuRoute(), reportReplies({})])
    await expect(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)).resolves.toEqual({
      period: '2026-11',
      receiverRut: '76543210-3',
      receiverName: 'COMERCIAL ANDINA SPA',
      receipts: [],
    })
    expect(harness.urls()).toEqual([FEE_MENU, FEE_REPORT])
    expect(reportRequests(harness)).toEqual([FIRST_REQUEST])
    const post = harness.fake.requests[1]
    expect(post.headers.referer).toBe(FEE_MENU)
    expect(post.headers['content-type']).toBe('application/x-www-form-urlencoded')
  })

  test('a month with receipts of several states', async () => {
    const rows = [
      feeRow(),
      feeRow({ nroboleta: '42', estado: 'S', fechaanulacion: '06/11/2026', codigobarras: 'CC11DD22EE33FF44GG55' }),
      feeRow({ nroboleta: '43', estado: 'R', fechaanulacion: '07/11/2026', codigobarras: 'HH66II77JJ88KK99LL00' }),
    ]
    const harness = await signedIn([menuRoute(), reportReplies({ rows })])
    const result = await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)
    expect(result.receipts.map((receipt) => [receipt.number, receipt.status, receipt.statusDate])).toEqual([
      [41, 'valid', null],
      [42, 'annulled', '2026-11-06'],
      [43, 'observedByReceiver', '2026-11-07'],
    ])
    expect(reportRequests(harness)).toEqual([FIRST_REQUEST])
  })

  test('a name with Ñ and an accent, from the ISO-8859-1 bytes the SII serves', async () => {
    const html = feeReportPage({ rows: [feeRow({ nombre_emisor: 'JOSÉ MUÑOZ' })], name: 'PEÑALOLÉN ASESORÍAS SPA' })
    const bytes = new Uint8Array(Buffer.from(html, 'latin1'))
    expect(bytes.includes(0xd1)).toBe(true)
    expect(bytes.includes(0xc9)).toBe(true)
    const harness = await signedIn([
      menuRoute(),
      { url: FEE_REPORT, method: 'POST', reply: { headers: HTML, body: bytes } },
    ])
    const result = await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)
    expect([result.receiverName, result.receipts[0].issuerName]).toEqual(['PEÑALOLÉN ASESORÍAS SPA', 'JOSÉ MUÑOZ'])
  })

  test('the month and the year as the form writes them', async () => {
    const harness = await signedIn([menuRoute(), reportReplies({ year: '2025', month: '03' })])
    await unstable_listReceivedFeeReceipts(harness.portal, { period: '2025-03' })
    expect(reportRequests(harness)).toEqual([
      'rut_arrastre=76543210&dv_arrastre=3&pagina_solicitada=0&cbmesinformemensual=03&cbanoinformemensual=2025',
    ])
  })

  test.each(['certification', 'production'] as const)(
    'a %s client reads the production host, the only one there is',
    async (environment) => {
      const harness = await signedIn([menuRoute(), reportReplies({})], { environment })
      await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)
      expect(harness.urls()).toEqual([FEE_MENU, FEE_REPORT])
    },
  )

  test('the overrides reach the requests', async () => {
    const harness = await signedIn([menuRoute(), reportReplies({})])
    await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER, { timeoutMs: 1234 })
    expect(harness.fake.requests.map((request) => request.timeoutMs)).toEqual([1234, 1234])
  })

  test('a login on demand, back to the menu', async () => {
    const harness = portalWith([
      menuRoute([
        {
          status: 302,
          headers: { Location: `https://zeusr.sii.cl/AUT2000/InicioAutenticacion/IngresoRutClave.html?${FEE_MENU}` },
        },
        { headers: HTML, body: feeMenuPage() },
      ]),
      { url: 'https://zeusr.sii.cl/AUT2000/InicioAutenticacion/*', reply: { body: AUTH_PAGE } },
      {
        url: `${HERCULES}*`,
        method: 'POST',
        reply: { status: 302, headers: { Location: FEE_MENU, 'Set-Cookie': 'NETSCAPE_LIVEWIRE.rut=76543210; Path=/' } },
      },
      reportReplies({}),
    ])
    await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)
    expect(harness.urls().filter((url) => url.startsWith(HERCULES))).toHaveLength(1)
    expect(harness.fake.requests.find((request) => request.url === FEE_REPORT)?.headers.cookie).toContain(
      'NETSCAPE_LIVEWIRE.rut=76543210',
    )
  })
})

describe('whose report it is', () => {
  test.each([
    ['the call', { ...NOVEMBER, companyRut: '76.543.210-3' }, {}],
    ['the client', NOVEMBER, { companyRut: ISSUER_RUT }],
    ['nobody', NOVEMBER, { companyRut: undefined }],
  ])('a company named by %s that is the session taxpayer, or none', async (_name, input, options) => {
    const harness = await signedIn([menuRoute(), reportReplies({})], options)
    await expect(unstable_listReceivedFeeReceipts(harness.portal, input)).resolves.toMatchObject({
      receiverRut: '76543210-3',
    })
  })

  test.each([
    ['the call', { ...NOVEMBER, companyRut: RECEIVER_RUT }, {}],
    ['the client', NOVEMBER, { companyRut: RECEIVER_RUT }],
  ])(
    'a company named by %s that is not the session taxpayer is refused before the report',
    async (_n, input, options) => {
      const harness = await signedIn([menuRoute(), reportReplies({})], options)
      const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, input))
      expect(error).toMatchObject({ code: 'INVALID_OPTION' })
      expect(error.details).toEqual({ field: 'companyRut', operation: 'listReceivedFeeReceipts' })
      expect(harness.urls()).toEqual([FEE_MENU])
    },
  )

  test('a company that is no RUT is refused before any request', async () => {
    const harness = await signedIn([menuRoute(), reportReplies({})])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, { ...NOVEMBER, companyRut: '1-2' }))
    expect(error).toMatchObject({ code: 'INVALID_RUT', details: { field: 'companyRut' } })
    expect(harness.fake.requests).toHaveLength(0)
  })

  test.each(['2026-13', '2026-1', '11-2026', '', 'noviembre'])(
    'a period %j is refused before any request',
    async (period) => {
      const harness = await signedIn([menuRoute(), reportReplies({})])
      const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, { period }))
      expect(error).toMatchObject({ code: 'INVALID_DATE', details: { field: 'period' } })
      expect(harness.fake.requests).toHaveLength(0)
    },
  )
})

describe('the menu', () => {
  test('a login page means the session was lost, and the report is never asked for', async () => {
    const harness = await signedIn([menuRoute({ body: AUTH_PAGE }), reportReplies({})])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({
      code: 'SII_PORTAL_SESSION_EXPIRED',
      details: { operation: 'listReceivedFeeReceipts' },
    })
    // Once with the cached session and once with a fresh one.
    expect(harness.urls()).toEqual([FEE_MENU, FEE_MENU])
  })

  test('a page that is not the menu is unexpected, and the report is never asked for', async () => {
    const harness = await signedIn([
      menuRoute({ body: page('<p>Servicio en mantenci&oacute;n</p>') }),
      reportReplies({}),
    ])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({
      code: 'SII_PORTAL_UNEXPECTED_PAGE',
      details: { operation: 'listReceivedFeeReceipts', step: 'TMBCOC_MenuConsultasContribRec' },
    })
    expect(harness.urls()).toEqual([FEE_MENU, FEE_MENU])
  })

  test('a fresh session reads the menu the cached one did not', async () => {
    const harness = await signedIn([
      menuRoute([{ body: AUTH_PAGE }, { headers: HTML, body: feeMenuPage() }]),
      reportReplies({}),
    ])
    await expect(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)).resolves.toMatchObject({ receipts: [] })
  })
})

describe('a report that does not read', () => {
  const unexpected = async (
    pages: readonly ReportOptions[] | FakeRoute,
    details: Readonly<Record<string, unknown>>,
  ): Promise<PortalHarness> => {
    const harness = await signedIn([menuRoute(), Array.isArray(pages) ? reportReplies(...pages) : (pages as FakeRoute)])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({ code: 'SII_PORTAL_UNEXPECTED_PAGE' })
    expect(error.details).toEqual({
      operation: 'listReceivedFeeReceipts',
      step: 'TMBCOC_InformeMensualBheRec',
      ...details,
    })
    return harness
  }

  test('a row missing a field', async () => {
    await unexpected([{ rows: [feeRow()], style: { omit: 'codigobarras' } }], {
      reason: 'missingField',
      field: 'codigobarras_1',
    })
  })

  test('an unreadable right-hand side', async () => {
    await unexpected([{ rows: [feeRow()], style: { raw: { field: 'nroboleta', rhs: 'numero' } } }], {
      reason: 'unreadableStatement',
      field: 'nroboleta_1',
    })
  })

  test('a status date that does not read', async () => {
    await unexpected([{ rows: [feeRow({ estado: 'S', fechaanulacion: 'ayer' })] }], {
      reason: 'invalidField',
      field: 'fechaanulacion_1',
    })
  })

  test('an invalid issuer RUT', async () => {
    await unexpected([{ rows: [feeRow({ dvemisor: '9' })] }], { reason: 'invalidField', field: 'rutemisor_1' })
  })

  test('a page of another month', async () => {
    await unexpected([{ month: '10' }], { reason: 'otherMonth' })
  })

  test('a page of another year', async () => {
    await unexpected([{ year: '2025' }], { reason: 'otherMonth' })
  })

  test('a page of another taxpayer', async () => {
    await unexpected([{ rutBody: '12345678', rutVerifier: '5' }], { reason: 'otherTaxpayer' })
  })

  test('a first page that is not page 1', async () => {
    await unexpected([{ page: 2 }], { reason: 'otherPage' })
  })

  test.each([
    ['fewer receipts than the total', { rows: feeRows(1), total: 2 }],
    ['more receipts than the total', { rows: feeRows(2), total: 1 }],
  ])('%s on one page', async (_name, options) => {
    const harness = await unexpected([options], { reason: 'countMismatch' })
    expect(reportRequests(harness)).toHaveLength(1)
  })

  test('a login page instead of the report means the session was lost', async () => {
    const harness = await signedIn([menuRoute(), { url: FEE_REPORT, method: 'POST', reply: { body: AUTH_PAGE } }])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({
      code: 'SII_PORTAL_SESSION_EXPIRED',
      details: { step: 'TMBCOC_InformeMensualBheRec' },
    })
  })

  test('another page instead of the report is unexpected', async () => {
    const harness = await signedIn([
      menuRoute(),
      { url: FEE_REPORT, method: 'POST', reply: { body: page('<p>Error en la consulta</p>') } },
    ])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({
      code: 'SII_PORTAL_UNEXPECTED_PAGE',
      details: { step: 'TMBCOC_InformeMensualBheRec' },
    })
    expect(error.details.reason).toBeUndefined()
  })
})

describe('further pages', () => {
  const FIRST: ReportOptions = { rows: feeRows(100, 1), total: 150, sigCode: '00000000000100' }
  const SECOND: ReportOptions = { rows: feeRows(50, 101), total: 150, page: 2, antCode: '00000000000001' }

  test('two pages that add up, the second asked as the page asks for it', async () => {
    const harness = await signedIn([menuRoute(), reportReplies(FIRST, SECOND)])
    const result = await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)
    expect(result.receipts.map((receipt) => receipt.number)).toEqual(Array.from({ length: 150 }, (_, i) => i + 1))
    expect(reportRequests(harness)).toEqual([
      FIRST_REQUEST,
      'rut_arrastre=76543210&dv_arrastre=3&cbanoinformemensual=2026&cbmesinformemensual=11&pagina_solicitada=2' +
        '&pagina_actual=1&pagina_sig_codigo=00000000000100&pagina_lista=00000000000000%3B' +
        '&liquido1=50000000&liquido3=7625000&liquido4=42375000&CmdXls=no',
    ])
    const second = harness.fake.requests.filter((request) => request.url === FEE_REPORT)[1]
    expect(second.headers.referer).toBe(FEE_REPORT)
    expect(harness.sleeps).toEqual([1001])
  })

  test('three pages', async () => {
    const harness = await signedIn([
      menuRoute(),
      reportReplies(
        { rows: feeRows(100, 1), total: 201 },
        { rows: feeRows(100, 101), total: 201, page: 2 },
        { rows: feeRows(1, 201), total: 201, page: 3 },
      ),
    ])
    const result = await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)
    expect(result.receipts).toHaveLength(201)
    expect(reportRequests(harness).map((text) => new URLSearchParams(text).get('pagina_solicitada'))).toEqual([
      '0',
      '2',
      '3',
    ])
  })

  test.each([
    ['repeats a receipt', { ...SECOND, rows: [...feeRows(49, 101), feeRows(1, 7)[0]] }, 'repeatedReceipt'],
    ['reports another page', { ...SECOND, page: 1 }, 'otherPage'],
    ['reports another total', { ...SECOND, total: 151 }, 'otherTotal'],
    ['is of another month', { ...SECOND, month: '12' }, 'otherMonth'],
    ['is of another taxpayer', { ...SECOND, rutBody: '12345678', rutVerifier: '5' }, 'otherTaxpayer'],
    ['holds fewer receipts than the total', { ...SECOND, rows: feeRows(40, 101) }, 'countMismatch'],
    ['holds more receipts than the total', { ...SECOND, rows: feeRows(60, 101) }, 'countMismatch'],
  ])('a second page that %s', async (_name, second, reason) => {
    const harness = await signedIn([menuRoute(), reportReplies(FIRST, second)])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({ code: 'SII_PORTAL_UNEXPECTED_PAGE', details: { reason } })
    // Never more pages than the total holds.
    expect(reportRequests(harness)).toHaveLength(2)
  })

  test('a receipt repeated on its own page', async () => {
    const harness = await signedIn([menuRoute(), reportReplies({ rows: [feeRow(), feeRow({ nroboleta: '9' })] })])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({ code: 'SII_PORTAL_UNEXPECTED_PAGE', details: { reason: 'repeatedReceipt' } })
  })

  test('a second page that is not the report', async () => {
    const harness = await signedIn([
      menuRoute(),
      {
        url: FEE_REPORT,
        method: 'POST',
        reply: [{ body: feeReportPage(FIRST) }, { body: AUTH_PAGE }],
      },
    ])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({ code: 'SII_PORTAL_SESSION_EXPIRED' })
  })
})
