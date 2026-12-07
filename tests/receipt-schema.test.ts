import type { SignedDocument } from '../src/document/sign'
import type { DocumentInput } from '../src/model/document'
import { ISSUER_RUT, PRINCIPAL_RUT, RECEIVER_RUT, REQUESTER_RUT, SUPPLIER_RUT } from './support/fixtures'
import { envelopeXml, issue, issuer } from './support/printed-fixtures'
import { validateAgainstXsd } from './support/xsd'

// The two receipts dte-sdk sends in an `EnvioBOLETA`, with the variants it builds, run through the SII's own
// `EnvioBOLETA_v11.xsd`. That schema declares one root, the envelope, so a receipt is validated inside one: each signed
// receipt alone in a signed envelope, then the receipts of a type together in one, then both types in one.
// What `createDocument` refuses on a receipt because the schema would reject it is written by hand further down, to
// show each rejection.

jest.setTimeout(60_000)

const base = { issueDate: '2026-11-15', issuer }
type Variant = Omit<DocumentInput, 'type' | 'folio' | 'issueDate' | 'issuer'> & Partial<Pick<DocumentInput, 'issuer'>>

const namedReceiver = {
  rut: RECEIVER_RUT,
  businessName: 'Comercializadora Rapel Ltda',
  internalCode: 'CLI-0042',
  contact: 'Ana Rojas',
  address: 'Pasaje Los Olmos 88',
  commune: 'Providencia',
  city: 'Santiago',
}
// The buyer's whole data the schema declares, as a receipt above 135 UF names who pays (Res. Ex. SII N° 44 of 2025).
const payer = {
  ...namedReceiver,
  email: 'ana.rojas@example.cl',
  phone: '+56 9 1234 5678',
  postalAddress: 'Casilla 12',
  postalCommune: 'Ñuñoa',
  postalCity: 'Santiago',
}
const setReference = { code: 'SET', reason: 'CASO-1' }
const coffee = { name: 'Café', quantity: 2, unitPrice: 1500 }
// A ticket to a show and what its schema requires of it alone; invented, as the show and the venue are.
const showTicket = {
  folio: 104233,
  generatedAt: '2026-11-15T10:42:07',
  eventName: 'Festival de Cuerdas del Valle',
  type: 'General',
  eventCode: 'FCV26',
  eventAt: '2026-12-19T21:30:00',
  venue: 'Sala Los Aromos, Av. Los Aromos 1540',
  section: 'Platea Baja',
  row: 'F',
  seat: '12',
}
const { row: _row, seat: _seat, ...requiredTicket } = showTicket

