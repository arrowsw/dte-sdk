import type { BookKey } from '../catalogs/certification'
import type { Certificate } from '../certificate/certificate'
import type { FolioRegistry } from '../folios/registry'
import type { BookWarning } from '../model/book'
import type { IssuerInput, ReceiverInput } from '../model/document'
import type { PortalClient } from '../portal/client'
import type { SiiClient } from '../sii/client'
import type { ExchangeContact } from './exchange'
import type { ExportSetOptions } from './issue-set'
import type { CertificationState, CertificationStore, SentSetKey } from './state'

/**
 * EN: What every step needs: the clients, the store, the registry, the company and the clock.
 * ES: Lo que necesita cada paso: los clientes, el almacén, el registro, la empresa y el reloj.
 */
export type CertificationDependencies = {
  /** EN: The phase 4 client on the certification environment. ES: El cliente de la fase 4 en el ambiente de certificación. */
  readonly portal: PortalClient
  /** EN: The phase 2 client on the certification environment. ES: El cliente de la fase 2 en el ambiente de certificación. */
  readonly sii: SiiClient
  /** EN: Where the state and the artefacts live. ES: Dónde viven el estado y los artefactos. */
  readonly store: CertificationStore
  /** EN: The folio registry. ES: El registro de folios. */
  readonly registry: FolioRegistry
  /** EN: The company that certifies; what it leaves out takes the defaults of `DEFAULT_CERTIFICATION_ISSUER`. Its additional identifier (`additionalId`) is written on the dispatch guides and the export documents of the test sets alone (`IssueSetOptions.issuer`). ES: `Emisor`, `IdAdicEmisor` — La empresa que se certifica; lo que omita toma los valores de `DEFAULT_CERTIFICATION_ISSUER`. Su identificador adicional (`additionalId`) se escribe solo en las guías de despacho y en los documentos de exportación de los sets de pruebas (`IssueSetOptions.issuer`). */
  readonly issuer: CertificationIssuerInput
  /** EN: The receiver of the documents of the run; the test receiver of `DEFAULT_CERTIFICATION_RECEIVER` by default, field by field. ES: `Receptor` — El receptor de los documentos de la corrida; por defecto el receptor de prueba de `DEFAULT_CERTIFICATION_RECEIVER`, campo por campo. */
  readonly receiver?: Partial<ReceiverInput>
  /** EN: The customers the invoices and the guides of a test set name in turn, as the SII's instructions for the set ask ("Utilice RUT distintos para las distintas facturas"); a note names the customer of the document it refers to. Each takes what it leaves out from `DEFAULT_CERTIFICATION_RECEIVER`. Without it, or empty, every document of a set names `receiver`. ES: `Receptor` — Los clientes que las facturas y las guías de un set de pruebas nombran por turno, como piden las instrucciones del SII para el set ("Utilice RUT distintos para las distintas facturas"); una nota nombra al cliente del documento que refiere. Cada uno toma lo que omite de `DEFAULT_CERTIFICATION_RECEIVER`. Sin ella, o vacía, cada documento de un set nombra a `receiver`. */
  readonly receivers?: readonly Partial<ReceiverInput>[]
  /** EN: Called with every file the run is about to upload (a test set, the simulation, a book), after it is kept as an artefact and before it is sent. Throwing stops the step there: nothing reaches the SII, and the step ends with the folios of the file counted as used; an envelope of documents just issued is not kept to be sent again, since its request never left, so the next attempt issues it anew with what the caller corrected, while one being sent again stays kept (an earlier request of it may have reached the SII) and is handed here again by the next attempt (`unanswered` of the state). It is where to check the file against the SII's schema: `validateBeforeUpload()` of `dte-sdk/schemas` is a ready-made check, an `UploadCheck` the plain uploads take too. What it throws for a test set or the simulation ends the step with that error; for a book, whose failure is reported by its message, its code and details also go to the portal client's logger (`certification book refused before upload`). Those details can quote the file: the issues of `validateBeforeUpload` repeat what the schema read in it (a RUT, a date, a line), so a logger that keeps or forwards them should treat them as it treats the file. Before it, the run checks every envelope of documents as the SII reads it (`verifyTransmittedEnvelope`), and one that does not verify stops the step the same way, with `SIGNATURE_INVALID`, without calling it, and is not kept. ES: Se llama con cada archivo que la corrida está por subir (un set de pruebas, la simulación, un libro), después de guardarlo como artefacto y antes de enviarlo. Lanzar detiene el paso ahí: nada llega al SII, y el paso termina con los folios del archivo contados como usados; un sobre de documentos recién emitido no se guarda para enviarse de nuevo, porque su petición nunca salió, así que el intento siguiente lo emite otra vez con lo que el llamador corrigió, mientras que uno que se envía de nuevo sigue guardado (una petición anterior suya pudo llegar al SII) y el intento siguiente lo entrega aquí de nuevo (`unanswered` del estado). Es donde revisar el archivo contra el esquema del SII: `validateBeforeUpload()` de `dte-sdk/schemas` es una revisión lista para usar, una `UploadCheck` que también reciben las subidas simples. Lo que lance para un set de pruebas o la simulación termina el paso con ese error; para un libro, cuya falla se informa por su mensaje, su código y sus detalles van además al logger del cliente del portal (`certification book refused before upload`). Esos detalles pueden citar el archivo: los problemas de `validateBeforeUpload` repiten lo que el esquema leyó en él (un RUT, una fecha, una línea), así que un logger que los guarde o los reenvíe debe tratarlos como trata al archivo. Antes, la corrida chequea cada sobre de documentos como lo lee el SII (`verifyTransmittedEnvelope`), y uno que no verifica detiene el paso de la misma forma, con `SIGNATURE_INVALID`, sin llamarlo, y no se guarda. */
  readonly beforeUpload?: (upload: CertificationUpload) => void | Promise<void>
  readonly certificate: Certificate
  /** EN: The resolution of the company in the certification environment, which the cover of every envelope names: the SII refuses an envelope that names another. `runCertification`, given no date, reads the date the portal shows for the company (`fetchCompanyResolution`) at the stages that still send an envelope; the number is the one given, or 0, the number of the certification environment. When the portal shows no date, shows one that is not a date, or its page cannot be read, the run uses today's UTC date and says so in the portal client's logger; a step run on its own uses number 0 and today's UTC date. ES: `NroResol`, `FchResol` — La resolución de la empresa en el ambiente de certificación, que nombra la carátula de cada envío: el SII rechaza un envío que nombra otra. `runCertification`, si no recibe fecha, lee la fecha que el portal muestra para la empresa (`fetchCompanyResolution`) en las etapas que aún envían un sobre; el número es el entregado, o 0, el del ambiente de certificación. Si el portal no muestra fecha, muestra una que no es una fecha, o su página no se puede leer, la corrida usa la fecha UTC de hoy y lo dice en el logger del cliente del portal; un paso corrido por separado usa número 0 y la fecha UTC de hoy. */
  readonly resolution?: { readonly number?: number; readonly date?: string }
  /** EN: Clock; dates are Chile dates of it. ES: Reloj; las fechas son fechas de Chile de él. */
  readonly now?: () => Date
  /** EN: Wait function; the waits of the field by default. ES: Función de espera; por defecto las esperas del campo. */
  readonly sleep?: (ms: number) => Promise<void>
  /** EN: Progress events. ES: Eventos de progreso. */
  readonly onProgress?: (event: CertificationProgressEvent) => void
  /** EN: The contact the exchange answers name, when any. ES: `NmbContacto`, `MailContacto`, `FonoContacto` — El contacto que nombran las respuestas del intercambio, si hay. */
  readonly contact?: ExchangeContact
  /** EN: What the export sets need and their text does not give: the exchange rate of each currency (no default: a currency without one stops the run before any folio of the sets is asked for), the foreign customer and the percent of the tare. Unused by a run whose text holds no export set. ES: Lo que necesitan los sets de exportación y su texto no da: el tipo de cambio de cada moneda (sin valor por defecto: una moneda sin él detiene la corrida antes de pedir cualquier folio de los sets), el cliente extranjero y el porcentaje de la tara. No lo usa una corrida cuyo texto no trae sets de exportación. */
  readonly exportSets?: ExportSetOptions
}

