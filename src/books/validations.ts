import { SUMMARY_ONLY_DOCUMENT_TYPES } from '../catalogs/book-codes'
import { VAT_RATE } from '../catalogs/codes'
import { DteError, type DteErrorCode } from '../errors'
import type { BookEntry, BookTotals, BookWarning, PurchaseSalesCover } from '../model/book'
import { between, HUNDRED } from '../totals/exact'

// What the SII's "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328" asks of a purchase and sales book, by the
// number it gives each validation: 1 to 20 of a line of a purchase book, 21 to 41 of a line of a sales book and 42 to
// 54 of a row of the summary of a sales book. What it answers with a rejection ("Rechazo") is refused here, and what
// it lets in with an objection ("Reparo") is told. Its sentences name some types of document and close with "entre
// otros": each is held on the types it names and on no other, so nothing is refused on a guess.

type Told = BookWarning['validation']

const INVOICES = [30, 33]
const EXEMPT_INVOICES = [32, 34]
const SETTLEMENT_INVOICES = [40, 43]
const PURCHASE_INVOICES = [45, 46]
const EXPORT_INVOICES = [101, 110]
/**
 * EN: The credit and debit notes (55, 56, 60, 61, 104, 106, 111, 112), the only types the SII's validations 19 and 39
 * let carry `issuedByBookOwner`. Internal.
 * ES: Las notas de crédito y de débito (55, 56, 60, 61, 104, 106, 111, 112), los únicos tipos que las validaciones 19 y
 * 39 del SII dejan llevar `issuedByBookOwner` (`Emisor`). Interno.
 */
export const NOTES: readonly number[] = [55, 56, 60, 61, 104, 106, 111, 112]
const SETTLEMENT = 103
const REGISTRATION_REQUEST = 108
const RECEIPTS = [35, 39]
const EXEMPT_RECEIPTS = [38, 41]
const DOMESTIC_TICKETS = 919
const INTERNATIONAL_TICKETS = 924

/**
 * EN: The documents the SII's validations ask a VAT of: invoices, settlement invoices and purchase invoices (30, 33,
 * 40, 43, 45, 46). Internal.
 * ES: Los documentos a los que las validaciones del SII les piden un IVA: facturas, liquidaciones factura y facturas
 * de compra (30, 33, 40, 43, 45, 46). Interno.
 */
export const VAT_DOCUMENTS: readonly number[] = [...INVOICES, ...SETTLEMENT_INVOICES, ...PURCHASE_INVOICES]

// Validations 7 and 8 name invoices, exempt invoices, settlement invoices, purchase invoices and credit and debit
// notes; 23 and 24 name what gives a right to a tax credit, what is exempt and what is of export.
const NAMED_PURCHASES = [...VAT_DOCUMENTS, ...EXEMPT_INVOICES, 55, 56, 60, 61]
const NAMED_SALES = [...VAT_DOCUMENTS, ...EXEMPT_INVOICES, ...EXPORT_INVOICES, ...NOTES]
// Validation 31: settlements, settlement invoices, purchase invoices and credit and debit notes.
const WITHHOLDING = [SETTLEMENT, ...SETTLEMENT_INVOICES, ...PURCHASE_INVOICES, ...NOTES]
const WITHHELD = ['totalVatWithheld', 'partialVatWithheld', 'vatNotWithheld'] as const

/**
 * EN: Whether a sale line of a type of document takes the VAT withheld and the VAT not withheld in the fields of the
 * sales detail (`totalVatWithheld`, `partialVatWithheld`, `vatNotWithheld`): a settlement, a settlement invoice, a
 * purchase invoice and a credit or debit note (103, 40, 43, 45, 46, 55, 56, 60, 61, 104, 106, 111, 112), the types
 * the SII's validation 31 names. Internal.
 * ES: Si una línea de venta de un tipo de documento lleva el IVA retenido y el no retenido en los campos del detalle
 * de ventas (`IVARetTotal`, `IVARetParcial`, `IVANoRetenido`): una liquidación, una liquidación factura, una factura de
 * compra y una nota de crédito o de débito (103, 40, 43, 45, 46, 55, 56, 60, 61, 104, 106, 111, 112), los tipos que
 * nombra la validación 31 del SII. Interno.
 */
