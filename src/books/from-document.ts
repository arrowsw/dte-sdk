import { CHILEAN_PESO, VAT_RATE, WITHHOLDING_TAX_CODES } from '../catalogs/codes'
import type { BookOperation } from '../catalogs/book-codes'
import { isExport } from '../catalogs/document-types'
import { DteError } from '../errors'
import type { BookEntryInput, FolioConsumptionEntry, GuideEntryInput } from '../model/book'
import { compact } from '../model/codec'
import type { Document, Totals, Withholding } from '../model/document'
import { toSiiRut } from '../model/rut'
import { truncateText } from '../text/sanitize'
import { exchangeRateOf } from '../document/create'
import { convertToPesos } from '../totals/export'
import { readBreaks } from '../xml/elements'
import { dropC1 } from '../xml/escape'
import { RETENTION_TAX_CODES } from './entry'
import { takesVatWithheld } from './validations'

const GUIDE_TYPE = 52
const SALE_TRANSFER = 1
const CREDIT_NOTE_TYPE = 61
// The credit note and the export credit note: `creditNoteSign` treats both alike.
const CREDIT_NOTE_TYPES: readonly number[] = [CREDIT_NOTE_TYPE, 112]
// The debit (55, 56) and credit (60, 61) notes of a purchase invoice; an export note (104, 106, 111, 112) is on an
// export invoice.
const PURCHASE_INVOICE_NOTES: readonly number[] = [55, 56, 60, 61]
// The types field 26 of the purchase detail gives `IVANoRetenido` to: "Se usa sólo en Facturas de Compra emitidas y
// Notas de Crédito y Débito asociadas", a purchase invoice (45, 46) and the debit and credit notes of a purchase book.
const PURCHASE_NOT_WITHHELD: readonly number[] = [45, 46, ...PURCHASE_INVOICE_NOTES]

// The name a document gives, cut to the 50 characters of the book's `RznSoc`. A supplier's document may hold a
// character from U+0080 to U+009F, which a text of the book is refused with: nobody can change that document, so the
// character is left out. A name read with `parseXml` from the XML the library wrote for that document may hold it as
// the reference `writeXml` writes for it.
const bookName = (name: string): string => truncateText(dropC1(readBreaks(name)), 50)

/**
 * EN: Options of `bookEntryFromDocument`.
 * ES: Opciones de `bookEntryFromDocument`.
 */
export type BookEntryFromDocumentOptions = {
  /** EN: RUT of the book owner: decides who the counterparty is. ES: RUT del dueño del libro: decide quién es la contraparte. */
  readonly bookRut: string
  /** EN: Book side. ES: Lado del libro. */
  readonly operation: BookOperation
  /** EN: `negative` negates exempt, net, VAT, the own VAT and the VAT of third parties, the other taxes, total, the non-billable amount and the amount of the period of a credit note, national (61) or of export (112), and refuses one with a deposit guarantee (`GrntDep`), with a VAT withheld booked in its own field of a sale line, with a VAT not withheld on a sale or a purchase line, or with a special credit of construction companies (`CredEC`) on a sale line, since the book's `DepEnvase`, `IVARetTotal`, `IVARetParcial`, `IVANoRetenido` and `CredEC` hold no amount below zero. `positive` by default, as the format has it. ES: `negative` niega exento, neto, IVA, el IVA propio y el de terceros (`IVAPropio`, `IVATerceros`), los otros impuestos, total, el monto no facturable y el monto del período de una nota de crédito, nacional (61) o de exportación (112), y rechaza una con garantía por depósito de envases (`GrntDep`), con un IVA retenido que va en su propio campo de una línea de venta, con un IVA no retenido en una línea de venta o de compra, o con un crédito especial de empresas constructoras (`CredEC`) en una línea de venta, porque `DepEnvase`, `IVARetTotal`, `IVARetParcial`, `IVANoRetenido` y `CredEC` del libro no admiten montos bajo cero. `positive` por defecto, como dice el formato. */
  readonly creditNoteSign?: 'positive' | 'negative'
  /** EN: For an export document (110, 111, 112) that does not carry its totals in pesos (`OtraMoneda`), the rate its `TpoCambio` would have held: by Formato DTE 2.5, field 130, the exchange rate of the issue date of the document published by the Banco Central de Chile, in pesos per unit of its currency. It is checked as `createDocument` checks its `exchangeRate`: rounded half away from zero to four decimals, and refused unless it is above zero and, rounded, below 10^6. The exempt amount and the total are each converted with it and rounded once, half away from zero, to a whole peso, as `convertToPesos` does. On a document that carries its totals in pesos it is refused unless, rounded, it is the rate the document carries. ES: `TpoCambio` — Para un documento de exportación (110, 111, 112) que no lleva sus totales en pesos (`OtraMoneda`), el tipo de cambio que habría llevado su `TpoCambio`: según el Formato DTE 2.5, campo 130, el tipo de cambio de la fecha de emisión del documento publicado por el Banco Central de Chile, en pesos por unidad de su moneda. Se revisa como `createDocument` revisa su `exchangeRate`: redondeado, la mitad lejos de cero, a cuatro decimales, y rechazado salvo que esté sobre cero y, redondeado, bajo 10^6. El monto exento y el total se convierten cada uno con él y se redondean una vez, la mitad lejos de cero, a un peso entero, como hace `convertToPesos`. En un documento que lleva sus totales en pesos se rechaza salvo que, redondeado, sea el tipo de cambio que el documento lleva. */
  readonly exchangeRate?: number
}

