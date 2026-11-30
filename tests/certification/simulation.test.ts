import {
  issueSimulation,
  outsideDeclarableSize,
  simulationPasses,
  type IssuedSimulation,
} from '../../src/certification/simulation'
import { verifyEnvelopeSignature } from '../../src/envelope/sign'
import { chileTimestamp } from '../../src/time/chile'
import { calculateTotals } from '../../src/totals/calculate'
import { cafFor, fullPlan, issueOptions, issuer, receiver } from '../support/certification-fixtures'
import { ISSUER_RUT, RECEIVER_RUT } from '../support/fixtures'
import { failure } from '../support/portal'
import { ATTENTION } from '../support/test-set-samples'

// One pass over the plan, as the simulation issued it before it repeated its pass: what most of these tests look at.
const single = (cafs?: Parameters<typeof issueOptions>[0]) => ({ ...issueOptions(cafs), minimumDocuments: 0 })
const id = (n: number) => `${ATTENTION}-${n}`
const plan = fullPlan()
const byCase = (simulation: IssuedSimulation, n: number) => simulation.cases.find((issued) => issued.caseId === id(n))!

describe('the simulation of the whole plan', () => {
  let simulation: IssuedSimulation
  beforeAll(async () => {
    simulation = await issueSimulation(plan, single())
  })

  test('issues every case of the four sets in order, in one envelope, with the types it holds', () => {
    expect(simulation.cases.map((issued) => issued.type)).toEqual([
      33, 33, 33, 61, 61, 61, 56, 56, 34, 61, 61, 56, 52, 52, 52, 46, 61, 56,
    ])
    expect(simulation.types).toEqual([33, 61, 56, 34, 52, 46])
    expect(simulation.fewerThanRecommended).toBe(false)
    expect(simulation.envelope.documents).toHaveLength(18)
    expect(simulation.envelope.setId).toMatch(/^DTE_SetDoc_/)
    expect(simulation.envelope.cover.receiverRut).toBe('60803000-K')
    expect(verifyEnvelopeSignature(simulation.envelope.xml).valid).toBe(true)
  })

  test('says when the envelope is outside the 20 to 100 documents the declaration of the simulation takes', () => {
    expect(simulation.outsideDeclarableSize).toBe(true)
    expect([19, 20, 100, 101].map(outsideDeclarableSize)).toEqual([true, false, false, true])
  })

  test('no document carries the SET reference; notes carry one reference to their document', () => {
    for (const issued of simulation.cases) {
      expect(issued.document.references.some((reference) => reference.documentType === 'SET')).toBe(false)
    }
    expect(byCase(simulation, 1).document.references).toEqual([])
    expect(byCase(simulation, 13).document.references).toEqual([])
    const note = byCase(simulation, 4).document
    expect(note.references).toHaveLength(1)
    expect(note.references[0]).toMatchObject({
      lineNumber: 1,
      documentType: 33,
      folio: '1',
      code: 3,
      reason: 'DEVOLUCION DE MERCADERIAS',
    })
  })

  test('the global discount has no description, and invoices keep TpoTranVenta 1', () => {
    const second = byCase(simulation, 2).document
    expect(second.globalAdjustments).toEqual([{ lineNumber: 1, kind: 'discount', valueType: 'percent', value: 7 }])
    expect(second.header.options.saleTransactionType).toBe(1)
    expect(byCase(simulation, 9).document.header.options.saleTransactionType).toBeUndefined()
  })

  test('a return takes every item of the referenced document; a price change keeps the original quantity', () => {
    expect(byCase(simulation, 4).document.items.map((item) => [item.name, item.quantity, item.unitPrice])).toEqual([
      ['Cajon de manzanas', 130, 2800],
      ['Relleno de pollo', 90, 1700],
    ])
    expect(byCase(simulation, 8).document.items.map((item) => [item.name, item.quantity, item.unitPrice])).toEqual([
      ['Cajon de manzanas', 130, 3100],
    ])
    expect(byCase(simulation, 6).document.items.map((item) => item.name)).toEqual(['Cemento'])
  })

  test('a note without items gets a line named after its reason; an exempt return takes the items of its invoice', () => {
    expect(byCase(simulation, 5).document.items.map((item) => [item.name, item.amount])).toEqual([
      ['CORRIGE GIRO DEL RECEPTOR', 0],
    ])
    const exemptNote = byCase(simulation, 10).document
    expect(exemptNote.items.map((item) => [item.name, item.exemptIndicator])).toEqual([
      ['Arriendo de oficina', 1],
      ['Asesoria tributaria', 1],
    ])
    expect(byCase(simulation, 12).document.items[0]).toMatchObject({
      name: 'Asesoria tributaria',
      quantity: 2,
      unitPrice: 75000,
      exemptIndicator: 1,
    })
  })

  test('purchase documents and internal transfers name the issuer; a purchase note takes the original price', () => {
    expect(byCase(simulation, 16).document.header.receiver.rut).toBe(ISSUER_RUT)
    expect(byCase(simulation, 14).document.header.receiver.rut).toBe(ISSUER_RUT)
    expect(byCase(simulation, 13).document.header.receiver.rut).toBe(RECEIVER_RUT)
    expect(byCase(simulation, 14).document.header.options.transferType).toBe(5)
    const credit = byCase(simulation, 17).document
    expect(credit.items[0]).toMatchObject({
      name: 'Chatarra de fierro',
      quantity: 100,
      unitPrice: 1200,
      additionalTaxCodes: [15],
    })
    expect(credit.header.totals).toMatchObject({
      totalAmount: 120000,
      withholdings: [{ taxCode: 15, rate: 19, amount: 22800 }],
    })
    expect(credit.references[0]).toMatchObject({ documentType: 46, code: 3 })
  })
})

