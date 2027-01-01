/**
 * EN: The SII-shaped model: the official tags of `DTE_v10.xsd` / `EnvioBOLETA_v11.xsd`, verbatim, in schema order.
 * Every field says what its abbreviation stands for; the English domain model in `./document` is what consumers
 * normally use, and `./codec` converts between the two.
 * ES: El modelo con forma SII: las etiquetas oficiales de `DTE_v10.xsd` / `EnvioBOLETA_v11.xsd`, tal cual y en el
 * orden del esquema. Cada campo dice qué significa su abreviatura; el modelo de dominio en inglés de `./document`
 * es el que usan normalmente los consumidores, y `./codec` convierte entre ambos.
 */

/**
 * EN: Payment installment, SII shape.
 * ES: `MntPagos` — Cuota de pago, forma SII.
 */
export type SiiMntPagos = {
  /** EN: Installment date YYYY-MM-DD. ES: `FchPago` — Fecha de pago, AAAA-MM-DD. */
  readonly FchPago: string
  /** EN: Installment amount. ES: `MntPago` — Monto del pago. */
  readonly MntPago: number
  /** EN: Free-text note for the installment. ES: `GlosaPagos` — Glosa del pago. */
  readonly GlosaPagos?: string
}

/**
 * EN: `IdDoc` with the official tags, in schema order.
 * ES: `IdDoc` con las etiquetas oficiales, en el orden del esquema.
 */
export type SiiIdDoc = {
  /** EN: Document type (33, 34, 39, 41, 43, 46, 52, 56, 61, 110, 111, 112). ES: `TipoDTE` — Tipo de DTE. */
  readonly TipoDTE: number
  /** EN: Sequential number authorized by the CAF. ES: `Folio` — Folio del documento. */
  readonly Folio: number
  /** EN: Issue date YYYY-MM-DD. ES: `FchEmis` — Fecha de emisión. */
  readonly FchEmis: string
  /** EN: 1 when a credit note does not reduce the debit. ES: `IndNoRebaja` — Indicador "no rebaja" (nota de crédito que no rebaja el débito). */
  readonly IndNoRebaja?: number
  /** EN: Dispatch type on guides: 1 receiver picks up, 2 issuer delivers to the customer, 3 issuer delivers elsewhere. ES: `TipoDespacho` — Tipo de despacho. */
  readonly TipoDespacho?: number
  /** EN: Transfer reason on guides (1 sale … 9 export sale). ES: `IndTraslado` — Indicador de traslado. */
  readonly IndTraslado?: number
  /** EN: Print format: N normal, T ticket. ES: `TpoImpresion` — Tipo de impresión. */
  readonly TpoImpresion?: string
  /** EN: Service indicator (3 = goods and services on receipts, 1/2 periodic services). ES: `IndServicio` — Indicador de servicio. */
  readonly IndServicio?: number
  /** EN: 1 when the line amounts already include VAT. ES: `MntBruto` — Indicador de montos brutos. */
  readonly MntBruto?: number
  /** EN: Purchase transaction type (1 ordinary purchases…). ES: `TpoTranCompra` — Tipo de transacción de compra. */
  readonly TpoTranCompra?: number
  /** EN: Sale transaction type (1 ordinary sales, 2 fixed assets, 3 real estate). ES: `TpoTranVenta` — Tipo de transacción de venta. */
  readonly TpoTranVenta?: number
  /** EN: Payment terms: 1 cash, 2 credit, 3 free of charge. ES: `FmaPago` — Forma de pago. */
  readonly FmaPago?: number
  /** EN: Export payment terms (customs code). ES: `FmaPagExp` — Forma de pago de exportación. */
  readonly FmaPagExp?: string
  /** EN: Settlement (full payment) date. ES: `FchCancel` — Fecha de cancelación. */
  readonly FchCancel?: string
  /** EN: Amount settled. ES: `MntCancel` — Monto cancelado. */
  readonly MntCancel?: number
  /** EN: Outstanding balance. ES: `SaldoInsol` — Saldo insoluto. */
  readonly SaldoInsol?: number
  /** EN: Payment installments. ES: `MntPagos` — Montos de los pagos (cuotas). */
  readonly MntPagos?: readonly SiiMntPagos[]
  /** EN: Billing period start. ES: `PeriodoDesde` — Período de facturación, desde. */
  readonly PeriodoDesde?: string
  /** EN: Billing period end. ES: `PeriodoHasta` — Período de facturación, hasta. */
  readonly PeriodoHasta?: string
  /** EN: Payment medium (CH cheque, LT bill, EF cash, PE account transfer, TC credit card, OT other); on a receipt, a number from 1 to 5 written after `FchVenc`. ES: `MedioPago` — Medio de pago; en una boleta, un número de 1 a 5 que se escribe después de `FchVenc`. */
  readonly MedioPago?: string
  /** EN: Payment account type (AHORRO, CORRIENTE, VISTA). ES: `TpoCtaPago` — Tipo de cuenta de pago. */
  readonly TpoCtaPago?: string
  /** EN: Payment account number. ES: `NumCtaPago` — Número de cuenta de pago. */
  readonly NumCtaPago?: string
  /** EN: Payment bank. ES: `BcoPago` — Banco de pago. */
  readonly BcoPago?: string
  /** EN: Payment terms code. ES: `TermPagoCdg` — Código de los términos de pago. */
  readonly TermPagoCdg?: string
  /** EN: Payment terms note. ES: `TermPagoGlosa` — Glosa de los términos de pago. */
  readonly TermPagoGlosa?: string
  /** EN: Payment terms in days. ES: `TermPagoDias` — Días de los términos de pago. */
  readonly TermPagoDias?: number
  /** EN: Due date YYYY-MM-DD. ES: `FchVenc` — Fecha de vencimiento. */
  readonly FchVenc?: string
  /** EN: 2 when a receipt's amounts are net; only a receipt declares it, right after `IndServicio`. ES: `IndMntNeto` — Indicador de montos netos; solo lo declara la boleta, a continuación de `IndServicio`. */
  readonly IndMntNeto?: number
}

