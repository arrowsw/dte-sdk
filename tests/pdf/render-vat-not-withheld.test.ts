import type { DocumentInput } from '../../src/model/document'
import { GAP, ROLL, ROLL_FONT, TABLE } from '../../src/pdf/layout'
import { parsePrintableDocuments, type PrintableDocument, type PrintableItem } from '../../src/pdf/parse'
import { renderPrintedSample, type RenderPrintedSampleOptions } from '../../src/pdf/render'
import { FIXED_NOW } from '../support/fixtures'
import { pdfBoxes, pdfPage, pdfText, pdfTextPositions } from '../support/pdf'
import { exemptInvoice, invoice, issue, issuer, otherCurrencyXml, receiver } from '../support/printed-fixtures'

// The VAT not withheld (Formato DTE 2.5, field 118, `IVANoRet`; field 137, `IVANoRetOtrMnda`) is marked I, "Debe estar
// impreso" (page 11), and is no part of the total (field 124, `MntTotal`): it prints under the total, apart from the
// amounts that add up to it, on the sheet, on the roll and in the block of another currency.

// Each test renders documents, slow on instrumented CI runners.
jest.setTimeout(60_000)

const render = (doc: PrintableDocument, options: RenderPrintedSampleOptions = {}) =>
  renderPrintedSample(doc, { now: () => FIXED_NOW, ...options })
const first = (xml: string): PrintableDocument => parsePrintableDocuments(xml)[0]
const built = (input: Omit<DocumentInput, 'issueDate' | 'issuer'>): PrintableDocument =>
  first(issue({ issueDate: '2026-11-15', issuer, receiver, ...input } as DocumentInput).xml)

const wheat = [{ name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }]
const purchaseReference = [{ documentType: 46, folio: 14, date: '2026-11-15', code: 3 as const, reason: 'Corrige' }]
const references = (type: 46 | 56 | 61) => (type === 46 ? {} : { references: purchaseReference })
// A purchase invoice or a note of one that withholds 4 % of the VAT of 10.000 under code 34, worked out.
const partial = (type: 46 | 56 | 61): PrintableDocument =>
  built({ type, folio: 14, withholdVat: false, items: wheat, ...references(type) })
const byHand = (type: 46 | 56 | 61, vatNotWithheld: number): PrintableDocument =>
  built({
    type,
    folio: 15,
    items: wheat,
    ...references(type),
    totals: {
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      withholdings: [{ taxCode: 34, rate: 4, amount: 400 }],
      vatNotWithheld,
      totalAmount: 11500,
    },
  })
const without = (doc: PrintableDocument): PrintableDocument => ({
  ...doc,
  totals: { ...doc.totals, vatNotWithheld: undefined },
})

const TOTALS =
  'Monto Neto\n$10.000\nIVA (19%)\n$1.900\nIVA RETENIDO TRIGO (4%)\n-$400\nMonto Total\n$11.500\nIVA No Retenido\n$1.500\n'
const count = (text: string, part: string): number => text.split(part).length - 1

const foreign = first(otherCurrencyXml)
const foreignWithout: PrintableDocument = {
  ...foreign,
  otherCurrency: { ...foreign.otherCurrency!, vatNotWithheld: undefined },
}
// A purchase invoice given by hand with the amounts in another currency and their VAT not withheld, and with both:
// the VAT not withheld in pesos too.
const foreignPurchase: PrintableDocument = { ...foreign, type: 46 }
const both: PrintableDocument = { ...foreignPurchase, totals: { ...foreign.totals, vatNotWithheld: 700 } }

