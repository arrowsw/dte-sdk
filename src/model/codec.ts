/**
 * EN: Converts the English domain model to the SII-shaped model and back. What each official tag means, and what
 * its abbreviation stands for, is documented once on the fields of `./sii`; the keys below follow the XSD order.
 * ES: Convierte el modelo de dominio en inglés al modelo con forma SII y viceversa. El significado de cada etiqueta
 * oficial, y la expansión de su abreviatura, está documentado una sola vez en los campos de `./sii`; las claves de
 * abajo siguen el orden del XSD.
 */
import { isExport, isReceipt, type DocumentType } from '../catalogs/document-types'
import type { Currency } from '../catalogs/codes'
import type { ExemptIndicator, ReferenceCode } from '../catalogs/codes'
import type {
  CommissionLine,
  Customs,
  Document,
  ExportGuideIssuer,
  GlobalAdjustment,
  Header,
  HeaderOptions,
  Issuer,
  LineItem,
  OtherCurrency,
  Receiver,
  ReceiptReference,
  Reference,
  ShowTicket,
  SubtotalInfo,
  Totals,
  Transport,
  WoodHandling,
} from './document'
import { toFixedDigits } from '../totals/exact'
import { toSiiRut } from './rut'
import type {
  SiiAduana,
  SiiComisiones,
  SiiDetalle,
  SiiDocumento,
  SiiDscRcgGlobal,
  SiiEmisor,
  SiiIdDoc,
  SiiInfoTicket,
  SiiManejoMadera,
  SiiOtraMoneda,
  SiiReceptor,
  SiiReferencia,
  SiiReferenciaBoleta,
  SiiSubTotInfo,
  SiiTotales,
  SiiTransporte,
} from './sii'

/**
 * EN: Drops undefined values while keeping insertion order, which is the XML element order.
 * ES: Quita los valores undefined conservando el orden de inserción, que es el orden de los elementos del XML.
 */
export const compact = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T

// A receipt's `IdDoc` is the one of the receipts schema, in its own order: `IndMntNeto` follows `IndServicio`, and
// `FchVenc` comes before `MedioPago`. Only a receipt declares `IndMntNeto`.
const toSiiIdDoc = (header: Header, receipt: boolean): SiiIdDoc => {
  const o = header.options
  return receipt
    ? compact({
        TipoDTE: header.type,
        Folio: header.folio,
        FchEmis: header.issueDate,
        IndServicio: o.serviceIndicator,
        IndMntNeto: o.netAmountsIndicator,
        PeriodoDesde: o.billingPeriod?.from,
        PeriodoHasta: o.billingPeriod?.to,
        FchVenc: o.dueDate,
        MedioPago: o.paymentMedium,
      })
    : compact({
        TipoDTE: header.type,
        Folio: header.folio,
        FchEmis: header.issueDate,
        IndNoRebaja: o.noDebitReduction,
        TipoDespacho: o.dispatchType,
        IndTraslado: o.transferType,
        TpoImpresion: o.printFormat,
        IndServicio: o.serviceIndicator,
        MntBruto: o.grossAmounts,
        TpoTranCompra: o.purchaseTransactionType,
        TpoTranVenta: o.saleTransactionType,
        FmaPago: o.paymentTerms,
        FmaPagExp: o.exportPaymentTerms,
        FchCancel: o.settlementDate,
        MntCancel: o.settledAmount,
        SaldoInsol: o.outstandingBalance,
        MntPagos: o.payments?.map((payment) =>
          compact({ FchPago: payment.date, MntPago: payment.amount, GlosaPagos: payment.note }),
        ),
        PeriodoDesde: o.billingPeriod?.from,
        PeriodoHasta: o.billingPeriod?.to,
        MedioPago: o.paymentMedium,
        TpoCtaPago: o.paymentAccountType,
        NumCtaPago: o.paymentAccountNumber,
        BcoPago: o.paymentBank,
        TermPagoCdg: o.paymentTermsCode,
        TermPagoGlosa: o.paymentTermsNote,
        TermPagoDias: o.paymentTermsDays,
        FchVenc: o.dueDate,
      })
}

// A receipt's `Emisor` has no place for the branch name, the phone, the e-mail, the activity code or the salesperson.
const toSiiEmisor = (issuer: Issuer, receipt: boolean): SiiEmisor =>
  receipt
    ? compact({
        RUTEmisor: issuer.rut,
        RznSocEmisor: issuer.businessName,
        GiroEmisor: issuer.businessActivity,
        CdgSIISucur: issuer.siiBranchCode,
        DirOrigen: issuer.address,
        CmnaOrigen: issuer.commune,
        CiudadOrigen: issuer.city,
      })
    : compact({
        RUTEmisor: issuer.rut,
        RznSoc: issuer.businessName,
        GiroEmis: issuer.businessActivity,
        Telefono: issuer.phone,
        CorreoEmisor: issuer.email,
        Acteco: issuer.activityCode,
        GuiaExport:
          issuer.exportGuide &&
          compact({
            CdgTraslado: issuer.exportGuide.exceptionalTransferCode,
            FolioAut: issuer.exportGuide.authorizationFolio,
            FchAut: issuer.exportGuide.authorizationDate,
          }),
        Sucursal: issuer.branch,
        CdgSIISucur: issuer.siiBranchCode,
        CodAdicSucur: issuer.additionalBranchCode,
        DirOrigen: issuer.address,
        CmnaOrigen: issuer.commune,
        CiudadOrigen: issuer.city,
        CdgVendedor: issuer.salespersonCode,
        IdAdicEmisor: issuer.additionalId,
        RUTProveedor: issuer.supplierRut,
        RznSocProveedor: issuer.supplierName,
      })

