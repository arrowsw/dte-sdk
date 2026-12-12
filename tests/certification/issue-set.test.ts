import fc from 'fast-check'
import { createFolioAllocator } from '../../src/certification/folios'
import { issueTestSet, issuerAsReceiver, type IssuedSet } from '../../src/certification/issue-set'
import type { BasicSetPlan, PlannedItem } from '../../src/certification/set-plan'
import { calculateLineAmount, calculateTotals } from '../../src/totals/calculate'
import { chileDate } from '../../src/time/chile'
import { verifyDocumentSignature } from '../../src/document/sign'
import { verifyEnvelopeSignature } from '../../src/envelope/sign'
import { verifyTed } from '../../src/ted/build'
import { ATTENTION } from '../support/test-set-samples'
import type { DocumentType } from '../../src/catalogs/document-types'
import { cafFor, certificationCafs, fullPlan, issueOptions, issuer, receiver } from '../support/certification-fixtures'
import { ISSUER_RUT, RECEIVER_RUT } from '../support/fixtures'
import { failure } from '../support/portal'
import { validateAgainstXsd } from '../support/xsd'

const id = (n: number) => `${ATTENTION}-${n}`
const DATE = '2026-11-15'
const plan = fullPlan()
const byCase = (set: IssuedSet, n: number) => set.cases.find((issued) => issued.caseId === id(n))!