const VARIANTS: Record<39 | 41, Record<string, Variant>> = {
  39: {
    'prices that include VAT, for a final consumer': { items: [coffee], pricesIncludeVat: true },
    'net amounts, which carry their indicator by themselves': { items: [{ name: 'Plan mensual', unitPrice: 10000 }] },
    'the whole IdDoc its schema declares, in its order: net amounts, a period, a due date and a payment medium': {
      items: [{ name: 'Internet hogar', unitPrice: 21840 }],
      receiver: namedReceiver,
      options: {
        serviceIndicator: 2,
        netAmountsIndicator: 2,
        billingPeriod: { from: '2026-11-01', to: '2026-11-30' },
        dueDate: '2026-12-10',
        paymentMedium: '2',
      },
    },
    "the RUT of the software's provider": { items: [coffee], pricesIncludeVat: true, softwareProviderRut: ISSUER_RUT },
    'a receiver with its internal code, its contact and its address': {
      items: [coffee],
      pricesIncludeVat: true,
      receiver: namedReceiver,
    },
    "a sale above 135 UF with its payment medium and the buyer's e-mail, phone and postal address": {
      items: [{ name: 'Televisor OLED 77 pulgadas', unitPrice: 5990000 }],
      pricesIncludeVat: true,
      receiver: payer,
      options: { paymentMedium: '3' },
      ufValue: 38416.69,
    },
    'an issuer with its SII branch code and its city': {
      issuer: { ...issuer, siiBranchCode: 81234567, city: 'Santiago' },
      items: [coffee],
      pricesIncludeVat: true,
    },
    'an issuer and a receiver with what a receipt is not written with, which is left out': {
      issuer: {
        ...issuer,
        branch: 'Casa Matriz',
        phone: '+56 2 2345 6789',
        email: 'ventas@example.cl',
        activityCode: 620200,
        salespersonCode: 'V-1',
      },
      receiver: { ...namedReceiver, businessActivity: 'Comercio al por menor' },
      items: [coffee],
      pricesIncludeVat: true,
    },
    'line codes, a discount, a surcharge, a description and a price with decimals': {
      items: [
        {
          name: 'Licencia',
          description: 'Licencia mensual de uso',
          quantity: 2,
          unit: 'UN',
          unitPrice: 11900,
          discountPercent: 10,
          codes: [
            { type: 'INT1', value: 'L-1' },
            { type: 'EAN13', value: '7800000000001' },
          ],
        },
        { name: 'Soporte', quantity: 1.5, unit: 'HR', unitPrice: 15000.5, surchargePercent: 5, unitPriceDecimals: 6 },
      ],
      pricesIncludeVat: true,
    },
    'a quantity, a price, a discount and a surcharge with more decimals than the schema holds': {
      items: [
        { name: 'Queso a granel', quantity: 1 / 3, unit: 'KG', unitPrice: 100000 / 3, discountPercent: 100 / 3 },
        { name: 'Jamón a granel', quantity: 0.1 + 0.2, unit: 'KG', unitPrice: 11900, surchargePercent: 100 / 3 },
      ],
      pricesIncludeVat: true,
      globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 100 / 3, description: 'Cliente frecuente' }],
    },
    'an exempt line and the two non-billable lines its schema admits': {
      items: [
        coffee,
        { name: 'Propina', unitPrice: 300, exempt: true },
        { name: 'Envase retornable', unitPrice: 500, exemptIndicator: 2 },
        { name: 'Recaudación por cuenta de terceros', unitPrice: 700, exemptIndicator: 6 },
      ],
      pricesIncludeVat: true,
    },
    'a global discount and a global surcharge': {
      items: [coffee, { name: 'Propina', unitPrice: 300, exempt: true }],
      pricesIncludeVat: true,
      globalAdjustments: [
        { kind: 'discount', valueType: 'percent', value: 5, description: 'Cliente frecuente' },
        { kind: 'surcharge', valueType: 'amount', value: 100, exemptIndicator: 1 },
      ],
    },
    'an informative subtotal': {
      items: [coffee, { name: 'Té', unitPrice: 1200 }],
      pricesIncludeVat: true,
      subtotals: [{ number: 1, description: 'Bebidas calientes', order: 1, totalAmount: 4200, lines: [1, 2] }],
    },
    'a periodic home service, with its period, its due date and the address it is given at': {
      items: [{ name: 'Internet hogar', unitPrice: 25990 }],
      pricesIncludeVat: true,
      receiver: namedReceiver,
      options: { serviceIndicator: 2, billingPeriod: { from: '2026-11-01', to: '2026-11-30' }, dueDate: '2026-12-10' },
    },
    'references, one of the test set and one with a type and a folio': {
      items: [coffee],
      pricesIncludeVat: true,
      receiptReferences: [setReference, { documentType: 39, folio: 7, code: 'CAJA-2', reason: 'Reemplaza' }],
    },
    'totals given by the caller, with the non-billable amount, the previous balance and the amount due': {
      items: [
        { name: 'Internet hogar', unitPrice: 11900 },
        { name: 'Arriendo de equipo', unitPrice: 2000, exemptIndicator: 2 },
      ],
      totals: {
        netAmount: 10000,
        vatAmount: 1900,
        totalAmount: 11900,
        nonBillableAmount: 2000,
        previousBalance: -500,
        amountDue: 13400,
      },
    },
    "totals given by the caller, with the period's total": {
      items: [
        { name: 'Internet hogar', unitPrice: 11900 },
        { name: 'Arriendo de equipo', unitPrice: 2000, exemptIndicator: 2 },
      ],
      totals: { netAmount: 10000, vatAmount: 1900, totalAmount: 11900, nonBillableAmount: 2000, periodAmount: 13900 },
    },
    'tickets to a show on behalf of a principal: a ticket with codes, the whole of its data and a description, and the value of the service':
      {
        items: [
          {
            name: 'TICKET Festival de Cuerdas del Valle',
            codes: [{ type: 'INT1', value: 'FCV26-PB' }],
            showItem: '01',
            principalRut: PRINCIPAL_RUT,
            ticket: showTicket,
            description: 'Entrada numerada',
            quantity: 2,
            unitPrice: 18000,
          },
          { name: 'VALOR SERVICIO - COMISION', showItem: '02', principalRut: PRINCIPAL_RUT, unitPrice: 1500 },
        ],
        pricesIncludeVat: true,
        options: { serviceIndicator: 4 },
      },
    'a ticket with what its schema requires of it alone, and a line with its principal alone': {
      items: [
        // A number, as a caller without types may give it: written as the code of the format.
        {
          name: 'TICKET Festival de Cuerdas del Valle',
          showItem: 1 as unknown as '01',
          ticket: requiredTicket,
          unitPrice: 18000,
        },
        { ...coffee, principalRut: PRINCIPAL_RUT },
      ],
      pricesIncludeVat: true,
    },
    'a receipt of shows whose lines leave out what the format asks of them, a ticket without its ticket and a line without its kind':
      {
        items: [
          { name: 'TICKET Festival de Cuerdas del Valle', showItem: '01', unitPrice: 18000 },
          { name: 'Estacionamiento', unitPrice: 2000 },
        ],
        pricesIncludeVat: true,
        options: { serviceIndicator: 4 },
      },
  },
  41: {
    'exempt lines, for a final consumer': { items: [{ name: 'Consulta médica', unitPrice: 30000 }] },
    'a receiver with its internal code, its contact and its address': {
      items: [{ name: 'Consulta médica', unitPrice: 30000 }],
      receiver: namedReceiver,
    },
    'a global discount, an informative subtotal and a reference': {
      items: [
        { name: 'Consulta médica', unitPrice: 30000 },
        { name: 'Curación', quantity: 2, unitPrice: 5000 },
      ],
      globalAdjustments: [{ kind: 'discount', valueType: 'percent', value: 10, exemptIndicator: 1 }],
      subtotals: [{ number: 1, description: 'Atenciones', totalAmount: 40000, lines: [1, 2] }],
      receiptReferences: [setReference],
    },
    'a periodic service, with its period and its due date': {
      items: [{ name: 'Colegiatura', unitPrice: 150000 }],
      receiver: namedReceiver,
      options: { serviceIndicator: 1, billingPeriod: { from: '2026-11-01', to: '2026-11-30' }, dueDate: '2026-12-05' },
    },
    "the RUT of the software's provider, a payment medium and the period's total": {
      items: [{ name: 'Colegiatura', unitPrice: 150000 }],
      softwareProviderRut: ISSUER_RUT,
      options: { paymentMedium: '3' },
      totals: { exemptAmount: 150000, totalAmount: 150000, periodAmount: 150000 },
    },
    "a sale above 135 UF with its payment medium and the buyer's e-mail, phone and postal address": {
      items: [{ name: 'Arancel anual', unitPrice: 6200000 }],
      receiver: { ...payer, email: "o'brien+ana@example.cl" },
      options: { paymentMedium: ' +04 ' },
      ufValue: 38416.69,
    },
    'exempt tickets to a show on behalf of a principal, with the value of the service': {
      items: [
        {
          name: 'TICKET Festival de Cuerdas del Valle',
          showItem: '01',
          principalRut: PRINCIPAL_RUT,
          ticket: showTicket,
          unitPrice: 15000,
        },
        { name: 'VALOR SERVICIO - COMISION', showItem: '02', unitPrice: 1200 },
      ],
      options: { serviceIndicator: 4 },
    },
    'a ticket with what its schema requires of it alone': {
      items: [
        { name: 'TICKET Festival de Cuerdas del Valle', showItem: '01', ticket: requiredTicket, unitPrice: 15000 },
      ],
    },
    'a receipt of shows whose lines leave out what the format asks of them, a ticket without its ticket and a line without its kind':
      {
        items: [
          { name: 'TICKET Festival de Cuerdas del Valle', showItem: '01', unitPrice: 15000 },
          { name: 'Entrada liberada', unitPrice: 1000 },
        ],
        options: { serviceIndicator: 4 },
      },
  },
}

