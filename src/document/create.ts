import { isAdditionalTaxCode, UNDESCRIBED_TAX_CODES } from '../catalogs/additional-taxes'
import {
  CHILEAN_PESO,
  EXEMPT_INDICATORS,
  EXPORT_SERVICE_INDICATORS,
  FINAL_CONSUMER_RUT,
  FOREIGN_RECEIVER_RUT,
  isCurrency,
  SERVICE_INDICATORS,
  TRANSFER_TYPES,
  VAT_RATE,
  WITHHOLDING_TAX_CODES,
  type ExemptIndicator,
} from '../catalogs/codes'
import {
  carriesDepositGuarantee,
  carriesSectorTotals,
  isDocumentType,
  isExemptType,
  isExport,
  isReceipt,
  ofDocumento,
  type DocumentType,
} from '../catalogs/document-types'
import { DteError, type DteErrorCode, type DteErrorDetails } from '../errors'
import type {
  CommissionLine,
  CommissionLineInput,
  Customs,
  CustomsInput,
  Document,
  DocumentInput,
  DocumentWarning,
  ExportGuideIssuer,
  GlobalAdjustment,
  GlobalAdjustmentInput,
  HeaderOptions,
  Issuer,
  IssuerInput,
  LineItem,
  LineItemInput,
  LineOtherCurrency,
  OtherCurrency,
  PackageType,
  Receiver,
  ReceiverInput,
  ReceiptReference,
  ReceiptReferenceInput,
  Reference,
  ReferenceInput,
  ShowTicket,
  SubtotalInfo,
  Totals,
  Transport,
  TransportInput,
  WoodHandling,
} from '../model/document'
import { SHOW_TICKET_TAGS, WOOD_HANDLING_TAGS } from '../model/codec'
import { toSiiRut, type SiiRut } from '../model/rut'
import { assertMaxLength, sanitizeText } from '../text/sanitize'
import { chileDate, isIsoDate, toIsoDate } from '../time/chile'
import { calculateLineAmount, calculateTotals, commissionVat } from '../totals/calculate'
import { ZERO, divide, held, pow10, unitsOf } from '../totals/exact'
import { calculateExportLineAmount, convertToPesos, roundHalfAwayFromZero } from '../totals/export'
import {
  assertExportTotals,
  assertTotals,
  creditWarnings,
  handTotalsWarnings,
  MAX_AMOUNT,
  taxWarnings,
  totalsWarnings,
} from './content-rules'

/**
 * EN: `xs:maxLength` of the SII schema per element; `createDocument` enforces them on sanitized text.
 * ES: `xs:maxLength` del esquema del SII por elemento; `createDocument` los exige sobre el texto ya sanitizado.
 */
export const FIELD_LIMITS = {
  RznSoc: 100,
  GiroEmis: 80,
  Telefono: 20,
  CorreoEmisor: 80,
  DirOrigen: 70,
  CmnaOrigen: 20,
  CiudadOrigen: 20,
  Sucursal: 20,
  CdgVendedor: 60,
  RznSocRecep: 100,
  GiroRecep: 40,
  Contacto: 80,
  CorreoRecep: 80,
  TelefonoRecep: 20,
  DirRecep: 70,
  CmnaRecep: 20,
  CiudadRecep: 20,
  DirPostal: 70,
  CmnaPostal: 20,
  CiudadPostal: 20,
  CdgIntRecep: 20,
  NmbItem: 80,
  DscItem: 1000,
  UnmdItem: 4,
  UnmdRef: 4,
  Moneda: 3,
  TpoDocLiq: 3,
  RazonRef: 90,
  CodRef: 18,
  TpoDocRef: 3,
  FolioRef: 18,
  GlosaDR: 45,
  Glosa: 60,
  GlosaSTI: 40,
  Patente: 8,
  PatenteCarro: 8,
  NombreChofer: 30,
  DirDest: 70,
  CmnaDest: 20,
  CiudadDest: 20,
  CodAdicSucur: 20,
  IdAdicEmisor: 20,
  NumId: 20,
  Nacionalidad: 3,
  IdAdicRecep: 20,
  IdAdicOtr: 20,
  NombreTransp: 40,
  NomCiaTransp: 40,
  IdAdicTransp: 20,
  Booking: 20,
  Operador: 20,
  IdAdicPtoEmb: 20,
  IdAdicPtoDesemb: 20,
  Marcas: 255,
  IdContainer: 25,
  Sello: 20,
  EmisorSello: 70,
  RznSocProveedor: 100,
  CodPlanConaf: 40,
  AvisoEjecucionFaena: 40,
  LatitudOrigenMadera: 30,
  LongitudOrigenMadera: 30,
  LatitudDestinoMadera: 30,
  LongitudDestinoMadera: 30,
  NmbEvento: 80,
  TpoTicket: 10,
  CdgEvento: 5,
  LugarEvento: 80,
  UbicEvento: 20,
  FilaUbicEvento: 3,
  AsntoUbicEvento: 3,
} as const

type LimitedField = keyof typeof FIELD_LIMITS

// `CdgSIISucur` is a positive integer of at most nine digits, and `Acteco` of at most six.
const MAX_SII_BRANCH_CODE = 999_999_999
const MAX_ACTIVITY_CODE = 999_999
// `maxOccurs` of the SII schemas: the detail lines, 60 in each root of `DTE_v10.xsd` and 1,000 in
// `EnvioBOLETA_v11.xsd`, the commission lines of any document, and the payment installments (`MntPagos`, "hasta 30
// repeticiones" in Formato DTE 2.5).
const MAX_LINES = 60
const MAX_RECEIPT_LINES = 1000
const MAX_COMMISSIONS = 20
// `DscRcgGlobal` repeats up to 20 times in `DTE_v10.xsd` and in `EnvioBOLETA_v11.xsd`.
const MAX_GLOBAL_ADJUSTMENTS = 20
const MAX_PAYMENTS = 30
// `Referencia` repeats up to 40 times under `Documento`, `Liquidacion` and `Exportaciones` in `DTE_v10.xsd`, and under
// a receipt's `Documento` in `EnvioBOLETA_v11.xsd`.
const MAX_REFERENCES = 40
// `CodImpAdic` repeats up to 2 times in a line and `ImptoReten` up to 20 times in the totals, under `Documento` and
// `Liquidacion` of `DTE_v10.xsd` ("Se pueden incluir 20 repeticiones de pares código – valor", Formato DTE 2.5).
const MAX_LINE_TAX_CODES = 2
const MAX_TAXES = 20

// The `IdDoc` fields that `Documento` declares and `Liquidacion`, the root of a settlement invoice, does not.
const NOT_IN_SETTLEMENT = [
  'noDebitReduction',
  'dispatchType',
  'transferType',
  'printFormat',
  'exportPaymentTerms',
] as const

// `EnvioBOLETA_v11.xsd`, the schema of a receipt, declares five of the options of `IdDoc`, and not five fields of the
// totals and four of a line that the invoice's shape has. The codec leaves out of a receipt what its schema does not
// declare, so those are refused here instead of being dropped without a word.
const RECEIPT_OPTIONS = ['serviceIndicator', 'netAmountsIndicator', 'billingPeriod', 'dueDate', 'paymentMedium']
const NOT_IN_RECEIPT_TOTALS = ['vatRate', 'ownVatAmount', 'thirdPartyVatAmount', 'withholdings', 'commissions'] as const
const NOT_IN_RECEIPT_LINE = [
  'referenceQuantity',
  'referenceUnit',
  'referencePrice',
  'additionalTaxCodes',
  'withholdingAgent',
] as const
// A receipt's `IndExe` is 1, 2 or 6, and its `IndMntNeto` is 2.
const RECEIPT_EXEMPT_INDICATORS: readonly unknown[] = [undefined, 1, 2, 6]

// What `Exportaciones`, the root of an export document, does not declare and `Documento` does: six of the options of
// `IdDoc`, every total but the exempt amount and the total, four fields of the transport and two of a line.
const NOT_IN_EXPORT_OPTIONS = [
  'noDebitReduction',
  'transferType',
  'printFormat',
  'grossAmounts',
  'purchaseTransactionType',
  'saleTransactionType',
] as const
const NOT_IN_EXPORT_TOTALS = [
  'netAmount',
  'vatRate',
  'vatAmount',
  'ownVatAmount',
  'thirdPartyVatAmount',
  'withholdings',
  'commissions',
  'nonBillableAmount',
  'periodAmount',
  'previousBalance',
  'amountDue',
] as const
const NOT_IN_EXPORT_TRANSPORT = ['trailerLicensePlate', 'departureDate', 'departureTime', 'arrivalDate'] as const
const NOT_IN_EXPORT_LINE = ['withholdingAgent', 'additionalTaxCodes'] as const
const EXPORT_SERVICES: readonly unknown[] = Object.values(EXPORT_SERVICE_INDICATORS)
// `maxOccurs` of `TipoBultos`.
const MAX_PACKAGE_TYPES = 10
// Formato DTE 2.5: on an export invoice the quantity and unit of each line (fields 15 and 21 of the detail) and the
// sale modality, clause and clause total (fields 74 to 76 of the header) are required unless the service indicator is
// 3, 4 or 5, and the transport route (field 77) unless it is 4.
const SERVICES_WITHOUT_SALE: readonly unknown[] = [3, 4, 5]
const SERVICES_WITHOUT_ROUTE: readonly unknown[] = [4]
// `FmaPagExp` 21, an export without payment, makes the total zero (Formato DTE 2.5, field 124).
const WITHOUT_PAYMENT = 21
// `FmaPagExp` 32, the payment in advance of the shipment, which the customs table of payment terms abbreviates
// `ANTICIPO`: an export invoice that names it carries its settlement date (Formato DTE 2.5, field 15 of the header,
// "Campo Obligatorio para Factura de exportación cuando en Forma de Pago Exportación se indique anticipo").
const ADVANCE_PAYMENT = 32
// The package types of the customs table that are a container (73 to 76, and 78): the marks identify a package
// "cuando es distinto de contenedor" (Formato DTE 2.5, field 98), so any other package of an export invoice has them.
const CONTAINER_PACKAGES: readonly unknown[] = [73, 74, 75, 76, 78]

/**
 * EN: Options of `createDocument`.
 * ES: Opciones de `createDocument`.
 */
export type CreateDocumentOptions = {
  /** EN: Clock for the default issue date (tests). ES: Reloj para la fecha de emisión por defecto (tests). */
  readonly now?: Date
}

/**
 * EN: What `createDocumentWith` waives. Internal.
 * ES: Lo que `createDocumentWith` exime. Interno.
 */
export type CreateDocumentWaivers = {
  /** EN: Build a credit or a debit note that references no document: the simulation of the certification run issues one, as field behaviour does, when the case it refers to is not among its documents. ES: `Referencia` — Construir una nota de crédito o de débito que no refiere ningún documento: la simulación de la corrida de certificación emite una, como el comportamiento de campo, cuando el caso al que se refiere no está entre sus documentos. */
  readonly unreferencedNote?: boolean
  /** EN: Build a dispatch guide whose transfer is an export with its transfer type alone, without the code of its issuer and without its lines' price in another currency: a test set of the certification names the motive of a guide and gives neither. ES: `GuiaExport`, `OtrMnda` — Construir una guía de despacho cuyo traslado es una exportación solo con su tipo de traslado, sin el código de su emisor y sin el precio en otra moneda de sus líneas: un set de pruebas de la certificación nombra el motivo de una guía y no da ninguno de los dos. */
  readonly bareExportGuide?: boolean
}

// The text problems met by the build under way, all told at once when it ends. A build is synchronous, so this is the
// list of the one running.
let textProblems: TextProblem[] = []

// Sanitizes a text field, enforces its schema limit and returns undefined for empty optionals. A text it refuses is
// noted with the path of the input and kept as it came, so the build goes on to the next text. The only `DteError`
// those two checks throw is a text problem; what else a text throws (a `toString` of the caller's) is thrown as before.
const text = (value: string | undefined, field: LimitedField, path: string): string | undefined => {
  if (value === undefined) return undefined
  try {
    const clean = sanitizeText(value, field)
    if (clean === '') return undefined
    assertMaxLength(clean, FIELD_LIMITS[field], field)
    return clean
  } catch (error) {
    if (!(error instanceof DteError)) throw error
    textProblems.push({ code: error.code as TextProblem['code'], path, details: error.details })
    return value
  }
}

// An e-mail is written as the address it is, never cleaned into another one: trimmed and composed (NFC), and none when
// it is empty. Composing gives a letter written with a combining accent the form ISO-8859-1 has for it, and writes a
// character Unicode holds to be the same as another as that one (the Kelvin sign as `K`). What is taken is the
// printable ISO-8859-1, and anything else is a problem of the text, noted as `text` notes one, as is an address longer
// than its field. A character past U+00FF has no form in ISO-8859-1, which the envelope is encoded in when it is
// uploaded, after its folio is stamped. A control character is refused though that encoding can write it: XML forbids
// most of those below the space and the writer drops them, a carriage return is read back as a line feed, a reader that
// follows XML 1.1 takes U+0085 for a line feed where one of XML 1.0 does not, so the two would not agree on the digest,
// and the rest (the tab, the line feed, U+007F and the others from U+0080 to U+009F) are refused with them by choice, so
// that what is taken is one plain range. A value that is no text is refused.
const OUTSIDE_PRINTABLE_LATIN1 = /[^\u0020-\u007e\u00a0-\u00ff]/u

const mailAddress = (value: unknown, field: LimitedField, path: string): string | undefined => {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') return refuse(path)
  const composed = value.normalize('NFC')
  const written = composed.trim()
  if (written === '') return undefined
  const found = written.search(OUTSIDE_PRINTABLE_LATIN1)
  if (found >= 0) {
    // `index` counts on the composed text, as every other text's does: what was dropped before the address counts.
    const index = composed.length - composed.trimStart().length + found
    const details = { field, index, codePoint: written.codePointAt(found) }
    textProblems.push({ code: 'ENCODING_UNSUPPORTED_CHAR', path, details })
    return written
  }
  try {
    assertMaxLength(written, FIELD_LIMITS[field], field)
  } catch (error) {
    textProblems.push({ code: 'FIELD_TOO_LONG', path, details: (error as DteError).details })
  }
  return written
}

const requiredText = (value: string | undefined, field: LimitedField, path: string): string => {
  const clean = text(value, field, path)
  if (clean === undefined) throw new DteError('MISSING_FIELD', { field: path })
  return clean
}

const finiteNumber = (value: number | undefined, path: string): number | undefined => {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new DteError('INVALID_AMOUNT', { field: path })
  return value
}

// The decimal types of the SII schema, as digits before the point and decimals after it: `Dec12_6Type` (`QtyItem`,
// `PrcItem`, `QtyRef`, `PrcRef`), `PctType` (`DescuentoPct`, `RecargoPct`, `TasaComision`) and `Dec16_2Type`
// (`ValorDR`). A number with more decimals fails the schema, and with it the whole envelope.
// On an export document, also `Dec14_4Type` (`MntFlete`, `MntSeguro`), `Dec6_4Type` (`TpoCambio`) and the
// `PesoBruto` and `PesoNeto` of `Aduana`, ten digits of which two are decimals.
const DECIMAL_TYPES = {
  quantity: { digits: 12, decimals: 6 },
  percent: { digits: 3, decimals: 2 },
  value: { digits: 16, decimals: 2 },
  amount: { digits: 14, decimals: 4 },
  rate: { digits: 6, decimals: 4 },
  weight: { digits: 8, decimals: 2 },
} as const

// Rounds a number to the decimals its type holds, half away from zero over its decimal digits as the amounts of a
// line are rounded, so what plain arithmetic gives (0.1 + 0.2) is written as the schema admits it and a percent of
// 1.005 is written 1.01, the percent the line's amounts are worked out with; a number that does not fit the digits is
// refused.
const rounded = (value: number, type: keyof typeof DECIMAL_TYPES, path: string): number => {
  const { digits, decimals } = DECIMAL_TYPES[type]
  const limit = 10 ** digits
  if (typeof value !== 'number' || !(Math.abs(value) < limit)) throw new DteError('INVALID_AMOUNT', { field: path })
  const fitted = roundHalfAwayFromZero(value, decimals)
  if (Math.abs(fitted) >= limit) throw new DteError('INVALID_AMOUNT', { field: path })
  return fitted
}

const decimal = (value: number | undefined, type: keyof typeof DECIMAL_TYPES, path: string): number | undefined =>
  value === undefined ? undefined : rounded(value, type, path)

// `FchSalida` and `FchLlegada` restrict the schema's `FechaType` to start on 2003-04-01.
const MIN_TRANSPORT_DATE = '2003-04-01'
const MAX_TRANSPORT_DATE = '2050-12-31'

const transportDate = (value: string | undefined, field: string): string | undefined => {
  if (value === undefined) return undefined
  const iso = toIsoDate(value, field)
  if (iso < MIN_TRANSPORT_DATE || iso > MAX_TRANSPORT_DATE) throw new DteError('INVALID_DATE', { field })
  return iso
}

// `HraSalida` is an `xs:time` from 00:00:00 to 23:59:59; a time without seconds is written with `:00`.
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/

const transportTime = (value: string | undefined, field: string): string | undefined => {
  if (value === undefined) return undefined
  const raw = String(value).trim()
  const match = TIME.exec(raw)
  if (match === null) throw new DteError('INVALID_TIME', { field })
  return match[2] === undefined ? `${raw}:00` : raw
}

const compact = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T

const refuse = (field: string): never => {
  throw new DteError('INVALID_OPTION', { field })
}

const missing = (field: string): never => {
  throw new DteError('MISSING_FIELD', { field })
}

// Whether the caller gave a value that would be written: an empty list writes nothing.
const given = (value: unknown): boolean => value !== undefined && !(Array.isArray(value) && value.length === 0)

// An amount above zero of a decimal type, as written: freight, insurance, an exchange rate, a sale clause total, and a
// line's quantity, price, reference quantity and reference price.
const positive = (value: number | undefined, type: keyof typeof DECIMAL_TYPES, path: string): number | undefined => {
  const fitted = decimal(value, type, path)
  if (fitted !== undefined && !(fitted > 0)) throw new DteError('INVALID_AMOUNT', { field: path })
  return fitted
}

/**
 * EN: An exchange rate checked as `createDocument` checks its `exchangeRate`: rounded half away from zero to the four
 * decimals of `TpoCambio`, and refused unless it is above zero and, rounded, below 10^6. Internal.
 * ES: Un tipo de cambio revisado como `createDocument` revisa su `exchangeRate`: redondeado, la mitad lejos de cero, a
 * los cuatro decimales de `TpoCambio`, y rechazado salvo que esté sobre cero y, redondeado, bajo 10^6. Interno.
 * @throws {DteError} EN: `INVALID_AMOUNT` with `exchangeRate` in `details.field`. ES: `INVALID_AMOUNT` con `exchangeRate` en `details.field`.
 */
export const exchangeRateOf = (value: number): number => positive(value, 'rate', 'exchangeRate') as number

// A `positiveInteger` of the schema with at most `digits` digits: a code of a customs table or a count.
const whole = (value: number | undefined, digits: number, path: string): number | undefined => {
  if (value !== undefined && !(Number.isSafeInteger(value) && value >= 1 && value < 10 ** digits))
    throw new DteError('INVALID_OPTION', { field: path })
  return value
}

// An amount of `Exportaciones` is a decimal from zero up to 99999999999999.9999, with four decimals. One that is given
// is taken as the number says it; one worked out with more digits than a number holds is refused by the arithmetic.
const MAX_EXPORT_AMOUNT = 1e14

// `Liquidacion` declares less than `Documento`: no transport, no global or line discounts and surcharges, no `RUTOtr`
// in a reference, no `MontoNF`. Each of these would be written under it and fail the schema.
const assertSettlement = (input: DocumentInput): void => {
  if ((input.globalAdjustments ?? []).length > 0) refuse('globalAdjustments')
  if (input.transport !== undefined) refuse('transport')
  input.items.forEach((item, index) => {
    if (item.discountPercent !== undefined) refuse(`items[${index}].discountPercent`)
    if (item.surchargePercent !== undefined) refuse(`items[${index}].surchargePercent`)
    if (item.withholdingAgent !== undefined) refuse(`items[${index}].withholdingAgent`)
  })
  ;(input.references ?? []).forEach((reference, index) => {
    if (reference.otherRut !== undefined) refuse(`references[${index}].otherRut`)
  })
  for (const option of NOT_IN_SETTLEMENT) if (input.options?.[option] !== undefined) refuse(`options.${option}`)
  if (input.totals?.nonBillableAmount !== undefined) refuse('totals.nonBillableAmount')
}