export const takesVatWithheld = (type: number): boolean => WITHHOLDING.includes(type)

// The VAT is 19 % since October 2003 (Law 19.888): an earlier period is not held to it.
const SINCE = '2003-10'

// A period, `YYYY-MM`, or the one of a date, `YYYY-MM-DD`, counted in months.
const monthOf = (text: string): number => Number(text.slice(0, 4)) * 12 + Number(text.slice(5, 7))

// Whether no rounding of the VAT rate by a net amount gives a VAT, give or take `slack`. The rows an earlier submission
// carried come as the caller keeps them: an amount that is not whole is compared with nothing.
const vatOff = (vat: number, net: number, slack = 0): boolean => {
  if (![vat, net, slack].every(Number.isSafeInteger)) return false
  const [least, most] = between(BigInt(net) * BigInt(VAT_RATE), HUNDRED)
  return BigInt(vat) < least - BigInt(slack) || BigInt(vat) > most + BigInt(slack)
}

type Line = {
  readonly entry: BookEntry
  readonly index: number
  readonly cover: PurchaseSalesCover
  // Whether an earlier line carries its type, its folio, its RUT and its operation.
  readonly repeated: boolean
}

const lineWarnings = ({ entry, index, cover, repeated }: Line): readonly BookWarning[] => {
  const { type, date } = entry
  const is = (types: readonly number[]): boolean => types.includes(type)
  const net = entry.netAmount ?? 0
  const vat = entry.vatAmount ?? 0
  const exempt = entry.exemptAmount ?? 0
  const total = entry.totalAmount as number
  const refuse = (code: DteErrorCode, field: string, validation: number): never => {
    throw new DteError(code, { field, index, validation })
  }
  const tell = (validation: Told, field: string, found: boolean): readonly BookWarning[] =>
    found ? [{ validation, field: `entries[${index}].${field}` }] : []
  // An exempt invoice: an exempt amount other than zero, and no net amount and no VAT but zero.
  const exemptAlone = (validation: number): void => {
    if (!is(EXEMPT_INVOICES)) return
    if (exempt === 0) refuse('INVALID_AMOUNT', 'exemptAmount', validation)
    if (net !== 0) refuse('INVALID_AMOUNT', 'netAmount', validation)
    if (vat !== 0) refuse('INVALID_AMOUNT', 'vatAmount', validation)
  }
  const noteAlone = (validation: number): void => {
    if (entry.issuedByBookOwner && !is(NOTES)) refuse('INVALID_OPTION', 'issuedByBookOwner', validation)
  }
  // The rate of the VAT is the one in force, whatever rate the line writes: a line with common-use or non-recoverable
  // VAT is written with a rate of zero. Under the tax of Law 18.211 the rate is that law's.
  const held = cover.period >= SINCE && entry.taxKind !== 'freeZone'
  // A book the SII asks for through a notification covers more than one period, and names the first.
  const monthsBefore = date === undefined || cover.kind === 'special' ? 0 : monthOf(cover.period) - monthOf(date)

  if (cover.operation === 'purchase') {
    if (is(NAMED_PURCHASES)) {
      if (date === undefined) refuse('MISSING_FIELD', 'date', 7)
      if (entry.counterpartyRut === undefined) refuse('MISSING_FIELD', 'counterpartyRut', 8)
    }
    exemptAlone(13)
    // The whole VAT of the document: the recoverable, the common-use and the non-recoverable one (the format, field
    // 15 of the purchase detail).
    const whole = (entry.nonRecoverableVat ?? []).reduce(
      (sum, item) => sum + item.amount,
      vat + (entry.commonUseVat ?? 0),
    )
    if ((entry.fixedAssetVatAmount ?? 0) > Math.abs(whole)) refuse('INVALID_AMOUNT', 'fixedAssetVatAmount', 18)
    noteAlone(19)
    return [
      ...tell(9, 'taxRate', is(VAT_DOCUMENTS) && entry.taxRate === undefined),
      ...tell(10, 'totalAmount', is([...VAT_DOCUMENTS, ...EXEMPT_INVOICES]) && total === 0),
      ...tell(12, 'netAmount', is(VAT_DOCUMENTS) && net === 0),
      ...tell(15, 'vatAmount', held && vatOff(whole, net)),
      ...tell(17, 'date', vat > 0 && (monthsBefore < 0 || monthsBefore > 2)),
      ...tell(20, 'folio', repeated),
    ]
  }

  if (is(NAMED_SALES)) {
    if (date === undefined) refuse('MISSING_FIELD', 'date', 23)
    if (entry.counterpartyRut === undefined && !is(PURCHASE_INVOICES)) refuse('MISSING_FIELD', 'counterpartyRut', 24)
  }
  // "En todas las Facturas debe declararse el Monto distintos de cero" does not say which amount: an invoice with
  // every amount in zero breaks it whichever it means, and one whose net amount alone is zero is told.
  if (is(INVOICES) && net === 0 && exempt === 0 && vat === 0 && total === 0) refuse('INVALID_AMOUNT', 'netAmount', 28)
  exemptAlone(29)
  for (const field of WITHHELD)
    if ((entry[field] ?? 0) > 0 && !takesVatWithheld(type)) refuse('INVALID_OPTION', field, 31)
  // The format's special case: a document of periodic home services goes in the period its tax accrues in.
  if (monthsBefore !== 0 && entry.serviceIndicator !== 1) refuse('INVALID_DATE', 'date', 35)
  noteAlone(39)
  const withheld = WITHHELD.map((field) => entry[field] ?? 0)
  const { settlement } = entry
  return [
    ...tell(25, 'taxRate', is([...VAT_DOCUMENTS, SETTLEMENT]) && entry.taxRate === undefined),
    ...tell(26, 'totalAmount', is([...INVOICES, ...PURCHASE_INVOICES, ...EXPORT_INVOICES]) && total === 0),
    ...tell(28, 'netAmount', is(INVOICES) && net === 0),
    ...tell(32, 'vatAmount', held && vatOff(vat, net)),
    ...tell(
      34,
      'periodAmount',
      entry.periodAmount !== undefined && entry.periodAmount !== total + (entry.nonBillableAmount ?? 0),
    ),
    // One of the two alone is held with the other as zero, as a row of the summary is (validation 54).
    ...tell(
      36,
      'ownVatAmount',
      (entry.ownVatAmount ?? entry.thirdPartyVatAmount) !== undefined &&
        (entry.ownVatAmount ?? 0) + (entry.thirdPartyVatAmount ?? 0) !== vat,
    ),
    ...tell(
      37,
      'vatAmount',
      withheld.some((amount) => amount > 0) && vat !== withheld.reduce((sum, amount) => sum + amount, 0),
    ),
    ...tell(
      38,
      'settlement.vatValue',
      is(SETTLEMENT_INVOICES) && settlement !== undefined && vatOff(settlement.vatValue ?? 0, settlement.netValue ?? 0),
    ),
    ...tell(40, 'taxKind', entry.taxKind === 'freeZone' && type !== REGISTRATION_REQUEST),
    ...tell(41, 'folio', repeated),
  ]
}