// A receipt's `Receptor` has no line of business and no foreign receiver, and is the only one with a phone.
const toSiiReceptor = (receiver: Receiver, receipt: boolean): SiiReceptor =>
  receipt
    ? compact({
        RUTRecep: receiver.rut,
        CdgIntRecep: receiver.internalCode,
        RznSocRecep: receiver.businessName,
        Contacto: receiver.contact,
        CorreoRecep: receiver.email,
        TelefonoRecep: receiver.phone,
        DirRecep: receiver.address,
        CmnaRecep: receiver.commune,
        CiudadRecep: receiver.city,
        DirPostal: receiver.postalAddress,
        CmnaPostal: receiver.postalCommune,
        CiudadPostal: receiver.postalCity,
      })
    : compact({
        RUTRecep: receiver.rut,
        CdgIntRecep: receiver.internalCode,
        RznSocRecep: receiver.businessName,
        Extranjero:
          receiver.foreign &&
          compact({
            NumId: receiver.foreign.id,
            Nacionalidad: receiver.foreign.nationality,
            IdAdicRecep: receiver.foreign.additionalId,
          }),
        GiroRecep: receiver.businessActivity,
        Contacto: receiver.contact,
        CorreoRecep: receiver.email,
        DirRecep: receiver.address,
        CmnaRecep: receiver.commune,
        CiudadRecep: receiver.city,
        DirPostal: receiver.postalAddress,
        CmnaPostal: receiver.postalCommune,
        CiudadPostal: receiver.postalCity,
      })

// `Aduana`, the customs area, in the order `Exportaciones` and `Documento` both declare it.
const toSiiAduana = (customs: Customs): SiiAduana =>
  compact({
    CodModVenta: customs.saleModality,
    CodClauVenta: customs.saleClause,
    TotClauVenta: customs.saleClauseTotal,
    CodViaTransp: customs.transportRoute,
    NombreTransp: customs.transportName,
    RUTCiaTransp: customs.carrierRut,
    NomCiaTransp: customs.carrierName,
    IdAdicTransp: customs.carrierAdditionalId,
    Booking: customs.booking,
    Operador: customs.operator,
    CodPtoEmbarque: customs.loadingPort,
    IdAdicPtoEmb: customs.loadingPortAdditionalId,
    CodPtoDesemb: customs.unloadingPort,
    IdAdicPtoDesemb: customs.unloadingPortAdditionalId,
    Tara: customs.tare,
    CodUnidMedTara: customs.tareUnit,
    PesoBruto: customs.grossWeight,
    CodUnidPesoBruto: customs.grossWeightUnit,
    PesoNeto: customs.netWeight,
    CodUnidPesoNeto: customs.netWeightUnit,
    TotItems: customs.totalItems,
    TotBultos: customs.totalPackages,
    TipoBultos: customs.packages?.map((pack) =>
      compact({
        CodTpoBultos: pack.code,
        CantBultos: pack.count,
        Marcas: pack.marks,
        IdContainer: pack.containerId,
        Sello: pack.seal,
        EmisorSello: pack.sealIssuer,
      }),
    ),
    MntFlete: customs.freight,
    MntSeguro: customs.insurance,
    CodPaisRecep: customs.receiverCountry,
    CodPaisDestin: customs.destinationCountry,
  })

// The customs area when it carries an element of its own, and none when it does not: an area with no field, or with an
// empty list of packages alone. `createDocument` writes no such area on a type of `Documento`, and this reads none.
const customsOrNone = (customs: Customs | undefined): Customs | undefined =>
  customs && Object.values(customs).some((value) => !(Array.isArray(value) && value.length === 0)) ? customs : undefined

const toSiiTransporte = (transport: Transport | undefined): SiiTransporte | undefined =>
  transport === undefined
    ? undefined
    : compact({
        Patente: transport.licensePlate,
        PatenteCarro: transport.trailerLicensePlate,
        RUTTrans: transport.carrierRut,
        Chofer:
          transport.driver === undefined
            ? undefined
            : { RUTChofer: transport.driver.rut, NombreChofer: transport.driver.name },
        DirDest: transport.destinationAddress,
        CmnaDest: transport.destinationCommune,
        CiudadDest: transport.destinationCity,
        // `Documento` declares the area before the departure and the arrival; `Exportaciones` declares neither of those.
        Aduana: transport.customs && toSiiAduana(transport.customs),
        FchSalida: transport.departureDate,
        HraSalida: transport.departureTime,
        FchLlegada: transport.arrivalDate,
      })

// An export document's `Totales` carry its currency, its exempt amount, which the schema always asks for, and its
// total: nothing else.
const toSiiExportTotales = (totals: Totals, currency: Currency | undefined): SiiTotales => ({
  TpoMoneda: currency,
  MntExe: totals.exemptAmount ?? 0,
  MntTotal: totals.totalAmount,
})