/** EN: `Emisor`, SII shape (receipts use `RznSocEmisor`/`GiroEmisor`). ES: `Emisor` en forma SII (las boletas usan `RznSocEmisor`/`GiroEmisor`). */
export type SiiEmisor = {
  /** EN: Issuer RUT. ES: `RUTEmisor` — RUT del emisor. */
  readonly RUTEmisor: string
  /** EN: Issuer business name (DTE). ES: `RznSoc` — Razón social del emisor. */
  readonly RznSoc?: string
  /** EN: Issuer business name (receipts). ES: `RznSocEmisor` — Razón social del emisor, variante de boletas. */
  readonly RznSocEmisor?: string
  /** EN: Issuer line of business (DTE). ES: `GiroEmis` — Giro del emisor. */
  readonly GiroEmis?: string
  /** EN: Issuer line of business (receipts). ES: `GiroEmisor` — Giro del emisor, variante de boletas. */
  readonly GiroEmisor?: string
  /** EN: Phone, a list of two when the document carries two. ES: `Telefono` — Teléfono del emisor, una lista de dos cuando el documento trae dos. */
  readonly Telefono?: string | readonly string[]
  /** EN: Issuer e-mail. ES: `CorreoEmisor` — Correo electrónico del emisor. */
  readonly CorreoEmisor?: string
  /** EN: SII economic activity code. ES: `Acteco` — Código de actividad económica. */
  readonly Acteco?: number
  /** EN: Who issues a dispatch guide for export: the code of the issuer, and the number and date of the SII resolution that authorises it. ES: `GuiaExport` — Emisor de una guía de despacho para exportación: `CdgTraslado`, `FolioAut` y `FchAut`. */
  readonly GuiaExport?: SiiGuiaExport
  /** EN: Branch name; a receipt has none. ES: `Sucursal` — Nombre de la sucursal; la boleta no lo tiene. */
  readonly Sucursal?: string
  /** EN: SII branch code. ES: `CdgSIISucur` — Código de sucursal registrado en el SII. */
  readonly CdgSIISucur?: number
  /** EN: Additional branch code (export documents). ES: `CodAdicSucur` — Código adicional de la sucursal (documentos de exportación). */
  readonly CodAdicSucur?: string
  /** EN: Issuer street address. ES: `DirOrigen` — Dirección de origen. */
  readonly DirOrigen: string
  /** EN: Issuer commune. ES: `CmnaOrigen` — Comuna de origen. */
  readonly CmnaOrigen: string
  /** EN: Issuer city. ES: `CiudadOrigen` — Ciudad de origen. */
  readonly CiudadOrigen?: string
  /** EN: Salesperson code. ES: `CdgVendedor` — Código del vendedor. */
  readonly CdgVendedor?: string
  /** EN: Additional identifier of the issuer (export documents and dispatch guides). ES: `IdAdicEmisor` — Identificador adicional del emisor (documentos de exportación y guías de despacho). */
  readonly IdAdicEmisor?: string
  /** EN: RUT of a supplier the issuer names, which `DTE_v10.xsd` annotates as of the wood and Formato DTE 2.5 lists beside the block as of the software (see `Issuer.supplierRut`); only `Documento` declares it. ES: `RUTProveedor` — RUT de un proveedor que nombra el emisor, que `DTE_v10.xsd` anota como de la madera y el Formato DTE 2.5 lista junto al bloque como del software (ver `Issuer.supplierRut`); solo lo declara `Documento`. */
  readonly RUTProveedor?: string
  /** EN: Name or business name of that supplier; only `Documento` declares it. ES: `RznSocProveedor` — Nombre o razón social de ese proveedor; solo lo declara `Documento`. */
  readonly RznSocProveedor?: string
}

/** EN: `Extranjero`, SII shape. ES: `Extranjero` en forma SII. */
export type SiiExtranjero = {
  /** EN: Identification number of the foreign receiver. ES: `NumId` — Número identificador del receptor extranjero. */
  readonly NumId?: string
  /** EN: Nationality of the foreign receiver. ES: `Nacionalidad` — Nacionalidad del receptor extranjero. */
  readonly Nacionalidad?: string
  /** EN: Additional identifier of the foreign receiver. ES: `IdAdicRecep` — Identificador adicional del receptor extranjero. */
  readonly IdAdicRecep?: string
}