describe('edges', () => {
  test('a note whose case is not in the simulation carries no reference and keeps its own items', async () => {
    const basic = plan.basic!
    const simulation = await issueSimulation(
      {
        basic: {
          ...basic,
          invoices: basic.invoices.slice(1),
          creditNotes: [basic.creditNotes[0]],
          debitNotes: [basic.debitNotes[1]],
        },
      },
      single(),
    )
    expect(simulation.cases.map((issued) => issued.caseId)).toEqual([id(2), id(3), id(4), id(8)])
    expect(byCase(simulation, 4).document.references).toEqual([])
    expect(byCase(simulation, 4).document.items.map((item) => [item.name, item.quantity, item.unitPrice])).toEqual([
      ['Cajon de manzanas', undefined, undefined],
    ])
    expect(byCase(simulation, 8).document.items.map((item) => [item.name, item.quantity, item.unitPrice])).toEqual([
      ['Cajon de manzanas', 1, 3100],
    ])
    expect(simulation.fewerThanRecommended).toBe(true)
  })

  test('a purchase note item the invoice does not have gets price 1, and a basic note with an unknown name keeps its quantity', async () => {
    const purchase = plan.purchase!
    const simulation = await issueSimulation(
      {
        purchase: {
          ...purchase,
          creditNote: { ...purchase.creditNote!, items: [{ name: 'Otra cosa', quantity: 4, unitPrice: 0 }] },
          debitNote: null,
        },
        basic: {
          ...plan.basic!,
          creditNotes: [],
          debitNotes: [{ ...plan.basic!.debitNotes[1], items: [{ name: 'Desconocido', quantity: 1, unitPrice: 500 }] }],
        },
      },
      single(),
    )
    expect(byCase(simulation, 17).document.items[0]).toMatchObject({
      name: 'Otra cosa',
      quantity: 4,
      unitPrice: 1,
      amount: 4,
    })
    expect(byCase(simulation, 8).document.items[0]).toMatchObject({ name: 'Desconocido', quantity: 1, unitPrice: 500 })
  })

  test('notes without a referenced case, without items, or with a code 3 reason of neither kind', async () => {
    const basic = plan.basic!
    const simulation = await issueSimulation(
      {
        basic: {
          ...basic,
          creditNotes: [
            { ...basic.creditNotes[0], referencedCase: null, items: [] },
            {
              ...basic.creditNotes[0],
              caseId: 'c-2',
              reasonText: 'MODIFICA PRECIO',
              items: [{ name: 'Cajon de manzanas', quantity: 7, unitPrice: 10 }],
            },
            {
              ...basic.creditNotes[2],
              caseId: 'c-3',
              itemsFromCase: null,
              items: [{ name: 'Propio', quantity: 1, unitPrice: 2 }],
            },
            { ...basic.creditNotes[0], caseId: 'c-4', reasonText: '', items: [] },
          ],
          debitNotes: [],
        },
      },
      { ...single(), now: undefined },
    )
    const items = (index: number) =>
      simulation.cases[index].document.items.map((item) => [item.name, item.quantity, item.unitPrice])
    expect(simulation.cases[3].document.references).toEqual([])
    expect(items(3)).toEqual([['DEVOLUCION DE MERCADERIAS', undefined, undefined]])
    expect(items(4)).toEqual([['Cajon de manzanas', 7, 10]])
    expect(items(5)).toEqual([['Propio', 1, 2]])
    expect(items(6)).toEqual([['CORRECCION', undefined, undefined]])
    expect(simulation.cases[0].document.header.issueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  test('an exempt note with no items and no reason gets the CORRECCION line, exempt', async () => {
    const exempt = plan.exempt!
    const simulation = await issueSimulation(
      { exempt: { ...exempt, creditNotes: [{ ...exempt.creditNotes[0], reasonText: '', items: [] }], debitNotes: [] } },
      single(),
    )
    expect(simulation.cases[1].document.items.map((item) => [item.name, item.exemptIndicator])).toEqual([
      ['CORRECCION', 1],
    ])
  })

  test('an empty plan is MISSING_FIELD, and only the guide set is fewer than recommended', async () => {
    expect((await failure(issueSimulation({}, single()))).details).toEqual({ field: 'cases' })
    const guides = await issueSimulation({ guide: plan.guide }, single([cafFor(52)]))
    expect(guides.cases).toHaveLength(3)
    expect(guides.fewerThanRecommended).toBe(true)
    expect(guides.types).toEqual([52])
    expect(guides.cases[1].document.header.receiver.businessName).toBe(issuer.businessName)
  })
})

describe('what the SII receives, as the field writes it', () => {
  let simulation: IssuedSimulation
  beforeAll(async () => {
    simulation = await issueSimulation(plan, single())
  })

  // The simulation issues the guides of the set, which names a motive and gives neither who issues the guide nor a
  // price in another currency.
  test('a guide whose motive is an export is issued with its transfer reason alone', async () => {
    const [first, , third] = plan.guide!.guides
    const guides = [
      { ...first, transferReason: 8 },
      { ...third, transferReason: 9 },
    ]
    const exported = await issueSimulation({ guide: { ...plan.guide!, guides } }, single([cafFor(52)]))
    expect(exported.cases.map((issued) => issued.document.header.options.transferType)).toEqual([8, 9])
    for (const { document } of exported.cases) {
      expect(document.header.issuer.exportGuide).toBeUndefined()
      expect(document.items[0].otherCurrency).toBeUndefined()
      expect(document.xml).not.toContain('GuiaExport')
      expect(document.xml).not.toContain('OtrMnda')
    }
  })

  test('a guide never carries the dispatch type, and a guide with no amounts totals 0 with the VAT rate', () => {
    for (const n of [13, 14, 15]) expect(byCase(simulation, n).document.header.options.dispatchType).toBeUndefined()
    expect(byCase(simulation, 14).document.header.totals).toEqual({ vatRate: 19, totalAmount: 0 })
    expect(byCase(simulation, 14).document.items[0]).toMatchObject({ unit: 'UN', amount: 0 })
  })

  test('a note with a total of 0 carries the total alone, without the VAT rate', () => {
    expect(byCase(simulation, 5).document.header.totals).toEqual({ totalAmount: 0 })
  })

  test('the totals are the sums of the lines, the global discount only on the net', () => {
    expect(byCase(simulation, 2).document.header.totals).toEqual({
      netAmount: 159960,
      exemptAmount: 20000,
      vatRate: 19,
      vatAmount: 30392,
      totalAmount: 210352,
    })
    expect(byCase(simulation, 9).document.header.totals).toEqual({ exemptAmount: 610000, totalAmount: 610000 })
  })

  test('the receiver and the issuer carry only the fields of the simulation, the receiver city is its commune', () => {
    const { issuer: written, receiver: received } = byCase(simulation, 1).document.header
    expect(received.city).toBe('Providencia')
    expect(written.city).toBe('Ñuñoa')
    expect(byCase(simulation, 16).document.header.receiver.city).toBe('Ñuñoa')
  })

  test('the debit note of the purchase set takes the price of the credit note it references', () => {
    expect(byCase(simulation, 18).document.items[0]).toMatchObject({ unitPrice: 1200, quantity: 100 })
  })
})

describe('the clocks of the simulation', () => {
  test('dated on the local day, stamped on UTC seconds, enveloped on Chile time, named on the local clock', async () => {
    const at = new Date(2026, 10, 5, 23, 30, 15, 123)
    const simulation = await issueSimulation({ guide: plan.guide }, { ...single([cafFor(52)]), now: () => at })
    const stamp = at.toISOString().slice(0, 19)
    for (const issued of simulation.cases) {
      expect(issued.document.header.issueDate).toBe('2026-11-05')
      expect(issued.document.ted.stampedAt).toBe(stamp)
      expect(issued.document.signedAt).toBe(stamp)
    }
    expect(simulation.envelope.cover.signedAt).toBe(chileTimestamp(at))
    expect(simulation.envelope.setId).toBe('DTE_SetDoc_05_11_2026_23_30_15_123')
  })
})

describe('the party fields', () => {
  test('only the fields the simulation writes reach the documents', async () => {
    const options = single([cafFor(52)])
    const simulation = await issueSimulation(
      { guide: { ...plan.guide!, guides: [plan.guide!.guides[0]] } },
      {
        ...options,
        issuer: { ...issuer, city: 'Santiago', phone: '+56 2 2345 6789', email: 'ventas@example.cl', branch: 'Matriz' },
        receiver: { ...receiver, city: 'Valparaiso', contact: 'Juan Perez', email: 'compras@example.cl' },
      },
    )
    const header = simulation.cases[0].document.header
    expect(header.issuer).toEqual({
      rut: ISSUER_RUT,
      businessName: issuer.businessName,
      businessActivity: issuer.businessActivity,
      activityCode: 620200,
      address: issuer.address,
      commune: issuer.commune,
      city: 'Santiago',
    })
    expect(header.receiver).toEqual({
      rut: RECEIVER_RUT,
      businessName: receiver.businessName,
      businessActivity: receiver.businessActivity,
      address: receiver.address,
      commune: receiver.commune,
      city: 'Valparaiso',
    })
  })

  test('the issuer as receiver of its purchase documents has its business activity cut at 40 characters', async () => {
    const long = 'Venta al por mayor de maquinaria y equipo de oficina'
    const simulation = await issueSimulation(
      { purchase: plan.purchase! },
      { ...single(), issuer: { ...issuer, businessActivity: long } },
    )
    const header = simulation.cases[0].document.header
    expect(header.issuer.businessActivity).toBe(long)
    expect(header.receiver.businessActivity).toBe('Venta al por mayor de maquinaria y equip')
  })

  // `DTE_v10.xsd` asks every issuer for its `Acteco`, so an issuer without one stops the simulation before stamping.
  test('an issuer without an activity code is refused, and a receiver without a line of business carries none', async () => {
    const guide = { guide: { ...plan.guide!, guides: [plan.guide!.guides[0]] } }
    const { activityCode, ...bare } = issuer
    void activityCode
    const { businessActivity, ...nameless } = receiver
    void businessActivity
    await expect(
      issueSimulation(guide, { ...single([cafFor(52)]), issuer: bare, receiver: nameless }),
    ).rejects.toMatchObject({ code: 'MISSING_FIELD', details: { field: 'issuer.activityCode' } })
    const simulation = await issueSimulation(guide, { ...single([cafFor(52)]), receiver: nameless })
    expect(simulation.cases[0].document.header.receiver.businessActivity).toBeUndefined()
  })
})

describe('the items of the notes, as the field resolves them', () => {
  const basic = plan.basic!
  const run = (creditNotes: typeof basic.creditNotes, invoices = basic.invoices) =>
    issueSimulation({ basic: { ...basic, invoices, creditNotes, debitNotes: [] } }, single())
  const itemsOf = (simulation: IssuedSimulation, caseId: string) =>
    simulation.cases
      .find((issued) => issued.caseId === caseId)!
      .document.items.map((item) => [item.name, item.quantity, item.unitPrice])

  test('a return written with the accent, a cancellation, and a price change on an item with no quantity', async () => {
    const [devolucion, , anula] = basic.creditNotes
    const simulation = await run(
      [
        { ...devolucion, caseId: 'n-1', reasonText: 'DEVOLUCIÓN DE MERCADERIAS' },
        { ...anula, caseId: 'n-2', items: [{ name: 'Otro', quantity: 3, unitPrice: 9 }] },
        {
          ...anula,
          caseId: 'n-3',
          reasonText: 'anula factura',
          items: [{ name: 'Propio', quantity: 3, unitPrice: 9 }],
        },
      ],
      [
        { ...basic.invoices[0], items: [{ name: 'Cajon de manzanas', quantity: 0, unitPrice: 2800 }] },
        basic.invoices[2],
      ],
    )
    // `QtyItem` starts above zero: an item planned with no quantity is written with 1, the one its amount is added up
    // with.
    expect(itemsOf(simulation, 'n-1')).toEqual([['Cajon de manzanas', 1, 2800]])
    const invoice = simulation.cases[0].document
    expect(invoice.items[0]).toMatchObject({ quantity: 1, amount: 2800 })
    expect(invoice.header.totals).toMatchObject({ netAmount: 2800 })
    expect(itemsOf(simulation, 'n-2')).toEqual([['Cemento', 10, 8000]])
    expect(itemsOf(simulation, 'n-3')).toEqual([['Propio', 3, 9]])
  })

  test('a price change keeps its own quantity when the original has none', async () => {
    const change = basic.debitNotes[1]
    const simulation = await run(
      [{ ...change, items: [{ name: 'Cajon de manzanas', quantity: 7, unitPrice: 3100 }] }],
      [{ ...basic.invoices[0], items: [{ name: 'Cajon de manzanas', quantity: 0, unitPrice: 2800 }] }],
    )
    expect(itemsOf(simulation, change.caseId)).toEqual([['Cajon de manzanas', 7, 3100]])
  })
})

describe('the purchase notes, as the field prices them', () => {
  const purchase = plan.purchase!
  const run = (creditNote: typeof purchase.creditNote) =>
    issueSimulation({ purchase: { ...purchase, creditNote, debitNote: null } }, single())

  test('a note whose invoice is not in the simulation keeps its own price, and a price of nothing is no price', async () => {
    const simulation = await run({
      ...purchase.creditNote!,
      referencedCase: 'nope',
      items: [{ name: 'Chatarra de fierro', quantity: 100, unitPrice: 0 }],
    })
    const note = simulation.cases[1].document
    expect(note.references).toEqual([])
    expect(note.items[0]).toMatchObject({ quantity: 100, amount: 0 })
    expect(note.items[0]).not.toHaveProperty('unitPrice')
    expect(note.header.totals).toEqual({ totalAmount: 0 })
  })

  test('the item is found by its name trimmed, as written', async () => {
    const simulation = await run({
      ...purchase.creditNote!,
      items: [{ name: ' Chatarra de fierro ', quantity: 100, unitPrice: 0 }],
    })
    expect(simulation.cases[1].document.items[0]).toMatchObject({ quantity: 100, unitPrice: 1200 })
    const upper = await run({
      ...purchase.creditNote!,
      items: [{ name: 'CHATARRA DE FIERRO', quantity: 100, unitPrice: 0 }],
    })
    expect(upper.cases[1].document.items[0]).toMatchObject({ unitPrice: 1 })
  })

  // `QtyItem` starts above zero, so an item planned with no quantity is written with 1, and the totals add it up so.
  test('an invoice item planned with no quantity is written with 1, and its totals with it', async () => {
    const invoice = { ...purchase.invoice, items: [{ name: 'Chatarra de fierro', quantity: 0, unitPrice: 1200 }] }
    const simulation = await issueSimulation(
      { purchase: { ...purchase, invoice, creditNote: null, debitNote: null } },
      single(),
    )
    const document = simulation.cases[0].document
    expect(document.items[0]).toMatchObject({ quantity: 1, unitPrice: 1200, amount: 1200 })
    expect(document.header.totals).toMatchObject({ netAmount: 1200, vatAmount: 228, totalAmount: 1200 })
  })

  test('a credit note that corrects a text writes its priced items at zero, and its total alone', async () => {
    const simulation = await run({
      ...purchase.creditNote!,
      referenceCode: 2,
      items: [{ name: 'Chatarra de fierro', quantity: 100, unitPrice: 1200 }],
    })
    const note = simulation.cases[1].document
    expect(note.references[0]).toMatchObject({ code: 2 })
    expect(note.items[0]).toMatchObject({ quantity: 100, unitPrice: 1200, amount: 0 })
    expect(note.header.totals).toEqual({ totalAmount: 0 })
  })
})

describe('the lines of an invoice, as createDocument writes them', () => {
  test('the net is the sum of the lines, each worked out over its decimal digits', async () => {
    const basic = plan.basic!
    const items = [
      // 100 × 0.145 and 1500 × 0.009 are 14.5 and 13.5, and 9.2 % of 375 is 34.5: in binary floating point each is a
      // hair below its half.
      { name: 'Tornillo', quantity: 100, unitPrice: 0.145 },
      { name: 'Arandela', quantity: 1500, unitPrice: 0.009 },
      { name: 'Bisagra', quantity: 1, unitPrice: 375, discountPercent: 9.2 },
    ]
    const simulation = await issueSimulation(
      { basic: { ...basic, invoices: [{ ...basic.invoices[0], items }], creditNotes: [], debitNotes: [] } },
      single(),
    )
    const { document } = simulation.cases[0]
    expect(document.items.map((item) => item.amount)).toEqual([15, 14, 340])
    expect(document.header.totals).toEqual({ netAmount: 369, vatRate: 19, vatAmount: 70, totalAmount: 439 })
  })
})

describe('a credit note that corrects a text', () => {
  test('writes its priced items at zero, and its total alone', async () => {
    const basic = plan.basic!
    const priced = [{ name: 'Cemento', quantity: 2, unitPrice: 8000 }]
    const simulation = await issueSimulation(
      {
        basic: {
          ...basic,
          creditNotes: basic.creditNotes.map((note) => (note.referenceCode === 2 ? { ...note, items: priced } : note)),
          debitNotes: [],
        },
      },
      single(),
    )
    const note = byCase(simulation, 5).document
    expect(note.references[0]).toMatchObject({ code: 2 })
    expect(note.items).toEqual([expect.objectContaining({ name: 'Cemento', unitPrice: 8000, amount: 0 })])
    expect(note.header.totals).toEqual({ totalAmount: 0 })
  })
})

describe('the global discount', () => {
  test('a discount of 0 is no discount', async () => {
    const basic = plan.basic!
    const simulation = await issueSimulation(
      {
        basic: {
          ...basic,
          invoices: [{ ...basic.invoices[1], globalDiscountPercent: 0 }],
          creditNotes: [],
          debitNotes: [],
        },
      },
      single(),
    )
    expect(simulation.cases[0].document.globalAdjustments).toEqual([])
  })

  // 14.5 % of 100 is 14.5, a hair below its half in binary floating point: the net is 85, as `calculateTotals` gives
  // for the same line and discount.
  test('is worked out over its decimal digits, as createDocument works it out', async () => {
    const basic = plan.basic!
    const invoice = { ...basic.invoices[0], items: [{ name: 'Tornillo', quantity: 1, unitPrice: 100 }] }
    const simulation = await issueSimulation(
      { basic: { ...basic, invoices: [{ ...invoice, globalDiscountPercent: 14.5 }], creditNotes: [], debitNotes: [] } },
      single(),
    )
    const { document } = simulation.cases[0]
    expect(document.header.totals).toEqual({ netAmount: 85, vatRate: 19, vatAmount: 16, totalAmount: 101 })
    expect(document.header.totals).toEqual(
      calculateTotals(document.items, { type: 33, globalAdjustments: document.globalAdjustments }),
    )
  })
})

// Field behaviour: the "Declarar avance" form takes a simulation envelope of 20 to 100 documents. A pass over a plan
// that holds fewer is repeated whole until the envelope holds the minimum, never past 100.
describe('the passes of a simulation', () => {
  test('a pass that holds the minimum is issued alone, as one pass was', async () => {
    const alone = await issueSimulation(plan, { ...issueOptions(), minimumDocuments: 18 })
    const once = await issueSimulation(plan, single())
    expect(alone.passes).toBe(1)
    expect(once.passes).toBe(1)
    expect(alone.envelope.xml).toBe(once.envelope.xml)
  })

  test('a pass of fewer documents is repeated whole, each note referring to the document of its own pass', async () => {
    const simulation = await issueSimulation({ basic: plan.basic }, issueOptions())
    expect(simulation.passes).toBe(3)
    expect(simulation.cases).toHaveLength(24)
    expect(simulation.envelope.documents).toHaveLength(24)
    expect(simulation.fewerThanRecommended).toBe(false)
    expect(simulation.outsideDeclarableSize).toBe(false)
    const pass = [33, 33, 33, 61, 61, 61, 56, 56]
    expect(simulation.cases.map((issued) => issued.type)).toEqual([...pass, ...pass, ...pass])
    expect(simulation.cases.slice(8, 16).map((issued) => issued.caseId)).toEqual(
      simulation.cases.slice(0, 8).map((issued) => issued.caseId),
    )
    expect(simulation.types).toEqual([33, 61, 56])
    // Every document takes a folio of its own, and the credit note of case 4 refers to the invoice of its own pass.
    expect(new Set(simulation.cases.map((issued) => `${issued.type}-${issued.folio}`)).size).toBe(24)
    const invoices = simulation.cases.filter((issued) => issued.caseId === id(1)).map((issued) => issued.folio)
    const notes = simulation.cases.filter((issued) => issued.caseId === id(4))
    expect(new Set(invoices).size).toBe(3)
    expect(notes.map((issued) => issued.document.references[0].folio)).toEqual(invoices.map(String))
  })

  test('a note never refers to a document of an earlier pass', async () => {
    const basic = plan.basic!
    // The credit note names the debit note, which its pass issues after it: no pass finds it, the later ones neither.
    const creditNote = { ...basic.creditNotes[0], referencedCase: basic.debitNotes[0].caseId }
    const simulation = await issueSimulation(
      {
        basic: {
          ...basic,
          invoices: [basic.invoices[0]],
          creditNotes: [creditNote],
          debitNotes: [basic.debitNotes[0]],
        },
      },
      issueOptions(),
    )
    expect(simulation.passes).toBe(7)
    const credits = simulation.cases.filter((issued) => issued.type === 61)
    expect(credits).toHaveLength(7)
    expect(credits.every((issued) => issued.document.references.length === 0)).toBe(true)
  })

  test('a minimum of 0 issues one pass, and one that is not a whole number from 0 to 100 takes no folio', async () => {
    const guides = await issueSimulation({ guide: plan.guide }, single([cafFor(52)]))
    expect(guides.passes).toBe(1)
    expect(guides.outsideDeclarableSize).toBe(true)
    for (const minimumDocuments of [-1, 101, 2.5]) {
      const options = { ...issueOptions([cafFor(52)]), minimumDocuments }
      expect((await failure(issueSimulation({ guide: plan.guide }, options))).details).toEqual({
        field: 'minimumDocuments',
      })
    }
  })

  test('the passes reach the minimum and never go past 100 documents', () => {
    expect([8, 18, 19, 20, 0, 120].map((documents) => simulationPasses(documents))).toEqual([3, 2, 2, 1, 1, 1])
    expect(simulationPasses(1)).toBe(20)
    expect(simulationPasses(40, 100)).toBe(2)
    // Two passes of 60 would be 120: one pass, short of the minimum asked for, stays within 100.
    expect(simulationPasses(60, 100)).toBe(1)
    expect(simulationPasses(30, 100)).toBe(3)
    expect(simulationPasses(8, 0)).toBe(1)
    expect(() => simulationPasses(8, 101)).toThrow(expect.objectContaining({ code: 'INVALID_OPTION' }))
  })
})