const toSiiOtraMoneda = (other: OtherCurrency | undefined): SiiOtraMoneda | undefined =>
  other &&
  compact({
    TpoMoneda: other.currency,
    TpoCambio: other.exchangeRate,
    MntExeOtrMnda: other.exemptAmount,
    MntTotOtrMnda: other.totalAmount,
  })

// A receipt's `Totales` carry no rate, no withholdings and no commissions, and its period's total is `TotalPeriodo`.
const toSiiTotales = (totals: Totals, receipt: boolean): SiiTotales =>
  receipt
    ? compact({
        MntNeto: totals.netAmount,
        MntExe: totals.exemptAmount,
        IVA: totals.vatAmount,
        MntTotal: totals.totalAmount,
        MontoNF: totals.nonBillableAmount,
        TotalPeriodo: totals.periodAmount,
        SaldoAnterior: totals.previousBalance,
        VlrPagar: totals.amountDue,
      })
    : compact({
        MntNeto: totals.netAmount,
        MntExe: totals.exemptAmount,
        // The two bases and the credit of construction companies are none at zero, as `calculateTotals` leaves them out.
        MntBase: totals.slaughterBase || undefined,
        MntMargenCom: totals.marginBase || undefined,
        TasaIVA: totals.vatRate,
        IVA: totals.vatAmount,
        IVAProp: totals.ownVatAmount,
        IVATerc: totals.thirdPartyVatAmount,
        // A specific tax may leave out `TasaImp` (Formato DTE 2.5, field 116): none is written then.
        ImptoReten: totals.withholdings?.map((w) =>
          compact({ TipoImp: w.taxCode, TasaImp: w.rate, MontoImp: w.amount }),
        ),
        // "No se registra si es igual a 0" (Formato DTE 2.5, field 118): no `IVANoRet` is written at zero.
        IVANoRet: totals.vatNotWithheld || undefined,
        CredEC: totals.constructionCredit || undefined,
        // A guarantee of zero is none, as `calculateTotals` leaves it out: no `GrntDep` is written at zero.
        GrntDep: totals.depositGuarantee || undefined,
        Comisiones:
          totals.commissions === undefined
            ? undefined
            : compact({
                ValComNeto: totals.commissions.netValue,
                ValComExe: totals.commissions.exemptValue,
                ValComIVA: totals.commissions.vatValue,
              }),
        MntTotal: totals.totalAmount,
        MontoNF: totals.nonBillableAmount,
        MontoPeriodo: totals.periodAmount,
        SaldoAnterior: totals.previousBalance,
        VlrPagar: totals.amountDue,
      })

// A price with its decimals asked for is written with them over its decimal digits, padded with zeros.
const toSiiPrcItem = (item: LineItem): SiiDetalle['PrcItem'] =>
  item.unitPrice === undefined || item.unitPriceDecimals === undefined
    ? item.unitPrice
    : toFixedDigits(item.unitPrice, item.unitPriceDecimals)

/**
 * EN: Each field of `ShowTicket` and its tag, in the order `InfoTicket` declares them in `EnvioBOLETA_v11.xsd`. Internal.
 * ES: Cada campo de `ShowTicket` y su etiqueta, en el orden en que `InfoTicket` los declara en `EnvioBOLETA_v11.xsd`.
 * Interno.
 */
export const SHOW_TICKET_TAGS = [
  ['folio', 'FolioTicket'],
  ['generatedAt', 'FchGenera'],
  ['eventName', 'NmbEvento'],
  ['type', 'TpoTicket'],
  ['eventCode', 'CdgEvento'],
  ['eventAt', 'FchEvento'],
  ['venue', 'LugarEvento'],
  ['section', 'UbicEvento'],
  ['row', 'FilaUbicEvento'],
  ['seat', 'AsntoUbicEvento'],
] as const

const toSiiInfoTicket = (ticket: ShowTicket | undefined): SiiInfoTicket | undefined =>
  ticket && compact(Object.fromEntries(SHOW_TICKET_TAGS.map(([field, tag]) => [tag, ticket[field]])) as SiiInfoTicket)

