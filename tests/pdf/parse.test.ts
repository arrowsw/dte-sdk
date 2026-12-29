import { verifyReceivedDocuments } from '../../src/document/verify-received'
import { parsePrintableDocuments } from '../../src/pdf/parse'
import { renderPrintedSample } from '../../src/pdf/render'
import { extractTagContent } from '../../src/xml/parse'
import { resignedDocument } from '../support/assignment-fixtures'
import { ISSUER_RUT, PRINCIPAL_RUT, RECEIVER_RUT, REQUESTER_RUT, SUPPLIER_RUT } from '../support/fixtures'
import { pdfText } from '../support/pdf'
import {
  issue,
  issuer,
  receiver,
  bareSetDte,
  basicSetXml,
  constructionXml,
  creditInvoice,
  creditNote,
  debitNote,
  exemptDepositXml,
  exportGuideXml,
  guideWithTransport,
  invoice,
  invoiceWithTransport,
  meatXml,
  otherCurrencyXml,
  paidInvoice,
  receiptsXml,
  settlementXml,
  thirdPartyXml,
  touristXml,
  withoutTed,
} from '../support/printed-fixtures'

const tag = (xml: string, name: string): number => Number(extractTagContent(xml, name))

describe('an envelope the SDK signed', () => {
  const [first, second, third] = parsePrintableDocuments(basicSetXml)

  test('yields one printable document per DTE, in order', () => {
    expect(parsePrintableDocuments(basicSetXml)).toHaveLength(3)
    expect([first.type, second.type, third.type]).toEqual([33, 61, 56])
    expect([first.folio, second.folio, third.folio]).toEqual(['7', '5', '8'])
  })

  test('copies every TED verbatim from the input and matches it by folio and type', () => {
    expect(first.tedXml).toBe(invoice.ted.xml)
    expect(second.tedXml).toBe(creditNote.ted.xml)
    expect(third.tedXml).toBe(debitNote.ted.xml)
    expect(basicSetXml).toContain(first.tedXml)
  })

  test('maps the header', () => {
    expect(first).toMatchObject({
      issueDate: '2026-11-15',
      transferReason: null,
      grossAmounts: false,
      issuer: {
        rut: ISSUER_RUT,
        name: 'Comercial Andina SpA',
        activity: 'Desarrollo de software',
        address: 'Av. Los Aromos 1540',
        commune: 'Ñuñoa',
        branch: '',
      },
      receiver: {
        rut: RECEIVER_RUT,
        name: 'Comercializadora Rapel Ltda',
        activity: 'Comercio al por menor',
        address: 'Pasaje Los Olmos 88',
        commune: 'Providencia',
      },
    })
  })

  test('maps the totals as numbers and leaves absent ones undefined', () => {
    expect(first.totals).toEqual({
      net: tag(invoice.xml, 'MntNeto'),
      exempt: undefined,
      vat: tag(invoice.xml, 'IVA'),
      vatRate: 19,
      total: tag(invoice.xml, 'MntTotal'),
    })
  })

  test('maps global adjustments, items and references', () => {
    expect(first.globalAdjustments).toEqual([{ kind: 'D', valueType: '%', value: 5 }])
    expect(first.items).toEqual([
      {
        code: 'LIC-01',
        name: 'Licencia anual de software de gestión para pequeñas empresas',
        quantity: 2,
        unit: undefined,
        unitPrice: 100000,
        amount: tag(invoice.xml, 'MontoItem'),
        discountAmount: 20000,
        discountPercent: 10,
      },
      {
        code: '',
        name: 'Soporte',
        quantity: 3,
        unit: 'HR',
        unitPrice: 15000,
        amount: 45000,
        discountAmount: undefined,
        discountPercent: undefined,
      },
    ])
    expect(first.references).toEqual([])
    expect(second.references).toEqual([
      { documentType: '33', folio: '7', date: '2026-11-15', code: 1, reason: 'Anula factura' },
      { documentType: 'SET', folio: 'CASO-1', date: '2026-11-15', reason: 'Set de pruebas' },
    ])
    expect(third.globalAdjustments).toEqual([{ kind: 'R', valueType: '$', value: 2500 }])
  })
})