/**
 * EN: A file the certification run is about to upload. It is an `UploadCheckFile` with a narrower `kind`, so a check
 * written against `UploadCheckFile` (an `UploadCheck`) serves both the run and the plain uploads; a check written
 * against this type serves the run alone.
 * ES: Un archivo que la corrida de certificación está por subir. Es un `UploadCheckFile` con un `kind` más estrecho, así
 * que una revisión escrita contra `UploadCheckFile` (una `UploadCheck`) sirve a la corrida y a las subidas simples; una
 * escrita contra este tipo sirve solo a la corrida.
 */
export type CertificationUpload = {
  /** EN: What the file is: a test set, the simulation or a book. ES: Qué es el archivo: un set de pruebas, la simulación o un libro. */
  readonly kind: 'testSet' | 'simulation' | 'book'
  /** EN: Which one: the key of the set (`basic`, `guide`, …), `simulation`, or the key of the book (`salesBook`, `purchaseBook`, `exemptPurchaseBook`, `guideBook`). ES: Cuál: la clave del set (`basic`, `guide`, …), `simulation`, o la clave del libro (`salesBook`, `purchaseBook`, `exemptPurchaseBook`, `guideBook`). */
  readonly name: string
  /** EN: The file as it will be uploaded. ES: El archivo tal como se subirá. */
  readonly xml: string
}

