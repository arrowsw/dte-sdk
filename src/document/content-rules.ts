import { ADDITIONAL_TAXES, isAdditionalTaxCode } from '../catalogs/additional-taxes'
import { VAT_RATE } from '../catalogs/codes'
import type { DocumentType } from '../catalogs/document-types'
import { DteError } from '../errors'
import type { AdditionalTaxInput, DocumentWarning, LineItem, Totals, Withholding } from '../model/document'
import { NOT_FROM_LINES } from '../totals/calculate'
import { pow10, unitsOf, ZERO } from '../totals/exact'

// The rules the SII checks over the totals of a document, whoever worked them out: `createDocument` or its caller. The
// numbered validations are those of the SII's "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328": 55 to 57 are the
// DTE's own, and reject it or object to it on reception; 10 and 12 are the purchase book's, and object to it there.

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

const AMOUNTS = ['netAmount', 'exemptAmount', 'vatAmount', 'depositGuarantee', 'totalAmount'] as const

// `MntNeto`, `MntExe`, `IVA`, `GrntDep` and `MntTotal` are a `MontoType`, a whole number from zero up, in `Documento`
// and in a receipt, and a `ValorType`, a whole number of either sign, only in `Liquidacion`, the root of a settlement
// invoice, which has no `GrntDep`.
// Totals worked out from a global discount larger than the lines it applies to come out with a negative total.
const assertAmounts = (type: DocumentType, totals: Totals): void => {
  for (const field of AMOUNTS) {
    const amount = totals[field]
    if (amount !== undefined && !(Number.isInteger(amount) && (type === 43 || amount >= 0)))
      throw new DteError('INVALID_AMOUNT', { field: `totals.${field}` })
  }
}

// Validation 55, a rejection: an invoice declares its VAT. Totals worked out from lines of which none is subject to VAT
// carry none.
const assertInvoiceVat = ({ vatAmount }: Totals): void => {
  if (vatAmount === undefined) throw new DteError('MISSING_FIELD', { field: 'totals.vatAmount' })
}

// Validation 57, a rejection: an exempt invoice declares an exempt amount above zero, and a net amount and a VAT, when
// it declares them, of zero. Totals worked out from lines that add up to zero carry no exempt amount. The amounts are
// already whole numbers from zero up.
const assertExemptInvoice = (totals: Totals): void => {
  if (totals.exemptAmount === undefined) throw new DteError('MISSING_FIELD', { field: 'totals.exemptAmount' })
  if (totals.exemptAmount === 0) throw new DteError('INVALID_AMOUNT', { field: 'totals.exemptAmount' })
  for (const field of ['netAmount', 'vatAmount'] as const)
    if ((totals[field] ?? 0) !== 0) throw new DteError('INVALID_AMOUNT', { field: `totals.${field}` })
}

// What the taxes of the totals add to the total, by the table of codes of Formato DTE 2.5: an additional, a specific
// or an advance tax and the VAT on a trading margin add to it, and a withholding comes off it. Field 124 takes the VAT
// withheld off "en caso de facturas de compra", so a withholding the table gives a sale (46, 53) has no side of the
// sum the format states, and a code the table does not describe has none known: with either there is nothing to add.
const taxesOf = (withholdings: readonly Withholding[]): number | undefined =>
  withholdings.reduce<number | undefined>((taxes, { taxCode, amount }) => {
    if (taxes === undefined || !isAdditionalTaxCode(taxCode)) return undefined
    const { kind, documents } = ADDITIONAL_TAXES[taxCode]
    if (kind !== 'withholding') return taxes + amount
    return documents.includes(46) ? taxes - amount : undefined
  }, 0)