type ReceiptType = keyof typeof VARIANTS
const TYPES = Object.keys(VARIANTS).map(Number) as ReceiptType[]
const variantsOf = (type: ReceiptType): [string, Variant][] => Object.entries(VARIANTS[type])
// Issuing signs twice with node-forge, so each variant is issued once, by the first test that needs it.
const signed = new Map<string, SignedDocument>()
const issued = (type: ReceiptType, index: number): SignedDocument => {
  const key = `${type}-${index}`
  const document = signed.get(key) ?? issue({ ...base, ...variantsOf(type)[index][1], type, folio: index + 1 })
  signed.set(key, document)
  return document
}
const everyVariant = (type: ReceiptType): SignedDocument[] => variantsOf(type).map((_, index) => issued(type, index))

describe.each(TYPES)('type %s', (type) => {
  test.each(variantsOf(type).map(([name], index) => [name, index] as const))(
    '%s: the signed receipt validates against EnvioBOLETA_v11.xsd, alone in a signed envelope',
    async (_name, index) => {
      expect(await validateAgainstXsd(envelopeXml([issued(type, index)], 'receipt'), 'EnvioBOLETA')).toEqual([])
    },
  )

  test('every variant together in one signed envelope validates against EnvioBOLETA_v11.xsd', async () => {
    expect(await validateAgainstXsd(envelopeXml(everyVariant(type), 'receipt'), 'EnvioBOLETA')).toEqual([])
  })
})

test('the receipts of both types together in one signed envelope validate against EnvioBOLETA_v11.xsd', async () => {
  const envelope = envelopeXml(TYPES.flatMap(everyVariant), 'receipt')
  expect(envelope.match(/<SubTotDTE>/g)).toHaveLength(2)
  expect(await validateAgainstXsd(envelope, 'EnvioBOLETA')).toEqual([])
})

test("a sale above 135 UF is written with its payment medium and the buyer's whole data, in the schema's order", () => {
  const index = variantsOf(39).findIndex(([name]) => name.startsWith('a sale above 135 UF'))
  const { xml } = issued(39, index)
  expect(xml).toContain('<MedioPago>3</MedioPago></IdDoc>')
  expect(xml).toContain(
    '<RznSocRecep>Comercializadora Rapel Ltda</RznSocRecep><Contacto>Ana Rojas</Contacto>' +
      '<CorreoRecep>ana.rojas@example.cl</CorreoRecep><TelefonoRecep>+56 9 1234 5678</TelefonoRecep>' +
      '<DirRecep>Pasaje Los Olmos 88</DirRecep><CmnaRecep>Providencia</CmnaRecep><CiudadRecep>Santiago</CiudadRecep>' +
      '<DirPostal>Casilla 12</DirPostal><CmnaPostal>Ñuñoa</CmnaPostal><CiudadPostal>Santiago</CiudadPostal></Receptor>',
  )
})

