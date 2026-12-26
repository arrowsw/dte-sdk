import { EXCHANGE_ANSWER_KEYS } from '../catalogs/certification'
import { errorMessage, isDteError } from '../errors'
import {
  confirmExchange,
  downloadExchangeSet,
  uploadExchangeAnswers,
  validateExchangeUser,
  withExchangeStage,
} from '../portal/exchange'
import { createExchangeAnswers } from './exchange'
import { runtime, saveState, type CertificationDependencies, type Runtime, type StepResult } from './runtime'
import type { CertificationState, ExchangeState } from './state'
import { laterStage } from './steps'

const DIRECTORY = 'intercambio'
/** EN: The artefact that holds the exchange set; the caller fills it by hand when the download fails. ES: El artefacto que guarda el set de intercambio; el llamador lo llena a mano cuando falla la descarga. */
export const EXCHANGE_SET_ARTEFACT = `${DIRECTORY}/set-intercambio.xml`
const COMPLETED_STATE = 'P90'
// A set with no document addressed to the company is most likely the set of another company, or one read with a wrong
// company RUT; answering it would confirm the exchange and move the application to the printed samples.
const NO_DOCUMENT_FOR_COMPANY = 'certification exchange set has no document addressed to the company'
const EVERY_DOCUMENT = `${NO_DOCUMENT_FOR_COMPANY}: every document gets a receipt`
const NOT_ANSWERED = `${NO_DOCUMENT_FOR_COMPANY}: nothing was answered; check the company RUT, give its set or save it as ${EXCHANGE_SET_ARTEFACT}, or pass receiptsForEveryDocument: true`

/**
 * EN: Input of `runExchange`.
 * ES: Entrada de `runExchange`.
 */
export type RunExchangeInput = {
  /** EN: The exchange set, when the caller has it (downloaded by hand from the portal). ES: El set de intercambio, cuando el llamador lo tiene (descargado a mano del portal). */
  readonly setXml?: string
  /** EN: A receipt of goods for every document of the set, not only for the ones addressed to the company (`createExchangeAnswers`). A set with no document addressed to the company, most likely the set of another company or one read with a wrong company RUT, is answered only with this true: each of its documents gets one, and the step says so in the portal client's logger and in its `detail`. Absent or false, no answer is kept, uploaded or confirmed: the step stops with `noDocumentForCompany` once the portal says the company is in the stage, and otherwise ends as the portal says (`alreadyDone`, `notInExchange`). ES: `Recibo` — Un recibo de mercaderías por cada documento del set, no solo por los dirigidos a la empresa (`createExchangeAnswers`). Un set sin documentos dirigidos a la empresa, lo más probable el set de otra empresa o uno leído con un RUT de empresa equivocado, se responde solo con esto en true: cada uno de sus documentos lleva uno, y el paso lo dice en el logger del cliente del portal y en su `detail`. Ausente o en false, no se guarda, sube ni confirma ninguna respuesta: el paso se detiene con `noDocumentForCompany` una vez que el portal dice que la empresa está en la etapa, y si no termina como dice el portal (`alreadyDone`, `notInExchange`). */
  readonly receiptsForEveryDocument?: boolean
}

/**
 * EN: How `runExchange` ended: `done` with the answers uploaded and confirmed; `alreadyDone` when the state or the
 * portal says the exchange was completed; `setUnavailable` when the set could not be downloaded (the artefact named
 * in the detail must be filled by hand); `notInExchange` when the portal says the company is not in the stage;
 * `noDocumentForCompany` when no document of the set is addressed to the company, `receiptsForEveryDocument` is not
 * true and the portal says the company is in the stage: nothing was answered, uploaded or confirmed, and the detail
 * says what to check and what to do (the company RUT, the set given or saved in the artefact `EXCHANGE_SET_ARTEFACT`,
 * or the option).
 * ES: Cómo terminó `runExchange`: `done` con las respuestas subidas y confirmadas; `alreadyDone` cuando el estado o
 * el portal dicen que el intercambio ya se completó; `setUnavailable` cuando el set no se pudo descargar (el artefacto
 * que nombra el detalle debe llenarse a mano); `notInExchange` cuando el portal dice que la empresa no está en la
 * etapa; `noDocumentForCompany` cuando ningún documento del set va dirigido a la empresa (`RUTRecep`),
 * `receiptsForEveryDocument` no es true y el portal dice que la empresa está en la etapa: no se respondió, subió ni
 * confirmó nada, y el detalle dice qué revisar y qué hacer (el RUT de la empresa, el set dado o guardado en el
 * artefacto `EXCHANGE_SET_ARTEFACT`, o la opción).
 */