describe('other roots', () => {
  test('an EnvioBOLETA', () => {
    const [doc] = parsePrintableDocuments(receiptsXml)
    expect(doc).toMatchObject({ type: 39, folio: '11', grossAmounts: false, receiver: { rut: '66666666-6' } })
    // A receipt names its issuer with `RznSocEmisor` and `GiroEmisor`.
    expect(doc.issuer).toMatchObject({ name: 'Comercial Andina SpA', activity: 'Desarrollo de software', branch: '' })
    expect(doc.items[0]).toMatchObject({ name: 'Café', quantity: 2 })
    expect(doc.tedXml).toContain('<TD>39</TD>')
  })

  test('a bare SetDTE and a bare DTE', () => {
    expect(parsePrintableDocuments(bareSetDte(basicSetXml))).toHaveLength(3)
    const [doc] = parsePrintableDocuments(invoice.xml)
    expect(doc.folio).toBe('7')
    expect(doc.tedXml).toBe(invoice.ted.xml)
  })

  test.each(['EnvioDTEB', 'EnvioDTETraslado'])('an %s envelope', (root) => {
    const xml = thirdPartyXml.replace('<EnvioDTE ', `<${root} `).replace('</EnvioDTE>', `</${root}>`)
    expect(parsePrintableDocuments(xml)[0].folio).toBe('100')
  })

  test('a settlement invoice lives under Liquidacion', () => {
    const [doc] = parsePrintableDocuments(settlementXml)
    expect(doc).toMatchObject({ type: 43, folio: '9', issuer: { activity: 'Comisionista' }, tedXml: '' })
  })

  test('any other root, or an envelope without documents, is an empty list', () => {
    expect(parsePrintableDocuments('<Foo><Bar/></Foo>')).toEqual([])
    expect(parsePrintableDocuments('<EnvioDTE><SetDTE/></EnvioDTE>')).toEqual([])
  })

  test('malformed XML is XML_PARSE_FAILED', () => {
    expect(() => parsePrintableDocuments('<EnvioDTE><SetDTE>')).toThrow(
      expect.objectContaining({ code: 'XML_PARSE_FAILED' }),
    )
  })
})

// The font of the sample has no glyph for a U+0085 or a U+2028, which `ReceivedDocument.xml` writes as references and
// a file may hold as they are: this reader takes either as a space, so the document can be drawn.
describe('a U+0085 or a U+2028 in a document to print', () => {
  const written = (name: string, description: string): string =>
    resignedDocument(invoice.xml, (xml) =>
      xml
        .replace(/<RznSoc>[^<]*</, `<RznSoc>${name}<`)
        .replace('</NmbItem>', `</NmbItem><DscItem>${description}</DscItem>`),
    )
  const printed = async (xml: string): Promise<string> => {
    const [printable] = parsePrintableDocuments(xml)
    expect(printable.issuer.name).toBe('Bazar Sur')
    expect(printable.items[0].description).toBe('Largo corto')
    return pdfText(await renderPrintedSample(printable))
  }

  test.each([
    ['NEL', '\u0085', '&#x85;'],
    ['LS', '\u2028', '&#x2028;'],
  ])('a %s is drawn as a space, however it comes', async (_label, character, reference) => {
    const signed = written(`Bazar${character}Sur`, `Largo${character}corto`)
    const [received] = verifyReceivedDocuments(signed).documents
    expect(received.signature.valid).toBe(true)
    expect(received.xml).toContain(reference)
    for (const xml of [signed, received.xml, written(`Bazar${reference}Sur`, `Largo${reference}corto`)]) {
      const text = await printed(xml)
      expect(text).toContain('Bazar Sur')
      expect(text).toContain('Largo corto')
    }
  })

  test('the stamp is cut from the text as it was given', () => {
    const stamped = invoice.xml.replace(/<IT1>[^<]*</, () => '<IT1>Ab\u0085cd&#x85;<')
    expect(parsePrintableDocuments(stamped)[0].tedXml).toContain('<IT1>Ab\u0085cd&#x85;</IT1>')
  })
})