/**
 * EN: The issuer as the run takes it: the line of business and the commune may be left out.
 * ES: El emisor tal como lo recibe la corrida: el giro y la comuna se pueden omitir.
 */
export type CertificationIssuerInput = Omit<IssuerInput, 'businessActivity' | 'commune'> & {
  /** EN: Line of business; `ACTIVIDADES DE PROGRAMACION INFORMATICA` by default. ES: `GiroEmis` — Giro; por defecto `ACTIVIDADES DE PROGRAMACION INFORMATICA`. */
  readonly businessActivity?: string
  /** EN: Commune; `Santiago` by default. ES: `CmnaOrigen` — Comuna; por defecto `Santiago`. */
  readonly commune?: string
}

/**
 * EN: What the run fills in for an issuer that leaves it out: the line of business, the activity code, the commune and
 * the city. The RUT, the name and the address have no default.
 * ES: Lo que la corrida completa en un emisor que lo omite: el giro, el código de actividad, la comuna y la ciudad. El
 * RUT, la razón social y la dirección no tienen valor por defecto.
 */
export const DEFAULT_CERTIFICATION_ISSUER = Object.freeze({
  businessActivity: 'ACTIVIDADES DE PROGRAMACION INFORMATICA',
  activityCode: 620200,
  commune: 'Santiago',
  city: 'Santiago',
})

/**
 * EN: The test receiver the run uses when none is given.
 * ES: El receptor de prueba que usa la corrida cuando no se le da uno.
 */
export const DEFAULT_CERTIFICATION_RECEIVER: ReceiverInput = Object.freeze({
  rut: '66666666-6',
  businessName: 'CLIENTE TEST',
  businessActivity: 'ACTIVIDADES VARIAS',
  address: 'AVENIDA PRINCIPAL 123',
  commune: 'Santiago',
  city: 'Santiago',
})

/**
 * EN: The progress events the steps emit, with the field's step names.
 * ES: Los eventos de progreso que emiten los pasos, con los nombres de paso del campo.
 */
export type CertificationProgressEvent =
  | { readonly step: 'SETS_DOWNLOADING' }
  | { readonly step: 'SETS_LOADED' }
  | { readonly step: 'SETS_REGENERATED' }
  | { readonly step: 'CAF_REQUESTING'; readonly type: number }
  | { readonly step: 'CAF_OK'; readonly type: number }
  | { readonly step: 'SET_START'; readonly set: SentSetKey }
  | { readonly step: 'SET_OK'; readonly set: SentSetKey; readonly trackId: string }
  | { readonly step: 'SET_ERROR'; readonly set: SentSetKey; readonly error: string }
  | { readonly step: 'SETS_DECLARING' }
  | { readonly step: 'SETS_DECLARED' }
  | { readonly step: 'POLLING'; readonly attempt: number; readonly max: number; readonly label: PollingLabel }
  | { readonly step: 'SETS_APPROVED' }
  | { readonly step: 'SETS_REJECTED' }
  | { readonly step: 'BOOKS_START' }
  | { readonly step: 'BOOK_SKIPPED'; readonly book: BookKey }
  | { readonly step: 'BOOK_SENDING'; readonly book: BookKey }
  | { readonly step: 'BOOK_WARNINGS'; readonly book: BookKey; readonly warnings: readonly BookWarning[] }
  | { readonly step: 'BOOK_OK'; readonly book: BookKey; readonly trackId: string }
  | { readonly step: 'BOOK_ERROR'; readonly book: BookKey; readonly error: string }
  | { readonly step: 'BOOK_PERIOD_RETRY'; readonly period: string; readonly attempt: number }
  | { readonly step: 'BOOKS_DECLARING' }
  | { readonly step: 'BOOKS_DONE'; readonly books: readonly BookKey[]; readonly success: boolean }
  | { readonly step: 'ADVANCE_WAITING' }
  | { readonly step: 'ADVANCE_DONE'; readonly stage: string }
  | { readonly step: 'SIM_START' }
  | { readonly step: 'SIM_SENDING' }
  | { readonly step: 'SIM_OK'; readonly trackId: string }
  | { readonly step: 'SIM_DECLARING' }
  | { readonly step: 'SIM_DONE' }
  | { readonly step: 'INTERCAMBIO_START' }
  | { readonly step: 'INTERCAMBIO_DESCARGADO' }
  | { readonly step: 'INTERCAMBIO_DONE'; readonly uploaded: boolean }
  | { readonly step: 'MUESTRAS_UPLOADING'; readonly count: number }
  | { readonly step: 'MUESTRAS_DONE'; readonly success: boolean }
  | { readonly step: 'CERT_DONE' }
  | { readonly step: 'CERT_ERROR'; readonly error: string }

