// The pages of the received fee receipts, both captured in production on 2026-11-30: the menu
// (`tests/fixtures/portal/TMBCOC_MenuConsultasContribRec.html`) and the monthly report of an empty month
// (`tests/fixtures/portal/TMBCOC_InformeMensualBheRec.html`). The report gets its year, month, page and rows written in
// here the way field behaviour serves them. Every name, RUT, amount and barcode here is invented.
import { capturedPage } from './captured-pages'

export const FEE_BASE = 'https://loa.sii.cl/cgi_IMT'
export const FEE_MENU = `${FEE_BASE}/TMBCOC_MenuConsultasContribRec.cgi`
export const FEE_REPORT = `${FEE_BASE}/TMBCOC_InformeMensualBheRec.cgi`

const withoutHeader = (html: string): string => html.replace(/^<!--[^\n]*\n/, '')

const swap = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`fee receipt page: ${from} not found`)
  return text.replace(from, () => to)
}

/** The menu of the received fee receipts as the SII serves it, for a session of the taxpayer `body`-`verifier`. */
export const feeMenuPage = (body = '76543210', verifier = '3'): string =>
  swap(
    swap(
      withoutHeader(capturedPage('TMBCOC_MenuConsultasContribRec')),
      `xml_values['rut_arrastre'] = "76543210";`,
      `xml_values['rut_arrastre'] = "${body}";`,
    ),
    `xml_values['dv_arrastre']  = "3";`,
    `xml_values['dv_arrastre']  = "${verifier}";`,
  )

/** One row of the report, with the values as the SII writes them. */
export type FeeRow = {
  readonly nroboleta: string
  readonly rutemisor: string
  readonly dvemisor: string
  readonly nombre_emisor: string
  readonly fecha_boleta: string
  readonly totalhonorarios: string
  readonly honorariosliquidos: string
  readonly es_soc_profesional: string
  readonly cod_comuna: string
  readonly retencion_receptor: string
  readonly estado: string
  readonly fechaanulacion: string
  readonly codigobarras: string
}

export const feeRow = (overrides: Partial<FeeRow> = {}): FeeRow => ({
  nroboleta: '41',
  rutemisor: '12345678',
  dvemisor: '5',
  nombre_emisor: 'PEDRO SOTO ROJAS',
  fecha_boleta: '05/11/2026',
  totalhonorarios: '500000',
  honorariosliquidos: '423750',
  es_soc_profesional: 'NO',
  cod_comuna: '13101',
  retencion_receptor: '76250',
  estado: 'N',
  fechaanulacion: ' ',
  codigobarras: 'AB12CD34EF56GH78IJ90',
  ...overrides,
})

/** How a row is written: its amounts with double or single quotes, and any field left out or written raw. */
export type RowStyle = {
  readonly quote?: '"' | "'"
  readonly omit?: keyof FeeRow
  /** A statement written in place of a field's, after `=`. */
  readonly raw?: { readonly field: keyof FeeRow; readonly rhs: string }
}

const amount = (digits: string, quote: string): string => `formatMiles(${quote}${digits}${quote},'.')`

// A row in the shape field behaviour serves it: uneven runs of spaces and tabs, trailing blanks, and the sums growing
// between its fields.
const rowStatements = (row: FeeRow, index: number, style: RowStyle = {}): string => {
  const quote = style.quote ?? '"'
  const line = (field: keyof FeeRow, rhs: string, pad = '            ', trail = ''): string => {
    if (style.omit === field) return ''
    const value = style.raw?.field === field ? style.raw.rhs : rhs
    return `arr_informe_mensual['${field}_${index}']${pad}=\t${value};${trail}\n`
  }
  return [
    line('nroboleta', `"${row.nroboleta}"`),
    line('rutemisor', `"${row.rutemisor}"`),
    line('dvemisor', `"${row.dvemisor}"`, '             '),
    line('nombre_emisor', `"${row.nombre_emisor}"`, '\t\t'),
    line('fecha_boleta', `"${row.fecha_boleta}"`),
    line('totalhonorarios', amount(row.totalhonorarios, quote), '      '),
    line('honorariosliquidos', amount(row.honorariosliquidos, quote), '   '),
    line('es_soc_profesional', `"${row.es_soc_profesional}"`, '   '),
    line('cod_comuna', `"${row.cod_comuna}"`, '           '),
    ' \n',
    // The sums leave annulled receipts out, as the page's footnote says and as field behaviour shows.
    row.estado === 'S'
      ? ''
      : `xml_values['suma_honorarios']                   +=      ${row.totalhonorarios};\n` +
        `xml_values['suma_retencion_receptor']           +=      ${row.retencion_receptor};\n` +
        `xml_values['suma_liquido']                      +=      ${row.honorariosliquidos};\n`,
    '\n',
    line('retencion_receptor', amount(row.retencion_receptor, quote), '   '),
    '\n',
    line('estado', `"${row.estado}"`, '               ', '      '),
    line('fechaanulacion', `"${row.fechaanulacion}"`, '\t\t', '        '),
    line('codigobarras', `"${row.codigobarras}"`, '         ', '  '),
  ].join('')
}