// A receipt's line has no settled document, no reference quantity, unit or price, and no additional tax codes; it alone
// has the kind of a show's item, its principal and its ticket.
const toSiiDetalle = (item: LineItem, receipt: boolean): SiiDetalle =>
  receipt
    ? compact({
        NroLinDet: item.lineNumber,
        CdgItem: item.codes?.map((code) => ({ TpoCodigo: code.type, VlrCodigo: code.value })),
        IndExe: item.exemptIndicator,
        ItemEspectaculo: item.showItem,
        RUTMandante: item.principalRut,
        NmbItem: item.name,
        InfoTicket: toSiiInfoTicket(item.ticket),
        DscItem: item.description,
        QtyItem: item.quantity,
        UnmdItem: item.unit,
        PrcItem: toSiiPrcItem(item),
        DescuentoPct: item.discountPercent,
        DescuentoMonto: item.discountAmount,
        RecargoPct: item.surchargePercent,
        RecargoMonto: item.surchargeAmount,
        MontoItem: item.amount,
      })
    : compact({
        NroLinDet: item.lineNumber,
        CdgItem: item.codes?.map((code) => ({ TpoCodigo: code.type, VlrCodigo: code.value })),
        TpoDocLiq: item.settledDocumentType,
        IndExe: item.exemptIndicator,
        Retenedor:
          item.withholdingAgent &&
          compact({
            IndAgente: 'R' as const,
            MntBaseFaena: item.withholdingAgent.slaughterBase,
            MntMargComer: item.withholdingAgent.marginBase,
            PrcConsFinal: item.withholdingAgent.finalConsumerPrice,
          }),
        NmbItem: item.name,
        DscItem: item.description,
        QtyRef: item.referenceQuantity,
        UnmdRef: item.referenceUnit,
        PrcRef: item.referencePrice,
        QtyItem: item.quantity,
        UnmdItem: item.unit,
        PrcItem: toSiiPrcItem(item),
        OtrMnda:
          item.otherCurrency &&
          compact({
            PrcOtrMon: item.otherCurrency.unitPrice,
            Moneda: item.otherCurrency.currency,
            FctConv: item.otherCurrency.conversionFactor,
            DctoOtrMnda: item.otherCurrency.discount,
            RecargoOtrMnda: item.otherCurrency.surcharge,
            MontoItemOtrMnda: item.otherCurrency.amount,
          }),
        DescuentoPct: item.discountPercent,
        DescuentoMonto: item.discountAmount,
        RecargoPct: item.surchargePercent,
        RecargoMonto: item.surchargeAmount,
        CodImpAdic: item.additionalTaxCodes,
        MontoItem: item.amount,
      })

const toSiiSubTotInfo = (subtotal: SubtotalInfo): SiiSubTotInfo =>
  compact({
    NroSTI: subtotal.number,
    GlosaSTI: subtotal.description,
    OrdenSTI: subtotal.order,
    SubTotNetoSTI: subtotal.netAmount,
    SubTotIVASTI: subtotal.vatAmount,
    SubTotAdicSTI: subtotal.additionalTaxAmount,
    SubTotExeSTI: subtotal.exemptAmount,
    ValSubtotSTI: subtotal.totalAmount,
    LineasDeta: subtotal.lines,
  })

const toSiiDscRcgGlobal = (adjustment: GlobalAdjustment): SiiDscRcgGlobal =>
  compact({
    NroLinDR: adjustment.lineNumber,
    TpoMov: adjustment.kind === 'discount' ? 'D' : 'R',
    GlosaDR: adjustment.description,
    TpoValor: adjustment.valueType === 'percent' ? '%' : '$',
    ValorDR: adjustment.value,
    ValorDROtrMnda: adjustment.otherCurrencyValue,
    IndExeDR: adjustment.exemptIndicator,
  })

const toSiiReferencia = (reference: Reference): SiiReferencia =>
  compact({
    NroLinRef: reference.lineNumber,
    TpoDocRef: reference.documentType,
    IndGlobal: reference.global ? 1 : undefined,
    FolioRef: reference.folio,
    RUTOtr: reference.otherRut,
    IdAdicOtr: reference.otherAdditionalId,
    FchRef: reference.date,
    CodRef: reference.code,
    RazonRef: reference.reason,
  })

// A receipt's `Referencia`, in the order of the receipts schema: no date, no global flag, no other issuer.
const toSiiReferenciaBoleta = (reference: ReceiptReference): SiiReferenciaBoleta =>
  compact({
    NroLinRef: reference.lineNumber,
    TpoDocRef: reference.documentType,
    FolioRef: reference.folio,
    CodRef: reference.code,
    RazonRef: reference.reason,
  })

const toSiiComisiones = (line: CommissionLine): SiiComisiones =>
  compact({
    NroLinCom: line.lineNumber,
    TipoMovim: line.kind === 'commission' ? 'C' : 'O',
    Glosa: line.description,
    TasaComision: line.rate,
    ValComNeto: line.netValue,
    ValComExe: line.exemptValue,
    ValComIVA: line.vatValue,
  })

const nonEmpty = <T>(list: readonly T[]): readonly T[] | undefined => (list.length > 0 ? list : undefined)

/**
 * EN: Each field of `WoodHandling` and its tag, in the order `ManejoMadera` declares them in `DTE_v10.xsd`. Internal.
 * ES: Cada campo de `WoodHandling` y su etiqueta, en el orden en que `ManejoMadera` los declara en `DTE_v10.xsd`.
 * Interno.
 */
export const WOOD_HANDLING_TAGS = [
  ['originCommune', 'ComunaRolOrigen'],
  ['originBlock', 'MnzRolOrigen'],
  ['originLot', 'PrdRolOrigen'],
  ['destinationCommune', 'ComunaRolDestino'],
  ['destinationBlock', 'MnzRolDestino'],
  ['destinationLot', 'PrdRolDestino'],
  ['managementPlan', 'CodPlanConaf'],
  ['executionNotice', 'AvisoEjecucionFaena'],
  ['originLatitude', 'LatitudOrigenMadera'],
  ['originLongitude', 'LongitudOrigenMadera'],
  ['destinationLatitude', 'LatitudDestinoMadera'],
  ['destinationLongitude', 'LongitudDestinoMadera'],
  ['referenceSystem', 'SistemareferenciaMadera'],
] as const