describe('the basic set', () => {
  let set: IssuedSet
  beforeAll(async () => {
    set = await issueTestSet(plan.basic!, issueOptions())
  })

  test('issues invoices, then credit notes, then debit notes, walking the CAFs of type 33', () => {
    expect(set.kind).toBe('basic')
    expect(set.attentionNumber).toBe(ATTENTION)
    expect(set.cases.map((issued) => [issued.caseId, issued.type, issued.folio])).toEqual([
      [id(1), 33, 1],
      [id(2), 33, 2],
      [id(3), 33, 101],
      [id(4), 61, 1],
      [id(5), 61, 2],
      [id(6), 61, 3],
      [id(7), 56, 1],
      [id(8), 56, 2],
    ])
    expect(set.cases.every((issued) => issued.document.header.folio === issued.folio)).toBe(true)
  })

  test('every document carries the SET reference first, the issue date and the receiver', () => {
    for (const issued of set.cases) {
      expect(issued.document.references[0]).toMatchObject({
        documentType: 'SET',
        folio: '1',
        date: DATE,
        reason: `CASO ${issued.caseId}`,
      })
      expect(issued.document.references[0].code).toBeUndefined()
      expect(issued.document.header.issueDate).toBe(DATE)
      expect(issued.document.header.receiver.rut).toBe(RECEIVER_RUT)
      expect(issued.document.header.issuer.rut).toBe(ISSUER_RUT)
    }
  })

  test('invoices carry TpoTranVenta 1, line discounts, exempt lines and the global discount', () => {
    const first = byCase(set, 1).document
    expect(first.header.options.saleTransactionType).toBe(1)
    expect(first.items.map((item) => [item.name, item.quantity, item.unitPrice, item.amount])).toEqual([
      ['Cajon de manzanas', 130, 2800, 364000],
      ['Relleno de pollo', 90, 1700, 153000],
    ])
    expect(first.header.totals).toMatchObject({ netAmount: 517000, vatRate: 19, vatAmount: 98230, totalAmount: 615230 })
    expect(first.globalAdjustments).toEqual([])

    const second = byCase(set, 2).document
    expect(second.items[0]).toMatchObject({
      name: 'Pintura blanca',
      quantity: 40,
      unitPrice: 5000,
      discountPercent: 14,
      discountAmount: 28000,
      amount: 172000,
    })
    expect(second.items[1]).toMatchObject({ name: 'Servicio EXENTO de instalacion', exemptIndicator: 1, amount: 20000 })
    expect(second.globalAdjustments).toEqual([
      {
        lineNumber: 1,
        kind: 'discount',
        valueType: 'percent',
        value: 7,
        description: 'DESCUENTO GLOBAL ITEMES AFECTOS',
      },
    ])
    expect(second.header.totals).toMatchObject({
      netAmount: 159960,
      exemptAmount: 20000,
      vatAmount: 30392,
      totalAmount: 210352,
    })

    const third = byCase(set, 3).document
    expect(third.items[0]).toMatchObject({ name: 'Cemento', quantity: 10, unitPrice: 8000, amount: 80000 })
    expect(third.items[0].unit).toBeUndefined()
  })

  test('a credit note for returned goods takes the original price, and references the invoice with code 3', () => {
    const note = byCase(set, 4).document
    expect(note.items).toEqual([
      expect.objectContaining({ name: 'Cajon de manzanas', quantity: 62, unitPrice: 2800, amount: 173600 }),
    ])
    expect(note.header.totals).toMatchObject({ netAmount: 173600, vatAmount: 32984, totalAmount: 206584 })
    expect(note.references[1]).toMatchObject({
      documentType: 33,
      folio: '1',
      date: DATE,
      code: 3,
      reason: 'DEVOLUCION DE MERCADERIAS',
    })
    expect(note.header.options.saleTransactionType).toBeUndefined()
    expect(note.globalAdjustments).toEqual([])
  })

  test('a credit note that corrects text has one line named after the reason and total 0', () => {
    const note = byCase(set, 5).document
    expect(note.items.map((item) => [item.name, item.quantity, item.unitPrice, item.amount])).toEqual([
      ['CORRIGE GIRO DEL RECEPTOR', undefined, undefined, 0],
    ])
    expect(note.header.totals).toEqual({ totalAmount: 0 })
    expect(note.xml).toContain('<Totales><MntTotal>0</MntTotal></Totales>')
    expect(note.references[1]).toMatchObject({
      documentType: 33,
      folio: '2',
      code: 2,
      reason: 'CORRIGE GIRO DEL RECEPTOR',
    })
  })

  // Formato DTE 2.5, field 38 of the detail: every line of a credit note that corrects a text is zero.
  test('a credit note that corrects text with priced items writes them at zero, and its total alone', async () => {
    const basic = plan.basic!
    const priced = [{ name: 'Cemento', quantity: 2, unitPrice: 8000 }]
    const own = await issueTestSet(
      {
        ...basic,
        creditNotes: basic.creditNotes.map((note) => (note.referenceCode === 2 ? { ...note, items: priced } : note)),
      },
      issueOptions(),
    )
    const note = byCase(own, 5).document
    expect(note.items).toEqual([expect.objectContaining({ name: 'Cemento', quantity: 2, unitPrice: 8000, amount: 0 })])
    expect(note.header.totals).toEqual({ totalAmount: 0 })
  })

  test('a credit note that cancels takes the items of the cancelled invoice', () => {
    const note = byCase(set, 6).document
    expect(note.items).toEqual([
      expect.objectContaining({ name: 'Cemento', quantity: 10, unitPrice: 8000, amount: 80000 }),
    ])
    expect(note.references[1]).toMatchObject({
      documentType: 33,
      folio: '101',
      code: 1,
      reason: 'ANULA FACTURA ELECTRONICA',
    })
  })

  test('a debit note that cancels a credit note references it with a zero line; one that changes the price carries it', () => {
    const cancel = byCase(set, 7).document
    expect(cancel.items.map((item) => [item.name, item.amount])).toEqual([['ANULA NOTA DE CREDITO ELECTRONICA', 0]])
    expect(cancel.references[1]).toMatchObject({
      documentType: 61,
      folio: '3',
      code: 1,
      reason: 'ANULA NOTA DE CREDITO ELECTRONICA',
    })
    const price = byCase(set, 8).document
    expect(price.items).toEqual([
      expect.objectContaining({ name: 'Cajon de manzanas', quantity: 1, unitPrice: 3100, amount: 3100 }),
    ])
    expect(price.references[1]).toMatchObject({ documentType: 33, folio: '1', code: 3, reason: 'MODIFICA MONTO' })
  })

  test('every priced line writes its price with six decimals, and the amounts stay whole', () => {
    const prices = set.cases.flatMap((issued) => [...issued.document.xml.matchAll(/<PrcItem>([^<]+)<\/PrcItem>/g)])
    expect(prices.length).toBeGreaterThanOrEqual(8)
    expect(prices.every((match) => /^\d+\.\d{6}$/.test(match[1]))).toBe(true)
    expect(byCase(set, 1).document.xml).toMatch(/<MontoItem>\d+<\/MontoItem>/)
    expect(byCase(set, 1).document.items[0].unitPriceDecimals).toBe(6)
  })

  test('the envelope names the SII, carries DTE_SetDoc and every signature verifies', () => {
    expect(set.envelope.cover).toMatchObject({
      issuerRut: ISSUER_RUT,
      senderRut: ISSUER_RUT,
      receiverRut: '60803000-K',
      resolutionNumber: 0,
    })
    expect(set.envelope.setId).toBe('DTE_SetDoc')
    expect(set.envelope.documents).toHaveLength(8)
    expect(verifyEnvelopeSignature(set.envelope.xml).valid).toBe(true)
    for (const issued of set.cases) {
      expect(verifyDocumentSignature(issued.document.xml).valid).toBe(true)
      expect(verifyTed(issued.document.ted.xml, cafFor(issued.type))).toBe(true)
    }
  })

  test('the envelope validates against EnvioDTE_v10.xsd', async () => {
    expect(await validateAgainstXsd(set.envelope.xml, 'EnvioDTE')).toEqual([])
  })
})

describe('the exempt set', () => {
  let set: IssuedSet
  beforeAll(async () => {
    set = await issueTestSet(plan.exempt!, issueOptions())
  })

  test('the invoice has every line exempt with its unit, exempt totals and no TpoTranVenta', () => {
    const invoice = byCase(set, 9).document
    expect(invoice.header.type).toBe(34)
    expect(
      invoice.items.map((item) => [item.name, item.quantity, item.unit, item.unitPrice, item.exemptIndicator]),
    ).toEqual([
      ['Arriendo de oficina', 1, 'UN', 450000, 1],
      ['Asesoria tributaria', 2, 'UN', 80000, 1],
    ])
    expect(invoice.header.totals).toEqual({ exemptAmount: 610000, totalAmount: 610000 })
    expect(invoice.header.options.saleTransactionType).toBeUndefined()
  })

  test('notes without items take the referenced document items; a price change keeps the original quantity', () => {
    const returned = byCase(set, 10).document
    expect(returned.items.map((item) => [item.name, item.quantity, item.unitPrice, item.exemptIndicator])).toEqual([
      ['Arriendo de oficina', 1, 450000, 1],
      ['Asesoria tributaria', 2, 80000, 1],
    ])
    const cancel = byCase(set, 11).document
    expect(cancel.header.type).toBe(56)
    expect(cancel.items.map((item) => item.name)).toEqual(['Arriendo de oficina', 'Asesoria tributaria'])
    expect(cancel.references[1]).toMatchObject({ documentType: 61, code: 1, reason: 'ANULA NOTA DE CREDITO' })
    const newPrice = byCase(set, 12).document
    expect(newPrice.items).toEqual([
      expect.objectContaining({
        name: 'Asesoria tributaria',
        quantity: 2,
        unit: 'UN',
        unitPrice: 75000,
        exemptIndicator: 1,
        amount: 150000,
      }),
    ])
    expect(newPrice.header.totals).toEqual({ exemptAmount: 150000, totalAmount: 150000 })
  })

  test('the envelope validates against EnvioDTE_v10.xsd', async () => {
    expect(await validateAgainstXsd(set.envelope.xml, 'EnvioDTE')).toEqual([])
  })
})

