import { EXCHANGE_PORTAL } from '../../src/catalogs/certification'
import { EXCHANGE_SET_ARTEFACT, runExchange } from '../../src/certification/exchange-step'
import { encodeUtf8 } from '../../src/sii/transport'
import { decodeLatin1 } from '../../src/text/latin1'
import { parseXml } from '../../src/xml/parse'
import { certificationHarness, stateWith } from '../support/certification-harness'
import {
  EXCHANGE_COMPLETED,
  SESSION_CHECK_URL,
  exchangeRoutes,
  exchangeSetXml,
  elsewhereExchangeSetXml,
  gwtMethodOf,
  mixedExchangeSetXml,
  NOT_IN_EXCHANGE,
  REFUSED_UPLOAD,
  USER_TYPE,
} from '../support/exchange-fixtures'
import { EXCEPTION, okAnswer } from '../support/gwt-answers'
import { failure } from '../support/portal'

jest.setTimeout(30_000)

const BASE = EXCHANGE_PORTAL.base
const FACADE = `${BASE}facade`
const atExchange = () => stateWith({ stage: 'exchange' })
const facadeMethods = (harness: Awaited<ReturnType<typeof certificationHarness>>) =>
  harness.fake.requests.filter((request) => request.url === FACADE).map(gwtMethodOf)