const toSiiManejoMadera = (wood: WoodHandling | undefined): SiiManejoMadera | undefined =>
  wood && compact(Object.fromEntries(WOOD_HANDLING_TAGS.map(([field, tag]) => [tag, wood[field]])) as SiiManejoMadera)

/**
 * EN: Maps a domain `Document` to the SII-shaped structure (official tags, schema order). This is the only place
 * that knows the tag names; the XML is always rendered from its output. A receipt (39, 41) is written with the shape
 * of the receipts schema and nothing else: what the document carries that this shape does not write is left out. An
 * export document (110, 111, 112) writes its currency, its exempt amount and its total as its `Totales`, and its totals
 * in pesos as `OtraMoneda`.
 * ES: Convierte un `Document` de dominio a la estructura SII (etiquetas oficiales, orden del esquema). Es el único
 * lugar que conoce los nombres de etiqueta; el XML siempre se renderiza desde su salida. Una boleta (39, 41) se
 * escribe con la forma del esquema de boletas y nada más: lo que el documento traiga y esa forma no escriba queda
 * fuera. Un documento de exportación (110, 111, 112) escribe como sus `Totales` su moneda, su monto exento y su total,
 * y sus totales en pesos como `OtraMoneda`.
 */
export const toSiiDocument = (doc: Document): SiiDocumento => {
  const { header } = doc
  const receipt = isReceipt(header.type)
  const body = {
    Encabezado: receipt
      ? compact({
          IdDoc: toSiiIdDoc(header, receipt),
          Emisor: toSiiEmisor(header.issuer, receipt),
          Receptor: toSiiReceptor(header.receiver, receipt),
          RUTProvSW: header.softwareProviderRut,
          Totales: toSiiTotales(header.totals, receipt),
        })
      : compact({
          IdDoc: toSiiIdDoc(header, receipt),
          Emisor: toSiiEmisor(header.issuer, receipt),
          RUTMandante: header.principalRut,
          Receptor: toSiiReceptor(header.receiver, receipt),
          RUTSolicita: header.requesterRut,
          Transporte: toSiiTransporte(header.transport),
          Totales: isExport(header.type)
            ? toSiiExportTotales(header.totals, header.currency)
            : toSiiTotales(header.totals, receipt),
          OtraMoneda: toSiiOtraMoneda(header.otherCurrency),
        }),
    Detalle: doc.items.map((item) => toSiiDetalle(item, receipt)),
    SubTotInfo: nonEmpty(doc.subtotals.map(toSiiSubTotInfo)),
    DscRcgGlobal: nonEmpty(doc.globalAdjustments.map(toSiiDscRcgGlobal)),
  }
  return compact(
    receipt
      ? { ...body, Referencia: nonEmpty(doc.receiptReferences.map(toSiiReferenciaBoleta)) }
      : {
          ...body,
          Referencia: nonEmpty(doc.references.map(toSiiReferencia)),
          ManejoMadera: toSiiManejoMadera(doc.woodHandling),
          Comisiones: nonEmpty(doc.commissions.map(toSiiComisiones)),
        },
  )
}

const fromSiiIdDoc = (idDoc: SiiIdDoc): HeaderOptions =>
  compact({
    noDebitReduction: idDoc.IndNoRebaja as 1 | undefined,
    dispatchType: idDoc.TipoDespacho as HeaderOptions['dispatchType'],
    transferType: idDoc.IndTraslado as HeaderOptions['transferType'],
    printFormat: idDoc.TpoImpresion as HeaderOptions['printFormat'],
    serviceIndicator: idDoc.IndServicio as HeaderOptions['serviceIndicator'],
    grossAmounts: idDoc.MntBruto as 1 | undefined,
    purchaseTransactionType: idDoc.TpoTranCompra,
    saleTransactionType: idDoc.TpoTranVenta,
    paymentTerms: idDoc.FmaPago as HeaderOptions['paymentTerms'],
    exportPaymentTerms: idDoc.FmaPagExp,
    settlementDate: idDoc.FchCancel,
    settledAmount: idDoc.MntCancel,
    outstandingBalance: idDoc.SaldoInsol,
    payments: idDoc.MntPagos?.map((p) => compact({ date: p.FchPago, amount: p.MntPago, note: p.GlosaPagos })),
    billingPeriod:
      idDoc.PeriodoDesde !== undefined && idDoc.PeriodoHasta !== undefined
        ? { from: idDoc.PeriodoDesde, to: idDoc.PeriodoHasta }
        : undefined,
    paymentMedium: idDoc.MedioPago,
    paymentAccountType: idDoc.TpoCtaPago,
    paymentAccountNumber: idDoc.NumCtaPago,
    paymentBank: idDoc.BcoPago,
    paymentTermsCode: idDoc.TermPagoCdg,
    paymentTermsNote: idDoc.TermPagoGlosa,
    paymentTermsDays: idDoc.TermPagoDias,
    dueDate: idDoc.FchVenc,
    netAmountsIndicator: idDoc.IndMntNeto as 2 | undefined,
  })