test.each([39, 41] as const)("a %p's tickets to a show are written in their line, in the schema's order", (type) => {
  const index = variantsOf(type).findIndex(([name]) => name.includes('tickets to a show'))
  const { xml } = issued(type, index)
  const ticket =
    '<InfoTicket><FolioTicket>104233</FolioTicket><FchGenera>2026-11-15T10:42:07</FchGenera>' +
    '<NmbEvento>Festival de Cuerdas del Valle</NmbEvento><TpoTicket>General</TpoTicket><CdgEvento>FCV26</CdgEvento>' +
    '<FchEvento>2026-12-19T21:30:00</FchEvento><LugarEvento>Sala Los Aromos, Av. Los Aromos 1540</LugarEvento>' +
    '<UbicEvento>Platea Baja</UbicEvento><FilaUbicEvento>F</FilaUbicEvento><AsntoUbicEvento>12</AsntoUbicEvento></InfoTicket>'
  expect(xml).toContain(
    `<ItemEspectaculo>01</ItemEspectaculo><RUTMandante>${PRINCIPAL_RUT}</RUTMandante>` +
      `<NmbItem>TICKET Festival de Cuerdas del Valle</NmbItem>${ticket}`,
  )
  expect(xml).toContain('<ItemEspectaculo>02</ItemEspectaculo>')
  expect(xml).toContain('<IndServicio>4</IndServicio>')
  const minimal = issued(
    type,
    variantsOf(type).findIndex(([name]) => name.startsWith('a ticket with what')),
  )
  expect(minimal.xml).toContain('<ItemEspectaculo>01</ItemEspectaculo><NmbItem>')
  expect(minimal.xml).toContain('<UbicEvento>Platea Baja</UbicEvento></InfoTicket>')
})

// Formato Boletas Electrónicas 4.2 asks the kind of each line of a receipt of shows and the ticket of a ticket (01);
// the schema leaves both optional, and such a receipt is written as given and told.
test.each([39, 41] as const)('a %p of shows without what the format asks is written as given and told', (type) => {
  const index = variantsOf(type).findIndex(([name]) => name.startsWith('a receipt of shows whose lines leave out'))
  const document = issued(type, index)
  expect(document.xml).toContain('<IndServicio>4</IndServicio>')
  expect(document.xml).toContain(
    '<ItemEspectaculo>01</ItemEspectaculo><NmbItem>TICKET Festival de Cuerdas del Valle</NmbItem><QtyItem>',
  )
  expect(document.xml).not.toContain('<InfoTicket>')
  expect(document.xml.match(/<ItemEspectaculo>/g)).toHaveLength(1)
  expect(document.warnings).toEqual([
    { rule: 'requiredByFormat', field: 'items[0].ticket' },
    { rule: 'requiredByFormat', field: 'items[1].showItem' },
  ])
})

test('a payment medium the schema reads as a number is written as its digit, and the e-mail as given', () => {
  const index = variantsOf(41).findIndex(([name]) => name.startsWith('a sale above 135 UF'))
  const { xml } = issued(41, index)
  expect(xml).toContain('<MedioPago>4</MedioPago></IdDoc>')
  expect(xml).toContain('<CorreoRecep>o&apos;brien+ana@example.cl</CorreoRecep>')
})

const ns = (element: string): string => `{http://www.sii.cl/SiiDte}${element}`

// One signed receipt in one signed envelope, which validates. Each test writes something by hand into the receipt
// and validates the envelope again: the schema does not look at the signatures.
let written: { readonly xml: string; readonly envelope: string } | undefined
const whole = (): { readonly xml: string; readonly envelope: string } => {
  if (written === undefined) {
    const document = issue({
      ...base,
      type: 39,
      folio: 99,
      softwareProviderRut: ISSUER_RUT,
      items: [{ name: 'Internet hogar', unitPrice: 21840, exemptIndicator: 2 }, coffee],
      options: {
        netAmountsIndicator: 2,
        billingPeriod: { from: '2026-11-01', to: '2026-11-30' },
        dueDate: '2026-12-10',
        paymentMedium: '2',
      },
    })
    written = { xml: document.xml, envelope: envelopeXml([document], 'receipt') }
  }
  return written
}
const rejected = async (change: (xml: string) => string): Promise<readonly string[]> => {
  const { xml, envelope } = whole()
  expect(await validateAgainstXsd(envelope, 'EnvioBOLETA')).toEqual([])
  const changed = change(xml)
  expect(changed).not.toBe(xml)
  return validateAgainstXsd(envelope.replace(xml, changed), 'EnvioBOLETA')
}
const put = (anchor: string, element: string, side: 'before' | 'after') => (xml: string) =>
  xml.replace(anchor, side === 'after' ? `${anchor}${element}` : `${element}${anchor}`)

