import { parseCaf } from '../src/caf/parse'
import { FOREIGN_RECEIVER_RUT } from '../src/catalogs/codes'
import type { DocumentType } from '../src/catalogs/document-types'
import { verifyDocumentSignature, type SignedDocument } from '../src/document/sign'
import { verifyReceivedDocuments } from '../src/document/verify-received'
import type { DocumentInput } from '../src/model/document'
import { verifyTed } from '../src/ted/build'
import { PRINCIPAL_RUT, RECEIVER_RUT, REQUESTER_RUT, SUPPLIER_RUT, fixtureText } from './support/fixtures'
import { envelopeXml, issue, issuer, receiver } from './support/printed-fixtures'
import { validateAgainstXsd } from './support/xsd'

// Every type dte-sdk sends in an `EnvioDTE`, with the variants it builds, run through the SII's own `DTE_v10.xsd` and
// `EnvioDTE_v10.xsd`: each signed document alone, then the documents of a type together in one signed envelope.
// What the schema would reject for want of an `Acteco` or a `GlosaSTI`, `createDocument` refuses before stamping.

jest.setTimeout(60_000)

const base = { issueDate: '2026-11-15', issuer, receiver }
type Variant = Omit<DocumentInput, 'type' | 'folio' | 'issueDate' | 'issuer' | 'receiver'> &
  Partial<Pick<DocumentInput, 'issuer' | 'receiver'>>

const invoiceReference = { documentType: 33, folio: 7, date: '2026-11-01' }
const setReference = { documentType: 'SET', folio: 'CASO-1', date: '2026-11-15', reason: 'Set de pruebas' } as const
const purchaseReference = { documentType: 46, folio: 7, date: '2026-11-15', code: 3, reason: 'DEVOLUCION' } as const
const settledLine = { name: 'Venta por cuenta de terceros', unitPrice: 10000, settledDocumentType: '33' }
const transport = {
  licensePlate: 'ABCD12',
  carrierRut: RECEIVER_RUT,
  driver: { rut: RECEIVER_RUT, name: 'Juan Pérez' },
  destinationAddress: 'Bodega 1',
  destinationCommune: 'Maipú',
  destinationCity: 'Santiago',
}
// Every element of `Transporte` dte-sdk writes, the four of 2026 (Res. Ex. 144/2026) included.
const wholeTransport = {
  ...transport,
  trailerLicensePlate: 'JK1234',
  departureDate: '2026-11-15',
  departureTime: '08:30',
  arrivalDate: '2026-11-16',
}

// The handling of the wood of logs taken from a private property (`ManejoMadera`), whole and with what the schema
// requires alone, and the supplier the issuer names (`RUTProveedor`, `RznSocProveedor`). Invented values.
const wholeWood = {
  originCommune: 10203,
  originBlock: 15,
  originLot: 307,
  destinationCommune: 10305,
  destinationBlock: 2,
  destinationLot: 88,
  managementPlan: 'PM-0451/2025',
  executionNotice: 'AEF-0217',
  originLatitude: '-38.61742',
  originLongitude: '-72.85033',
  destinationLatitude: '-38.70315',
  destinationLongitude: '-72.59468',
  referenceSystem: 1,
}
const requiredWood = {
  originCommune: 10203,
  originBlock: 15,
  originLot: 307,
  managementPlan: 'No tiene',
  originLatitude: '-38.61742',
  originLongitude: '-72.85033',
  referenceSystem: 1,
}
const supplied = { ...issuer, supplierRut: SUPPLIER_RUT, supplierName: 'Forestal Los Coigües Ltda' }
const logs = { name: 'Trozos de pino radiata', quantity: 30, unit: 'M3', unitPrice: 42000 }
// The block written by hand where a root does not declare it.
const WOOD_XML =
  '<ManejoMadera><ComunaRolOrigen>10203</ComunaRolOrigen><MnzRolOrigen>15</MnzRolOrigen><PrdRolOrigen>307</PrdRolOrigen>' +
  '<CodPlanConaf>No tiene</CodPlanConaf><LatitudOrigenMadera>-38.61742</LatitudOrigenMadera>' +
  '<LongitudOrigenMadera>-72.85033</LongitudOrigenMadera><SistemareferenciaMadera>1</SistemareferenciaMadera></ManejoMadera>'

// An export document goes to a receiver abroad, under the generic RUT the format gives, in a foreign currency.
const foreignReceiver = {
  rut: FOREIGN_RECEIVER_RUT,
  businessName: 'Andes Trading LLC',
  address: '1200 Harbor Blvd',
  city: 'Miami',
  foreign: { id: '59-1234567', nationality: '225' },
}
const exportBase = { receiver: foreignReceiver, currency: 'DOLAR USA' } as const
// What an export of goods carries in its customs area: sale modality, clause and total, route, ports, countries,
// weights with their units, and the packages with their marks; the codes are illustrative.
const goodsCustoms = {
  saleModality: 1,
  saleClause: 2,
  saleClauseTotal: 12500.5,
  transportRoute: 1,
  transportName: 'MV Pacific Star',
  carrierRut: RECEIVER_RUT,
  carrierName: 'Naviera del Sur',
  booking: 'BK-778899',
  loadingPort: 906,
  unloadingPort: 211,
  tare: 2200,
  tareUnit: 6,
  grossWeight: 18450.75,
  grossWeightUnit: 6,
  netWeight: 16250.5,
  netWeightUnit: 6,
  totalItems: 2,
  totalPackages: 801,
  packages: [
    { code: 13, count: 800, marks: 'ANDES MIAMI 1-800' },
    { code: 75, count: 1, marks: 'CONT 1', containerId: 'MSCU1234565', seal: 'SL-0098', sealIssuer: 'Aduana de Chile' },
  ],
  receiverCountry: 225,
  destinationCountry: 225,
}
const exportInvoiceReference = { documentType: 110, folio: 1, date: '2026-11-10' }

// The customs area (`Aduana`) and the issuer's additional identifier (`IdAdicEmisor`), which `Documento` declares as
// `Exportaciones` does: whole, the area carries every element the schema declares in it. Invented values.
const ADDITIONAL_ID = 'EXP-7'
const wholeCustoms = {
  ...goodsCustoms,
  carrierAdditionalId: 'NV-1',
  operator: 'OP-1',
  loadingPortAdditionalId: 'SAI',
  unloadingPortAdditionalId: 'MIA',
  freight: 1250.1234,
  insurance: 75.5,
}
const identified = { ...issuer, additionalId: ADDITIONAL_ID }
const crate = { name: 'Cajón de manzanas', quantity: 10, unitPrice: 8000 }
const palletAtZero = { name: 'Pallet', quantity: 2, unit: 'UN', amount: 0 }
// Formato DTE 2.5 marks both 0 on these types; `Documento` declares both, so the schema takes them.
const customsMarkedZero = { issuer: identified, transport: { ...transport, customs: wholeCustoms } }
const CUSTOMS_MARKED_ZERO = "the customs area and the issuer's additional identifier, which the format marks 0"