describe('the guide set', () => {
  let set: IssuedSet
  beforeAll(async () => {
    set = await issueTestSet(plan.guide!, issueOptions())
  })

  test('a sale carries the transfer reason, the dispatch type, the customer and its totals', () => {
    const sale = byCase(set, 13).document
    expect(sale.header.type).toBe(52)
    expect(sale.header.options).toMatchObject({ transferType: 1, dispatchType: 2 })
    expect(sale.header.receiver.rut).toBe(RECEIVER_RUT)
    expect(sale.items[0]).toMatchObject({
      name: 'Cajon de manzanas',
      quantity: 25,
      unit: 'UN',
      unitPrice: 2800,
      amount: 70000,
    })
    expect(sale.header.totals).toMatchObject({ netAmount: 70000, vatAmount: 13300, totalAmount: 83300 })
    expect(sale.xml).toContain('<PrcItem>2800</PrcItem>')
    expect(sale.references).toHaveLength(1)
    expect(byCase(set, 15).document.header.options.dispatchType).toBeUndefined()
  })

  test('an internal transfer names the issuer as receiver, keeps the quantity and totals 0', () => {
    const internal = byCase(set, 14).document
    expect(internal.header.options).toMatchObject({ transferType: 5, dispatchType: 1 })
    expect(internal.header.receiver).toMatchObject({
      rut: ISSUER_RUT,
      businessName: issuer.businessName,
      city: 'Ñuñoa',
    })
    expect(internal.items[0]).toMatchObject({ name: 'Relleno de pollo', quantity: 40, unit: 'UN', amount: 0 })
    expect(internal.items[0].unitPrice).toBeUndefined()
    expect(internal.header.totals).toEqual({ vatRate: 19, totalAmount: 0 })
    // The receiver is the issuer, as the SII's instructions for the set ask: nothing to warn of.
    expect(internal.warnings).toBeUndefined()
  })

  test('an internal transfer with priced lines still totals 0, as the field does', async () => {
    const priced = await issueTestSet(
      {
        ...plan.guide!,
        guides: [{ ...plan.guide!.guides[1], items: [{ name: 'Relleno', quantity: 2, unitPrice: 500 }] }],
      },
      issueOptions(),
    )
    expect(priced.cases[0].document.items[0].amount).toBe(1000)
    expect(priced.cases[0].document.header.totals).toEqual({ vatRate: 19, totalAmount: 0 })
  })

  // `QtyItem` starts above zero: a guide's item planned with no quantity is written with the 1 a guide's line gets.
  test('an item planned with no quantity is written with 1', async () => {
    const own = await issueTestSet(
      {
        ...plan.guide!,
        guides: [{ ...plan.guide!.guides[0], items: [{ name: 'Relleno', quantity: 0, unitPrice: 500 }] }],
      },
      issueOptions(),
    )
    expect(own.cases[0].document.items[0]).toMatchObject({ quantity: 1, unitPrice: 500, amount: 500 })
    expect(await validateAgainstXsd(own.envelope.xml, 'EnvioDTE')).toEqual([])
  })

  // A set names the motive of a guide and gives neither who issues it nor a price in another currency: a guide whose
  // motive is an export is issued with its transfer reason alone, where `createDocument` asks for both.
  test.each([8, 9])('a guide whose transfer reason is %p is issued with the reason alone', async (transferReason) => {
    const exported = await issueTestSet(
      { ...plan.guide!, guides: [{ ...plan.guide!.guides[0], transferReason }] },
      issueOptions(),
    )
    const guide = exported.cases[0].document
    expect(guide.header.options.transferType).toBe(transferReason)
    expect(guide.header.issuer.exportGuide).toBeUndefined()
    expect(guide.items[0].otherCurrency).toBeUndefined()
    expect(guide.xml).toContain(`<IndTraslado>${transferReason}</IndTraslado>`)
    expect(guide.xml).not.toContain('GuiaExport')
    expect(guide.xml).not.toContain('OtrMnda')
  })

  test('the envelope validates against EnvioDTE_v10.xsd', async () => {
    expect(await validateAgainstXsd(set.envelope.xml, 'EnvioDTE')).toEqual([])
  })
})