describe.each(['sheet', 'roll'] as const)('on the %s', (paper) => {
  const text = async (doc: PrintableDocument): Promise<string> => pdfText(await render(doc, { paper }))

  test.each([46, 56, 61] as const)(
    'a %p that withholds part of its VAT, worked out, prints it under the total, apart from the amounts',
    async (type) => {
      const printed = await text(partial(type))
      expect(printed).toContain(TOTALS)
      expect(count(printed, 'No Retenido')).toBe(1)
    },
  )

  test.each([46, 56, 61] as const)('a %p given by hand prints it there too', async (type) => {
    expect(await text(byHand(type, 1500))).toContain(TOTALS)
  })

  test('as the document carries it, never worked out again', async () => {
    const printed = await text(byHand(46, 1499))
    expect(printed).toContain('Monto Total\n$11.500\nIVA No Retenido\n$1.499\n')
  })

  test('a purchase invoice that withholds the whole VAT prints no row of it', async () => {
    const whole = built({
      type: 46,
      folio: 16,
      withholdVat: true,
      items: [{ name: 'Chatarra', quantity: 10, unitPrice: 1000 }],
    })
    const printed = await text(whole)
    expect(printed).toContain(
      'Monto Neto\n$10.000\nIVA (19%)\n$1.900\nIVA retenido total (19%)\n-$1.900\nMonto Total\n$10.000\n',
    )
    expect(printed).not.toContain('No Retenido')
  })

  test('a document with no withholding prints no row of it, and its totals as before', async () => {
    const printed = await text(first(invoice.xml))
    expect(printed).toContain('Descuento Global\n5%\nMonto Neto\n$213.750\nIVA (19%)\n$40.613\nMonto Total\n$254.363\n')
    expect(printed).not.toContain('No Retenido')
  })

  test('a zero is no row, in pesos or in another currency', async () => {
    const zero = { ...partial(46), totals: { ...partial(46).totals, vatNotWithheld: 0 } }
    expect(await text(zero)).not.toContain('No Retenido')
    const zeroForeign = { ...foreign, otherCurrency: { ...foreign.otherCurrency!, vatNotWithheld: 0 } }
    expect(await text(zeroForeign)).not.toContain('No Retenido')
  })

  // Field 118 is marked 0 on an invoice too: the sample prints what the document carries, on every type but the 34.
  test('an invoice that carries one prints it under the total, as it carries it', async () => {
    const sale = first(invoice.xml)
    expect(await text({ ...sale, totals: { ...sale.totals, vatNotWithheld: 900 } })).toContain(
      'Monto Total\n$254.363\nIVA No Retenido\n$900\n',
    )
  })

  // Formato DTE 2.5 marks field 118 0 on an exempt invoice, which carries no VAT.
  const exempt = first(exemptInvoice.xml)
  const exemptCarrying: PrintableDocument = { ...exempt, totals: { ...exempt.totals, vatNotWithheld: 900 } }

  test('an exempt invoice prints none in pesos, as before, even when it carries one', async () => {
    const printed = await text(exemptCarrying)
    expect(printed).toContain('Monto Exento\n$50.000\nMonto Total\n$50.000\n')
    expect(printed).not.toContain('No Retenido')
  })

  test("an exempt invoice still prints the one of another currency, under that block's total", async () => {
    const printed = await text({
      ...exemptCarrying,
      otherCurrency: { currency: 'DOLAR USA', exempt: 52.6, withholdings: [], total: 52.6, vatNotWithheld: 0.95 },
    })
    expect(printed).toContain(
      'Monto Total\n$50.000\nOtra Moneda: DOLAR USA\nMonto Exento\n52,6\nMonto Total\n52,6\nIVA No Retenido\n0,95\n',
    )
    expect(count(printed, 'No Retenido')).toBe(1)
  })

  test('the block of another currency prints its own under its own total', async () => {
    const printed = await text(foreign)
    const block = printed.slice(printed.indexOf('Otra Moneda: DOLAR USA'))
    expect(block).toMatch(/IVA ANTICIPADO\sFAENAMIENTO CARNE \(5%\)\n2,1\nMonto Total\n129,27\nIVA No Retenido\n1,5\n/)
    expect(count(printed, 'No Retenido')).toBe(1)
  })

  test('the block of another currency without it ends with its total', async () => {
    const printed = await text(foreignWithout)
    expect(printed).toMatch(/\nMonto Total\n129,27\n/)
    expect(printed).not.toContain('No Retenido')
  })

  test('with both, each under its own total, the one in pesos before the block of another currency', async () => {
    const printed = await text(both)
    expect(printed).toContain('Monto Total\n$122.810\nIVA No Retenido\n$700\nOtra Moneda: DOLAR USA\n')
    expect(printed).toMatch(/\nMonto Total\n129,27\nIVA No Retenido\n1,5\n/)
  })
})

