import { PDFDocument, StandardFonts } from 'pdf-lib'
import { GAP, LINE, MARGIN, PAGE, ROLL, ROLL_FONT, TABLE } from '../../src/pdf/layout'
import { parsePrintableDocuments, type PrintableDocument, type PrintableItem } from '../../src/pdf/parse'
import {
  renderPrintedSample,
  type PdfModules,
  type PrintedBlock,
  type RenderPrintedSampleOptions,
} from '../../src/pdf/render'
import { FIXED_NOW } from '../support/fixtures'
import { pdfImages, pdfPage, pdfText, pdfTextPositions } from '../support/pdf'
import { failure } from '../support/portal'
import { invoice, issue, issuer, receipt, receiver } from '../support/printed-fixtures'

// Each test renders documents, some of several pages, slow on instrumented CI runners.
jest.setTimeout(120_000)

const TABLE_WIDTH = PAGE.width - 2 * MARGIN
const TITLE_HEIGHT = LINE.normal + GAP.small
const FONT_SMALL = 9

const invoiceDoc = parsePrintableDocuments(invoice.xml)[0]
const receiptDoc = parsePrintableDocuments(receipt.xml)[0]
const settlementDoc = parsePrintableDocuments(
  issue({
    type: 43,
    folio: 9,
    issueDate: '2026-11-15',
    issuer,
    receiver,
    items: [{ name: 'Venta de uva de mesa', unitPrice: 500_000, settledDocumentType: '33' }],
    commissions: [
      { kind: 'commission', description: 'Comisión por venta', rate: 5, netValue: 25_000 },
      { kind: 'otherCharge', description: 'Gastos de bodega', exemptValue: 3_000 },
    ],
  }).xml,
)[0]

const render = (doc: PrintableDocument, options: RenderPrintedSampleOptions = {}) =>
  renderPrintedSample(doc, { now: () => FIXED_NOW, ...options })
const roll = (doc: PrintableDocument, options: RenderPrintedSampleOptions = {}) =>
  render(doc, { paper: 'roll', ...options })

type Placed = {
  readonly text: string
  readonly bold: boolean
  readonly size: number
  readonly x: number
  readonly top: number
}

// What a page draws, each string with its distance from the top of the page.
const placed = async (pdf: Uint8Array, page = 0): Promise<readonly Placed[]> => {
  const { height } = await sizeOf(pdf, page)
  return (await pdfTextPositions(pdf, page)).map(({ text, font, size, x, y }) => ({
    text,
    bold: font.includes('Bold'),
    size,
    x,
    top: height - y - size,
  }))
}
const sizeOf = async (pdf: Uint8Array, page: number): Promise<{ readonly height: number }> => {
  const document = await PDFDocument.load(pdf)
  return { height: document.getPage(page).getSize().height }
}
const find = (drawn: readonly Placed[], text: string): Placed => {
  const found = drawn.find((entry) => entry.text === text)
  if (found === undefined) throw new Error(`nothing drawn reads ${text}`)
  return found
}
const heightOf = async (pdf: Uint8Array): Promise<number> => (await sizeOf(pdf, 0)).height
const pageCount = async (pdf: Uint8Array): Promise<number> => (await pdfPage(pdf)).pages

let helvetica: Awaited<ReturnType<PDFDocument['embedFont']>>
let helveticaBold: Awaited<ReturnType<PDFDocument['embedFont']>>
beforeAll(async () => {
  const document = await PDFDocument.create()
  helvetica = await document.embedFont(StandardFonts.Helvetica)
  helveticaBold = await document.embedFont(StandardFonts.HelveticaBold)
})
const width = (text: string, size: number, bold = false): number =>
  (bold ? helveticaBold : helvetica).widthOfTextAtSize(text, size)

// The longest text of 'm' words (a wide letter, wider in bold) that still fits on a line `limit` wide at `size`.
const fitting = (limit: number, size: number, bold = false): string => {
  const measure = (text: string): number => (bold ? helveticaBold : helvetica).widthOfTextAtSize(text, size)
  let text = 'm'
  while (measure(`${text} m`) <= limit) text = `${text} m`
  return text
}

const products = (count: number): readonly PrintableItem[] =>
  Array.from({ length: count }, (_, index) => ({
    code: `P-${index + 1}`,
    name: `Producto ${index + 1}`,
    quantity: 1,
    unitPrice: 1000,
    amount: 1000,
  }))