// A receipt has a schema of its own, which declares no transport, no commissions, no withholding, and much less of
// `IdDoc`, of the totals and of a line than the invoice's. Its issuer and receiver are another matter: what the codec
// does not write of them on a receipt, as the branch name or the activity code, which a receipt has no element for,
// is left out, so the same issuer serves an invoice and a receipt.
const assertReceipt = (input: DocumentInput): void => {
  if (input.transport !== undefined) refuse('transport')
  if (given(input.commissions)) refuse('commissions')
  if (input.withholdVat) refuse('withholdVat')
  const { options, totals } = input
  for (const [option, value] of Object.entries(options ?? {}))
    if (!RECEIPT_OPTIONS.includes(option) && given(value)) refuse(`options.${option}`)
  if (![undefined, 2].includes(options?.netAmountsIndicator)) refuse('options.netAmountsIndicator')
  for (const total of NOT_IN_RECEIPT_TOTALS) if (given(totals?.[total])) refuse(`totals.${total}`)
  input.items.forEach((item, index) => {
    for (const field of NOT_IN_RECEIPT_LINE) if (given(item[field])) refuse(`items[${index}].${field}`)
    if (!RECEIPT_EXEMPT_INDICATORS.includes(item.exemptIndicator)) refuse(`items[${index}].exemptIndicator`)
  })
}

// What an `xs:positiveInteger` of the receipts schema reads as one digit from 1 to `max`: a number, or a text with white
// space around it, a `+` or leading zeros (`' 01'` is 1). The digit, or undefined for anything else.
const DIGIT = /^[ \t\r\n]*\+?0*([1-9])[ \t\r\n]*$/

const digitOf = (value: unknown, max: number): string | undefined => {
  const match = DIGIT.exec(typeof value === 'number' || typeof value === 'string' ? String(value) : '')
  return match !== null && Number(match[1]) <= max ? match[1] : undefined
}

// A receipt's `MedioPago` is an `xs:positiveInteger` from 1 to 5, where the invoice's is a code such as `EF`: what the
// schema reads as one is written as the plain digit, `'1'` to `'5'`. Anything else fails the schema, and is refused.
const receiptPaymentMedium = (value: unknown): string | undefined =>
  value === undefined ? undefined : (digitOf(value, 5) ?? refuse('options.paymentMedium'))

// `Exportaciones` declares less than `Documento` in `IdDoc`, the totals, the transport and a line, and nothing of the
// commissions or of a withholding; its service indicator is 3 to 6, and its global adjustments apply to the exempt
// amount, the only one it has, so each one says so (`IndExeDR` 1; Formato DTE 2.5, section D). Its `FmaPagExp` is a
// code of one or two digits.
const assertExport = (input: DocumentInput): void => {
  const { options, totals, transport } = input
  if (input.pricesIncludeVat) refuse('pricesIncludeVat')
  if (input.withholdVat) refuse('withholdVat')
  if (given(input.commissions)) refuse('commissions')
  for (const option of NOT_IN_EXPORT_OPTIONS) if (options?.[option] !== undefined) refuse(`options.${option}`)
  if (options?.serviceIndicator !== undefined && !EXPORT_SERVICES.includes(options.serviceIndicator))
    refuse('options.serviceIndicator')
  const terms = options?.exportPaymentTerms
  if (terms !== undefined && !(/^\d{1,2}$/.test(terms) && Number(terms) > 0)) refuse('options.exportPaymentTerms')
  if (input.type === 110 && Number(terms) === ADVANCE_PAYMENT && options?.settlementDate === undefined)
    throw new DteError('MISSING_FIELD', { field: 'options.settlementDate' })
  for (const total of NOT_IN_EXPORT_TOTALS) if (given(totals?.[total])) refuse(`totals.${total}`)
  for (const field of NOT_IN_EXPORT_TRANSPORT) if (transport?.[field] !== undefined) refuse(`transport.${field}`)
  input.items.forEach((item, index) => {
    for (const field of NOT_IN_EXPORT_LINE) if (given(item[field])) refuse(`items[${index}].${field}`)
  })
  ;(input.globalAdjustments ?? []).forEach((adjustment, index) => {
    if (adjustment.exemptIndicator !== 1) refuse(`globalAdjustments[${index}].exemptIndicator`)
  })
  if (input.currency === undefined) throw new DteError('MISSING_FIELD', { field: 'currency' })
  if (!isCurrency(input.currency)) refuse('currency')
  // Formato DTE 2.5, field 28: on an export document a payment terms code needs its description.
  if (options?.paymentTermsCode !== undefined && options.paymentTermsNote === undefined)
    throw new DteError('MISSING_FIELD', { field: 'options.paymentTermsNote' })
}

// What only `Exportaciones` declares, and the service indicators only it admits, are refused on any other type. The
// issuer's additional identifier and the customs area, which `Documento` declares too, are refused where the root
// declares neither: a receipt and a settlement invoice, whose transport `assertSettlement` refuses first. An identifier
// that reads as nothing is none there, as on the types that take it.
const assertNotExport = (input: DocumentInput): void => {
  const documento = ofDocumento(input.type)
  if (input.currency !== undefined) refuse('currency')
  if (input.exchangeRate !== undefined) refuse('exchangeRate')
  if (input.issuer.additionalBranchCode !== undefined) refuse('issuer.additionalBranchCode')
  if (!documento && unlessBlank(input.issuer.additionalId) !== undefined) refuse('issuer.additionalId')
  if (input.receiver?.foreign !== undefined) refuse('receiver.foreign')
  if (!documento && input.transport?.customs !== undefined) refuse('transport.customs')
  ;(input.references ?? []).forEach((reference, index) => {
    if (reference.otherAdditionalId !== undefined) refuse(`references[${index}].otherAdditionalId`)
  })
  const service = input.options?.serviceIndicator
  if (service !== undefined && !(Object.values(SERVICE_INDICATORS) as readonly unknown[]).includes(service))
    refuse('options.serviceIndicator')
}

// The schemas admit `IndExe` 1 to 6 and no other value; `null` is not one of them, as a receipt's check already held.
// Formato DTE 2.5 gives `GrntDep`, the deposit guarantee for containers (field 120), to a 33, 34, 56 and 61 alone, and
// marks it 0, "no debe ir", on every other type. Its `IndExe` row admits the indicator on the other types too, without
// limiting the value 3 by type (on a settlement invoice "Sólo en caso de Liquidación-Factura que tenga ítems no
// facturables"). So on a dispatch guide (52) and a purchase invoice (46) a line with `IndExe` 3 keeps its amount and is
// in no total, as one with 4 or 5 is, and a given guarantee has no element to be written in. On a settlement invoice
// (43) and an export document this library refuses the value 3, though the format admits it there: that is a choice
// of dte-sdk, not a rule of the format. A receipt's own check refuses it before this one.
const EXEMPT_INDICATOR_VALUES: readonly unknown[] = [undefined, ...Object.values(EXEMPT_INDICATORS)]

const assertExemptIndicators = ({ type, items, totals }: DocumentInput): void => {
  const guarantee = totals?.depositGuarantee
  const refused: readonly unknown[] = type === 43 || isExport(type) ? [EXEMPT_INDICATORS.containerDeposit] : []
  items.forEach(({ exemptIndicator }, index) => {
    if (!EXEMPT_INDICATOR_VALUES.includes(exemptIndicator) || refused.includes(exemptIndicator))
      refuse(`items[${index}].exemptIndicator`)
  })
  // A guarantee of zero is none, as `calculateTotals` leaves it out. Anything else given is refused, a value that is
  // not a number too, since the checks of an export document's totals do not look at this one.
  if (guarantee !== undefined && guarantee !== 0 && !carriesDepositGuarantee(type)) refuse('totals.depositGuarantee')
}

// Formato DTE 2.5, field 118: `IVANoRet` is the VAT less the VAT withheld by product, "sólo en facturas de compra en
// que hay retención de IVA por el emisor y notas de crédito o débito que referencian facturas de compra", and "no se
// registra si es igual a 0". `DTE_v10.xsd` declares it in `Documento` alone, a whole number of 18 digits from one up
// (`MntImpType`).
const CARRIES_VAT_NOT_WITHHELD: readonly DocumentType[] = [46, 56, 61]

// Formato DTE 2.5, fields 113 and 114: a company that sells on behalf of a principal may split the VAT in its own and
// the third parties', each within the VAT ("< que IVA"). On a settlement invoice the own VAT is the VAT of the
// commissions and the rest is the third parties'. No VAT, or a commissions' VAT outside zero to the VAT, has no split.
const withVatSplit = (totals: Totals): Totals => {
  const vat = totals.vatAmount ?? 0
  const own = totals.commissions?.vatValue ?? 0
  return vat > 0 && own >= 0 && own <= vat ? { ...totals, ownVatAmount: own, thirdPartyVatAmount: vat - own } : totals
}

// Formato DTE 2.5, fields 109, 110 and 119: `MntBase`, `MntMargenCom` and `CredEC`, which `DTE_v10.xsd` declares in
// `Documento` alone (`ofDocumento`). The format gives the three to a 33, 52, 56 and 61 and marks them 0 on every other
// type. The credit, which the total takes off, is refused there, as a deposit guarantee is (field 120); the two bases,
// which move no amount, are written on an exempt invoice and a purchase invoice and told (`sectorWarnings`), as the
// principal and the requester are. A zero is none on every type, and one given to be worked out is refused beside
// explicit totals, which carry the three themselves, as `additionalTaxes` is.
const SECTOR_TOTALS = ['slaughterBase', 'marginBase', 'constructionCredit'] as const

const assertSectorTotals = (input: DocumentInput): void => {
  const { type, totals } = input
  for (const field of SECTOR_TOTALS) {
    const worked = input[field]
    if (worked !== undefined && worked !== 0 && totals !== undefined) refuse(field)
    const [value, path] = totals === undefined ? [worked, field] : [totals[field], `totals.${field}`]
    const takes = field === 'constructionCredit' ? carriesSectorTotals(type) : ofDocumento(type)
    if (value !== undefined && value !== 0 && !takes) refuse(path)
  }
}

const assertVatNotWithheld = ({ type, totals }: DocumentInput): void => {
  const amount = totals?.vatNotWithheld
  if (amount === undefined || amount === 0) return
  if (!CARRIES_VAT_NOT_WITHHELD.includes(type)) refuse('totals.vatNotWithheld')
  if (!(Number.isInteger(amount) && amount > 0 && amount < MAX_AMOUNT))
    throw new DteError('INVALID_AMOUNT', { field: 'totals.vatNotWithheld' })
}

// Formato DTE 2.5, field 7: `IndTraslado` is required on a dispatch guide (code 1), whose transfer is a sale (1) or
// another of the reasons the schema admits, 2 to 9.
const assertTransferType = (type: DocumentType, transferType: number | undefined): void => {
  if (type === 52 && transferType === undefined) throw new DteError('MISSING_FIELD', { field: 'options.transferType' })
  // The schema admits `IndTraslado` 1 to 9; the three types Res. Ex. 144/2026 names wait for a code it admits.
  if (transferType !== undefined && !(Object.values(TRANSFER_TYPES) as readonly number[]).includes(transferType))
    refuse('options.transferType')
}

// Formato DTE 2.5, field 49: `RUTMandante`, the RUT of the principal "si el total de la venta o servicio es por cuenta
// de otro el cual es responsable del IVA devengado en el período"; field 66: `RUTSolicita`, the RUT of whoever asks
// for the invoice "En casos de venta a público". `DTE_v10.xsd` declares both in the header of `Documento` alone, the
// root of a 33, 34, 46, 52, 56 and 61, so both are written on each of them; `Liquidacion`, `Exportaciones` and the
// header of a receipt declare neither, and there either is refused. The format marks one of them 0 on one type
// `Documento` serves, the principal on a purchase invoice (46) and the requester on a dispatch guide (52): "Significa
// que el dato no debe ir en un determinado documento" (page 10). No source of the SII rejects a document for it, and
// the SII rejects a document for what its header lacks, "No se rechazan documentos por errores de contenido" (page
// 11), so those two are written and told in `warnings` (`excludedByFormat`), not refused. So are the issuer's
// additional identifier (field 48, `IdAdicEmisor`, page 19) and the customs area (the sub-area TRANSPORTE.ADUANA, page
// 24), which `Documento` declares as `Exportaciones` does and the format marks 0 on every type `Documento` serves but a
// dispatch guide. Each field with the types it is marked 0 on, in the order of the XML.
const OUTSIDE_GUIDE: readonly DocumentType[] = [33, 34, 46, 56, 61]
const EXCLUDED_BY_FORMAT: readonly (readonly [string, readonly DocumentType[]])[] = [
  ['issuer.additionalId', OUTSIDE_GUIDE],
  ['principalRut', [46]],
  ['requesterRut', [52]],
  ['transport.customs', OUTSIDE_GUIDE],
]

const partyRut = (
  value: string | undefined,
  field: 'principalRut' | 'requesterRut',
  type: DocumentType,
): SiiRut | undefined => {
  if (value === undefined) return undefined
  if (!ofDocumento(type)) refuse(field)
  return toSiiRut(value, field)
}

// `written` holds the value of each field of `EXCLUDED_BY_FORMAT`, in its order.
const formatWarnings = (type: DocumentType, written: readonly unknown[]): readonly DocumentWarning[] =>
  EXCLUDED_BY_FORMAT.filter(([, types], index) => written[index] !== undefined && types.includes(type)).map(
    ([field]) => ({ rule: 'excludedByFormat', field }) as const,
  )

// The two bases on the types of `Documento` the format marks them 0 on, an exempt invoice and a purchase invoice, each
// named where the caller gave it. The other types refuse them (`assertSectorTotals`).
const sectorWarnings = (type: DocumentType, totals: Totals, path: string): readonly DocumentWarning[] =>
  carriesSectorTotals(type)
    ? []
    : (['slaughterBase', 'marginBase'] as const)
        .filter((field) => (totals[field] ?? 0) !== 0)
        .map((field) => ({ rule: 'excludedByFormat', field: `${path}${field}` }) as const)

// What `DTE_v10.xsd` declares in `Documento` alone and no other root does, `RUTProveedor` and `RznSocProveedor` of the
// issuer and `ManejoMadera`: read where it is given, and refused on any other type before it is read.
const ofDocumentoOnly = <T, R>(
  value: T | undefined,
  type: DocumentType,
  field: string,
  read: (value: T, field: string) => R,
): R | undefined => (value === undefined ? undefined : ofDocumento(type) ? read(value, field) : refuse(field))

// A text that reads as nothing is none on every type, before the type is looked at, as `text` reads it where its field
// is taken: an issuer's record that carries the key empty serves every type. A text sanitizing refuses is not blank.
const unlessBlank = (value: string | undefined): string | undefined => {
  try {
    return sanitizeText(value) === '' ? undefined : value
  } catch (error) {
    if (!(error instanceof DteError)) throw error
    return value
  }
}

// Formato DTE 2.5, section I (pages 49 and 50): "Datos de manejo de la madera", given to an invoice and a dispatch
// guide (33, 52) and marked 0 on every other type; `Documento` takes it on a 34, 46, 56 and 61 too, where it is written
// and told (`excludedByFormat`), as the principal of a purchase invoice is. In `DTE_v10.xsd` the three numbers of each
// property roll are an `xs:positiveInteger` of six digits and the reference system one of one digit; the plan, the
// notice and the coordinates are texts, each with its `FIELD_LIMITS` under its tag. The destination and the notice are
// optional, and every other field is required.
const WOOD_TYPES: readonly DocumentType[] = [33, 52]

// A block of fields, the wood's or a ticket's: refused when it is not an object, a list among them, and read field by
// field in the order of its table, each as `read` reads it, where a field `optional` does not name is required.
const blockOf = <T>(
  input: unknown,
  path: string,
  pairs: readonly (readonly [string, string])[],
  optional: RegExp,
  read: (value: unknown, tag: string, at: string) => unknown,
): T => {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) refuse(path)
  const fields = pairs.map(([field, tag]) => {
    const at = `${path}.${field}`
    const value = read((input as Readonly<Record<string, unknown>>)[field], tag, at)
    if (value === undefined && !optional.test(field)) missing(at)
    return [field, value]
  })
  return compact(Object.fromEntries(fields)) as T
}

const woodHandlingOf = (input: WoodHandling, path: string): WoodHandling =>
  blockOf(input, path, WOOD_HANDLING_TAGS, /^dest|^exec/, (value, tag, at) =>
    tag in FIELD_LIMITS
      ? text(value as string | undefined, tag as LimitedField, at)
      : whole(value as number | undefined, tag === 'SistemareferenciaMadera' ? 1 : 6, at),
  )

// The coordinates are asked "en formato Grados Decimales (DD) estándar WGS84 en su modalidad decimal" (Res. Ex. SII N°
// 75 of 2024, resolutivo 1°, number 1), "grados sexagesimales en notación decimal" (its note 1); Formato DTE 2.5, page
// 50, "en el estándar WGS84 en su modalidad decimal". The schema takes any text of 30, so a coordinate that is not a
// decimal number written with a point, within the range of the notation, 90 degrees either way for a latitude and 180
// for a longitude, is written and told (`decimalDegrees`), as one sanitizing changed from degrees, minutes and seconds.
const DECIMAL_DEGREES = /^[+-]?\d+(\.\d+)?$/
const COORDINATES = ['originLatitude', 'originLongitude', 'destinationLatitude', 'destinationLongitude'] as const

// The block on a type the format does not give it to, then each coordinate that is not in decimal degrees.
const woodWarnings = (type: DocumentType, woodHandling: WoodHandling | undefined): readonly DocumentWarning[] =>
  woodHandling === undefined
    ? []
    : [
        ...(WOOD_TYPES.includes(type) ? [] : [{ rule: 'excludedByFormat', field: 'woodHandling' } as const]),
        ...COORDINATES.filter((field) => {
          const value = woodHandling[field]
          const limit = field.endsWith('Latitude') ? 90 : 180
          return value !== undefined && !(DECIMAL_DEGREES.test(value) && Math.abs(Number(value)) <= limit)
        }).map((field) => ({ rule: 'decimalDegrees', field: `woodHandling.${field}` }) as const),
      ]

// A value that reads as nothing, `null` or a blank text, is none on every type, before the type is looked at.
const blank = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '')

// What a receipt's line alone declares in `EnvioBOLETA_v11.xsd`, `ItemEspectaculo` and `RUTMandante`: read where it is
// given on a receipt, and refused on any other type, whose line has no element for it, before it is read.
const ofReceiptLine = <R>(
  value: unknown,
  receipt: boolean,
  path: string,
  read: (value: unknown) => R,
): R | undefined => (blank(value) ? undefined : receipt ? read(value) : refuse(path))

// `FchGenera` and `FchEvento` are an `xs:dateTime` from 2010-03-10T00:00:00 to 2050-12-31T23:59:59, which Formato
// Boletas Electrónicas 4.2 (fields 9 and 13 of the detail) and the schema's annotation write `AAAA-MM-DDThh:mm:ss`: a
// text of that form, with a real date and an hour from 00 to 23, within the range, white space around it dropped.
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/

const ticketTime = (value: unknown, path: string): string | undefined => {
  if (value === undefined) return undefined
  const written = typeof value === 'string' ? value.trim() : ''
  const date = DATE_TIME.exec(written)?.[1]
  if (!(date && isIsoDate(date) && written >= '2010-03-10T00:00:00' && written <= '2050-12-31T23:59:59'))
    throw new DteError('INVALID_DATE', { field: path })
  return written
}