const VARIANTS: Record<Exclude<DocumentType, 39 | 41>, Record<string, Variant>> = {
  33: {
    plain: { items: [{ name: 'Plan anual', quantity: 2, unitPrice: 100000 }] },
    'additional taxes worked out from the lines, and a specific tax given by its amount': {
      items: [
        { name: 'Vino tinto reserva', quantity: 10, unitPrice: 5000, additionalTaxCodes: [25] },
        { name: 'Agua mineral', quantity: 24, unitPrice: 600, additionalTaxCodes: [27] },
        { name: 'Petróleo diésel', quantity: 100, unitPrice: 800, additionalTaxCodes: [28] },
        { name: 'Copas de cristal', quantity: 6, unitPrice: 2000 },
      ],
      additionalTaxes: [{ taxCode: 28, amount: 6400 }],
    },
    'line codes, a discount, a surcharge, an exempt line and a price with decimals': {
      items: [
        {
          name: 'Licencia',
          quantity: 2,
          unitPrice: 100000,
          discountPercent: 10,
          codes: [{ type: 'INT1', value: 'L-1' }],
        },
        { name: 'Soporte', quantity: 3, unit: 'HR', unitPrice: 15000, surchargePercent: 5, unitPriceDecimals: 6 },
        { name: 'Despacho', unitPrice: 5000, exemptIndicator: 2 },
      ],
    },
    'a quantity, a price, a reference pair, a discount and a surcharge with more decimals than the schema holds': {
      items: [
        {
          name: 'Granel',
          quantity: 1 / 3,
          unitPrice: 100000 / 3,
          referenceQuantity: 2 / 3,
          referenceUnit: 'KG',
          referencePrice: 1000 / 7,
          discountPercent: 100 / 3,
        },
        { name: 'Flete', quantity: 0.1 + 0.2, unitPrice: 1000, surchargePercent: 100 / 3 },
      ],
      globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 100 / 3, description: 'Pronto pago' }],
    },
    'references, one to another issuer and one to the SET': {
      items: [{ name: 'Plan anual', unitPrice: 100000 }],
      references: [
        setReference,
        { documentType: 52, folio: 9, date: '2026-11-10', otherRut: RECEIVER_RUT, reason: 'Guía' },
        { documentType: 801, folio: 'OC-55', date: '2026-11-01', reason: 'Orden de compra' },
      ],
    },
    'a global discount and a global surcharge': {
      items: [
        { name: 'Plan anual', unitPrice: 100000 },
        { name: 'Despacho', unitPrice: 5000, exempt: true },
      ],
      globalAdjustments: [
        { kind: 'discount', valueType: 'percent', value: 5, description: 'Pronto pago' },
        { kind: 'surcharge', valueType: 'amount', value: 700, exemptIndicator: 1 },
      ],
    },
    'an informative subtotal, payments and a billing period': {
      items: [{ name: 'Plan mensual', quantity: 3, unitPrice: 100 }],
      subtotals: [{ number: 1, description: 'Servicios', totalAmount: 300, lines: [1] }],
      options: {
        paymentTerms: 2,
        payments: [{ date: '2026-12-01', amount: 100, note: 'Cuota 1' }],
        billingPeriod: { from: '2026-11-01', to: '2026-11-30' },
        dueDate: '2026-12-15',
      },
    },
    'prices that include VAT': {
      items: [{ name: 'Plan anual', quantity: 2, unitPrice: 1190 }],
      pricesIncludeVat: true,
    },
    transport: { items: [{ name: 'Cajón', quantity: 10, unitPrice: 8000 }], transport },
    'the whole transport area, with the trailer plate and the departure and arrival of 2026': {
      items: [{ name: 'Cajón', quantity: 10, unitPrice: 8000 }],
      transport: wholeTransport,
    },
    'a deposit guarantee for containers, and non-billable lines that leave a negative MontoNF': {
      items: [
        { name: 'Cerveza retornable', quantity: 24, unitPrice: 900 },
        { name: 'Garantía de envases', quantity: 24, unitPrice: 150, exemptIndicator: 3 },
        { name: 'Cargo facturado antes', unitPrice: 300, exemptIndicator: 2 },
        { name: 'Abono facturado antes', unitPrice: 500, exemptIndicator: 6 },
      ],
    },
    'lines priced in another currency: one with its factor, discount and surcharge, one with its price alone': {
      items: [
        {
          name: 'Licencia anual',
          quantity: 3,
          unitPrice: 95000,
          otherCurrency: {
            unitPrice: 100.123456,
            currency: 'USD',
            conversionFactor: 948.8765,
            discount: 1.5,
            surcharge: 0.25,
          },
        },
        { name: 'Soporte', amount: 50000, otherCurrency: { unitPrice: 52.5, currency: 'USD' } },
      ],
    },
    'on behalf of a principal, asked for by another RUT, with its transport': {
      items: [{ name: 'Cajón', quantity: 10, unitPrice: 8000 }],
      principalRut: PRINCIPAL_RUT,
      requesterRut: REQUESTER_RUT,
      transport,
    },
    // `MntBase` and `MntMargenCom` come after `MntExe`, and `CredEC` between `IVANoRet` and `GrntDep`.
    'the slaughter of meat with its base and its advance VAT, and the base of the margins of trade': {
      items: [
        { name: 'Servicio de faenamiento', quantity: 10, unitPrice: 12000, additionalTaxCodes: [17] },
        { name: 'Despacho', unitPrice: 5000, exempt: true },
      ],
      slaughterBase: 850000,
      marginBase: 150000,
    },
    // The supplier comes after the salesperson code, the last element of the issuer before it.
    'logs of a private property, with the handling of the wood, its supplier, its transport and its guide': {
      issuer: { ...supplied, salespersonCode: 'V-12' },
      items: [logs],
      references: [{ documentType: 52, folio: 31, date: '2026-11-14', reason: 'Guia de despacho' }],
      transport,
      woodHandling: wholeWood,
    },
    'a stage of a construction contract with the special credit of construction companies and a deposit guarantee': {
      items: [
        { name: 'Estado de pago N° 3, obra Los Aromos', unitPrice: 25000000 },
        { name: 'Garantía de envases', quantity: 4, unitPrice: 2500, exemptIndicator: 3 },
      ],
      constructionCredit: 3087500,
    },
    [CUSTOMS_MARKED_ZERO]: { ...customsMarkedZero, items: [{ name: 'Plan anual', quantity: 2, unitPrice: 100000 }] },
  },
  34: {
    // Formato DTE 2.5 marks the two bases 0 on an exempt invoice; `Documento` declares them.
    'the bases of two sectors, which the format marks 0 and the schema takes': {
      items: [{ name: 'Asesoría exenta', unitPrice: 50000 }],
      slaughterBase: 40000,
      marginBase: 30000,
    },
    'exempt lines': { items: [{ name: 'Asesoría exenta', quantity: 2, unit: 'UN', unitPrice: 50000 }] },
    // Formato DTE 2.5 marks the handling of the wood 0 on an exempt invoice; `Documento` declares it.
    'the handling of the wood, which the format marks 0 and the schema takes, and its supplier': {
      issuer: supplied,
      items: [{ name: 'Asesoría exenta', unitPrice: 50000 }],
      woodHandling: requiredWood,
    },
    'on behalf of a principal, asked for by another RUT': {
      items: [{ name: 'Asesoría exenta', unitPrice: 50000 }],
      principalRut: PRINCIPAL_RUT,
      requesterRut: REQUESTER_RUT,
    },
    'a deposit guarantee for containers': {
      items: [
        { name: 'Agua mineral', quantity: 12, unitPrice: 700 },
        { name: 'Garantía de bidón', quantity: 2, unitPrice: 3000, exemptIndicator: 3 },
      ],
    },
    'a global discount and a reference': {
      items: [{ name: 'Asesoría exenta', unitPrice: 50000 }],
      globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 10 }],
      references: [setReference],
    },
    [CUSTOMS_MARKED_ZERO]: { ...customsMarkedZero, items: [{ name: 'Asesoría exenta', unitPrice: 50000 }] },
  },
  43: {
    'a commission with its net, exempt and VAT values': {
      items: [settledLine],
      commissions: [
        { kind: 'commission', description: 'Comisión 10%', rate: 10, netValue: 1000, exemptValue: 0, vatValue: 190 },
      ],
    },
    'another charge with its net and exempt values, and a reference': {
      items: [{ name: 'Venta por cuenta de terceros', unitPrice: 100, settledDocumentType: '39' }],
      commissions: [{ kind: 'otherCharge', description: 'Flete', netValue: 10, exemptValue: 0 }],
      references: [setReference],
    },
    'a commission with only a net value: its exempt value is written as zero and its VAT worked out': {
      items: [settledLine],
      commissions: [{ kind: 'commission', description: 'Comisión 10%', rate: 10, netValue: 1000 }],
    },
    'a commission with a net and a VAT value, and another charge with only an exempt value': {
      items: [settledLine],
      commissions: [
        { kind: 'commission', description: 'Comisión 10%', rate: 10, netValue: 1000, vatValue: 190 },
        { kind: 'otherCharge', description: 'Flete', exemptValue: 10 },
      ],
    },
    'charges equal to what it settles, so a total of zero': {
      items: [settledLine],
      commissions: [{ kind: 'commission', description: 'Comisión 100%', rate: 100, netValue: 10000 }],
    },
    'charges above what it settles, so a negative total': {
      items: [settledLine],
      commissions: [
        { kind: 'commission', description: 'Comisión 100%', rate: 100, netValue: 10000 },
        { kind: 'otherCharge', description: 'Bodegaje', exemptValue: 500 },
      ],
    },
    'a negative line and a negative commission, which settle a credit note': {
      items: [{ name: 'Nota de crédito liquidada', amount: -10000, settledDocumentType: '61' }],
      commissions: [{ kind: 'commission', description: 'Reverso de comisión', netValue: -1000 }],
    },
    'a negative exempt line and a non-billable one, which the totals leave out': {
      items: [
        settledLine,
        { name: 'Devolución exenta', amount: -500, exempt: true, settledDocumentType: '61' },
        { name: 'Anticipo ya liquidado', amount: -300, exemptIndicator: 2, settledDocumentType: '99' },
      ],
      commissions: [{ kind: 'commission', description: 'Comisión', netValue: 1000 }],
    },
    'no commissions, with the payment and period fields of its header': {
      items: [settledLine],
      subtotals: [{ number: 1, description: 'Ventas', totalAmount: 10000, lines: [1] }],
      options: {
        serviceIndicator: 3,
        paymentTerms: 2,
        payments: [{ date: '2026-12-01', amount: 100, note: 'Cuota 1' }],
        billingPeriod: { from: '2026-11-01', to: '2026-11-30' },
        dueDate: '2026-12-15',
      },
    },
    'prices that include VAT': {
      items: [{ ...settledLine, unitPrice: 11900 }],
      commissions: [{ kind: 'commission', description: 'Comisión', netValue: 1000 }],
      pricesIncludeVat: true,
    },
    'totals given by the caller, with the own and third-party VAT': {
      items: [settledLine],
      commissions: [{ kind: 'commission', description: 'Comisión', netValue: 1000 }],
      totals: {
        netAmount: 10000,
        vatRate: 19,
        vatAmount: 1900,
        ownVatAmount: 190,
        thirdPartyVatAmount: 1710,
        commissions: { netValue: 1000, exemptValue: 0, vatValue: 190 },
        totalAmount: 10710,
      },
    },
    'the 60 lines and the 20 commissions the schema admits': {
      items: Array.from({ length: 60 }, () => settledLine),
      commissions: Array.from({ length: 20 }, () => ({
        kind: 'otherCharge' as const,
        description: 'Cargo',
        netValue: 100,
      })),
    },
  },
  46: {
    'withholds the VAT': {
      items: [{ name: 'Chatarra de fierro', quantity: 300, unitPrice: 1200, additionalTaxCodes: [15] }],
    },
    'without withholding': { items: [{ name: 'Chatarra de fierro', unitPrice: 1200 }], withholdVat: false },
    'withholds part of the VAT, worked out from its code, with the VAT not withheld': {
      items: [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }],
      withholdVat: false,
    },
    'withholds part of the VAT, and states the VAT not withheld': {
      items: [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }],
      totals: {
        netAmount: 10000,
        vatRate: 19,
        vatAmount: 1900,
        withholdings: [{ taxCode: 34, rate: 4, amount: 400 }],
        vatNotWithheld: 1500,
        totalAmount: 11500,
      },
    },
    'a line with a deposit guarantee for containers, which no total takes': {
      items: [
        { name: 'Chatarra de fierro', unitPrice: 1200 },
        { name: 'Garantía de envases', quantity: 10, unitPrice: 150, exemptIndicator: 3 },
      ],
    },
    'the lines of a withholding agent, marked alone and with the bases they declare': {
      items: [
        { name: 'Chatarra de fierro', quantity: 300, unitPrice: 1200, withholdingAgent: {} },
        {
          name: 'Carne en vara',
          unitPrice: 5000,
          exempt: true,
          withholdingAgent: { slaughterBase: 4000, marginBase: 0, finalConsumerPrice: 6500 },
        },
      ],
    },
    'a global discount and a reference': {
      items: [{ name: 'Chatarra de fierro', quantity: 10, unitPrice: 1000, additionalTaxCodes: [15] }],
      globalAdjustments: [{ kind: 'discount', valueType: 'amount', value: 100 }],
      references: [setReference],
    },
    // Formato DTE 2.5 marks the principal 0 on a purchase invoice; `Documento` declares it.
    'on behalf of a principal, which the format marks 0 and the schema takes, and asked for by another RUT': {
      items: [{ name: 'Chatarra de fierro', quantity: 10, unitPrice: 1000, additionalTaxCodes: [15] }],
      principalRut: PRINCIPAL_RUT,
      requesterRut: REQUESTER_RUT,
    },
    // Formato DTE 2.5 marks the two bases 0 on a purchase invoice; `Documento` declares them.
    'the bases of two sectors, which the format marks 0 and the schema takes': {
      items: [{ name: 'Chatarra de fierro', quantity: 10, unitPrice: 1000, additionalTaxCodes: [15] }],
      slaughterBase: 40000,
      marginBase: 30000,
    },
    // Formato DTE 2.5 marks the handling of the wood 0 on a purchase invoice; `Documento` declares it.
    'logs bought with the handling of the wood, which the format marks 0 and the schema takes, and its supplier': {
      issuer: supplied,
      items: [{ ...logs, additionalTaxCodes: [15] }],
      woodHandling: wholeWood,
    },
    [CUSTOMS_MARKED_ZERO]: {
      ...customsMarkedZero,
      items: [{ name: 'Chatarra de fierro', quantity: 10, unitPrice: 1000, additionalTaxCodes: [15] }],
    },
  },
  52: {
    'a sale with its dispatch type and transport': {
      items: [{ name: 'Cajón de manzanas', quantity: 10, unitPrice: 8000 }],
      options: { transferType: 1, dispatchType: 2 },
      transport,
    },
    // Formato DTE 2.5 leaves the three optional on a dispatch guide.
    'a sale with the special credit of construction companies and the two bases, which the format leaves optional': {
      items: [{ name: 'Estructura metálica', quantity: 2, unitPrice: 500000 }],
      options: { transferType: 1 },
      slaughterBase: 40000,
      marginBase: 30000,
      constructionCredit: 123500,
    },
    'an internal transfer at zero, with a driver': {
      items: [{ name: 'Pallet', quantity: 2, unit: 'UN', amount: 0 }],
      options: { transferType: 5 },
      transport: { licensePlate: 'XX1234', driver: { rut: RECEIVER_RUT, name: 'Ana' } },
    },
    'the whole transport area, with the trailer plate and the departure and arrival of 2026': {
      items: [{ name: 'Cajón de manzanas', quantity: 10, unitPrice: 8000 }],
      options: { transferType: 1, dispatchType: 2 },
      transport: wholeTransport,
    },
    'only the departure date of 2026, with a trailer and no time': {
      items: [{ name: 'Pallet', quantity: 2, unit: 'UN', amount: 0 }],
      options: { transferType: 5 },
      transport: { licensePlate: 'XX1234', trailerLicensePlate: 'RR5678', departureDate: '2026-11-15' },
    },
    'a sale with a line of deposit guarantee for containers, which no total takes': {
      items: [
        { name: 'Cerveza retornable', quantity: 24, unitPrice: 900 },
        { name: 'Garantía de envases', quantity: 24, unitPrice: 150, exemptIndicator: 3 },
      ],
      options: { transferType: 1 },
    },
    'a sale for export by a taxpayer the SII authorised, each line priced in another currency': {
      issuer: {
        ...issuer,
        branch: 'Casa matriz',
        exportGuide: { exceptionalTransferCode: 4, authorizationFolio: 1234, authorizationDate: '2025-03-10' },
      },
      items: [
        {
          name: 'Cajón de uva',
          quantity: 10,
          unitPrice: 8000,
          otherCurrency: { unitPrice: 8.5, currency: 'USD', conversionFactor: 941.1765 },
        },
      ],
      options: { transferType: 9 },
      transport,
    },
    'a transfer for export at zero, issued by the exporter': {
      issuer: { ...issuer, exportGuide: { exceptionalTransferCode: 1 } },
      items: [{ name: 'Pallet', quantity: 2, unit: 'UN', amount: 0 }],
      options: { transferType: 8 },
    },
    'a sale of logs with the whole handling of the wood, its supplier and its transport': {
      issuer: supplied,
      items: [logs],
      options: { transferType: 1 },
      transport,
      woodHandling: wholeWood,
    },
    'a transfer of logs that is not a sale, with what the schema requires of the handling of the wood': {
      items: [{ name: logs.name, quantity: 30, unit: 'M3', amount: 0 }],
      options: { transferType: 6 },
      woodHandling: requiredWood,
    },
    // Formato DTE 2.5 marks the requester 0 on a dispatch guide; `Documento` declares it.
    'a sale on behalf of a principal, asked for by another RUT, which the format marks 0 and the schema takes': {
      items: [{ name: 'Cajón de manzanas', quantity: 10, unitPrice: 8000 }],
      options: { transferType: 1 },
      principalRut: PRINCIPAL_RUT,
      requesterRut: REQUESTER_RUT,
      transport,
    },
    // The customs area and the issuer's additional identifier on each transfer type, whole or in part.
    "a sale with the whole customs area, the whole transport, the issuer's additional identifier and its supplier": {
      issuer: { ...supplied, additionalId: ADDITIONAL_ID },
      items: [crate],
      options: { transferType: 1, dispatchType: 2 },
      transport: { ...wholeTransport, customs: wholeCustoms },
    },
    'a sale still to be made, with the route and the ports alone': {
      items: [crate],
      options: { transferType: 2 },
      transport: { ...transport, customs: { transportRoute: 1, loadingPort: 906, unloadingPort: 211 } },
    },
    // Formato DTE 2.5 asks a guide for the unit of its gross weight on a transfer for export alone (field 91).
    'a sale still to be made, with the gross weight and without its unit': {
      items: [crate],
      options: { transferType: 2 },
      transport: { customs: { grossWeight: 18450.75 } },
    },
    "a consignment, with the issuer's additional identifier alone": {
      issuer: identified,
      items: [crate],
      options: { transferType: 3 },
    },
    'a free delivery, with the weights and their units alone': {
      items: [crate],
      options: { transferType: 4 },
      transport: {
        customs: {
          tare: 2200,
          tareUnit: 6,
          grossWeight: 18450.75,
          grossWeightUnit: 6,
          netWeight: 16250.5,
          netWeightUnit: 6,
        },
      },
    },
    'an internal transfer at zero, with a container and no marks': {
      items: [palletAtZero],
      options: { transferType: 5 },
      transport: {
        customs: {
          totalPackages: 1,
          packages: [
            { code: 75, count: 1, containerId: 'MSCU1234565', seal: 'SL-0098', sealIssuer: 'Aduana de Chile' },
          ],
        },
      },
    },
    'another transfer that is not a sale, with the count of items and the countries alone': {
      items: [palletAtZero],
      options: { transferType: 6 },
      transport: { customs: { totalItems: 1, receiverCountry: 225, destinationCountry: 225 } },
    },
    "a return, with the carrier alone and the issuer's additional identifier": {
      issuer: identified,
      items: [crate],
      options: { transferType: 7 },
      transport: {
        ...transport,
        customs: { transportName: 'Camión 12', carrierRut: RECEIVER_RUT, carrierName: 'Fletes Sur' },
      },
    },
    "a transfer for export at zero, with the customs area of an export and the issuer's additional identifier": {
      issuer: { ...identified, exportGuide: { exceptionalTransferCode: 1 } },
      items: [palletAtZero],
      options: { transferType: 8 },
      transport: { customs: goodsCustoms },
    },
    'a sale for export with the whole customs area, each line priced in another currency': {
      issuer: {
        ...identified,
        branch: 'Casa matriz',
        exportGuide: { exceptionalTransferCode: 4, authorizationFolio: 1234, authorizationDate: '2025-03-10' },
      },
      items: [
        {
          name: 'Cajón de uva',
          quantity: 10,
          unitPrice: 8000,
          otherCurrency: { unitPrice: 8.5, currency: 'USD', conversionFactor: 941.1765 },
        },
      ],
      options: { transferType: 9 },
      transport: { ...wholeTransport, customs: wholeCustoms },
    },
    // An area given empty writes no element of its own and is none on a guide; the transport that carried it alone is
    // written empty, every element of `Transporte` being optional, and it validates.
    'a sale with an empty customs area, written as an empty transport': {
      items: [crate],
      options: { transferType: 1 },
      transport: { customs: {} },
    },
  },
  56: {
    'a global surcharge, referencing the invoice': {
      items: [{ name: 'Interés por mora', unitPrice: 10000 }],
      globalAdjustments: [{ kind: 'surcharge', valueType: 'amount', value: 2500 }],
      references: [{ ...invoiceReference, code: 3, reason: 'Corrige monto' }],
    },
    'withholds the VAT, referencing a purchase invoice': {
      items: [{ name: 'Chatarra de fierro', quantity: 10, unitPrice: 1000, additionalTaxCodes: [15] }],
      references: [purchaseReference],
      withholdVat: true,
    },
    'withholds part of the VAT of a purchase invoice, worked out from its code': {
      items: [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }],
      references: [purchaseReference],
    },
    // `GrntDep` comes before `Comisiones` in `Totales`.
    'a deposit guarantee for containers and a commission': {
      items: [
        { name: 'Cerveza retornable', quantity: 24, unitPrice: 900 },
        { name: 'Garantía de envases', quantity: 24, unitPrice: 150, exemptIndicator: 3 },
      ],
      commissions: [{ kind: 'commission', description: 'Comisión', netValue: 1000 }],
      references: [{ ...invoiceReference, code: 3, reason: 'Corrige monto' }],
    },
    'on behalf of a principal, asked for by another RUT': {
      items: [{ name: 'Interés por mora', unitPrice: 10000 }],
      principalRut: PRINCIPAL_RUT,
      requesterRut: REQUESTER_RUT,
      references: [{ ...invoiceReference, code: 3, reason: 'Corrige monto' }],
    },
    'the special credit of construction companies, referencing the invoice': {
      items: [{ name: 'Reajuste estado de pago N° 3', unitPrice: 1000000 }],
      constructionCredit: 123500,
      references: [{ ...invoiceReference, code: 3, reason: 'Corrige monto' }],
    },
    // Formato DTE 2.5 marks the handling of the wood 0 on a debit note; `Documento` declares it.
    'the handling of the wood, which the format marks 0 and the schema takes, and a commission after it': {
      issuer: supplied,
      items: [{ name: 'Flete adicional', unitPrice: 50000 }],
      references: [{ ...invoiceReference, code: 3, reason: 'Corrige monto' }],
      commissions: [{ kind: 'commission', description: 'Comisión', netValue: 1000 }],
      woodHandling: requiredWood,
    },
    [CUSTOMS_MARKED_ZERO]: {
      ...customsMarkedZero,
      items: [{ name: 'Flete adicional', unitPrice: 50000 }],
      references: [{ ...invoiceReference, code: 3, reason: 'Corrige monto' }],
    },
  },
  61: {
    // `CredEC` comes after `IVANoRet` and before `GrntDep` in `Totales`.
    'a VAT not withheld, the special credit of construction companies and a deposit guarantee, by hand': {
      items: [
        { name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] },
        { name: 'Garantía de sacos', quantity: 10, unitPrice: 150, exemptIndicator: 3 },
      ],
      references: [purchaseReference],
      totals: {
        netAmount: 10000,
        vatRate: 19,
        vatAmount: 1900,
        withholdings: [{ taxCode: 34, rate: 4, amount: 400 }],
        vatNotWithheld: 1500,
        constructionCredit: 1000,
        depositGuarantee: 1500,
        totalAmount: 12000,
      },
    },
    'cancels an invoice, referencing it and the SET': {
      items: [{ name: 'Plan anual', unitPrice: 100000 }],
      references: [setReference, { ...invoiceReference, code: 1, reason: 'Anula factura' }],
    },
    'corrects a text at zero': {
      items: [{ name: 'Corrige giro del receptor', amount: 0 }],
      references: [{ ...invoiceReference, code: 2, reason: 'Corrige giro' }],
    },
    'a global reference and a global discount': {
      items: [{ name: 'Devolución', unitPrice: 1000 }],
      references: [{ ...invoiceReference, global: true, code: 3, reason: 'Descuento por volumen' }],
      globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 10, description: 'Desc. global' }],
    },
    'withholds the VAT, referencing a purchase invoice': {
      items: [{ name: 'Chatarra de fierro', quantity: 10, unitPrice: 1000, additionalTaxCodes: [15] }],
      references: [purchaseReference],
      withholdVat: true,
    },
    'withholds part of the VAT of a purchase invoice, worked out from its code': {
      items: [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }],
      references: [purchaseReference],
    },
    'cancels an invoice issued on behalf of a principal and asked for by another RUT': {
      items: [{ name: 'Plan anual', unitPrice: 100000 }],
      principalRut: PRINCIPAL_RUT,
      requesterRut: REQUESTER_RUT,
      references: [{ ...invoiceReference, code: 1, reason: 'Anula factura' }],
    },
    // Formato DTE 2.5 marks the handling of the wood 0 on a credit note; `Documento` declares it.
    'cancels an invoice of logs with the handling of the wood, which the format marks 0 and the schema takes': {
      issuer: supplied,
      items: [logs],
      references: [{ ...invoiceReference, code: 1, reason: 'Anula factura' }],
      woodHandling: wholeWood,
    },
    [CUSTOMS_MARKED_ZERO]: {
      ...customsMarkedZero,
      items: [{ name: 'Plan anual', unitPrice: 100000 }],
      references: [{ ...invoiceReference, code: 1, reason: 'Anula factura' }],
    },
  },
  110: {
    'goods with packages and a container, in dollars, with the totals in pesos': {
      ...exportBase,
      items: [
        { name: 'Uva de mesa', quantity: 800, unit: 'KN', unitPrice: 12.25, codes: [{ type: 'INT1', value: 'UV-1' }] },
        { name: 'Pallet de madera', quantity: 1, unit: 'U', unitPrice: 2700.5 },
      ],
      transport: { customs: goodsCustoms },
      options: { paymentTerms: 2, exportPaymentTerms: '1', dueDate: '2026-12-15' },
      exchangeRate: 950.25,
    },
    'freight and insurance in the customs area and as two global surcharges on the exempt amount': {
      ...exportBase,
      items: [{ name: 'Salmón congelado', quantity: 1000.5, unit: 'KN', unitPrice: 9.875 }],
      transport: { customs: { ...goodsCustoms, saleClause: 1, freight: 1250.1234, insurance: 75.5 } },
      globalAdjustments: [
        { kind: 'surcharge', valueType: 'amount', value: 1250.12, description: 'Flete', exemptIndicator: 1 },
        { kind: 'surcharge', valueType: 'amount', value: 75.5, description: 'Seguro', exemptIndicator: 1 },
      ],
      exchangeRate: 948.5,
    },
    'a line surcharge, a line discount and a global discount in percent': {
      ...exportBase,
      currency: 'EURO',
      items: [
        { name: 'Vino tinto', quantity: 120, unit: 'BOT', unitPrice: 8.4, surchargePercent: 10 },
        { name: 'Vino blanco', quantity: 60, unit: 'BOT', unitPrice: 7.2, discountPercent: 5 },
      ],
      transport: { customs: goodsCustoms },
      globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 2.5, exemptIndicator: 1 }],
    },
    'services rendered abroad: no quantity or unit, no sale clause, with the issuer and receiver identifiers': {
      ...exportBase,
      issuer: { ...issuer, additionalBranchCode: 'CL-01', additionalId: 'EXP-7' },
      receiver: { ...foreignReceiver, foreign: { ...foreignReceiver.foreign, additionalId: 'VAT-US-1' } },
      items: [{ name: 'Desarrollo de software a medida', amount: 15000 }],
      transport: { customs: { transportRoute: 4, receiverCountry: 225, destinationCountry: 225 } },
      options: {
        serviceIndicator: 3,
        paymentTermsCode: 'FRF',
        paymentTermsNote: 'Fecha de recepción',
        paymentTermsDays: 30,
      },
      exchangeRate: 950,
    },
    'samples without payment: a total of zero': {
      ...exportBase,
      items: [{ name: 'Muestra de aceite de oliva', quantity: 6, unit: 'BOT', unitPrice: 15 }],
      transport: { customs: { ...goodsCustoms, packages: undefined, totalPackages: 1 } },
      options: { exportPaymentTerms: '21' },
    },
    'the smallest valid document': {
      ...exportBase,
      receiver: { rut: FOREIGN_RECEIVER_RUT, businessName: 'Andes Trading LLC', address: 'Calle 1', city: 'Lima' },
      items: [{ name: 'Asesoría', amount: 100 }],
      transport: { customs: { transportRoute: 4, receiverCountry: 219 } },
      options: { serviceIndicator: 4 },
    },
    'lines priced in pesos too: one with its factor, discount and surcharge, one with its amount given': {
      ...exportBase,
      receiver: { rut: FOREIGN_RECEIVER_RUT, businessName: 'Andes Trading LLC', address: 'Calle 1', city: 'Lima' },
      items: [
        {
          name: 'Desarrollo de software a medida',
          quantity: 2,
          unitPrice: 7500,
          otherCurrency: {
            unitPrice: 7126875.1234,
            currency: 'CLP',
            conversionFactor: 950.25,
            discount: 1000.5,
            surcharge: 250.25,
          },
        },
        { name: 'Asesoría', amount: 100, otherCurrency: { unitPrice: 95025, currency: 'CLP', amount: 95025 } },
      ],
      transport: { customs: { transportRoute: 4, receiverCountry: 219 } },
      options: { serviceIndicator: 4 },
    },
  },
  111: {
    'raises the price, referencing the export invoice': {
      ...exportBase,
      items: [{ name: 'Diferencia de precio', amount: 250.75 }],
      references: [{ ...exportInvoiceReference, code: 3, reason: 'Corrige monto', otherAdditionalId: 'REF-1' }],
      exchangeRate: 950.25,
    },
    'the smallest valid document': {
      ...exportBase,
      receiver: { rut: FOREIGN_RECEIVER_RUT, businessName: 'Andes Trading LLC', address: 'Calle 1' },
      items: [{ name: 'Interés', amount: 1 }],
      references: [{ ...exportInvoiceReference, code: 3 }],
    },
  },
  112: {
    'cancels the export invoice, with its customs area and the totals in pesos': {
      ...exportBase,
      items: [{ name: 'Uva de mesa', quantity: 800, unit: 'KN', unitPrice: 12.25 }],
      transport: { customs: goodsCustoms },
      references: [{ ...exportInvoiceReference, code: 1, reason: 'Anula factura de exportación' }],
      exchangeRate: 950.25,
    },
    'a discount on the exempt amount, referencing the export invoice and the SET': {
      ...exportBase,
      items: [{ name: 'Descuento por calidad', amount: 500 }],
      globalAdjustments: [{ kind: 'discount', valueType: 'amount', value: 10.5, exemptIndicator: 1 }],
      references: [setReference, { ...exportInvoiceReference, code: 3, reason: 'Corrige monto' }],
    },
  },
}