describe('the purchase set', () => {
  let set: IssuedSet
  beforeAll(async () => {
    set = await issueTestSet(plan.purchase!, issueOptions())
  })

  test('the invoice names the issuer as receiver, prices every line with tax code 15 and withholds the VAT', () => {
    const invoice = byCase(set, 16).document
    expect(invoice.header.type).toBe(46)
    expect(invoice.header.receiver).toMatchObject(issuerAsReceiver(issuer))
    expect(invoice.items[0]).toMatchObject({
      name: 'Chatarra de fierro',
      quantity: 300,
      unit: 'UN',
      unitPrice: 1200,
      additionalTaxCodes: [15],
      amount: 360000,
    })
    expect(invoice.header.totals).toEqual({
      netAmount: 360000,
      vatRate: 19,
      vatAmount: 68400,
      withholdings: [{ taxCode: 15, rate: 19, amount: 68400 }],
      totalAmount: 360000,
    })
  })

  test('the notes take the original price by name and reference the invoice and then the credit note', () => {
    const credit = byCase(set, 17).document
    expect(credit.items[0]).toMatchObject({
      name: 'Chatarra de fierro',
      quantity: 100,
      unitPrice: 1200,
      additionalTaxCodes: [15],
      amount: 120000,
    })
    expect(credit.header.totals).toMatchObject({
      netAmount: 120000,
      withholdings: [{ taxCode: 15, rate: 19, amount: 22800 }],
      totalAmount: 120000,
    })
    expect(credit.references[1]).toMatchObject({ documentType: 46, folio: '1', code: 3 })
    // The whole VAT withheld leaves none of it (Formato DTE 2.5, field 118).
    expect('vatNotWithheld' in credit.header.totals).toBe(false)
    const debit = byCase(set, 18).document
    expect('vatNotWithheld' in debit.header.totals).toBe(false)
    expect(debit.items[0]).toMatchObject({ name: 'Chatarra de fierro', quantity: 100, unitPrice: 1200 })
    expect(debit.references[1]).toMatchObject({
      documentType: 61,
      folio: '1',
      code: 1,
      reason: 'ANULA NOTA DE CREDITO',
    })
    expect(debit.header.receiver.rut).toBe(ISSUER_RUT)
  })

  test('a debit note without items takes the referenced document items, and an unknown name gets no price', async () => {
    const own = await issueTestSet(
      {
        ...plan.purchase!,
        creditNote: { ...plan.purchase!.creditNote!, items: [{ name: 'Otra cosa', quantity: 2, unitPrice: 0 }] },
        debitNote: { ...plan.purchase!.debitNote!, items: [] },
      },
      issueOptions(),
    )
    expect(own.cases[1].document.items[0]).toMatchObject({ name: 'Otra cosa', quantity: 2, amount: 0 })
    expect(own.cases[1].document.items[0]).not.toHaveProperty('unitPrice')
    expect(own.cases[2].document.items[0]).toMatchObject({ name: 'Otra cosa', quantity: 2 })
    // Lines that add up to nothing leave the total alone; a price of zero is no price, since `PrcItem` starts at
    // 0.000001 in the schema, and a real one is written with six decimals.
    expect(own.cases[1].document.header.totals).toEqual({ totalAmount: 0 })
    expect(own.cases[1].document.xml).not.toContain('<PrcItem>')
    expect(own.cases[0].document.xml).toContain('<PrcItem>1200.000000</PrcItem>')
    expect(await validateAgainstXsd(own.envelope.xml, 'EnvioDTE')).toEqual([])
    const noQuantity = await issueTestSet(
      {
        ...plan.purchase!,
        creditNote: {
          ...plan.purchase!.creditNote!,
          items: [{ name: 'Chatarra de fierro', quantity: 0, unitPrice: 0 }],
        },
        debitNote: null,
      },
      issueOptions(),
    )
    expect(noQuantity.cases[1].document.items[0]).toMatchObject({ quantity: 1, unitPrice: 1200, amount: 1200 })
  })

  test('an invoice item planned with no quantity is written with 1, and its total with it', async () => {
    const invoice = plan.purchase!.invoice
    const items = invoice.items.map((item, index) => (index === 0 ? { ...item, quantity: 0 } : item))
    const own = await issueTestSet(
      { ...plan.purchase!, invoice: { ...invoice, items }, creditNote: null, debitNote: null },
      issueOptions(),
    )
    const document = own.cases[0].document
    expect(document.items[0]).toMatchObject({ quantity: 1, unitPrice: items[0].unitPrice, amount: items[0].unitPrice })
    expect(document.header.totals.netAmount).toBe(
      document.items.reduce((sum, line) => sum + (line.exemptIndicator === undefined ? line.amount : 0), 0),
    )
    expect(await validateAgainstXsd(own.envelope.xml, 'EnvioDTE')).toEqual([])
  })

  test('the envelope validates against EnvioDTE_v10.xsd', async () => {
    expect(await validateAgainstXsd(set.envelope.xml, 'EnvioDTE')).toEqual([])
  })
})