// `InfoTicket`, the ticket to a show of a receipt's line: its folio an `xs:positiveInteger` of six digits, its two
// dates and times, and its texts with their `FIELD_LIMITS` under their tags, a value that is no text refused. The row
// and the seat are optional, and every other field is required. `null` is no ticket on every type, before the type is
// looked at, as `null` is no kind and no principal; a blank text is no object, and is refused.
const ticketOf = (input: unknown, path: string, receipt: boolean): ShowTicket | undefined => {
  if (input === undefined || input === null) return undefined
  if (!receipt) refuse(path)
  return blockOf(input, path, SHOW_TICKET_TAGS, /^(row|seat)$/, (value, tag, at) =>
    tag === 'FolioTicket'
      ? whole(value as number | undefined, 6, at)
      : !(tag in FIELD_LIMITS)
        ? ticketTime(value, at)
        : value === undefined || value === null || typeof value === 'string'
          ? text(value as string | undefined, tag as LimitedField, at)
          : refuse(at),
  )
}

// Formato Boletas Electrónicas 4.2 asks the kind of every line of a receipt of shows (field 5 of the detail,
// "Obligatorio si el 'Indicador Servicio' es 4") and the ticket of a ticket (the area INFO TICKET, "Obligatorio si el
// 'Ítem Espectáculo' es 01"), and types the seat NUM (field 17), where the schema leaves the two optional and takes any
// seat of 3. A line without them, or whose seat, once sanitized, is not digits alone, is written as given and told,
// line by line, each in the order of the line's elements: the kind, the ticket, the seat.
const lineWarnings = (lines: readonly LineItem[], shows: boolean): readonly DocumentWarning[] =>
  lines.flatMap(({ showItem, ticket }, index) =>
    (
      [
        [shows && showItem === undefined, 'requiredByFormat', 'showItem'],
        [showItem === '01' && ticket === undefined, 'requiredByFormat', 'ticket'],
        [ticket?.seat !== undefined && !/^\d+$/.test(ticket.seat), 'numericSeat', 'ticket.seat'],
      ] as const
    )
      .filter(([told]) => told)
      .map(([, rule, field]) => ({ rule, field: `items[${index}].${field}` })),
  )

const siiBranchCode = (value: number | undefined): number | undefined => {
  if (value !== undefined && !(Number.isSafeInteger(value) && value > 0 && value <= MAX_SII_BRANCH_CODE))
    throw new DteError('INVALID_OPTION', { field: 'issuer.siiBranchCode' })
  return value
}

// Every root of `DTE_v10.xsd` asks the issuer for one to four `Acteco` (Formato DTE 2.5, field 37). A receipt has no
// element for it, and the codec leaves out of a receipt whatever it brings.
const activityCode = (value: number | undefined, receipt: boolean): number | undefined => {
  if (receipt) return value
  if (value === undefined) throw new DteError('MISSING_FIELD', { field: 'issuer.activityCode' })
  if (!(Number.isSafeInteger(value) && value > 0 && value <= MAX_ACTIVITY_CODE))
    throw new DteError('INVALID_OPTION', { field: 'issuer.activityCode' })
  return value
}

// Formato DTE 2.5, fields 38 to 40 of the header: `GuiaExport` is a dispatch guide's alone ("Sólo para Guía de
// Despacho"). Its code is required when the transfer type is 8 or 9, and the number and the date of the resolution when
// the code is 4; `FolioAut` is a `NroResolType`, a whole number of at most six digits from zero, and `FchAut` a date
// from 2003-04-01 to 2050-12-31. On a guide, one that carries nothing is left out.
const EXPORT_TRANSFERS: readonly unknown[] = [TRANSFER_TYPES.exportTransfer, TRANSFER_TYPES.exportSale]
const EXPORT_GUIDE_CODES: readonly unknown[] = [1, 2, 3, 4]

const exportGuideOf = (
  input: ExportGuideIssuer | undefined,
  type: DocumentType,
  transferType: number | undefined,
): ExportGuideIssuer | undefined => {
  const path = 'issuer.exportGuide'
  if (type !== 52) return input === undefined ? undefined : refuse(path)
  const { exceptionalTransferCode: code, authorizationFolio: folio } = input ?? {}
  if (code === undefined && EXPORT_TRANSFERS.includes(transferType))
    throw new DteError('MISSING_FIELD', { field: `${path}.exceptionalTransferCode` })
  if (code !== undefined && !EXPORT_GUIDE_CODES.includes(code)) refuse(`${path}.exceptionalTransferCode`)
  if (folio !== undefined && !(Number.isSafeInteger(folio) && folio >= 0 && folio < 1e6))
    refuse(`${path}.authorizationFolio`)
  const date = transportDate(input?.authorizationDate, `${path}.authorizationDate`)
  if (code === 4 && folio === undefined) throw new DteError('MISSING_FIELD', { field: `${path}.authorizationFolio` })
  if (code === 4 && date === undefined) throw new DteError('MISSING_FIELD', { field: `${path}.authorizationDate` })
  // `|| 0` writes a given -0 as 0, not as `-0`.
  const guide = compact({
    exceptionalTransferCode: code,
    authorizationFolio: folio === undefined ? undefined : folio || 0,
    authorizationDate: date,
  })
  return Object.keys(guide).length === 0 ? undefined : guide
}

const normalizeIssuer = (input: IssuerInput, type: DocumentType): Issuer => {
  const receipt = isReceipt(type)
  const commune = requiredText(input.commune, 'CmnaOrigen', 'issuer.commune')
  return compact({
    rut: toSiiRut(input.rut, 'issuer.rut'),
    businessName: requiredText(input.businessName, 'RznSoc', 'issuer.businessName'),
    businessActivity: requiredText(input.businessActivity, 'GiroEmis', 'issuer.businessActivity'),
    activityCode: activityCode(input.activityCode, receipt),
    // A receipt has no element for the phone and the e-mail, and carries them as they come. Every other root holds the
    // phone to the 20 characters of its `FonoType`, and the e-mail as a receipt holds its receiver's.
    phone: receipt ? input.phone : issuerPhone(input.phone),
    email: receipt ? input.email : mailAddress(input.email, 'CorreoEmisor', 'issuer.email'),
    branch: text(input.branch, 'Sucursal', 'issuer.branch'),
    siiBranchCode: siiBranchCode(input.siiBranchCode),
    address: requiredText(input.address, 'DirOrigen', 'issuer.address'),
    commune,
    city: text(input.city, 'CiudadOrigen', 'issuer.city') ?? commune,
    salespersonCode: text(input.salespersonCode, 'CdgVendedor', 'issuer.salespersonCode'),
    additionalBranchCode: text(input.additionalBranchCode, 'CodAdicSucur', 'issuer.additionalBranchCode'),
    additionalId: textOf(input.additionalId, 'IdAdicEmisor', 'issuer.additionalId'),
    supplierRut: ofDocumentoOnly(input.supplierRut, type, 'issuer.supplierRut', toSiiRut),
    supplierName: ofDocumentoOnly(unlessBlank(input.supplierName), type, 'issuer.supplierName', (name, field) =>
      text(name, 'RznSocProveedor', field),
    ),
  })
}

const FINAL_CONSUMER: Receiver = {
  rut: toSiiRut(FINAL_CONSUMER_RUT),
  businessName: 'Consumidor Final',
  address: 'Sin Direccion',
  commune: 'Santiago',
}

// The foreign receiver of an export document, left out when it brings nothing.
const normalizeForeign = (input: ReceiverInput['foreign']): Receiver['foreign'] => {
  if (input === undefined) return undefined
  const foreign = compact({
    id: text(input.id, 'NumId', 'receiver.foreign.id'),
    nationality: text(input.nationality, 'Nacionalidad', 'receiver.foreign.nationality'),
    additionalId: text(input.additionalId, 'IdAdicRecep', 'receiver.foreign.additionalId'),
  })
  return Object.keys(foreign).length > 0 ? foreign : undefined
}

const normalizeReceiver = (input: ReceiverInput | undefined, type: DocumentType): Receiver => {
  const receipt = isReceipt(type)
  const exported = isExport(type)
  if (input === undefined) {
    if (receipt) return FINAL_CONSUMER
    throw new DteError('MISSING_FIELD', { field: 'receiver' })
  }
  const rut = toSiiRut(input.rut, 'receiver.rut')
  // Formato DTE 2.5, field 50: the receiver of an export document is 55.555.555-5.
  if (exported && rut !== FOREIGN_RECEIVER_RUT) refuse('receiver.rut')
  const address = text(input.address, 'DirRecep', 'receiver.address')
  const commune = text(input.commune, 'CmnaRecep', 'receiver.commune')
  const city = text(input.city, 'CiudadRecep', 'receiver.city')
  if (!receipt && address === undefined) throw new DteError('MISSING_FIELD', { field: 'receiver.address' })
  // The receiver of an export document is abroad: no commune is asked of it (Formato DTE 2.5, field 61), and an export
  // invoice asks for its city (field 62).
  if (!receipt && !exported && commune === undefined) throw new DteError('MISSING_FIELD', { field: 'receiver.commune' })
  if (type === 110 && city === undefined) throw new DteError('MISSING_FIELD', { field: 'receiver.city' })
  return compact({
    rut,
    internalCode: text(input.internalCode, 'CdgIntRecep', 'receiver.internalCode'),
    businessName: requiredText(input.businessName, 'RznSocRecep', 'receiver.businessName'),
    foreign: normalizeForeign(input.foreign),
    // `Liquidacion` asks the receiver for `GiroRecep`; `Documento` leaves it optional.
    businessActivity:
      type === 43
        ? requiredText(input.businessActivity, 'GiroRecep', 'receiver.businessActivity')
        : text(input.businessActivity, 'GiroRecep', 'receiver.businessActivity'),
    contact: text(input.contact, 'Contacto', 'receiver.contact'),
    // An address that is changed is another address: every type writes the e-mail as the address it is, held to what
    // the envelope can carry and to the 80 characters of its schema's `MailType`. The phone is a receipt's alone, read
    // as a text of its `FonoType`; every other type has no element for it, and leaves it out unread.
    email: mailAddress(input.email, 'CorreoRecep', 'receiver.email'),
    phone: receipt ? text(input.phone, 'TelefonoRecep', 'receiver.phone') : undefined,
    address,
    commune,
    city,
    postalAddress: text(input.postalAddress, 'DirPostal', 'receiver.postalAddress'),
    postalCommune: text(input.postalCommune, 'CmnaPostal', 'receiver.postalCommune'),
    postalCity: text(input.postalCity, 'CiudadPostal', 'receiver.postalCity'),
  })
}

// `MntBaseFaena`, `MntMargComer` and `PrcConsFinal` are of the schema's `MontoType`: whole, from zero up.
const WITHHOLDING_AGENT_FIELDS = ['slaughterBase', 'marginBase', 'finalConsumerPrice'] as const

const withholdingAgentOf = (input: LineItemInput['withholdingAgent'], path: string): LineItem['withholdingAgent'] => {
  if (input === undefined) return undefined
  for (const field of WITHHOLDING_AGENT_FIELDS) {
    const value = input[field]
    if (value !== undefined && !(Number.isSafeInteger(value) && value >= 0))
      throw new DteError('INVALID_AMOUNT', { field: `${path}.withholdingAgent.${field}` })
  }
  return compact({
    slaughterBase: input.slaughterBase,
    marginBase: input.marginBase,
    finalConsumerPrice: input.finalConsumerPrice,
  })
}

type LineParts = {
  quantity?: number
  unitPrice?: number
  discountPercent?: number
  surchargePercent?: number
  wholeShares?: boolean
}
type LineShares = { readonly discountAmount: number; readonly surchargeAmount: number }

// What the document says of the amounts of its lines (Formato DTE 2.5, field 38 of the detail): `zero` when every line
// is written with an amount of zero, as on a credit note that corrects a text, and `zeroAdmitted` when a line with a
// price may be given an amount of zero, as on a dispatch guide that is not a sale. `counted` when an export invoice of
// goods asks each line for its quantity and its unit, and `otherCurrency` when a dispatch guide of a sale for export
// asks each line for its price and its amount in another currency (fields 23 and 28).
type LineContext = {
  readonly counted: boolean
  readonly zero: boolean
  readonly zeroAdmitted: boolean
  readonly otherCurrency: boolean
}

// Formato DTE 2.5, fields 23 to 28 of the detail: `OtrMnda`, the price and the amount of a line in another currency,
// which `Documento` and `Exportaciones` declare and `Liquidacion` and a receipt do not. `PrcOtrMon` is a `Dec12_6Type`
// in `Documento` and a `Dec14_4Type` in `Exportaciones`, `FctConv` a `Dec6_4Type` and the rest a `Dec14_4Type`, each
// from its smallest step up. An amount that is not given is the one field 28 defines, "(Precio Unitario en otra moneda
// * Cantidad) – Descuento en otra moneda + Recargo en otra moneda", when the line has a quantity; `Exportaciones`
// requires `MontoItemOtrMnda`, and `Documento` lets it out.

// A discount or a surcharge of zero is none, as a line's percent of zero is.
const otherCurrencyShare = (value: number | undefined, path: string): number | undefined =>
  value === 0 ? undefined : positive(value, 'amount', path)

// Twelve decimals, those of a quantity by a price of six each, over the four of the amount.
const OTHER_CURRENCY_STEP = pow10(8)

// The amount field 28 defines, worked out over the decimal digits of its parts as a line's amount in pesos is, so
// binary floating point decides no step of it: 0.33335 × 3 is 1.0001, where floating point gives 1.0000499999999999.
// An amount above zero that rounds to nothing has no value `MontoItemOtrMnda` can hold: where the element is optional
// it is left out, the caller not having given it, and where it is required the zero is refused as any other is.
const otherCurrencyAmount = (
  { unitPrice, discount = 0, surcharge = 0 }: Pick<LineOtherCurrency, 'unitPrice' | 'discount' | 'surcharge'>,
  quantity: number,
  path: string,
  required: boolean,
): number | undefined => {
  const exact =
    unitsOf(quantity, 6) * unitsOf(unitPrice, 6) + (unitsOf(surcharge, 4) - unitsOf(discount, 4)) * OTHER_CURRENCY_STEP
  const units = divide(exact, OTHER_CURRENCY_STEP)
  if (exact > ZERO && units === ZERO && !required) return undefined
  return workedOut(() => held(units, 4), path)
}

const lineOtherCurrencyOf = (
  input: LineOtherCurrency | undefined,
  path: string,
  type: DocumentType,
  quantity: number | undefined,
  required: boolean,
): LineOtherCurrency | undefined => {
  if (input === undefined) {
    if (required) throw new DteError('MISSING_FIELD', { field: path })
    return undefined
  }
  if (type === 43 || isReceipt(type)) refuse(path)
  const exported = isExport(type)
  const unitPrice = positive(input.unitPrice, exported ? 'amount' : 'quantity', `${path}.unitPrice`)
  if (unitPrice === undefined) throw new DteError('MISSING_FIELD', { field: `${path}.unitPrice` })
  const discount = otherCurrencyShare(input.discount, `${path}.discount`)
  const surcharge = otherCurrencyShare(input.surcharge, `${path}.surcharge`)
  const amount = positive(
    input.amount ??
      (quantity === undefined
        ? undefined
        : otherCurrencyAmount({ unitPrice, discount, surcharge }, quantity, path, exported || required)),
    'amount',
    `${path}.amount`,
  )
  if (exported && amount === undefined) throw new DteError('MISSING_FIELD', { field: `${path}.amount` })
  return compact({
    unitPrice,
    currency: requiredText(input.currency, 'Moneda', `${path}.currency`),
    conversionFactor: positive(input.conversionFactor, 'rate', `${path}.conversionFactor`),
    discount,
    surcharge,
    amount,
  })
}

// `IndExe` 4, an item that is not a sale, and 5, an item a guide that is not a sale takes off an earlier one.
const ZERO_LINE_INDICATORS: readonly (ExemptIndicator | undefined)[] = [
  EXEMPT_INDICATORS.notASale,
  EXEMPT_INDICATORS.deduction,
]

// `CodRef` 2: the note corrects a text of the document it references.
const CORRECTS_TEXT = 2

// The `CodRef` row of Formato DTE 2.5: a credit note that cancels the document it references (`CodRef` 1) or corrects
// a text of it (2), and a debit note that cancels a credit note (1), "DEBEN TENER UN ÚNICO DOCUMENTO DE REFERENCIA".
// The reference of a certification set, `SET`, names no document and is not counted.
const SINGLE_REFERENCE_CODES: Partial<Record<DocumentType, readonly unknown[]>> = {
  56: [1],
  61: [1, CORRECTS_TEXT],
  111: [1],
  112: [1, CORRECTS_TEXT],
}

// Formato DTE 2.5, "OBLIGATORIEDAD DE LA ZONA SEGÚN TIPO DE DOCUMENTO": the zone "Información Referencia" is code 1,
// "Dato obligatorio. El dato debe estar en el documento siempre", on a credit note and a debit note, national and of
// export, the types of the table above. The schema leaves `Referencia` optional, as one root serves every type.
const assertNoteReferences = (type: DocumentType, references: readonly ReferenceInput[], waived: boolean): void => {
  const note = SINGLE_REFERENCE_CODES[type]
  const codes = note ?? []
  const documents = references.flatMap((reference, index) => (reference.documentType === 'SET' ? [] : [index]))
  if (note !== undefined && !waived && documents.length === 0)
    throw new DteError('MISSING_FIELD', { field: 'references' })
  const single = documents.find((index) => codes.includes(references[index].code))
  const other = documents.find((index) => index !== single)
  if (single !== undefined && other !== undefined) refuse(`references[${other}]`)
}

// `QtyItem`, `PrcItem`, `QtyRef` and `PrcRef` are each a `Dec12_6Type` of `SiiTypes_v10.xsd` in every root, and a
// receipt's `QtyItem` and `PrcItem` a `Dec5Type` of `EnvioBOLETA_v11.xsd` with the same limits; both start at 0.000001:
// a quantity, a reference quantity or a reference price at or below zero, or above zero and brought to zero by its six
// decimals, would fail the schema and is refused. Formato DTE 2.5 lets a transfer
// that is not a sale leave the unit price out (field 22 of the detail): a price of zero is no price and is left out, so
// the line is written as one without a price, and one below zero is refused as the others are.
const linePrice = (value: number | undefined, path: string): number | undefined =>
  value === 0 ? undefined : positive(value, 'quantity', path)

// `EnvioBOLETA_v11.xsd` restricts a receipt's `DescuentoPct` and `RecargoPct` to 100.00 at most.
const MAX_RECEIPT_PERCENT = 100

// A line percent is a `PctType`, which starts at 0.01 in `SiiTypes_v10.xsd`: a percent of zero is no discount or
// surcharge and is left out, and a negative one is refused, as is one above zero that its two decimals bring to zero,
// a percent asked for with no share of the line. `DTE_v10.xsd` takes one up to 999.99, and a receipt up to 100. The
// rate of a commission (`TasaComision`) is a `PctType` too, and is taken the same way: one of zero is no rate.
const linePercent = (value: number | undefined, path: string, receipt: boolean): number | undefined => {
  const percent = decimal(value, 'percent', path)
  if (percent === undefined || value === 0) return undefined
  if (percent <= 0 || (receipt && percent > MAX_RECEIPT_PERCENT)) throw new DteError('INVALID_AMOUNT', { field: path })
  return percent
}

// A discount or a surcharge in percent goes with its amount (Formato DTE 2.5, fields 30 and 34 of the detail), and
// `DTE_v10.xsd` takes that amount as a whole number from one up (`MntImpType`): a percent whose share of the line
// rounds to none would be written alone, a small percent of a cheap line. The receipts schema takes an amount of
// zero, and a receipt follows the same rule all the same, so a line is written one way whatever its type. On an export
// document the same fields leave the amount optional, and the share has the four decimals of the line's amount: only a
// share those four decimals bring to none is refused, a percent that changes nothing.
const assertSharesWritten = (parts: LineParts, shares: LineShares, path: string): void => {
  for (const [percent, share, field] of [
    [parts.discountPercent, shares.discountAmount, 'discountPercent'],
    [parts.surchargePercent, shares.surchargeAmount, 'surchargePercent'],
  ] as const)
    if (percent !== undefined && share === 0) throw new DteError('INVALID_AMOUNT', { field: `${path}.${field}` })
}