// The book takes whole pesos (`ValorType`, written as a safe integer), and `MntExeOtrMnda` and `MntTotOtrMnda` admit
// four decimals.
const assertWholePesos = (value: number | undefined, details: { readonly field: string; readonly kind?: string }) => {
  if (value !== undefined && !Number.isSafeInteger(value)) throw new DteError('INVALID_AMOUNT', details)
}

const pesosOf = (totals: Pick<Totals, 'exemptAmount' | 'totalAmount'>, prefix: string, kind?: string): Totals => {
  assertWholePesos(totals.exemptAmount, { field: `${prefix}exemptAmount`, kind })
  assertWholePesos(totals.totalAmount, { field: `${prefix}totalAmount`, kind })
  return { exemptAmount: totals.exemptAmount, totalAmount: totals.totalAmount }
}

// "Formato de Información de Compras y Ventas" 2.2, section 1.4: "Todos los valores de montos deben venir en pesos".
// An export document (110, 111, 112) carries its amounts in its own currency (`Totales/TpoMoneda`), exempt as a whole,
// and in pesos in `OtraMoneda`: Formato DTE 2.5, in its changes of 2017-05-31, says that in an export document "es
// obligatorio informar la conversión a pesos chilenos", and fields 129, 130 and 132 ask `PESO CL`, the rate and the
// exempt amount in pesos. `DTE_v10.xsd` still lets a document go without it. The book takes the document's own totals
// when its currency is the peso, those of `OtraMoneda` when they are in pesos and bring the exempt amount the document
// has, or the two converted with a rate the caller gives; a rate the document does not carry is refused, and nothing
// is guessed. Each way, an amount that is not a whole number of pesos is refused, naming it.
const exportTotalsInPesos = (document: Document, exchangeRate: number | undefined): Totals => {
  const { type, currency, totals, otherCurrency } = document.header
  const rate = exchangeRate === undefined ? undefined : exchangeRateOf(exchangeRate)
  const assertCarried = (carried: number | undefined): void => {
    if (rate !== undefined && rate !== carried) throw new DteError('INVALID_OPTION', { field: 'exchangeRate' })
  }
  if (currency === CHILEAN_PESO) {
    assertCarried(undefined)
    return pesosOf(totals, 'totals.')
  }
  if (
    otherCurrency?.currency === CHILEAN_PESO &&
    (otherCurrency.exemptAmount !== undefined || totals.exemptAmount === undefined)
  ) {
    assertCarried(otherCurrency.exchangeRate)
    return pesosOf(otherCurrency, 'otherCurrency.')
  }
  if (rate === undefined) throw new DteError('MISSING_FIELD', { field: 'exchangeRate', type })
  const converted = {
    exemptAmount: totals.exemptAmount === undefined ? undefined : convertToPesos(totals.exemptAmount, rate),
    totalAmount: convertToPesos(totals.totalAmount, rate),
  }
  return pesosOf(converted, '', 'converted')
}