// Formato DTE 2.5, field 124: the total is the net amount, the exempt amount and the VAT, plus the additional and
// specific taxes, the VAT on a trading margin, the advance VAT and the deposit guarantee for containers, less the VAT
// withheld and the commissions and other charges with their VAT. With a tax whose side of the sum is not known there
// is no total to compare with.
const expectedTotal = (totals: Totals): number | undefined => {
  const taxes = taxesOf(totals.withholdings ?? [])
  if (taxes === undefined) return undefined
  const { netValue = 0, exemptValue = 0, vatValue = 0 } = totals.commissions ?? {}
  const charged =
    (totals.netAmount ?? 0) + (totals.exemptAmount ?? 0) + (totals.vatAmount ?? 0) + (totals.depositGuarantee ?? 0)
  return charged + taxes - netValue - exemptValue - vatValue
}

const mismatch = (field: string, expected: number, actual: number): DteError =>
  new DteError('TOTAL_MISMATCH', { field, expected, actual })

/**
 * EN: Refuses totals the SII rejects, in this order: a net amount, an exempt amount, a VAT, a deposit guarantee or a
 * total that is not a whole number, or is negative on any type but a settlement invoice (43); an invoice (33) without
 * its VAT (validation 55); an exempt invoice (34) without an exempt amount above zero, or with a net amount or a VAT
 * other than zero (validation 57); a total that is not the sum Formato DTE 2.5 defines (field 124), each tax of the
 * totals added or taken off as the table of codes says, checked unless the totals carry a withholding the table gives
 * a sale (46, 53) or a code it does not describe, whose side of the sum is not known; and a period amount that is not
 * the total plus the non-billable amount (field 126).
 * ES: Rechaza los totales que el SII rechaza, en este orden: un monto neto, un monto exento, un IVA, una garantía por
 * depósito de envases o un monto total que no es entero, o que es negativo en cualquier tipo salvo la liquidación
 * factura (43); una factura (33) sin IVA (validación 55); una factura exenta (34) sin monto exento mayor que cero, o
 * con monto neto o IVA distintos de cero (validación 57); un monto total que no es la suma que define el Formato DTE
 * 2.5 (campo 124), con cada impuesto de los totales sumado o restado según la tabla de códigos, revisado salvo que los
 * totales traigan una retención que la tabla da a una venta (46, 53) o un código que no describe, cuyo lado de la suma
 * no se conoce; y un monto del período que no es el total más el monto no facturable (campo 126).
 * @throws {DteError} EN: `INVALID_AMOUNT` and `MISSING_FIELD`, `TOTAL_MISMATCH` with `expected` and `actual`, and the field in `details.field`. ES: `INVALID_AMOUNT` y `MISSING_FIELD`, `TOTAL_MISMATCH` con `expected` y `actual`, y el campo en `details.field`.
 */
export const assertTotals = (type: DocumentType, totals: Totals): void => {
  assertAmounts(type, totals)
  if (type === 33) assertInvoiceVat(totals)
  if (type === 34) assertExemptInvoice(totals)
  const expected = expectedTotal(totals)
  if (expected !== undefined && expected !== totals.totalAmount)
    throw mismatch('totals.totalAmount', expected, totals.totalAmount)
  if (totals.periodAmount === undefined) return
  const period = totals.totalAmount + (totals.nonBillableAmount ?? 0)
  if (totals.periodAmount !== period) throw mismatch('totals.periodAmount', period, totals.periodAmount)
}

// Validation 10 names invoices, exempt invoices, settlement invoices and purchase invoices; 12 leaves out the exempt.
const ZERO_TOTAL_TYPES: readonly DocumentType[] = [33, 34, 43, 46]
const ZERO_NET_TYPES: readonly DocumentType[] = [33, 43, 46]

/**
 * EN: What the SII accepts in totals with an objection: a total of zero on a 33, 34, 43 or 46 (validation 10), a net
 * amount of zero on a 33, 43 or 46 (validation 12), and an invoice (33) whose net amount is not above zero (validation
 * 56), in that order.
 * ES: Lo que el SII acepta con reparo en los totales: un monto total en cero en un 33, 34, 43 o 46 (validación 10), un
 * monto neto en cero en un 33, 43 o 46 (validación 12), y una factura (33) cuyo monto neto no es mayor que cero
 * (validación 56), en ese orden.
 */
