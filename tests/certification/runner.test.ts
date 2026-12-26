import { DteError } from '../../src/errors'
import { createDirectoryCertificationStore } from '../../src/certification/node-store'
import { runCertification } from '../../src/certification/runner'
import type { CertificationState } from '../../src/certification/state'
import { fullPlan, slimPlan } from '../support/certification-fixtures'
import {
  certificationCafXmls,
  certificationHarness,
  estUp,
  EST_UP,
  get,
  MAULLIN,
  post,
  reception,
  repeat,
  sequence,
  stampingRoutes,
  stateWith,
  TODAY,
  UPL,
  UPLOAD,
  uploadRoute,
} from '../support/certification-harness'
import {
  ADVANCE_ANSWERS,
  bookHistoryPage,
  COMPLIANCE_BLOCKED,
  COMPLIANCE_DECLARED,
  COMPLIANCE_ENTRY,
  COMPLIANCE_FORM,
  DECLARATION_ANSWERS,
  declarationFormPage,
  NOT_ENROLLED,
  progressPage,
  SET_ENTRY,
  setDownloadPage,
  setGenerationForm,
  STANDARD_ROWS,
} from '../support/certification-pages'
import {
  CREATED_REVIEW,
  elsewhereExchangeSetXml,
  EXCHANGE_COMPLETED,
  exchangeRoutes,
  exchangeSetXml,
  mixedExchangeSetXml,
  NOT_IN_EXCHANGE,
  reviewAnswer,
  SAMPLES_BLOCKED,
  samplesRoutes,
} from '../support/exchange-fixtures'
import { detailAnswer, EMPTY_OK } from '../support/gwt-answers'
import { failure } from '../support/portal'
import { COMPANY_FORM, companyResolutionPage, NOT_AUTHORIZED_COMPANY, page } from '../support/portal-pages'
import { ISSUER_RUT } from '../support/fixtures'
import { createTempDirs } from '../support/temp-dir'

const temp = createTempDirs()
afterAll(temp.cleanup)

const plan = fullPlan()
const entry = get('pe_avance1', ...repeat(page('entry'), 400))
const avance5 = get('pe_avance5', ...repeat(page('p5'), 100))
const avance2 = (pages: readonly string[], fallback: (call: number) => string = () => page('x')) => ({
  url: `${MAULLIN}/pe_avance2`,
  method: 'POST' as const,
  reply: sequence(pages, fallback),
})
const avance6 = (pages: readonly string[], fallback: (call: number) => string) => ({
  url: `${MAULLIN}/pe_avance6`,
  method: 'POST' as const,
  reply: sequence(pages, fallback),
})
const setRoutes = () => [
  get('pe_generar', SET_ENTRY),
  post('pe_generar1', setGenerationForm()),
  post('pe_generar2', setDownloadPage()),
]
const history = () => [
  { url: `${UPL}/DTEauth?7`, reply: repeat({ body: page('auth') }, 10) },
  { url: `${UPL}/QEstLibro*`, reply: repeat({ body: bookHistoryPage([]) }, 4) },
]
const SETS_FORM = declarationFormPage(STANDARD_ROWS.slice(0, 4))
const SETS_KEPT = declarationFormPage(
  STANDARD_ROWS.slice(0, 4).map((row, index) => ({ ...row, value: String(index + 1) })),
)
const SETS_APPROVED = progressPage('SET', {
  'SET BASICO': 'REVISADO CONFORME',
  'SET GUIA DESP.': 'REVISADO CONFORME',
  'SET FACTURA EXENTA': 'REVISADO CONFORME',
  'SET CASO GENERAL FACTURA COMPRA': 'REVISADO CONFORME',
})
const BOOKS_APPROVED = page(
  `<table>${[
    'SET BASICO',
    'SET GUIA DE DESPACHO',
    'SET FACTURA EXENTA',
    'SET CASO GENERAL FACTURA COMPRA',
    'LIBRO DE COMPRAS',
    'LIBRO DE VENTAS',
    'LIBRO DE GUIAS',
    'LIBRO DE COMPRAS PARA EXENTOS',
  ]
    .map((name) => `<tr><td><font>${name}</font></td><td><b>REVISADO CONFORME</b></td></tr>`)
    .join('')}</table>`,
)
const simRow = (value = '') => [{ label: 'SET DE SIMULACION', index: 1, value }, ...STANDARD_ROWS.slice(1)]
const SIM_FORM = declarationFormPage(simRow())
const SIM_KEPT = declarationFormPage(simRow('777'))
const AT_EXCHANGE = progressPage('INTERCAMBIO', { 'SET SIMULACION': 'REVISADO CONFORME' })
const IN_SIMULATION = progressPage('SIMULACION', { 'SET SIMULACION': 'EN REVISION' })
const AT_SAMPLES = progressPage('DOCUMENTOS IMPRESOS', {})
const sent = (trackId: string) => ({ trackId, date: TODAY, sentAt: 'x', cases: [] })
const allSets = { basic: sent('1'), guide: sent('2'), exempt: sent('3'), purchase: sent('4') }
const compliance = (second: string, final?: string) => [
  get('pe_avance7', COMPLIANCE_ENTRY),
  post('pe_avance8', second),
  ...(final === undefined ? [] : [post('pe_avance9', final)]),
]
const seeded = async (routes: Parameters<typeof certificationHarness>[0], state: CertificationState) => {
  const harness = await certificationHarness(routes)
  await harness.store.save(state)
  return harness
}