// A rate is of an export document alone: on any other it is a mistake, as `createDocument` has it.
const totalsInPesos = (document: Document, exchangeRate: number | undefined): Totals => {
  if (isExport(document.header.type)) return exportTotalsInPesos(document, exchangeRate)
  if (exchangeRate !== undefined) throw new DteError('INVALID_OPTION', { field: 'exchangeRate' })
  return document.header.totals
}

/**
 * EN: Derives a book line from a phase 1 document. The counterparty is the receiver when the book owner issued the
 * document and the issuer otherwise, which covers sales, purchases received and purchase invoices (46) on either side.
 * The VAT a purchase invoice withholds goes where each side carries it. A sale line has two fields for it and takes none
 * in `otherTaxes`: `totalVatWithheld` when the whole VAT was withheld (code 15, or a rate that is the rate of the tax)
 * and `partialVatWithheld` when less was, with the VAT that was not withheld beside it in `vatNotWithheld`, so the
 * three add up to the VAT; a withholding of zero, as code 49 brings, goes in neither of the first two and leaves
 * the whole VAT in the third. Those fields are of a purchase invoice, a settlement, a settlement invoice and a credit or
 * debit note alone (45, 46, 103, 40, 43, 55, 56, 60, 61, 104, 106, 111, 112), and the SII rejects them on any other
 * type: on a sale line of another type, as an invoice (33) that withholds by a change of subject, the withholding
 * stays in `otherTaxes` under its code, where the format has it, and the total of the line is the document's, which
 * takes it off, as the book's formula does there (`createPurchaseSalesBook`). A purchase line takes
 * it in `otherTaxes`, under its code and with its rate, and, on a purchase invoice or a debit or credit note of a
 * purchase book (45, 46, 55, 56, 60, 61) that the book owner issued, the VAT not withheld in `vatNotWithheld`, out of
 * its total: the VAT less every withholding of the VAT, worked out as on a sale line, save that a withholding is not
 * asked for its rate, since it stays in `otherTaxes`. Field 26 of the purchase detail gives it there alone ("Se usa
 * sólo en Facturas de Compra emitidas y Notas de Crédito y Débito asociadas") and field 25 leaves it out of the total;
 * a note a supplier issued is one the book owner received, and its purchase line carries none.
 * The other taxes of the document travel in `otherTaxes` on both sides, and its deposit guarantee for containers
 * (`GrntDep`), which its total includes, in `containerDeposit` (`DepEnvase`). Its special credit of construction
 * companies (`CredEC`), which its total takes off, travels on a sale line in `constructionCredit`, whose total takes
 * it off too (fields 30 and 36 of the sales detail of the format); the purchase detail has no field for it, books the
 * whole VAT ("se debe registrar el 100% del IVA", field 15) and totals the amounts without the credit (field 25), so a
 * purchase line's total is the document's plus its credit. The name is truncated to 50 because the document admits 100
 * and the book field is optional on electronic documents. A debit or credit note of a purchase invoice (55, 56, 60, 61)
 * that the book owner issued, booked on the purchase side, carries `issuedByBookOwner` (`Emisor`), with or without a
 * withholding and with either sign: field 2 of the purchase detail reads "Sólo aplica para Nota de Débito o de Crédito
 * emitida por el contribuyente que genera el libro. Se debe anotar un 1 si la Nota de Débito o Crédito afecta a una
 * Factura de Compra.", the SII's "Ejemplos de Registro de la Información de Compras" 3.1 books a debit note of a
 * purchase invoice with a 1 there (section 2.4, page 9), and its examples of the purchase register of 2017 (page 8) add
 * that without it "la Nota de Débito o Crédito emitida, se entenderá consignada en el Registro de Compras como recibida
 * y no como emitida". Such a note is taken to be on a purchase invoice of the book owner by its type: its references
 * are not looked at. An export note (104, 106, 111, 112) is on an export invoice and carries none, nor do a sale line
 * and a note the book owner did not issue; a line written by hand may carry it on any note, as validation 19 lets it.
 * `IndFactCompra` and the voided-document reference are not inferred: spread them into the result when the case needs
 * them. A tax without a rate, as a specific tax may come (Formato DTE 2.5, field 116), travels without one (`TasaImp`
 * is optional in `OtrosImp`). Every amount of a book is in pesos ("Formato de Información de Compras y Ventas" 2.2,
 * section 1.4), so an export document (110, 111, 112) enters it with its exempt amount and its total in pesos: its own
 * when its currency is the peso, those it carries in `OtraMoneda` (written when it was issued with `exchangeRate`), or,
 * when it carries none, its own converted with the `exchangeRate` option. An amount in pesos that is not whole is
 * refused: a document issued elsewhere whose `OtraMoneda` brings decimals is booked with a line written by hand. An
 * export without payment (`FmaPagExp` 21) enters with its exempt amount and a total of zero, which the book reports as
 * a total that does not match its formula (and refuses under `strictTotals`). Its foreign receiver (`Extranjero`) is
 * not inferred either.
 * ES: Deriva una línea del libro desde un documento de la fase 1. La contraparte es el receptor si el dueño del libro
 * emitió el documento y el emisor en caso contrario, lo que cubre ventas, compras recibidas y facturas de compra (46) en
 * cualquier lado. El IVA que retiene una factura de compra va donde lo lleva cada lado. Una línea de venta tiene dos
 * campos para él y no lo lleva en `otherTaxes`: `totalVatWithheld` si se retuvo todo el IVA (código 15, o una tasa igual
 * a la del impuesto) y `partialVatWithheld` si se retuvo menos, con el IVA que no se retuvo a su lado en
 * `vatNotWithheld` (`IVANoRetenido`), de modo que los tres sumen el IVA; una retención de cero, como la que trae el
 * código 49, no va en ninguno de los dos primeros y deja todo el IVA en el tercero. Esos campos (`IVARetTotal`, `IVARetParcial`,
 * `IVANoRetenido`) son solo de una factura de compra, una liquidación, una liquidación factura y una nota de crédito o
 * de débito (45, 46, 103, 40, 43, 55, 56, 60, 61, 104, 106, 111, 112), y el SII los rechaza en cualquier otro tipo: en
 * una línea de venta de otro tipo, como una factura (33) que retiene por cambio de sujeto, la retención queda en
 * `otherTaxes` (`OtrosImp`) bajo su código, donde la pone el formato, y el total de la línea es el del documento, que
 * la resta, como lo hace ahí la fórmula del libro (`createPurchaseSalesBook`). Una línea de compra lo lleva
 * en `otherTaxes`, bajo su código y con su tasa, y, en una factura de compra o una nota de débito o de crédito de un
 * libro de compras (45, 46, 55, 56, 60, 61) que emitió el dueño del libro, el IVA no retenido en `vatNotWithheld`
 * (`IVANoRetenido`), fuera de su total: el IVA menos toda retención del IVA, calculado como en una línea de venta,
 * salvo que no se le pide su tasa a una retención, porque queda en `otherTaxes`. El campo 26 del detalle de compras lo
 * da solo ahí ("Se usa sólo en Facturas de Compra emitidas y Notas de Crédito y Débito asociadas") y el campo 25 lo
 * deja fuera del total; una nota que emitió un proveedor es una que el dueño del libro recibió, y su línea de compra
 * no lo lleva. Los demás impuestos del documento viajan en `otherTaxes` en ambos lados, y su garantía por
 * depósito de envases (`GrntDep`), que su total incluye, en `containerDeposit` (`DepEnvase`). Su crédito especial de
 * empresas constructoras (`CredEC`), que su total resta, viaja en una línea de venta en `constructionCredit`, cuyo
 * total también lo resta (campos 30 y 36 del detalle de ventas del formato); el detalle de compras no tiene campo para
 * él, registra el IVA completo ("se debe registrar el 100% del IVA", campo 15) y totaliza los montos sin el crédito
 * (campo 25), así que el total de una línea de compra es el del documento más su crédito. El nombre se trunca a 50
 * porque el documento admite 100 y el campo del libro es opcional en documentos electrónicos. Una nota de débito o de
 * crédito de una factura de compra (55, 56, 60, 61) que emitió el dueño del libro, llevada al lado de compras, lleva
 * `issuedByBookOwner` (`Emisor`), con o sin retención y con cualquier signo: el campo 2 del detalle de compras dice
 * "Sólo aplica para Nota de Débito o de Crédito emitida por el contribuyente que genera el libro. Se debe anotar un 1
 * si la Nota de Débito o Crédito afecta a una Factura de Compra.", los "Ejemplos de Registro de la Información de
 * Compras" 3.1 del SII registran una nota de débito de una factura de compra con un 1 ahí (sección 2.4, página 9), y
 * sus ejemplos del Registro de Compras de 2017 (página 8) agregan que sin él "la Nota de Débito o Crédito emitida, se
 * entenderá consignada en el Registro de Compras como recibida y no como emitida". Esa nota se toma como de una factura
 * de compra del dueño del libro por su tipo: no se miran sus referencias. Una nota de exportación (104, 106, 111, 112)
 * es de una factura de exportación y no lo lleva, como tampoco una línea de venta ni una nota que no emitió el dueño
 * del libro; una línea escrita a mano puede llevarlo en cualquier nota, como lo deja la validación 19. `IndFactCompra`
 * y la referencia al documento anulado no se infieren: se agregan al resultado si el caso los necesita. Un impuesto sin
 * tasa, como puede venir un impuesto específico (Formato DTE 2.5, campo 116), viaja sin ella (`TasaImp` es opcional en
 * `OtrosImp`). Todos los montos de un libro van en pesos ("Formato de Información de Compras y Ventas" 2.2, sección
 * 1.4), así que un documento de exportación (110, 111, 112) entra con su monto exento y su total en pesos: los suyos si
 * su moneda es el peso, los que lleva en `OtraMoneda` (escritos si se emitió con `exchangeRate`) o, si no lleva, los
 * suyos convertidos con la opción `exchangeRate`. Un monto en pesos que no es entero se rechaza: un documento emitido
 * en otra parte cuyo `OtraMoneda` trae decimales se lleva al libro con una línea escrita a mano. Una exportación sin
 * pago (`FmaPagExp` 21) entra con su monto exento y un total de cero, que el libro informa como un total que no calza
 * con su fórmula (y rechaza con `strictTotals`). Su receptor extranjero (`Extranjero`) tampoco se infiere.
 * @throws {DteError} EN: `INVALID_RUT`; `INVALID_OPTION` with `creditNoteSign` in `details.field` for a `negative` sign on a credit note with a deposit guarantee, whose sale line carries a VAT withheld or a special credit of construction companies, or whose line, on either side, carries a VAT not withheld, which `DepEnvase`, `IVARetTotal`, `IVARetParcial`, `IVANoRetenido` and `CredEC` (`MontoType`) cannot carry negated; `MISSING_FIELD` on `totals.withholdings`, with the code in `details.taxCode`, for a VAT withholding of a sale line other than code 15, with an amount other than zero, without its rate, which cannot be told whole or partial; `MISSING_FIELD` with `exchangeRate` in `details.field` and the type in `details.type` for an export document without its totals in pesos and without the option; `INVALID_AMOUNT` with `exchangeRate` in `details.field` for a rate `createDocument` would refuse, and, for an amount in pesos that is not a whole safe integer, with the amount in `details.field`: `totals.exemptAmount` or `totals.totalAmount` for a document in pesos, `otherCurrency.exemptAmount` or `otherCurrency.totalAmount` for its `OtraMoneda`, and `exemptAmount` or `totalAmount` with `converted` in `details.kind` for one converted with the option; `INVALID_OPTION` with `exchangeRate` in `details.field` for a rate on a document that is not an export one, or that, rounded, differs from the one an export document carries. The book RUT is checked first. ES: `INVALID_RUT`; `INVALID_OPTION` con `creditNoteSign` en `details.field` ante un signo `negative` en una nota de crédito con garantía por depósito de envases, cuya línea de venta lleva un IVA retenido o un crédito especial de empresas constructoras, o cuya línea, en cualquier lado, lleva un IVA no retenido, que `DepEnvase`, `IVARetTotal`, `IVARetParcial`, `IVANoRetenido` y `CredEC` (`MontoType`) no admiten negados; `MISSING_FIELD` en `totals.withholdings`, con el código en `details.taxCode`, ante una retención de IVA de una línea de venta distinta del código 15, con un monto distinto de cero, sin su tasa, que no se puede decir total ni parcial; `MISSING_FIELD` con `exchangeRate` en `details.field` y el tipo en `details.type` ante un documento de exportación sin sus totales en pesos y sin la opción; `INVALID_AMOUNT` con `exchangeRate` en `details.field` ante un tipo de cambio que `createDocument` rechazaría, y, ante un monto en pesos que no es un entero seguro, con el monto en `details.field`: `totals.exemptAmount` o `totals.totalAmount` en un documento en pesos, `otherCurrency.exemptAmount` u `otherCurrency.totalAmount` en su `OtraMoneda`, y `exemptAmount` o `totalAmount` con `converted` en `details.kind` en uno convertido con la opción; `INVALID_OPTION` con `exchangeRate` en `details.field` ante un tipo de cambio en un documento que no es de exportación, o que, redondeado, difiere del que lleva un documento de exportación. El RUT del libro se revisa primero.
 */
