# Changelog

All notable changes to **dte-sdk** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.19.0] - 2027-01-01

### Added

- **The certification run tells the warnings of its books and keeps them** (`BOOK_WARNINGS` of
  `CertificationProgressEvent` and `CERTIFICATION_STEPS`, `SentBook.warnings`, `runBooks`, `runCertification`;
  `dte-sdk/portal`). `createCertificationPurchaseBook` and `createCertificationSalesBook` hand back in `warnings` what
  the SII's "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328" lets in with an objection, a "Reparo", which
  "permitirán el ingreso de la IECV" and which the taxpayer corrects "de ser necesario" (page 1). The books step built
  each book with them and kept its XML and its totals alone: no event, no line of the logger, nothing of the state and
  nothing the run returned carried them, so a caller learned of an objection only when the SII answered. A purchase
  book whose set enters a supplier document twice (validation 20, page 2) or an invoice whose amount is zero (10 and
  12, page 2), and a sales book whose kept case carries a VAT that is not 19 % of its net amount (32, page 3), were
  sent without a word. Every book the step builds that carries any now tells them, as the book gives them
  (`BookWarning`, with `validation` and `field`), once it is kept as its artefact, so the lines they name can be read
  there, in a new progress event, `BOOK_WARNINGS`, with the book, between `BOOK_SENDING` and `BOOK_OK` or
  `BOOK_ERROR`; the result of the book sent keeps them (`SentBook.warnings`), so the state the run saves and
  `runCertification` returns carries them, and a caller reading the state afterwards finds them there. A warning stops
  nothing and keeps no book from being sent.
  - A book sent again, as an adjustment, as a total submission in another period or as the adjustment that takes the
    place of a purchase book the SII holds already, is built again, tells its warnings again and replaces its result
    with those of the book it sent. A book that cannot be built carries none; one that `beforeUpload` refuses or that
    cannot be uploaded, and one the SII refuses (`LRS`, `LRF`, `LRC`) or rejects, leaves the results with its
    warnings, as it leaves them with its track id, and they were told when it was built. A book the portal shows
    approved when the phase starts is skipped unbuilt, as before, and carries none, whatever an earlier run kept for
    it; one it shows approved later keeps the warnings of its result, and one it shows approved after its result left
    is recorded with neither track id nor warnings, as before. The guide book, which none of the SII's numbered
    validations of the purchase and sales books holds, carries none. The portal client's logger does not say them.
  - A state stored before this change carries no warnings on its results, and loads and resumes as it did: the
    directory store reads `state.json` as it is, the books phase starts over on every run, and nothing else reads
    them. The books the run builds from the sets of the repository's fixtures carry none.
  - **What to change:** nothing in a call. A TypeScript `switch` over `CertificationProgressEvent['step']` or
    `CertificationStep` that names every member has one more to name, `BOOK_WARNINGS`; code that compares the events
    of a run, a whole `SentBook` or the books of a state finds the event and the key where a book carries warnings.
    Nothing of this has been sent to the SII.

- **The base of the slaughter of meat, the base of the margins of trade and the special credit of construction
  companies** (`slaughterBase`, `marginBase` and `constructionCredit` of `Totals`, `DocumentInput` and
  `TotalsOptions`; `DocumentWarning` with `rule: 'creditFromVat'`). `DTE_v10.xsd` declares `MntBase` and
  `MntMargenCom` after `MntExe`, and `CredEC` after `IVANoRet`, in `Documento` alone, each a `MontoType`; Formato DTE
  2.5 gives the three to an invoice and its notes (33, 56, 61) and leaves them optional on a dispatch guide (52)
  (fields 109, 110 and 119, pages 29 and 31). None was modeled or written: only the printed sample read them.
  `createDocument` and `calculateTotals` now take each from the caller, beside the lines or in totals given by hand,
  the codec writes them where the schema declares them, and `fromSiiDocument` reads them back. A zero is none, on every
  type, and writes nothing. Each is a whole number of 18 digits from zero up (`INVALID_AMOUNT` with the field in
  `details.field`). Signed documents of each type that carries them validate against `DTE_v10.xsd`.
  - The credit "se resta al IVA general" (field 119): field 124 takes it off the total, and the check of the total
    takes it off too (`TOTAL_MISMATCH`). The library does not work it out. Field 119 gives it as "IVA *0,65", the 0.65
    of article 21 of Decreto Ley N° 910 of 1975, but the SII's Circular N° 37 of 2023 has the issuer deduct "solo un
    0,325" or 0.1625 of the VAT by the date of its contract and of its works, since Ley N° 21.420 and its amendments,
    with a cap of 225 UF per dwelling, and the SII's guide to issuing such an invoice has the field filled in by hand,
    where "el valor no deberá superar el 65% del IVA de la operación". So the caller gives it, and one above the most a
    rounding of 65 % of the VAT gives, the ceiling of field 119 and of that guide for an operation subject to VAT, is
    listed in `Document.warnings` (`creditFromVat`, on `constructionCredit` or `totals.constructionCredit`), after
    every other warning: the format does not reject a document for its content (page 11). The VAT and the credit are
    compared by the digits they are written with. The same circular gives a credit on a sale exempt under article 12,
    letter F, of the VAT law too, "un 0.1235, del valor de la venta" and later 0.06175 and 0.030875 of it: a document
    cannot tell it from another, so one written beside little or no VAT is told as well, and whether that credit is
    written in `CredEC` at all has not been seen. The credit is not held to the issue date, though the circular has
    it eliminated from January 1, 2027, save for those who met its requirements before.
  - The credit is refused (`INVALID_OPTION`) on an exempt invoice (34) and a purchase invoice (46), where the format
    marks it 0 (its changes of September 22, 2005 say it "se inhibe (no aplica) para Factura de compra"), as a deposit
    guarantee is refused where the format gives it no place, and so is a value that is not a number. The two bases
    move no amount: on a 34 or a 46, where the format marks them 0, they are written and listed in `Document.warnings`
    with `excludedByFormat`, as the principal of a purchase invoice is. A receipt, a settlement invoice and an export
    document refuse the three, their roots declaring none.
  - The advance VAT on the slaughter of meat (code 17) of the lines is worked out of `slaughterBase` when its amount
    is not given, on a 33, 52, 56 or 61, the types the format gives `MntBase` to: its rate, the caller's or the table's
    5 %, by the base, rounded once, half away from zero (field 117 b, "Tasa * Monto base faenamiento"), where it was
    refused for want of its amount. An amount given for it there, beside the lines or by hand, is held to that and
    told with `taxAmount` when no rounding gives it. On an exempt invoice (34), where the format marks the base 0, the
    base gives nothing: the amount of that tax is asked for as before (`MISSING_FIELD`), and one given is held to
    nothing. The base of the margins
    of trade works out nothing: no field of the format gives the VAT on a margin (codes 14 and 50) from it.
  - A sales book carries the credit on the line of a document (`constructionCredit`, `CredEC`, and `TotCredEC` in the
    summary) and takes it off the line's total, as field 36 of the sales detail and the SII's validation 33 do, so a
    document with it adds up there. The purchase detail has no field for it: field 15 books the whole VAT ("se debe
    registrar el 100% del IVA") and field 25, as validation 16, totals the amounts without the credit, so
    `bookEntryFromDocument` books a purchase line whose total is the document's plus its credit, and it adds up there
    too. A credit note with a credit takes no negative sign on a sale line, `CredEC` being a `MontoType`
    (`INVALID_OPTION` on `creditNoteSign`), as one with a deposit guarantee does not.
    `folioConsumptionEntryFromDocument` refuses a credit note with a credit, whose total is not its net, its VAT and
    its exempt amount (`BOOK_TOTAL_MISMATCH`), as it refuses one with a deposit guarantee.
  - **What to change:** nothing in a call that gives none of the three. A call that passed one of them, which the types
    did not admit, was built without it; now it is written, a credit comes off the total, and a type that takes none
    refuses it. A TypeScript `switch` over `DocumentWarning['rule']` that names every member has one more to name,
    `creditFromVat`. Reading a received document and booking it changes too: see below. Nothing of this has been sent
    to the SII.

- **The handling of the wood, and a supplier the issuer names** (`woodHandling` of `DocumentInput` and `Document`,
  of the new type `WoodHandling`; `supplierRut` and `supplierName` of `Issuer` and `IssuerInput`; `ManejoMadera`, of the
  new type `SiiManejoMadera`, and `RUTProveedor` and `RznSocProveedor` in the SII shape; `DocumentWarning` with
  `rule: 'decimalDegrees'`). `DTE_v10.xsd` declares in `Documento` alone a block `ManejoMadera`, after the references,
  and two elements at the end of the issuer, `RUTProveedor` and `RznSocProveedor`. None was modeled or written.
  `createDocument` now takes them, the codec writes them where the schema declares them, and `fromSiiDocument` reads
  them back. Signed documents of each type of `Documento` that carry them validate against `DTE_v10.xsd`, alone and with
  the other documents of their type in an envelope.
  - The block holds the property roll the wood is taken from (`originCommune`, `originBlock`, `originLot`), the code of
    the CONAF management plan (`managementPlan`), the coordinates of the origin and their reference system, which the
    schema requires, and the property roll and the coordinates of the destination and the notice of the start of the
    felling works (`executionNotice`), which it leaves optional. Res. Ex. SII N° 75 of 2024 asks them of the dispatch
    guides and invoices of "los contribuyentes que realicen actividades de explotación forestal" with logs "que no sean
    de especies nativas, provenientes de terrenos o bosques privados" (resolutivo 1°), from November 1, 2024
    (resolutivo 7°); Formato DTE 2.5 gives the block to an invoice (33) and a dispatch guide (52), "Datos opcionales
    para indicar Georreferenciación" (section I, pages 49 and 50). Whether a document is one the resolution asks it of
    is the caller's to say: nothing here asks for it.
  - Each number of a roll is a whole number from 1 to 999999, and the reference system from 1 to 9, as their
    `xs:positiveInteger` types hold (`INVALID_OPTION` on `woodHandling.<field>`, a value that is not a number
    included); the plan and the notice are texts of 40 characters and each coordinate of 30, sanitized as every other
    text and held to their lengths once sanitized (`FIELD_TOO_LONG`, `ENCODING_UNSUPPORTED_CHAR`), which
    `findTextProblems` reads after the transport; what the schema requires is asked for (`MISSING_FIELD`), a text that
    sanitizes to nothing included. A block that is not an object, a list or `null` included, is refused
    (`INVALID_OPTION` on `woodHandling`). The reference system takes no default: the format lists 1, WGS84, alone, and
    the schema takes 1 to 9.
  - The coordinates are written as given once sanitized, the schema taking any text of 30 characters. The sources give
    their notation: Res. Ex. 75, resolutivo 1°, number 1, "en formato Grados Decimales (DD) estándar WGS84 en su
    modalidad decimal", and its note 1, "Esto corresponde a grados sexagesimales en notación decimal"; Formato DTE 2.5,
    page 50, "en el estándar WGS84 en su modalidad decimal"; Decreto N° 48 of 2023, article 5, letter a), "en formato
    grados decimales (DD)". A coordinate that, once sanitized, is not a decimal number written with a point, or is
    beyond the range of the notation, 90 degrees either way for a latitude and 180 for a longitude, which the sources
    name and do not spell out, is listed in `Document.warnings` with a new rule, `decimalDegrees` (`field:
    'woodHandling.originLatitude'` and the like), one for each, after the block's `excludedByFormat`. That tells too a
    coordinate in degrees, minutes and seconds, whose marks sanitizing drops: `38°36'02.7"S` is written `38°3602.7S`.
  - On an exempt invoice, a purchase invoice, a debit note and a credit note (34, 46, 56, 61), where the format marks
    the block 0, it is written and listed in `Document.warnings` with `excludedByFormat` (`field: 'woodHandling'`),
    after the bases of the totals. A receipt, a settlement invoice and an export document refuse it (`INVALID_OPTION`
    on `woodHandling`), their roots declaring none, before the block is read.
  - The two elements of the issuer: `DTE_v10.xsd` annotates them "RUT del Proveedor de madera" and "Nombre o Razon
    Social del Proveedor de madera". Formato DTE 2.5 has no field of those tags: its change of October 1, 2022, which
    added the block, lists beside it "Rut y Nombre de Proveedor de SW" (page 3), which page 35 describes as the "RUT de
    la empresa proveedora del sistema de emisión de boletas electrónicas utilizado", the issuer's own "En caso de
    corresponder a un desarrollo propio", and puts at the end of the header's area of the other currency, after field
    138, under tags `DTE_v10.xsd` does not declare (`RutProvSW`, `RznSocProvSW`). How the SII reads `RUTProveedor` has
    not been seen. The library writes the schema's tags under names that take neither side, and a receipt keeps its
    `softwareProviderRut` (`RUTProvSW`).
  - The supplier's RUT is taken in any shape and checked with rut.ts (`INVALID_RUT` on `issuer.supplierRut`), and its
    name is held to the 100 characters of the schema's `RznSocLargaType`; each is written only when given, with or
    without the other, on every type of `Documento`, and refused on a 39, 41, 43, 110, 111 and 112 (`INVALID_OPTION`),
    before it is read. A name that reads as nothing is none on every type; a blank RUT is a value given, as a blank
    `principalRut` is: no RUT where the field is taken, a field the root does not declare where it is not.
  - Nothing of the block or of the supplier is printed: the format marks each field of the block N, not to be printed,
    and the printed sample reads none of them. The books carry neither, their schemas having no element for them.
  - The test sets of a certification run write the supplier of its issuer on the types that take it, and leave it out
    of their settlement invoices, export documents and receipts; the simulation writes it on no document.
  - `FIELD_LIMITS` gains `RznSocProveedor` (100), `CodPlanConaf` and `AvisoEjecucionFaena` (40), and
    `LatitudOrigenMadera`, `LongitudOrigenMadera`, `LatitudDestinoMadera` and `LongitudDestinoMadera` (30).
  - **What to change:** nothing in a call that gives none of them. `IssuerInput` types `supplierRut` as a text, where
    `Issuer` types it as a `SiiRut`. A call that passed a `woodHandling`, which the types did not admit, was built
    without it; now it is written, or refused where the root declares none. An issuer's record that already carries a
    key named `supplierRut` or `supplierName` for a purpose of its own now writes it into a signed 33, 34, 46, 52, 56
    or 61, and a `supplierRut` stops a document of any other type (a name with something in it too): rename the key or
    leave it out of the issuer. A TypeScript `switch` over `DocumentWarning['rule']` that names every member has one
    more to name, `decimalDegrees`, and a type that is exhaustive over the keys of `FIELD_LIMITS` has seven more.
    Reading a received document changes too: see below. Nothing of this has been sent to the SII.

- **The customs area and the issuer's additional identifier on a dispatch guide and the other types of `Documento`**
  (`transport.customs`, `Aduana`, and `issuer.additionalId`, `IdAdicEmisor`). `DTE_v10.xsd` declares both in
  `Documento` as it does in `Exportaciones`: `IdAdicEmisor` in the issuer after `CdgVendedor` (lines 505 and 3944 of
  the copy in `tests/fixtures/xsd`), before `RUTProveedor` in `Documento`, and `Aduana` in `Transporte` after
  `CiudadDest` (lines 750 and 4156), before the departure and the arrival, which only `Documento` declares; each
  element of the area has the same type, length and occurrence in both roots. `createDocument` refused both on every
  type but an export document (110, 111, 112). Signed guides with them, on each transfer type, whole and in part, and
  signed documents of each other type of `Documento` with both, validate against `DTE_v10.xsd`, alone and with the
  other documents of their type in an envelope.
  - A dispatch guide (52) writes both, on every transfer type, as an export document does. Formato DTE 2.5 marks the
    identifier 3 on a guide (field 48, page 19, "Para documentos utilizados en exportaciones") and the sub-area
    TRANSPORTE.ADUANA 2 (page 24), and its changes of July 20, 2006 say "Se permite informar en la Guía de Despacho
    Electrónica, a nivel de Encabezado" the identifier and the fields of the sale and the transport (page 5). The area
    is held to the same values as on an export document: each code a whole number of the digits of its schema type
    (`INVALID_OPTION`), the weights, the clause total, the freight and the insurance as their types hold
    (`INVALID_AMOUNT`), the carrier's RUT checked with rut.ts (`INVALID_RUT`), the texts sanitized and held to their
    lengths (`FIELD_TOO_LONG`, `ENCODING_UNSUPPORTED_CHAR`), which `findTextProblems` reads where it reads the issuer's
    and the transport's: the identifier among the issuer's texts, after the salesperson's code and before the supplier's
    name, and the area's after the transport's other texts, the marks of the packages last; as for every text of the
    transport, that is after the texts of the lines, though `Transporte` comes before `Detalle` in the XML. What the
    format asks of the area on a guide as on an export invoice, each with the same mark 2, is asked (`MISSING_FIELD`):
    the unit with the tare and with the net weight (fields 89 and 93) and the marks of each package that is not a
    container (field 98); the unit with the gross weight (field 91) only of a guide whose transfer type is 8 or 9, the
    condition the format gives a guide: "En Guías: obligatorio sólo para Indicador tipo traslado = 8 y 9". The total of
    packages with the package types is asked on every type, as it was on an export document. What the format asks of a
    guide of such a transfer and of no export invoice, the ports, the gross weight and the total of packages (fields 84,
    86, 90 and 95), is not asked: a guide of such a transfer without them is built as before.
  - On an invoice, an exempt invoice, a purchase invoice, a debit note and a credit note (33, 34, 46, 56, 61), where
    the format marks both 0 and `Documento` declares both, they are written, held to the same values, and listed in
    `Document.warnings` with `excludedByFormat` (`field: 'issuer.additionalId'` and `field: 'transport.customs'`), in
    the order of the XML: the identifier before the principal, the area after the requester and before the bases of
    the totals. Of the area, only the total of packages with the package types is asked there. A receipt (39, 41)
    refuses both and a settlement invoice (43) the identifier (`INVALID_OPTION`), their roots declaring neither; a 43
    refuses the whole transport, as before.
  - An identifier that reads as nothing, empty, spaces alone or `null`, is not given, on every type: it is neither
    written nor told, nor refused on a receipt or a 43, as a supplier's name that reads as nothing is none. On a 33,
    34, 46, 52, 56 and 61 an area that would write no element of its own is none in the same way, neither written nor
    told: one given empty, or whose only values are texts that read as nothing (blank, quotes alone, `null`, or what
    sanitizing drops whole, as a control character), an empty list of packages, values left `undefined` or keys the
    area does not have. What is of another shape in it is refused first, and a blank carrier RUT is refused as every
    blank RUT is (`INVALID_RUT`). The transport that carries it is written as it would be without it: one that carries
    nothing else is written as an empty `Transporte`, as `transport: {}` is. A 111 and a 112 write such an area as an
    empty `Aduana`, as before, and a 110 asks it for the receiver's country, as before; a receipt refuses it, as it
    refuses every area.
  - The printed sample prints the area of a guide under its transport, as it did of any document that carried one and
    as it prints a 110's: the sale modality, the route, the ports, each kind of package and the countries in the words
    their customs tables give them, and the sale clause and the units of the weights as their abbreviations (`CFR`,
    `KN`); it prints no identifier, on any type. The books carry neither, their
    schemas having no element for them. `unknownCustomsCodes` holds the codes of a guide's area to the customs tables,
    as an export document's. The certification runner reads no area from a case of a guide set and writes none; it
    writes the issuer's identifier on the guides and the export documents of a run and on no other document (see
    below, under Changed). `fromSiiDocument` read both on every type before this change, and still does.
  - A guide read with `fromSiiDocument` with an area and a departure or an arrival was written back by `toSiiDocument`
    and `buildDocumentXml` with its `Aduana` after them, which `DTE_v10.xsd` refuses; it is now written before them, as
    the schema declares it.
  - **What to change:** nothing in a call that gives neither. A call that gave either on a 33, 34, 46, 52, 56 or 61
    and was refused (`INVALID_OPTION` on `issuer.additionalId` or `transport.customs`) now builds the document, with
    the warning outside a guide, and without an area that writes nothing, which is neither written nor told; to keep
    them out, leave them out. A blank identifier on any type but an export document is no longer refused. Code that
    reads `excludedByFormat` warnings by `field` has two more to read. Nothing of this has been sent to the SII.

- **Tickets to a show on a receipt's line** (`showItem`, `principalRut` and `ticket` of `LineItemInput` and
  `LineItem`, the ticket of the new type `ShowTicket`; `ItemEspectaculo`, `RUTMandante` and `InfoTicket`, of the new
  type `SiiInfoTicket`, in `SiiDetalle`; `DocumentWarning` with `rule: 'requiredByFormat'` and `rule: 'numericSeat'`).
  `EnvioBOLETA_v11.xsd` declares in a receipt's `Detalle`, after `IndExe`, `ItemEspectaculo` and `RUTMandante`, and
  after `NmbItem` a block `InfoTicket`, once a line; `DTE_v10.xsd` declares none of them. None was modeled or
  written. Res. Ex. SII N° 112 of 2010 authorizes "a las empresas organizadoras o productoras de espectáculos
  públicos para emitir, por medio de mandatarios, boletas de servicios electrónicas por las ventas de entradas"
  (resolutivo 1°) and asks those receipts for the data of the ticket (resolutivo 3°); its annex adds the three to the
  format of the receipt. `createDocument` now takes them on a receipt (39, 41), the codec writes them where the
  schema declares them, and `fromSiiDocument` reads them back. Signed receipts of both types that carry them validate
  against `EnvioBOLETA_v11.xsd`, alone and with the other receipts of their type in an envelope.
  - `showItem` is the kind of the item, `01` a ticket and `02` the value of the service (Formato Boletas Electrónicas
    4.2, field 5 of the detail: "01: TICKET", "02: VALOR SERVICIO"). What the schema's `xs:positiveInteger` reads as 1
    or 2 is taken (the numbers, `'1'`, `' 02 '`, `'+1'`, `'0001'`) and written, and carried in the `Document`, as the
    format's code; anything else is refused (`INVALID_OPTION` on `items[i].showItem`). The format asks it of every line
    of a receipt whose `serviceIndicator` is 4, "Boleta de Espectáculo emitida por cuenta de Terceros": see below.
  - `principalRut` is the RUT of the principal of the line, "Rut de la Empresa Mandante de la Boleta" (field 6,
    optional), taken in any shape and checked with rut.ts (`INVALID_RUT` on `items[i].principalRut`).
  - `ticket` holds the folio of the ticket, a whole number from 1 to 999999, the date and time it was generated and the
    date and time of the show, the name, the kind and the code of the show, its venue and the section of the seat,
    which the schema requires, and the row and the seat, which it leaves optional. The format asks it of a line whose
    `showItem` is `01`, as said below; any other line takes it or not. A ticket that is not an object, a list or a
    text included, a blank one too, is refused (`INVALID_OPTION`), and so are a folio outside its range and a text
    of it given as something that is not a text; a required field missing, a text that sanitizes to nothing included, is
    `MISSING_FIELD`. The two dates and times are held to the form the format and the schema's annotation write,
    `AAAA-MM-DDThh:mm:ss`, with a real date and an hour from 00 to 23, within the schema's range, 2010-03-10T00:00:00
    to 2050-12-31T23:59:59, white space around them dropped; anything else is `INVALID_DATE`, among them a time without
    its seconds, a zone or a fraction of a second, the last two of which the schema's `xs:dateTime` takes. The texts
    are sanitized as every other text and held to their lengths once sanitized (`FIELD_TOO_LONG`,
    `ENCODING_UNSUPPORTED_CHAR`), which `findTextProblems` reads after the name of their line. The printed sample
    draws a line break or a tab in one of them as a space.
  - What the format asks across fields and the schema leaves optional: the kind of each line of a receipt whose
    `serviceIndicator` is 4 (field 5 of the detail, "Obligatorio si el 'Indicador Servicio' es 4") and the ticket of a
    receipt's line whose kind is `01` (the area INFO TICKET, "Obligatorio si el 'Ítem Espectáculo' es 01"), each marked
    2, "Dato condicional". A line without them is written as given and listed in `Document.warnings` with a new rule,
    `requiredByFormat` (`field: 'items[i].showItem'` or `field: 'items[i].ticket'`), one for each line and field, in
    the order of the lines and before the other rules of a receipt, as a payment medium left out above 135 UF is told
    (`receiptAboveThreshold`); no source says the SII rejects such a receipt. A receipt that leaves out the due date or
    the period of a periodic service, which the format marks 2 too, is built without a word, as before. The ticket is
    asked of a ticket (`01`) alone, so a line is told one of the two at most.
  - The seat is a text of 3 in the schema and NUM in the format (field 17): one that, once sanitized, is not digits
    alone is written and listed in `Document.warnings` with a new rule, `numericSeat` (`field:
    'items[i].ticket.seat'`), one for each line, in the order of the lines, each after its line's `requiredByFormat`
    and before the other rules of a receipt.
  - `null` or a blank text as `showItem` or `principalRut`, and `null` as `ticket`, is none on every type, before the
    type is looked at. Any other value of the three is refused on a type that is not a receipt (`INVALID_OPTION` on
    `items[i].<field>`), whose line has no element for it, before it is read.
  - The printed sample, on the sheet and on the roll, prints under the name of an item and before its description the
    fields of its ticket the format marks to be printed (I): the folio and the kind (the kind alone, without `N°`, when
    there is no folio), the show and its code, its date and time with the month in words and to the minute when it is
    written `AAAA-MM-DDThh:mm:ss` with a real date and time, and whole as written otherwise (a zone, a fraction of a
    second, a date that does not exist), the venue, and the section, the row and the seat. The kind of the item, the
    principal and the date of generation are marked N and are not printed. `PrintableItem` gains `ticket`, of the new
    type `PrintableTicket`.
  - The stamp, the envelope, the daily summary of receipts and the books carry none of this: the stamp's `DD`, the
    summary and the books have no element for it.
  - `FIELD_LIMITS` gains `NmbEvento` and `LugarEvento` (80), `UbicEvento` (20), `TpoTicket` (10), `CdgEvento` (5), and
    `FilaUbicEvento` and `AsntoUbicEvento` (3).
  - **What to change:** nothing in a call that gives none of them, but for a receipt whose `serviceIndicator` is 4:
    one whose lines carry no kind, built before without a word, is built the same and now carries a
    `requiredByFormat` warning for each line. A call that passed `showItem`, `principalRut` or `ticket` on a line,
    which the types did not admit, was built without them; now they are written on a receipt and refused on any other
    type. A record of a line shared by receipts and invoices that carries one of those keys for a purpose of its own
    stops an invoice: rename the key or leave it out. A TypeScript `switch` over `DocumentWarning['rule']` that names
    every member has two more to name, `requiredByFormat` and `numericSeat`, and a type that is exhaustive over the
    keys of `FIELD_LIMITS` has seven more. Reading a received document and printing one change too: see below.
    Nothing of this has been sent to the SII.

- **The VAT not withheld of a purchase invoice and its notes, worked out** (`vatNotWithheld` of `Totals`, from
  `calculateTotals` and `createDocument`; `DocumentWarning` with `rule: 'vatNotWithheld'`). Formato DTE 2.5 gives
  `IVANoRet` "Sólo en facturas de Compra en que hay retención de IVA por el emisor y Notas de Crédito o débito que
  referencian facturas de compra", as "IVA - IVA Retenido por producto", and "No se registra si es igual a 0" (field
  118, page 31), conditional on those three types. The library took it by hand alone, in totals given by hand, and
  wrote it as given; totals it worked out never carried it. `calculateTotals` now works it out where the lines of a
  purchase invoice or a note of one (46, 56, 61) carry a withholding of a purchase: the VAT less every such
  withholding, written when that is above zero, so a document that withholds the whole VAT, by `withholdVat` or by
  codes whose withholdings add up to it, carries none. Each withholding is rounded on its own, so two codes that
  withhold the whole VAT may leave a peso of it: lines of 1.002 with codes 331 and 341 at 19 % withhold 190 each of a
  VAT of 381, and 1 is left. A withholding that rounds to zero withholds nothing and leaves the whole VAT. The codec
  writes it after `ImptoReten`, as `DTE_v10.xsd` declares it, and signed documents of the three types that carry it
  validate against `DTE_v10.xsd`, alone and in one envelope.
  - Totals given by hand on a 46, 56 or 61 are written as given, as before, and a VAT not withheld that is not the VAT
    less the withholdings of a purchase in them, where those leave some, or one other than zero where they leave none
    or there is none, is listed in `Document.warnings` with the new rule (`field: 'totals.vatNotWithheld'`), after
    `vatSplit` and before `creditFromVat`, as an own VAT and a VAT of third parties that are not the VAT are told:
    totals the caller gives are the caller's to match, and the format does not reject a document for its content (page
    11). One left out is held as zero. Where every withholding of a purchase is zero, as code 49 brings, none and the
    whole VAT are both taken, since no source says whether the field goes there, and any other amount is told. Beside
    a withholding of a sale (46, 53) or a code whose side of the total the table does not give (16, 40, 54, 55)
    nothing is held, as the total is not. A note is held by its type: whether it references a purchase invoice is not
    looked at.
  - The amounts given by hand are compared by the digits they are written with. The amounts the library works out
    past 2^53 are not exact to the peso, so its own totals, given back by hand, may be told there.
  - A `totals.vatNotWithheld` of 10^18 or more, which `MntImpType` does not hold, is refused (`INVALID_AMOUNT`,
    `field: 'totals.vatNotWithheld'`), as a net amount, a VAT or a total of that size is: see below.
  - `IVANoRetOtrMnda` (field 137) is not written: the library writes `OtraMoneda` on an export document alone, the only
    type that takes `exchangeRate`, and an export document carries no withholding. The format leaves the field
    optional on a 46, 56 and 61 (page 35).
  - A sales book already worked out the same amount for a sale line of these types (field 37 of the sales detail of
    the format of the books, page 25: "IVA no retenido= Monto IVA -IVA retenido parcial- IVA Retenido Total"); the
    document and its line now carry one figure. The purchase line of the one who issued the purchase invoice carries it
    too: see below.
  - **What to change:** nothing in a call that gives neither a withholding of a purchase nor a `vatNotWithheld`. A
    TypeScript `switch` over `DocumentWarning['rule']` that names every member has one more to name,
    `vatNotWithheld`. Totals worked out and totals given by hand change too: see below. Nothing of this has been sent
    to the SII.

### Changed

- **What is signed and verified is read with the line ends of XML 1.0, so a U+0085 is digested as the character it is**
  (`signDocument`, `issueDocument`, `signEnvelope`, `signEnveloped`, `signRootElement`, `verifyDocumentSignature`,
  `verifyEnveloped`, `verifyReceivedDocuments`, `verifyTransmittedEnvelope`, `verifyCafSignature`). XML 1.0 has a
  reader take CR LF and a lone CR for a line feed, and nothing else (section 2.11); the DOM parser under these
  functions also took U+0085 (NEL) and U+2028 (LS) for one, as XML 1.1 does. So a document with a U+0085 in a text
  was signed over a digest with a line feed in its place: the library found it valid, and `xmllint --c14n`, or any
  other reader of XML 1.0, worked out another digest than the one it carried. The other way round, a document, a stamp
  or a CAF that other software had signed over the character itself was told as invalid. The parser is now asked for
  the line ends of XML 1.0, the ones the library's other parser already had, and both read the same text.
  - CR LF, a lone CR and a reference (`&#13;`, `&#x85;`, `&#x2028;`) read as before, and a text with neither character
    is signed and verified as before, byte for byte.
  - The `details.reason` of an `XML_PARSE_FAILED` that only that parser raises no longer ends with the line and column.
  - The `xml` of a received document (`verifyReceivedDocuments`) writes a raw U+0085 or U+2028 as a reference, where it
    wrote the line feed it had read. It verifies again as it did, whichever line ends its reader has.
    `bookEntryFromDocument` reads those two references as the characters; `parseXml` keeps a reference as it is
    written.
  - The printed sample (`parsePrintableDocuments`) reads a U+0085 and a U+2028 as a space, written as they are or as
    those references: its font has neither character. So a document that holds one in a printed field can be drawn, but
    for a raw U+2028 in one of the two names its stamp repeats, the receiver's and the first line's, which the barcode
    of the stamp cannot write (`ENCODING_UNSUPPORTED_CHAR`, as before). A description that 0.18.0 printed on two lines,
    from the `xml` of a received document, is printed on one, and a reference already in a file, which 0.18.0 printed as
    its own text, is printed as a space.
  - A long line that ends in U+2028 or U+2029 no longer takes the parser a time that grows with the square of its
    length: 80,000 characters took five seconds with U+2029, which a received file could carry. The parser is no longer
    asked for the position of each node, so the `reason` of what it refuses no longer ends with `@#[line:…,col:…]`.
  - **What to change:** nothing in a call. A document, an envelope, an answer or a book that 0.18.0 or an earlier
    version signed over a raw U+0085 or U+2028 no longer verifies, here as in any other reader of XML 1.0: its digest
    is not that of its text, and only signing it again gives one. One signed over the character by other software, or
    stamped with it, now verifies. What the SII answers to either has not been seen.

- **The printed sample prints the VAT not withheld under the total, apart from the amounts that add up to it**
  (`renderPrintedSample`, `renderPrintedSamples`, `writePrintedSamples`; `dte-sdk/pdf`). The totals wrote `IVA No
  Retenido` among their amounts, between the withholdings and `Monto Total`, on the sheet and on continuous paper, and
  the block of another currency did the same before its own `Monto Total`. Formato DTE 2.5 leaves the VAT not withheld
  out of the total (field 124, `MntTotal`, page 32, and field 138, `MntTotOtrMnda`, page 35), so the column did not
  add up: a purchase invoice of 10.000 net that withholds 4 % of it under code 34, its VAT not withheld given by hand,
  printed `Monto Neto $10.000`, `IVA (19%) $1.900`, `IVA RETENIDO TRIGO (4%) -$400`, `IVA No Retenido $1.500` and
  `Monto Total $11.500`. The format marks
  the field to be printed (fields 118 and 137, print column I, "Debe estar impreso", page 11), so the row stays, with
  the amount the document carries (`IVANoRet`, `IVANoRetOtrMnda`), never worked out again, and none at zero; it now
  prints under its own total in a row of its own, a small gap below the total on the sheet and half a gap on the roll,
  with its label and its style as before. In the block of another currency it goes under that block's total; a
  document that carries it in pesos too has the block of another currency stand as far below the row in pesos. On a
  document whose totals the library works out, the amounts left above each total add up to it, with the signs they
  print, but for an additional tax on an exempt invoice (34), which prints its exempt amount and its deposit guarantee
  alone, as before; on totals given by hand or a third party's, a withholding prints with the sign its name gives it (a
  minus on a VAT withheld), whichever way the total took it. A global adjustment, printed above the net amount it is in
  already, and the bases of the slaughter of meat and of the margins of trade (`MntBase`, `MntMargenCom`) still print
  among them, as before, though the total adds none of them. No source read says where the row goes: its place is the
  library's.
  - Since 0.18.0 the row reaches more documents: every purchase invoice and note of one whose totals the library works
    out with part of the VAT withheld carries it (see above), as well as one whose totals were given by hand with it
    and one of a third party that carries it.
  - The totals of a document that carries it take the gap more: 6 points on the sheet and 3 on the roll for each row
    of the VAT not withheld, and as much again where the block of another currency follows the row in pesos, so 18 and
    9 on a document that carries it in both currencies. A document that ended within those points of the 33 cm of a
    page now goes on to a second one, where the totals, the acknowledgement box and the stamp go with the last line of
    the detail, as any document that needs a second page does. A document that carries none prints as before, byte for
    byte.
  - **What to change:** code that compares the text a sample prints, or prints it and reads it back, finds `IVA No
    Retenido` and its amount after `Monto Total` and its amount, in pesos and in the other currency, and the page
    taller by the gap; code that read the rows above the total as its addends can take them all but a global
    adjustment and the two bases, on a document whose totals the library works out and that is not an exempt invoice.
    Nothing for a document without a VAT not withheld.

- **The certification run stops before it answers an exchange set with no document addressed to the company**
  (`runExchange`, `runCertification`, `receiptsForEveryDocument` of both; `ExchangeOutcome` and `RunStop` with
  `noDocumentForCompany`; `dte-sdk/portal`). The certification manual has the SII send its documents "al contribuyente
  postulante", who answers each with its acceptance or rejection (page 27), and the stage passed once the SII has
  "verificado la consistencia de las respuestas" (page 28). When no document of the set was addressed to the company,
  `createExchangeAnswers` signed a receipt of goods for every document, since `EnvioRecibos_v10.xsd` admits no empty
  file, and `runExchange` went on: it uploaded the three answers and confirmed the exchange, which moves the
  application to the printed samples, and said so in the portal client's logger and in its `detail`. Such a set most
  likely means a wrong company RUT or the set of another company. Unless `receiptsForEveryDocument` is true, the step
  now keeps no answer and validates the user on the portal, as on every run: an exchange the portal shows completed
  or out of reach ends as before (`alreadyDone`, `notInExchange`), and otherwise the step stops there, nothing
  uploaded nor confirmed, with the outcome `noDocumentForCompany`, the state as it came and a `detail`, said also in
  the logger with the number of documents, that tells what to check and what to do: the company RUT (the one the
  run's state holds), the set given (`exchangeSetXml`) or saved as `intercambio/set-intercambio.xml`, or the option.
  `runCertification` ends with the stop `noDocumentForCompany` and the same `detail`, the stage still `exchange`.
  - The set is kept as before, given, kept or downloaded, so a later run with the company's set given or saved in its
    place, or with the option, goes on from there, and one with nothing changed stops again.
    `receiptsForEveryDocument: false`, passed on purpose, stops like an absent option; `true` answers such a set as
    before, with a receipt for every document and the same warning and `detail`. A set with any document addressed to
    the company is answered as before. `createExchangeAnswers` does not change: it still answers such a set with a
    receipt for every document and says so in `noDocumentForCompany`.
  - **What to change:** a run that answered such a set stops now: check the company RUT of the run's state and the
    set, or pass `receiptsForEveryDocument: true` to answer it as before. A TypeScript `switch` over `ExchangeOutcome`
    or `RunStop` that names every member has one more to name, `noDocumentForCompany`, and code that handles
    `stopped: 'exchange'` does not see this stop. Nothing of this has been sent to the SII.

- **The sale line of an invoice that withholds holds the total of its document** (`createPurchaseSalesBook`,
  `bookEntryFromDocument`). A sale line of a type that takes neither `totalVatWithheld` nor `partialVatWithheld` (the
  SII's validation 31 gives them to settlements, settlement invoices, purchase invoices and their notes alone) carries
  a withholding of the VAT among its other taxes, under its code, which is how `bookEntryFromDocument` books an invoice
  (33) or an exempt invoice (34) that withholds by a change of subject, its totals given by hand or, for the whole VAT,
  worked out with `withholdVat`. The book added it to the total of the line, as field 36 of the sales detail of the
  format adds a "Retención anticipo", where the document takes it off, as `createDocument` holds totals given by hand
  (field 124 of Formato DTE 2.5 names the VAT withheld of a purchase invoice alone), and so does the SII's validation
  33 ("menos las Retenciones"): an invoice of 100.000 net with 8.000 withheld under code 33, built with a total of
  111.000, came out in `totalMismatches` with 127.000 expected, and `strictTotals` refused the book. Every code of VAT
  withheld on a purchase (15, 30 to 34, 36 to 39, 41, 47 to 49, 301, 321, 331, 341, 361, 371 and 481) now comes off the
  total of such a line, on every type outside validation 31, as it comes off a purchase line: the line of that invoice
  adds up at 111.000, with and without `strictTotals`, and its book validates against `LibroCV_v10.xsd`.
  - A withholding the table of codes gives a sale, the VAT on gold (46) or the tax of the newspaper vendors (53), has
    no side of the total that field 124 states, and `createDocument` takes totals given by hand beside one whatever
    their total. A sale line of any type now holds the total that adds them and, when that is the total it carries,
    the one that takes them off, every such withholding of the line one way or the other; a line without a total is
    written with the one that adds them, as before.
  - What stays as it was: a purchase line, which takes the withheld VAT off and adds a withholding of a sale; the sale
    line of a settlement, a settlement invoice, a purchase invoice and a note, whose withheld VAT goes in its own
    fields, and a code of withheld VAT that a line given by hand leaves among its other taxes there, which is added;
    code 60, which comes off both sides; and every other code, those the table of codes does not describe (16, 40, 54,
    55) included, which adds. The summaries add up the other taxes by code (`TotOtrosImp`) as before, and their totals
    (`TotMntTotal`) are the totals of the lines.
  - **What to change:** a sale line given by hand, of a type outside validation 31, whose total adds a withholding of
    the VAT, as field 36 reads it, is now reported in `totalMismatches` with the total that takes it off, and refused
    with `strictTotals`: give the total of the document. One given without a total is written with the withholding
    taken off (`MntTotal`, and `TotMntTotal` in the summaries), where it was added. A line taken from a document by
    `bookEntryFromDocument` changes only where the document's total takes a withholding off, which now adds up, and
    where an invoice or an exempt invoice adds a withholding of the VAT beside a withholding of a sale or a code the
    table of codes does not describe (16, 40, 54, 55), beside which `createDocument` holds no total, and is now
    reported. A line given without a total whose `periodAmount` was worked out with the withholding added is now told
    by validation 34. A line given with no net, exempt, VAT or total whose withholding of the VAT cancels another of its
    taxes now totals nothing and is refused on an invoice (`INVALID_AMOUNT`, validation 28), where it was written with
    the sum of the two. Totals of the period kept from a book built before this change and passed back as
    `previousTotals` hold such a line with the withholding added: an adjustment that removes it without a total now
    takes off the total that takes the withholding off, and leaves the difference in `TotMntTotal` of the summary of
    the period, without a word. Give the removed line the total it was sent with, or build the kept totals again,
    before such an adjustment. The certification runner, whose sales book carries no other taxes, books as before.
    Nothing of this has been sent to the SII.

- **The issuer's phone and e-mail and the receiver's e-mail are held to their schema on every type** (`issuer.phone`,
  `issuer.email` and `receiver.email` of `createDocument` and `findTextProblems`; `FIELD_LIMITS` gains `Telefono` and
  `CorreoEmisor`). Each root of `DTE_v10.xsd`, `Documento`, `Liquidacion` and `Exportaciones`, declares in `Emisor`
  `Telefono`, a `FonoType` held to 20 characters that may come twice, and `CorreoEmisor`, a `MailType` of 80, and in
  `Receptor` `CorreoRecep`, a `MailType` of 80 (lines 397, 407 and 625, 2651, 2661 and 2775, and 3859, 3869 and 4046
  of the copy in `tests/fixtures/xsd`); Formato DTE 2.5 gives them 20, 80 and 80 characters, optional on every type
  (fields 35, 36 and 59 of the header, pages 17 and 20). Only a receipt held its receiver's e-mail to that: on every
  other type the three were written as they came, so one with a character ISO-8859-1 has no form for was built,
  stamped and signed, its folio spent, and refused with `ENCODING_UNSUPPORTED_CHAR` when the envelope was encoded for
  the upload, and one past its length failed the schema. Each is now checked before stamping, on every type but a
  receipt.
  - Both e-mails go through the check of a receipt's: written as the address they are, trimmed and composed (NFC),
    quotes and apostrophes kept, and left out when empty, blank or `null`; refused when not a text (`INVALID_OPTION`
    on `issuer.email` or `receiver.email`), with a character ISO-8859-1 has no form for or a control character, a tab
    and a line break among them (`ENCODING_UNSUPPORTED_CHAR` on `CorreoEmisor` or `CorreoRecep`, its `index` on the
    composed text), and past 80 characters (`FIELD_TOO_LONG`).
  - The issuer's phone is read as every other text: sanitized, held to 20 characters once sanitized (`FIELD_TOO_LONG` on
    `Telefono`; `ENCODING_UNSUPPORTED_CHAR` for a letter, a digit or a sign with no form in ISO-8859-1) and left out
    when it reads as nothing or is `null`. A number, a bigint or a boolean is written as its text; an object, a function
    or a symbol is refused (`INVALID_OPTION` on `issuer.phone`). The schema takes a second `Telefono`, so two phones may
    be given as a list, as `fromSiiDocument` gives those of a document that has two: each is read as one alone is, one
    that reads as nothing is left out, one left alone is carried as a text, and a list of more than two is refused.
    `Issuer.phone`, and the `Telefono` of `SiiEmisor`, are typed `string | readonly string[]`. A phone with a
    typographic dash or space, a full-width digit or a sign sanitizing writes in ISO-8859-1, which the encoding refused,
    is now written.
  - `findTextProblems` lists the three with every other text problem, in the order of the build: the issuer's phone
    and e-mail after its business activity, the receiver's e-mail after its contact.
  - A receipt (39, 41), whose `Emisor` has neither element, carries the issuer's phone and e-mail as they come,
    unread, and does not write them, as before; its receiver's e-mail and phone are checked as before.
  - **What to change:** an e-mail of the issuer or of the receiver with a tab, a line break, another control character
    or a character from U+0080 to U+009F inside it, or given as anything but a text (a number, a boolean, a date, an
    object or a list, one that holds a single address among them), built a document the schema and the encoding took,
    and is now refused: give the address as a text. So is a phone given as an object, or as a list of more than two:
    give one text, or two in a list. A phone past 20 characters, such as a number with its extension or two numbers in
    one text, which the schema refused, is refused before stamping: give a number of 20 characters at most, or two of
    them in a list. White space around an e-mail or a phone is not written, a phone's quotes and apostrophes are dropped
    and its typographic dashes and spaces written plain, and an empty or blank text, or `null`, writes no element where
    it wrote one empty. A phone given as a number is carried in the `Document` as a text. TypeScript code that reads
    `header.issuer.phone`, or `Telefono`, as a `string` has to take a list too, and a type that is exhaustive over the
    keys of `FIELD_LIMITS` has two more. Nothing of this has been sent to the SII.

- **A text with a character from U+0080 to U+009F is refused, whatever brings it to the XML, and U+007F is dropped**
  (`sanitizeText`, `truncateText`, `createDocument`, `findTextProblems`, `buildXml`, `buildDdString`, `stampDocument`,
  `buildDocumentXml`, `signDocument`, `issueDocument`, `buildEnvelopeXml`, `signEnvelope`, `createPurchaseSalesBook`,
  `createGuideBook`, the builders and signers of the three books, `createReceptionAnswer`, `createResultAnswer`,
  `createGoodsReceipts`, `unstable_createAssignment`). ISO/IEC 8859-1, the encoding the SII asks
  its files in, gives those 32 codes no character. A text has one when it was decoded with another encoding than its
  own: the byte 0x85 is the ellipsis of a text in Windows-1252, 0x80 its euro, and 0x91 the second half of an `Ñ` in
  UTF-8, and `buffer.toString('latin1')` gives each of them as it is. The library wrote them as they came, so a
  `MUÑOZ` decoded so was signed as `MUÃOZ` with a character nobody sees in it, its folio spent; U+0085 among them is a
  line feed to a reader that follows XML 1.1, which works out another digest than one of XML 1.0; and the printed
  sample of a document with any of them could not be drawn. Each is now `ENCODING_UNSUPPORTED_CHAR`, as the e-mail of a
  receipt's receiver with one already was, with the field, the index and the code point in `details`.
  - A text of `createDocument` is refused before a folio is stamped, with the element in `details.field`, and
    `findTextProblems` lists it with its path. A text `createDocument` passes on as it comes (those of `options`, such
    as `paymentTermsNote`, the codes of a line and the folio of a reference), one of a `Document`, a book or an
    envelope put together by hand and a time given as a text (`signedAt` of a document or an envelope, and
    `stampedAt`) are refused when the XML with them is written, a document's after its stamp.
  - Every text of an answer is held to it: the name, the phone and the e-mail of the contact, the name of the file,
    the glosses and the place of a receipt of goods. So is the id of the envelope it answers, which it repeats.
  - What is read from a document already signed loses them, since nobody can change that document: the name of the
    debtor in the sworn statement of an assignment, and the name on the line `bookEntryFromDocument` and
    `guideEntryFromDocument` give. A document, a receipt or a CAF that a file carries whole goes in as it was signed.
  - No source of the SII says what it does with these characters. The guide to issuing asks for "sólo caracteres
    codificados de acuerdo al estándar ISO-8859-1" in the two texts of the stamp and warns against changes of encoding
    (section A.2.4, page 19 of its version of October 28, 2021), and names none, so refusing them is the library's own
    choice. U+007F, the delete character, has no such origin and nobody sees it: it is dropped, as the control
    characters XML 1.0 forbids are, but in an e-mail of a document, which is refused with it, as the e-mail of a
    receipt's receiver already was.
  - **What to change:** a text that is refused was decoded with the wrong encoding: decode its bytes with their own,
    `new TextDecoder('utf-8').decode(bytes)` for UTF-8 and
    `new TextDecoder('windows-1252').decode(bytes, { stream: true })` for Windows-1252, and give it again. The
    `stream` option matters in Node 22: without it, its `windows-1252` decoder gives these codes back as they were. A
    caller that rather drops them does so before the call. A certification test set is not decoded by the caller:
    `runCertification` reads the portal's pages one character per byte, so a set written with one of these bytes is
    now refused when its document is built, a national set after the folio of that document was taken and an export
    set before any folio. Nothing of this has been sent to the SII.

- **A book whose summary of the period carries a total below what `LibroCV_v10.xsd` admits is refused**
  (`createPurchaseSalesBook`). The summary of the period is the totals kept in `previousTotals`, the lines with their
  sign, a line with `adjustment: 'remove'` taking its count and its amounts off, and `summaryOnlyTotals`, as "Formato
  de Información Electrónica de Compras y Ventas" 3.0 has it ("El Resumen período debe totalizar todos los segmentos
  enviados más el de ajuste (considerando el signo)", page 10), and nothing held a total of it to zero or above. In
  `TotalesPeriodo` the schema types `TotDoc` as a `nonNegativeInteger`, `TotAnulado`, `TotOpIVANoRec` and
  `TotOpIVAUsoComun` as `positiveInteger`, and twenty amounts as `MontoType`, "Monto 18 digitos (mayor o igual a
  cero)". An adjustment that removed a line over no kept totals wrote `TotDoc` -1, and one that removes a purchase
  line with the VAT not withheld (see below) over totals kept without it writes `TotIVANoRetenido` -11 000; both were
  built and signed without a word, and the schema refuses them. After every check the book already makes, it is now
  refused with `INVALID_AMOUNT`, the field in `details.field`, the type of the row in `details.type` and the value in
  `details.actual`, at the first row of the summary of the period that carries, below zero, a count (`documentCount`,
  `voidedCount`, `commonUseVatCount`, `nonRecoverableVat.count`) or a `MontoType` amount (`fixedAssetNetAmount`,
  `fixedAssetVatAmount`, `nonRecoverableVat.amount`, `commonUseVat`, `commonUseCredit`, `lateVat`, `freeZoneTax`,
  `nonCreditableTax`, `totalVatWithheld`, `partialVatWithheld`, `constructionCredit`, `containerDeposit`,
  `vatNotWithheld`, `domesticTickets`, `internationalTickets`, `cigars`, `cigarettes`, `processedTobacco`,
  `vehicleTax`). The credit of the common-use VAT is held where the book writes it, beside that VAT, and the credit of
  a tax with a factor (`TotCredImp`, the factor by the tax, rounded as the book writes it) as `otherTaxes.amount`,
  with the tax in `details.taxCode` and the credit in `details.actual`. A book refused for something else keeps its
  error: a line or a row the SII's validations reject, a line total off the formula with `strictTotals`, a common-use
  VAT without its factor, an `id` the XML does not take.
  - A `ValorType` amount below zero still builds, as before: `exemptAmount`, `netAmount`, `vatAmount`, `ownVatAmount`,
    `thirdPartyVatAmount`, `otherTaxes.amount` (`TotMntImp`), `settlement`, `totalAmount`, `nonBillableAmount` and
    `periodAmount`. The format admits negative values in settlements and settlement invoices (changes 6 and 7 of 2005,
    page 4) and in `TotMntImp` ("ahora se aceptan montos negativos", change 2 of 2006, page 3), and of the summary of
    the period of a sales book gives `TotValComNeto`, `TotValComExe` and `TotValComIVA` "Puede ser negativo" and
    `TotMntNoFact` and `TotMntPeriodo` "Valor puede ser negativo" (page 20); its general rule, "En general, los datos
    deberán ser positivos, excepto que se indique lo contrario en forma expresa" (page 10), is not held. The summary
    of a segment, whose every count the schema types as an `integer` and every amount as a `ValorType`, and of which
    the format says "todos los campos numéricos del Resumen Segmento pueden ser negativos" (page 10), is not looked
    at, and a `partial` submission carries no summary of the period.
  - A count the schema types `positiveInteger` is left out at zero, as before, and so is every `MontoType` amount but
    `TotMntIVANoRec` and the two credits, which the schema takes at zero: a summary of the period at zero builds and
    validates. No option bears on the check: `strictTotals` throws on a line total alone, before it, and the factors
    only decide whether the two credits are written. A credit of a tax below zero that rounds to zero is written as
    before, `-0`, which the schema takes.
  - The certification runner sends a book again as an adjustment over the totals it kept and adds its lines, never
    removes one: its sales, purchase and exempt purchase books, sent whole or as an adjustment over the totals kept or
    none, carry no count below one and no `MontoType` amount below zero in the summary of the period, and none is
    refused.
  - **What to change:** an adjustment that removes a line takes off of the kept totals everything the line carries,
    and one from each count the line enters. Kept totals that lack an amount the removed line carries (the VAT not
    withheld of a purchase line, which a book built before the change below did not write, among them), or a count
    `BookTotals` leaves optional (`commonUseVatCount`, `voidedCount`, `nonRecoverableVat.count`), refuse the book when
    that takes the field below zero: add it to the kept totals, or keep again `book.periodTotals` of a book built from
    the lines the SII holds, before the adjustment. A line removed that was never sent, or removed over no kept totals, takes off what the
    summary never held: pass the totals of the period the SII holds in `previousTotals`, and leave out a line it never
    received. Code that built such an adjustment without `previousTotals` and wrote its own `periodTotals` on the book
    afterwards passes the totals the SII holds in `previousTotals` instead. A book with a factor for a tax
    (`additionalTaxFactors`) whose credit notes carry that tax with a negative sign (`creditNoteSign: 'negative'`) is
    refused by the credit of their row, which the schema already refused: book the notes with the sign they have by
    default, or leave the factor of that tax out, and its credit with it.
  - The check tells no more than a total below zero. Kept totals that lack a line removed or a field it carries still
    give a book when the other lines of the type make up for it: over totals kept without its VAT not withheld, a
    purchase line of 11 000 not withheld removed and added again with 16 500 writes `TotIVANoRetenido` 5 500, not
    16 500, and a line removed that the SII never received leaves the count of the others one short. The schema takes
    both, and the book carries no warning; of the summary of the period of an adjustment the format says it must
    correspond to the totals of every segment received, the adjustment included, or the submission is refused
    (page 11). Nothing of this has been sent to the SII.

- **The purchase line of a purchase invoice, or of a note of one, that the book owner issued and that withholds part of
  its VAT carries the VAT not withheld** (`bookEntryFromDocument` with `operation: 'purchase'`). "Formato de Información
  Electrónica de Compras y Ventas" 3.0 gives the purchase detail `IVANoRetenido`, conditional, "la diferencia entre el
  IVA total y el IVA Retenido parcial", used "sólo en Facturas de Compra emitidas y Notas de Crédito y Débito asociadas"
  (field 26, page 37), and the SII's "Ejemplos de Registro de la Información de Compras" 3.1 books a purchase invoice
  issued with 10 % of its VAT withheld under code 36 with "9.000" of VAT not withheld beside the withholding (section
  2.2, page 7). The purchase line wrote the withholdings in `otherTaxes` and no `vatNotWithheld`. On a purchase invoice
  or a debit or credit note of a purchase book (45, 46, 55, 56, 60, 61) whose issuer is the book owner (`bookRut`), the
  one who issued it, as field 26 has it ("Facturas de Compra emitidas"), it now carries, beside them, the VAT less every
  withholding of the VAT among them (codes 15, 30 to 34, 36 to 39, 41, 47 to 49, 301, 321, 331, 341, 361, 371 and 481,
  those the sale line books in its own fields), written when that is above zero: the amount the sale line of the same
  document carries where that line is built (field 37 of the sales detail) and the one `calculateTotals` works out for
  the document (`IVANoRet`), so the three agree. A document whose withholdings take the whole VAT, by code 15 or by
  codes at the rate of the VAT, carries none, as section 2.1 of the same examples books one (page 6); code 49, which
  withholds nothing, leaves the whole VAT, as on the sale line; a withholding of a sale (46, 53) is not taken off; and
  totals given by hand give the line what their withholdings leave, whatever `vatNotWithheld` they carry. One that is
  not that is told on the document already, with the `vatNotWithheld` warning, save beside a withholding of a sale (46,
  53) or a code whose side of the total the table does not give (16, 40, 54, 55), where the document holds nothing and
  keeps it without a word. A note a supplier issued is one the book owner received: its purchase line carries none, as
  before, and is negated as before. Whether a note references a purchase invoice is not looked at, as on the sale line.
  The withholdings stay in `otherTaxes` and the total is the document's, as before: field 25 of the purchase detail, as
  the SII's validation 16 of a purchase line, leaves the VAT not withheld out of the total. Any other type carries none,
  as before, and a line written by hand with one is taken as given on any type.
  - A withholding given without its rate is taken off as well: it stays in `OtrosImp`, whose `TasaImp` the schema leaves
    optional, while the sale line of the same document refuses it (`MISSING_FIELD`), as before. Field 22 of the purchase
    detail asks for the rate there ("En el caso de Facturas de compra emitidas se debe indicar la tasa de retención",
    page 37), and such a line goes out without it, as the document gave it. A withholding below zero, which totals given
    by hand may carry, leaves more than the VAT on both lines; the purchase book builds, signs and validates with it,
    where the sales book refuses the sale line's `IVARetParcial` below zero (`INVALID_AMOUNT`), as before.
  - The book adds it up by type into `vatNotWithheld` of its summaries, and the codec writes `IVANoRetenido` and
    `TotIVANoRetenido`, as it did for a line written by hand. The format gives `TotIVANoRetenido` to the summary of a
    segment "Sólo para Facturas de Compra" (field 22, page 31) and to the summary of the period as "Totales del período"
    (field 26, page 34). Read to the letter, field 22 leaves out the rows of the notes (56, 61), where the library
    writes it as well, as it adds up every field by type; the change 9 f) of 2005 admits the field on the detail of
    those notes ("Se admite en el detalle del libro de Compra indicar IVA no Retenido también para las Notas de Crédito
    y de Débito asociadas a Facturas de Compra", page 4) and says nothing of the summary, the summary of the period
    names no type, the schema restricts none, and no source has been seen that gives it to the rows of the notes or
    refuses it there. None of the SII's validations of a purchase line (1 to 20) names it, and nothing refuses or tells
    it there. Signed purchase books with a 46 that withholds part of its VAT, its 56 and its 61, with code 49 and with
    two codes validate against `LibroCV_v10.xsd`, sent whole and in a segment.
  - **What to change:** code that compares such a purchase line, its book or its XML finds the new key and elements;
    code that added `vatNotWithheld` to the line itself can leave it to the library. Totals of the period kept from a
    book built before this change and passed back as `previousTotals` lack `vatNotWithheld`: an adjustment that
    removes or corrects such a line gives `TotIVANoRetenido` of the summary of the period less than the period holds.
    Below zero, the book is refused (`INVALID_AMOUNT`, `field: 'vatNotWithheld'`; see the summary of the period
    above); at zero or above, as when the corrected line carries more than the one removed, it is written short,
    without a word. Add to the kept totals the VAT not withheld their lines now carry, or build them again, before
    such an adjustment. Nothing of this has been sent to the SII.

- **A credit note whose purchase line carries the VAT not withheld is refused with a negative sign**
  (`creditNoteSign: 'negative'` of `bookEntryFromDocument`). `IVANoRetenido` is a `MontoType` of `LibroCV_v10.xsd`, from
  zero up, and the format has the amounts of a purchase line negative on a settlement and a settlement invoice alone
  (fields 13 to 15 and 25 of the purchase detail, pages 36 and 37). A credit note (61) the book owner issued that
  withholds part of its VAT, or that carries code 49 beside a VAT, booked on the purchase side with a negative sign,
  was built with its VAT and its withholdings negated; it now throws `INVALID_OPTION` with `field: 'creditNoteSign'`,
  as its sale line already did. A check that comes before it, of the RUT of the book or of the exchange rate, keeps
  its error. One whose withholdings take the whole VAT, or that has no VAT, writes none and is negated as before, and
  so is one a supplier issued.
  - **What to change:** book such a credit note with the default positive sign, as the format has it, or write its
    line by hand.

- **A debit or credit note of a purchase invoice that the book owner issued, booked on the purchase side, is marked as
  issued by it** (`issuedByBookOwner` of `bookEntryFromDocument` with `operation: 'purchase'`, written as `Emisor`).
  "Formato de Información Electrónica de Compras y Ventas" 3.0 gives the purchase detail `Emisor`: "Sólo aplica para
  Nota de Débito o de Crédito emitida por el contribuyente que genera el libro. Se debe anotar un 1 si la Nota de Débito
  o Crédito afecta a una Factura de Compra." (field 2, page 35). The SII's "Ejemplos de Registro de la Información de
  Compras" 3.1 books a debit note of a purchase invoice with a 1 in the column "Notas de Débito o Crédito por Facturas
  de Compra" (section 2.4, page 9), and its "Registro de Compras. Ejemplos de Ingreso de Documentos Tributarios no
  Electrónicos en el Registro de Compras" 1.0 (2017), of the purchase register and of paper documents, books the same
  note with a 1 and adds: "en caso que no se informe el campo “Notas de Débito o Crédito por Facturas de Compra”, la
  Nota de Débito o Crédito emitida, se entenderá consignada en el Registro de Compras como recibida y no como emitida"
  (page 8). The library did not infer the field: a line built from such a note went out without it unless the caller
  spread it in. A debit or credit note of a purchase invoice (55, 56, 60, 61, the notes field 26 gives the VAT not
  withheld to) whose issuer is the book owner now carries `issuedByBookOwner: true` on its purchase line, with or
  without a withholding and with either sign, and the codec writes `<Emisor>1</Emisor>`. The note is taken to be on a
  purchase invoice of the book owner by its issuer and its type, as the VAT not withheld takes it: its references are
  not looked at. An export note (104, 106, 111, 112) is on an export invoice, never on a purchase invoice, and carries
  none, as before; validation 19 lets a line written by hand carry it there, and the book writes it. A sale line, a note
  a supplier issued, a note booked on the purchase side by its receiver, and a document that is not a note carry none,
  as before. Signed purchase books with a 46 and such notes, with no withholding, with the whole VAT withheld and with
  part of it withheld, validate against `LibroCV_v10.xsd`, sent whole and in a segment.
  - **What to change:** every debit or credit note of a purchase invoice (55, 56, 60, 61) that the book owner issued,
    booked on the purchase side, now carries `issuedByBookOwner` and, in the XML, `Emisor`; code that compares such a
    line, its book or its XML finds the new key and element. A caller that spread `issuedByBookOwner: true` into such a
    line can stop, and one that spreads it into an export note keeps doing so; one that books such a note as received
    spreads `issuedByBookOwner: false` into its line, and no `Emisor` is written. Nothing of this has been sent to the
    SII.

- **A received document with a special credit of construction companies reads it, and books it on both sides**
  (`fromSiiDocument`, `bookEntryFromDocument`). A document read from the SII's shape now carries `slaughterBase`,
  `marginBase` and `constructionCredit` where its `MntBase`, `MntMargenCom` and `CredEC` were dropped, and the book
  reads the credit. A document with `CredEC` was booked with its total and no credit on either side, and each line was
  reported in `totalMismatches`, its total being the amounts less a credit the line did not carry. Now its sale line
  carries `constructionCredit` (`CredEC`, summed into `TotCredEC`) beside the same total, and its purchase line, which
  the format gives no field for the credit, carries a total that is the document's `MntTotal` plus its credit, the
  amounts with the whole VAT as fields 15 and 25 of the purchase detail have it; neither is reported. A credit note
  with a credit booked with `creditNoteSign: 'negative'` on a sale line is refused (`INVALID_OPTION` on
  `creditNoteSign`), where it was booked negated without its credit.
  - **What to change:** code that books received documents with a credit and reads the total of a purchase line gets
    the document's total plus its credit, not its `MntTotal`; to book the `MntTotal` as it is, set `totalAmount` on
    the line, and the book reports it in `totalMismatches` as before. Code that took those lines from
    `totalMismatches` no longer finds them there. A credit note with a credit goes on a sale line with the positive
    sign. A document without `CredEC` is booked as before.

- **A received document with the handling of the wood or a supplier of the issuer reads them** (`fromSiiDocument`).
  A document read from the SII's shape now carries `woodHandling` where its `ManejoMadera` was dropped, and its issuer
  carries `supplierRut` and `supplierName` where its `RUTProveedor` and `RznSocProveedor` were. A `ManejoMadera` that
  is not an element with children (`null`, an empty element or text alone, read as a text, a repeated element, read
  as a list, or an empty object) is read as no block, as before; a block in part is read in part, as every other
  element is. The RUT is checked with rut.ts, as every other RUT read: a `RUTProveedor` that is not a RUT, an empty
  one, a repeated one and `null` among them, each dropped before without a word, is now refused with `INVALID_RUT` on
  `Emisor.RUTProveedor`, and so is the whole read.
  - **What to change:** code that compares or stores the whole `Document` read, or its issuer, finds the new keys;
    code that reads documents whose `RUTProveedor` may not be a RUT handles `INVALID_RUT`. A document without them
    reads as before.

- **An area, a package, package types, a text of either or an identifier of another shape is refused, on every
  type** (`createDocument`). An area (`transport.customs`) or a package (`transport.customs.packages[i]`) is read as an
  object whose tag, as `Object.prototype.toString` gives it, is `Object`: a literal, an object made by a class of the
  caller's, or one with no prototype, each read as its fields, as before. Anything else is refused with
  `INVALID_OPTION` and the path in `details.field`: `null`, a list, a text, a number, a boolean, a function, and every
  other built-in object, a date, a `String`, `Number` or `Boolean` object, a map, a set, a pattern, an error and a
  promise among them; so are package types (`transport.customs.packages`) that are not a list, `null` included, a
  hole in that list (on `transport.customs.packages[i]`), and an `issuer.additionalId` or a text of the area or of a
  package that is an object, a list, a function or a symbol. Measured on the export documents (110, 111, 112) before
  this change: an area of `null` threw a `TypeError`, and one of any other of those shapes, a date or a map as much as
  a list or a text, was written as an empty `Aduana` on a 111 and a 112 and refused on a 110 for want of the
  receiver's country (`MISSING_FIELD`); package types of `null` were dropped, and of another shape threw a
  `TypeError`; a package of `null` threw a `TypeError`, and one of any other of those shapes was written as an empty
  `TipoBultos` on a 111 and a 112 and refused on a 110 for want of its marks; a hole in the package types was passed
  over, the `TotBultos` given written beside one `TipoBultos` fewer and the hole kept in the returned `Document`; and an
  identifier or a text of the area or of a package was written as `String` writes it: an object as `[object Object]`,
  a list as its items joined by commas, a `String` object or an object with a `toString` of its own as that text
  (`Object('abc')` as a transport name wrote `<NombreTransp>abc</NombreTransp>`), a date as its words in the time zone
  of the process, a function as its source (`() => 'f'` wrote `() => f`, its quotes dropped) and a symbol as its
  description (`Symbol(s)`), each refused instead with `FIELD_TOO_LONG` when it did not fit its field (a date as the
  identifier or as a transport name). A number, a bigint or a boolean given as one of those texts is written as its
  text, as every other text is and as before: `false` writes `false`. A code or a weight of `null` is refused, as
  before.
  - **What to change:** an export document built from such a value is refused now: give the area and each package as
    an object, a literal or one of a class of the caller's, the package types as a list without holes, and the
    identifier and the texts as texts, or leave them out.

- **A certification run whose issuer carries an additional identifier issues every set** (`issueTestSet`,
  `issueReceiptsSet`, `runCertification`). The run takes one issuer for every set. It now writes its
  `additionalId` (`IdAdicEmisor`) on the documents whose type takes it without a word, a dispatch guide (52) and the
  export documents (110, 111, 112), and leaves it out of every other document, where `createDocument` would tell it
  (33, 34, 46, 56, 61) or refuse it (43, 39, 41); no document of a run carries a warning for it. Measured with the
  test sets of the suite and an issuer whose identifier is `LOC-42`: before, the basic, exempt, guide, purchase and
  settlement sets and the receipts set each stopped at its first document with `INVALID_OPTION` on
  `issuer.additionalId`, and the two export sets wrote it on their 3 and 3 documents;
  now the 8 documents of the basic set (33, 61, 56), the 4 of the exempt set (34, 61, 56), the 3 of the purchase set
  (46, 61, 56), the 4 settlement invoices and the 4 receipts are issued without it, and the 3 guides and the 6 export
  documents carry it. The simulation writes a fixed list of the issuer's fields, the identifier not among them, on
  every type, as before.
  - **What to change:** nothing, for a run whose issuer has no `additionalId`. A run that left it out of its issuer
    because a set stopped may give it back, to have it on its guides and its export documents.

- **A received document whose `Aduana` carries no element of the area reads no area** (`fromSiiDocument`). An
  `Aduana` that is `null`, an empty element or text alone (read as a text), a repeated element (read as a list), an
  empty object, an element whose children or attributes, as a reader of XML that keeps them gives them, are none of
  the area's (`<Aduana a="1"/>`), or one whose only child is an empty list of packages (`TipoBultos: []`), read before
  as `customs` of `null`, of the empty text, of an empty object or of `{ packages: [] }`, is now read as no area, on
  every type, as a `ManejoMadera` that is not an element with children is; an area in part is read in part, as before.
  `fromSiiDocument` agrees with `createDocument`, which writes no such area on a type of `Documento`: a document read,
  written back to the SII's shape and read again comes back the same. An empty `Aduana` that a 111 or a 112 writes for
  an area given empty is read back as no area.
  - **What to change:** code that read `transport.customs` of such a document finds no key where it found `null`, an
    empty text, an empty object or an empty list of packages. A document whose `Aduana` carries an element of the
    area reads as before.

- **A received document with tickets to a show reads them** (`fromSiiDocument`). A line read from the SII's shape now
  carries `showItem`, `principalRut` and `ticket` where its `ItemEspectaculo`, `RUTMandante` and `InfoTicket` were
  dropped. The reading does not look at the type: a line of an invoice or of any other document that carries them,
  which its schema does not declare, is read with them too, and `toSiiDocument` of that `Document` leaves them out, as
  the codec writes them on a receipt's line alone. The kind is read as the reader of XML gives it, as `IndExe` is, so
  it may be `'1'`, an empty text or a list where `LineItem.showItem` says `'01' | '02'`. An `InfoTicket` that is not an
  element with children (`null`, an empty element or text alone, read as a text, a repeated element, read as a list,
  or an empty object), or none of whose children the schema declares, is read as no ticket; a ticket in part is read
  in part, as every other element is. The RUT is checked with rut.ts, as every other RUT read: a `RUTMandante` on a
  line of any type that is not a RUT, an empty one, a repeated one and `null` among them, each dropped before without
  a word, is now refused with `INVALID_RUT` on `Detalle.RUTMandante`, and so is the whole read.
  - **What to change:** code that compares or stores the lines of the `Document` read finds the new keys; code that
    reads the kind takes the text the document carries, not only `'01'` or `'02'`; code that reads documents whose
    `RUTMandante` may not be a RUT handles `INVALID_RUT`. A document without them reads as before.

- **The printed sample of a document with tickets to a show prints them** (`parsePrintableDocuments`,
  `renderPrintedSample`). An item whose `Detalle` carries `InfoTicket`, of a receipt or, as the reading does not look
  at the type, of any other document, was printed with its name alone; its `PrintableItem` now carries `ticket`, and
  the sample prints the ticket's lines under its name, on the sheet and on the roll, so the item's row and the page
  are taller.
  - **What to change:** code that compares the `PrintableItem` of such a receipt finds the new key. A document without
    `InfoTicket` reads and prints as before.

- **A purchase invoice or a note of one that withholds part of its VAT by a code carries the VAT not withheld, and
  prints it** (`calculateTotals`, `createDocument`, `parsePrintableDocuments`, `renderPrintedSample`). Its totals were
  built without `vatNotWithheld` and its XML without `IVANoRet`; now they carry the VAT less the withholdings, and the
  printed sample, which printed `IVANoRet` where a document carried it (the format marks it I, "Debe estar impreso",
  page 11), prints its row, `IVA No Retenido`, under the total, apart from the amounts that add up to it (see the
  entry on where that row prints). A document whose withholdings take the whole VAT, or that carries no withholding of
  a purchase, is built and printed as before.
  - **What to change:** code that compares the totals of such a document, or its XML, finds the new key and the new
    element; code that added `vatNotWithheld` to those totals itself can leave it to the library.

- **Totals given by hand on a purchase invoice or a note of one whose VAT not withheld is not what its withholdings
  leave are told** (`createDocument`). A 46, 56 or 61 given by hand with a withholding that leaves part of the VAT and
  without `vatNotWithheld`, or with one that is not what is left, or with no withholding of a purchase and a
  `vatNotWithheld` other than zero, was built without a word; it is built the same and now carries a `vatNotWithheld`
  warning.
  - **What to change:** give `vatNotWithheld` as the VAT less the withholdings, and none where nothing is withheld, or
    leave the totals to the library.

- **A VAT not withheld of more than 18 digits is refused** (`totals.vatNotWithheld` of `createDocument`). One of 10^18
  or more was built, into an XML `DTE_v10.xsd` rejects (`IVANoRet` is a `MntImpType`, of 18 digits), and one of 10^21 or
  more was written with an exponent, `1e+21`. It is now `INVALID_AMOUNT` with `field: 'totals.vatNotWithheld'`, checked
  where one that is not a whole number above zero is, before the lines and the rest of the totals are looked at: an
  input wrong in more than one place may name this field first.
  - **What to change:** give an amount of at most 18 digits; no document the SII's schema takes carries a larger one.

- **The root, node, portal and printed sample entries weigh more** (minified and compressed with brotli, as `npm run
  size` measures them). `dte-sdk` goes from 57.47 kB to 60.28 kB, and its limit from 58 kB to 61 kB; `dte-sdk/portal`,
  which carries `createDocument` and the certification runner, from 115.36 kB to 117.94 kB, and its limit from 116 kB
  to 118 kB. `dte-sdk/node` goes from 10.32 kB to 10.51 kB and `dte-sdk/pdf` from 28.95 kB to 29.37 kB, within the
  limits they had, 11 kB and 30 kB. `dte-sdk/catalogs` (18.46 kB) and `dte-sdk/schemas` (25.11 kB) weigh the same.
  - **What to change:** nothing.

### Security

- **`node-forge` goes from 1.4.4 to 1.7.0**, still pinned to an exact version. Twenty-nine advisories published from
  2026-12-28 to 2026-12-30 cover 1.4.4 (13 high, 9 moderate and 7 low), and 1.5.0 patches the last of them. Three of
  them reached any app on dte-sdk that reads a signed file or a certificate file of someone else:
  [GHSA-hvfg-x766-5wj9](https://github.com/advisories/GHSA-hvfg-x766-5wj9) (high: a certificate whose reading takes a
  time that grows with the square of its size),
  [GHSA-6pgf-8pq2-6hv6](https://github.com/advisories/GHSA-6pgf-8pq2-6hv6) (high: a PKCS#12 with no bound on the
  iterations it declares) and
  [GHSA-gf9w-p28v-g2cc](https://github.com/advisories/GHSA-gf9w-p28v-g2cc) (moderate: a PKCS#12 changed without its
  password that still passes the check of its MAC). The seven of 2026-12-28 are
  [GHSA-q5xr-2c22-5qfr](https://github.com/advisories/GHSA-q5xr-2c22-5qfr) (high: a certificate changed by a
  misplaced `=` in its base64 still verified),
  [GHSA-9qhm-wq3j-j774](https://github.com/advisories/GHSA-9qhm-wq3j-j774) (high: the host name check of
  `forge.http`),
  [GHSA-j9p8-jr9h-jf4f](https://github.com/advisories/GHSA-j9p8-jr9h-jf4f) (moderate: restrictions of a certificate
  in the store of authorities not enforced),
  [GHSA-v27q-xm59-5w47](https://github.com/advisories/GHSA-v27q-xm59-5w47) (moderate: names with characters above
  U+00FF written to a certificate),
  [GHSA-4f24-j528-49r3](https://github.com/advisories/GHSA-4f24-j528-49r3) (low: a certificate changed to another
  encoding still verified),
  [GHSA-8vcw-c7rf-mfwq](https://github.com/advisories/GHSA-8vcw-c7rf-mfwq) (low: name constraints on one form of mail
  address) and
  [GHSA-cr65-7wx4-q5vw](https://github.com/advisories/GHSA-cr65-7wx4-q5vw) (low: name constraints on directory names
  of more than one attribute). 1.6.0 and 1.7.0 patch eight more, all moderate, and none of them reached dte-sdk; the
  five of 1.7.0 are
  [GHSA-48r5-wwq4-2qgr](https://github.com/digitalbazaar/forge/security/advisories/GHSA-48r5-wwq4-2qgr) and
  [GHSA-j6v4-636h-2898](https://github.com/digitalbazaar/forge/security/advisories/GHSA-j6v4-636h-2898) (`forge.tls`),
  [GHSA-5gg3-2xj6-mvj6](https://github.com/digitalbazaar/forge/security/advisories/GHSA-5gg3-2xj6-mvj6) (RC2 with a
  key in a buffer used twice),
  [GHSA-wvxr-g9gj-rrpp](https://github.com/digitalbazaar/forge/security/advisories/GHSA-wvxr-g9gj-rrpp) (the
  decryption of PKCS#7 messages) and
  [GHSA-v6p7-jm4p-3j8h](https://github.com/digitalbazaar/forge/security/advisories/GHSA-v6p7-jm4p-3j8h) (names hidden
  in a certificate request). 1.7.0 is taken for what it corrects in the reading of certificates, told below. Because
  the pin is exact, an app on an older release keeps 1.4.4 until it upgrades, unless it sets `overrides` itself.
  - **What reached dte-sdk:**
    - Every function that checks a signature with the certificate the file carries, which the signature does not
      cover: `verifyReceivedDocuments`, with `trustedCertificates` or without, `verifyDocumentSignature`,
      `verifyEnveloped`, `verifyTransmittedEnvelope` and the checks of the books among them. A file with a certificate
      of 80 KB made for it blocked the process under 0.18.0 for almost five seconds for each signature, and a larger
      one for longer; it now takes about fifty milliseconds.
    - `loadCertificateFromPkcs12`, for an app that takes certificate files from others: a PKCS#12 was worked out over
      any number of iterations it declared, and one changed without its password could still be loaded with it.
    - The check of who signed a received document, `verifyReceivedDocuments` with `trustedCertificates`. The
      certificate a document carries was still vouched for when changed by a misplaced `=` or given one more element
      after its signature; it is not now. Nor, through an authority, is one whose signed part or whose outer signature
      algorithm is written in another encoding. One with only the lengths around the whole certificate or of its
      signature written another way, which changes nothing it says, is vouched for as before, and so is one that
      matches a certificate given itself in `trustedCertificates` once both are encoded again. And of a certificate
      with an `issuerUniqueID` or a `subjectUniqueID` no extension was read: its `signer` came with a `rut` of `null`,
      also when a critical extension that dte-sdk does not know should have left it with none.
    - Of the other advisories: dte-sdk already takes as issuers only trusted certificates that are authorities, bounds
      the size of the keys it verifies with, checks one certificate at a time under the trusted ones, issues no
      certificate and reads no request for one, generates no key, decrypts no message, encodes no object identifier it
      is given, reads no mail address from a certificate, and uses none of `forge.tls`, `forge.http`, `forge.form`,
      `forge.kem`, `forge.ed25519` and AES-GCM; name constraints matter only under a trusted authority that states
      them; the padding of RC2, which an older PKCS#12 is encrypted with, is read after the MAC of the file when it
      has one; and what changed in the reading of a PEM text is told below.
  - **What it changes here:** what dte-sdk signs is the same, and so is what it reads from well-formed certificates,
    keys, PKCS#12 and CAF files, but for the certificates with a unique identifier. These are refused now:
    - A certificate with an element after its signature, or with one that is not of RFC 5280 among or after the fields
      it signs, its extensions given twice for one; with a `subjectAltName`, an `issuerAltName` or an `extKeyUsage`
      that is not a `SEQUENCE`; with a mail address, a DNS name or a URI there, a `keyUsage` or an `nsCertType`
      encoded in parts; or with a tag number above 30. `CERT_INVALID` from `parseCertificatePem`,
      `loadCertificateFromPem` and `loadCertificateFromPkcs12`, which leaves it out of `chainPem` when it is not the
      holder's, and `INVALID_OPTION` of `trustedCertificates`. **A signature that comes with such a certificate does
      not verify**, with `trustedCertificates` or without: `signatureValid` and `valid` are `false`.
    - A certificate with a date no calendar has, a 31 of February or a month 13: `CERT_INVALID` from
      `parseCertificatePem`, `loadCertificateFromPem` and `loadCertificateFromPkcs12`, `allowExpired` or not, and no
      `signer` from `verifyReceivedDocuments`. 1.4.4 read it as another date, a 31 of February as a 3 of March.
    - A PKCS#12 that declares more than 1,000,000 iterations: `CERT_INVALID` from `loadCertificateFromPkcs12`.
    - A private key that node-forge reads and does not sign with: one whose modulus is not the product of its two
      primes, with a prime over 8192 bits, with a `dP` or a `dQ` not less than its prime, or with a public exponent
      not less than the modulus, or over 64 bits when the modulus is over 3072. `CERT_INVALID` from
      `loadCertificateFromPem` and `loadCertificateFromPkcs12` and `CAF_INVALID` from `parseCaf`, so that it is told
      when the key is loaded and not by an error of node-forge at the first signature.
    - A PEM text with more kinds of block that cannot be read: one left open before the block that is read, or one
      after it with a misplaced `=`, a checksum line, a character that no PEM body holds (`#` or `.`, say) or a header
      before an empty line whose first name is not `Proc-Type`; and, where a second block begins a later line, a first
      one with an indent, with other text on the line of its `BEGIN` or of its `END`, another block included, or with a
      character in it that is not of base64. `CERT_INVALID` from `loadCertificateFromPem` and `parseCertificatePem`,
      `CAF_INVALID` from `parseCaf` for such an `RSASK`, and `INVALID_OPTION` of `trustedCertificates` for a
      `CERTIFICATE` block left open before another.
    - With `trustedCertificates`, no `signer` through an authority for a certificate that is not the bytes the
      authority signed (a serial number written with one more leading zero, say), nor for one with a duplicated
      extension or whose two signature algorithm fields are not written alike. A certificate given itself in
      `trustedCertificates` is matched as before.
    - A certificate with an extension whose value is not an `OCTET STRING`: `CERT_INVALID`.
    - A public exponent of 1, or an even one: `rsaSha1VerifyBase64` answers `false`, and so do the checks of
      documents, envelopes and stamps, which go through it. Under an exponent of 1 a value computed with no key at all
      verified.
  - And these are read now, that were not:
    - A certificate with an `issuerUniqueID` or a `subjectUniqueID` gives the RUT of its holder, and an authority with
      one vouches for the certificates it issued. One with a `subjectUniqueID` is written to `certificatePem`,
      `certificateBase64` and `chainPem`, and so to what is signed with it, byte by byte as it was issued; before, it
      could lose a byte of the identifier, and then its own signature did not verify.
    - An authority whose key usage has bits that read as another ASN.1 value is an authority, and vouches for the
      certificates it issued.
    - A PEM text where a block after the one that is read has an empty line in its body.
  - `parseCaf` answers `CAF_INVALID` for an `RSAPK` with a misplaced `=`, as before: node-forge now throws for it, and
    that error does not reach the caller. `rsaPublicKeyParts`, `rsaPublicKeyPartsFromCertificatePem` and
    `rsaSha1SignBase64`, which read a PEM text directly, throw the error of node-forge as it is, also as before.
  - **What to change:** nothing, for certificates and keys as OpenSSL and Node write them. A PKCS#12 of more than
    1,000,000 iterations has to be exported again with fewer. A PEM text has to hold whole blocks, and one of several
    has to have each `BEGIN` and each `END` alone on its line, as OpenSSL and Node write them: a chain put together by
    hand, with files joined without a line break or notes after an `END`, may have to be written again.

## [0.18.0] - 2026-12-02

### Added

- **A receipt above 135 UF is told when it does not say how it was paid or who paid it** (`ufValue` of
  `createDocument`, `DocumentWarning` with `rule: 'receiptAboveThreshold'`). Res. Ex. SII N° 44 of 2025 has a sale
  above 135 UF to whoever is not a VAT taxpayer documented with a receipt that names who pays: "deberán indicar en el
  documento sus nombres y apellidos, RUT, forma de pago" (resolutivo 1°), for the sales documented from September 1,
  2025 (resolutivo 5°). Formato Boletas Electrónicas 4.2 asks the same of `MedioPago` (field 10 of the header,
  "Obligatorio cuando Monto total > 135 UF (Ley 21.713) y obligatorio imprimir") and of `RUTRecep` (field 18, "Debe
  corresponder al RUT del cliente receptor cuando Monto Total > 135 UF"). The library reads no economic indicator, so
  the caller gives `ufValue`, the UF of December 31 of the year before the sale, by which resolutivo 3° fixes the
  threshold of a year: 38 416.69 gives the $ 5.186.253,15 the resolution names for 2025. A receipt (39, 41) dated from
  September 1, 2025 whose total is above 135 times it, compared in cents, is built as before and listed in
  `Document.warnings` on `options.paymentMedium` when it has none, and on `receiver.rut` when its receiver is the final
  consumer, 66666666-6, given or left out. Neither source says the SII rejects or objects to such a receipt, and
  resolutivo 4° has article 97 N° 10 of the Código Tributario punish the issuer for what is not done, so it is told
  and not refused. `ufValue` is refused on any other type (`INVALID_OPTION`), and when, rounded to two decimals, it is
  below 10 000 or of 1 000 000 and up (`INVALID_AMOUNT`): the UF is a figure of five digits, and the threshold in
  pesos, of seven, given in its place would silence the rule for any receipt below 135 times it. No source states
  these bounds; they guard against that mistake.
  - The 135 is the threshold the resolution has in force: "durante los años 2025 y 2026 el umbral será de 135
    unidades de fomento o su equivalente en moneda extranjera. En los años siguientes, se mantendrá este monto
    mientras no se dicte la resolución" that may set another, from 50 to 135 UF (considerandos 3° and 4°). Nothing
    here takes another.
  - Field 19 of the format asks for the internal code (`CdgIntRecep`) above 135 UF too: "Dato obligatorio si Indicador
    Servicio = 3 y RUT = 0, o Monto Total > 135 UF (Ley 21.713)". The resolution does not name it, and a warning for
    it would be told of every receipt that names its buyer by RUT alone, so it is not told.
  - Without `ufValue` nothing about the threshold is refused or told: a receipt above 135 UF that names no one is
    built without a word.
  - The printed sample already prints what the format asks printed of such a receipt: its payment medium in words
    (field 10) and the buyer's name (field 20, "Se debe imprimir cuando Monto total > 135 UF") and RUT, on the sheet
    and on the roll.
  - **What to change:** nothing in a call. To be told, pass `ufValue`, the UF and not the threshold in pesos, on each
    receipt, and give one above the threshold its `paymentMedium` and a receiver with the buyer's RUT and name.
    The warning has the shape `{ rule, field }`, new in this release. Nothing of this has been sent to the SII.

- **A receipt carries the buyer's e-mail, phone and postal address** (`receiver.phone`, new). `EnvioBOLETA_v11.xsd`
  declares them in a receipt's `Receptor` (`CorreoRecep`, `TelefonoRecep`, `DirPostal`, `CmnaPostal`, `CiudadPostal`;
  Formato Boletas Electrónicas 4.2, fields 22, 23 and 27 to 29 of the header), and Res. Ex. SII N° 44 of 2025 lets a
  receipt above 135 UF carry "el número de contacto telefónico y correo electrónico de la persona que realizó la
  compra". A receipt left the receiver's e-mail and postal address out and had no phone; they are now written, in the
  order of the schema. The e-mail is written as the address it is, since an address that is changed is another
  address: trimmed and composed (NFC), so a letter written with a combining accent takes the form ISO-8859-1 has for
  it, quotes and apostrophes kept, and left out when it is empty or `null`. A receipt refuses one that is not a text
  (`INVALID_OPTION` on `receiver.email`), one with a character ISO-8859-1 has no form for or a control character, a
  tab and a line break among them (`ENCODING_UNSUPPORTED_CHAR` on `CorreoRecep`, with its `index` on the composed
  text and its `codePoint`), and one longer than the 80 characters of its schema's `MailType`, which asks nothing else
  of it (`FIELD_TOO_LONG` on `CorreoRecep`); the last two are listed by `findTextProblems` on `receiver.email`. The
  phone is sanitized and held to the 20 characters of that schema's own `FonoType` (`FIELD_TOO_LONG` on
  `TelefonoRecep`);
  `SiiTypes_v10.xsd`, which that schema does not include, gives `FonoType` 40. No root of `DTE_v10.xsd` declares
  `TelefonoRecep`, so every other type leaves `phone` out without reading it, as a receipt leaves out the issuer's
  phone: one record of a buyer serves an invoice and a receipt. `fromSiiDocument` reads it back, and `SiiReceptor`
  gains `TelefonoRecep`.
  - The envelope is encoded in ISO-8859-1 when it is uploaded, after its folio is stamped, so a receipt refuses when
    it is built the e-mail the upload would refuse: one with a typographic apostrophe, an en dash, a Greek letter or
    an emoji. Every other type still writes its e-mail unchecked, and one with such a character is built, stamped and
    signed there, and refused with `ENCODING_UNSUPPORTED_CHAR` when the envelope is encoded.
  - A control character is refused on a receipt too, though that encoding can write it. XML forbids most of those
    below the space; a carriage return is read back as a line feed, and U+0085 is read as one by some readers of XML
    and not by others, so a signature over it would not hold for all. The tab, the line feed, U+007F and the rest from
    U+0080 to U+009F would be carried, and are refused with them, so that what a receipt takes in an e-mail is the
    printable ISO-8859-1 and nothing else. Composing also writes a character Unicode holds to be the same as another
    as that one, the Kelvin sign as `K`.
  - **What to change:** a receipt whose receiver brings an e-mail or a postal address now writes them, where it left
    them out, and refuses an e-mail that is not a text, that has a character ISO-8859-1 cannot write or a control
    character, a tab or a line break inside it among them, or that is over 80 characters, which it left out too. A
    receipt whose receiver brings neither, and every other type, are written as before.

- **What the SII lets into a purchase and sales book with an objection** (`PurchaseSalesBook.warnings`, `BookWarning`,
  with `validation` and `field`). `createPurchaseSalesBook` builds the book as before and lists each thing the SII's
  "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328" answers with a "Reparo", by the number of the validation and
  the field to look at: `entries[i].taxRate` for a line, `periodTotals[i].totalAmount` for a row of the summary of the
  period. `warnings` is absent when there is nothing, and is never written to the XML. Each sentence is held on the
  types of document it names and on no other, since they close with "entre otros", and a voided line on none.
  - Of a line of a purchase book: 9, an invoice, a settlement invoice or a purchase invoice (30, 33, 40, 43, 45, 46)
    without its rate; 10, one of those or an exempt invoice (32, 34) whose total is zero; 12, one of the first six
    whose net amount is zero; 15, a recoverable, a common-use and a non-recoverable VAT that together are no rounding
    of 19 % of the net amount, which is how field 15 of the purchase detail of the format puts it ("Tasa IVA * Monto
    neto = Monto IVA Recuperable + IVA no recuperable + IVA uso común"), whatever rate the line writes; 17, a document
    with recoverable VAT dated out of the period of the book and the two before it; 20, a document entered twice, with
    the type, the folio, the RUT and, in an adjustment, the operation of an earlier line.
  - Of a line of a sales book: 25, an invoice, a settlement, a settlement invoice or a purchase invoice (30, 33, 103,
    40, 43, 45, 46) without its rate; 26, an invoice, a purchase invoice or an export invoice (30, 33, 45, 46, 101,
    110) whose total is zero; 32, a VAT that is no rounding of 19 % of the net amount; 34, an amount of the period
    that is not the total and the amount that is not billable together; 36, an own VAT and a VAT of third parties
    that together are not the VAT, one of them alone held with the other as zero; 37, a VAT that is not the VAT
    withheld and the VAT not withheld together, when one of them is above zero; 38, a settlement invoice (40, 43)
    whose VAT of the commissions is no rounding of 19 % of their net value; 40, the tax of Law 18.211 on a document
    that is not a request to register an invoice (108); 41, a document entered twice.
  - Of a row of the summary of the period of a sales book, for a type that only comes summed
    (`SUMMARY_ONLY_DOCUMENT_TYPES`), with what `previousTotals` carried: 44, receipts (35, 38, 39, 41) whose total is
    not above zero; 51, receipts (35, 39) whose VAT is further from 19 % of their net amount than a peso for each
    receipt of `documentCount`, since each rounds its own; 52, a total that is not the net amount, the exempt amount,
    the VAT and the tickets together, on a row with no other tax; 53, an amount of the period that is not the total
    and the amount that is not billable together; 54, an own VAT and a VAT of third parties that together are not the
    VAT.
  - 28, which the SII answers with a rejection, is told and not refused on an invoice (30, 33) of a sales book whose
    net amount alone is zero: its sentence asks "el Monto" to be other than zero and does not say which, and its twin
    of the purchase book, 12, names the net amount.
  - The VAT is held to 19 % from the period 2003-10 on, and not under the tax of Law 18.211 (`taxKind: 'freeZone'`). A
    line dated out of its period is not told in a `special` book, which covers more than one period.
  - **What to change:** nothing in a call. Code that builds a `PurchaseSalesBook` by hand need not give `warnings`.
    Two books the SII approved for one company, a purchase book and a sales book, were read in private and bring no
    warning; nothing was sent to the SII, so which of these it objects to in the certification environment today has
    not been seen.

- **A VAT split that does not add up is told, at issue time and in the sales book** (`DocumentWarning` with `rule:
  'vatSplit'` and `field: 'totals.ownVatAmount'`; `BookWarning` with `validation: 36` and `field:
  'entries[i].ownVatAmount'`). Formato DTE 2.5, fields 113 and 114, lets a company that sells on behalf of a principal
  split the VAT in its own and the third parties' (`IVAProp`, `IVATerc`), and has the field of the VAT hold the whole
  of it. Totals given by hand were written with the two as they came, held to nothing. `createDocument` still builds
  the document and now lists it in `Document.warnings` when the two together are not the VAT, on every type that
  takes them, a dispatch guide included; one of them given alone is held with the other as zero, and a VAT left out as
  zero. The SII's validation 36 answers a line of a sales book whose VAT is not the two with a "Reparo" ("El Monto de
  IVA deberá ser igual a la suma del IVA Propio y el IVA Terceros"), and `createPurchaseSalesBook` tells it of such a
  line, given by hand or taken from a document, as it already tells validation 54 of a row of the summary. The split
  `splitVat` works out on a settlement invoice adds up and is never told.
  - **What to change:** nothing in a call. Nothing of this has been sent to the SII.

- **Five warnings at issue time, on the receiver and the totals** (`DocumentWarning` with `rule` and `field`).
  `createDocument` builds each of these documents as before and now lists it in `Document.warnings`, naming the field
  to change. None is a rejection the SII's sources state, so none is refused:
  - `genericReceiver`, `receiver.rut`: 66666666-6, the RUT a receipt names when it has no buyer to name, as the
    receiver of any other document. Formato DTE 2.5, field 50, says of `RUTRecep`: "Corresponde al RUT del cliente",
    and the SII's answer 001.003.6571.002 has a credit note that cancels a receipt of a buyer whose data could not be
    had name the issuer itself as its receiver. The certification run names 66666666-6 on the documents of a set that
    brings no receiver, as before, and those documents now carry the warning.
  - `taxRate`, `additionalTaxes[i].rate` or, in totals given by hand, `totals.withholdings[i].rate`: a rate of an
    additional tax or withholding that is not the one the table of Formato DTE 2.5 gives its code, compared with two
    decimals. The SII's "Instructivo sobre validaciones de DTE" (June 2026), which announces validations to come, has
    one for it on page 6: "Si la tasa de impuesto informada en totales no corresponde a la que está en las tablas".
    Field 116 of the format has `TasaImp` follow the rate "válida al momento de la transacción", so the caller's rate
    is still the one written. A code the table gives no rate is held to none, and neither is code 49, whose rate of 0
    in the table `TasaImp` cannot hold.
  - `taxAmount`, `additionalTaxes[i].amount` or `totals.withholdings[i].amount`: an amount the caller gave that no
    rounding of its rate by the lines that carry its code gives (field 117): one below the shares of those lines each
    cut off, added up, or above them each rounded up. The share of their sum, rounded once, lies between the two, and
    so does the amount worked out line by line, as the same instructions announce it (page 5, "Tasa* valor de línea de
    detalle", added up and held to the one of the totals on page 6, where "se considera tolerancia", a tolerance they
    do not state). So 31.5 % of three lines of 100 is anything from 93 to 96, and of sixty lines of 1000, 18900 alone.
    The entries of a code the totals carry more than once are added up, and told at the first of them. It is not
    looked at for a tax without a rate, for one no line carries, for a specific tax (28, 35, 51 and 52, which the
    instructions leave out as "combustibles") nor for the other codes field 117 leaves out of its rule (14, 17 and
    50), for a code whose entries bring different rates, beside a global discount or surcharge that applies to one of
    its lines, nor with prices that include VAT. A rate here is one `TasaImp` holds, since any other is refused.
  - `amountFromLines`, `totals.netAmount` or `totals.exemptAmount`, in totals given by hand: a net or an exempt amount
    that no rounding of what its lines add up to after the global discounts and surcharges on them gives (fields 107
    and 108). Section D of the format does not say how the share of a discount or surcharge is rounded, so each is
    taken cut off and rounded up, in its turn, of what the ones before it left, as `calculateTotals` takes them: 9.2 %
    off 375 leaves 340 or 341, and 10 % off 1000 leaves 900 alone. With prices that include VAT the net amount is that
    over 1 plus the VAT rate of the totals, cut off or rounded up.
  - `vatFromNet`, `totals.vatAmount`, in totals given by hand: a VAT that no rounding of the net amount by the VAT
    rate of the totals, or by 19 without one, gives (field 112, "= a Monto neto * tasa IVA"). With prices that include
    VAT, beside a net amount the lines give, a VAT that is what they leave after it is not told, as `calculateTotals`
    works it out. A net amount with no VAT at all is told too.
  - A dispatch guide (52) may leave out its net amount, its exempt amount and its VAT, which the format marks optional
    on it (fields 107, 108 and 112): one it leaves out is told of nothing, and one it gives is held as on any type.
  - **What to change:** nothing in a call. Code that expects `warnings` to be absent on a document issued to
    66666666-6 that is not a receipt, or on one whose totals given by hand are not those of its lines, now finds it.
    Totals given by hand are still written as
    they come. Nothing of this has been sent to the SII, and whether it objects to any of the five has not been seen.

- **Reading the fee receipts a taxpayer received in a month** (`unstable_listReceivedFeeReceipts`,
  `dte-sdk/portal`). It reads the SII's monthly report of received electronic fee receipts (boletas de honorarios
  electrónicas recibidas): the menu of the received receipts, which names the taxpayer of the session, then the report
  for the `period` asked and its further pages. Each receipt comes with its number, date, issuer's RUT and name,
  whether the issuer is a professional partnership, the gross, withheld and paid amounts in pesos, its status, the
  status code as the SII wrote it, the date of that status, its barcode and its commune code (`ReceivedFeeReceipt`).
  The status follows the SII's own table (`FEE_RECEIPT_STATUSES`): `N` valid, `S` annulled, `V` valid with an
  annulment pending, `R` observed by the receiver, `U` observed at the SII's office, and any other code `unknown`. The
  date of a status comes as `statusDate` when it reads as the page's own script reads a date, and always as written in
  `statusDateText`: its form when set has not been seen, so a text that does not read as a date is `null` and the
  month is still returned. A `fechaanulacion` statement that itself cannot be read (an unknown escape, single quotes)
  is refused like any other statement of the page. The page's sums are not returned: the SII leaves annulled
  receipts out of them.
  - Whose report it is: the one of the taxpayer the SII's menu names for the session, and no other RUT is ever sent.
    Signed in with a company's RUT and tax password, the menu named the company. Which taxpayer the menu names for a
    session signed in with a certificate has not been seen, and by field behaviour the session of a person does not
    reach a company's report. The company compared is the one the call names, or the client's when the call names
    none; when it is not the taxpayer the menu names, the call is refused with `INVALID_OPTION { field: 'companyRut'
    }` before the report is asked for. Fee receipts have no certification environment, so this reads production
    whatever the client's environment.
  - How a page is read: line by line from its served text, never by running it and without parsing it as a script, so
    a statement inside a comment is read too; rows beyond the count the page declares are ignored, as its own renderer
    ignores them; text is given as the statement holds it, HTML entities included. A page with a line that starts
    `var xml_values`, as both pages of the fee receipts have, is never taken for a lost session, although both load
    the SII's sign-in scripts. A menu of that kind that names no taxpayer is tried once more with a fresh session, as
    every read is, and if that one answers the same it is refused with `SII_PORTAL_UNEXPECTED_PAGE` and a `reason`,
    with no text of the page. A report page of that kind that is not the report, or a report that does not read, is
    refused the same way at once, and the session is kept. The report's request follows a redirect, and a sign-in page
    at its end is `SII_PORTAL_SESSION_EXPIRED`.
  - What has been seen and what has not: the menu, the report, its fields and its states were read on the SII's
    production portal on a month with no receipts. How a month with receipts is served is field behaviour. No month of
    more than one page (100 receipts) has been read by anyone, so further pages are asked for exactly as the page's
    own "Página Siguiente" button asks, and the library holds a month to the page's own arithmetic of 100 receipts a
    page: a page that declares more than 100 rows is refused before any row is read, and a month whose pages do not
    add up (another month, taxpayer, page or total, a page that is not the last without 100 receipts, a receipt seen
    twice by its issuer and number or by its barcode, or receipts that are not the total the SII states) is refused
    with `SII_PORTAL_UNEXPECTED_PAGE` and a `reason`: a month is returned whole or not at all. That is why it is
    `unstable_`.

- **Reconciling the documents of a period with the caller's records** (`reconcilePeriodDocuments`,
  `dte-sdk/portal`). `listPeriodDocuments` gives the documents of a period, issued or received, and what comes next is
  setting them against the caller's own records; the library had nothing for that. Those documents are not the
  official register: `listPeriodDocuments` reads another page than the one the register's summary comes from. The new
  function takes them and the caller's records of the same period and the same direction (`PeriodRecord`: type,
  folio, RUT of the other party, and optionally the issue date and the exempt, net, VAT and total amounts) and returns
  the ones that agree (`matching`), the ones that differ with every field that differs and its two values
  (`differing`), the ones in the listing alone (`listedOnly`) and in the records alone (`recordsOnly`), the keys held
  by more than one entry on a side (`duplicates`, never collapsed into one), the listed documents without a key that
  reads (`unreadable`), the totals of each side (`totals.listed`, `totals.records`) and whether the two balance. Each
  list keeps the order of its entries, the listing first. A document is the same on both sides when its type, the RUT
  of the other party and its folio agree, the RUT compared in the SII's shape, so dots, the case of a K and the hyphen
  do not matter; an amount or a date the caller leaves out is not compared, and a zero the caller gives differs from
  an amount the listing does not bring. A date is read as its day in `YYYY-MM-DD`, `DD-MM-YYYY` or `DD/MM/YYYY`,
  alone or followed by a time with no zone. Issued and received documents must not be mixed in one call: a document
  carries no direction, so the two share keys. Two things are not measured: the received side reads the other
  party's RUT from the same fields as the issued side, and if the SII names the issuer otherwise there every received
  document lands in `unreadable`; and the sign the listing gives a credit note, so a caller that keeps credit notes
  negative may see each as a difference. A malformed argument, a missing entry or a hole of a sparse list is refused
  with `INVALID_OPTION` naming the argument and the position. It is pure: no network and no clock. The
  register's file (`unstable_downloadRegisterFile`) is not read into documents: its columns are not measured.

- **`FOLIO_LEDGER_LOCKED`**, a new error code: a change of the directory folio registry did not hold the lock of the
  ledger. `details.kind` says why: `wait` when it waited `lockWaitMs` for it (with `lockWaitMs`, `attempts` and, when
  the holder is a process of this host, its `holderPid`), `lost` when its lock was taken over before its write landed,
  which then did not. `DteErrorCode` gains it and `SCHEMA_INVALID`: code that switches over every code, with a `never`
  at its end, stops compiling until it names them.

- **`lock` of `FolioLedgerStore`** (`dte-sdk/portal`), optional: a store that gives it has every change of
  `createFolioRegistry` run inside it, its read, its change and its write, so that the store can make the change
  exclusive beyond one registry. The registry expects it to call the function once, return its result and release on
  every path; a `lock` that never settles holds up every later change. The reads never take it, so the store must
  replace its ledger whole; they still wait their turn behind the changes already asked of their registry. A store
  without it behaves as before.

- **An envelope verified as it will travel** (`verifyTransmittedEnvelope`). It takes an `EnvioDTE` or `EnvioBOLETA`
  exactly as it will be sent and reports, for each `<DTE>…</DTE>` cut from the text, whether its signature verifies on
  that fragment alone and whether the `FRMT` of its stamp verifies, with the key of the CAF the stamp carries; whether
  the envelope's own signature verifies; and one verdict. A failed check is a result, not an error. Pure: no clock, no
  network. `verifyReceivedDocuments` reads each document from the parsed tree and can see neither of the two faults
  this finds.
  - The signature: field behaviour is that the SII checks each `<DTE>` on its own, cut from the text of the file, and
    rejects ("Firma DTE Incorrecta") one that verifies inside the parsed envelope only because it inherits the
    envelope's namespace, when the text gives it no `xmlns` of its own.
  - The stamp: the SII's "Instructivo Emisión DTE" (A.2.4, pages 19 to 21) says the stamp is signed and verified over
    the string left once "los caracteres de fin de línea y los blancos y/o tab entre TAGS, así como la referencia a
    NameSpaces" are removed, "sin modificar la información que va entre el tag de inicio y el tag de fin de los
    elementos terminales", and "de lo contrario la verificación del timbre electrónico resultará incorrecta". The
    `FRMT` must verify over the `DD` as written or over that string. A stamp whose content was written again after it
    was signed (an empty element `<RSR/>` where `<RSR></RSR>` was signed) changes that string, and fails.
  - The cut: a text with a comment, a CDATA section or a processing instruction past its XML declaration is refused
    (`XML_PARSE_FAILED`, `field` naming which), since each could hold text that spells a `DTE`; a closing tag may
    carry blanks before its `>`; and each cut must hold the `ID`, the type and the folio of the element it stands for.

- **Whether a certificate is self-signed** (`Certificate.selfSigned`, `ParsedCertificate.selfSigned`): true when the
  certificate's issuer name is its subject name, compared as the two are encoded. It says nothing of which key signed
  the certificate. Nothing refuses one. Field behaviour is that the SII takes no seed signed with a certificate no
  authority it knows issued, so `runCertification` says so once, when it starts, in the portal client's logger.
  - **What to change:** code that builds a `Certificate` or a `ParsedCertificate` of its own, as a test double does,
    must give it `selfSigned`.

- **What to look at for a state** (`uploadStatusChecks`, `UploadStatusCheck`). For `RFR`, `EPR`, `RSC`, `RCT` and the
  book states `LRF`, `LRS`, `LRC`, `LRH`, `LNC`, a few short checks in Spanish, each with its basis: a document of the
  SII, named, or field behaviour. `EPR` rests on the SII's manual of `QueryEstUp`, whose test steps (chapter 5) give
  the counts "(Solo si Estado es EPR)" and whose example of an `EPR` (3.4.1) has none accepted; the dispatch guide that
  has no place in a purchase or sales book of `LRS` on the `DoctoType` that `LibroCV_v10.xsd` declares for the `TpoDoc` of a line, which lists no 52; the
  special book and the rectification of `LRC` on the SII's format of the books ("Un archivo
  especial se distingue de los libros regulares, en que indica el folio de la notificación en la carátula";
  `RECTIFICA` is a `TipoLibro`, not a `TipoEnvio`). `RSC` and `LRS` point to `validateBeforeUpload`, which stops the upload.
  Any other state has none.

- **A check before a plain upload** (`beforeUpload` of `uploadEnvelope`, `uploadBook` and `uploadFolioConsumption`,
  `UploadCheck`, `UploadCheckFile`). It is handed the kind of the file, its multipart name and the exact text about to
  be sent, and awaited; when it throws, the upload stops with nothing sent, not even a token asked for, and throws
  what it threw; a call whose `signal` is already aborted does not run it (`REQUEST_ABORTED`). A check written against
  `UploadCheckFile` (an `UploadCheck`) serves both these uploads and the certification run, whose `CertificationUpload`
  is an `UploadCheckFile` with a narrower `kind`; a check written against `CertificationUpload` serves the run alone.

- **A ready-made check against the SII's schema** (`validateBeforeUpload`, `dte-sdk/schemas`). Calling it returns
  the check, so it is passed as `beforeUpload: validateBeforeUpload()`. The check holds the document
  element of each file to what its kind of upload takes (an `EnvioDTE` for `dte` and for the run's test sets and
  simulation, an `EnvioBOLETA` for `receipt`, a `LibroCompraVenta` or a `LibroGuia` for `book`, a `ConsumoFolios` for
  `folioConsumption`, an `AEC` for `assignment`), then validates it with `validateAgainstSchema`, and throws the new
  code `SCHEMA_INVALID` with the file's `kind` and `name` and either the `element` found and the ones `expected` or the
  `issues` the schema reports. Those details can quote the file: a caller that logs or stores them should treat them
  as it treats the file. The message never carries them. A kind no upload has is `INVALID_OPTION { field: 'kind' }`.
  Its validator is the optional peer `xmllint-wasm`, which no other entry loads.
  - When the certification run's `beforeUpload` throws for a book, the run reports the book by its message, as it
    did, and now also gives the error's code and details to the portal client's logger (`certification book refused
    before upload`).

- **The lines of the test set the reader did not use** (`TestCase.unread`, `CertificationPlan.unread`,
  `checkTestSetText`, `unreadLines` of `runCertification`, `UnreadLinesPolicy`; `dte-sdk/portal`). `parseTestSetText`
  never throws, and a line of a case its grammar did not know vanished: nothing said that a case was issued without
  it. Each case now keeps those lines in `unread`, in order and as the set writes them, leaving out blank lines,
  separator lines and the sentence that asks a note for the unit prices of its document ("EL PRECIO UNITARIO DEL ITEM
  DEBE SER EL MISMO DE LA FACTURA", singular or plural, and nothing after it), which the notes already take when
  issued. The plan carries them by set and case, and the run, before it asks for any folio, logs each line of a set
  not yet sent through the portal client's logger; `unreadLines` says whether it then stops (see Changed). A plan
  stored without `unread`, made before this change, is checked against the set text the state keeps, read again.
  - **What to change:** code that builds a `TestCase` of its own must give it `unread`. A caller who keeps a plan of
    its own, made before this change, should plan again from the text (`planCertificationSets(parseTestSetText(text))`):
    that plan may hold a line of prose read as an item, which the run issues as it is.

- **The size of the simulation envelope** (`IssuedSimulation.outsideDeclarableSize`). The SII's certification manual
  ("Manual para empresas usuarias, ambiente de certificación factura electrónica", page 27) gives the simulation a
  maximum of 100 documents, and field behaviour shows the "Declarar avance" form asking of the simulation envelope for
  20 to 100. `issueSimulation` now says when its envelope is outside 20 to 100 documents, and the run logs it through
  the portal client's logger, from the plan, before it asks for any folio of the simulation; it still sends the
  envelope. Since the simulation now repeats its pass to reach 20 documents (see Changed), that happens only with a
  `simulationMinimum` below 20 or a single pass of more than 100. `fewerThanRecommended` is
  unchanged.
  - **What to change:** code that builds an `IssuedSimulation` of its own must give it `outsideDeclarableSize`.

- **An envelope the SII never answered is sent again** (`resendUnanswered` of `runCertification`, `sendTestSet` and
  `sendSimulation`, `SendTestSetOptions`, `SendSimulationOptions`, `CertificationState.unanswered`,
  `UnansweredEnvelope`, `UnansweredEnvelopes`, `IssuedAnewReason`, `FolioRegistry.hold`; `dte-sdk/portal`). A set or a
  simulation whose upload failed before the SII gave a track id had its folios counted as used, and the next run
  issued it again with new folios: in certification the SII hands out few, and each network failure cost a set's
  worth. The state now keeps such an envelope (its artefact, the issue date of its documents, its cases and who its
  folios are held for), and the next run uploads the same bytes in place of issuing anew, asks for no folio, and says
  so in the portal client's logger (`certification envelope sent again`). The upload already reads the SII's answer to
  a file it holds (`STATUS` 7 with its `TRACKID`) as that file's first track id.
  - An envelope is kept only when its upload request left this machine and got no answer that can be read: a failure
    of the network, an HTTP status that says the SII may hold the file or could not answer (405, 408, 429 or 5xx:
    after them the same bytes go again and no folio is spent), an answer that is no reception. One the SII refused is not kept (another
    HTTP status included), and neither is one that never left: the check before the upload, a `beforeUpload` that
    throws, a refusal of the upload client (a cover that names another company or sender, a character outside the
    encoding, a missing field), a TLS failure, or a failure getting the token. The run then does what it did before:
    the folios count as used and the next run issues anew, with what the caller corrected in the meantime. An envelope
    the SII answered with a track id is kept whatever fails after the answer (the ledger, the state store), so the next
    attempt sends the same bytes and reads its first track id from the SII. One case is left: when it was the folio
    ledger that failed, the folios of that envelope are still reserved in it and not marked as sent, and a later run
    with the same ledger cannot hold them for the envelope: it drops it, telling so with the reason `taken`, and issues
    the set anew while the SII holds the first.
  - Before any folio is asked for or handed out, and before any kept envelope is dropped, every folio of every kept
    envelope is held for it in the folio registry the run has now (`FolioRegistry.hold`, which `createFolioRegistry`
    implements), so a set issued with another registry, or with a ledger that lost them, never takes them. An
    envelope whose folio the registry holds for another document, or whose entry names no holder, is issued anew and
    never sent, and its other folios stay held, and stay among the run's used folios: the step that gives back the
    folios the SII never received can still give them back once the SII says it did not receive them. When the ledger
    fails after the SII answered, the state is saved first, and the error thrown is the first one. The ledger marks a failed upload leaves on a kept envelope's folios now
    name its holder (`extra.heldFor` of the folio's sent record), and a successful send replaces them with the track
    id: a caller that reads its ledger sees them.
  - It is sent again only when it is safe, and otherwise issued anew with the reason logged (`certification envelope
    issued anew`, with an `IssuedAnewReason`): its folios could all be held, in CAFs the run holds unexpired; the
    artefact is still there; its documents carry the date a document issued now would (the sets are dated on the
    Chile day of the run, "Agregue fecha del día" in the SII's instructions for the set; the simulation on the local
    day); a simulation holds as many documents as `simulationMinimum` now asks for, which is validated on every path;
    the certificate in the envelope's own signature is the run's; its cover names the run's resolution, date and
    number; and it still verifies as the SII reads it (`verifyTransmittedEnvelope`).
  - The envelopes of the sets that will not be sent again are dropped before the sets' folios are asked for, a set
    whose envelope is kept needs none, and its folios are never given back as unreceived. A state stored before this
    change has nothing to send again. `resendUnanswered: false` issues anew every time, as before. The receipts set is
    unchanged.
  - Two runs resumed at once from one state on one registry hold the same folios for the same envelope and may both
    send it (the SII answers the second with the first's track id); on two registries neither holds against the
    other's documents. A state written by this version and then run by an earlier one keeps its `unanswered` entries
    untouched, and this version would send such an envelope if that set were ever run again.
  - **What to change:** a caller of `sendTestSet` or `sendSimulation` that wants an attempt after a failed upload to
    issue anew with new folios, as before, passes `resendUnanswered: false`. A registry of its own sends no kept
    envelope again until it implements `hold`.

- **Three warnings at issue time, on references, transfers and exports** (`DocumentWarning` with `rule` and `field`).
  `createDocument` builds each of these documents as before and now lists it in `Document.warnings`, naming the field
  to change:
  - `globalReferenceFolio`, `references[i].folio`: a global reference (`global: true`, `IndGlobal`) whose folio is
    not zero. Formato DTE 2.5, field 4 of the references (page 46), says of `FolioRef`: "Debe ser cero sólo si el
    documento tiene encendido el Indicador de referencia global". The format rejects a document only for what its
    header lacks, so this is not refused.
  - `internalTransferReceiver`, `receiver.rut`: a dispatch guide (52) of an internal transfer (`transferType` 5) whose
    receiver's RUT is not the issuer's. The SII's instructions for the dispatch-guide test set say that "cuando una
    Guía de Despacho Electrónica señala un Traslado Interno, los datos del receptor deben coincidir con los del
    emisor"; Formato DTE 2.5 says nothing of it at `IndTraslado` (field 7). The certification run already names the
    issuer there, and its documents carry no warning.
  - `exportWithoutPesos`, `exchangeRate`: an export document (110, 111, 112) issued without `exchangeRate`, which
    leaves out its totals in pesos (`OtraMoneda`). The format marks that section optional on every type; as field
    behaviour, the SII has rejected an export document that came without it.
  - **What to change:** nothing in a call. Code that expects `warnings` to be absent will find the new warnings on
    an export document issued without `exchangeRate`, on a dispatch guide of an internal transfer to another RUT and
    on a global reference whose folio is not zero. Code that reads the warnings by their keys gets a third shape, `{
    rule, field }`, with the eleven rules this release brings: `globalReferenceFolio`, `internalTransferReceiver`,
    `exportWithoutPesos`, `genericReceiver`, `excludedByFormat`, `taxRate`, `taxAmount`, `amountFromLines`,
    `vatFromNet`, `vatSplit` and `receiptAboveThreshold`.

- **The additional taxes and withholdings of the lines are worked out into the totals** (`calculateTotals`,
  `createDocument`, new option `additionalTaxes` with `AdditionalTaxInput`). A line could carry a code
  (`additionalTaxCodes`, `CodImpAdic`) that the totals worked out left out: a 33 whose first line carried code 25 was
  issued with the code on the line, no `ImptoReten` and a total without the tax. Formato DTE 2.5 defines the amount,
  field 117 (page 31), as "Tasa* (Suma de líneas de detalle con código de Impuesto adicional o retención)", and the
  total, field 124 (page 32), as the net, exempt and VAT amounts "+ Impuestos Adicionales + Impuestos Específicos + Iva
  Margen Comercialización +IVA Anticipado" and the deposit guarantee, less "IVA Retenido productos (en caso de
  facturas de compra)" and the commissions. Each code now becomes one `ImptoReten` (`TipoImp`, `TasaImp`, `MontoImp`):
  its rate, the caller's or the one `ADDITIONAL_TAXES` holds, by the sum of the lines that carry it, rounded once, half
  away from zero, over decimal digits; and the total adds it, or takes it off for a withholding. A 33 of one line
  of 60 000 with code 25 totalled 71 400 and now totals 83 700, with its tax of 12 300 at 20.5 %.
  - The caller gives, in `additionalTaxes`, the amount of a code field 117 excepts from that sum (14, 17, 28, 35, 50),
    the amount of the taxes on gas (51, 52), charged by volume as the ones on diesel and gasoline are, and the rate or
    the amount of one whose rate the table does not give. With an amount comes a rate, written as
    `TasaImp`, except on a specific tax (28, 35, 51, 52), whose rate field 116 lets out ("En el caso de impuesto
    específicos se puede omitir"): none is written then.
  - A code whose lines add up to zero needs neither rate nor amount, and no tax is written for it: the lines keep
    their codes. A tax of lines with an amount is written, the one that rounds to zero too, as field 117 a) has it,
    the rate by the sum of the lines with the code. A withholding that rounds to zero is a withholding of zero to
    `bookEntryFromDocument`: its sale line carries the whole VAT as not withheld, and a credit note with it takes no
    negative sign, as told under Changed. The printed sample prints no row for a tax of zero.
  - Which codes a type takes rests on two tables of the format. The table of codes (section 4, "Documentos en que se
    aplica", pages 51 to 54) gives each code to invoices, purchase invoices and their notes (33, 46, 56, 61). The field
    table marks `CodImpAdic` (page 41) and `ImptoReten` (page 30) conditional on an exempt invoice (34) and optional
    on a dispatch guide (52): those take the codes the table gives a 33. It marks `CodImpAdic` not applicable on a
    settlement invoice (43).
  - Code 15 on a document that withholds the whole VAT (`withholdVat`, a 46) is that withholding as before, on any
    type, whether the line brings it or gets it. When the totals are worked out, a line with an exempt indicator,
    which pays no VAT, carries none: the one it brings is dropped. Totals given by hand leave the codes of the lines
    as the caller wrote them.
  - **What to change:** nothing in a call whose lines carry no code. One whose lines carry codes gets their taxes in
    its totals, and in the `otherTaxes` and the total of the book line `bookEntryFromDocument` takes from it, or one
    of the refusals listed under Changed. `Withholding.rate` is now optional, absent only on a
    specific tax, and so is `TasaImp` of `SiiImptoReten`: code that reads either handles `undefined`. A line with an
    exempt indicator that brought code 15 beside a withholding of the whole VAT was written with the code, and is
    written without it when the totals are worked out.

- **Every text problem of a document at once** (`createDocument`, new `findTextProblems`, `TextProblem` and
  `TextProblems`). Each text
  is checked against the `xs:maxLength` of its element in the SII's schemas and against ISO-8859-1, the encoding the
  SII reads a DTE in, and the first text refused stopped the build: a document whose issuer's name held a character
  with no form in ISO-8859-1, whose receiver's name had 101 characters and whose first line's name held another such
  character was refused for the issuer's name alone, and the caller met the other two one try at a time. Now every
  text is read before one is refused. The error thrown is still the first problem, with the same code and details, and
  its `details.problems` lists every one, each as `{ code, path, details }`: the path of the text in the input
  (`issuer.businessName`, `items[2].name`, `references[1].reason`) and the details it would have had alone, in the
  order `createDocument` reads them: the issuer, the receiver, the lines, the references, the subtotals, the global
  adjustments, the commissions and the transport. Every other refusal (amounts, options, missing fields) still stops at
  the first fault, and the texts past it are not read. `findTextProblems(input)` gives `{ problems, stoppedBy }`
  without throwing a refusal, for a form that shows them before a document is issued: the same list, and `null` when
  every text was read or else the code and details of the refusal that ended the reading. The texts are fine only when
  the list is empty and `stoppedBy` is `null`. What a text throws of its own (a caller's `toString`) is thrown as
  before.
  - **What to change:** nothing. Code that compares the whole `details` of a `FIELD_TOO_LONG` or an
    `ENCODING_UNSUPPORTED_CHAR` thrown by `createDocument` finds the new `problems` key in them.

- **`issueDocument` can check what it has just issued** (option `verify`, off by default). With it, the signed XML
  is read before it is returned as `verifyReceivedDocuments` reads a received document: its XML signature with the
  certificate it carries, the `FRMT` of its stamp with the `RSAPK` of the CAF the stamp carries, and the `DD` against
  the header. A failure throws `SIGNATURE_INVALID` with `details.field` `DTE` for the signature or `TED` for the stamp,
  with the fields that disagree in `details.mismatches`, before the document reaches an envelope. Not checked: the
  SII's signature over the CAF (`FRMA`), the CAF against the document, nor who the certificate belongs to. It takes a
  little over twice the time: 100 invoices took about 100 ms without it and 240 ms with it.
  - **What to change:** nothing; pass `verify: true` to use it.

- **Whether a document is assigned, and who holds it** (`unstable_queryAssignmentState`,
  `unstable_queryRelatedAssignmentState`). The registry of credit transfers answers two questions about a document
  besides the state of an upload, and neither was asked. `unstable_queryAssignmentState` asks `getEstCesion` of
  `wsRPETCConsulta` whether a 33, 34, 46 or 43 is assigned: `assigned` is true when the registry answers 0, and with the
  key of the assignment (`accessKey`) the answer also carries who holds the document, when its last entry was written,
  who collects it and where, and whether a sworn statement goes with it. `unstable_queryRelatedAssignmentState` asks
  `getEstCesionRelac` the same for a company linked to the document, as its holder or its receiver, with no key. A
  token the registry refuses (results 3, 4 and 5) is renewed once, an internal error of the service (6, 7 and 8) is
  repeated and, if it stays, is `SII_QUERY_ERROR`, and any other result comes back in `code` and `message`, with no
  data of the assignment. The key of an assignment is hidden from the capture port, as a token is. Functions, parameters,
  answers and results are the ones of the SII's manual of the service (WS Consulta de Estado – RPETC, version 1.2 of
  2008-02-05) and of its WSDL; the manual names the types 33 and 34, and both functions take the four an assignment
  file can carry. Neither has run against the SII, so both carry `unstable_`.

- **The customs codes of an export document held to the tables** (`unknownCustomsCodes`, from `dte-sdk/catalogs`).
  An export document (110, 111, 112) carries codes of the customs service's tables (Anexo 51 of the Compendio de
  Normas Aduaneras), and `createDocument` only checks the range of each one and writes it as given, so a code no table
  has was issued. The tables live in `dte-sdk/catalogs`, apart from the root, so the root cannot check against them.
  `unknownCustomsCodes(document)` takes a document as `createDocument` returns it and lists, as
  `{ field, code, table }`, each code its table does not have: the sale modality, the sale clause, the transport
  route, the ports of loading and unloading, the units of the tare and of the gross and net weights, the type of each
  package, the countries of the receiver and of destination, the nationality of the foreign receiver and the export
  payment terms (`CodModVenta` to `FmaPagExp` of Formato DTE 2.5). `field` names the field as `createDocument` names it in an
  error, as `transport.customs.packages[1].code`. It asks only whether the table has the code, not whether it fits
  another; an absent field and a document with no customs data give nothing; a document `createDocument` returned
  never makes it throw, and it never changes the document. A code written as text, as a nationality and a payment form
  are, is looked up as the number its digits make and reported as it is written.
  - **What to change:** nothing. Call it before issuing, where the tables are already imported.

- **Blocks of the caller's own text on the printed document** (`extraBlocks` of `renderPrintedSample`,
  `dte-sdk/pdf`). The printed sample drew a layout that took no text of the caller's: a company that prints its payment
  data, an observation or its commercial terms on its invoices could not. The new option takes a list of blocks
  (`PrintedBlock`: an optional `title` and the `lines`) and prints them in the order given under the detail, under the
  commissions of a document that has them, and above the totals, on the sheet and on continuous paper. A title is drawn
  as the titles of the tables are; each line goes in the small font at the left margin, wrapped to the width of the
  table (the roll's own width on the roll), a line break inside a string starts a new line, an empty string is an empty
  line that keeps its height, and a gap closes each block, a section's on the sheet. A tab is written as a space, as is
  each blank of Unicode the font has no glyph for, and
  the line and paragraph separators of Unicode start a new line. On the sheet each wrapped line is placed on its own,
  so a block taller than what is left of a page goes on to the next one under its header; a title keeps with its first
  line, and the last line of the last block keeps with the totals, so the last page is not the totals alone unless
  that line and the totals are taller than a page together. The
  header, the type box, the receiver, the detail, the totals, the acknowledgement of a transferable copy and the stamp
  with its legends are drawn as before. The blocks are read once, when the function is called. A block that is not a
  title, when it has one, and a list of lines, each a text, or that has no title with text and no line with text, is
  refused (`INVALID_OPTION`, `extraBlocks`, with the `index` of the block), a title of `null` and a hole in the list
  among them; a blank title on a block that has lines is no title; the number of blocks and lines has no limit. Text
  outside the font's encoding fails as it does in an item's name (`PDF_RENDER_FAILED`). Without the option, or with an
  empty list, a sample prints as in earlier releases, but for the one whose last detail line and totals are taller than
  a page together, told under Fixed.

- **Who issues a dispatch guide for export** (`issuer.exportGuide`, `ExportGuideIssuer`). `DTE_v10.xsd` declares
  `GuiaExport` in the issuer of a document, and Formato DTE 2.5 gives it to the dispatch guide alone (fields 38 to 40
  of the header): the code of who issues a guide that goes with an export or another exceptional transfer
  (`CdgTraslado`: 1 the exporter, 2 a customs agent, 3 a seller, 4 a taxpayer the SII authorised expressly) and the
  number and the date of the resolution that authorises it (`FolioAut`, `FchAut`). `createDocument` did not write it;
  the printed sample already read it. A dispatch guide (52) now takes `exceptionalTransferCode`, `authorizationFolio`
  (0 to 999999) and `authorizationDate` (2003-04-01 to 2050-12-31, written as `YYYY-MM-DD`), writes them between
  `Acteco` and `Sucursal`, and `fromSiiDocument` reads them back. Code 4 needs the number and the date
  (`MISSING_FIELD`); a code outside 1 to 4, a number outside its range and any of it on another type are refused
  (`INVALID_OPTION`), a date outside its range too (`INVALID_DATE`), and on a guide one that carries nothing is left
  out.
  - **What to change:** nothing on a guide that is no export; a guide whose transfer type is 8 or 9 is in the entry
    under Changed.

- **A line's price and amount in another currency** (`otherCurrency` of a line, `LineOtherCurrency`). `DTE_v10.xsd`
  declares `OtrMnda` in the detail of `Documento` and of `Exportaciones`, between `PrcItem` and `DescuentoPct`
  (Formato DTE 2.5, fields 23 to 28 of the detail), and `createDocument` did not write it. A line of a 33, 34, 46, 52,
  56, 61, 110, 111 or 112 now takes `unitPrice` (`PrcOtrMon`), `currency` (`Moneda`, at most three characters; the
  format names the table of the Banco Central, which the library does not hold) and, optionally, `conversionFactor`
  (`FctConv`), `discount` (`DctoOtrMnda`), `surcharge` (`RecargoOtrMnda`) and `amount` (`MontoItemOtrMnda`), each above
  zero and rounded to the decimals its schema type holds: six for the price, four on an export document, four for the
  rest. A `discount` or a `surcharge` of zero is none. An `amount` that is given is written as given; one left out is
  worked out from the line's quantity as field 28 defines it, (unit price × quantity) − discount + surcharge, exactly
  over its decimal digits and rounded half away from zero, as a line's amount in pesos is. A line with no quantity
  carries none, which an export document, whose schema requires it, refuses (`MISSING_FIELD`); an amount above zero
  that rounds to nothing is left out too, and refused where it is required (`INVALID_AMOUNT`). A settlement invoice
  (43) and a receipt, whose schemas declare no such element, refuse it (`INVALID_OPTION`). `fromSiiDocument` reads it back. The schema admits
  one `OtrMnda` a line, where the format speaks of up to two.
  - **What to change:** nothing in a call that gives no `otherCurrency`.

- **A document issued on behalf of a principal, or asked for by another RUT** (`principalRut`, `requesterRut`).
  `DocumentInput` and `Header` gain `principalRut`, the header's `RUTMandante`, and `requesterRut`, its
  `RUTSolicita`, which `createDocument` neither took nor wrote: only the printed sample read them. Formato DTE 2.5 has
  the first be the RUT of the principal "si el total de la venta o servicio es por cuenta de otro el cual es
  responsable del IVA devengado en el período" (field 49, page 19), and the second the RUT of whoever asks for the
  invoice "En casos de venta a público" (field 66, page 22). `createDocument` takes each in any shape and checks it
  with rut.ts (`INVALID_RUT` with `principalRut` or `requesterRut` in `details.field`), the codec writes
  `RUTMandante` between `Emisor` and `Receptor` and `RUTSolicita` between `Receptor` and `Transporte`, where
  `DTE_v10.xsd` declares them under `Documento`, and `fromSiiDocument` reads them back. Each is written only when
  given: the schema leaves both optional, the format marks both conditional (2), and whether a sale is on behalf of
  another or to the public is not in the document for the library to check. Both are written on every type
  `Documento` serves, 33, 34, 46, 52, 56 and 61. `Liquidacion`, `Exportaciones` and the header of a receipt declare
  neither, so on a 39, 41, 43, 110, 111 or 112 `createDocument` throws `INVALID_OPTION` with the field in
  `details.field` instead of building a document its schema rejects. A signed document of each of the six types with
  them validates against `DTE_v10.xsd`.
  - Formato DTE 2.5 marks the principal 0 on a purchase invoice (46) and the requester 0 on a dispatch guide (52):
    "No corresponde. Significa que el dato no debe ir en un determinado documento" (page 10). `Documento` declares
    both, no source of the SII rejects a document for either, and the format has the SII reject a document for what
    its header lacks, "No se rechazan documentos por errores de contenido" (page 11). So the principal of a 46 and
    the requester of a 52 are written and listed in `Document.warnings` with a new rule, `excludedByFormat`, and
    `field` `principalRut` or `requesterRut`, after `genericReceiver` and before the warnings of the taxes and of
    totals given by hand.
  - **What to change:** nothing in a call that gives neither. Code that builds a `Header` or a `SiiEncabezado` by
    hand need not give them.

### Changed

- **A receipt's payment medium is one of its five, written as its digit** (`INVALID_OPTION` on
  `options.paymentMedium`). `EnvioBOLETA_v11.xsd` makes a receipt's `MedioPago` an `xs:positiveInteger` from 1 to 5,
  which Formato Boletas Electrónicas 4.2 names in field 10 of the header (1 cash, 2 electronic payment, 3 electronic
  transfer, 4 cheque, 5 other), and `paymentMedium` was written as it came: one of an invoice's codes, such as `EF`,
  failed the schema. `createDocument` now takes on a receipt what that type reads as a whole number from 1 to 5 (the
  digit, a text with white space around it, a `+` or leading zeros, as `' 01'` or `'+3'`, and the number 1 to 5 a
  caller without types may pass), writes it as the plain digit, `'1'` to `'5'`, and carries that in the `Document`;
  anything else (`EF`, `''`, `'0'`, `'6'`, `'-1'`, `'1.0'`, a number that is not one of the five) fails the schema
  and is refused, and so is `null`, which was left out. An invoice keeps the codes of Formato DTE 2.5, written as
  before.
  - **What to change:** on a receipt, pass one of the five, and leave `paymentMedium` out where it was `null`. A
    receipt with any other value failed the schema, so none the SII accepted is refused but the one given `null`.
    One given as `' 01'` or `'+3'`, which the schema took, is now written as the plain digit (`1`, `3`), where it
    was written as it came; the number 1 was already written `1`, and the `Document` now carries it as the text
    `'1'`.

- **A purchase and sales book the SII's validations reject is refused** (`MISSING_FIELD`, `INVALID_AMOUNT`,
  `INVALID_OPTION` or `INVALID_DATE`, with the field in `details.field`, the position of the line in `details.index`
  and the number of the validation in `details.validation`; for a row of the summary, `INVALID_AMOUNT` with the field,
  `details.type` and the validation). `createPurchaseSalesBook` checked the type, the folio and the amounts of a line
  one by one, and built books that "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328" answers with a "Rechazo". It
  now refuses, at the first line and then the first row that breaks one:
  - 7, 8, 23 and 24: a line without its `date` or its `counterpartyRut`, on an invoice, an exempt invoice, a
    settlement invoice, a purchase invoice or a credit or debit note (30, 32, 33, 34, 40, 43, 45, 46, 55, 56, 60, 61),
    and on a sale line of an export document too (101, 104, 106, 110, 111, 112); a sale line of a purchase invoice
    (45, 46) goes without the RUT.
  - 13 and 29: an exempt invoice (32, 34) whose exempt amount is zero, or whose net amount or VAT is not.
  - 18: a purchase line whose `fixedAssetVatAmount` is above its VAT, the recoverable, the common-use and the
    non-recoverable one together.
  - 19 and 39: `issuedByBookOwner` on a line that is not a credit or a debit note (55, 56, 60, 61, 104, 106, 111,
    112).
  - 28: an invoice (30, 33) of a sales book with its net amount, its exempt amount, its VAT and its total in zero.
  - 31: `totalVatWithheld`, `partialVatWithheld` or `vatNotWithheld` above zero on a sale line that is not a
    settlement, a settlement invoice, a purchase invoice or a note (103, 40, 43, 45, 46, 55, 56, 60, 61, 104, 106,
    111, 112).
  - 35: a sale line dated out of the month of the book, unless its `serviceIndicator` is 1, the periodic home services
    the format has go in the period their tax accrues in, or the book is `special`.
  - 46, 47, 49 and 50, on the summary of the period of a sales book: receipts (35, 39) without a net amount above
    zero; exempt receipts (38, 41) without an exempt amount above zero, or with a net amount or a VAT; tickets without
    an invoice (919, 924) with neither an exempt amount nor their own tickets above zero.
  - **What to change:** give each line of those types its `date` and its `counterpartyRut`, date the lines of a sales
    book in its period, and give a row of receipts its net amount, its VAT and its total, where a total alone was
    taken. A book that breaks one of the other validations of the list (13, 18, 19, 28, 29, 31, 39, 46, 47, 49 and 50)
    was built and is refused: correct the line or the row the error names. A line an adjustment takes out
    (`adjustment: 'remove'`) is held as any other: it carries the date, the RUT and the amounts of the line it takes
    out, as the format's example of an adjustment has it, where its type and its folio alone were taken. The books the
    certification run builds are the ones it built: with the SII's real test set of one company, read in private, the
    sales book, the purchase book and the guide book come out the same byte for byte, but for the signature.
- **A purchase line is written with its net amount and its VAT, as zero when left out** (`MntNeto`, `MntIVA`),
  unless it brings its exempt amount alone, with no rate, and is not an invoice, a settlement invoice or a purchase
  invoice (30, 33, 40, 43, 45, 46). The SII rejects a purchase line whose net amount comes without a VAT, whose VAT
  comes without its net amount, whose total comes with none of its amounts, and one of those six types without a VAT
  (validations 1, 2, 6 and 11), and field 15 of the purchase detail of the format says: "Si en un documento no hay IVA
  recuperable debe venir con cero". A line with a rate and no net amount, and one with common-use or non-recoverable
  VAT, were already written so.
  - **What to change:** nothing, unless code reads `netAmount` or `vatAmount` of a `BookEntry` of a purchase book and
    expects it absent. Four shapes of a purchase line are written otherwise than before: one given with its net amount
    alone now carries a VAT of zero; one given with its VAT alone, a net amount of zero; one given with no net, exempt
    or VAT amount, with its total alone or with nothing, a net amount and a VAT of zero; and an invoice, a settlement
    invoice or a purchase invoice given with its exempt amount alone, a net amount and a VAT of zero. The lines of a
    sales book, and a purchase line of any other type with its exempt amount alone, are written as before.

- **The total of a document is checked with every tax of its totals** (`TOTAL_MISMATCH` on `totals.totalAmount`, with
  `expected` and `actual`). Formato DTE 2.5, field 124, adds to the total the additional and specific taxes, the VAT
  on a trading margin and the advance VAT, and takes off the VAT withheld "en caso de facturas de compra"; the table
  of codes says which each code is. Totals given by hand that carried a tax code other than 15 were not checked at
  all, since nothing knew the side of the sum of any other code. A withholding the table gives a sale (46, 53), whose
  side the format does not state, and the four codes the schema lists and the table does not describe (16, 40, 54 and
  55) still leave the total unchecked.
  - **What to change:** totals given by hand with an additional tax or a withholding other than the whole VAT must add
    up as field 124 says, or are refused where they were written.

- **Totals given by hand take no tax code the schema does not list** (`INVALID_OPTION` on
  `totals.withholdings[i].taxCode`, or on `items[i].additionalTaxCodes` for a line of such a document, with the code
  in `details.taxCode`). `TipoImp` and `CodImpAdic` are an `ImpAdicDTEType` of `SiiTypes_v10.xsd`, which lists the 40
  codes of the table of Formato DTE 2.5 and four more: any other code was written and failed the schema. The SII's
  instructions on validations (June 2026) announce a check of it too: "Si el tipo de impuesto no existe en tabla de
  Impuestos". Totals worked out by `createDocument` take, of the codes of the table, the ones it gives the
  type; the four the table does not describe are taken in totals given by hand only, since nothing here knows how to
  work them out. A code is a number: one given as text (`'24'`), which was written, is refused too, in the totals
  and on a line.
  - **What to change:** nothing, unless a document carried a code outside those 44, which the SII's schema rejects,
    or a code as text, in its totals or on a line, which is passed as a number.

- **The amount of a tax of the totals is a whole number of at most 18 digits** (`INVALID_AMOUNT` on
  `totals.withholdings[i].amount`). `MontoImp` is a `ValorType` of `SiiTypes_v10.xsd`, a whole number of either sign
  and 18 digits. Totals given by hand wrote any value as it came, so an amount with decimals or of 10^18 or more
  failed the schema, and one given as text or missing was written as it was. The total is added up over those
  amounts, so they are checked before it is.
  - **What to change:** nothing, unless totals given by hand carried a tax amount that is not a whole number: round
    it, and pass it as a number.

- **The own VAT and the VAT of third parties of the totals are amounts their fields hold** (`INVALID_AMOUNT` on
  `totals.ownVatAmount` or `totals.thirdPartyVatAmount`). `IVAProp` and `IVATerc` are a `MontoType` in `Documento`, a
  whole number from zero up, and a `ValorType` in `Liquidacion`, the root of a settlement invoice (43), a whole number
  of either sign, both of 18 digits. Totals given by hand wrote the two as they came: one with decimals, below zero on
  a type other than a 43, of 10^18 or more, `NaN`, `Infinity` or text that is no whole number was written and failed
  the schema, and `null` was left out. Such an amount, `null` too, is now refused before a folio is stamped, after the
  other amounts of the totals and before validations 55 and 57, so totals with two faults name the amount. An amount
  is a number: one given as text that reads as a whole number (`'5'`) or as a `bigint`, which was written as it came
  and the schema took, is refused too, as the other amounts of the totals already were.
  - **What to change:** nothing, unless totals given by hand carried an own VAT or a VAT of third parties the schema
    rejects, one as text or one as `null`: give a whole number, from zero up on any type but a 43, or leave it out.

- **An amount of the totals has 18 digits at most** (`INVALID_AMOUNT` on its field). A net amount, an exempt amount,
  a VAT, a deposit guarantee or a total of 10^18 or more is refused, of either sign on a settlement invoice: their
  types, `MontoType` and `ValorType`, hold 18 digits. An invoice given by hand with a net amount of 10^18 and a total
  that added up was written and failed the schema on both. Totals worked out from the lines are held to it too, and
  name the first amount that reaches 19 digits: a line of a million units at 900,000,000,000 each is refused on
  `totals.totalAmount`. The digits are looked at before the sum of the total, so totals that also do not add up name
  the amount.
  - **What to change:** nothing: no such document passed the SII's schema.

- **A rate of the totals is one its field holds** (`INVALID_AMOUNT` on `totals.vatRate` or on
  `totals.withholdings[i].rate`). `TasaIVA` and `TasaImp` are a `PctType` of `SiiTypes_v10.xsd`, a number from 0.01 to
  999.99 with two decimals, and `Documento` stops its `TasaImp` at 100.00, which `Liquidacion`, the settlement invoice
  (43), does not. Totals given by hand wrote any rate as it came: a rate of zero or below, with three decimals, above
  its field's limit, `NaN` or text that is no number was written and failed the schema. Such a rate is now refused
  before a folio is stamped, after the amounts of the totals. A rate is a number, as an amount is: one given as text
  that reads as a number (`'19'`), which was written as it came and the schema took, and one given as `null`, which
  was left out, are refused too.
  - **What to change:** nothing, unless totals given by hand carried a rate the schema rejects, or one that is not a
    number: give a number its field holds, or leave the rate out where the format lets it out.

- **The rate of a commission is above zero** (`INVALID_AMOUNT` on `commissions[i].rate`). `TasaComision` is a
  `PctType` too. A rate below zero, or one above zero that its two decimals bring to zero, was written and failed the
  schema, and is now refused; a rate of zero is no rate and is left out, as a line percent of zero is, where it was
  written as `0` and failed the schema as well.
  - **What to change:** nothing, unless a commission carried a rate of zero or below, whose document the SII's schema
    rejects.

- **The state of an assignment upload** (`unstable_queryAssignmentUploadStatus`). It returned `ESTADO` and `GLOSA` of
  the answer as the state of the upload. By the SII's manual of the service those are the result of the query, 0 when
  the registry took it, and the state of the upload is in the body: `ESTADO_ENVIO` and `DESC_ESTADO`. The answer now
  carries them as `uploadState` and `description`, and `status` reads the state as the manual lists it: `accepted`
  (`EOK`), `rejected` (`RSC`, `RFS`, `RCR`, `RDC`, `RCS`), `annulled` (`EAN`), `pending` (`UPL`, `RCP`, `SOK`, `FSO`,
  `COK`, `VDC`, `VCS`) or `unknown`. The result and its gloss are read from the header of the answer and the state
  from the body of an answer whose result is 0, the result and the gloss with their entities decoded; an answer whose
  result is empty is not one (`SII_RESPONSE_INVALID`). A token the registry
  refuses (results 3, 4 and 5) is renewed once, which costs a token handshake, and an internal error of the service (6,
  7 and 8) is repeated, with the attempts and the waits of the retry policy, where both came back as a code to read.
  - **What to change:** read `status`, or `uploadState`, where the code was read as the state of the upload: `code` 0
    says the query was taken, not that the upload was accepted. Catch `SII_TOKEN_INVALID` and `SII_QUERY_ERROR` where
    the results 3 to 8 were read from `code`. A value of `AssignmentUploadStatus` built by hand, as a test double is,
    needs its three new fields. An answer whose result is empty came back with a `code` of `''`, and is
    `SII_RESPONSE_INVALID` now.

- **A later assignment holds the earlier ones to the document and to each other** (`unstable_createReassignment`). A
  previous file whose signatures all verified was taken whatever its assignments said, beyond their numbering and the
  last assignee. Each earlier assignment must now name the document the file carries, by its type, issuer, receiver,
  folio, date and total (`INVALID_OPTION`, `IdDTE`), the numbers compared as numbers and the RUTs in whatever shape
  they are written, the first must be made by the creditor of the document and each later one by the assignee of the
  one before it (`INVALID_OPTION`, `Cedente`).
  - **What to change:** nothing for a file `unstable_createAssignment` and `unstable_createReassignment` built. A file
    from elsewhere whose assignments name another document, or do not follow each other, is now refused.

- **A credit note's line in the folio consumption report.** `createFolioConsumption` reports credit notes (61) since
  0.17.0, but `folioConsumptionEntryFromDocument`, which derives a line of the report from an issued document, took a
  receipt alone and refused a 61 (`INVALID_DOCUMENT_TYPE`), so the line of a credit note was built by hand. It now
  derives it, with the net, the VAT and the exempt amount of the note, and still refuses every other type. Which
  credit notes go in a report stays the caller's to say: the function does not look at the document a note changes.
  It refuses a note whose total is not the sum of its net, its VAT and its exempt amount (`BOOK_TOTAL_MISMATCH`,
  `totalAmount`), which is how field 6 of the report's format defines the total of a summary: a note with withheld
  VAT, another tax or a deposit guarantee, none of which a receipt carries. `ConsumoFolio_v10.xsd` admits the credit
  note in a summary; the format of the report, of 2020, names the two receipts alone.
  - **What to change:** nothing. Code that relied on the refusal of a 61 now gets its line.

- **Three states of a book are rejections** (`classifyUploadStatus`, `uploadStatusMessage`, `queryUploadStatus`,
  `waitForUploadStatus`, the certification run). No document of the SII that was found lists the states of a book.
  Field behaviour is that the SII answers the upload of a book `LRS` when it does not validate against its schema,
  `LRC` when its cover is refused and `LRF` when its signature does not verify, each a rejection. They were `unknown`
  with the gloss "Estado desconocido: …": `waitForUploadStatus` already returned on them, but the certification run
  read them as no rejection, so a book refused with one was declared and its approval wait ran its course. They are
  now `rejected`, glossed "Libro rechazado por error en schema", "… en carátula" and "… en firma", and the run keeps
  them as a rejected diagnosis. The comment of the catalog says which glosses rest on the SII's table (the eight of 3.3
  of "Consulta de Estado de Upload Dte") and which on field behaviour (these three, and `LOK`, `LSO`, `LRH`, `LNC`).
  - In the books phase, a book refused with `LRS`, `LRF` or `LRC` is not sent again: a book sent again changes only
    its period and its kind of submission, and its file, its kind of book and its notification folio would be refused
    the same way. Wherever its status is read (the first status check, the cross-check of the approval wait, after a
    resend), the run takes no other period for it, marks none occupied, and takes it out of the results at once, so no
    later declaration names the track id the SII refused. It stops with its diagnosis, and the portal client's logger
    says once what to look at (`certification book refused, not sent again`, with `uploadStatusChecks`). When no book
    is left to send, the search for a free period stops, and an adjustment is decided from the totals of the books
    that go, not of a refused one. The totals a refused total submission of the sales or the purchase book kept for
    an adjustment leave the state with it; a refused adjustment leaves the totals of the total submission it
    adjusted, which the SII took.
  - **What to change:** code that branches on `unknown`, or compares the gloss, for `LRS`, `LRC` or `LRF`.

- **The status of an export document** (`queryDocumentStatus`, types 110, 111 and 112). It refused them with
  `INVALID_DOCUMENT_TYPE` and sent nothing; it now sends the query. The SII's manual of `QueryEstDte` gives `MontoDte`
  as "String numérico 1-15" (`xsd:string` in its WSDL); field behaviour is that the SII compares it with the total the
  document declares, in its own currency and with its decimals, and answers that the data do not match an accepted
  export document asked with its total rounded, truncated or in pesos. An export document is now asked with its total
  as the document writes its `MntTotal`; a total `Exportaciones` does not take (below zero, more than four decimals) is
  `INVALID_AMOUNT`. Every other type is asked as before. The SII's advanced query (`QueryEstDteAv`) is not in dte-sdk.
  - **What to change:** code that relied on the refusal of an export type as a guard. An export document is asked
    with the total it declares, not one rounded or in pesos.

- **The certification run verifies every envelope of documents before it uploads it** (`dte-sdk/portal`), with
  `verifyTransmittedEnvelope`. One that does not verify throws `SIGNATURE_INVALID`, whose details name the document
  (`index`, `type`, `folio`) and the check (`signature`, `stamp`) or the envelope (`check: 'envelope'`), and nothing is
  sent. It cannot be turned off.
  - The test sets and the simulation are checked before `beforeUpload` is called, and the step ends as when a
    `beforeUpload` throws: the envelope kept as an artefact, its folios counted as used.
  - `sendReceiptsSet` checks the receipts envelope before it uploads anything, and throws.

- **The glosses of the states of an upload follow the SII's table.** The SII's "Manual de Desarrollador Externo -
  Consulta de Estado de Upload Dte" (OI2004_CEUPDTE_MDE 1.10, `estado_envio.pdf`), 3.3 "Estados de Salida", glosses
  `SOK` "Schema Validado", `CRT` "Carátula OK", `FOK` "Firma de Envió Validada" and `PDR` "Envió en Proceso";
  `uploadStatusMessage` glossed them "Schema validado, validando firma", "Carátula validada, finalizando proceso",
  "Firma validada, procesando envío" and "Envío en proceso, validando". It now gives the SII's wording, in sentence
  case and with the accent where Spanish puts it (`Firma de envío validada`, `Envío en proceso`). The classes do not
  change.
  - **What to change:** code that compares the text of these glosses.

- **The simulation repeats its pass over the plan until it holds 20 documents** (`IssueSimulationOptions`, `minimumDocuments` of
  `issueSimulation`, `simulationMinimum` of `runCertification` and `sendSimulation`, `IssuedSimulation.passes`,
  `simulationFolioNeeds`; `dte-sdk/portal`). Field behaviour is that the "Declarar avance" form takes a simulation
  envelope of 20 to 100 documents, and the basic set alone holds eight: a company whose sets added up to fewer sent a
  simulation the form does not take. When one pass over the plan's sets holds fewer than the minimum, 20 by default,
  the simulation now repeats the pass whole, each pass with folios of its own and each note referring to the document
  of its own pass, until it holds that many, never past the 100 documents the SII's certification manual gives as
  the maximum (page 27). `simulationFolioNeeds` counts the folios of every pass. A plan whose one pass holds the
  minimum is issued byte for byte as before. A minimum that is not a whole number from 0 to 100 throws
  `INVALID_OPTION { field: 'minimumDocuments' }` before any folio is taken; 0 issues one pass.
  - **What to change:** code that calls `issueSimulation` or `simulationFolioNeeds` on a plan of fewer than 20
    documents and wants one pass gives `minimumDocuments: 0` (or `simulationFolioNeeds(plan, 0)`); a run gives
    `simulationMinimum: 0`. Code that builds an `IssuedSimulation` of its own must give it `passes`.

- **The certification run stops on a line of the test set shaped like a row of items it did not read**
  (`unreadLines`, `dte-sdk/portal`). A line of a case left unread that is words, a space and a whole number at the
  end (`Caja chica 5` in a set whose cells are written apart by single spaces) may be an item the reader did not
  take, and issuing without it spends folios on a document short of a line. By default (`unreadLines: 'stopOnRows'`)
  the run now stops there, before any folio is asked for, with `SII_PORTAL_UNEXPECTED_PAGE` naming the set, the case
  and those lines, as it stops on an export set it cannot issue; any other unread line is only logged. `'stop'` stops
  on any unread line, `'warn'` only logs them all.
  - **What to change:** a run that stops this way should read the lines it names; when none is an item,
    `unreadLines: 'warn'` lets it go on. A state stored by an earlier release after it read the test set keeps the
    plan that release made, where a line of prose that ends in a number went as an item: the run names that line as
    not read, and with `'warn'` it issues from the stored plan, the line an item still. When a line it names is no
    item, start the run again and do not resume that state, so that the set is read anew.

- **The certification run sends the books of the test set as special books** (`runBooks`, `monthlyBooks` of
  `runCertification`, `RunBooksOptions`, `CertificationBookInput.notificationFolio`, `CertificationPlan.salesBook` and
  `guideBook`, `BookSetPlan`; `dte-sdk/portal`). The SII's "Formato de Información de Compras y Ventas" (version 2.2),
  section 1.1, point 3 b, calls special the files the SII asks for through a notification, and says a special file is
  told from the regular books by the folio of the notification on its cover; the text of the test set asks for each
  book in a set of its own with a number of attention. Field behaviour is that the SII's review takes each book of the
  test set as a special book whose notification folio is the number of attention of its own set, and that a book sent
  as a monthly one has had its cover refused. The sales, purchase, exempt purchase and guide books now go `ESPECIAL`,
  each with the number of attention of its own set as `FolioNotificacion`; before, the sales and purchase books went
  `MENSUAL` with no folio and the guide book with folio 3. The plan keeps the number of attention of the sales-book and
  guide-book sets, and a plan stored before this change is read again from the set text the state keeps. A book whose
  number is found nowhere, or is one `FolioNotificacion` cannot carry (not a positive integer of at most 10 digits;
  leading zeros are dropped), goes as before, and the run says so once in the portal client's logger. The period and
  the kind of submission are chosen as before. The totals kept for an adjustment now name the notification folio of the
  book they went with (`AccumulatedTotals.notificationFolio`), and an adjustment carries only the totals of a book of
  its own kind: totals stored before this change belong to a monthly book, and do not carry into a special one.
  `createCertificationSalesBook` and `createCertificationPurchaseBook` take a `notificationFolio` that makes the book
  special, and stay `MENSUAL` without it. None of this has been run against the SII yet: the format identifies a special
  book by its notification folio and says its period is the first one it covers, so what the SII answers when the run
  sends a special book again on an earlier period (a second total sending under the same folio) is not known.
  - **What to change:** `monthlyBooks: true` sends the books as before. Code that compares a whole plan of
    `planCertificationSets` finds two more keys when the text has those sets.

- **The exchange answers acknowledge the goods only of the documents addressed to the company**
  (`createExchangeAnswers`, `runExchange`, `receiptsForEveryDocument` of `runCertification`; `dte-sdk/portal`). Field
  behaviour is that the exchange stage has been passed with a receipt of goods only for the document addressed to the
  company; the receipts (`EnvioRecibos`) acknowledged every document of the set, also the one the reception marks as
  not received for its receiver and the result rejects. They now hold a receipt for each document addressed to the
  company, the ones the reception takes. The schema of `EnvioRecibos` asks for at least one `Recibo`, so a set with no
  document addressed to the company still gets a receipt for every document; `ExchangeAnswers.noDocumentForCompany`
  says so, and `runExchange` says it in the portal client's logger and in its `detail`. The reception and the result do
  not change.
  - **What to change:** `receiptsForEveryDocument: true` keeps a receipt for every document. An `ExchangeAnswers`
    built by hand, as a test double is, must give `noDocumentForCompany`.

- **An export document enters a book in pesos.** "Formato de Información de Compras y Ventas", version 2.2, section
  1.4, says of every book: "Todos los valores de montos deben venir en pesos". `bookEntryFromDocument` copied the
  totals of an export document (110, 111, 112) as the document has them, in its own currency: an export invoice for
  1000 US dollars entered the book as 1000 pesos, and one whose total had decimals was refused later, by the book,
  with `INVALID_AMOUNT` and nothing saying why. Its line now takes the exempt amount and the total in pesos: the
  document's own when its currency is the peso, those it carries in `OtraMoneda` (written when it was issued with
  `exchangeRate`), or, when it carries none, its own converted with the new `exchangeRate` option, each rounded once,
  half away from zero, to a whole peso, as `convertToPesos` does. Formato DTE 2.5 asks that conversion of every export
  document (its changes of 2017-05-31: "es obligatorio informar la conversión a pesos chilenos"), and the rate is the
  one of its field 130: that of the issue date, published by the Banco Central de Chile. The option is checked as
  `createDocument` checks its `exchangeRate`, rounded to four decimals and refused unless it is above zero and,
  rounded, below 10^6, and it is compared with the rate a document carries after that rounding. Without either it is
  refused with `MISSING_FIELD` and `exchangeRate` in `details.field`: a rate the document does not carry is not
  guessed. A rate that differs from the one the document carries, or one given with a document that is not an export
  one, is refused with `INVALID_OPTION`; an amount in pesos that is not a whole number, whichever way it was reached,
  with `INVALID_AMOUNT` naming the amount (and `converted` in `details.kind` when the option converted it). A
  document issued elsewhere whose `OtraMoneda` carries pesos with decimals, which the schema admits, stays refused,
  and is booked with a line written by hand. The book RUT is still checked before anything else. `creditNoteSign:
  'negative'` now negates an export credit note (112) as it negates a credit note (61). Not solved here: an export
  without payment (`FmaPagExp` 21) enters with its exempt amount in pesos and a total of zero, which the book reports
  in `totalMismatches` and refuses under `strictTotals`. The line of any other document is as before.
  - **What to change:** pass `exchangeRate` to `bookEntryFromDocument` for an export document issued without one.
    Code that booked export documents took their amounts as pesos, and the books it sent need a look. Code that
    books credit notes with `creditNoteSign: 'negative'` now gets an export credit note negative too.

- **Codes of additional tax or withholding the totals cannot carry are refused** before a folio is stamped, each with
  the code in `details.taxCode`. Each of these documents was issued before, with the code on the line and the totals
  without its tax.
  - **A code the table of codes does not hold**, 16, 40, 54 and 55 among them, which `ImpAdicDTEType` admits and the
    table does not describe (`INVALID_OPTION`, `items[i].additionalTaxCodes`). **What to change:** use a code of the
    table, or give the totals by hand.
  - **A code the type does not take** (same error): a purchase withholding (15 without `withholdVat`, 30 to 34, 36 to
    39, 41, 47 to 49, and 301 to 481) on a 33, 34 or 52; a sale code (14, 17 to 19, 23 to 28, 35, 44 to 46, 50 to 53,
    271) on a 46; the diesel and gasoline taxes (28, 35) on a note, since the table names only the seller's invoice;
    and any code on a settlement invoice (43) but the code 15 of `withholdVat`.
    Explicit totals are the caller's and skip this check. **What to change:** take the code off the line, or give the
    totals by hand with its tax.
  - **A withholding on a sale**, codes 46 and 53, which the table gives a 33: field 124 states the side of the total
    of "IVA Retenido productos (en caso de facturas de compra)" alone (same error). **What to change:** give the
    totals by hand with the withholding.
  - **A code other than 15 beside a withholding of the whole VAT** (`INVALID_OPTION`, `withholdVat`), a purchase
    invoice left on its default included, as a 46 whose line carries 30 or 301. Code 15 given in `additionalTaxes`
    beside it is refused the same way: `withholdVat` works it out. **What to change:** `withholdVat: false`, and the
    withholdings of the lines are worked out each by its code.
  - **A code beside `pricesIncludeVat`** (`INVALID_OPTION`, `pricesIncludeVat`): `MntBruto` is "Sólo para documentos
    sin impuestos adicionales" (field 10 of the header, page 13). **What to change:** give net prices, or the totals
    by hand.
  - **A code worked out from lines a global adjustment applies to** (`INVALID_OPTION`, `globalAdjustments[i]`).
    Section D (page 44) says the adjustments "aumentan o disminuyen la base del impuesto" and that when "en la Zona de
    Detalle hayan ítems con distintos códigos de impuesto o retenciones, el campo 'tipo de valor' del descuento debe
    ser %". It says how such an adjustment is written, not how a code's share of it is taken nor rounded, so the
    library does not guess the base. **What to change:** give that code's `amount` in `additionalTaxes`.
  - **A code whose amount is not the rate by its lines**, 14 and 50 (the VAT on a margin), 17 (over the slaughter
    base), 28 and 35 (diesel and gasoline) and 51 and 52 (compressed natural gas and liquefied petroleum gas), without
    an amount (`MISSING_FIELD`, `additionalTaxes`). The table of codes names 51 and 52 by what they charge a volume
    ("1,93 UTM/KM3", "1,40 UTM/M3") and gives them no rate, and the SII's instructions on validations (June 2026)
    leave the fuels out of the rate by the line ("excepto combustibles", page 5): a rate given for one of them is not
    multiplied by its lines. **What to change:** give its `amount`, with its `rate` for 14, 17 and 50.
  - **A code whose rate the table does not give and the caller does not either**, on a type that takes the code: 15
    without `withholdVat`, 31, 38, 39, 41, 47 and the codes of total withholding 301, 321, 331, 341, 361, 371 and 481
    (same error). **What to
    change:** give its `rate`, as `{ taxCode: 15, rate: 19 }`, or its `amount` with its rate.
  - **An amount without a rate on a code whose rate the table does not give**, a specific tax apart
    (`MISSING_FIELD`, `additionalTaxes[i].rate`); one the table gives its rate, as code 24, takes it from there.
    **What to change:** give its `rate` too.
  - **Code 49** on a purchase invoice or one of its notes, the types that take it, whose 0 % `TasaImp` cannot hold:
    `PctType` runs from 0.01 (`INVALID_AMOUNT`, `items[i].additionalTaxCodes`); and a rate given that is not a number
    or that, rounded to its two decimals, is outside 0.01 to 100 (`INVALID_AMOUNT`, `additionalTaxes[i].rate`):
    `Documento` stops its `TasaImp` at 100.00. **What to change:** give a rate `TasaImp` holds, and for code 49 the
    totals by hand, without a rate. The table gives code 49 "0% de retención" and the schema takes no rate of 0, so
    the code is written with an amount of zero and no `TasaImp`; whether the SII takes it that way has not been seen.
  - **Explicit totals that leave out the code of a line with an amount** (`MISSING_FIELD`, `totals.withholdings`). A
    line at zero adds nothing to a tax and keeps its code. **What to change:** list the code in `withholdings`.
  - **More than 2 codes on a line and more than 20 `ImptoReten`**, the `maxOccurs` of `CodImpAdic` and `ImptoReten` in
    `DTE_v10.xsd` (`INVALID_OPTION`, `items[i].additionalTaxCodes`, `totals.withholdings`). **What to change:** at
    most 2 codes a line and 20 taxes a document.

- **Two book lines are refused that were built wrong** (`bookEntryFromDocument`). A credit note booked with
  `creditNoteSign: 'negative'` whose sale line writes a VAT withheld or a VAT not withheld (`INVALID_OPTION`,
  `creditNoteSign`): `IVARetTotal`, `IVARetParcial` and `IVANoRetenido` are a `MontoType`, from zero up, as
  `DepEnvase` is. One with a withholding of zero and a VAT, whose line now carries that VAT as not withheld (see
  Fixed), was booked with every amount negative and is refused too; one with a withholding of zero and no VAT takes
  the sign as before. And a VAT withholding other than code 15 that has an amount and no rate, on the sale line of a
  purchase invoice or a note (46, 56 and 61 among them), whose fields take it whole or partial and cannot tell which
  without the rate (`MISSING_FIELD`, `totals.withholdings`); on any other type it goes to `otherTaxes` without a rate
  (see Fixed). **What to change:** book that note with the positive sign; give the withholding its rate.

- **More than 40 references are refused** (`INVALID_OPTION`, `details.field` `references` or `receiptReferences`).
  `DTE_v10.xsd` declares `Referencia` with `maxOccurs="40"` under `Documento`, `Liquidacion` and `Exportaciones`, and
  `EnvioBOLETA_v11.xsd` the same 40 under a receipt's `Documento`. `createDocument` wrote a 41st, and the document did
  not validate. It now refuses it before a folio is stamped, as it refuses more than 60 lines.
  - **What to change:** cite at most 40 documents. Formato DTE 2.5 gives `IndGlobal` to a document that refers to more
    than 20 of one type: one global reference (`global: true`, folio 0) stands for them.

- **A dispatch guide for export is asked for what the format asks of it** (`createDocument`). A guide (52) whose
  `options.transferType` is 8 or 9 was built with nothing said of who issues it, and one of 9, a sale for export, with
  its lines in pesos alone. Formato DTE 2.5 makes the code of the issuer required "si Indicador tipo de traslado con
  valor 8 y 9" (field 38 of the header), and the price and the amount of a line in another currency required "en
  Guías de Despacho con Indicador de tipo de Traslado de Bienes = 9" (fields 23 and 28 of the detail). Such a guide
  without `issuer.exportGuide.exceptionalTransferCode`, and a line of a guide of 9 without `otherCurrency`, are now
  refused (`MISSING_FIELD`). No such guide has been sent to the SII, so what it answers to one without them has not
  been seen. The certification run and its simulation issue the guides of a test set as before: a set names the
  motive of a guide and gives neither, so a guide whose motive is an export goes out with its transfer type alone.
  - **What to change:** a guide issued with `transferType` 8 or 9 must give
    `issuer.exportGuide.exceptionalTransferCode`, and one with 9 an `otherCurrency`, with its `unitPrice` and
    `currency`, on each line. `exportGuide` goes on the issuer of the guide alone: the same issuer given to another
    type is refused.

### Fixed

- **A printed sample whose last detail line does not fit on a page with its totals takes fewer pages**
  (`renderPrintedSample`, on the sheet). The totals, the acknowledgement box and the stamp keep with the last line of
  the detail. When that line and they were taller than a page together, as a line whose description runs to some sixty
  lines is with its totals, each block that keeps with the next went to a page of its own: the sample of one such line
  had five pages, three of them with no line of the detail. Blocks that keep together and that no page holds together
  are now placed each by its own height: that sample has two pages, the line on the first and the totals and the stamp
  on the second. A sample whose last line fits on a page with its totals has the pages it had.
  - **What to change:** nothing.

- **A sale line taken from a document that is not a purchase invoice, a settlement or a note keeps the VAT it
  withholds in its other taxes** (`bookEntryFromDocument`, `otherTaxes`). On a sale line every withholding of VAT went
  to `totalVatWithheld` or `partialVatWithheld`, whatever the type. The sales detail of the format keeps those fields
  for "Facturas de compra recibidas cod (45, 46) y Notas de Crédito y Débito asociadas" and has an issued sale invoice
  carry a withholding by a change of subject in `OtrosImp`, and the SII's validation 31 rejects them on any type but a
  settlement, a settlement invoice, a purchase invoice and a note, so the line of an invoice (33) with a withholding
  was one the SII rejects, and the book would now refuse it naming a field the caller never wrote. It stays in
  `otherTaxes` under its code, with its rate when it has one, and adds to the total of the line as field 36 of the
  sales detail has it: a document whose own total takes the withholding off is reported in `totalMismatches`, as any
  total that is not the formula's.
  - **What to change:** code that read `totalVatWithheld` or `partialVatWithheld` of the sale line of such a
    document reads `otherTaxes`.
- **A sale line taken from a purchase invoice whose VAT was withheld in part carries the VAT that was not**
  (`bookEntryFromDocument`, `vatNotWithheld`, `IVANoRetenido`). Field 37 of the sales detail of the format defines it
  as the VAT less the VAT withheld, and the SII's validation 37 objects to a line whose VAT is not the three together;
  the line carried `partialVatWithheld` alone. A line whose whole VAT was withheld, and a purchase line, carry none,
  as before.
- **A credit note booked with `creditNoteSign: 'negative'` negates its amount of the period and its non-billable
  amount with its total** (`bookEntryFromDocument`). They were left above zero beside a total below it, so the amount
  of the period was no longer the total and the amount that is not billable together, which the SII's validation 34
  asks.
- **A credit note booked with `creditNoteSign: 'negative'` negates its own VAT and its VAT of third parties with its
  VAT** (`bookEntryFromDocument`). They were left above zero beside a VAT below it, so the two together were no longer
  the VAT, which the SII's validation 36 asks of the line.
- **A withholding of zero leaves the whole VAT of a sale line as not withheld** (`bookEntryFromDocument`). A sale line
  has a field for the whole VAT withheld and another for a part of it, and a withholding of zero adds to neither: code
  49 of a purchase invoice that withholds nothing, whose rate of 0 `TasaImp` does not hold, is one. It is booked
  without a rate, as it was, and now with its whole VAT as the VAT that was not withheld (`vatNotWithheld`,
  `IVANoRetenido`), so that the three fields add up to the VAT (the SII's validation 37). A credit note whose line
  writes it takes no negative sign, as told under Changed.

- **The directory folio registry is safe across processes** (`createDirectoryFolioRegistry`, `dte-sdk/node`). It kept
  the ledger in one file and ordered the calls of one registry only, and said it was for a single process. Ten processes
  reserving five folios each from one directory got between 19 and 32 repeated folios out of 50, and two registries on
  one directory in one process 25 out of 50; a folio given twice ends in two documents with the same folio, and the SII
  rejects the second. Every change (`reserve`, `markSent`, `markAnnulled`, `release`) now reads, changes and writes the
  ledger holding `folios.json.lock`, a file created exclusively in the directory, readable by its owner only, that names
  its holder (a token, the process id, the host name, how long the machine had been up and, on Linux, the identifier of
  its boot) from the instant it exists, and is removed when the change ends, a failed one included. It is written whole
  to a file of its own and then hard-linked to its name, which fails if the name exists, so it is never read empty or
  half written; on a file system without hard links it is created in place and written after, and only there reads as
  unknown for an instant. Whoever finds it held waits, with a growing pause and some jitter, up to `lockWaitMs` (15 000
  ms by default), and then fails with `FOLIO_LEDGER_LOCKED`. A lock is judged by its age and its content read through
  one handle, and removed only while its name is still that file.
  - A lock whose holder is a process of this host that still exists is never taken over, whatever its age, so a holder
    that is stopped or blocked keeps its lock and nobody writes under it. Every registry of a process, and every copy
    of the library loaded in it, shares a random identifier of this process instance, written in every lock, and the
    tokens of the locks the process holds right now: a lock that carries this instance's identifier with a token none
    of its changes holds belongs to a change that has ended, and is taken at once. A lock that only names this process
    id, with another identifier or none, may be another process's of the same id (containers on one volume that share a
    host name) and goes through the age and existence tests like any other, so that unsupported case blocks instead of
    giving a folio twice.
  - Another lock is taken over once older than `lockStaleMs` (10 000 ms by default, from 1 000 to about 74 days) plus
    the two seconds that the coarsest modification times in use (FAT) can hide, when its process is gone or it was
    written before the machine last started, and when its holder cannot be known: another host's name, or content that
    does not read, such as a lock created in place and not yet written where the file system has no hard links. The
    machine has started again when the lock and the machine carry different boot identifiers (Linux), and, when one of
    them has none, when the machine has now been up for less time than it had been when the lock was written; neither
    moves with the wall clock. A holder that died and has not been reaped by its parent still exists for the process
    test, so its lock stays until it is reaped. Each worker thread is an instance of its own with the process's id, so a
    lock a worker failed to remove before it ended stays until the process ends or the file is removed by hand.
  - Where age alone decides is the case the lock does not make safe: it is for the processes of one host and one table
    of process ids on a local file system. A directory shared between hosts, or by containers with different host names,
    falls back to age, with the limits of clocks that differ and of coarse modification times; containers that share
    a volume and a host name but not their process ids test the holder's id in the wrong table.
    There the holder renews its own lock every third of `lockStaleMs` through the handle it created it with, and
    compares the file at the path with its own just before its write lands and before it removes the lock; a holder
    whose lock was taken over does not write (`kind: 'lost'`).
  - The price of trusting a process id: a holder killed inside a change leaves its lock, and if another long-lived
    process of this host later gets the same id, every change fails with `kind: 'wait'` until that process ends. The
    error names it in `holderPid`; once it is known not to be a holder, `folios.json.lock` may be removed by hand.
  - A lock that cannot be removed after a change was written does not undo the change's result. The next change of any
    registry of this process takes it at once; another process, which cannot tell an ended change of a living process
    from one under way, waits until this process makes a change or ends. A taker that dies while taking a lock over
    leaves a second file, freed by the same rules, so recovery can take two stale periods. `remaining` and `stats` take
    no lock and never wait for another process or registry by themselves: the ledger is replaced whole, so they read it
    before or after a change. They still wait their turn behind the changes already asked of their own registry, and
    see them, so a read can wait as long as one of those waits for the lock. The order of the calls of one registry,
    and the memory registry, do not change. A reservation costs a lock file more: 200 in a row went from about 55 ms
    to about 170 ms on a local disk.
  - **What to change:** nothing for the processes of one host. The directory must not be shared between hosts.

- **A line of prose in a case is no longer an item** (`parseTestSetText`). A line of a case of the basic, exempt,
  guide or purchase set that started with a letter and ended in a number became an item: a sentence such as
  "Despachar antes del dia 4" was issued as an item of quantity 4. A row now becomes an item only when its cells stand
  apart, after a tab or a run of spaces, as the rows of the item table do; such a line now goes to `unread`. A row
  whose cells stand apart is read as before.

- **Lines of a case that vanished now become what they are, or `unread`** (`parseTestSetText`). In a case of the
  basic, exempt, guide or purchase set, the labels of the export cases were tried first, so a row such as
  `SEGURO DE CARGA` or `FLETE MARITIMO` with its quantity and price became an export field those sets ignore; the
  export labels are now read in export cases only, and such a row is an item. A row whose first cell holds
  `CANTIDAD` or `UNITARIO` was dropped as a header even when it held numbers; it is a header now only when it holds
  none, and otherwise goes to `unread`. In an export case, `RECARGO EN LA LINEA` with no percent counted as read and
  kept nothing; it goes to `unread`.

- **The document element of a file with a comment before it** (`schemaOf`, `validateAgainstSchema`). The element was
  found after removing every processing instruction, then every comment, wherever it stood, so a comment that held
  `<?` before the root, with a processing instruction later in the file, hid the root, and a file the schema takes
  was refused with `INVALID_OPTION { field: 'schema' }`. What may come before the root (white space, a byte order
  mark, processing instructions, comments, a document type) is now skipped in the order it comes, in one pass. Text
  before the root, and a comment or a processing instruction left open there, are passed over to the first element
  after them, as before, and that element's schema says what is wrong with the file.
  - **What to change:** nothing.

- **A credit note booked with `creditNoteSign: 'negative'` negates its other taxes too** (`bookEntryFromDocument`).
  The net, the VAT and the total were negated and `otherTaxes` was not, so the line of a 61 with code 25 read net
  -3 702, VAT -703, other taxes +759 and total -5 164, which does not add up. `MntImp` is a `ValorType` of
  `LibroCV_v10.xsd`, which takes a sign. A tax without a rate travels without `TasaImp`, optional in `OtrosImp`, as it
  did.
  - **What to change:** nothing. See Changed for the two refusals added beside it.

### Security

- **`node-forge` goes from 1.4.3 to 1.4.4**, still pinned to an exact version, for
  [GHSA-w73w-hhm4-q25p](https://github.com/advisories/GHSA-w73w-hhm4-q25p) (low, `node-forge` <= 1.4.3): an RSA
  private key of more than two primes, which RFC 8017 allows and OpenSSL makes only when asked, was read as a key of
  its first two, and the signature written with it did not verify and gave a factor of the modulus to whoever saw it.
  1.4.4 refuses a key whose version is not 0 or that carries `otherPrimeInfos`. Because the pin is exact, an app on an
  older release keeps 1.4.3 until it upgrades, unless it sets `overrides` itself.
  - **What it changes here:** dte-sdk reads the private keys it is given with node-forge, and a key of that kind is now
    refused where it used to load. `loadCertificateFromPem` throws `CERT_INVALID` with the reason `private key: Cannot
    read private key. Only two-prime RSAPrivateKey version 0 is supported.`, and `parseCaf` throws `CAF_INVALID` for an
    `RSASK` like it. `rsaPublicKeyParts`, and `rsaSha1SignBase64` when the JavaScript engine signs, which it does for
    the first signature of a process, throw node-forge's error as it is. With 1.4.3 that first signature came out
    invalid, and the JavaScript engine stayed in charge of the process because the runtime's own signature did not
    match it. A key of two primes and version 0, which is what OpenSSL and Node make by default, reads and signs as
    before: the signatures of the test fixtures are the same bytes.
  - **What was a `TypeError`:** a PKCS#12 whose key bag node-forge cannot read. It leaves the bag's `key` as `null`,
    which its types leave out, so `loadCertificateFromPkcs12` ended in `TypeError: Cannot read properties of null
    (reading 'n')` where it met such a bag, and 1.4.4 alone would have ended there with a key of more than two
    primes. It throws `CERT_INVALID` with the reason `private key: not an RSA key of two primes and version 0`, as its
    `@throws` promised. A PKCS#12 of an elliptic curve certificate and key, which was `CERT_INVALID` with the reason
    `no certificate in PKCS#12`, is `CERT_INVALID` with this reason now.
  - The rest of 1.4.4 does not reach dte-sdk, with one exception that helps: it fixes the key schedule of RC2 for
    effective key lengths that are not a multiple of 8 bits (its PKCS#12 and PBES2 code asks for 40, 64 or 128), the
    base64 of a string with characters above 0xFF (dte-sdk encodes bytes alone), the seeding of its random generator
    on Node, and `ssh` and `log`. On Node 21 and later, where `navigator` is a global, it now picks its faster
    big-number routine: signing a digest with a 2048-bit key took 9.0 ms instead of 11.8 ms on Node 24, and verifying
    one 0.24 ms instead of 0.34 ms.
  - **What to change:** nothing, for a key of two primes and version 0. A key of more than two primes, or one whose
    version is not 0, has to be replaced, and one of more than two primes that signed with node-forge 1.4.3 or older
    should be replaced even if it is no longer used.
- **`fast-xml-parser` goes from 5.12.0 to 5.12.1**, still pinned to an exact version, for
  [GHSA-7cfw-w2rf-f3jc](https://github.com/advisories/GHSA-7cfw-w2rf-f3jc) (moderate, `fast-xml-parser` <= 5.12.0):
  its validator read a run of whitespace before a stray `=` in a tag again from each of its characters, so the time
  it took grew with the square of the run, and a text of a few hundred kilobytes kept a process busy for tens of
  seconds. 5.12.1 reads the run once. Because the pin is exact, an app on an older release keeps 5.12.0 until it
  upgrades, unless it sets `overrides` itself.
  - **What it changes here:** dte-sdk checks with that validator every XML it reads into fields or into a DOM, before
    it parses it: a CAF, a received document or envelope whose structure or signature is verified, a document read to
    be printed, an assignment file. A text made for it stalled whoever read it. Through `parseXml`, on the machine it
    was measured on, 80,000 spaces before the `=` took 5.3 seconds on 5.12.0 and take 2 milliseconds on 5.12.1; both
    refuse the text with `XML_PARSE_FAILED`.
  - The lockfile moves two more packages with it: `fast-xml-builder` from 1.3.1 to 1.3.2, which writes the
    XML, and `xml-naming` from 0.3.0 to 0.3.1. What dte-sdk writes does not change: 83,473 documents built from
    recorded inputs come out byte for byte the same.
  - **What to change:** nothing.

## [0.17.0] - 2026-11-26

### Added

- **The wait the SII asks for after an upload** (`UploadReceipt.retryAfterMs`, `initialDelayMs` of
  `waitForUploadStatus`). The SII's receipts API answers an upload with the header `X-Retry-After`, the seconds to wait
  before asking for its status, and its OpenAPI says of them: "Es "muy importante" respetar estos segundos". The
  receipt of an upload dropped that header, and `waitForUploadStatus` asked at once and then every five seconds. The
  receipt now carries the wait in milliseconds, or null when the answer names none, and `waitForUploadStatus` takes it
  as `initialDelayMs`: it waits that long before its first poll, whatever `timeoutMs` says, and `timeoutMs` counts
  from that first poll, so a wait as long as the SII asks for still ends in a question. A delay over one hour is
  cut to the hour: the header is the SII's to write, and a longer one would hold the caller for as long as it says.
  - **What to change:** nothing in a call. Code that builds an `UploadReceipt` of its own, as a test double does, must
    give it `retryAfterMs`.
- **The documents the counts of an upload leave out** (`documents` of `queryUploadStatus` and `waitForUploadStatus`,
  `UploadStatus.unreported`). The verdict of an upload is settled with the counts the SII reports, type by type. Those
  counts may cover fewer documents than the envelope carried, and the verdict says nothing of a document they leave
  out: an envelope of four invoices and three credit notes whose counts report the four invoices alone reads
  `accepted`. Given the number of documents of the envelope, the status now says how many the counts do not cover
  (`unreported`, null without `documents` or without counts), so that each of them can be asked for with
  `queryDocumentStatus`. The verdict itself does not change.
  - **What to change:** code that builds an `UploadStatus` of its own must give it `unreported`.
- **Credit notes in the folio consumption report.** `ConsumoFolio_v10.xsd` admits three document types in a summary
  (`TipoConsumoType`): the receipt (39), the exempt receipt (41) and the credit note (61), "Nota de Credito
  Electronica". `createFolioConsumption` refused a 61 (`INVALID_DOCUMENT_TYPE`). It now reports it, after the
  receipts, with its net, its VAT and its exempt amount, and counts its folios, used and voided.
- **The export test sets in the certification run** (`dte-sdk/portal`). The run read some lines of the export sets and
  issued none of their documents. It now plans, issues and sends them: the two sets the SII gives, each with its
  attention number and in its own envelope (`envio-set-exportacion-1.xml`, `-2.xml`), with their export invoices
  (110), credit note (112) and debit note (111). Each document is exempt and in the currency of its case; the freight
  and the insurance go in the customs area and, always, as two global surcharges, a commission stated as a percent of
  the sale clause as a third, and a surcharge the case asks for on the line stays on the line, on every item of the
  case; the names the set gives in words (ports, countries, clauses, units, packages) become the codes of the customs
  tables; a document names the customs document its case does beside the reference of the set; a note repeats the
  price of its invoice. An invoice that names no sale modality is a service, and lodging when its item says so. A
  lodging invoice takes the nationality its case gives as its country and, when the case names no document, the
  passport of the guest (813, which Formato DTE 2.5 lists among the documents a reference may name), beside the
  reference of the set. What the set does not give is the run's to say, in `exportSets`: the exchange rate of each
  currency (`exchangeRates`, with no default: a currency without one stops the set before a folio is taken), the
  foreign customer (`receiver`), the tare as a percent of the net weight (`tarePercent`, 2 by default), since the set
  gives the units of the weights and asks for their values, and the identification and the seal of a container
  (`containerId`, `seal`, each a text within the length the schema gives it, with a stand-in by default). Formato DTE
  2.5 lets those two be filled only for a container and makes neither mandatory; field behaviour is that the SII's
  review objects to a container without them, and to a package without its marks, so every package carries `S/M`.
  `checkExportSets` works every document out before the run asks for folios, and so does the simulation before it asks
  for its own; a currency the SII does not list is refused there with its case (`INVALID_OPTION`, `currency`). The
  cases are read in the wording of the set: the item table above the labels of its case, `CLAUSULA DE VENTA DE
  EXPORTACION`, a discount stated for a numbered line (`DESCUENTO LINEA # 1: 5%`), the `NACIONALIDAD` of a lodging
  case, and a container the set names without its size (`CONTENEDOR REFRIGERADO`), which takes the first row of the
  customs table that is that name and a size in feet. A row that fills every column of its header is read as an item
  whatever its name starts with; one that leaves a column empty and starts like a label is still read as that label. A
  set whose name carries its number takes the slot of that number, and of two with the same number the last one wins,
  as for every other kind. The tests hold the documents to field behaviour, total by total. The rows the progress page
  gives these sets have not been seen: they are looked for as `SET` … `EXPORT` in one label, the second set being the
  one whose label carries a 2 (the declaration form writes `SET DOCUMENTOS DE EXPORTACION(2)`), and the state of each
  is the bold text of its own row. An export set that was sent and whose row the page does not show, or shows with no
  state, is not taken as approved, where the other sets are: the wait ends `timedOut` with a `detail` that names it. A
  caller who sees the sets approved on a page this reading does not find goes on by saving the state with
  `setsApproved: true` and `stage: 'books'`.
- **The share of a percent as a whole amount on an export line** (`wholeShares`). `DescuentoMonto` and `RecargoMonto`
  hold whole numbers only, so an export line keeps the four decimals of the share of a percent and writes the percent
  alone when the share is not whole. A line with `wholeShares` writes the share, rounded once to a whole number,
  beside its percent, as the format asks of a percent ("debe ir el monto correspondiente"), and works out its amount
  with it: 5 % of 200 984 is written 10 049, and the line 190 935. It applies to both percents of the line, the
  discount and the surcharge. The export sets ask for it on a line with a discount.
- **The settlement set and the export sets in the simulation of the certification run.** The simulation issued again
  the cases of the basic, exempt, guide and purchase sets, and left out the settlement set a run had sent.
  `issueSimulation` now issues its settlement invoices too, after the others, and then the documents of the export
  sets, each as its set issued it less the reference of the test set, and `simulationFolioNeeds` counts their folios.
  A run with none of them sends the simulation it sent before.

### Changed

- **The sheet draws the stamp the SII's instructions describe.** Section A.2.5 of the SII's instructions asks of the
  PDF417 stamp byte compaction, rows three modules high and a quarter of an inch clear around it. `renderPrintedSample`
  drew on the sheet a symbol with rows one module high, stretched to the stamp box, and offered the symbol of the
  instructions as `unstable_stampGeometry: 'instructions'`. That symbol is now the stamp of the sheet: 387 modules
  across, 9 cm wide with a module of 9.2 mils, its two sides scaled by one factor, with a quarter of an inch clear above
  and below it. The earlier stamp stays as `'compact'`: it is the stamp of the continuous paper, where the module of
  the other is under two dots of a 203 DPI printer, and the one `renderTedBarcode` draws unless told otherwise. The
  stamp box keeps its 5 to 9 cm by 2 to 4 cm. The room the stamp takes on the sheet grows by 15 points, the clear
  space, so a document whose lines filled its last page to the end may break to one page more. No stamp drawn this way
  has been printed and read back with a scanner yet, so the option keeps its `unstable_` name.
  - **What to change:** nothing to take the new stamp. Pass `unstable_stampGeometry: 'compact'` to keep on the sheet
    the stamp of 0.16.0. The printed samples of the certification run are drawn with the new one.
- **The certification run reads the date of the company's resolution from the SII when it is given none.** The cover
  of an envelope names the resolution of the company in the environment it goes to, and the SII refuses an envelope
  that names another ("Error en Carátula"). `runCertification`, given no `resolution`, wrote number 0 and the UTC day
  the run started on, which is the company's resolution only on the day it was enrolled. Given no date, the run now
  reads the one the portal shows for the company in the certification environment (`fetchCompanyResolution`), at the
  stages that still send an envelope: two requests when it starts, and two more with a new session when the page is
  not the one expected. The number stays the one given, or 0, the number of that environment whatever the page shows.
  When the portal shows no date, shows one that is not a date, does not know the company, or answers a page that
  cannot be read, the run goes on as before with the day's date, and leaves a warning in the portal client's logger
  (`certification resolution not read from the SII`). A run given `resolution.date` asks for nothing, and a step run
  on its own keeps its default. It has not been run against the portal for a company in certification.
  - **What to change:** nothing. Pass `resolution` to keep the run from asking.
- **On the receipts REST channel, `RCH`, `RCO`, `VOF` and `RPT` are glossed as the SII lists them.** That channel
  answers a state with no gloss, so `uploadStatusMessage` gives it the catalog's, and the catalog read a repeated
  upload (`RPT`) as "Rechazado por schema". The SII's OpenAPI of its receipts API lists the states of an upload: "RCH -
  Rechazado por errores en informacion", "RCO - Rechazado por consistencia", "VOF - No se encontro el archivo .xml",
  "RPT - Envio Repetido Rechazado", and on the REST channel those are now their glosses, spelled with their accents
  as the rest of the catalog is. That file describes the REST channel alone: on SOAP, where the SII sends its own
  gloss, the catalog's stay as they were. Their class, `rejected`, does not change.
- **A credit note and a debit note need the reference of the document they change.** Formato DTE 2.5 makes the zone
  "Información Referencia" code 1 on both, national (61, 56) and of export (112, 111): "Dato obligatorio. El dato debe
  estar en el documento siempre". The schema leaves `Referencia` optional, since one root serves every type, and
  `createDocument` stamped and signed a note with no reference, or with the `SET` reference of a certification set
  alone, which names no document. It now refuses one with `MISSING_FIELD` and `references` in `details.field`. The
  simulation of the certification run is unchanged: it still issues with no reference a note whose case is not among
  its documents.
  - **What to change:** give every 56, 61, 111 and 112 a reference to the document it changes.
- **A global discount or surcharge is a value from 0.01 up, and a document carries 20 of them.** `DTE_v10.xsd` and
  `EnvioBOLETA_v11.xsd` type `ValorDR` as a decimal of two places from 0.01 up, and repeat `DscRcgGlobal` up to 20
  times. `createDocument` wrote any value: a discount of -5 raised the net by 5, a value under half a cent was written
  as 0, and a 21st adjustment was written with the rest, each in a file the schema refuses. A value that is not above
  zero once rounded to its two decimals is now refused with `INVALID_AMOUNT` (`globalAdjustments[i].value`), and more
  than 20 adjustments with `INVALID_OPTION` (`globalAdjustments`).
  - **What to change:** say whether an adjustment takes off or adds with its `kind`, never with the sign of its
    `value`.
- **The id of an envelope, of a book and of a folio report is a name.** The schemas type the `ID` of `SetDTE`, of
  `EnvioLibro` and of `DocumentoConsumoFolios` as `xs:ID`. `createEnvelope` (`cover.setId`) and
  `createPurchaseSalesBook`, `createGuideBook` and `createFolioConsumption` (`id`) wrote whatever they were given:
  `39-1` or `a b` made a file the schema refuses, and a `<` or a quote broke the attribute the id is written in. An id
  that is not a letter or an underscore followed by letters, digits, full stops, hyphens and underscores is now
  refused with `INVALID_OPTION` (`cover.setId`, `id`), and so is a `cover.setId` that is the id of a document of the
  envelope, since an `xs:ID` names one element of its file. The ids the library generates do not change, and one is
  generated for an id left out, a `null` included, as before.
  - **What to change:** rename an id that starts with a digit or holds a space or a colon, or leave it out to have
    one generated.

### Fixed

- **A folio file saved as the SII serves it is found when the company's name has an Ñ or an accent.** The folio file
  the SII serves opens with `<?xml version="1.0"?>`, naming no encoding, and its bytes are ISO-8859-1. `findCafFiles`
  (`dte-sdk/node`) read a file that names no encoding as strict UTF-8 and skipped it when its bytes were not, so the
  file of a company with an Ñ in its name was never found, with no error to say why; the entry of 0.7.0 that told a
  caller to declare the encoding "as the SII's file does" had the SII's file wrong. A file that names no encoding is
  now read as UTF-8 when its bytes are; when they are not, it is read as ISO-8859-1 and kept only if the SII's
  signature of the CAF read that way (`FRMA`) does not fail, so a file in any other encoding is still skipped rather
  than misread: its bytes are not the ones the SII signed. A CAF of a key the library does not know cannot be checked
  and is kept. A file that names its encoding is read as before, and one that opens with a UTF-8 byte order mark is
  UTF-8 or skipped. `findLatestCafFile` and `resolveCafFile` follow.
- **The refusal of an upload carries the reply.** `uploadEnvelope`, `uploadBook` and `uploadFolioConsumption` hand
  back the reason of a refused file as the `DETAIL/ERROR` lines of the reply (`errors`). A reply with no such line
  came back as `SII_UPLOAD_REJECTED` with empty `errors` and nothing else to correct the file with, unless an archive
  or a capture was set up. `details.body` now carries the first 2 000 characters of the reply with its secrets
  redacted, as the details of a reply that cannot be read already do. How a reply is read does not change: its
  `ERROR` lines and its `TRACKID` element alone say whether it is a refusal or a duplicate.
- **A logo handed as a `Buffer` is printed.** `Buffer.from` of a short base64 text and `fs.readFile` of a small file
  hand out a view of a larger pool, at an offset, and `renderPrintedSample` passed it on as it came: the JPEG reader
  looked for the image at the start of the pool and found none, so the sample was printed without its logo and with
  no error. The bytes of a logo are now copied before they are embedded.
- **Four long names of communes find their SII office.** `siiOfficeForCommune` knew Mariquina, San Vicente, San Fabián
  and Ñiquén, and gave no office for San José de la Mariquina, San Vicente de Tagua Tagua, San Fabián de Alico and San
  Gregorio de Ñiquén, as an address writes them, so the printed sample left the office out. `SII_OFFICES` lists them
  with their communes: 364 names in 40 offices.
- **The description of `paper` says an export document is refused on continuous paper** (`dte-sdk/pdf`). The option of
  `renderPrintedSample` still read "Every type admits both", while 0.16.0 draws an export document (110, 111, 112) on
  the sheet alone and refuses it on `'roll'` (`INVALID_OPTION`, `paper`), as the function's own list of errors says.
  Only the comment changes.

## [0.16.0] - 2026-11-25

### Added

- **The VAT not withheld of a purchase invoice and its notes** (`totals.vatNotWithheld`, `IVANoRet`). Formato DTE 2.5
  gives `IVANoRet` (field 118) to a purchase invoice (46) that withholds part of the VAT and to the notes that
  reference one (56, 61): the VAT less the VAT withheld by product. The totals had no place for it. It is written
  after the withholdings, a whole number above zero; a zero is none, and any other type refuses it
  (`INVALID_OPTION`, `totals.vatNotWithheld`).
- **A global adjustment of an export document in pesos** (`GlobalAdjustment.otherCurrencyValue`, `ValorDROtrMnda`).
  Formato DTE 2.5 marks `ValorDROtrMnda` required on the three export documents, for the amounts of global discounts
  and surcharges (field 6). An adjustment given as an amount now carries it, `convertToPesos` of its value, when the
  document brings its `exchangeRate`. An adjustment in percent has none.
- **The site the legend under the stamp names** (`verificationSite`, `dte-sdk/pdf`). The printed sample always said
  `Verifique documento: www.sii.cl`. A company that declared to the SII the site where its receipts are consulted
  names it here, on the sheet and on the roll; `www.sii.cl` stays the default.
- **The digest of a received envelope** (`ReceivedEnvelope.digest`). `readReceivedEnvelope` reads the digest of the
  envelope's own signature, and `createReceptionAnswer` quotes it (`Digest`, which `RespuestaEnvioDTE_v10.xsd`
  declares after the id of the envelope).
- **A check before every upload of the certification run** (`beforeUpload`, `dte-sdk/portal`). The run hands it each
  file it is about to upload (a test set, the simulation, a book) after keeping it as an artefact and before sending
  it. A check that throws stops the step there, with nothing sent: the step ends as it does when an upload fails. It is
  where to hold a file against the SII's schema with `validateAgainstSchema` of `dte-sdk/schemas`, the check the SII
  runs first on an upload.
- **Several customers for the test sets** (`receivers`, `dte-sdk/portal`). The SII's instructions for the test set ask
  for a different RUT on each invoice ("Utilice RUT distintos para las distintas facturas"), and every document of a
  set named the one `receiver`. With `receivers`, the invoices and the guides of a set name those customers in turn,
  and a note names the customer of the document it refers to. Without it the run names `receiver`, as before.
- **The VAT of a settlement invoice split in own and third-party** (`splitVat`, `IVAProp` and `IVATerc`). Formato DTE
  2.5 lets a company that sells on behalf of a principal split the VAT (fields 113 and 114), each part within the VAT.
  With `splitVat`, a settlement invoice (43) writes the VAT of its commissions as the own VAT and the rest as the third
  parties'; one without VAT, or whose commissions carry a VAT below zero or above the VAT, has no split. The
  settlement set of the certification run turns it on.
- **An assignment file that carries the debtor's electronic receipts** (`receipts`, `documentImage`, `receiptImage` of
  `unstable_createAssignment`). `DTECedido_v10.xsd` lets the zone of the assigned document carry the electronic
  receipts of the goods or services (`Recibo`, Ley 19.983), the document as a PDF (`ImagenDTE`) and the receipts that
  are not electronic as a PDF (`ImagenAR`). `receipts` takes the `EnvioRecibos` files as the debtor sent them, or lone
  `Recibo` elements: every receipt that names the document is carried as it was signed, with the namespaces it had in
  scope, so its signature still verifies in the file, and one that does not verify is refused. Each receipt is read
  from the very text that is verified and carried, and must hold one `DocumentoRecibo` and its signature and nothing
  else, so the fields that name the document are the ones the signature covers; a file in which two elements would
  carry the same ID, as two receipts numbered alike do, is refused (`INVALID_OPTION`, `field: 'ID'`). With electronic
  receipts the assignment carries no sworn statement (`DeclaracionJurada`), which the format asks for when the receipt
  is not an electronic one carried in the file, and neither does a later assignment of that file. Each PDF goes in
  base64 on lines of 76 characters. `unstable_verifyAssignment` now verifies each receipt too (`receipts`).
- **Who signed a received document** (`trustedCertificates` and `signer` of `verifyReceivedDocuments`). A signature
  that verifies says that whoever holds the key of the certificate it carries signed the element, and anyone can make
  a certificate that names whoever it likes. Given the certificates of the certification authorities the caller
  trusts, as PEM or DER, each signature that verifies now reports its `signer` when one of them issued the certificate
  it verifies with, or is that certificate: the RUT and the name it names, the dates it is in force between, and
  whether it was in force at the instant the signed element states (`TmstFirma`, `TmstFirmaEnv`), read as Chile time.
  Only a trusted certificate that is an authority vouches for the ones it issued; any other vouches for itself alone,
  so trusting one signer's certificate does not trust what its holder issues with it.
  A certificate no trusted one issued reports no signer, whatever it names, and neither does one with a critical
  extension other than key usage, basic constraints or name constraints. The RUT is the person's who holds the
  certificate, seldom the company's: whether that person may sign for the issuer is not checked, and no revocation is
  looked up. It has not been tried on the certificates of every Chilean authority.
- **The customs tables of an export document** (`dte-sdk/catalogs`). Formato DTE 2.5 sends the codes of an export
  document to the tables of the Servicio Nacional de Aduanas, and the library carried none. `dte-sdk/catalogs` now
  holds eight of Anexo 51 of the Compendio de Normas Aduaneras, each row as the annex writes it: countries
  (`CUSTOMS_COUNTRIES`, `CodPaisRecep` and `CodPaisDestin`), ports (`CUSTOMS_PORTS`, with the heading each is listed
  under), transport routes, sale clauses, payment terms of an export (`FmaPagExp`), package types, units of measure
  and sale modes. `customsCode` finds the code of a name or an abbreviation, matched whole by its letters and digits
  alone, and answers `null` when rows of different codes match, as `SAN FRANCISCO` does without the heading of its
  port; `customsName` names a code. They are catalogs: `createDocument` takes any code, as before.
- **The printed sample of an export document** (`dte-sdk/pdf`). `renderPrintedSample` refused the three export
  documents (110, 111, 112). It now draws them on the sheet: the amounts in the currency the document names
  (`TpoMoneda`), with the decimals they have, no peso sign and no total in words; the payment terms of the export
  (`FmaPagExp`) in words; and the customs area (`Aduana`) in the transport box, each code Formato DTE 2.5 asks to
  print in words (sale mode and clause, transport route, ports, units, kinds of package, countries) by the name its
  customs table gives it, and a code the table does not list as written. A receiver abroad that names no commune and
  no line of business prints neither label. A dispatch guide prints the customs area it carries the same way. The
  continuous paper stays a receipt's: an export document on `paper: 'roll'` is refused (`INVALID_OPTION`, `paper`).
  `parsePrintableDocuments` reads the customs area (`transport.customs`), the currency and the payment terms.
- **The stamp the SII's instructions describe, as an option for the sheet** (`unstable_stampGeometry: 'instructions'`
  of `renderPrintedSample`, `unstable_geometry` of `renderTedBarcode`; `dte-sdk/pdf`). Section A.2.5 of the
  instructions asks of the PDF417 rows three modules high, byte compaction and 300 DPI or more, and the stamp of
  every release so far has rows one module high and is drawn with its width and its height held to the stamp box
  each on its own. The option draws the symbol of the instructions: eighteen data columns, 387 modules across with
  its quiet zone, rows three modules high, bytes alone whenever the TED fits, four pixels a module, and one factor
  for its two sides, which on the 9 cm of the sheet gives a module of 9.2 mils. It is refused on continuous paper,
  where its module would be under two dots of a 203 DPI printer. The default stamp does not change. It is `unstable_`
  because no stamp drawn this way has been printed and read back with a scanner yet.

### Changed

- **On an export line the share of a percent keeps its decimals.** A line of an export document rounded the share of
  a discount or a surcharge in percent to a whole number, the only amount `DescuentoMonto` and `RecargoMonto` admit,
  so a price of 94 with 10 % on the line was 103. Formato DTE 2.5 leaves those two amounts optional on the three
  export documents (fields 30 and 34 of the detail). The share now has the four decimals of `MontoItem`, 103.4, and it
  is written as an amount only when it is a whole number; otherwise the percent goes alone, and `warnings` lists it
  (`{ formatField: 30 | 34, field }`), since the same fields say a percent goes with its amount. Only a share those
  four decimals bring to zero is refused. None of it has been run against the SII: a discount with decimals, and a
  line with one share written and the other not, are the cases to look at in the first export documents.
  - **What to change:** nothing in the call. `calculateExportLineAmount` returns shares with decimals, so code that
    writes them as `DescuentoMonto` or `RecargoMonto` itself must write only a whole one; the amount of a line with a
    percent may differ from the one 0.15.0 wrote; and `DocumentWarning` is now one of two shapes, so code that reads
    `validation` of every warning must tell them apart.
- **`sanitizeText` keeps the dashes and the spaces a text editor writes.** It dropped every dash but two and the minus
  sign, so a pasted `−5` read `5`, and the typographic spaces, so two words ran together. Each dash from U+2010 to
  U+2015 and U+2212 is now a hyphen, and each typographic space a plain space.
- **`sanitizeText` writes a character outside ISO-8859-1 in the form it has there, and refuses one whose loss would
  change the text.** It removed every character outside ISO-8859-1 in silence, so `Škoda` read `koda` and `Ω-3` read
  `-3`. A letter now keeps its base letter (`š` is `s`, `ł` is `l`, `œ` is `oe`), a ligature or a compatibility form
  is spelled out (`ﬁ` is `fi`, `™` is `TM`, `№` is `No`), `€` is `EUR`, a bullet is `*`, `≤` and `≥` are `<=` and
  `>=`, an arrow is `->`, and a base letter typed with a combining accent is composed first, so its `ñ` stays. A
  letter, a digit, a currency sign or a math sign with no such form is refused with `ENCODING_UNSUPPORTED_CHAR`, and
  so is a superscript, a subscript or a fraction outside ISO-8859-1, which spelled out beside other digits would read
  as another number; `details` carries `field`, `index` and `codePoint`. Decoration (an emoji, a star, a check mark)
  and what cannot be seen (a zero-width space) are dropped, as before.
  - **What to change:** a text with a letter of another script was issued without it and is now refused: write it in
    Latin letters before issuing, or catch `ENCODING_UNSUPPORTED_CHAR`. `sanitizeText` takes the name of the field as
    a second argument, for the error.
- **A commune is matched to its SII office by its letters and digits alone.** `siiOfficeForCommune` ignored case and
  accents only, so `Til Til`, `Tal-Tal` and `OHiggins` found no office and the printed sample fell back to Santiago
  Centro. Spaces, hyphens and apostrophes no longer count, and `SII_OFFICES` gains five spellings in use of names it
  already listed (Aisén, Coihaique, Llaillay, Marchigüe, Paiguano): 360 names in 40 offices.
- **A commune outside the table prints no SII office.** Under the type box the printed sample named
  `S.I.I. - SANTIAGO CENTRO` when `siiOfficeForCommune` did not know the issuer's commune, an office that may not be
  the issuer's. The line is now left out, on the sheet and on the roll, and the room under the box stays.
  - **What to change:** pass `siiOffice` when the issuer's commune is written in a way the table does not know.
- **A document admits 30 payment installments.** `MntPagos` repeats up to 30 times (Formato DTE 2.5), and
  `createDocument` wrote any number. More than 30 are refused with `INVALID_OPTION` and `options.payments`.
- **The documents of a test set are dated on the Chile day.** The SII's instructions for the test set ask for the date
  of the day ("Agregue fecha del día"), and the run dated its documents on the UTC day, which late in the Chilean
  evening is already the next one, and on the last evening of a month the next tax period. The issue date is now the
  Chile day the set is issued on; `TSTED`, `TmstFirma` and `TmstFirmaEnv` are UTC instants, as before.
- **An export invoice paid in advance needs its settlement date, and a package that is not a container its marks.**
  Formato DTE 2.5 makes `FchCancel` (field 15 of the header) "Campo Obligatorio para Factura de exportación cuando en
  Forma de Pago Exportación se indique anticipo", and has the marks (`Marcas`, field 98) identify a package "cuando es
  distinto de contenedor". `createDocument` issued an export invoice (110) with `exportPaymentTerms` 32, the code the
  customs table abbreviates `ANTICIPO`, and no `settlementDate`, and one whose packages carried no marks. It now
  refuses both with `MISSING_FIELD`, naming `options.settlementDate` or `transport.customs.packages[i].marks`. The
  container types of the customs table (73 to 76, and 78) need no marks, and the export notes (111, 112) are asked for
  neither.
  - **What to change:** on a 110 paid in advance, pass `options.settlementDate`; give `marks` to every package that
    is not a container (`S/M` is what a package without marks is written as).
- **A dispatch guide without its transfer type is refused.** Formato DTE 2.5 marks `IndTraslado` (field 7) mandatory
  on a guide, and `createDocument` issued a 52 without `options.transferType` and read it as a sale. It now refuses
  one with `MISSING_FIELD` and `options.transferType` in `details.field`. The schema still declares the element
  optional, since `IdDoc` serves every type, and the certification runner always gives one.
  - **What to change:** pass `options.transferType` on every 52: `TRANSFER_TYPES.sale` (1) for a guide that is a
    sale, or the reason of the transfer (2 to 9) for one that is not.
- **A line's `IndExe` outside 1 to 6 is refused, and so is a line with `IndExe` 3 on a settlement invoice or an export
  document.** The schemas admit `IndExe` 1 to 6 and no other value. `createDocument` wrote any other value as it came:
  on a 33, 34, 46, 52, 56 and 61 it put the line in `MontoNF`, and on a settlement invoice (43) and an export document
  (110, 111, 112) it left the line out of every total. A receipt already refused it. Every type now refuses it with
  `INVALID_OPTION` and `items[i].exemptIndicator` in `details.field`, `null` included: every type but a receipt read a
  `null` indicator as none, and the numeric fields of a line already refused `null`. A settlement invoice and an
  export document also refuse a line with `IndExe` 3, the deposit guarantee for containers, which was in none of
  their totals. That is this library's choice, not the format's: Formato DTE 2.5 gives `GrntDep` to neither type, as
  it gives it to neither a 46 nor a 52, where such a line is accepted, and its `IndExe` row admits the indicator on
  both (on a settlement invoice "Sólo en caso de Liquidación-Factura que tenga ítems no facturables"). On every type
  the format gives no `GrntDep` to, `createDocument` refuses a given `totals.depositGuarantee` other than zero, a value
  that is not a number included (`INVALID_OPTION`, `totals.depositGuarantee`).
  - **What to change:** give a line an `exemptIndicator` from 1 to 6, or leave it out instead of passing `null`. Issue
    a guarantee for containers on a 33, 34, 56 or 61, not on a 43 or an export document.
- **`bookEntryFromDocument` refuses a negative sign on a credit note with a deposit guarantee.** The guarantee of a
  credit note (61) now travels to the purchase and sales book as `containerDeposit` (`DepEnvase`), a `MontoType` of
  `LibroCV_v10.xsd`, from zero up, so `creditNoteSign: 'negative'` cannot negate it with the other amounts. Such a
  note is now refused with `INVALID_OPTION` and `creditNoteSign` in `details.field`. The positive sign, the default,
  carries the guarantee.
  - **What to change:** book a credit note with a deposit guarantee with the positive sign.

### Fixed

- **A header too long for one line is broken inside.** The SII rejects an upload over a line of about 4,090
  characters (`CHR-00002`), with the folio already spent. The header of a document is one line, and thirty payment
  installments with their glosses took it to 4,992 characters. A line over 4,000 characters is now broken again
  after the sections of the header and the elements that repeat inside them, before the document is signed, and a
  line that still does not fit is refused with `FIELD_TOO_LONG` (`field: 'line'`). A document that fits is written as
  before.
- **The samples of the settlement set are filed with the test set.** `sampleSetOf` named the basic, guide, exempt and
  purchase sets, and the envelope of the settlement set (`envio-set-liquidacion.xml`) fell with the simulation.
- **The issuer's name, activity and address wrap in the header of the printed sample.** Each was drawn on one line
  whatever its length, so a name of a hundred characters ran under the type box. They wrap to the width left of the
  box; a text that fits is one line, as before.
- **An item code wider than its column is printed inside it.** The detail of a printed sample drew the code on one
  line, so one of some twelve characters or more ran over the description, and `VlrCodigo` admits 35. It now wraps to
  its column, between words first, and its row grows with it. A quantity, a price or an amount wider than its column
  is drawn smaller, so it stays inside it.
- **The non-billable amount takes off the lines with `IndExe` 6.** Formato DTE 2.5 defines `MontoNF` (field 125) as
  the lines with `IndExe` 2 less the lines with `IndExe` 6, and lets it be negative. `calculateTotals` added the
  lines with `IndExe` 6, and those with 3, 4 and 5, to the lines with 2: on a 33, a line of 1 000 with `IndExe` 2 and
  one of 400 with `IndExe` 6 gave `nonBillableAmount` 1 400, where the format gives 600. The lines with `IndExe` 6
  now come off it, so it is negative when they are larger, as `MontoNF`, a `ValorType`, admits in `DTE_v10.xsd` and
  `EnvioBOLETA_v11.xsd`. A line that is not a sale (`IndExe` 4) or is to be deducted (5), which `createDocument`
  writes at zero, is in no total. The period amount that `createDocument` checks (field 126) is the total plus this
  amount, as before.
  - **What to change:** nothing in the call. A document or a receipt with lines of `IndExe` 6 now reports a smaller
    `nonBillableAmount`, which may be negative, so code that reads it as an amount from zero up should take a negative
    one. Totals given by hand are written as they come.
- **The deposit guarantee for containers is reported in `GrntDep` and added to the total.** A line with `IndExe` 3 is
  the guarantee for the deposit of containers or packaging. Formato DTE 2.5 reports their sum in `GrntDep` (field 120)
  and adds it to `MntTotal` (field 124), and `DTE_v10.xsd` declares `GrntDep` between `CredEC` and `Comisiones`.
  `calculateTotals` put those lines in `MontoNF` and left them out of the total, so a 33 with a sale of 1 000 and a
  guarantee of 300 wrote `MntTotal` 1 190 and `MontoNF` 300, where the format gives `GrntDep` 300 and `MntTotal` 1 490.
  `Totals` gains `depositGuarantee` (`GrntDep`), which `calculateTotals` works out, the codec writes and reads, the
  check of the total adds and `bookEntryFromDocument` carries to the purchase and sales book as `containerDeposit`
  (`DepEnvase`), whose total already added it. The format gives `GrntDep` to a 33, 34, 56 and 61 alone (code 0, "no
  debe ir", on every other type). Its `IndExe` row admits the indicator on a dispatch guide (52) and a purchase
  invoice (46) without limiting the value 3 by type, so there a line with `IndExe` 3 keeps its amount and is in no
  total, as one with 4 or 5 is. A given `depositGuarantee` of zero is none on every type: no `GrntDep` is written.
  - **What to change:** nothing in the call for a document without `IndExe` 3 lines. On a 33, 34, 56 or 61 with
    them, the totals worked out now include the guarantee in the total and report it in `GrntDep`, no longer in
    `MontoNF`. Totals given by hand are taken as they come: given as before, with the guarantee in
    `nonBillableAmount` and no `depositGuarantee`, they are issued unchanged, with `MontoNF` and no `GrntDep`, so move
    the guarantee to `depositGuarantee` and add it to `totalAmount` to write it where the format puts it. A given
    `depositGuarantee` that `totalAmount` leaves out is refused with `TOTAL_MISMATCH`. On a 46 or 52, a line with
    `IndExe` 3 no longer counts in `nonBillableAmount`.

## [0.15.0] - 2026-11-23

### Added

- **Export documents: the export invoice (110) and the export debit (111) and credit (112) notes.** The README listed
  them as planned after the first certification. They go through the same functions as the other types
  (`createDocument`, `stampDocument`, `signDocument`, `issueDocument`, `createEnvelope`, `calculateTotals`) and are
  written under their own root, `Exportaciones`, which `documentElementName` now names. `DOCUMENT_TYPES` gains
  `exportInvoice`, `exportDebitNote` and `exportCreditNote`; `isExport` says which types they are, and `isNote` now
  counts 111 and 112. `DocumentInput` gains `currency` (`TpoMoneda`, required on them, one of `CURRENCIES`, the 40 of
  the schema's `TipMonType`, with `isCurrency`) and `exchangeRate` (`TpoCambio`), which adds the totals in pesos
  (`Header.otherCurrency`, `OtraMoneda`, in `PESO CL` as Formato DTE 2.5 field 129 asks). The model gains the foreign
  receiver (`receiver.foreign`, `Extranjero`: `id`, `nationality`, `additionalId`), the customs area
  (`transport.customs`, `Aduana`, with its package types, `PackageType`), the issuer's `additionalBranchCode`
  (`CodAdicSucur`) and `additionalId` (`IdAdicEmisor`) and a reference's `otherAdditionalId` (`IdAdicOtr`), with their
  SII shapes (`SiiExtranjero`, `SiiAduana`, `SiiTipoBultos`, `SiiOtraMoneda`); `fromSiiDocument` reads them back. Their
  amounts are in the document's currency with the four decimals the schema admits: a line is its quantity by its price
  rounded to four decimals, less its discount and plus its surcharge, each a whole number because `DescuentoMonto` and
  `RecargoMonto` are (`calculateExportLineAmount`); the totals are the exempt amount, the only one an export has, and
  the same total, or zero on an export without payment, `FmaPagExp` 21 (field 124) (`calculateExportTotals`); and each
  amount in pesos is the amount by the rate rounded half away from zero to a whole peso (`convertToPesos`). All of it is
  worked out exactly, over the decimal digits as written, so binary floating point never decides a rounding. An amount
  goes up to the schema's 99 999 999 999 999.9999 and is written as it is given. A number holds some fifteen significant
  digits, so an amount the arithmetic works out with more may have no number of its own: when the number it would get
  writes another amount, it is `INVALID_AMOUNT` with the amount in `details.value`, and so is a number that is not
  finite or is 10^21 or more, in every function of the arithmetic. A line discount or surcharge in percent whose whole
  amount is zero is refused, since Formato DTE 2.5 writes a percent with its amount (fields 30 and 34 of the detail).
  The stamp carries the total as the document writes it, decimals and all. Before stamping, `createDocument` refuses
  what `Exportaciones` does not declare (prices with VAT, the withholding, commissions, six options of `IdDoc`, every
  total but the exempt amount and the total, the trailer plate and the departure and arrival of the transport, a line's
  withholding agent and additional taxes), a service indicator other than 3 to 6 (`EXPORT_SERVICE_INDICATORS`), an
  `exportPaymentTerms` that is not a code of one or two digits, a receiver whose RUT is not the generic 55555555-5 the
  format gives (`FOREIGN_RECEIVER_RUT`), a global adjustment without `exemptIndicator: 1` and more than ten package
  types, and asks on a 110 for what Formato DTE 2.5 asks: the receiver's city and country, each weight's unit and,
  unless the service indicator excuses them, the sale modality, clause and clause total, the transport route and each
  line's quantity and unit; a commune is not asked of a receiver abroad. Every other type refuses the new fields, and
  the service indicators 5 and 6. A received export document is read and verified under `Exportaciones`, its total and
  the `MNT` of its stamp read with their decimals; `readReceivedEnvelope` refuses one whose total has decimals, which
  the answers have no place for. The SII's `DTE_v10.xsd` and `EnvioDTE_v10.xsd` validate every variant the tests build,
  and none has been sent to the SII. Not done yet: the printed sample of an export document, which `dte-sdk/pdf` refuses
  with `INVALID_DOCUMENT_TYPE` instead of printing its amounts as pesos; the status of one, which `queryDocumentStatus`
  refuses as before, since its query carries a whole total; the export sets of the certification runner; the books; and
  the customs service's code tables, which are written as given. `dte-sdk` grows from 43.06 kB to 46.24 kB, over its 44
  kB limit, which goes to 48 kB, and `dte-sdk/portal` from 82.11 kB to 84.82 kB, over its 84 kB limit, which goes to 86
  kB.
  - **What to change:** nothing for the other types. Code that switches over `DocumentType`, or keeps a record keyed by
    it, has three new members; `HeaderOptions.serviceIndicator` also takes `ExportServiceIndicator`.
- **The assignment of an invoice: the electronic assignment file (AEC), built and signed, and its registration.** The
  README listed the assignment of invoices as planned after the first certification. `unstable_createAssignment(input)`
  builds and signs, with no network, the file with which the creditor of a document assigns it to a financier under Ley
  19.983, as Formato Archivo Electrónico de Cesión 1.1 and `AEC_v10.xsd` define it: the signed `DTE` embedded byte for
  byte, so its own signature still verifies, in a signed `DocumentoDTECedido`; the `DocumentoCesion` with `SeqCesion` 1,
  signed by each of one to three authorized signers (`RUTAutorizado`) with their own certificate, in their order; and
  the whole file signed as `DocumentoAEC`. Only the SII's namespace is declared above the zones, so nothing the file
  declares changes what a zone's signature covers. The file carries no electronic receipt of the goods, so it carries
  the sworn statement the format words for that case (`DeclaracionJurada`), with the assignor, the assignee and the
  debtor filled in. Before signing it refuses a type other than 33, 34, 46 and 43 (`ASSIGNABLE_DOCUMENT_TYPES`,
  `isAssignableDocumentType`), a document whose signature does not verify, a first assignment by anyone but the
  document's creditor (the issuer of a 33 or 34, the receiver of a 46 or 43), no signers or more than three, a signer's
  certificate that names another RUT, an amount that is not a whole number from 1 to the document's total, dates outside
  2003-04-01 to 2050-12-31, and texts past the stricter of the format's and the schema's lengths.
  `unstable_createReassignment({ previous, ...terms })` builds the next assignment on top of an earlier file, by its
  last assignee, once every signature of that file verifies, up to 40 (`MAX_ASSIGNMENTS`).
  `unstable_verifyAssignment(xml)` checks every signature of a file, the document's own included, where it stands in the
  file, and takes for an assignment's signatures only its own children. Both builders run it on the file they built and
  return none that does not verify: a file whose signatures do not stand, as with a zone ID the document also uses, is
  `SIGNATURE_INVALID`. The three carry the `unstable_` prefix because no file they built has been registered at the SII
  yet, and what the registry takes is the only judge of the choices in them: the wording of the sworn statement, the IDs
  of the zones and what the file declares above them. Registering a file in the SII's registry of credit transfers is
  `unstable_uploadAssignment(sii, { xml, notificationEmail })`, a multipart upload to `RTCAnotEnvio.cgi` held to the
  `RutCedente` of the file's cover and never sent again after an answer, and the state of the upload is
  `unstable_queryAssignmentUploadStatus(sii, { trackId })`, `getEstEnvio` of `wsRPETCConsulta`, whose codes come back
  unclassified. Both are unstable: dte-sdk has not run them against the SII, and the format does not describe these
  services. `SII_SCHEMAS` has a ninth schema, `AEC`, with its three files (`AEC_v10.xsd`, `Cesion_v10.xsd`,
  `DTECedido_v10.xsd`), and every file the tests build validates against it. New error code `SIGNATURE_INVALID`, new
  upload kind `assignment`, new endpoints `ASSIGNMENT_ENDPOINTS` (`SiiEndpoints.assignments`) and new types
  `AssignableDocumentType`, `AssignmentCertificate`, `AssignmentParty`, `AssignmentSigner`, `Assignor`,
  `AssignmentContact`, `AssignmentTerms`, `AssignmentInput`, `ReassignmentInput`, `AssignmentVerification`,
  `AssignmentEndpoints`, `AssignmentUploadInput`, `AssignmentUploadStatusInput` and `AssignmentUploadStatus`. Not
  written yet: the PDF image of the document, the electronic receipts and the image of a manual one. `dte-sdk` grows
  from 40.12 kB to 43.06 kB, over its 42 kB limit, which goes to 44 kB, and `dte-sdk/schemas` from 23.59 kB to 24.64 kB,
  over its 24 kB limit, which goes to 26 kB.
  - **What to change:** nothing. Code that switches over `UploadKind` has a new member, `assignment`, and code that
    builds a whole `SiiEndpoints` by hand adds `assignments`.
- **A new entry point, `dte-sdk/schemas`: validation against the SII's schemas, as an option.** The tests validated what
  dte-sdk issues against the SII's schemas, and nothing did at run time; the README listed it as planned.
  `validateAgainstSchema(xml, { schema })` validates a document against the SII's own schema and returns what the schema
  says against it, `{ message, line }` each, and an empty list when the document is valid. It is the check the SII runs
  first on an upload, where one document that fails takes the whole envelope with it, so running it before costs no
  folio. The schema is the one of the document element (`schemaOf(xml)`) unless `schema` names another; a receipt (39,
  41) on its own has none, since only `EnvioBOLETA_v11.xsd` declares its `DTE`, and is validated inside its envelope;
  and `SII_SCHEMAS` lists the eight it has: `DTE`, `EnvioDTE`, `EnvioBOLETA`, `LibroCV`, `LibroGuia`, `ConsumoFolio`,
  `RespuestaEnvioDTE` and `EnvioRecibos`. The document can be its text or the bytes of its file, read in the charset its
  declaration names, ISO-8859-1 or UTF-8 under any of their usual names (`latin1`, `UTF8`, `US-ASCII`); bytes that name
  another are refused with `INVALID_OPTION`. The schemas come inside the package, as text (`SCHEMA_SOURCES`): the SII's
  14 files, whole, decoded from ISO-8859-1, and a test holds them to the files the tests already validated against,
  which now validate through this entry. The validator, `xmllint-wasm`, is a new optional peer dependency, loaded on
  first use; without it the call throws `DEPENDENCY_UNAVAILABLE`. Nothing else in the package calls the entry, and no
  other entry reaches the schemas. `npm run schemas` writes them again after a schema of the SII changes. The entry
  measures 23.59 kB against a limit of 24 kB.
  - **What to change:** nothing. To validate, install `xmllint-wasm` and import from `dte-sdk/schemas`.
- **The purchase and sales register as a file, from `dte-sdk/portal`.** The register was read page by page, and the
  README listed its file as planned. `unstable_downloadRegisterFile(portal, { period, operation, accountingStatus })`
  asks the register's service for what its "Descargar Detalles" gives: every document of the operation in the period,
  one line each, `;` between values, the SII's column names first. `csv` is the text to save, and `columns` and `rows`
  are the same lines split, every value as the text the SII wrote. Purchases are asked by accounting status,
  `registered` by default; sales have one, and any other is refused with `INVALID_OPTION`. A period with no documents
  is an empty file. A period the SII refuses to show throws `SII_PORTAL_REJECTED` with the new rejection
  `registerFileRefused`, the SII's `code` and its message, instead of reading as empty as the other reads of the
  register still do. The request carries, in its two reCAPTCHA fields, the constant the register's own page sends
  there; dte-sdk solves no challenge, and if the SII comes to ask for one the call is refused. It carries the
  `unstable_` prefix because dte-sdk has not run it against the SII yet. New type `RegisterFile`. `dte-sdk/portal`
  grows from 81.68 kB to 82.03 kB, over its 82 kB limit, which goes to 84 kB.
  - **What to change:** nothing.
- **A portal client that signs in with a tax password, from `dte-sdk/portal`.** The portal took a certificate alone.
  `unstable_createPasswordPortalClient({ environment, userRut, password, companyRut })` makes a client that signs in
  with the RUT and the tax password of a person (the SII's "Clave Tributaria"), posted to the same CGI the certificate
  login uses, on the host that asks for no client certificate; every portal function takes it as it takes the client of
  `createPortalClient`. `password` is a function, asked for each time a login needs it and never kept, so the client
  holds no password and writing it down writes none. The capture port writes the login form as `clave=[redacted]`, and
  no error or log message carries the password. The SII locks a password after a few wrong attempts, so a password it
  refused is never sent again by the same client: the next login throws `SII_PORTAL_LOGIN_FAILED` with `refusedBefore:
  true` before it asks the SII for anything. For the same reason the request that posts a password is never retried,
  whatever the retry policy of the client says, and a refusal is read from the cookies that login set, never from the
  ones an expired session or another page left behind. A password is posted a second time in one case alone: the SII
  took it, said the user has too many sessions open, and the client closed the earlier ones (`closePreviousSessions`). A
  session in the cache is used without the password, so the key of a password session is random and of its client alone:
  in a cache shared with other people, a client that merely names the same RUT finds no session and has to sign in.
  `sessionKey`, a secret of that person, shares a session on purpose, across restarts for one. It carries the
  `unstable_` prefix because dte-sdk has not run this login against the SII yet. `PortalClient.certificate` is null on
  such a client and the new `passwordSignIn` is null on a certificate's; new types `PasswordPortalClientOptions`,
  `PortalPasswordSignIn` and `PortalSignIn`.
  - **What to change:** nothing for a client made with `createPortalClient`. Code that reads `portal.certificate` of
    a `PortalClient` it did not make now gets `Certificate | null`.
- **The runtime's own RSA signs, checked against the JavaScript engine.** Every signature is RSA-SHA1 with PKCS#1
  v1.5, which is deterministic, and it was worked out in JavaScript: about 12 ms for a 2048-bit key on a current
  laptop, against 0.35 ms for the RSA of Node, so the signatures of an envelope of 500 receipts took about 6 seconds.
  On a runtime that offers its crypto module without an import (Node, Bun, Deno), the first signature of the process
  is worked out both ways and compared, and when they agree the runtime signs the ones that follow; if they differ, if
  the runtime has no such module (a browser) or refuses SHA-1, the JavaScript engine stays in charge, and a key the
  runtime refuses later is signed by it too. The runtime signs with an RSA key alone, since asked for RSA-SHA1 with
  another key it signs with that key's own algorithm: any other key is left to the JavaScript engine, which throws on
  it as before. The bytes are the same either way, and no entry loads `node:crypto` at
  import time. `rsaSigningEngine()` answers `native`, `portable`, or null before the first signature. With the rest
  of this release's changes to the root entry, `dte-sdk` grows from 39.51 kB to 40.08 kB, over its 40 kB limit, which
  goes to 42 kB.
  - **What to change:** nothing.
- **A line can be marked as a transaction of a withholding agent.** `Retenedor` is an element of a line of
  `Documento` in `DTE_v10.xsd` that dte-sdk read when printing and could not write. A line's `withholdingAgent` writes
  it, between `IndExe` and `NmbItem`: `{}` marks the line (`IndAgente` R), and `slaughterBase`, `marginBase` and
  `finalConsumerPrice` are the bases it may declare (`MntBaseFaena`, `MntMargComer`, `PrcConsFinal`), whole amounts
  from zero up or `INVALID_AMOUNT`. No document gets it by default. A receipt and a settlement invoice (43) refuse it
  with `INVALID_OPTION`, since their lines declare no such element. New types `WithholdingAgentLine` and
  `SiiRetenedor`.
  - **What to change:** nothing.
- **The mailbox an issuer registered for the exchange, from `dte-sdk/portal`.** The answers to a received document
  (the reception answer, the commercial result and the receipt of goods) go to the mailbox the issuer registered with
  the SII, which is not the sender of the message the document arrived in, and which the public registry
  `queryAuthorizedIssuer` reads does not show. `unstable_fetchExchangeMailbox(portal, { rut })` asks the registry with
  a portal session (`ce_consulta_e`), in the client's environment, and answers the issuer's name, resolution and
  document types with `exchangeEmail`, null when the issuer registered none. A RUT that is not an authorized issuer
  throws `SII_PORTAL_REJECTED` with `rejection: 'companyNotAuthorized'`. It carries the `unstable_` prefix because
  dte-sdk has not read that page against the SII yet: its tests use a page written by hand on the markup of the public
  registry. New type `ExchangeMailbox`.
  - **What to change:** nothing.
- **The printed sample takes the company's resolution as data.** `PrintedSampleOptions.resolution`, beside the string
  it has always taken, accepts `{ number, date }` (`NroResol`, and `FchResol` as `YYYY-MM-DD`) and prints the line in
  the wording of the default, `Res. Ex. SII N° {number} del {year}`, with the year of the date, on the sheet and on the
  roll, so a company in production no longer writes the SII's line itself nor sets the clock to get its year. The new
  pure `resolutionLine({ number, date })`, exported from `dte-sdk/pdf`, returns the same line for a caller that shows
  it elsewhere. A number that is not a whole number from 0 throws `INVALID_OPTION` (`resolution.number`) and a date
  that is not a real `YYYY-MM-DD` throws `INVALID_DATE` (`resolution.date`), before the PDF libraries load;
  `renderPrintedSamples` and `writePrintedSamples` report it as a failure of each sample. A string is printed as
  before, and without `resolution` the line is still number 0 of the year of `now`.
  - **What to change:** nothing. To print a production resolution, pass it as `{ number, date }` instead of writing
    the line.

### Changed

- **A line discount or surcharge in percent whose share of the line rounds to no peso is refused.** A line's discount
  is its percent of the line rounded to a whole peso, and on a cheap line a small percent rounds to none: 1 % of 49 is
  0.49. `createDocument` then wrote `DescuentoPct` alone, where Formato DTE 2.5 asks for the amount with it ("Si va el
  descuento en %, debe ir el monto correspondiente", fields 30 and 34 of the detail, the same of a surcharge), and
  `DescuentoMonto` and `RecargoMonto` take no zero in `DTE_v10.xsd`, so there is no amount to write. It is now
  `INVALID_AMOUNT` with the field in `details.field`, `items[i].discountPercent` or `items[i].surchargePercent`, on
  every type that takes them, as an export document already did. That includes a percent on a line whose base is
  zero, one with no price or priced at zero, and one above zero that its two decimals bring to zero, as 0.004. A
  receipt follows the same rule, though `EnvioBOLETA_v11.xsd` would take an amount of zero, so a line is written one
  way whatever its type. A percent whose share rounds to one peso or more is written with its amount, as before, and
  `calculateLineAmount` still answers a share of zero. The certification runner leaves such a discount out of the line
  it builds, which changes no amount: a return of one unit of a cheap discounted line, at the original's price and
  discount, comes to it, and the set would otherwise stop there.
  - **What to change:** a line that brought such a percent, which 0.14.0 issued, is now refused: leave the percent
    out of that line, whose discount or surcharge comes to no peso.
- **A given amount on a line with a price is the amount the price gives.** `createDocument` took a line's `amount` as
  it came, and on a line with a price wrote beside it the discount and the surcharge the price gives: `unitPrice:
  1000`, `amount: 100` and `discountPercent: 10` wrote `MontoItem` 100 and `DescuentoMonto` 100, which do not add up.
  Formato DTE 2.5 makes `MontoItem` "(Precio Unitario * Cantidad) – Monto Descuento + Monto Recargo" (field 38 of the
  detail). On a line with a price, a given amount that is not that one is now `TOTAL_MISMATCH`, with `items[i].amount`
  in `details.field`, the amount the price gives in `details.expected` and the given one in `details.actual`; one that
  is that amount is taken as if it were not given. A zero is no exception, save where the same field admits one: on
  a dispatch guide (52) whose `transferType` is not 1, a transfer that is not a sale ("Puede ser cero cuando el
  documento es una Guía de despacho NO VENTA"), a zero is taken on a line with a price and no percent. On an export
  document the given amount is compared once rounded to its four decimals. A line with no price takes its amount as it
  comes, as before, save that a given -0 is written 0, where it was written `<MontoItem>-0</MontoItem>`. The message
  of `TOTAL_MISMATCH` now reads "Amount does not match the SII formula", since a line's amount has it too; the code is
  the same.
  - **What to change:** a line that brought a price and an amount that do not add up, which 0.14.0 issued, is now
    refused: leave out the amount, or the price. A line with a price and an amount of zero is refused too, outside a
    guide that is not a sale: mark a line that is not a sale with `exemptIndicator: 4`, which writes it at zero. A
    negative line of a settlement invoice (43) goes without a price, as `PrcItem` is above zero in the schema.
- **The status of an upload is its verdict, not the class of its code.** The SII answers `EPR` ("Envío Procesado")
  once it has processed an envelope, whatever it did with each document inside, and `queryUploadStatus` and
  `waitForUploadStatus` read that code as `accepted` while the counts of the same answer reported rejected documents.
  Now `status` is settled with the counts: an accepted code with rejected documents is the new class
  `partiallyRejected`, or `rejected` when none was accepted, and one with objections and no rejection is
  `acceptedWithObjections`. Counts only lower an acceptance: a pending or a rejected envelope stays as its code says,
  and so does an answer without counts. `QueryEstUp` answers one block of counts per document type of the envelope, and
  only the first was read: `counts` now adds up every type and the new `countsByType` has each one, on both channels.
  `uploadVerdict(cls, counts)` is the rule as a pure function, and `classifyUploadStatus` still reads a code alone,
  without ever answering the new class. The certification runner reads the codes, as before.
  - **What to change:** a caller that takes `status === 'accepted'` as "every document went in" needs nothing more.
    One that compares against the list of classes, or switches over `UploadStatusClass`, has a new member,
    `partiallyRejected`: the envelope went in and some of its documents did not, so only those are to be corrected
    and sent again. Code that builds an `UploadStatus` by hand, a test double for one, adds `countsByType`.
- **A purchase book reports the VAT a purchase invoice withholds where the format puts it.** The format of the book
  (Información Electrónica de Compras y Ventas 3.0, sections 2.4 and 3.4) gives each side its own fields: the sales
  detail has `IVARetTotal` and `IVARetParcial`, which the schema itself marks "(LV)", and the purchase detail has
  neither, and takes the withheld VAT in `OtrosImp` under a withholding code, 15 with the rate of the tax when the whole
  VAT was withheld, and off `MntTotal`. Three things followed the sales side on a purchase book and now follow the
  format. The line total of a purchase line takes off the amount of `otherTaxes` under a withholding code, and a
  purchase line that brings `totalVatWithheld` or `partialVatWithheld`, which would be written and leave the total as if
  nothing had been withheld, is refused with `INVALID_OPTION` and the field in `details.field`; a sale line is as
  before. `bookEntryFromDocument` with `operation: 'purchase'` puts the withholding of code 15 in `otherTaxes`, with the
  rate the document gives it, and keeps `totalVatWithheld` for `operation: 'sale'`. And the certification purchase book
  writes the withholding of a purchase invoice as `OtrosImp` with code 15 and rate 19, where it wrote the rate as 0.19
  and `IVARetTotal` beside it; the line total is still the net amount.
  - **What to change:** nothing for a sales book. On a purchase book, a line that brought `totalVatWithheld` or
    `partialVatWithheld` is now refused: give the withheld VAT in `otherTaxes` under its withholding code, 15 for the
    whole tax, instead. A line with an explicit `totalAmount` keeps it, and a difference with the formula is reported in
    `totalMismatches`, as always.
- **The stamp is always printed at error correction level 5.** The level was left to the barcode library, which picks
  it by the size of the data and lowers or raises it to fill the symbol: 5 for a stamp of the usual size, and nothing
  held it there. It is now fixed at 5, the level the SII's instructions ask for (section A.2.5). And a stamp with a
  byte above ASCII, as the document of another issuer may carry in the name of its receiver or of its first item, is
  written in byte compaction alone when it fits in the symbol, where it was mixed with text compaction and the byte
  travelled behind a shift. A stamp of plain ASCII, as every document dte-sdk issues has, is encoded as before.
  - **What to change:** nothing. A `BarcodeModule` written for a test receives `eclevel` and `fixedeclevel`, and
    `raw: true` with the codewords as its text for a stamp in bytes.

### Fixed

- **A line percent of zero is left out, and a negative one is refused.** `DescuentoPct` and `RecargoPct` are
  `PctType`, which starts at 0.01 in `SiiTypes_v10.xsd`, and `createDocument` wrote a percent of zero as it came, as
  `<DescuentoPct>0</DescuentoPct>`, which fails the schema on every type but a receipt, and with it the whole
  envelope. A percent of zero is no discount or surcharge, and the line is now written without it, its amount the
  same. A negative percent was written too, and left the amount of the line as if there were none; it is now
  `INVALID_AMOUNT` with the field in `details.field`. A settlement invoice (43) still refuses any line percent with
  `INVALID_OPTION`.
  - **What to change:** nothing for a percent of zero. A line that brought a negative percent is now refused.
- **A line's amounts are worked out over decimal digits.** `calculateLineAmount`, which `createDocument` writes a line
  with, rounded the quantity by the price, and each percent of that base, with `Math.round` over binary floating
  point, where a half in decimal digits may come out a hair below it: 9.2 % of 375 is 34.5, worked out as
  34.49999999999999 and written as `DescuentoMonto` 34, and 0.145 by 100 is 14.5, written as `MontoItem` 14. Of the
  shares of a base of 1 to 2 000 pesos at each percent from 0.01 to 100.00, 264 came out a peso short. The quantity and
  the price are now taken with the six decimals the schema holds and a percent with two, as `calculateExportLineAmount`
  already took them, the base is their product rounded half away from zero to a whole peso and each share is its
  percent of the base rounded the same way, all over decimal digits. Formato DTE 2.5 does not say how a line is
  rounded; each percent is still taken of the base already rounded to a whole peso, not of the unrounded product, as
  the README and the JSDoc now say. An input that is not finite or is 10^21 or more,
  and an amount with more digits than a number holds, which would be written as another one, are `INVALID_AMOUNT`
  with it in `details.value`, where the function answered `NaN` or the other amount; from `createDocument`, such a
  line is refused with `items[i].amount` in `details.field`. The certification runner adds up the invoices and the
  notes of its simulation with the same function, so their net is the sum of the lines they carry.
  - **What to change:** `calculateLineAmount` now throws a `DteError` with `INVALID_AMOUNT` where it answered `NaN` or
    another amount: a caller that may pass a value that is not a finite number, or a quantity and a price whose
    product has more digits than a number holds (about fifteen), checks its inputs first or catches the error. A line
    whose base or share is a half in decimal digits is written a peso further from zero, and its totals with it.
- **A quantity, a price or a percent is rounded to its decimals over its decimal digits.** `createDocument` rounded
  each number to the decimals its schema type holds with `toFixed`, over its binary value, where a half in decimal
  digits may be a hair below it: a discount of 1.005 % was written `DescuentoPct` 1, and a quantity of 1.0000015
  `QtyItem` 1.000001. `calculateLineAmount` takes the same numbers half away from zero over their decimal digits, so
  on a price of 10 000 it answered a discount of 101 where `createDocument` wrote 100. Each number is now rounded half
  away from zero over its decimal digits, as the amounts of a line are: 1.005 is written 1.01, and the line's amounts
  are worked out with what is written. That covers every decimal `createDocument` rounds: a line's quantity, price,
  reference quantity and reference price, a percent, a global adjustment value, a commission rate and, on an export
  document, the exchange rate, the freight, the insurance, the sale clause total and the weights. A receipt's cap of
  100 is on the percent as written: 100.005, which 0.14.0 wrote as 100, is now 100.01, and refused.
  - **What to change:** nothing, except that a receipt percent of 100.005, which 0.14.0 wrote as 100, is now refused
    by the receipt's cap: give 100. A number a half past its decimals in decimal digits, which binary floating point
    holds a hair below, is written one unit of its last decimal further from zero, and the line's amounts with it.
- **A line that is not a sale, and every line of a credit note that corrects a text, is written with an amount of
  zero.** Formato DTE 2.5 says of `MontoItem` that it "debe ser cero" on a line whose `IndExe` is 4 (an item that is
  not a sale) or 5 (an item a guide that is not a sale takes off an earlier one), and on a credit note that corrects a
  text ("fe de erratas", `CodRef` 2) (field 38 of the detail). `createDocument` wrote such a line with the amount its
  price gives. It now writes it with an amount of zero, with its price and quantity, on every line with `IndExe` 4 or
  5 and on every line of a credit note (61, or 112 on an export) with a reference of `code` 2, and its totals add up
  that zero. A given amount other than zero there is `TOTAL_MISMATCH` with `items[i].amount` in `details.field` and
  `expected` 0, compared on an export document once rounded to four decimals, and a line percent is `INVALID_AMOUNT`
  on its field, since its discount or surcharge would add up with nothing. Such a credit note has nothing for a global
  adjustment to apply to, and a commission would take its total below zero: either is `INVALID_OPTION` with
  `globalAdjustments[0]` or `commissions[0]` in `details.field`. A debit note that corrects a text keeps its amounts.
  The certification runner and its simulation add up such a note's totals as zero, the total alone, as they do for a
  note whose lines bring no price.
  - **What to change:** a line with `exemptIndicator` 4 or 5, or of a credit note that corrects a text, is now
    written at zero whatever its price, and its document totals change with it: leave out its `amount`, or give 0, and
    leave out its percents, and the global adjustments and commissions of a credit note that corrects a text.
- **A unit price of zero is left out, and a negative one is refused.** `PrcItem` is a `Dec12_6Type` in
  `SiiTypes_v10.xsd`, and on a receipt a `Dec5Type` of `EnvioBOLETA_v11.xsd` with the same limits, both from 0.000001
  up, and `createDocument` wrote a price of zero as `<PrcItem>0</PrcItem>`, which fails the schema, and with it the
  whole envelope; Formato DTE 2.5 lets a transfer that is not a sale leave the price out (field 22 of the detail). A
  price of zero is now no price, as a percent of zero is no percent: the line is written as one without a price, its
  amount the one it brings, or zero. A negative price, or one above zero that its six decimals bring to zero, is
  `INVALID_AMOUNT` with `items[i].unitPrice` in `details.field`; a negative line of a settlement invoice (43) is an
  amount with no price. The certification runner's purchase notes, which gave an item the original's price or zero,
  write one whose price is zero without it.
  - **What to change:** nothing for a price of zero, except that a line with a price of zero and no quantity is now
    written with no quantity, where it was written with 1: give the quantity if it should be written (a dispatch
    guide still writes 1). On an export invoice of goods (110), which asks each line for its quantity, such a line is
    now refused with `MISSING_FIELD` and `items[i].quantity` in `details.field`: give its quantity. A line with a
    negative price is now refused: write it with a negative `amount` and no price on a 43, or as a credit note
    elsewhere.
- **A receipt refuses a line percent above 100.** `EnvioBOLETA_v11.xsd` restricts a receipt's `DescuentoPct` and
  `RecargoPct` to 100.00 at most, where the `PctType` of `DTE_v10.xsd` goes up to 999.99, and `createDocument` wrote a
  receipt's line with `surchargePercent: 150` as it came, which fails the receipts schema and with it the whole
  envelope. A discount above 100 was refused only when its share left the line below zero, with `items[i].amount`:
  100.01 % of 1 500 is a discount of 1 500 and a line of zero, which was written with `DescuentoPct` 100.01 and failed
  the same schema. A percent above 100 on a receipt (39, 41) is now `INVALID_AMOUNT` with `items[i].discountPercent`
  or `items[i].surchargePercent` in `details.field`. Every other type takes up to 999.99, as before.
  - **What to change:** a receipt line with a discount or a surcharge above 100 % is now refused: write a surcharge
    above it in the line's price, and a discount of the whole line as 100.
- **A quantity, a reference quantity or a reference price at or below zero is refused.** `QtyItem`, `QtyRef` and
  `PrcRef` are each a `Dec12_6Type` in `SiiTypes_v10.xsd`, and a receipt's `QtyItem` a `Dec5Type` of
  `EnvioBOLETA_v11.xsd` with the same limits, both from 0.000001 up, and `createDocument` wrote what it was given:
  `quantity: 0` as `<QtyItem>0</QtyItem>` on every type, and on a settlement invoice (43) `quantity: -1` and
  `unitPrice: 300` as `QtyItem` -1 and `MontoItem` -300, either of which fails the schema and the whole envelope with
  it. A
  quantity, a reference quantity or a reference price at or below zero, or above zero and brought to zero by its six
  decimals, is now `INVALID_AMOUNT` with `items[i].quantity`, `items[i].referenceQuantity` or `items[i].referencePrice`
  in `details.field`, on every line, priced or not, and on a line written at zero too. The certification runner leaves
  out a planned quantity of zero, an item the case gives none, so a priced line is written with 1, the quantity its
  simulation and its totals of zero already added it up with.
  - **What to change:** a line that brought a quantity of zero is now refused: leave the quantity out, and a line with
    a price is written with 1. A negative line of a settlement invoice (43) is a negative `amount` with no price and
    no quantity.
- **A note that cancels a document or corrects a text has a single document reference.** Formato DTE 2.5 asks a
  credit note that cancels the document it references (`CodRef` 1) or corrects a text of it (2), and a debit note
  that cancels a credit note (1), for one document reference ("CASOS a) b) y c) DEBEN TENER UN ÚNICO DOCUMENTO DE
  REFERENCIA", the `CodRef` row), and `createDocument` wrote such a note with as many as it was given. A credit note
  (61, 112) with a reference of `code` 1 or 2, or a debit note (56, 111) with one of `code` 1, and another document
  reference is now `INVALID_OPTION` with that other `references[i]` in `details.field`. Each type the `TpoDocRef` row
  lists counts ("Indica si el documento de referencia es: …"): a tax document, a purchase order (801), a DUS (807) and
  the others. The reference of a certification set (`documentType: 'SET'`) names no document and is not counted, here or
  for the credit note that corrects a text above, so the test sets issue as before.
  - **What to change:** a note that cancels or corrects more than one document is now refused: issue one note for
    each document. A reference to a purchase order, a DUS or any other document cannot go beside a reference of
    `code` 1 or 2 on such a note either: leave it out of the note.
- **A price is written with the decimals asked for over its digits, and with no fewer than it has.**
  `unitPriceDecimals` wrote `PrcItem` with `toFixed`, over the binary value of the price and with any number of
  decimals: a price of 1.005 with two was written `PrcItem` 1.00 beside a `MontoItem` worked out with 1.005, which by
  1 000 is 1 005, and a price of 0.4 with none was written `PrcItem` 0, which fails the schema. A `unitPriceDecimals`
  below the decimals of the price, once rounded to the six the schema holds, is now `INVALID_OPTION` with
  `items[i].unitPriceDecimals` in `details.field`, and `PrcItem` is written over the decimal digits of the price,
  padded with the zeros asked for: 84301134689.0647 with six was written 84301134689.064697, and is now
  84301134689.064700.
  - **What to change:** a line whose `unitPriceDecimals` is below the decimals of its price is now refused: ask for as
    many decimals as the price has, or leave `unitPriceDecimals` out.
- **A global percent is worked out over decimal digits.** `calculateTotals` took a global discount or surcharge in
  percent with `Math.round` over binary floating point, where a half in decimal digits may come out a hair below it:
  a discount of 9.2 % on 375 is 34.5, worked out as 34.49999999999999 and taken off as 34, for a net of 341. Its share
  is now its percent, with two decimals, of the amount it applies to, rounded half away from zero to a whole peso over
  decimal digits, as a line's share is, so that net is 340; a global adjustment in pesos is rounded the same way. The
  certification runner's simulation, which worked out its global discount with its own floating point, takes it the
  same way, so its totals are the ones of its lines: a discount of 14.5 % on 100 gave a net of 86, and gives 85.
  `calculateTotals` takes each adjustment as `createDocument` writes it: its value with two decimals and the amount it
  applies to as a whole peso, each rounded half away from zero. A value of 10^21 or more, or one that is not a
  number, is now `INVALID_AMOUNT` with it in `details.value`.
  - **What to change:** from `createDocument`, nothing: some totals with a global percent whose share is a half in
    decimal digits change by a peso, and totals worked out outside the library round that share half away from zero
    to match. A direct caller of `calculateTotals` sees the two-decimal step: an adjustment of 0.495 pesos on 1 000 now
    takes off 1, where it took off none, and a discount of 0.004 % on 1 000 000 now takes off nothing, where it took
    off 40. Give the value with the two decimals `ValorDR` holds, and catch `INVALID_AMOUNT` where a value may not be
    a finite number below 10^21.
- **A sale line of a purchase invoice carries a partial withholding where the sales detail takes it.**
  `bookEntryFromDocument` with `operation: 'sale'` left a withholding of VAT other than code 15 in `otherTaxes`, where
  the sales detail takes none (the format, section 2.4: "Estos datos van sólo en los Campos IVA Retenido Total e IVA
  Retenido parcial"), and the line total added it instead of taking it off, so the book reported a mismatch. Every
  withholding of VAT of the document now goes to `totalVatWithheld` when it is of the whole tax (code 15, or a rate
  that is the rate of the tax) and to `partialVatWithheld` when it is of less; the other taxes stay in `otherTaxes`.
  - **What to change:** nothing. A sales book built from such a document no longer reports the mismatch.
- **A signature is put where the root closes.** Every enveloped signature was inserted at the first place the text had
  the two tags that close the root. A document embedded in that text may carry them inside a comment or a CDATA section,
  which changes nothing of what its own signature covers, and the signature then went inside the comment: the file came
  back with no signature and no error. It goes before the pair that closes the root, found among the nodes of the
  document: the same tags inside a comment, a CDATA section or a processing instruction, before the root closes or after
  it, are left alone, and a root those tags do not close is `XML_PARSE_FAILED`.
  - **What to change:** nothing.
- **A text with a control character no longer makes a document that cannot be read.** The control characters XML 1.0
  forbids (U+0000 to U+001F but the tab, the line feed and the carriage return) were written as they came, and a name
  with one was stamped and signed into a file the SII's schemas, and any parser that follows XML 1.0, refuse.
  `sanitizeText` drops them, as it drops the characters outside ISO-8859-1, and so does the writer of every document,
  book and answer, for the texts that are written as they are given: a code of a line, the folio of a reference, the
  note of a payment.
  - **What to change:** nothing.
- **`verifyDocumentSignature` reads the signed element from the elements of the `DTE`.** It chose between `Documento`
  and `Liquidacion` by searching the text, so a signed invoice with a comment that named the other one did not verify,
  though a comment is no part of what a signature covers.
  - **What to change:** nothing.

## [0.14.0] - 2026-11-16

### Added

- **The printed sample prints four fields Formato DTE 2.5 asks for.** The format's print column (section 2.2, column
  I) marks them to be printed and the sample left them out: the payment terms, in words (`FmaPago`, page 14), the due
  date (`FchVenc`, page 16), the additional description of an item (`DscItem`, page 37) and the special credit of
  construction companies (`CredEC`, page 31). `createDocument` already wrote the first three, from `paymentTerms`,
  `dueDate` and an item's `description`, and they never reached the paper. Now `Forma de Pago` and `Fecha Vencimiento`
  print on a line under the issue date, the description under the item's name, wrapped in its column, and the credit
  among the totals with a minus, since the total takes it off; on the sheet and on the roll. `parsePrintableDocuments`
  reads them into `paymentTerms`, `dueDate`, an item's `description` and `totals.constructionCredit`. A document
  without them prints as before.
  - **What to change:** nothing.
- **The printed sample prints the rest of the format's print column.** Formato DTE 2.5 marks more fields `I` (to be
  printed) or `P` (to be printed in words), and the sample left them out. Now, when the document has them, on the
  sheet and on the roll: under the issue date, flowed on as many lines as they need, the payment medium and the kind
  of account in words, the account number and the bank (`MedioPago`, `TpoCtaPago`, `NumCtaPago`, `BcoPago`, page 15),
  the description of the terms of payment (`TermPagoGlosa`, page 16), the amount paid and the balance owed
  (`MntCancel`, `SaldoInsol`) and each scheduled payment (`MntPagos`, page 15); under the receiver, the kind of
  special invoice (`TipoFactEsp`, `1 - Factura Turista`, page 16), who issues a guide for export in words and the
  resolution that authorises them (`CdgTraslado`, `FolioAut`, `FchAut`, page 18), the principal (`RUTMandante`, page
  19) and whoever asked for the invoice (`RUTSolicita`, page 22), both with dots; in the receiver's box, the document
  of a foreign receiver (`TipoDocID` in words and `NumId`, as `Identificación: Pasaporte N° …`, pages 19 and 20);
  among the totals, the base of the slaughter of meat, the base of the margins of trade (`MntBase`, `MntMargenCom`,
  page 29) and the deposit guarantee of containers (`GrntDep`, page 31), and under them the totals in another
  currency (`OtraMoneda`, pages 33 to 35), each tax by the name of its code; under an item, its surcharge
  (`RecargoMonto`, page 41), the bases and the price to the final consumer of a withholding agent (`MntBaseFaena`,
  `MntMargComer`, `PrcConsFinal`, page 37) and its value in another currency (`MontoItemOtrMnda`, page 40); and a
  global discount or surcharge with its description (`GlosaDR`, page 44) and its value in another currency
  (`ValorDROtrMnda`). A receipt's payment medium prints by the names of its own format (`1` is `Efectivo`). Every
  amount is the one the document carries. `parsePrintableDocuments` reads them into `settledAmount`,
  `outstandingBalance`, `payments` (`PrintablePayment`), `paymentMedium`, `paymentAccountType`,
  `paymentAccountNumber`, `paymentBank`, `paymentTermsNote`, `specialInvoiceType`, `exceptionalTransferCode`,
  `authorizationFolio`, `authorizationDate`, `principalRut`, `requesterRut`, the receiver's `foreignId` and
  `foreignIdType` (`PrintableReceiver`), `totals.slaughterBase`, `totals.marginBase`, `totals.depositGuarantee`,
  `otherCurrency` (`PrintableOtherCurrency`), an item's `surchargeAmount`, `surchargePercent`, `slaughterBase`,
  `marginBase`, `finalConsumerPrice`, `otherCurrency` and `otherCurrencyAmount`, and an adjustment's `description`
  and `otherCurrencyValue`. A document without them prints as before. The customs area (`Aduana`) and the fields of
  export documents (110 to 112) are not printed yet.
  - **What to change:** nothing.
- **The printed sample says more, in words.** Who dispatches the goods prints under the receiver (`TipoDespacho`, as
  `Tipo de Despacho: 2 - Por cuenta del emisor a instalaciones del cliente`), the city of the issuer and of the
  receiver print when they are not the commune again (`CiudadOrigen`, `CiudadRecep`), a reference says what the
  document does to the referenced one before its reason (`CodRef`: `Anula documento de referencia`, `Corrige texto
  documento de referencia`, `Corrige montos`), and the total is written out under the totals (`Son: setenta y seis
  mil setecientos sesenta y cinco pesos`). `parsePrintableDocuments` reads `dispatchType`, the `city` of each party
  and a reference's `code`.
  - **What to change:** nothing.
- **`parsePrintableDocuments` takes the bytes of a file.** Besides a text it now takes a `Uint8Array`, and so does the
  `xml` of an envelope of `renderPrintedSamples`. The bytes are read as UTF-8 when they are UTF-8, with a byte order
  mark dropped, and as ISO-8859-1 otherwise, whatever the declaration says: the SII's documents declare ISO-8859-1 and
  a file may hold them in either encoding. A document received from a third party can be printed straight from its
  file.
  - **What to change:** nothing; `parsePrintableDocuments(await readFile(path))` now works without decoding first.

### Changed

- **The stamp of a file changed after it was signed is printed as it was signed.** The PDF417 must carry the `DD` its
  `FRMT` covers. `parsePrintableDocuments` copied each `TED` from the text as written, so a file some tool had indented
  after signing printed a stamp with the indentation inside, which the signature does not cover. Now the form is the
  one the issuer's signature verifies, checked with the key of the CAF the stamp carries: the `TED` as written; then
  without the whitespace between its tags; then with its `DD` written again from its element, for a file written
  again with other escapes. A stamp signed with whitespace between its tags therefore stays as it is, and one no form
  of which verifies stays as written. Only the stamp of each document is checked, and one whose key is larger than any
  CAF key (a modulus over 4096 bits or an exponent over 32 bits) is left as written without its signature being
  tried, so a file from anyone cannot make the check costly. `tedXml` of a document the SDK issued is the same as
  before.
  - **What to change:** nothing.
- **A document without a `TED` says so on its print.** It printed like any other, only without the stamp, and could
  pass for a stamped one. Now a box where the stamp goes reads `SIN TIMBRE ELECTRÓNICO`, with the legend `Documento
  sin validez tributaria`, on the sheet and on the roll. A receipt printed with `stamp: false` carries no such
  notice: it has its `TED` and leaves the printed stamp out, as Res. Ex. SII N° 207 of 2025 allows.
  - **What to change:** nothing.
- **Dates, the receiver's RUT and referenced documents print to be read.** The issue date prints with its month in
  words (`Fecha Emisión: 15 de noviembre de 2026`, where it read `2026-11-15`), as Formato DTE 2.5 suggests for a
  printed date (section 2.2), and so does the due date; a date not written `YYYY-MM-DD` prints as written. The
  receiver's RUT prints with dots on the sheet (`12.345.678-5`), as the roll and the issuer's already did. A
  referenced document that is not a DTE prints by the name the SII gives its code (`Orden de Compra`, `Factura`,
  from `REFERENCE_DOCUMENT_TYPES`) where it read `Tipo 801`; a code with no name still prints `Tipo` and the code. A
  reference's name and its reason wrap inside their columns, and its row grows with them, where a long one ran over
  the next column.
  - **What to change:** nothing, unless you compare the text of a sample: those three read differently.
- **Size:** `dte-sdk/pdf` grows from 14.89 kB to 17.7 kB, over its 16 kB limit, which goes to 18 kB: it now holds the
  words of an amount and the names of the documents a reference can name, and reaches the helpers that check a stamp's
  signature. The rest of the print column takes it on to 19.03 kB, over that 18 kB limit, which goes to 20 kB: it
  holds the names of the payment media, the kinds of account, the special invoices, the documents of a tourist and the
  issuers of a guide for export. The bound on the key, shared by every check in place of the one the printed stamp
  carried, then takes `dte-sdk` from 39.46 kB to 39.52 kB, `dte-sdk/node` from 7.4 kB to 7.38 kB, `dte-sdk/portal` from
  80.33 kB to 80.32 kB and `dte-sdk/pdf` from 19.03 kB to 19.07 kB, all under their limits. Reading a code's name among
  a table's own entries then takes `dte-sdk/pdf` to 19.04 kB.

### Fixed

- **Quantities and unit prices print the Chilean way, with every decimal.** A quantity printed as JavaScript writes
  it (`1051.5`) beside amounts with a point between the thousands, and a unit price lost its decimals past the third.
  Both now print with a point between the thousands, a comma before the decimals and up to the six decimals the
  format admits (`1.051,5`, `$10.412,125`).
- **`writePrintedSamples` reads a file written in ISO-8859-1.** It read every file as UTF-8, which is how the
  certification store writes its envelopes, so a document received from a third party, written in the ISO-8859-1 it
  declares, failed with `ENCODING_UNSUPPORTED_CHAR` or `PDF_RENDER_FAILED` at its first accented letter. It now hands
  the bytes to `parsePrintableDocuments`, which reads both.
- **A document whose code is the name of a property every object has prints.** The printed sample looks a code up in
  a table of names, and a table is an object: a received document whose `TipoImp`, `MedioPago` or `TpoCtaPago` was
  `constructor`, `toString` or the like took that property for the code's name, and `renderPrintedSample` failed with
  `PDF_RENDER_FAILED`. No valid document carries such a code, but a received one may. A name is now read among a
  table's own entries only, so such a code prints as any code no table names: `Impuesto o retención constructor`,
  `Medio de Pago: constructor`. A tax's code failed so since 0.13.0; the payment medium and the kind of account,
  since they first printed, which no release carries.

### Security

- **The key a received document names is bounded before a signature is checked with it.** `verifyReceivedDocuments`
  checks the stamp of each document with the key of the CAF the stamp carries, and its signature with the key of the
  certificate it carries, and the cost of that check grows with the key: a document whose stamp named a modulus and an
  exponent of 16 384 bits took 45 seconds to verify, against 4 ms for a real one. `rsaSha1VerifyBase64`, which every
  check goes through, now returns `false` without trying the signature for a modulus over 512 bytes (4096 bits) or an
  exponent over 4 bytes (32 bits), the bytes counted as decoded, leading zeros included. A CAF key is 512 to 1024 bits
  with exponent 3 or 65537 and a certificate key at most 4096 bits, so no real key reaches the bound; a document that
  names a larger one fails that check (`signatureValid: false`), in a few milliseconds.
  - **What to change:** nothing.

## [0.13.0] - 2026-11-14

### Added

- **The SII's tables of additional taxes, payment media and reference documents.** Every issuer picks from them.
  `ADDITIONAL_TAXES` holds, by code, the 40 codes `TipoImp` and `CodImpAdic` take (Formato DTE 2.5, section 4, pages
  51 to 54: its 33 rows and the 7 codes of total withholding of its second column), each with its name as the SII
  writes it, its `kind` (`additional`, `specific`, `margin`, `advance` or `withholding`, in the words of `MntTotal`),
  the `rate` the table gives, the electronic `documents` it applies to and the `totalWithholdingCode` that takes its
  place when the buyer withholds the whole VAT; `isAdditionalTaxCode` is its guard. The schema's `ImpAdicDTEType` also
  admits 16, 40, 54 and 55, which the table does not describe, so they are left out. `PAYMENT_MEDIA` holds the seven
  `MedioPago` codes (page 15) and `RECEIPT_PAYMENT_MEDIA` a receipt's, `'1'` to `'5'` as `paymentMedium` carries them
  (Formato Boletas Electrónicas 4.2, page 9), with `isPaymentMedium` and `isReceiptPaymentMedium`.
  `REFERENCE_DOCUMENT_TYPES` names the 42 numeric codes a `TpoDocRef` can take: the 39 of its field (page 45) and 821
  to 823, which the change log of 2021-09-14 added (page 3); `RECEIPT_REFERENCE_DOCUMENT_TYPES` holds the 11 of a
  receipt (page 18), and `isReferenceDocumentType` and `isReceiptReferenceDocumentType` are their guards. An
  alphabetic `TpoDocRef`, `SET` among them, is not checked by the SII and stays free. The tables are data: no check of
  `createDocument` changes. The units of measure get no table, since `UnmdItem` and `UnmdRef` are free text the SII
  does not check outside exports. `dte-sdk` grows from 37.66 kB to 38.87 kB, over its 38 kB limit, which goes to
  40 kB.
  - **What to change:** nothing.
- **A new entry point, `dte-sdk/catalogs`, with the SII's business activities.** The SII's large code tables get an
  entry of their own, so that only who imports them pays for them; the root does not grow. Its first table is the
  list of economic activity codes an issuer writes in `Acteco`: `BUSINESS_ACTIVITIES` holds its 674 codes, sorted
  (sii.cl, "Códigos de Actividad Económica", read on 2026-11-14), each with its `name` and the list's three columns as
  the SII writes them: `subjectToVat` ("Afecto a IVA": `SI`, `NO` or `G`), `taxCategory` ("Categoría Tributaria": `1`,
  `2` or `G`) and `availableOnline` ("Disponible Internet"; the two rows that write `S` read as true). `G` is, in the
  list's glossary, a category and a VAT decided by the activity's own characteristics. `businessActivity(code)` looks
  an activity up and `isBusinessActivityCode` is its guard; a code the list writes with a leading zero, such as
  `011101`, is the number 11101. Like the root, the entry runs anywhere, names no `node:` module and bundles for the
  browser. It is 10.65 kB, under a limit of 12 kB; the other entries do not move.
  - **What to change:** nothing. Import `dte-sdk/catalogs` for the business activities.
- **A printed sample of several pages.** A document taller than the 33 cm of the sheet lost what fell past it; now
  `renderPrintedSample` goes on to further pages, 21.5 cm wide. Every page repeats the issuer, the type box and the SII
  office, and is numbered under the office (`Página 1 de 2`); the date, the receiver and the transport area print on the
  first page only; a table that breaks, the detail or the documents it refers to, repeats its column head on the next
  page; and the totals, the acknowledgement box, the stamp and the `CEDIBLE` mark go on the last page, which takes at
  least the last detail line with them. Every page but the last is 33 cm tall and the last is as tall as its content,
  between 11 and 33 cm, so the stamp stays at the bottom of the document, where the printed-samples manual puts it. A
  document that fits one page prints as before, with no page number, and `paper: 'roll'` keeps its one page with no
  cap. Formato DTE 2.5 admits in a document only the lines one sheet can print (page 36), and the manual's upload takes
  one page per sample, so a document that needs a second page is better split, and a certification sample must fit
  one; the pages keep a longer document whole on paper instead of cutting it. `dte-sdk/pdf` grows from 13.2 kB to
  13.72 kB, under its 14 kB limit.
  - **What to change:** nothing.
- **The commissions of a settlement invoice, and the withholdings, on the printed sample.** A document that carries
  commissions and other charges, a settlement invoice (43) or a purchase invoice (46) and the notes that correct one,
  now lists them under the detail, on the sheet and on the roll, each with its description, rate and net, exempt and
  VAT values, as Formato DTE 2.5 asks to print them (section F), and its totals take off the net, exempt and VAT
  commissions. The totals also print every additional tax or withholding of `ImptoReten`, by the name Formato DTE 2.5
  gives its code (section 4) and with its rate, and the VAT not withheld (`IVANoRet`); a VAT withholding prints with
  a minus, so a purchase invoice shows its withheld VAT taken off the total, as the change of subject example of the
  printed-samples manual does. A label too long for its cell goes on over more lines. Every amount is the one the
  document carries, never worked out again. `parsePrintableDocuments` reads them into `commissions`
  (`PrintableCommission`), `withholdings` (`PrintableWithholding`) and four new fields of the totals, and a document
  without them prints as before. `dte-sdk/pdf` grows from 13.72 kB to 14.89 kB, over its 14 kB limit, which goes to
  16 kB.
  - **What to change:** nothing.
- **The certification runner issues the settlement set.** Res. Ex. SII N° 108 of 2005 asks an issuer of settlement
  invoices (43) for technical tests of their own, and the SII hands them out as one more set of the test set, `SET
  LIQUIDACION FACTURA`. `parseTestSetText` recognized it and `planCertificationSets` left it out, so it was never
  issued or declared. Now a settlement set is read by its two tables: each item of `ITEM  CANTIDAD  TOTAL LINEA` with
  its quantity and its line total, sign included (`TestCaseItem.lineTotal`), and each row of `COMISIONES Y OTROS
  CARGOS` in the new `TestCase.commissions`; the cases of every other set read as before, without either field.
  `planCertificationSets` plans it in `settlement` (`SettlementSetPlan`): one settlement invoice per case, each item a
  line with its quantity and its total as the amount, the type of the settled document (`TpoDocLiq`) from the item
  name read without accents (`ANTICIPO` is 99; an invoice, a credit or debit note, a receipt or an earlier settlement
  is its electronic code when the name says electronic and its paper code when it does not; any other name is 99, the
  code Formato DTE gives to "otras transacciones"), exempt when the name starts with `EXENTO`, and each charge a
  commission (`COMISION` in its name) or another charge, with its total as the exempt value when its name starts with
  `EXENTO` and as the net value otherwise. `issueTestSet` issues every case of the set in one envelope, each with the
  `SET` reference, to the run's receiver, with its commissions taken off the total and their VAT rounded
  once over their net total, as the SII's validation 38 asks. The runner sends it after the other four, as
  `sets-prueba/envio-set-liquidacion.xml`, asks for its folios of type 43 with theirs, declares its track id with the
  sets and again with the books, and waits for its approval: `readProgress` reads the state of its row in
  `states.settlement`, and a declaration answer names its objections as `settlement`. The set is planned only when the
  text holds it, and it holds it only when it was asked for on download (`optionalSets: [...DEFAULT_OPTIONAL_SETS,
  'SET84']`), so a run with the default sets is unchanged. The SII hands the set out company by company and none is
  public: the grammar rests on synthetic sets, and the checkbox `SET84` and the label of the row on the progress page
  are not measured. The simulation does not re-issue the settlement invoices, `readPrintedSamples` files their
  envelope with the simulation's, and the printed sample of a 43 has no commissions yet. `dte-sdk/portal` grows from
  79.02 kB to 79.64 kB, under its limit.
  - **What to change:** nothing for a run with the default sets. A run that already asked for `SET84` now issues,
    declares and awaits the settlement set where it used to download it and leave it. The new keys widen some types:
    `CertificationState.sets` and `sendTestSet` take a `SentSetKey` (the four of `SetKey` and `'settlement'`), as does
    the `set` of the `SET_START`, `SET_OK` and `SET_ERROR` events, and `IssuableSetPlan` and `IssuedSet.kind` take the
    settlement plan; an exhaustive `switch` over any of them needs the `settlement` case.
- **`Document.warnings`: what the SII accepts with an objection.** `createDocument` builds a document the SII
  accepts with an objection (a "reparo") and lists, in the new optional `warnings`, the validations of the SII's
  "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328" that object to it: 10, a total of zero on an invoice, an exempt
  invoice, a settlement invoice or a purchase invoice (33, 34, 43, 46), and 12, a net amount of zero on a 33, 43 or
  46, both in the purchase book of the one who books it; 56, an invoice (33) whose net amount is not above zero. Each
  is `{ validation, field }`, with the field of the totals it is about. The list is absent when there is nothing, is
  never written to the XML, and travels to the stamped and the signed document. The new `DocumentWarning` type names
  it.
  - **What to change:** nothing. Read `warnings` to tell the receiver of a settlement invoice that settles nothing,
    for example.

### Changed

- **`createDocument` requires `issuer.activityCode` on every type but a receipt.** Every root of `DTE_v10.xsd`
  (`Documento`, `Liquidacion`, `Exportaciones`) requires one to four `Acteco`, a positive integer of at most six digits,
  and Formato DTE 2.5 (field 37) marks it as required on every type; an issuer without it was written without the
  element, and the SII's schema rejected the whole envelope. It now throws `MISSING_FIELD` with `issuer.activityCode`
  in `details.field` on a 33, 34, 43, 46, 52, 56 or 61, and `INVALID_OPTION` for one that is not a positive integer of
  at most six digits. A receipt (39, 41) has no element for it: it is still optional there, and left out of the XML.
  In the same way, an informative subtotal needs its `description` on every type but a receipt, since `DTE_v10.xsd`
  requires `GlosaSTI` and `EnvioBOLETA_v11.xsd` leaves it optional (`MISSING_FIELD`, `subtotals[i].description`); the
  description is now sanitized and held to its 40 characters (`FIELD_TOO_LONG`) on every type, as the other texts are.
  - **What to change:** give the issuer of every invoice, exempt invoice, settlement invoice, purchase invoice,
    dispatch guide and note its `activityCode`, the SII's code of the activity of the transaction (`fetchIssuerProfile`
    of `dte-sdk/portal` reads the first one as `activityCode`), and every informative subtotal of those types its
    `description`. An issuer used only for receipts needs neither.
- **`createDocument` refuses before stamping what the SII rejects in a document's content.** The SII rejects these
  documents after their folio is spent, and some of them take the whole envelope down with them. They now throw
  before anything is stamped, each with the field in `details.field`, and each check stops at the first fault:
  - more than 60 `items` on any type but a receipt, and more than 1,000 on a receipt, as `Detalle` admits in each root
    of `DTE_v10.xsd` and in `EnvioBOLETA_v11.xsd`: `INVALID_OPTION` (`items`). Only a 43 was held to the 60 before;
  - a line amount that is not a whole number, or that is below zero on any type but a settlement invoice (43), since
    `MontoItem` is a whole number from zero up in `Documento` and in a receipt: `INVALID_AMOUNT` (`items[i].amount`).
    A line discount above 100 % gave one;
  - over the totals, worked out or given: a net amount, an exempt amount, a VAT or a total that is not a whole number,
    or is below zero on any type but a 43 (`INVALID_AMOUNT`); an invoice (33) without VAT, which validation 55 of the
    SII's "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328" rejects (`MISSING_FIELD`, `totals.vatAmount`); an
    exempt invoice (34) without an exempt amount above zero, or with a net amount or a VAT other than zero, which
    validation 57 rejects (`MISSING_FIELD` or `INVALID_AMOUNT`, `totals.exemptAmount`, `totals.netAmount` or
    `totals.vatAmount`);
  - a `totals.totalAmount` that is not the net amount, the exempt amount and the VAT, less the VAT withheld (code 15)
    and the commissions and other charges with their VAT (Formato DTE 2.5, field 124), and a `totals.periodAmount`
    that is not the total plus the non-billable amount (field 126): the new `TOTAL_MISMATCH`, with `expected` and
    `actual`. A total whose totals carry a tax code other than 15 is not checked, because which of those codes add to
    the total and which come off it waits for the catalog of additional taxes.
  - **What to change:** an invoice whose lines are all exempt is an exempt invoice (34). Totals given by hand have to
    add up. A global amount discount on an exempt invoice needs `exemptIndicator: 1`: without it the discount was
    taken from the affected amounts, of which the invoice has none, and the total came out below the exempt amount.
- **A receipt (39) issued without `pricesIncludeVat` carries `IndMntNeto` 2.** Its totals were worked out from net
  lines, and without the indicator Formato de Boletas 4.2 (`IdDoc`, field 6) reads a receipt's lines as VAT included.
  `createDocument` now sets `options.netAmountsIndicator: 2` on a 39 whose totals carry a net amount and whose prices
  do not include VAT, as it sets `MntBruto` on an invoice whose prices do. An exempt receipt (41) gets none, since the
  indicator does not apply to it.
  - **What to change:** nothing. A receipt whose prices include VAT needs `pricesIncludeVat: true`, as before.
- **`createEnvelope` refuses more documents than an envelope admits.** `SetDTE` holds at most 2,000 documents in
  `EnvioDTE_v10.xsd` and 500 in `EnvioBOLETA_v11.xsd`; more now throw `INVALID_OPTION` with `documents` in
  `details.field` and the kind in `details.kind`. Each kind admits as many types as its 20 and 2 `SubTotDTE`, or
  fewer, so the count of types needs no check.
  - **What to change:** split a larger batch into several envelopes.
- **Size:** the content rules took `dte-sdk` from 38.95 kB to 39.47 kB, under its limit, and `dte-sdk/portal` from
  79.83 kB to 80.36 kB, over its 80 kB limit, which goes to 82 kB; the new error code took `dte-sdk/node` from 7.36 kB
  to 7.37 kB.
- **In production, `unstable_replenishFolios` downloads again only a range stamped today.** Its first step downloads
  again the ranges the SII already authorized and nobody holds, which spends no quota. A company holds what it
  declares in `cafs`, so in production a range missing from them may be one another system of the company issues
  with, and a second copy of its CAF would repeat its folios, which the SII rejects. Since 0.12.0 such a range is not
  annulled when it was stamped before the last day; it was still downloaded and issued with. Now, in production, the
  step reaches the ranges stamped today, counted in Chile, which is where a grant that never arrived is, and leaves
  the others alone. They come back in a new field of the report, `outsideWindow`, each with its first and last folio
  and the day it was stamped, or null when the list gives no day to read; a range with no day is never taken.
  `reobtainWithinDays`, new, sets how many days back the step reaches in either environment; certification has no
  limit, as before. A request the SII may have granted without handing it over is still settled in the same run.
  `ReobtainableRange` gains `date`, the day the listing gives for the range.
  - **What to change:** nothing in certification. In production, read `outsideWindow`: add to `cafs` the CAF of a
    range another system holds, or pass `reobtainWithinDays` to take the ranges nobody else issues with. A
    `ReplenishmentReport` built by hand needs `outsideWindow`, and a `ReobtainableRange` needs `date`.
- **Size:** this change and the fix below took `dte-sdk` from 38.87 kB to 38.95 kB and `dte-sdk/portal` from 79.03 kB
  to 79.27 kB, both under their limits.

### Fixed

- **`withinDays` of an annulment counts the days in Chile.** `annulFolios` read the day a range was stamped as a day
  in UTC, so late in the day in Chile, when UTC is already in the next one, a range stamped that same day was more
  than a day old: from 21:00, or 20:00 in winter, `withinDays: 1` reached no range at all, and 1 is what
  `unstable_replenishFolios` uses in production since 0.12.0. A day now counts from its start in Chile, so 1 is today
  at any hour. The error only left ranges out: nothing was annulled that should not have been.
  - **What to change:** nothing.


## [0.12.0] - 2026-11-14

### Added

- **A receipt on continuous paper, with the printed stamp as an option.** `renderPrintedSample` takes `paper: 'roll'`
  to print the continuous paper the printed-samples manual allows (its "papel continuo", the format of a point of sale
  printer) instead of the sheet: a page 80 mm wide, above the manual's least width of 7.5 cm, with the 0.5 cm border,
  as tall as its content with no cap, in the order the manual gives for the format: the type box centred with its RUT,
  type and folio, the SII office, the issuer, the receiver when the document has one, the date, the documents it
  refers to, the detail, the totals, the acknowledgement box and the destination mark of a transferable copy, and the
  stamp 7 cm wide with its legends, at the manual's minimum sizes (10 pt in the box, 7 pt in the legends). Every type
  admits it, as the manual does not limit the format to any. The default is `paper: 'sheet'`, the sample is unchanged,
  and `renderPrintedSamples` and `writePrintedSamples` still produce the sheet. `stamp: false` leaves the electronic
  stamp and its legends out of a receipt, 39 or 41, on the sheet or on the roll, since the printed stamp is optional
  from 1 January 2026 (Res. Ex. SII N° 207 of 2025) and the XML keeps its `TED`; on any other type, and for a value
  that is not a boolean, it throws `INVALID_OPTION`, as does a `paper` that is neither `'sheet'` nor `'roll'`. Res. Ex.
  SII N° 53 of 2025 allows delivering the receipt virtually, which stays with the application. `dte-sdk/pdf` grows
  from 11.47 kB to 13.2 kB, and its size limit from 12 kB to 14 kB.
  - **What to change:** nothing. Pass `paper: 'roll'` for the ticket and `stamp: false` for a receipt without the
    printed stamp.
- **Answers to a received envelope, document by document.** Every company that receives an `EnvioDTE` answers it, and
  now a receiver in production can. `createReceptionAnswer` builds the `RespuestaDTE` with the `RecepcionEnvio` and a
  `RecepcionDTE` for each document, `createResultAnswer` the `RespuestaDTE` with the `ResultadoDTE` of the commercial
  result, and `createGoodsReceipts` the `EnvioRecibos` of Ley 19.983; each is signed, takes the envelope as received
  (or read with the new `readReceivedEnvelope`) and works on its own. The envelope is read the way
  `verifyReceivedDocuments` reads it, strictly and from the same elements, so the documents answered are the documents
  verified: an `EnvioDTE` or `EnvioBOLETA` with no DOCTYPE, one `SetDTE` with every `DTE` directly inside it, and each
  document giving its own type, folio, issue date, issuer, receiver and total. Nothing is taken from the cover and no
  number is converted: a document that lacks one of them, or whose type, folio or total is not a whole number written
  in digits, refuses the envelope with `XML_PARSE_FAILED` (`details.field` names the element and `details.index` the
  document). The caller decides each document through a function of the document and its position, or a record keyed
  by `documentKey` (`'33:1234'`), choosing its state and its gloss, and a `null` leaves the document out. A record
  names a document by its type and folio alone, so it is refused with `INVALID_OPTION` (`details.key` names the key)
  for an envelope where two documents share them, which the function decides by their position, and when one of its
  keys names no document of the envelope, so a mistyped key never drops its decision. Only the reception answer has
  defaults, which follow the format of the SII: a document addressed to another RUT than the company's is
  `EstadoRecepDTE` 3 ("DTE No Recibido - Error en RUT Receptor") and any other is received (0). The commercial result
  and the receipts have none, because accepting a document and acknowledging its goods have legal effect under Ley
  19.983: `documents` is required in `createResultAnswer` and in `createGoodsReceipts` (`INVALID_OPTION` without it),
  a document without a decision is left out, and nothing is accepted, rejected or receipted unless the caller says so;
  `documents: () => ({ state: 0 })` accepts every document and `documents: () => ({})` receipts every one. A rejection
  without a code writes `CodRchDsc` -1. `ENVELOPE_RECEPTION_STATES` (`EstadoRecepEnv`), `DOCUMENT_RECEPTION_STATES`
  (`EstadoRecepDTE`) and `COMMERCIAL_RESULT_STATES` (`EstadoDTE`) hold every code of the format with its gloss, and
  the states are typed unions (`EnvelopeReceptionState`, `DocumentReceptionState`, `CommercialResultState`). A state
  outside them, a gloss over 256 characters and a `CodRchDsc` that is not a negative integer of up to 3 digits are
  refused with `INVALID_OPTION` (`details.field` names it); the format defines no codes for `CodRchDsc`, so the caller
  picks them. All of it is in the root entry. `dte-sdk` grows from 35.51 kB to 37.27 kB, over its 36 kB limit, which
  went to 38 kB; `dte-sdk/portal` grows from 77.82 kB to 78.51 kB, and its limit from 78 kB to 80 kB.
  - **What to change:** nothing. `createExchangeAnswers` of `dte-sdk/portal` is now built on these answers and writes
    the same bytes as before; `parseExchangeSet` keeps its loose reading, for the set the SII itself serves in the
    certification.
  - **For who built from `canary` since these functions entered it** (they were in no release before this one):
    - `createResultAnswer` and `createGoodsReceipts` need `documents`. Before, without decisions the result accepted
      every document addressed to the company and rejected the rest, and the receipts covered the documents addressed
      to the company of the types 33, 34, 43, 46 and 52; with a record, the documents it did not name took those
      defaults too, so a record that rejected one document accepted the others. Now a document without a decision is
      left out of both, and a call without `documents` throws `INVALID_OPTION` (`details.field` `documents`). To
      accept or receipt a document, decide it. `createReceptionAnswer` keeps its defaults.
    - `readReceivedEnvelope`, and the three functions when they are given the text, read strictly. Before, the reading
      was the loose one of the certification's exchange: a document without a receiver, with an empty one or with two
      took the receiver of the cover, so it could pass for a document addressed to the company; a folio `12abc` read
      as 12 and `0x10` as 16; a `SetDTE` outside the root and a `DTE` nested in another were read, where the
      verification refuses them; and a settlement invoice (`Liquidacion`) read as a document of type 0. An envelope
      could be verified as one thing and answered as another. An envelope that cannot be read now throws where it was
      answered with zeros and empty fields: to reject it (`EstadoRecepEnv` 1 or 91), pass a `ReceivedEnvelope` built
      by hand with no documents. The roots `EnvioDTEB` and `EnvioDTETraslado`, the `TpoDoc`, `RutEmisor` and
      `RutRecep` tags of a document and an `ID` child as the id of the set are read by `parseExchangeSet` alone.
    - `documentKey` keeps its format, so no key changes. A record is now refused for an envelope where two documents
      share a type and a folio, whether they come from one issuer or from two and whether the record names that key or
      not; before, the two took the one decision. Decide such an envelope with the function. A record is refused too
      when one of its keys names no document of the envelope; before, the key was ignored, so a mistyped rejection was
      never sent. A record that held keys of other envelopes has to be cut down to the one it decides.
    - **Size:** on top of every change in this section, the strict reading and the checks on the decisions take
      `dte-sdk` from 37.62 kB to 37.66 kB and `dte-sdk/portal` from 78.98 kB to 79.02 kB, both under their limits.
- **`ProgressReport.text`, and the page of a rejected test set kept.** `readProgress` hands over the readable text of
  the progress page, up to 6000 characters, in a new `text` field. When that page rejects a set,
  `waitForTestSetsApproval` still returns the labels in `detail`, and now saves the text as the artefact
  `sets-prueba/avance-rechazo.txt`: what the SII writes around a label is the reason of the rejection, and it was gone
  once the page was, unless the HTTP capture was on.
  - **What to change:** nothing. A `ProgressReport` built by hand needs `text`.

### Changed

- **`createDocument` writes numbers with the decimals the schema holds.** `QtyItem`, `PrcItem`, `QtyRef` and `PrcRef`
  hold six decimals and `DescuentoPct`, `RecargoPct`, `TasaComision` and `ValorDR` two. A `quantity`, `unitPrice`,
  `referenceQuantity` or `referencePrice` is now rounded to six, and a `discountPercent`, a `surchargePercent`, the
  `value` of a global adjustment and the `rate` of a commission to two, before any amount is computed from them, so
  the amount of a line is the one of the numbers written. Before, the number went out as given: `0.1 + 0.2` was
  written `0.30000000000000004` and `100 / 3` as `33.333333333333336`, which `DTE_v10.xsd` and `EnvioBOLETA_v11.xsd`
  reject, and with the document the whole envelope. A number with more digits than its type holds (twelve before the
  point for a quantity or a price, three for a percentage, sixteen for an adjustment value) is refused with
  `INVALID_AMOUNT` and the path of the field. `unitPriceDecimals` still writes the price with fixed decimals.
  - **What to change:** nothing to issue. An amount worked out from a number with more decimals than the schema holds
    may differ by a peso or, with a percentage on a large base, by more: `discountPercent: 100 / 3` on 3 000 000 now
    discounts 999 900, the 33.33 % that is written, and not 1 000 000. Pass `amount`, or the exact percentage, to keep
    a figure.
- **A line with a price and no quantity is written with `QtyItem` 1, and so is every line of a dispatch guide.** The
  amount of a priced line was already computed with a quantity of 1, and the line went out with `PrcItem` and no
  `QtyItem`. It now carries the quantity it is computed with, on every type. A dispatch guide (52) gets it on a line
  with no price too, because Formato DTE 2.5 (field 15) marks `QtyItem` as required there. On any other type a line
  with no price gets no quantity of its own.
  - **What to change:** nothing. The XML of a priced line, or of a guide's line, that brought no quantity gains
    `<QtyItem>1</QtyItem>`.
- **Each VAT-affected line of a document that withholds the whole VAT carries additional tax code 15.** A purchase
  invoice (46), and a note with `withholdVat: true`, came out with `ImptoReten` code 15 in the totals and no
  `CodImpAdic` on the lines, while Formato DTE 2.5 (field 117) defines the withheld amount as the rate by the sum of
  the lines that carry the code. When `createDocument` works out totals that withhold the VAT, each line with no
  exempt indicator and no `additionalTaxCodes` of its own now gets `[15]`. A line that brings codes, an empty list
  included, keeps them, and so do the lines of a document whose `totals` the caller gave.
  - **What to change:** nothing if the lines already carried the code. To keep a line without it, give it
    `additionalTaxCodes: []`.
- **`createDocument` refuses an `issuer.siiBranchCode` that is not an integer from 1 to 999999999, and
  `createEnvelope` a `cover.resolutionNumber` that is not an integer from 0 to 999999.** Both throw `INVALID_OPTION`
  with the field. They were written as given, and a 0, a 1.5 or a `NaN` failed the schema at the SII. The books
  already checked both.
  - **What to change:** nothing for valid values. A certification envelope keeps its resolution number 0.
- **An upload is held to the cover of its file.** `uploadEnvelope`, `uploadBook` and `uploadFolioConsumption` send the
  company and the sender in the form, apart from the file, and take them from the call or the client. They now read
  the cover of the file (`RutEmisor`, or `RutEmisorLibro` in a book, and `RutEnvia`) and throw
  `INVALID_OPTION { field: 'companyRut' }` or `{ field: 'senderRut' }` when it names another, before anything is
  sent. A client set up for one company no longer uploads another company's file under the wrong RUT. A file with no
  cover to read is sent as before.
  - **What to change:** pass `companyRut` (and `senderRut`) on the call when the file is not the client's company's.
- **`createDirectoryCapture` goes on from the last capture and never writes over a file.** Its numbers started at 1
  with every adapter, so a run that was resumed, which is a new process, wrote over the first captures of the run
  before it while `index.jsonl` still pointed at them. The adapter now reads the directory once and goes on from the
  highest number its prefix already has there, and creates each file only if no file has its name: a name another
  process took meanwhile is left alone and the next number is used. `prefix` must be made of letters, digits, `_`, `.`
  and `-`, 40 at most, and anything else throws `INVALID_OPTION { field: 'prefix' }` when the adapter is created; it
  went into the file name as given, so one with `../` wrote outside the directory.
  - **What to change:** a `prefix` with other characters, a space included, needs replacing.
- **`findCafFiles`, `findLatestCafFile` and `resolveCafFile` leave out a CAF of the other environment.** A CAF names
  the SII key that signed it (`IDK`: 100 for certification, 300 for production). The three take an `environment`, new
  on the first two, and with it skip a CAF signed by the other environment's key; one of a key that is neither is
  kept. `resolveCafFile` used its `environment` for the registry scope alone, so in a folder that held the CAFs of
  both it could resolve a production CAF for certification, under a scope labelled certification.
  - **What to change:** nothing if each environment has its folder. `resolveCafFile` with `environment` no longer
    returns a CAF of the other one: it returns null when the folder holds no other.
- **`unstable_replenishFolios` annuls only ranges stamped in the last day in production.** Annulling cannot be undone,
  and a range stamped days ago may be one another system of the company holds and did not declare in `cafs`. The
  window stays at 180 days in certification, and the new `annulWithinDays` sets it in either. Annulling in production
  still needs `allowAnnul: true`.
  - **What to change:** pass `annulWithinDays` to reach further back in production.
- **A simulation that is tried again issues with the CAFs it already obtained.** `sendSimulation` asked for the
  folios of every type at each attempt, so an attempt that stamped some types and stopped before the upload left
  those folios stamped and unused, which is what makes the SII ration the next request. The CAFs obtained for the
  simulation are now kept in the state as `simulationCafs`, a new optional field, until an upload is tried with them:
  the next attempt issues with them and asks only for what is missing. Once the upload was tried they are spent, as
  the folios are, and a new attempt asks for new ones. The simulation still never issues with the sets' CAFs.
  `prepareFolios` with `fresh` follows the same rule.
  - **What to change:** nothing. A state saved by an earlier version has no `simulationCafs` and behaves as before.
- **Size:** these changes took `dte-sdk` from 37.27 kB to 37.62 kB, `dte-sdk/node` from 7.09 kB to 7.36 kB and
  `dte-sdk/portal` from 78.51 kB to 78.98 kB, all under their limits.

### Fixed

- **The reason of a stamping block stops at the SII's boilerplate when the page writes it with accents.**
  `portalMessage` of a `stampingBlocked` refusal, and `FolioQuota.portalMessage`, carried "Si necesita más
  información, comuníquese con la Mesa de Ayuda." after the reason: the cut looked for the sentence without accents,
  and the page text has them once its entities are decoded.

## [0.11.0] - 2026-11-14

### Added

- **The printed sample prints the transport area.** `renderPrintedSample` draws a box under the receiver, and under a
  guide's transfer type, with what the document's `Transporte` carries, in the order of Formato DTE 2.5: the plates of
  the vehicle and of the trailer, the carrier's RUT, the driver's name and RUT, the destination's address, commune and
  city, and the departure date and time and the arrival date, one line for each of those four groups. Formato 2.5
  marks every field of the area to be printed (column I, pages 22 to 24) but the destination city, which the sample
  prints when the document has it. A dispatch guide and an invoice that moves goods print the area alike; a field the
  document lacks is left out, a group too wide for its line flows onto the next, and the page grows by the box. Before,
  the sample printed a guide's transfer type and nothing of `Transporte`. `parsePrintableDocuments` reads the area
  into a new `transport` field of `PrintableDocument`, a `PrintableTransport` exported from `dte-sdk/pdf` with every
  field as written, and undefined when the document has no `Transporte`. `dte-sdk/pdf` grows from 10.98 kB to
  11.45 kB, and its size limit from 11 kB to 12 kB.
  - **What to change:** nothing. A sample of a document with `Transporte` now carries the area and is taller by it. A
    `PrintableDocument` built by hand prints the area once it is given `transport`.
- **`softwareProviderRut` on a receipt.** `DocumentInput` and `Header` gain `softwareProviderRut`, the receipt's
  `Encabezado/RUTProvSW`: the RUT of the company that provides the software the receipt is issued with, or the
  issuer's own when the software is its own (Formato de Boletas 4.2, field 30). `createDocument` checks it with
  rut.ts (`INVALID_RUT { field: 'softwareProviderRut' }`), the codec writes it between `Receptor` and `Totales`, where
  `EnvioBOLETA_v11.xsd` declares it, and `fromSiiDocument` reads it back. It is written only when given: the schema
  leaves it optional and nothing here works it out. Only a receipt declares it, so on any other type it throws
  `INVALID_OPTION { field: 'softwareProviderRut' }`.
  - **What to change:** nothing for receipts already issued. To carry the field, pass `softwareProviderRut` on a 39
    or a 41.

### Changed

- **`createDocument` refuses on a receipt (39, 41) what its schema does not declare.** `EnvioBOLETA_v11.xsd` gives a
  receipt a shape of its own, much shorter than the invoice's, and the codec built a receipt from the invoice's shape:
  whatever the input carried was written, and the SII rejected the envelope after the folio was spent. These now throw
  `INVALID_OPTION` with the field in `details.field`: `transport` (`Transporte`), `commissions` (`Comisiones`),
  `withholdVat: true` (`ImptoReten`); every field of `options` but the five a receipt's `IdDoc` declares, which leaves
  out `noDebitReduction` (`IndNoRebaja`), `dispatchType` (`TipoDespacho`), `transferType` (`IndTraslado`),
  `printFormat` (`TpoImpresion`), `grossAmounts` (`MntBruto`), `purchaseTransactionType` (`TpoTranCompra`),
  `saleTransactionType` (`TpoTranVenta`), `paymentTerms` (`FmaPago`), `exportPaymentTerms` (`FmaPagExp`),
  `settlementDate` (`FchCancel`), `settledAmount` (`MntCancel`), `outstandingBalance` (`SaldoInsol`), `payments`
  (`MntPagos`), `paymentAccountType` (`TpoCtaPago`), `paymentAccountNumber` (`NumCtaPago`), `paymentBank` (`BcoPago`),
  `paymentTermsCode` (`TermPagoCdg`), `paymentTermsNote` (`TermPagoGlosa`) and `paymentTermsDays` (`TermPagoDias`); in
  `totals`, `vatRate` (`TasaIVA`), `ownVatAmount` (`IVAProp`), `thirdPartyVatAmount` (`IVATerc`), `withholdings`
  (`ImptoReten`) and `commissions` (`Comisiones`); and on a line, `referenceQuantity` (`QtyRef`), `referenceUnit`
  (`UnmdRef`), `referencePrice` (`PrcRef`), `additionalTaxCodes` (`CodImpAdic`) and an `exemptIndicator` of 3, 4 or 5,
  since a receipt's `IndExe` admits 1, 2 and 6. An empty list is not refused. A receipt keeps the five options,
  `serviceIndicator`, `netAmountsIndicator`, `billingPeriod`, `dueDate` and `paymentMedium`, with its global discounts
  and surcharges, its informative subtotals and its own references.
  - **What to change:** remove those fields from a receipt. A receipt that wrote one of those elements failed the
    schema, so none the SII accepted changes. Two inputs wrote nothing and are refused all the same: `withholdVat: true`
    on a receipt with no VAT to withhold, and a key of `options` that is not one of its fields.
- **A receipt is written in the shape and the order of its own schema.** The receipt's `IdDoc` has `IndMntNeto` right
  after `IndServicio` and `FchVenc` before `MedioPago`; the codec wrote the invoice's order, so a receipt with net
  amounts and a period or a due date, or with a payment medium and a due date, failed the schema. `periodAmount` is now
  written as the receipt's `TotalPeriodo` (Formato de Boletas 4.2, field 37) and read back from it, where it used to be
  written as the invoice's `MontoPeriodo`, which a receipt does not declare. The issuer's `branch` is left out of a
  receipt, whose `Emisor` has no `Sucursal`, as its phone, e-mail, activity code and salesperson already were: the same
  issuer serves an invoice and a receipt. `toSiiDocument` writes nothing else under a receipt, also for a `Document`
  put together by hand. `SiiTotales` gains `TotalPeriodo` and `SiiEncabezado` gains `RUTProvSW`.
  - **What to change:** nothing to issue. Code that reads a receipt's XML or its `SiiDocumento` finds the period's
    total under `TotalPeriodo`, and no `Sucursal`.
- **`options.netAmountsIndicator` is a receipt's alone, and takes 2.** Only the schema of receipts declares
  `IndMntNeto`, with 2 as its one value. `createDocument` refused it on a settlement invoice; it now refuses it on
  every type but 39 and 41, and on a receipt refuses any value but 2, both with `INVALID_OPTION
  { field: 'options.netAmountsIndicator' }`. The codec no longer writes it under any other type. In the types it is
  `2` instead of `number`.
  - **What to change:** remove `netAmountsIndicator` from invoices, notes and guides, where it failed `DTE_v10.xsd`.
    On a receipt whose lines carry net amounts, pass `2`.

### Fixed

- **The printed sample of a receipt shows its line of business.** `parsePrintableDocuments` read the issuer's activity
  from `GiroEmis`, the invoice's tag, and a receipt names it `GiroEmisor`, so `issuer.activity` came back empty for a
  receipt and the sample printed no line of business. It now reads either.
  - **What to change:** nothing.

## [0.10.0] - 2026-11-13

### Added

- **The four transport fields of 2026.** `Transport` gains `trailerLicensePlate` (`PatenteCarro`), `departureDate`
  (`FchSalida`), `departureTime` (`HraSalida`) and `arrivalDate` (`FchLlegada`), the fields Formato DTE 2.5 adds to
  `Transporte` for Res. Ex. 144/2026, in force since November 1, 2026. `createDocument` writes them in the order of
  `DTE_v10.xsd`, the trailer plate after the vehicle's and the dates and time after the destination, and
  `fromSiiDocument` reads them back. Before stamping, the trailer plate is held to 8 characters (`FIELD_TOO_LONG`), the
  dates must be real days from 2003-04-01 to 2050-12-31, given as `YYYY-MM-DD`, `DD-MM-YYYY` or `DD/MM/YYYY`
  (`INVALID_DATE`), and the time `HH:MM:SS` or `HH:MM`, written with its seconds because the schema's `xs:time` asks
  for them (`INVALID_TIME`, a new code). All four are optional on every type, as the schema declares them: Formato 2.5
  marks them mandatory on a dispatch guide, while the resolution makes the departure time optional and lets what is
  unknown when issuing be completed by a later guide. The printed sample does not print the transport area yet.
  - **What to change:** nothing for documents already issued. A dispatch guide, or an invoice that moves goods, passes
    the new fields in `transport`. An exhaustive `switch` on `DteErrorCode` needs the `INVALID_TIME` case.
- **A settlement invoice (43) works out its totals.** `createDocument` now hands the commission lines to
  `calculateTotals`, which takes them in a new `commissions` option. The totals carry the summary of commissions and
  other charges (`Totales/Comisiones`), the net and the exempt value each the sum of its lines, and every value left
  out when zero, and the total is net + exempt + VAT less the three, as Formato DTE 2.5 defines `MntTotal` in field
  124. Before, the summary was only written from totals passed by hand, and the total worked out for a 43 ignored its
  commissions. On a 43 the net, the exempt amount, the VAT and the total keep their sign, so a settlement whose charges
  reach or exceed what it settles totals zero or less, and negative lines are totalled instead of dropped:
  `DTE_v10.xsd` declares those amounts, and the `MNT` of the stamp, as signed values under `Liquidacion`. A
  non-billable line of a 43 stays out of its totals, because `Liquidacion` has no `MontoNF`. The VAT of the summary is
  the VAT rate by the summary's net value, rounded once, which is what the SII checks on a settlement invoice
  (validation 38 of its "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328"); it can be a peso off the sum of the
  lines' VAT, which the Formato gives for field 123, and it is that sum when a line states its `vatValue`. The same
  applies to the commission lines of a purchase invoice (46) and of the notes that correct one.
  - **What to change:** nothing for a 43 issued with `totals` passed by hand: they are still written as given. A 43
    issued without `totals` now carries `Totales/Comisiones` and a `MntTotal` with the commissions taken off, where it
    used to carry net + VAT + exempt: drop any correction applied afterwards. A purchase invoice or a note with
    commission lines and no `totals` changes the same way.

### Changed

- **`createDocument` refuses an `options.transferType` outside 1 to 9.** Res. Ex. 144/2026 names three more transfer
  types, a transfer of more than one day as a sale or not and an outsourced transfer, but `DTE_v10.xsd` admits only 1 to
  9 in `IndTraslado`, and a document that carries another value fails it. `TRANSFER_TYPES` keeps them out until the
  schema admits them, and any other value now throws `INVALID_OPTION { field: 'options.transferType' }` before
  stamping, where it used to be written as given.
  - **What to change:** nothing in TypeScript, where `TransferType` already allowed only 1 to 9. A JavaScript caller
    that passed another value, a number written as text included, gets the error.
- **Commission lines are written the way the schema requires them.** `DTE_v10.xsd` asks every line of `Comisiones` for
  `ValComNeto` and `ValComExe`, and a line that brought only one of them was written without the other, which fails
  the schema. `createDocument` now writes the missing one as zero, refuses a line with neither (`MISSING_FIELD
  { field: 'commissions[i].netValue' }`), and refuses values that are not finite numbers (`INVALID_AMOUNT`) and more
  than the 20 lines the schema admits (`INVALID_OPTION { field: 'commissions' }`). A line without `vatValue` now
  carries its `ValComIVA`: its net value by the VAT rate, rounded half away from zero, and left out when that is zero.
  In the types, `netValue` and `exemptValue` are required numbers on `CommissionLine` and on `SiiComisiones`, and stay
  optional on `CommissionLineInput`.
  - **What to change:** a line that must carry no VAT passes `vatValue: 0`. If you pass `totals` by hand for a 43, the
    lines can now carry a `ValComIVA` you did not write: check that `totals.commissions.vatValue` is the VAT rate by
    `totals.commissions.netValue`, or drop `totals` and let `createDocument` work them out. Code that builds a
    `Document` or a `SiiDocumento` by hand gives every commission line both values.
- **`createDocument` refuses on a settlement invoice (43) what its root does not declare.** `DTE_v10.xsd` gives a 43 a
  root of its own, `Liquidacion`, which declares less than `Documento`, and the codec wrote under it whatever the input
  carried, so the SII rejected the document after its folio was spent. These now throw `INVALID_OPTION` with the field
  in `details.field`: `transport` (`Transporte`), `globalAdjustments` (`DscRcgGlobal`), a line's `discountPercent` or
  `surchargePercent` (`DescuentoPct`, `RecargoPct` and their amounts), a reference's `otherRut` (`RUTOtr`),
  `totals.nonBillableAmount` (`MontoNF`) and the options `noDebitReduction` (`IndNoRebaja`), `dispatchType`
  (`TipoDespacho`), `transferType` (`IndTraslado`), `printFormat` (`TpoImpresion`), `exportPaymentTerms`
  (`FmaPagExp`) and `netAmountsIndicator` (`IndMntNeto`). The receiver of a 43 needs its `businessActivity`
  (`GiroRecep`, `MISSING_FIELD`), and a 43 with more than 60 lines is refused (`INVALID_OPTION { field: 'items' }`).
  Commissions stay optional, as the schema declares them.
  - **What to change:** remove those fields from a 43, and give its receiver a `businessActivity`. A discount on a
    settled line goes into the line's `amount`.
- **`settledDocumentType` is refused on every type but the 43.** Only a line of `Liquidacion` declares `TpoDocLiq`;
  on an invoice, a note, a guide or a receipt it failed the schema. It now throws `INVALID_OPTION
  { field: 'items[i].settledDocumentType' }`.
  - **What to change:** pass `settledDocumentType` only on the lines of a 43.

### Fixed

- **`verifyReceivedDocuments` reads a negative total.** `MntTotal` and the `MNT` of the stamp were read as runs of
  digits, so a settlement invoice whose charges exceed what it settles came back with `totalAmount: null`, a
  `totalAmount` mismatch in its stamp and `status: 'invalid'`. Both are now read with their sign.
  - **What to change:** nothing.

## [0.9.1] - 2026-11-13

### Fixed

- **The published types compile without `@types/node-forge`.** The declarations of `crypto/rsa` and `crypto/x509`,
  which `dte-sdk`, `dte-sdk/node` and `dte-sdk/portal` reach, began with `import forge from 'node-forge'`, a package
  that ships no types of its own: a consumer on `strict` with `skipLibCheck: false` got TS7016, "Could not find a
  declaration file for module 'node-forge'", unless they installed `@types/node-forge` themselves. The three internal
  helpers whose signatures named it are now left out of the declarations, so no declaration file imports `node-forge`,
  and a test fails if one names a module that ships no types of its own. No exported name, signature or runtime code
  changes.
  - **What to change:** nothing. A project that added `@types/node-forge` only for this can drop it.

### Security

- **The runtime dependencies move past their published advisories.** `node-forge` goes from 1.4.2 to 1.4.3,
  `fast-xml-parser` from 5.11.2 to 5.12.0 and `rut.ts` from 5.0.0 to 5.1.2, still pinned to exact versions. Because
  they are exact, an app that installs 0.9.0 or older gets the affected versions until it upgrades, unless it sets
  `overrides` itself.
  - `node-forge` 1.4.3 fixes four moderate advisories: Ed25519 verification accepting small-order public keys
    ([GHSA-6889-vf6x-f3g5](https://github.com/advisories/GHSA-6889-vf6x-f3g5)), two crashes of its TLS client
    ([GHSA-w4xr-hqv8-ch44](https://github.com/advisories/GHSA-w4xr-hqv8-ch44),
    [GHSA-j8rw-jp99-435v](https://github.com/advisories/GHSA-j8rw-jp99-435v)) and a ReDoS in `forge.http`
    ([GHSA-6cv4-p8m7-4r25](https://github.com/advisories/GHSA-6cv4-p8m7-4r25)). dte-sdk calls none of them: it uses
    node-forge for PKCS#12, X.509, RSA and digests, and sends its requests through `fetch` or `node:https`. The release
    also enforces name constraints in `verifyCertificateChain`, which dte-sdk does not call either.
  - `fast-xml-parser` 5.12.0 fixes a low advisory, quadratic CPU time on an unterminated stop-node tag
    ([GHSA-474x-hrwr-fgx4](https://github.com/advisories/GHSA-474x-hrwr-fgx4)). dte-sdk sets no stop nodes. The other
    change, the offsets of `captureMetaData` on CRLF input, is an option dte-sdk does not set.
  - `rut.ts` 5.1.2 reads options only from the object passed, not from its prototype, and only `incremental: true`
    turns its incremental mode on. dte-sdk passes object literals and never asks for incremental mode, so every RUT
    reads and prints as before.
  - **What to change:** nothing. The dependencies stay external, so the package's own code is the same as in 0.9.0.

## [0.9.0] - 2026-11-12

### Added

- **Keeping folios stocked, unstable.** `unstable_replenishFolios(portal, { type, minimum, quantity, cafs,
  lastIssuedFolio, … })` in `dte-sdk/portal` is one call that asks the SII for folios only when the usable ones fall
  below `minimum`, in the order that does not make a block worse: ranges already authorized that nobody holds are
  downloaded again without spending quota, what is still missing is requested in batches within the quota, and unused
  folios are annulled as a last resort, in certification only unless `allowAnnul` says otherwise. Annulling never
  touches a CAF held or a range the run downloaded, runs only when the SII counts more unused folios than the ones in
  hand, and reaches only ranges stamped in the last 180 days. A run that ends short sets `coolUntil`, 15 minutes ahead
  after a refusal and an hour after a session limit or a firewall block. A request the SII may have granted without
  handing it over is settled in the same run by reading the listing again, and every request goes out a second after
  the one before. It stores nothing: the caller keeps the CAFs, in `onObtained` while the portal lock is still held,
  and passes `coolUntil` and `knownAnnulled` back. It is unstable because it has not run against the SII yet, in
  either environment: its shape may change in any release, and once it has run it becomes `replenishFolios`.
- **`planFolioReplenishment`**, the decision alone and with no I/O: `none`, `coolDown` or `replenish`, with `usable`,
  `expiredFolios` and a `reason` that is the cause, `expired` when the folios lost to expiry would have reached the
  minimum and otherwise `low` or `exhausted`.
- **`FolioQuota.portalMessage`**: `queryFolioQuota` hands over what the SII wrote when it blocks stamping, which it
  kept to itself.
  - **What to change:** nothing, unless a test compares a blocked quota whole: it has one more field.
- **`listReobtainableRanges` in `FolioFlowFailure['operation']`**, for a listing of ranges to download again that
  stops a flow.
  - **What to change:** an exhaustive `switch` on `operation` needs the case.

### Fixed

- **`requestCaf` keeps the CAF when the pause after it is cut short.** Each request is followed by a pause of a
  second, and a pause that failed, with the caller's abort for one, replaced the outcome of the request: the CAF the
  SII had just delivered was lost, or the refusal it had stated came back as `REQUEST_ABORTED`. The pause now takes
  nothing with it, in `requestCaf`, `requestCafExact` and `requestCafInBatches`; the next request meets the abort.

## [0.8.0] - 2026-11-11

### Changed

- **`receiverAnswer` reads a document paid in cash.** The SII registers `PAG` ("DTE Pagado al Contado") on a document
  issued as paid in cash as it receives it, and the registry then refuses any event on it, acceptance, claim or goods
  received, with code 27. `receiverAnswer` read `PAG` as changing nothing, so such a document read as `pending` with
  eight days to claim, and as `tacitlyAccepted` after them, inviting an answer the SII refuses. It now answers the new
  `paidInCash`, with `claimDeadline` null since nothing can be claimed; an annulment, a claim or an acceptance the
  registry holds still comes first. `receiverStatus` reads a last `PAG` as `paidInCash` too, where it said `unknown`.
  - **What to change:** `ReceiverAnswer` and `ReceiverStatus` gain `paidInCash`: an exhaustive `switch` on either
    needs the case. A caller that offers registry actions offers none on it, and one that shows `claimDeadline` meets
    null for it.
  - **Not covered yet:** the SII refuses a document issued as free (`Sin costo`) with the same code, but no events
    listing of one has been seen, so whether it carries `PAG` is not known; until then it reads as before.

### Added

- **Code 27 in `CLAIM_RESPONSE_CODES`**: "No se puede registrar un evento de un DTE pagado al contado o gratuito",
  the registry refusing an event on a document paid in cash or free, as production answered an acceptance on
  2026-11-11. `claimResponseMessage(27)` said "Código de respuesta desconocido: 27".

## [0.7.0] - 2026-11-10

### Changed

- **`requestCafInBatches` says why a later trip was refused.** Any refusal of the second trip or a later one, but
  `stampingUncertain`, came back as `quotaCapReached`, so a range the SII authorized without handing its CAF over
  (`rangeAlreadyAuthorized`) read as the quota running out, and so did a refusal of the company, the option or the
  person. A refusal now comes back with its own kind and `portalMessage`, as on the first trip. Only one folio over the
  maximum (`quotaExceeded`), after a grant, still reads as `quotaCapReached`: the SII has no more to give in that pass.
  - **What to change:** a caller that read `quotaCapReached` as "stop asking" for every short batch now meets the
    other kinds after a grant too; `rangeAlreadyAuthorized` means the range can be downloaded again with
    `listReobtainableRanges` and `reobtainCaf`.
  - **The certification's `prepareFolios`** follows from it: a later refusal that is not rationing (the company, the
    option) no longer leads it to annul folios, and a block on the person is first lifted by re-obtaining, as on the
    first trip.
- **`findCafFiles` can include expired CAFs, and says which are.** With `includeExpired: true` it also lists the files
  whose CAF has expired, so a caller can say why a file is not used; `CafFile` gains `expired`, true for those and
  false otherwise. `findLatestCafFile` and `resolveCafFile` never take an expired one, whatever the option says.
  - **What to change:** `CafFile` gains `expired` as a required field; a literal built by hand, as in a test double,
    needs `expired: false`.
- **`FolioStats.ranges` say which file and environment each count is for.** A registry keeps one entry per CAF file,
  by its range, environment and `cafFingerprint`, but the stats gave only the range, so two files of one range, or one
  range in both environments, could not be told apart. Each range now carries `environment` and `cafFingerprint`, null
  when its scope has none.
  - **What to change:** a `FolioRegistry` of one's own returns `stats` with both fields in each range.
- **`receiverAnswer` reads the `codResp` of the events query.** It took the events alone, so a query that failed (the
  SII's internal error, a company that may not consult the document, a wrong folio) gave no events and read as
  `pending`, and past the eight days as `tacitlyAccepted`: a document read as accepted by law because the SII did not
  answer. It now also takes the whole result of `listClaimEvents`; with no events and a `codResp` other than 15, 16 or
  18, the codes that list events or say there are none, the answer is the new `unknown`, as `receiverStatus` already
  reads it. Events, when the SII sent some, speak whatever the code.
  - **What to change:** pass the result of `listClaimEvents` whole rather than its `events`, which still works but
    cannot tell a failed query. `ReceiverAnswer` gains `unknown`: an exhaustive `switch` on it needs the case.
- **Size:** these changes took `dte-sdk` from 33.87 kB to 34.36 kB, over its 34 kB limit, which went to 36 kB.
  `dte-sdk/node` went to 7.09 kB, `dte-sdk/portal` to 74.90 kB and `dte-sdk/pdf` to 10.93 kB, under their limits.

### Added

- **`cafEnvironment(keyId)`**, from the root: the environment of the SII key a CAF names in its `IDK`,
  `certification` for 100 and `production` for 300, null for another. `verifyCafSignature` and
  `verifyReceivedDocuments` already read it; it was not exported.
- **`cafFileScope(file, environment)`**, in `dte-sdk/node`: the registry scope of a CAF file (its company, type and
  range, the environment, and the `cafFingerprint` of its text), the one `resolveCafFile` builds and returns. Anything
  with a CAF's text and the CAF parsed from it, such as the portal's `ObtainedCaf`, has one too, but it is the saved
  file's scope only when given the text the file holds: an app that rewrites a downloaded CAF before saving it, its
  declaration say, takes the scope from the text it saved.

### Fixed

- **The "flow stopped" warning no longer logs what a page said.** Since 0.6.0 a folio flow that keeps what it holds
  logs the error that stopped it, as `sii portal flow stopped, keeping what it holds`, with every detail spread and
  redacted. Redaction hides keys and tokens, but a page's text (`portalMessage`, `body`) and the `url` it came from can
  name the company and its RUT, and they reached the log. The warning now leaves those three out; the rest of the
  details, the step's `operation`, `flow`, `code` and `stoppedAt` are logged as before. The thrown errors keep them.
- **`annulFolios` reports a range answered folio by folio in as few pieces as its answers allow, and leaves alone a
  range `knownAnnulled` covers in pieces.** When the SII refused a whole range and the walk went folio by folio, each
  folio came back as its own entry and its own key, even when every folio got the same answer, as a step retried after
  its answer was lost does ("ya fue anulado" for each folio the first try annulled). Folios next to each other with the
  same answer are now one entry and one key in `annulled`, `rejected` and `knownAnnulled`, and a walk cut short at one
  folio (a block, an expired session) still returns the folios answered before it, with `failure`. A listed range is
  skipped when the keys of `knownAnnulled` cover all its folios, in one key or several, where only its exact key was.
  - **What to change:** nothing for a caller that reads keys as spans of folios; one that compared them with the
    listing's ranges one to one reads them as spans now.
- **`findCafFiles` reads each file in the encoding its XML declaration names.** It read every file as UTF-8, while the
  SII writes ISO-8859-1: a CAF saved as the SII served it, with an Ñ or an accent in the company's name, was read with
  replacement characters in `RS`, and every stamp made with its `<CAF>` block failed the SII's check. A file that
  declares ISO-8859-1 is now read as such, and one that declares UTF-8, or no encoding, as strict UTF-8; a file whose
  bytes are not the encoding it names, or that names another one, is skipped rather than misread. A UTF-8 byte order
  mark is dropped. `findLatestCafFile` and `resolveCafFile` follow.
  - **What to change:** a file with no declaration and ISO-8859-1 bytes is no longer found; declare its encoding, as
    the SII's file does, or save it as UTF-8.
  - **The registry scope of some files moves.** `cafFingerprint` hashes the text as read, so the scope
    `resolveCafFile` returns changes for a file saved with a UTF-8 byte order mark (the mark is no longer in the text)
    and for one declared ISO-8859-1 with bytes above 0x7F (read as Latin-1 now, where they were replacement
    characters). A folio registry entry kept under the old fingerprint no longer matches the file, and
    `resolveCafFile` would read its whole range as free, folios already used included. Before issuing from such a
    file again, move its entry to the new scope (`cafFileScope` of the file as now read), or re-save the file without
    the mark, or as UTF-8, and move the entry then. A file in plain UTF-8, or ASCII, keeps its fingerprint.
- **An empty `FRMA` is a CAF whose signature fails, not a CAF that is not one.** `verifyCafSignature` threw
  `CAF_INVALID` for a CAF whose `FRMA` was empty, as for one with no `FRMA` at all; it now answers `invalid`, whatever
  the CAF's `IDK`, as it does for an `FRMA` that is not base64. In `verifyReceivedDocuments` such a CAF used to be no
  CAF, and the stamp, left without its key, failed too: the CAF is now found and fails its SII signature, and the stamp
  is checked with the CAF's key like any other.
- **`parseCaf` checks that the CAF's private key is the pair of its public key.** It checked that `RSASK` was a PEM
  private key, but not that it was the pair of the `RSAPK` the SII signed in the `DA`, as dte-sdk already checks a
  certificate's key: a CAF with another key parsed, and every stamp signed with it failed the SII's check. A CAF whose
  keys are not a pair now throws `CAF_INVALID` with the reason `RSASK is not the pair of RSAPK`. The keys are compared
  as numbers, so a modulus wrapped over lines or with a leading zero byte still pairs.
  - **What to change:** nothing for a CAF the SII issued. The portal's flows parse the CAF they download, so a CAF
    whose keys are not a pair reaches them as `CAF_INVALID`, as a malformed one does.
- **`parseCaf` reads character references as the DOM does.** Its fields came from a parser that kept numeric
  character references as written, while `verifyCafSignature` and the SII read the same CAF through a DOM that decodes
  them: a CAF whose writer turned an Ñ into `&#209;` read `RS` with the reference in it, and one with a reference in
  `RE` or `TD` failed to parse. `parseCaf` now decodes `&#…;` and `&#x…;` as the DOM does, leaves a reference to a
  character XML does not allow as written, and expands no other entity. The `<CAF>` block it keeps for the TED is still
  the text as the SII issued it.
- **XML nested thousands of levels deep is `XML_PARSE_FAILED`, not a stack overflow.** `verifyReceivedDocuments` threw a
  `RangeError` for a file of a few thousand nested elements, since what reads a DOM walks it recursively. Every DOM
  dte-sdk parses (received documents, signatures, CAFs, the SII's answers) now refuses elements nested deeper than 100
  levels with `XML_PARSE_FAILED`, before anything walks them; no document the SII or an issuer writes comes close.
- **A cached session is checked on the client's own environment.** `openPortalSession`, and the check of a saved
  session before the GWT portals and the receipts' certification, read the company page `ad_empresa1` of the
  certification host whatever the client's environment, so a production client depended on maullin being up. They now
  read the page of the client's environment; one session still serves both.
- **`reobtainCaf` logs in on demand.** It posted the range with whatever session it found in the cache, so a session
  that had expired since `listReobtainableRanges` got the login page back, which read as the SII refusing the download
  (`SII_PORTAL_REJECTED` with `reobtainDownloadMissing`). It now enters the procedure first, as
  `listReobtainableRanges` does, logging in on demand and passing the representation screen, and a login page in
  answer to the range or to the file is `SII_PORTAL_SESSION_EXPIRED`, in `reobtainFolios` too. A page that states a
  refusal at the entry throws `SII_PORTAL_REJECTED`, and any other page `SII_PORTAL_UNEXPECTED_PAGE`, before anything
  is posted.
  - **What to change:** `reobtainCaf` makes one `GET` more, of `rf_reobtencion1_folios`. A caller that took
    `reobtainDownloadMissing` or `reobtainCafMissing` for an expired session now gets `SII_PORTAL_SESSION_EXPIRED`;
    `reobtainFolios` ends its walk on it, with the CAFs already in hand and `failure`, or throws it with none, where it
    used to skip the range as refused.

## [0.6.0] - 2026-11-10

### Changed

- **`annulFolios` returns what the SII already annulled when a later step fails.** The tally of a call lived only until
  the end of the walk, so a later pass's listing or a later range that failed with anything the step retries could not
  absorb (an expired session, a block, the caller's abort, a page it could not read, a refused listing) threw it away:
  folios already annulled, which cannot be undone, never reached `annulled` or `knownAnnulled`, and the next run posted
  their annulment again only to hear "ya fue anulado". Once the SII has answered for some folios (a range that never got
  through, recorded as `transport`, is no answer), such a `DteError` now ends the walk with what was done until then and
  the new field `failure: { code, operation }`, where `operation` is `listFolioRanges` or `annulFolios`. Only the code
  is kept, with the kind of refusal in `rejection` when the SII refused a later listing; the original error goes whole
  to the client's logger. Before any answer it still throws, and anything that is not a `DteError` still throws as a
  bug. `failure` is null on a walk that finishes.
  - **What to change:** `AnnulmentResult` gains `failure` as a required field. Persist `knownAnnulled` whether `failure`
    is set or not; a literal built by hand, as in a test double, needs `failure: null`. `FolioFlowFailure['operation']`
    now names every step a folio flow can stop at: `queryFolioQuota`, `requestCaf`, `reobtainCaf`, `listFolioRanges`
    and `annulFolios`. `FolioFlowFailure` gains an optional `rejection`, set only when `code` is
    `SII_PORTAL_REJECTED`.
  - **The certification's `prepareFolios`** keeps what such an annulment annulled in `annulledRanges` and then ends the
    step with the failure's code, with `type`, `operation: 'annulFolios'`, `step` and, for a refusal, `rejection`, as
    a cut-short request or re-obtaining does. It used to count it as none and end with `FOLIO_OUT_OF_RANGE`, which
    read a network failure as rationing. An annulment that throws before the SII answers still counts as none.
- **`reobtainFolios` returns the CAFs it already downloaded when a later download fails.** A download that failed
  with anything but a refusal threw out of the walk and the CAFs earlier downloads had brought were lost; nothing was
  spent, but they had to be downloaded again. Once a CAF is in hand such a `DteError` now ends the walk with
  `complete: false`, the CAFs, their ranges, the failure's message in `reason` and the new field
  `failure: { code, operation: 'reobtainCaf' }`. With no CAF in hand it still throws, and anything that is not a
  `DteError` still throws as a bug. A refused download is logged and skipped, as before.
  - **What to change:** `ReobtainResult` gains `failure` as a required field, null everywhere else; a literal built by
    hand needs `failure: null`.
  - **The certification's `prepareFolios`** keeps what such a walk brought by the rule it already applies to a short
    one, and then throws the failure's code with `type`, `operation: 'reobtainFolios'` and `step`, as it threw that
    code before.
- **`requestCafExact` keeps the memory of what it annulled when a later step fails.** With `allowAnnul`, a
  `DteError` that cut the annulment short, or one of the request asked once more after it, threw out of the flow and
  `knownAnnulled` was lost with the folios just annulled. Once the SII has answered the annulment, such a failure now
  ends the flow with `complete: false`, `rejection: null`, the first request's quota, `knownAnnulled` with what was
  annulled, and `failure`: the annulment's (`listFolioRanges` or `annulFolios`) or the request's (`requestCaf`). A
  listing the SII refuses during the annulment keeps its kind in `failure.rejection`, since `rejection` speaks of the
  request. A cut-short annulment is not followed by another request. Before the annulment's first answer it still throws, and
  anything that is not a `DteError` still throws as a bug.
  - **What to change:** `failure` was always null on `requestCafExact`; read it as on `requestCafInBatches`, and
    persist `knownAnnulled` whether it is set or not. The type does not change.
- **Size:** these changes and the logging below took `dte-sdk/portal` from 73.95 kB to 74.33 kB, over its 74 kB limit,
  which went to 76 kB.

### Fixed

- **A folio flow cut short logs the error it keeps only the code of.** Since 0.5.0 a batch cut short returns
  `failure: { code, operation }`, and the certification's `prepareFolios` rebuilt the error from that code alone, so the
  original's `reason` (`ECONNRESET`, a timeout), `httpStatus`, `attempts` and the rest reached neither the thrown error
  nor the `CERT_ERROR` event. Every flow that turns a failure into data (`requestCafInBatches`, `requestCafExact`,
  `reobtainFolios`, `annulFolios`) now logs the original first through the client's logger, as a warning
  `sii portal flow stopped, keeping what it holds` with the error's details (their `operation` names the step that
  failed), `flow` with the flow's name, its `code` and `stoppedAt`. Every text detail goes through `redactText` first,
  so a token, an `RSASK` or a session cookie reaches the log as `[redacted]`.
- **`portalMessage` no longer carries a secret a page showed.** The portal's message was the visible text of the page,
  read without redaction everywhere but on a block page, while `body` beside it was redacted: an `RSASK` or a token in
  a page's text reached the error's `portalMessage`, and from this release the log, as written. The page is now
  redacted before its text is read, on every error and result that carries `portalMessage`; redacting the text
  afterwards would miss an `RSASK`, whose tags the text no longer has.

## [0.5.0] - 2026-11-09

### Changed

- **`requestCafInBatches` returns the CAFs it already holds when a later trip fails, in a result callers have not seen
  before.** `FolioFlowResult` returned refusals as data so that CAFs already obtained reach the caller, but anything
  else on the second trip or a later one (a transport failure, a timeout, an expired session, a block, `CAF_INVALID`,
  the caller's abort) threw out of the flow, and the CAFs earlier trips had brought, each a range the SII had granted
  and its private key, were lost: only `listReobtainableRanges` and `reobtainCaf` could find them again. Once a CAF is
  in hand such a `DteError` now ends the flow with `complete: false`, the CAFs, `granted` so far, the last quota seen,
  `rejection: null` and the new field `failure: { code, operation }`, where `operation` is `queryFolioQuota` or
  `requestCaf`; a failed `requestCaf` may have been granted all the same, and `listReobtainableRanges` says whether it
  was. Only the code is kept, since the error's details may carry what a page said. With no CAF in hand it still
  throws, the caller's abort included, as `reobtainFolios` does, and anything that is not a `DteError` still throws as
  a bug. `failure` is null everywhere else, `requestCafExact` included: it holds no CAF when it asks a second time.
  `FolioFlowFailure` is exported from `dte-sdk/portal`.
  - **What to change:** until now a result with `complete: false` always carried a `rejection`. A caller that explains
    a short result by `rejection` alone must also read `failure`, or it records a batch cut short as a smaller grant.
    `FolioFlowResult` and `RequestCafExactResult` gain `failure` as a required field, so a literal built by hand, as in
    a test double, needs `failure: null`.
  - **`quantity` is checked before anything goes out.** It must be a whole number of at least 1, or the call throws
    `INVALID_OPTION` with `field: 'quantity'`. Before, `0` or less came back complete with no CAF, and a fraction was met
    only by a later trip, where it would now read as a `failure` with CAFs in hand.
  - **The certification's `prepareFolios`** keeps those CAFs in the state and then throws the failure's code, with
    `type`, `operation` and `step`, the code it threw before this change, instead of `FOLIO_OUT_OF_RANGE`.
  - **Size:** `dte-sdk/portal` went from 73.88 kB to 73.95 kB, under its 74 kB limit.

### Fixed

- **`createDirectoryFolioRegistry` writes its ledger for the owner only.** It created `dir` and `folios.json` with the
  default modes, so with the usual umask other users of the machine could read the companies' RUTs, their track ids and
  what callers keep in `extra`, and it saved through a temp file of fixed name, `folios.json.tmp`, opened without
  `O_EXCL`, so whatever sat at that name, a symlink included, was written through. It now saves as
  `createDirectoryTokenCache` does: `dir` is created for the owner only (0700), while one that exists keeps its
  permissions, and each save writes a temp file of its own, created exclusively and readable by the owner only (0600),
  renames it over `folios.json` and removes it when the write or the rename fails. A `folios.json` written before
  becomes owner-only on its next save. On Windows, where files have no such mode, the permissions of `dir` decide.
  `dte-sdk/node` went from 6.39 kB to 6.41 kB; the other entries did not change.

## [0.4.0] - 2026-11-09

### Added

- **The verification of received documents.** `verifyReceivedDocuments(xml, { environment?, siiKeys? })` takes a `DTE`,
  `EnvioDTE` or `EnvioBOLETA` as a supplier sent it and checks the envelope's own signature and, for each document: its
  XMLDSig signature; its TED, whose `FRMT` must verify with the key of the CAF the TED carries and whose `DD` must agree
  with the header (issuer, type, folio, date, receiver and total); that CAF against the document (issuer, type, folio
  inside the range); and the SII's signature over the CAF (`FRMA`) with the SII key of its `IDK`, accepting only the key
  of `environment` (production by default): a certification CAF is `invalid` in production, with the mismatch
  `environment`. Each check is data, and each document and the whole input get a `status` of `valid`, `invalid` or
  `unchecked`, the last for a CAF whose `IDK` has no known key. A document signed before it went into the envelope, with
  other namespaces in scope, is checked where it sits and, failing that, on its own, and each document is read from its
  element in the parsed input, never from a cut of the text, so what is checked is the element the envelope's signature
  covers and what is reported; `xml` is that element written out, which reads back and verifies the same but is not the
  input byte for byte, so an archive keeps the input's own bytes. The stamp is read from its elements alone: the `DD`
  and the `DA` are written from the elements whose fields are compared, flattened, with their texts escaped the SII's
  way or with only `&`, `<` and `>` escaped, and a stamp is read only when its structure leaves no doubt (one plain
  `TED` holding a `DD` and then an `FRMT`, one `CAF` with one `DA` and one `FRMA` in the `DD`); anything else is a
  failed check. Malformed input throws `XML_PARSE_FAILED` or `ENVELOPE_EMPTY`, and so do a DOCTYPE, a prefixed `DTE` or
  `Documento`, and an envelope with other than one `SetDTE`. Not checked: whose certificate signed, and whether the CAF
  had expired.
- **The SII's CAF keys.** `SII_CAF_KEYS` gives the 512-bit keys 100 (certification) and 300 (production) with which the
  SII signs every CAF, from the SII's certificates as CryptoSys and LibreDTE publish them, the same bytes in both, and
  `verifyCafSignature(cafXml, { environment?, siiKeys? })` checks the `FRMA` of one CAF, by the same rule for the
  environment. It reads no DOCTYPE, as `verifyReceivedDocuments` reads none, and throws `CAF_INVALID` for one. The tests
  sign test CAFs with a test SII key pair (`npm run fixtures:sii`); the two keys met real CAFs only in a check by hand,
  outside the tests: the CAF of the example the SII publishes for key 100, production CAFs of real documents for key 300.
- **The claim registry's document types at runtime.** `CLAIM_DOCUMENT_TYPES` (33, 34 and 43) and the guard
  `isClaimDocumentType` come from `dte-sdk`, so documents can be filtered by them; `ClaimDocumentType` is derived from
  the list and stays exported.
- `dte-sdk` went from 31.54 kB to 33.87 kB, over its 32 kB limit, which went to 34 kB, and `dte-sdk/portal` from 73.82 kB
  to 73.88 kB.

### Fixed

- **`verifyEnveloped` checks only the signature it computes.** It took the first `Reference` and the first `DigestValue`
  of `SignedInfo` and did not read the algorithms. A `SignedInfo` with more than one `Reference`, a `DigestValue`
  outside the one `Reference`, a digest other than SHA-1 or a transform other than enveloped-signature or C14N 1.0 now
  fails `digestValid`, with `referenceId` null when there is more than one `Reference`; a canonicalization other than
  C14N 1.0 or a signature method other than RSA-SHA1 fails `signatureValid`, so a signature declaring exclusive C14N no
  longer verifies. `verifyDocumentSignature`, `verifyEnvelopeSignature` and the books' `verify*Signature` share it; the
  signatures dte-sdk makes pass as before.
- **`parseCaf` keeps only the CAF it reads.** It cut the `<CAF>` block every TED carries from the text with a pattern,
  while its fields came from the parsed file, which reads no markup inside comments, instructions, CDATA or attribute
  values, so a copy of a CAF written in one of them before the real one became the block kept, unlike the CAF
  `verifyCafSignature` checks. The text must now hold one `<CAF` and one `</CAF`, and a DOCTYPE is refused; both throw `CAF_INVALID`. A CAF
  as the SII issues it reads as before.

## [0.3.0] - 2026-11-08

### Added

- **The activity verification, unstable.** `unstable_fetchActivityVerification(portal, { companyRut? })` in
  `dte-sdk/portal` reads the SII's "Consulta estado de verificación y acreditación", the verification the SII requires
  before a company issues documents with VAT. It gives the company's `requests` (number, kind, reason, preliminary and
  final result, status code and description, request date and accreditation deadline as `YYYY-MM-DD`, procedure status
  and whether a certificate exists) and the SII's `messages`, each saying whether it blocks. Officials, comments and the
  address never come out, and there is no `raw`. The SII's own page shows whoever logged in; this sends the company's
  RUT, and a request of another RUT throws `SII_PORTAL_UNEXPECTED_PAGE` with `step: 'otherTaxpayer'`. An SII error code
  throws the new rejection `activityVerificationRefused`. It is unstable because it was read once against the real SII,
  on 2026-11-08, for a pending verification: its shape may change in any release, a patch included, and it becomes
  `fetchActivityVerification` once an approved verification has been read.
- **The documents that accredit an activity.** `listAccreditationDocuments(portal)` gives the SII's catalog from the
  same app: `category` (`general` or `specific`), `code` and `description`, with codes that repeat across categories.
- Both read production whatever the client's environment, because the app exists only there. `dte-sdk/portal` went
  from 72.99 kB to 73.82 kB, under its 74 kB limit.

## [0.2.0] - 2026-11-08

### Added

- **A catalog of the register's document codes and the statuses of each operation.** `REGISTER_DOCUMENT_CODES` lists the
  49 codes of the purchase and sales register in `dte-sdk/portal`, and `registerDocumentCode(code)` finds one or gives
  `undefined`. Each entry has the SII label, the sides where it appears (`operations`), whether it is a DTE
  (`electronic`), whether it reaches the register (`inRegister`, false for dispatch guides 50 and 52), its `sign` in the
  totals (-1 for credit notes and decreases), whether the register lists it document by document (`perDocument`) and
  whether the buyer withholds the VAT (`buyerWithholdsVat`: 29, 45 and 46). Guides outside the register, the sign and
  the 906 summary-only flag are inferred where the SII does not state them, and the JSDoc says so.
  `REGISTER_ACCOUNTING_STATUSES` gives the statuses each side can hold: all four for purchases, only `registered` for
  sales. Nothing that exists changed. `dte-sdk/portal` went from 72.28 kB to 72.99 kB, under its 74 kB limit.

## [0.1.0] - 2026-11-07

### Added

- **The receiver's answer with the eight-day rule.** `receiverAnswer(events, receivedAt, today)` is a pure helper over
  the events of `listClaimEvents`, the `receivedAt` of `queryReceptionDate` (or null) and today in Chile. It gives the
  answer, `annulled` (`NCA`), `claimed` (`RCD`, `RFP`, `RFT`), `accepted` (`ACD`), `tacitlyAccepted` (past the eight
  calendar days of Ley 19.983 with none of those), `goodsReceived` (`ERM`) or `pending`, in that order of precedence,
  and `claimDeadline`, the reception day plus eight. `PAG` ("DTE Pagado al Contado", which the SII registers itself) is
  in `CLAIM_EVENT_CODES`; it and `ENC` change nothing. `receiverStatus` is unchanged.
- **The public registry of authorized issuers.** `queryAuthorizedIssuer(sii, { rut })` asks `ee_empresa_rut` on
  maullin or palena, with no certificate and no session, and returns the business name, the resolution of the
  environment (`resolutionNumber`, `resolutionDate`: the `NroResol` and `FchResol` of the cover, number 0 in
  certification), the regional office and each document type with the days it was authorized and deauthorized. A RUT
  that is not an issuer throws `SII_PORTAL_REJECTED` with `rejection: 'companyNotAuthorized'`; labels that moved leave
  their fields null, and a page with neither a name nor document types throws `SII_PORTAL_UNEXPECTED_PAGE`. It is in
  the root entry, which fits it under its 32 kB limit.
- Core issuance: `createDocument`, `stampDocument` (TED), `signDocument` (enveloped XMLDSig),
  `issueDocument`, `createEnvelope`/`signEnvelope` (`EnvioDTE`, `EnvioBOLETA`), verification
  helpers (`verifyTed`, `verifyDocumentSignature`, `verifyEnvelopeSignature`).
- Domain model in English with bilingual (EN/ES) JSDoc, SII-shaped types and the
  `toSiiDocument`/`fromSiiDocument` codec.
- Certificates from PKCS#12 and PEM, CAF parsing and validity, Chile-local timestamps,
  text sanitization and ISO-8859-1 encoding, SII status code classification.
- Dependencies: `node-forge`, `@xmldom/xmldom`, `fast-xml-parser`, `rut.ts`. Optional peers of `dte-sdk/pdf`: `pdf-lib`,
  `bwip-js`.
- SII web services client: `createSiiClient` (plain data, no methods) and free functions
  for seed/token on the DTEWS SOAP and receipts REST channels (`getSeed`, `getToken`),
  uploads (`uploadEnvelope`, `uploadBook`, `uploadFolioConsumption`) with duplicate
  recovery, status queries (`queryUploadStatus`, `waitForUploadStatus`,
  `queryDocumentStatus`, `folioReceived`) and the acceptance/claim registry
  (`registerClaim`, `listClaimEvents`, `queryTransferable`, `queryReceptionDate`,
  `receiverStatus`). Uploads and `registerClaim` are never re-sent once the SII has
  answered, even if the reply was cut off halfway (transport errors then carry
  `details.responseStarted: true`), except once with a fresh token when the SII refused
  the token. `retry.retryOn` can narrow what is retried, never widen it. Getting a token is
  one retry loop around seed, signature and token (a fresh seed per attempt), and
  `waitForUploadStatus` polls inside a hard `timeoutMs` budget instead of applying the
  retry policy to every poll. Uploaded XML must open with an XML declaration naming
  ISO-8859-1 (the bytes sent are ISO-8859-1), else `INVALID_OPTION { field: 'xml' }`
  before anything is sent; whitespace before the declaration is dropped. Errors follow the
  spec: transport failures carry `details.operation` (and `timeoutMs` on `REQUEST_TIMEOUT`),
  `SII_HTTP_ERROR` carries `details.url` (never in the message) and
  `SII_UPLOAD_REJECTED.details.status` is a number.
- Injectable HTTP transport (`createFetchTransport`, `createNodeHttpsTransport` with TLS
  verification on by default; `tls.ca` adds to Node's bundled roots instead of replacing
  them), token cache (`createMemoryTokenCache`, and `createDirectoryTokenCache` from
  `dte-sdk/node`: tokens and portal sessions on disk, one owner-only file per key that also
  holds the key, read only when it is a regular file of the same user and without blocking,
  shared by that user's processes, never throwing), retry policy with backoff, HTTP capture with
  redaction (`createMemoryCapture`, `createDirectoryCapture`) and upload archive
  (`createMemoryUploadArchive`, `createDirectoryUploadArchive`; a duplicate answer is kept
  as `<trackId>-<kind>-duplicate-<timestamp>` and archived replies and SOAP fault reasons have
  tokens redacted). SOAP calls send an empty `SOAPAction`. The Node adapters load
  `node:` modules lazily, so importing the package evaluates no `node:` module.
- Catalogs: `DTEUpload` reception statuses, claim actions/events/response codes,
  `FAN` document status, the `RCO` envelope status (rejected), REST per-document status
  endpoint, WSRECLAMO service URLs (`CLAIM_WS_ENDPOINTS`) and their WSDLs
  (`CLAIM_WSDL_ENDPOINTS`).
- Helpers for custom adapters and tests: `buildMultipartBody`, `buildSoapEnvelope`/`parseSoapResponse`,
  `signSeed`, `signRootElement`, `redactExchange` and `tokenCacheKey`.
- SII books: the purchase and sales book (`createPurchaseSalesBook`, IECV), the dispatch guide book
  (`createGuideBook`) and the folio consumption report (`createFolioConsumption`, RCOF), each with
  `build*Xml`, `sign*`, `verify*Signature` and `toSii*`, in all the submission kinds of their
  schemas. The SDK computes the summaries from the lines; `summaryOnlyTotals` and `previousTotals`
  (with `accumulateBookTotals`/`accumulateGuideTotals`) carry what cannot be derived. An explicit
  line total that differs from the SII formula is kept and reported in `totalMismatches`, and
  `strictTotals: true` throws the new `BOOK_TOTAL_MISMATCH`. `bookEntryFromDocument`,
  `guideEntryFromDocument` and `folioConsumptionEntryFromDocument` derive the lines from documents.
- Book catalogs: `BOOK_OPERATIONS`, `BOOK_KINDS`, `BOOK_SUBMISSIONS`, `BOOK_DOCUMENT_TYPES`,
  `isBookDocumentType`, `SUMMARY_ONLY_DOCUMENT_TYPES`, `NON_RECOVERABLE_VAT_CODES`,
  `GUIDE_TRANSFER_TYPES`, `GUIDE_VOID_CODES`, plus `compactFolioRanges`.
- `uploadBook` and `uploadFolioConsumption` accept `fileName`, and a `LibroGuia` uploads as
  `LibroGuia.xml` by default.
- SII portal: `createPortalClient`, certificate login with reused sessions (`openPortalSession`, `closePortalSession`,
  `createMemoryPortalLock`), company data (`fetchCompanyResolution`, `fetchTaxpayerData`, `fetchIssuerProfile`), certification
  state (`queryCertificationSets`), folios (`listStampableTypes`, `queryFolioQuota`, `requestCaf`, `listFolioRanges`,
  `annulFolios`, `listReobtainableRanges`, `reobtainCaf`) and composite flows (`requestCafExact`, `requestCafInBatches`,
  `reobtainFolios`), with `SII_PORTAL_*` error codes, `PORTAL_REJECTIONS` and redaction of session cookies. Measured
  against the real SII up to the login, the logout and the refusal pages; the pages of an enrolled company are not.
- SII purchase and sales register (RCV) on the portal session: `listPeriodDocuments`, `fetchRegisterSummary`,
  `listPurchaseTypes`, `fetchPurchaseDocument`, and the writes `changePurchaseType`, `moveVatToCommonUse` and
  `moveVatToRecoverable`, one attempt each and confirmed only by the SII's `OK`. Response codes are not looked at, so a
  month the SII refuses to show reads as an empty one. `PortalClientOptions.randomId` is new.
- MIPYME backup: `downloadMipymeBackup` splits a date range to fit the 20 documents the SII allows per download and
  downloads the XML, in the result or through `onChunk`. It reads production whatever the client's environment. Known
  defect: a two-day range with more than 20 documents downloads only its first day, while `total` counts both.
- Local folio registry: `createFolioRegistry`, `createMemoryFolioRegistry`, `createDirectoryFolioRegistry`, `cafFingerprint`.
- Printed samples (Node): `parsePrintableDocuments` (any `EnvioDTE`, `EnvioBOLETA`, `SetDTE` or `DTE` XML, with each
  `TED` verbatim), `renderPrintedSample` (one single-page PDF per the SII printed-samples manual, with the transferable
  copy and acknowledgement box), `renderTedBarcode` (the PDF417 stamp as PNG with the signed bytes), `needsTransferableCopy`,
  `renderPrintedSamples` (in-memory batch classified into the test and simulation sets, failures as data) and the Node
  adapter `writePrintedSamples`/`findEnvelopeFiles` (`SET-PRUEBAS` and `SET-SIMULACION` on disk). `pdf-lib`
  and `bwip-js` load on first use. Error codes `DEPENDENCY_UNAVAILABLE` and `PDF_RENDER_FAILED`, and `errorCode`.
  A folio that is not a run of digits is an `INVALID_FOLIO` failure of its document and never names a file, and the
  Node adapter refuses a sample path outside the folder of its set.
- Certification, the deterministic half: `parseTestSetText` (the SII test-set text to typed sets and cases),
  `planCertificationSets`, `createFolioAllocator` (a `FolioSource` over one or several CAFs), `issueTestSet` (the
  basic, exempt, guide and purchase sets through phase 1, with the `SET` reference and the field rules), `issueSimulation`
  (every case again in one envelope) and `createCertificationSalesBook`, `createCertificationPurchaseBook`,
  `createCertificationGuideBook` through phase 3. Catalog `TEST_SET_KINDS`, `TEST_SET_PORTAL_NAMES`,
  `TEST_SET_REFERENCE_TYPE`, `TEST_SET_ENVELOPE_ID`, `CERTIFICATION_COUNTERPARTY`. `DocumentInput.withholdVat` withholds
  the VAT on the notes of a purchase invoice. Bundle limit to 64 kB.
- Certification, the portal half, in `dte-sdk/portal`: `downloadTestSet`, `declareProgress`, `readProgress`,
  `advanceStage`, `listBookHistory`, `declareCompliance` on the phase 4 session, with pure page modules;
  `CertificationState` and the `CertificationStore` port (`createMemoryCertificationStore`,
  `createDirectoryCertificationStore`, private files); the steps `obtainTestSet`, `prepareFolios`, `sendTestSet`,
  `declareTestSets`, `waitForTestSetsApproval`, `runBooks`, `advanceToNextStage`, `sendSimulation`, `declareSimulation`,
  `waitForSimulationApproval`, `declareComplianceFinal`, each returning the saved state with an outcome, with typed
  progress events; and `runCertification`, which chains them in the field's order, resumes from the saved state and
  makes the irreversible declaration of compliance only with `declareCompliance: true`. Catalog `SET_KEYS`, `BOOK_KEYS`, `CERTIFICATION_STAGES`, `CERTIFICATION_STEPS`,
  `DEFAULT_OPTIONAL_SETS`; portal rejections `notEnrolled`, `advanceRefused`, `declarationDeclined`. The 5b-1 books
  accept the cases a run keeps and an adjustment submission. `dte-sdk/portal` limit to 56 kB.
- Certification, the exchange and the printed samples (`dte-sdk/portal`): the GWT-RPC codec of the SII's portals
  (`gwtBody`, `gwtAnswer`, `encodeGwtLong`, `decodeGwtLong`) and the discovery of their hashes (`discoverGwtHashes`,
  with the pairs known to work as the fallback and `gwt` as the override); the exchange portal operations
  `downloadExchangeSet`, `validateExchangeUser`, `uploadExchangeAnswers`, `confirmExchange`; the samples portal
  operations `readSamplesReview`, `createSamplesReview`, `uploadSample` (a 5xx retried up to four attempts, 2, 4 and
  6 s apart), `submitSamplesReview`, `readSamplesDetail`; `createExchangeAnswers` and `parseExchangeSet`, the three
  answers to an exchange set (the reception response, the receipts of Ley 19.983 and the commercial approval) signed and
  valid against the official `RespuestaEnvioDTE_v10.xsd` and `EnvioRecibos_v10.xsd`; the steps `runExchange` and
  `uploadPrintedSamples`; `runCertification` now answers the exchange and uploads the samples given by the `samples`
  option (`readPrintedSamples` from `dte-sdk/pdf` reads them from a directory), stopping with `exchange`,
  `printedSamples` or `rejected` in front of what it lacks, and `exchangeSetXml` takes a set downloaded by hand;
  `CertificationState` gains `exchange` and `samples`; progress events `INTERCAMBIO_START`, `INTERCAMBIO_DESCARGADO`,
  `INTERCAMBIO_DONE`, `MUESTRAS_UPLOADING`, `MUESTRAS_DONE`; the portal session takes raw bodies; catalog
  `EXCHANGE_PORTAL`, `SAMPLES_PORTAL`, `EXCHANGE_ANSWER_FILES`; portal rejections `exchangeUploadRefused`,
  `samplesReviewRefused`, `sampleUploadRefused`. `dte-sdk/portal` limit to 64 kB.
- Certification of receipts (`dte-sdk/portal`), as pieces to chain: `parseReceiptsTestSet` (the plain-text set of the
  receipts portal), `issueReceiptsSet` (one receipt of type 39 per case, the `SET` reference, the signed `EnvioBOLETA`),
  `sendReceiptsSet` (the envelope, 20 s, its status, then the folio consumption report with the sequence number 100
  plus the attempt, up to ten attempts) and `resendReceiptsConsumption`; the receipts portal operations
  `downloadReceiptsTestSet`, `declareReceiptsTrackId`, `readReceiptsStatus` (`P90` ready to declare, `P91` declared),
  `declareReceiptsCompliance` (irreversible; the software provider is mandatory; the representative is the owner of
  the session) and `verifyReceiptsAuthorization` (production and certification, never throws). `readProgress` gives
  the receipts row of the progress page. Catalog `RECEIPTS_PORTAL`; portal rejections `receiptsNotEnrolled`,
  `receiptsTrackIdRefused`, `receiptsComplianceRefused`. `dte-sdk/portal` limit to 68 kB.
- `receiptReferences` on `DocumentInput` and `Document`, with `ReceiptReferenceInput`, `ReceiptReference` and
  `SiiReferenciaBoleta`: the reference of a receipt (39, 41) as the receipts schema defines it.
- CAF files on disk (`dte-sdk/node`): `findCafFiles` lists the usable CAF files of a type and company below a directory
  (five folder levels deep), newest first by modification time: `.xml` files that parse as a CAF of that `TD`, whose
  `RE` is the company (read from the file, never from its folder) and that have not expired; unreadable folders and
  files are skipped. `findLatestCafFile` gives the first, and `resolveCafFile` the newest with `required` free folios in
  a `FolioRegistry` (or in its whole range without one), with its registry `scope`, or null. Types `CafFile`,
  `FindCafFilesOptions`, `ResolveCafFileOptions`, `ResolvedCafFile`. `dte-sdk/node` limit to 8 kB.
- The SII office of each commune (`dte-sdk/pdf`): `SII_OFFICES` (355 commune names in 40 offices) and
  `siiOfficeForCommune`, which ignores case, surrounding spaces and accents. `renderPrintedSample` and the batch
  functions print the office of the issuer's commune when `siiOffice` is not given, and `S.I.I. - SANTIAGO CENTRO` only
  for a commune the table lacks. `dte-sdk/pdf` limit to 11 kB.

### Changed

- **Four entries.** `dte-sdk` keeps documents, stamps, signatures, envelopes, books and the web services client over
  `fetch`, and reaches no `node:` module, so it bundles for the browser with no configuration. `dte-sdk/node` holds
  `createNodeHttpsTransport`, `createDirectoryCapture`, `createDirectoryUploadArchive`, `createDirectoryTokenCache`,
  `createDirectoryFolioRegistry` and the search for CAF files on disk.
  `dte-sdk/portal` holds the portal, the folio registry, the register, the MIPYME backup and the certification sets.
  `dte-sdk/pdf` holds the printed samples. One `DteError` crosses them. Why and the measurements:
  `docs/decisions/entry-points.md`.
- **ES modules only, on Node ≥ 22.12.** The CommonJS build is gone. `require()` still loads every entry from that version
  on. Jest in its default CommonJS mode needs its ESM mode or `transformIgnorePatterns`.
- **`pdf-lib` and `bwip-js` are optional peers of `dte-sdk/pdf`.** The install drops from 44 MB to 6.6 MB. Whoever prints
  installs them; without them the render functions throw `DEPENDENCY_UNAVAILABLE`.

- **The certification run keeps to field behaviour: the test sets and their declaration.** In what the SII receives and
  in how the run flows, the runner now does what is known to work with the SII. The test set is asked for with the company in the last post (`RUT_EMP`, `DV_EMP`), a fixed
  referer and the progress pages read first when no session is cached; no page on the way is searched for a refusal.
  The documents of the test sets carry the UTC day and UTC stamps with milliseconds, unit prices with six decimals
  (`LineItemInput.unitPriceDecimals` is new; `SiiDetalle.PrcItem` is now `number | string`, a text when the price is
  written with fixed decimals), zero totals without a VAT rate on the notes that correct a text, the unit
  `UN` on the exempt notes, and every case of the guide set is planned as a guide. `declareProgress` reads the form by
  its quoted attributes, posts even when no row has a field, verifies with one post and returns the new
  `DeclarationResult` (`success`, `verified`, `inReview`, `emptyFields`, `contentErrors`, `allRejected`); the outcomes
  are `accepted`, `inReview`, `contentErrors`, `allRejected`, `notSaved`, `inconsistent`, `declined` and `failed`, and
  `DeclarationVerification` replaces `DeclarationRow` and `VerificationState`. The declaration carries today's Chile
  date for every track id. `readProgress` reads each state as the first bold text after its label anywhere on the
  page and `ItemState` gains `objections`; the wait for the sets counts a failed read as an attempt, takes a page that
  shows none of the sets sent as approval and goes on waiting on objections alone. The envelopes of the run are
  uploaded with eight attempts on network failures only and their answers read anew (`STATUS` 99 is a
  failed send; `SII_UPLOAD_REJECTED` carries `trackIdElement`). `DEFAULT_PORTAL_TIMEOUT_MS` is 20 s, for every portal
  operation that sets no `timeoutMs` of its own, not only the certification ones.
  `CertificationDependencies.receiver` and `.resolution` are optional and the issuer may leave out its activity, its
  activity code, its commune and its city (`DEFAULT_CERTIFICATION_RECEIVER`, `DEFAULT_CERTIFICATION_ISSUER`,
  `CertificationIssuerInput`). `StampOptions.stampedAt`, the `signedAt` option of `signDocument` and
  `IssueDocumentInput.timestamp` let a caller set the stamps. `dte-sdk/portal` limit to 70 kB.

- **The certification run keeps to field behaviour: the books, the advance, the simulation and the closing.** `runBooks`
  starts over on every run: the period is the UTC month the test set was read in (`CertificationState.setReadDate` is
  new) when the set brought a purchase book, else the current UTC month, and the approved books are what the portal
  shows, by the name each row holds. The uploads follow the retries and the reading of the run; a purchase book goes
  again as an adjustment only on a duplicate without a track id or a schema rule on the first error line. The SOAP
  status is read for a minute with a count of failures per book; every book with a track id is declared with the sets;
  while every row comes back empty all the books go again; the books the SOAP status rejected or the declaration named
  with content errors are not awaited; after the wait the books the page shows rejected, closed or declared and never
  reviewed go again under their exact name; no portal read stops the phase. `BooksOutcome` keeps its values, but only
  `incomplete` stops the runner, and `BOOKS_DONE.success` means the three mandatory books were sent.
  `queryCertificationSets` returns no sets for a page without rows instead of throwing. `advanceToNextStage` reads the
  progress page (30 tries 10 s apart while it cannot be read), asks for the advance at once, reads the page again and
  returns `advanced`, `unchanged`, `failed` or `timedOut` without throwing for a portal answer; the runner stops with
  the portal's sentence when the portal does not move. The three certification books accept `submission:
'adjustment'` (the guide book too), the withheld VAT rate of `OtrosImp` is written 0.19, the common-use credit is
  rounded per document (`BookTotals.commonUseCredit` is new), the summaries carry no `TpoImp`, and the exempt purchase
  book and the purchase-book sets are read anew. The simulation carries the local date of the process, UTC stamps to
  the second, its own totals (0 with no VAT rate when the lines add up to nothing) and a guide without `TpoDespacho`; it is declared
  unless the progress page names the exchange, and awaited with reads that never throw, `REPARO` as a rejection and
  one SOAP query when the polls run out. `advanceStage` and `declareCompliance` follow the client's retry policy;
  the compliance wizard posts every named input of the page and counts the declaration as made when the last page no
  longer shows its form; `declareComplianceFinal` asks for the advance once, without reading the progress, and declares
  whatever came of it. Found while checking each of these, and fixed: a separator line
  no longer ends the purchase-book set for exempt taxpayers; a document flagged as common use with no VAT stays out of
  `TotOpIVAUsoComun`; a receiver's business activity is cut at 40 characters instead of refused, so an issuer with a
  longer one can be the receiver of its purchase documents, internal transfers and simulation; the books are declared
  sales first, which is the order a diagnosis asks the status service in; after the first wait every failed row of the
  page keeps the search going and is awaited in the order of the page, also one of a book the run does not send; the
  first post of the declaration of compliance names `pe_avance7` as its referer and its pages are read with fixed
  patterns; and a progress page that cannot be read before the simulation is declared no longer ends
  the run.

- **The certification run keeps to field behaviour: folios and web services.** Most of this reaches every caller,
  not only the run. SOAP calls send an empty `SOAPAction` and escape their parameters with `&`, `<` and `>` only
  (`escapeXmlMarkup` is internal); the REST status queries send the upload `User-Agent`; `folioReceived` asks as the
  company and reads the answer from the code and the state gloss alone (`FAU` or "no recibido" is free, any other
  "recibido" is used, the rest is undetermined), and `queryDocumentStatus` takes `consultantRut`. An authorised range
  is recovered with the UTC date, and "company not authorised" is only the wording `empresa no está autorizada para
  operar`. The reobtention sends referers without a host, picks its forms by their exact opening tag, reads only
  inputs with a quoted name and value, does no session handling on the way in and looks for no refusal: an expired
  session or a refusal page is an empty list, and in `reobtainFolios` a listing that fails for any reason is no ranges
  (`ReobtainResult` loses `rejection`). `annulFolios` applies `maxRanges` to each pass, not to the call (up to four
  passes: up to 200 ranges by default, 80 in `requestCafExact`), and tries each step up to three times whatever the
  error. `FolioRegistry.reserve` takes `{ lowestFree: true }` (`ReserveOptions`): the lowest folio of the range that
  is neither used nor annulled, instead of the next one after the last reserved, which stays the default. In the run,
  folios are taken with that option, because the run marks used the folios the SII did not show free;
  `prepareFolios` asks the SII for the folios it is about to use (30 queries per CAF at the most) and marks the
  received ones used, reads a maximum it cannot read as no cap, obtains again with the whole need (the ranges kept
  take the place of the CAFs in hand; ranges only listed cover nothing), never asks for a blocked type, asks in as
  many batches as folios are missing, reads the maximum again after annulling, never annuls a range it downloaded,
  keeps a range obtained again only through the folios the SII showed free, saves every CAF as it is obtained, and
  remembers the annulled ranges in the new `CertificationState.annulledRanges`. `dte-sdk/portal` limit to 72 kB.

- **The certification run keeps to field behaviour: the exchange and the printed samples.** None of this changes a
  default outside the two portals: the shared pieces it needs are options that only their stages turn on. The exchange
  portal is called with the known pair of hashes, without the discovery request, and its user validation writes the
  fixed table of strings. Each portal is entered once per stage of work: one warm-up for the download of the set, one
  for the validation, the uploads and the confirmation, one for the whole of the samples; the saved session is checked
  once per stage, the cookies of a warm-up stay in its stage, and when the warm-up of the samples gets no answer the
  known hashes stand. The calls of both portals are sent once, with no time-out of their own, a fixed set of
  headers and their answers read as UTF-8 (`withExchangeStage`, `withSamplesStage` and `GwtStage` are new; the
  operations take `stage`). Inside a stage every answer goes back to its call whatever its status, with no look for
  the firewall's page: a 502, 503 or 504 on the user validation or on the set validation no longer stops the exchange,
  and a warm-up that answers an error is a warm-up all the same. Any failure of the set download is `setUnavailable`,
  the page that came back kept when the store takes it (a downloaded set the store cannot keep is an error of the
  run); the download uses its own multipart limit. The exchange set is read loosely (no well-formedness check, tags by
  their full name, numbers as the parser reads them, unreadable ones 0, missing dates and RUTs empty, only the
  known document shapes) and the contact of the answers travels as given. A sample keeps its file name
  as given, written as UTF-8 in the part header (`buildMultipartParts` takes `utf8Headers`, off by default); after the
  review is submitted its state is read again whatever the status of the answer (`readSamplesReview` takes
  `anyStatus`, off by default), and a re-read that gets no answer leaves the stage as submitted.

- **The certification run keeps to field behaviour: the receipts.** `parseReceiptsTestSet` reads the set by position
  (tabs or two or more spaces, the header and `OBSERVACION` in exact case, a price without its dots and first comma,
  the unit as the last word after " en "). The receipts carry the UTC day and each is stamped and signed with the UTC
  instant to the second (only the envelope keeps the time of Chile); `issueReceiptsSet` takes an issuer without
  activity, activity code, commune or city and a missing or partial resolution, with the defaults of the document
  runner. `sendReceiptsSet` and `resendReceiptsConsumption` upload through the reading and the retries of the run
  (`envelopeTrackId` is `string | null`: null for a duplicate the SII names no track id for), ask each status once,
  take a query that never got through as accepted and an unanswered or unknown state as a rejection, name the report
  `RCOF_<rut>_<clock>` and report a rejection with the SII's own gloss. Every request to the receipts portal and to
  the production authorisation check carries only a fixed set of headers, is sent once, waits 30 s (20 s in
  production) and is read as UTF-8 whatever its status, the firewall's page included; the operations take
  `sessionChecked`. The representative comes from the session's cookies (the list is read again as the fallback, the
  check digit falls back to `8`); the states `P90` and `P91` are searched in the raw answer; the posts of the track id
  and of the declaration are judged by `//OK` alone; the declaration is dated with the local date and writes the
  provider's name and mail and the business name as given; the track id is declared as given.
  `verifyReceiptsAuthorization` reads the progress page with one request and fixed wordings, and posts the
  stamping form with the company as the caller wrote it. Also here: `advanceStage` and `declareCompliance` no longer
  search their pages for a refusal.

### Fixed

- **Every official commune has its SII office.** `SII_OFFICES` covered 306 names in 37 offices, and 49 of the 346
  official communes had none, so a printed sample of an issuer in Talcahuano, Chimbarongo or San Vicente got the
  default legend. They are now placed by the jurisdiction of the SII unit that serves each: under the office the table
  gives to the commune where that unit sits, or under a new office named after it (`S.I.I. - TALCAHUANO`,
  `S.I.I. - PANGUIPULLI`, `S.I.I. - CHAITÉN`); the official spellings of names it had (Llay-Llay, Treguaco, Mostazal,
  Saavedra) go with them, and Quemchi, which two units serve, goes with the one that serves fewer communes. No existing
  name changed office: 355 names in 40 offices.
- **The proportionality factor of the register reads with a decimal comma.** `dcvFctProp` reportedly comes as a text
  with spaces and a decimal comma (`" 1,0000"`, `"0,8532"`), which `fetchRegisterSummary` read as no factor. It now
  reads that form too; a value outside 0 to 1 is not a factor, so it is null and stays in `raw`.
- **A certificate not valid yet is refused.** `loadCertificateFromPem` and `loadCertificateFromPkcs12` checked only
  `notAfter`; a certificate whose `notBefore` is still ahead, by the same `now` option, now throws the new
  `CERT_NOT_YET_VALID` with `details.validFrom`. `allowExpired` lets either case load.
- **Portal pages that declare UTF-8 only in a `<meta>` are read as UTF-8.** The login pages of herculesr say
  `charset=UTF-8` in the page and not in the header, and a page without a charset in its header was always decoded as
  Latin-1, so what they said reached `details.portalMessage` garbled ("AutenticaciÃ³n"). With no charset in the header,
  the first 1024 bytes are now read for a `<meta>` that declares UTF-8; a charset in the header still decides.
- **A CAF authorized at the end of a month expires on the last day of the sixth month.** `cafExpiresAt` let the day run
  over into the next month: a CAF authorized on 2026-08-31 expired on 2027-03-03 instead of 2027-02-28, so it could
  stamp documents the SII rejects with `CAF-3-517`. The day is now kept within the month (2027-08-31 gives
  2028-02-29), still at midnight continental Chile; `isCafExpired` and `findCafFiles` follow.
- **The reobtention is entered like the other procedures.** `listReobtainableRanges` asked for the procedure with a
  plain request, so with a session that had expired it got the login page and returned an empty list and no error, as
  it did in the certification environment. It now goes through the login on demand and the representation screen, and
  only a listing gives a list (empty when it has no ranges): a stated refusal throws `SII_PORTAL_REJECTED`, a login
  page `SII_PORTAL_SESSION_EXPIRED` and any other page `SII_PORTAL_UNEXPECTED_PAGE`. `reobtainFolios` still does not
  throw for a failed listing: it reads as no ranges, with the failure in `reason`.
- **Stamping reads the quota form of the type, and never sends a request twice.** The page of the company, with only
  `-1 NINGUNO` chosen, also posts to `of_confirma_folio`, so `queryFolioQuota` could report a type as unrationed and
  `requestCaf` could skip choosing the type. A page is now the quota form only when the type asked for is the option its
  selector has chosen; otherwise the type is chosen first, and a last page that is not that form (a login page, an
  unknown page) throws `SII_PORTAL_SESSION_EXPIRED` or `SII_PORTAL_UNEXPECTED_PAGE`. The request form itself posts to
  `of_confirma_folio` with `FOLIO_INICIAL` 0 too: when the SII shows it again after a request, its button ("Solicitar
  Numeración", not "Confirmar Folio Inicial") tells it apart, nothing is sent a second time, and the new rejection
  `stampingUncertain` says to check the reobtainable ranges before asking again; a refusal the page states is that
  refusal. `requestCafInBatches` reports `stampingUncertain` as such instead of as `quotaCapReached`. "No está autorizado
  para solicitar timbraje" reads as `userWithoutPermission`. The `dte-sdk/portal` size limit goes from 72 kB to 74 kB.
- **An annulment answer is read only by its own words.** Every page of the annulment says it is for folios "que no han
  sido recepcionados por el SII", and the listings say "ningún folio haya sido recepcionado": those sentences are
  taken out before an answer is read. Before, any answer `annulFolios` did not know read as a conflict and then as
  `received`, which is final, so the folios went into `knownAnnulled` and were never tried again. An answer now counts
  only by a concrete sentence ("ha autorizado la anulación" or the heading `SOLICITUD ANULACION DE FOLIOS`, received,
  annulled before, error 500), and anything else is `unknown`, which is not final and never enters `knownAnnulled`.
  The `refused` reason is gone: it came from loose words that matched every page. A single folio whose answer is a
  conflict keeps that answer instead of being sent again, and a range `af_anular3` reports as annulled before is
  `alreadyAnnulled` only for the folios that page lists ("Folio Inicial Anulado", "Folio Final Anulado"), the rest of
  it `unknown`.
- **The test set is read in the case field behaviour reads it.** `EXENTO` in the name of an invoice item, `ANULA` in the
  reason of a basic-set note and `MODIFICA MONTO` in a reason count in capitals only, and so do the words that keep a
  row of a case from being an item (`DOCUMENTO`, `REFERENCIA` or `RAZON` opening the row, `ITEM`, `CANTIDAD` or
  `UNITARIO` in its first part). They were matched in any case, so a word in lower case changed the documents sent: a
  "Servicio exento" line was exempt, a note whose reason said "anula" took the items of the cancelled case, the value of
  a two-part row under "modifica monto" was read as a price, and an item named "Razones varias" was dropped.
- A receipt (39, 41) with a reference was written with the invoice shape of `Referencia` (`FchRef`), which the receipts
  schema does not allow. Receipts now take `receiptReferences`, and `references` on a receipt is refused with
  `INVALID_OPTION`, as is `receiptReferences` on any other type. The official `EnvioBOLETA_v11.xsd` is in the test
  fixtures and the receipts envelope validates against it.
- ES module consumers on `moduleResolution: nodenext` get the real types. The declarations lacked extensions in their
  relative imports, which was 165 errors, or every type silently `any` under `skipLibCheck`.

### Removed

- The placeholder `hello()` export.

## [0.0.2] - 2026-10-26

### Changed

- No public API or runtime changes. First release published from CI through
  npm Trusted Publishing (GitHub OIDC) with a provenance attestation;
  `0.0.1` was published manually to create the package on npm.

## [0.0.1] - 2026-10-26

### Added

- Initial placeholder release: project scaffolding (dual ESM + CJS build,
  Jest, ESLint, Prettier, size-limit, Stryker, CI and tag-triggered publish)
  and a single `hello()` export that returns `'dte-sdk is coming'`.

[Unreleased]: https://github.com/arrowsw/dte-sdk/compare/v0.19.0...HEAD
[0.19.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.19.0
[0.18.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.18.0
[0.17.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.17.0
[0.16.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.16.0
[0.15.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.15.0
[0.14.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.14.0
[0.13.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.13.0
[0.12.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.12.0
[0.11.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.11.0
[0.10.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.10.0
[0.9.1]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.9.1
[0.9.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.9.0
[0.8.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.8.0
[0.7.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.7.0
[0.6.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.6.0
[0.5.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.5.0
[0.4.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.4.0
[0.3.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.3.0
[0.2.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.2.0
[0.1.0]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.1.0
[0.0.2]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.0.2
[0.0.1]: https://github.com/arrowsw/dte-sdk/releases/tag/v0.0.1
