import type { Certificate } from '../certificate/certificate'
import { generateSetId } from '../envelope/create'
import { DteError } from '../errors'
import type {
  BookTotalMismatch,
  BookTotals,
  PurchaseSalesBook,
  PurchaseSalesBookInput,
  PurchaseSalesCover,
  PurchaseSalesCoverInput,
} from '../model/book'
import { toSiiPurchaseSalesBook } from '../model/book-codec'
import { signEnveloped, verifyEnveloped, type SignatureVerification, type XmlSignature } from '../signature/xmldsig'
import { chileTimestamp } from '../time/chile'
import { assertMaxLength, sanitizeText } from '../text/sanitize'
import { assertBookZones, buildBookXml, normalizeBookCover } from './common'
import { normalizeBookEntry } from './entry'
import { accumulateBookTotals, assertPeriodTotals, normalizeBookTotals, sumBookEntries } from './totals'
import { entryWarnings, summaryWarnings } from './validations'
import { givenOrGeneratedId } from '../xml/id'

const ROOT_TAG = 'LibroCompraVenta'
const SIGNED_TAG = 'EnvioLibro'
const MAX_RECTIFICATION_CODE = 10
const MIN_COMMON_USE_FACTOR = 0.001
const MAX_COMMON_USE_FACTOR = 99.999
const MIN_ADDITIONAL_FACTOR = 0.001
const MAX_ADDITIONAL_FACTOR = 1

const normalizeCover = (cover: PurchaseSalesCoverInput): PurchaseSalesCover => {
  const kind = cover.kind ?? 'monthly'
  if (kind === 'special' && cover.notificationFolio === undefined)
    throw new DteError('MISSING_FIELD', { field: 'cover.notificationFolio' })
  if (kind === 'rectification' && cover.rectificationCode === undefined)
    throw new DteError('MISSING_FIELD', { field: 'cover.rectificationCode' })
  const rectificationCode = kind === 'rectification' ? sanitizeText(cover.rectificationCode, 'CodAutRec') : undefined
  if (rectificationCode !== undefined) assertMaxLength(rectificationCode, MAX_RECTIFICATION_CODE, 'CodAutRec')
  return {
    ...normalizeBookCover(cover),
    operation: cover.operation,
    kind,
    ...(rectificationCode === undefined ? {} : { rectificationCode }),
  }
}

const hasDecimalsUpTo = (value: number, decimals: number): boolean => {
  const scale = 10 ** decimals
  return Math.round(value * scale) / scale === value
}

const assertFactors = (input: PurchaseSalesBookInput): void => {
  const { commonUseVatFactor: factor, additionalTaxFactors } = input
  if (
    factor !== undefined &&
    !(factor >= MIN_COMMON_USE_FACTOR && factor <= MAX_COMMON_USE_FACTOR && hasDecimalsUpTo(factor, 3))
  )
    throw new DteError('INVALID_OPTION', { field: 'commonUseVatFactor' })
  for (const value of Object.values(additionalTaxFactors ?? {}))
    if (!(value >= MIN_ADDITIONAL_FACTOR && value <= MAX_ADDITIONAL_FACTOR && hasDecimalsUpTo(value, 4)))
      throw new DteError('INVALID_OPTION', { field: 'additionalTaxFactors' })
}

const assertCommonUseFactor = (rows: readonly BookTotals[] | null, factor: number | undefined): void => {
  if (factor === undefined && (rows ?? []).some((row) => (row.commonUseVat ?? 0) > 0))
    throw new DteError('MISSING_FIELD', { field: 'commonUseVatFactor' })
}

