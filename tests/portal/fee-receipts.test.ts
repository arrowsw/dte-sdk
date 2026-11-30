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
import { failure, HERCULES, portalWith, SESSION_KEY, signedIn, type PortalHarness } from '../support/portal'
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

const SIGN_IN = 'https://zeusr.sii.cl/AUT2000/InicioAutenticacion/IngresoRutClave.html'

/** True while the session of the harness is still in its cache. */
const sessionKept = async (harness: PortalHarness): Promise<boolean> =>
  (await harness.portal.sessionCache.get(SESSION_KEY)) !== null

/** The error carries no text of the page: neither the taxpayer, nor its name, nor any excerpt. */
const quotesNothing = (details: Readonly<Record<string, unknown>>): void => {
  const text = JSON.stringify(details)
  expect(text).not.toContain('76543210')
  expect(text).not.toContain('COMERCIAL')
  expect(details.body).toBeUndefined()
  expect(details.portalMessage).toBeUndefined()
}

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
    expect(harness.sleeps).toEqual([])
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

  test('the abort signal reaches the pause between pages', async () => {
    const signals: (AbortSignal | undefined)[] = []
    const harness = await signedIn(
      [
        menuRoute(),
        reportReplies({ rows: feeRows(100, 1), total: 101 }, { rows: feeRows(1, 101), total: 101, page: 2 }),
      ],
      {
        sleep: async (_ms, signal) => {
          signals.push(signal)
        },
      },
    )
    const controller = new AbortController()
    await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER, { signal: controller.signal })
    expect(signals).toEqual([controller.signal])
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
    // The call's company is the one compared: the client's is only its default.
    ['the call, on a client that names another', { ...NOVEMBER, companyRut: ISSUER_RUT }, { companyRut: RECEIVER_RUT }],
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

  // A sign-in on demand after the cached session was dropped: the menu redirects, the certificate signs in, and the
  // menu is asked again.
  const signInRoutes = (...menus: readonly string[]): readonly FakeRoute[] => [
    menuRoute([
      { headers: HTML, body: menus[0] },
      { status: 302, headers: { Location: `${SIGN_IN}?${FEE_MENU}` } },
      { headers: HTML, body: menus[1] },
    ]),
    { url: `${SIGN_IN}*`, method: 'GET', reply: { body: AUTH_PAGE } },
    {
      url: `${HERCULES}*`,
      method: 'POST',
      reply: { status: 302, headers: { Location: FEE_MENU, 'Set-Cookie': 'NETSCAPE_LIVEWIRE.rut=76543210; Path=/' } },
    },
    reportReplies({}),
  ]

  test.each([
    ['its taxpayer line', (html: string) => html.replace(/xml_values\['rut_arrastre'\].*\n/, '')],
    ['its check digit line', (html: string) => html.replace(/xml_values\['dv_arrastre'\].*\n/, '')],
    ['a taxpayer that does not check', (html: string) => html.replace('"3";', '"4";')],
  ])(
    'the real menu without %s is tried once more with a fresh session, then unexpected, quoting nothing',
    async (_name, change) => {
      const menu = change(feeMenuPage())
      // The real menu loads the sign-in scripts: it must not pass for a sign-in page.
      expect(menu).toContain('Autenticaci')
      expect(menu).toContain('cgi_AUT2000')
      const harness = await signedIn(signInRoutes(menu, menu))
      const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
      expect(error.code).toBe('SII_PORTAL_UNEXPECTED_PAGE')
      expect(error.details).toEqual({
        operation: 'listReceivedFeeReceipts',
        step: 'TMBCOC_MenuConsultasContribRec',
        reason: 'menuWithoutTaxpayer',
      })
      quotesNothing(error.details)
      expect(harness.urls()).toEqual([
        FEE_MENU,
        FEE_MENU,
        `${SIGN_IN}?${FEE_MENU}`,
        `${HERCULES}?${FEE_MENU}`,
        FEE_MENU,
      ])
      expect(reportRequests(harness)).toEqual([])
    },
  )

  test('a cached session whose menu names no taxpayer, then the real menu after a fresh sign-in', async () => {
    const broken = feeMenuPage().replace(/xml_values\['rut_arrastre'\].*\n/, '')
    const harness = await signedIn(signInRoutes(broken, feeMenuPage()))
    await expect(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)).resolves.toMatchObject({
      receiverRut: '76543210-3',
      receipts: [],
    })
    expect(harness.urls().filter((url) => url.startsWith(HERCULES))).toHaveLength(1)
    expect(reportRequests(harness)).toEqual([FIRST_REQUEST])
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

  test('an invalid issuer RUT', async () => {
    await unexpected([{ rows: [feeRow({ dvemisor: '9' })] }], { reason: 'invalidField', field: 'rutemisor_1' })
  })

  test.each([[150], [300]])('a first page that declares 150 rows, with a total of %d', async (total) => {
    await unexpected([{ rows: feeRows(150), total }], { reason: 'invalidField', field: 'CantidadFilas' })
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

  test.each([
    ['without its month', () => feeReportPage().replace(/xml_values\['mes_consulta'\].*\n/, '')],
    ['without its rows', () => feeReportPage().replace('var arr_informe_mensual = new Array();', '')],
    ['the menu', () => feeMenuPage()],
  ])('the real report %s is unexpected, keeps the session and quotes nothing', async (_name, build) => {
    const html = build()
    expect(html).toContain('Autenticaci')
    const harness = await signedIn([
      menuRoute(),
      { url: FEE_REPORT, method: 'POST', reply: { headers: HTML, body: html } },
    ])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error.code).toBe('SII_PORTAL_UNEXPECTED_PAGE')
    expect(error.details).toEqual({
      operation: 'listReceivedFeeReceipts',
      step: 'TMBCOC_InformeMensualBheRec',
      reason: 'notReport',
    })
    quotesNothing(error.details)
    expect(await sessionKept(harness)).toBe(true)
  })

  test('a lost session: the report answers a redirect to the sign-in page', async () => {
    const harness = await signedIn([
      menuRoute(),
      { url: FEE_REPORT, method: 'POST', reply: { status: 302, headers: { Location: `${SIGN_IN}?${FEE_REPORT}` } } },
      { url: `${SIGN_IN}*`, method: 'GET', reply: { body: AUTH_PAGE } },
    ])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({
      code: 'SII_PORTAL_SESSION_EXPIRED',
      details: { operation: 'listReceivedFeeReceipts', step: 'TMBCOC_InformeMensualBheRec' },
    })
    expect(harness.urls()).toEqual([FEE_MENU, FEE_REPORT, `${SIGN_IN}?${FEE_REPORT}`])
    expect(await sessionKept(harness)).toBe(false)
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
    ['a first page of 50 with a total of 150', [{ rows: feeRows(50, 1), total: 150 }], 1],
    [
      'a second page with no rows',
      [
        { rows: feeRows(100, 1), total: 250 },
        { rows: [], total: 250, page: 2 },
      ],
      2,
    ],
    [
      'a second page of 99 with a total of 250',
      [
        { rows: feeRows(100, 1), total: 250 },
        { rows: feeRows(99, 101), total: 250, page: 2 },
      ],
      2,
    ],
    [
      'empty pages of a huge total',
      [
        { rows: [], total: 1000000 },
        { rows: [], total: 1000000, page: 2 },
      ],
      1,
    ],
  ])('every page but the last holds 100: %s is refused', async (_name, pages, requests) => {
    const harness = await signedIn([menuRoute(), reportReplies(...(pages as ReportOptions[]))])
    const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
    expect(error).toMatchObject({ code: 'SII_PORTAL_UNEXPECTED_PAGE', details: { reason: 'countMismatch' } })
    expect(reportRequests(harness)).toHaveLength(requests)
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

  describe('telling receipts apart', () => {
    test.each([
      ['the same issuer and number with other barcodes', [feeRow(), feeRow({ codigobarras: 'OTRO0000000000000001' })]],
      ['one barcode on two receipts', [feeRow(), feeRow({ nroboleta: '9' })]],
      [
        'one barcode, with blanks, on two receipts',
        [feeRow({ codigobarras: ' AB12 ' }), feeRow({ nroboleta: '9', codigobarras: 'AB12' })],
      ],
    ])('%s is a repeat', async (_name, rows) => {
      const harness = await signedIn([menuRoute(), reportReplies({ rows })])
      const error = await failure(unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER))
      expect(error).toMatchObject({ code: 'SII_PORTAL_UNEXPECTED_PAGE', details: { reason: 'repeatedReceipt' } })
    })

    test.each([
      ['two receipts without a barcode', [feeRow({ codigobarras: '' }), feeRow({ nroboleta: '9', codigobarras: ' ' })]],
      [
        'one number from two issuers',
        [feeRow({ codigobarras: '' }), feeRow({ rutemisor: '11111111', dvemisor: '1', codigobarras: '' })],
      ],
    ])('%s are two receipts', async (_name, rows) => {
      const harness = await signedIn([menuRoute(), reportReplies({ rows })])
      const result = await unstable_listReceivedFeeReceipts(harness.portal, NOVEMBER)
      expect(result.receipts).toHaveLength(2)
    })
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
