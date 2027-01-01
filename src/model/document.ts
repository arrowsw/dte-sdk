import type { DocumentType } from '../catalogs/document-types'
import type {
  Currency,
  DispatchType,
  ExemptIndicator,
  ExportServiceIndicator,
  PaymentTerms,
  ReferenceCode,
  ServiceIndicator,
  TransferType,
} from '../catalogs/codes'
import type { SiiRut } from './rut'

/**
 * EN: Who issues a dispatch guide that goes with an export or another exceptional transfer (`GuiaExport`): a dispatch
 * guide's (52) alone, and refused on any other type (Formato DTE 2.5, fields 38 to 40 of the header).
 * ES: `GuiaExport` — Quién emite una guía de despacho que acompaña una exportación u otro traslado excepcional: solo de
 * una guía de despacho (52), y se rechaza en cualquier otro tipo (Formato DTE 2.5, campos 38 a 40 del encabezado).
 */
export type ExportGuideIssuer = {
  /** EN: Who the issuer is: 1 the exporter, 2 a customs agent (in the return of goods from customs), 3 a seller (among others, a producer who sells with delivery in the primary zone), 4 a taxpayer the SII authorised expressly. Required on a guide whose transfer type is 8 or 9. ES: `CdgTraslado` — Código emisor traslado excepcional: 1 exportador, 2 agente de aduana (en la devolución de mercaderías de Aduanas), 3 vendedor (entre otros, el productor que vende con entrega en zona primaria), 4 contribuyente autorizado expresamente por el SII. Obligatorio en una guía con indicador de tipo de traslado 8 o 9. */
  readonly exceptionalTransferCode?: 1 | 2 | 3 | 4
  /** EN: Number of the SII resolution that authorises the taxpayer to issue dispatch guides, a whole number from 0 to 999999; required with code 4. ES: `FolioAut` — Folio de autorización, el N° de la resolución del SII que autoriza al contribuyente a emitir guías de despacho, entero de 0 a 999999; obligatorio con el código 4. */
  readonly authorizationFolio?: number
  /** EN: Date of that resolution, from 2003-04-01 to 2050-12-31, as `YYYY-MM-DD`, or as `DD-MM-YYYY` or `DD/MM/YYYY` as a resolution shows it, written as the first; required with code 4. ES: `FchAut` — Fecha de emisión de la resolución de autorización, entre 2003-04-01 y 2050-12-31, como `AAAA-MM-DD`, o como `DD-MM-AAAA` o `DD/MM/AAAA` según la muestra una resolución, escrita como la primera; obligatoria con el código 4. */
  readonly authorizationDate?: string
}

/**
 * EN: Party that issues the document (`Emisor`).
 * ES: `Emisor` — Quien emite el documento.
 */
export type Issuer = {
  /** EN: Issuer RUT, SII shape. ES: `RUTEmisor` — RUT del emisor, sin puntos y con guión. */
  readonly rut: SiiRut
  /** EN: Legal/business name (max 100). ES: `RznSoc` (`RznSocEmisor` en boletas) — Razón social, máximo 100 caracteres. */
  readonly businessName: string
  /** EN: Line of business (max 80). ES: `GiroEmis` (`GiroEmisor` en boletas) — Giro comercial, máximo 80. */
  readonly businessActivity: string
  /** EN: SII economic activity code, a positive integer of at most six digits: required on every type but a receipt, and left out of a receipt, which has no element for it. ES: `Acteco` — Código de actividad económica del SII, entero positivo de hasta seis dígitos: obligatorio en todo tipo salvo la boleta, y no se escribe en una boleta, que no tiene elemento para él. */
  readonly activityCode?: number
  /** EN: Phone (max 20, the `FonoType` each root of `DTE_v10.xsd` holds it to), or a list of up to two, which the schema takes (`maxOccurs="2"`; Formato DTE 2.5, field 35) and `fromSiiDocument` gives for a document with two. Each is sanitized as every other text and left out when it reads as nothing or is `null`; a number, a bigint or a boolean is written as its text; an object, a function, a symbol or a list of more than two is refused (`INVALID_OPTION`), and a list left with one phone is carried as a text. A receipt has no element for it: it is carried as it comes, unread, and not written. ES: `Telefono` — Teléfono del emisor, máximo 20, el `FonoType` al que lo limita cada raíz de `DTE_v10.xsd`, o una lista de hasta dos, que el esquema admite (`maxOccurs="2"`; Formato DTE 2.5, campo 35) y que `fromSiiDocument` entrega para un documento con dos. Cada uno se sanitiza como todo otro texto y se omite si no dice nada o es `null`; un número, un bigint o un booleano se escribe como su texto; un objeto, una función, un símbolo o una lista de más de dos se rechaza (`INVALID_OPTION`), y una lista que queda con un solo teléfono se lleva como texto. Una boleta no tiene elemento para él: se lleva tal como viene, sin leerlo, y no se escribe. */
  readonly phone?: string | readonly string[]
  /** EN: Email (max 80, the `MailType` of each root of `DTE_v10.xsd`; Formato DTE 2.5, field 36), never cleaned into another address: written trimmed and composed (NFC) and held as the receiver's `email` is, with `CorreoEmisor` in the details of its errors and `issuer.email` as its path. A receipt has no element for it: it is carried as it comes, unread, and not written. ES: `CorreoEmisor` — Correo electrónico del emisor, máximo 80, el `MailType` de cada raíz de `DTE_v10.xsd` (Formato DTE 2.5, campo 36), nunca limpiado hasta ser otra dirección: se escribe sin espacios alrededor y compuesto (NFC) y se revisa como el `email` del receptor, con `CorreoEmisor` en los detalles de sus errores e `issuer.email` como su ruta. Una boleta no tiene elemento para él: se lleva tal como viene, sin leerlo, y no se escribe. */
  readonly email?: string
  /** EN: Who issues a dispatch guide for export; a dispatch guide's (52) alone, where one that carries nothing is left out. ES: `GuiaExport` — Emisor de una guía de despacho para exportación; solo de una guía de despacho (52), donde una que no lleva nada no se escribe. */
  readonly exportGuide?: ExportGuideIssuer
  /** EN: Branch name (max 20); left out of a receipt, which only has the SII branch code. ES: `Sucursal` — Nombre de la sucursal, máximo 20; no se escribe en una boleta, que solo tiene el código de sucursal del SII. */
  readonly branch?: string
  /** EN: SII branch code (1-999999999). ES: `CdgSIISucur` — Código de sucursal inscrito en el SII, entero de 1 a 999999999. */
  readonly siiBranchCode?: number
  /** EN: Street address (max 70). ES: `DirOrigen` — Dirección de origen, máximo 70. */
  readonly address: string
  /** EN: Commune (max 20). ES: `CmnaOrigen` — Comuna de origen, máximo 20. */
  readonly commune: string
  /** EN: City (max 20); defaults to the commune. ES: `CiudadOrigen` — Ciudad de origen, máximo 20; por defecto la comuna. */
  readonly city?: string
  /** EN: Salesperson code; left out of a receipt. ES: `CdgVendedor` — Código del vendedor; no se escribe en una boleta. */
  readonly salespersonCode?: string
  /** EN: Additional branch code for free use (max 20); an export document's alone, and refused on any other type. ES: `CodAdicSucur` — Código adicional de la sucursal, de uso libre, máximo 20; solo de un documento de exportación, y se rechaza en cualquier otro tipo. */
  readonly additionalBranchCode?: string
  /** EN: Additional identifier of the issuer for free use (max 20), "Para documentos utilizados en exportaciones" (Formato DTE 2.5, field 48). Written on an export document and a dispatch guide (52); on an invoice, an exempt invoice, a purchase invoice, a debit note or a credit note (33, 34, 46, 56, 61), where the format marks it 0 and `Documento` declares it, written and told in `warnings` (`excludedByFormat`); refused on a receipt and a settlement invoice (43), whose roots do not declare it. A text that reads as nothing, `null` included, is not given; a number, a bigint or a boolean is written as its text (`false` as `false`), and an object, a list, a function or a symbol is refused. ES: `IdAdicEmisor` — Identificador adicional del emisor, de uso libre, máximo 20, "Para documentos utilizados en exportaciones" (Formato DTE 2.5, campo 48). Se escribe en un documento de exportación y en una guía de despacho (52); en una factura, una factura exenta, una factura de compra, una nota de débito o una nota de crédito (33, 34, 46, 56, 61), donde el formato lo marca 0 y `Documento` lo declara, se escribe y se informa en `warnings` (`excludedByFormat`); se rechaza en una boleta y en una liquidación-factura (43), cuyas raíces no lo declaran. Un texto que no dice nada, `null` incluido, no se toma como entregado; un número, un bigint o un booleano se escribe como su texto (`false` como `false`), y un objeto, una lista, una función o un símbolo se rechaza. */
  readonly additionalId?: string
  /** EN: RUT of a supplier the issuer names, `RUTProveedor`, which `DTE_v10.xsd` declares at the end of the issuer of `Documento` and annotates "RUT del Proveedor de madera". Formato DTE 2.5 has no field of that tag: its change of October 1, 2022, which added the handling of the wood, lists beside it "Rut y Nombre de Proveedor de SW" (page 3), which page 35 describes as the "RUT de la empresa proveedora del sistema de emisión de boletas electrónicas utilizado", the issuer's own "En caso de corresponder a un desarrollo propio", and puts at the end of the header's area of the other currency, after field 138, under tags `DTE_v10.xsd` does not declare (`RutProvSW`, `RznSocProvSW`). How the SII reads `RUTProveedor` has not been seen. A receipt's provider of the software is `softwareProviderRut` (`RUTProvSW`). Written only when given, after `additionalId`, on every type whose root, `Documento`, declares it (33, 34, 46, 52, 56, 61), and refused on a 39, 41, 43, 110, 111 and 112. ES: `RUTProveedor` — RUT de un proveedor que nombra el emisor, que `DTE_v10.xsd` declara al final del emisor de `Documento` y anota "RUT del Proveedor de madera". El Formato DTE 2.5 no tiene un campo con esa etiqueta: su cambio del 1 de octubre de 2022, el que agregó los datos de manejo de la madera, lista junto a ellos "Rut y Nombre de Proveedor de SW" (página 3), que la página 35 describe como el "RUT de la empresa proveedora del sistema de emisión de boletas electrónicas utilizado", el del propio emisor "En caso de corresponder a un desarrollo propio", y pone al final del área de otra moneda del encabezado, después del campo 138, con etiquetas que `DTE_v10.xsd` no declara (`RutProvSW`, `RznSocProvSW`). No se ha visto cómo lee el SII `RUTProveedor`. El proveedor del software de una boleta es `softwareProviderRut` (`RUTProvSW`). Se escribe solo si viene, después de `additionalId`, en todo tipo cuya raíz, `Documento`, lo declara (33, 34, 46, 52, 56, 61), y se rechaza en un 39, 41, 43, 110, 111 y 112. */
  readonly supplierRut?: SiiRut
  /** EN: Name or business name of that supplier, `RznSocProveedor`, annotated "Nombre o Razon Social del Proveedor de madera" (max 100, the schema's `RznSocLargaType`; the format gives its `RznSocProvSW` 80 and has it left out "Si corresponde a un desarrollo propio"). Written only when given, on the same types as `supplierRut`, with or without it; a name that reads as nothing is none on every type. ES: `RznSocProveedor` — Nombre o razón social de ese proveedor, anotado "Nombre o Razon Social del Proveedor de madera", máximo 100, el `RznSocLargaType` del esquema (el formato da 80 a su `RznSocProvSW` y lo omite "Si corresponde a un desarrollo propio"). Se escribe solo si viene, en los mismos tipos que `supplierRut`, con él o sin él; un nombre que se lee vacío no cuenta en ningún tipo. */
  readonly supplierName?: string
}

/**
 * EN: Issuer as the caller provides it: the RUT, and the supplier's, may come in any shape.
 * ES: Emisor tal como lo entrega el llamador: el RUT, y el del proveedor, pueden venir en cualquier forma.
 */
export type IssuerInput = Omit<Issuer, 'rut' | 'supplierRut'> & {
  readonly rut: string
  /** EN: RUT of the supplier, in any shape: see `Issuer.supplierRut`. ES: `RUTProveedor` — RUT del proveedor, en cualquier forma: ver `Issuer.supplierRut`. */
  readonly supplierRut?: string
}

/**
 * EN: The foreign receiver of an export document (`Extranjero`): every field is optional in the schema.
 * ES: `Extranjero` — El receptor extranjero de un documento de exportación: el esquema deja opcional cada campo.
 */
export type ForeignReceiver = {
  /** EN: Personal or tax identification number the foreign administration gave the receiver, with its dashes and check digits (max 20). ES: `NumId` — Número o código de identificación personal del receptor extranjero, otorgado por la administración tributaria extranjera u organismo competente, con guiones y dígitos verificadores, máximo 20. */
  readonly id?: string
  /** EN: Nationality, by the customs service's table of countries (max 3). ES: `Nacionalidad` — Nacionalidad del receptor extranjero, según la tabla de países de Aduana, máximo 3. */
  readonly nationality?: string
  /** EN: Additional identifier of the foreign receiver for free use (max 20). ES: `IdAdicRecep` — Identificador adicional del receptor extranjero, de uso libre, máximo 20. */
  readonly additionalId?: string
}

/**
 * EN: Party that receives the document (`Receptor`).
 * ES: `Receptor` — Quien recibe el documento.
 */
export type Receiver = {
  /** EN: Receiver RUT (66666666-6 for an anonymous final consumer on receipts). ES: `RUTRecep` — RUT del receptor (66666666-6 para consumidor final en boletas). */
  readonly rut: SiiRut
  /** EN: Internal customer code (max 20). ES: `CdgIntRecep` — Código interno del receptor, máximo 20. */
  readonly internalCode?: string
  /** EN: Legal/business name (max 100). ES: `RznSocRecep` — Razón social del receptor, máximo 100. */
  readonly businessName: string
  /** EN: The receiver abroad of an export document; refused on any other type. ES: `Extranjero` — El receptor en el extranjero de un documento de exportación; se rechaza en cualquier otro tipo. */
  readonly foreign?: ForeignReceiver
  /** EN: Line of business (max 40); required on a settlement invoice (43), and left out of a receipt, which has no element for it. ES: `GiroRecep` — Giro del receptor, máximo 40; obligatorio en una liquidación factura (43), y no se escribe en una boleta, que no tiene elemento para él. */
  readonly businessActivity?: string
  /** EN: Contact person (max 80). ES: `Contacto` — Persona de contacto, máximo 80. */
  readonly contact?: string
  /** EN: Email (max 80), never cleaned into another address. Every type writes it trimmed and composed (NFC), so a letter written with a combining accent takes the form ISO-8859-1 has for it, and leaves it out when it is empty or `null`; it refuses one that is not a text (`INVALID_OPTION`), one with a character ISO-8859-1 has no form for, which the envelope could not carry when it is uploaded, or with a control character, a tab and a line break among them (`ENCODING_UNSUPPORTED_CHAR`, whose `index` counts on the composed text), and one longer than the 80 characters of its schema's `MailType` (`FIELD_TOO_LONG`), which each root of `DTE_v10.xsd` and `EnvioBOLETA_v11.xsd` give it (Formato DTE 2.5, field 59; Formato Boletas Electrónicas 4.2, field 22). ES: `CorreoRecep` — Correo del receptor, máximo 80, nunca limpiado hasta ser otra dirección. Todo tipo lo escribe sin espacios alrededor y compuesto (NFC), así la letra escrita con acento combinante toma la forma que ISO-8859-1 tiene para ella, y lo omite si viene vacío o `null`; rechaza uno que no es texto (`INVALID_OPTION`), uno con un carácter sin forma en ISO-8859-1, que el sobre no podría llevar al subirse, o con un carácter de control, entre ellos el tabulador y el salto de línea (`ENCODING_UNSUPPORTED_CHAR`, cuyo `index` cuenta sobre el texto compuesto), y uno más largo que los 80 caracteres del `MailType` de su esquema (`FIELD_TOO_LONG`), que le dan cada raíz de `DTE_v10.xsd` y `EnvioBOLETA_v11.xsd` (Formato DTE 2.5, campo 59; Formato Boletas Electrónicas 4.2, campo 22). */
  readonly email?: string
  /** EN: The buyer's phone on a receipt (39, 41), sanitized and held to 20 characters, the `FonoType` of `EnvioBOLETA_v11.xsd` and the length Formato Boletas Electrónicas 4.2 gives it (field 23 of the header). Any other type has no element for it and leaves it out, unread and without a word, as a receipt leaves out the issuer's phone, so one record of a buyer serves an invoice and a receipt. ES: `TelefonoRecep` — Teléfono del comprador en una boleta (39, 41), sanitizado y limitado a 20 caracteres, el `FonoType` de `EnvioBOLETA_v11.xsd` y el largo que le da el Formato Boletas Electrónicas 4.2 (campo 23 del encabezado). Cualquier otro tipo no tiene elemento para él y lo deja fuera, sin leerlo y sin aviso, como una boleta deja fuera el teléfono del emisor, así un mismo registro de un comprador sirve para una factura y una boleta. */
  readonly phone?: string
  /** EN: Street address (max 70), the one abroad on an export document; required except on receipts. ES: `DirRecep` — Dirección del receptor, máximo 70, la del extranjero en un documento de exportación; obligatoria salvo en boletas. */
  readonly address?: string
  /** EN: Commune (max 20); required except on receipts and export documents. ES: `CmnaRecep` — Comuna del receptor, máximo 20; obligatoria salvo en boletas y documentos de exportación. */
  readonly commune?: string
  /** EN: City (max 20); required on an export invoice (110). ES: `CiudadRecep` — Ciudad del receptor, máximo 20; obligatoria en una factura de exportación (110). */
  readonly city?: string
  /** EN: Postal address (max 70). ES: `DirPostal` — Dirección postal, máximo 70. */
  readonly postalAddress?: string
  /** EN: Postal commune (max 20). ES: `CmnaPostal` — Comuna postal, máximo 20. */
  readonly postalCommune?: string
  /** EN: Postal city (max 20). ES: `CiudadPostal` — Ciudad postal, máximo 20. */
  readonly postalCity?: string
}

/**
 * EN: Receiver as the caller provides it.
 * ES: Receptor tal como lo entrega el llamador.
 */
export type ReceiverInput = Omit<Receiver, 'rut'> & { readonly rut: string }

/**
 * EN: Item code (`CdgItem`): a code system and the code itself.
 * ES: `CdgItem` — Código del ítem: sistema (`TpoCodigo`, p. ej. EAN, INT1) y valor (`VlrCodigo`).
 */
export type ItemCode = {
  /** EN: Code system (max 10). ES: `TpoCodigo` — Tipo de codificación, máximo 10. */
  readonly type: string
  /** EN: Code value (max 35). ES: `VlrCodigo` — Valor del código, máximo 35. */
  readonly value: string
}

/**
 * EN: What a line of a withholding agent declares (`Retenedor`). An empty object marks the line alone.
 * ES: `Retenedor` — Lo que declara una línea de un agente retenedor. Un objeto vacío solo marca la línea.
 */
export type WithholdingAgentLine = {
  /** EN: Base of the slaughter of meat, a whole amount. ES: `MntBaseFaena` — Monto base faenamiento, un monto entero. */
  readonly slaughterBase?: number
  /** EN: Base of the margins of trade, a whole amount. ES: `MntMargComer` — Monto base márgenes de comercialización, un monto entero. */
  readonly marginBase?: number
  /** EN: Net unit price to the final consumer, a whole amount. ES: `PrcConsFinal` — Precio unitario neto al consumidor final, un monto entero. */
  readonly finalConsumerPrice?: number
}

