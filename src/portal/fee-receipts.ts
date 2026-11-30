import { FEE_RECEIPTS_BASE_URL } from '../catalogs/portal'
import { DteError } from '../errors'
import { toSiiRut, type SiiRut } from '../model/rut'
import type { CallOverrides } from '../sii/client'
import { isPeriod } from '../time/chile'
import type { PortalClient } from './client'
import {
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
  portalRequest,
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
  /** EN: Company the caller expects the report to be of; the client's by default, and with neither nothing is compared. It is never sent: the report is the session's. ES: `rut_arrastre` + `dv_arrastre` — Empresa de la que quien llama espera el informe; por defecto la del cliente, y sin ninguna no se compara nada. Nunca se envía: el informe es el de la sesión. */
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
  /** EN: RUT of the taxpayer who received them: the one signed in. ES: `rut_arrastre` + `dv_arrastre` — RUT del contribuyente que las recibió: el que inició sesión. */
  readonly receiverRut: SiiRut
  /** EN: Name of the taxpayer, trimmed. ES: `nombre_contribuyente` — Nombre del contribuyente, sin blancos en los bordes. */
  readonly receiverName: string
  /** EN: The receipts, in the SII's order across its pages. ES: Las boletas, en el orden del SII a través de sus páginas. */
  readonly receipts: readonly ReceivedFeeReceipt[]
}

// A report that does not hold together. Its details never quote the page: it names the taxpayer and the issuers.
const doesNotAddUp = (context: PortalContext, details: Readonly<Record<string, unknown>>): DteError =>
  new DteError('SII_PORTAL_UNEXPECTED_PAGE', { operation: context.operation, step: REPORT_PAGE, ...details })

// The menu names the taxpayer of the session, which is the only one whose report the SII gives.
const sessionTaxpayer = (context: PortalContext): Promise<SiiRut> =>
  withFreshSessionRetry(context, async () => {
    const menu = await ensurePage(context, MENU_PAGE, MENU_URL)
    const taxpayer = feeReceiptMenuTaxpayer(menu.html)
    if (taxpayer === null) throw wrongPage(context, MENU_PAGE, menu.html)
    return taxpayer
  })

type Asked = { readonly year: number; readonly month: number; readonly taxpayer: SiiRut; readonly page: number }

const reportPage = async (
  context: PortalContext,
  form: Readonly<Record<string, string>>,
  referer: string,
  asked: Asked,
): Promise<MonthlyReport> => {
  const answer = await portalRequest(context, REPORT_PAGE, 'POST', REPORT_URL, { form, referer })
  const reading = readMonthlyReport(answer.html)
  if (reading.kind === 'notReport') throw wrongPage(context, REPORT_PAGE, answer.html)
  if (reading.kind === 'unreadable') throw doesNotAddUp(context, reading.failure)
  const { report } = reading
  if (report.year !== asked.year || report.month !== asked.month) throw doesNotAddUp(context, { reason: 'otherMonth' })
  if (report.taxpayer !== asked.taxpayer) throw doesNotAddUp(context, { reason: 'otherTaxpayer' })
  if (report.page !== asked.page) throw doesNotAddUp(context, { reason: 'otherPage' })
  return report
}

