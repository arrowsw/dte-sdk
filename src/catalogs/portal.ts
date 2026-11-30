import type { Environment } from './codes'
import { SII_HOSTS } from './endpoints'

/**
 * EN: CGI that authenticates with the client certificate; `?{referencia}` says where to go next.
 * ES: CGI que autentica con el certificado cliente; `?{referencia}` indica adónde ir después.
 */
export const CERTIFICATE_LOGIN_URL = 'https://herculesr.sii.cl/cgi_AUT2000/CAutInicio.cgi'

/**
 * EN: Certificate entry page, visited first for the load balancer cookies; it does not ask for the certificate.
 * ES: Página de ingreso con certificado, que se visita primero por las cookies del balanceador; no pide el certificado.
 */
export const CERTIFICATE_ENTRY_URL = 'https://zeusr.sii.cl/AUT2000/InicioAutenticacion/IngresoCertificado.html'

/**
 * EN: CGI that authenticates with the RUT and the tax password of a person. It is the certificate login's own CGI, on
 * the host that asks for no client certificate.
 * ES: CGI que autentica con el RUT y la clave tributaria de una persona. Es el mismo CGI del ingreso con certificado,
 * en el host que no pide certificado cliente.
 */
export const PASSWORD_LOGIN_URL = 'https://zeusr.sii.cl/cgi_AUT2000/CAutInicio.cgi'

/**
 * EN: Entry page of the password login, visited first for the load balancer cookies.
 * ES: Página de ingreso con RUT y clave, que se visita primero por las cookies del balanceador.
 */
export const PASSWORD_ENTRY_URL = 'https://zeusr.sii.cl/AUT2000/InicioAutenticacion/IngresoRutClave.html'

/**
 * EN: Where an explicit login lands.
 * ES: Adónde llega un inicio de sesión explícito.
 */
export const PORTAL_LANDING_URL = 'https://misiir.sii.cl/cgi_misii/siihome.cgi'

/**
 * EN: Where a session ends, as measured: after it, the portal asks to authenticate again.
 * ES: Dónde termina una sesión, según lo medido: después de ella, el portal vuelve a pedir autenticación.
 */
export const PORTAL_LOGOUT_URL = 'https://zeusr.sii.cl/cgi_AUT2000/autTermino.cgi'

/**
 * EN: URL of a DTE CGI page on the host of an environment.
 * ES: URL de una página CGI de DTE en el host de un ambiente.
 */
export const cgiUrl = (environment: Environment, page: string): string =>
  `https://${SII_HOSTS[environment]}/cvc_cgi/dte/${page}`

/**
 * EN: Hosts of the RCV services per environment.
 * ES: Hosts de los servicios del RCV por ambiente.
 */
export const RCV_HOSTS: Readonly<Record<Environment, string>> = {
  certification: 'www4c.sii.cl',
  production: 'www4.sii.cl',
}

/**
 * EN: URL of an RCV app on the host of an environment, with the trailing slash its login redirect needs.
 * ES: URL de una app del RCV en el host de un ambiente, con la barra final que necesita su redirección de ingreso.
 */
export const rcvAppUrl = (environment: Environment, app: string): string => `https://${RCV_HOSTS[environment]}/${app}/`

/**
 * EN: One JSON service behind an SII facade, as the RCV apps and the activity verification app have.
 * ES: Un servicio JSON detrás de una fachada del SII, como los de las apps del RCV y de la app de verificación de actividades.
 */
export type FacadeService = {
  /** EN: App visited first, which leaves the session token in the jar. ES: App que se visita primero, y que deja el token de sesión en la bolsa. */
  readonly entryApp: string
  /** EN: App the calls belong to. ES: App a la que pertenecen las llamadas. */
  readonly app: string
  /** EN: Path of the facade inside the app. ES: Ruta de la fachada dentro de la app. */
  readonly facade: string
  /** EN: Namespace of the envelope, without the method. ES: `namespace` del sobre, sin el método. */
  readonly namespace: string
  /** EN: The envelope carries a fixed `transactionId` and a `page`, instead of a UUID and null. ES: El sobre lleva `transactionId` fijo y `page`, en vez de un UUID y null. */
  readonly paged: boolean
  /** EN: The app exists only on the production host, so a client of any environment reads it there. ES: La app existe solo en el host de producción, así que un cliente de cualquier ambiente la lee ahí. */
  readonly productionOnly?: boolean
  /** EN: The envelope leaves `page` out, as the app's own client does, instead of sending null. ES: El sobre omite `page`, como lo hace el cliente de la propia app, en vez de enviar null. */
  readonly omitsPage?: boolean
}