/**
 * EN: The price and the amount of a line in another currency (`OtrMnda`, Formato DTE 2.5, fields 23 to 28 of the
 * detail). A line of `Documento` (33, 34, 46, 52, 56, 61) or of `Exportaciones` (110, 111, 112) takes one; a
 * settlement invoice and a receipt, whose schemas declare none, refuse it.
 * ES: `OtrMnda` — El precio y el valor de una línea en otra moneda (Formato DTE 2.5, campos 23 a 28 del detalle). Lo
 * admite una línea de `Documento` (33, 34, 46, 52, 56, 61) o de `Exportaciones` (110, 111, 112); una liquidación
 * factura y una boleta, cuyos esquemas no lo declaran, lo rechazan.
 */
export type LineOtherCurrency = {
  /** EN: Unit price in the other currency, above zero: rounded to six decimals, and to four on an export document, as the schema of each holds it. ES: `PrcOtrMon` — Precio unitario en otra moneda, sobre cero: redondeado a seis decimales, y a cuatro en un documento de exportación, como lo admite el esquema de cada uno. */
  readonly unitPrice: number
  /** EN: Code of the other currency, by the table of the Banco Central (max 3); the library holds no such table and checks its length alone. ES: `Moneda` — Código de la otra moneda, según la tabla del Banco Central (máximo 3); la librería no tiene esa tabla y solo revisa su largo. */
  readonly currency: string
  /** EN: Factor that converts to pesos, above zero, rounded to four decimals; on an export document, the exchange rate of the issue date the Banco Central published. ES: `FctConv` — Factor para convertir a pesos, sobre cero, redondeado a cuatro decimales; en un documento de exportación, el tipo de cambio de la fecha de emisión publicado por el Banco Central. */
  readonly conversionFactor?: number
  /** EN: The discounts of the line in the other currency, rounded to four decimals; zero is none. ES: `DctoOtrMnda` — Descuento en otra moneda: totaliza los descuentos de la línea, redondeado a cuatro decimales; cero es ninguno. */
  readonly discount?: number
  /** EN: The surcharges of the line in the other currency, rounded to four decimals; zero is none. ES: `RecargoOtrMnda` — Recargo en otra moneda: totaliza los recargos de la línea, redondeado a cuatro decimales; cero es ninguno. */
  readonly surcharge?: number
  /** EN: Amount of the line in the other currency, above zero, rounded to four decimals. Given, it is written as given; left out, it is worked out from the line's quantity as the format defines it, (unit price × quantity) − discount + surcharge, exactly over its decimal digits and rounded half away from zero. A line without a quantity carries none, and so does one whose amount, above zero, rounds to nothing; an export document, whose schema requires it, and a dispatch guide of a sale for export refuse those. ES: `MontoItemOtrMnda` — Valor por línea de detalle en otra moneda, sobre cero, redondeado a cuatro decimales. Si se entrega se escribe tal cual; si se omite se calcula con la cantidad de la línea como lo define el formato, (precio unitario × cantidad) − descuento + recargo, con exactitud sobre sus dígitos decimales y redondeado la mitad lejos de cero. Una línea sin cantidad no lo lleva, y tampoco una cuyo valor, sobre cero, se redondea a nada; un documento de exportación, cuyo esquema lo exige, y una guía de despacho de venta para exportación las rechazan. */
  readonly amount?: number
}

/**
 * EN: The ticket to a show a line of a receipt sells (`InfoTicket`). Res. Ex. SII N° 112 of 2010 asks its data of the
 * electronic receipts the organizers of public shows issue through their agents for the tickets those sell
 * (resolutivos 1° and 3°), and its annex adds the block to the format of the receipt, with the kind of the item and the
 * principal ("no obligatorio"); `EnvioBOLETA_v11.xsd` declares it in a receipt's `Detalle` alone,
 * once a line, after `NmbItem`, and Formato Boletas Electrónicas 4.2 asks it of a line whose `showItem` is `01`
 * ("Obligatorio si el 'Ítem Espectáculo' es 01", page 14). Its texts are sanitized as every other text and held to
 * their lengths once sanitized. The format marks every field but `generatedAt` to be printed (I).
 * ES: `InfoTicket` — El ticket de un espectáculo que vende una línea de una boleta. La Res. Ex. SII N° 112 de 2010 pide
 * sus datos a las boletas electrónicas que las empresas organizadoras de espectáculos públicos emiten por medio de sus
 * mandatarios por las entradas que estos venden (resolutivos 1° y 3°), y su anexo agrega el bloque al formato de la
 * boleta, con el ítem espectáculo y el mandante ("no obligatorio"); `EnvioBOLETA_v11.xsd` lo declara solo en el
 * `Detalle` de una boleta, una vez por línea, después de `NmbItem`, y el
 * Formato Boletas Electrónicas 4.2 lo pide a una línea cuyo `showItem` es `01` ("Obligatorio si el 'Ítem Espectáculo'
 * es 01", página 14). Sus textos se sanitizan como todo otro texto y se limitan a sus largos ya sanitizados. El formato
 * marca para imprimir (I) todo campo salvo `generatedAt`.
 */
export type ShowTicket = {
  /** EN: Folio of the ticket, "la numeración única para el evento": a whole number from 1 to 999999, the schema's `positiveInteger` of six digits, and anything else is refused (`INVALID_OPTION`). Required. ES: `FolioTicket` — Folio del ticket, "la numeración única para el evento": un entero de 1 a 999999, el `positiveInteger` de seis dígitos del esquema, y cualquier otra cosa se rechaza (`INVALID_OPTION`). Obligatorio. */
  readonly folio: number
  /** EN: Date and time the ticket was generated, in the form the format and the schema write, `YYYY-MM-DDThh:mm:ss`, with white space around it dropped, from 2010-03-10T00:00:00 to 2050-12-31T23:59:59, the range of the schema's `xs:dateTime`; anything else, a time without its seconds or with a zone among them, is refused (`INVALID_DATE`). Required; not printed. ES: `FchGenera` — Fecha y hora de generación del ticket, en la forma que escriben el formato y el esquema, `AAAA-MM-DDThh:mm:ss`, sin los espacios que la rodeen, desde 2010-03-10T00:00:00 hasta 2050-12-31T23:59:59, el rango del `xs:dateTime` del esquema; cualquier otra cosa, entre ellas una hora sin sus segundos o con zona, se rechaza (`INVALID_DATE`). Obligatoria; no se imprime. */
  readonly generatedAt: string
  /** EN: Name of the show (max 80). Required. ES: `NmbEvento` — Nombre del espectáculo, máximo 80. Obligatorio. */
  readonly eventName: string
  /** EN: Kind of ticket, "Por ejemplo: Adulto, Niño, etc" (max 10). Required. ES: `TpoTicket` — Tipo de ticket, "Por ejemplo: Adulto, Niño, etc", máximo 10. Obligatorio. */
  readonly type: string
  /** EN: Code of the event (max 5). Required. ES: `CdgEvento` — Código asociado al evento, máximo 5. Obligatorio. */
  readonly eventCode: string
  /** EN: Date and time of the show, as `generatedAt`. Required. ES: `FchEvento` — Fecha y hora de realización del evento, como `generatedAt`. Obligatoria. */
  readonly eventAt: string
  /** EN: Address or name of the venue of the show (max 80). Required. ES: `LugarEvento` — Dirección o identificación del recinto donde se realizará el espectáculo, máximo 80. Obligatorio. */
  readonly venue: string
  /** EN: Sector or section of the seat (max 20). Required. ES: `UbicEvento` — Sector o sección de la ubicación en el evento, máximo 20. Obligatorio. */
  readonly section: string
  /** EN: Row of the seat (max 3); optional. ES: `FilaUbicEvento` — Fila de la ubicación en el evento, máximo 3; opcional. */
  readonly row?: string
  /** EN: Number of the seat (max 3); optional. The format types it NUM and the schema takes any text of 3: one that, once sanitized, is not digits alone is written and told in `Document.warnings` (`numericSeat`). ES: `AsntoUbicEvento` — N° de asiento de la ubicación en el evento, máximo 3; opcional. El formato lo tipifica NUM y el esquema admite cualquier texto de 3: uno que, ya sanitizado, no es solo dígitos se escribe y se informa en `Document.warnings` (`numericSeat`). */
  readonly seat?: string
}

/**
 * EN: A detail line as the caller provides it; amounts are computed, a given `amount` is taken on a line with no
 * price, and a line Formato DTE 2.5 makes zero (field 38 of the detail) is written with an amount of zero.
 * ES: Línea de detalle tal como la entrega el llamador; los montos se calculan, un `amount` dado se toma en una línea
 * sin precio, y una línea que el Formato DTE 2.5 hace cero (campo 38 del detalle) se escribe con monto cero.
 */
export type LineItemInput = {
  /** EN: Item name (max 80). ES: `NmbItem` — Nombre del ítem, máximo 80. */
  readonly name: string
  /** EN: Description (max 1000). ES: `DscItem` — Descripción, máximo 1000. */
  readonly description?: string
  /** EN: Quantity, rounded to the six decimals the schema holds; 1 on a line with a price above zero and no quantity, and on any line of a dispatch guide (52) without one. One at or below zero, or above zero and brought to zero by its six decimals, is refused with `INVALID_AMOUNT`, since the schema's `QtyItem` starts at 0.000001. ES: `QtyItem` — Cantidad, redondeada a los seis decimales que admite el esquema; 1 en una línea con precio mayor que cero y sin cantidad, y en cualquier línea de una guía de despacho (52) que no la traiga. Una de cero o menos, o mayor que cero y llevada a cero por sus seis decimales, se rechaza con `INVALID_AMOUNT`, porque el `QtyItem` del esquema parte en 0.000001. */
  readonly quantity?: number
  /** EN: Unit of measure (max 4). ES: `UnmdItem` — Unidad de medida, máximo 4. */
  readonly unit?: string
  /** EN: Unit price, net or VAT-included according to `pricesIncludeVat`, rounded to the six decimals the schema holds. A price of zero is left out, and the line is one without a price, since the schema's `PrcItem` starts at 0.000001 and Formato DTE 2.5 lets a transfer that is not a sale leave it out (field 22 of the detail); a negative one, or one above zero its six decimals bring to zero, is refused with `INVALID_AMOUNT`. A negative line of a settlement invoice (43) is an `amount` with no price. ES: `PrcItem` — Precio unitario, neto o con IVA según `pricesIncludeVat`, redondeado a los seis decimales que admite el esquema. Un precio de cero se omite, y la línea queda sin precio, porque el `PrcItem` del esquema parte en 0.000001 y el Formato DTE 2.5 permite omitirlo en un traslado que no importa venta (campo 22 del detalle); uno negativo, o uno mayor que cero que sus seis decimales llevan a cero, se rechaza con `INVALID_AMOUNT`. Una línea negativa de una liquidación factura (43) es un `amount` sin precio. */
  readonly unitPrice?: number
  /** EN: Decimals `PrcItem` is written with (0 to 6), padded with zeros; the plain number when omitted. Fewer than the price has, once rounded to six, would write another price than the one the amount is worked out with, and are refused with `INVALID_OPTION`. ES: `PrcItem` — Decimales con que se escribe el precio (0 a 6), completados con ceros; el número tal cual si se omite. Menos de los que tiene el precio, ya redondeado a seis, escribirían otro precio que el con que se calcula el monto, y se rechazan con `INVALID_OPTION`. */
  readonly unitPriceDecimals?: number
  /** EN: The price and the amount of the line in another currency; required on each line of a dispatch guide of a sale for export (transfer type 9). ES: `OtrMnda` — El precio y el valor de la línea en otra moneda; obligatorio en cada línea de una guía de despacho de venta para exportación (indicador de tipo de traslado 9). */
  readonly otherCurrency?: LineOtherCurrency
  /** EN: Shorthand for `exemptIndicator: 1`. ES: Atajo para `exemptIndicator: 1` (`IndExe=1`). */
  readonly exempt?: boolean
  /** EN: Explicit exemption indicator, 1 to 6, and any other value, `null` included, is refused; a receipt admits 1, 2 and 6, and any other is refused there. A line with 4 (not a sale) or 5 (taken off an earlier guide) is written with an amount of zero whatever its price (Formato DTE 2.5, field 38 of the detail). A line with 3, the deposit guarantee for containers, is refused on a 43 and an export document, a choice of this library since the format admits the indicator there, and on a 46 or 52 keeps its amount and is in no total. ES: `IndExe` — Indicador de exención explícito (1 a 6), y cualquier otro valor, `null` incluido, se rechaza; una boleta admite 1, 2 y 6, y cualquier otro se rechaza en ella. Una línea con 4 (ítem no venta) o 5 (ítem a rebajar de una guía anterior) se escribe con monto cero, tenga el precio que tenga (Formato DTE 2.5, campo 38 del detalle). Una línea con 3, garantía por depósito de envases, se rechaza en un 43 y en un documento de exportación, por decisión de esta librería ya que el formato admite ahí el indicador, y en un 46 o 52 conserva su monto y no entra en ningún total. */
  readonly exemptIndicator?: ExemptIndicator
  /** EN: Marks the line as a transaction of a withholding agent (`IndAgente` R), with the bases it declares; refused on a receipt and on a settlement invoice (43), whose lines have no such element. ES: `Retenedor` — Marca la línea como transacción de un agente retenedor (`IndAgente` R), con las bases que declara; se rechaza en una boleta y en una liquidación factura (43), cuyas líneas no tienen ese elemento. */
  readonly withholdingAgent?: WithholdingAgentLine
  /** EN: Line discount percent, rounded to two decimals; refused on a settlement invoice (43). A percent of zero is left out; a negative one, or one above zero whose share of the line rounds to zero, is refused, since the percent is written with its amount, and so is one above 100 on a receipt (39, 41), whose schema stops there, and any on a line written at zero (`IndExe` 4 or 5, or a credit note that corrects a text). On an export document its share has four decimals, and is written as `DescuentoMonto` only when it is a whole number. ES: `DescuentoPct` — Porcentaje de descuento de la línea, redondeado a dos decimales; se rechaza en una liquidación factura (43). Un porcentaje de cero se omite; uno negativo, o uno mayor que cero cuya parte de la línea redondea a cero, se rechaza, porque el porcentaje se escribe con su monto, y también uno mayor que 100 en una boleta (39, 41), cuyo esquema llega hasta ahí, y cualquiera en una línea que se escribe en cero (`IndExe` 4 o 5, o una nota de crédito que corrige un texto). En un documento de exportación su parte tiene cuatro decimales, y se escribe como `DescuentoMonto` solo cuando es un entero. */
  readonly discountPercent?: number
  /** EN: Line surcharge percent, rounded to two decimals; refused on a settlement invoice (43). A percent of zero is left out; a negative one, or one above zero whose share of the line rounds to zero, is refused, since the percent is written with its amount, and so is one above 100 on a receipt (39, 41), whose schema stops there, and any on a line written at zero (`IndExe` 4 or 5, or a credit note that corrects a text). On an export document its share has four decimals, and is written as `RecargoMonto` only when it is a whole number. ES: `RecargoPct` — Porcentaje de recargo de la línea, redondeado a dos decimales; se rechaza en una liquidación factura (43). Un porcentaje de cero se omite; uno negativo, o uno mayor que cero cuya parte de la línea redondea a cero, se rechaza, porque el porcentaje se escribe con su monto, y también uno mayor que 100 en una boleta (39, 41), cuyo esquema llega hasta ahí, y cualquiera en una línea que se escribe en cero (`IndExe` 4 o 5, o una nota de crédito que corrige un texto). En un documento de exportación su parte tiene cuatro decimales, y se escribe como `RecargoMonto` solo cuando es un entero. */
  readonly surchargePercent?: number
  /** EN: On an export document, write the share of the line's discount or surcharge percent as a whole number beside the percent (`DescuentoMonto`, `RecargoMonto`, which hold no decimals), rounded half away from zero, and work out the line's amount with it: 5 % of 200 984 is written 10 049, and the line 190 935. Without it an export line keeps the four decimals of the share and writes the percent alone when the share is not a whole number. Every other type writes whole shares already and ignores it. ES: `DescuentoMonto`, `RecargoMonto` — En un documento de exportación, escribir la parte del porcentaje de descuento o de recargo de la línea como un número entero junto al porcentaje (`DescuentoMonto`, `RecargoMonto`, que no admiten decimales), redondeada la mitad lejos de cero, y calcular el monto de la línea con ella: el 5 % de 200 984 se escribe 10 049, y la línea 190 935. Sin esto una línea de exportación conserva los cuatro decimales de la parte y escribe solo el porcentaje cuando la parte no es un número entero. Los demás tipos ya escriben partes enteras y lo ignoran. */
  readonly wholeShares?: boolean
  /** EN: Item codes. ES: `CdgItem` — Códigos del ítem (hasta 5). */
  readonly codes?: readonly ItemCode[]
  /** EN: Additional tax or withholding codes, at most 2; refused on a receipt. Each code is a tax of the totals: worked out by `createDocument` (see `TotalsOptions.additionalTaxes`), and required in totals given by hand unless the line's amount is zero. A VAT-affected line that brings none gets code 15 when the document withholds the whole VAT; an empty list keeps it without one. ES: `CodImpAdic` — Códigos de impuesto adicional o retención, hasta 2; se rechazan en una boleta. Cada código es un impuesto de los totales: lo calcula `createDocument` (ver `TotalsOptions.additionalTaxes`), y se exige en los totales entregados a mano salvo que el monto de la línea sea cero. Una línea afecta que no trae ninguno recibe el código 15 cuando el documento retiene todo el IVA; una lista vacía la deja sin código. */
  readonly additionalTaxCodes?: readonly number[]
  /** EN: Type of the settled document (max 3): required on a settlement invoice (43), refused on any other type. ES: `TpoDocLiq` — Tipo del documento liquidado, máximo 3; obligatorio en liquidación factura (43) y rechazado en cualquier otro tipo. */
  readonly settledDocumentType?: string
  /** EN: Reference quantity, rounded to six decimals; refused on a receipt, and at or below zero, or brought to zero by its six decimals, with `INVALID_AMOUNT`. ES: `QtyRef` — Cantidad de referencia, redondeada a seis decimales; se rechaza en una boleta, y con `INVALID_AMOUNT` si es cero o menos, o si sus seis decimales la llevan a cero. */
  readonly referenceQuantity?: number
  /** EN: Reference unit (max 4); refused on a receipt. ES: `UnmdRef` — Unidad de referencia, máximo 4; se rechaza en una boleta. */
  readonly referenceUnit?: string
  /** EN: Reference price, rounded to six decimals; refused on a receipt, and at or below zero, or brought to zero by its six decimals, with `INVALID_AMOUNT`. ES: `PrcRef` — Precio de referencia, redondeado a seis decimales; se rechaza en una boleta, y con `INVALID_AMOUNT` si es cero o menos, o si sus seis decimales lo llevan a cero. */
  readonly referencePrice?: number
  /** EN: Kind of the item of a receipt's (39, 41) line of a show: `01`, a ticket, or `02`, the value of the service, the agent's charge for selling it (Formato Boletas Electrónicas 4.2, field 5 of the detail, "01: TICKET", "02: VALOR SERVICIO", and its note "Este puede ser un valor por acercamiento o comisión por venta de ticket"). The format asks it of every line of a receipt whose `serviceIndicator` is 4, a show's issued on behalf of third parties, and the schema leaves it optional: such a line without it is written as given and told in `Document.warnings` (`requiredByFormat`); any other receipt's line takes it or not. Its schema's `xs:positiveInteger` reads 1 and 2 with white space around, a `+` or leading zeros, so those and the numbers 1 and 2 are taken, and each is written, and carried in the `Document`, as the format's code, `'01'` or `'02'`; anything else is refused (`INVALID_OPTION`). `null` and a blank text are none on every type, and any other value is refused on a type that is not a receipt, whose line has no element for it. ES: `ItemEspectaculo` — Ítem espectáculo de una línea de una boleta (39, 41): `01`, un ticket, o `02`, el valor del servicio, lo que cobra el mandatario por venderlo (Formato Boletas Electrónicas 4.2, campo 5 del detalle, "01: TICKET", "02: VALOR SERVICIO", y su nota "Este puede ser un valor por acercamiento o comisión por venta de ticket"). El formato lo pide a cada línea de una boleta cuyo `serviceIndicator` es 4, la de espectáculo emitida por cuenta de terceros, y el esquema lo deja opcional: una línea así sin él se escribe tal como viene y se informa en `Document.warnings` (`requiredByFormat`); la línea de cualquier otra boleta lo lleva o no. El `xs:positiveInteger` de su esquema lee 1 y 2 con espacios alrededor, un `+` o ceros a la izquierda, así que se toman esos y los números 1 y 2, y cada uno se escribe, y queda en el `Document`, como el código del formato, `'01'` o `'02'`; cualquier otra cosa se rechaza (`INVALID_OPTION`). `null` y un texto en blanco no cuentan en ningún tipo, y cualquier otro valor se rechaza en un tipo que no es boleta, cuya línea no tiene elemento para él. */
  readonly showItem?: '01' | '02'
  /** EN: RUT of the principal on whose behalf the line of a receipt (39, 41) is sold, "Rut de la Empresa Mandante de la Boleta", in any shape, checked with rut.ts; optional (Formato Boletas Electrónicas 4.2, field 6 of the detail). The format's validation asks a "Cuerpo numérico entre 100.000 y 99 millones, guion y dígito verificador alfanumérico entre 0 y 9 o K"; the check, the library's for every RUT, takes a body of seven or eight digits, so it refuses one from 100.000 to 999.999 and takes one above 99 million. `null` and a blank text are none on every type, and any other value is refused on a type that is not a receipt, whose line has no element for it: the principal of a document of `Documento` is `DocumentInput.principalRut`. ES: `RUTMandante` — RUT de la empresa mandante por cuenta de quien se vende la línea de una boleta (39, 41), "Rut de la Empresa Mandante de la Boleta", en cualquier forma, revisado con rut.ts; opcional (Formato Boletas Electrónicas 4.2, campo 6 del detalle). La validación del formato pide un "Cuerpo numérico entre 100.000 y 99 millones, guion y dígito verificador alfanumérico entre 0 y 9 o K"; la revisión, la de la librería para todo RUT, admite un cuerpo de siete u ocho dígitos, así que rechaza uno de 100.000 a 999.999 y admite uno sobre 99 millones. `null` y un texto en blanco no cuentan en ningún tipo, y cualquier otro valor se rechaza en un tipo que no es boleta, cuya línea no tiene elemento para él: el mandante de un documento de `Documento` es `DocumentInput.principalRut`. */
  readonly principalRut?: string
  /** EN: The ticket to a show the line of a receipt (39, 41) sells (`ShowTicket`), written after its name: asked of a line whose `showItem` is `01`, which the schema leaves optional, so that such a line without it is written as given and told in `Document.warnings` (`requiredByFormat`), and taken or not on any other line. `null` is none on every type, before the type is looked at, as it is of `showItem` and `principalRut`; any other value that is not an object, a list and a text among them, a blank one included, is refused (`INVALID_OPTION`), and so is any on a type that is not a receipt. ES: `InfoTicket` — El ticket de un espectáculo que vende la línea de una boleta (39, 41) (`ShowTicket`), escrito después de su nombre: pedido a una línea cuyo `showItem` es `01`, y opcional en el esquema, así que una línea así sin él se escribe tal como viene y se informa en `Document.warnings` (`requiredByFormat`), y en cualquier otra línea va o no. `null` no cuenta en ningún tipo, antes de mirar el tipo, como en `showItem` y `principalRut`; cualquier otro valor que no es un objeto, entre ellos una lista y un texto, también uno en blanco, se rechaza (`INVALID_OPTION`), y también cualquiera en un tipo que no es boleta. */
  readonly ticket?: ShowTicket
  /** EN: Explicit line amount, taken as it comes on a line with no price. On a line with a price it must be the price by the quantity less the discount plus the surcharge (Formato DTE 2.5, field 38 of the detail), or a zero with no percent on a dispatch guide whose transfer is not a sale, or `createDocument` refuses it with `TOTAL_MISMATCH`. On a line that is not a sale (`IndExe` 4 or 5) and on every line of a credit note that corrects a text (a reference with `code` 2), priced or not, it is zero, and any other is `TOTAL_MISMATCH` with `expected` 0. On an export document it is rounded to the four decimals the schema holds. ES: `MontoItem` — Monto explícito de la línea, que se toma tal como viene en una línea sin precio. En una línea con precio debe ser el precio por la cantidad menos el descuento más el recargo (Formato DTE 2.5, campo 38 del detalle), o un cero sin porcentaje en una guía de despacho cuyo traslado no es venta, o `createDocument` lo rechaza con `TOTAL_MISMATCH`. En una línea que no es venta (`IndExe` 4 o 5) y en cada línea de una nota de crédito que corrige un texto (una referencia con `code` 2), con precio o sin él, es cero, y cualquier otro es `TOTAL_MISMATCH` con `expected` 0. En un documento de exportación se redondea a los cuatro decimales que admite el esquema. */
  readonly amount?: number
}