describe.each(Object.entries(VARIANTS))('type %s', (type, variants) => {
  const entries = Object.entries(variants)
  // Issuing signs twice with node-forge, so each variant is issued once, by the first test that needs it.
  const signed: SignedDocument[] = []
  const issued = (index: number): SignedDocument =>
    (signed[index] ??= issue({ ...base, ...entries[index][1], type: Number(type) as DocumentType, folio: index + 1 }))

  test.each(entries.map(([name], index) => [name, index] as const))(
    '%s: the signed document validates against DTE_v10.xsd',
    async (_name, index) => {
      expect(await validateAgainstXsd(issued(index).xml, 'DTE')).toEqual([])
    },
  )

  test('every variant together in one signed envelope validates against EnvioDTE_v10.xsd', async () => {
    expect(await validateAgainstXsd(envelopeXml(entries.map((_, index) => issued(index))), 'EnvioDTE')).toEqual([])
  })

  // An export document is signed over `Exportaciones` and stamped with the total it writes: both verify, by the
  // signature alone, by the stamp against the CAF, and as a received document.
  if (Number(type) >= 110)
    test.each(entries.map(([name], index) => [name, index] as const))(
      '%s: its signature and its stamp verify',
      (_name, index) => {
        const document = issued(index)
        const caf = parseCaf(fixtureText('caf-33.xml').replace(/<TD>33<\/TD>/, `<TD>${type}</TD>`))
        expect(verifyDocumentSignature(document.xml).valid).toBe(true)
        expect(verifyTed(document.ted.xml, caf)).toBe(true)
        expect(document.xml).toContain(`<MntTotal>${document.header.totals.totalAmount}</MntTotal>`)
        expect(document.ted.xml).toContain(`<MNT>${document.header.totals.totalAmount}</MNT>`)
        const [received] = verifyReceivedDocuments(document.xml, { environment: 'certification' }).documents
        expect(received).toMatchObject({ totalAmount: document.header.totals.totalAmount })
        expect(received.signature.valid).toBe(true)
        expect(received.ted).toEqual({ found: true, signatureValid: true, mismatches: [], valid: true })
      },
    )
})