export const totalsWarnings = (type: DocumentType, totals: Totals): readonly DocumentWarning[] => {
  const net = totals.netAmount ?? 0
  return [
    ...(ZERO_TOTAL_TYPES.includes(type) && totals.totalAmount === 0
      ? [{ validation: 10, field: 'totals.totalAmount' } as const]
      : []),
    ...(ZERO_NET_TYPES.includes(type) && net === 0 ? [{ validation: 12, field: 'totals.netAmount' } as const] : []),
    ...(type === 33 && !(net > 0) ? [{ validation: 56, field: 'totals.netAmount' } as const] : []),
  ]
}

// What the caller passed that is no number to work with, which nothing refuses, is compared with nothing.
const numbers = (...values: readonly number[]): boolean =>
  values.every((value) => typeof value === 'number' && Math.abs(value) < 1e21)

// Whether an amount is a whole peso or more away from a rate, in percent with two decimals, of a base: a distance no
// rounding of that share gives. It is worked out over decimal digits, as the amounts are.
const apart = (amount: number, base: number, rate: number): boolean => {
  if (!numbers(amount, base, rate)) return false
  const gap = unitsOf(amount, 0) * pow10(4) - unitsOf(base, 0) * unitsOf(rate, 2)
  return (gap < ZERO ? ZERO - gap : gap) >= pow10(4)
}

// Whether a rate is another than the table's, each with the two decimals `TasaImp` holds.
const otherRate = (rate: number, table: number): boolean => numbers(rate) && unitsOf(rate, 2) !== unitsOf(table, 2)

/**
 * EN: What the taxes of the totals carry that the SII's sources ask against without saying it is rejected, each by the
 * rule it goes against and the field the caller gave it in: a place of `additionalTaxes`, or of `totals.withholdings`
 * when the totals came by hand. `taxRate`: a rate that is not the one the table of Formato DTE 2.5 gives the code,
 * compared with two decimals; the SII's "Instructivo sobre validaciones de DTE" (June 2026, page 6) checks it ("Si la
 * tasa de impuesto informada en totales no corresponde a la que está en las tablas") and field 116 of the format has
 * `TasaImp` follow the rate "válida al momento de la transacción", so the caller's rate is written. A code the table
 * gives no rate, and code 49, whose rate of 0 `TasaImp` cannot hold, are held to none. `taxAmount`: an amount that is
 * a whole peso or more away from its rate by the sum of the lines that carry its code (field 117); the same
 * instructions say it "debe cuadrar con lo informado en Encabezado (se considera tolerancia)", a tolerance they do not
 * state. It is not looked at for a tax without a rate, for one no line carries, for the codes field 117 leaves out of
 * its rule (`NOT_FROM_LINES`), nor when `fromLines` is false: beside a global discount or surcharge, which changes the
 * base of a tax in a way the format does not state, and with prices that include VAT. A tax worked out here with
 * nothing of the caller's is neither. Internal.
 * ES: Lo que traen los impuestos de los totales y que las fuentes del SII piden evitar sin decir que se rechaza, cada
 * uno por la regla contra la que va y el campo en que lo entregó el llamador: un lugar de `additionalTaxes`, o de
 * `totals.withholdings` cuando los totales vinieron a mano. `taxRate`: una tasa (`TasaImp`) que no es la que la tabla
 * del Formato DTE 2.5 da al código, comparada con dos decimales; el "Instructivo sobre validaciones de DTE" del SII
 * (junio de 2026, página 6) la revisa ("Si la tasa de impuesto informada en totales no corresponde a la que está en
 * las tablas") y el campo 116 del formato hace que `TasaImp` siga la tasa "válida al momento de la transacción", así
 * que se escribe la tasa del llamador. Un código al que la tabla no da tasa, y el código 49, cuya tasa 0 no cabe en
 * `TasaImp`, no se comparan con ninguna. `taxAmount`: un monto (`MontoImp`) que está a un peso entero o más de su tasa
 * por la suma de las líneas que llevan su código (campo 117); el mismo instructivo dice que "debe cuadrar con lo
 * informado en Encabezado (se considera tolerancia)", una tolerancia que no declara. No se mira en un impuesto sin
 * tasa, en uno que no lleva ninguna línea, en los códigos que el campo 117 deja fuera de su regla (`NOT_FROM_LINES`),
 * ni cuando `fromLines` es falso: junto a un descuento o recargo global, que cambia la base de un impuesto de un modo
 * que el formato no dice, y con precios con IVA incluido. Un impuesto calculado aquí sin nada del llamador tampoco.
 * Interno.
 * @param withholdings EN: the taxes of the totals. ES: `ImptoReten` — los impuestos de los totales.
 * @param lines EN: the lines of the document. ES: `Detalle` — las líneas del documento.
 * @param given EN: what the caller gave of the taxes worked out here, or `undefined` when the totals came by hand. ES: lo que el llamador entregó de los impuestos calculados aquí, o `undefined` cuando los totales vinieron a mano.
 * @param fromLines EN: whether the sum of its lines is the base of a tax. ES: si la suma de sus líneas es la base de un impuesto.
 */