/**
 * EN: A normalized detail line (`Detalle`).
 * ES: `Detalle` — Línea de detalle normalizada.
 */
export type LineItem = {
  /** EN: 1-based line number. ES: `NroLinDet` — Número de línea, desde 1. */
  readonly lineNumber: number
  /** EN: Item codes. ES: `CdgItem` — Códigos del ítem. */
  readonly codes?: readonly ItemCode[]
  /** EN: Settled document type (43 only). ES: `TpoDocLiq` — Tipo del documento liquidado (solo 43). */
  readonly settledDocumentType?: string
  /** EN: Exemption indicator; absent on VAT-affected lines. ES: `IndExe` — Indicador de exención; ausente en líneas afectas. */
  readonly exemptIndicator?: ExemptIndicator
  /** EN: Kind of the item of a receipt's line of a show: `01` a ticket, `02` the value of the service. `createDocument` writes `'01'` or `'02'`; a value `fromSiiDocument` read comes as the XML carries it, whatever this type says (`'1'`, an empty text, a list), and from a line of any type that carries it. ES: `ItemEspectaculo` — Ítem espectáculo de la línea de una boleta: `01` ticket, `02` valor servicio. `createDocument` escribe `'01'` o `'02'`; un valor que leyó `fromSiiDocument` viene tal como lo trae el XML, diga lo que diga este tipo (`'1'`, un texto vacío, una lista), y de la línea de cualquier tipo que lo traiga. */
  readonly showItem?: '01' | '02'
  /** EN: RUT of the principal of a receipt's line; `fromSiiDocument` reads it from a line of any type that carries it. ES: `RUTMandante` — RUT del mandante de la línea de una boleta; `fromSiiDocument` lo lee de la línea de cualquier tipo que lo traiga. */
  readonly principalRut?: SiiRut
  /** EN: Present on a line of a withholding agent, with the bases it declares. ES: `Retenedor` — Presente en una línea de un agente retenedor, con las bases que declara. */
  readonly withholdingAgent?: WithholdingAgentLine
  /** EN: Item name. ES: `NmbItem` — Nombre del ítem. */
  readonly name: string
  /** EN: The ticket to a show a receipt's line sells; `fromSiiDocument` reads it from a line of any type that carries it, each field as the XML carries it. ES: `InfoTicket` — El ticket de un espectáculo que vende la línea de una boleta; `fromSiiDocument` lo lee de la línea de cualquier tipo que lo traiga, cada campo tal como lo trae el XML. */
  readonly ticket?: ShowTicket
  /** EN: Description. ES: `DscItem` — Descripción. */
  readonly description?: string
  /** EN: Reference quantity. ES: `QtyRef` — Cantidad de referencia. */
  readonly referenceQuantity?: number
  /** EN: Reference unit. ES: `UnmdRef` — Unidad de referencia. */
  readonly referenceUnit?: string
  /** EN: Reference price. ES: `PrcRef` — Precio de referencia. */
  readonly referencePrice?: number
  /** EN: Quantity. ES: `QtyItem` — Cantidad. */
  readonly quantity?: number
  /** EN: Unit of measure. ES: `UnmdItem` — Unidad de medida. */
  readonly unit?: string
  /** EN: Unit price as declared. ES: `PrcItem` — Precio unitario tal como se declara. */
  readonly unitPrice?: number
  /** EN: Decimals `PrcItem` is written with; the plain number when absent. ES: `PrcItem` — Decimales con que se escribe el precio; el número tal cual si falta. */
  readonly unitPriceDecimals?: number
  /** EN: The price and the amount of the line in another currency; required on each line of a dispatch guide of a sale for export (transfer type 9). ES: `OtrMnda` — El precio y el valor de la línea en otra moneda; obligatorio en cada línea de una guía de despacho de venta para exportación (indicador de tipo de traslado 9). */
  readonly otherCurrency?: LineOtherCurrency
  /** EN: Discount percent. ES: `DescuentoPct` — Porcentaje de descuento. */
  readonly discountPercent?: number
  /** EN: Discount amount. ES: `DescuentoMonto` — Monto del descuento. */
  readonly discountAmount?: number
  /** EN: Surcharge percent. ES: `RecargoPct` — Porcentaje de recargo. */
  readonly surchargePercent?: number
  /** EN: Surcharge amount. ES: `RecargoMonto` — Monto del recargo. */
  readonly surchargeAmount?: number
  /** EN: Additional tax codes. ES: `CodImpAdic` — Códigos de impuesto adicional. */
  readonly additionalTaxCodes?: readonly number[]
  /** EN: Line amount: whole pesos, or, on an export document, the document's currency with up to four decimals. ES: `MontoItem` — Monto de la línea: pesos enteros o, en un documento de exportación, la moneda del documento con hasta cuatro decimales. */
  readonly amount: number
}

/**
 * EN: Withholding tax entry (`ImptoReten`), e.g. total VAT withholding on purchase invoices.
 * ES: `ImptoReten` — Impuesto de retención, p. ej. IVA retenido total en facturas de compra (46).
 */
export type Withholding = {
  /** EN: Tax code. ES: `TipoImp` — Código del impuesto (15 = IVA retenido total). */
  readonly taxCode: number
  /** EN: Rate percent, a number from 0.01 to 100 with two decimals at most, and to 999.99 on a settlement invoice (43), as the schema declares it; absent only on a specific tax, whose rate Formato DTE 2.5 lets out (field 116). ES: `TasaImp` — Tasa en porcentaje, un número de 0,01 a 100 con dos decimales a lo más, y hasta 999,99 en una liquidación factura (43), como la declara el esquema; falta solo en un impuesto específico, cuya tasa el Formato DTE 2.5 permite omitir (campo 116). */
  readonly rate?: number
  /** EN: Withheld amount. ES: `MontoImp` — Monto retenido. */
  readonly amount: number
}

/**
 * EN: What the caller gives of one additional tax or withholding its lines carry (`CodImpAdic`), when the table of
 * Formato DTE 2.5 does not give it all: its rate, which takes the place of the table's, or its amount, which is taken as
 * it comes. A code the lines carry and this does not name is worked out with the table's rate.
 * ES: `ImptoReten` — Lo que el llamador entrega de un impuesto adicional o retención que llevan sus líneas
 * (`CodImpAdic`), cuando la tabla del Formato DTE 2.5 no lo da entero: su tasa, que reemplaza a la de la tabla, o su
 * monto, que se toma tal como viene. Un código que llevan las líneas y que esto no nombra se calcula con la tasa de la
 * tabla.
 */
export type AdditionalTaxInput = {
  /** EN: Code of the tax or withholding, one a line carries. ES: `TipoImp` — Código del impuesto o retención, uno que lleva una línea. */
  readonly taxCode: number
  /** EN: Rate in percent, from 0.01 to 100, rounded to two decimals; without it, the table's. Beside an amount, a specific tax may leave it out (Formato DTE 2.5, field 116), and no `TasaImp` is written. ES: `TasaImp` — Tasa en porcentaje, de 0,01 a 100, redondeada a dos decimales; sin ella, la de la tabla. Junto a un monto, un impuesto específico puede omitirla (Formato DTE 2.5, campo 116), y no se escribe `TasaImp`. */
  readonly rate?: number
  /** EN: Amount in whole pesos above zero, taken as it comes; without it, the rate by the sum of the lines that carry the code. ES: `MontoImp` — Monto en pesos enteros mayor que cero, tomado tal como viene; sin él, la tasa por la suma de las líneas que llevan el código. */
  readonly amount?: number
}

/**
 * EN: Totals of the commission and other charge lines (`Totales/Comisiones`): the net and the exempt value are the
 * sums of the lines', and the VAT is the VAT rate by the net value; each is left out when zero, and negative only on a
 * settlement invoice.
 * ES: `Comisiones` (dentro de `Totales`) — Totales de las líneas de comisiones y otros cargos: el valor neto y el
 * exento son la suma de los de las líneas, y el IVA es la tasa de IVA por el valor neto; cada uno se omite si es cero,
 * y es negativo solo en una liquidación factura.
 */
export type CommissionTotals = {
  /** EN: Net commission value: the sum of the lines' net values. ES: `ValComNeto` — Valor neto de las comisiones: suma de los valores netos de las líneas. */
  readonly netValue?: number
  /** EN: Exempt commission value: the sum of the lines' exempt values. ES: `ValComExe` — Valor exento de las comisiones: suma de los valores exentos de las líneas. */
  readonly exemptValue?: number
  /** EN: VAT on commissions: the VAT rate by the net commission value, rounded once, or the sum of the lines' VAT values when a line states its own. ES: `ValComIVA` — IVA de las comisiones: la tasa de IVA por el valor neto de las comisiones, redondeado una vez, o la suma del IVA de las líneas cuando una línea declara el suyo. */
  readonly vatValue?: number
}

/**
 * EN: Document totals (`Totales`). Integer pesos, except on an export document: there only the exempt amount and the
 * total are written, in the document's currency with up to four decimals.
 * ES: `Totales` — Totales del documento. Enteros en pesos, salvo en un documento de exportación: ahí solo se escriben el
 * monto exento y el total, en la moneda del documento con hasta cuatro decimales.
 */