// Formato DTE 2.5, field 118: `IVANoRet`, which `Documento` declares between `ImptoReten` and `CredEC` as an
// `MntImpType`, a whole number from one up.
describe('the VAT not withheld a purchase invoice and its notes work out', () => {
  let signed: SignedDocument[] | undefined
  const documents = (): SignedDocument[] =>
    (signed ??= ([46, 56, 61] as const).map((type, index) =>
      issue({
        ...base,
        type,
        folio: 81 + index,
        items: [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }],
        references: type === 46 ? [] : [purchaseReference],
        withholdVat: false,
      }),
    ))

  test('a 46, a 56 and a 61 write it after their withholdings and validate, alone and in one envelope', async () => {
    for (const document of documents()) {
      expect(document.xml).toContain('</ImptoReten><IVANoRet>1500</IVANoRet><MntTotal>11500</MntTotal>')
      expect(await validateAgainstXsd(document.xml, 'DTE')).toEqual([])
    }
    expect(await validateAgainstXsd(envelopeXml(documents()), 'EnvioDTE')).toEqual([])
  })

  test('one of zero fails it, so none is written at zero', async () => {
    const xml = documents()[0].xml.replace('<IVANoRet>1500</IVANoRet>', '<IVANoRet>0</IVANoRet>')
    expect(await validateAgainstXsd(xml, 'DTE')).toEqual([
      expect.stringContaining("Element '{http://www.sii.cl/SiiDte}IVANoRet': '0' is not a valid value"),
    ])
  })
})