test('a fresh run: the set, the folios, four sets sent, declared and approved, then it stops where asked', async () => {
  const harness = await certificationHarness([
    ...setRoutes(),
    ...stampingRoutes(),
    uploadRoute(reception('1'), reception('2'), reception('3'), reception('4')),
    entry,
    avance2([SETS_FORM, SETS_KEPT]),
    post('pe_avance3', DECLARATION_ANSWERS.success),
    avance5,
    avance6([], () => SETS_APPROVED),
  ])
  const result = await runCertification(harness.deps, { until: 'testSets', optionalSets: ['SET03', 'SET06', 'SET72'] })
  expect(result.stopped).toBe('until')
  expect(result.state).toMatchObject({ companyRut: ISSUER_RUT, stage: 'books', setsApproved: true })
  expect(Object.keys(result.state.sets).sort()).toEqual(['basic', 'exempt', 'guide', 'purchase'])
  expect(result.state.cafs).toHaveLength(6)
  expect(await harness.store.load()).toEqual(result.state)
  const steps = harness.steps()
  expect(steps.slice(0, 2)).toEqual(['SETS_DOWNLOADING', 'SETS_LOADED'])
  expect(steps.filter((step) => step === 'SET_OK')).toHaveLength(4)
  expect(steps.slice(-3)).toEqual(['SETS_DECLARED', 'POLLING', 'SETS_APPROVED'])
  expect(harness.posted('pe_generar2')[0]).toEqual({
    RUT_EMP: '76543210',
    DV_EMP: '3',
    AUTORIZADA: 'S',
    TOTAL: '15',
    SET01: 'S',
    SET03: 'S',
    SET06: 'S',
    SET72: 'S',
  })
})

test('resumed at the books: approved books, the advance, the simulation sent, declared and confirmed, then the exchange stops when the portal says the company is not in it', async () => {
  const harness = await seeded(
    [
      ...history(),
      entry,
      // The books are read, and the sets declared again with them (the page that answers is no form); the progress is
      // read before the advance and after it, and while the stage reads SIMULACION each progress read asks for the
      // declaration form once more.
      avance2([BOOKS_APPROVED, ...repeat(page('x'), 7), SIM_FORM, SIM_KEPT]),
      post('pe_avance4', ADVANCE_ANSWERS.advanced),
      avance5,
      avance6([progressPage('SET DE PRUEBAS', {}), progressPage('SIMULACION', {}), IN_SIMULATION], () => AT_EXCHANGE),
      ...stampingRoutes(),
      uploadRoute(reception('777')),
      post('pe_avance3', DECLARATION_ANSWERS.success),
      ...exchangeRoutes({ facade: { validarUsuario: { body: NOT_IN_EXCHANGE } } }),
    ],
    stateWith({ plan, sets: allSets, setsApproved: true, stage: 'books', cafs: certificationCafXmls() }),
  )
  const result = await runCertification(harness.deps)
  expect(result.stopped).toBe('exchange')
  expect(result.detail).toContain('estado: P05')
  expect(result.state).toMatchObject({
    stage: 'exchange',
    simulation: { trackId: '777', confirmed: true },
    exchange: { portalState: 'P05', uploaded: false },
  })
  expect(result.state.books.results.guideBook?.approved).toBe(true)
  const steps = harness.steps()
  expect(steps).toContain('BOOKS_DONE')
  expect(steps).toContain('ADVANCE_DONE')
  expect(steps.slice(-5)).toEqual(['POLLING', 'POLLING', 'SIM_DONE', 'INTERCAMBIO_START', 'INTERCAMBIO_DESCARGADO'])
  expect(harness.urls().filter((url) => url.endsWith('DTEUpload'))).toHaveLength(1)
})