/**
 * EN: Holds the lines of a purchase and sales book to the SII's validations of a line, 1 to 20 on a purchase book and
 * 21 to 41 on a sales book: it throws at the first line the SII rejects, by the first validation it breaks, and gives
 * back what the SII lets in with an objection, line by line and each line by the number of the validation. A voided
 * line carries its type and its folio alone and is held to nothing. Internal.
 * ES: Somete las líneas (`Detalle`) de un libro de compras y ventas a las validaciones del SII para una línea, 1 a 20
 * en un libro de compras y 21 a 41 en uno de ventas: lanza ante la primera línea que el SII rechaza, por la primera
 * validación que rompe, y devuelve lo que el SII acepta con reparo, línea por línea y cada línea por el número de la
 * validación. Una línea anulada lleva solo su tipo y su folio y no se somete a nada. Interno.
 * @throws {DteError} EN: `MISSING_FIELD`, `INVALID_AMOUNT`, `INVALID_OPTION` or `INVALID_DATE`, with the field, the position of the line and the number of the validation in `details`. ES: `MISSING_FIELD`, `INVALID_AMOUNT`, `INVALID_OPTION` o `INVALID_DATE`, con el campo, la posición de la línea y el número de la validación en `details`.
 */
export const entryWarnings = (entries: readonly BookEntry[], cover: PurchaseSalesCover): readonly BookWarning[] => {
  const seen = new Set<string>()
  return entries.flatMap((entry, index) => {
    if (entry.voided) return []
    const key = [entry.type, entry.folio, entry.counterpartyRut, entry.adjustment].join()
    const repeated = seen.has(key)
    seen.add(key)
    return lineWarnings({ entry, index, cover, repeated })
  })
}