// What `createDocument` refuses or rewrites because the schema would reject it. If a new `DTE_v10.xsd` admits these,
// the test fails and the model can follow.
describe('what the schema refuses in the transport of a guide', () => {
  let guide: SignedDocument | undefined
  const issued = (): SignedDocument =>
    (guide ??= issue({
      ...base,
      type: 52,
      folio: 99,
      items: [{ name: 'Cajón de manzanas', quantity: 10, unitPrice: 8000 }],
      options: { transferType: 1 },
      transport: wholeTransport,
    }))

  // Res. Ex. 144/2026 names three transfer types, a transfer of more than one day as a sale or not and an outsourced
  // transfer, and neither it nor the Formato gives them a code. The schema admits 1 to 9, so a code after 9 fails.
  test.each([10, 11, 12])('IndTraslado %p, past the 9 the schema admits, fails it', async (code) => {
    const xml = issued().xml.replace('<IndTraslado>1</IndTraslado>', `<IndTraslado>${code}</IndTraslado>`)
    expect(await validateAgainstXsd(xml, 'DTE')).toEqual([
      expect.stringContaining(
        `The value '${code}' is not an element of the set {'1', '2', '3', '4', '5', '6', '7', '8', '9'}`,
      ),
    ])
  })

  test('HraSalida needs its seconds, so a time given as HH:MM is written with :00', async () => {
    const xml = issued().xml
    expect(xml).toContain('<HraSalida>08:30:00</HraSalida>')
    expect(await validateAgainstXsd(xml.replace('08:30:00', '08:30'), 'DTE')).toEqual([
      expect.stringContaining("Element '{http://www.sii.cl/SiiDte}HraSalida': '08:30' is not a valid value"),
    ])
  })
})

// The three of a receipt's line, `ItemEspectaculo`, `RUTMandante` and `InfoTicket`, each written where the receipt has
// it: `DTE_v10.xsd` declares none of them in the `Detalle` of `Documento`, `Liquidacion` or `Exportaciones`.
const RECEIPT_LINE_ELEMENTS: string[][] = [
  ['ItemEspectaculo', '<ItemEspectaculo>01</ItemEspectaculo><NmbItem>', '<NmbItem>'],
  ['RUTMandante', `<RUTMandante>${PRINCIPAL_RUT}</RUTMandante><NmbItem>`, '<NmbItem>'],
  [
    'InfoTicket',
    '</NmbItem><InfoTicket><FolioTicket>1</FolioTicket><FchGenera>2026-11-15T10:42:07</FchGenera><NmbEvento>Gala</NmbEvento><TpoTicket>General</TpoTicket><CdgEvento>G1</CdgEvento><FchEvento>2026-12-19T21:30:00</FchEvento><LugarEvento>Sala</LugarEvento><UbicEvento>Platea</UbicEvento></InfoTicket>',
    '</NmbItem>',
  ],
]

// `IndMntNeto` and `RUTProvSW` are a receipt's: `EnvioBOLETA_v11.xsd` declares them and `DTE_v10.xsd` does not, so
// `createDocument` refuses `options.netAmountsIndicator` and `softwareProviderRut` on every type but 39 and 41, and the
// three of a receipt's line on every type but 39 and 41 too.
describe('what only the schema of receipts declares', () => {
  const ns = (element: string): string => `{http://www.sii.cl/SiiDte}${element}`
  let signed: SignedDocument | undefined
  const invoice = (): string =>
    (signed ??= issue({ ...base, type: 33, folio: 94, items: [{ name: 'Plan anual', unitPrice: 100000 }] })).xml

  test.each([
    ['IndMntNeto', '<IndMntNeto>2</IndMntNeto></IdDoc>', '</IdDoc>'],
    ['RUTProvSW', `</Receptor><RUTProvSW>${RECEIVER_RUT}</RUTProvSW>`, '</Receptor>'],
    ...RECEIPT_LINE_ELEMENTS,
  ])('%s on an invoice fails it', async (element, written, anchor) => {
    expect(await validateAgainstXsd(invoice(), 'DTE')).toEqual([])
    expect(await validateAgainstXsd(invoice().replace(anchor, written), 'DTE')).toEqual([
      expect.stringContaining(`Element '${ns(element)}': This element is not expected.`),
    ])
  })
})

// `Documento` declares `RUTMandante` between `Emisor` and `Receptor`, and `RUTSolicita` between `Receptor` and
// `Transporte`; `createDocument` writes them there, and the schema holds them to that order.
describe('the principal and the requester under Documento', () => {
  const ns = (element: string): string => `{http://www.sii.cl/SiiDte}${element}`
  let signed: SignedDocument | undefined
  const invoice = (): string =>
    (signed ??= issue({
      ...base,
      type: 33,
      folio: 91,
      principalRut: PRINCIPAL_RUT,
      requesterRut: REQUESTER_RUT,
      items: [{ name: 'Cajón', quantity: 10, unitPrice: 8000 }],
      transport,
    })).xml
  const principal = `<RUTMandante>${PRINCIPAL_RUT}</RUTMandante>`
  const requester = `<RUTSolicita>${REQUESTER_RUT}</RUTSolicita>`

  test('they are written where the schema declares them, and the document validates', async () => {
    expect(invoice()).toContain(`</Emisor>${principal}<Receptor>`)
    expect(invoice()).toContain(`</Receptor>${requester}<Transporte>`)
    expect(await validateAgainstXsd(invoice(), 'DTE')).toEqual([])
  })

  test.each([
    ['RUTMandante', 'after the receiver', principal, '</Receptor>', `</Receptor>${principal}`],
    ['RUTSolicita', 'before the receiver', requester, '<Receptor>', `${requester}<Receptor>`],
  ])('%s %s fails it', async (element, _where, moved, anchor, written) => {
    const xml = invoice().replace(moved, '').replace(anchor, written)
    expect(xml).not.toBe(invoice())
    expect(await validateAgainstXsd(xml, 'DTE')).toEqual([
      expect.stringContaining(`Element '${ns(element)}': This element is not expected.`),
    ])
  })
})

// `Documento`, `Liquidacion` and `Exportaciones` each declare `Telefono` and `CorreoEmisor` in `Emisor` and
// `CorreoRecep` in `Receptor`, with the same types: the phone a `FonoType` held to 20 characters, at most twice, and each
// e-mail a `MailType` of 80. `createDocument` holds them to that before stamping; past it is written here by hand into
// a signed document, to show the rejection.
describe("the issuer's phone and e-mail and the receiver's e-mail under each root", () => {
  const ns = (element: string): string => `{http://www.sii.cl/SiiDte}${element}`
  const phone = '+56 2 2345 6789 / 12'
  const issuerEmail = `ventas.${'v'.repeat(62)}@example.cl`
  const receiverEmail = `"o'brien"+${'r'.repeat(59)}@example.cl`
  const inputs: Record<number, Variant> = {
    33: { items: [{ name: 'Plan anual', unitPrice: 100000 }] },
    34: { items: [{ name: 'Asesoría exenta', unitPrice: 50000 }] },
    46: { items: [{ name: 'Leña', quantity: 10, unitPrice: 5000 }] },
    52: { items: [{ name: 'Cajón', quantity: 10, unitPrice: 8000 }], options: { transferType: 1 } },
    56: { items: [{ name: 'Interés', unitPrice: 1000 }], references: [{ ...invoiceReference, code: 3 }] },
    61: { items: [{ name: 'Devolución', unitPrice: 1000 }], references: [{ ...invoiceReference, code: 3 }] },
    43: { items: [settledLine] },
    110: {
      ...exportBase,
      items: [{ name: 'Asesoría', amount: 100 }],
      transport: { customs: { transportRoute: 4, receiverCountry: 225 } },
      options: { serviceIndicator: 4 },
    },
    111: {
      ...exportBase,
      items: [{ name: 'Diferencia', amount: 10.5 }],
      references: [{ ...exportInvoiceReference, code: 3 }],
    },
    112: {
      ...exportBase,
      items: [{ name: 'Diferencia', amount: 10.5 }],
      references: [{ ...exportInvoiceReference, code: 3 }],
    },
  }
  const signed: Record<number, SignedDocument> = {}
  const issued = (type: number): string => {
    const variant = inputs[type]
    signed[type] ??= issue({
      ...base,
      ...variant,
      type: type as DocumentType,
      folio: 95,
      issuer: { ...issuer, phone, email: issuerEmail },
      receiver: { ...(variant.receiver ?? receiver), email: receiverEmail },
    })
    return signed[type].xml
  }
  const TYPES = Object.keys(inputs).map(Number)

  test.each(TYPES)('a %p with each at its limit validates', async (type) => {
    expect(issued(type)).toContain(`<Telefono>${phone}</Telefono><CorreoEmisor>${issuerEmail}</CorreoEmisor>`)
    expect(issued(type)).toContain(`<CorreoRecep>&quot;o&apos;brien&quot;+${'r'.repeat(59)}@example.cl</CorreoRecep>`)
    expect(await validateAgainstXsd(issued(type), 'DTE')).toEqual([])
  })

  test.each(TYPES)('a %p with each one character past it fails it', async (type) => {
    const xml = issued(type)
      .replace(`<Telefono>${phone}</Telefono>`, `<Telefono>${phone}3</Telefono>`)
      .replace(`<CorreoEmisor>${issuerEmail}`, `<CorreoEmisor>a${issuerEmail}`)
      .replace('<CorreoRecep>', '<CorreoRecep>a')
    const past = (element: string, length: number, limit: number) =>
      `Schemas validity error : Element '${ns(element)}': [facet 'maxLength'] The value has a length of '${length}'; this exceeds the allowed maximum length of '${limit}'.`
    expect(await validateAgainstXsd(xml, 'DTE')).toEqual([
      expect.stringContaining(past('Telefono', 21, 20)),
      expect.stringContaining(past('CorreoEmisor', 81, 80)),
      expect.stringContaining(past('CorreoRecep', 81, 80)),
    ])
  })

  // `Telefono` comes up to twice: two given as a list are written as two elements, and the schema takes no third.
  test.each(TYPES)('a %p with two phones validates, and a third fails it', async (type) => {
    const variant = inputs[type]
    const { xml } = issue({
      ...base,
      ...variant,
      type: type as DocumentType,
      folio: 96,
      issuer: { ...issuer, phone: ['2345 6789', '2345 6780'], email: issuerEmail },
      receiver: { ...(variant.receiver ?? receiver), email: receiverEmail },
    })
    expect(xml).toContain('<Telefono>2345 6789</Telefono><Telefono>2345 6780</Telefono><CorreoEmisor>')
    expect(await validateAgainstXsd(xml, 'DTE')).toEqual([])
    const three = xml.replace('<CorreoEmisor>', '<Telefono>2345 6781</Telefono><CorreoEmisor>')
    expect(await validateAgainstXsd(three, 'DTE')).toEqual([
      expect.stringContaining(`Element '${ns('Telefono')}': This element is not expected.`),
    ])
  })
})