describe('errors and defaults', () => {
  const basic = plan.basic!

  test('a note whose case was not issued before it is MISSING_FIELD', async () => {
    const orphan: BasicSetPlan = {
      ...basic,
      creditNotes: [{ ...basic.creditNotes[0], referencedCase: `${ATTENTION}-99` }],
      debitNotes: [],
    }
    const error = await failure(issueTestSet(orphan, issueOptions()))
    expect(error.code).toBe('MISSING_FIELD')
    expect(error.details).toEqual({ field: 'referencedCase', caseId: id(4) })
    const noReference: BasicSetPlan = {
      ...basic,
      creditNotes: [],
      debitNotes: [{ ...basic.debitNotes[0], referencedCase: null }],
    }
    expect((await failure(issueTestSet(noReference, issueOptions()))).details).toEqual({
      field: 'referencedCase',
      caseId: id(7),
    })
  })

  test('a plan without invoices or without guides is MISSING_FIELD', async () => {
    expect((await failure(issueTestSet({ ...basic, invoices: [] }, issueOptions()))).details).toEqual({
      field: 'invoices',
      kind: 'basic',
    })
    expect((await failure(issueTestSet({ ...plan.guide!, guides: [] }, issueOptions()))).details).toEqual({
      field: 'guides',
      kind: 'guide',
    })
  })

  test('an exhausted folio source stops the set', async () => {
    const few = issueOptions([cafFor(33, { from: 1, to: 1 }), cafFor(61), cafFor(56)])
    expect((await failure(issueTestSet(basic, few))).code).toBe('FOLIO_OUT_OF_RANGE')
  })

  test('without a clock the issue date is the Chile day of now, and a certificate without RUT sends as the issuer', async () => {
    const options = { ...issueOptions(), now: undefined, certificate: { ...issueOptions().certificate, rut: null } }
    const before = chileDate(new Date())
    const set = await issueTestSet(basic, options)
    const after = chileDate(new Date())
    expect([before, after]).toContain(set.cases[0].document.header.issueDate)
    expect(set.envelope.cover.senderRut).toBe(ISSUER_RUT)
  })

  test('the set is dated on the Chile day and stamped on the UTC clock, read once per document and once for the envelope', async () => {
    // 22:30 of the 15th in Chile is already the 16th in UTC: the documents are of the 15th, "fecha del día".
    const start = Date.parse('2026-11-16T01:30:00.250Z')
    const box = { reads: 0 }
    const clock = () => new Date(start + 1000 * box.reads++)
    const set = await issueTestSet(basic, { ...issueOptions(), now: clock })
    expect(set.cases.every((issued) => issued.document.header.issueDate === '2026-11-15')).toBe(true)
    expect(set.cases[0].document.references[0].date).toBe('2026-11-15')
    expect(set.cases[0].document.xml).toContain('<FchEmis>2026-11-15</FchEmis>')
    // A note dates its reference to the invoice on the same day.
    expect(byCase(set, 4).document.references[1].date).toBe('2026-11-15')
    // The first reading dates the set; each document then takes the next one, and the envelope the last.
    expect(set.cases.map((issued) => issued.document.signedAt)).toEqual(
      set.cases.map((_, index) => new Date(start + 1000 * (index + 1)).toISOString().replace('Z', '')),
    )
    expect(set.cases[0].document.signedAt).toBe('2026-11-16T01:30:01.250')
    expect(set.cases[0].document.ted.stampedAt).toBe('2026-11-16T01:30:01.250')
    expect(set.cases[0].document.xml).toContain('<TSTED>2026-11-16T01:30:01.250</TSTED>')
    expect(set.cases[0].document.xml).toContain('<TmstFirma>2026-11-16T01:30:01.250</TmstFirma>')
    expect(set.envelope.cover.signedAt).toBe('2026-11-16T01:30:09.250')
    expect(set.envelope.xml).toContain('<TmstFirmaEnv>2026-11-16T01:30:09.250</TmstFirmaEnv>')
    expect(box.reads).toBe(set.cases.length + 2)
    expect(set.cases.every((issued) => verifyDocumentSignature(issued.document.xml).valid)).toBe(true)
  })

  test('basic notes that need no fill-in keep their items; items with a price are never overwritten', async () => {
    const priced: BasicSetPlan = {
      ...basic,
      creditNotes: [
        {
          ...basic.creditNotes[0],
          items: [
            { name: 'Cajon de manzanas', quantity: 3, unitPrice: 99 },
            { name: 'Nada', quantity: 1, unitPrice: 0 },
          ],
        },
      ],
      debitNotes: [{ ...basic.debitNotes[1], items: [] }],
    }
    const set = await issueTestSet(priced, issueOptions())
    const note = set.cases[3].document
    expect(note.items.map((item) => [item.name, item.unitPrice])).toEqual([
      ['Cajon de manzanas', 99],
      ['Nada', undefined],
    ])
    expect(set.cases[4].document.items.map((item) => item.name)).toEqual(['SIN MONTO'])
  })

  test('exempt notes: a code 2 note gets the reason line, a MODIFICA MONTO with unknown names keeps its items, and a code 3 without wording takes its own items', async () => {
    const exempt = plan.exempt!
    const variants = {
      ...exempt,
      creditNotes: [
        { ...exempt.creditNotes[0], referenceCode: 2 as const, reasonText: 'CORRIGE GIRO', items: [] },
        { ...exempt.creditNotes[1], items: [{ name: 'Desconocido', quantity: 1, unitPrice: 5, exempt: true }] },
        {
          ...exempt.creditNotes[0],
          caseId: 'x-1',
          referenceCode: 3 as const,
          reasonText: 'CORRIGE MONTO',
          items: [{ name: 'Propio', quantity: 1, unitPrice: 7 }],
        },
        { ...exempt.creditNotes[0], caseId: 'x-2', referenceCode: 3 as const, reasonText: 'CORRIGE MONTO', items: [] },
        {
          ...exempt.creditNotes[0],
          caseId: 'x-3',
          referenceCode: 1 as const,
          reasonText: 'ANULA',
          items: [{ name: 'Ignorado', quantity: 1, unitPrice: 1 }],
        },
      ],
      debitNotes: [
        {
          ...exempt.debitNotes[0],
          referencedCase: id(9),
          items: [{ name: 'Asesoria tributaria', quantity: 1, unitPrice: 70000 }],
          referenceCode: 3 as const,
          reasonText: 'MODIFICA MONTO',
        },
        {
          ...exempt.debitNotes[0],
          caseId: 'y-1',
          items: [{ name: 'Libre', quantity: 1, unitPrice: 3 }],
          referenceCode: 1 as const,
        },
        { ...exempt.debitNotes[0], caseId: 'y-2', items: [], referencedCase: 'x-1' },
      ],
    }
    const set = await issueTestSet(variants, issueOptions())
    const names = (index: number) =>
      set.cases[index].document.items.map((item) => [item.name, item.quantity, item.unitPrice])
    expect(names(1)).toEqual([['CORRIGE GIRO', undefined, undefined]])
    expect(names(2)).toEqual([['Desconocido', 1, 5]])
    expect(names(3)).toEqual([['Propio', 1, 7]])
    expect(names(4)).toEqual([
      ['Arriendo de oficina', 1, 450000],
      ['Asesoria tributaria', 2, 80000],
    ])
    expect(names(5)).toEqual([
      ['Arriendo de oficina', 1, 450000],
      ['Asesoria tributaria', 2, 80000],
    ])
    expect(names(6)).toEqual([['Asesoria tributaria', 2, 70000]])
    expect(names(7)).toEqual([['Libre', 1, 3]])
    expect(names(8)).toEqual([['Propio', 1, 7]])
    // A note that takes the items of its own case writes the unit UN on them; a reason line still totals with the rate.
    expect(set.cases[3].document.items[0].unit).toBe('UN')
    expect(set.cases[7].document.items[0].unit).toBe('UN')
    expect(set.cases[1].document.header.totals).toEqual({ vatRate: 19, totalAmount: 0 })
    expect(set.cases[3].document.xml).toContain('<PrcItem>7.000000</PrcItem>')
    const noItemsAnywhere = {
      ...variants,
      creditNotes: [{ ...exempt.creditNotes[0], caseId: 'z-1', referenceCode: 2 as const, reasonText: '', items: [] }],
      debitNotes: [{ ...exempt.debitNotes[0], referencedCase: 'z-1', items: [] }],
    }
    const empty = await issueTestSet(noItemsAnywhere, issueOptions())
    expect(empty.cases[1].document.items.map((item) => item.name)).toEqual(['CORRECCION'])
    expect(empty.cases[2].document.items.map((item) => item.name)).toEqual(['CORRECCION'])
  })

  test('a purchase set with the invoice alone, and an exempt purchase line without tax code', async () => {
    const purchase = plan.purchase!
    const alone = await issueTestSet(
      {
        ...purchase,
        creditNote: null,
        debitNote: null,
        invoice: {
          ...purchase.invoice,
          items: [...purchase.invoice.items, { name: 'Flete exento', quantity: 1, unitPrice: 500, exempt: true }],
        },
      },
      issueOptions(),
    )
    expect(alone.cases).toHaveLength(1)
    const exemptLine = alone.cases[0].document.items[1]
    expect(exemptLine).toMatchObject({ name: 'Flete exento', exemptIndicator: 1, unitPrice: 500 })
    expect(exemptLine.additionalTaxCodes).toBeUndefined()
    expect(alone.cases[0].document.header.totals).toMatchObject({
      netAmount: 360000,
      exemptAmount: 500,
      totalAmount: 360500,
    })
  })

  test('a business activity longer than the 40 characters a receiver holds is cut there; the issuer keeps its own', async () => {
    const long = 'Venta al por mayor de maquinaria y equipo de oficina'
    const purchase = await issueTestSet(plan.purchase!, {
      ...issueOptions(),
      issuer: { ...issuer, businessActivity: long },
    })
    const invoice = purchase.cases.find((issued) => issued.type === 46)!.document
    expect(invoice.header.issuer.businessActivity).toBe(long)
    expect(invoice.header.receiver.businessActivity).toBe('Venta al por mayor de maquinaria y equip')
    const basic = await issueTestSet(plan.basic!, {
      ...issueOptions(),
      receiver: { ...receiver, businessActivity: long },
    })
    expect(basic.cases[0].document.header.receiver.businessActivity).toBe('Venta al por mayor de maquinaria y equip')
    expect(basic.cases[0].document.xml).toContain('<GiroRecep>Venta al por mayor de maquinaria y equip</GiroRecep>')
  })

  test('a basic credit note with no items at all gets the SIN MONTO line, and an issuer with a city keeps it as receiver', async () => {
    const basic = plan.basic!
    const options = { ...issueOptions(), issuer: { ...issuer, city: 'Santiago' } }
    const set = await issueTestSet(
      { ...basic, creditNotes: [{ ...basic.creditNotes[0], items: [] }], debitNotes: [] },
      options,
    )
    expect(set.cases[3].document.items.map((item) => item.name)).toEqual(['SIN MONTO'])
    expect(issuerAsReceiver(options.issuer).city).toBe('Santiago')
  })

  test('exempt returns with the accented wording, and a price change on a note whose items have no unit', async () => {
    const exempt = plan.exempt!
    const set = await issueTestSet(
      {
        ...exempt,
        creditNotes: [
          { ...exempt.creditNotes[0], reasonText: 'DEVOLUCIÓN DE MERCADERÍAS' },
          {
            ...exempt.creditNotes[0],
            caseId: 'x-1',
            referenceCode: 3 as const,
            reasonText: 'CORRIGE MONTO',
            items: [{ name: 'Propio', quantity: 3, unitPrice: 7 }],
          },
        ],
        debitNotes: [
          {
            ...exempt.debitNotes[0],
            referencedCase: 'x-1',
            referenceCode: 3 as const,
            reasonText: 'MODIFICA MONTO',
            items: [{ name: 'propio', quantity: 1, unitPrice: 9 }],
          },
        ],
      },
      issueOptions(),
    )
    expect(set.cases[1].document.items.map((item) => item.name)).toEqual(['Arriendo de oficina', 'Asesoria tributaria'])
    expect(set.cases[3].document.items[0]).toMatchObject({
      name: 'propio',
      quantity: 3,
      unit: 'UN',
      unitPrice: 9,
      exemptIndicator: 1,
    })
    const noQuantity = await issueTestSet(
      {
        ...exempt,
        // An exempt invoice whose lines add up to nothing is rejected, so the original has a second line.
        invoices: [
          {
            ...exempt.invoices[0],
            items: [
              { name: 'Arriendo', quantity: 0, unitPrice: 100, exempt: true },
              { name: 'Asesoria', quantity: 1, unitPrice: 100, exempt: true },
            ],
          },
        ],
        creditNotes: [
          {
            ...exempt.creditNotes[0],
            referenceCode: 3 as const,
            reasonText: 'MODIFICA MONTO',
            items: [{ name: 'Arriendo', quantity: 4, unitPrice: 90 }],
          },
        ],
        debitNotes: [],
      },
      issueOptions(),
    )
    // An original without a quantity cannot lend it: the note keeps its own.
    expect(noQuantity.cases[1].document.items[0]).toMatchObject({ name: 'Arriendo', quantity: 4, unitPrice: 90 })
    const noUnit = await issueTestSet(
      {
        ...exempt,
        invoices: [{ ...exempt.invoices[0], items: [{ name: 'Arriendo', quantity: 2, unitPrice: 100, exempt: true }] }],
        creditNotes: [
          {
            ...exempt.creditNotes[0],
            referenceCode: 3 as const,
            reasonText: 'MODIFICA MONTO',
            items: [{ name: 'Arriendo', quantity: 4, unitPrice: 90 }],
          },
        ],
        debitNotes: [],
      },
      issueOptions(),
    )
    // Neither the note nor the original names a unit: the line gets UN.
    expect(noUnit.cases[1].document.items[0]).toMatchObject({ quantity: 2, unit: 'UN', unitPrice: 90 })
  })

  test('a folio source of the caller is used as given', async () => {
    const taken: number[] = []
    const source = createFolioAllocator(certificationCafs())
    const options = {
      ...issueOptions(),
      folios: {
        take: async (type: DocumentType) => {
          const next = await source.take(type)
          taken.push(next.folio)
          return next
        },
      },
    }
    await issueTestSet(plan.guide!, options)
    expect(taken).toEqual([1, 2, 3])
  })
})