test('at the compliance the portal decides: blocked, or declared; the exchange stops when the company is not in it', async () => {
  const beyond = stateWith({
    plan,
    sets: allSets,
    stage: 'compliance',
    simulation: { trackId: '777', date: TODAY, sentAt: 'x', confirmed: true },
  })
  const blocked = await seeded(
    [
      entry,
      avance2([], () => declarationFormPage(STANDARD_ROWS)),
      post('pe_avance4', ADVANCE_ANSWERS.unchanged),
      avance5,
      avance6([], () => AT_SAMPLES),
      ...compliance(COMPLIANCE_BLOCKED),
    ],
    beyond,
  )
  const first = await runCertification(blocked.deps, { declareCompliance: true })
  expect(first.stopped).toBe('blocked')
  expect(first.state).toMatchObject({ stage: 'compliance', blocked: expect.stringContaining('no ha finalizado') })
  const declared = await seeded(
    [
      entry,
      avance2([], () => declarationFormPage(STANDARD_ROWS)),
      post('pe_avance4', ADVANCE_ANSWERS.unchanged),
      avance5,
      avance6([], () => AT_SAMPLES),
      ...compliance(COMPLIANCE_FORM, COMPLIANCE_DECLARED),
    ],
    beyond,
  )
  const second = await runCertification(declared.deps, { declareCompliance: true })
  expect(second.stopped).toBe('done')
  expect(second.state.stage).toBe('done')
  expect(declared.steps().slice(-1)).toEqual(['CERT_DONE'])
  const still = await seeded(exchangeRoutes({ facade: { validarUsuario: { body: NOT_IN_EXCHANGE } } }), {
    ...beyond,
    stage: 'exchange',
  })
  await expect(runCertification(still.deps)).resolves.toMatchObject({ stopped: 'exchange' })
  // The declaration cannot be undone: without the explicit go the runner stops in front of it.
  const waiting = await seeded([entry, avance2([]), avance5, avance6([], () => AT_SAMPLES)], beyond)
  const held = await runCertification(waiting.deps)
  expect(held).toMatchObject({ stopped: 'compliance', state: { stage: 'compliance' } })
  expect(waiting.urls().some((url) => url.endsWith('pe_avance7'))).toBe(false)
  const asked = await seeded([entry, avance2([]), avance5, avance6([], () => AT_SAMPLES)], beyond)
  await expect(
    runCertification(asked.deps, { until: 'printedSamples', declareCompliance: true }),
  ).resolves.toMatchObject({ stopped: 'until' })
})

test('what stops a run: a refused declaration, a wait that times out, incomplete books', async () => {
  const sentState = stateWith({ plan, sets: allSets, cafs: certificationCafXmls() })
  const refused = await seeded(
    [entry, avance2([SETS_FORM]), post('pe_avance3', DECLARATION_ANSWERS.contentMismatch)],
    sentState,
  )
  await expect(runCertification(refused.deps)).resolves.toMatchObject({
    stopped: 'rejected',
    detail: 'contentMismatch',
  })
  const pending = progressPage('SET', { 'SET BASICO': 'EN REVISION' })
  const slow = await seeded(
    [
      entry,
      avance2([SETS_FORM, SETS_KEPT]),
      post('pe_avance3', DECLARATION_ANSWERS.success),
      avance5,
      avance6([], () => pending),
    ],
    sentState,
  )
  await expect(runCertification(slow.deps)).resolves.toMatchObject({ stopped: 'timedOut' })
  const { purchaseBook, ...noPurchase } = plan
  void purchaseBook
  const books = await seeded(
    [...history(), entry, avance2([], () => page('<tr><td><font>SET BASICO</font></td><td><b>x</b></td></tr>'))],
    stateWith({ plan: noPurchase, sets: {}, stage: 'books' }),
  )
  await expect(runCertification(books.deps)).resolves.toMatchObject({ stopped: 'incomplete' })
})

test('the simulation: a refused declaration, a rejected wait, a confirmed one skipped, and an unknown stage wording', async () => {
  const simulated = stateWith({
    plan,
    sets: allSets,
    stage: 'simulation',
    simulation: { trackId: '777', date: TODAY, sentAt: 'x' },
  })
  const refused = await seeded(
    [
      entry,
      avance2([page('x'), page('x'), SIM_FORM]),
      avance5,
      avance6([], () => IN_SIMULATION),
      post('pe_avance3', DECLARATION_ANSWERS.contentMismatch),
    ],
    simulated,
  )
  await expect(runCertification(refused.deps)).resolves.toMatchObject({
    stopped: 'rejected',
    detail: 'contentMismatch',
  })
  const rejected = await seeded(
    [
      entry,
      avance2([page('x'), page('x'), SIM_FORM, SIM_KEPT]),
      avance5,
      avance6([IN_SIMULATION], () => progressPage('SIMULACION', { 'SET SIMULACION': 'RECHAZADO' })),
      post('pe_avance3', DECLARATION_ANSWERS.success),
    ],
    simulated,
  )
  await expect(runCertification(rejected.deps)).resolves.toMatchObject({ stopped: 'rejected', detail: 'RECHAZADO' })
  const confirmed = await seeded(exchangeRoutes({ facade: { validarUsuario: { body: NOT_IN_EXCHANGE } } }), {
    ...simulated,
    simulation: { ...simulated.simulation!, confirmed: true },
  })
  const skipped = await runCertification(confirmed.deps)
  expect(skipped).toMatchObject({ stopped: 'exchange' })
  expect(skipped.state.stage).toBe('exchange')
  const unknown = await seeded(
    [
      ...history(),
      entry,
      avance2([BOOKS_APPROVED]),
      post('pe_avance4', ADVANCE_ANSWERS.advanced),
      avance5,
      avance6([], () => progressPage('ALGO NUEVO', {})),
    ],
    stateWith({ plan, sets: allSets, stage: 'books' }),
  )
  const forced = await runCertification(unknown.deps, { until: 'books' })
  expect(forced).toMatchObject({ stopped: 'until' })
  expect(forced.state.stage).toBe('simulation')
})

