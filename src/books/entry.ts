import { VAT_RATE } from '../catalogs/codes'
import { isBookDocumentType, type BookOperation, type BookSubmission } from '../catalogs/book-codes'
import { DteError } from '../errors'
import type { BookEntry, BookEntryInput, BookTotalMismatch } from '../model/book'
import { compact } from '../model/codec'
import { toSiiRut } from '../model/rut'
import { assertMaxLength, sanitizeText } from '../text/sanitize'
import { assertBookAmount, assertBookFolio, assertBookRate, toBookDate } from './common'
import { takesVatWithheld, VAT_DOCUMENTS } from './validations'

const MAX_NAME = 50
const MAX_INTERNAL_NUMBER = 10
const MAX_FOREIGN_ID = 20
const MAX_NATIONALITY = 3
const MAX_NON_RECOVERABLE_VAT = 5
const MAX_OTHER_TAXES = 20
const MAX_BRANCH_CODE = 999_999_999

// Fields the schema types as `ValorType`, which admits negatives on settlements and adjustments.
const SIGNED_AMOUNTS = [
  'exemptAmount',
  'netAmount',
  'vatAmount',
  'ownVatAmount',
  'thirdPartyVatAmount',
  'totalAmount',
  'nonBillableAmount',
  'periodAmount',
] as const

/**
 * EN: The amounts with a key of their own that `LibroCV_v10.xsd` types `MontoType`, never negative, on a line
 * (`Detalle`) and in the summary of the period (`TotalesPeriodo`) alike. `nonRecoverableVat.amount`, inside a list, is
 * one too and is held apart. Internal.
 * ES: Los montos con clave propia que `LibroCV_v10.xsd` tipa `MontoType`, nunca negativos, tanto en una línea
 * (`Detalle`) como en el resumen del período (`TotalesPeriodo`). `nonRecoverableVat.amount` (`MntIVANoRec`), dentro de
 * una lista, también lo es y se revisa aparte. Interno.
 */
export const UNSIGNED_AMOUNTS = [
  'fixedAssetNetAmount',
  'fixedAssetVatAmount',
  'commonUseVat',
  'lateVat',
  'freeZoneTax',
  'nonCreditableTax',
  'totalVatWithheld',
  'partialVatWithheld',
  'constructionCredit',
  'containerDeposit',
  'vatNotWithheld',
  'domesticTickets',
  'internationalTickets',
  'cigars',
  'cigarettes',
  'processedTobacco',
  'vehicleTax',
] as const

// The codes of withheld VAT (the format's table 7): 15 for a whole withholding that follows no change of subject, and
// the codes by product with their whole-withholding pairs. On a purchase book the withheld VAT travels under them in
// `OtrosImp` and the total leaves it out (section 3.4, fields 21 to 25), and so does a sale line of a type that takes
// neither `IVARetTotal` nor `IVARetParcial`, as an invoice that withholds by a change of subject (page 23), whose
// document takes it off its total. Code 35 is the gasoline tax, despite the "30 to 41" range the format mentions.
export const RETENTION_TAX_CODES: readonly number[] = [
  15, 30, 31, 32, 33, 34, 36, 37, 38, 39, 41, 47, 48, 49, 301, 321, 331, 341, 361, 371, 481,
]
const INITIAL_INVOICE_RETENTION = 60
// The withholdings the table of codes gives a sale (Formato DTE 2.5, section 4): the VAT on gold (46) and the tax of
// the newspaper vendors (53), on invoices and their notes. Field 124 takes the VAT withheld off "en caso de facturas
// de compra" alone, so neither has a side of the total the format states, and `createDocument` takes either total.
const SALE_WITHHOLDING_CODES: readonly number[] = [46, 53]

// `IVARetTotal` and `IVARetParcial` are fields of the sales detail alone (the format, sections 2.4 and 3.4). A purchase
// line carries the withheld VAT in `otherTaxes`, under its code, and its total takes it off from there: one of these
// two on it would be written and leave the total as if nothing had been withheld.
const SALE_WITHHOLDINGS = ['totalVatWithheld', 'partialVatWithheld'] as const

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