/**
 * EN: Holds the summary of the period of a sales book to the SII's validations of a row, 42 to 54, on the rows of the
 * types that only come summed (receipts, tickets without an invoice and other records): it throws at the first row
 * the SII rejects and gives back what it lets in with an objection, row by row. The rows are those the book writes,
 * with what earlier submissions carried. A purchase book, and a book without a summary of the period, are held to
 * nothing. Internal.
 * ES: Somete el resumen del período (`ResumenPeriodo`) de un libro de ventas a las validaciones del SII para una
 * fila, 42 a 54, en las filas de los tipos que solo van totalizados (boletas, pasajes sin factura y otros registros):
 * lanza ante la primera fila que el SII rechaza y devuelve lo que acepta con reparo, fila por fila. Las filas son las
 * que el libro escribe, con lo que arrastraron los envíos anteriores. Un libro de compras, y un libro sin resumen del
 * período, no se someten a nada. Interno.
 * @throws {DteError} EN: `INVALID_AMOUNT`, with the field, the type of the row and the number of the validation in `details`. ES: `INVALID_AMOUNT`, con el campo, el tipo de la fila y el número de la validación en `details`.
 */
export const summaryWarnings = (
  rows: readonly BookTotals[] | null,
  cover: PurchaseSalesCover,
): readonly BookWarning[] =>
  cover.operation === 'purchase'
    ? []
    : (rows ?? []).flatMap((row, index) => {
        const { type } = row
        if (!(SUMMARY_ONLY_DOCUMENT_TYPES as readonly number[]).includes(type)) return []
        const refuse = (field: string, validation: number): never => {
          throw new DteError('INVALID_AMOUNT', { field, type, validation })
        }
        const tell = (validation: Told, field: string, found: boolean): readonly BookWarning[] =>
          found ? [{ validation, field: `periodTotals[${index}].${field}` }] : []
        const { netAmount: net, vatAmount: vat, exemptAmount: exempt, totalAmount: total } = row
        const tickets = (row.domesticTickets ?? 0) + (row.internationalTickets ?? 0)
        if (RECEIPTS.includes(type) && net <= 0) refuse('netAmount', 46)
        if (EXEMPT_RECEIPTS.includes(type)) {
          if (exempt <= 0) refuse('exemptAmount', 47)
          if (net !== 0) refuse('netAmount', 47)
          if (vat !== 0) refuse('vatAmount', 47)
        }
        if (type === DOMESTIC_TICKETS && exempt <= 0 && !((row.domesticTickets ?? 0) > 0)) refuse('domesticTickets', 49)
        if (type === INTERNATIONAL_TICKETS && exempt <= 0 && !((row.internationalTickets ?? 0) > 0))
          refuse('internationalTickets', 50)
        return [
          ...tell(44, 'totalAmount', [...RECEIPTS, ...EXEMPT_RECEIPTS].includes(type) && total <= 0),
          // Each receipt rounds its own VAT, so the row may be a peso off for each of them.
          ...tell(
            51,
            'vatAmount',
            RECEIPTS.includes(type) && cover.period >= SINCE && vatOff(vat, net, Math.max(1, row.documentCount)),
          ),
          // The sentence names no other tax: a row that carries one is not held to it.
          ...tell(52, 'totalAmount', !row.otherTaxes?.length && total !== net + exempt + vat + tickets),
          ...tell(
            53,
            'periodAmount',
            row.periodAmount !== undefined && row.periodAmount !== total + (row.nonBillableAmount ?? 0),
          ),
          ...tell(
            54,
            'ownVatAmount',
            (row.ownVatAmount ?? row.thirdPartyVatAmount) !== undefined &&
              (row.ownVatAmount ?? 0) + (row.thirdPartyVatAmount ?? 0) !== vat,
          ),
        ]
      })