test('after the books the next stage is asked for whatever their outcome; a portal that does not move stops the run', async () => {
  const state = stateWith({ plan, sets: allSets, stage: 'books' })
  // The three mandatory books approved, the exempt one neither approved nor sent: the books phase ends rejected.
  const exemptLeft = BOOKS_APPROVED.replace(
    '<tr><td><font>LIBRO DE COMPRAS PARA EXENTOS</font></td><td><b>REVISADO CONFORME</b></td></tr>',
    '',
  )
  // Built anew for each run: a route keeps count of its calls.
  const books = () => [
    ...history(),
    entry,
    avance2([exemptLeft]),
    uploadRoute({ status: 500, body: 'down' }),
    get('pe_avance5', ...repeat(page('p5'), 100)),
  ]
  const refused = await seeded(
    [...books(), post('pe_avance4', ADVANCE_ANSWERS.failed), avance6([], () => progressPage('SET DE PRUEBAS', {}))],
    state,
  )
  const stopped = await runCertification(refused.deps)
  expect(stopped).toMatchObject({
    stopped: 'rejected',
    detail: 'No es posible avanzar: faltan sets por revisar.',
    state: { stage: 'books' },
  })
  expect(refused.steps().slice(-3)).toEqual(['BOOKS_DONE', 'ADVANCE_WAITING', 'ADVANCE_DONE'])
  // The book is a special one by default; `monthlyBooks` sends it as a monthly one.
  expect(await refused.store.readArtefact('libro-compras-exentos.xml')).toContain('<TipoLibro>ESPECIAL</TipoLibro>')
  const monthly = await seeded(
    [...books(), post('pe_avance4', ADVANCE_ANSWERS.failed), avance6([], () => progressPage('SET DE PRUEBAS', {}))],
    state,
  )
  await runCertification(monthly.deps, { monthlyBooks: true })
  expect(await monthly.store.readArtefact('libro-compras-exentos.xml')).toContain('<TipoLibro>MENSUAL</TipoLibro>')
  // The portal already stands at the simulation: "already there" moves the run on.
  const there = await seeded(
    [
      ...books(),
      post('pe_avance4', ADVANCE_ANSWERS.unchanged),
      avance6([], () => progressPage('SIMULACION', {}, { confirm: true })),
    ],
    state,
  )
  await expect(runCertification(there.deps, { until: 'books' })).resolves.toMatchObject({
    stopped: 'until',
    state: { stage: 'simulation' },
  })
  // A progress page that never reads: the advance is never asked for.
  const down = await seeded(
    [
      ...books(),
      {
        url: `${MAULLIN}/pe_avance6`,
        method: 'POST' as const,
        reply: () => new DteError('TRANSPORT_FAILED', { reason: 'ECONNRESET' }),
      },
    ],
    state,
  )
  await expect(runCertification(down.deps)).resolves.toMatchObject({ stopped: 'timedOut', detail: 'progress' })
  expect(down.urls().some((url) => url.endsWith('pe_avance4'))).toBe(false)
})

test('the warnings of a book reach the caller of the run and stay in the state it saves; a state stored before them loads and resumes', async () => {
  // The exempt purchase book of the set enters its first document twice: validation 20 lets it in with an objection.
  const documents = plan.exemptPurchaseBook!.documents
  const twice = {
    ...plan,
    exemptPurchaseBook: { ...plan.exemptPurchaseBook!, documents: [...documents, documents[0]] },
  }
  const warnings = [{ validation: 20, field: `entries[${documents.length}].folio` }]
  // A state stored at the books before the run kept warnings: its results carry none.
  const dir = await temp.make('dte-sdk-cert-')
  const store = createDirectoryCertificationStore({ dir })
  const earlier = { trackId: '50', date: TODAY, sentAt: 'x', period: '2026-10', submission: 'total' as const }
  await store.save(
    stateWith({
      plan: twice,
      sets: allSets,
      stage: 'books',
      books: { occupiedPeriods: [], adjustmentTried: [], accumulated: {}, results: { exemptPurchaseBook: earlier } },
    }),
  )
  const exemptLeft = BOOKS_APPROVED.replace(
    '<tr><td><font>LIBRO DE COMPRAS PARA EXENTOS</font></td><td><b>REVISADO CONFORME</b></td></tr>',
    '',
  )
  const harness = await certificationHarness([
    ...history(),
    entry,
    avance2([exemptLeft]),
    uploadRoute(reception('104')),
    { url: EST_UP, method: 'POST', reply: () => estUp('EPR', '104') },
    get('pe_avance5', ...repeat(page('p5'), 100)),
    post('pe_avance4', ADVANCE_ANSWERS.unchanged),
    avance6([], () => progressPage('SIMULACION', {}, { confirm: true })),
  ])
  const result = await runCertification({ ...harness.deps, store }, { until: 'books' })
  expect(result).toMatchObject({ stopped: 'until', state: { stage: 'simulation' } })
  // The run tells them as the book is built, and returns and saves them on its result; a warning stops nothing.
  expect(harness.events).toContainEqual({ step: 'BOOK_WARNINGS', book: 'exemptPurchaseBook', warnings })
  expect(result.state.books.results.exemptPurchaseBook).toMatchObject({ trackId: '104', warnings })
  expect(harness.urls().filter((url) => url.endsWith('DTEUpload'))).toHaveLength(1)
  // A caller, or a later run, reading the state afterwards finds them there.
  const read = await createDirectoryCertificationStore({ dir }).load()
  expect(read).toEqual(result.state)
  expect(read?.books.results.exemptPurchaseBook?.warnings).toEqual(warnings)
  // The books skipped as approved carry none.
  expect(read?.books.results.salesBook).not.toHaveProperty('warnings')
})