describe('runExchange', () => {
  test('the set given: the answers generated and kept, the user validated, the uploads and the confirmations, the stage moved', async () => {
    const harness = await certificationHarness(exchangeRoutes())
    const result = await runExchange(harness.deps, atExchange(), { setXml: exchangeSetXml(3) })
    expect(result.outcome).toBe('done')
    expect(result.state.stage).toBe('printedSamples')
    expect(result.state.exchange).toEqual({
      setId: 'SetDoc',
      issuerRut: '12345678-5',
      documents: 3,
      generatedAt: '2026-11-15T18:30:00.000Z',
      uploaded: true,
      confirmed: true,
    })
    expect(await harness.store.listArtefacts()).toEqual([
      'intercambio/envio-recibos.xml',
      'intercambio/pfe-seguimiento-40.html',
      'intercambio/pfe-seguimiento-41.html',
      'intercambio/pfe-seguimiento-43.html',
      'intercambio/pfe-upload-1.html',
      'intercambio/pfe-upload-2.html',
      'intercambio/pfe-upload-3.html',
      'intercambio/pfe-validar.html',
      'intercambio/pfe-validarset.html',
      'intercambio/respuesta-aprobacion-comercial.xml',
      'intercambio/respuesta-recepcion-envio.xml',
      EXCHANGE_SET_ARTEFACT,
    ])
    expect(await harness.store.readArtefact(EXCHANGE_SET_ARTEFACT)).toBe(exchangeSetXml(3))
    expect(await harness.store.readArtefact('intercambio/pfe-upload-2.html')).toBe('ok2')
    expect(harness.steps()).toEqual(['INTERCAMBIO_START', 'INTERCAMBIO_DESCARGADO', 'INTERCAMBIO_DONE'])
    expect(harness.events[2]).toEqual({ step: 'INTERCAMBIO_DONE', uploaded: true })
    expect(facadeMethods(harness)).toEqual([
      'validarUsuario',
      'validarSetContriPostSeguimiento',
      'updatePostulacionSeguimiento',
      'updatePostulacionSeguimiento',
      'updatePostulacionSeguimiento',
    ])
    // The uploads carry the artefacts; the exchange portal's hashes are the known pair, never looked up.
    const uploads = harness.fake.requests.filter((request) => request.url.includes('/uploadFile'))
    // The fake reads every part as Latin-1; the answers travel as UTF-8.
    const asSent = async (name: string) => decodeLatin1(encodeUtf8((await harness.store.readArtefact(name))!))
    expect(uploads.map((request) => request.parts[0].value)).toEqual([
      await asSent('intercambio/respuesta-recepcion-envio.xml'),
      await asSent('intercambio/envio-recibos.xml'),
      await asSent('intercambio/respuesta-aprobacion-comercial.xml'),
    ])
    expect(harness.urls().filter((url) => url.endsWith('nocache.js'))).toHaveLength(0)
    expect(harness.urls().some((url) => url.includes('downloadFile'))).toBe(false)
  })

  test('the receipts kept and uploaded cover the documents addressed to the company; receiptsForEveryDocument covers every one', async () => {
    const recibos = async (harness: Awaited<ReturnType<typeof certificationHarness>>) =>
      ((await harness.store.readArtefact('intercambio/envio-recibos.xml')) ?? '').match(/<Recibo /g) ?? []
    const own = await certificationHarness(exchangeRoutes())
    const plain = await runExchange(own.deps, atExchange(), { setXml: mixedExchangeSetXml() })
    expect(plain.outcome).toBe('done')
    expect(plain).not.toHaveProperty('detail')
    expect(own.warnings()).toEqual([])
    expect(await recibos(own)).toHaveLength(1)
    const every = await certificationHarness(exchangeRoutes())
    await runExchange(every.deps, atExchange(), { setXml: mixedExchangeSetXml(), receiptsForEveryDocument: true })
    expect(await recibos(every)).toHaveLength(2)
  })

  // A set that addresses no document to the company is most likely the set of another company, or one read with a
  // wrong company RUT: answering it would confirm the exchange and move the application to the printed samples.
  const EVERY_DOCUMENT =
    'certification exchange set has no document addressed to the company: every document gets a receipt'
  const NOT_ANSWERED =
    'certification exchange set has no document addressed to the company: nothing was answered; check the company RUT, give its set or save it as intercambio/set-intercambio.xml, or pass receiptsForEveryDocument: true'
  const untouched = (harness: Awaited<ReturnType<typeof certificationHarness>>) =>
    harness.urls().filter((url) => url.includes('/uploadFile') || url === FACADE)

  test.each([
    ['absent', {}],
    ['false', { receiptsForEveryDocument: false }],
  ])(
    'a set given with no document addressed to the company, receiptsForEveryDocument %s: the step validates the user, answers nothing, keeps no answer and says why and what to do',
    async (_, option) => {
      const harness = await certificationHarness(exchangeRoutes())
      const state = atExchange()
      const result = await runExchange(harness.deps, state, { setXml: elsewhereExchangeSetXml(), ...option })
      expect(result).toEqual({ state, outcome: 'noDocumentForCompany', detail: NOT_ANSWERED })
      expect(await harness.store.load()).toBeNull()
      expect(await harness.store.listArtefacts()).toEqual(['intercambio/pfe-validar.html', EXCHANGE_SET_ARTEFACT])
      expect(await harness.store.readArtefact(EXCHANGE_SET_ARTEFACT)).toBe(elsewhereExchangeSetXml())
      // The portal is asked whether the company is in the stage, and nothing more: no upload, no confirmation.
      expect(untouched(harness)).toEqual([FACADE])
      expect(facadeMethods(harness)).toHaveLength(1)
      expect(harness.steps()).toEqual(['INTERCAMBIO_START', 'INTERCAMBIO_DESCARGADO'])
      expect(harness.warnedWith(NOT_ANSWERED)).toEqual([{ documents: 2 }])
      expect(harness.warnings()).toEqual([NOT_ANSWERED])
    },
  )

  test('a set kept or downloaded with no document addressed to the company stops alike; only the user is validated at the portal', async () => {
    const kept = await certificationHarness(exchangeRoutes())
    await kept.store.writeArtefact(EXCHANGE_SET_ARTEFACT, elsewhereExchangeSetXml())
    const fromKept = await runExchange(kept.deps, atExchange())
    expect(fromKept).toMatchObject({ outcome: 'noDocumentForCompany', detail: NOT_ANSWERED })
    expect(await kept.store.listArtefacts()).toEqual(['intercambio/pfe-validar.html', EXCHANGE_SET_ARTEFACT])
    expect(untouched(kept)).toEqual([FACADE])
    const downloaded = await certificationHarness(exchangeRoutes({ download: { body: elsewhereExchangeSetXml() } }))
    const fromDownload = await runExchange(downloaded.deps, atExchange(), { receiptsForEveryDocument: false })
    expect(fromDownload).toMatchObject({ outcome: 'noDocumentForCompany', detail: NOT_ANSWERED })
    expect(downloaded.urls().filter((url) => url.includes('/downloadFile'))).toHaveLength(1)
    expect(untouched(downloaded)).toEqual([FACADE])
    expect(await downloaded.store.listArtefacts()).toEqual([
      'intercambio/pfe-download.html',
      'intercambio/pfe-validar.html',
      EXCHANGE_SET_ARTEFACT,
    ])
    expect(await downloaded.store.readArtefact(EXCHANGE_SET_ARTEFACT)).toBe(elsewhereExchangeSetXml())
    expect(downloaded.warnedWith(NOT_ANSWERED)).toEqual([{ documents: 2 }])
  })

  test('with receiptsForEveryDocument true such a set is answered as before: every document gets a receipt, and the step says so', async () => {
    for (const arrival of ['given', 'kept', 'downloaded'] as const) {
      const harness = await certificationHarness(exchangeRoutes({ download: { body: elsewhereExchangeSetXml() } }))
      if (arrival === 'kept') await harness.store.writeArtefact(EXCHANGE_SET_ARTEFACT, elsewhereExchangeSetXml())
      const result = await runExchange(harness.deps, atExchange(), {
        receiptsForEveryDocument: true,
        ...(arrival === 'given' ? { setXml: elsewhereExchangeSetXml() } : {}),
      })
      expect(result).toMatchObject({
        outcome: 'done',
        detail: EVERY_DOCUMENT,
        state: { stage: 'printedSamples', exchange: { documents: 2, uploaded: true, confirmed: true } },
      })
      expect(harness.warnedWith(EVERY_DOCUMENT)).toEqual([{ documents: 2 }])
      expect((await harness.store.readArtefact('intercambio/envio-recibos.xml'))?.match(/<Recibo /g)).toHaveLength(2)
      expect(untouched(harness)).toHaveLength(8)
    }
  })

  test('a set of one document, addressed to another company, stops like one of two', async () => {
    const harness = await certificationHarness(exchangeRoutes())
    const result = await runExchange(harness.deps, atExchange(), { setXml: elsewhereExchangeSetXml(1) })
    expect(result).toMatchObject({ outcome: 'noDocumentForCompany', detail: NOT_ANSWERED })
    expect(harness.warnedWith(NOT_ANSWERED)).toEqual([{ documents: 1 }])
    expect(harness.urls().some((url) => url.includes('/uploadFile'))).toBe(false)
  })

  test.each([
    ['completed', EXCHANGE_COMPLETED, 'alreadyDone', 'printedSamples', 'P90'],
    ['not reached', NOT_IN_EXCHANGE, 'notInExchange', 'exchange', 'P05'],
  ])(
    'a set with no document addressed to the company, the exchange %s at the portal: the step says what the portal says, and answers nothing',
    async (_, body, outcome, stage, portalState) => {
      const harness = await certificationHarness(exchangeRoutes({ facade: { validarUsuario: { body } } }))
      await harness.store.writeArtefact(EXCHANGE_SET_ARTEFACT, elsewhereExchangeSetXml())
      const result = await runExchange(harness.deps, atExchange())
      expect(result).toMatchObject({
        outcome,
        state: { stage, exchange: { documents: 2, uploaded: false, confirmed: false, portalState } },
      })
      expect(await harness.store.listArtefacts()).toEqual(['intercambio/pfe-validar.html', EXCHANGE_SET_ARTEFACT])
      expect(harness.urls().some((url) => url.includes('/uploadFile'))).toBe(false)
      expect(harness.warnings()).toEqual([])
    },
  )

  test('a later run goes on from the stop: with the company set given, saved in place of the other one, or with the option; unchanged it stops again', async () => {
    const stopped = await certificationHarness(exchangeRoutes())
    const first = await runExchange(stopped.deps, atExchange(), { setXml: elsewhereExchangeSetXml() })
    expect(first.outcome).toBe('noDocumentForCompany')
    // Each later run works on a copy of what the stop left: the set kept, and the state it returned.
    const later = async (setXml: string | null, input: Parameters<typeof runExchange>[2] = {}) => {
      const harness = await certificationHarness(exchangeRoutes({ download: new Error('never') }))
      await harness.store.writeArtefact(EXCHANGE_SET_ARTEFACT, setXml ?? elsewhereExchangeSetXml())
      return { harness, result: await runExchange(harness.deps, first.state, input) }
    }
    const again = await later(null)
    expect(again.result).toMatchObject({ outcome: 'noDocumentForCompany' })
    expect(untouched(again.harness)).toEqual([FACADE])
    const given = await later(null, { setXml: exchangeSetXml(2) })
    expect(given.result).toMatchObject({ outcome: 'done', state: { stage: 'printedSamples' } })
    expect(given.result).not.toHaveProperty('detail')
    expect(await given.harness.store.readArtefact(EXCHANGE_SET_ARTEFACT)).toBe(exchangeSetXml(2))
    const saved = await later(exchangeSetXml(2))
    expect(saved.result).toMatchObject({ outcome: 'done', state: { exchange: { documents: 2, confirmed: true } } })
    const forced = await later(null, { receiptsForEveryDocument: true })
    expect(forced.result).toMatchObject({ outcome: 'done', detail: EVERY_DOCUMENT })
    expect(untouched(forced.harness)).toHaveLength(8)
  })

  test('the download is a stage of its own, and the validation, the uploads and the confirmations are one more: two warm-ups but one check of the saved session', async () => {
    const harness = await certificationHarness(exchangeRoutes())
    await runExchange(harness.deps, atExchange())
    expect(harness.urls().map((url) => url.replace(BASE, '<pfe>/'))).toEqual([
      SESSION_CHECK_URL,
      '<pfe>/',
      '<pfe>/downloadFile?re=76543210&dve=3',
      '<pfe>/',
      '<pfe>/facade',
      '<pfe>/uploadFile1?re=76543210&dve=3',
      '<pfe>/uploadFile2?re=76543210&dve=3',
      '<pfe>/uploadFile3?re=76543210&dve=3',
      '<pfe>/facade',
      '<pfe>/facade',
      '<pfe>/facade',
      '<pfe>/facade',
    ])
    const given = await certificationHarness(exchangeRoutes())
    await runExchange(given.deps, atExchange(), { setXml: exchangeSetXml() })
    expect(given.urls().filter((url) => url === BASE)).toHaveLength(1)
    expect(given.urls().filter((url) => url === SESSION_CHECK_URL)).toHaveLength(1)
  })

  test('not in the exchange: the state the portal names is kept, nothing is uploaded, and the next run finds the set kept', async () => {
    const answers = { validarUsuario: { body: NOT_IN_EXCHANGE } }
    const harness = await certificationHarness(exchangeRoutes({ facade: answers }))
    const first = await runExchange(harness.deps, atExchange())
    expect(first.outcome).toBe('notInExchange')
    expect(first.detail).toBe('La empresa no esta en estado P06, estado: P05')
    expect(first.state.stage).toBe('exchange')
    expect(first.state.exchange).toMatchObject({ uploaded: false, confirmed: false, portalState: 'P05' })
    expect(await harness.store.readArtefact('intercambio/pfe-download.html')).toBe(exchangeSetXml())
    expect(await harness.store.readArtefact(EXCHANGE_SET_ARTEFACT)).toBe(exchangeSetXml())
    expect(harness.urls().some((url) => url.includes('/uploadFile'))).toBe(false)
    expect(harness.steps()).toEqual(['INTERCAMBIO_START', 'INTERCAMBIO_DESCARGADO'])
    // The second run reads the artefact: one download in all.
    const second = await runExchange(harness.deps, first.state)
    expect(second.outcome).toBe('notInExchange')
    expect(harness.urls().filter((url) => url.includes('/downloadFile'))).toHaveLength(1)
    // A sentence without the state word leaves the portal state out.
    const vague = await certificationHarness(
      exchangeRoutes({
        facade: { validarUsuario: { body: okAnswer([0], [USER_TYPE, 'Error: usuario no autorizado']) } },
      }),
    )
    const refused = await runExchange(vague.deps, atExchange(), { setXml: exchangeSetXml() })
    expect(refused).toMatchObject({ outcome: 'notInExchange', detail: 'Error: usuario no autorizado' })
    expect(refused.state.exchange).not.toHaveProperty('portalState')
  })

  test('the download gives no set: the page is kept, the artefact to fill is named, and nothing else changes', async () => {
    const harness = await certificationHarness(exchangeRoutes({ download: { body: REFUSED_UPLOAD } }))
    const result = await runExchange(harness.deps, atExchange())
    expect(result).toEqual({ state: atExchange(), outcome: 'setUnavailable', detail: EXCHANGE_SET_ARTEFACT })
    expect(await harness.store.listArtefacts()).toEqual(['intercambio/pfe-download-error.html'])
    expect(await harness.store.readArtefact('intercambio/pfe-download-error.html')).toBe(REFUSED_UPLOAD)
    expect(harness.steps()).toEqual(['INTERCAMBIO_START'])
  })

  test('any failure of the download, not only an unexpected page, leaves the set to be saved by hand', async () => {
    // A request that never got an answer leaves nothing to keep; an answer that is no set is kept, whatever its status.
    const cases = [
      { download: new Error('socket hang up'), kept: [] },
      { download: { status: 503, body: 'busy' }, kept: ['intercambio/pfe-download-error.html'] },
    ]
    for (const { download, kept } of cases) {
      const failing = await certificationHarness(exchangeRoutes({ download }))
      const result = await runExchange(failing.deps, atExchange())
      expect(result).toEqual({ state: atExchange(), outcome: 'setUnavailable', detail: EXCHANGE_SET_ARTEFACT })
      expect(await failing.store.listArtefacts()).toEqual(kept)
      expect(failing.warnings()).toContain('sii exchange set could not be downloaded')
      expect(failing.steps()).toEqual(['INTERCAMBIO_START'])
    }
  })

  test('a set that was downloaded and cannot be kept is an error of the run, not a set to save by hand', async () => {
    const harness = await certificationHarness(exchangeRoutes())
    const store = {
      ...harness.store,
      writeArtefact: async (name: string, content: string): Promise<void> => {
        if (name === EXCHANGE_SET_ARTEFACT) throw new Error('disk full')
        await harness.store.writeArtefact(name, content)
      },
    }
    await expect(runExchange({ ...harness.deps, store }, atExchange())).rejects.toThrow('disk full')
    expect(await harness.store.listArtefacts()).toEqual(['intercambio/pfe-download.html'])
    expect(harness.warnings()).not.toContain('sii exchange set could not be downloaded')
  })

  test('a page of the download that cannot be kept still leaves the set to be saved by hand', async () => {
    const harness = await certificationHarness(exchangeRoutes({ download: { body: REFUSED_UPLOAD } }))
    const store = {
      ...harness.store,
      writeArtefact: (): Promise<void> => Promise.reject(new Error('disk full')),
    }
    const result = await runExchange({ ...harness.deps, store }, atExchange())
    expect(result).toEqual({ state: atExchange(), outcome: 'setUnavailable', detail: EXCHANGE_SET_ARTEFACT })
    expect(await harness.store.listArtefacts()).toEqual([])
  })

  test('an error status on the user validation or on the set validation does not stop the stage, as in the field', async () => {
    const busy = { status: 503, body: 'busy' }
    for (const method of ['validarUsuario', 'validarSetContriPostSeguimiento']) {
      const harness = await certificationHarness(exchangeRoutes({ facade: { [method]: busy } }))
      const result = await runExchange(harness.deps, atExchange(), { setXml: exchangeSetXml() })
      expect(result.outcome).toBe('done')
      expect(result.state.exchange).toMatchObject({ uploaded: true, confirmed: true })
      expect(harness.urls().filter((url) => url.includes('/uploadFile'))).toHaveLength(3)
      expect(facadeMethods(harness)).toHaveLength(5)
    }
  })

  test('the exchange already completed at the portal, or confirmed in the state, is done without uploading', async () => {
    const harness = await certificationHarness(
      exchangeRoutes({ facade: { validarUsuario: { body: EXCHANGE_COMPLETED } } }),
    )
    const result = await runExchange(harness.deps, atExchange(), { setXml: exchangeSetXml() })
    expect(result.outcome).toBe('alreadyDone')
    expect(result.state.stage).toBe('printedSamples')
    expect(result.state.exchange).toMatchObject({ uploaded: false, confirmed: false, portalState: 'P90' })
    expect(harness.urls().some((url) => url.includes('/uploadFile'))).toBe(false)
    const confirmed = stateWith({
      stage: 'printedSamples',
      exchange: {
        setId: 'S',
        issuerRut: '12345678-5',
        documents: 1,
        generatedAt: 'x',
        uploaded: true,
        confirmed: true,
      },
    })
    const quiet = await certificationHarness([])
    await expect(runExchange(quiet.deps, confirmed)).resolves.toEqual({
      state: confirmed,
      outcome: 'alreadyDone',
      detail: 'confirmed',
    })
    expect(quiet.urls()).toEqual([])
  })

  test('a refused upload or a confirmation without //OK propagates after the uploaded flag is saved as it stands', async () => {
    const refused = await certificationHarness(exchangeRoutes({ uploads: [{ body: 'ok1' }, { body: REFUSED_UPLOAD }] }))
    const error = await failure(runExchange(refused.deps, atExchange(), { setXml: exchangeSetXml() }))
    expect(error.code).toBe('SII_PORTAL_REJECTED')
    expect(await refused.store.load()).toBeNull()
    const unconfirmed = await certificationHarness(
      exchangeRoutes({ facade: { updatePostulacionSeguimiento: { body: EXCEPTION } } }),
    )
    const failed = await failure(runExchange(unconfirmed.deps, atExchange(), { setXml: exchangeSetXml() }))
    expect(failed.code).toBe('SII_PORTAL_UNEXPECTED_PAGE')
    expect((await unconfirmed.store.load())?.exchange).toMatchObject({ uploaded: true, confirmed: false })
    expect(await unconfirmed.store.readArtefact('intercambio/pfe-upload-3.html')).toBe('ok3')
  })

  test('the contact of the dependencies names the answers', async () => {
    const harness = await certificationHarness(exchangeRoutes())
    const deps = { ...harness.deps, contact: { name: 'Contacto', mail: 'contacto@example.test', phone: '123' } }
    await runExchange(deps, atExchange(), { setXml: exchangeSetXml() })
    const reception = parseXml((await harness.store.readArtefact('intercambio/respuesta-recepcion-envio.xml'))!)
    const cover = (reception['RespuestaDTE'] as { Resultado: { Caratula: Record<string, string> } }).Resultado.Caratula
    expect(cover).toMatchObject({ NmbContacto: 'Contacto', MailContacto: 'contacto@example.test' })
    expect(cover).not.toHaveProperty('FonoContacto')
    const receipts = parseXml((await harness.store.readArtefact('intercambio/envio-recibos.xml'))!)
    const setCover = (receipts['EnvioRecibos'] as { SetRecibos: { Caratula: Record<string, string> } }).SetRecibos
      .Caratula
    expect(setCover['FonoContacto']).toBe('123')
  })
})
