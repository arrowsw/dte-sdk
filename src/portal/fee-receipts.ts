import { FEE_RECEIPTS_BASE_URL } from '../catalogs/portal'
import { DteError } from '../errors'
import { toSiiRut, type SiiRut } from '../model/rut'
import type { CallOverrides } from '../sii/client'
import { isPeriod } from '../time/chile'
import type { PortalClient } from './client'
import {
  declaresScriptValues,
  FEE_REPORT_ROWS_PER_PAGE,
  feeReceiptMenuTaxpayer,
  nextReportPageForm,
  readMonthlyReport,
  taxpayerFields,
  type MonthlyReport,
  type ReceivedFeeReceipt,
} from './pages/fee-receipts'
import {
  ensurePage,
  navigate,
  withFreshSessionRetry,
  withPortalSession,
  wrongPage,
  type PortalContext,
} from './session'
import { REQUEST_SPACING_MS } from './stamping'

const MENU_PAGE = 'TMBCOC_MenuConsultasContribRec'
const REPORT_PAGE = 'TMBCOC_InformeMensualBheRec'
const MENU_URL = `${FEE_RECEIPTS_BASE_URL}/${MENU_PAGE}.cgi`
const REPORT_URL = `${FEE_RECEIPTS_BASE_URL}/${REPORT_PAGE}.cgi`

/**
 * EN: What `unstable_listReceivedFeeReceipts` needs.
 * ES: Lo que necesita `unstable_listReceivedFeeReceipts`.
 */
export type ReceivedFeeReceiptsInput = {
  /** EN: Period, `YYYY-MM`. ES: `cbanoinformemensual` + `cbmesinformemensual` — Período, `AAAA-MM`. */
  readonly period: string
  /** EN: Company the caller expects the report to be of. The one compared is this one, or the client's when the call names none; with neither nothing is compared. It is never sent: it is compared with the taxpayer the menu names. ES: Empresa de la que quien llama espera el informe. Se compara esta, o la del cliente si la llamada no nombra ninguna; sin ninguna no se compara nada. Nunca se envía: se compara con el contribuyente que nombra el menú (`rut_arrastre` + `dv_arrastre`). */
  readonly companyRut?: string
}

/**
 * EN: The fee receipts a taxpayer received in a month, as the SII's monthly report lists them.
 * ES: Las boletas de honorarios electrónicas que recibió un contribuyente en un mes, tal como las lista el informe mensual
 * del SII.
 */
export type ReceivedFeeReceipts = {
  /** EN: Period, `YYYY-MM`, as asked. ES: `anio_consulta` + `mes_consulta` — Período, `AAAA-MM`, tal como se pidió. */
  readonly period: string
  /** EN: RUT of the taxpayer who received them: the one the menu names for the session. ES: `rut_arrastre` + `dv_arrastre` — RUT del contribuyente que las recibió: el que el menú nombra para la sesión. */
  readonly receiverRut: SiiRut
  /** EN: Name of the taxpayer, trimmed. ES: `nombre_contribuyente` — Nombre del contribuyente, sin blancos en los bordes. */
  readonly receiverName: string
  /** EN: The receipts, in the SII's order across its pages. ES: Las boletas, en el orden del SII a través de sus páginas. */
  readonly receipts: readonly ReceivedFeeReceipt[]
}

// A page of the application that is not what the step needed, or a report that does not hold together. Its details
// never quote the page: the report names the taxpayer and the issuers, and the menu the taxpayer's RUT.
const pageFailure = (context: PortalContext, step: string, details: Readonly<Record<string, unknown>>): DteError =>
  new DteError('SII_PORTAL_UNEXPECTED_PAGE', { operation: context.operation, step, ...details })

const doesNotAddUp = (context: PortalContext, details: Readonly<Record<string, unknown>>): DteError =>
  pageFailure(context, REPORT_PAGE, details)

// The menu names the taxpayer of the session, which is the only one whose report the SII gives. Both pages of the
// application load the sign-in scripts, so a page with a line that starts `var xml_values` is never read as a lost
// session. A menu that names no taxpayer is tried once more with a fresh session, as every read is; if that one
// answers the same, the error names the reason alone.
const sessionTaxpayer = (context: PortalContext): Promise<SiiRut> =>
  withFreshSessionRetry(context, async () => {
    const menu = await ensurePage(context, MENU_PAGE, MENU_URL)
    const taxpayer = feeReceiptMenuTaxpayer(menu.html)
    if (taxpayer !== null) return taxpayer
    if (declaresScriptValues(menu.html)) throw pageFailure(context, MENU_PAGE, { reason: 'menuWithoutTaxpayer' })
    throw wrongPage(context, MENU_PAGE, menu.html)
  })

type Asked = { readonly year: number; readonly month: number; readonly taxpayer: SiiRut; readonly page: number }