export const bookEntryFromDocument = (document: Document, options: BookEntryFromDocumentOptions): BookEntryInput => {
  const { type, folio, issueDate, issuer, receiver } = document.header
  const issued = issuer.rut === toSiiRut(options.bookRut, 'bookRut')
  const counterparty = issued ? receiver : issuer
  const totals = totalsInPesos(document, options.exchangeRate)
  const negate = options.creditNoteSign === 'negative' && CREDIT_NOTE_TYPES.includes(type)
  // `DepEnvase` is a `MontoType` of `LibroCV_v10.xsd`, from zero up: a negated guarantee has no field to go in.
  if (negate && totals.depositGuarantee) throw new DteError('INVALID_OPTION', { field: 'creditNoteSign' })
  // The special credit of construction companies is a field of the sales detail (`CredEC`, field 30 of the format),
  // which its total takes off (field 36), as the document's does. The purchase detail has no field for it, and its
  // total (field 25) is the amounts with the whole VAT ("se debe registrar el 100% del IVA", field 15), so a purchase
  // line takes the credit back into its total. `CredEC` is a `MontoType` too: a sale line cannot carry it negated.
  const credit = totals.constructionCredit ?? 0
  const selling = options.operation === 'sale'
  if (negate && selling && credit) throw new DteError('INVALID_OPTION', { field: 'creditNoteSign' })
  const signed = (value: number): number => (negate ? 0 - value : value)
  // Zero amounts stay absent: the sale defaults put them back, and purchase books omit them.
  const amount = (value: number | undefined): number | undefined => (value ? signed(value) : undefined)
  const withholdings = totals.withholdings ?? []
  // A purchase line carries the VAT a purchase invoice withholds in `OtrosImp`, under its code and with its rate, as
  // every other tax (the format, section 3.4). A sale line must not (section 2.4): it has `IVARetTotal` for a
  // withholding of the whole VAT, which code 15 always is and any other code is at the rate of the tax, and
  // `IVARetParcial` for a lesser one.
  // Those two fields are of a purchase invoice received, a settlement and their notes alone ("Sólo Facturas de compra
  // recibidas cod (45, 46) y Notas de Crédito y Débito asociadas"), and the SII rejects them on any other type
  // (validation 31): an invoice that withholds by a change of subject carries it in `OtrosImp` under its code ("Se
  // debe usar códigos por Retención anticipo por Cambio de sujeto en facturas de venta emitidas").
  // A withholding of the VAT, on a type whose line takes the VAT not withheld: on a sale line those validation 31
  // names, and on a purchase line those field 26 of the purchase detail names, of the book owner's own issue ("Facturas
  // de Compra emitidas"): a note its supplier issued is one it received.
  const counted = withholdings.filter(
    (item) =>
      RETENTION_TAX_CODES.includes(item.taxCode) &&
      (selling ? takesVatWithheld(type) : issued && PURCHASE_NOT_WITHHELD.includes(type)),
  )
  const own = selling ? counted : []
  // A withholding without its rate cannot be told whole or partial, and each goes in a field of its own: it is refused
  // rather than booked in the wrong one. Only code 15 is whole by its code.
  const whole = (item: Withholding): boolean => {
    if (item.taxCode === WITHHOLDING_TAX_CODES.totalVatWithholding) return true
    if (item.rate === undefined)
      throw new DteError('MISSING_FIELD', { field: 'totals.withholdings', taxCode: item.taxCode })
    return item.rate >= (totals.vatRate ?? VAT_RATE)
  }
  const withheld = (items: readonly Withholding[]): number | undefined =>
    items.reduce((total, item) => total + item.amount, 0) || undefined
  // A withholding of zero adds to neither `IVARetTotal` nor `IVARetParcial`, so it is not asked whether it is whole:
  // code 49, a purchase invoice without withholding, comes without the rate of 0 the table gives it, which `TasaImp`
  // does not hold.
  const taken = own.filter((item) => item.amount !== 0)
  const otherTaxes = withholdings
    .filter((item) => !own.includes(item))
    .map((item) => compact({ code: item.taxCode, rate: item.rate, amount: signed(item.amount) }))
  // What a withholding of part of the VAT leaves (`IVANoRetenido`, field 37 of the sales detail: "Monto IVA - IVA
  // retenido parcial - IVA Retenido Total"), so that the three add up to the VAT, which the SII's validation 37 asks of
  // a sale line that carries one of them. A withholding of zero leaves the whole VAT. A purchase line carries the same
  // amount (field 26 of the purchase detail: "la diferencia entre el IVA total y el IVA Retenido parcial"), beside the
  // withholdings it keeps in `OtrosImp`, and out of its total (field 25), as the SII's example books it.
  const notWithheld = (totals.vatAmount ?? 0) - counted.reduce((total, item) => total + item.amount, 0)
  const vatNotWithheld = counted.length > 0 && notWithheld > 0 ? notWithheld : undefined
  // `IVARetTotal`, `IVARetParcial` and `IVANoRetenido` are a `MontoType`, from zero up, as `DepEnvase` is: a negated
  // amount has no field to go in, so a line that writes one of the three, on either side, takes no negative sign. The
  // other taxes (`MntImp`, a `ValorType`) take the sign of the line.
  if (negate && (taken.length > 0 || vatNotWithheld !== undefined))
    throw new DteError('INVALID_OPTION', { field: 'creditNoteSign' })
  // The amount of the period is the total and the amount that is not billable (validation 34): they take its sign.
  // The own VAT and the VAT of third parties are the VAT, split (validation 36), and take its sign too.
  const withSign = (value: number | undefined): number | undefined => (value === undefined ? undefined : signed(value))
  return compact({
    type,
    // Field 2 of the purchase detail (`Emisor`): "Sólo aplica para Nota de Débito o de Crédito emitida por el
    // contribuyente que genera el libro. Se debe anotar un 1 si la Nota de Débito o Crédito afecta a una Factura de
    // Compra." Without it, "la Nota de Débito o Crédito emitida, se entenderá consignada en el Registro de Compras como
    // recibida y no como emitida" (the SII's examples of the purchase register, 2017, page 8). A note of a purchase
    // invoice the book owner issued and books on the purchase side is taken to be on its purchase invoice, by its type,
    // as the VAT not withheld takes it; an export note is on an export invoice, and carries none.
    issuedByBookOwner: (!selling && issued && PURCHASE_INVOICE_NOTES.includes(type)) || undefined,
    folio,
    taxRate: totals.vatRate,
    date: issueDate,
    counterpartyRut: counterparty.rut,
    counterpartyName: bookName(counterparty.businessName),
    exemptAmount: amount(totals.exemptAmount),
    netAmount: amount(totals.netAmount),
    vatAmount: amount(totals.vatAmount),
    ownVatAmount: withSign(totals.ownVatAmount),
    thirdPartyVatAmount: withSign(totals.thirdPartyVatAmount),
    otherTaxes: otherTaxes.length === 0 ? undefined : otherTaxes,
    totalVatWithheld: withheld(taken.filter(whole)),
    partialVatWithheld: withheld(taken.filter((item) => !whole(item))),
    settlement: totals.commissions && { issuerRut: issuer.rut, ...totals.commissions },
    constructionCredit: selling ? amount(credit) : undefined,
    containerDeposit: amount(totals.depositGuarantee),
    // A total is added to only where there is a credit, and as a number: `parseXml` gives the amounts as texts.
    totalAmount: signed(selling || !credit ? totals.totalAmount : Number(totals.totalAmount) + Number(credit)),
    vatNotWithheld,
    nonBillableAmount: withSign(totals.nonBillableAmount),
    periodAmount: withSign(totals.periodAmount),
  })
}