/** EN: `Receptor`, SII shape. ES: `Receptor` en forma SII. */
export type SiiReceptor = {
  /** EN: Receiver RUT. ES: `RUTRecep` — RUT del receptor. */
  readonly RUTRecep: string
  /** EN: Issuer's internal customer code. ES: `CdgIntRecep` — Código interno del receptor. */
  readonly CdgIntRecep?: string
  /** EN: Receiver business name. ES: `RznSocRecep` — Razón social del receptor. */
  readonly RznSocRecep: string
  /** EN: Foreign receiver (export documents). ES: `Extranjero` — Receptor extranjero (documentos de exportación). */
  readonly Extranjero?: SiiExtranjero
  /** EN: Receiver line of business. ES: `GiroRecep` — Giro del receptor. */
  readonly GiroRecep?: string
  /** EN: Contact person. ES: `Contacto` — Persona de contacto. */
  readonly Contacto?: string
  /** EN: Receiver e-mail. ES: `CorreoRecep` — Correo electrónico del receptor. */
  readonly CorreoRecep?: string
  /** EN: The buyer's phone; a receipt's alone. ES: `TelefonoRecep` — Teléfono de contacto del comprador; solo de una boleta. */
  readonly TelefonoRecep?: string
  /** EN: Receiver street address. ES: `DirRecep` — Dirección del receptor. */
  readonly DirRecep?: string
  /** EN: Receiver commune. ES: `CmnaRecep` — Comuna del receptor. */
  readonly CmnaRecep?: string
  /** EN: Receiver city. ES: `CiudadRecep` — Ciudad del receptor. */
  readonly CiudadRecep?: string
  /** EN: Postal address. ES: `DirPostal` — Dirección postal. */
  readonly DirPostal?: string
  /** EN: Postal commune. ES: `CmnaPostal` — Comuna postal. */
  readonly CmnaPostal?: string
  /** EN: Postal city. ES: `CiudadPostal` — Ciudad postal. */
  readonly CiudadPostal?: string
}

/** EN: `TipoBultos`, SII shape. ES: `TipoBultos` en forma SII. */
export type SiiTipoBultos = {
  /** EN: Package type code. ES: `CodTpoBultos` — Código del tipo de bulto. */
  readonly CodTpoBultos?: number
  /** EN: Number of packages. ES: `CantBultos` — Cantidad de bultos. */
  readonly CantBultos?: number
  /** EN: Marks. ES: `Marcas` — Marcas. */
  readonly Marcas?: string
  /** EN: Container id. ES: `IdContainer` — Id del contenedor. */
  readonly IdContainer?: string
  /** EN: Seal. ES: `Sello` — Sello. */
  readonly Sello?: string
  /** EN: Seal issuer. ES: `EmisorSello` — Emisor del sello. */
  readonly EmisorSello?: string
}

/** EN: `Aduana`, SII shape. ES: `Aduana` en forma SII. */
export type SiiAduana = {
  /** EN: Sale modality code. ES: `CodModVenta` — Código de la modalidad de venta. */
  readonly CodModVenta?: number
  /** EN: Sale clause code. ES: `CodClauVenta` — Código de la cláusula de venta. */
  readonly CodClauVenta?: number
  /** EN: Total of the sale clause. ES: `TotClauVenta` — Total de la cláusula de venta. */
  readonly TotClauVenta?: number
  /** EN: Transport route code. ES: `CodViaTransp` — Código de la vía de transporte. */
  readonly CodViaTransp?: number
  /** EN: Name of the means of transport. ES: `NombreTransp` — Nombre o identificación del medio de transporte. */
  readonly NombreTransp?: string
  /** EN: Carrier company RUT. ES: `RUTCiaTransp` — RUT de la compañía transportadora. */
  readonly RUTCiaTransp?: string
  /** EN: Carrier company name. ES: `NomCiaTransp` — Nombre de la compañía transportadora. */
  readonly NomCiaTransp?: string
  /** EN: Additional identifier of the carrier company. ES: `IdAdicTransp` — Identificador adicional de la compañía transportadora. */
  readonly IdAdicTransp?: string
  /** EN: Booking number. ES: `Booking` — Número de booking o reserva. */
  readonly Booking?: string
  /** EN: Operator code. ES: `Operador` — Código del operador. */
  readonly Operador?: string
  /** EN: Port of loading code. ES: `CodPtoEmbarque` — Código del puerto de embarque. */
  readonly CodPtoEmbarque?: number
  /** EN: Additional identifier of the port of loading. ES: `IdAdicPtoEmb` — Identificador adicional del puerto de embarque. */
  readonly IdAdicPtoEmb?: string
  /** EN: Port of unloading code. ES: `CodPtoDesemb` — Código del puerto de desembarque. */
  readonly CodPtoDesemb?: number
  /** EN: Additional identifier of the port of unloading. ES: `IdAdicPtoDesemb` — Identificador adicional del puerto de desembarque. */
  readonly IdAdicPtoDesemb?: string
  /** EN: Tare. ES: `Tara` — Tara. */
  readonly Tara?: number
  /** EN: Unit of the tare. ES: `CodUnidMedTara` — Unidad de medida de la tara. */
  readonly CodUnidMedTara?: number
  /** EN: Total gross weight. ES: `PesoBruto` — Total peso bruto. */
  readonly PesoBruto?: number
  /** EN: Unit of the gross weight. ES: `CodUnidPesoBruto` — Unidad del peso bruto. */
  readonly CodUnidPesoBruto?: number
  /** EN: Total net weight. ES: `PesoNeto` — Total peso neto. */
  readonly PesoNeto?: number
  /** EN: Unit of the net weight. ES: `CodUnidPesoNeto` — Unidad del peso neto. */
  readonly CodUnidPesoNeto?: number
  /** EN: Total items. ES: `TotItems` — Total de ítems. */
  readonly TotItems?: number
  /** EN: Total packages. ES: `TotBultos` — Total de bultos. */
  readonly TotBultos?: number
  /** EN: Package types. ES: `TipoBultos` — Tipos de bultos. */
  readonly TipoBultos?: readonly SiiTipoBultos[]
  /** EN: Freight. ES: `MntFlete` — Monto del flete. */
  readonly MntFlete?: number
  /** EN: Insurance. ES: `MntSeguro` — Monto del seguro. */
  readonly MntSeguro?: number
  /** EN: Country of the receiver. ES: `CodPaisRecep` — Código del país del receptor. */
  readonly CodPaisRecep?: number
  /** EN: Country of destination. ES: `CodPaisDestin` — Código del país de destino. */
  readonly CodPaisDestin?: number
}