export type Totals = {
  /** EN: Net amount: VAT-affected lines before tax; omitted when 0, and negative only on a settlement invoice (43). ES: `MntNeto` — Monto neto: líneas afectas sin IVA; se omite si es 0, y es negativo solo en una liquidación factura (43). */
  readonly netAmount?: number
  /** EN: Exempt amount (`IndExe=1` lines); negative only on a settlement invoice (43), and on an export document every line but the non-billable ones, with up to four decimals. ES: `MntExe` — Monto exento (líneas con `IndExe=1`); negativo solo en una liquidación factura (43), y en un documento de exportación toda línea salvo las no facturables, con hasta cuatro decimales. */
  readonly exemptAmount?: number
  /** EN: Base of the slaughter of meat (Formato DTE 2.5, field 109, "Monto informado"), the base on which the advance VAT on the slaughter of meat, code 17, is worked out on a 33, 52, 56 or 61 (field 117 b: "Tasa * Monto base faenamiento"); it moves no other amount. A whole number of 18 digits at most, from zero up, written as given, where a given zero is none and no `MntBase` is written. Written on the types whose root, `Documento`, declares it: on a 33, 52, 56 or 61, and on an exempt invoice (34) or a purchase invoice (46), where the format marks it 0, written and told in `Document.warnings` (`excludedByFormat`); refused on a receipt, a settlement invoice and an export document. ES: `MntBase` — Monto base faenamiento carne (Formato DTE 2.5, campo 109, "Monto informado"), la base sobre la que se calcula el IVA anticipado faenamiento carne, código 17, en un 33, 52, 56 o 61 (campo 117 b: "Tasa * Monto base faenamiento"); no mueve ningún otro monto. Un entero de hasta 18 dígitos, desde cero, escrito tal como viene, donde uno entregado en cero no cuenta y no se escribe `MntBase`. Se escribe en los tipos cuya raíz, `Documento`, lo declara: en un 33, 52, 56 o 61, y en una factura exenta (34) o una factura de compra (46), donde el formato lo marca 0, se escribe y se informa en `Document.warnings` (`excludedByFormat`); se rechaza en una boleta, una liquidación factura y un documento de exportación. */
  readonly slaughterBase?: number
  /** EN: Base of the margins of trade (Formato DTE 2.5, field 110, "Monto informado"), the base of the VAT on a trading margin, codes 14 and 50, whose amount no field of the format works out from it; it moves no amount. In everything else, as `slaughterBase`. ES: `MntMargenCom` — Monto base de márgenes de comercialización (Formato DTE 2.5, campo 110, "Monto informado"), la base del IVA de margen de comercialización, códigos 14 y 50, cuyo monto ningún campo del formato calcula desde ella; no mueve ningún monto. En todo lo demás, como `slaughterBase`. */
  readonly marginBase?: number
  /** EN: VAT rate percent (19), a number from 0.01 to 999.99 with two decimals at most; never on receipts, where it is refused. ES: `TasaIVA` — Tasa de IVA (19), un número de 0,01 a 999,99 con dos decimales a lo más; nunca en boletas, donde se rechaza. */
  readonly vatRate?: number
  /** EN: VAT amount. ES: `IVA` — Monto del IVA. */
  readonly vatAmount?: number
  /** EN: Own VAT, the part of the VAT that is the issuer's when it sells on behalf of a principal (Formato DTE 2.5, field 113): a whole number of 18 digits at most, below zero only on a settlement invoice (43). With the third-party VAT it adds up to the VAT, and totals given by hand where the two do not are listed in `warnings` (`vatSplit`). `splitVat` works both out on a settlement invoice. Refused on a receipt and on an export document. ES: `IVAProp` — IVA propio, la parte del IVA que es del emisor cuando vende por cuenta de un mandante (Formato DTE 2.5, campo 113): un entero de hasta 18 dígitos, negativo solo en una liquidación factura (43). Con el IVA de terceros suma el IVA, y los totales entregados a mano donde los dos no lo suman se informan en `warnings` (`vatSplit`). `splitVat` calcula ambos en una liquidación factura. Se rechaza en una boleta y en un documento de exportación. */
  readonly ownVatAmount?: number
  /** EN: Third-party VAT, the part of the VAT that is the principal's (Formato DTE 2.5, field 114); in everything else, as the own VAT. ES: `IVATerc` — IVA de terceros, la parte del IVA que es del mandante (Formato DTE 2.5, campo 114); en todo lo demás, como el IVA propio. */
  readonly thirdPartyVatAmount?: number
  /** EN: Additional taxes and withholdings, at most 20, as the schema declares; refused on a receipt. ES: `ImptoReten` — Impuestos adicionales y retenciones, 20 como máximo, como declara el esquema; se rechazan en una boleta. */
  readonly withholdings?: readonly Withholding[]
  /** EN: VAT not withheld: the VAT less the VAT withheld by product (Formato DTE 2.5, field 118), on a purchase invoice (46) that withholds part of the VAT and on the notes that reference one (56, 61); a whole number above zero of at most 18 digits, where a given zero is none and no `IVANoRet` is written; refused on any other type. `calculateTotals` works it out as the VAT less every withholding of a purchase, where there is one and that is above zero; given by hand it is written as given, and one that is not that is listed in `warnings` (`vatNotWithheld`), save none where every withholding is zero. ES: `IVANoRet` — IVA no retenido: el IVA menos el IVA retenido por producto (Formato DTE 2.5, campo 118), en una factura de compra (46) que retiene parte del IVA y en las notas que referencian una (56, 61); un entero mayor que cero de hasta 18 dígitos, donde uno entregado en cero no cuenta y no se escribe `IVANoRet`; se rechaza en cualquier otro tipo. `calculateTotals` lo calcula como el IVA menos toda retención de una compra, donde hay una y eso es mayor que cero; entregado a mano se escribe tal como viene, y uno que no es eso se informa en `warnings` (`vatNotWithheld`), salvo ninguno donde toda retención es cero. */
  readonly vatNotWithheld?: number
  /** EN: Special credit of construction companies (article 21 of Decreto Ley N° 910 of 1975; Formato DTE 2.5, field 119), which "se resta al IVA general" and so is taken off the total (field 124). The issuer works it out: the factor of the law has been 0.65 of the VAT, and 0.325 and 0.1625 by the date of the contract and of the works since Ley N° 21.420, under a cap per dwelling, so it is taken as given. A whole number of 18 digits at most, from zero up, where a given zero is none and no `CredEC` is written. One above the most a rounding of 65 % of the VAT gives, the ceiling of field 119 and of the SII's guide for an operation subject to VAT, is told in `Document.warnings` (`creditFromVat`). The law also gives a credit on a sale exempt under article 12, letter F, of the VAT law, a share of its value (the SII's Circular N° 37 of 2023, 1.2.2), which a document cannot tell from another and which, written beside little or no VAT, is told too; whether that credit is written in `CredEC` at all has not been seen. The credit is not held to the issue date: the same circular has it eliminated from January 1, 2027, save for those who met its requirements before, and nothing here checks it. Only on a 33, 52, 56 or 61, the types the format gives it to, and refused on any other unless it is zero, a value that is not a number included. ES: `CredEC` — Crédito especial de empresas constructoras (artículo 21 del Decreto Ley N° 910 de 1975; Formato DTE 2.5, campo 119), que "se resta al IVA general" y así se resta del total (campo 124). Lo calcula el emisor: el factor de la ley ha sido 0,65 del IVA, y 0,325 y 0,1625 según la fecha del contrato y de las obras desde la Ley N° 21.420, con un tope por vivienda, así que se toma tal como viene. Un entero de hasta 18 dígitos, desde cero, donde uno entregado en cero no cuenta y no se escribe `CredEC`. Uno mayor que lo más que da un redondeo del 65 % del IVA, el tope del campo 119 y de la guía del SII para una operación afecta a IVA, se informa en `Document.warnings` (`creditFromVat`). La ley da también un crédito en una venta exenta por la letra F del artículo 12 de la ley del IVA, una parte de su valor (Circular N° 37 de 2023 del SII, 1.2.2), que un documento no distingue de otro y que, escrito junto a poco o ningún IVA, también se informa; si ese crédito se escribe en `CredEC` no se ha visto. El crédito no se compara con la fecha de emisión: la misma circular lo elimina desde el 1 de enero de 2027, salvo para quienes cumplieron antes sus requisitos, y aquí nada lo revisa. Solo en un 33, 52, 56 o 61, los tipos a los que lo da el formato, y se rechaza en cualquier otro salvo que sea cero, también un valor que no es número. */
  readonly constructionCredit?: number
  /** EN: Deposit guarantee for containers or packaging: the sum of the lines with `IndExe` 3 (Formato DTE 2.5, field 120), added to the total; only on a 33, 34, 56 or 61, the types the format gives it to, and refused on any other unless it is zero, a value that is not a number included; a given zero is none, and no `GrntDep` is written. ES: `GrntDep` — Garantía por depósito de envases o embalajes: la suma de las líneas con `IndExe` 3 (Formato DTE 2.5, campo 120), que se suma al total; solo en un 33, 34, 56 o 61, los tipos a los que la da el formato, y se rechaza en cualquier otro salvo que sea cero, también un valor que no es número; una entregada en cero no cuenta, y no se escribe `GrntDep`. */
  readonly depositGuarantee?: number
  /** EN: Totals of the commission and other charge lines; refused on a receipt. ES: `Comisiones` — Totales de las líneas de comisiones y otros cargos; se rechazan en una boleta. */
  readonly commissions?: CommissionTotals
  /** EN: Document total: net + VAT + exempt (VAT excluded when withheld) + the deposit guarantee + the additional, specific and advance taxes and the VAT on a margin, less the other withholdings, the special credit of construction companies and the commissions and other charges (Formato DTE 2.5, field 124); zero or negative only on a settlement invoice (43), and on an export document the exempt amount, or zero without payment. `createDocument` refuses one that does not add up, unless the totals carry a withholding the table of codes gives a sale (46, 53) or a code it does not describe. ES: `MntTotal` — Monto total: neto + IVA + exento (sin IVA si está retenido) + la garantía por depósito de envases + los impuestos adicionales, específicos y anticipados y el IVA de margen, menos las demás retenciones, el crédito especial de empresas constructoras y las comisiones y otros cargos (Formato DTE 2.5, campo 124); cero o negativo solo en una liquidación factura (43), y en un documento de exportación el monto exento, o cero sin pago. `createDocument` rechaza uno que no cuadra, salvo que los totales traigan una retención que la tabla de códigos da a una venta (46, 53) o un código que no describe. */
  readonly totalAmount: number
  /** EN: Non-billable amount: the lines with `IndExe` 2 less the lines with `IndExe` 6 (Formato DTE 2.5, field 125), so it may be negative; refused on a settlement invoice (43), whose root has no `MontoNF`. ES: `MontoNF` — Monto no facturable: las líneas con `IndExe` 2 menos las líneas con `IndExe` 6 (Formato DTE 2.5, campo 125), así que puede ser negativo; se rechaza en una liquidación factura (43), cuya raíz no tiene `MontoNF`. */
  readonly nonBillableAmount?: number
  /** EN: Period amount, written as given: the SII defines it as the total plus the non-billable amount, and `createDocument` refuses any other; on a receipt its tag is `TotalPeriodo`. ES: `MontoPeriodo` (`TotalPeriodo` en boletas) — Monto del período, escrito tal como viene: el SII lo define como el monto total más el monto no facturable, y `createDocument` rechaza cualquier otro; en una boleta su etiqueta es `TotalPeriodo`. */
  readonly periodAmount?: number
  /** EN: Previous balance. ES: `SaldoAnterior` — Saldo anterior. */
  readonly previousBalance?: number
  /** EN: Amount due. ES: `VlrPagar` — Valor a pagar. */
  readonly amountDue?: number
}

/**
 * EN: Reference to another document as the caller provides it (`Referencia`).
 * ES: `Referencia` — Referencia a otro documento tal como la entrega el llamador.
 */
export type ReferenceInput = {
  /** EN: Referenced document type, or `'SET'` for certification test sets. ES: `TpoDocRef` — Tipo del documento referenciado, o `'SET'` en los sets de certificación. */
  readonly documentType: number | 'SET'
  /** EN: Referenced folio. ES: `FolioRef` — Folio del documento referenciado. */
  readonly folio: number | string
  /** EN: Referenced document date YYYY-MM-DD. ES: `FchRef` — Fecha del documento referenciado, AAAA-MM-DD. */
  readonly date: string
  /** EN: Reference code (1 cancels, 2 corrects text, 3 corrects amounts). A credit note (61, 112) with code 1 or 2, and a debit note (56, 111) with code 1, have a single document reference (Formato DTE 2.5, the `CodRef` row): another one, unless it is a `SET` reference, is refused with `INVALID_OPTION`. ES: `CodRef` — Código de referencia (1 anula, 2 corrige texto, 3 corrige montos). Una nota de crédito (61, 112) con código 1 o 2, y una nota de débito (56, 111) con código 1, tienen un único documento de referencia (Formato DTE 2.5, fila de `CodRef`): otra, salvo una referencia `SET`, se rechaza con `INVALID_OPTION`. */
  readonly code?: ReferenceCode
  /** EN: Reason (max 90). ES: `RazonRef` — Razón de la referencia, máximo 90. */
  readonly reason?: string
  /** EN: Global reference (`IndGlobal=1`), whose `folio` is 0 (Formato DTE 2.5, field 4 of the references): one with another folio is built and listed in `Document.warnings`. ES: `IndGlobal` — Referencia global, cuyo `folio` es 0 (Formato DTE 2.5, campo 4 de las referencias): una con otro folio se construye y se informa en `Document.warnings`. */
  readonly global?: boolean
  /** EN: RUT of another issuer; refused on a settlement invoice (43). ES: `RUTOtr` — RUT de otro contribuyente; se rechaza en una liquidación factura (43). */
  readonly otherRut?: string
  /** EN: Additional code of the other issuer for free use (max 20); an export document's alone, and refused on any other type. ES: `IdAdicOtr` — Código adicional del otro contribuyente, de uso libre, máximo 20; solo de un documento de exportación, y se rechaza en cualquier otro tipo. */
  readonly otherAdditionalId?: string
}

/**
 * EN: Normalized reference.
 * ES: `Referencia` — Referencia normalizada.
 */
export type Reference = {
  /** EN: 1-based line number. ES: `NroLinRef` — Número de línea, desde 1. */
  readonly lineNumber: number
  /** EN: Referenced document type or `'SET'`. ES: `TpoDocRef` — Tipo del documento referenciado o `'SET'`. */
  readonly documentType: number | 'SET'
  /** EN: Global reference. ES: `IndGlobal` — Referencia global. */
  readonly global?: true
  /** EN: Referenced folio. ES: `FolioRef` — Folio referenciado. */
  readonly folio: string
  /** EN: RUT of another issuer. ES: `RUTOtr` — RUT de otro contribuyente. */
  readonly otherRut?: SiiRut
  /** EN: Additional code of the other issuer (export documents). ES: `IdAdicOtr` — Código adicional del otro contribuyente (documentos de exportación). */
  readonly otherAdditionalId?: string
  /** EN: Referenced document date. ES: `FchRef` — Fecha del documento referenciado. */
  readonly date: string
  /** EN: Reference code. ES: `CodRef` — Código de referencia. */
  readonly code?: ReferenceCode
  /** EN: Reason. ES: `RazonRef` — Razón. */
  readonly reason?: string
}

/**
 * EN: Reference on a receipt (39, 41) as the caller provides it. The receipts schema gives `Referencia` its own
 * shape: no date, and a code that is the company's own text.
 * ES: `Referencia` de una boleta (39, 41) tal como la entrega el llamador. El esquema de boletas le da a `Referencia`
 * su propia forma: sin fecha, y con un código que es texto propio de la empresa.
 */
export type ReceiptReferenceInput = {
  /** EN: The company's own reference code (max 18); `SET` in the certification test set. ES: `CodRef` — Código interno del tipo de referencia, máximo 18; `SET` en el set de pruebas de certificación. */
  readonly code?: string
  /** EN: Reason (max 90). ES: `RazonRef` — Razón de la referencia, máximo 90. */
  readonly reason?: string
  /** EN: Referenced document type (max 3). ES: `TpoDocRef` — Tipo del documento referenciado, máximo 3. */
  readonly documentType?: number | string
  /** EN: Referenced folio (max 18). ES: `FolioRef` — Folio del documento referenciado, máximo 18. */
  readonly folio?: number | string
}

/**
 * EN: Normalized reference of a receipt.
 * ES: `Referencia` de una boleta, normalizada.
 */
export type ReceiptReference = {
  /** EN: 1-based line number. ES: `NroLinRef` — Número de línea, desde 1. */
  readonly lineNumber: number
  /** EN: Referenced document type. ES: `TpoDocRef` — Tipo del documento referenciado. */
  readonly documentType?: string
  /** EN: Referenced folio. ES: `FolioRef` — Folio referenciado. */
  readonly folio?: string
  /** EN: The company's own reference code. ES: `CodRef` — Código interno del tipo de referencia. */
  readonly code?: string
  /** EN: Reason. ES: `RazonRef` — Razón. */
  readonly reason?: string
}

/**
 * EN: Global discount or surcharge as the caller provides it (`DscRcgGlobal`).
 * ES: `DscRcgGlobal` — Descuento o recargo global tal como lo entrega el llamador.
 */
export type GlobalAdjustmentInput = {
  /** EN: `discount` (D) or `surcharge` (R). ES: `TpoMov` — `discount` (D, descuento) o `surcharge` (R, recargo). */
  readonly kind: 'discount' | 'surcharge'
  /** EN: `percent` (%) or `amount` ($). ES: `TpoValor` — `percent` (%) o `amount` ($). */
  readonly valueType: 'percent' | 'amount'
  /** EN: Value in the unit of `valueType`, rounded to two decimals. ES: `ValorDR` — Valor en la unidad de `valueType`, redondeado a dos decimales. */
  readonly value: number
  /** EN: Description (max 45). ES: `GlosaDR` — Glosa, máximo 45. */
  readonly description?: string
  /** EN: Applies to exempt (1) or non-billable (2) amounts instead of affected ones. ES: `IndExeDR` — Aplica a montos exentos (1) o no facturables (2) en vez de afectos. */
  readonly exemptIndicator?: 1 | 2
}

/**
 * EN: Normalized global adjustment.
 * ES: `DscRcgGlobal` — Descuento o recargo global normalizado.
 */
export type GlobalAdjustment = GlobalAdjustmentInput & {
  /** EN: 1-based line number. ES: `NroLinDR` — Número de línea, desde 1. */
  readonly lineNumber: number
  /** EN: The value in Chilean pesos of an adjustment given as an amount, on an export document that brings its exchange rate: `convertToPesos` of the value (Formato DTE 2.5, field 6 of the global discounts and surcharges, required on the three export documents). Absent on an adjustment in percent and on any other type. ES: `ValorDROtrMnda` — El valor en pesos chilenos de un ajuste dado como monto, en un documento de exportación que trae su tipo de cambio: el `convertToPesos` del valor (Formato DTE 2.5, campo 6 de los descuentos y recargos globales, obligatorio en los tres documentos de exportación). Ausente en un ajuste en porcentaje y en cualquier otro tipo. */
  readonly otherCurrencyValue?: number
}

/**
 * EN: Commission or other charge line (`Comisiones`): of a settlement invoice (43), or of a purchase invoice (46) and
 * the notes that correct one. The schema admits 20 of them.
 * ES: `Comisiones` — Línea de comisión u otro cargo: de una liquidación factura (43), o de una factura de compra (46) y
 * las notas que la corrigen. El esquema admite 20.
 */
export type CommissionLine = {
  /** EN: 1-based line number. ES: `NroLinCom` — Número de línea, desde 1. */
  readonly lineNumber: number
  /** EN: `commission` (C) or `otherCharge` (O). ES: `TipoMovim` — `commission` (C, comisión) u `otherCharge` (O, otro cargo). */
  readonly kind: 'commission' | 'otherCharge'
  /** EN: Description (max 60). ES: `Glosa` — Glosa, máximo 60. */
  readonly description: string
  /** EN: Commission rate percent, above zero and up to 999.99, rounded to two decimals; one of zero is left out. ES: `TasaComision` — Tasa de la comisión en porcentaje, mayor que cero y hasta 999,99, redondeada a dos decimales; una de cero se omite. */
  readonly rate?: number
  /** EN: Net value; zero when the charge is exempt, and negative only on a settlement invoice. ES: `ValComNeto` — Valor neto; cero si el cargo es exento, y negativo solo en una liquidación factura. */
  readonly netValue: number
  /** EN: Exempt value; zero when the charge is taxed, and negative only on a settlement invoice. ES: `ValComExe` — Valor exento; cero si el cargo es afecto, y negativo solo en una liquidación factura. */
  readonly exemptValue: number
  /** EN: VAT value: the caller's or, without one, the net value by the VAT rate, rounded and left out when zero. ES: `ValComIVA` — IVA de la comisión: el que entrega el llamador o, si falta, el valor neto por la tasa de IVA, redondeado y omitido si es cero. */
  readonly vatValue?: number
}

/**
 * EN: Commission line as the caller provides it. The schema asks every line for a net and an exempt value: it needs
 * at least one of them, and the one it lacks is written as zero.
 * ES: Línea de comisión tal como la entrega el llamador. El esquema exige a cada línea un valor neto y uno exento: debe
 * traer al menos uno, y el que falta se escribe en cero.
 */
export type CommissionLineInput = Omit<CommissionLine, 'lineNumber' | 'netValue' | 'exemptValue'> & {
  /** EN: Net value; zero when only the exempt value is given. ES: `ValComNeto` — Valor neto; cero si solo viene el valor exento. */
  readonly netValue?: number
  /** EN: Exempt value; zero when only the net value is given. ES: `ValComExe` — Valor exento; cero si solo viene el valor neto. */
  readonly exemptValue?: number
}

/**
 * EN: Driver of the transport (`Chofer`).
 * ES: `Chofer` — Conductor del transporte.
 */
export type Driver = {
  /** EN: Driver RUT. ES: `RUTChofer` — RUT del chofer. */
  readonly rut: SiiRut
  /** EN: Driver name (max 30). ES: `NombreChofer` — Nombre del chofer, máximo 30. */
  readonly name: string
}

/**
 * EN: One kind of package of the customs area (`TipoBultos`). Every field is optional in the schema; Formato DTE 2.5
 * (fields 99 to 101) uses the container id, the seal and its issuer only when the package is a container. It is read as
 * an object whose tag, as `Object.prototype.toString` gives it, is `Object`: a literal, an object made by a class of the
 * caller's or one with no prototype. Anything else is refused: `null`, a list, a text, a number, a boolean, a function
 * and every other built-in object, a date, a `String`, `Number` or `Boolean` object, a map, a set, a pattern, an error
 * or a promise among them; so is a hole in the list of package types.
 * ES: `TipoBultos` — Un tipo de bulto del área aduanera. El esquema deja opcional cada campo; el Formato DTE 2.5
 * (campos 99 a 101) usa el id del contenedor, el sello y su emisor solo cuando el bulto es un contenedor. Se lee como un
 * objeto cuya etiqueta, la que da `Object.prototype.toString`, es `Object`: un literal, un objeto hecho por una clase
 * del llamador o uno sin prototipo. Todo lo demás se rechaza: `null`, una lista, un texto, un número, un booleano, una
 * función y todo otro objeto incorporado, entre ellos una fecha, un objeto `String`, `Number` o `Boolean`, un mapa, un
 * conjunto, un patrón, un error o una promesa; también un hueco en la lista de tipos de bultos.
 */
export type PackageType = {
  /** EN: Package type code, by the customs service's table of package types (1 to 999). ES: `CodTpoBultos` — Código del tipo de bulto, según la tabla de tipos de bultos de Aduana, de 1 a 999. */
  readonly code?: number
  /** EN: Number of packages of this type (1 to 9999999999). ES: `CantBultos` — Cantidad de bultos de este tipo, de 1 a 9999999999. */
  readonly count?: number
  /** EN: Marks of the packages (max 255); required on an export invoice (110) and a dispatch guide (52) for a package that is not a container (codes 73 to 76, and 78). ES: `Marcas` — Identificación de marcas, máximo 255; obligatorias en una factura de exportación (110) y en una guía de despacho (52) para un bulto que no es un contenedor (códigos 73 a 76, y 78). */
  readonly marks?: string
  /** EN: Container id, with its dash and check digit (max 25). ES: `IdContainer` — Id del contenedor, con guion y dígito verificador, máximo 25. */
  readonly containerId?: string
  /** EN: Seal of the container, with its check digit (max 20). ES: `Sello` — Sello del contenedor, con dígito verificador, máximo 20. */
  readonly seal?: string
  /** EN: Name of the issuer of the seal (max 70). ES: `EmisorSello` — Nombre del emisor del sello, máximo 70. */
  readonly sealIssuer?: string
}