export type ReportOptions = {
  readonly year?: string
  readonly month?: string
  /** The page the report says it is, `pagina_solicitada` and `pagina_actual`. */
  readonly page?: number
  readonly total?: number
  readonly rows?: readonly FeeRow[]
  /** The first row's number on this page, 1 by default. */
  readonly firstIndex?: number
  readonly style?: RowStyle
  readonly rutBody?: string
  readonly rutVerifier?: string
  readonly name?: string
  readonly sigCode?: string
  readonly antCode?: string
}

const TEMPLATE = withoutHeader(capturedPage('TMBCOC_InformeMensualBheRec'))

/** The monthly report: the captured page with its year, month, page and rows written in. */
export const feeReportPage = (options: ReportOptions = {}): string => {
  const rows = options.rows ?? []
  const first = options.firstIndex ?? 1
  const statements = rows.map((row, offset) => rowStatements(row, first + offset, options.style)).join('\n')
  const replacements: readonly (readonly [string, string])[] = [
    ['"COMERCIAL ANDINA SPA"', `"${options.name ?? 'COMERCIAL ANDINA SPA'}"`],
    [
      `xml_values['rut_arrastre']              = "76543210"`,
      `xml_values['rut_arrastre']              = "${options.rutBody ?? '76543210'}"`,
    ],
    [
      `xml_values['dv_arrastre']               = "3"`,
      `xml_values['dv_arrastre']               = "${options.rutVerifier ?? '3'}"`,
    ],
    [
      `xml_values['anio_consulta']             = "2026"`,
      `xml_values['anio_consulta']             = "${options.year ?? '2026'}"`,
    ],
    [
      `xml_values['mes_consulta']              = "11"`,
      `xml_values['mes_consulta']              = "${options.month ?? '11'}"`,
    ],
    [`xml_values['cant_boletas']              = "0"`, `xml_values['cant_boletas']              = "${rows.length}"`],
    [
      `xml_values['total_boletas']             = "0"`,
      `xml_values['total_boletas']             = "${options.total ?? rows.length}"`,
    ],
    [
      `xml_values['pagina_solicitada']         = "1"`,
      `xml_values['pagina_solicitada']         = "${options.page ?? 1}"`,
    ],
    [
      `xml_values['pagina_sig_codigo']         = "00000000000000"`,
      `xml_values['pagina_sig_codigo']         = "${options.sigCode ?? '00000000000000'}"`,
    ],
    [
      `xml_values['pagina_ant_codigo']         = ""`,
      `xml_values['pagina_ant_codigo']         = "${options.antCode ?? ''}"`,
    ],
    [`xml_values['pagina_actual']         = "1"`, `xml_values['pagina_actual']         = "${options.page ?? 1}"`],
    ['CantidadFilas=0;', `CantidadFilas=${rows.length};`],
    [
      `xml_values['suma_liquido']              =0;\n`,
      `xml_values['suma_liquido']              =0;\n\n\n\n${statements}`,
    ],
  ]
  return replacements.reduce((text, [from, to]) => swap(text, from, to), TEMPLATE)
}

/** `count` invented rows, numbered from `from`, each with its own barcode. */
export const feeRows = (count: number, from = 1): readonly FeeRow[] =>
  Array.from({ length: count }, (_, offset) =>
    feeRow({ nroboleta: String(from + offset), codigobarras: `ZX${String(from + offset).padStart(18, '0')}` }),
  )