/** EN: `Transporte`, SII shape. ES: `Transporte` en forma SII. */
export type SiiTransporte = {
  /** EN: Vehicle licence plate. ES: `Patente` — Patente del vehículo. */
  readonly Patente?: string
  /** EN: Trailer or semi-trailer licence plate. ES: `PatenteCarro` — Patente del carro o remolque. */
  readonly PatenteCarro?: string
  /** EN: Carrier RUT. ES: `RUTTrans` — RUT del transportista. */
  readonly RUTTrans?: string
  /** EN: Driver: RUT and name. ES: `Chofer` — Chofer: `RUTChofer` (RUT del chofer) y `NombreChofer` (nombre del chofer). */
  readonly Chofer?: { readonly RUTChofer: string; readonly NombreChofer: string }
  /** EN: Destination street address. ES: `DirDest` — Dirección de destino. */
  readonly DirDest?: string
  /** EN: Destination commune. ES: `CmnaDest` — Comuna de destino. */
  readonly CmnaDest?: string
  /** EN: Destination city. ES: `CiudadDest` — Ciudad de destino. */
  readonly CiudadDest?: string
  /** EN: Departure date, `YYYY-MM-DD`. ES: `FchSalida` — Fecha de salida. */
  readonly FchSalida?: string
  /** EN: Departure time, `HH:MM:SS`. ES: `HraSalida` — Hora de salida. */
  readonly HraSalida?: string
  /** EN: Arrival date, `YYYY-MM-DD`. ES: `FchLlegada` — Fecha de llegada. */
  readonly FchLlegada?: string
  /** EN: Customs area (export documents and dispatch guides), before the departure in `Documento`. ES: `Aduana` — Área aduanera (documentos de exportación y guías de despacho), antes de la salida en `Documento`. */
  readonly Aduana?: SiiAduana
}

/** EN: `ImptoReten`, SII shape. ES: `ImptoReten` en forma SII. */
export type SiiImptoReten = {
  /** EN: Additional tax or withholding code (15 = full VAT withholding). ES: `TipoImp` — Tipo de impuesto adicional o retención. */
  readonly TipoImp: number
  /** EN: Tax rate, percent; optional in the schema. ES: `TasaImp` — Tasa del impuesto; opcional en el esquema. */
  readonly TasaImp?: number
  /** EN: Tax amount. ES: `MontoImp` — Monto del impuesto. */
  readonly MontoImp: number
}

/** EN: `Totales/Comisiones`, SII shape. ES: `Totales/Comisiones` en forma SII. */
export type SiiComisionesTotales = {
  /** EN: Net value of commissions and other charges. ES: `ValComNeto` — Valor neto de comisiones y otros cargos. */
  readonly ValComNeto?: number
  /** EN: Exempt value of commissions. ES: `ValComExe` — Valor exento de comisiones. */
  readonly ValComExe?: number
  /** EN: VAT on commissions. ES: `ValComIVA` — IVA de las comisiones. */
  readonly ValComIVA?: number
}

/** EN: `Totales`, SII shape, schema order. ES: `Totales` en forma SII, orden del esquema. */
export type SiiTotales = {
  /** EN: Currency of an export document's amounts. ES: `TpoMoneda` — Tipo de moneda de la transacción de exportación. */
  readonly TpoMoneda?: string
  /** EN: Net amount. ES: `MntNeto` — Monto neto. */
  readonly MntNeto?: number
  /** EN: Exempt amount. ES: `MntExe` — Monto exento. */
  readonly MntExe?: number
  /** EN: Base of the slaughter of meat. ES: `MntBase` — Monto base faenamiento carne. */
  readonly MntBase?: number
  /** EN: Base of the margins of trade. ES: `MntMargenCom` — Monto base de márgenes de comercialización. */
  readonly MntMargenCom?: number
  /** EN: VAT rate, percent. ES: `TasaIVA` — Tasa de IVA. */
  readonly TasaIVA?: number
  /** EN: VAT amount. ES: `IVA` — Monto del IVA. */
  readonly IVA?: number
  /** EN: Own VAT of a sale on behalf of a principal: with `IVATerc`, the VAT split in two. ES: `IVAProp` — IVA propio de una venta por cuenta de un mandante: con `IVATerc`, el IVA separado en dos. */
  readonly IVAProp?: number
  /** EN: Third-party VAT of a sale on behalf of a principal. ES: `IVATerc` — IVA de terceros de una venta por cuenta de un mandante. */
  readonly IVATerc?: number
  /** EN: Additional taxes and withholdings. ES: `ImptoReten` — Impuestos adicionales y retenciones. */
  readonly ImptoReten?: readonly SiiImptoReten[]
  /** EN: VAT not withheld (purchase invoices and their notes). ES: `IVANoRet` — IVA no retenido (facturas de compra y sus notas). */
  readonly IVANoRet?: number
  /** EN: Special credit of construction companies, taken off the total. ES: `CredEC` — Crédito especial de empresas constructoras, que se resta del total. */
  readonly CredEC?: number
  /** EN: Deposit guarantee for containers or packaging. ES: `GrntDep` — Garantía por depósito de envases o embalajes. */
  readonly GrntDep?: number
  /** EN: Commission totals (settlement invoices). ES: `Comisiones` — Totales de comisiones (liquidación factura). */
  readonly Comisiones?: SiiComisionesTotales
  /** EN: Document total. ES: `MntTotal` — Monto total. */
  readonly MntTotal: number
  /** EN: Non-billable amount. ES: `MontoNF` — Monto no facturable. */
  readonly MontoNF?: number
  /** EN: Amount for the period. ES: `MontoPeriodo` — Monto del período. */
  readonly MontoPeriodo?: number
  /** EN: Total for the period, on a receipt: its total plus its non-billable amount. ES: `TotalPeriodo` — Total del período, en una boleta: monto total más monto no facturable. */
  readonly TotalPeriodo?: number
  /** EN: Previous balance. ES: `SaldoAnterior` — Saldo anterior. */
  readonly SaldoAnterior?: number
  /** EN: Amount due. ES: `VlrPagar` — Valor a pagar. */
  readonly VlrPagar?: number
}