describe('third-party shapes', () => {
  const [doc] = parsePrintableDocuments(thirdPartyXml)

  test('issuer name from RznSocEmisor, branch, gross amounts, first of several codes, coerced quantity', () => {
    expect(doc).toMatchObject({
      grossAmounts: true,
      issuer: { name: 'Distribuidora Lican SpA', branch: 'Casa 2' },
      receiver: { name: 'Óptica Muñoz Ltda' },
    })
    expect(doc.items[0]).toEqual({
      code: '7800000000001',
      name: 'Lentes',
      quantity: 2,
      unit: 'PAR',
      unitPrice: 5950,
      amount: 11800,
      discountAmount: 100,
      discountPercent: undefined,
    })
    expect(doc.globalAdjustments).toEqual([{ kind: 'R', valueType: '$', value: 100 }])
    expect(doc.references).toEqual([
      { documentType: '801', folio: 'OC-55', date: '2026-09-30', reason: 'Orden de compra' },
    ])
  })

  test('type, folio and date fall back to the TED when IdDoc lacks them', () => {
    const xml = thirdPartyXml.replace(/<IdDoc>[\s\S]*?<\/IdDoc>/, '<IdDoc><MntBruto>1</MntBruto></IdDoc>')
    const [fallback] = parsePrintableDocuments(xml)
    expect(fallback).toMatchObject({ type: 33, folio: '100', issueDate: '2026-10-01' })
    expect(fallback.tedXml).toContain('<F>100</F>')
  })

  test('a TED that matches nothing is taken by position, and none at all is empty', () => {
    const [unmatched] = parsePrintableDocuments(
      thirdPartyXml.replace('<TipoDTE>33</TipoDTE>', '<TipoDTE>110</TipoDTE>'),
    )
    expect(unmatched.type).toBe(110)
    expect(unmatched.tedXml).toContain('<TD>33</TD>')
    const [none] = parsePrintableDocuments(withoutTed(thirdPartyXml))
    expect(none.tedXml).toBe('')
    expect(none.type).toBe(33)
  })

  test('a document with neither type nor TED is type 0', () => {
    const xml = withoutTed(thirdPartyXml).replace(/<IdDoc>[\s\S]*?<\/IdDoc>/, '<IdDoc><Folio>1</Folio></IdDoc>')
    expect(parsePrintableDocuments(xml)[0]).toMatchObject({ type: 0, folio: '1', issueDate: '' })
  })
})

describe('transport', () => {
  test("maps every field of a guide's Transporte as written", () => {
    expect(parsePrintableDocuments(guideWithTransport.xml)[0].transport).toEqual({
      licensePlate: 'ABCD12',
      trailerLicensePlate: 'JK1234',
      carrierRut: '7654321-6',
      driverRut: '11111111-1',
      driverName: 'Juan Pérez Soto',
      destinationAddress: 'Camino a Melipilla 9870, Bodega 4',
      destinationCommune: 'Maipú',
      destinationCity: 'Santiago',
      departureDate: '2026-11-15',
      departureTime: '08:30:00',
      arrivalDate: '2026-11-16',
    })
  })

  test("an invoice's partial Transporte leaves what it lacks empty", () => {
    expect(parsePrintableDocuments(invoiceWithTransport.xml)[0].transport).toEqual({
      licensePlate: 'WXYZ98',
      trailerLicensePlate: '',
      carrierRut: '',
      driverRut: '',
      driverName: '',
      destinationAddress: 'Pasaje Los Olmos 88',
      destinationCommune: '',
      destinationCity: '',
      departureDate: '2026-11-15',
      departureTime: '',
      arrivalDate: '',
    })
  })

  test('a document without Transporte has no transport, and an empty one has every field empty', () => {
    expect(parsePrintableDocuments(invoice.xml)[0].transport).toBeUndefined()
    const empty = thirdPartyXml.replace('</Receptor>', '</Receptor><Transporte/>')
    expect(Object.values(parsePrintableDocuments(empty)[0].transport ?? { missing: 'x' })).toEqual(Array(11).fill(''))
  })
})

describe('coercion and document elements', () => {
  test('a value that is not a number is undefined', () => {
    const [doc] = parsePrintableDocuments(thirdPartyXml.replace('<QtyItem>2.000</QtyItem>', '<QtyItem>dos</QtyItem>'))
    expect(doc.items[0].quantity).toBeUndefined()
  })

  test('an export document lives under Exportaciones', () => {
    const xml = settlementXml
      .replace(/Liquidacion/g, 'Exportaciones')
      .replace('<TipoDTE>43</TipoDTE>', '<TipoDTE>110</TipoDTE>')
    expect(parsePrintableDocuments(xml)[0]).toMatchObject({ type: 110, folio: '9' })
  })
})