/**
 * EN: The customs area (`Transporte/Aduana`) of an export document or a dispatch guide (52), which `Documento` declares
 * as `Exportaciones` does. On an invoice, an exempt invoice, a purchase invoice, a debit note or a credit note (33, 34,
 * 46, 56, 61), where Formato DTE 2.5 marks the sub-area 0 and `Documento` declares it, it is written and told in
 * `warnings` (`excludedByFormat`); it is refused on a receipt and a settlement invoice (43). The codes are those of the
 * customs service's tables, which `createDocument` does not check: `unknownCustomsCodes` of `dte-sdk/catalogs` lists
 * the ones no table has. The schema declares every field optional; `createDocument` asks for what Formato DTE 2.5 asks:
 * on every type, the total of packages with the package types; on an export invoice (110), the receiver's country and,
 * unless the service indicator says otherwise, the sale modality, the sale clause and its total and the transport
 * route; and on an export invoice and a dispatch guide, each weight with its unit and the marks of each package that is
 * not a container, the gross weight's unit on a guide whose transfer type is 8 or 9 alone (field 91: "En Guías:
 * obligatorio sólo para Indicador tipo traslado = 8 y 9"). What the format asks of such a guide and of no export
 * invoice, the ports, the gross weight and the total of packages, is not asked. A text of the area or of a package is
 * read as every text is, a number, a bigint or a boolean written as its text (`false` as `false`) and `null` as none,
 * and one that is an object, a list, a function or a symbol is refused. On a type of `Documento` (33, 34, 46, 52, 56,
 * 61) an area that would write no element of its own is none, neither written nor told, as a blank identifier is: one
 * given empty, or whose only values are texts that read as nothing (blank, quotes alone, `null`), an empty list of
 * packages, values left `undefined` or keys the area does not have; what is of another shape in it is refused first. A
 * 111 and a 112 write such an area as an empty `Aduana`, and a 110 asks it for its fields.
 * ES: `Aduana` (dentro de `Transporte`) — El área aduanera de un documento de exportación o de una guía de despacho
 * (52), que `Documento` declara como la declara `Exportaciones`. En una factura, una factura exenta, una factura de
 * compra, una nota de débito o una nota de crédito (33, 34, 46, 56, 61), donde el Formato DTE 2.5 marca 0 la sub-área y
 * `Documento` la declara, se escribe y se informa en `warnings` (`excludedByFormat`); se rechaza en una boleta y en una
 * liquidación-factura (43). Los códigos son los de las tablas de Aduana, que `createDocument` no revisa:
 * `unknownCustomsCodes` de `dte-sdk/catalogs` lista los que ninguna tabla tiene. El esquema declara opcional cada
 * campo; `createDocument` pide lo que pide el Formato DTE 2.5: en todo tipo, el total de bultos con los tipos de
 * bultos; en una factura de exportación (110), el país del receptor y, salvo que el indicador de servicio diga otra
 * cosa, la modalidad de venta, la cláusula de venta y su total y la vía de transporte; y en una factura de exportación
 * y en una guía de despacho, cada peso con su unidad y las marcas de cada bulto que no es un contenedor, la unidad del
 * peso bruto solo en una guía con tipo de traslado 8 o 9 (campo 91: "En Guías: obligatorio sólo para Indicador tipo
 * traslado = 8 y 9"). Lo que el formato pide a esa guía y a ninguna factura de exportación, los puertos, el peso bruto
 * y el total de bultos, no se pide. Un texto del área o de un bulto se lee como se lee todo texto, un número, un bigint
 * o un booleano escrito como su texto (`false` como `false`) y `null` como ninguno, y uno que es un objeto, una lista,
 * una función o un símbolo se rechaza. En un tipo de `Documento` (33, 34, 46, 52, 56, 61) un área que no escribiría
 * ningún elemento propio no se toma como entregada, ni se escribe ni se informa, como un identificador en blanco: una
 * entregada vacía, o cuyos únicos valores son textos que no dicen nada (en blanco, solo comillas, `null`), una lista
 * vacía de bultos, valores `undefined` o claves que el área no tiene; lo que en ella es de otra forma se rechaza antes.
 * Un 111 y un 112 escriben esa área como un `Aduana` vacío, y un 110 le pide sus campos.
 */
export type Customs = {
  /** EN: Sale modality code (1 to 99); required on an export invoice (110) unless its service indicator is 3, 4 or 5. ES: `CodModVenta` — Código de la modalidad de venta, de 1 a 99; obligatorio en una factura de exportación (110) salvo que su indicador de servicio sea 3, 4 o 5. */
  readonly saleModality?: number
  /** EN: Sale clause code, as the export declaration states it (1 to 99); required like the sale modality. ES: `CodClauVenta` — Código de la cláusula de venta, la que indica el DUS, de 1 a 99; obligatorio como la modalidad de venta. */
  readonly saleClause?: number
  /** EN: Total of the sale clause, rounded to two decimals; required like the sale modality. ES: `TotClauVenta` — Total de la cláusula de venta, redondeado a dos decimales; obligatorio como la modalidad de venta. */
  readonly saleClauseTotal?: number
  /** EN: Transport route code (1 to 99); required on an export invoice (110) unless its service indicator is 4. ES: `CodViaTransp` — Código de la vía de transporte, de 1 a 99; obligatorio en una factura de exportación (110) salvo que su indicador de servicio sea 4. */
  readonly transportRoute?: number
  /** EN: Name or identification of the means of transport (max 40). ES: `NombreTransp` — Nombre o identificación del medio de transporte, máximo 40. */
  readonly transportName?: string
  /** EN: RUT of the carrier company, or of the agency that represents a foreign one in Chile. ES: `RUTCiaTransp` — RUT de la compañía transportadora, o de la agencia que representa en Chile a una extranjera. */
  readonly carrierRut?: SiiRut
  /** EN: Name of the carrier company (max 40). ES: `NomCiaTransp` — Nombre de la compañía transportadora, máximo 40. */
  readonly carrierName?: string
  /** EN: Additional identifier of the carrier company for free use (max 20). ES: `IdAdicTransp` — Identificador adicional de la compañía transportadora, de uso libre, máximo 20. */
  readonly carrierAdditionalId?: string
  /** EN: Booking number of the operator (max 20). ES: `Booking` — Número de booking o reserva del operador, máximo 20. */
  readonly booking?: string
  /** EN: Operator code (max 20). ES: `Operador` — Código del operador, máximo 20. */
  readonly operator?: string
  /** EN: Port of loading code (1 to 9999). ES: `CodPtoEmbarque` — Código del puerto de embarque, de 1 a 9999. */
  readonly loadingPort?: number
  /** EN: Additional identifier of the port of loading for free use (max 20). ES: `IdAdicPtoEmb` — Identificador adicional del puerto de embarque, de uso libre, máximo 20. */
  readonly loadingPortAdditionalId?: string
  /** EN: Port of unloading code (1 to 9999). ES: `CodPtoDesemb` — Código del puerto de desembarque, de 1 a 9999. */
  readonly unloadingPort?: number
  /** EN: Additional identifier of the port of unloading for free use (max 20). ES: `IdAdicPtoDesemb` — Identificador adicional del puerto de desembarque, de uso libre, máximo 20. */
  readonly unloadingPortAdditionalId?: string
  /** EN: Tare, a whole number (1 to 9999999). ES: `Tara` — Tara, un número entero de 1 a 9999999. */
  readonly tare?: number
  /** EN: Unit of measure of the tare (1 to 99); required with the tare on an export invoice (110) and a dispatch guide (52). ES: `CodUnidMedTara` — Unidad de medida de la tara, de 1 a 99; obligatoria con la tara en una factura de exportación (110) y en una guía de despacho (52). */
  readonly tareUnit?: number
  /** EN: Total gross weight, rounded to two decimals, eight digits before the point. ES: `PesoBruto` — Total peso bruto, redondeado a dos decimales, ocho dígitos antes del punto. */
  readonly grossWeight?: number
  /** EN: Unit of the gross weight (1 to 99); required with the gross weight on an export invoice (110) and on a dispatch guide (52) whose transfer type is 8 or 9. ES: `CodUnidPesoBruto` — Unidad del peso bruto, de 1 a 99; obligatoria con el peso bruto en una factura de exportación (110) y en una guía de despacho (52) con tipo de traslado 8 o 9. */
  readonly grossWeightUnit?: number
  /** EN: Total net weight, rounded to two decimals, eight digits before the point. ES: `PesoNeto` — Total peso neto, redondeado a dos decimales, ocho dígitos antes del punto. */
  readonly netWeight?: number
  /** EN: Unit of the net weight (1 to 99); required with the net weight on an export invoice (110) and a dispatch guide (52). ES: `CodUnidPesoNeto` — Unidad del peso neto, de 1 a 99; obligatoria con el peso neto en una factura de exportación (110) y en una guía de despacho (52). */
  readonly netWeightUnit?: number
  /** EN: Total number of items of the document. ES: `TotItems` — Total de ítems del documento. */
  readonly totalItems?: number
  /** EN: Total number of packages; required when `packages` are given. ES: `TotBultos` — Cantidad total de bultos; obligatoria cuando vienen `packages`. */
  readonly totalPackages?: number
  /** EN: The kinds of packages, a list of at most 10; anything but a list, `null` included, is refused. ES: `TipoBultos` — Los tipos de bultos, una lista de 10 como máximo; lo que no sea una lista, `null` incluido, se rechaza. */
  readonly packages?: readonly PackageType[]
  /** EN: Freight in the document's currency, above zero, rounded to four decimals; informative, it is not added to the total. ES: `MntFlete` — Monto del flete en la moneda de venta, mayor que cero, redondeado a cuatro decimales; informativo, no se suma al total. */
  readonly freight?: number
  /** EN: Insurance in the document's currency, above zero, rounded to four decimals; informative, it is not added to the total. ES: `MntSeguro` — Monto del seguro en la moneda de venta, mayor que cero, redondeado a cuatro decimales; informativo, no se suma al total. */
  readonly insurance?: number
  /** EN: Country of the foreign receiver, by the customs service's table of countries (1 to 999); required on an export invoice (110). ES: `CodPaisRecep` — Código del país del receptor extranjero, según la tabla de países de Aduana, de 1 a 999; obligatorio en una factura de exportación (110). */
  readonly receiverCountry?: number
  /** EN: Country of destination, by the same table (1 to 999). ES: `CodPaisDestin` — Código del país de destino, según la misma tabla, de 1 a 999. */
  readonly destinationCountry?: number
}

/**
 * EN: The customs area as the caller provides it: the carrier's RUT in any shape.
 * ES: El área aduanera tal como la entrega el llamador: el RUT de la compañía transportadora en cualquier forma.
 */
export type CustomsInput = Omit<Customs, 'carrierRut'> & { readonly carrierRut?: string }

/**
 * EN: Transport data of the goods a document moves (`Transporte`): a dispatch guide (52), or an invoice that moves
 * them, and of an export document; the customs area goes here too. The schema declares every field optional. Res. Ex. 144/2026 asks a document that moves goods for the
 * destination, the driver, the carrier, the plates and the departure date, lets what is unknown when issuing be
 * completed by a later guide, and makes the departure time optional.
 * ES: `Transporte` — Datos del transporte de los bienes que ampara el documento: una guía de despacho (52), o una
 * factura que los traslada, y de un documento de exportación; aquí va también el área aduanera. El esquema declara opcional cada campo. La Res. Ex. 144/2026 pide al documento que ampara
 * un traslado el destino, el chofer, el transportista, las patentes y la fecha de salida, deja completar con una guía
 * posterior lo que no se conoce al emitir, y hace opcional la hora de salida.
 */
export type Transport = {
  /** EN: License plate of the vehicle (max 8). ES: `Patente` — Patente del vehículo, máximo 8. */
  readonly licensePlate?: string
  /** EN: License plate of the trailer or semi-trailer (max 8). ES: `PatenteCarro` — Patente del carro, sea remolque o semirremolque, máximo 8. */
  readonly trailerLicensePlate?: string
  /** EN: Carrier RUT. ES: `RUTTrans` — RUT del transportista. */
  readonly carrierRut?: SiiRut
  /** EN: Driver. ES: `Chofer` — Chofer. */
  readonly driver?: Driver
  /** EN: Destination address (max 70). ES: `DirDest` — Dirección de destino, máximo 70. */
  readonly destinationAddress?: string
  /** EN: Destination commune (max 20). ES: `CmnaDest` — Comuna de destino, máximo 20. */
  readonly destinationCommune?: string
  /** EN: Destination city (max 20). ES: `CiudadDest` — Ciudad de destino, máximo 20. */
  readonly destinationCity?: string
  /** EN: Date the goods leave, `YYYY-MM-DD` from 2003-04-01 to 2050-12-31. ES: `FchSalida` — Fecha de salida, inicio efectivo del traslado, `AAAA-MM-DD` entre 2003-04-01 y 2050-12-31. */
  readonly departureDate?: string
  /** EN: Time the goods leave, `HH:MM:SS`. ES: `HraSalida` — Hora de salida, inicio del traslado, `HH:MM:SS`. */
  readonly departureTime?: string
  /** EN: Date the goods arrive, or are expected to on a transfer of more than one day, `YYYY-MM-DD` from 2003-04-01 to 2050-12-31. ES: `FchLlegada` — Fecha de llegada, o la estimada en un traslado de más de un día, `AAAA-MM-DD` entre 2003-04-01 y 2050-12-31. */
  readonly arrivalDate?: string
  /** EN: Customs area of an export document or a dispatch guide (52); written and told on an invoice, an exempt invoice, a purchase invoice, a debit note or a credit note (33, 34, 46, 56, 61), and refused on a receipt and a settlement invoice (43). ES: `Aduana` — Área aduanera de un documento de exportación o de una guía de despacho (52); se escribe y se informa en una factura, una factura exenta, una factura de compra, una nota de débito o una nota de crédito (33, 34, 46, 56, 61), y se rechaza en una boleta y en una liquidación-factura (43). */
  readonly customs?: Customs
}

/**
 * EN: Transport as the caller provides it: dates also as `DD-MM-YYYY` or `DD/MM/YYYY`, and the time also as `HH:MM`,
 * which is written with `:00`.
 * ES: Transporte tal como lo entrega el llamador: fechas también como `DD-MM-AAAA` o `DD/MM/AAAA`, y la hora también
 * como `HH:MM`, que se escribe con `:00`.
 */
export type TransportInput = Omit<Transport, 'carrierRut' | 'driver' | 'customs'> & {
  readonly carrierRut?: string
  readonly driver?: { readonly rut: string; readonly name: string }
  /** EN: Customs area, the carrier's RUT in any shape. It is read as an object whose tag, as `Object.prototype.toString` gives it, is `Object` (a literal, an object made by a class of the caller's, one with no prototype); anything else is refused, `null`, a list, a function, a date, a `String` object and a map among them. ES: `Aduana` — Área aduanera, con el RUT de la compañía transportadora en cualquier forma. Se lee como un objeto cuya etiqueta, la que da `Object.prototype.toString`, es `Object` (un literal, un objeto hecho por una clase del llamador, uno sin prototipo); todo lo demás se rechaza, entre ello `null`, una lista, una función, una fecha, un objeto `String` y un mapa. */
  readonly customs?: CustomsInput
}

/**
 * EN: The handling of the wood (`ManejoMadera`): the property roll of the origin of the wood and of its destination,
 * the CONAF management plan and the coordinates. Res. Ex. SII N° 75 of 2024 asks them, from November 1, 2024, of the
 * dispatch guides and invoices of whoever produces, carries, sells, stores or keeps logs of species that are not
 * native, from private land (resolutivos 1°, 2° and 7°). `DTE_v10.xsd` declares the block in `Documento` alone, after
 * the references, once a document; Formato DTE 2.5 gives it to an invoice (33) and a dispatch guide (52), "Datos
 * opcionales para indicar Georreferenciación", and marks it 0 on every other type (section I, pages 49 and 50). Whether
 * a document is one the resolution asks it of is the caller's to say: nothing here asks for it. The format marks none
 * of its fields to be printed.
 * ES: `ManejoMadera` — Datos de manejo de la madera: el rol predial del origen de la madera y de su destino, el plan de
 * manejo de CONAF y las coordenadas. La Res. Ex. SII N° 75 de 2024 los pide, desde el 1 de noviembre de 2024, a las
 * guías de despacho y facturas de quien produce, transporta, vende, almacena o acopia troncos o trozas de madera que no
 * sean de especies nativas, provenientes de terrenos privados (resolutivos 1°, 2° y 7°). `DTE_v10.xsd` declara el
 * bloque solo en `Documento`, después de las referencias, una vez por documento; el Formato DTE 2.5 lo da a una
 * factura (33) y a una guía de despacho (52), "Datos opcionales para indicar Georreferenciación", y lo marca 0 en todo
 * otro tipo (sección I, páginas 49 y 50). Si un documento es de los que la resolución alcanza lo dice el llamador: aquí
 * nada lo pide. El formato no marca ninguno de sus campos para ser impreso.
 */