// `Documento` declares `IdAdicEmisor` at the end of `Emisor`, before `RUTProveedor`, and `Aduana` in `Transporte`,
// after `CiudadDest` and before `FchSalida`; `createDocument` writes them there, and the schema holds them to that order
// and to the length of the identifier.
describe("the customs area and the issuer's additional identifier under Documento", () => {
  const ns = (element: string): string => `{http://www.sii.cl/SiiDte}${element}`
  let signed: SignedDocument | undefined
  const guide = (): string =>
    (signed ??= issue({
      ...base,
      type: 52,
      folio: 93,
      issuer: { ...supplied, additionalId: ADDITIONAL_ID },
      items: [crate],
      options: { transferType: 1 },
      transport: { ...wholeTransport, customs: { transportRoute: 1, loadingPort: 906, unloadingPort: 211 } },
    })).xml
  const rejected = async (xml: string): Promise<readonly string[]> => {
    expect(await validateAgainstXsd(guide(), 'DTE')).toEqual([])
    expect(xml).not.toBe(guide())
    return validateAgainstXsd(xml, 'DTE')
  }
  const id = `<IdAdicEmisor>${ADDITIONAL_ID}</IdAdicEmisor>`
  const area =
    '<Aduana><CodViaTransp>1</CodViaTransp><CodPtoEmbarque>906</CodPtoEmbarque><CodPtoDesemb>211</CodPtoDesemb></Aduana>'

  test('they are written where the schema declares them, and the document validates', async () => {
    expect(guide()).toContain(`</CiudadOrigen>${id}<RUTProveedor>`)
    expect(guide()).toContain(`</CiudadDest>${area}<FchSalida>`)
    expect(await validateAgainstXsd(guide(), 'DTE')).toEqual([])
  })

  test.each([
    ['IdAdicEmisor', 'after the supplier', id, '</Emisor>', `${id}</Emisor>`],
    ['Aduana', 'after the departure', area, '<HraSalida>', `${area}<HraSalida>`],
  ])('%s %s fails it', async (element, _where, moved, anchor, written) => {
    const xml = guide().replace(moved, '').replace(anchor, written)
    expect(await rejected(xml)).toEqual([expect.stringContaining(`Element '${ns(element)}'`)])
  })

  test('an identifier of 21 characters fails it: the schema takes 20', async () => {
    const xml = guide().replace(id, `<IdAdicEmisor>${'E'.repeat(21)}</IdAdicEmisor>`)
    expect(await rejected(xml)).toEqual([expect.stringContaining(`Element '${ns('IdAdicEmisor')}'`)])
  })
})

// `Documento` declares `RUTProveedor` and `RznSocProveedor` at the end of `Emisor`, and `ManejoMadera` after
// `Referencia` and before `Comisiones` and `TED`; `createDocument` writes them there. What it refuses in the block
// because the schema refuses it is written here by hand into a signed invoice, to show the rejection.
describe('the handling of the wood and the supplier under Documento', () => {
  const ns = (element: string): string => `{http://www.sii.cl/SiiDte}${element}`
  let signed: SignedDocument | undefined
  const invoice = (): string =>
    (signed ??= issue({
      ...base,
      type: 33,
      folio: 92,
      issuer: supplied,
      items: [logs],
      references: [{ documentType: 52, folio: 31, date: '2026-11-14' }],
      woodHandling: wholeWood,
    })).xml
  const rejected = async (xml: string): Promise<readonly string[]> => {
    expect(await validateAgainstXsd(invoice(), 'DTE')).toEqual([])
    expect(xml).not.toBe(invoice())
    return validateAgainstXsd(xml, 'DTE')
  }
  const supplier = `<RUTProveedor>${SUPPLIER_RUT}</RUTProveedor><RznSocProveedor>Forestal Los Coigües Ltda</RznSocProveedor>`
  const block = (): string => /<ManejoMadera>.*<\/ManejoMadera>/.exec(invoice())?.[0] ?? ''

  test('they are written where the schema declares them, and the document validates', async () => {
    expect(invoice()).toContain(`</CiudadOrigen>${supplier}</Emisor>`)
    expect(invoice()).toMatch(/<\/Referencia>\n<ManejoMadera><ComunaRolOrigen>10203<\/ComunaRolOrigen>/)
    expect(invoice()).toContain('<SistemareferenciaMadera>1</SistemareferenciaMadera></ManejoMadera><TED')
    expect(await validateAgainstXsd(invoice(), 'DTE')).toEqual([])
  })

  test('the supplier before the city fails it: nothing of the issuer follows the supplier', async () => {
    const xml = invoice().replace(supplier, '').replace('<CiudadOrigen>', `${supplier}<CiudadOrigen>`)
    expect(await rejected(xml)).toEqual([
      expect.stringContaining(`Element '${ns('CiudadOrigen')}': This element is not expected.`),
    ])
  })

  test('the block before the references fails it', async () => {
    const xml = invoice().replace(block(), '').replace('<Referencia>', `${block()}<Referencia>`)
    expect(await rejected(xml)).toEqual([
      expect.stringContaining(`Element '${ns('Referencia')}': This element is not expected.`),
    ])
  })

  // What `createDocument` refuses because the schema refuses it, each written by hand into the block.
  test.each([
    ['a commune of seven digits', '<ComunaRolOrigen>10203<', '<ComunaRolOrigen>1020300<', 'ComunaRolOrigen'],
    ['a block of zero', '<MnzRolOrigen>15<', '<MnzRolOrigen>0<', 'MnzRolOrigen'],
    [
      'a reference system of 10',
      '<SistemareferenciaMadera>1<',
      '<SistemareferenciaMadera>10<',
      'SistemareferenciaMadera',
    ],
    [
      'a reference system of 0',
      '<SistemareferenciaMadera>1<',
      '<SistemareferenciaMadera>0<',
      'SistemareferenciaMadera',
    ],
    ['a plan of 41 characters', '<CodPlanConaf>PM-0451/2025<', `<CodPlanConaf>${'P'.repeat(41)}<`, 'CodPlanConaf'],
    [
      'a notice of 41 characters',
      '<AvisoEjecucionFaena>AEF-0217<',
      `<AvisoEjecucionFaena>${'A'.repeat(41)}<`,
      'AvisoEjecucionFaena',
    ],
    [
      'a latitude of 31 characters',
      '<LatitudOrigenMadera>-38.61742<',
      `<LatitudOrigenMadera>${'1'.repeat(31)}<`,
      'LatitudOrigenMadera',
    ],
  ])('%s fails it', async (_name, from, to, element) => {
    expect(await rejected(invoice().replace(from, to))).toEqual([expect.stringContaining(`Element '${ns(element)}'`)])
  })

  test.each([
    ['CodPlanConaf', /<CodPlanConaf>[^<]*<\/CodPlanConaf>/],
    ['SistemareferenciaMadera', /<SistemareferenciaMadera>[^<]*<\/SistemareferenciaMadera>/],
    ['LatitudOrigenMadera', /<LatitudOrigenMadera>[^<]*<\/LatitudOrigenMadera>/],
  ])('a block without %s fails it: the schema asks for it', async (element, written) => {
    expect(await rejected(invoice().replace(written, ''))).toEqual([expect.stringContaining(ns(element))])
  })
})