/** EN: `OtraMoneda`, SII shape. ES: `OtraMoneda` en forma SII. */
export type SiiOtraMoneda = {
  /** EN: The other currency. ES: `TpoMoneda` — Código de la otra moneda. */
  readonly TpoMoneda: string
  /** EN: Exchange rate. ES: `TpoCambio` — Tipo de cambio. */
  readonly TpoCambio?: number
  /** EN: Exempt amount in the other currency. ES: `MntExeOtrMnda` — Monto exento en otra moneda. */
  readonly MntExeOtrMnda?: number
  /** EN: Total in the other currency. ES: `MntTotOtrMnda` — Monto total en otra moneda. */
  readonly MntTotOtrMnda: number
}

/** EN: `Encabezado`, SII shape. ES: `Encabezado` en forma SII. */
export type SiiEncabezado = {
  /** EN: Document identification. ES: `IdDoc` — Identificación del documento. */
  readonly IdDoc: SiiIdDoc
  /** EN: Issuer. ES: `Emisor` — Emisor. */
  readonly Emisor: SiiEmisor
  /** EN: RUT of the principal on whose behalf the document is issued; only `Documento` declares it. ES: `RUTMandante` — RUT del mandante, a cuenta de quien se emite el documento; solo lo declara `Documento`. */
  readonly RUTMandante?: string
  /** EN: Receiver. ES: `Receptor` — Receptor. */
  readonly Receptor: SiiReceptor
  /** EN: RUT of whoever asked for the invoice in a sale to the public; only `Documento` declares it. ES: `RUTSolicita` — RUT del solicitante de la factura en una venta al público; solo lo declara `Documento`. */
  readonly RUTSolicita?: string
  /** EN: RUT of the provider of the software that issues the receipt; only a receipt declares it. ES: `RUTProvSW` — RUT del proveedor del software que emite la boleta; solo lo declara la boleta. */
  readonly RUTProvSW?: string
  /** EN: Transport data (dispatch guides). ES: `Transporte` — Datos de transporte (guías de despacho). */
  readonly Transporte?: SiiTransporte
  /** EN: Totals. ES: `Totales` — Totales. */
  readonly Totales: SiiTotales
  /** EN: Totals in another currency (export documents: in pesos). ES: `OtraMoneda` — Totales en otra moneda (documentos de exportación: en pesos). */
  readonly OtraMoneda?: SiiOtraMoneda
}

/** EN: `GuiaExport`, SII shape. ES: `GuiaExport` en forma SII. */
export type SiiGuiaExport = {
  /** EN: Who issues the guide: 1 the exporter, 2 a customs agent, 3 a seller, 4 a taxpayer the SII authorised expressly. ES: `CdgTraslado` — Código del emisor del traslado excepcional: 1 exportador, 2 agente de aduana, 3 vendedor, 4 contribuyente autorizado expresamente por el SII. */
  readonly CdgTraslado?: number
  /** EN: Number of the SII resolution that authorises the issuer. ES: `FolioAut` — Folio de la autorización: número de la resolución del SII. */
  readonly FolioAut?: number
  /** EN: Date of that resolution (`YYYY-MM-DD`). ES: `FchAut` — Fecha de emisión de la resolución de autorización (`AAAA-MM-DD`). */
  readonly FchAut?: string
}

/** EN: `OtrMnda` of a line, SII shape. ES: `OtrMnda` de una línea en forma SII. */
export type SiiOtrMnda = {
  /** EN: Unit price in the other currency. ES: `PrcOtrMon` — Precio unitario en otra moneda. */
  readonly PrcOtrMon: number
  /** EN: Code of the other currency. ES: `Moneda` — Código de la otra moneda. */
  readonly Moneda: string
  /** EN: Conversion factor to pesos. ES: `FctConv` — Factor de conversión a pesos. */
  readonly FctConv?: number
  /** EN: Discount in the other currency. ES: `DctoOtrMnda` — Descuento en otra moneda. */
  readonly DctoOtrMnda?: number
  /** EN: Surcharge in the other currency. ES: `RecargoOtrMnda` — Recargo en otra moneda. */
  readonly RecargoOtrMnda?: number
  /** EN: Amount of the line in the other currency. ES: `MontoItemOtrMnda` — Valor del ítem en otra moneda. */
  readonly MontoItemOtrMnda?: number
}