// The report's request follows a redirect, as the SII answers one without a session; a sign-in page at its end is a
// lost session. A page with a line that starts `var xml_values` that is not the report is refused with its reason
// alone, and the session is kept.
const reportPage = async (
  context: PortalContext,
  form: Readonly<Record<string, string>>,
  referer: string,
  asked: Asked,
): Promise<MonthlyReport> => {
  const answer = await navigate(context, REPORT_PAGE, 'POST', REPORT_URL, { form, referer })
  const reading = readMonthlyReport(answer.html)
  if (reading.kind === 'notReport') {
    if (declaresScriptValues(answer.html)) throw doesNotAddUp(context, { reason: 'notReport' })
    throw wrongPage(context, REPORT_PAGE, answer.html)
  }
  if (reading.kind === 'unreadable') throw doesNotAddUp(context, reading.failure)
  const { report } = reading
  if (report.year !== asked.year || report.month !== asked.month) throw doesNotAddUp(context, { reason: 'otherMonth' })
  if (report.taxpayer !== asked.taxpayer) throw doesNotAddUp(context, { reason: 'otherTaxpayer' })
  if (report.page !== asked.page) throw doesNotAddUp(context, { reason: 'otherPage' })
  return report
}

// A receipt is told by its issuer and its number; a barcode, when it has one, must not be seen twice either.
const withUnseen = (
  context: PortalContext,
  receipts: readonly ReceivedFeeReceipt[],
  page: readonly ReceivedFeeReceipt[],
): readonly ReceivedFeeReceipt[] => {
  const keys = new Set<string>()
  const barcodes = new Set<string>()
  for (const receipt of [...receipts, ...page]) {
    const key = `${receipt.issuerRut}#${receipt.number}`
    const barcode = receipt.barcode.trim()
    if (keys.has(key) || barcodes.has(barcode)) throw doesNotAddUp(context, { reason: 'repeatedReceipt' })
    keys.add(key)
    if (barcode !== '') barcodes.add(barcode)
  }
  return [...receipts, ...page]
}

// The page's own arithmetic: `Math.ceil(total / 100)` pages, every one of them but the last with 100 rows.
const assertFull = (context: PortalContext, report: MonthlyReport, pages: number): void => {
  if (report.page < pages && report.receipts.length !== FEE_REPORT_ROWS_PER_PAGE)
    throw doesNotAddUp(context, { reason: 'countMismatch' })
}

const readMonth = async (context: PortalContext, period: string, taxpayer: SiiRut): Promise<ReceivedFeeReceipts> => {
  const [year, month] = period.split('-')
  const asked = { year: Number(year), month: Number(month), taxpayer }
  const first = await reportPage(
    context,
    { ...taxpayerFields(taxpayer), pagina_solicitada: '0', cbmesinformemensual: month, cbanoinformemensual: year },
    MENU_URL,
    { ...asked, page: 1 },
  )
  // The page's own script counts its pages as the total over 100, and only ever offers the next one.
  const pages = Math.ceil(first.total / FEE_REPORT_ROWS_PER_PAGE)
  assertFull(context, first, pages)
  let receipts = withUnseen(context, [], first.receipts)
  let current = first
  while (current.page < pages) {
    await context.portal.sleep(REQUEST_SPACING_MS, context.overrides?.signal)
    const next = await reportPage(context, nextReportPageForm(current), REPORT_URL, {
      ...asked,
      page: current.page + 1,
    })
    if (next.total !== first.total) throw doesNotAddUp(context, { reason: 'otherTotal' })
    assertFull(context, next, pages)
    receipts = withUnseen(context, receipts, next.receipts)
    current = next
  }
  if (receipts.length !== first.total) throw doesNotAddUp(context, { reason: 'countMismatch' })
  return { period, receiverRut: taxpayer, receiverName: first.taxpayerName, receipts }
}