const withUnseen = (
  context: PortalContext,
  receipts: readonly ReceivedFeeReceipt[],
  page: readonly ReceivedFeeReceipt[],
): readonly ReceivedFeeReceipt[] => {
  const seen = new Set(receipts.map((receipt) => receipt.barcode))
  for (const receipt of page) {
    if (seen.has(receipt.barcode)) throw doesNotAddUp(context, { reason: 'repeatedReceipt' })
    seen.add(receipt.barcode)
  }
  return [...receipts, ...page]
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
  let receipts = withUnseen(context, [], first.receipts)
  let current = first
  while (receipts.length < first.total && current.page < pages) {
    await context.portal.sleep(REQUEST_SPACING_MS, context.overrides?.signal)
    const next = await reportPage(context, nextReportPageForm(current), REPORT_URL, {
      ...asked,
      page: current.page + 1,
    })
    if (next.total !== first.total) throw doesNotAddUp(context, { reason: 'otherTotal' })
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
 * The electronic fee receipts (boletas de honorarios electrónicas) the taxpayer received in a month, from the SII's
 * monthly report of received receipts: the menu of the received receipts first, which names the taxpayer of the
 * session, then the report of that taxpayer and its further pages. The report belongs to whoever signed in, and no
 * other RUT is ever sent: a company's receipts are read by signing in as the company
 * (`unstable_createPasswordPortalClient` with the company's RUT), and a client that presents a person's certificate
 * reads that person's. When the call or the client names a company that is not the taxpayer the menu names, the call
 * is refused before the report is asked for. Fee receipts exist only in production, so this reads production whatever
 * the client's environment, as the MIPYME backup and the activity verification do: a certification client reads real
 * receipts too.
 *
 * Further pages are asked for as the page's own "Página Siguiente" button asks, up to the total over 100, about a second
 * apart. A month is returned whole or not at all: a page of another month, taxpayer, page or total, a receipt already
 * seen (same barcode), or receipts that do not add up to the total the SII states throw. The page's sums are not
 * returned: the SII leaves annulled receipts out of them.
 * ES: **Inestable**: su forma puede cambiar en cualquier versión, incluso un patch. Esta librería nunca la ha corrido
 * contra el SII, y ningún mes con boletas se ha leído en una sesión propia; cuando lo haya hecho, pasa a llamarse
 * `listReceivedFeeReceipts`.
 *
 * Las boletas de honorarios electrónicas que recibió el contribuyente en un mes, desde el informe mensual de boletas
 * recibidas del SII: primero el menú de las boletas recibidas, que nombra al contribuyente de la sesión, y luego el
 * informe de ese contribuyente y sus páginas siguientes. El informe es de quien inició sesión, y nunca se envía otro
 * RUT: las boletas de una empresa se leen ingresando como la empresa (`unstable_createPasswordPortalClient` con el RUT
 * de la empresa), y un cliente que presenta el certificado de una persona lee las de esa persona. Si la llamada o el
 * cliente nombran una empresa que no es el contribuyente que nombra el menú, la llamada se rechaza antes de pedir el
 * informe. Las boletas de honorarios existen solo en producción, así que esto lee producción sea cual sea el ambiente
 * del cliente, como lo hacen el respaldo MIPYME y la verificación de actividades: un cliente de certificación también
 * lee boletas reales.
 *
 * Las páginas siguientes se piden como las pide el propio botón "Página Siguiente" de la página, hasta el total
 * dividido por 100, con cerca de un segundo entre ellas. Un mes se entrega completo o no se entrega: una página de otro
 * mes, contribuyente, página o total, una boleta ya vista (mismo código de barras), o boletas que no suman el total que
 * declara el SII lanzan. Las sumas de la página no se entregan: el SII deja fuera de ellas a las boletas anuladas.
 * @param portal EN: the client. ES: el cliente.
 * @param input EN: the period and, optionally, the company expected. ES: el período y, opcionalmente, la empresa esperada.
 * @param overrides EN: per-call overrides; `retry` reaches every request. ES: ajustes de la llamada; `retry` alcanza a cada petición.
 * @returns EN: the receiver and its receipts. ES: el receptor y sus boletas.
 * @throws {DteError} EN: `INVALID_DATE { field: 'period' }`, `INVALID_RUT { field: 'companyRut' }`, `INVALID_OPTION { field: 'companyRut' }` when the company named is not the session's taxpayer, `SII_PORTAL_UNEXPECTED_PAGE` (with `reason` when the report does not read or add up), session and transport codes. ES: `INVALID_DATE { field: 'period' }`, `INVALID_RUT { field: 'companyRut' }`, `INVALID_OPTION { field: 'companyRut' }` si la empresa nombrada no es el contribuyente de la sesión, `SII_PORTAL_UNEXPECTED_PAGE` (con `reason` si el informe no se lee o no cuadra), códigos de sesión y de transporte.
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