/**
 * EN: The three RCV services: the documents of a period, the official register and the purchase complements.
 * ES: Los tres servicios del RCV: los documentos de un período, el registro oficial y los complementos de compra.
 */
export const RCV_SERVICES: Readonly<Record<'documents' | 'register' | 'complements', FacadeService>> = {
  documents: {
    entryApp: 'consemitidosinternetui',
    app: 'consemitidosinternetui',
    facade: 'services/data/facadeService',
    namespace: 'cl.sii.sdi.lob.diii.consemitidos.data.api.interfaces.FacadeService',
    paged: false,
  },
  register: {
    entryApp: 'consdcvinternetui',
    app: 'consdcvinternetui',
    facade: 'services/data/facadeService',
    namespace: 'cl.sii.sdi.lob.diii.consdcv.data.api.interfaces.FacadeService',
    paged: false,
  },
  complements: {
    entryApp: 'consdcvinternetui',
    app: 'complementoscvui',
    facade: 'services/data/facadeServiceCompCompraService',
    namespace: 'cl.sii.sdi.lob.diii.dcv.data.api.interfaces.compcompra.FacadeServiceCompCompra',
    paged: true,
  },
}

/**
 * EN: The SII's "Consulta estado de verificación y acreditación" app, measured on 2026-11-08: it exists only in production,
 * and its own client sends no `page` in the envelope.
 * ES: La app "Consulta estado de verificación y acreditación" del SII, medida el 2026-11-08: existe solo en producción, y su
 * propio cliente no envía `page` en el sobre.
 */
export const ACTIVITY_VERIFICATION_SERVICE: FacadeService = {
  entryApp: 'verificacionactividadesinternetui',
  app: 'verificacionactividadesinternetui',
  facade: 'services/data/facadeService',
  namespace: 'cl.sii.sdi.lob.did.verificacionactividades.data.api.interfaces.FacadeService',
  paged: false,
  productionOnly: true,
  omitsPage: true,
}

/**
 * EN: Base of the MIPYME backup pages. It exists only in production: there is no certification host.
 * ES: Base de las páginas del respaldo MIPYME. Existe solo en producción: no hay host de certificación.
 */
export const MIPYME_BACKUP_BASE_URL = 'https://www1.sii.cl/cgi-bin/Portal001'

/**
 * EN: Base of the pages of the electronic fee receipts (boletas de honorarios electrónicas). It exists only in
 * production: fee receipts have no certification environment.
 * ES: Base de las páginas de las boletas de honorarios electrónicas. Existe solo en producción: las boletas de
 * honorarios no tienen ambiente de certificación.
 */
export const FEE_RECEIPTS_BASE_URL = 'https://loa.sii.cl/cgi_IMT'

/**
 * EN: What the SII says of a received fee receipt: `valid`, `annulled`, `annulmentPending` (valid, with a request to
 * annul it pending), `observedByReceiver`, `observedAtOffice` (observed at an office of the SII), or `unknown` for a
 * code the SII's own table does not have.
 * ES: Lo que dice el SII de una boleta de honorarios recibida: `valid` (VIG, vigente), `annulled` (ANUL, anulada),
 * `annulmentPending` (VCA, vigente con solicitud de anulación pendiente), `observedByReceiver` (ObR, observada por el
 * receptor), `observedAtOffice` (ObU, observada en la unidad), o `unknown` ante un código que la tabla del propio SII
 * no tiene.
 */
export type FeeReceiptStatus =
  | 'valid'
  | 'annulled'
  | 'annulmentPending'
  | 'observedByReceiver'
  | 'observedAtOffice'
  | 'unknown'

/**
 * EN: The SII's `estado` of a fee receipt for each status the SII's own page names; any other code is `unknown`.
 * ES: El `estado` del SII de una boleta de honorarios para cada estado que nombra la propia página del SII: N vigente,
 * S anulada, V vigente con anulación pendiente, R observada por el receptor, U observada en la unidad; cualquier otro
 * código es `unknown`.
 */
