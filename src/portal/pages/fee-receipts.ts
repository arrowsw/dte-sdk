import { FEE_RECEIPT_STATUSES, type FeeReceiptStatus } from '../../catalogs/portal'
import { siiRutOrNull, splitSiiRut, type SiiRut } from '../../model/rut'
import { isIsoDate } from '../../time/chile'

/**
 * EN: A fee receipt the taxpayer received, as the SII's monthly report lists it.
 * ES: Una boleta de honorarios electrónica que recibió el contribuyente, tal como la lista el informe mensual del SII.
 */
export type ReceivedFeeReceipt = {
  /** EN: Number of the receipt. ES: `nroboleta` — N° de la boleta. */
  readonly number: number
  /** EN: Date of the receipt, `YYYY-MM-DD`. ES: `fecha_boleta` — Fecha de la boleta, `AAAA-MM-DD`. */
  readonly date: string
  /** EN: RUT of who issued it. ES: `rutemisor` + `dvemisor` — RUT del emisor. */
  readonly issuerRut: SiiRut
  /** EN: Name of who issued it. ES: `nombre_emisor` — Nombre o razón social del emisor. */
  readonly issuerName: string
  /** EN: True when it was issued by a professional partnership. ES: `es_soc_profesional` — Soc. Prof.: SI o NO. */
  readonly professionalPartnership: boolean
  /** EN: Gross fees, in pesos. ES: `totalhonorarios` — Honorarios brutos, en pesos. */
  readonly grossAmount: number
  /** EN: Tax withheld by the receiver, in pesos. ES: `retencion_receptor` — Retenido por el receptor, en pesos. */
  readonly withheldAmount: number
  /** EN: Amount paid, in pesos. ES: `honorariosliquidos` — Pagado (honorarios líquidos), en pesos. */
  readonly paidAmount: number
  /** EN: What the SII says of it; `unknown` for a code its table does not have. ES: `estado` — Estado según el SII; `unknown` ante un código que su tabla no tiene. */
  readonly status: FeeReceiptStatus
  /** EN: The state's code as the SII wrote it. ES: `estado` — El código del estado tal como lo escribió el SII. */
  readonly statusCode: string
  /** EN: Date the state took effect (annulled, observed, annulment requested), `YYYY-MM-DD`, or null when blank. ES: `fechaanulacion` — Fecha del estado (anulación, observación, solicitud de anulación), `AAAA-MM-DD`, o null si viene en blanco. */
  readonly statusDate: string | null
  /** EN: Barcode of the receipt, which names it for the SII. ES: `codigobarras` — Código de barras de la boleta, que la identifica ante el SII. */
  readonly barcode: string
  /** EN: Commune code of the receipt. ES: `cod_comuna` — Código de comuna de la boleta. */
  readonly communeCode: string
}

type ScriptValue = string | number

/**
 * EN: The values of the page's `xml_values` map, after every statement of the page, in document order.
 * ES: Los valores del mapa `xml_values` de la página, tras cada sentencia de la página, en el orden del documento.
 */
export type ReportValues = ReadonlyMap<string, ScriptValue>

/**
 * EN: One page of the monthly report, read.
 * ES: Una página del informe mensual, leída.
 */
export type MonthlyReport = {
  /** EN: Year of the report. ES: `anio_consulta` — Año del informe. */
  readonly year: number
  /** EN: Month of the report. ES: `mes_consulta` — Mes del informe. */
  readonly month: number
  /** EN: Taxpayer of the report. ES: `rut_arrastre` + `dv_arrastre` — Contribuyente del informe. */
  readonly taxpayer: SiiRut
  /** EN: Name of the taxpayer, trimmed. ES: `nombre_contribuyente` — Nombre del contribuyente, sin blancos en los bordes. */
  readonly taxpayerName: string
  /** EN: The page this is. ES: `pagina_solicitada` — La página que es. */
  readonly page: number
  /** EN: Receipts of the month. ES: `total_boletas` — Boletas del mes. */
  readonly total: number
  /** EN: The receipts of this page, in the SII's order. ES: Las boletas de esta página, en el orden del SII. */
  readonly receipts: readonly ReceivedFeeReceipt[]
  /** EN: Every value of `xml_values`, for the next page's form. ES: Cada valor de `xml_values`, para el formulario de la página siguiente. */
  readonly values: ReportValues
}

/**
 * EN: Why a page that is the report cannot be read: a statement of one of its maps whose right-hand side is none the
 * page writes, a field of a row that is missing, or a value that does not read.
 * ES: Por qué no se puede leer una página que es el informe: una sentencia de uno de sus mapas cuyo lado derecho no es
 * ninguno de los que escribe la página, un campo de una fila que falta, o un valor que no se lee.
 */