// A settlement invoice has a root of its own, `Liquidacion`, which declares less than `Documento` does. What follows
// is what `createDocument` refuses, requires or completes on a 43 because the schema would reject the document, each
// written by hand into a signed one to show the rejection. If a new `DTE_v10.xsd` admits one, its test fails and the
// model can follow.
describe('what the schema refuses in a settlement invoice', () => {
  const ns = (element: string): string => `{http://www.sii.cl/SiiDte}${element}`
  let signed: SignedDocument | undefined
  const settlement = (): string =>
    (signed ??= issue({
      ...base,
      type: 43,
      folio: 99,
      items: [settledLine],
      references: [invoiceReference],
      commissions: [{ kind: 'commission', description: 'Comisión 10%', rate: 10, netValue: 1000 }],
    })).xml
  const rejected = async (xml: string): Promise<readonly string[]> => {
    expect(await validateAgainstXsd(settlement(), 'DTE')).toEqual([])
    expect(xml).not.toBe(settlement())
    return validateAgainstXsd(xml, 'DTE')
  }

  test('the document it is written into validates, with its totals and its stamp', async () => {
    const xml = settlement()
    expect(xml).toContain('<Comisiones><ValComNeto>1000</ValComNeto><ValComIVA>190</ValComIVA></Comisiones>')
    expect(xml).toContain('<MntTotal>10710</MntTotal>')
    expect(xml).toContain('<MNT>10710</MNT>')
    expect(await validateAgainstXsd(xml, 'DTE')).toEqual([])
  })

  // Each element only `Documento` declares, written where the codec would put it.
  test.each([
    ['IndNoRebaja', '<IndNoRebaja>1</IndNoRebaja>', '</FchEmis>', 'after'],
    ['TipoDespacho', '<TipoDespacho>1</TipoDespacho>', '</FchEmis>', 'after'],
    ['IndTraslado', '<IndTraslado>1</IndTraslado>', '</FchEmis>', 'after'],
    ['TpoImpresion', '<TpoImpresion>T</TpoImpresion>', '</FchEmis>', 'after'],
    ['FmaPagExp', '<FmaPagExp>1</FmaPagExp>', '</FchEmis>', 'after'],
    ['IndMntNeto', '<IndMntNeto>2</IndMntNeto>', '</IdDoc>', 'before'],
    ['Transporte', '<Transporte><Patente>ABCD12</Patente></Transporte>', '<Totales>', 'before'],
    ['MontoNF', '<MontoNF>5</MontoNF>', '</MntTotal>', 'after'],
    ['GrntDep', '<GrntDep>5</GrntDep>', '<MntTotal>', 'before'],
    ['MntBase', '<MntBase>5</MntBase>', '<TasaIVA>', 'before'],
    ['MntMargenCom', '<MntMargenCom>5</MntMargenCom>', '<TasaIVA>', 'before'],
    ['CredEC', '<CredEC>5</CredEC>', '<Comisiones><ValComNeto>', 'before'],
    ['DescuentoPct', '<DescuentoPct>10</DescuentoPct><DescuentoMonto>1000</DescuentoMonto>', '<MontoItem>', 'before'],
    ['RecargoPct', '<RecargoPct>10</RecargoPct><RecargoMonto>1000</RecargoMonto>', '<MontoItem>', 'before'],
    [
      'DscRcgGlobal',
      '<DscRcgGlobal><NroLinDR>1</NroLinDR><TpoMov>D</TpoMov><TpoValor>%</TpoValor><ValorDR>5</ValorDR></DscRcgGlobal>',
      '<Referencia>',
      'before',
    ],
    ['RUTOtr', `<RUTOtr>${RECEIVER_RUT}</RUTOtr>`, '<FchRef>', 'before'],
    ['RUTMandante', `<RUTMandante>${PRINCIPAL_RUT}</RUTMandante>`, '<Receptor>', 'before'],
    ['RUTSolicita', `<RUTSolicita>${REQUESTER_RUT}</RUTSolicita>`, '<Totales>', 'before'],
    ['RUTProveedor', `<RUTProveedor>${SUPPLIER_RUT}</RUTProveedor>`, '</Emisor>', 'before'],
    ['RznSocProveedor', '<RznSocProveedor>Forestal</RznSocProveedor>', '</Emisor>', 'before'],
    ['ManejoMadera', WOOD_XML, '<Comisiones><NroLinCom>', 'before'],
  ] as const)('%s, which only Documento declares, fails it', async (element, written, anchor, side) => {
    const xml = settlement().replace(anchor, side === 'after' ? `${anchor}${written}` : `${written}${anchor}`)
    expect(await rejected(xml)).toEqual([
      expect.stringContaining(`Element '${ns(element)}': This element is not expected.`),
    ])
  })

  test('a receiver without GiroRecep fails it', async () => {
    const xml = settlement().replace(/<GiroRecep>[^<]*<\/GiroRecep>/, '')
    expect(await rejected(xml)).toEqual([
      `Schemas validity error : Element '${ns('DirRecep')}': This element is not expected. Expected is ( ${ns('GiroRecep')} ).`,
    ])
  })

  test.each([
    ['ValComExe', `Element '${ns('ValComIVA')}': This element is not expected. Expected is ( ${ns('ValComExe')} ).`],
    [
      'ValComNeto',
      `Element '${ns('ValComExe')}': This element is not expected. Expected is one of ( ${ns('TasaComision')}, ${ns('ValComNeto')} ).`,
    ],
  ])('a commission line without %s fails it', async (element, error) => {
    // The summary in the totals has no `ValComExe`, and its `ValComNeto` comes first: the last one is the line's.
    const written = new RegExp(`<${element}>-?\\d+</${element}>(?![\\s\\S]*<${element}>)`)
    const xml = settlement().replace(written, '')
    expect(
      await rejected(element === 'ValComNeto' ? xml.replace(/<TasaComision>[^<]*<\/TasaComision>/, '') : xml),
    ).toEqual([`Schemas validity error : ${error}`])
  })

  test('a 61st line and a 21st commission fail it', async () => {
    const full = issue({
      ...base,
      type: 43,
      folio: 98,
      items: Array.from({ length: 60 }, () => settledLine),
      commissions: Array.from({ length: 20 }, () => ({
        kind: 'otherCharge' as const,
        description: 'Cargo',
        netValue: 100,
      })),
    }).xml
    expect(await validateAgainstXsd(full, 'DTE')).toEqual([])
    const lastOf = (element: string): string => {
      const start = full.lastIndexOf(`<${element}><NroLin`)
      return full.slice(start, full.indexOf(`</${element}>`, start) + element.length + 3)
    }
    const oneMore = (element: string): string => full.replace(lastOf(element), lastOf(element) + lastOf(element))
    expect(await validateAgainstXsd(oneMore('Detalle'), 'DTE')).toEqual([
      expect.stringContaining(`Element '${ns('Detalle')}': This element is not expected.`),
    ])
    expect(await validateAgainstXsd(oneMore('Comisiones'), 'DTE')).toEqual([
      expect.stringContaining(`Element '${ns('Comisiones')}': This element is not expected.`),
    ])
  })

  test('a negative total fails it on any other type: only Liquidacion declares MntTotal and MNT as signed', async () => {
    const negative = issue({
      ...base,
      type: 43,
      folio: 97,
      items: [settledLine],
      commissions: [{ kind: 'commission', description: 'Comisión', netValue: 20000 }],
    }).xml
    expect(negative).toContain('<MntTotal>-11900</MntTotal>')
    expect(negative).toContain('<MNT>-11900</MNT>')
    expect(await validateAgainstXsd(negative, 'DTE')).toEqual([])
    const invoice = issue({ ...base, type: 33, folio: 96, items: [{ name: 'Plan anual', unitPrice: 100000 }] }).xml
    const errors = await validateAgainstXsd(
      invoice
        .replace('<MntTotal>119000</MntTotal>', '<MntTotal>-119000</MntTotal>')
        .replace('<MNT>119000</MNT>', '<MNT>-119000</MNT>'),
      'DTE',
    )
    expect(errors).toEqual([
      expect.stringContaining(`Element '${ns('MntTotal')}': '-119000' is not a valid value`),
      expect.stringContaining(`Element '${ns('MNT')}': '-119000' is not a valid value`),
    ])
  })

  test('Retenedor on its line fails it: only Documento declares it', async () => {
    const settlement = issue({ ...base, type: 43, folio: 96, items: [settledLine] }).xml
    expect(await validateAgainstXsd(settlement, 'DTE')).toEqual([])
    const marked = settlement.replace('<NmbItem>', '<Retenedor><IndAgente>R</IndAgente></Retenedor><NmbItem>')
    expect(await validateAgainstXsd(marked, 'DTE')).toEqual([
      expect.stringContaining(`Element '${ns('Retenedor')}': This element is not expected.`),
    ])
  })

  test.each(RECEIPT_LINE_ELEMENTS)(
    '%s, a receipt line of a show, on its line fails it',
    async (element, written, anchor) => {
      expect(await rejected(settlement().replace(anchor, written))).toEqual([
        expect.stringContaining(`Element '${ns(element)}': This element is not expected.`),
      ])
    },
  )

  test('TpoDocLiq on the line of an invoice fails it: only Liquidacion declares it', async () => {
    const invoice = issue({ ...base, type: 33, folio: 95, items: [{ name: 'Plan anual', unitPrice: 100000 }] }).xml
    expect(await validateAgainstXsd(invoice, 'DTE')).toEqual([])
    expect(await validateAgainstXsd(invoice.replace('<NmbItem>', '<TpoDocLiq>33</TpoDocLiq><NmbItem>'), 'DTE')).toEqual(
      [expect.stringContaining(`Element '${ns('TpoDocLiq')}': This element is not expected.`)],
    )
  })
})