// A receipt has less than the invoice's `Documento`. What follows is what `createDocument` refuses on a receipt, or
// the codec leaves out of one, because the schema would reject the receipt: each written by hand where the invoice
// has it. If a new `EnvioBOLETA_v11.xsd` admits one, its test fails and the model can follow.
describe('what the schema refuses in a receipt', () => {
  test('the receipt it is written into carries the whole IdDoc and the software provider', () => {
    const { xml } = whole()
    expect(xml).toContain(
      '<IndServicio>3</IndServicio><IndMntNeto>2</IndMntNeto><PeriodoDesde>2026-11-01</PeriodoDesde>' +
        '<PeriodoHasta>2026-11-30</PeriodoHasta><FchVenc>2026-12-10</FchVenc><MedioPago>2</MedioPago></IdDoc>',
    )
    expect(xml).toContain(`</Receptor><RUTProvSW>${ISSUER_RUT}</RUTProvSW><Totales>`)
  })

  // The 41 elements and blocks of the invoice a receipt does not declare; `Comisiones` is two of them, the summary in
  // the totals and the lines. The receipt's own `RUTMandante` is an element of a line, not of the header.
  test.each([
    ['RUTProveedor', `<RUTProveedor>${SUPPLIER_RUT}</RUTProveedor>`, '</Emisor>', 'before'],
    ['RznSocProveedor', '<RznSocProveedor>Forestal</RznSocProveedor>', '</Emisor>', 'before'],
    ['RUTMandante', `<RUTMandante>${PRINCIPAL_RUT}</RUTMandante>`, '<Receptor>', 'before'],
    ['RUTSolicita', `<RUTSolicita>${REQUESTER_RUT}</RUTSolicita>`, '<RUTProvSW>', 'before'],
    ['IndNoRebaja', '<IndNoRebaja>1</IndNoRebaja>', '</FchEmis>', 'after'],
    ['TipoDespacho', '<TipoDespacho>1</TipoDespacho>', '</FchEmis>', 'after'],
    ['IndTraslado', '<IndTraslado>1</IndTraslado>', '</FchEmis>', 'after'],
    ['TpoImpresion', '<TpoImpresion>T</TpoImpresion>', '</FchEmis>', 'after'],
    ['MntBruto', '<MntBruto>1</MntBruto>', '</IndServicio>', 'after'],
    ['TpoTranCompra', '<TpoTranCompra>1</TpoTranCompra>', '</IndServicio>', 'after'],
    ['TpoTranVenta', '<TpoTranVenta>1</TpoTranVenta>', '</IndServicio>', 'after'],
    ['FmaPago', '<FmaPago>1</FmaPago>', '</IndServicio>', 'after'],
    ['FmaPagExp', '<FmaPagExp>1</FmaPagExp>', '</IndServicio>', 'after'],
    ['FchCancel', '<FchCancel>2026-11-15</FchCancel>', '</IndServicio>', 'after'],
    ['MntCancel', '<MntCancel>3000</MntCancel>', '</IndServicio>', 'after'],
    ['SaldoInsol', '<SaldoInsol>0</SaldoInsol>', '</IndServicio>', 'after'],
    [
      'MntPagos',
      '<MntPagos><FchPago>2026-12-01</FchPago><MntPago>3000</MntPago></MntPagos>',
      '</IndServicio>',
      'after',
    ],
    ['TpoCtaPago', '<TpoCtaPago>CORRIENTE</TpoCtaPago>', '</MedioPago>', 'after'],
    ['NumCtaPago', '<NumCtaPago>123</NumCtaPago>', '</MedioPago>', 'after'],
    ['BcoPago', '<BcoPago>Banco</BcoPago>', '</MedioPago>', 'after'],
    ['TermPagoCdg', '<TermPagoCdg>A</TermPagoCdg>', '</MedioPago>', 'after'],
    ['TermPagoGlosa', '<TermPagoGlosa>30 días</TermPagoGlosa>', '</MedioPago>', 'after'],
    ['TermPagoDias', '<TermPagoDias>30</TermPagoDias>', '</MedioPago>', 'after'],
    ['Sucursal', '<Sucursal>Casa Matriz</Sucursal>', '</GiroEmisor>', 'after'],
    ['Transporte', '<Transporte><Patente>ABCD12</Patente></Transporte>', '<Totales>', 'before'],
    ['TasaIVA', '<TasaIVA>19</TasaIVA>', '<IVA>', 'before'],
    ['MntBase', '<MntBase>5</MntBase>', '<IVA>', 'before'],
    ['MntMargenCom', '<MntMargenCom>5</MntMargenCom>', '<IVA>', 'before'],
    ['CredEC', '<CredEC>5</CredEC>', '<MntTotal>', 'before'],
    ['IVAProp', '<IVAProp>100</IVAProp>', '</IVA>', 'after'],
    ['IVATerc', '<IVATerc>100</IVATerc>', '</IVA>', 'after'],
    [
      'ImptoReten',
      '<ImptoReten><TipoImp>15</TipoImp><TasaImp>19</TasaImp><MontoImp>570</MontoImp></ImptoReten>',
      '</IVA>',
      'after',
    ],
    ['Comisiones', '<Comisiones><ValComNeto>100</ValComNeto></Comisiones>', '<MntTotal>', 'before'],
    ['MontoPeriodo', '<MontoPeriodo>3570</MontoPeriodo>', '</MontoNF>', 'after'],
    ['TpoDocLiq', '<TpoDocLiq>33</TpoDocLiq>', '<NmbItem>Café', 'before'],
    ['QtyRef', '<QtyRef>2</QtyRef>', '<QtyItem>', 'before'],
    ['UnmdRef', '<UnmdRef>KG</UnmdRef>', '<QtyItem>', 'before'],
    ['PrcRef', '<PrcRef>100</PrcRef>', '<QtyItem>', 'before'],
    ['CodImpAdic', '<CodImpAdic>27</CodImpAdic>', '<MontoItem>3000', 'before'],
    [
      'Comisiones',
      '<Comisiones><NroLinCom>1</NroLinCom><TipoMovim>C</TipoMovim><Glosa>Comisión</Glosa><ValComNeto>100</ValComNeto><ValComExe>0</ValComExe></Comisiones>',
      '<TED ',
      'before',
    ],
    [
      'ManejoMadera',
      '<ManejoMadera><ComunaRolOrigen>10203</ComunaRolOrigen><MnzRolOrigen>15</MnzRolOrigen><PrdRolOrigen>307</PrdRolOrigen><CodPlanConaf>No tiene</CodPlanConaf><LatitudOrigenMadera>-38.61742</LatitudOrigenMadera><LongitudOrigenMadera>-72.85033</LongitudOrigenMadera><SistemareferenciaMadera>1</SistemareferenciaMadera></ManejoMadera>',
      '<TED ',
      'before',
    ],
  ] as const)('%s, which only the invoice declares, fails it', async (element, xml, anchor, side) => {
    expect(await rejected(put(anchor, xml, side))).toEqual([
      expect.stringContaining(`Element '${ns(element)}': This element is not expected.`),
    ])
  })

  // The order of the receipt's `IdDoc` is its own. The invoice's puts `IndMntNeto` last and `MedioPago` before `FchVenc`.
  test('IndMntNeto after the period, where the invoice has it, fails it', async () => {
    const moved = (xml: string): string =>
      xml.replace('<IndMntNeto>2</IndMntNeto>', '').replace('</IdDoc>', '<IndMntNeto>2</IndMntNeto></IdDoc>')
    expect(await rejected(moved)).toEqual([
      `Schemas validity error : Element '${ns('IndMntNeto')}': This element is not expected.`,
    ])
  })

  test('MedioPago before FchVenc, where the invoice has it, fails it', async () => {
    const moved = (xml: string): string =>
      xml.replace('<MedioPago>2</MedioPago>', '').replace('<FchVenc>', '<MedioPago>2</MedioPago><FchVenc>')
    expect(await rejected(moved)).toEqual([
      `Schemas validity error : Element '${ns('FchVenc')}': This element is not expected.`,
    ])
  })

  // Which is why `createDocument` refuses on a receipt a payment medium that is not one of the five texts of
  // `RECEIPT_PAYMENT_MEDIA`, the invoice's codes among them.
  test("MedioPago with one of the invoice's codes fails it: a receipt's is a number from 1 to 5", async () => {
    expect(await rejected((xml) => xml.replace('<MedioPago>2<', '<MedioPago>EF<'))).toEqual([
      `Schemas validity error : Element '${ns('MedioPago')}': 'EF' is not a valid value of the local atomic type.`,
    ])
    expect(await rejected((xml) => xml.replace('<MedioPago>2<', '<MedioPago>6<'))).toEqual([
      `Schemas validity error : Element '${ns('MedioPago')}': [facet 'enumeration'] The value '6' is not an element of the set {'1', '2', '3', '4', '5'}.`,
    ])
  })

  // And why it holds the buyer's e-mail to the 80 characters of `MailType` and the phone to the 20 of `FonoType`, the
  // receipts schema's own types: `SiiTypes_v10.xsd`, which it does not include, gives `FonoType` 40.
  test("the buyer's e-mail past 80 characters and the phone past 20 fail it", async () => {
    const email = `${'a'.repeat(70)}@example.cl`
    const phone = '9'.repeat(21)
    const contact = `<CorreoRecep>${email}</CorreoRecep><TelefonoRecep>${phone}</TelefonoRecep>`
    expect(await rejected(put('</RznSocRecep>', contact, 'after'))).toEqual([
      `Schemas validity error : Element '${ns('CorreoRecep')}': [facet 'maxLength'] The value has a length of '81'; this exceeds the allowed maximum length of '80'.`,
      `Schemas validity error : Element '${ns('TelefonoRecep')}': [facet 'maxLength'] The value has a length of '21'; this exceeds the allowed maximum length of '20'.`,
    ])
  })

  test('IndMntNeto takes one value, 2', async () => {
    expect(await rejected((xml) => xml.replace('<IndMntNeto>2<', '<IndMntNeto>1<'))).toEqual([
      `Schemas validity error : Element '${ns('IndMntNeto')}': [facet 'enumeration'] The value '1' is not an element of the set {'2'}.`,
    ])
  })

  test.each([3, 4, 5])('IndExe %p, which the invoice admits, fails it: a receipt admits 1, 2 and 6', async (value) => {
    expect(await rejected((xml) => xml.replace('<IndExe>2<', `<IndExe>${value}<`))).toEqual([
      `Schemas validity error : Element '${ns('IndExe')}': [facet 'enumeration'] The value '${value}' is not an element of the set {'1', '2', '6'}.`,
    ])
  })

  // Which is why `createDocument` writes 3 on a receipt when the caller gives none.
  test('a receipt without IndServicio fails it: its schema requires the element', async () => {
    expect(await rejected((xml) => xml.replace('<IndServicio>3</IndServicio>', ''))).toEqual([
      `Schemas validity error : Element '${ns('IndMntNeto')}': This element is not expected. Expected is ( ${ns('IndServicio')} ).`,
    ])
  })
})