/**
 * EN: Builds a purchase and sales book (IECV): validates the cover and the zones of its submission, normalizes the lines
 * and computes the summaries. An explicit line total that differs from the SII formula is kept and reported in
 * `totalMismatches`, because the SII accepts some of them; `strictTotals` throws instead. The lines, and on a sales
 * book the rows of the summary of the period for the types that only come summed, are held to the SII's "Nuevas
 * validaciones a la IECV, DTE y DJ 3327 y 3328": what it rejects is refused, at the first line and then the first row
 * that breaks one, with the number of the validation in `details.validation`, and what it lets in with an objection is
 * built and listed in `warnings` (`BookWarning`). Each sentence is held on the types of document it names and on no
 * other, and a voided line on none. Refused: a line of the types `date` names without its date or its RUT (7, 8, 23,
 * 24); an exempt invoice (32, 34) whose exempt amount is zero or whose net amount or VAT is not (13, 29); a VAT of
 * fixed assets above the VAT of a purchase line (18); `issuedByBookOwner` on what is not a note (19, 39); an invoice
 * (30, 33) of a sales book with every amount in zero (28); a VAT withheld or not withheld above zero on a sale line of
 * a type that takes none (31); a sale line dated out of the month of the book (35); and the rows `summaryOnlyTotals`
 * names (46, 47, 49, 50). Last, the summary of the period, the totals kept in `previousTotals` with the signed lines and
 * `summaryOnlyTotals`, is held to the types `LibroCV_v10.xsd` gives `TotalesPeriodo`: a book whose summary carries a
 * count (`TotDoc`, `TotAnulado`, `TotOpIVANoRec`, `TotOpIVAUsoComun`) or a `MontoType` amount below zero is refused,
 * at the first row that carries one; a `ValorType` amount below zero is built, as the summary of a segment, whose
 * every total is signed.
 * ES: Arma un libro de compras y ventas (IECV): valida la carátula y las zonas de su envío, normaliza las líneas y calcula
 * los resúmenes. Un total explícito de línea que difiere de la fórmula del SII se conserva y se informa en
 * `totalMismatches`, porque el SII acepta algunos; `strictTotals` lanza en vez de eso. Las líneas (`Detalle`), y en un
 * libro de ventas las filas del resumen del período (`TotalesPeriodo`) de los tipos que solo van totalizados, se
 * someten a las "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328" del SII: lo que rechaza se rechaza, en la primera
 * línea y luego la primera fila que rompe una, con el número de la validación en `details.validation`, y lo que acepta
 * con reparo se arma y se informa en `warnings` (`BookWarning`). Cada frase se aplica a los tipos de documento que
 * nombra y a ningún otro, y a una línea anulada ninguna. Se rechaza: una línea de los tipos que nombra `date` sin su
 * fecha o su RUT (7, 8, 23, 24); una factura exenta (32, 34) con exento en cero o con neto o IVA distintos de cero (13,
 * 29); un IVA de activo fijo mayor que el IVA de una línea de compra (18); `issuedByBookOwner` en lo que no es una nota
 * (19, 39); una factura (30, 33) de un libro de ventas con todos los montos en cero (28); un IVA retenido o no retenido
 * mayor que cero en una línea de venta de un tipo que no lo lleva (31); una línea de venta fechada fuera del mes del
 * libro (35); y las filas que nombra `summaryOnlyTotals` (46, 47, 49, 50). Al final, el resumen del período
 * (`TotalesPeriodo`), los totales guardados en `previousTotals` con las líneas con su signo y `summaryOnlyTotals`, se
 * somete a los tipos que le da `LibroCV_v10.xsd`: se rechaza un libro cuyo resumen lleva bajo cero un conteo (`TotDoc`,
 * `TotAnulado`, `TotOpIVANoRec`, `TotOpIVAUsoComun`) o un monto `MontoType`, en la primera fila que lleva uno; un monto
 * `ValorType` bajo cero se arma, como el resumen de un segmento (`TotalesSegmento`), cuyos totales llevan todos signo.
 * @throws {DteError} EN: `BOOK_TOTAL_MISMATCH` with `strictTotals`; `MISSING_FIELD`, `INVALID_OPTION`, `INVALID_RUT`, `INVALID_DATE`, `INVALID_DOCUMENT_TYPE`, `INVALID_FOLIO`, `INVALID_AMOUNT`, `FIELD_TOO_LONG`, `ENCODING_UNSUPPORTED_CHAR` for a text `sanitizeText` refuses. For what the SII's validations reject: `MISSING_FIELD`, `INVALID_AMOUNT`, `INVALID_OPTION` or `INVALID_DATE` with the field in `details.field`, the position of the line in `details.index` and the number of the validation in `details.validation`, and for a row of the summary `INVALID_AMOUNT` with the field, the type of the row in `details.type` and the validation. For a total of the summary of the period below what its type admits, after every other check: `INVALID_AMOUNT` with the field in `details.field`, the type of the row in `details.type` and the value in `details.actual` (for the credit of a tax with a factor, `otherTaxes.amount`, the tax in `details.taxCode` and the credit). ES: `BOOK_TOTAL_MISMATCH` con `strictTotals`; `MISSING_FIELD`, `INVALID_OPTION`, `INVALID_RUT`, `INVALID_DATE`, `INVALID_DOCUMENT_TYPE`, `INVALID_FOLIO`, `INVALID_AMOUNT`, `FIELD_TOO_LONG`. Ante lo que rechazan las validaciones del SII: `MISSING_FIELD`, `INVALID_AMOUNT`, `INVALID_OPTION` o `INVALID_DATE` con el campo en `details.field`, la posición de la línea en `details.index` y el número de la validación en `details.validation`, y ante una fila del resumen `INVALID_AMOUNT` con el campo, el tipo de la fila en `details.type` y la validación. Ante un total del resumen del período bajo lo que admite su tipo, después de toda otra revisión: `INVALID_AMOUNT` con el campo en `details.field`, el tipo de la fila en `details.type` y el valor en `details.actual` (por el crédito de un impuesto con factor, `otherTaxes.amount`, el impuesto en `details.taxCode` y el crédito).
 */