describe('the fields the format asks to print', () => {
  const [doc] = parsePrintableDocuments(creditInvoice.xml)
  const [plain, note] = parsePrintableDocuments(basicSetXml)

  test('maps the payment terms, the due date and the dispatch type of the header', () => {
    expect(doc).toMatchObject({ paymentTerms: 2, dueDate: '2026-12-15', dispatchType: 2 })
    expect(plain.paymentTerms).toBeUndefined()
    expect(plain.dueDate).toBeUndefined()
    expect(plain.dispatchType).toBeUndefined()
  })

  test('maps the city of the issuer and of the receiver', () => {
    expect(doc.issuer.city).toBe('Santiago')
    expect(doc.receiver.city).toBe('Viña del Mar')
    // The SDK writes the issuer's commune as its city when none is given.
    expect(plain.issuer.city).toBe('Ñuñoa')
    expect(plain.receiver.city).toBeUndefined()
  })

  test("maps an item's additional description", () => {
    expect(doc.items[0].description).toBe('Saco de 25 kg, sin polvos de hornear.\nEntrega en bodega')
    expect(plain.items[0].description).toBeUndefined()
  })

  test("maps a reference's code, undefined on one that has none", () => {
    expect(note.references.map((reference) => reference.code)).toEqual([1, undefined])
    expect(doc.references).toEqual([{ documentType: '801', folio: '4500012345', date: '2026-11-01', reason: '' }])
  })

  test('maps the credit of construction companies', () => {
    expect(parsePrintableDocuments(constructionXml)[0].totals).toMatchObject({ constructionCredit: 1235, total: 10665 })
    expect(plain.totals.constructionCredit).toBeUndefined()
  })
})