/** EN: `CdgItem`, SII shape. ES: `CdgItem` en forma SII. */
export type SiiCdgItem = {
  /** EN: Code system (EAN, INT1…). ES: `TpoCodigo` — Tipo de codificación. */
  readonly TpoCodigo: string
  /** EN: Code value. ES: `VlrCodigo` — Valor del código. */
  readonly VlrCodigo: string
}

/** EN: `Retenedor`, SII shape. ES: `Retenedor` en forma SII. */
export type SiiRetenedor = {
  /** EN: Withholding agent indicator, always `R`. ES: `IndAgente` — Indicador de agente retenedor, siempre `R`. */
  readonly IndAgente: 'R'
  /** EN: Base of the slaughter of meat. ES: `MntBaseFaena` — Monto base faenamiento. */
  readonly MntBaseFaena?: number
  /** EN: Base of the margins of trade. ES: `MntMargComer` — Márgenes de comercialización. */
  readonly MntMargComer?: number
  /** EN: Net unit price to the final consumer. ES: `PrcConsFinal` — Precio unitario neto consumidor final. */
  readonly PrcConsFinal?: number
}

/** EN: `Detalle`, SII shape, schema order. ES: `Detalle` en forma SII, orden del esquema. */
export type SiiDetalle = {
  /** EN: Line number. ES: `NroLinDet` — Número de línea de detalle. */
  readonly NroLinDet: number
  /** EN: Item codes. ES: `CdgItem` — Códigos del ítem. */
  readonly CdgItem?: readonly SiiCdgItem[]
  /** EN: Type of the document settled by this line (settlement invoices, 43). ES: `TpoDocLiq` — Tipo de documento liquidado. */
  readonly TpoDocLiq?: string
  /** EN: Exemption indicator (1 exempt, 2–6 non-billable variants). ES: `IndExe` — Indicador de exención. */
  readonly IndExe?: number
  /** EN: Kind of the item of a receipt's line of a show: `01` a ticket, `02` the value of the service. ES: `ItemEspectaculo` — Ítem espectáculo de la línea de una boleta: `01` ticket, `02` valor servicio. */
  readonly ItemEspectaculo?: string
  /** EN: RUT of the principal of a receipt's line. ES: `RUTMandante` — RUT de la empresa mandante de la línea de una boleta. */
  readonly RUTMandante?: string
  /** EN: Only on transactions of withholding agents. ES: `Retenedor` — Solo en transacciones de agentes retenedores. */
  readonly Retenedor?: SiiRetenedor
  /** EN: Item name. ES: `NmbItem` — Nombre del ítem. */
  readonly NmbItem: string
  /** EN: The ticket to a show a receipt's line sells. ES: `InfoTicket` — Información de la entrada que vende la línea de una boleta. */
  readonly InfoTicket?: SiiInfoTicket
  /** EN: Item description. ES: `DscItem` — Descripción del ítem. */
  readonly DscItem?: string
  /** EN: Reference quantity. ES: `QtyRef` — Cantidad de referencia. */
  readonly QtyRef?: number
  /** EN: Reference unit of measure. ES: `UnmdRef` — Unidad de medida de referencia. */
  readonly UnmdRef?: string
  /** EN: Reference price. ES: `PrcRef` — Precio de referencia. */
  readonly PrcRef?: number
  /** EN: Quantity. ES: `QtyItem` — Cantidad del ítem. */
  readonly QtyItem?: number
  /** EN: Unit of measure. ES: `UnmdItem` — Unidad de medida del ítem. */
  readonly UnmdItem?: string
  /** EN: Unit price; a text when it is written with fixed decimals. ES: `PrcItem` — Precio unitario del ítem; un texto cuando se escribe con decimales fijos. */
  readonly PrcItem?: number | string
  /** EN: The price and the amount of the line in another currency. ES: `OtrMnda` — Precio del ítem en otra moneda: `PrcOtrMon`, `Moneda`, `FctConv`, `DctoOtrMnda`, `RecargoOtrMnda` y `MontoItemOtrMnda`. */
  readonly OtrMnda?: SiiOtrMnda
  /** EN: Discount percent. ES: `DescuentoPct` — Porcentaje de descuento. */
  readonly DescuentoPct?: number
  /** EN: Discount amount. ES: `DescuentoMonto` — Monto del descuento. */
  readonly DescuentoMonto?: number
  /** EN: Surcharge percent. ES: `RecargoPct` — Porcentaje de recargo. */
  readonly RecargoPct?: number
  /** EN: Surcharge amount. ES: `RecargoMonto` — Monto del recargo. */
  readonly RecargoMonto?: number
  /** EN: Additional tax codes. ES: `CodImpAdic` — Códigos de impuesto adicional. */
  readonly CodImpAdic?: readonly number[]
  /** EN: Line amount. ES: `MontoItem` — Monto del ítem. */
  readonly MontoItem: number
}

/** EN: `InfoTicket`, the ticket to a show of a receipt's line, SII shape, schema order. ES: `InfoTicket`, información de la entrada de la línea de una boleta, en forma SII y orden del esquema. */
export type SiiInfoTicket = {
  /** EN: Folio of the ticket. ES: `FolioTicket` — Numeración única del ticket para el evento. */
  readonly FolioTicket: number
  /** EN: Date and time the ticket was generated. ES: `FchGenera` — Fecha y hora de generación del ticket. */
  readonly FchGenera: string
  /** EN: Name of the show. ES: `NmbEvento` — Nombre del espectáculo. */
  readonly NmbEvento: string
  /** EN: Kind of ticket. ES: `TpoTicket` — Tipo de ticket. */
  readonly TpoTicket: string
  /** EN: Code of the event. ES: `CdgEvento` — Código asociado al evento. */
  readonly CdgEvento: string
  /** EN: Date and time of the show. ES: `FchEvento` — Fecha y hora de realización del evento. */
  readonly FchEvento: string
  /** EN: Venue of the show. ES: `LugarEvento` — Dirección o identificación del recinto. */
  readonly LugarEvento: string
  /** EN: Sector or section of the seat. ES: `UbicEvento` — Sector o sección de la ubicación en el evento. */
  readonly UbicEvento: string
  /** EN: Row of the seat. ES: `FilaUbicEvento` — Fila de la ubicación en el evento. */
  readonly FilaUbicEvento?: string
  /** EN: Number of the seat. ES: `AsntoUbicEvento` — N° de asiento de la ubicación en el evento. */
  readonly AsntoUbicEvento?: string
}