export type ExchangeOutcome = 'done' | 'alreadyDone' | 'setUnavailable' | 'notInExchange' | 'noDocumentForCompany'

const artefact = (name: string): string => `${DIRECTORY}/${name}`

// `downloaded` says the portal was entered: the saved session was then checked once, and the run does not check it again.
type ObtainedSet = { readonly xml: string; readonly downloaded: boolean }

// The download and the copy of what it answered: whatever goes wrong here (the network, the session, a page that is
// no set) leaves the set to be saved by hand, as in field behaviour; only a page that came back is worth keeping.
const downloadSet = async (rt: Runtime, companyRut: string): Promise<string | null> => {
  try {
    const { xml } = await downloadExchangeSet(rt.portal, { companyRut })
    await rt.store.writeArtefact(artefact('pfe-download.html'), xml)
    return xml
  } catch (error) {
    rt.portal.logger.warn('sii exchange set could not be downloaded', { reason: errorMessage(error) })
    // A page that cannot be kept changes nothing: the set is still to be saved by hand.
    if (isDteError(error) && error.code === 'SII_PORTAL_UNEXPECTED_PAGE' && typeof error.details['page'] === 'string')
      await rt.store.writeArtefact(artefact('pfe-download-error.html'), error.details['page']).catch(() => undefined)
    return null
  }
}

const obtainSet = async (rt: Runtime, companyRut: string, given: string | undefined): Promise<ObtainedSet | null> => {
  if (given !== undefined) {
    await rt.store.writeArtefact(EXCHANGE_SET_ARTEFACT, given)
    return { xml: given, downloaded: false }
  }
  const kept = await rt.store.readArtefact(EXCHANGE_SET_ARTEFACT)
  if (kept !== null) return { xml: kept, downloaded: false }
  const xml = await downloadSet(rt, companyRut)
  if (xml === null) return null
  // Keeping the set is the run's own work, not the download's: a store that fails here is an error of the run.
  await rt.store.writeArtefact(EXCHANGE_SET_ARTEFACT, xml)
  return { xml, downloaded: true }
}

/**
 * EN: The exchange stage: the set (given, kept from an earlier run, or downloaded), the three answers generated and
 * kept as artefacts, the user validated on the portal, the answers uploaded and the exchange confirmed, which moves
 * the application to the printed samples. The answers are generated and uploaded again on every run that reaches the
 * portal; only the set is kept. Every portal answer is kept under `intercambio/`. A set with no document addressed to
 * the company is answered only with `receiptsForEveryDocument: true`. Otherwise no answer is kept, the user is
 * validated on the portal as on every run, an exchange the portal shows completed or out of reach ends as it says
 * (`alreadyDone`, `notInExchange`), and else the stage stops there (`noDocumentForCompany`): nothing uploaded nor
 * confirmed, the set kept, the state returned as it came, and the detail, said also in the portal client's logger,
 * tells what to do. A later run with the company's set given or saved in its place, or with the option, goes on from
 * there.
 * ES: La etapa de intercambio: el set (dado, guardado de una corrida anterior, o descargado), las tres respuestas
 * generadas y guardadas como artefactos, el usuario validado en el portal, las respuestas subidas y el intercambio
 * confirmado, que mueve la postulación a las muestras impresas. Las respuestas se generan y suben de nuevo en cada
 * corrida que llega al portal; solo el set se guarda. Cada respuesta del portal queda bajo `intercambio/`. Un set sin
 * documentos dirigidos a la empresa se responde solo con `receiptsForEveryDocument: true`. Si no, no se guarda
 * ninguna respuesta, el usuario se valida en el portal como en toda corrida, un intercambio que el portal muestra
 * completado o fuera de alcance termina como él dice (`alreadyDone`, `notInExchange`), y si no la etapa se detiene
 * ahí (`noDocumentForCompany`): nada subido ni confirmado, el set guardado, el estado devuelto tal como llegó, y el
 * detalle, dicho también en el logger del cliente del portal, dice qué hacer. Una corrida posterior con el set de la
 * empresa dado o guardado en su lugar, o con la opción, sigue desde ahí.
 * @param deps EN: the dependencies; `contact` names the answers' contact. ES: las dependencias; `contact` nombra el contacto de las respuestas.
 * @param state EN: the current state. ES: el estado actual.
 * @param input EN: the set, when the caller has it, and which documents get a receipt. ES: el set, si el llamador lo tiene, y qué documentos llevan recibo.
 * @throws {DteError} EN: the codes of `createExchangeAnswers` and of the exchange operations. ES: los códigos de `createExchangeAnswers` y de las operaciones del intercambio.
 */