const fromSiiEmisor = (emisor: SiiEmisor): Issuer =>
  compact({
    rut: toSiiRut(emisor.RUTEmisor, 'Emisor.RUTEmisor'),
    businessName: emisor.RznSoc ?? emisor.RznSocEmisor ?? '',
    businessActivity: emisor.GiroEmis ?? emisor.GiroEmisor ?? '',
    activityCode: emisor.Acteco,
    exportGuide:
      emisor.GuiaExport &&
      compact({
        exceptionalTransferCode: emisor.GuiaExport.CdgTraslado as ExportGuideIssuer['exceptionalTransferCode'],
        authorizationFolio: emisor.GuiaExport.FolioAut,
        authorizationDate: emisor.GuiaExport.FchAut,
      }),
    phone: emisor.Telefono,
    email: emisor.CorreoEmisor,
    branch: emisor.Sucursal,
    siiBranchCode: emisor.CdgSIISucur,
    address: emisor.DirOrigen,
    commune: emisor.CmnaOrigen,
    city: emisor.CiudadOrigen,
    salespersonCode: emisor.CdgVendedor,
    additionalBranchCode: emisor.CodAdicSucur,
    additionalId: emisor.IdAdicEmisor,
    supplierRut: emisor.RUTProveedor === undefined ? undefined : toSiiRut(emisor.RUTProveedor, 'Emisor.RUTProveedor'),
    supplierName: emisor.RznSocProveedor,
  })

const fromSiiReceptor = (receptor: SiiReceptor): Receiver =>
  compact({
    rut: toSiiRut(receptor.RUTRecep, 'Receptor.RUTRecep'),
    internalCode: receptor.CdgIntRecep,
    businessName: receptor.RznSocRecep,
    foreign:
      receptor.Extranjero &&
      compact({
        id: receptor.Extranjero.NumId,
        nationality: receptor.Extranjero.Nacionalidad,
        additionalId: receptor.Extranjero.IdAdicRecep,
      }),
    businessActivity: receptor.GiroRecep,
    contact: receptor.Contacto,
    email: receptor.CorreoRecep,
    phone: receptor.TelefonoRecep,
    address: receptor.DirRecep,
    commune: receptor.CmnaRecep,
    city: receptor.CiudadRecep,
    postalAddress: receptor.DirPostal,
    postalCommune: receptor.CmnaPostal,
    postalCity: receptor.CiudadPostal,
  })

const fromSiiAduana = (aduana: SiiAduana): Customs =>
  compact({
    saleModality: aduana.CodModVenta,
    saleClause: aduana.CodClauVenta,
    saleClauseTotal: aduana.TotClauVenta,
    transportRoute: aduana.CodViaTransp,
    transportName: aduana.NombreTransp,
    carrierRut:
      aduana.RUTCiaTransp === undefined ? undefined : toSiiRut(aduana.RUTCiaTransp, 'Transporte.Aduana.RUTCiaTransp'),
    carrierName: aduana.NomCiaTransp,
    carrierAdditionalId: aduana.IdAdicTransp,
    booking: aduana.Booking,
    operator: aduana.Operador,
    loadingPort: aduana.CodPtoEmbarque,
    loadingPortAdditionalId: aduana.IdAdicPtoEmb,
    unloadingPort: aduana.CodPtoDesemb,
    unloadingPortAdditionalId: aduana.IdAdicPtoDesemb,
    tare: aduana.Tara,
    tareUnit: aduana.CodUnidMedTara,
    grossWeight: aduana.PesoBruto,
    grossWeightUnit: aduana.CodUnidPesoBruto,
    netWeight: aduana.PesoNeto,
    netWeightUnit: aduana.CodUnidPesoNeto,
    totalItems: aduana.TotItems,
    totalPackages: aduana.TotBultos,
    packages: aduana.TipoBultos?.map((pack) =>
      compact({
        code: pack.CodTpoBultos,
        count: pack.CantBultos,
        marks: pack.Marcas,
        containerId: pack.IdContainer,
        seal: pack.Sello,
        sealIssuer: pack.EmisorSello,
      }),
    ),
    freight: aduana.MntFlete,
    insurance: aduana.MntSeguro,
    receiverCountry: aduana.CodPaisRecep,
    destinationCountry: aduana.CodPaisDestin,
  })

const fromSiiOtraMoneda = (other: SiiOtraMoneda | undefined): OtherCurrency | undefined =>
  other &&
  compact({
    currency: other.TpoMoneda as Currency,
    exchangeRate: other.TpoCambio,
    exemptAmount: other.MntExeOtrMnda,
    totalAmount: other.MntTotOtrMnda,
  })

const fromSiiTransporte = (transporte: SiiTransporte | undefined): Transport | undefined =>
  transporte === undefined
    ? undefined
    : compact({
        licensePlate: transporte.Patente,
        trailerLicensePlate: transporte.PatenteCarro,
        carrierRut:
          transporte.RUTTrans === undefined ? undefined : toSiiRut(transporte.RUTTrans, 'Transporte.RUTTrans'),
        driver:
          transporte.Chofer === undefined
            ? undefined
            : {
                rut: toSiiRut(transporte.Chofer.RUTChofer, 'Transporte.Chofer.RUTChofer'),
                name: transporte.Chofer.NombreChofer,
              },
        destinationAddress: transporte.DirDest,
        destinationCommune: transporte.CmnaDest,
        destinationCity: transporte.CiudadDest,
        departureDate: transporte.FchSalida,
        departureTime: transporte.HraSalida,
        arrivalDate: transporte.FchLlegada,
        // An `Aduana` that is no element with children is no area, as a `ManejoMadera` is no block (`isElement`), and
        // neither is one that carries no element of the area, as `createDocument` writes none on a type of `Documento`.
        customs: customsOrNone(isElement(transporte.Aduana) ? fromSiiAduana(transporte.Aduana) : undefined),
      })