// The baseline of a text drawn on the first page, the first time it is drawn after another.
const baseline = (positions: Awaited<ReturnType<typeof pdfTextPositions>>, text: string, after = ''): number => {
  const from = after === '' ? 0 : positions.findIndex((position) => position.text === after)
  const at = positions.findIndex((position, index) => index > from && position.text === text)
  if (at < 0) throw new Error(`no ${text}`)
  return positions[at].y
}

describe('the row stands apart', () => {
  // A row of the totals box on the sheet: its cell and the two points under it.
  const SHEET_ROW = TABLE.rowHeight + 2

  test('on the sheet, a small gap under the total, the rows above it a row apart each', async () => {
    const positions = await pdfTextPositions(await render(partial(46)))
    const step = (from: string, to: string): number => baseline(positions, from) - baseline(positions, to)
    expect(step('IVA (19%)', 'IVA RETENIDO TRIGO (4%)')).toBeCloseTo(SHEET_ROW, 0)
    expect(step('IVA RETENIDO TRIGO (4%)', 'Monto Total')).toBeCloseTo(SHEET_ROW, 0)
    expect(Math.abs(step('Monto Total', 'IVA No Retenido') - (SHEET_ROW + GAP.small))).toBeLessThanOrEqual(1)
  })

  test('on the sheet, its box stands a small gap under the box of the total', async () => {
    const pdf = await render(partial(46))
    const positions = await pdfTextPositions(pdf)
    const boxes = await pdfBoxes(pdf)
    // The cell a label is drawn in: the one its text starts in, its baseline inside it.
    const cellOf = (label: string) => {
      const at = positions.find((position) => position.text === label)
      const cell = boxes.find((box) => at && box.x === at.x - TABLE.padX && box.y < at.y && at.y < box.y + box.height)
      if (!cell) throw new Error(`no cell of ${label}`)
      return cell
    }
    const space = (above: string, below: string): number => cellOf(above).y - (cellOf(below).y + cellOf(below).height)
    expect(space('IVA RETENIDO TRIGO (4%)', 'Monto Total')).toBe(0)
    expect(space('Monto Total', 'IVA No Retenido')).toBe(GAP.small)
  })

  test('on the sheet the page takes the row and its gap', async () => {
    const height = async (doc: PrintableDocument) => (await pdfPage(await render(doc))).height
    expect(await height(partial(46))).toBe((await height(without(partial(46)))) + SHEET_ROW + GAP.small)
    expect(await height(foreign)).toBe((await height(foreignWithout)) + SHEET_ROW + GAP.small)
    // In pesos, a gap above it and one under it, above the block of another currency.
    expect(await height(both)).toBe((await height(foreignPurchase)) + SHEET_ROW + GAP.small * 2)
  })

  test('on the sheet, a gap under it before the block of another currency', async () => {
    const positions = await pdfTextPositions(await render(both))
    const step = baseline(positions, 'IVA No Retenido') - baseline(positions, 'Otra Moneda: DOLAR USA')
    expect(Math.abs(step - (SHEET_ROW + GAP.small))).toBeLessThanOrEqual(1)
  })

  test('on the roll the page takes the row and half a gap', async () => {
    const height = async (doc: PrintableDocument) => (await pdfPage(await render(doc, { paper: 'roll' }))).height
    const row = ROLL_FONT.body * ROLL.leading + ROLL.gap / 2
    expect(await height(partial(46))).toBe((await height(without(partial(46)))) + row)
    expect(await height(foreign)).toBe((await height(foreignWithout)) + row)
    // In pesos, half a gap above it and half a gap under it, above the block of another currency.
    expect(await height(both)).toBe((await height(foreignPurchase)) + row + ROLL.gap / 2)
  })

  test('on the roll, half a gap under the total', async () => {
    const positions = await pdfTextPositions(await render(partial(46), { paper: 'roll' }))
    const line = (size: number): number => size * ROLL.leading
    const step = (from: string, to: string): number => baseline(positions, from) - baseline(positions, to)
    // A baseline sits the size of its text under the top of its line.
    expect(Math.abs(step('IVA (19%)', 'IVA RETENIDO TRIGO (4%)') - line(ROLL_FONT.body))).toBeLessThanOrEqual(1)
    const underTotal = line(ROLL_FONT.total) + ROLL.gap / 2 + ROLL_FONT.body - ROLL_FONT.total
    expect(Math.abs(step('Monto Total', 'IVA No Retenido') - underTotal)).toBeLessThanOrEqual(1)
    const twice = await pdfTextPositions(await render(both, { paper: 'roll' }))
    const apart = baseline(twice, 'IVA No Retenido') - baseline(twice, 'Otra Moneda: DOLAR USA')
    expect(
      Math.abs(apart - (line(ROLL_FONT.body) + ROLL.gap / 2 + ROLL_FONT.total - ROLL_FONT.body)),
    ).toBeLessThanOrEqual(1)
  })
})