// Formato DTE 2.5, field 38 of the detail: `MontoItem` is "(Precio Unitario * Cantidad) – Monto Descuento + Monto
// Recargo", so a line with a price is written with the amount they give, and a given amount that is another one would
// sit beside a price, a discount and a surcharge it does not add up with. The same field admits a zero on a dispatch
// guide that is not a sale: there a zero is taken on a line that brings no percent, since the discount or the
// surcharge of a line written as zero would add up with nothing.
const assertAmountAddsUp = (
  parts: LineParts,
  given: number | undefined,
  expected: number,
  path: string,
  zeroAdmitted: boolean,
): void => {
  if (parts.unitPrice === undefined || given === undefined || given === expected) return
  if (zeroAdmitted && given === 0 && parts.discountPercent === undefined && parts.surchargePercent === undefined) return
  throw new DteError('TOTAL_MISMATCH', { field: `${path}.amount`, expected, actual: given })
}

// Formato DTE 2.5, field 38 of the detail: `MontoItem` "debe ser cero" on a line that is not a sale (`IndExe` 4 or 5)
// and on a credit note that corrects a text, whatever its price. Such a line is written with an amount of zero, a
// given amount that is not zero is refused with the zero it must be, and a percent is refused, since its discount or
// its surcharge would add up with nothing. An export line's given amount is compared as it is written, with four
// decimals.
const zeroLine = (
  input: LineItemInput,
  path: string,
  parts: LineParts,
  type: DocumentType,
): { readonly amount: number } & LineShares => {
  for (const [percent, field] of [
    [parts.discountPercent, 'discountPercent'],
    [parts.surchargePercent, 'surchargePercent'],
  ] as const)
    if (percent !== undefined) throw new DteError('INVALID_AMOUNT', { field: `${path}.${field}` })
  const given = finiteNumber(input.amount, `${path}.amount`)
  const written =
    given !== undefined && isExport(type) && Math.abs(given) < MAX_EXPORT_AMOUNT
      ? roundHalfAwayFromZero(given, 4)
      : given
  if (written !== undefined && written !== 0)
    throw new DteError('TOTAL_MISMATCH', { field: `${path}.amount`, expected: 0, actual: written })
  return { amount: 0, discountAmount: 0, surchargeAmount: 0 }
}

// The quantity, the price and the percents of a line were checked against their schema types before it is worked out,
// so the one refusal left is an amount with more digits than a number holds, which would be written as another one:
// it is refused on the line's amount, where it would be written, with its digits.
const workedOut = <T>(work: () => T, path: string): T => {
  try {
    return work()
  } catch (error) {
    throw new DteError('INVALID_AMOUNT', { ...(error as DteError).details, field: `${path}.amount` })
  }
}

// The amounts of a line: whole pesos, or, on an export document, its currency with four decimals and whole discount
// and surcharge amounts. A given amount is taken when the line has no price, and on an export document rounded to four
// decimals; on a line with a price it is the amount the price gives, or a zero on a dispatch guide that is not a sale.
// A line that must be zero is zero.
const lineAmounts = (
  input: LineItemInput,
  path: string,
  type: DocumentType,
  parts: LineParts,
  zero: boolean,
  zeroAdmitted: boolean,
): { readonly amount: number } & LineShares => {
  if (zero) return zeroLine(input, path, parts, type)
  if (isExport(type)) {
    const given = finiteNumber(input.amount, `${path}.amount`)
    const inRange = (amount: number): boolean => amount >= 0 && amount < MAX_EXPORT_AMOUNT
    if (given !== undefined && !inRange(given)) throw new DteError('INVALID_AMOUNT', { field: `${path}.amount` })
    const computed = workedOut(() => calculateExportLineAmount(parts), path)
    assertSharesWritten(parts, computed, path)
    const rounded = given === undefined ? undefined : roundHalfAwayFromZero(given, 4)
    const amount = rounded ?? computed.amount
    if (!inRange(amount)) throw new DteError('INVALID_AMOUNT', { field: `${path}.amount` })
    assertAmountAddsUp(parts, rounded, computed.amount, path, zeroAdmitted)
    return { ...computed, amount }
  }
  const computed = workedOut(() => calculateLineAmount(parts), path)
  assertSharesWritten(parts, computed, path)
  const given = finiteNumber(input.amount, `${path}.amount`)
  // `|| 0` writes a given -0 as 0, not as `-0`.
  const amount = given === undefined ? computed.amount : given || 0
  // `MontoItem` is a whole number from zero up in `Documento` and in a receipt, and of either sign only in
  // `Liquidacion`: a line discount above 100 % leaves a line below zero.
  if (!(Number.isInteger(amount) && (type === 43 || amount >= 0)))
    throw new DteError('INVALID_AMOUNT', { field: `${path}.amount` })
  assertAmountAddsUp(parts, given, computed.amount, path, zeroAdmitted)
  return { ...computed, amount }
}

// `DescuentoMonto` and `RecargoMonto` are whole numbers from one up in every root (`MntImpType`). In pesos a share is
// one already; on an export document a share with decimals is left to its percent, which Formato DTE 2.5 admits alone
// there (fields 30 and 34 of the detail, optional on the three export documents), and the line's amount carries it.
const writtenShare = (share: number): number | undefined => (share > 0 && Number.isInteger(share) ? share : undefined)

// A percent left without its amount is told to the caller: the format asks a percent for its amount (fields 30 and 34
// of the detail), and though it leaves that amount optional on an export document, what the SII makes of a line
// written this way has not been seen.
const percentWarnings = (items: readonly LineItem[]): readonly DocumentWarning[] =>
  items.flatMap((item, index) => [
    ...(item.discountPercent !== undefined && item.discountAmount === undefined
      ? [{ formatField: 30, field: `items[${index}].discountPercent` } as const]
      : []),
    ...(item.surchargePercent !== undefined && item.surchargeAmount === undefined
      ? [{ formatField: 34, field: `items[${index}].surchargePercent` } as const]
      : []),
  ])

// Formato DTE 2.5, field 4 of the references: `FolioRef` "Debe ser cero sólo si el documento tiene encendido el
// Indicador de referencia global". The format rejects a document only for what its header lacks, so a global
// reference with another folio is told to the caller, not refused.
const referenceWarnings = (references: readonly Reference[]): readonly DocumentWarning[] =>
  references.flatMap((reference, index) =>
    reference.global && !/^0+$/.test(reference.folio)
      ? [{ rule: 'globalReferenceFolio', field: `references[${index}].folio` } as const]
      : [],
  )

// The SII's instructions for the dispatch-guide test set: "cuando una Guía de Despacho Electrónica señala un Traslado
// Interno, los datos del receptor deben coincidir con los del emisor". Formato DTE 2.5 says nothing of it at
// `IndTraslado` (field 7), so a receiver with another RUT is told to the caller, not refused.
const transferWarnings = (
  type: DocumentType,
  transferType: number | undefined,
  issuer: Issuer,
  receiver: Receiver,
): readonly DocumentWarning[] =>
  type === 52 && transferType === TRANSFER_TYPES.internalTransfer && receiver.rut !== issuer.rut
    ? [{ rule: 'internalTransferReceiver', field: 'receiver.rut' }]
    : []

// Formato DTE 2.5 leaves `OtraMoneda` optional on the three export documents; as field behaviour, the SII has rejected
// an export document that came without it.
const EXPORT_WITHOUT_PESOS: DocumentWarning = { rule: 'exportWithoutPesos', field: 'exchangeRate' }

// Formato DTE 2.5, field 50: `RUTRecep` "Corresponde al RUT del cliente", and 66666666-6 is the RUT a receipt names
// when it has no buyer to name. The SII's answer 001.003.6571.002 has a credit note that cancels a receipt of a buyer
// whose data could not be had name the issuer itself as its receiver. Neither says a document is rejected for it, and
// the certification run names it on the documents of a set that brings no receiver, so it is told, not refused.
const receiverWarnings = (type: DocumentType, receiver: Receiver): readonly DocumentWarning[] =>
  !isReceipt(type) && receiver.rut === FINAL_CONSUMER_RUT ? [{ rule: 'genericReceiver', field: 'receiver.rut' }] : []

// Res. Ex. SII N° 44 of 2025: a sale "a personas que no tengan la calidad de contribuyentes de IVA" whose amount
// "exceda las 135 unidades de fomento" is documented with a receipt that names who pays, "sus nombres y apellidos, RUT,
// forma de pago" (resolutivo 1°), from the sales documented on September 1, 2025 (resolutivo 5°), and the threshold of
// a year is the UF of December 31 of the year before (resolutivo 3°), which the caller gives. Formato Boletas
// Electrónicas 4.2 asks the same of `MedioPago` (field 10 of the header, "Obligatorio cuando Monto total > 135 UF") and
// of `RUTRecep` (field 18). Neither says the SII rejects the receipt, and resolutivo 4° punishes what is not done by
// article 97 N° 10 of the Código Tributario, so it is told. Field 19 of the format asks for the internal code
// (`CdgIntRecep`) above 135 UF too, which the resolution does not name; it is not told, since it would be told of every
// receipt that names its buyer by RUT alone. The total and the UF are compared in cents, exactly. The 135 is the
// threshold in force: "durante los años 2025 y 2026 el umbral será de 135 unidades de fomento o su equivalente en moneda
// extranjera. En los años siguientes, se mantendrá este monto mientras no se dicte la resolución" that may set another,
// which "en ningún caso podrá ser inferior a las 50 unidades de fomento ni superior a 135 unidades de fomento"
// (considerandos 4° and 3°). The figure is a constant and not an option: a resolution that sets another changes it here.
const THRESHOLD_UF = BigInt(135)
const THRESHOLD_FROM = '2025-09-01'

// The UF is a figure of five digits: 38 416.69 at the end of 2024, by the threshold Res. Ex. SII N° 44 of 2025 gives for
// 2025. A value below 10 000, or of 1 000 000 and up, is no UF, and the threshold in pesos given in its place, of seven
// digits, would silence the rule for any receipt below 135 times it. No source states these bounds: they guard against
// that mistake.
const MIN_UF = 10_000
const MAX_UF = 1_000_000

const ufValueOf = (value: number | undefined): number | undefined => {
  const uf = decimal(value, 'value', 'ufValue')
  if (uf !== undefined && !(uf >= MIN_UF && uf < MAX_UF)) throw new DteError('INVALID_AMOUNT', { field: 'ufValue' })
  return uf
}

const thresholdWarnings = (
  issueDate: string,
  ufValue: number | undefined,
  totals: Totals,
  paymentMedium: string | undefined,
  receiver: Receiver,
): readonly DocumentWarning[] => {
  if (ufValue === undefined || issueDate < THRESHOLD_FROM) return []
  if (!(unitsOf(totals.totalAmount, 2) > THRESHOLD_UF * unitsOf(ufValue, 2))) return []
  return [
    ...(paymentMedium === undefined
      ? [{ rule: 'receiptAboveThreshold', field: 'options.paymentMedium' } as const]
      : []),
    ...(receiver.rut === FINAL_CONSUMER_RUT ? [{ rule: 'receiptAboveThreshold', field: 'receiver.rut' } as const] : []),
  ]
}

const normalizeItem = (input: LineItemInput, index: number, type: DocumentType, context: LineContext): LineItem => {
  const path = `items[${index}]`
  const { counted } = context
  const unitPrice = linePrice(input.unitPrice, `${path}.unitPrice`)
  // A priced line is computed with a quantity of 1 when it brings none, and is written with it; a price of zero is no
  // price. A dispatch guide needs the quantity on every line (Formato DTE 2.5, field 15), priced or not; an export
  // invoice of goods asks each line for its quantity and its unit (fields 15 and 21), which `counted` says.
  const quantity =
    positive(input.quantity, 'quantity', `${path}.quantity`) ?? (unitPrice !== undefined || type === 52 ? 1 : undefined)
  if (counted && quantity === undefined) throw new DteError('MISSING_FIELD', { field: `${path}.quantity` })
  const countedUnit = counted ? text(input.unit, 'UnmdItem', `${path}.unit`) : undefined
  if (counted && countedUnit === undefined) throw new DteError('MISSING_FIELD', { field: `${path}.unit` })
  const receipt = isReceipt(type)
  const discountPercent = linePercent(input.discountPercent, `${path}.discountPercent`, receipt)
  // `PrcItem` is written with the decimals asked for: fewer than the price has would write another price than the one
  // the amount is worked out with, or a price of zero.
  const decimals = input.unitPriceDecimals
  if (
    decimals !== undefined &&
    !(
      Number.isInteger(decimals) &&
      decimals >= 0 &&
      decimals <= 6 &&
      (unitPrice === undefined || roundHalfAwayFromZero(unitPrice, decimals) === unitPrice)
    )
  )
    throw new DteError('INVALID_OPTION', { field: `${path}.unitPriceDecimals` })
  const surchargePercent = linePercent(input.surchargePercent, `${path}.surchargePercent`, receipt)
  const parts = { quantity, unitPrice, discountPercent, surchargePercent, wholeShares: input.wholeShares === true }
  const zero = context.zero || ZERO_LINE_INDICATORS.includes(input.exemptIndicator)
  const computed = lineAmounts(input, path, type, parts, zero, context.zeroAdmitted)
  if ((input.additionalTaxCodes ?? []).length > MAX_LINE_TAX_CODES) refuse(`${path}.additionalTaxCodes`)
  const settledDocumentType = text(input.settledDocumentType, 'TpoDocLiq', `${path}.settledDocumentType`)
  // `TpoDocLiq` is a line of `Liquidacion`: required there, and declared nowhere else.
  if (type === 43 && settledDocumentType === undefined)
    throw new DteError('MISSING_FIELD', { field: `${path}.settledDocumentType` })
  if (type !== 43 && settledDocumentType !== undefined) refuse(`${path}.settledDocumentType`)
  const exemptIndicator = input.exemptIndicator ?? (input.exempt || isExemptType(type) ? 1 : undefined)
  // `ItemEspectaculo` is written as the format's code, `01` or `02`.
  const showItem = ofReceiptLine(
    input.showItem,
    receipt,
    `${path}.showItem`,
    (value) => `0${digitOf(value, 2) ?? refuse(`${path}.showItem`)}` as LineItem['showItem'],
  )
  const principalRut = ofReceiptLine(input.principalRut, receipt, `${path}.principalRut`, (value) =>
    toSiiRut(value as string, `${path}.principalRut`),
  )
  return compact({
    lineNumber: index + 1,
    codes: input.codes,
    settledDocumentType,
    exemptIndicator,
    showItem,
    principalRut,
    withholdingAgent: withholdingAgentOf(input.withholdingAgent, path),
    name: requiredText(input.name, 'NmbItem', `${path}.name`),
    ticket: ticketOf(input.ticket, `${path}.ticket`, receipt),
    description: text(input.description, 'DscItem', `${path}.description`),
    referenceQuantity: positive(input.referenceQuantity, 'quantity', `${path}.referenceQuantity`),
    referenceUnit: text(input.referenceUnit, 'UnmdRef', `${path}.referenceUnit`),
    referencePrice: positive(input.referencePrice, 'quantity', `${path}.referencePrice`),
    quantity,
    unit: counted ? countedUnit : text(input.unit, 'UnmdItem', `${path}.unit`),
    unitPrice,
    unitPriceDecimals: unitPrice === undefined ? undefined : decimals,
    otherCurrency: lineOtherCurrencyOf(
      input.otherCurrency,
      `${path}.otherCurrency`,
      type,
      quantity,
      context.otherCurrency,
    ),
    discountPercent,
    discountAmount: writtenShare(computed.discountAmount),
    surchargePercent,
    surchargeAmount: writtenShare(computed.surchargeAmount),
    additionalTaxCodes: input.additionalTaxCodes,
    amount: computed.amount,
  })
}

// The withheld amount is the rate by the sum of the lines that carry the code of the withholding (Formato DTE 2.5,
// field 117), so when the totals worked out here withhold the whole VAT, each line that VAT is charged on carries the
// code, unless it brings codes of its own. A line with an exempt indicator pays no VAT: it gets none, and the code of
// that withholding it brings is dropped, so that the line that brings it is the line that gets it. Beside the
// withholding of the whole VAT a line brings no other code.
const withTotalWithholdingCode = (items: readonly LineItem[], withheld: boolean): readonly LineItem[] =>
  items.map((item) => {
    const { additionalTaxCodes, ...rest } = item
    if (item.exemptIndicator !== undefined)
      return additionalTaxCodes?.includes(WITHHOLDING_TAX_CODES.totalVatWithholding) ? rest : item
    return withheld && additionalTaxCodes === undefined
      ? { ...item, additionalTaxCodes: [WITHHOLDING_TAX_CODES.totalVatWithholding] }
      : item
  })

// Formato DTE 2.5, field 117: the amount of a tax is worked out over the lines that carry its code, so a line's code
// names a tax of the totals (`ImptoReten`, fields 115 to 117). Totals given by hand are the caller's to add up, but a
// code a line with an amount carries and they leave out is a tax the document claims and does not charge, and it is
// refused. A line at zero adds nothing to a tax, as a zero VAT withholds nothing, and its code is left as it came.
//
// `TipoImp` and `CodImpAdic` are an `ImpAdicDTEType` of `SiiTypes_v10.xsd`, which lists the 40 codes of the table of
// the format and four it does not describe: a code outside those 44 fails the schema, in the totals or on a line.
const assertTaxesInTotals = (lines: readonly LineItem[], totals: Totals): void => {
  const withholdings = totals.withholdings ?? []
  const listed = (taxCode: number): boolean => isAdditionalTaxCode(taxCode) || UNDESCRIBED_TAX_CODES.includes(taxCode)
  withholdings.forEach(({ taxCode }, index) => {
    if (!listed(taxCode))
      throw new DteError('INVALID_OPTION', { field: `totals.withholdings[${index}].taxCode`, taxCode })
  })
  lines.forEach((line, index) => {
    for (const taxCode of line.additionalTaxCodes ?? [])
      if (!listed(taxCode))
        throw new DteError('INVALID_OPTION', { field: `items[${index}].additionalTaxCodes`, taxCode })
  })
  for (const line of lines)
    for (const taxCode of line.amount === 0 ? [] : (line.additionalTaxCodes ?? []))
      if (!withholdings.some((withholding) => withholding.taxCode === taxCode))
        throw new DteError('MISSING_FIELD', { field: 'totals.withholdings', taxCode })
}

const normalizeReference = (input: ReferenceInput, index: number): Reference =>
  compact({
    lineNumber: index + 1,
    documentType: input.documentType,
    global: input.global ? (true as const) : undefined,
    folio: String(input.folio),
    otherRut: input.otherRut === undefined ? undefined : toSiiRut(input.otherRut, `references[${index}].otherRut`),
    otherAdditionalId: text(input.otherAdditionalId, 'IdAdicOtr', `references[${index}].otherAdditionalId`),
    date: toIsoDate(input.date, `references[${index}].date`),
    code: input.code,
    reason: text(input.reason, 'RazonRef', `references[${index}].reason`),
  })

// The receipts schema gives `Referencia` its own shape: a type and a folio that are optional texts, a free-text code
// and the reason; no date.
const normalizeReceiptReference = (input: ReceiptReferenceInput, index: number): ReceiptReference => {
  const path = `receiptReferences[${index}]`
  return compact({
    lineNumber: index + 1,
    documentType:
      input.documentType === undefined
        ? undefined
        : text(String(input.documentType), 'TpoDocRef', `${path}.documentType`),
    folio: input.folio === undefined ? undefined : text(String(input.folio), 'FolioRef', `${path}.folio`),
    code: text(input.code, 'CodRef', `${path}.code`),
    reason: text(input.reason, 'RazonRef', `${path}.reason`),
  })
}

// `ValorDR` is a `Dec16_2Type` in `DTE_v10.xsd` and a `Dec1Type` in `EnvioBOLETA_v11.xsd`, both from 0.01 up: a value
// below it, or one its two decimals bring to zero, fails the schema, and a negative one would turn a discount into a
// surcharge, which is `TpoMov`'s to say.
const normalizeAdjustment = (input: GlobalAdjustmentInput, index: number): GlobalAdjustment => {
  const path = `globalAdjustments[${index}].value`
  const value = rounded(input.value, 'value', path)
  if (!(value > 0)) throw new DteError('INVALID_AMOUNT', { field: path })
  return compact({
    lineNumber: index + 1,
    kind: input.kind,
    valueType: input.valueType,
    value,
    description: text(input.description, 'GlosaDR', `globalAdjustments[${index}].description`),
    exemptIndicator: input.exemptIndicator,
  })
}

