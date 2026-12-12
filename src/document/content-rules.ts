import { ADDITIONAL_TAXES, isAdditionalTaxCode, type AdditionalTaxCode } from '../catalogs/additional-taxes'
import { VAT_RATE } from '../catalogs/codes'
import type { DocumentType } from '../catalogs/document-types'
import { DteError } from '../errors'
import type {
  AdditionalTaxInput,
  DocumentWarning,
  GlobalAdjustment,
  LineItem,
  Totals,
  Withholding,
} from '../model/document'
import {
  adjustmentOn,
  MAX_PERCENT,
  MAX_RATE,
  MIN_RATE,
  NOT_FROM_LINES,
  SLAUGHTER_ADVANCE_VAT,
} from '../totals/calculate'
import { between, HUNDRED, pow10, toNumber, unitsOf, ZERO } from '../totals/exact'

// The rules the SII checks over the totals of a document, whoever worked them out: `createDocument` or its caller. The
// numbered validations are those of the SII's "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328": 55 to 57 are the
// DTE's own, and reject it or object to it on reception; 10 and 12 are the purchase book's, and object to it there.

const AMOUNTS = [
  'netAmount',
  'exemptAmount',
  'vatAmount',
  'depositGuarantee',
  'totalAmount',
  'ownVatAmount',
  'thirdPartyVatAmount',
  'slaughterBase',
  'marginBase',
  'constructionCredit',
] as const

/**
 * EN: The least amount that is too large for the totals of a document, which hold 18 digits (`MontoType`, `ValorType`
 * and `MntImpType` of `SiiTypes_v10.xsd`). Internal.
 * ES: El menor monto que ya no cabe en los totales de un documento, que admiten 18 dígitos (`MontoType`, `ValorType` y
 * `MntImpType` de `SiiTypes_v10.xsd`). Interno.
 */
export const MAX_AMOUNT = 1e18

// `MntNeto`, `MntExe`, `IVA`, `GrntDep`, `MntTotal`, `IVAProp`, `IVATerc`, `MntBase`, `MntMargenCom` and `CredEC` are a
// `MontoType`, a whole number from zero up, in `Documento` and, those a receipt has, in a receipt, and a `ValorType`, a
// whole number of either sign, only in `Liquidacion`, the root of a settlement invoice, which has no `GrntDep`,
// `MntBase`, `MntMargenCom` nor `CredEC`. Both hold 18 digits.
// Totals worked out from a global discount larger than the lines it applies to come out with a negative total.
const assertAmounts = (type: DocumentType, totals: Totals): void => {
  for (const field of AMOUNTS) {
    const amount = totals[field]
    if (
      amount !== undefined &&
      !(Number.isInteger(amount) && Math.abs(amount) < MAX_AMOUNT && (type === 43 || amount >= 0))
    )
      throw new DteError('INVALID_AMOUNT', { field: `totals.${field}` })
  }
}

// `MontoImp` is a `ValorType`, a whole number of either sign and 18 digits, on every type that carries it.
const assertTaxAmounts = ({ withholdings = [] }: Totals): void =>
  withholdings.forEach(({ amount }, index) => {
    if (!(Number.isInteger(amount) && Math.abs(amount) < MAX_AMOUNT))
      throw new DteError('INVALID_AMOUNT', { field: `totals.withholdings[${index}].amount` })
  })

// Whether a rate is a number of 0.01 or more, of `most` hundredths at most and of two decimals at most, which is what
// the `PctType` of `SiiTypes_v10.xsd` holds: it is written as it comes.
const heldRate = (rate: unknown, most: bigint): boolean => {
  if (!(typeof rate === 'number' && Math.abs(rate) < 1e21)) return false
  const units = unitsOf(rate, 2)
  return units >= MIN_RATE && units <= most && toNumber(units, 2) === rate
}