const fromSiiTotales = (totales: SiiTotales): Totals =>
  compact({
    netAmount: totales.MntNeto,
    exemptAmount: totales.MntExe,
    slaughterBase: totales.MntBase,
    marginBase: totales.MntMargenCom,
    vatRate: totales.TasaIVA,
    vatAmount: totales.IVA,
    ownVatAmount: totales.IVAProp,
    thirdPartyVatAmount: totales.IVATerc,
    withholdings: totales.ImptoReten?.map((r) => compact({ taxCode: r.TipoImp, rate: r.TasaImp, amount: r.MontoImp })),
    vatNotWithheld: totales.IVANoRet,
    constructionCredit: totales.CredEC,
    depositGuarantee: totales.GrntDep,
    commissions:
      totales.Comisiones === undefined
        ? undefined
        : compact({
            netValue: totales.Comisiones.ValComNeto,
            exemptValue: totales.Comisiones.ValComExe,
            vatValue: totales.Comisiones.ValComIVA,
          }),
    totalAmount: totales.MntTotal,
    nonBillableAmount: totales.MontoNF,
    periodAmount: totales.MontoPeriodo ?? totales.TotalPeriodo,
    previousBalance: totales.SaldoAnterior,
    amountDue: totales.VlrPagar,
  })

const fromSiiDetalle = (detalle: SiiDetalle): LineItem =>
  compact({
    lineNumber: detalle.NroLinDet,
    codes: detalle.CdgItem?.map((code) => ({ type: code.TpoCodigo, value: code.VlrCodigo })),
    settledDocumentType: detalle.TpoDocLiq,
    exemptIndicator: detalle.IndExe as ExemptIndicator | undefined,
    showItem: detalle.ItemEspectaculo as LineItem['showItem'],
    principalRut: detalle.RUTMandante === undefined ? undefined : toSiiRut(detalle.RUTMandante, 'Detalle.RUTMandante'),
    withholdingAgent:
      detalle.Retenedor &&
      compact({
        slaughterBase: detalle.Retenedor.MntBaseFaena,
        marginBase: detalle.Retenedor.MntMargComer,
        finalConsumerPrice: detalle.Retenedor.PrcConsFinal,
      }),
    name: detalle.NmbItem,
    ticket: fromSiiInfoTicket(detalle.InfoTicket),
    description: detalle.DscItem,
    referenceQuantity: detalle.QtyRef,
    referenceUnit: detalle.UnmdRef,
    referencePrice: detalle.PrcRef,
    quantity: detalle.QtyItem,
    unit: detalle.UnmdItem,
    unitPrice: detalle.PrcItem === undefined ? undefined : Number(detalle.PrcItem),
    otherCurrency:
      detalle.OtrMnda &&
      compact({
        unitPrice: detalle.OtrMnda.PrcOtrMon,
        currency: detalle.OtrMnda.Moneda,
        conversionFactor: detalle.OtrMnda.FctConv,
        discount: detalle.OtrMnda.DctoOtrMnda,
        surcharge: detalle.OtrMnda.RecargoOtrMnda,
        amount: detalle.OtrMnda.MontoItemOtrMnda,
      }),
    discountPercent: detalle.DescuentoPct,
    discountAmount: detalle.DescuentoMonto,
    surchargePercent: detalle.RecargoPct,
    surchargeAmount: detalle.RecargoMonto,
    additionalTaxCodes: detalle.CodImpAdic,
    amount: detalle.MontoItem,
  })

const fromSiiSubTotInfo = (subtotal: SiiSubTotInfo): SubtotalInfo =>
  compact({
    number: subtotal.NroSTI,
    description: subtotal.GlosaSTI,
    order: subtotal.OrdenSTI,
    netAmount: subtotal.SubTotNetoSTI,
    vatAmount: subtotal.SubTotIVASTI,
    additionalTaxAmount: subtotal.SubTotAdicSTI,
    exemptAmount: subtotal.SubTotExeSTI,
    totalAmount: subtotal.ValSubtotSTI,
    lines: subtotal.LineasDeta,
  })

const fromSiiDscRcgGlobal = (adjustment: SiiDscRcgGlobal): GlobalAdjustment =>
  compact({
    lineNumber: adjustment.NroLinDR,
    kind: adjustment.TpoMov === 'D' ? ('discount' as const) : ('surcharge' as const),
    valueType: adjustment.TpoValor === '%' ? ('percent' as const) : ('amount' as const),
    value: adjustment.ValorDR,
    description: adjustment.GlosaDR,
    exemptIndicator: adjustment.IndExeDR as 1 | 2 | undefined,
    otherCurrencyValue: adjustment.ValorDROtrMnda,
  })