// The schema asks every line for `ValComNeto` and `ValComExe`, so a line needs one of them and gets the other as
// zero. Its `ValComIVA` is the caller's or, without one, its net value by the VAT rate, left out when that is zero.
const normalizeCommission = (input: CommissionLineInput, index: number): CommissionLine => {
  const path = `commissions[${index}]`
  const netValue = finiteNumber(input.netValue, `${path}.netValue`)
  const exemptValue = finiteNumber(input.exemptValue, `${path}.exemptValue`)
  if (netValue === undefined && exemptValue === undefined)
    throw new DteError('MISSING_FIELD', { field: `${path}.netValue` })
  return compact({
    lineNumber: index + 1,
    kind: input.kind,
    description: requiredText(input.description, 'Glosa', `${path}.description`),
    rate: linePercent(input.rate, `${path}.rate`, false),
    netValue: netValue ?? 0,
    exemptValue: exemptValue ?? 0,
    vatValue: finiteNumber(input.vatValue, `${path}.vatValue`) ?? (commissionVat(netValue ?? 0) || undefined),
  })
}

// `DTE_v10.xsd` asks every informative subtotal for its `GlosaSTI`; `EnvioBOLETA_v11.xsd` leaves it optional.
const normalizeSubtotal = (input: SubtotalInfo, index: number, receipt: boolean): SubtotalInfo =>
  compact({
    ...input,
    description: receipt
      ? text(input.description, 'GlosaSTI', `subtotals[${index}].description`)
      : requiredText(input.description, 'GlosaSTI', `subtotals[${index}].description`),
  })

// A value given where an object is asked: only an object whose tag is `Object`, as a literal, an object made by a class
// of the caller's or one with no prototype are, is read; `null`, a list, a text, a number, a boolean, a function and
// every other built-in object (a date, a `String` object, a map…), whose fields an area does not have, are refused.
const assertObject = (value: unknown, path: string): void => {
  if (Object.prototype.toString.call(value) !== '[object Object]') refuse(path)
}

// A text of the customs area or the issuer's additional identifier, read as `text` reads every text: `null` is none and
// a number, a bigint or a boolean is written as its text. An object, a list, a function or a symbol, which `String`
// would write as another text, is refused.
const textOf = (value: unknown, field: LimitedField, path: string): string | undefined =>
  value !== null && ['object', 'function', 'symbol'].includes(typeof value)
    ? refuse(path)
    : text(value as string | undefined, field, path)

// The issuer's phone, or the two `DTE_v10.xsd` takes (`Telefono`, `maxOccurs="2"`; Formato DTE 2.5, field 35, "Hasta 2
// Repeticiones"), given as a list, as a document read back carries them. Each is read as a text, one that reads as
// nothing is left out, and one alone is carried as a text.
const issuerPhone = (value: unknown): Issuer['phone'] => {
  if (!Array.isArray(value)) return textOf(value, 'Telefono', 'issuer.phone')
  if (value.length > 2) return refuse('issuer.phone')
  const phones = Array.from(value, (phone, index) => textOf(phone, 'Telefono', `issuer.phone[${index}]`)).filter(
    (phone) => phone !== undefined,
  )
  return phones.length > 1 ? phones : phones[0]
}

const normalizePackage = (input: PackageType, index: number): PackageType => {
  const path = `transport.customs.packages[${index}]`
  assertObject(input, path)
  return compact({
    code: whole(input.code, 3, `${path}.code`),
    count: whole(input.count, 10, `${path}.count`),
    marks: textOf(input.marks, 'Marcas', `${path}.marks`),
    containerId: textOf(input.containerId, 'IdContainer', `${path}.containerId`),
    seal: textOf(input.seal, 'Sello', `${path}.seal`),
    sealIssuer: textOf(input.sealIssuer, 'EmisorSello', `${path}.sealIssuer`),
  })
}

// The customs area: codes of one to four digits, counts, weights with two decimals and amounts with four, and the
// texts with their limits. What Formato DTE 2.5 asks of an export invoice is checked by `assertCustoms`. On a type of
// `Documento` an area that writes no element of its own, once every shape is checked, is none, as a blank identifier
// is: given empty, or with no value but texts that read as nothing, an empty list of packages and keys the area does
// not have. An export note writes it empty, as before.
const normalizeCustoms = (input: CustomsInput | undefined, documento: boolean): Customs | undefined => {
  if (input === undefined) return undefined
  const path = 'transport.customs'
  assertObject(input, path)
  const { packages } = input
  // A list, of at most 10: anything else, `null` included, is refused.
  if (packages !== undefined && !(Array.isArray(packages) && packages.length <= MAX_PACKAGE_TYPES))
    refuse(`${path}.packages`)
  const customs = compact({
    saleModality: whole(input.saleModality, 2, `${path}.saleModality`),
    saleClause: whole(input.saleClause, 2, `${path}.saleClause`),
    saleClauseTotal: positive(input.saleClauseTotal, 'value', `${path}.saleClauseTotal`),
    transportRoute: whole(input.transportRoute, 2, `${path}.transportRoute`),
    transportName: textOf(input.transportName, 'NombreTransp', `${path}.transportName`),
    carrierRut: input.carrierRut === undefined ? undefined : toSiiRut(input.carrierRut, `${path}.carrierRut`),
    carrierName: textOf(input.carrierName, 'NomCiaTransp', `${path}.carrierName`),
    carrierAdditionalId: textOf(input.carrierAdditionalId, 'IdAdicTransp', `${path}.carrierAdditionalId`),
    booking: textOf(input.booking, 'Booking', `${path}.booking`),
    operator: textOf(input.operator, 'Operador', `${path}.operator`),
    loadingPort: whole(input.loadingPort, 4, `${path}.loadingPort`),
    loadingPortAdditionalId: textOf(input.loadingPortAdditionalId, 'IdAdicPtoEmb', `${path}.loadingPortAdditionalId`),
    unloadingPort: whole(input.unloadingPort, 4, `${path}.unloadingPort`),
    unloadingPortAdditionalId: textOf(
      input.unloadingPortAdditionalId,
      'IdAdicPtoDesemb',
      `${path}.unloadingPortAdditionalId`,
    ),
    tare: whole(input.tare, 7, `${path}.tare`),
    tareUnit: whole(input.tareUnit, 2, `${path}.tareUnit`),
    grossWeight: decimal(input.grossWeight, 'weight', `${path}.grossWeight`),
    grossWeightUnit: whole(input.grossWeightUnit, 2, `${path}.grossWeightUnit`),
    netWeight: decimal(input.netWeight, 'weight', `${path}.netWeight`),
    netWeightUnit: whole(input.netWeightUnit, 2, `${path}.netWeightUnit`),
    totalItems: whole(input.totalItems, 18, `${path}.totalItems`),
    totalPackages: whole(input.totalPackages, 18, `${path}.totalPackages`),
    // `Array.from` reads a hole as `undefined`, which the package's own check refuses, where `map` passes over it.
    packages: packages && Array.from(packages, normalizePackage),
    freight: positive(input.freight, 'amount', `${path}.freight`),
    insurance: positive(input.insurance, 'amount', `${path}.insurance`),
    receiverCountry: whole(input.receiverCountry, 3, `${path}.receiverCountry`),
    destinationCountry: whole(input.destinationCountry, 3, `${path}.destinationCountry`),
  })
  return documento && !Object.values(customs).some(given) ? undefined : customs
}

// What Formato DTE 2.5 asks of the customs area: package types only with their total (the table of package types,
// after field 95, "Sólo si se ha entregado la información de Total de Bultos"), on every type that writes the area; on
// an export invoice the receiver's country (field 104) and, unless its service indicator excuses them, the sale
// modality, clause and total and the route; and on an export invoice and a dispatch guide, which the format marks 2
// both, each weight with its unit (fields 89, 91 and 93) and the marks of each package that is not a container (field
// 98). Field 91 gives a guide a condition of its own, "En Guías: obligatorio sólo para Indicador tipo traslado = 8 y 9",
// so a guide's gross weight is asked for its unit on a transfer for export alone. What the format asks of a guide of
// such a transfer and of no export invoice (the ports, the gross weight and the total of packages, fields 84, 86, 90
// and 95) is not asked here.
const assertCustoms = (
  customs: Customs | undefined,
  type: DocumentType,
  service: unknown,
  transferType: number | undefined,
): void => {
  const path = 'transport.customs'
  const missing = (field: string): never => {
    throw new DteError('MISSING_FIELD', { field: `${path}.${field}` })
  }
  if (given(customs?.packages) && customs?.totalPackages === undefined) missing('totalPackages')
  if (type === 110) {
    if (customs?.receiverCountry === undefined) missing('receiverCountry')
    if (!SERVICES_WITHOUT_SALE.includes(service))
      for (const field of ['saleModality', 'saleClause', 'saleClauseTotal'] as const)
        if (customs?.[field] === undefined) missing(field)
    if (!SERVICES_WITHOUT_ROUTE.includes(service) && customs?.transportRoute === undefined) missing('transportRoute')
  } else if (type !== 52) return
  for (const [measure, unit] of [
    ['tare', 'tareUnit'],
    ['grossWeight', 'grossWeightUnit'],
    ['netWeight', 'netWeightUnit'],
  ] as const)
    if (
      customs?.[measure] !== undefined &&
      customs[unit] === undefined &&
      (type === 110 || measure !== 'grossWeight' || EXPORT_TRANSFERS.includes(transferType))
    )
      missing(unit)
  customs?.packages?.forEach((pack, index) => {
    if (!CONTAINER_PACKAGES.includes(pack.code) && pack.marks === undefined) missing(`packages[${index}].marks`)
  })
}

const normalizeTransport = (input: TransportInput | undefined, documento: boolean): Transport | undefined =>
  input === undefined
    ? undefined
    : compact({
        licensePlate: text(input.licensePlate, 'Patente', 'transport.licensePlate'),
        trailerLicensePlate: text(input.trailerLicensePlate, 'PatenteCarro', 'transport.trailerLicensePlate'),
        carrierRut: input.carrierRut === undefined ? undefined : toSiiRut(input.carrierRut, 'transport.carrierRut'),
        driver:
          input.driver === undefined
            ? undefined
            : {
                rut: toSiiRut(input.driver.rut, 'transport.driver.rut'),
                name: requiredText(input.driver.name, 'NombreChofer', 'transport.driver.name'),
              },
        destinationAddress: text(input.destinationAddress, 'DirDest', 'transport.destinationAddress'),
        destinationCommune: text(input.destinationCommune, 'CmnaDest', 'transport.destinationCommune'),
        destinationCity: text(input.destinationCity, 'CiudadDest', 'transport.destinationCity'),
        departureDate: transportDate(input.departureDate, 'transport.departureDate'),
        departureTime: transportTime(input.departureTime, 'transport.departureTime'),
        arrivalDate: transportDate(input.arrivalDate, 'transport.arrivalDate'),
        customs: normalizeCustoms(input.customs, documento),
      })

// An adjustment of an export document given as an amount carries that amount in pesos too, when the document brings
// its exchange rate: Formato DTE 2.5 marks `ValorDROtrMnda` required on the three export documents and says it applies
// to the amounts of discounts and surcharges (field 6 of the global discounts and surcharges). A percent is the same
// in any currency, and is written alone.
const adjustmentInPesos = (adjustment: GlobalAdjustment, rate: number | undefined): GlobalAdjustment =>
  rate === undefined || adjustment.valueType !== 'amount'
    ? adjustment
    : { ...adjustment, otherCurrencyValue: convertToPesos(adjustment.value, rate) }

// The totals of an export document in pesos, when it brings the exchange rate: `PESO CL`, as Formato DTE 2.5 asks
// (fields 129 to 132 and 138), each amount `convertToPesos` of the document's.
const otherCurrencyOf = (rate: number | undefined, totals: Totals): OtherCurrency | undefined =>
  rate === undefined
    ? undefined
    : {
        currency: CHILEAN_PESO,
        exchangeRate: rate,
        exemptAmount: convertToPesos(totals.exemptAmount ?? 0, rate),
        totalAmount: convertToPesos(totals.totalAmount, rate),
      }