export type MonthlyReportFailure = {
  /** EN: What went wrong. ES: Qué falló. */
  readonly reason: 'unreadableStatement' | 'missingField' | 'invalidField'
  /** EN: The key of the map (`nroboleta_3`, `total_boletas`) or `CantidadFilas`. ES: La clave del mapa (`nroboleta_3`, `total_boletas`) o `CantidadFilas`. */
  readonly field: string
}

/**
 * EN: What a page answered for the monthly report: the report, a page that is not it, or the report unreadable.
 * ES: Lo que respondió una página para el informe mensual: el informe, una página que no lo es, o el informe ilegible.
 */
export type MonthlyReportReading =
  | { readonly kind: 'report'; readonly report: MonthlyReport }
  | { readonly kind: 'notReport' }
  | { readonly kind: 'unreadable'; readonly failure: MonthlyReportFailure }

const VALUES = 'xml_values'
const ROWS_PER_PAGE = 100

/**
 * EN: The rows a page of the report holds at most, as the page's own script counts its pages.
 * ES: Las filas que trae como máximo una página del informe, como cuenta sus páginas el propio script de la página.
 */
export const FEE_REPORT_ROWS_PER_PAGE = ROWS_PER_PAGE

// A statement counts only when it starts a line and its key is a whole literal: the renderer reads
// `arr_informe_mensual['nroboleta_'+i]`, which is no row.
const STATEMENT = /^[ \t]*(xml_values|arr_informe_mensual)\[[ \t]*'([^'\n]*)'[ \t]*\][ \t]*(.*)$/
const ASSIGNMENT = /^(\+?=)(?!=)[ \t]*(.*?)[ \t]*;?[ \t]*$/
const STRING = /^"([^"\\]*)"$/
const INTEGER = /^\d+$/
const FORMAT_MILES = /^formatMiles\([ \t]*(?:"(\d+)"|'(\d+)')[ \t]*,[ \t]*(?:'\.'|"\.")[ \t]*\)$/
const ROW_COUNT = /^[ \t]*CantidadFilas[ \t]*=(?!=)[ \t]*(.*?)[ \t]*;?[ \t]*$/

const lines = (html: string): readonly string[] => html.split(/\r\n|\r|\n/)

const valueOf = (rhs: string): ScriptValue | null => {
  const text = STRING.exec(rhs)
  if (text !== null) return text[1]
  if (INTEGER.test(rhs)) return Number(rhs)
  const miles = FORMAT_MILES.exec(rhs)
  return miles === null ? null : (miles[1] ?? miles[2])
}

type ScriptMaps = { readonly values: Map<string, ScriptValue>; readonly rows: Map<string, ScriptValue> }

// The two maps, statement by statement in document order, never by running anything. A literal-key statement whose
// right-hand side is none the page writes is reported by its key.
const scriptMaps = (html: string): ScriptMaps | { readonly unreadable: string } => {
  const maps: ScriptMaps = { values: new Map(), rows: new Map() }
  for (const line of lines(html)) {
    const statement = STATEMENT.exec(line)
    if (statement === null) continue
    const [, map, key, rest] = statement
    const target = map === VALUES ? maps.values : maps.rows
    const assignment = ASSIGNMENT.exec(rest)
    if (assignment === null) return { unreadable: key }
    const [, operator, rhs] = assignment
    if (operator === '=') {
      const value = valueOf(rhs)
      if (value === null) return { unreadable: key }
      target.set(key, value)
      continue
    }
    // `+=` adds a bare integer to a number of `xml_values`, as the page grows its sums; anything else is not a sum.
    const current = target.get(key)
    if (map !== VALUES || !INTEGER.test(rhs) || typeof current !== 'number') return { unreadable: key }
    target.set(key, current + Number(rhs))
  }
  return maps
}

const textOf = (value: ScriptValue | undefined): string | undefined => (value === undefined ? undefined : String(value))

const rutOf = (body: string | undefined, verifier: string | undefined): SiiRut | null => {
  if (body === undefined || verifier === undefined) return null
  const trimmedBody = body.trim()
  const trimmedVerifier = verifier.trim()
  if (!/^\d{1,8}$/.test(trimmedBody) || !/^[\dkK]$/.test(trimmedVerifier)) return null
  return siiRutOrNull(`${trimmedBody}-${trimmedVerifier}`)
}

/**
 * EN: The taxpayer of the session, from the menu of the received fee receipts (`rut_arrastre` and `dv_arrastre` of
 * its `xml_values`), or null when the page is not that menu.
 * ES: El contribuyente de la sesión, desde el menú de las boletas de honorarios recibidas (`rut_arrastre` y
 * `dv_arrastre` de su `xml_values`), o null si la página no es ese menú.
 */