/**
 * EN: The SII formula for a line total, per book side (sections 2.4 and 3.4 of the format): the total of the document,
 * every other tax added and the withholdings below taken off. The withheld VAT of a purchase invoice comes off on both
 * sides, and each side carries it in its own fields: a sale line in `totalVatWithheld` and `partialVatWithheld`
 * (`IVARetTotal`, `IVARetParcial`, fields of the sales detail alone, of the types validation 31 names), and a purchase
 * line in `otherTaxes` under a withholding code, 15 when the whole VAT was withheld. A sale line of any other type, as
 * an invoice (33) that withholds by a change of subject, carries it in `otherTaxes` under its code, and it comes off
 * there too: its document takes it off its total, as `createDocument` holds totals given by hand (field 124 of Formato
 * DTE 2.5 names the VAT withheld of a purchase invoice alone), and the SII's validation 33 has the total "menos las
 * Retenciones", where field 36 of the sales detail adds a "Retención anticipo". A code of withheld VAT left in
 * `otherTaxes` on a sale line of the types of validation 31, where the sales detail has it go in its own fields, is
 * added as any other tax. Code 60, the tax withheld on a starting invoice, comes off on both sides. A withholding the
 * table of codes gives a sale, the VAT on gold (46) or the tax of the newspaper vendors (53), has no side of the total
 * a source states, and the document takes either: a sale line holds the total that adds it and, when that is the total
 * it carries, the one that takes it off, every such withholding of the line one way or the other; a line without a
 * total is written with the first. A purchase line adds it.
 * ES: La fórmula del SII para el total de una línea, según el lado del libro (secciones 2.4 y 3.4 del formato): el
 * total del documento, con todo otro impuesto sumado y las retenciones que siguen restadas. El IVA retenido de una
 * factura de compra se resta en ambos lados, y cada lado lo lleva en sus propios campos: una línea de venta en
 * `totalVatWithheld` y `partialVatWithheld` (`IVARetTotal`, `IVARetParcial`, campos solo del detalle de ventas, de los
 * tipos que nombra la validación 31), y una línea de compra en `otherTaxes` bajo un código de retención, 15 cuando se
 * retuvo todo el IVA. Una línea de venta de cualquier otro tipo, como una factura (33) que retiene por cambio de
 * sujeto, lo lleva en `otherTaxes` (`OtrosImp`) bajo su código, y ahí también se resta: su documento lo resta de su
 * total, como lo revisa `createDocument` en los totales entregados a mano (el campo 124 del Formato DTE 2.5 nombra solo
 * el IVA retenido de una factura de compra), y la validación 33 del SII tiene el total "menos las Retenciones", donde
 * el campo 36 del detalle de ventas suma una "Retención anticipo". Un código de IVA retenido dejado en `otherTaxes` en
 * una línea de venta de los tipos de la validación 31, donde el detalle de ventas lo lleva en sus propios campos, se
 * suma como cualquier otro impuesto. El código 60, el impuesto retenido de una factura de inicio, se resta en ambos
 * lados. Una retención que la tabla de códigos da a una venta, el IVA retenido oro (46) o el impuesto retenido
 * suplementeros (53), no tiene un lado del total que una fuente diga, y el documento admite ambos: una línea de venta
 * acepta el total que la suma y, si ese es el total que trae (`MntTotal`), el que la resta, todas las retenciones de
 * ese tipo de la línea en un sentido o en el otro; una línea sin total se escribe con el primero. Una línea de compra
 * la suma.
 */
export const expectedBookEntryTotal = (entry: BookEntryInput, operation: BookOperation): number => {
  const subtracts = (code: number): boolean =>
    code === INITIAL_INVOICE_RETENTION ||
    (RETENTION_TAX_CODES.includes(code) && (operation === 'purchase' || !takesVatWithheld(entry.type)))
  const otherTaxes = entry.otherTaxes ?? []
  const taxes = sum(otherTaxes.map((tax) => (subtracts(tax.code) ? -tax.amount : tax.amount)))
  const base =
    (entry.netAmount ?? 0) + (entry.exemptAmount ?? 0) + (entry.vatAmount ?? 0) + taxes + (entry.containerDeposit ?? 0)
  if (operation === 'sale') {
    const total =
      base -
      (entry.partialVatWithheld ?? 0) -
      (entry.totalVatWithheld ?? 0) -
      (entry.constructionCredit ?? 0) -
      (entry.settlement?.exemptValue ?? 0) -
      (entry.settlement?.netValue ?? 0) -
      (entry.settlement?.vatValue ?? 0)
    // The withholdings of a sale, added above, taken off instead.
    const sold = sum(otherTaxes.filter((tax) => SALE_WITHHOLDING_CODES.includes(tax.code)).map((tax) => tax.amount))
    const taken = total - 2 * sold
    return entry.totalAmount === taken ? taken : total
  }
  return (
    base +
    (entry.commonUseVat ?? 0) +
    sum((entry.nonRecoverableVat ?? []).map((item) => item.amount)) +
    (entry.nonCreditableTax ?? 0)
  )
}