const buildDocument = (
  input: DocumentInput,
  options: CreateDocumentOptions,
  waivers: CreateDocumentWaivers,
): Document => {
  if (!isDocumentType(input.type)) throw new DteError('INVALID_DOCUMENT_TYPE', { type: input.type })
  if (!Number.isInteger(input.folio) || input.folio <= 0) throw new DteError('INVALID_FOLIO', { folio: input.folio })
  const type = input.type
  const receipt = isReceipt(type)
  const exported = isExport(type)
  const issueDate = input.issueDate === undefined ? chileDate(options.now) : toIsoDate(input.issueDate, 'issueDate')
  const issuer = normalizeIssuer(input.issuer, type)
  const receiver = normalizeReceiver(input.receiver, type)
  if (input.items.length === 0) throw new DteError('MISSING_FIELD', { field: 'items' })
  if (input.items.length > (receipt ? MAX_RECEIPT_LINES : MAX_LINES)) refuse('items')
  if (type === 43) assertSettlement(input)
  if (exported) assertExport(input)
  else assertNotExport(input)
  if (receipt) assertReceipt(input)
  // `IndMntNeto` and `RUTProvSW` are a receipt's: no other document declares them. The threshold of 135 UF is a
  // receipt's too. The receiver's phone, which only a receipt declares too, is left out of the others, as the issuer's
  // phone is left out of a receipt.
  else if (input.options?.netAmountsIndicator !== undefined) refuse('options.netAmountsIndicator')
  else if (input.softwareProviderRut !== undefined) refuse('softwareProviderRut')
  else if (input.ufValue !== undefined) refuse('ufValue')
  const paymentMedium = receipt ? receiptPaymentMedium(input.options?.paymentMedium) : input.options?.paymentMedium
  const softwareProviderRut =
    input.softwareProviderRut === undefined ? undefined : toSiiRut(input.softwareProviderRut, 'softwareProviderRut')
  const principalRut = partyRut(input.principalRut, 'principalRut', type)
  const requesterRut = partyRut(input.requesterRut, 'requesterRut', type)
  if ((input.commissions ?? []).length > MAX_COMMISSIONS) refuse('commissions')
  if ((input.globalAdjustments ?? []).length > MAX_GLOBAL_ADJUSTMENTS) refuse('globalAdjustments')
  if ((input.options?.payments ?? []).length > MAX_PAYMENTS) refuse('options.payments')
  if ((input.references ?? []).length > MAX_REFERENCES) refuse('references')
  if ((input.receiptReferences ?? []).length > MAX_REFERENCES) refuse('receiptReferences')
  const service = input.options?.serviceIndicator
  const counted = type === 110 && !SERVICES_WITHOUT_SALE.includes(service)
  const cited = input.references ?? []
  assertNoteReferences(type, cited, waivers.unreferencedNote === true)
  assertExemptIndicators(input)
  assertVatNotWithheld(input)
  assertSectorTotals(input)
  if (input.splitVat && (type !== 43 || input.totals !== undefined)) refuse('splitVat')
  if (given(input.additionalTaxes) && input.totals !== undefined) refuse('additionalTaxes')
  assertTransferType(type, input.options?.transferType)
  // What a transfer for an export asks of a guide, unless the caller of `createDocumentWith` waives it. It is asked
  // for once the texts of the issuer and of the receiver are read, so the problems of those texts are still told.
  const exportTransfer = waivers.bareExportGuide === true ? undefined : input.options?.transferType
  const exportGuide = exportGuideOf(input.issuer.exportGuide, type, exportTransfer)
  // Formato DTE 2.5, field 38 of the detail: every line of a credit note that corrects a text is zero, and a line of a
  // dispatch guide whose transfer is not a sale may be. Field 7 makes 1 the sale and every value above it a transfer
  // "por otros motivos que no corresponden a venta", so 9, whose label reads "Venta para exportación", is not a sale
  // here, as field 38 reads "Guía de despacho NO VENTA (Según campo Indicador Tipo de traslado de bienes del
  // encabezado)" and `IndExe` 4 calls a sale guide one "con Indicador Tipo de Traslado de Bienes igual a 1".
  // A `SET` reference names no document, so its code makes no note one that corrects a text, as it counts for no
  // reference above.
  const zero =
    (type === 61 || type === 112) &&
    cited.some(({ documentType, code }) => documentType !== 'SET' && code === CORRECTS_TEXT)
  const context: LineContext = {
    counted,
    zero,
    zeroAdmitted: type === 52 && input.options?.transferType !== TRANSFER_TYPES.sale,
    otherCurrency: type === 52 && exportTransfer === TRANSFER_TYPES.exportSale,
  }
  // A note written at zero has nothing for a global adjustment to apply to nor a total to take a commission off.
  if (zero && given(input.globalAdjustments)) refuse('globalAdjustments[0]')
  if (zero && given(input.commissions)) refuse('commissions[0]')
  const lines = input.items.map((item, index) => normalizeItem(item, index, type, context))
  // A receipt's `Referencia` has no date: the invoice shape would fail the receipts schema, and the other way round.
  if (receipt && cited.length > 0) throw new DteError('INVALID_OPTION', { field: 'references' })
  if (!receipt && (input.receiptReferences ?? []).length > 0)
    throw new DteError('INVALID_OPTION', { field: 'receiptReferences' })
  const references = cited.map(normalizeReference)
  const receiptReferences = (input.receiptReferences ?? []).map(normalizeReceiptReference)
  const subtotals = (input.subtotals ?? []).map((subtotal, index) => normalizeSubtotal(subtotal, index, receipt))
  const globalAdjustments = (input.globalAdjustments ?? []).map(normalizeAdjustment)
  const commissions = (input.commissions ?? []).map(normalizeCommission)
  const transport = normalizeTransport(input.transport, ofDocumento(type))
  assertCustoms(transport?.customs, type, service, input.options?.transferType)
  const woodHandling = ofDocumentoOnly(input.woodHandling, type, 'woodHandling', woodHandlingOf)
  const exchangeRate = positive(input.exchangeRate, 'rate', 'exchangeRate')
  const ufValue = ufValueOf(input.ufValue)
  const withoutPayment = Number(input.options?.exportPaymentTerms) === WITHOUT_PAYMENT
  const computed =
    input.totals ??
    calculateTotals(lines, {
      type,
      pricesIncludeVat: input.pricesIncludeVat,
      vatRate: VAT_RATE,
      globalAdjustments,
      withholdVat: input.withholdVat,
      // The lines as the caller gave them, checked above: the summary's VAT depends on whether a line states its own.
      commissions: input.commissions,
      withoutPayment,
      additionalTaxes: input.additionalTaxes,
      slaughterBase: input.slaughterBase,
      marginBase: input.marginBase,
      constructionCredit: input.constructionCredit,
    })
  if (input.totals !== undefined) assertTaxesInTotals(lines, input.totals)
  if ((computed.withholdings ?? []).length > MAX_TAXES) refuse('totals.withholdings')
  const totals = input.splitVat ? withVatSplit(computed) : computed
  // Totals the caller gave are the caller's to match with the lines; what the SII checks over the totals themselves is
  // checked here, on them and on the ones worked out.
  if (exported) assertExportTotals(totals, withoutPayment)
  else assertTotals(type, totals)
  const grossPrices = input.pricesIncludeVat === true
  // Where the caller gave the bases and the credit: beside the lines, or in the totals.
  const sectorPath = input.totals === undefined ? '' : 'totals.'
  const warnings = [
    ...totalsWarnings(type, totals),
    ...(exported ? percentWarnings(lines) : []),
    ...lineWarnings(lines, receipt && service === SERVICE_INDICATORS.shows),
    ...referenceWarnings(references),
    ...transferWarnings(type, input.options?.transferType, issuer, receiver),
    ...(exported && exchangeRate === undefined ? [EXPORT_WITHOUT_PESOS] : []),
    ...receiverWarnings(type, receiver),
    ...formatWarnings(type, [issuer.additionalId, principalRut, requesterRut, transport?.customs]),
    ...sectorWarnings(type, totals, sectorPath),
    ...woodWarnings(type, woodHandling),
    ...thresholdWarnings(issueDate, ufValue, totals, paymentMedium, receiver),
    ...taxWarnings(
      totals.withholdings ?? [],
      lines,
      input.totals === undefined ? (input.additionalTaxes ?? []) : undefined,
      grossPrices,
      globalAdjustments,
      // An advance VAT on the slaughter of meat is held to the base only where the format gives `MntBase`.
      carriesSectorTotals(type) ? totals.slaughterBase : undefined,
    ),
    // Totals the caller gave are held to what the lines add up to. Formato DTE 2.5 marks the net amount, the exempt
    // amount and the VAT optional on a dispatch guide alone, and `Exportaciones` has totals of its own.
    ...(input.totals === undefined || exported
      ? []
      : handTotalsWarnings(
          totals,
          lines,
          globalAdjustments,
          grossPrices,
          type === 52,
          CARRIES_VAT_NOT_WITHHELD.includes(type),
        )),
    ...creditWarnings(totals, sectorPath),
  ]
  // Only the withholding of the whole VAT is summed over lines that carry no code: every other is the lines' own.
  const asked = input.totals === undefined && (input.withholdVat ?? type === 46)
  const items = asked ? withTotalWithholdingCode(lines, totals.withholdings !== undefined) : lines
  const headerOptions: HeaderOptions = compact({
    ...input.options,
    paymentMedium,
    serviceIndicator: input.options?.serviceIndicator ?? (receipt ? SERVICE_INDICATORS.salesAndServices : undefined),
    grossAmounts:
      input.options?.grossAmounts ??
      (input.pricesIncludeVat && !receipt && (totals.netAmount ?? 0) > 0 ? 1 : undefined),
    // Without `IndMntNeto` Formato de Boletas 4.2 reads a receipt's lines as VAT included; an exempt receipt has none.
    netAmountsIndicator:
      input.options?.netAmountsIndicator ??
      (type === 39 && !input.pricesIncludeVat && (totals.netAmount ?? 0) > 0 ? 2 : undefined),
  })

  return {
    id: `DTE_T${type}F${input.folio}`,
    header: compact({
      type,
      folio: input.folio,
      issueDate,
      options: headerOptions,
      issuer: compact({ ...issuer, exportGuide }),
      principalRut,
      receiver,
      requesterRut,
      softwareProviderRut,
      transport,
      currency: input.currency,
      totals,
      otherCurrency: otherCurrencyOf(exchangeRate, totals),
    }),
    items,
    subtotals,
    globalAdjustments: globalAdjustments.map((adjustment) => adjustmentInPesos(adjustment, exchangeRate)),
    references,
    receiptReferences,
    commissions,
    ...(woodHandling === undefined ? {} : { woodHandling }),
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

/**
 * EN: A text `createDocument` refuses: the code and the details it is refused with.
 * ES: Un texto que `createDocument` rechaza: el código y los detalles con que se rechaza.
 */
export type TextProblem = {
  /** EN: A text longer than its field holds, or with a character that has no form in ISO-8859-1. ES: Un texto más largo de lo que admite su campo, o con un carácter sin forma en ISO-8859-1. */
  readonly code: 'FIELD_TOO_LONG' | 'ENCODING_UNSUPPORTED_CHAR'
  /** EN: The path of the text in the input, such as `issuer.businessName` or `items[2].name`. ES: La ruta del texto en la entrada, como `issuer.businessName` o `items[2].name`. */
  readonly path: string
  /** EN: The details of the error the text alone is refused with. ES: Los detalles del error con que se rechaza el texto solo. */
  readonly details: DteErrorDetails
}

/**
 * EN: What `findTextProblems` found in the texts of a document.
 * ES: Lo que `findTextProblems` encontró en los textos de un documento.
 */
export type TextProblems = {
  /** EN: Each text refused, in the order it was read. ES: Cada texto rechazado, en el orden en que se leyó. */
  readonly problems: readonly TextProblem[]
  /** EN: `null` when every text was read; otherwise the code and details of the refusal of another kind that ended the reading, the texts past it unread. ES: `null` si se leyeron todos los textos; si no, el código y los detalles del rechazo de otra clase que terminó la lectura, sin leer los textos que siguen. */
  readonly stoppedBy: { readonly code: DteErrorCode; readonly details: DteErrorDetails } | null
}

// The build, with the text problems it met before it ended or stopped, and what stopped it.
const reading = (build: () => Document): readonly [Document | undefined, readonly TextProblem[], unknown] => {
  const outer = textProblems
  textProblems = []
  try {
    return [build(), textProblems, undefined]
  } catch (error) {
    return [undefined, textProblems, error]
  } finally {
    textProblems = outer
  }
}

/**
 * EN: `createDocument` with what a caller inside the library may waive. Internal.
 * ES: `createDocument` con lo que un llamador de dentro de la librería puede eximir. Interno.
 */
export const createDocumentWith = (
  input: DocumentInput,
  options: CreateDocumentOptions,
  waivers: CreateDocumentWaivers,
): Document => {
  const [document, problems, failure] = reading(() => buildDocument(input, options, waivers))
  if (problems.length > 0) {
    const [{ code, details }] = problems
    throw new DteError(code, { ...details, problems })
  }
  if (document === undefined) throw failure
  return document
}

/**
 * EN: Builds a normalized `Document` from caller input: validates type, folio and dates, normalizes RUTs with rut.ts,
 * sanitizes text and enforces schema lengths (fails early instead of letting the SII reject the whole envelope),
 * numbers lines, computes amounts and totals, applies receipt defaults (final consumer, `IndServicio=3`) and sets
 * `MntBruto=1` when prices include VAT. Quantities and prices are rounded to the six decimals the schema holds, and
 * percentages, the value of a global adjustment and the rate of a commission to two, half away from zero over their
 * decimal digits, before anything is computed from them, so each amount is the one of the numbers written, and each
 * line's amounts are worked out the same way, exactly (`calculateLineAmount`); a price of zero is left out (Formato
 * DTE 2.5, field 22 of the detail), and a line with a price and no quantity is written with the quantity it is
 * computed with, 1, and so is every line of a dispatch guide (52) that brings none. A price is written with the
 * decimals asked for over its decimal digits, padded with zeros. When the totals worked out here withhold the whole VAT (a purchase invoice,
 * or `withholdVat`), each VAT-affected line that brings no additional tax code carries code 15, the one the
 * withholding is summed over. Every other code a line carries (`CodImpAdic`, at most 2 a line) is a tax of the totals
 * that `calculateTotals` works out, with the rate or the amount of `additionalTaxes`, refused beside explicit totals;
 * explicit totals carry the code of every line with an amount, and the totals at most 20 `ImptoReten`, as the schema
 * declares. Commission lines are completed (the value a line lacks is zero, and its VAT
 * is its net value by the VAT rate when it brings none), summed into the totals, where their VAT is the VAT rate by
 * their total net value unless a line states its own, and taken off the total. A settlement
 * invoice (43) is held to what its root, `Liquidacion`, declares: no transport, no global or line discounts and
 * surcharges, no `otherRut` in a reference, no non-billable amount in its totals, none of the `IdDoc` options only
 * `Documento` declares and a receiver with its business activity. A receipt (39, 41) is held to
 * what its own schema, `EnvioBOLETA_v11.xsd`, declares: no transport, no commissions, no withholding, the `IdDoc`
 * options `serviceIndicator`, `netAmountsIndicator` (2), `billingPeriod`, `dueDate` and `paymentMedium` and no
 * other, totals without a rate, own or third-party VAT, withholdings or commissions, and lines without a reference
 * quantity, unit or price, without additional tax codes and with an exempt indicator of 1, 2 or 6; its
 * `paymentMedium` is a whole number from 1 to 5 as its schema's `MedioPago`, an `xs:positiveInteger`, reads it (a
 * text with white space around it, a `+` or leading zeros, or the number itself), written as the plain digit. What its
 * issuer and receiver carry that is not written on a receipt is left out, not refused: the issuer's branch name,
 * phone, e-mail, activity code and salesperson and the receiver's business activity, which a receipt has no element
 * for. The receiver's e-mail, phone and postal address are written on a receipt, in the order of its schema: the
 * e-mail as the address it is, never cleaned into another one (trimmed and composed; refused when it is not a text,
 * or has a character ISO-8859-1 has no form for or a control character), held to the 80 characters of its
 * `MailType`, and the phone as a text held to the
 * 20 of its `FonoType`. On every other type the issuer's phone (`Telefono`), or a list of up to two, is read as a
 * text held to the 20 characters each root of `DTE_v10.xsd` gives it, an object given for it refused, and the issuer's e-mail
 * (`CorreoEmisor`) and the receiver's (`CorreoRecep`) are held as a receipt holds its receiver's, to the 80 of their
 * `MailType`. `softwareProviderRut` (`RUTProvSW`), `netAmountsIndicator` (`IndMntNeto`) and `ufValue` are a
 * receipt's alone; the receiver's `phone` (`TelefonoRecep`) is a receipt's too, and every other type leaves it out
 * without reading it, as a receipt leaves out the issuer's. A receipt (39) issued without `pricesIncludeVat` whose
 * totals carry a net amount gets `IndMntNeto=2` by itself. A receipt's line alone takes, in the order of
 * `EnvioBOLETA_v11.xsd`, the kind of the item of a show (`showItem`, `ItemEspectaculo`: `01` a ticket, `02` the value
 * of the service; what its schema reads as 1 or 2, written as the format's code), the RUT of its principal
 * (`principalRut`, `RUTMandante`, checked with rut.ts) and its ticket (`ticket`, `InfoTicket`: its folio, a whole number
 * of six digits, the date and time of its generation and of the show, `YYYY-MM-DDThh:mm:ss` from 2010-03-10T00:00:00
 * to 2050-12-31T23:59:59, and the texts of the show, its code, the venue and the seat, held to their lengths), which
 * Res. Ex. SII N° 112 of 2010 brought in for the receipts of tickets to shows sold on behalf of their organizers;
 * Formato Boletas Electrónicas 4.2 asks the kind of every line of a receipt whose `serviceIndicator` is 4 and the ticket
 * of a line whose kind is `01`, which the schema leaves optional: a line without them is written as given and told, as
 * listed below. Any other type refuses each before it is read, and `null` or a blank text of
 * the kind or the RUT, and `null` as the ticket, are none on every type. `principalRut` (`RUTMandante`, the principal
 * on whose behalf the document is issued) and `requesterRut` (`RUTSolicita`, whoever asks for the invoice in a sale
 * to the public) are checked with rut.ts and written only when given, in the header of `Documento`, the one root of
 * `DTE_v10.xsd` that declares them, on a 33, 34, 46, 52, 56 and 61 (Formato DTE 2.5, fields 49 and 66), and each is
 * refused on a 39, 41, 43, 110, 111 and 112, whose roots declare neither in the header. So are, on the same types and
 * before they are read, the supplier the issuer names (`issuer.supplierRut` and `issuer.supplierName`, `RUTProveedor`
 * and `RznSocProveedor`, which `DTE_v10.xsd` annotates as of the wood and Formato DTE 2.5 lists beside the block as
 * of the software, under other tags; how the SII reads them has not been seen), the RUT checked with rut.ts and the
 * name held to 100 characters, a name that reads as nothing being none on every type, each written only when given at
 * the end of the issuer of `Documento`; and the handling of the wood (`woodHandling`, `ManejoMadera`: the property
 * rolls of the origin and the destination, the CONAF plan, the notice of the felling works and the coordinates, which
 * Res. Ex. SII N° 75 of 2024 asks of the guides and invoices of whoever deals in logs of species that are not native
 * from private land), written after the references, whose numbers are whole numbers of the digits their schema types
 * hold (1 to 999999 a roll, 1 to 9 the reference system), whose texts are held to their lengths, and whose required
 * fields are asked for; a block that is not an object, a list included, is refused.
 * An export document (110, 111, 112) is held to what its root,
 * `Exportaciones`, declares: its `currency` is required, its receiver is the generic 55555555-5 and needs no commune,
 * its amounts carry four decimals and its line discounts and surcharges whole numbers, its totals are its exempt amount
 * and the same total (zero without payment, `FmaPagExp` 21), and with an `exchangeRate` it carries them in pesos; it
 * refuses what `Exportaciones` does not declare, a service indicator outside 3 to 6 and a global adjustment that does
 * not apply to the exempt amount, and on a 110 it asks for what Formato DTE 2.5 asks of the receiver, the customs area
 * and the lines. Every other type refuses what only an export document carries. The issuer's additional identifier
 * (`issuer.additionalId`, `IdAdicEmisor`) and the customs area (`transport.customs`, `Aduana`), which `Documento`
 * declares as `Exportaciones` does, are written on a dispatch guide as on an export document, the area held to the
 * same values and, as on a 110, to a unit with each weight and marks on each package that is not a container (Formato
 * DTE 2.5 marks those fields 2 on both), the unit of the gross weight on a guide whose transfer type is 8 or 9 alone
 * (field 91: "En Guías: obligatorio sólo para Indicador tipo traslado = 8 y 9"); what the format asks of such a guide
 * and of no export invoice, the ports, the gross weight and the total of packages, is not asked. They are written on a
 * 33, 34, 46, 56 and 61 too, and told, and refused on a receipt and a 43, whose roots declare neither. An identifier
 * that reads as nothing is none, and so is, on those six types, an area that would write no element of its own (given
 * empty, or with texts that read as nothing, an empty list of packages or keys it does not have); the identifier or a text of the area that is an object, a list, a function or a
 * symbol is refused, as are an area or a package that is not an object whose tag is `Object`, a date, a `String`
 * object or a map among them, a hole among the package types and package types that are not a list. A dispatch guide
 * (52) alone says who
 * issues it for an export or another exceptional transfer (`issuer.exportGuide`, `GuiaExport`): its code is asked of a
 * guide whose transfer type is 8 or 9, and the number and the date of the resolution of its code 4 (Formato DTE 2.5,
 * fields 38 to 40 of the header). A line of every type but a 43 and a receipt, whose schemas declare none, may carry
 * its price and its amount in another currency (`otherCurrency`, `OtrMnda`), which each line of a guide of a sale for
 * export (transfer type 9) is asked for (fields 23 and 28 of the detail); an amount that is not given is worked out
 * from the line's quantity as field 28 defines it, and an export document, whose schema requires it, refuses a line
 * that has neither. What the SII would reject in the
 * content is refused before anything is stamped: more than 60 lines, or 1,000 on a receipt; more than 40 references,
 * the `maxOccurs` of `Referencia` in `DTE_v10.xsd` and `EnvioBOLETA_v11.xsd`; on every type but a receipt, an issuer without its activity code
 * (`Acteco`) and an informative subtotal without its description (`GlosaSTI`), which the schema requires; a line
 * amount that is not a whole number, or is below zero on any type but a 43; a given line amount that is not the one
 * the line's price gives (Formato DTE 2.5, field 38 of the detail), which a dispatch guide that is not a sale may give
 * as zero; a line that is not a sale (`IndExe` 4 or 5), or of a credit note that corrects a text, that is not zero,
 * which the same field asks, and so a percent on it; a quantity, a reference quantity or a reference price at or
 * below zero, which their schema type does not admit, and a price written with fewer decimals than it has; a credit
 * note that cancels a document or corrects a text, or a debit note that cancels a credit note, with another document
 * reference than its one (the `CodRef` row), and a credit note that corrects a text with a global adjustment or a
 * commission; on a receipt a line percent above 100, where its schema stops; a dispatch guide (52) without its
 * transfer type (`IndTraslado`, Formato DTE 2.5, field 7); an `IndExe` outside 1 to 6, `null` included, which the
 * schemas do not admit; a line with `IndExe` 3 on a 43 or an export document, which this library refuses though the
 * format's `IndExe` row admits the indicator there (on a 46 or a 52 such a line keeps its amount and is in no total); a
 * `depositGuarantee` other than zero, a value that is not a number included, on a type other than 33, 34, 56 and 61,
 * which the format gives no `GrntDep` (field 120), where a given zero is none on every type; a special credit of
 * construction companies other than zero, a value that is not a number included, on a type other than 33, 52, 56 and
 * 61, which the format gives no `CredEC` (field 119), and a base of the slaughter of meat or of the margins of trade
 * other than zero on a receipt, a settlement invoice or an export document, whose roots declare no `MntBase` and no
 * `MntMargenCom`, each given to be worked out (`constructionCredit`, `slaughterBase`, `marginBase`, which are refused
 * beside explicit `totals` too) or in the totals, where a given zero is none on every type; and, over the totals
 * worked out or given, the amounts their types do not admit, the amount of a tax that is not a whole number of at
 * most 18 digits among them (`MontoImp`), a VAT rate or a rate of a tax that its type does not hold (`TasaIVA`,
 * `TasaImp`: a number from 0.01 with two decimals at most), an invoice (33) without VAT (validation 55), an exempt
 * invoice (34) without an exempt amount above zero or with a net amount or a VAT (validation 57), and a total or a
 * period amount that does not add up, each tax of the totals added to the total or taken off it as the table of codes
 * says and the special credit of construction companies taken off (field 124), unless one is a withholding the table
 * gives a sale (46, 53) or a code the table does not describe; and, in totals given by hand, a tax code the schema does not list, there or on a line (`ImpAdicDTEType`: the 40
 * codes of the table and 16, 40, 54 and 55). What the SII accepts with an objection is built and listed in `warnings`: a total
 * of zero on a 33, 34, 43 or 46 (validation 10), a net amount of zero on a 33, 43 or 46 (validation 12), and an invoice
 * (33) whose net amount is not above zero (validation 56); and, on an export document, each percent of a line written
 * without its amount, since the format asks a percent for its amount (fields 30 and 34 of the detail). Listed too, by
 * the rule each goes against: a global reference whose folio is not zero (Formato DTE 2.5, field 4 of the references),
 * a dispatch guide of an internal transfer (`transferType` 5) whose receiver's RUT is not the issuer's (the SII's
 * instructions for the dispatch-guide test set), an export document without `exchangeRate`, which carries no
 * totals in pesos (`OtraMoneda`, optional in the format; field behaviour), the RUT of the final consumer, 66666666-6,
 * as the receiver of a document that is not a receipt (field 50, "Corresponde al RUT del cliente"; the SII's answer
 * 001.003.6571.002 on a credit note that cancels a receipt), the issuer's additional identifier and the customs area
 * on a 33, 34, 46, 56 or 61, a principal on a purchase invoice (46) and a requester on
 * a dispatch guide (52), a base of the slaughter of meat or of the margins of trade on an exempt invoice (34) or a
 * purchase invoice (46), and the handling of the wood on a 34, 46, 56 or 61, which the format marks 0 there and
 * `Documento` takes (fields 48, 49, 66, 109 and 110, the sub-area TRANSPORTE.ADUANA and section I; page 11:
 * "No se rechazan documentos por errores de contenido"), a coordinate of the wood that, once sanitized, is not a
 * decimal number written with a point within 90 degrees either way for a latitude or 180 for a longitude (Res. Ex. SII
 * N° 75 of 2024 and Formato DTE 2.5, page 50, ask decimal degrees), a line of a receipt whose `serviceIndicator` is 4
 * without the kind of its item and a receipt's line whose kind is `01` without its ticket (Formato Boletas Electrónicas
 * 4.2, field 5 of the detail and the area INFO TICKET, marked 2: "Obligatorio si el 'Indicador Servicio' es 4",
 * "Obligatorio si el 'Ítem Espectáculo' es 01"), the seat of a ticket to a show that, once
 * sanitized, is not digits alone (Formato Boletas Electrónicas 4.2, field 17 of the detail, types it NUM), a rate of an
 * additional tax or withholding that is not
 * the one the table gives its code and an amount of one, given by the caller, that no rounding of its rate by its
 * lines gives, or, for the advance VAT on the slaughter of meat (17), by the slaughter base (fields 116 and 117; the
 * SII's "Instructivo sobre validaciones de DTE" of June 2026), and, of totals
 * given by hand, a net or an exempt amount that no rounding of what the lines and the global discounts and surcharges
 * add up to gives, and a VAT that no rounding of the net amount by the VAT rate gives and is not what lines that carry
 * their VAT leave after a net amount of theirs (fields 107, 108 and 112), a dispatch guide being free to leave those
 * amounts out, an own VAT and a VAT of third parties that together are not the VAT (fields 113 and 114), and, on a
 * purchase invoice or a note of one (46, 56, 61), a VAT not withheld that is not the VAT less the withholdings of a
 * purchase, where there are some and that is above zero, or one other than zero where not (field 118), none taken too
 * where those withholdings are all zero, and, however the totals came, a special credit of construction companies
 * above the most a rounding of 65 % of the VAT gives, the ceiling of field 119 for an operation subject to VAT, a
 * credit on a sale exempt under article 12 F, a share of its value, included. The advance VAT on the slaughter of
 * meat (17) of the lines is worked out of `slaughterBase` when its amount is not given, on the types the format gives
 * `MntBase` to (fields 109 and 117 b). And
 * what
 * the law asks of the issuer and no source says the SII rejects or objects to: given `ufValue`, a receipt
 * dated from September 1, 2025 whose total is above 135 times it, without its payment medium or naming the final
 * consumer, 66666666-6, as its receiver (Res. Ex. SII N° 44 of 2025, resolutivos 1° and 5°; Formato Boletas
 * Electrónicas 4.2, fields 10 and 18 of the header). The texts are all read before one is
 * refused: the error thrown is the first text problem, with its own code and details, and `details.problems` lists
 * every one with the path of its text in the input, as `findTextProblems` gives them. Every other check (amounts, options, missing fields) stops at the first
 * fault it finds, and so ends the reading of the texts past it. Pure: same input, same output.
 * ES: Construye un `Document` normalizado desde la entrada: valida tipo, folio y fechas, normaliza RUT con rut.ts,
 * sanitiza textos y exige los largos del esquema (falla temprano en vez de dejar que el SII rechace el sobre entero),
 * numera líneas, calcula montos y totales, aplica los defaults de boleta (consumidor final, `IndServicio=3`) y fija
 * `MntBruto=1` cuando los precios incluyen IVA. Las cantidades y los precios se redondean a los seis decimales que
 * admite el esquema, y los porcentajes, el valor de un ajuste global y la tasa de una comisión a dos, la mitad lejos
 * de cero sobre sus dígitos decimales, antes de calcular nada con ellos, así cada monto es el de los números
 * escritos, y los montos de cada línea se calculan igual, con exactitud (`calculateLineAmount`); un precio de cero
 * se omite (Formato DTE 2.5, campo 22 del detalle), y una línea con precio y sin cantidad se escribe con la cantidad
 * con que se calcula, 1, y también cada línea de una guía de
 * despacho (52) que no la trae. Un precio se escribe con los decimales pedidos sobre sus dígitos decimales, completado
 * con ceros.
 * Cuando los totales calculados aquí retienen todo el IVA (una
 * factura de compra, o `withholdVat`), cada línea afecta que no trae código de impuesto adicional lleva el código
 * 15, sobre el que se suma la retención. Cada otro código que lleva una línea (`CodImpAdic`, hasta 2 por línea) es un
 * impuesto de los totales que calcula `calculateTotals`, con la tasa o el monto de `additionalTaxes`, que se rechaza
 * junto a totales explícitos; los totales explícitos llevan el código de cada línea con monto, y los totales a lo más
 * 20 `ImptoReten`, como declara el esquema. Las líneas de comisión se completan (el valor que falta va en cero, y
 * su IVA es su valor neto por la tasa de IVA cuando no lo trae), se suman en los totales, donde su IVA es la tasa de
 * IVA por su valor neto total salvo que una línea declare el suyo, y se restan del total. Una
 * liquidación factura (43) se atiene a lo que declara su raíz, `Liquidacion`: sin transporte, sin descuentos ni
 * recargos globales o por línea, sin `otherRut` en una referencia, sin monto no facturable en sus totales, sin las
 * opciones de `IdDoc` que solo declara `Documento` y con el giro del receptor. Una boleta
 * (39, 41) se atiene a lo que declara su propio esquema, `EnvioBOLETA_v11.xsd`: sin transporte, sin comisiones, sin
 * retención, con las opciones de `IdDoc` `serviceIndicator`, `netAmountsIndicator` (2), `billingPeriod`, `dueDate` y
 * `paymentMedium` y ninguna otra, con totales sin tasa, IVA propio o de terceros, retenciones ni comisiones, y con
 * líneas sin cantidad, unidad ni precio de referencia, sin códigos de impuesto adicional y con indicador de exención
 * 1, 2 o 6; su `paymentMedium` es un número entero de 1 a 5 como lo lee el `MedioPago` de su esquema, un
 * `xs:positiveInteger` (un texto con espacios alrededor, un `+` o ceros a la izquierda, o el número mismo), escrito
 * como el dígito solo. Lo que su emisor y su receptor traen y no se escribe en una boleta queda fuera, sin rechazo: la
 * sucursal, el teléfono, el correo, el código de actividad y el vendedor del emisor y el giro del receptor, para los
 * que la boleta no tiene elemento. El correo, el teléfono y la dirección postal del receptor se escriben en una boleta,
 * en el orden de su esquema: el correo como la dirección que es, nunca limpiado hasta ser otra (sin espacios
 * alrededor y compuesto; rechazado si no es texto, o si trae un carácter sin forma en ISO-8859-1 o un carácter de
 * control), limitado a los 80 caracteres de su
 * `MailType`, y el teléfono como texto limitado a los 20 de su `FonoType`. En todo otro tipo el teléfono del emisor
 * (`Telefono`), o una lista de hasta dos, se lee como un texto limitado a los 20 caracteres que le da cada raíz de
 * `DTE_v10.xsd`, y se rechaza un objeto dado para él, y el correo del emisor (`CorreoEmisor`) y el del receptor (`CorreoRecep`) se
 * revisan como una boleta revisa el de su receptor, limitados a los 80 de su `MailType`. `softwareProviderRut`
 * (`RUTProvSW`),
 * `netAmountsIndicator` (`IndMntNeto`) y `ufValue` son solo de la boleta; el `phone` del receptor (`TelefonoRecep`)
 * también es de la boleta, y todo otro tipo lo deja fuera sin leerlo, como una boleta deja fuera el del emisor. Una
 * boleta (39) emitida sin `pricesIncludeVat` cuyos totales traen monto neto recibe sola `IndMntNeto=2`. Solo la línea
 * de una boleta lleva, en el orden de `EnvioBOLETA_v11.xsd`, el ítem espectáculo (`showItem`, `ItemEspectaculo`: `01`
 * ticket, `02` valor servicio; lo que su esquema lee como 1 o 2, escrito como el código del formato), el RUT de su
 * mandante (`principalRut`, `RUTMandante`, revisado con rut.ts) y su ticket (`ticket`, `InfoTicket`: su folio, un
 * entero de seis dígitos, la fecha y hora de su generación y del espectáculo, `AAAA-MM-DDThh:mm:ss` desde
 * 2010-03-10T00:00:00 hasta 2050-12-31T23:59:59, y los textos del espectáculo, su código, el lugar y la ubicación,
 * limitados a sus largos), que la Res. Ex. SII N° 112 de 2010 incorporó para las boletas de entradas a espectáculos
 * vendidas por cuenta de sus organizadores; el Formato Boletas Electrónicas 4.2 pide el ítem espectáculo en cada línea
 * de una boleta cuyo `serviceIndicator` es 4 y el ticket en una línea cuyo ítem es `01`, que el esquema deja
 * opcionales: una línea sin ellos se escribe tal como viene y se informa, como se dice más abajo. Todo
 * otro tipo rechaza cada uno antes de leerlo, y `null` o un texto en blanco del ítem o del RUT, y `null` como ticket,
 * no cuentan en ningún tipo. `principalRut` (`RUTMandante`, el mandante a cuenta de quien se emite el documento) y
 * `requesterRut` (`RUTSolicita`, quien solicita la factura en una venta al público) se revisan con rut.ts y se
 * escriben solo si vienen, en el encabezado de
 * `Documento`, la única raíz de `DTE_v10.xsd` que los declara, en un 33, 34, 46, 52, 56 y 61 (Formato DTE 2.5, campos
 * 49 y 66), y cada uno se rechaza en un 39, 41, 43, 110, 111 y 112, cuyas raíces no declaran ninguno en el encabezado.
 * También se rechazan en esos tipos, antes de leerlos, el proveedor que nombra el emisor (`issuer.supplierRut` e
 * `issuer.supplierName`, `RUTProveedor` y `RznSocProveedor`, que `DTE_v10.xsd` anota como de la madera y el Formato
 * DTE 2.5 lista junto al bloque como del software, con otras etiquetas; no se ha visto cómo los lee el SII), con el RUT
 * revisado con rut.ts y el nombre limitado a 100 caracteres, donde un nombre que se lee vacío no cuenta en ningún tipo,
 * cada uno escrito solo si viene al final del emisor de `Documento`; y los datos de manejo de la madera
 * (`woodHandling`, `ManejoMadera`: los roles prediales del origen y del destino, el plan de manejo de CONAF, el aviso
 * de ejecución de faena y las coordenadas, que la Res. Ex. SII N° 75 de 2024 pide a las guías y facturas de quien
 * comercia troncos o trozas de especies no nativas de terrenos privados), escritos después de las referencias, cuyos
 * números son enteros de los dígitos que admiten sus tipos del esquema (1 a 999999 un rol, 1 a 9 el sistema de
 * referencia), cuyos textos se limitan a sus largos, y cuyos campos obligatorios se piden; un bloque que no es un
 * objeto, también una lista, se rechaza.
 * Un documento de exportación (110,
 * 111, 112) se atiene a lo que declara su raíz, `Exportaciones`: su `currency` es obligatoria, su receptor es el genérico
 * 55555555-5 y no se le pide comuna, sus montos llevan cuatro decimales y los descuentos y recargos de línea enteros,
 * sus totales son su monto exento y el mismo total (cero sin pago, `FmaPagExp` 21), y con un `exchangeRate` los lleva en
 * pesos; rechaza lo que `Exportaciones` no declara, un indicador de servicio fuera de 3 a 6 y un ajuste global que no
 * aplica al monto exento, y en un 110 pide lo que el Formato DTE 2.5 pide del receptor, del área aduanera y de las
 * líneas. Todo otro tipo rechaza lo que solo lleva un documento de exportación. El identificador adicional del emisor
 * (`issuer.additionalId`, `IdAdicEmisor`) y el área aduanera (`transport.customs`, `Aduana`), que `Documento` declara
 * como los declara `Exportaciones`, se escriben en una guía de despacho como en un documento de exportación, el área
 * con los mismos valores y, como en un 110, con una unidad para cada peso y marcas en cada bulto que no es un
 * contenedor (el Formato DTE 2.5 marca 2 esos campos en ambos), la unidad del peso bruto solo en una guía con tipo de
 * traslado 8 o 9 (campo 91: "En Guías: obligatorio sólo para Indicador tipo traslado = 8 y 9"); lo que el formato pide
 * a esa guía y a ninguna factura de exportación, los puertos, el peso bruto y el total de bultos, no se pide. Se
 * escriben también en un 33, 34, 46, 56 y 61, y se informan, y se rechazan en una boleta y en un 43, cuyas raíces no
 * declaran ninguno. Un identificador que no dice nada no se toma como entregado, ni tampoco, en esos seis tipos, un área
 * que no escribiría ningún elemento propio (entregada vacía, o con textos que no dicen nada, una lista vacía de bultos
 * o claves que no tiene); el identificador o un texto del área
 * que es un objeto, una lista, una función o un símbolo se rechaza, como se rechazan un área o un bulto que no es un
 * objeto cuya etiqueta es `Object`, entre ellos una fecha, un objeto `String` o un mapa, un hueco entre los tipos de
 * bultos y tipos de bultos que no son una lista. Solo una guía de despacho (52) dice
 * quién la emite para una exportación u otro traslado excepcional (`issuer.exportGuide`, `GuiaExport`): su código se
 * pide a una guía con indicador de tipo de traslado 8 o 9, y el número y la fecha de la resolución a su código 4
 * (Formato DTE 2.5, campos 38 a 40 del encabezado). Una línea de todo tipo salvo el 43 y la boleta, cuyos esquemas no
 * lo declaran, puede llevar su precio y su valor en otra moneda (`otherCurrency`, `OtrMnda`), que se pide a cada línea
 * de una guía de venta para exportación (tipo de traslado 9; campos 23 y 28 del detalle); un valor que no se entrega se
 * calcula con la cantidad de la línea como lo define el campo 28, y un documento de exportación, cuyo esquema lo
 * exige, rechaza una línea que no tiene ninguno de los dos. Lo que el SII rechazaría en el
 * contenido se rechaza antes de timbrar nada: más de 60 líneas, o 1.000 en una boleta; más de 40 referencias, el
 * `maxOccurs` de `Referencia` en `DTE_v10.xsd` y `EnvioBOLETA_v11.xsd`; en todo tipo salvo la boleta,
 * un emisor sin código de actividad (`Acteco`) y un subtotal informativo sin glosa (`GlosaSTI`), que el esquema exige;
 * un monto de línea que no es entero, o que es negativo en cualquier tipo salvo el 43; un monto de línea entregado
 * que no es el que da el precio de la línea (Formato DTE 2.5, campo 38 del detalle), que una guía de despacho que no
 * es venta puede dar como cero; una línea que no es venta (`IndExe` 4 o 5), o de una nota de crédito que corrige un
 * texto, que no es cero, como pide el mismo campo, y con ello un porcentaje en ella; una cantidad, una cantidad de
 * referencia o un precio de referencia de cero o menos, que su tipo del esquema no admite, y un precio escrito con
 * menos decimales de los que tiene; una nota de crédito que anula un documento o corrige un texto, o una nota de débito
 * que anula una nota de crédito, con otro documento de referencia que el suyo (fila de `CodRef`), y una nota de
 * crédito que corrige un texto con un ajuste global o una comisión; en una boleta un porcentaje de línea mayor que
 * 100, donde se detiene su esquema; una guía de despacho (52) sin su tipo de traslado (`IndTraslado`, Formato DTE
 * 2.5, campo 7); un `IndExe` fuera de 1 a 6, `null` incluido, que los esquemas no admiten; una línea con `IndExe` 3 en
 * un 43 o un documento de exportación, que esta librería rechaza aunque la fila de `IndExe` del formato admite el
 * indicador ahí (en un 46 o un 52 esa línea conserva su monto y no entra en ningún total); un `depositGuarantee`
 * distinto de cero, también un valor que no es número, en un tipo distinto de 33, 34, 56 y 61, a los que el formato no
 * da `GrntDep` (campo 120), donde uno entregado en cero no cuenta en ningún tipo; un crédito especial de empresas
 * constructoras distinto de cero, también un valor que no es número, en un tipo distinto de 33, 52, 56 y 61, a los que
 * el formato no da `CredEC` (campo 119), y un monto base faenamiento o de márgenes de comercialización distinto de
 * cero en una boleta, una liquidación factura o un documento de exportación, cuyas raíces no declaran `MntBase` ni
 * `MntMargenCom`, cada uno entregado para calcular (`constructionCredit`, `slaughterBase`, `marginBase`, que se
 * rechazan también junto a `totals` explícitos) o en los totales, donde uno entregado en cero no cuenta en ningún tipo;
 * y, sobre los totales calculados o entregados, los montos que sus tipos no admiten, entre ellos el monto de un impuesto (`MontoImp`) que no es un entero de hasta 18 dígitos,
 * una tasa de IVA o una tasa de un impuesto que su tipo no admite (`TasaIVA`, `TasaImp`: un número desde 0,01 con dos
 * decimales a lo más), una factura (33) sin IVA (validación 55), una factura exenta (34)
 * sin monto exento mayor que cero o con monto neto o IVA (validación 57), y un monto total o del período que no cuadra,
 * con cada impuesto de los totales sumado al total o restado de él según la tabla de códigos y el crédito especial de
 * empresas constructoras restado (campo 124), salvo que
 * uno sea una retención que la tabla da a una venta (46, 53) o un código que la tabla no describe; y, en totales
 * entregados a mano, un código de impuesto que el esquema no lista, ahí o en una línea (`ImpAdicDTEType`: los 40
 * códigos de la tabla y 16, 40, 54 y 55). Lo que el SII acepta con reparo se construye y se informa en `warnings`: un monto total en cero en un 33, 34, 43 o 46
 * (validación 10), un monto neto en cero en un 33, 43 o 46 (validación 12), y una factura (33) cuyo monto neto no es
 * mayor que cero (validación 56); y, en un documento de exportación, cada porcentaje de una línea escrito sin su
 * monto, porque el formato le pide a un porcentaje su monto (campos 30 y 34 del detalle). Se informan también, por la
 * regla contra la que va cada uno: una referencia global cuyo folio no es cero (Formato DTE 2.5, campo 4 de las
 * referencias), una guía de despacho de traslado interno (`transferType` 5) cuyo receptor no tiene el RUT del emisor
 * (instrucciones del SII para el set de guías de despacho), un documento de exportación sin `exchangeRate`, que no
 * lleva sus totales en pesos (`OtraMoneda`, opcional en el formato; comportamiento visto en la práctica), el RUT del
 * consumidor final, 66666666-6, como receptor de un documento que no es boleta (campo 50, "Corresponde al RUT del
 * cliente"; la respuesta 001.003.6571.002 del SII sobre una nota de crédito que anula una boleta), el identificador
 * adicional del emisor y el área aduanera en un 33, 34, 46, 56 o 61, un mandante en una
 * factura de compra (46), un solicitante en una guía de despacho (52), un monto base faenamiento o de márgenes de
 * comercialización en una factura exenta (34) o una factura de compra (46), y los datos de manejo de la madera en un
 * 34, 46, 56 o 61, que el formato marca 0 ahí y que `Documento` admite (campos 48, 49, 66, 109 y 110, la sub-área
 * TRANSPORTE.ADUANA y sección I; página
 * 11: "No se rechazan documentos por errores de contenido"), una coordenada de la madera que, una vez sanitizada, no es
 * un número decimal escrito con punto dentro de 90 grados a cada lado para una latitud o 180 para una longitud (la Res.
 * Ex. SII N° 75 de 2024 y el Formato DTE 2.5, página 50, piden grados decimales), una línea de una boleta cuyo
 * `serviceIndicator` es 4 sin su ítem espectáculo y una línea de una boleta cuyo ítem es `01` sin su ticket (el Formato
 * Boletas Electrónicas 4.2, campo 5 del detalle y área INFO TICKET, marcados 2: "Obligatorio si el 'Indicador
 * Servicio' es 4", "Obligatorio si el 'Ítem Espectáculo' es 01"), el asiento del ticket de un
 * espectáculo que, ya sanitizado, no es solo dígitos (el Formato Boletas Electrónicas 4.2, campo 17 del detalle, lo
 * tipifica NUM), una tasa de un
 * impuesto adicional o retención que no es la que la tabla da a su código y un monto de uno, entregado por el
 * llamador, que ningún redondeo de su tasa por sus líneas da, o, en el IVA anticipado faenamiento carne (17), por el
 * monto base faenamiento (campos 116 y 117; el "Instructivo sobre validaciones de DTE" del SII, de junio de 2026), y, de los totales entregados a mano, un monto neto o exento que ningún redondeo de
 * lo que suman las líneas con los descuentos y recargos globales da, y un IVA que ningún redondeo del monto neto por
 * la tasa de IVA da y que no es lo que dejan las líneas con IVA incluido después de un monto neto suyo (campos 107,
 * 108 y 112), que una guía de despacho puede omitir, un IVA propio y un IVA de terceros (`IVAProp`, `IVATerc`) que
 * juntos no son el IVA (campos 113 y 114), y, en una factura de compra o una nota de una (46, 56, 61), un IVA no
 * retenido (`IVANoRet`) que no es el IVA menos las retenciones de una compra, donde las hay y eso es mayor que cero,
 * o uno distinto de cero donde no (campo 118), admitido también ninguno donde esas retenciones son todas cero, y,
 * vengan como vengan los totales, un crédito especial de empresas constructoras mayor que lo más que da un redondeo
 * del 65 % del IVA, el tope del campo 119 para una operación afecta a IVA, incluido un crédito en una venta exenta
 * por la letra F del artículo 12, una parte de su valor. El IVA anticipado faenamiento carne (17) de las líneas se
 * calcula desde `slaughterBase` cuando no se entrega su monto, en los tipos a los que el formato da `MntBase` (campos
 * 109 y 117 b). Y lo que la ley pide al emisor y ninguna fuente dice que
 * el SII rechace o repare: dado `ufValue`, una boleta fechada desde el 1 de septiembre de 2025 cuyo monto total supera
 * 135 veces ese valor, sin su medio de pago o nombrando como receptor al consumidor final, 66666666-6 (Res. Ex. SII N°
 * 44 de 2025, resolutivos 1° y 5°; Formato Boletas Electrónicas 4.2, campos 10 y 18 del encabezado). Los textos se
 * leen todos antes de rechazar uno: el error lanzado es el primer problema de texto, con su código y sus detalles, y
 * `details.problems` trae cada uno con la ruta de su texto en la entrada, como los entrega `findTextProblems`. Toda otra revisión (montos, opciones, campos
 * faltantes) se detiene en la primera falla que encuentra, y con ello termina la lectura de los textos que siguen.
 * Pura: misma entrada, misma salida.
 * @throws {DteError} EN: `INVALID_DOCUMENT_TYPE`, `INVALID_FOLIO`, `INVALID_DATE` (also the `generatedAt` or the `eventAt` of an `items[i].ticket` that is not `YYYY-MM-DDThh:mm:ss` from 2010-03-10T00:00:00 to 2050-12-31T23:59:59), `INVALID_RUT`, `MISSING_FIELD` (also a commission line with neither a net nor an exempt value, a settlement invoice whose receiver has no `businessActivity`, an `issuer.activityCode` or a `subtotals[i].description` missing on a type that is not a receipt, the `totals.vatAmount` of a 33 or the `totals.exemptAmount` of a 34, the `currency` of an export document and, on a 110, the receiver's `city`, a line's `quantity` and `unit`, the fields of `transport.customs` Formato DTE 2.5 asks for, the marks of each package that is not a container, and `options.settlementDate` when it is paid in advance (`exportPaymentTerms` 32), on a dispatch guide the unit of the tare and of the net weight of `transport.customs`, the unit of its gross weight on one whose transfer type is 8 or 9, and the marks of each package that is not a container, on every type the `transport.customs.totalPackages` of an area with package types, the `options.transferType` of a dispatch guide, the `issuer.exportGuide.exceptionalTransferCode` of one whose transfer type is 8 or 9 and the `authorizationFolio` and `authorizationDate` of its code 4, the `otherCurrency` of each line of a guide of a sale for export (transfer type 9), the `unitPrice` and the `currency` of an `otherCurrency` and, on an export document, its `amount` on a line with no quantity, and the `references` of a credit or a debit note (56, 61, 111, 112), which a `SET` reference alone does not give, and the fields of `woodHandling` and of an `items[i].ticket` its schema requires), `FIELD_TOO_LONG`, `INVALID_AMOUNT` (also a quantity, a price, a percentage, an adjustment value or a commission rate with more digits than its schema type holds, a `globalAdjustments[i].value` that is not above zero once rounded to its two decimals, a `ufValue` that is below 10 000 or of 1 000 000 and up once rounded to its two decimals, an `items[i].amount` that is not a whole number, is negative outside a 43 or has more digits than a number holds, an `items[i].quantity`, `items[i].referenceQuantity` or `items[i].referencePrice` at or below zero, an `items[i].unitPrice` below zero, or any of them above zero and brought to zero by its six decimals, a total its schema type or validation 57 does not admit, a `totals.withholdings[i].amount` that is not a whole number of at most 18 digits, a `slaughterBase`, a `marginBase` or a `constructionCredit` to be worked out that is not a whole number of 18 digits from zero up, a `totals.vatRate` or a `totals.withholdings[i].rate` that its schema type does not hold, a `commissions[i].rate` below zero or that its two decimals bring to zero, a `totals.vatNotWithheld` that is not a whole number above zero of at most 18 digits, a line discount or surcharge in percent that is negative or whose amount rounds to zero, or above 100 on a receipt, or on a line written at zero, and on an export document an amount below zero or of 100 000 000 000 000 or more, a total given with more than four decimals (a line's amount, the exchange rate, the freight and the insurance are rounded to four), and an exchange rate, freight, insurance or clause total that is not above zero, and a number of a line's `otherCurrency` that is not above zero, an amount worked out included, or has more digits than its schema type holds); `TOTAL_MISMATCH` for a `totals.totalAmount` or a `totals.periodAmount` that does not add up, and for an `items[i].amount` on a line with a price that is not the price by the quantity less the discount plus the surcharge (Formato DTE 2.5, field 38 of the detail) nor, on a dispatch guide whose `transferType` is not 1, a zero on a line with no percent, and for one other than zero on a line that is not a sale (`IndExe` 4 or 5) or of a credit note (61, 112) with a reference of `code` 2, with `expected` and `actual`; `INVALID_TIME` for a `transport.departureTime` that is not `HH:MM:SS` or `HH:MM`; `INVALID_OPTION` for `references` on a receipt, `receiptReferences` on any other type, an `items[i].unitPriceDecimals` fewer than the decimals of the price, a `references[i]` beside another document reference on a credit note (61, 112) with a reference of `code` 1 or 2 or on a debit note (56, 111) with one of `code` 1 (a `SET` reference is no document), a `globalAdjustments[0]` or a `commissions[0]` on a credit note that corrects a text, an `items[i].exemptIndicator` outside 1 to 6 (`null` included), or of 3 on a 43 or an export document, a `totals.depositGuarantee` other than zero (a value that is not a number included) on a type other than 33, 34, 56 and 61, a `constructionCredit` or a `totals.constructionCredit` other than zero (a value that is not a number included) on a type other than 33, 52, 56 and 61, a `slaughterBase` or a `marginBase`, given to be worked out or in the totals, other than zero on a receipt, a settlement invoice or an export document, and any of these three given to be worked out, other than zero, beside explicit `totals`, a `totals.vatNotWithheld` other than zero on a type other than 46, 56 and 61, an `options.transferType` outside 1 to 9, an `issuer.exportGuide` on a type other than 52, its `exceptionalTransferCode` outside 1 to 4 or its `authorizationFolio` outside 0 to 999999, an `items[i].otherCurrency` on a 43 or a receipt, more than 20 `commissions`, more than 20 `globalAdjustments`, more than 30 `options.payments`, more `items` than the type admits, more than 40 `references` or `receiptReferences`, an `issuer.activityCode` that is not a positive integer of at most six digits, a `settledDocumentType` on a type other than 43, on a 43 whatever `Liquidacion` does not declare, on a receipt whatever its schema does not declare, an `options.netAmountsIndicator`, a `softwareProviderRut` or a `ufValue` on a type that is not a receipt, a `principalRut`, a `requesterRut`, a `woodHandling`, an `issuer.supplierRut` or an `issuer.supplierName` on a 39, 41, 43, 110, 111 or 112, a `woodHandling` that is not an object and a number of it that is not a whole number of the digits of its schema type (1 to 999999 a roll, 1 to 9 `referenceSystem`), an `items[i].showItem`, an `items[i].principalRut` or an `items[i].ticket` on a type that is not a receipt, an `items[i].showItem` on a receipt that its schema does not read as 1 or 2, an `items[i].ticket` that is not an object (`null` is none), its `folio` outside 1 to 999999 and a text of it that is not a text, an `options.paymentMedium` on a receipt that its schema does not read as a whole number from 1 to 5, a `receiver.email` that is not a text, on any type but a receipt an `issuer.email` that is not a text and an `issuer.phone` that is an object, a function, a symbol or a list of more than two, or a list that holds one of the first three, on an export document whatever `Exportaciones` does not declare, a service indicator outside 3 to 6, an `exportPaymentTerms` that is not a code of one or two digits, a `currency` outside `CURRENCIES`, a receiver RUT other than 55555555-5, a global adjustment without `exemptIndicator` 1 and a customs code past its digits, and on any other type the fields only an export document carries and the service indicators 5 and 6, an `issuer.additionalId` or a `transport.customs` on a receipt and an `issuer.additionalId` on a 43, an `issuer.additionalId` or a text of `transport.customs` or of one of its packages that is an object, a list, a function or a symbol, a `transport.customs` or a `transport.customs.packages[i]` that is not an object whose tag is `Object` (`Object.prototype.toString`), a hole among the package types included, and a `transport.customs.packages` that is not a list of at most 10, with the field in `details.field`. For the additional taxes and withholdings, what `calculateTotals` throws over the codes of the lines; `INVALID_OPTION` for more than 2 `items[i].additionalTaxCodes`, more than 20 `totals.withholdings`, `additionalTaxes` beside explicit `totals`, and, in explicit totals, a tax code the schema does not list, on `totals.withholdings[i].taxCode` or `items[i].additionalTaxCodes`, with it in `details.taxCode`; and `MISSING_FIELD` on `totals.withholdings`, with the code in `details.taxCode`, for explicit totals that leave out the code of a line with an amount. ES: los mismos códigos; `INVALID_AMOUNT` también por una cantidad, un precio, un porcentaje, el valor de un ajuste o la tasa de una comisión con más dígitos de los que admite su tipo del esquema, por un `globalAdjustments[i].value` que no es mayor que cero una vez redondeado a sus dos decimales, por un `ufValue` menor que 10.000 o de 1.000.000 o más una vez redondeado a sus dos decimales, por un `items[i].amount` que no es entero, es negativo fuera de un 43 o tiene más dígitos de los que guarda un número, por un `items[i].quantity`, `items[i].referenceQuantity` o `items[i].referencePrice` de cero o menos, por un `items[i].unitPrice` menor que cero, o por cualquiera de ellos mayor que cero y llevado a cero por sus seis decimales, por un total que su tipo del esquema o la validación 57 no admite, por un `totals.withholdings[i].amount` que no es un entero de hasta 18 dígitos, por un `slaughterBase`, un `marginBase` o un `constructionCredit` para calcular que no es un entero de hasta 18 dígitos desde cero, por un `totals.vatRate` o un `totals.withholdings[i].rate` que su tipo del esquema no admite, por un `commissions[i].rate` menor que cero o que sus dos decimales llevan a cero, por un `totals.vatNotWithheld` que no es un entero mayor que cero de hasta 18 dígitos, por un descuento o recargo de línea en porcentaje negativo o cuyo monto redondea a cero, o mayor que 100 en una boleta, o en una línea que se escribe en cero, y en un documento de exportación por un monto negativo o de 100 000 000 000 000 o más, por un total dado con más de cuatro decimales (el monto de una línea, el tipo de cambio, el flete y el seguro se redondean a cuatro), y por un tipo de cambio, flete, seguro o total de cláusula que no es mayor que cero, y por un número del `otherCurrency` de una línea que no es mayor que cero, también un valor calculado, o que tiene más dígitos de los que admite su tipo del esquema; `MISSING_FIELD` también por una línea de comisión sin valor neto ni exento, por una liquidación factura cuyo receptor no trae `businessActivity`, por un `issuer.activityCode` o un `subtotals[i].description` ausente en un tipo que no es boleta, por el `totals.vatAmount` de un 33 o el `totals.exemptAmount` de un 34, por la `currency` de un documento de exportación y, en un 110, por la `city` del receptor, la `quantity` y la `unit` de una línea, los campos de `transport.customs` que pide el Formato DTE 2.5, las marcas de cada bulto que no es un contenedor, y `options.settlementDate` cuando se paga por anticipado (`exportPaymentTerms` 32), en una guía de despacho por la unidad de la tara y del peso neto de `transport.customs`, la unidad de su peso bruto en una con tipo de traslado 8 o 9, y las marcas de cada bulto que no es un contenedor, en todo tipo por el `transport.customs.totalPackages` de un área con tipos de bultos, por el `options.transferType` de una guía de despacho, por el `issuer.exportGuide.exceptionalTransferCode` de una con tipo de traslado 8 o 9 y por el `authorizationFolio` y la `authorizationDate` de su código 4, por el `otherCurrency` de cada línea de una guía de venta para exportación (tipo de traslado 9), por el `unitPrice` y la `currency` de un `otherCurrency` y, en un documento de exportación, por su `amount` en una línea sin cantidad, y por las `references` de una nota de crédito o de débito (56, 61, 111, 112), que una referencia `SET` sola no da, y por los campos de `woodHandling` y de un `items[i].ticket` que su esquema exige; `INVALID_DATE` también por el `generatedAt` o el `eventAt` de un `items[i].ticket` que no es `AAAA-MM-DDThh:mm:ss` entre 2010-03-10T00:00:00 y 2050-12-31T23:59:59; `TOTAL_MISMATCH` por un `totals.totalAmount` o un `totals.periodAmount` que no cuadra, y por un `items[i].amount` en una línea con precio que no es el precio por la cantidad menos el descuento más el recargo (Formato DTE 2.5, campo 38 del detalle) ni, en una guía de despacho cuyo `transferType` no es 1, un cero en una línea sin porcentaje, y por uno distinto de cero en una línea que no es venta (`IndExe` 4 o 5) o de una nota de crédito (61, 112) con una referencia de `code` 2, con `expected` y `actual`; `INVALID_TIME` por un `transport.departureTime` que no es `HH:MM:SS` ni `HH:MM`; `INVALID_OPTION` por `references` en una boleta, `receiptReferences` en cualquier otro tipo, un `items[i].unitPriceDecimals` menor que los decimales del precio, una `references[i]` junto a otro documento de referencia en una nota de crédito (61, 112) con una referencia de `code` 1 o 2 o en una nota de débito (56, 111) con una de `code` 1 (una referencia `SET` no es un documento), un `globalAdjustments[0]` o un `commissions[0]` en una nota de crédito que corrige un texto, un `items[i].exemptIndicator` fuera de 1 a 6 (`null` incluido), o 3 en un 43 o un documento de exportación, un `totals.depositGuarantee` distinto de cero (también un valor que no es número) en un tipo distinto de 33, 34, 56 y 61, un `constructionCredit` o un `totals.constructionCredit` distinto de cero (también un valor que no es número) en un tipo distinto de 33, 52, 56 y 61, un `slaughterBase` o un `marginBase`, entregado para calcular o en los totales, distinto de cero en una boleta, una liquidación factura o un documento de exportación, y cualquiera de esos tres entregado para calcular, distinto de cero, junto a `totals` explícitos, un `totals.vatNotWithheld` distinto de cero en un tipo distinto de 46, 56 y 61, un `options.transferType` fuera de 1 a 9, un `issuer.exportGuide` en un tipo distinto de 52, su `exceptionalTransferCode` fuera de 1 a 4 o su `authorizationFolio` fuera de 0 a 999999, un `items[i].otherCurrency` en un 43 o una boleta, más de 20 `commissions`, más de 20 `globalAdjustments`, más de 30 `options.payments`, más `items` de los que admite el tipo, más de 40 `references` o `receiptReferences`, un `issuer.activityCode` que no es un entero positivo de hasta seis dígitos, un `settledDocumentType` en un tipo distinto del 43, en un 43 lo que `Liquidacion` no declara, en una boleta lo que su esquema no declara, un `options.netAmountsIndicator`, un `softwareProviderRut` o un `ufValue` en un tipo que no es boleta, un `principalRut`, un `requesterRut`, un `woodHandling`, un `issuer.supplierRut` o un `issuer.supplierName` en un 39, 41, 43, 110, 111 o 112, un `woodHandling` que no es un objeto y un número suyo que no es un entero de los dígitos de su tipo del esquema (1 a 999999 un rol, 1 a 9 `referenceSystem`), un `items[i].showItem`, un `items[i].principalRut` o un `items[i].ticket` en un tipo que no es boleta, un `items[i].showItem` en una boleta que su esquema no lee como 1 o 2, un `items[i].ticket` que no es un objeto (`null` no cuenta), su `folio` fuera de 1 a 999999 y un texto suyo que no es texto, un `options.paymentMedium` en una boleta que su esquema no lee como un número entero de 1 a 5, un `receiver.email` que no es un texto, en todo tipo salvo la boleta un `issuer.email` que no es un texto y un `issuer.phone` que es un objeto, una función, un símbolo o una lista de más de dos, o una lista que trae uno de los tres primeros, en un documento de exportación lo que `Exportaciones` no declara, un indicador de servicio fuera de 3 a 6, un `exportPaymentTerms` que no es un código de uno o dos dígitos, una `currency` fuera de `CURRENCIES`, un RUT de receptor distinto de 55555555-5, un ajuste global sin `exemptIndicator` 1 y un código aduanero con más dígitos de los que admite, y en cualquier otro tipo los campos que solo lleva un documento de exportación y los indicadores de servicio 5 y 6, un `issuer.additionalId` o un `transport.customs` en una boleta y un `issuer.additionalId` en un 43, un `issuer.additionalId` o un texto de `transport.customs` o de uno de sus bultos que es un objeto, una lista, una función o un símbolo, un `transport.customs` o un `transport.customs.packages[i]` que no es un objeto cuya etiqueta es `Object` (`Object.prototype.toString`), un hueco entre los tipos de bultos incluido, y un `transport.customs.packages` que no es una lista de 10 como máximo, con el campo en `details.field`. Por los impuestos adicionales y retenciones, lo que lanza `calculateTotals` sobre los códigos de las líneas; `INVALID_OPTION` por más de 2 `items[i].additionalTaxCodes`, más de 20 `totals.withholdings`, `additionalTaxes` junto a `totals` explícitos, y, en totales explícitos, un código de impuesto que el esquema no lista, en `totals.withholdings[i].taxCode` o en `items[i].additionalTaxCodes`, con él en `details.taxCode`; y `MISSING_FIELD` en `totals.withholdings`, con el código en `details.taxCode`, por totales explícitos que dejan fuera el código de una línea con monto.
 */
export const createDocument = (input: DocumentInput, options: CreateDocumentOptions = {}): Document =>
  createDocumentWith(input, options, {})

/**
 * EN: The problems of a document's texts, without throwing a refusal: what `createDocument` would throw for each text
 * it refuses, a text longer than its field holds (`FIELD_TOO_LONG`) or with a character that has no form in ISO-8859-1,
 * one from U+0080 to U+009F among them (`ENCODING_UNSUPPORTED_CHAR`), each with the path of the text in the input, in
 * the order it reads them: the issuer, the receiver, the lines (a ticket's texts after the name of its line), the
 * references, the subtotals, the global adjustments, the commissions, the transport and the handling of the wood. A
 * refusal of another kind (an amount, an option, a missing field) ends the reading, and the texts past it are not read:
 * `stoppedBy` gives its code and details, and is `null` only when every text was read. The texts are fine only when
 * both `problems` is empty and `stoppedBy` is `null`. What the input itself throws (a `toString` of the caller's, or an
 * input that is no object) is thrown, also after a text problem was read, which `createDocument` throws first. Pure.
 * ES: Los problemas de los textos de un documento, sin lanzar un rechazo: lo que `createDocument` lanzaría por cada
 * texto que rechaza, un texto más largo de lo que admite su campo (`FIELD_TOO_LONG`) o con un carácter sin forma en
 * ISO-8859-1, entre ellos uno de U+0080 a U+009F (`ENCODING_UNSUPPORTED_CHAR`), cada uno con la ruta del texto en la
 * entrada, en el orden en que los lee: el emisor, el receptor, las líneas (los textos de un ticket después del nombre
 * de su línea), las referencias, los subtotales, los ajustes globales, las comisiones, el transporte y los datos de
 * manejo de la madera. Un rechazo de otra clase (un monto, una opción, un campo faltante) termina la lectura, y los
 * textos que siguen no se leen: `stoppedBy` trae su código y sus detalles, y es `null` solo si se leyeron todos los
 * textos. Los textos están bien solo si `problems` está vacía y `stoppedBy` es `null`. Lo que lanza la entrada misma
 * (un `toString` del llamador, o una entrada que no es objeto) se lanza, también después de leer un problema de texto,
 * que `createDocument` lanza primero. Pura.
 * @param input EN: the document as the caller gives it. ES: el documento tal como lo entrega el llamador.
 * @returns EN: the problems, and what ended the reading. ES: los problemas, y lo que terminó la lectura.
 */
export const findTextProblems = (input: DocumentInput): TextProblems => {
  const [document, problems, failure] = reading(() => buildDocument(input, {}, {}))
  if (document !== undefined) return { problems, stoppedBy: null }
  if (!(failure instanceof DteError)) throw failure
  return { problems, stoppedBy: { code: failure.code, details: failure.details } }
}