test('an error of a step is reported and rethrown; the company comes from the issuer when the client names none', async () => {
  const harness = await certificationHarness([
    get('pe_generar', NOT_ENROLLED, NOT_ENROLLED),
    post('pe_generar2', page('<p>nada</p>'), page('<p>nada</p>')),
  ])
  const error = await failure(runCertification(harness.deps))
  expect(error.details).toMatchObject({ rejection: 'notEnrolled' })
  expect(harness.steps()).toEqual(['SETS_DOWNLOADING', 'CERT_ERROR'])
  expect(await harness.store.load()).toBeNull()
  const nameless = { ...harness.deps, portal: { ...harness.deps.portal, companyRut: null } }
  expect((await failure(runCertification(nameless))).details).toEqual({ field: 'companyRut' })
})

// The cover of an envelope names the resolution of the company in the environment the envelope goes to, and the SII
// refuses one that names another. The portal shows it (`fetchCompanyResolution`), so a run that is given none asks.
describe('the resolution of a run that is given none', () => {
  // Each page twice: a page that is not the resolution is asked for once more, with a fresh session.
  const resolutionRoutes = (html = companyResolutionPage('14-06-2026', '0')) => [
    get('ad_empresa1', COMPANY_FORM, COMPANY_FORM),
    post('ad_empresa2', html, html),
  ]
  const down = { url: UPLOAD, method: 'POST' as const, reply: { body: 'down' } }
  // Runs until the first upload fails and gives back the cover of the envelope kept before it: a plan with fewer
  // documents, since only the cover is looked at and each envelope is verified before it is sent.
  const coverOf = async (routes: Parameters<typeof certificationHarness>[0], resolution?: object) => {
    const harness = await seeded([...routes, down], stateWith({ plan: slimPlan(), cafs: certificationCafXmls() }))
    await failure(runCertification({ ...harness.deps, resolution }))
    const basic = (await harness.store.readArtefact('sets-prueba/envio-set-basico.xml'))!
    return {
      harness,
      date: /<FchResol>([^<]*)<\/FchResol>/.exec(basic)![1],
      number: /<NroResol>([^<]*)<\/NroResol>/.exec(basic)![1],
      asked: harness.urls().filter((url) => url.includes('ad_empresa')).length,
    }
  }

  test('it is the one the SII shows for the company in the certification environment', async () => {
    const cover = await coverOf(resolutionRoutes())
    expect(cover).toMatchObject({ date: '2026-06-14', number: '0', asked: 2 })
    expect(cover.harness.posted('ad_empresa2')).toEqual([{ RUT_EMP: '76543210', DV_EMP: '3', ACEPTAR: 'Ingresar' }])
    expect(cover.harness.warnings()).not.toContain('certification resolution not read from the SII')
  })

  // In the certification environment the number of the resolution is 0, whatever number the page shows: a number comes
  // only from the caller.
  test('its number stays 0 whatever the page shows, unless the run is given one', async () => {
    expect(await coverOf(resolutionRoutes(companyResolutionPage('14-06-2026', '80')))).toMatchObject({
      date: '2026-06-14',
      number: '0',
    })
    expect(await coverOf(resolutionRoutes(companyResolutionPage('14-06-2026', '80')), { number: 7 })).toMatchObject({
      date: '2026-06-14',
      number: '7',
    })
  })

  test('a run that is given the date asks for nothing', async () => {
    const cover = await coverOf(resolutionRoutes(), { date: '2026-01-01' })
    expect(cover).toMatchObject({ date: '2026-01-01', number: '0', asked: 0 })
  })

  test.each([
    ['shows no date', page('<table><tr><td>Resoluci&oacute;n</td><td>0</td></table>')],
    ['shows a date it cannot read as one', companyResolutionPage('14 de junio de 2026', '0')],
    ['shows a date of another shape', companyResolutionPage('14-6-2026', '0')],
    ['does not know the company', NOT_AUTHORIZED_COMPANY],
    ['answers a page that is not the resolution', page('Actualización de Datos')],
  ])('when the SII %s the run dates it on the day it starts, as before, and says so', async (_label, html) => {
    const cover = await coverOf(resolutionRoutes(html))
    expect(cover).toMatchObject({ date: TODAY, number: '0' })
    expect(cover.harness.warnings()).toContain('certification resolution not read from the SII')
  })

  test('a run resumed where no envelope is left to send asks for nothing', async () => {
    // The pages are there to be asked: `ad_empresa2` is the one the resolution is read from.
    const harness = await seeded(resolutionRoutes(), stateWith({ plan, stage: 'exchange' }))
    await runCertification({ ...harness.deps, resolution: undefined }).catch(() => undefined)
    expect(harness.posted('ad_empresa2')).toEqual([])
  })

  test("an error that is not the portal's is not taken for a page that could not be read", async () => {
    // The fake has no route for the page and throws a plain Error, as a bug in the reading would.
    const harness = await seeded([down], stateWith({ plan, cafs: certificationCafXmls() }))
    await expect(runCertification({ ...harness.deps, resolution: undefined })).rejects.toThrow(/no route/)
    expect(harness.warnings()).not.toContain('certification resolution not read from the SII')
  })
})