export type WoodHandling = {
  /** EN: Code of the commune of the property roll the wood is first taken from, the SII's code the format links to ("Código Conara de la Comuna"): a whole number from 1 to 999999, the schema's `positiveInteger` of six digits. Required. ES: `ComunaRolOrigen` — Código de la comuna del rol predial de origen, del que se extrae originalmente la madera, el código del SII al que remite el formato ("Código Conara de la Comuna"): un entero de 1 a 999999, el `positiveInteger` de seis dígitos del esquema. Obligatorio. */
  readonly originCommune: number
  /** EN: Block of that property roll, 1 to 999999. Required. ES: `MnzRolOrigen` — Manzana del rol predial de origen, 1 a 999999. Obligatoria. */
  readonly originBlock: number
  /** EN: Number of the property of that roll, 1 to 999999. Required. ES: `PrdRolOrigen` — Número del predio del rol predial de origen, 1 a 999999. Obligatorio. */
  readonly originLot: number
  /** EN: Code of the commune of the property roll of the destination, 1 to 999999. Optional in the schema; the format marks it 1 on a 33 and a 52, and Res. Ex. 75 has the roll of destination written in the description of the item (resolutivo 2°). ES: `ComunaRolDestino` — Código de la comuna del rol predial de destino, 1 a 999999. Opcional en el esquema; el formato lo marca 1 en un 33 y un 52, y la Res. Ex. 75 hace escribir el rol de destino en la descripción del ítem (resolutivo 2°). */
  readonly destinationCommune?: number
  /** EN: Block of the property roll of the destination, 1 to 999999; optional, as `destinationCommune`. ES: `MnzRolDestino` — Manzana del rol predial de destino, 1 a 999999; opcional, como `destinationCommune`. */
  readonly destinationBlock?: number
  /** EN: Number of the property of the roll of the destination, 1 to 999999; optional, as `destinationCommune`. ES: `PrdRolDestino` — Número del predio del rol predial de destino, 1 a 999999; opcional, como `destinationCommune`. */
  readonly destinationLot?: number
  /** EN: Code of the CONAF management plan, the number of the CONAF resolution that authorises it (Res. Ex. 75, annex), at most 40 characters of any kind. Required: where the property needs no plan, the resolution asks the document to say so with "No tiene" (resolutivo 1°, number 5). ES: `CodPlanConaf` — Código del plan de manejo de CONAF, el número de la resolución de CONAF que lo autoriza (Res. Ex. 75, anexo), de hasta 40 caracteres de cualquier clase. Obligatorio: si el predio no requiere plan, la resolución pide dejar constancia con "No tiene" (resolutivo 1°, número 5). */
  readonly managementPlan: string
  /** EN: Code of the notice of the start of the felling works tied to the plan's resolution, at most 40 characters; optional (3 in the format). ES: `AvisoEjecucionFaena` — Código del aviso de inicio de ejecución de faena asociado a la resolución del plan, de hasta 40 caracteres; opcional (3 en el formato). */
  readonly executionNotice?: string
  /** EN: Latitude of the origin of the wood, as text of at most 30 characters, written as given once sanitized. Required. The sources give its notation: Res. Ex. 75, resolutivo 1°, number 1, "en formato Grados Decimales (DD) estándar WGS84 en su modalidad decimal", and its note 1, "Esto corresponde a grados sexagesimales en notación decimal"; Formato DTE 2.5, page 50, "en el estándar WGS84 en su modalidad decimal"; Decreto N° 48 of 2023, article 5, letter a), "en formato grados decimales (DD)"; and the resolution's annex writes `-33.44164`. One that, once sanitized, is not a decimal number written with a point, or is beyond 90 degrees either way, the range of the notation, which the sources name and do not spell out, is written and told in `Document.warnings` (`decimalDegrees`): one in degrees, minutes and seconds, whose marks sanitizing drops, among them. ES: `LatitudOrigenMadera` — Latitud del origen de la madera, como texto de hasta 30 caracteres, escrita tal como viene una vez sanitizada. Obligatoria. Las fuentes dan su notación: la Res. Ex. 75, resolutivo 1°, número 1, "en formato Grados Decimales (DD) estándar WGS84 en su modalidad decimal", y su nota 1, "Esto corresponde a grados sexagesimales en notación decimal"; el Formato DTE 2.5, página 50, "en el estándar WGS84 en su modalidad decimal"; el Decreto N° 48 de 2023, artículo 5, letra a), "en formato grados decimales (DD)"; y el anexo de la resolución escribe `-33.44164`. Una que, una vez sanitizada, no es un número decimal escrito con punto, o pasa los 90 grados a cada lado, el rango de la notación, que las fuentes nombran y no detallan, se escribe y se informa en `Document.warnings` (`decimalDegrees`): entre ellas una en grados, minutos y segundos, cuyas marcas la sanitización quita. */
  readonly originLatitude: string
  /** EN: Longitude of the origin of the wood, as the latitude, with a range of 180 degrees either way (Res. Ex. 75, annex: `-70.65397`). Required. ES: `LongitudOrigenMadera` — Longitud del origen de la madera, como la latitud, con un rango de 180 grados a cada lado (Res. Ex. 75, anexo: `-70.65397`). Obligatoria. */
  readonly originLongitude: string
  /** EN: Latitude of the destination of the wood, as the latitude of its origin; optional in the schema, 1 in the format on a 33 and a 52. ES: `LatitudDestinoMadera` — Latitud del destino de la madera, como la del origen; opcional en el esquema, 1 en el formato en un 33 y un 52. */
  readonly destinationLatitude?: string
  /** EN: Longitude of the destination of the wood, as the longitude of its origin; optional, as `destinationLatitude`. ES: `LongitudDestinoMadera` — Longitud del destino de la madera, como la longitud del origen; opcional, como `destinationLatitude`. */
  readonly destinationLongitude?: string
  /** EN: Code of the reference system of the coordinates: 1, WGS84, the one code the format gives; the schema takes a whole number from 1 to 9. Required. ES: `SistemareferenciaMadera` — Código del sistema de referencia de las coordenadas: 1, WGS84, el único código que da el formato; el esquema admite un entero de 1 a 9. Obligatorio. */
  readonly referenceSystem: number
}

/**
 * EN: A payment installment (`MntPagos`).
 * ES: `MntPagos` — Una cuota de pago.
 */
export type Payment = {
  /** EN: Payment date. ES: `FchPago` — Fecha de pago. */
  readonly date: string
  /** EN: Payment amount. ES: `MntPago` — Monto del pago. */
  readonly amount: number
  /** EN: Note (max 40). ES: `GlosaPagos` — Glosa, máximo 40. */
  readonly note?: string
}

/**
 * EN: Optional `IdDoc` fields. Only the ones you set are emitted, in schema order. A receipt (39, 41) declares five
 * of them, `serviceIndicator`, `netAmountsIndicator`, `billingPeriod`, `dueDate` and `paymentMedium`, and
 * `createDocument` refuses any other on it.
 * ES: Campos opcionales de `IdDoc`. Solo se emiten los que se fijan, en el orden del esquema. Una boleta (39, 41)
 * declara cinco, `serviceIndicator`, `netAmountsIndicator`, `billingPeriod`, `dueDate` y `paymentMedium`, y
 * `createDocument` rechaza en ella cualquier otro.
 */
export type HeaderOptions = {
  /** EN: Credit note that does not reduce the debit (`IndNoRebaja=1`). ES: `IndNoRebaja` — Nota de crédito sin derecho a descontar débito (1). */
  readonly noDebitReduction?: 1
  /** EN: Dispatch type. ES: `TipoDespacho` — Tipo de despacho (1-3). */
  readonly dispatchType?: DispatchType
  /** EN: Transfer reason, 1 to 9 as the schema admits; required on a dispatch guide (52), as Formato DTE 2.5 marks it (field 7), and `createDocument` refuses a guide without it (`MISSING_FIELD`) and any other value (`INVALID_OPTION`). ES: `IndTraslado` — Tipo de traslado, 1 a 9 como admite el esquema; obligatorio en una guía de despacho (52), como lo marca el Formato DTE 2.5 (campo 7), y `createDocument` rechaza una guía sin él (`MISSING_FIELD`) y cualquier otro valor (`INVALID_OPTION`). */
  readonly transferType?: TransferType
  /** EN: Print format: `N` normal, `T` ticket. ES: `TpoImpresion` — Formato de impresión: `N` normal, `T` ticket. */
  readonly printFormat?: 'N' | 'T'
  /** EN: Service indicator: 1 to 4, and on an export document 3 to 6 (`EXPORT_SERVICE_INDICATORS`), as each root admits. ES: `IndServicio` — Indicador de servicio: 1 a 4 (3 por defecto en boletas), y en un documento de exportación 3 a 6 (`EXPORT_SERVICE_INDICATORS`), como admite cada raíz. */
  readonly serviceIndicator?: ServiceIndicator | ExportServiceIndicator
  /** EN: Line amounts include VAT (`MntBruto=1`); set automatically with `pricesIncludeVat`. ES: `MntBruto` — Montos de las líneas con IVA incluido (1); se fija solo con `pricesIncludeVat`. */
  readonly grossAmounts?: 1
  /** EN: Purchase transaction type. ES: `TpoTranCompra` — Tipo de transacción de compra (1-7). */
  readonly purchaseTransactionType?: number
  /** EN: Sale transaction type. ES: `TpoTranVenta` — Tipo de transacción de venta (1-4). */
  readonly saleTransactionType?: number
  /** EN: Payment terms. ES: `FmaPago` — Forma de pago (1 contado, 2 crédito, 3 sin costo). */
  readonly paymentTerms?: PaymentTerms
  /** EN: Export payment terms, the code of the customs service's table of payment forms (1 to 99, in digits); on an export document 21, without payment, makes its total zero (Formato DTE 2.5, field 124). ES: `FmaPagExp` — Forma de pago de exportación, el código de la tabla de formas de pago de Aduana (1 a 99, en dígitos); en un documento de exportación el 21, sin pago, deja su total en cero (Formato DTE 2.5, campo 124). */
  readonly exportPaymentTerms?: string
  /** EN: Settlement date; required on an export invoice (110) paid in advance (`exportPaymentTerms` 32). ES: `FchCancel` — Fecha de cancelación; obligatoria en una factura de exportación (110) pagada por anticipado (`exportPaymentTerms` 32). */
  readonly settlementDate?: string
  /** EN: Settled amount. ES: `MntCancel` — Monto cancelado. */
  readonly settledAmount?: number
  /** EN: Outstanding balance. ES: `SaldoInsol` — Saldo insoluto. */
  readonly outstandingBalance?: number
  /** EN: Payment installments, at most 30. ES: `MntPagos` — Cuotas de pago, 30 como máximo. */
  readonly payments?: readonly Payment[]
  /** EN: Billing period. ES: `PeriodoDesde`/`PeriodoHasta` — Período de facturación. */
  readonly billingPeriod?: { readonly from: string; readonly to: string }
  /** EN: Payment medium: one of `PAYMENT_MEDIA` (Formato DTE 2.5, field 23 of the header), written as given. On a receipt (39, 41), one of the five of `RECEIPT_PAYMENT_MEDIA`, 1 to 5 (Formato Boletas Electrónicas 4.2, field 10 of the header), as its schema's `xs:positiveInteger` reads it: a text with white space around it, a `+` or leading zeros is taken (`' 01'` is 1), and so is the number 1 to 5 a caller without types may pass; each is written, and carried in the `Document`, as the plain digit, `'1'` to `'5'`. Anything else, an invoice's `EF`, `'0'`, `'6'`, `'1.0'` or an empty text among them, fails that schema and is refused. Required on a receipt, and printed, when its total is above 135 UF, which `ufValue` tells. ES: `MedioPago` — Medio de pago: uno de `PAYMENT_MEDIA` (Formato DTE 2.5, campo 23 del encabezado), escrito tal como viene. En una boleta (39, 41), uno de los cinco de `RECEIPT_PAYMENT_MEDIA`, 1 a 5 (Formato Boletas Electrónicas 4.2, campo 10 del encabezado), como lo lee el `xs:positiveInteger` de su esquema: se toma un texto con espacios alrededor, un `+` o ceros a la izquierda (`' 01'` es 1), y también el número 1 a 5 que puede entregar un llamador sin tipos; cada uno se escribe, y queda en el `Document`, como el dígito solo, `'1'` a `'5'`. Cualquier otro, el `EF` de una factura, `'0'`, `'6'`, `'1.0'` o un texto vacío entre ellos, no cumple ese esquema y se rechaza. Obligatorio en una boleta, y se imprime, cuando su monto total supera 135 UF, lo que informa `ufValue`. */
  readonly paymentMedium?: string
  /** EN: Payment account type. ES: `TpoCtaPago` — Tipo de cuenta de pago. */
  readonly paymentAccountType?: string
  /** EN: Payment account number. ES: `NumCtaPago` — Número de cuenta de pago. */
  readonly paymentAccountNumber?: string
  /** EN: Payment bank. ES: `BcoPago` — Banco de pago. */
  readonly paymentBank?: string
  /** EN: Payment terms code. ES: `TermPagoCdg` — Código de términos de pago. */
  readonly paymentTermsCode?: string
  /** EN: Payment terms note (max 100). ES: `TermPagoGlosa` — Glosa de términos de pago, máximo 100. */
  readonly paymentTermsNote?: string
  /** EN: Payment terms days. ES: `TermPagoDias` — Días de los términos de pago. */
  readonly paymentTermsDays?: number
  /** EN: Due date. ES: `FchVenc` — Fecha de vencimiento. */
  readonly dueDate?: string
  /** EN: Net amounts indicator of a receipt: 2 when its lines carry net amounts; set automatically on a receipt (39) issued without `pricesIncludeVat` whose totals carry a net amount, and refused on any other type, since only a receipt declares it. ES: `IndMntNeto` — Indicador de montos netos de una boleta: 2 cuando sus líneas traen montos netos; se fija solo en una boleta (39) emitida sin `pricesIncludeVat` cuyos totales traen monto neto, y se rechaza en cualquier otro tipo, porque solo la boleta lo declara. */
  readonly netAmountsIndicator?: 2
}

/**
 * EN: Informative subtotal (`SubTotInfo`).
 * ES: `SubTotInfo` — Subtotal informativo.
 */
export type SubtotalInfo = {
  /** EN: Subtotal number. ES: `NroSTI` — Número del subtotal. */
  readonly number: number
  /** EN: Description (max 40): required on every type but a receipt, whose schema leaves it optional. ES: `GlosaSTI` — Glosa, máximo 40: obligatoria en todo tipo salvo la boleta, cuyo esquema la deja opcional. */
  readonly description?: string
  /** EN: Print order. ES: `OrdenSTI` — Orden de impresión. */
  readonly order?: number
  /** EN: Net subtotal. ES: `SubTotNetoSTI` — Subtotal neto. */
  readonly netAmount?: number
  /** EN: VAT subtotal. ES: `SubTotIVASTI` — Subtotal IVA. */
  readonly vatAmount?: number
  /** EN: Additional taxes subtotal. ES: `SubTotAdicSTI` — Subtotal impuestos adicionales. */
  readonly additionalTaxAmount?: number
  /** EN: Exempt subtotal. ES: `SubTotExeSTI` — Subtotal exento. */
  readonly exemptAmount?: number
  /** EN: Subtotal value. ES: `ValSubtotSTI` — Valor del subtotal. */
  readonly totalAmount: number
  /** EN: Detail line numbers included. ES: `LineasDeta` — Líneas de detalle incluidas. */
  readonly lines?: readonly number[]
}

/**
 * EN: The totals of an export document in Chilean pesos (`OtraMoneda`), worked out from the exchange rate.
 * ES: `OtraMoneda` — Los totales de un documento de exportación en pesos chilenos, calculados desde el tipo de cambio.
 */
export type OtherCurrency = {
  /** EN: The other currency: `PESO CL`. ES: `TpoMoneda` — La otra moneda: `PESO CL`. */
  readonly currency: Currency
  /** EN: Exchange rate to pesos, rounded to four decimals. ES: `TpoCambio` — Tipo de cambio a pesos, redondeado a cuatro decimales. */
  readonly exchangeRate?: number
  /** EN: Exempt amount in pesos. ES: `MntExeOtrMnda` — Monto exento en pesos. */
  readonly exemptAmount?: number
  /** EN: Total in pesos. ES: `MntTotOtrMnda` — Monto total en pesos. */
  readonly totalAmount: number
}

/**
 * EN: Document header (`Encabezado`).
 * ES: `Encabezado` — Encabezado del documento.
 */
export type Header = {
  /** EN: Document type. ES: `TipoDTE` — Tipo de documento. */
  readonly type: DocumentType
  /** EN: Folio. ES: `Folio` — Folio. */
  readonly folio: number
  /** EN: Issue date YYYY-MM-DD. ES: `FchEmis` — Fecha de emisión AAAA-MM-DD. */
  readonly issueDate: string
  /** EN: Optional `IdDoc` fields. ES: Campos opcionales de `IdDoc`. */
  readonly options: HeaderOptions
  readonly issuer: Issuer
  /** EN: RUT of the principal on whose behalf the document is issued: `createDocument` writes it on a 33, 34, 46, 52, 56 or 61, the types of `Documento`, and `fromSiiDocument` fills it from any header that carries it. ES: `RUTMandante` — RUT del mandante, a cuenta de quien se emite el documento: `createDocument` lo escribe en un 33, 34, 46, 52, 56 o 61, los tipos de `Documento`, y `fromSiiDocument` lo llena desde cualquier encabezado que lo traiga. */
  readonly principalRut?: SiiRut
  readonly receiver: Receiver
  /** EN: RUT of whoever asked for the invoice in a sale to the public: `createDocument` writes it on a 33, 34, 46, 52, 56 or 61, the types of `Documento`, and `fromSiiDocument` fills it from any header that carries it. ES: `RUTSolicita` — RUT del solicitante de la factura en una venta al público: `createDocument` lo escribe en un 33, 34, 46, 52, 56 o 61, los tipos de `Documento`, y `fromSiiDocument` lo llena desde cualquier encabezado que lo traiga. */
  readonly requesterRut?: SiiRut
  /** EN: RUT of the provider of the software that issues a receipt (39, 41). ES: `RUTProvSW` — RUT del proveedor del software que emite una boleta (39, 41). */
  readonly softwareProviderRut?: SiiRut
  /** EN: Transport of the goods. ES: `Transporte` — Transporte de los bienes. */
  readonly transport?: Transport
  /** EN: Currency of an export document's amounts. ES: `TpoMoneda` (dentro de `Totales`) — Moneda de los montos de un documento de exportación. */
  readonly currency?: Currency
  readonly totals: Totals
  /** EN: Totals of an export document in pesos. ES: `OtraMoneda` — Totales de un documento de exportación en pesos. */
  readonly otherCurrency?: OtherCurrency
}

/**
 * EN: What `createDocument` builds and the SII may object to, and what the law asks of the issuer apart from the SII. Of the totals, what the SII accepts with an objection
 * (reparo), by the number of its validation in "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328": 10, a total of
 * zero on an invoice, an exempt invoice, a settlement invoice or a purchase invoice (33, 34, 43, 46), and 12, a net
 * amount of zero on an invoice, a settlement invoice or a purchase invoice (33, 43, 46), both in the purchase book of
 * the one who books it; 56, an invoice (33) whose net amount is not above zero. Of a line of an export document, a
 * percent written without its amount, by the field of the detail of Formato DTE 2.5 that asks a percent for its amount
 * ("Si va el descuento en %, debe ir el monto correspondiente"): the schema's element holds whole numbers only, so a
 * share with decimals has no amount to be written as, and the format leaves that amount optional on an export
 * document. And by the rule it goes against, what the SII's sources ask without making it a rejection, or field
 * behaviour shows: a global reference whose folio is not zero, an internal transfer to a receiver whose RUT is not the
 * issuer's, an export document without its totals in pesos, the RUT of the final consumer as the receiver of a document
 * that is not a receipt, a field the format marks 0 on the type of the document and its schema takes, a coordinate of
 * the wood that is not in decimal degrees, a line of a receipt without the kind of its item or the ticket the format
 * asks of it, a seat of a ticket to a show that is not a number, a tax whose rate
 * is not the table's or whose amount is not its rate by its lines, and, of totals the caller gave, a net or an exempt
 * amount that is not the one of the lines, a VAT that is not the net amount by the rate, an own VAT and a VAT of
 * third parties that together are not the VAT, and a VAT not withheld that is not what the withholdings leave of the
 * VAT; and, however the totals came, a special credit of construction
 * companies above 65 % of the VAT. And what the law asks of the issuer and no source says the SII rejects
 * or objects to: a receipt above 135 UF that does not name how it was paid or who paid it, for which Res. Ex. SII N° 44
 * of 2025 punishes the issuer.
 * ES: Lo que `createDocument` arma y el SII puede reparar, y lo que la ley pide al emisor aparte del SII. De los totales, lo que el SII acepta con reparo, por el
 * número de su validación en "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328": 10, un monto total en cero en una
 * factura, una factura exenta, una liquidación factura o una factura de compra (33, 34, 43, 46), y 12, un monto neto en
 * cero en una factura, una liquidación factura o una factura de compra (33, 43, 46), ambas en el libro de compras de
 * quien lo registra; 56, una factura (33) cuyo monto neto no es mayor que cero. De una línea de un documento de
 * exportación, un porcentaje escrito sin su monto, por el campo del detalle del Formato DTE 2.5 que le pide a un
 * porcentaje su monto ("Si va el descuento en %, debe ir el monto correspondiente"): el elemento del esquema admite
 * solo enteros, así que una parte con decimales no tiene monto con que escribirse, y el formato deja ese monto
 * opcional en un documento de exportación. Y por la regla contra la que va, lo que las fuentes del SII piden sin hacerlo
 * rechazo, o muestra la práctica: una referencia global cuyo folio no es cero, un traslado interno a un receptor cuyo
 * RUT no es el del emisor, un documento de exportación sin sus totales en pesos, el RUT del consumidor final como
 * receptor de un documento que no es boleta, un campo que el formato marca 0 en el tipo del documento y que su esquema
 * admite, una coordenada de la madera que no está en grados decimales, una línea de una boleta sin el ítem espectáculo
 * o el ticket que le pide el formato, un asiento del ticket de un espectáculo que no es un número, un impuesto cuya
 * tasa no es la de la tabla o cuyo monto no es su tasa por sus líneas, y, de los totales que
 * entregó el llamador, un monto neto o exento que no es el de las líneas, un IVA que no es el monto neto por la tasa,
 * un IVA propio y un IVA de terceros que juntos no son el IVA, y un IVA no retenido que no es lo que las retenciones
 * dejan del IVA; y, vengan como vengan los totales, un crédito especial de empresas constructoras mayor que el 65 %
 * del IVA. Y lo que la ley pide al emisor y ninguna fuente dice
 * que el SII rechace o repare: una boleta sobre 135 UF que no dice cómo se pagó o quién la pagó, por la que la Res. Ex.
 * SII N° 44 de 2025 sanciona al emisor.
 */