describe('the rest of the print column', () => {
  const [plain] = parsePrintableDocuments(basicSetXml)
  const [paid] = parsePrintableDocuments(paidInvoice.xml)
  const [tourist] = parsePrintableDocuments(touristXml)
  const [meat] = parsePrintableDocuments(meatXml)
  const [foreign] = parsePrintableDocuments(otherCurrencyXml)
  const [guide] = parsePrintableDocuments(exportGuideXml)

  test('maps the payment of the header as written', () => {
    expect(paid).toMatchObject({
      settledAmount: 50000,
      outstandingBalance: 188000,
      payments: [
        { date: '2026-12-05', amount: 94000, note: 'Cuota 1' },
        { date: '2027-01-05', amount: 94000, note: '' },
      ],
      paymentMedium: 'CF',
      paymentAccountType: 'CORRIENTE',
      paymentAccountNumber: '000123456789',
      paymentBank: 'Banco del Ejemplo',
      paymentTermsNote: 'Fecha de recepción de la factura',
    })
  })

  test('leaves the payment of a document without it undefined, and its payments empty', () => {
    expect(plain.payments).toEqual([])
    for (const key of [
      'settledAmount',
      'outstandingBalance',
      'paymentMedium',
      'paymentAccountType',
      'paymentAccountNumber',
      'paymentBank',
      'paymentTermsNote',
      'specialInvoiceType',
      'exceptionalTransferCode',
      'authorizationFolio',
      'authorizationDate',
      'principalRut',
      'requesterRut',
      'otherCurrency',
    ] as const)
      expect(plain[key]).toBeUndefined()
  })

  test("maps a tourist invoice and its receiver's document", () => {
    expect(tourist.specialInvoiceType).toBe(1)
    expect(tourist.receiver).toMatchObject({ rut: '55555555-5', foreignId: 'X1234567', foreignIdType: 1 })
    expect(plain.receiver.foreignId).toBeUndefined()
    expect(plain.receiver.foreignIdType).toBeUndefined()
  })

  test('maps the principal, the requester, the bases and the deposit guarantee', () => {
    expect(meat).toMatchObject({
      principalRut: '18264950-3',
      requesterRut: '14625621-K',
      totals: { slaughterBase: 40000, marginBase: 30000, depositGuarantee: 2500, total: 123500 },
      items: [{ slaughterBase: 40000, marginBase: 30000, finalConsumerPrice: 1500 }],
    })
    expect(parsePrintableDocuments(exemptDepositXml)[0].totals.depositGuarantee).toBe(1500)
    expect(plain.totals).not.toHaveProperty('depositGuarantee', expect.anything())
    expect(plain.items[0].slaughterBase).toBeUndefined()
  })

  // What `createDocument` writes of the totals of two sectors is what the printed sample reads and prints.
  test('reads back the bases and the credit of construction companies of a document built here', () => {
    const built = issue({
      type: 33,
      folio: 54,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Estado de pago', unitPrice: 10000 }],
      slaughterBase: 40000,
      marginBase: 30000,
      constructionCredit: 1235,
    })
    expect(parsePrintableDocuments(built.xml)[0].totals).toMatchObject({
      net: 10000,
      slaughterBase: 40000,
      marginBase: 30000,
      vat: 1900,
      constructionCredit: 1235,
      total: 10665,
    })
  })

  test('reads back the principal and the requester of a document built here', () => {
    const built = issue({
      type: 33,
      folio: 53,
      issueDate: '2026-11-15',
      issuer,
      principalRut: '11.111.111-1',
      receiver,
      requesterRut: REQUESTER_RUT,
      items: [{ name: 'Plan anual', unitPrice: 100000 }],
    })
    expect(parsePrintableDocuments(built.xml)[0]).toMatchObject({
      principalRut: PRINCIPAL_RUT,
      requesterRut: REQUESTER_RUT,
    })
  })

  // Formato DTE 2.5 marks every field of the handling of the wood N, not to be printed (section I, pages 49 and 50),
  // and describes no `RUTProveedor` nor `RznSocProveedor`: the printed sample reads neither, and a guide that carries
  // them prints as the same guide without them.
  test('reads nothing of the handling of the wood nor of the supplier the issuer names', () => {
    const guide = {
      type: 52,
      folio: 54,
      issueDate: '2026-11-15',
      issuer,
      receiver,
      items: [{ name: 'Trozos de pino radiata', quantity: 30, unit: 'M3', unitPrice: 42000 }],
      options: { transferType: 1 },
    } as const
    const plain = issue(guide)
    const built = issue({
      ...guide,
      issuer: { ...issuer, supplierRut: SUPPLIER_RUT, supplierName: 'Forestal Los Coigües Ltda' },
      woodHandling: {
        originCommune: 10203,
        originBlock: 15,
        originLot: 307,
        managementPlan: 'PM-0451/2025',
        originLatitude: '-38.61742',
        originLongitude: '-72.85033',
        referenceSystem: 1,
      },
    })
    expect(built.xml).toContain('</ManejoMadera>')
    expect(built.xml).toContain('<RUTProveedor>')
    expect(parsePrintableDocuments(built.xml)).toEqual(parsePrintableDocuments(plain.xml))
  })

  test('maps the amounts in another currency', () => {
    expect(foreign.otherCurrency).toEqual({
      currency: 'DOLAR USA',
      net: 104.2105,
      exempt: 5.2632,
      slaughterBase: 42.1,
      marginBase: 31.58,
      vat: 19.8,
      withholdings: [{ code: '17', rate: 5, amount: 2.1 }],
      vatNotWithheld: 1.5,
      total: 129.27,
    })
    expect(foreign.items[0]).toMatchObject({ otherCurrency: 'USD', otherCurrencyAmount: 105.2632 })
    expect(foreign.items[1].otherCurrency).toBeUndefined()
    expect(foreign.globalAdjustments).toEqual([
      { kind: 'D', valueType: '$', value: 1000, description: 'Cliente frecuente', otherCurrencyValue: 1.0526 },
    ])
  })

  test("maps an item's surcharge and a global adjustment's description", () => {
    expect(paid.items[0]).toMatchObject({ surchargePercent: 5, surchargeAmount: 10000 })
    expect(paid.globalAdjustments[0].description).toBe('Pronto pago')
    expect(plain.items[0].surchargeAmount).toBeUndefined()
    expect(plain.globalAdjustments[0].description).toBeUndefined()
  })

  test('maps who issues a guide for export and the resolution that authorises it', () => {
    expect(guide).toMatchObject({
      exceptionalTransferCode: 4,
      authorizationFolio: '1234',
      authorizationDate: '2026-01-02',
    })
  })
})