describe('when the totals go on to a second page of the sheet', () => {
  const items: readonly PrintableItem[] = Array.from({ length: 60 }, (_, index) => ({
    code: `T-${index + 1}`,
    name: `Trigo lote ${index + 1}`,
    quantity: 1,
    unitPrice: 1000,
    amount: 1000,
  }))

  test('the row goes with them, under the total, and the first page carries none of them', async () => {
    const pdf = await render({ ...partial(46), items })
    const { pages } = await pdfPage(pdf)
    expect(pages).toBe(2)
    expect(await pdfText(pdf, 0)).not.toMatch(/Monto Total|No Retenido/)
    const last = await pdfText(pdf, 1)
    expect(last).toContain('Página 2 de 2\n')
    expect(last).toContain(TOTALS)
  })
})

// Each row of the totals as it prints, from the first amount to the total: its label, over as many lines as it took,
// and its amount with the sign it prints; then the total, and what follows it.
const AMOUNT = /^-?\$?\d[\d.]*(,\d+)?%?$/
const FIRST_ROW = /^(Monto Neto|Monto Exento|Descuento Global|Recargo Global)/
const columnOf = (text: string) => {
  const lines = text.split('\n')
  const start = lines.findIndex((line) => FIRST_ROW.test(line))
  const end = lines.indexOf('Monto Total', start)
  const rows: [string, string][] = []
  let label: string[] = []
  for (const line of lines.slice(start, end))
    if (AMOUNT.test(line)) {
      rows.push([label.join(' '), line])
      label = []
    } else label.push(line)
  return { rows, total: lines[end + 1], after: lines.slice(end + 2) }
}
const amountOf = (written: string): number => Number(written.replace(/[$.]/g, '').replace(',', '.'))
// A global adjustment is in the net amount already, and a base is what a tax is worked out on: the total adds neither,
// and both print among the amounts, as before.
const NOT_ADDED = /^(Descuento Global|Recargo Global|Monto Base)/