const validate = (input: BookEntryInput, index: number): void => {
  if (!isBookDocumentType(input.type))
    throw new DteError('INVALID_DOCUMENT_TYPE', { field: 'type', type: input.type, index })
  assertBookFolio(input.folio, 'folio', index)
  if (input.referenceType !== undefined && !isBookDocumentType(input.referenceType))
    throw new DteError('INVALID_DOCUMENT_TYPE', { field: 'referenceType', type: input.referenceType, index })
  if (input.referenceFolio !== undefined) assertBookFolio(input.referenceFolio, 'referenceFolio', index)
  if (
    input.branchCode !== undefined &&
    !(Number.isSafeInteger(input.branchCode) && input.branchCode > 0 && input.branchCode <= MAX_BRANCH_CODE)
  )
    throw new DteError('INVALID_OPTION', { field: 'branchCode', index })
  if ((input.nonRecoverableVat ?? []).length > MAX_NON_RECOVERABLE_VAT)
    throw new DteError('INVALID_OPTION', { field: 'nonRecoverableVat', index })
  if ((input.otherTaxes ?? []).length > MAX_OTHER_TAXES)
    throw new DteError('INVALID_OPTION', { field: 'otherTaxes', index })
  for (const field of SIGNED_AMOUNTS) assertBookAmount(input[field], { field, signed: true, index })
  for (const field of UNSIGNED_AMOUNTS) assertBookAmount(input[field], { field, signed: false, index })
  for (const item of input.nonRecoverableVat ?? [])
    assertBookAmount(item.amount, { field: 'nonRecoverableVat.amount', signed: false, index })
  for (const tax of input.otherTaxes ?? []) {
    assertBookAmount(tax.amount, { field: 'otherTaxes.amount', signed: true, index })
    assertBookRate(tax.rate, 'otherTaxes.rate', index)
  }
  assertBookRate(input.taxRate, 'taxRate', index)
  for (const value of [input.settlement?.netValue, input.settlement?.exemptValue, input.settlement?.vatValue])
    assertBookAmount(value, { field: 'settlement', signed: true, index })
}

const text = (value: string | undefined, maxLength: number, field: string): string | undefined => {
  if (value === undefined) return undefined
  const sanitized = sanitizeText(value, field)
  assertMaxLength(sanitized, maxLength, field)
  return sanitized
}

// Field-observed SII rules on purchase books: with common-use or non-recoverable VAT, the rate and the recoverable VAT
// default to 0 and `MntNeto` must be present (a missing one produced `LBR-3`); with a rate and no net, net and VAT must be
// explicit zeros (omitting them produced `LRH` with `LBR-3`, zeros produced `LOK` with `LBR-2`).
// The SII rejects a purchase line whose net amount comes without a VAT (validation 1 of "Nuevas validaciones a la
// IECV, DTE y DJ 3327 y 3328"), whose VAT comes without its net amount (2), whose total comes with no net, exempt or
// VAT amount (6), and an invoice, a settlement invoice or a purchase invoice without a VAT (11); and the format has a
// document with no recoverable VAT carry it as zero (field 15 of the purchase detail: "Si en un documento no hay IVA
// recuperable debe venir con cero"). So both are written, as zero when left out, on every line but the one that
// brings its exempt amount alone and is none of those documents, which travels as it was given.
const purchaseDefaults = (input: BookEntryInput): Partial<BookEntryInput> => {
  const { netAmount, vatAmount, taxRate } = input
  if (input.commonUseVat !== undefined || input.nonRecoverableVat !== undefined)
    return { netAmount: netAmount ?? 0, vatAmount: vatAmount ?? 0, taxRate: taxRate ?? 0 }
  const exemptAlone =
    input.exemptAmount !== undefined &&
    netAmount === undefined &&
    vatAmount === undefined &&
    taxRate === undefined &&
    !VAT_DOCUMENTS.includes(input.type)
  return exemptAlone ? {} : { netAmount: netAmount ?? 0, vatAmount: vatAmount ?? 0 }
}

const saleDefaults = (input: BookEntryInput): Partial<BookEntryInput> => ({
  exemptAmount: input.exemptAmount ?? 0,
  netAmount: input.netAmount ?? 0,
  vatAmount: input.vatAmount ?? 0,
})