export const runExchange = async (
  deps: CertificationDependencies,
  state: CertificationState,
  input: RunExchangeInput = {},
): Promise<StepResult<ExchangeOutcome>> => {
  const rt = runtime(deps)
  if (state.exchange?.confirmed === true) return { state, outcome: 'alreadyDone', detail: 'confirmed' }
  rt.emit({ step: 'INTERCAMBIO_START' })
  const obtained = await obtainSet(rt, state.companyRut, input.setXml)
  if (obtained === null) return { state, outcome: 'setUnavailable', detail: EXCHANGE_SET_ARTEFACT }
  rt.emit({ step: 'INTERCAMBIO_DESCARGADO' })
  const answers = createExchangeAnswers(obtained.xml, {
    companyRut: state.companyRut,
    certificate: rt.certificate,
    ...(rt.contact === undefined ? {} : { contact: rt.contact }),
    now: rt.now(),
    ...(input.receiptsForEveryDocument === undefined
      ? {}
      : { receiptsForEveryDocument: input.receiptsForEveryDocument }),
  })
  // Such a set is answered, with a receipt for every document, only when the caller asks for every document to get
  // one; otherwise no answer is kept, and the step stops once the portal says the company is in the stage.
  const documents = answers.set.documents.length
  const unanswered = answers.noDocumentForCompany && input.receiptsForEveryDocument !== true
  if (answers.noDocumentForCompany && !unanswered) rt.portal.logger.warn(EVERY_DOCUMENT, { documents })
  if (!unanswered)
    for (const key of EXCHANGE_ANSWER_KEYS)
      await rt.store.writeArtefact(artefact(answers[key].fileName), answers[key].xml)
  const exchange: ExchangeState = {
    setId: answers.set.setId,
    issuerRut: answers.set.issuerRut,
    documents,
    generatedAt: rt.now().toISOString(),
    uploaded: false,
    confirmed: false,
  }
  // The user validation, the uploads and the confirmations are one stage of the portal, with one warm-up, as in the field.
  return withExchangeStage(
    rt.portal,
    'runExchange',
    undefined,
    async (stage): Promise<StepResult<ExchangeOutcome>> => {
      const validation = await validateExchangeUser(rt.portal, { companyRut: state.companyRut, stage })
      await rt.store.writeArtefact(artefact('pfe-validar.html'), validation.body)
      if (!validation.inExchange) {
        // The company is out of the exchange only when the portal's sentence said so: the message is there.
        const message = validation.message!
        const portalState = validation.state === null ? {} : { portalState: validation.state }
        if (validation.completed) {
          const next = await saveState(rt, state, {
            exchange: { ...exchange, portalState: COMPLETED_STATE },
            stage: laterStage(state.stage, 'printedSamples'),
          })
          return { state: next, outcome: 'alreadyDone', detail: message }
        }
        const next = await saveState(rt, state, { exchange: { ...exchange, ...portalState } })
        return { state: next, outcome: 'notInExchange', detail: message }
      }
      if (unanswered) {
        rt.portal.logger.warn(NOT_ANSWERED, { documents })
        return { state, outcome: 'noDocumentForCompany', detail: NOT_ANSWERED }
      }
      const uploaded = await uploadExchangeAnswers(rt.portal, {
        companyRut: state.companyRut,
        stage,
        reception: answers.reception.xml,
        receipts: answers.receipts.xml,
        approval: answers.approval.xml,
      })
      for (const [index, answer] of uploaded.answers.entries())
        await rt.store.writeArtefact(artefact(`pfe-upload-${index + 1}.html`), answer.body)
      const sent = await saveState(rt, state, { exchange: { ...exchange, uploaded: true } })
      const confirmation = await confirmExchange(rt.portal, { companyRut: state.companyRut, stage })
      await rt.store.writeArtefact(artefact('pfe-validarset.html'), confirmation.validation)
      for (const { id, body } of confirmation.confirmations)
        await rt.store.writeArtefact(artefact(`pfe-seguimiento-${id}.html`), body)
      const next = await saveState(rt, sent, {
        exchange: { ...exchange, uploaded: true, confirmed: true },
        stage: laterStage(sent.stage, 'printedSamples'),
      })
      rt.emit({ step: 'INTERCAMBIO_DONE', uploaded: true })
      return {
        state: next,
        outcome: 'done',
        ...(answers.noDocumentForCompany ? { detail: EVERY_DOCUMENT } : {}),
      }
    },
    obtained.downloaded,
  )
}