export const createPurchaseSalesBook = (input: PurchaseSalesBookInput): PurchaseSalesBook => {
  const cover = normalizeCover(input.cover)
  const inputs = input.entries ?? []
  const summaryOnly = (input.summaryOnlyTotals ?? []).map(normalizeBookTotals)
  const previous = input.previousTotals ?? []
  assertBookZones({
    submission: cover.submission,
    entryCount: inputs.length,
    hasPreviousTotals: previous.length > 0,
    hasSummaryOnlyTotals: summaryOnly.length > 0,
  })
  assertFactors(input)
  const normalized = inputs.map((entry, index) =>
    normalizeBookEntry(entry, { operation: cover.operation, submission: cover.submission, index }),
  )
  const totalMismatches = normalized.flatMap(({ mismatch }): readonly BookTotalMismatch[] =>
    mismatch ? [mismatch] : [],
  )
  if (input.strictTotals && totalMismatches.length > 0) {
    const { index, expected, actual } = totalMismatches[0]
    throw new DteError('BOOK_TOTAL_MISMATCH', { index, expected, actual })
  }
  const entries = normalized.map(({ entry }) => entry)
  const lineTotals = sumBookEntries(entries)
  const period = accumulateBookTotals(previous, [...lineTotals, ...summaryOnly])
  const periodTotals = cover.submission === 'partial' || period.length === 0 ? null : period
  assertCommonUseFactor(periodTotals, input.commonUseVatFactor)
  const warnings = [...entryWarnings(entries, cover), ...summaryWarnings(periodTotals, cover)]
  const id = givenOrGeneratedId(input.id, 'id', () => generateSetId('LCV', input.now))
  const signedAt = chileTimestamp(input.now)
  assertPeriodTotals(periodTotals, input.additionalTaxFactors)
  return {
    id,
    cover,
    entries,
    segmentTotals:
      (cover.submission === 'partial' || cover.submission === 'adjustment') && entries.length > 0 ? lineTotals : null,
    periodTotals,
    ...(input.commonUseVatFactor === undefined ? {} : { commonUseVatFactor: input.commonUseVatFactor }),
    ...(input.additionalTaxFactors === undefined ? {} : { additionalTaxFactors: input.additionalTaxFactors }),
    totalMismatches,
    ...(warnings.length === 0 ? {} : { warnings }),
    signedAt,
  }
}

/**
 * EN: Renders the unsigned `LibroCompraVenta` XML.
 * ES: Renderiza el XML `LibroCompraVenta` sin firma.
 */
export const buildPurchaseSalesBookXml = (book: PurchaseSalesBook): string =>
  buildBookXml({
    rootTag: ROOT_TAG,
    signedTag: SIGNED_TAG,
    schema: 'LibroCV_v10.xsd',
    id: book.id,
    content: toSiiPurchaseSalesBook(book),
  })

/**
 * EN: A purchase and sales book with its signed XML, ready for `uploadBook`.
 * ES: Un libro de compras y ventas con su XML firmado, listo para `uploadBook`.
 */
export type SignedPurchaseSalesBook = PurchaseSalesBook & {
  /** EN: Signed XML with prolog. ES: XML firmado con prólogo. */
  readonly xml: string
  /** EN: Digest and signature values. ES: Valores de digest y firma. */
  readonly signature: XmlSignature
}

/**
 * EN: Signs the `EnvioLibro` with the sender certificate (enveloped XMLDSig, `URI="#ID"`).
 * ES: Firma el `EnvioLibro` con el certificado de quien envía (XMLDSig envuelta, `URI="#ID"`).
 */
export const signPurchaseSalesBook = (book: PurchaseSalesBook, certificate: Certificate): SignedPurchaseSalesBook => {
  const { xml, signature } = signEnveloped({
    xml: buildPurchaseSalesBookXml(book),
    elementTag: SIGNED_TAG,
    rootTag: ROOT_TAG,
    certificate,
  })
  return { ...book, xml, signature }
}

/**
 * EN: Verifies the signature of a `LibroCompraVenta` XML.
 * ES: Verifica la firma de un XML `LibroCompraVenta`.
 */
export const verifyPurchaseSalesBookSignature = (xml: string): SignatureVerification =>
  verifyEnveloped(xml, { elementTag: SIGNED_TAG, rootTag: ROOT_TAG })