export const FEE_RECEIPT_STATUSES: Readonly<Record<string, Exclude<FeeReceiptStatus, 'unknown'>>> = {
  N: 'valid',
  S: 'annulled',
  V: 'annulmentPending',
  R: 'observedByReceiver',
  U: 'observedAtOffice',
}

/**
 * EN: Which side of a document the taxpayer is on.
 * ES: En qué lado de un documento está el contribuyente.
 */
export type DocumentDirection = 'issued' | 'received'

/**
 * EN: Which book of the register.
 * ES: Qué libro del registro.
 */
export type RegisterOperation = 'purchase' | 'sale'

/**
 * EN: Accounting status of a document in the register.
 * ES: Estado contable de un documento en el registro.
 */
export type AccountingStatus = 'registered' | 'pending' | 'notIncluded' | 'claimed'

/**
 * EN: The accounting statuses each side of the register can hold. `registered` is a document in the register.
 * `pending` is a purchase whose receipt acknowledgement from the buyer is still missing. `claimed` is a purchase claimed
 * within 8 days, which cannot move to another status. `notIncluded` is a purchase the taxpayer chose to leave out. Sales
 * take only `registered`: no SII source describes other sales states.
 * ES: Los estados contables que puede tener cada lado del registro. `registered` (REGISTRO) es un documento en el
 * registro. `pending` (PENDIENTE) es una compra a la que aún le falta el acuse de recibo del comprador. `claimed`
 * (RECLAMADO) es una compra reclamada dentro de 8 días, que no puede cambiar de estado. `notIncluded` (NO_INCLUIR) es
 * una compra que el contribuyente decidió dejar fuera. Las ventas solo toman `registered`: ninguna fuente del SII
 * describe otros estados de venta.
 */
export const REGISTER_ACCOUNTING_STATUSES: Readonly<Record<RegisterOperation, readonly AccountingStatus[]>> = {
  purchase: ['registered', 'pending', 'notIncluded', 'claimed'],
  sale: ['registered'],
}

/**
 * EN: `operacion` of the period documents per direction.
 * ES: `operacion` de los documentos de un período según la dirección: 1 emitidos, 2 recibidos.
 */
export const DOCUMENT_OPERATIONS: Readonly<Record<DocumentDirection, number>> = { issued: 1, received: 2 }

/**
 * EN: `ORIGEN` of the backup per direction.
 * ES: `ORIGEN` del respaldo según la dirección: ENV emitidos, RCP recibidos.
 */
export const BACKUP_ORIGINS: Readonly<Record<DocumentDirection, string>> = { issued: 'ENV', received: 'RCP' }

/**
 * EN: `operacion` of the register.
 * ES: `operacion` del registro: COMPRA o VENTA.
 */
export const REGISTER_OPERATIONS: Readonly<Record<RegisterOperation, string>> = { purchase: 'COMPRA', sale: 'VENTA' }

/**
 * EN: The method of the register's facade that answers the detail of a period as a file, per operation.
 * ES: El método de la fachada del registro que responde el detalle de un período como archivo, según la operación.
 */
export const REGISTER_FILE_METHODS: Readonly<Record<RegisterOperation, string>> = {
  purchase: 'getDetalleCompraExport',
  sale: 'getDetalleVentaExport',
}

/**
 * EN: `accionRecaptcha` the register's page sends with the request of its file, per operation.
 * ES: `accionRecaptcha` que la página del registro envía con la solicitud de su archivo, según la operación.
 */
export const REGISTER_FILE_ACTIONS: Readonly<Record<RegisterOperation, string>> = {
  purchase: 'RCV_DDETC',
  sale: 'RCV_DDETV',
}

/**
 * EN: `tokenRecaptcha` of that request: the constant the register's own page sends in the field. It is no answer to a
 * challenge, and dte-sdk solves none: if the SII comes to ask for one, the request is refused and that is the end of it.
 * ES: `tokenRecaptcha` de esa solicitud: la constante que la propia página del registro envía en el campo. No responde
 * ningún desafío, y dte-sdk no resuelve ninguno: si el SII llega a pedir uno, la solicitud se rechaza y ahí termina.
 */
export const REGISTER_FILE_TOKEN = 't-o-k-e-n-web'

/**
 * EN: `estadoContab` of the register.
 * ES: `estadoContab` del registro: REGISTRO, PENDIENTE, NO_INCLUIR o RECLAMADO.
 */