// A line that has its net amount has its VAT: both sides write the two together.
const withRate = (entry: BookEntryInput): BookEntryInput =>
  entry.taxRate === undefined && (entry.netAmount ?? 0) > 0 && (entry.vatAmount as number) > 0
    ? { ...entry, taxRate: VAT_RATE }
    : entry

/**
 * EN: Result of `normalizeBookEntry`.
 * ES: Resultado de `normalizeBookEntry`.
 */
export type NormalizedBookEntry = {
  /** EN: The line, ready to serialize. ES: La línea, lista para serializar. */
  readonly entry: BookEntry
  /** EN: The difference with the formula, when the total was explicit and does not match. ES: La diferencia con la fórmula, si el total era explícito y no calza. */
  readonly mismatch: BookTotalMismatch | null
}

/**
 * EN: Validates and normalizes one line: voided lines keep only type and folio, and the defaults of each book side and
 * the total apply to the rest. A sale line is written with its exempt amount, its net amount and its VAT, as zero when
 * left out; a purchase line with its net amount and its VAT, as zero when left out, unless it brings its exempt amount
 * alone, with no rate, and is not an invoice, a settlement invoice or a purchase invoice (30, 33, 40, 43, 45, 46).
 * ES: Valida y normaliza una línea: las anuladas conservan solo tipo y folio, y al resto se le aplican los valores por
 * defecto de cada lado del libro y el total. Una línea de venta se escribe con su exento, su neto y su IVA, en cero si
 * faltan; una línea de compra con su neto y su IVA (`MntNeto`, `MntIVA`), en cero si faltan, salvo que traiga solo su
 * exento, sin tasa, y no sea una factura, una liquidación factura ni una factura de compra (30, 33, 40, 43, 45, 46).
 * @throws {DteError} EN: `INVALID_DOCUMENT_TYPE`, `INVALID_FOLIO`, `INVALID_AMOUNT`, `INVALID_DATE`, `INVALID_RUT`, `INVALID_OPTION` (among others, a purchase line that brings `totalVatWithheld` or `partialVatWithheld`, with it in `details.field`), `FIELD_TOO_LONG`. ES: los mismos códigos; `INVALID_OPTION`, entre otros casos, ante una línea de compra que trae `totalVatWithheld` o `partialVatWithheld`, con él en `details.field`.
 */
export const normalizeBookEntry = (
  input: BookEntryInput,
  options: { readonly operation: BookOperation; readonly submission: BookSubmission; readonly index: number },
): NormalizedBookEntry => {
  const { operation, submission, index } = options
  validate(input, index)
  if (operation === 'purchase')
    for (const field of SALE_WITHHOLDINGS)
      if (input[field] !== undefined) throw new DteError('INVALID_OPTION', { field, index })
  const adjustment = input.adjustment ?? (submission === 'adjustment' ? 'add' : undefined)
  if (input.voided)
    return {
      entry: { type: input.type, folio: input.folio, voided: true, ...(adjustment ? { adjustment } : {}) },
      mismatch: null,
    }
  const defaults = operation === 'sale' ? saleDefaults(input) : purchaseDefaults(input)
  const filled = withRate({ ...input, ...defaults })
  const expected = expectedBookEntryTotal(filled, operation)
  const entry: BookEntry = compact({
    ...filled,
    adjustment,
    date: filled.date === undefined ? undefined : toBookDate(filled.date, 'date'),
    counterpartyRut:
      filled.counterpartyRut === undefined ? undefined : toSiiRut(filled.counterpartyRut, 'counterpartyRut'),
    counterpartyName: text(filled.counterpartyName, MAX_NAME, 'RznSoc'),
    internalNumber: text(filled.internalNumber, MAX_INTERNAL_NUMBER, 'NumInt'),
    foreignReceiver:
      filled.foreignReceiver &&
      compact({
        id: text(filled.foreignReceiver.id, MAX_FOREIGN_ID, 'NumId'),
        nationality: text(filled.foreignReceiver.nationality, MAX_NATIONALITY, 'Nacionalidad'),
      }),
    settlement: filled.settlement && {
      ...filled.settlement,
      issuerRut: toSiiRut(filled.settlement.issuerRut, 'settlement.issuerRut'),
    },
    totalAmount: filled.totalAmount ?? expected,
  })
  return {
    entry,
    mismatch:
      filled.totalAmount === undefined || filled.totalAmount === expected
        ? null
        : { index, type: input.type, folio: input.folio, expected, actual: filled.totalAmount },
  }
}