/**
 * EN: Derives a guide book line from a dispatch guide (52). The transfer defaults to a sale, and the receiver and the
 * amounts travel only on sales; a non-sale guide reports its total alone.
 * ES: Deriva una línea del libro de guías desde una guía de despacho (52). El traslado es venta por defecto, y el receptor
 * y los montos viajan solo en ventas; una guía no venta informa únicamente su total.
 * @throws {DteError} EN: `INVALID_DOCUMENT_TYPE` when the document is not a guide. ES: `INVALID_DOCUMENT_TYPE` si el documento no es una guía.
 */
export const guideEntryFromDocument = (document: Document): GuideEntryInput => {
  const { type, folio, issueDate, receiver, totals, options } = document.header
  if (type !== GUIDE_TYPE) throw new DteError('INVALID_DOCUMENT_TYPE', { field: 'type', type })
  const transferType = options.transferType ?? SALE_TRANSFER
  const shared = { folio, transferType, date: issueDate, totalAmount: totals.totalAmount }
  if (transferType !== SALE_TRANSFER) return shared
  return compact({
    ...shared,
    receiverRut: receiver.rut,
    receiverName: bookName(receiver.businessName),
    netAmount: totals.netAmount,
    taxRate: totals.vatRate,
    vatAmount: totals.vatAmount,
  })
}