// An export document has a root of its own, `Exportaciones`. What follows is what `createDocument` refuses, requires
// or rounds on a 110, 111 or 112 because the schema would reject the document, each written by hand into a signed one
// to show the rejection. If a new `DTE_v10.xsd` admits one, its test fails and the model can follow.
describe('what the schema refuses in an export document', () => {
  const ns = (element: string): string => `{http://www.sii.cl/SiiDte}${element}`
  let signed: SignedDocument | undefined
  const exported = (): string =>
    (signed ??= issue({
      ...base,
      ...exportBase,
      type: 110,
      folio: 99,
      items: [{ name: 'Uva de mesa', quantity: 800, unit: 'KN', unitPrice: 12.25, discountPercent: 10 }],
      transport: { licensePlate: 'ABCD12', customs: { ...goodsCustoms, freight: 150.25 } },
      references: [{ documentType: 807, folio: '7001', date: '2026-11-14', otherRut: RECEIVER_RUT }],
      exchangeRate: 950.25,
    })).xml
  const rejected = async (xml: string): Promise<readonly string[]> => {
    expect(await validateAgainstXsd(exported(), 'DTE')).toEqual([])
    expect(xml).not.toBe(exported())
    return validateAgainstXsd(xml, 'DTE')
  }

  test.each(RECEIPT_LINE_ELEMENTS)(
    '%s, a receipt line of a show, on its line fails it',
    async (element, written, anchor) => {
      expect(await rejected(exported().replace(anchor, written))).toEqual([
        expect.stringContaining(`Element '${ns(element)}': This element is not expected.`),
      ])
    },
  )

  test('the document it is written into validates, with its currency, its totals in pesos and its stamp', async () => {
    const xml = exported()
    expect(xml).toContain('<Exportaciones ID="DTE_T110F99">')
    expect(xml).toContain(
      '<Totales><TpoMoneda>DOLAR USA</TpoMoneda><MntExe>8820</MntExe><MntTotal>8820</MntTotal></Totales>',
    )
    expect(xml).toContain(
      '<OtraMoneda><TpoMoneda>PESO CL</TpoMoneda><TpoCambio>950.25</TpoCambio><MntExeOtrMnda>8381205</MntExeOtrMnda><MntTotOtrMnda>8381205</MntTotOtrMnda></OtraMoneda>',
    )
    expect(xml).toContain(
      '<DescuentoPct>10</DescuentoPct><DescuentoMonto>980</DescuentoMonto><MontoItem>8820</MontoItem>',
    )
    expect(xml).toContain('<MNT>8820</MNT>')
    expect(await validateAgainstXsd(xml, 'DTE')).toEqual([])
  })

  // Each element only `Documento` declares, written where the codec would put it.
  test.each([
    ['IndNoRebaja', '<IndNoRebaja>1</IndNoRebaja>', '</FchEmis>', 'after'],
    ['IndTraslado', '<IndTraslado>9</IndTraslado>', '</FchEmis>', 'after'],
    ['TpoImpresion', '<TpoImpresion>T</TpoImpresion>', '</FchEmis>', 'after'],
    ['MntBruto', '<MntBruto>1</MntBruto>', '</FchEmis>', 'after'],
    ['TpoTranVenta', '<TpoTranVenta>1</TpoTranVenta>', '</FchEmis>', 'after'],
    ['PatenteCarro', '<PatenteCarro>JK1234</PatenteCarro>', '</Patente>', 'after'],
    ['FchSalida', '<FchSalida>2026-11-15</FchSalida>', '<Aduana>', 'before'],
    ['MntNeto', '<MntNeto>10</MntNeto>', '<MntExe>', 'before'],
    ['TasaIVA', '<TasaIVA>19</TasaIVA>', '</MntExe>', 'after'],
    ['MontoNF', '<MontoNF>5</MontoNF>', '</MntTotal>', 'after'],
    ['MntBase', '<MntBase>5</MntBase>', '<MntTotal>', 'before'],
    ['MntMargenCom', '<MntMargenCom>5</MntMargenCom>', '<MntTotal>', 'before'],
    ['CredEC', '<CredEC>5</CredEC>', '<MntTotal>', 'before'],
    ['Retenedor', '<Retenedor><IndAgente>R</IndAgente></Retenedor>', '<NmbItem>', 'before'],
    ['TpoDocLiq', '<TpoDocLiq>33</TpoDocLiq>', '<NmbItem>', 'before'],
    ['CodImpAdic', '<CodImpAdic>27</CodImpAdic>', '<MontoItem>', 'before'],
    ['RUTMandante', `<RUTMandante>${PRINCIPAL_RUT}</RUTMandante>`, '<Receptor>', 'before'],
    ['RUTSolicita', `<RUTSolicita>${REQUESTER_RUT}</RUTSolicita>`, '<Transporte>', 'before'],
    ['RUTProveedor', `<RUTProveedor>${SUPPLIER_RUT}</RUTProveedor>`, '</Emisor>', 'before'],
    ['RznSocProveedor', '<RznSocProveedor>Forestal</RznSocProveedor>', '</Emisor>', 'before'],
    ['ManejoMadera', WOOD_XML, '<TED', 'before'],
    [
      'Comisiones',
      '<Comisiones><NroLinCom>1</NroLinCom><TipoMovim>C</TipoMovim><Glosa>C</Glosa><ValComNeto>1</ValComNeto><ValComExe>0</ValComExe></Comisiones>',
      '<TED',
      'before',
    ],
  ] as const)('%s, which Exportaciones does not declare, fails it', async (element, written, anchor, side) => {
    const xml = exported().replace(anchor, side === 'after' ? `${anchor}${written}` : `${written}${anchor}`)
    expect(await rejected(xml)).toEqual([
      expect.stringContaining(`Element '${ns(element)}': This element is not expected.`),
    ])
  })

  test.each([
    ['TpoMoneda', /<Totales><TpoMoneda>[^<]*<\/TpoMoneda>/, '<Totales>', `Expected is ( ${ns('TpoMoneda')} )`],
    ['MntExe', /<MntExe>[^<]*<\/MntExe>/, '', `Expected is ( ${ns('MntExe')} )`],
  ])('totals without %s fail it: the schema asks for it', async (_element, written, replacement, expected) => {
    expect(await rejected(exported().replace(written, replacement))).toEqual([expect.stringContaining(expected)])
  })

  test.each([
    [
      'IndServicio 1, which only Documento admits',
      '</FchEmis>',
      '</FchEmis><IndServicio>1</IndServicio>',
      'IndServicio',
    ],
    ['a currency outside TipMonType', '<TpoMoneda>DOLAR USA</TpoMoneda>', '<TpoMoneda>USD</TpoMoneda>', 'TpoMoneda'],
    ['an amount with five decimals', '<MntTotal>8820</MntTotal>', '<MntTotal>8820.00001</MntTotal>', 'MntTotal'],
    ['a negative amount', '<MntExe>8820</MntExe>', '<MntExe>-8820</MntExe>', 'MntExe'],
    [
      'a line discount with decimals',
      '<DescuentoMonto>980</DescuentoMonto>',
      '<DescuentoMonto>980.5</DescuentoMonto>',
      'DescuentoMonto',
    ],
    ['a freight of zero', /<MntFlete>[^<]*<\/MntFlete>/, '<MntFlete>0</MntFlete>', 'MntFlete'],
    ['an exchange rate of zero', '<TpoCambio>950.25</TpoCambio>', '<TpoCambio>0</TpoCambio>', 'TpoCambio'],
    [
      'a code of the customs tables with more digits',
      '<CodModVenta>1</CodModVenta>',
      '<CodModVenta>100</CodModVenta>',
      'CodModVenta',
    ],
    [
      'a nationality longer than 3',
      '<Nacionalidad>225</Nacionalidad>',
      '<Nacionalidad>2250</Nacionalidad>',
      'Nacionalidad',
    ],
    [
      'a gross weight with more digits',
      '<PesoBruto>18450.75</PesoBruto>',
      '<PesoBruto>1234567890.5</PesoBruto>',
      'PesoBruto',
    ],
  ] as const)('%s fails it', async (_label, anchor, written, element) => {
    expect(await rejected(exported().replace(anchor, written))).toEqual([
      expect.stringContaining(`Element '${ns(element)}': `),
    ])
  })

  test('the stamp of an export document carries its total with its decimals, which only Exportaciones admits', async () => {
    const decimals = issue({
      ...base,
      ...exportBase,
      type: 110,
      folio: 98,
      items: [{ name: 'Asesoría', amount: 1234.5678 }],
      transport: { customs: { transportRoute: 4, receiverCountry: 225 } },
      options: { serviceIndicator: 4 },
    }).xml
    expect(decimals).toContain('<MntTotal>1234.5678</MntTotal>')
    expect(decimals).toContain('<MNT>1234.5678</MNT>')
    expect(await validateAgainstXsd(decimals, 'DTE')).toEqual([])
    const invoice = issue({ ...base, type: 33, folio: 93, items: [{ name: 'Plan anual', unitPrice: 100000 }] }).xml
    const errors = await validateAgainstXsd(
      invoice
        .replace('<MntTotal>119000</MntTotal>', '<MntTotal>119000.5</MntTotal>')
        .replace('<MNT>119000</MNT>', '<MNT>119000.5</MNT>'),
      'DTE',
    )
    expect(errors).toEqual([
      expect.stringContaining(`Element '${ns('MntTotal')}': '119000.5' is not a valid value`),
      expect.stringContaining(`Element '${ns('MNT')}': '119000.5' is not a valid value`),
    ])
  })

  test('an 11th package type fails it', async () => {
    const xml = exported()
    const pack = /<TipoBultos>[\s\S]*?<\/TipoBultos>/.exec(xml)?.[0] ?? ''
    const ten = xml.replace(pack, pack.repeat(9))
    expect(await validateAgainstXsd(ten, 'DTE')).toEqual([])
    expect(await validateAgainstXsd(ten.replace(pack, pack + pack), 'DTE')).toEqual([
      expect.stringContaining(`Element '${ns('TipoBultos')}': This element is not expected.`),
    ])
  })

  test('a control character in a text written as it comes is dropped, and the document is still XML', async () => {
    // A code, the folio of a reference and the note of a payment are written as they are given.
    const xml = issue({
      ...base,
      type: 33,
      folio: 92,
      items: [{ name: 'Plan anual', unitPrice: 100000, codes: [{ type: 'INT1', value: 'L\u00011' }] }],
      references: [{ documentType: 801, folio: 'OC\u0001-1', date: '2026-11-01' }],
      options: { paymentTerms: 2, payments: [{ date: '2026-12-01', amount: 100, note: 'Cuota\u00011' }] },
    }).xml
    expect(xml).toContain('<VlrCodigo>L1</VlrCodigo>')
    expect(xml).toContain('<FolioRef>OC-1</FolioRef>')
    expect(xml).toContain('<GlosaPagos>Cuota1</GlosaPagos>')
    expect(await validateAgainstXsd(xml, 'DTE')).toEqual([])
    expect(verifyDocumentSignature(xml).valid).toBe(true)
  })

  test.each([
    ['CodAdicSucur', '<CodAdicSucur>CL-01</CodAdicSucur>', '<DirOrigen>'],
    ['IdAdicOtr', '<IdAdicOtr>DUS-1</IdAdicOtr>', '<FchRef>'],
  ])('%s on an invoice fails it: only Exportaciones declares it', async (element, written, anchor) => {
    const invoice = issue({
      ...base,
      type: 33,
      folio: 92,
      items: [{ name: 'Plan anual', unitPrice: 100000 }],
      references: [{ documentType: 801, folio: 'OC-1', date: '2026-11-01' }],
    }).xml
    expect(await validateAgainstXsd(invoice, 'DTE')).toEqual([])
    expect(await validateAgainstXsd(invoice.replace(anchor, `${written}${anchor}`), 'DTE')).toEqual([
      expect.stringContaining(`Element '${ns(element)}': This element is not expected.`),
    ])
  })
})