/** EN: `SubTotInfo`, SII shape. ES: `SubTotInfo` en forma SII. */
export type SiiSubTotInfo = {
  /** EN: Informative subtotal number. ES: `NroSTI` — Número del subtotal informativo. */
  readonly NroSTI: number
  /** EN: Subtotal label. ES: `GlosaSTI` — Glosa del subtotal. */
  readonly GlosaSTI?: string
  /** EN: Display order. ES: `OrdenSTI` — Orden del subtotal. */
  readonly OrdenSTI?: number
  /** EN: Net subtotal. ES: `SubTotNetoSTI` — Subtotal neto. */
  readonly SubTotNetoSTI?: number
  /** EN: VAT subtotal. ES: `SubTotIVASTI` — Subtotal de IVA. */
  readonly SubTotIVASTI?: number
  /** EN: Additional tax subtotal. ES: `SubTotAdicSTI` — Subtotal de impuestos adicionales. */
  readonly SubTotAdicSTI?: number
  /** EN: Exempt subtotal. ES: `SubTotExeSTI` — Subtotal exento. */
  readonly SubTotExeSTI?: number
  /** EN: Subtotal value. ES: `ValSubtotSTI` — Valor del subtotal. */
  readonly ValSubtotSTI: number
  /** EN: Detail lines the subtotal covers. ES: `LineasDeta` — Líneas de detalle que abarca. */
  readonly LineasDeta?: readonly number[]
}

/** EN: `DscRcgGlobal`, SII shape. ES: `DscRcgGlobal` en forma SII. */
export type SiiDscRcgGlobal = {
  /** EN: Line number. ES: `NroLinDR` — Número de línea del descuento o recargo. */
  readonly NroLinDR: number
  /** EN: Movement type: D discount, R surcharge. ES: `TpoMov` — Tipo de movimiento (D descuento, R recargo). */
  readonly TpoMov: 'D' | 'R'
  /** EN: Label. ES: `GlosaDR` — Glosa del descuento o recargo. */
  readonly GlosaDR?: string
  /** EN: Value type: % percent, $ amount. ES: `TpoValor` — Tipo de valor (% porcentaje, $ monto). */
  readonly TpoValor: '%' | '$'
  /** EN: Value. ES: `ValorDR` — Valor del descuento o recargo. */
  readonly ValorDR: number
  /** EN: Value in the other currency (export documents). ES: `ValorDROtrMnda` — Valor en otra moneda (documentos de exportación). */
  readonly ValorDROtrMnda?: number
  /** EN: Exemption indicator: 1 exempt base, 2 non-billable base. ES: `IndExeDR` — Indicador de exención del descuento o recargo. */
  readonly IndExeDR?: number
}

/** EN: `Referencia`, SII shape. ES: `Referencia` en forma SII. */
export type SiiReferencia = {
  /** EN: Line number. ES: `NroLinRef` — Número de línea de referencia. */
  readonly NroLinRef: number
  /** EN: Referenced document type (number, or `SET` in certification). ES: `TpoDocRef` — Tipo de documento de referencia. */
  readonly TpoDocRef: number | string
  /** EN: 1 when the reference covers a set of documents. ES: `IndGlobal` — Indicador global (la referencia abarca un conjunto). */
  readonly IndGlobal?: number
  /** EN: Referenced folio. ES: `FolioRef` — Folio del documento de referencia. */
  readonly FolioRef: string
  /** EN: RUT of the other issuer, when the referenced document is not ours. ES: `RUTOtr` — RUT de otro contribuyente emisor. */
  readonly RUTOtr?: string
  /** EN: Additional code of the other issuer (export documents). ES: `IdAdicOtr` — Código adicional del otro contribuyente (documentos de exportación). */
  readonly IdAdicOtr?: string
  /** EN: Referenced document date. ES: `FchRef` — Fecha de referencia. */
  readonly FchRef: string
  /** EN: Reference code: 1 voids, 2 corrects text, 3 corrects amounts. ES: `CodRef` — Código de referencia. */
  readonly CodRef?: number
  /** EN: Reason. ES: `RazonRef` — Razón de la referencia. */
  readonly RazonRef?: string
}

/** EN: `Referencia` of a receipt (39, 41), SII shape: the receipts schema has no date and a free-text code. ES: `Referencia` de una boleta (39, 41) en forma SII: el esquema de boletas no trae fecha y su código es texto libre. */
export type SiiReferenciaBoleta = {
  /** EN: Line number. ES: `NroLinRef` — Número de línea de referencia. */
  readonly NroLinRef: number
  /** EN: Referenced document type. ES: `TpoDocRef` — Tipo de documento de referencia. */
  readonly TpoDocRef?: string
  /** EN: Referenced folio. ES: `FolioRef` — Folio de referencia. */
  readonly FolioRef?: string
  /** EN: The company's own reference code. ES: `CodRef` — Código interno del tipo de referencia. */
  readonly CodRef?: string
  /** EN: Reason. ES: `RazonRef` — Razón de la referencia. */
  readonly RazonRef?: string
}