export const taxWarnings = (
  withholdings: readonly Withholding[],
  lines: readonly Pick<LineItem, 'amount' | 'additionalTaxCodes'>[],
  given: readonly AdditionalTaxInput[] | undefined,
  fromLines: boolean,
): readonly DocumentWarning[] =>
  withholdings.flatMap(({ taxCode, rate, amount }, index): readonly DocumentWarning[] => {
    const place = given === undefined ? index : given.findIndex((tax) => tax.taxCode === taxCode)
    if (place < 0 || rate === undefined) return []
    const path = given === undefined ? `totals.withholdings[${place}]` : `additionalTaxes[${place}]`
    const table = isAdditionalTaxCode(taxCode) ? (ADDITIONAL_TAXES[taxCode].rate ?? 0) : 0
    const carrying = lines.filter(({ additionalTaxCodes }) => (additionalTaxCodes ?? []).includes(taxCode))
    const base = sum(carrying.map((line) => line.amount))
    const held = fromLines && carrying.length > 0 && !NOT_FROM_LINES.includes(taxCode)
    return [
      ...(table !== 0 && otherRate(rate, table) ? [{ rule: 'taxRate', field: `${path}.rate` } as const] : []),
      ...(held && apart(amount, base, rate) ? [{ rule: 'taxAmount', field: `${path}.amount` } as const] : []),
    ]
  })

/**
 * EN: What totals passed by hand say that their lines and their rate do not give, told and not refused, since totals
 * the caller gives are the caller's to match with the lines. `amountFromLines`: a net amount or an exempt amount that
 * is not the one `calculateTotals` works out from the lines and the global discounts and surcharges (Formato DTE 2.5,
 * fields 107 and 108); with prices that include VAT the net amount is that sum over 1 plus the VAT rate, and one a
 * peso away is another rounding of it. `vatFromNet`: a VAT a whole peso or more away from the net amount by the VAT
 * rate of the totals, or by 19 without one (field 112, "= a Monto neto * tasa IVA"). Internal.
 * ES: Lo que dicen los totales entregados a mano y no dan sus líneas ni su tasa, avisado y no rechazado, porque los
 * totales que entrega el llamador son suyos de cuadrar con las líneas. `amountFromLines`: un monto neto (`MntNeto`) o
 * un monto exento (`MntExe`) que no es el que `calculateTotals` calcula desde las líneas y los descuentos y recargos
 * globales (Formato DTE 2.5, campos 107 y 108); con precios con IVA incluido el neto es esa suma dividida por 1 más la
 * tasa de IVA, y uno a un peso de distancia es otro redondeo. `vatFromNet`: un IVA (`IVA`) a un peso entero o más del
 * monto neto por la tasa de IVA de los totales, o por 19 sin ella (campo 112, "= a Monto neto * tasa IVA"). Interno.
 * @param totals EN: the totals the caller gave. ES: `Totales` — los totales que entregó el llamador.
 * @param worked EN: the totals worked out from the lines. ES: los totales calculados desde las líneas.
 * @param grossPrices EN: whether the lines carry their VAT. ES: `MntBruto` — si las líneas traen su IVA.
 */