export type DocumentWarning =
  | {
      /** EN: Number of the SII validation that objects to it. ES: Número de la validación del SII que lo repara. */
      readonly validation: 10 | 12 | 56
      /** EN: The total it is about. ES: `MntNeto` o `MntTotal` — El total del que se trata. */
      readonly field: 'totals.netAmount' | 'totals.totalAmount'
    }
  | {
      /** EN: The field of the detail of Formato DTE 2.5 that asks the percent for its amount: 30 for a discount, 34 for a surcharge. ES: `DescuentoMonto` (30) o `RecargoMonto` (34) — El campo del detalle del Formato DTE 2.5 que le pide al porcentaje su monto: 30 para un descuento, 34 para un recargo. */
      readonly formatField: 30 | 34
      /** EN: The percent written without its amount: `items[i].discountPercent` or `items[i].surchargePercent`, with the line's position from 0. ES: `DescuentoPct` o `RecargoPct` — El porcentaje escrito sin su monto: `items[i].discountPercent` o `items[i].surchargePercent`, con la posición de la línea desde 0. */
      readonly field: string
    }
  | {
      /** EN: The rule the document goes against: `globalReferenceFolio`, a global reference whose folio is not zero (Formato DTE 2.5, field 4 of the references: the folio "Debe ser cero sólo si el documento tiene encendido el Indicador de referencia global"); `internalTransferReceiver`, a dispatch guide of an internal transfer (`transferType` 5) whose receiver's RUT is not the issuer's (the SII's instructions for the dispatch-guide test set: "los datos del receptor deben coincidir con los del emisor"); `exportWithoutPesos`, an export document without its totals in pesos, which the format leaves optional and, as field behaviour, the SII has rejected an export document without; `genericReceiver`, 66666666-6, the RUT of the final consumer of a receipt, as the receiver of any other document (Formato DTE 2.5, field 50: "Corresponde al RUT del cliente"; the SII's answer 001.003.6571.002 has a credit note that cancels a receipt of a buyer whose data could not be had name the issuer itself); `excludedByFormat`, a field Formato DTE 2.5 marks 0 on the type of the document ("No corresponde. Significa que el dato no debe ir en un determinado documento", page 10), which the schema of that type takes, and which is written: today the issuer's additional identifier and the customs area of an invoice, an exempt invoice, a purchase invoice, a debit note or a credit note (33, 34, 46, 56, 61; field 48 and the sub-area TRANSPORTE.ADUANA, pages 19 and 24), the principal of a purchase invoice (46, field 49), the requester of a dispatch guide (52, field 66), the base of the slaughter of meat and the base of the margins of trade of an exempt invoice or a purchase invoice (34, 46; fields 109 and 110), and the handling of the wood of an exempt invoice, a purchase invoice, a debit note or a credit note (34, 46, 56, 61; section I), told after `genericReceiver` and before the warnings of the taxes and of totals given by hand (the format rejects a document for what its header lacks, "No se rechazan documentos por errores de contenido", page 11); `decimalDegrees`, a coordinate of the handling of the wood that, once sanitized, is not a decimal number written with a point, or is beyond the range of the notation, 90 degrees either way for a latitude and 180 for a longitude, and is written all the same, the schema taking any text of 30 characters (Res. Ex. SII N° 75 of 2024, resolutivo 1°, number 1: "en formato Grados Decimales (DD) estándar WGS84 en su modalidad decimal", and its note 1: "Esto corresponde a grados sexagesimales en notación decimal"; Formato DTE 2.5, page 50: "en el estándar WGS84 en su modalidad decimal"; Decreto N° 48 of 2023, article 5, letter a): "en formato grados decimales (DD)"; the range is the notation's own, which the sources name and do not spell out), each told after the block's `excludedByFormat`, in the order of the block, a coordinate in degrees, minutes and seconds, whose marks sanitizing drops, among them; `requiredByFormat`, a field Formato Boletas Electrónicas 4.2 marks 2 ("Dato condicional. El dato no es obligatorio en todas las boletas, pero pasa a ser obligatorio en determinadas operaciones si se cumple una cierta condición", page 8) on a condition the document itself shows, which the schema leaves optional, and which the document leaves out and is built without: today the kind of the item of each line of a receipt whose `serviceIndicator` is 4 (field 5 of the detail, page 13, `ItemEspectaculo`, "Obligatorio si el 'Indicador Servicio' es 4") and the ticket of a receipt's line whose kind is `01` (the area INFO TICKET, page 14, "Obligatorio si el 'Ítem Espectáculo' es 01"), one for each line and field, and no source says the SII rejects such a receipt; told in the order of the lines, each before its line's `numericSeat`, and before the other rules of a receipt; `numericSeat`, the seat of a ticket to a show on a receipt's line that, once sanitized, is not digits alone, and is written all the same, the schema taking any text of 3 (Formato Boletas Electrónicas 4.2, field 17 of the detail, `AsntoUbicEvento`, "N° de Asiento correspondiente a la Ubicación en el evento", of type NUM), each told in the order of the lines, after its line's `requiredByFormat` and before the other rules of a receipt; `taxRate`, a rate of an additional tax or withholding that is not the one the table of the format gives its code (the SII's "Instructivo sobre validaciones de DTE", June 2026: "Si la tasa de impuesto informada en totales no corresponde a la que está en las tablas"); `taxAmount`, an amount of one, given by the caller, that no rounding of its rate by the lines that carry its code gives, taken of their sum or line by line (field 117; the same instructions announce that amount by line, "Tasa* valor de línea de detalle", added up into the totals, where "se considera tolerancia"); `amountFromLines`, a net or an exempt amount of totals the caller gave that no rounding of what the lines and the global discounts and surcharges add up to gives (fields 107 and 108); `vatFromNet`, a VAT of such totals that no rounding of the net amount by the VAT rate gives, unless it is what lines that carry their VAT leave after a net amount of theirs (field 112); `vatSplit`, an own VAT and a VAT of third parties of such totals that together are not the VAT, one of them given alone held with the other as zero (fields 113 and 114: a company that sells on behalf of a principal may split the VAT in the two, and the field of the VAT holds the whole of it; the SII's validation 36 objects to the same on a line of a sales book); `vatNotWithheld`, on a purchase invoice or a note of one (46, 56, 61) whose totals the caller gave, a VAT not withheld that is not the VAT less every withholding of a purchase in them, where there is one and that is above zero, and one other than zero where not, a VAT not withheld left out held as zero, none and the whole VAT both taken where every withholding is zero, as code 49 brings (no source says whether the field goes there), and nothing held beside a withholding of a sale or a code whose side of the total the table does not give (Formato DTE 2.5, field 118, page 31: "IVA - IVA Retenido por producto", "No se registra si es igual a 0"); `receiptAboveThreshold`, a receipt (39, 41) dated from September 1, 2025 whose total is above 135 times the `ufValue` the caller gave, without its payment medium or naming the final consumer, 66666666-6, as its receiver (Res. Ex. SII N° 44 of 2025, resolutivo 1°: "deberán indicar en el documento sus nombres y apellidos, RUT, forma de pago"; Formato Boletas Electrónicas 4.2, field 10 of the header, `MedioPago` "Obligatorio cuando Monto total > 135 UF (Ley 21.713)", and field 18, `RUTRecep` "Debe corresponder al RUT del cliente receptor cuando Monto Total > 135 UF (Ley 21.713)"; neither says the SII rejects the receipt, and resolutivo 4° has article 97 N° 10 of the Código Tributario punish what is not done; field 19 asks for the internal code, `CdgIntRecep`, above 135 UF too, which the resolution does not name and which is not told, since it would be told of every receipt that names its buyer by RUT alone); `creditFromVat`, a special credit of construction companies above the most a rounding of 65 % of the VAT gives, a VAT left out held as zero, told last, however the totals came (Formato DTE 2.5, field 119: "Valor num. = IVA *0,65", the ceiling the SII's guide repeats for an operation subject to VAT; a credit below it is the law's since Ley N° 21.420 brought the factor to 0.325 and 0.1625, and is not told; a credit on a sale exempt under article 12 F, a share of its value, is told beside little or no VAT, since the document cannot tell it from another). A dispatch guide may leave the net amount, the exempt amount and the VAT out. A later version may add a rule: code that reads every one handles one it does not know. ES: `FolioRef` con `IndGlobal`, `RUTRecep` con `IndTraslado` 5, `OtraMoneda`, `RUTRecep`, `IdAdicEmisor`, `RUTMandante`, `RUTSolicita` o `Aduana`, `TasaImp`, `MontoImp`, `MntNeto`, `MntExe`, `IVA`, `IVAProp` con `IVATerc`, `IVANoRet`, `MedioPago` y `RUTRecep` de una boleta, `MntBase`, `MntMargenCom`, `CredEC`, `ManejoMadera` y sus coordenadas, `ItemEspectaculo`, `InfoTicket`, `AsntoUbicEvento` — La regla contra la que va el documento: `globalReferenceFolio`, una referencia global cuyo folio no es cero (Formato DTE 2.5, campo 4 de las referencias: el folio "Debe ser cero sólo si el documento tiene encendido el Indicador de referencia global"); `internalTransferReceiver`, una guía de despacho de traslado interno (`transferType` 5) cuyo receptor no tiene el RUT del emisor (instrucciones del SII para el set de guías de despacho: "los datos del receptor deben coincidir con los del emisor"); `exportWithoutPesos`, un documento de exportación sin sus totales en pesos, que el formato deja opcionales y que el SII ha rechazado en la práctica; `genericReceiver`, 66666666-6, el RUT del consumidor final de una boleta, como receptor de cualquier otro documento (Formato DTE 2.5, campo 50: "Corresponde al RUT del cliente"; la respuesta 001.003.6571.002 del SII hace que una nota de crédito que anula una boleta de un comprador cuyos datos no se pudieron obtener nombre al mismo emisor); `excludedByFormat`, un campo que el Formato DTE 2.5 marca 0 en el tipo del documento ("No corresponde. Significa que el dato no debe ir en un determinado documento", página 10), que el esquema de ese tipo admite, y que se escribe: hoy el identificador adicional del emisor y el área aduanera de una factura, una factura exenta, una factura de compra, una nota de débito o una nota de crédito (33, 34, 46, 56, 61; campo 48 y la sub-área TRANSPORTE.ADUANA, páginas 19 y 24), el mandante de una factura de compra (46, campo 49), el solicitante de una guía de despacho (52, campo 66), el monto base faenamiento y el monto base de márgenes de comercialización de una factura exenta o una factura de compra (34, 46; campos 109 y 110), y los datos de manejo de la madera de una factura exenta, una factura de compra, una nota de débito o una nota de crédito (34, 46, 56, 61; sección I), informado después de `genericReceiver` y antes de los avisos de los impuestos y de los totales entregados a mano (el formato rechaza un documento por lo que falta en su encabezado, "No se rechazan documentos por errores de contenido", página 11); `decimalDegrees`, una coordenada de los datos de manejo de la madera que, una vez sanitizada, no es un número decimal escrito con punto, o pasa el rango de la notación, 90 grados a cada lado para una latitud y 180 para una longitud, y que se escribe igual, porque el esquema admite cualquier texto de 30 caracteres (Res. Ex. SII N° 75 de 2024, resolutivo 1°, número 1: "en formato Grados Decimales (DD) estándar WGS84 en su modalidad decimal", y su nota 1: "Esto corresponde a grados sexagesimales en notación decimal"; Formato DTE 2.5, página 50: "en el estándar WGS84 en su modalidad decimal"; Decreto N° 48 de 2023, artículo 5, letra a): "en formato grados decimales (DD)"; el rango es el de la notación, que las fuentes nombran y no detallan), cada una informada después del `excludedByFormat` del bloque, en el orden del bloque, entre ellas una coordenada en grados, minutos y segundos, cuyas marcas la sanitización quita; `requiredByFormat`, un campo que el Formato Boletas Electrónicas 4.2 marca 2 ("Dato condicional. El dato no es obligatorio en todas las boletas, pero pasa a ser obligatorio en determinadas operaciones si se cumple una cierta condición", página 8) con una condición que el mismo documento muestra, que el esquema deja opcional, y que el documento omite y se arma sin él: hoy el ítem espectáculo de cada línea de una boleta cuyo `serviceIndicator` es 4 (campo 5 del detalle, página 13, `ItemEspectaculo`, "Obligatorio si el 'Indicador Servicio' es 4") y el ticket de una línea de una boleta cuyo ítem es `01` (el área INFO TICKET, página 14, "Obligatorio si el 'Ítem Espectáculo' es 01"), uno por línea y por campo, y ninguna fuente dice que el SII rechace esa boleta; informado en el orden de las líneas, cada uno antes del `numericSeat` de su línea, y antes de las demás reglas de una boleta; `numericSeat`, el asiento del ticket de un espectáculo en la línea de una boleta que, ya sanitizado, no es solo dígitos, y que se escribe igual, porque el esquema admite cualquier texto de 3 (Formato Boletas Electrónicas 4.2, campo 17 del detalle, `AsntoUbicEvento`, "N° de Asiento correspondiente a la Ubicación en el evento", de tipo NUM), cada uno informado en el orden de las líneas, después del `requiredByFormat` de su línea y antes de las demás reglas de una boleta; `taxRate`, una tasa de un impuesto adicional o retención que no es la que la tabla del formato da a su código ("Instructivo sobre validaciones de DTE" del SII, junio de 2026: "Si la tasa de impuesto informada en totales no corresponde a la que está en las tablas"); `taxAmount`, un monto de uno, entregado por el llamador, que ningún redondeo de su tasa por las líneas que llevan su código da, tomada de su suma o línea por línea (campo 117; el mismo instructivo anuncia ese monto por línea, "Tasa* valor de línea de detalle", sumado en los totales, donde "se considera tolerancia"); `amountFromLines`, un monto neto o exento de los totales que entregó el llamador que ningún redondeo de lo que suman las líneas con los descuentos y recargos globales da (campos 107 y 108); `vatFromNet`, un IVA de esos totales que ningún redondeo del monto neto por la tasa de IVA da, salvo que sea lo que dejan las líneas con IVA incluido después de un monto neto suyo (campo 112); `vatSplit`, un IVA propio y un IVA de terceros de esos totales que juntos no son el IVA, con uno entregado solo comparado con el otro en cero (campos 113 y 114: una empresa que vende por cuenta de un mandante puede separar el IVA en los dos, y el campo del IVA lleva el total; la validación 36 del SII repara lo mismo en una línea de un libro de ventas); `vatNotWithheld`, en una factura de compra o una nota de una (46, 56, 61) cuyos totales entregó el llamador, un IVA no retenido que no es el IVA menos toda retención de una compra en ellos, donde hay una y eso es mayor que cero, y uno distinto de cero donde no, con un IVA no retenido omitido tomado como cero, ninguno y el IVA entero admitidos donde toda retención es cero, como la que trae el código 49 (ninguna fuente dice si el campo va ahí), y nada comparado junto a una retención de una venta o un código cuyo lado del total la tabla no da (Formato DTE 2.5, campo 118, página 31: "IVA - IVA Retenido por producto", "No se registra si es igual a 0"); `receiptAboveThreshold`, una boleta (39, 41) fechada desde el 1 de septiembre de 2025 cuyo monto total supera 135 veces el `ufValue` que entregó el llamador, sin su medio de pago o nombrando como receptor al consumidor final, 66666666-6 (Res. Ex. SII N° 44 de 2025, resolutivo 1°: "deberán indicar en el documento sus nombres y apellidos, RUT, forma de pago"; Formato Boletas Electrónicas 4.2, campo 10 del encabezado, `MedioPago` "Obligatorio cuando Monto total > 135 UF (Ley 21.713)", y campo 18, `RUTRecep` "Debe corresponder al RUT del cliente receptor cuando Monto Total > 135 UF (Ley 21.713)"; ninguno dice que el SII rechace la boleta, y el resolutivo 4° sanciona lo que no se haga con el N° 10 del artículo 97 del Código Tributario; el campo 19 pide también el código interno, `CdgIntRecep`, sobre 135 UF, que la resolución no nombra y que no se informa, porque se informaría de toda boleta que nombra a su comprador solo por su RUT); `creditFromVat`, un crédito especial de empresas constructoras mayor que lo más que da un redondeo del 65 % del IVA, con un IVA omitido tomado como cero, informado al final, vengan como vengan los totales (Formato DTE 2.5, campo 119: "Valor num. = IVA *0,65", el tope que repite la guía del SII para una operación afecta a IVA; uno menor es el de la ley desde que la Ley N° 21.420 llevó el factor a 0,325 y 0,1625, y no se informa; un crédito en una venta exenta por la letra F del artículo 12, una parte de su valor, se informa junto a poco o ningún IVA, porque el documento no lo distingue de otro). Una guía de despacho puede omitir el monto neto, el monto exento y el IVA. Una versión posterior puede agregar una regla: el código que las lee todas maneja una que no conoce. */
      readonly rule:
        | 'globalReferenceFolio'
        | 'internalTransferReceiver'
        | 'exportWithoutPesos'
        | 'genericReceiver'
        | 'excludedByFormat'
        | 'decimalDegrees'
        | 'requiredByFormat'
        | 'numericSeat'
        | 'taxRate'
        | 'taxAmount'
        | 'amountFromLines'
        | 'vatFromNet'
        | 'vatSplit'
        | 'vatNotWithheld'
        | 'receiptAboveThreshold'
        | 'creditFromVat'
      /** EN: The field to change: `references[i].folio` (to 0, or the reference not global), `receiver.rut` (to the issuer's, or to the buyer's), `options.paymentMedium` (to give it), `issuer.additionalId`, `principalRut`, `requesterRut` or `transport.customs` (to leave it out), `exchangeRate` (to give it), `additionalTaxes[i].rate` or `additionalTaxes[i].amount`, or `totals.withholdings[i].rate` or `totals.withholdings[i].amount` when the totals came by hand, and `totals.netAmount`, `totals.exemptAmount`, `totals.vatAmount`, `totals.ownVatAmount`, which stands for the own VAT and the VAT of third parties together, or `totals.vatNotWithheld`, each position from 0; `slaughterBase`, `marginBase` or `constructionCredit`, or the same in `totals.` when the totals came by hand; `woodHandling`, the block, which the format gives to an invoice and a dispatch guide alone (whether a document of another type carries it is the caller's to decide); and `woodHandling.originLatitude`, `woodHandling.originLongitude`, `woodHandling.destinationLatitude` or `woodHandling.destinationLongitude` (to write it in decimal degrees); and `items[i].showItem` or `items[i].ticket` (to give it) and `items[i].ticket.seat` (to write it in digits), with the line's position from 0. ES: `FolioRef`, `RUTRecep`, `IdAdicEmisor`, `RUTMandante`, `RUTSolicita`, `Aduana`, `MedioPago`, `TpoCambio`, `TasaImp`, `MontoImp`, `MntNeto`, `MntExe`, `IVA`, `IVAProp`, `IVANoRet`, `MntBase`, `MntMargenCom`, `CredEC`, `ManejoMadera` o una de sus coordenadas, `ItemEspectaculo`, `InfoTicket`, `AsntoUbicEvento` — El campo que cambiar: `references[i].folio` (a 0, o la referencia no global), `receiver.rut` (al del emisor, o al del comprador), `options.paymentMedium` (entregarlo), `issuer.additionalId`, `principalRut`, `requesterRut` o `transport.customs` (omitirlo), `exchangeRate` (entregarlo), `additionalTaxes[i].rate` o `additionalTaxes[i].amount`, o `totals.withholdings[i].rate` o `totals.withholdings[i].amount` cuando los totales vinieron a mano, y `totals.netAmount`, `totals.exemptAmount`, `totals.vatAmount`, `totals.ownVatAmount`, que vale por el IVA propio y el de terceros juntos, o `totals.vatNotWithheld`, cada posición desde 0; `slaughterBase`, `marginBase` o `constructionCredit`, o lo mismo en `totals.` cuando los totales vinieron a mano; `woodHandling`, el bloque, que el formato da a una factura y a una guía de despacho solamente (si un documento de otro tipo lo lleva lo decide el llamador); y `woodHandling.originLatitude`, `woodHandling.originLongitude`, `woodHandling.destinationLatitude` o `woodHandling.destinationLongitude` (escribirla en grados decimales); y `items[i].showItem` o `items[i].ticket` (entregarlo) y `items[i].ticket.seat` (escribirlo en dígitos), con la posición de la línea desde 0. */
      readonly field: string
    }