// A basic set of one invoice with the items given.
const invoiceAlone = (items: readonly PlannedItem[]): BasicSetPlan => ({
  kind: 'basic',
  attentionNumber: ATTENTION,
  invoices: [{ caseId: id(1), items }],
  creditNotes: [],
  debitNotes: [],
  folios: { 33: 1 },
})

test('a basic invoice whose lines add up to nothing stops the set: it would carry no VAT', async () => {
  // The SII rejects an invoice without its VAT (validation 55). A price of zero adds up to nothing, and so does a line
  // whose discount rounds up to all of it.
  const free = [{ name: 'Caja', quantity: 1, unitPrice: 0 }]
  const discounted = [{ name: 'Caja', quantity: 1, unitPrice: 1, discountPercent: 50 }]
  for (const items of [free, discounted]) {
    const error = await failure(issueTestSet(invoiceAlone(items), issueOptions()))
    expect(error.code).toBe('MISSING_FIELD')
    expect(error.details).toEqual({ field: 'totals.vatAmount' })
  }
})

test("random quantities and prices keep every document's totals consistent with calculateTotals", async () => {
  const item = fc.record({
    name: fc.constantFrom('Caja', 'Saco', 'Tubo'),
    quantity: fc.integer({ min: 1, max: 500 }),
    unitPrice: fc.integer({ min: 0, max: 100000 }),
    discountPercent: fc.option(fc.integer({ min: 0, max: 50 }), { nil: undefined }),
  })
  await fc.assert(
    fc.asyncProperty(fc.array(item, { minLength: 1, maxLength: 4 }), async (items) => {
      // An invoice whose lines add up to nothing is refused, as the test above shows: it has no totals to compare.
      fc.pre(items.some((line) => calculateLineAmount(line).amount > 0))
      const issued = await issueTestSet(invoiceAlone(items), issueOptions())
      const document = issued.cases[0].document
      expect(document.header.totals).toEqual(calculateTotals(document.items, { type: 33, vatRate: 19 }))
    }),
    { numRuns: 10 },
  )
})