export const handTotalsWarnings = (
  totals: Totals,
  worked: Totals,
  grossPrices: boolean,
): readonly DocumentWarning[] => {
  const unlike = (field: 'netAmount' | 'exemptAmount', slack: number): readonly DocumentWarning[] =>
    Math.abs((totals[field] ?? 0) - (worked[field] ?? 0)) > slack
      ? [{ rule: 'amountFromLines', field: `totals.${field}` }]
      : []
  return [
    ...unlike('netAmount', grossPrices ? 1 : 0),
    ...unlike('exemptAmount', 0),
    ...(apart(totals.vatAmount ?? 0, totals.netAmount ?? 0, totals.vatRate ?? VAT_RATE)
      ? [{ rule: 'vatFromNet', field: 'totals.vatAmount' } as const]
      : []),
  ]
}

// `MntExe` and `MntTotal` of `Exportaciones` are decimals from zero up to 99999999999999.9999, with four decimals.
const MAX_EXPORT_AMOUNT = 1e14
const EXPORT_AMOUNTS = ['exemptAmount', 'totalAmount'] as const

/**
 * EN: Whether an amount is one `Exportaciones` takes for `MntExe` or `MntTotal`: a number from zero, below 10^14, with
 * four decimals at most. Internal.
 * ES: Si un monto es uno que `Exportaciones` acepta en `MntExe` o `MntTotal`: un número desde cero, bajo 10^14, con
 * cuatro decimales a lo más. Interno.
 */
export const isExportAmount = (amount: number): boolean =>
  typeof amount === 'number' &&
  Number.isFinite(amount) &&
  amount >= 0 &&
  amount < MAX_EXPORT_AMOUNT &&
  Number(amount.toFixed(4)) === amount

/**
 * EN: Refuses the totals of an export document the SII rejects: an exempt amount or a total that is not a number from
 * zero up with four decimals at most, as `Exportaciones` declares them, and a total that is not the exempt amount, the
 * one amount an export adds up to, or is not zero on an export without payment (Formato DTE 2.5, field 124).
 * ES: Rechaza los totales de un documento de exportación que el SII rechaza: un monto exento o un total que no es un
 * número desde cero con cuatro decimales a lo más, como los declara `Exportaciones`, y un total que no es el monto
 * exento, el único monto que suma una exportación, o que no es cero en una exportación sin pago (Formato DTE 2.5,
 * campo 124).
 * @param totals EN: the totals, worked out or given. ES: los totales, calculados o entregados.
 * @param withoutPayment EN: the export is without payment (`FmaPagExp` 21). ES: la exportación es sin pago (`FmaPagExp` 21).
 * @throws {DteError} EN: `INVALID_AMOUNT`, and `TOTAL_MISMATCH` with `expected` and `actual`, with the field in `details.field`. ES: `INVALID_AMOUNT`, y `TOTAL_MISMATCH` con `expected` y `actual`, con el campo en `details.field`.
 */
export const assertExportTotals = (totals: Totals, withoutPayment: boolean): void => {
  for (const field of EXPORT_AMOUNTS) {
    const amount = totals[field]
    if (amount !== undefined && !isExportAmount(amount))
      throw new DteError('INVALID_AMOUNT', { field: `totals.${field}` })
  }
  const expected = withoutPayment ? 0 : (totals.exemptAmount ?? 0)
  if (totals.totalAmount !== expected) throw mismatch('totals.totalAmount', expected, totals.totalAmount)
}