/**
 * EN: A normalized document, ready to be rendered, stamped and signed. Produced by `createDocument`.
 * ES: Documento normalizado, listo para renderizar, timbrar y firmar. Lo produce `createDocument`.
 */
export type Document = {
  /** EN: `ID` attribute of the signed element: `DTE_T{type}F{folio}`. ES: Atributo `ID` del elemento firmado: `DTE_T{tipo}F{folio}`. */
  readonly id: string
  readonly header: Header
  readonly items: readonly LineItem[]
  readonly subtotals: readonly SubtotalInfo[]
  readonly globalAdjustments: readonly GlobalAdjustment[]
  readonly references: readonly Reference[]
  /** EN: References of a receipt (39, 41), which has its own shape; empty on every other type. ES: `Referencia` — Referencias de una boleta (39, 41), que tiene forma propia; vacío en los demás tipos. */
  readonly receiptReferences: readonly ReceiptReference[]
  /** EN: Commission lines (settlement invoices only). ES: `Comisiones` — Líneas de comisión (solo 43). */
  readonly commissions: readonly CommissionLine[]
  /** EN: The handling of the wood, as `createDocument` wrote it or `fromSiiDocument` read it; absent when the document has none. ES: `ManejoMadera` — Datos de manejo de la madera, tal como los escribió `createDocument` o los leyó `fromSiiDocument`; ausente si el documento no los trae. */
  readonly woodHandling?: WoodHandling
  /** EN: What the SII may object to, as `createDocument` found it: totals it accepts with an objection, on an export document each percent of a line written without its amount and the totals in pesos left out, a global reference with a folio, and an internal transfer to another RUT. And what the law asks of the issuer apart from the SII: a receipt above 135 UF that does not name how it was paid or who paid it, which no source says the SII rejects or objects to, and for which Res. Ex. SII N° 44 of 2025 punishes the issuer. Absent when there is nothing, and never written to the XML. ES: Lo que el SII puede reparar, tal como lo encontró `createDocument`: totales que acepta con reparo, en un documento de exportación cada porcentaje de una línea escrito sin su monto y los totales en pesos omitidos, una referencia global con folio, y un traslado interno a otro RUT. Y lo que la ley pide al emisor aparte del SII: una boleta sobre 135 UF que no dice cómo se pagó o quién la pagó, que ninguna fuente dice que el SII rechace o repare, y por la que la Res. Ex. SII N° 44 de 2025 sanciona al emisor. Ausente si no hay nada, y nunca se escribe en el XML. */
  readonly warnings?: readonly DocumentWarning[]
}

/**
 * EN: What the caller passes to `createDocument`.
 * ES: Lo que el llamador entrega a `createDocument`.
 */
export type DocumentInput = {
  /** EN: Document type. ES: `TipoDTE` — Tipo de documento. */
  readonly type: DocumentType
  /** EN: Folio authorized by the CAF. ES: `Folio` — Folio autorizado por el CAF. */
  readonly folio: number
  /** EN: Issue date YYYY-MM-DD; defaults to today in Chile. ES: `FchEmis` — Fecha de emisión AAAA-MM-DD; por defecto hoy en hora de Chile. */
  readonly issueDate?: string
  readonly issuer: IssuerInput
  /** EN: Receiver; optional on receipts (anonymous final consumer), where above 135 UF it is the buyer who pays (see `ufValue`). ES: Receptor; opcional en boletas (consumidor final anónimo), donde sobre 135 UF es el comprador que paga (ver `ufValue`). */
  readonly receiver?: ReceiverInput
  /** EN: RUT of the principal on whose behalf the document is issued, in any shape: Formato DTE 2.5, field 49, asks for it when the whole sale or service is on behalf of another, who answers for the VAT accrued in the period. Written only when given, between the issuer and the receiver, on every type whose root, `Documento`, declares it: 33, 34, 46, 52, 56 and 61. On a purchase invoice (46), where the format marks it 0, it is written and told in `Document.warnings` (`excludedByFormat`). Refused on a 39, 41, 43, 110, 111 and 112: `Liquidacion`, `Exportaciones` and the header of a receipt declare no `RUTMandante`. ES: `RUTMandante` — RUT del mandante, a cuenta de quien se emite el documento, en cualquier forma: el Formato DTE 2.5, campo 49, lo pide cuando el total de la venta o servicio es por cuenta de otro, responsable del IVA devengado en el período. Se escribe solo si viene, entre el emisor y el receptor, en todo tipo cuya raíz, `Documento`, lo declara: 33, 34, 46, 52, 56 y 61. En una factura de compra (46), donde el formato lo marca 0, se escribe y se informa en `Document.warnings` (`excludedByFormat`). Se rechaza en un 39, 41, 43, 110, 111 y 112: `Liquidacion`, `Exportaciones` y el encabezado de una boleta no declaran `RUTMandante`. */
  readonly principalRut?: string
  /** EN: RUT of whoever asked for the invoice in a sale to the public, in any shape: Formato DTE 2.5, field 66, asks for it when it is not the receiver's RUT or the receiver is a legal person. Written only when given, between the receiver and the transport, on every type whose root, `Documento`, declares it: 33, 34, 46, 52, 56 and 61. On a dispatch guide (52), where the format marks it 0, it is written and told in `Document.warnings` (`excludedByFormat`). Refused on a 39, 41, 43, 110, 111 and 112: `Liquidacion`, `Exportaciones` and a receipt declare no `RUTSolicita`. Whether the sale is to the public is the caller's to say: nothing here asks for it. ES: `RUTSolicita` — RUT del solicitante de la factura en una venta al público, en cualquier forma: el Formato DTE 2.5, campo 66, lo pide si es distinto del RUT del receptor o el receptor es persona jurídica. Se escribe solo si viene, entre el receptor y el transporte, en todo tipo cuya raíz, `Documento`, lo declara: 33, 34, 46, 52, 56 y 61. En una guía de despacho (52), donde el formato lo marca 0, se escribe y se informa en `Document.warnings` (`excludedByFormat`). Se rechaza en un 39, 41, 43, 110, 111 y 112: `Liquidacion`, `Exportaciones` y una boleta no declaran `RUTSolicita`. Si la venta es al público lo dice el llamador: aquí nada lo pide. */
  readonly requesterRut?: string
  /** EN: RUT of the company that provides the software a receipt (39, 41) is issued with, in any shape; the issuer's own RUT when the software is its own. Written only when given, and refused on any other type. ES: `RUTProvSW` — RUT de la empresa proveedora del sistema con que se emite una boleta (39, 41), en cualquier forma; el RUT del propio emisor si el desarrollo es propio. Se escribe solo si viene, y se rechaza en cualquier otro tipo. */
  readonly softwareProviderRut?: string
  /** EN: Detail lines: at least one, at most 60, and at most 1,000 on a receipt. ES: `Detalle` — Líneas de detalle: al menos una, 60 como máximo, y 1.000 como máximo en una boleta. */
  readonly items: readonly LineItemInput[]
  /** EN: References to other documents, at most 40, as each root of `DTE_v10.xsd` declares; refused on a receipt. ES: `Referencia` — Referencias a otros documentos, 40 como máximo, como declara cada raíz de `DTE_v10.xsd`; se rechazan en una boleta. */
  readonly references?: readonly ReferenceInput[]
  /** EN: References of a receipt (39, 41), at most 40, as `EnvioBOLETA_v11.xsd` declares; `references` is for every other type. ES: `Referencia` — Referencias de una boleta (39, 41), 40 como máximo, como declara `EnvioBOLETA_v11.xsd`; `references` es para los demás tipos. */
  readonly receiptReferences?: readonly ReceiptReferenceInput[]
  /** EN: Global discounts and surcharges; refused on a settlement invoice (43) and on a credit note that corrects a text (a reference with `code` 2), whose lines are zero. ES: `DscRcgGlobal` — Descuentos y recargos globales; se rechazan en una liquidación factura (43) y en una nota de crédito que corrige un texto (una referencia con `code` 2), cuyas líneas son cero. */
  readonly globalAdjustments?: readonly GlobalAdjustmentInput[]
  readonly subtotals?: readonly SubtotalInfo[]
  /** EN: Commission and other charge lines, at most 20: summed into the totals and taken off the total; refused on a receipt and on a credit note that corrects a text (a reference with `code` 2), whose total is zero. ES: `Comisiones` — Líneas de comisiones y otros cargos, 20 como máximo: se suman en los totales y se restan del total; se rechazan en una boleta y en una nota de crédito que corrige un texto (una referencia con `code` 2), cuyo total es cero. */
  readonly commissions?: readonly CommissionLineInput[]
  /** EN: Transport of the goods, on a dispatch guide or an invoice that moves them; refused on a settlement invoice (43) and on a receipt. ES: `Transporte` — Transporte de los bienes, en una guía de despacho o una factura que los traslada; se rechaza en una liquidación factura (43) y en una boleta. */
  readonly transport?: TransportInput
  /** EN: The handling of the wood (`WoodHandling`), written after the references on a 33 or a 52, the types Formato DTE 2.5 gives it to. On an exempt invoice, a purchase invoice, a debit note or a credit note (34, 46, 56, 61), where the format marks it 0 and `Documento` takes it, it is written and told in `Document.warnings` (`excludedByFormat`). Refused on a 39, 41, 43, 110, 111 and 112, whose roots declare no `ManejoMadera`. ES: `ManejoMadera` — Datos de manejo de la madera (`WoodHandling`), escritos después de las referencias en un 33 o un 52, los tipos a los que el Formato DTE 2.5 los da. En una factura exenta, una factura de compra, una nota de débito o una nota de crédito (34, 46, 56, 61), donde el formato los marca 0 y `Documento` los admite, se escriben y se informan en `Document.warnings` (`excludedByFormat`). Se rechazan en un 39, 41, 43, 110, 111 y 112, cuyas raíces no declaran `ManejoMadera`. */
  readonly woodHandling?: WoodHandling
  readonly options?: HeaderOptions
  /** EN: Unit prices already include VAT: emits `MntBruto=1` and derives net/VAT from the gross. ES: Los precios unitarios ya incluyen IVA: emite `MntBruto=1` y deriva neto/IVA del bruto. */
  readonly pricesIncludeVat?: boolean
  /** EN: Withhold the whole VAT (`ImptoReten` 15, total without VAT); true by default on purchase invoices, settable on the notes that affect one, and refused on a receipt when true. ES: `ImptoReten` — Retener todo el IVA (código 15, total sin IVA); true por defecto en facturas de compra (46), se puede fijar en las notas que las afectan, y en true se rechaza en una boleta. */
  readonly withholdVat?: boolean
  /** EN: The rate or the amount of an additional tax or withholding the lines carry, for the totals worked out here: see `TotalsOptions.additionalTaxes`. Refused with explicit `totals`, which carry the taxes themselves. ES: `ImptoReten` — La tasa o el monto de un impuesto adicional o retención que llevan las líneas, para los totales que se calculan aquí: ver `TotalsOptions.additionalTaxes`. Se rechaza con `totals` explícitos, que llevan ellos mismos los impuestos. */
  readonly additionalTaxes?: readonly AdditionalTaxInput[]
  /** EN: On a settlement invoice (43), write the VAT split in own and third-party, as Formato DTE 2.5 lets a company that sells on behalf of a principal do (fields 113 and 114): the VAT of the commissions is the own VAT and the rest of the VAT is the third parties'. A document without VAT has no split, and neither has one whose commissions' VAT is negative or above the VAT, since the format holds each part within the VAT. Refused on any other type and with explicit `totals`, which carry `ownVatAmount` and `thirdPartyVatAmount` themselves. ES: `IVAProp`, `IVATerc` — En una liquidación factura (43), escribir el IVA separado en propio y de terceros, como el Formato DTE 2.5 permite a una empresa que vende por cuenta de un mandante (campos 113 y 114): el IVA de las comisiones es el IVA propio y el resto del IVA es el de terceros. Un documento sin IVA no lleva separación, ni uno cuyo IVA de comisiones es negativo o mayor que el IVA, porque el formato mantiene cada parte dentro del IVA. Se rechaza en cualquier otro tipo y con `totals` explícitos, que llevan ellos mismos `ownVatAmount` y `thirdPartyVatAmount`. */
  readonly splitVat?: boolean
  /** EN: The base of the slaughter of meat of the totals worked out here, written as their `slaughterBase` (`MntBase`): see `TotalsOptions.slaughterBase`, which also works out from it, on a 33, 52, 56 or 61, the advance VAT on the slaughter of meat (code 17) of the lines. Refused with explicit `totals`, which carry it themselves, unless it is zero. ES: `MntBase` — El monto base faenamiento carne de los totales que se calculan aquí, escrito como su `slaughterBase`: ver `TotalsOptions.slaughterBase`, que además calcula desde él, en un 33, 52, 56 o 61, el IVA anticipado faenamiento carne (código 17) de las líneas. Se rechaza con `totals` explícitos, que lo llevan ellos mismos, salvo que sea cero. */
  readonly slaughterBase?: number
  /** EN: The base of the margins of trade of the totals worked out here, written as their `marginBase` (`MntMargenCom`): see `TotalsOptions.marginBase`. Refused with explicit `totals`, unless it is zero. ES: `MntMargenCom` — El monto base de márgenes de comercialización de los totales que se calculan aquí, escrito como su `marginBase`: ver `TotalsOptions.marginBase`. Se rechaza con `totals` explícitos, salvo que sea cero. */
  readonly marginBase?: number
  /** EN: The special credit of construction companies of the totals worked out here, taken off their total and written as their `constructionCredit` (`CredEC`): see `TotalsOptions.constructionCredit`. Refused with explicit `totals`, unless it is zero. ES: `CredEC` — El crédito especial de empresas constructoras de los totales que se calculan aquí, que se resta de su total y se escribe como su `constructionCredit`: ver `TotalsOptions.constructionCredit`. Se rechaza con `totals` explícitos, salvo que sea cero. */
  readonly constructionCredit?: number
  /** EN: Explicit totals (advanced), written as given; computed when omitted. ES: `Totales` — Totales explícitos (uso avanzado), escritos tal como vienen; se calculan si se omiten. */
  readonly totals?: Totals
  /** EN: Currency of the amounts of an export document, required there and refused on any other type. ES: `TpoMoneda` — Moneda de los montos de un documento de exportación, obligatoria en él y rechazada en cualquier otro tipo. */
  readonly currency?: Currency
  /** EN: Exchange rate of the currency to Chilean pesos on the issue date, above zero, rounded to four decimals: an export document with one carries its totals in pesos (`OtraMoneda`, `PESO CL`), each `convertToPesos` of its amount; one issued without it is built without them and listed in `Document.warnings`. Refused on any other type. ES: `TpoCambio` — Tipo de cambio de la moneda a pesos chilenos a la fecha de emisión, mayor que cero, redondeado a cuatro decimales: un documento de exportación que lo trae lleva sus totales en pesos (`OtraMoneda`, `PESO CL`), cada uno el `convertToPesos` de su monto; uno emitido sin él se construye sin ellos y se informa en `Document.warnings`. Se rechaza en cualquier otro tipo. */
  readonly exchangeRate?: number
  /** EN: The value in pesos of one UF (unidad de fomento), not the threshold in pesos, that sets the threshold of 135 UF of a receipt (39, 41), rounded to two decimals: the UF of December 31 of the year before the sale, by which Res. Ex. SII N° 44 of 2025 fixes the threshold of each year ("de acuerdo con el valor de la unidad de fomento al 31 de diciembre del año anterior", resolutivo 3°; 38 416.69 for 2025, whose threshold it gives as $ 5.186.253,15). A receipt dated from September 1, 2025 (resolutivo 5°) whose total is above 135 times it is listed in `Document.warnings` when it has no payment medium or names the final consumer, 66666666-6, as its receiver (`receiptAboveThreshold`). The library reads no economic indicator: without this value nothing about the threshold is refused or told, and a receipt above 135 UF that does not name who pays is built without a word. A value below 10 000, or of 1 000 000 and up, once rounded, is refused with `INVALID_AMOUNT`: the UF is a figure of five digits, and the threshold in pesos, of seven, given in its place would silence the rule for any receipt below 135 times it. No source states these bounds; they guard against that mistake. The 135 is the threshold the resolution has in force: "durante los años 2025 y 2026 el umbral será de 135 unidades de fomento", kept in the years after "mientras no se dicte la resolución" that may set another, from 50 to 135 UF (considerandos 3° and 4°); nothing here takes another. Refused on any other type. ES: Valor en pesos de una UF (unidad de fomento), no el umbral en pesos, que fija el umbral de 135 UF de una boleta (39, 41), redondeado a dos decimales: la UF del 31 de diciembre del año anterior a la venta, con la que la Res. Ex. SII N° 44 de 2025 fija el umbral de cada año ("de acuerdo con el valor de la unidad de fomento al 31 de diciembre del año anterior", resolutivo 3°; 38.416,69 para 2025, cuyo umbral da como $ 5.186.253,15). Una boleta fechada desde el 1 de septiembre de 2025 (resolutivo 5°) cuyo monto total supera 135 veces este valor se informa en `Document.warnings` cuando no trae medio de pago o nombra como receptor al consumidor final, 66666666-6 (`receiptAboveThreshold`). La librería no lee ningún indicador económico: sin este valor no se rechaza ni se informa nada del umbral, y una boleta sobre 135 UF que no nombra a quien paga se construye sin aviso. Un valor menor que 10.000, o de 1.000.000 o más, una vez redondeado, se rechaza con `INVALID_AMOUNT`: la UF es una cifra de cinco dígitos, y el umbral en pesos, de siete, entregado en su lugar silenciaría la regla para toda boleta bajo 135 veces esa cifra. Ninguna fuente fija estos límites; protegen de ese error. El 135 es el umbral que la resolución tiene vigente: "durante los años 2025 y 2026 el umbral será de 135 unidades de fomento", que se mantiene en los años siguientes "mientras no se dicte la resolución" que puede fijar otro, de 50 a 135 UF (considerandos 3° y 4°); aquí nada admite otro. Se rechaza en cualquier otro tipo. */
  readonly ufValue?: number
}