// `QtyItem` starts above zero, so an item planned with no quantity is written with 1, and the set adds it up and
// discounts it with the same 1.
test('a basic invoice item planned with no quantity is written with 1, with its discount and its totals', async () => {
  const items = [{ name: 'Caja', quantity: 0, unitPrice: 2800, discountPercent: 10 }]
  const issued = await issueTestSet(invoiceAlone(items), issueOptions())
  const document = issued.cases[0].document
  expect(document.items[0]).toMatchObject({ quantity: 1, discountPercent: 10, discountAmount: 280, amount: 2520 })
  expect(document.header.totals).toEqual({ netAmount: 2520, vatRate: 19, vatAmount: 479, totalAmount: 2999 })
  expect(await validateAgainstXsd(issued.envelope.xml, 'EnvioDTE')).toEqual([])
})

// `createDocument` refuses a line percent whose share of the line rounds to no peso, since `DescuentoMonto` takes no
// zero (Formato DTE 2.5, field 30). The set leaves such a discount out, which changes no amount.
test('a basic invoice line whose discount rounds to no peso is issued without the discount', async () => {
  // 10 % of 4 is 0.4, which rounds to 0.
  const items = [{ name: 'Caja', quantity: 1, unitPrice: 4, discountPercent: 10 }]
  const issued = await issueTestSet(invoiceAlone(items), issueOptions())
  const line = issued.cases[0].document.items[0]
  expect(line).not.toHaveProperty('discountPercent')
  expect(line.amount).toBe(4)
})