/**
 * EN: Derives a folio consumption line from a receipt (39 or 41) or a credit note (61), the three types
 * `ConsumoFolio_v10.xsd` admits in a summary; the format of the report, of 2020, names the two receipts alone. A credit
 * note carries its net, its VAT and its exempt amount, as a receipt does. Which credit notes go in a report is the
 * caller's to say: the function does not look at the document the note changes. It refuses a note whose total is not the
 * sum of those three amounts, which is how field 6 of the format defines the total of a summary: one with withheld VAT,
 * another tax, a deposit guarantee or a special credit of construction companies, none of which a receipt carries.
 * ES: Deriva una línea del reporte de consumo de folios desde una boleta (39 o 41) o una nota de crédito (61), los tres
 * tipos que `ConsumoFolio_v10.xsd` admite en un resumen; el formato del reporte, de 2020, nombra solo las dos boletas.
 * Una nota de crédito lleva su neto, su IVA y su exento, como una boleta. Qué notas de crédito van en un reporte lo
 * decide quien llama: la función no mira el documento que la nota cambia. Rechaza una nota cuyo total no es la suma de
 * esos tres montos, que es como el campo 6 del formato define el total de un resumen: una con IVA retenido, otro
 * impuesto, una garantía por depósito de envases o un crédito especial de empresas constructoras (`CredEC`), que una
 * boleta no lleva.
 * @throws {DteError} EN: `INVALID_DOCUMENT_TYPE` when the document is neither a receipt nor a credit note; `BOOK_TOTAL_MISMATCH` when the total of a credit note is not its net plus its VAT plus its exempt amount. ES: `INVALID_DOCUMENT_TYPE` si el documento no es una boleta ni una nota de crédito; `BOOK_TOTAL_MISMATCH` si el total de una nota de crédito no es su neto más su IVA más su exento.
 */
export const folioConsumptionEntryFromDocument = (document: Document): FolioConsumptionEntry => {
  const { type, folio, issueDate, totals } = document.header
  if (type !== 39 && type !== 41 && type !== CREDIT_NOTE_TYPE)
    throw new DteError('INVALID_DOCUMENT_TYPE', { field: 'type', type })
  const { netAmount, vatAmount, exemptAmount, totalAmount } = totals
  // A receipt's total is always the sum; `createDocument` refuses on a receipt what would make it something else.
  const expected = (netAmount ?? 0) + (vatAmount ?? 0) + (exemptAmount ?? 0)
  if (type === CREDIT_NOTE_TYPE && totalAmount !== expected)
    throw new DteError('BOOK_TOTAL_MISMATCH', { field: 'totalAmount', expected, actual: totalAmount })
  return compact({ type, folio, issueDate, netAmount, vatAmount, exemptAmount, totalAmount })
}