test('a resolution left out is dated once for the whole run, whatever day its later envelopes are made on', async () => {
  const clock = { now: new Date('2026-11-15T23:59:30Z') }
  const receptions = [reception('1'), reception('2')]
  // The UTC day changes once the first set is in; the third upload fails and ends the run.
  const harness = await seeded(
    [
      // The portal shows no date for the company, so the run dates the resolution itself.
      get('ad_empresa1', COMPANY_FORM),
      post('ad_empresa2', page('<table><tr><td>Resoluci&oacute;n</td><td>0</td></table>')),
      {
        url: UPLOAD,
        method: 'POST' as const,
        reply: () => {
          clock.now = new Date('2026-11-16T00:00:30Z')
          return receptions.shift() ?? { body: 'down' }
        },
      },
    ],
    stateWith({ plan, cafs: certificationCafXmls() }),
  )
  const { resolution, ...rest } = harness.deps
  void resolution
  await failure(runCertification({ ...rest, now: () => clock.now }))
  const basic = (await harness.store.readArtefact('sets-prueba/envio-set-basico.xml'))!
  const guide = (await harness.store.readArtefact('sets-prueba/envio-set-guia.xml'))!
  expect(basic).toContain('<FchResol>2026-11-15</FchResol>')
  // Made after midnight UTC, still the 15th in Chile: its documents carry the Chile day, its resolution the UTC day the
  // run began.
  expect(guide).toContain('<FchEmis>2026-11-15</FchEmis>')
  expect(guide).toContain('<FchResol>2026-11-15</FchResol>')
})

test('a run signing with a self-signed certificate says so once when it starts, and one an authority issued says nothing', async () => {
  const SELF_SIGNED = 'certification certificate is self-signed: the SII takes no seed it signs'
  // The fixture certificate names itself as its issuer.
  const own = await seeded([], stateWith({ stage: 'done' }))
  expect(own.deps.certificate.selfSigned).toBe(true)
  await expect(runCertification(own.deps)).resolves.toMatchObject({ stopped: 'done' })
  expect(own.warnings().filter((warning) => warning === SELF_SIGNED)).toHaveLength(1)
  const issued = await seeded([], stateWith({ stage: 'done' }))
  const certificate = { ...issued.deps.certificate, selfSigned: false }
  await expect(runCertification({ ...issued.deps, certificate })).resolves.toMatchObject({ stopped: 'done' })
  expect(issued.warnings()).not.toContain(SELF_SIGNED)
})

test('a refusal without a sentence stops with the outcome itself; a run already done or at compliance', async () => {
  const sentState = stateWith({ plan, sets: allSets, cafs: certificationCafXmls() })
  const empty = await seeded(
    [entry, avance2([SETS_FORM, SETS_FORM]), post('pe_avance3', DECLARATION_ANSWERS.success)],
    sentState,
  )
  await expect(runCertification(empty.deps)).resolves.toMatchObject({
    stopped: 'rejected',
    detail: 'notSaved: basic, guide, exempt, purchase',
  })
  const simulated = stateWith({
    plan,
    sets: allSets,
    stage: 'simulation',
    simulation: { trackId: '777', date: TODAY, sentAt: 'x' },
  })
  const never = await seeded(
    [
      entry,
      avance2([page('x')], () => SIM_FORM),
      avance5,
      avance6([], () => IN_SIMULATION),
      post('pe_avance3', ...repeat(DECLARATION_ANSWERS.notProcessed, 10)),
    ],
    simulated,
  )
  await expect(runCertification(never.deps)).resolves.toMatchObject({
    stopped: 'rejected',
    detail: 'notSaved: simulation',
  })
  const confirmed = await seeded([entry, avance2([]), avance5, avance6([], () => AT_EXCHANGE)], {
    ...simulated,
    simulation: { ...simulated.simulation!, confirmed: true },
  })
  await expect(runCertification(confirmed.deps, { until: 'simulation' })).resolves.toMatchObject({
    stopped: 'until',
    state: { stage: 'exchange' },
  })
  const done = await seeded([], stateWith({ stage: 'done' }))
  await expect(runCertification(done.deps)).resolves.toMatchObject({ stopped: 'done' })
  expect(done.urls()).toEqual([])
  const atCompliance = await seeded(
    [
      entry,
      avance2([], () => declarationFormPage(STANDARD_ROWS)),
      post('pe_avance4', ADVANCE_ANSWERS.unchanged),
      avance5,
      avance6([], () => AT_SAMPLES),
      ...compliance(COMPLIANCE_FORM, COMPLIANCE_DECLARED),
    ],
    stateWith({ stage: 'compliance', blocked: 'antes' }),
  )
  const finished = await runCertification(atCompliance.deps, { declareCompliance: true })
  expect(finished.stopped).toBe('done')
  expect(finished.state.blocked).toBeUndefined()
})