export const feeReceiptMenuTaxpayer = (html: string): SiiRut | null => {
  const maps = scriptMaps(html)
  if ('unreadable' in maps) return null
  return rutOf(textOf(maps.values.get('rut_arrastre')), textOf(maps.values.get('dv_arrastre')))
}

const declares = (html: string): boolean => {
  const all = lines(html)
  const value = (key: string): boolean =>
    all.some((line) => STATEMENT.exec(line)?.[1] === VALUES && STATEMENT.exec(line)?.[2] === key)
  return (
    value('anio_consulta') &&
    value('mes_consulta') &&
    all.some((line) => /^[ \t]*var[ \t]+arr_informe_mensual[ \t]*=/.test(line))
  )
}

// The SII's own script reads a date as two digits, one character, two digits, one character and the year.
const dateOf = (value: string): string | null => {
  const match = /^(\d{2}).(\d{2}).(\d{4})$/.exec(value.trim())
  if (match === null) return null
  const iso = `${match[3]}-${match[2]}-${match[1]}`
  return isIsoDate(iso) ? iso : null
}

const wholeOf = (value: string | undefined): number | null => {
  if (value === undefined || !INTEGER.test(value.trim())) return null
  const whole = Number(value.trim())
  return Number.isSafeInteger(whole) ? whole : null
}

const PARTNERSHIP: Readonly<Record<string, boolean>> = { SI: true, NO: false }

const statusOf = (code: string): FeeReceiptStatus =>
  Object.prototype.hasOwnProperty.call(FEE_RECEIPT_STATUSES, code) ? FEE_RECEIPT_STATUSES[code] : 'unknown'

const ROW_FIELDS = [
  'codigobarras',
  'cod_comuna',
  'nroboleta',
  'estado',
  'fechaanulacion',
  'fecha_boleta',
  'rutemisor',
  'dvemisor',
  'nombre_emisor',
  'es_soc_profesional',
  'totalhonorarios',
  'retencion_receptor',
  'honorariosliquidos',
] as const

type RowField = (typeof ROW_FIELDS)[number]

// The first thing that did not read, if any: every check after it still runs, on a placeholder, and is not reported.
type Failures = { first: MonthlyReportFailure | null }

const note = (failures: Failures, failure: MonthlyReportFailure): void => {
  failures.first ??= failure
}

const need = <T>(failures: Failures, value: T | null, field: string): T => {
  if (value === null) note(failures, { reason: 'invalidField', field })
  return value as T
}

const receiptOf = (failures: Failures, rows: ReadonlyMap<string, ScriptValue>, index: number): ReceivedFeeReceipt => {
  const key = (name: RowField): string => `${name}_${index}`
  const field = (name: RowField): string => {
    const value = textOf(rows.get(key(name)))
    if (value === undefined) note(failures, { reason: 'missingField', field: key(name) })
    return value ?? ''
  }
  const values = Object.fromEntries(ROW_FIELDS.map((name) => [name, field(name)])) as Record<RowField, string>
  const partnership = values.es_soc_profesional.trim().toUpperCase()
  const statusDate = values.fechaanulacion.trim()
  return {
    number: need(failures, wholeOf(values.nroboleta), key('nroboleta')),
    date: need(failures, dateOf(values.fecha_boleta), key('fecha_boleta')),
    issuerRut: need(failures, rutOf(values.rutemisor, values.dvemisor), key('rutemisor')),
    issuerName: values.nombre_emisor.trim(),
    professionalPartnership: need(
      failures,
      Object.prototype.hasOwnProperty.call(PARTNERSHIP, partnership) ? PARTNERSHIP[partnership] : null,
      key('es_soc_profesional'),
    ),
    grossAmount: need(failures, wholeOf(values.totalhonorarios), key('totalhonorarios')),
    withheldAmount: need(failures, wholeOf(values.retencion_receptor), key('retencion_receptor')),
    paidAmount: need(failures, wholeOf(values.honorariosliquidos), key('honorariosliquidos')),
    status: statusOf(values.estado),
    statusCode: values.estado,
    statusDate: statusDate === '' ? null : need(failures, dateOf(statusDate), key('fechaanulacion')),
    barcode: values.codigobarras,
    communeCode: values.cod_comuna,
  }
}

const rowCountOf = (html: string): number | null => {
  const counts = lines(html).flatMap((line) => {
    const match = ROW_COUNT.exec(line)
    return match === null ? [] : [match[1]]
  })
  return counts.length === 1 ? wholeOf(counts[0]) : null
}