/** EN: What a `POLLING` event waits for. ES: Lo que espera un evento `POLLING`. */
export type PollingLabel = 'sets' | 'declaration' | 'books' | 'simulation'

/**
 * EN: What a step returns: the state it saved, how it ended, and a word or sentence on why.
 * ES: Lo que devuelve un paso: el estado que guardó, cómo terminó, y una palabra o frase sobre el porqué.
 */
export type StepResult<Outcome extends string> = {
  readonly state: CertificationState
  readonly outcome: Outcome
  readonly detail?: string
}

/**
 * EN: The dependencies with their defaults resolved. Internal to the steps.
 * ES: Las dependencias con sus valores por defecto resueltos. Interno de los pasos.
 */
export type Runtime = Omit<CertificationDependencies, 'issuer' | 'receiver' | 'receivers' | 'resolution'> & {
  readonly issuer: IssuerInput
  readonly receiver: ReceiverInput
  readonly receivers: readonly ReceiverInput[]
  readonly resolution: { readonly number: number; readonly date: string }
  readonly now: () => Date
  readonly sleep: (ms: number) => Promise<void>
  readonly emit: (event: CertificationProgressEvent) => void
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// What the caller gave: a field left undefined or empty takes its default.
const given = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined && field !== '')) as T

/**
 * EN: The issuer with what it leaves out (or empty) taken from `DEFAULT_CERTIFICATION_ISSUER`. Internal.
 * ES: El emisor con lo que omite (o deja vacío) tomado de `DEFAULT_CERTIFICATION_ISSUER`. Interno.
 */
export const completeIssuer = (issuer: CertificationIssuerInput): IssuerInput => ({
  ...DEFAULT_CERTIFICATION_ISSUER,
  ...given(issuer),
})

/**
 * EN: The resolution of the certification environment with what it leaves out (or empty) taken as number 0 and the
 * UTC date of `now`. Internal.
 * ES: `NroResol`, `FchResol` — La resolución del ambiente de certificación con lo que omite (o deja vacío) tomado como
 * número 0 y la fecha UTC de `now`. Interno.
 */
export const completeResolution = (
  resolution: { readonly number?: number; readonly date?: string } | undefined,
  now: Date,
): { readonly number: number; readonly date: string } => ({
  number: 0,
  date: now.toISOString().slice(0, 10),
  ...given(resolution ?? {}),
})

/**
 * EN: Resolves the defaults of the dependencies.
 * ES: Resuelve los valores por defecto de las dependencias.
 */
export const runtime = (deps: CertificationDependencies): Runtime => {
  const now = deps.now ?? (() => new Date())
  return {
    ...deps,
    issuer: completeIssuer(deps.issuer),
    receiver: { ...DEFAULT_CERTIFICATION_RECEIVER, ...given(deps.receiver ?? {}) },
    receivers: (deps.receivers ?? []).map((receiver) => ({ ...DEFAULT_CERTIFICATION_RECEIVER, ...given(receiver) })),
    // The date of a resolution left out is the UTC day of the moment the step starts.
    resolution: completeResolution(deps.resolution, now()),
    now,
    sleep: deps.sleep ?? defaultSleep,
    emit: (event) => deps.onProgress?.(event),
  }
}

/**
 * EN: Saves a changed state through the store and returns it.
 * ES: Guarda un estado cambiado a través del almacén y lo devuelve.
 */
export const saveState = async (
  rt: Runtime,
  state: CertificationState,
  patch: Partial<CertificationState>,
): Promise<CertificationState> => {
  const next = { ...state, ...patch, updatedAt: rt.now().toISOString() }
  await rt.store.save(next)
  return next
}