describe('the amounts left in the column add up to the total, with the signs they print', () => {
  const scrap = (quantity: number) => [{ name: 'Chatarra', quantity, unitPrice: 1200 }]
  const withheld = (type: 33 | 46 | 61, folio: number, items: DocumentInput['items'], withholdVat: boolean) =>
    built({ type, folio, withholdVat, items, ...(type === 61 ? references(type) : {}) })
  // Each document, and the rows of its column the total does not add.
  const documents: readonly (readonly [name: string, doc: PrintableDocument, notAdded: readonly string[]])[] = [
    ['an invoice with a global discount', first(invoice.xml), ['Descuento Global']],
    [
      'an invoice with a specific tax, an advance VAT, a deposit guarantee, two bases and a credit of construction',
      built({
        type: 33,
        folio: 30,
        items: [
          { name: 'Petróleo diésel', quantity: 100, unitPrice: 800, additionalTaxCodes: [28] },
          { name: 'Servicio de faenamiento', quantity: 10, unitPrice: 12000, additionalTaxCodes: [17] },
          { name: 'Garantía de envases', quantity: 24, unitPrice: 150, exemptIndicator: 3 },
          { name: 'Despacho', unitPrice: 5000, exempt: true },
        ],
        additionalTaxes: [{ taxCode: 28, amount: 6400 }],
        slaughterBase: 85000,
        marginBase: 15000,
        constructionCredit: 2000,
      }),
      ['Monto Base Faenamiento Carne', 'Monto Base Márgenes de Comercialización'],
    ],
    ['an exempt invoice', built({ type: 34, folio: 31, items: [{ name: 'Asesoría', unitPrice: 50000 }] }), []],
    [
      'a receipt',
      first(
        issue({
          type: 39,
          folio: 32,
          issueDate: '2026-11-15',
          issuer,
          items: [{ name: 'Café', quantity: 2, unitPrice: 1500 }],
          pricesIncludeVat: true,
        }).xml,
      ),
      [],
    ],
    [
      'a dispatch guide',
      built({
        type: 52,
        folio: 33,
        items: [{ name: 'Manzanas', quantity: 10, unitPrice: 8000 }],
        options: { transferType: 1 },
      }),
      [],
    ],
    [
      'a settlement invoice with its commissions',
      built({
        type: 43,
        folio: 34,
        items: [
          { name: 'Venta de uva', unitPrice: 500_000, settledDocumentType: '33' },
          { name: 'Flete', unitPrice: 20_000, exempt: true, settledDocumentType: '34' },
        ],
        commissions: [
          { kind: 'commission', description: 'Comisión', rate: 5, netValue: 25_000 },
          { kind: 'otherCharge', description: 'Bodega', exemptValue: 3_000 },
        ],
      }),
      [],
    ],
    [
      'an export invoice, in its currency',
      built({
        type: 110,
        folio: 39,
        receiver: { rut: '55555555-5', businessName: 'Andes Trading LLC', address: '1200 Harbor Blvd', city: 'Miami' },
        currency: 'DOLAR USA',
        items: [{ name: 'Uva de mesa', quantity: 100, unit: 'KN', unitPrice: 12.345 }],
        transport: {
          customs: { saleModality: 1, saleClause: 2, saleClauseTotal: 1234.5, transportRoute: 1, receiverCountry: 225 },
        },
      }),
      [],
    ],
    ['an invoice that withholds its whole VAT', withheld(33, 35, scrap(300), true), []],
    ['a purchase invoice that withholds its whole VAT', withheld(46, 36, scrap(300), true), []],
    ['a credit note of one that withholds its whole VAT', withheld(61, 37, scrap(100), true), []],
    ['a purchase invoice that withholds part of it', partial(46), []],
    ['a debit note of one that withholds part of it', partial(56), []],
    ['a credit note of one that withholds part of it', partial(61), []],
    ['a purchase invoice given by hand', byHand(46, 1500), []],
    [
      'a purchase invoice that withholds part of it under two codes',
      withheld(
        46,
        38,
        [
          { name: 'Porotos', quantity: 3, unitPrice: 50_000, additionalTaxCodes: [30] },
          { name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] },
        ],
        false,
      ),
      [],
    ],
  ]

  test.each(documents)('%s', async (_, doc, notAdded) => {
    const notWithheld = doc.totals.vatNotWithheld
    // An export document is drawn on the sheet alone.
    for (const paper of doc.type === 110 ? (['sheet'] as const) : (['sheet', 'roll'] as const)) {
      const { rows, total, after } = columnOf(await pdfText(await render(doc, { paper })))
      expect(rows.filter(([label]) => NOT_ADDED.test(label)).map(([label]) => label)).toEqual(notAdded)
      const added = rows.filter(([label]) => !NOT_ADDED.test(label))
      expect(added.length).toBeGreaterThan(0)
      expect(added.reduce((sum, [, amount]) => sum + amountOf(amount), 0)).toBe(amountOf(total))
      expect(rows.map(([label]) => label)).not.toContain('IVA No Retenido')
      // Under the total, the VAT not withheld the document carries, when it carries one, and no row of it otherwise.
      expect(after.slice(0, notWithheld ? 2 : 0)).toEqual(
        notWithheld ? ['IVA No Retenido', `$${notWithheld.toLocaleString('es-CL')}`] : [],
      )
      expect(after.filter((line) => line === 'IVA No Retenido')).toHaveLength(notWithheld ? 1 : 0)
    }
  })
})