const manyLines = (count: number, prefix = 'Línea'): readonly string[] =>
  Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`)

const payment: PrintedBlock = {
  title: 'Datos de pago',
  lines: ['Banco de ejemplo', 'Cuenta corriente 000-1234', 'Titular: Comercial Andina SpA'],
}

describe('a block of the caller on the sheet', () => {
  let without: Uint8Array
  let drawnWithout: readonly Placed[]
  let pdf: Uint8Array
  let drawn: readonly Placed[]
  beforeAll(async () => {
    without = await render(invoiceDoc)
    drawnWithout = await placed(without)
    pdf = await render(invoiceDoc, { extraBlocks: [payment] })
    drawn = await placed(pdf)
  })

  test('sits under the last row of the detail and above the totals', () => {
    const last = find(drawn, 'Soporte').top
    const title = find(drawn, 'Datos de pago').top
    const lines = payment.lines.map((line) => find(drawn, line).top)
    const totals = find(drawn, 'Descuento Global').top
    expect(title).toBeGreaterThan(last)
    expect(lines[0]).toBeGreaterThan(title)
    expect(lines[1]).toBeGreaterThan(lines[0])
    expect(lines[2]).toBeGreaterThan(lines[1])
    expect(totals).toBeGreaterThan(lines[2])
  })

  test('draws its title as the titles of the tables are and its lines in the small font at the left margin', () => {
    const title = find(drawn, 'Datos de pago')
    const detail = find(drawn, 'Detalle')
    expect([title.x, title.size]).toEqual([detail.x, detail.size])
    for (const line of payment.lines)
      expect([find(drawn, line).x, find(drawn, line).size]).toEqual([Math.round(MARGIN), 9])
  })

  test('spaces its title, its lines and the section that follows as the layout does', () => {
    const tops = payment.lines.map((line) => find(drawn, line).top)
    const title = find(drawn, 'Datos de pago').top
    // The first line is a title's height under the title's top, and each next line one line under.
    expect(Math.abs(tops[0] - title - (TITLE_HEIGHT - 1))).toBeLessThanOrEqual(1)
    expect(tops[1] - tops[0]).toBe(LINE.small)
    expect(tops[2] - tops[1]).toBe(LINE.small)
    // The totals open a section's gap under the last line (their first row is drawn a little inside its box).
    expect(
      Math.abs(find(drawn, 'Descuento Global').top - tops[2] - (LINE.small + GAP.section + 2 + TABLE.padY - 1)),
    ).toBeLessThanOrEqual(1)
  })

  test('leaves the rest of the document where it was, the totals and what follows moving down by what it takes', () => {
    const taken = TITLE_HEIGHT + payment.lines.length * LINE.small + GAP.section
    const moved = drawn.filter((entry) => !['Datos de pago', ...payment.lines].includes(entry.text))
    expect(moved.map((entry) => [entry.text, entry.size, entry.x])).toEqual(
      drawnWithout.map((entry) => [entry.text, entry.size, entry.x]),
    )
    const reading = drawnWithout.findIndex((entry) => entry.text === 'Descuento Global')
    expect(reading).toBeGreaterThan(0)
    drawnWithout.forEach((entry, index) => {
      expect(moved[index].top - entry.top).toBeCloseTo(index < reading ? 0 : taken)
    })
  })

  test('makes the page as much taller as the block takes, and keeps the stamp its size', async () => {
    const taken = TITLE_HEIGHT + payment.lines.length * LINE.small + GAP.section
    expect((await heightOf(pdf)) - (await heightOf(without))).toBeGreaterThanOrEqual(taken)
    expect((await heightOf(pdf)) - (await heightOf(without))).toBeLessThanOrEqual(taken + 1)
    expect(await pdfImages(pdf)).toEqual(await pdfImages(without))
  })

  test('with two blocks, prints them in the order given, a section apart', async () => {
    const second: PrintedBlock = { title: 'Observaciones', lines: ['Pago a 30 días'] }
    const both = await placed(await render(invoiceDoc, { extraBlocks: [payment, second] }))
    const order = [...payment.lines, 'Observaciones', 'Pago a 30 días'].map((text) => find(both, text).top)
    expect(find(both, 'Datos de pago').top).toBeLessThan(order[0])
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // The second title opens a section's gap under the last line of the first block (a title is a size taller).
    expect(order[3] - order[2]).toBe(LINE.small + GAP.section)
    const reversed = await placed(await render(invoiceDoc, { extraBlocks: [second, payment] }))
    expect(find(reversed, 'Observaciones').top).toBeLessThan(find(reversed, 'Datos de pago').top)
  })

  test('puts a block without title right under the detail, with no title drawn', async () => {
    const bare = await placed(await render(invoiceDoc, { extraBlocks: [{ lines: payment.lines }] }))
    expect(bare.find((entry) => entry.text === 'Datos de pago')).toBeUndefined()
    expect(find(bare, payment.lines[0]).top).toBeCloseTo(find(drawn, payment.lines[0]).top - TITLE_HEIGHT)
    expect(find(bare, 'Descuento Global').top).toBeCloseTo(find(drawn, 'Descuento Global').top - TITLE_HEIGHT)
  })

  test('takes a title that is blank for no title, and a title alone for a block', async () => {
    const blank = await placed(await render(invoiceDoc, { extraBlocks: [{ title: ' \n ', lines: ['Texto'] }] }))
    expect(blank.filter((entry) => entry.size === 10).map((entry) => entry.text)).not.toContain(' ')
    expect(find(blank, 'Texto').top).toBeCloseTo(find(drawn, payment.lines[0]).top - TITLE_HEIGHT)
    const alone = await placed(await render(invoiceDoc, { extraBlocks: [{ title: 'Solo título', lines: [] }] }))
    expect(find(alone, 'Solo título').top).toBeCloseTo(find(drawn, 'Datos de pago').top)
    // A title alone leaves a section's gap under its row, and the totals open a little inside their box.
    const gap = find(alone, 'Descuento Global').top - find(alone, 'Solo título').top
    expect(Math.abs(gap - (LINE.normal + GAP.section + 2 + TABLE.padY))).toBeLessThanOrEqual(1)
  })

  test('wraps a long line to the width of the table, and not before', async () => {
    const fits = fitting(TABLE_WIDTH, FONT_SMALL)
    const over = `${fits} m`
    expect(width(fits, FONT_SMALL)).toBeGreaterThan(TABLE_WIDTH - 12)
    const fitted = await placed(await render(invoiceDoc, { extraBlocks: [{ lines: [fits] }] }))
    expect(fitted.filter((entry) => entry.text === fits)).toHaveLength(1)
    const wrapped = await placed(await render(invoiceDoc, { extraBlocks: [{ lines: [over] }] }))
    expect(wrapped.find((entry) => entry.text === over)).toBeUndefined()
    const rows = wrapped.filter((entry) => /^m( m)*$/.test(entry.text)).map((entry) => entry.text)
    expect(rows).toHaveLength(2)
    expect(rows.join(' ')).toBe(over)
    expect(width(rows[0], FONT_SMALL)).toBeLessThanOrEqual(TABLE_WIDTH)
    const [upper, lower] = wrapped.filter((entry) => /^m( m)*$/.test(entry.text))
    expect(lower.top - upper.top).toBe(LINE.small)
  })

  test('wraps a text of many words over as many lines as it needs, all inside the table', async () => {
    const text = Array.from({ length: 80 }, (_, index) => `palabra${index}`).join(' ')
    const rows = (await placed(await render(invoiceDoc, { extraBlocks: [{ lines: [text] }] })))
      .filter((entry) => entry.text.startsWith('palabra'))
      .map((entry) => entry.text)
    expect(rows.length).toBeGreaterThan(2)
    expect(rows.join(' ')).toBe(text)
    for (const row of rows) expect(width(row, FONT_SMALL)).toBeLessThanOrEqual(TABLE_WIDTH)
  })

  test('starts a new line at a line break inside a string, of any kind', async () => {
    const lines = await placed(await render(invoiceDoc, { extraBlocks: [{ lines: ['uno\ndos\r\ntres\rcuatro'] }] }))
    const tops = ['uno', 'dos', 'tres', 'cuatro'].map((text) => find(lines, text).top)
    expect(tops.slice(1).map((top, index) => top - tops[index])).toEqual([LINE.small, LINE.small, LINE.small])
  })

  test('keeps the height of an empty line, and of a line of blanks', async () => {
    const drawnLines = await placed(
      await render(invoiceDoc, { extraBlocks: [{ lines: ['uno', '', '   ', 'cuatro'] }] }),
    )
    expect(find(drawnLines, 'cuatro').top - find(drawnLines, 'uno').top).toBe(3 * LINE.small)
    const doubled = await placed(await render(invoiceDoc, { extraBlocks: [{ lines: ['uno\n\ncuatro'] }] }))
    expect(find(doubled, 'cuatro').top - find(doubled, 'uno').top).toBe(2 * LINE.small)
  })

  test('wraps a long title in bold to the width of the table, and not before, a row under the other', async () => {
    const fits = fitting(TABLE_WIDTH, 10, true)
    expect(width(fits, 10, true)).toBeGreaterThan(TABLE_WIDTH - 12)
    const fitted = await placed(await render(invoiceDoc, { extraBlocks: [{ title: fits, lines: ['Texto'] }] }))
    expect(fitted.filter((entry) => entry.text === fits)).toHaveLength(1)
    // As many more words as the plain letters would still have taken in the width, which the bold ones do not.
    let over = `${fits} m`
    while (width(`${over} m`, 10) <= TABLE_WIDTH) over = `${over} m`
    expect(width(over, 10)).toBeLessThanOrEqual(TABLE_WIDTH)
    expect(width(over, 10, true)).toBeGreaterThan(TABLE_WIDTH)
    const wrapped = await placed(await render(invoiceDoc, { extraBlocks: [{ title: over, lines: ['Texto'] }] }))
    const rows = wrapped.filter((entry) => /^m( m)*$/.test(entry.text) && entry.size === 10)
    expect(rows.map((entry) => entry.text).join(' ')).toBe(over)
    expect(rows).toHaveLength(2)
    expect(rows.every((entry) => entry.bold && entry.x === Math.round(MARGIN))).toBe(true)
    for (const row of rows) expect(width(row.text, 10, true)).toBeLessThanOrEqual(TABLE_WIDTH)
    // The rows of a title are a title row apart, and the line under them a title's gap further down.
    expect(Math.abs(rows[1].top - rows[0].top - LINE.normal)).toBeLessThanOrEqual(1)
    expect(Math.abs(find(wrapped, 'Texto').top - rows[1].top - (LINE.normal + GAP.small - 1))).toBeLessThanOrEqual(1)
  })

  test('writes a title with a line break on one line, in bold, and the lines in the plain font', async () => {
    const single = await placed(await render(invoiceDoc, { extraBlocks: [{ title: 'Dos\nlíneas', lines: ['Texto'] }] }))
    expect(find(single, 'Dos líneas').size).toBe(10)
    expect(find(single, 'Dos líneas').bold).toBe(true)
    expect(find(single, 'Texto').bold).toBe(false)
  })

  test('prints what the font writes, accents included', async () => {
    const accents = await pdfText(
      await render(invoiceDoc, { extraBlocks: [{ title: 'Condición', lines: ['Año ñandú'] }] }),
    )
    expect(accents).toContain('Condición\nAño ñandú')
  })
})

describe('a block of the caller under the commissions', () => {
  test('goes under the table of commissions of a settlement invoice and above its totals', async () => {
    const drawn = await placed(await render(settlementDoc, { extraBlocks: [payment] }))
    const lastCommission = find(drawn, 'Gastos de bodega').top
    const title = find(drawn, 'Datos de pago').top
    expect(title).toBeGreaterThan(lastCommission + TABLE.rowHeight - 4)
    expect(find(drawn, 'Monto Neto').top).toBeGreaterThan(find(drawn, payment.lines[2]).top)
    const plain = await placed(await render(settlementDoc))
    expect(find(drawn, 'Gastos de bodega').top).toBe(find(plain, 'Gastos de bodega').top)
  })
})

describe('a block of the caller on a transferable copy and without the stamp', () => {
  test('keeps the acknowledgement, the stamp and its legends in place relative to the totals', async () => {
    const options = { transferable: true } as const
    const plain = await placed(await render(invoiceDoc, options))
    const blocked = await placed(await render(invoiceDoc, { ...options, extraBlocks: [payment] }))
    const against = (drawn: readonly Placed[], text: string) => find(drawn, text).top - find(drawn, 'Monto Total').top
    for (const text of ['Acuse de Recibo', 'Timbre Electrónico SII', 'CEDIBLE'])
      expect(against(blocked, text)).toBe(against(plain, text))
    expect(find(blocked, 'Monto Total').top).toBeGreaterThan(find(blocked, payment.lines[2]).top)
    expect(find(blocked, 'Acuse de Recibo').top).toBeGreaterThan(find(blocked, 'Monto Total').top)
  })

  test('is drawn on a receipt printed without its stamp, above the totals', async () => {
    const pdf = await render(receiptDoc, { stamp: false, extraBlocks: [payment] })
    const drawn = await placed(pdf)
    expect(drawn.map((entry) => entry.text)).not.toContain('Timbre Electrónico SII')
    expect(find(drawn, 'Datos de pago').top).toBeGreaterThan(find(drawn, 'Café').top)
    expect(find(drawn, payment.lines[2]).top).toBeLessThan(find(drawn, 'Monto Neto').top)
  })
})

// The least number of lines, in the first block, for which `reached` holds, found by halving: it fails for 10 lines and
// holds for 200 (three pages), and once it holds it holds for more.
const leastCount = async (
  blocks: (count: number) => readonly PrintedBlock[],
  reached: (pdf: Uint8Array) => Promise<boolean>,
): Promise<number> => {
  let low = 10
  let high = 200
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (await reached(await render(invoiceDoc, { extraBlocks: blocks(middle) }))) high = middle
    else low = middle
  }
  return high
}

describe('a block that goes on to a second page', () => {
  const lines = manyLines(100)
  let pdf: Uint8Array
  let pages: readonly (readonly Placed[])[]
  beforeAll(async () => {
    pdf = await render(invoiceDoc, { extraBlocks: [{ title: 'Condiciones', lines }] })
    pages = await Promise.all([placed(pdf, 0), placed(pdf, 1)])
  })

  test('takes two pages, the second under its header, numbered', async () => {
    expect(await pageCount(pdf)).toBe(2)
    const names = pages[1].map((entry) => entry.text)
    expect(names).toContain('Comercial Andina SpA')
    expect(names).toContain('FACTURA ELECTRÓNICA')
    expect(names).toContain('Página 2 de 2')
    expect(pages[0].map((entry) => entry.text)).toContain('Página 1 de 2')
    expect(names).not.toContain('Fecha Emisión: 15 de noviembre de 2026')
  })

  test('prints every line once, in order, and the totals and the stamp follow it on the second page', () => {
    const all = pages.flatMap((page) => page.map((entry) => entry.text)).filter((text) => text.startsWith('Línea'))
    expect(all).toEqual(lines)
    expect(pages[0].some((entry) => entry.text === 'Línea 1')).toBe(true)
    expect(pages[1].some((entry) => entry.text === 'Línea 100')).toBe(true)
    const last = find(pages[1], 'Línea 100').top
    expect(find(pages[1], 'Descuento Global').top).toBeGreaterThan(last)
    expect(find(pages[1], 'Timbre Electrónico SII').top).toBeGreaterThan(find(pages[1], 'Monto Total').top)
    expect(pages[0].map((entry) => entry.text)).not.toContain('Monto Total')
  })

  test('never has the page that opens under its header start with its title alone, or end with it', async () => {
    // A title takes 19 points and a line 11: sweeping the lines of a block ahead of it, one of them leaves the title
    // room for itself and not for its first line.
    const closing: PrintedBlock = { title: 'Título de cierre', lines: ['Una', 'Dos', 'Tres'] }
    const blocks = (count: number) => [{ lines: manyLines(count, 'Antes') }, closing]
    const onFirstPage = async (sheet: Uint8Array) =>
      (await placed(sheet, 0)).some((entry) => entry.text === 'Título de cierre')
    // The least count of lines ahead of it that sends the title off the first page. One line fewer and it stays; at
    // that count what is left of the page takes the title, 19 points, but not its first line too, 11 more.
    const gone = await leastCount(blocks, async (sheet) => !(await onFirstPage(sheet)))
    const kept = await render(invoiceDoc, { extraBlocks: blocks(gone - 1) })
    const keptFirst = (await placed(kept, 0)).map((entry) => entry.text)
    expect(keptFirst).toContain('Título de cierre')
    expect(keptFirst).toContain('Una')
    expect(keptFirst[keptFirst.length - 1]).not.toBe('Título de cierre')
    const moved = await render(invoiceDoc, { extraBlocks: blocks(gone) })
    const movedFirst = (await placed(moved, 0)).map((entry) => entry.text)
    const movedSecond = (await placed(moved, 1)).map((entry) => entry.text)
    expect(movedFirst).not.toContain('Título de cierre')
    // The line ahead of the title stays where it was: only the last line of the last block keeps with what follows it.
    expect(movedFirst).toContain(`Antes ${gone}`)
    expect(movedSecond.slice(movedSecond.indexOf('Título de cierre'))).toEqual(
      expect.arrayContaining(['Una', 'Dos', 'Tres', 'Monto Total']),
    )
    expect(movedSecond).toContain('Título de cierre')
  })

  test('holds the last line of the last block with the totals, so the last page is never the totals alone', async () => {
    const high = await leastCount(
      (count) => [{ lines: manyLines(count) }],
      async (sheet) => (await pageCount(sheet)) > 1,
    )
    const sheet = await render(invoiceDoc, { extraBlocks: [{ lines: manyLines(high) }] })
    const second = await placed(sheet, 1)
    expect(second.map((entry) => entry.text)).toContain(`Línea ${high}`)
    expect(second.map((entry) => entry.text)).toContain('Monto Total')
    expect((await placed(sheet, 0)).map((entry) => entry.text)).toContain(`Línea ${high - 1}`)
  })

  test('keeps the last row of the detail with what follows it', async () => {
    let rowsMoved = 0
    for (let count = 22; count < 36; count += 1) {
      const sheet = await render(
        { ...invoiceDoc, items: products(count) },
        { extraBlocks: [{ title: 'Pie', lines: ['Texto del pie'] }] },
      )
      const total = await pageCount(sheet)
      let rowPage = -1
      let titlePage = -1
      for (let page = 0; page < total; page += 1) {
        const names = (await placed(sheet, page)).map((entry) => entry.text)
        if (names.includes(`Producto ${count}`)) rowPage = page
        if (names.includes('Pie')) titlePage = page
      }
      expect(rowPage).toBe(titlePage)
      if (rowPage === 1) rowsMoved += 1
    }
    expect(rowsMoved).toBeGreaterThan(0)
  })
})

describe('as many blocks as the caller gives', () => {
  test('draws a hundred blocks of its own on pages that follow one another', async () => {
    const blocks = Array.from(
      { length: 100 },
      (_, index): PrintedBlock => ({ title: `Bloque ${index}`, lines: ['uno', 'dos'] }),
    )
    const pdf = await render(invoiceDoc, { extraBlocks: blocks })
    const total = await pageCount(pdf)
    expect(total).toBeGreaterThan(2)
    const titles = (await Promise.all(Array.from({ length: total }, (_, page) => placed(pdf, page))))
      .flat()
      .map((entry) => entry.text)
      .filter((text) => text.startsWith('Bloque '))
    expect(titles).toEqual(blocks.map((block) => block.title))
  })
})

describe('without blocks the PDF is the one there always was', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: FIXED_NOW, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'queueMicrotask'] })
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  test.each<[string, RenderPrintedSampleOptions]>([
    ['sheet', {}],
    ['transferable sheet', { transferable: true }],
    ['roll', { paper: 'roll' }],
  ] as const)('a %s is the same bytes with the option absent, undefined and empty', async (_name, options) => {
    const doc = options.paper === 'roll' ? receiptDoc : invoiceDoc
    const plain = await renderPrintedSample(doc, options)
    expect(await renderPrintedSample(doc, options)).toEqual(plain)
    expect(await renderPrintedSample(doc, { ...options, extraBlocks: undefined })).toEqual(plain)
    expect(await renderPrintedSample(doc, { ...options, extraBlocks: [] })).toEqual(plain)
    expect(await renderPrintedSample(doc, { ...options, extraBlocks: [payment] })).not.toEqual(plain)
  })
})

describe('on continuous paper', () => {
  let without: Uint8Array
  let drawnWithout: readonly Placed[]
  let pdf: Uint8Array
  let drawn: readonly Placed[]
  beforeAll(async () => {
    without = await roll(receiptDoc)
    drawnWithout = await placed(without)
    pdf = await roll(receiptDoc, { extraBlocks: [payment] })
    drawn = await placed(pdf)
  })

  test('draws the block under the detail and above the totals, its lines in the small font at the margin', () => {
    const detail = find(drawn, '2 UN x $1.500').top
    const title = find(drawn, 'Datos de pago').top
    const lines = payment.lines.map((line) => find(drawn, line).top)
    expect(title).toBeGreaterThan(detail)
    expect(lines[0]).toBeGreaterThan(title)
    expect(lines[1]).toBeGreaterThan(lines[0])
    expect(lines[2]).toBeGreaterThan(lines[1])
    expect(find(drawn, 'Monto Neto').top).toBeGreaterThan(lines[2])
    expect(find(drawn, 'Datos de pago').size).toBe(ROLL_FONT.body)
    expect(find(drawn, 'Datos de pago').bold).toBe(true)
    expect(find(drawn, payment.lines[0]).bold).toBe(false)
    expect(find(drawn, payment.lines[0]).size).toBe(ROLL_FONT.small)
    expect(find(drawn, payment.lines[0]).x).toBe(Math.round(ROLL.margin))
  })

  test('is as much taller as the block takes, and nothing else moves but the totals and what follows them', async () => {
    const taken =
      ROLL.rule + ROLL_FONT.body * ROLL.leading + payment.lines.length * ROLL_FONT.small * ROLL.leading + ROLL.gap / 2
    const growth = (await heightOf(pdf)) - (await heightOf(without))
    expect(growth).toBeGreaterThanOrEqual(taken - 1)
    expect(growth).toBeLessThanOrEqual(taken + 1)
    const moved = drawn.filter((entry) => !['Datos de pago', ...payment.lines].includes(entry.text))
    expect(moved.map((entry) => [entry.text, entry.size, entry.x])).toEqual(
      drawnWithout.map((entry) => [entry.text, entry.size, entry.x]),
    )
    const reading = drawnWithout.findIndex((entry) => entry.text === 'Monto Neto')
    drawnWithout.forEach((entry, index) => {
      expect(moved[index].top - entry.top).toBeGreaterThanOrEqual(index < reading ? 0 : taken - 1)
      expect(moved[index].top - entry.top).toBeLessThanOrEqual(index < reading ? 0 : taken + 1)
    })
  })

  test('puts two blocks in order, and one without title right after the rule', async () => {
    const both = await placed(
      await roll(receiptDoc, { extraBlocks: [{ lines: ['Primero'] }, { title: 'Segundo', lines: ['Texto'] }] }),
    )
    expect(find(both, 'Primero').top).toBeLessThan(find(both, 'Segundo').top)
    expect(find(both, 'Segundo').top).toBeLessThan(find(both, 'Texto').top)
    expect(find(both, 'Texto').top).toBeLessThan(find(both, 'Monto Neto').top)
    expect(find(both, 'Primero').top).toBeGreaterThan(find(both, '2 UN x $1.500').top)
  })

  test('goes under the commissions of a settlement invoice', async () => {
    const drawnSettlement = await placed(await roll(settlementDoc, { extraBlocks: [payment] }))
    expect(find(drawnSettlement, 'Datos de pago').top).toBeGreaterThan(find(drawnSettlement, 'Valor Exento').top)
    expect(find(drawnSettlement, 'Monto Neto').top).toBeGreaterThan(find(drawnSettlement, payment.lines[2]).top)
  })

  test('wraps to the width of the roll, breaks lines and keeps empty ones', async () => {
    const limit = ROLL.contentWidth
    const fits = fitting(limit, ROLL_FONT.small)
    const fitted = await placed(await roll(receiptDoc, { extraBlocks: [{ lines: [fits] }] }))
    expect(fitted.filter((entry) => entry.text === fits)).toHaveLength(1)
    const over = await placed(await roll(receiptDoc, { extraBlocks: [{ lines: [`${fits} m`] }] }))
    expect(over.filter((entry) => /^m( m)*$/.test(entry.text)).map((entry) => entry.text)).toEqual([fits, 'm'])
    const lines = await placed(await roll(receiptDoc, { extraBlocks: [{ lines: ['uno\ndos', '', 'tres'] }] }))
    const step = ROLL_FONT.small * ROLL.leading
    expect(Math.abs(find(lines, 'dos').top - find(lines, 'uno').top - step)).toBeLessThanOrEqual(1)
    expect(Math.abs(find(lines, 'tres').top - find(lines, 'dos').top - 2 * step)).toBeLessThanOrEqual(1)
  })

  test('wraps a long title in bold, inside the roll', async () => {
    const long = Array.from({ length: 30 }, (_, index) => `titulo${index}`).join(' ')
    const rows = (await placed(await roll(receiptDoc, { extraBlocks: [{ title: long, lines: ['x'] }] })))
      .filter((entry) => entry.text.startsWith('titulo'))
      .map((entry) => entry.text)
    expect(rows.length).toBeGreaterThan(1)
    expect(rows.join(' ')).toBe(long)
  })

  test('keeps the acknowledgement and the stamp under the totals on a transferable copy', async () => {
    const plain = await placed(await roll(invoiceDoc, { transferable: true }))
    const blocked = await placed(await roll(invoiceDoc, { transferable: true, extraBlocks: [payment] }))
    expect(find(blocked, payment.lines[2]).top).toBeLessThan(find(blocked, 'Monto Total').top)
    for (const text of ['Acuse de Recibo', 'Timbre Electrónico SII', 'CEDIBLE'])
      expect(
        Math.abs(
          find(blocked, text).top -
            find(blocked, 'Monto Total').top -
            (find(plain, text).top - find(plain, 'Monto Total').top),
        ),
      ).toBeLessThanOrEqual(1)
  })
})

describe('what a block that cannot be printed is refused for', () => {
  const load = jest.fn(
    (): Promise<PdfModules> => Promise.reject(new Error('the libraries must not be loaded for a refused option')),
  )
  const refused = async (extraBlocks: unknown, options: RenderPrintedSampleOptions = {}) =>
    failure(renderPrintedSample(invoiceDoc, { ...options, extraBlocks: extraBlocks as readonly PrintedBlock[] }, load))

  test.each([
    ['a block with no title and no lines', [{ lines: [] }], 0],
    ['a block of blank lines and no title', [{ lines: ['', '  ', '\n'] }], 0],
    ['a block with a blank title and no lines', [{ title: '   ', lines: [] }], 0],
    ['a block with a blank title and blank lines', [{ title: '\n', lines: [''] }], 0],
    ['a second block that draws nothing', [payment, { title: '', lines: [] }], 1],
    ['a block that is not an object', [payment, null], 1],
    ['a block with no lines at all', [{ title: ' ' }], 0],
    ['a block with a title and no list of lines', [{ title: 'Solo' }], 0],
    ['a block whose lines are one text and not a list', [{ title: 'Solo', lines: 'Texto' }], 0],
    ['a block with a line that is not text', [payment, { title: 'Solo', lines: ['Texto', 3] }], 1],
    ['a block with a line that is null', [{ lines: ['Texto', null] }], 0],
    ['a block whose title is not text', [{ title: 7, lines: ['Texto'] }], 0],
    ['a block that is a text', ['Texto'], 0],
  ])('refuses %s with INVALID_OPTION naming extraBlocks and the block', async (_name, blocks, index) => {
    const error = await refused(blocks)
    expect(error.code).toBe('INVALID_OPTION')
    expect(error.details).toEqual({ field: 'extraBlocks', index })
    expect(load).not.toHaveBeenCalled()
  })

  test('refuses an option that is not a list, on the roll too', async () => {
    for (const value of ['texto', {}, 3, null]) {
      const error = await refused(value, { paper: 'roll' })
      expect(error.code).toBe('INVALID_OPTION')
      expect(error.details).toEqual({ field: 'extraBlocks' })
    }
  })

  test('draws a block with a title and no line, a block with lines and a blank title, and a title with blank lines', async () => {
    for (const block of [
      { title: 'Solo', lines: [] },
      { title: ' ', lines: ['Texto'] },
      { title: 'Solo', lines: [''] },
    ])
      expect(await pdfText(await render(invoiceDoc, { extraBlocks: [block] }))).toContain(
        block.title === ' ' ? 'Texto' : 'Solo',
      )
  })
})

describe('text the font cannot write', () => {
  test.each([
    ['a title', { title: '你好', lines: ['x'] }],
    ['a line', { lines: ['你好'] }],
  ])('in %s is PDF_RENDER_FAILED with the type and folio, as in an item of the detail', async (_name, block) => {
    for (const paper of ['sheet', 'roll'] as const) {
      const error = await failure(render(paper === 'roll' ? receiptDoc : invoiceDoc, { paper, extraBlocks: [block] }))
      expect(error.code).toBe('PDF_RENDER_FAILED')
      expect(error.details).toMatchObject({ type: paper === 'roll' ? 39 : 33 })
      expect(typeof error.details.reason).toBe('string')
    }
    const inItem = await failure(render({ ...invoiceDoc, items: [{ ...invoiceDoc.items[0], name: '你好' }] }))
    expect(inItem.code).toBe('PDF_RENDER_FAILED')
  })
})
