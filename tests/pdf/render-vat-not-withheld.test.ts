import type { DocumentInput } from '../../src/model/document'
import { GAP, ROLL, ROLL_FONT, TABLE } from '../../src/pdf/layout'
import { parsePrintableDocuments, type PrintableDocument, type PrintableItem } from '../../src/pdf/parse'
import { renderPrintedSample, type RenderPrintedSampleOptions } from '../../src/pdf/render'
import { FIXED_NOW } from '../support/fixtures'
import { pdfPage, pdfText, pdfTextPositions } from '../support/pdf'
import { invoice, issue, issuer, otherCurrencyXml, receiver } from '../support/printed-fixtures'

// The VAT not withheld (Formato DTE 2.5, field 118, `IVANoRet`; field 137, `IVANoRetOtrMnda`) is marked I, "Debe estar
// impreso" (page 11), and is no part of the total (field 124, `MntTotal`): it prints under the total, apart from the
// amounts that add up to it, on the sheet, on the roll and in the block of another currency.

// Each test renders documents, slow on instrumented CI runners.
jest.setTimeout(60_000)

const render = (doc: PrintableDocument, options: RenderPrintedSampleOptions = {}) =>
  renderPrintedSample(doc, { now: () => FIXED_NOW, ...options })
const first = (xml: string): PrintableDocument => parsePrintableDocuments(xml)[0]
const built = (input: Omit<DocumentInput, 'issueDate' | 'issuer' | 'receiver'>): PrintableDocument =>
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

  test('a zero is no row', async () => {
    const zero = { ...partial(46), totals: { ...partial(46).totals, vatNotWithheld: 0 } }
    expect(await text(zero)).not.toContain('No Retenido')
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