// Formato de Boletas 4.2 (2025-09-08) and the schema the SII publishes with it do not say the same everywhere. The
// SII validates what it receives against the schema, so dte-sdk follows it; these tests are the schema's answer.
describe('where Formato de Boletas 4.2 and the schema differ', () => {
  test('the Formato prints the tag as RutProvSW; the schema declares RUTProvSW', async () => {
    expect(await rejected((xml) => xml.replace(/RUTProvSW>/g, 'RutProvSW>'))).toEqual([
      `Schemas validity error : Element '${ns('RutProvSW')}': This element is not expected. Expected is one of ( ${ns('RUTProvSW')}, ${ns('Totales')} ).`,
    ])
  })

  test("the Formato has RznSocProvSW, the provider's name, as field 31; the schema declares no such element", async () => {
    const named = put('</RUTProvSW>', '<RznSocProvSW>Comercial Andina SpA</RznSocProvSW>', 'after')
    expect(await rejected(named)).toEqual([
      `Schemas validity error : Element '${ns('RznSocProvSW')}': This element is not expected. Expected is ( ${ns('Totales')} ).`,
    ])
  })

  test('the Formato gives IndMntNeto, MntNeto and IVA a 0 on an exempt receipt; the schema declares them on both', async () => {
    const exempt = issue({
      ...base,
      type: 41,
      folio: 98,
      items: [{ name: 'Consulta médica', unitPrice: 30000 }],
      options: { netAmountsIndicator: 2 },
      totals: { netAmount: 0, exemptAmount: 30000, vatAmount: 0, totalAmount: 30000 },
    })
    expect(exempt.xml).toContain('<IndMntNeto>2</IndMntNeto>')
    expect(exempt.xml).toContain('<MntNeto>0</MntNeto><MntExe>30000</MntExe><IVA>0</IVA>')
    expect(await validateAgainstXsd(envelopeXml([exempt], 'receipt'), 'EnvioBOLETA')).toEqual([])
  })

  // `createDocument` holds the two to the form the format writes, `AAAA-MM-DDThh:mm:ss`, and refuses what follows.
  test('the Formato gives FchGenera and FchEvento a length of 16, too short for their seconds, which the schema requires', async () => {
    const ticketed = (generated: string) =>
      put(
        '<NmbItem>Café</NmbItem>',
        `<InfoTicket><FolioTicket>1</FolioTicket><FchGenera>${generated}</FchGenera><NmbEvento>Gala</NmbEvento><TpoTicket>General</TpoTicket><CdgEvento>G1</CdgEvento><FchEvento>2026-12-19T21:30:00</FchEvento><LugarEvento>Sala</LugarEvento><UbicEvento>Platea</UbicEvento></InfoTicket>`,
        'after',
      )
    // A time without its seconds fails it, and so do seconds or minutes out of range.
    for (const generated of ['2026-11-15T10:42', '2026-11-15T10:42:60', '2026-11-15T10:42:99', '2026-11-15T10:60:07'])
      expect(await rejected(ticketed(generated))).toEqual([
        `Schemas validity error : Element '${ns('FchGenera')}': '${generated}' is not a valid value of the local atomic type.`,
      ])
    // The schema's `xs:dateTime` takes a zone and a fraction of a second, which the format's form has not.
    for (const generated of ['2026-11-15T10:42:07-03:00', '2026-11-15T10:42:07Z', '2026-11-15T10:42:07.5'])
      expect(await rejected(ticketed(generated))).toEqual([])
  })

  test('the Formato types AsntoUbicEvento NUM; the schema takes any text of 3', async () => {
    const seated = put(
      '<NmbItem>Café</NmbItem>',
      '<InfoTicket><FolioTicket>1</FolioTicket><FchGenera>2026-11-15T10:42:07</FchGenera><NmbEvento>Gala</NmbEvento><TpoTicket>General</TpoTicket><CdgEvento>G1</CdgEvento><FchEvento>2026-12-19T21:30:00</FchEvento><LugarEvento>Sala</LugarEvento><UbicEvento>Platea</UbicEvento><AsntoUbicEvento>12A</AsntoUbicEvento></InfoTicket>',
      'after',
    )
    expect(await rejected(seated)).toEqual([])
  })
})