test('the exchange answered and confirmed, then the samples: none stops the run, a list or a function submits them, a block or a rejection stops', async () => {
  const confirmedSimulation = stateWith({
    plan,
    sets: allSets,
    stage: 'exchange',
    simulation: { trackId: '777', date: TODAY, sentAt: 'x', confirmed: true },
  })
  const review = (first: string, second: string) => ({
    leeImpreso: (call: number) => ({ body: call === 1 ? first : second }),
    creaLista: { body: CREATED_REVIEW },
  })
  const none = await seeded(exchangeRoutes(), confirmedSimulation)
  const atSamples = await runCertification(none.deps)
  expect(atSamples).toMatchObject({
    stopped: 'printedSamples',
    state: { stage: 'printedSamples', exchange: { confirmed: true, documents: 2 } },
  })
  expect(none.steps().slice(-1)).toEqual(['INTERCAMBIO_DONE'])
  const pdf = { fileName: 'muestra_33_1.pdf', bytes: new Uint8Array([0x25]) }
  const listed = await seeded(
    samplesRoutes({ service: review(EMPTY_OK, reviewAnswer('ENVIADO AL SII')) }),
    atSamples.state,
  )
  await expect(runCertification(listed.deps, { samples: [pdf] })).resolves.toMatchObject({
    stopped: 'compliance',
    state: { stage: 'compliance', samples: { state: 'ENVIADO AL SII', uploaded: ['muestra_33_1.pdf'] } },
  })
  const byFunction = await seeded(
    samplesRoutes({ service: review(reviewAnswer('INGRESO'), reviewAnswer('POR REVISAR')) }),
    atSamples.state,
  )
  await expect(
    runCertification(byFunction.deps, { samples: async () => [pdf], until: 'printedSamples' }),
  ).resolves.toMatchObject({ stopped: 'until', state: { stage: 'compliance' } })
  const blocked = await seeded(samplesRoutes({ service: { leeImpreso: { body: SAMPLES_BLOCKED } } }), atSamples.state)
  await expect(runCertification(blocked.deps, { samples: [pdf] })).resolves.toMatchObject({
    stopped: 'blocked',
    detail: expect.stringContaining('DOCUMENTOS IMPRESOS'),
  })
  const rejected = await seeded(
    samplesRoutes({
      service: {
        ...review(reviewAnswer('RECHAZADO'), reviewAnswer('RECHAZADO')),
        muestraMail: { body: detailAnswer([]) },
      },
    }),
    atSamples.state,
  )
  await expect(runCertification(rejected.deps, { samples: [pdf] })).resolves.toMatchObject({
    stopped: 'rejected',
    detail: expect.stringContaining('rejected the printed samples'),
  })
  // The set given by hand skips the download; a set that cannot be downloaded names the artefact to fill.
  const given = await seeded(exchangeRoutes({ download: new Error('never') }), confirmedSimulation)
  await expect(
    runCertification(given.deps, { exchangeSetXml: exchangeSetXml(), until: 'exchange' }),
  ).resolves.toMatchObject({ stopped: 'until', state: { stage: 'printedSamples' } })
  // The receipts cover the documents addressed to the company, or every document with `receiptsForEveryDocument`.
  const receiptsOf = async (options: Parameters<typeof runCertification>[1]) => {
    const harness = await seeded(exchangeRoutes(), confirmedSimulation)
    await runCertification(harness.deps, { exchangeSetXml: mixedExchangeSetXml(), until: 'exchange', ...options })
    return ((await harness.store.readArtefact('intercambio/envio-recibos.xml')) ?? '').match(/<Recibo /g)?.length
  }
  expect(await receiptsOf({})).toBe(1)
  expect(await receiptsOf({ receiptsForEveryDocument: true })).toBe(2)
  const unavailable = await seeded(exchangeRoutes({ download: { body: '<html>ERROR</html>' } }), confirmedSimulation)
  await expect(runCertification(unavailable.deps)).resolves.toMatchObject({
    stopped: 'exchange',
    detail: 'intercambio/set-intercambio.xml',
  })
  // An exchange confirmed in a state still at the exchange moves on without the portal.
  const edited = await seeded([], { ...confirmedSimulation, exchange: atSamples.state.exchange })
  await expect(runCertification(edited.deps)).resolves.toMatchObject({
    stopped: 'printedSamples',
    state: { stage: 'printedSamples' },
  })
  expect(edited.urls()).toEqual([])
})