const fromSiiReferencia = (reference: SiiReferencia): Reference =>
  compact({
    lineNumber: reference.NroLinRef,
    documentType: reference.TpoDocRef === 'SET' ? ('SET' as const) : Number(reference.TpoDocRef),
    global: reference.IndGlobal === 1 ? (true as const) : undefined,
    folio: String(reference.FolioRef),
    otherRut: reference.RUTOtr === undefined ? undefined : toSiiRut(reference.RUTOtr, 'Referencia.RUTOtr'),
    otherAdditionalId: reference.IdAdicOtr,
    date: reference.FchRef,
    code: reference.CodRef as ReferenceCode | undefined,
    reason: reference.RazonRef,
  })

const fromSiiComisiones = (line: SiiComisiones): CommissionLine =>
  compact({
    lineNumber: line.NroLinCom,
    kind: line.TipoMovim === 'C' ? ('commission' as const) : ('otherCharge' as const),
    description: line.Glosa,
    rate: line.TasaComision,
    netValue: line.ValComNeto,
    exemptValue: line.ValComExe,
    vatValue: line.ValComIVA,
  })

// An element with children, as a reader of XML gives one: not `null`, an empty element or text alone (a text), nor a
// repeated element (a list). Anything else is read as no block, as before the block was modeled; a block in part is
// read in part, as every other element is.
const isElement = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length > 0

const fromSiiManejoMadera = (wood: SiiManejoMadera): WoodHandling =>
  compact(Object.fromEntries(WOOD_HANDLING_TAGS.map(([field, tag]) => [field, wood[tag]])) as WoodHandling)

// A ticket is read as the block is; one with no child the schema declares is no ticket.
const fromSiiInfoTicket = (value: unknown): ShowTicket | undefined => {
  if (!isElement(value)) return undefined
  const ticket = compact(Object.fromEntries(SHOW_TICKET_TAGS.map(([field, tag]) => [field, value[tag]])))
  return Object.keys(ticket).length > 0 ? (ticket as ShowTicket) : undefined
}

const fromSiiReferenciaBoleta = (reference: SiiReferenciaBoleta): ReceiptReference =>
  compact({
    lineNumber: reference.NroLinRef,
    documentType: reference.TpoDocRef === undefined ? undefined : String(reference.TpoDocRef),
    folio: reference.FolioRef === undefined ? undefined : String(reference.FolioRef),
    code: reference.CodRef === undefined ? undefined : String(reference.CodRef),
    reason: reference.RazonRef,
  })

/**
 * EN: Maps a SII-shaped document back to the domain model (for received DTEs and interop). RUTs are validated with
 * rut.ts on the way in.
 * ES: Convierte un documento en forma SII al modelo de dominio (para DTE recibidos e interoperabilidad). Los RUT se
 * validan con rut.ts al entrar.
 * @throws {DteError} EN: `INVALID_RUT` when a RUT in the document is not valid. ES: `INVALID_RUT` si un RUT del documento no es válido.
 */
export const fromSiiDocument = (sii: SiiDocumento): Document => {
  const idDoc = sii.Encabezado.IdDoc
  const type = idDoc.TipoDTE as DocumentType
  const receipt = isReceipt(type)
  const referencia = sii.Referencia ?? []
  return {
    id: `DTE_T${type}F${idDoc.Folio}`,
    header: compact({
      type,
      folio: idDoc.Folio,
      issueDate: idDoc.FchEmis,
      options: fromSiiIdDoc(idDoc),
      issuer: fromSiiEmisor(sii.Encabezado.Emisor),
      principalRut:
        sii.Encabezado.RUTMandante === undefined
          ? undefined
          : toSiiRut(sii.Encabezado.RUTMandante, 'Encabezado.RUTMandante'),
      receiver: fromSiiReceptor(sii.Encabezado.Receptor),
      requesterRut:
        sii.Encabezado.RUTSolicita === undefined
          ? undefined
          : toSiiRut(sii.Encabezado.RUTSolicita, 'Encabezado.RUTSolicita'),
      softwareProviderRut:
        sii.Encabezado.RUTProvSW === undefined ? undefined : toSiiRut(sii.Encabezado.RUTProvSW, 'Encabezado.RUTProvSW'),
      transport: fromSiiTransporte(sii.Encabezado.Transporte),
      currency: sii.Encabezado.Totales.TpoMoneda as Currency | undefined,
      totals: fromSiiTotales(sii.Encabezado.Totales),
      otherCurrency: fromSiiOtraMoneda(sii.Encabezado.OtraMoneda),
    }),
    items: sii.Detalle.map(fromSiiDetalle),
    subtotals: (sii.SubTotInfo ?? []).map(fromSiiSubTotInfo),
    globalAdjustments: (sii.DscRcgGlobal ?? []).map(fromSiiDscRcgGlobal),
    references: receipt ? [] : (referencia as readonly SiiReferencia[]).map(fromSiiReferencia),
    receiptReferences: receipt ? (referencia as readonly SiiReferenciaBoleta[]).map(fromSiiReferenciaBoleta) : [],
    commissions: (sii.Comisiones ?? []).map(fromSiiComisiones),
    ...(isElement(sii.ManejoMadera) ? { woodHandling: fromSiiManejoMadera(sii.ManejoMadera) } : {}),
  }
}