const readReport = (failures: Failures, html: string, maps: ScriptMaps): MonthlyReport => {
  const { values, rows } = maps
  const value = (key: string): string | undefined => textOf(values.get(key))
  const year = value('anio_consulta')
  const month = wholeOf(value('mes_consulta'))
  const name = value('nombre_contribuyente')
  const header = {
    year: need(failures, year !== undefined && /^\d{4}$/.test(year) ? Number(year) : null, 'anio_consulta'),
    month: need(failures, month !== null && month >= 1 && month <= 12 ? month : null, 'mes_consulta'),
    taxpayer: need(failures, rutOf(value('rut_arrastre'), value('dv_arrastre')), 'rut_arrastre'),
    taxpayerName: need(failures, name === undefined ? null : name.trim(), 'nombre_contribuyente'),
    page: need(failures, wholeOf(value('pagina_solicitada')), 'pagina_solicitada'),
    total: need(failures, wholeOf(value('total_boletas')), 'total_boletas'),
  }
  const count = need(failures, rowCountOf(html), 'CantidadFilas') ?? 0
  const receipts = Array.from({ length: count }, (_, offset) => receiptOf(failures, rows, offset + 1))
  return { ...header, receipts, values }
}

/**
 * EN: Reads a page of the monthly report of received fee receipts from its served text, never by running it. It is the
 * report only when it declares `xml_values` with `anio_consulta` and `mes_consulta` and declares `arr_informe_mensual`.
 * Its rows are `1` to `CantidadFilas`, each with the thirteen fields the page's renderer prints.
 * ES: Lee una página del informe mensual de boletas de honorarios recibidas desde su texto servido, sin ejecutarla
 * nunca. Es el informe solo si declara `xml_values` con `anio_consulta` y `mes_consulta` y declara
 * `arr_informe_mensual`. Sus filas van de `1` a `CantidadFilas`, cada una con los trece campos que imprime el renderizador
 * de la página.
 */
export const readMonthlyReport = (html: string): MonthlyReportReading => {
  if (!declares(html)) return { kind: 'notReport' }
  const maps = scriptMaps(html)
  if ('unreadable' in maps)
    return { kind: 'unreadable', failure: { reason: 'unreadableStatement', field: maps.unreadable } }
  const failures: Failures = { first: null }
  const report = readReport(failures, html, maps)
  return failures.first === null ? { kind: 'report', report } : { kind: 'unreadable', failure: failures.first }
}

// What `CampoOculto` writes: nothing for a value that is undefined, the empty string or the number 0, as its loose
// comparison with "" leaves out.
const hiddenFields = (
  fields: readonly (readonly [string, ScriptValue | undefined])[],
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    fields.flatMap(([name, value]) =>
      value === undefined || value === '' || value === 0 ? [] : [[name, String(value)]],
    ),
  )

/**
 * EN: The form the page's own "Página Siguiente" button posts: `formulario1` as `CampoOculto` writes it from the page's
 * `xml_values`, with `pagina_solicitada` one more than the page and `CmdXls` `no`.
 * ES: El formulario que envía el propio botón "Página Siguiente" de la página: `formulario1` tal como lo escribe
 * `CampoOculto` desde el `xml_values` de la página, con `pagina_solicitada` uno más que la página y `CmdXls` `no`.
 */
export const nextReportPageForm = (report: MonthlyReport): Readonly<Record<string, string>> => {
  const value = (key: string): ScriptValue | undefined => report.values.get(key)
  return hiddenFields([
    ['rut_arrastre', value('rut_arrastre')],
    ['dv_arrastre', value('dv_arrastre')],
    ['cbanoinformemensual', value('anio_consulta')],
    ['cbmesinformemensual', value('mes_consulta')],
    ['pagina_solicitada', report.page + 1],
    ['pagina_actual', value('pagina_actual')],
    ['pagina_ant_codigo', value('pagina_ant_codigo')],
    ['pagina_med_codigo', value('pagina_med_codigo')],
    ['pagina_sig_codigo', value('pagina_sig_codigo')],
    ['pagina_lista', value('pagina_lista')],
    ['liquido1', value('suma_honorarios')],
    ['liquido2', value('suma_retencion_emisor')],
    ['liquido3', value('suma_retencion_receptor')],
    ['liquido4', value('suma_liquido')],
    ['CmdXls', 'no'],
  ])
}

/**
 * EN: The taxpayer's RUT in the two fields the report's form carries.
 * ES: El RUT del contribuyente en los dos campos que lleva el formulario del informe.
 */
export const taxpayerFields = (rut: SiiRut): { readonly rut_arrastre: string; readonly dv_arrastre: string } => {
  const { body, verifier } = splitSiiRut(rut)
  return { rut_arrastre: body, dv_arrastre: verifier }
}