export const ACCOUNTING_STATES: Readonly<Record<AccountingStatus, string>> = {
  registered: 'REGISTRO',
  pending: 'PENDIENTE',
  notIncluded: 'NO_INCLUIR',
  claimed: 'RECLAMADO',
}

/**
 * EN: Why the SII refused a portal request.
 * ES: Por qué el SII rechazó una solicitud del portal.
 */
export type PortalRejection =
  | 'stampingBlocked'
  | 'inPersonRequired'
  | 'companyNotAuthorized'
  | 'optionNotAuthorized'
  | 'userWithoutPermission'
  | 'personWithPendingIssues'
  | 'activityVerificationPending'
  | 'activityVerificationRefused'
  | 'typeNotEnabled'
  | 'quotaInsufficient'
  | 'quotaExceeded'
  | 'quotaCapReached'
  | 'foliosShort'
  | 'noAnnullableFolios'
  | 'stampingUncertain'
  | 'rangeAlreadyAuthorized'
  | 'rangeAnnulled'
  | 'reobtainFormMissing'
  | 'reobtainDownloadMissing'
  | 'reobtainCafMissing'
  | 'notEnrolled'
  | 'advanceRefused'
  | 'declarationDeclined'
  | 'backupCaptcha'
  | 'backupIndeterminate'
  | 'backupNoData'
  | 'backupRefused'
  | 'backupNoCompany'
  | 'backupDayOverLimit'
  | 'backupDayUnknownTypes'
  | 'purchaseChangeNotConfirmed'
  | 'registerFileRefused'
  | 'exchangeUploadRefused'
  | 'samplesReviewRefused'
  | 'sampleUploadRefused'
  | 'receiptsNotEnrolled'
  | 'receiptsTrackIdRefused'
  | 'receiptsComplianceRefused'

/**
 * EN: What each rejection means and what to do about it, in Spanish, for the operator.
 * ES: Qué significa cada rechazo y qué hacer, en español, para el operador.
 */