// `TasaIVA` is a `PctType` under `Documento` and under `Liquidacion`. `TasaImp` is one under `Liquidacion`, and
// `Documento` stops it at 100.00. A receipt and an export document have neither.
const assertRates = (type: DocumentType, { vatRate, withholdings = [] }: Totals): void => {
  if (vatRate !== undefined && !heldRate(vatRate, MAX_PERCENT))
    throw new DteError('INVALID_AMOUNT', { field: 'totals.vatRate' })
  withholdings.forEach(({ rate }, index) => {
    if (rate !== undefined && !heldRate(rate, type === 43 ? MAX_PERCENT : MAX_RATE))
      throw new DteError('INVALID_AMOUNT', { field: `totals.withholdings[${index}].rate` })
  })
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
// withheld, the special credit of construction companies and the commissions and other charges with their VAT. With a
// tax whose side of the sum is not known there is no total to compare with.
const expectedTotal = (totals: Totals): number | undefined => {
  const taxes = taxesOf(totals.withholdings ?? [])
  if (taxes === undefined) return undefined
  const { netValue = 0, exemptValue = 0, vatValue = 0 } = totals.commissions ?? {}
  const charged =
    (totals.netAmount ?? 0) + (totals.exemptAmount ?? 0) + (totals.vatAmount ?? 0) + (totals.depositGuarantee ?? 0)
  return charged + taxes - (totals.constructionCredit ?? 0) - netValue - exemptValue - vatValue
}

const mismatch = (field: string, expected: number, actual: number): DteError =>
  new DteError('TOTAL_MISMATCH', { field, expected, actual })

/**
 * EN: Refuses totals the SII rejects, in this order: a net amount, an exempt amount, a VAT, a deposit guarantee, a
 * total, an own VAT or a VAT of third parties (`IVAProp`, `IVATerc`), a base of the slaughter of meat, a base of the
 * margins of trade or a special credit of construction companies (`MntBase`, `MntMargenCom`, `CredEC`) that is not a
 * whole number of at most 18 digits, or is negative on any type but a settlement invoice (43); an amount of a tax of the totals that is not a whole
 * number of at most 18 digits (`MontoImp`, a `ValorType`, of either sign); a VAT rate (`TasaIVA`) or a rate of a tax
 * of the totals (`TasaImp`) that is not a number from 0.01 to 999.99 with two decimals at most (`PctType`), and from
 * 0.01 to 100 for the rate of a tax on every type but a settlement invoice, as `Documento` declares it; an invoice
 * (33) without its VAT (validation 55); an exempt invoice (34) without an exempt amount above zero, or with a net
 * amount or a VAT other than zero (validation 57); a total that is not the sum Formato DTE 2.5 defines (field 124),
 * each tax of the totals added or taken off as the table of codes says and the credit of construction companies taken
 * off, checked unless the totals carry a withholding
 * the table gives a sale (46, 53) or a code it does not describe, whose side of the sum is not known; and a period
 * amount that is not the total plus the non-billable amount (field 126).
 * ES: Rechaza los totales que el SII rechaza, en este orden: un monto neto, un monto exento, un IVA, una garantía por
 * depósito de envases, un monto total, un IVA propio o un IVA de terceros (`IVAProp`, `IVATerc`), un monto base
 * faenamiento carne, un monto base de márgenes de comercialización o un crédito especial de empresas constructoras
 * (`MntBase`, `MntMargenCom`, `CredEC`) que no es un entero de hasta 18 dígitos, o que es negativo en cualquier tipo
 * salvo la liquidación factura (43); un monto de un impuesto
 * de los totales (`MontoImp`) que no es un entero de hasta 18 dígitos, de cualquier signo; una tasa de IVA
 * (`TasaIVA`) o una tasa de un impuesto de los totales (`TasaImp`) que no es un número de 0,01 a 999,99 con dos
 * decimales a lo más (`PctType`), y de 0,01 a 100 en la tasa de un impuesto en todo tipo salvo la liquidación
 * factura, como la declara `Documento`; una factura (33) sin IVA (validación 55); una factura exenta (34) sin monto
 * exento mayor que cero, o con monto neto o IVA distintos de cero (validación 57); un monto total que no es la suma
 * que define el Formato DTE 2.5 (campo 124), con cada impuesto de los totales sumado o restado según la tabla de
 * códigos y el crédito de empresas constructoras restado, revisado salvo que los totales traigan una retención que la tabla da a una venta (46, 53) o un código que
 * no describe, cuyo lado de la suma no se conoce; y un monto del período que no es el total más el monto no
 * facturable (campo 126).
 * @throws {DteError} EN: `INVALID_AMOUNT` and `MISSING_FIELD`, `TOTAL_MISMATCH` with `expected` and `actual`, and the field in `details.field`. ES: `INVALID_AMOUNT` y `MISSING_FIELD`, `TOTAL_MISMATCH` con `expected` y `actual`, y el campo en `details.field`.
 */
export const assertTotals = (type: DocumentType, totals: Totals): void => {
  assertAmounts(type, totals)
  assertTaxAmounts(totals)
  assertRates(type, totals)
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

// Whether a rate is another than the table's, each with the two decimals `TasaImp` holds. A rate that reaches here is
// one its field holds: `assertTotals` refuses any other in totals passed by hand, and `calculateTotals` in the taxes
// it works out.
const otherRate = (rate: number, table: number): boolean => unitsOf(rate, 2) !== unitsOf(table, 2)

// The least and the most a whole amount comes to, by how what is not whole in it is rounded: cut off, or rounded up.
// An amount below the least or above the most is one no rounding gives. They are worked out over decimal digits, as
// the amounts are.
type Range = readonly [bigint, bigint]

const TEN_THOUSAND = pow10(4)

// A rate, in hundredths of a percent, of a whole amount.
const share = (amount: bigint, rate: bigint): Range => between(amount * rate, TEN_THOUSAND)

const off = (amount: bigint, range: Range): boolean => amount < range[0] || amount > range[1]

/**
 * EN: What the taxes of the totals carry that the SII's sources ask against without saying it is rejected, each by the
 * rule it goes against and the field the caller gave it in: a place of `additionalTaxes`, or of `totals.withholdings`
 * when the totals came by hand. `taxRate`: a rate that is not the one the table of Formato DTE 2.5 gives the code,
 * compared with two decimals; the SII's "Instructivo sobre validaciones de DTE" (June 2026), which announces
 * validations to come, has one for it on page 6 ("Si la tasa de impuesto informada en totales no corresponde a la que
 * está en las tablas"), and field 116 of the format has `TasaImp` follow the rate "válida al momento de la
 * transacción", so the caller's rate is written. A code the table gives no rate, and code 49, whose rate of 0
 * `TasaImp` cannot hold, are held to none. `taxAmount`: an amount that no rounding of its rate by the lines that carry
 * its code gives (field 117): one below the shares of those lines each cut off, added up, or above them each rounded
 * up. The share of their sum, rounded once, lies between the two, and so does the amount worked out line by line, as
 * the same instructions announce it (page 5, "Tasa* valor de línea de detalle", added up and held to the one of the
 * totals on page 6, where "se considera tolerancia", a tolerance they do not state). The entries of a code the totals
 * carry more than once are added up and told at the first of them, when they bring one rate. It is not looked at for a
 * tax without a rate, for one no line carries, for a specific tax (28, 35, 51 and 52: the instructions leave
 * "combustibles" out of the rate by the line) nor for the other codes field 117 leaves out of its rule
 * (`NOT_FROM_LINES`, which lists them all), for a code whose entries bring different rates, beside a global discount or surcharge
 * that applies to one of its lines, which changes the base of a tax in a way the format does not state, nor with
 * prices that include VAT. The advance VAT on the slaughter of meat (17) is held instead to its rate by the slaughter
 * base of the totals (`MntBase`), whatever its lines, when the totals carry one on a type the format gives it to
 * (field 117 b, "Tasa * Monto base faenamiento"), and to nothing elsewhere. A tax worked out here with nothing of the caller's is neither. Internal.
 * ES: Lo que traen los impuestos de los totales y que las fuentes del SII piden evitar sin decir que se rechaza, cada
 * uno por la regla contra la que va y el campo en que lo entregó el llamador: un lugar de `additionalTaxes`, o de
 * `totals.withholdings` cuando los totales vinieron a mano. `taxRate`: una tasa (`TasaImp`) que no es la que la tabla
 * del Formato DTE 2.5 da al código, comparada con dos decimales; el "Instructivo sobre validaciones de DTE" del SII
 * (junio de 2026), que anuncia validaciones por venir, trae una para ella en su página 6 ("Si la tasa de impuesto
 * informada en totales no corresponde a la que está en las tablas"), y el campo 116 del formato hace que `TasaImp`
 * siga la tasa "válida al momento de la transacción", así que se escribe la tasa del llamador. Un código al que la
 * tabla no da tasa, y el código 49, cuya tasa 0 no cabe en `TasaImp`, no se comparan con ninguna. `taxAmount`: un
 * monto (`MontoImp`) que ningún redondeo de su tasa por las líneas que llevan su código da (campo 117): uno menor que
 * las partes de esas líneas truncadas, sumadas, o mayor que esas partes redondeadas hacia arriba. La parte de su suma,
 * redondeada una vez, queda entre ambas, y también el monto calculado línea por línea, como lo anuncia el mismo
 * instructivo (página 5, "Tasa* valor de línea de detalle", sumado y comparado con el de los totales en la página 6,
 * donde "se considera tolerancia", una tolerancia que no declara). Las entradas de un código que los totales traen más
 * de una vez se suman y se avisan en la primera, cuando traen una sola tasa. No se mira en un impuesto sin tasa, en
 * uno que no lleva ninguna línea, en un impuesto específico (28, 35, 51 y 52: el instructivo deja los "combustibles"
 * fuera de la tasa por la línea) ni en los otros códigos que el campo 117 deja fuera de su regla (`NOT_FROM_LINES`,
 * que los lista todos), en un código cuyas entradas traen tasas distintas, junto a un descuento o recargo global
 * que se aplica a una de sus líneas, que cambia la base de un impuesto de un modo que el formato no dice, ni con
 * precios con IVA incluido. El IVA anticipado faenamiento carne (17) se compara en cambio con su tasa por el monto
 * base faenamiento de los totales (`MntBase`), sean cuales sean sus líneas, cuando los totales traen uno en un tipo
 * al que el formato lo da (campo 117 b, "Tasa * Monto base faenamiento"), y con nada en otro. Un impuesto calculado aquí sin nada del llamador tampoco. Interno.
 * @param withholdings EN: the taxes of the totals. ES: `ImptoReten` — los impuestos de los totales.
 * @param lines EN: the lines of the document. ES: `Detalle` — las líneas del documento.
 * @param given EN: what the caller gave of the taxes worked out here, or `undefined` when the totals came by hand. ES: lo que el llamador entregó de los impuestos calculados aquí, o `undefined` cuando los totales vinieron a mano.
 * @param grossPrices EN: whether the lines carry their VAT. ES: `MntBruto` — si las líneas traen su IVA.
 * @param adjustments EN: the global discounts and surcharges. ES: `DscRcgGlobal` — los descuentos y recargos globales.
 * @param slaughterBase EN: the slaughter base of the totals, on a type the format gives it to. ES: `MntBase` — el monto base faenamiento de los totales, en un tipo al que el formato lo da.
 */
export const taxWarnings = (
  withholdings: readonly Withholding[],
  lines: readonly Pick<LineItem, 'amount' | 'additionalTaxCodes' | 'exemptIndicator'>[],
  given: readonly AdditionalTaxInput[] | undefined,
  grossPrices: boolean,
  adjustments: readonly GlobalAdjustment[],
  slaughterBase = 0,
): readonly DocumentWarning[] =>
  withholdings.flatMap((entry, index): readonly DocumentWarning[] => {
    const { taxCode, rate } = entry
    const place = given === undefined ? index : given.findIndex((tax) => tax.taxCode === taxCode)
    if (place < 0 || rate === undefined) return []
    const path = given === undefined ? `totals.withholdings[${place}]` : `additionalTaxes[${place}]`
    const tax = isAdditionalTaxCode(taxCode) ? ADDITIONAL_TAXES[taxCode] : undefined
    const table = tax?.rate ?? 0
    const carrying = lines.filter(({ additionalTaxCodes }) => (additionalTaxCodes ?? []).includes(taxCode))
    // The entries of one code are its tax together, held at the first of them.
    const entries = withholdings.filter((other) => other.taxCode === taxCode)
    const single = entries[0] === entry && entries.every((other) => other.rate === rate)
    const held =
      !grossPrices &&
      carrying.length > 0 &&
      !NOT_FROM_LINES.includes(taxCode) &&
      single &&
      adjustmentOn(
        adjustments,
        carrying.map((line) => line.exemptIndicator),
      ) < 0
    // Field 117 b: the advance VAT on the slaughter of meat is its rate by the slaughter base, whatever its lines.
    const based = taxCode === SLAUGHTER_ADVANCE_VAT && slaughterBase > 0 && single
    // Its rate of the slaughter base, or each line's share, cut off or rounded up, added up.
    const bounds = (): Range =>
      based
        ? share(unitsOf(slaughterBase, 0), unitsOf(rate, 2))
        : carrying.reduce<Range>(
            ([least, most], line) => {
              const [low, high] = share(unitsOf(line.amount, 0), unitsOf(rate, 2))
              return [least + low, most + high]
            },
            [ZERO, ZERO],
          )
    const amount = (): bigint => entries.reduce((total, other) => total + unitsOf(other.amount, 0), ZERO)
    return [
      ...(table !== 0 && otherRate(rate, table) ? [{ rule: 'taxRate', field: `${path}.rate` } as const] : []),
      ...((held || based) && off(amount(), bounds()) ? [{ rule: 'taxAmount', field: `${path}.amount` } as const] : []),
    ]
  })

// Formato DTE 2.5, field 119: the credit of construction companies is "IVA *0,65".
const CREDIT_PERCENT = BigInt(65)

/**
 * EN: The special credit of construction companies that is above the most a rounding of 65 % of the VAT gives, told
 * as `creditFromVat` on the field the caller gave it in: `constructionCredit`, or `totals.constructionCredit` when the
 * totals came by hand. Formato DTE 2.5, field 119, has the credit "Valor num. = IVA *0,65", the 0.65 of article 21 of
 * Decreto Ley N° 910 of 1975; Ley N° 21.420 and its amendments brought the factor to 0.325 and 0.1625 by the date of
 * the contract and of the works, and the article caps it per dwelling, so a credit below 65 % of the VAT is one the
 * law gives, and is not told. 65 % is the ceiling for an operation subject to VAT: the law also gives a credit on a
 * sale exempt under article 12 F of the VAT law, a share of its value (the SII's Circular N° 37 of 2023, 1.2.2), which
 * a document cannot tell from another and which, beside little or no VAT, is told. The format does not reject a
 * document for its content (page 11), and so the credit is told and not refused. A VAT left out is held as zero. The two are read by the digits they are written with, and are
 * whole numbers by now (`assertTotals`). Internal.
 * ES: El crédito especial de empresas constructoras (`CredEC`) mayor que lo más que da un redondeo del 65 % del IVA,
 * informado como `creditFromVat` en el campo en que lo entregó el llamador: `constructionCredit`, o
 * `totals.constructionCredit` cuando los totales vinieron a mano. El Formato DTE 2.5, campo 119, da el crédito como
 * "Valor num. = IVA *0,65", el 0,65 del artículo 21 del Decreto Ley N° 910 de 1975; la Ley N° 21.420 y sus
 * modificaciones llevaron el factor a 0,325 y 0,1625 según la fecha del contrato y de las obras, y el artículo lo topa
 * por vivienda, así que un crédito menor que el 65 % del IVA es uno que la ley da, y no se informa. El 65 % es el tope
 * para una operación afecta a IVA: la ley da también un crédito en una venta exenta por la letra F del artículo 12 de
 * la ley del IVA, una parte de su valor (Circular N° 37 de 2023 del SII, 1.2.2), que un documento no distingue de otro
 * y que, junto a poco o ningún IVA, se informa. El formato no rechaza un documento por su contenido (página 11), así
 * que el crédito se informa y no se rechaza. Un IVA omitido se
 * toma como cero. Los dos se leen por los dígitos con que se escriben, y ya son enteros (`assertTotals`). Interno.
 * @param totals EN: the totals, worked out or given. ES: `Totales` — los totales, calculados o entregados.
 * @param path EN: `totals.` when the totals came by hand, or nothing. ES: `totals.` cuando los totales vinieron a mano, o nada.
 */
export const creditWarnings = (totals: Totals, path: string): readonly DocumentWarning[] => {
  const credit = totals.constructionCredit ?? 0
  const [, most] = between(unitsOf(totals.vatAmount ?? 0, 0) * CREDIT_PERCENT, HUNDRED)
  return credit !== 0 && unitsOf(credit, 0) > most
    ? [{ rule: 'creditFromVat', field: `${path}constructionCredit` }]
    : []
}

/**
 * EN: What totals passed by hand say that no rounding of their lines and their rate gives, told and not refused, since
 * totals the caller gives are the caller's to match with the lines. Each amount is held between the least and the most
 * it comes to by how what is not whole in it is rounded, cut off or rounded up, so one that is whole is held to
 * itself. `amountFromLines`: a net amount or an exempt amount outside what its lines add up to after the global
 * discounts and surcharges on them (Formato DTE 2.5, fields 107 and 108), each taken in its turn of what the ones
 * before it left, as `calculateTotals` takes them, whose rounding section D of the format does not state; with prices
 * that include VAT the net amount is that over 1 plus the VAT rate of the totals. `vatFromNet`: a VAT outside the net
 * amount by the VAT rate of the totals, or by 19 without one (field 112, "= a Monto neto * tasa IVA"); with prices
 * that include VAT, beside a net amount the lines give, a VAT that is what they leave after it is not told, as
 * `calculateTotals` works it out. The VAT rate is one `TasaIVA` holds, since `assertTotals` refuses any other. An
 * amount the totals leave out on a type that may leave it out is held to nothing. `vatSplit`: an own VAT and a VAT of
 * third parties that together are not the VAT, one of them given alone held with the other as zero, and a VAT left
 * out as zero (fields 113 and 114: a company that sells on behalf of a principal may split the VAT in the two, and
 * the field of the VAT holds the whole of it); the SII's validation 36 objects to the same on a line of a sales book.
 * `vatNotWithheld`, on a type that carries it: a VAT not withheld that is not the VAT less every withholding of a
 * purchase in the totals, where there is one and that is above zero, and one other than zero where it is not, a VAT
 * not withheld left out held as zero (field 118, "IVA - IVA Retenido por producto", not registered at zero). Where
 * every withholding of a purchase is zero, as code 49 brings, none and the whole VAT are both taken, since no source
 * says whether the field goes there. Beside a withholding of a sale or a code whose side of the total the table does
 * not give (`taxesOf`) nothing is held. Each amount is read by the digits it is written with, as the amounts of the
 * lines are: past 2^53 a number does not hold every peso, and what the document carries is what is written. Internal.
 * ES: Lo que dicen los totales entregados a mano y que ningún redondeo de sus líneas y su tasa da, avisado y no
 * rechazado, porque los totales que entrega el llamador son suyos de cuadrar con las líneas. Cada monto se compara con
 * lo menos y lo más que resulta según cómo se redondee lo que no es entero en él, truncado o hacia arriba, así que uno
 * entero se compara consigo mismo. `amountFromLines`: un monto neto (`MntNeto`) o un monto exento (`MntExe`) fuera de
 * lo que suman sus líneas después de los descuentos y recargos globales sobre ellas (Formato DTE 2.5, campos 107 y
 * 108), cada uno tomado en su turno de lo que dejaron los anteriores, como los toma `calculateTotals`, cuyo redondeo
 * la sección D del formato no dice; con precios con IVA incluido el neto es eso dividido por 1 más la tasa de IVA de
 * los totales. `vatFromNet`: un IVA (`IVA`) fuera del monto neto por la tasa de IVA de los totales, o por 19 sin ella
 * (campo 112, "= a Monto neto * tasa IVA"); con precios con IVA incluido, junto a un monto neto que dan las líneas, un
 * IVA que es lo que ellas dejan después de él no se avisa, como lo calcula `calculateTotals`. La tasa de IVA es una
 * que `TasaIVA` guarda, porque `assertTotals` rechaza cualquier otra. Un monto que los totales omiten en un tipo que
 * puede omitirlo no se compara con nada. `vatSplit`: un IVA propio y un IVA de terceros (`IVAProp`, `IVATerc`) que
 * juntos no son el IVA, con uno entregado solo comparado con el otro en cero y un IVA omitido como cero (campos 113 y
 * 114: una empresa que vende por cuenta de un mandante puede separar el IVA en los dos, y el campo del IVA lleva el
 * total); la validación 36 del SII repara lo mismo en una línea de un libro de ventas. `vatNotWithheld`, en un tipo
 * que lo lleva: un IVA no retenido (`IVANoRet`) que no es el IVA menos toda retención de una compra en los totales,
 * donde hay una y eso es mayor que cero, y uno distinto de cero donde no lo es, con un IVA no retenido omitido tomado
 * como cero (campo 118, "IVA - IVA Retenido por producto", que no se registra en cero). Donde toda retención de una
 * compra es cero, como la que trae el código 49, se admiten ninguno y el IVA entero, porque ninguna fuente dice si el
 * campo va ahí. Junto a una retención de una venta o un código cuyo lado del total la tabla no da (`taxesOf`) no se
 * compara nada. Cada monto se lee por los dígitos con que se escribe, como los montos de las líneas: sobre 2^53 un
 * número no guarda cada peso, y lo que el documento lleva es lo escrito. Interno.
 * @param totals EN: the totals the caller gave. ES: `Totales` — los totales que entregó el llamador.
 * @param lines EN: the lines of the document. ES: `Detalle` — las líneas del documento.
 * @param adjustments EN: the global discounts and surcharges. ES: `DscRcgGlobal` — los descuentos y recargos globales.
 * @param grossPrices EN: whether the lines carry their VAT. ES: `MntBruto` — si las líneas traen su IVA.
 * @param optional EN: whether the type may leave out its net amount, its exempt amount and its VAT: a dispatch guide (52). ES: si el tipo puede omitir su monto neto, su monto exento y su IVA: una guía de despacho (52).
 * @param withheld EN: whether the type carries a VAT not withheld: a purchase invoice and its notes (46, 56, 61). ES: `IVANoRet` — si el tipo lleva un IVA no retenido: una factura de compra y sus notas (46, 56, 61).
 */
export const handTotalsWarnings = (
  totals: Totals,
  lines: readonly Pick<LineItem, 'amount' | 'exemptIndicator'>[],
  adjustments: readonly GlobalAdjustment[],
  grossPrices: boolean,
  optional: boolean,
  withheld: boolean,
): readonly DocumentWarning[] => {
  // What the lines with an `IndExe` add up to after the global discounts and surcharges on them, each taken in its
  // turn of the least and of the most the ones before it left.
  const added = (indicator: 1 | undefined): Range => {
    const total = lines
      .filter((line) => line.exemptIndicator === indicator)
      .reduce((sum, line) => sum + unitsOf(line.amount, 0), ZERO)
    return adjustments
      .filter((adjustment) => adjustmentOn([adjustment], [indicator]) === 0)
      .reduce<Range>(
        ([least, most], { kind, valueType, value }) => {
          const after = (base: bigint): Range => {
            const [low, high] =
              valueType === 'percent' ? share(base, unitsOf(value, 2)) : between(unitsOf(value, 2), HUNDRED)
            return kind === 'discount' ? [base - high, base - low] : [base + low, base + high]
          }
          const [fromLeast, fromMost] = [after(least), after(most)]
          return [
            fromLeast[0] < fromMost[0] ? fromLeast[0] : fromMost[0],
            fromLeast[1] > fromMost[1] ? fromLeast[1] : fromMost[1],
          ]
        },
        [total, total],
      )
  }
  const stated = (field: 'netAmount' | 'exemptAmount' | 'vatAmount'): boolean =>
    !(optional && totals[field] === undefined)
  // The amounts are whole numbers by now, and the VAT rate one `TasaIVA` holds (`assertTotals`).
  const hundredths = unitsOf(totals.vatRate ?? VAT_RATE, 2)
  const net = unitsOf(totals.netAmount ?? 0, 0)
  const vat = unitsOf(totals.vatAmount ?? 0, 0)
  const taxed = added(undefined)
  // Lines that carry their VAT give the net amount over 1 plus the rate.
  const split = (amount: bigint, rounded: 0 | 1): bigint =>
    between(amount * TEN_THOUSAND, TEN_THOUSAND + hundredths)[rounded]
  const nets = grossPrices ? ([split(taxed[0], 0), split(taxed[1], 1)] as const) : taxed
  const netOff = off(net, nets)
  // What such lines leave after a net amount of theirs is their VAT, as `calculateTotals` works it out.
  const left = grossPrices && !netOff && !off(net + vat, taxed)
  const vatOff = !left && off(vat, share(net, hundredths))
  const { ownVatAmount: own, thirdPartyVatAmount: thirdParty } = totals
  const splitOff = (own ?? thirdParty) !== undefined && unitsOf(own ?? 0, 0) + unitsOf(thirdParty ?? 0, 0) !== vat
  // What the withholdings of a purchase leave of the VAT, none where that is not above zero. Beside a code whose side
  // of the total is not known (`taxesOf`) nothing is held. Where every withholding is zero, as code 49 brings, no
  // source says whether the field goes ("Sólo en facturas de Compra en que hay retención"), so none is taken too. It is
  // each amount that is zero and not their sum, since withholdings that cancel out are withholdings all the same.
  const notWithheldOff = (): boolean => {
    const taxes = totals.withholdings ?? []
    if (!withheld || taxesOf(taxes) === undefined) return false
    const purchased = taxes.filter(
      ({ taxCode }) => ADDITIONAL_TAXES[taxCode as AdditionalTaxCode].kind === 'withholding',
    )
    if (!totals.vatNotWithheld && purchased.every(({ amount }) => amount === 0)) return false
    const left = purchased.reduce((rest, { amount }) => rest - unitsOf(amount, 0), vat)
    return unitsOf(totals.vatNotWithheld ?? 0, 0) !== (purchased.length > 0 && left > ZERO ? left : ZERO)
  }
  return [
    ...(stated('netAmount') && netOff ? [{ rule: 'amountFromLines', field: 'totals.netAmount' } as const] : []),
    ...(stated('exemptAmount') && off(unitsOf(totals.exemptAmount ?? 0, 0), added(1))
      ? [{ rule: 'amountFromLines', field: 'totals.exemptAmount' } as const]
      : []),
    ...(stated('vatAmount') && vatOff ? [{ rule: 'vatFromNet', field: 'totals.vatAmount' } as const] : []),
    ...(splitOff ? [{ rule: 'vatSplit', field: 'totals.ownVatAmount' } as const] : []),
    ...(notWithheldOff() ? [{ rule: 'vatNotWithheld', field: 'totals.vatNotWithheld' } as const] : []),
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