/**
 * EN: **Unstable**: its shape may change in any version, a patch included. It has never been run by this library
 * against the SII, and no month with receipts has been read in a session of its own; once it has, it becomes
 * `listReceivedFeeReceipts`.
 *
 * The electronic fee receipts (boletas de honorarios electrónicas) received in a month, from the SII's monthly report
 * of received receipts: the menu of the received receipts first, which names the taxpayer of the session, then the
 * report of that taxpayer and its further pages. The report is the one of the taxpayer the SII's menu names for the
 * session, and no other RUT is ever sent. Signed in with a company's RUT and tax password
 * (`unstable_createPasswordPortalClient` with the company's RUT), the menu named the company. Which taxpayer the menu
 * names for a session signed in with a certificate has not been seen, and by field behaviour the session of a person
 * does not reach a company's report. The company compared is the one the call names, or the client's when the call
 * names none: when it is not the taxpayer the menu names, the call is refused before the report is asked for. Fee
 * receipts exist only in production, so this reads production whatever the client's environment, as the MIPYME backup
 * and the activity verification do: a certification client reads real receipts too.
 *
 * Further pages are asked for as the page's own "Página Siguiente" button asks, up to the total over 100, about a second
 * apart. A month is returned whole or not at all: a page that declares more than 100 rows, a page of another month,
 * taxpayer, page or total, a page that is not the last without 100 receipts, a receipt already seen (the same issuer and number, or the same barcode), or receipts
 * that do not add up to the total the SII states throw. The page's sums are not returned: the SII leaves annulled
 * receipts out of them. The report's request follows a redirect, and a sign-in page at its end is
 * `SII_PORTAL_SESSION_EXPIRED`. A page with a line that starts `var xml_values`, as both pages of the fee receipts
 * have, is never taken for a lost session: a menu of that kind that names no taxpayer is tried once more with a fresh
 * session and then refused with its reason alone, and a report page of that kind that is not the report is refused at
 * once, the session kept.
 * ES: **Inestable**: su forma puede cambiar en cualquier versión, incluso un patch. Esta librería nunca la ha corrido
 * contra el SII, y ningún mes con boletas se ha leído en una sesión propia; cuando lo haya hecho, pasa a llamarse
 * `listReceivedFeeReceipts`.
 *
 * Las boletas de honorarios electrónicas recibidas en un mes, desde el informe mensual de boletas recibidas del SII:
 * primero el menú de las boletas recibidas, que nombra al contribuyente de la sesión, y luego el informe de ese
 * contribuyente y sus páginas siguientes. El informe es el del contribuyente que el menú del SII nombra para la sesión,
 * y nunca se envía otro RUT. Ingresando con el RUT y la clave tributaria de una empresa
 * (`unstable_createPasswordPortalClient` con el RUT de la empresa), el menú nombró a la empresa. Qué contribuyente nombra
 * el menú para una sesión iniciada con certificado no se ha visto, y por comportamiento de campo la sesión de una
 * persona no llega al informe de una empresa. La empresa que se compara es la que nombra la llamada, o la del cliente si
 * la llamada no nombra ninguna: si no es el contribuyente que nombra el menú, la llamada se rechaza antes de pedir el
 * informe. Las boletas de honorarios existen solo en producción, así que esto lee producción sea cual sea el ambiente
 * del cliente, como lo hacen el respaldo MIPYME y la verificación de actividades: un cliente de certificación también
 * lee boletas reales.
 *
 * Las páginas siguientes se piden como las pide el propio botón "Página Siguiente" de la página, hasta el total
 * dividido por 100, con cerca de un segundo entre ellas. Un mes se entrega completo o no se entrega: una página que
 * declara más de 100 filas, una página de otro mes, contribuyente, página o total, una página que no es la última sin 100 boletas, una boleta ya vista (el mismo
 * emisor y número, o el mismo código de barras), o boletas que no suman el total que declara el SII lanzan. Las sumas de
 * la página no se entregan: el SII deja fuera de ellas a las boletas anuladas. La petición del informe sigue una
 * redirección, y una página de ingreso al final es `SII_PORTAL_SESSION_EXPIRED`. Una página con una línea que empieza
 * por `var xml_values`, como la traen ambas páginas de las boletas de honorarios, nunca se toma por una sesión perdida:
 * un menú así que no nombra contribuyente se intenta una vez más con una sesión nueva y luego se rechaza solo con su
 * motivo, y una página así del informe que no es el informe se rechaza de inmediato, conservando la sesión.
 * @param portal EN: the client. ES: el cliente.
 * @param input EN: the period and, optionally, the company expected. ES: el período y, opcionalmente, la empresa esperada.
 * @param overrides EN: per-call overrides; `retry` reaches every request. ES: ajustes de la llamada; `retry` alcanza a cada petición.
 * @returns EN: the receiver and its receipts. ES: el receptor y sus boletas.
 * @throws {DteError} EN: `INVALID_DATE { field: 'period' }`, `INVALID_RUT { field: 'companyRut' }`, `INVALID_OPTION { field: 'companyRut' }` when the company compared is not the session's taxpayer, `SII_PORTAL_UNEXPECTED_PAGE` (with a `reason`, and no text of the page, when a page of the fee receipts does not read or the report does not add up), session and transport codes. ES: `INVALID_DATE { field: 'period' }`, `INVALID_RUT { field: 'companyRut' }`, `INVALID_OPTION { field: 'companyRut' }` si la empresa comparada no es el contribuyente de la sesión, `SII_PORTAL_UNEXPECTED_PAGE` (con un `reason`, y sin texto de la página, cuando una página de las boletas de honorarios no se lee o el informe no cuadra), códigos de sesión y de transporte.
 */
export const unstable_listReceivedFeeReceipts = (
  portal: PortalClient,
  input: ReceivedFeeReceiptsInput,
  overrides?: CallOverrides,
): Promise<ReceivedFeeReceipts> =>
  withPortalSession(portal, 'listReceivedFeeReceipts', overrides, async (context) => {
    if (!isPeriod(input.period)) throw new DteError('INVALID_DATE', { field: 'period' })
    const named = input.companyRut === undefined ? portal.companyRut : toSiiRut(input.companyRut, 'companyRut')
    const taxpayer = await sessionTaxpayer(context)
    if (named !== null && named !== taxpayer)
      throw new DteError('INVALID_OPTION', { field: 'companyRut', operation: context.operation })
    return readMonth(context, input.period, taxpayer)
  })