export const PORTAL_REJECTIONS: Readonly<Record<PortalRejection, string>> = {
  stampingBlocked:
    'El SII no autoriza timbraje: hay folios suficientes sin usar. Se levanta emitiendo documentos con esos folios; anular suma en contra del cupo durante 6 meses.',
  inPersonRequired:
    'El SII exige completar la inscripción en persona: el representante legal debe ir a la oficina del SII del domicilio de la empresa.',
  companyNotAuthorized:
    'La empresa no está autorizada como emisor electrónico en este ambiente: falta completar la certificación o la postulación. No se arregla con permisos de usuario.',
  optionNotAuthorized:
    'El SII responde "no está autorizado para ingresar a esta opción" sin indicar la causa. Lo más frecuente es que la empresa aún no esté autorizada en este ambiente; en facturas, guías y notas revisar también la Verificación de Actividades.',
  userWithoutPermission:
    'El RUT del certificado no tiene permisos en la empresa en este ambiente: hay que reasignarle los permisos de firmar, enviar y obtener folios.',
  personWithPendingIssues:
    'La persona autenticada tiene situaciones pendientes con el SII y no puede hacer trámites de factura electrónica. No se resuelve reintentando: debe regularizarlas en el SII.',
  activityVerificationPending:
    'El RUT no registra Verificación de Actividades para este tipo de documento: se realiza en línea en sii.cl. No aplica a boletas.',
  activityVerificationRefused:
    'El SII no entregó el estado de la Verificación de Actividades: respondió con un código de error, y lo que dijo va en `details.portalMessage` cuando dijo algo.',
  typeNotEnabled:
    'El SII no ofrece este tipo de documento para timbraje con este RUT: falta certificarlo o habilitarlo. Reintentar no lo arregla.',
  quotaInsufficient:
    'El SII autoriza menos folios de los requeridos, porque hay folios timbrados sin usar. Hay que emitir con ellos o anularlos, o pedir en tandas.',
  quotaExceeded: 'La cantidad excede el máximo que el SII autoriza por solicitud para este tipo de documento.',
  quotaCapReached:
    'El SII autorizó menos folios de los requeridos y no hay más cupo en esta pasada: el tope lo fija según el historial de timbraje y emisión.',
  foliosShort: 'El SII otorgó menos folios de los requeridos.',
  noAnnullableFolios:
    'El timbraje está limitado y no quedan folios anulables: hay que emitir con los folios timbrados o esperar a que el SII recalcule el tope.',
  stampingUncertain:
    'El SII volvió a mostrar el formulario de solicitud sin entregar folios ni decir por qué: no se sabe si autorizó el rango. No se envió de nuevo; antes de pedir otra vez, revisa los rangos que se pueden reobtener.',
  rangeAlreadyAuthorized:
    'El SII ya autorizó ese rango en una solicitud anterior y no devolvió el archivo: se puede reobtener desde el portal.',
  rangeAnnulled: 'El rango está anulado: el SII rechazaría cualquier documento emitido con esos folios.',
  reobtainFormMissing: 'El SII no devolvió el formulario de generación para este rango.',
  reobtainDownloadMissing: 'El SII autorizó la reobtención pero no ofreció la descarga del CAF.',
  reobtainCafMissing: 'El SII no devolvió el XML del CAF al reobtenerlo.',
  backupCaptcha:
    'El SII activó el captcha en el respaldo MIPYME: no se puede automatizar mientras esté encendido. No se resuelve reintentando en un loop: hay que intentar más tarde.',
  backupIndeterminate:
    'El portal devolvió varios mensajes de su plantilla, sin un veredicto único: no se puede concluir nada, tampoco que no haya datos. Hay que intentar más tarde.',
  backupNoData:
    'El SII informa que no existe información en MIPYME para este RUT. Es un veredicto definitivo: no hay nada que descargar.',
  backupRefused: 'El portal rechazó el respaldo MIPYME: el motivo es el mensaje del SII, en `details.portalMessage`.',
  backupNoCompany:
    'El portal devolvió la página de ingreso ("Seleccionar empresa") sin ningún mensaje. No se pudo determinar la causa.',
  backupDayOverLimit:
    'Un solo día y tipo de documento supera los 20 documentos por descarga que permite el SII: no se puede dividir más, y por eso no se descargó nada.',
  backupDayUnknownTypes:
    'Un solo día supera los 20 documentos por descarga y tiene documentos de tipos que no se saben separar: no se pudo cubrir completo, y por eso no se descargó nada.',
  purchaseChangeNotConfirmed:
    'El SII no confirmó el cambio en el registro de compras, pero pudo haberse aplicado: hay que releer el documento antes de reintentar.',
  registerFileRefused:
    'El SII no entregó el archivo del registro de compras y ventas para ese período: respondió un código que no es el de un período sin documentos.',
  notEnrolled:
    'La empresa no está inscrita en la Postulación a Factura Electrónica: el representante legal debe inscribirla en el ambiente de certificación antes de descargar el set de pruebas.',
  advanceRefused:
    'El portal no avanzó la postulación al paso siguiente: revisa el estado de los sets y libros en "Ver Avance de la Postulación".',
  declarationDeclined:
    'El portal no ofreció el formulario de declaración de avance: la fila pedida no existe en esta etapa, o la página muestra envíos con errores o reparos.',
  exchangeUploadRefused:
    'El portal de intercambio rechazó la subida de una respuesta: el archivo va en `details.file` y lo que dijo la página en `details.portalMessage`.',
  samplesReviewRefused:
    'El portal de muestras impresas no creó la revisión: el motivo es la frase del SII, en `details.portalMessage`.',
  sampleUploadRefused:
    'El portal de muestras impresas rechazó un PDF con un estado 4xx: el archivo va en `details.file` y el estado en `details.httpStatus`.',
  receiptsNotEnrolled:
    'La empresa no tiene representantes vigentes en el portal de boletas: debe inscribirse en la postulación a boleta electrónica antes de declarar.',
  receiptsTrackIdRefused:
    'El portal de boletas no aceptó el track id del set: lo que respondió va en `details.portalMessage`.',
  receiptsComplianceRefused:
    'El portal de boletas no aceptó la declaración de cumplimiento: revisa que el representante sea el dueño de la sesión y que el proveedor sea el real; lo que respondió va en `details.portalMessage`.',
}

/**
 * EN: The Spanish message of a rejection.
 * ES: El mensaje en español de un rechazo.
 */
export const portalRejectionMessage = (rejection: PortalRejection): string => PORTAL_REJECTIONS[rejection]