// The ticket to a show of a receipt's line, written by hand after the name of the coffee: what `createDocument`
// refuses or asks for in it because the schema would reject the receipt.
describe('what the schema refuses in the ticket to a show of a line', () => {
  const FIELDS = {
    FolioTicket: '104233',
    FchGenera: '2026-11-15T10:42:07',
    NmbEvento: 'Festival de Cuerdas del Valle',
    TpoTicket: 'General',
    CdgEvento: 'FCV26',
    FchEvento: '2026-12-19T21:30:00',
    LugarEvento: 'Sala Los Aromos',
    UbicEvento: 'Platea Baja',
    FilaUbicEvento: 'F',
    AsntoUbicEvento: '12',
  }
  const infoTicket = (changes: Partial<Record<keyof typeof FIELDS, string | null>> = {}): string =>
    `<InfoTicket>${Object.entries({ ...FIELDS, ...changes })
      .filter(([, value]) => value !== null)
      .map(([tag, value]) => `<${tag}>${value}</${tag}>`)
      .join('')}</InfoTicket>`
  const name = '<NmbItem>Café</NmbItem>'
  const lineOf = (before: string, after: string) => (xml: string) => xml.replace(name, `${before}${name}${after}`)
  const kind = (value: string): string => `<ItemEspectaculo>${value}</ItemEspectaculo>`
  const principal = `<RUTMandante>${PRINCIPAL_RUT}</RUTMandante>`

  test('the three, where createDocument writes them, pass it', async () => {
    expect(await rejected(lineOf(`${kind('01')}${principal}`, infoTicket()))).toEqual([])
  })

  test.each(['0', '3', '00', '012', 'A', ''])('ItemEspectaculo %p fails it: it is 1 or 2', async (value) => {
    const errors = await rejected(lineOf(kind(value), ''))
    expect(errors.length).toBeGreaterThan(0)
    for (const error of errors) expect(error).toContain(`Element '${ns('ItemEspectaculo')}'`)
  })

  test('ItemEspectaculo after RUTMandante fails it', async () => {
    expect(await rejected(lineOf(`${principal}${kind('01')}`, ''))).toEqual([
      expect.stringContaining(`Element '${ns('ItemEspectaculo')}': This element is not expected.`),
    ])
  })

  test('InfoTicket before NmbItem, and a second InfoTicket, fail it', async () => {
    expect(await rejected(lineOf(infoTicket(), ''))).toEqual([
      expect.stringContaining(`Element '${ns('InfoTicket')}': This element is not expected.`),
    ])
    expect(await rejected(lineOf('', infoTicket() + infoTicket()))).toEqual([
      expect.stringContaining(`Element '${ns('InfoTicket')}': This element is not expected.`),
    ])
  })

  test.each([
    'FolioTicket',
    'FchGenera',
    'NmbEvento',
    'TpoTicket',
    'CdgEvento',
    'FchEvento',
    'LugarEvento',
    'UbicEvento',
  ] as const)('InfoTicket without %s fails it', async (tag) => {
    expect(await rejected(lineOf('', infoTicket({ [tag]: null })))).toEqual([
      expect.stringContaining(`Expected is ( ${ns(tag)} ).`),
    ])
  })

  test.each([
    ['FolioTicket', '1234567', "[facet 'totalDigits']"],
    ['FolioTicket', '0', 'is not a valid value of the local atomic type.'],
    ['FchGenera', '2026-02-29T10:42:07', 'is not a valid value of the local atomic type.'],
    ['FchGenera', '2010-03-09T23:59:59', "[facet 'minInclusive']"],
    ['FchEvento', '2051-01-01T00:00:00', "[facet 'maxInclusive']"],
    ['NmbEvento', 'x'.repeat(81), "[facet 'maxLength']"],
    ['TpoTicket', 'x'.repeat(11), "[facet 'maxLength']"],
    ['CdgEvento', 'x'.repeat(6), "[facet 'maxLength']"],
    ['LugarEvento', 'x'.repeat(81), "[facet 'maxLength']"],
    ['UbicEvento', 'x'.repeat(21), "[facet 'maxLength']"],
    ['FilaUbicEvento', 'x'.repeat(4), "[facet 'maxLength']"],
    ['AsntoUbicEvento', 'x'.repeat(4), "[facet 'maxLength']"],
  ] as const)('%s of %p fails it', async (tag, value, error) => {
    const errors = await rejected(lineOf('', infoTicket({ [tag]: value })))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain(`Element '${ns(tag)}': `)
    expect(errors[0]).toContain(error)
  })

  test('RUTMandante with dots fails it, so it is written in the shape of the SII', async () => {
    expect(await rejected(lineOf('<RUTMandante>11.111.111-1</RUTMandante>', ''))).toEqual([
      expect.stringContaining("[facet 'maxLength']"),
      expect.stringContaining("[facet 'pattern']"),
    ])
  })
})