/** EN: `ManejoMadera`, the handling of the wood, SII shape, schema order. ES: `ManejoMadera`, datos de manejo de la madera, en forma SII y orden del esquema. */
export type SiiManejoMadera = {
  /** EN: Commune of the property roll of origin. ES: `ComunaRolOrigen` — Comuna del rol predial de origen. */
  readonly ComunaRolOrigen: number
  /** EN: Block of the property roll of origin. ES: `MnzRolOrigen` — Manzana del rol predial de origen. */
  readonly MnzRolOrigen: number
  /** EN: Number of the property of the roll of origin. ES: `PrdRolOrigen` — Número del predio del rol predial de origen. */
  readonly PrdRolOrigen: number
  /** EN: Commune of the property roll of destination. ES: `ComunaRolDestino` — Comuna del rol predial de destino. */
  readonly ComunaRolDestino?: number
  /** EN: Block of the property roll of destination. ES: `MnzRolDestino` — Manzana del rol predial de destino. */
  readonly MnzRolDestino?: number
  /** EN: Number of the property of the roll of destination. ES: `PrdRolDestino` — Número del predio del rol predial de destino. */
  readonly PrdRolDestino?: number
  /** EN: Code of the CONAF management plan. ES: `CodPlanConaf` — Código del plan de manejo de CONAF. */
  readonly CodPlanConaf: string
  /** EN: Notice of the execution of the felling works. ES: `AvisoEjecucionFaena` — Aviso de ejecución de faena. */
  readonly AvisoEjecucionFaena?: string
  /** EN: Latitude of the origin. ES: `LatitudOrigenMadera` — Latitud del origen de la madera. */
  readonly LatitudOrigenMadera: string
  /** EN: Longitude of the origin. ES: `LongitudOrigenMadera` — Longitud del origen de la madera. */
  readonly LongitudOrigenMadera: string
  /** EN: Latitude of the destination. ES: `LatitudDestinoMadera` — Latitud del destino de la madera. */
  readonly LatitudDestinoMadera?: string
  /** EN: Longitude of the destination. ES: `LongitudDestinoMadera` — Longitud del destino de la madera. */
  readonly LongitudDestinoMadera?: string
  /** EN: Reference system of the coordinates. ES: `SistemareferenciaMadera` — Sistema de referencia de las coordenadas. */
  readonly SistemareferenciaMadera: number
}

/** EN: `Comisiones` line (43), SII shape. ES: Línea de `Comisiones` (43) en forma SII. */
export type SiiComisiones = {
  /** EN: Line number. ES: `NroLinCom` — Número de línea de comisión. */
  readonly NroLinCom: number
  /** EN: Movement type: C commission, O other charges. ES: `TipoMovim` — Tipo de movimiento (C comisión, O otros cargos). */
  readonly TipoMovim: 'C' | 'O'
  /** EN: Label. ES: `Glosa` — Glosa de la comisión. */
  readonly Glosa: string
  /** EN: Commission rate, percent. ES: `TasaComision` — Tasa de comisión. */
  readonly TasaComision?: number
  /** EN: Net value; the schema requires it, zero included. ES: `ValComNeto` — Valor neto de la comisión; el esquema lo exige, también en cero. */
  readonly ValComNeto: number
  /** EN: Exempt value; the schema requires it, zero included. ES: `ValComExe` — Valor exento de la comisión; el esquema lo exige, también en cero. */
  readonly ValComExe: number
  /** EN: VAT. ES: `ValComIVA` — IVA de la comisión. */
  readonly ValComIVA?: number
}

/**
 * EN: The document body with official tags, in the order `Documento`/`Liquidacion`/`Exportaciones` require. `TED` and `TmstFirma` are added when rendering.
 * ES: Cuerpo del documento con etiquetas oficiales, en el orden que exigen `Documento`/`Liquidacion`/`Exportaciones`. `TED` y `TmstFirma` se agregan al renderizar.
 */
export type SiiDocumento = {
  /** EN: Header. ES: `Encabezado` — Encabezado. */
  readonly Encabezado: SiiEncabezado
  /** EN: Detail lines. ES: `Detalle` — Líneas de detalle. */
  readonly Detalle: readonly SiiDetalle[]
  /** EN: Informative subtotals. ES: `SubTotInfo` — Subtotales informativos. */
  readonly SubTotInfo?: readonly SiiSubTotInfo[]
  /** EN: Global discounts and surcharges. ES: `DscRcgGlobal` — Descuentos y recargos globales. */
  readonly DscRcgGlobal?: readonly SiiDscRcgGlobal[]
  /** EN: References to other documents; receipts (39, 41) carry their own shape. ES: `Referencia` — Referencias a otros documentos; las boletas (39, 41) llevan su propia forma. */
  readonly Referencia?: readonly SiiReferencia[] | readonly SiiReferenciaBoleta[]
  /** EN: The handling of the wood; only `Documento` declares it. ES: `ManejoMadera` — Datos de manejo de la madera; solo los declara `Documento`. */
  readonly ManejoMadera?: SiiManejoMadera
  /** EN: Commission lines (settlement invoices). ES: `Comisiones` — Líneas de comisiones (liquidación factura). */
  readonly Comisiones?: readonly SiiComisiones[]
}