test('an exchange set with no document addressed to the company stops the run before it is answered, unless receiptsForEveryDocument; a later run with the company set goes on', async () => {
  const atExchange = stateWith({
    plan,
    sets: allSets,
    stage: 'exchange',
    simulation: { trackId: '777', date: TODAY, sentAt: 'x', confirmed: true },
  })
  const NOT_ANSWERED =
    'certification exchange set has no document addressed to the company: nothing was answered; check the company RUT, give its set or save it as intercambio/set-intercambio.xml, or pass receiptsForEveryDocument: true'
  const answered = (harness: Awaited<ReturnType<typeof certificationHarness>>) =>
    harness.urls().filter((url) => url.includes('/uploadFile') || url.endsWith('/facade'))
  // The portal is asked once whether the company is in the stage (`validarUsuario`), and nothing more.
  const VALIDATED = ['https://www4.sii.cl/pfeInternet/facade']
  // Given, with the option absent or false: nothing uploaded nor confirmed, the state as it was, a stop of its own.
  for (const option of [{}, { receiptsForEveryDocument: false }]) {
    const harness = await seeded(exchangeRoutes(), atExchange)
    const result = await runCertification(harness.deps, { exchangeSetXml: elsewhereExchangeSetXml(), ...option })
    expect(result).toEqual({ state: atExchange, stopped: 'noDocumentForCompany', detail: NOT_ANSWERED })
    expect(await harness.store.load()).toEqual(atExchange)
    expect(answered(harness)).toEqual(VALIDATED)
    expect(harness.steps()).toEqual(['INTERCAMBIO_START', 'INTERCAMBIO_DESCARGADO'])
  }
  // Downloaded: the same stop, and the set stays kept; the next run, with the company set saved in its place, goes on.
  const downloaded = await seeded(exchangeRoutes({ download: { body: elsewhereExchangeSetXml() } }), atExchange)
  await expect(runCertification(downloaded.deps)).resolves.toMatchObject({
    stopped: 'noDocumentForCompany',
    detail: NOT_ANSWERED,
    state: { stage: 'exchange' },
  })
  expect(answered(downloaded)).toEqual(VALIDATED)
  await downloaded.store.writeArtefact('intercambio/set-intercambio.xml', exchangeSetXml())
  await expect(runCertification(downloaded.deps)).resolves.toMatchObject({
    stopped: 'printedSamples',
    state: { stage: 'printedSamples', exchange: { documents: 2, confirmed: true } },
  })
  expect(downloaded.urls().filter((url) => url.includes('/downloadFile'))).toHaveLength(1)
  // The same stop, run again with the option, answers it with a receipt for every document, as before.
  const forced = await seeded(exchangeRoutes(), atExchange)
  const first = await runCertification(forced.deps, { exchangeSetXml: elsewhereExchangeSetXml() })
  expect(first.stopped).toBe('noDocumentForCompany')
  await expect(runCertification(forced.deps, { receiptsForEveryDocument: true })).resolves.toMatchObject({
    stopped: 'printedSamples',
    state: { stage: 'printedSamples', exchange: { confirmed: true } },
  })
  // The validation of the stop, then the eight calls of the answers uploaded and confirmed.
  expect(answered(forced)).toHaveLength(9)
  expect(forced.warnings()).toContain(
    'certification exchange set has no document addressed to the company: every document gets a receipt',
  )
})

test('an exchange set with no document addressed to the company that the portal shows answered: the run goes on as the portal says', async () => {
  const atExchange = stateWith({
    plan,
    sets: allSets,
    stage: 'exchange',
    simulation: { trackId: '777', date: TODAY, sentAt: 'x', confirmed: true },
  })
  // The exchange answered by hand at the portal after a stop: the set kept is still the other company's.
  const harness = await seeded(exchangeRoutes({ facade: { validarUsuario: { body: EXCHANGE_COMPLETED } } }), atExchange)
  await harness.store.writeArtefact('intercambio/set-intercambio.xml', elsewhereExchangeSetXml())
  await expect(runCertification(harness.deps)).resolves.toMatchObject({
    stopped: 'printedSamples',
    state: { stage: 'printedSamples', exchange: { uploaded: false, portalState: 'P90' } },
  })
  expect(harness.urls().some((url) => url.includes('/uploadFile'))).toBe(false)
  expect(harness.warnings().filter((warning) => warning.includes('exchange set'))).toEqual([])
})