test('a return of one unit of a discounted line takes the discount only when it comes to a peso', async () => {
  // 10 × 9 less 5 % is 85.5 less 4.5, written as 5; one unit of it is 9 less 0.45, which rounds to no peso.
  const plan: BasicSetPlan = {
    ...invoiceAlone([
      { name: 'Clip', quantity: 10, unitPrice: 9, discountPercent: 5 },
      { name: 'Caja', quantity: 1, unitPrice: 1000 },
    ]),
    creditNotes: [
      {
        caseId: id(2),
        referencedCase: id(1),
        referenceCode: 3,
        reasonText: 'DEVOLUCION DE MERCADERIAS',
        items: [{ name: 'Clip', quantity: 1, unitPrice: 0 }],
        itemsFromCase: null,
      },
    ],
    folios: { 33: 1, 61: 1 },
  }
  const issued = await issueTestSet(plan, issueOptions())
  expect(issued.cases[0].document.items[0]).toMatchObject({ discountPercent: 5, discountAmount: 5, amount: 85 })
  const returned = issued.cases[1].document.items[0]
  expect(returned).toMatchObject({ name: 'Clip', quantity: 1, unitPrice: 9, amount: 9 })
  expect(returned).not.toHaveProperty('discountPercent')
})

describe('customers in turn', () => {
  const customer = (rut: string, businessName: string) => ({ ...receiver, rut, businessName })
  const first = customer('11111111-1', 'CLIENTE UNO')
  const second = customer('14625621-K', 'CLIENTE DOS')
  const namedBy = (set: IssuedSet) =>
    Object.fromEntries(set.cases.map((issued) => [issued.caseId.split('-')[1], issued.document.header.receiver?.rut]))

  test('the invoices of a set name the customers in turn, and a note names the customer of the document it refers to', async () => {
    const set = await issueTestSet(plan.basic!, { ...issueOptions(), receivers: [first, second] })
    // Invoices 1 to 3 take turns; notes 4 to 6 follow their invoices; 7 follows note 6, which followed invoice 3.
    expect(namedBy(set)).toEqual({
      1: '11111111-1',
      2: '14625621-K',
      3: '11111111-1',
      4: '11111111-1',
      5: '14625621-K',
      6: '11111111-1',
      7: '11111111-1',
      8: '11111111-1',
    })
    expect(byCase(set, 2).document.header.receiver?.businessName).toBe('CLIENTE DOS')
    expect(byCase(set, 5).document.xml).toContain('<RUTRecep>14625621-K</RUTRecep>')
    expect(set.cases.every((issued) => verifyDocumentSignature(issued.document.xml).valid)).toBe(true)
    expect(await validateAgainstXsd(set.envelope.xml, 'EnvioDTE')).toEqual([])
  })

  test('without customers, or with an empty list, every document names the receiver of the options', async () => {
    const plain = await issueTestSet(plan.basic!, issueOptions())
    const empty = await issueTestSet(plan.basic!, { ...issueOptions(), receivers: [] })
    expect(new Set(Object.values(namedBy(plain)))).toEqual(new Set([RECEIVER_RUT]))
    expect(namedBy(empty)).toEqual(namedBy(plain))
  })

  test('a guide that is not an internal transfer takes its turn, and an internal transfer names the issuer and takes none', async () => {
    const set = await issueTestSet(plan.guide!, { ...issueOptions(), receivers: [first, second] })
    expect(namedBy(set)).toEqual({ 13: '11111111-1', 14: ISSUER_RUT, 15: '14625621-K' })
  })

  test('a single customer is named by every invoice, and the purchase set keeps naming the issuer', async () => {
    const exempt = await issueTestSet(plan.exempt!, { ...issueOptions(), receivers: [second] })
    expect(new Set(Object.values(namedBy(exempt)))).toEqual(new Set(['14625621-K']))
    const purchase = await issueTestSet(plan.purchase!, { ...issueOptions(), receivers: [first, second] })
    expect(new Set(Object.values(namedBy(purchase)))).toEqual(new Set([ISSUER_RUT]))
  })
})
