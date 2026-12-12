import { calculateLineAmount, calculateTotals } from '../src/totals/calculate'
import {
  calculateExportLineAmount,
  calculateExportTotals,
  convertToPesos,
  roundHalfAwayFromZero,
} from '../src/totals/export'

const line = (amount: number, exemptIndicator?: 1 | 2 | 3 | 4 | 5 | 6) => ({ amount, exemptIndicator })

describe('calculateLineAmount', () => {
  test.each([
    [
      { quantity: 2, unitPrice: 1000 },
      { base: 2000, discountAmount: 0, surchargeAmount: 0, amount: 2000 },
    ],
    [
      { quantity: 1.5, unitPrice: 333 },
      { base: 500, discountAmount: 0, surchargeAmount: 0, amount: 500 },
    ],
    [
      { quantity: 3, unitPrice: 1000, discountPercent: 10 },
      { base: 3000, discountAmount: 300, surchargeAmount: 0, amount: 2700 },
    ],
    [
      { quantity: 1, unitPrice: 1000, surchargePercent: 5 },
      { base: 1000, discountAmount: 0, surchargeAmount: 50, amount: 1050 },
    ],
    [{}, { base: 0, discountAmount: 0, surchargeAmount: 0, amount: 0 }],
    [{ unitPrice: 999 }, { base: 999, discountAmount: 0, surchargeAmount: 0, amount: 999 }],
  ])('%p → %p', (input, expected) => {
    expect(calculateLineAmount(input)).toEqual(expected)
  })

  // Each of these is a half in decimal digits that binary floating point writes a hair below it: 375 × 9.2 / 100 is
  // 34.49999999999999 there, and 0.145 × 100 is 14.499999999999998.
  test.each([
    [
      { unitPrice: 375, discountPercent: 9.2 },
      { base: 375, discountAmount: 35, surchargeAmount: 0, amount: 340 },
    ],
    [
      { unitPrice: 375, surchargePercent: 16.4 },
      { base: 375, discountAmount: 0, surchargeAmount: 62, amount: 437 },
    ],
    [
      { unitPrice: 250, discountPercent: 64.6 },
      { base: 250, discountAmount: 162, surchargeAmount: 0, amount: 88 },
    ],
    [
      { quantity: 0.145, unitPrice: 100 },
      { base: 15, discountAmount: 0, surchargeAmount: 0, amount: 15 },
    ],
    [
      { quantity: 0.009, unitPrice: 1500 },
      { base: 14, discountAmount: 0, surchargeAmount: 0, amount: 14 },
    ],
  ])('a half in decimal digits rounds away from zero: %p → %p', (input, expected) => {
    expect(calculateLineAmount(input)).toEqual(expected)
  })

  test('a negative half rounds away from zero too', () => {
    expect(calculateLineAmount({ quantity: 1, unitPrice: -14.5 })).toEqual({
      base: -15,
      discountAmount: 0,
      surchargeAmount: 0,
      amount: -15,
    })
  })

  test('the quantity and the price are taken with the six decimals the schema holds, and a percent with two', () => {
    expect(calculateLineAmount({ quantity: 2.4999996, unitPrice: 1 })).toMatchObject({ base: 3, amount: 3 })
    expect(calculateLineAmount({ unitPrice: 100000, discountPercent: 4.994 })).toMatchObject({
      discountAmount: 4990,
      amount: 95010,
    })
  })

  test('an amount with more digits than a number holds is refused, and so is an input that is not finite', () => {
    expect(() => calculateLineAmount({ quantity: 123456789, unitPrice: 123456789 })).toThrow(
      expect.objectContaining({ code: 'INVALID_AMOUNT', details: { value: '15241578750190521' } }),
    )
    expect(() => calculateLineAmount({ quantity: Number.NaN, unitPrice: 1000 })).toThrow(
      expect.objectContaining({ code: 'INVALID_AMOUNT', details: { value: 'NaN' } }),
    )
  })
})

describe('calculateTotals', () => {
  test('invoice, net prices', () => {
    expect(calculateTotals([line(1680)], { type: 33 })).toEqual({
      netAmount: 1680,
      vatRate: 19,
      vatAmount: 319,
      totalAmount: 1999,
    })
  })

  test('invoice with VAT-included prices derives net and VAT from the gross', () => {
    expect(calculateTotals([line(2000)], { type: 33, pricesIncludeVat: true })).toEqual({
      netAmount: 1681,
      vatRate: 19,
      vatAmount: 319,
      totalAmount: 2000,
    })
    expect(calculateTotals([line(1018)], { type: 33, pricesIncludeVat: true })).toEqual({
      netAmount: 855,
      vatRate: 19,
      vatAmount: 163,
      totalAmount: 1018,
    })
    expect(calculateTotals([line(1005)], { type: 33, pricesIncludeVat: true })).toEqual({
      netAmount: 845,
      vatRate: 19,
      vatAmount: 160,
      totalAmount: 1005,
    })
  })

  test('affected + exempt keeps exempt out of the net, keys in schema order', () => {
    const totals = calculateTotals([line(2000), line(500, 1)], { type: 33, pricesIncludeVat: true })
    expect(Object.keys(totals)).toEqual(['netAmount', 'exemptAmount', 'vatRate', 'vatAmount', 'totalAmount'])
    expect(totals).toEqual({ netAmount: 1681, exemptAmount: 500, vatRate: 19, vatAmount: 319, totalAmount: 2500 })
  })

  test('receipt: no vatRate, gross by default', () => {
    expect(calculateTotals([line(2000)], { type: 39, pricesIncludeVat: true })).toEqual({
      netAmount: 1681,
      vatAmount: 319,
      totalAmount: 2000,
    })
  })

  test('only exempt lines: no net, no VAT', () => {
    expect(calculateTotals([line(500, 1)], { type: 33 })).toEqual({ exemptAmount: 500, totalAmount: 500 })
  })

  // Formato DTE 2.5, field 125: `MontoNF` is the lines with `IndExe` 2 less the lines with `IndExe` 6, and may be
  // negative.
  test('non-billable lines go to nonBillableAmount, less the IndExe 6 ones, and stay out of the total', () => {
    expect(calculateTotals([line(1000), line(1000, 2), line(400, 6)], { type: 33 })).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      totalAmount: 1190,
      nonBillableAmount: 600,
    })
  })

  test('the non-billable amount is negative when the IndExe 6 lines are larger', () => {
    expect(calculateTotals([line(1000), line(300, 2), line(500, 6)], { type: 33 })).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      totalAmount: 1190,
      nonBillableAmount: -200,
    })
    expect(calculateTotals([line(700, 6)], { type: 39 })).toEqual({ totalAmount: 0, nonBillableAmount: -700 })
  })

  test('IndExe 2 and 6 lines that cancel out leave no non-billable amount', () => {
    expect(calculateTotals([line(1000), line(400, 2), line(400, 6)], { type: 33 })).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      totalAmount: 1190,
    })
  })

  test('lines that are not a sale (IndExe 4) or are to be deducted (IndExe 5) are in no total', () => {
    expect(calculateTotals([line(1000), line(500, 4), line(200, 5)], { type: 52 })).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      totalAmount: 1190,
    })
  })

  // Formato DTE 2.5, fields 120 and 124: `GrntDep` is the sum of the lines with `IndExe` 3, and `MntTotal` adds it.
  test('deposit guarantee lines go to depositGuarantee and into the total, keys in schema order', () => {
    const totals = calculateTotals([line(1000), line(300, 3), line(200, 3)], { type: 33 })
    expect(Object.keys(totals)).toEqual(['netAmount', 'vatRate', 'vatAmount', 'depositGuarantee', 'totalAmount'])
    expect(totals).toEqual({ netAmount: 1000, vatRate: 19, vatAmount: 190, depositGuarantee: 500, totalAmount: 1690 })
  })

  test.each([34, 56, 61] as const)('a %i reports its deposit guarantee too', (type) => {
    expect(calculateTotals([line(1000, 1), line(300, 3)], { type })).toEqual({
      exemptAmount: 1000,
      depositGuarantee: 300,
      totalAmount: 1300,
    })
  })

  test('a document of deposit guarantee lines alone totals them', () => {
    expect(calculateTotals([line(300, 3)], { type: 33 })).toEqual({ depositGuarantee: 300, totalAmount: 300 })
  })

  test('the deposit guarantee comes before the commissions and is added on a withheld VAT', () => {
    const totals = calculateTotals([line(1000), line(300, 3)], {
      type: 61,
      withholdVat: true,
      commissions: [{ netValue: 100 }],
    })
    expect(Object.keys(totals)).toEqual([
      'netAmount',
      'vatRate',
      'vatAmount',
      'withholdings',
      'depositGuarantee',
      'commissions',
      'totalAmount',
    ])
    expect(totals.totalAmount).toBe(1000 + 300 - 100 - 19)
  })

  // The format gives `GrntDep` to no dispatch guide, purchase invoice or settlement invoice (field 120, code 0), and
  // `createDocument` refuses an `IndExe` 3 line on them.
  test.each([46, 52] as const)('a %i has no deposit guarantee to total', (type) => {
    expect(calculateTotals([line(300, 3)], { type })).toEqual({ vatRate: 19, totalAmount: 0 })
  })

  test('purchase invoice withholds the whole VAT', () => {
    expect(calculateTotals([line(1000)], { type: 46 })).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      withholdings: [{ taxCode: 15, rate: 19, amount: 190 }],
      totalAmount: 1000,
    })
  })

  test('global percent discount applies to the affected base', () => {
    const totals = calculateTotals([line(1000), line(500, 1)], {
      type: 33,
      globalAdjustments: [{ lineNumber: 1, kind: 'discount', valueType: 'percent', value: 10 }],
    })
    expect(totals).toEqual({ netAmount: 900, exemptAmount: 500, vatRate: 19, vatAmount: 171, totalAmount: 1571 })
  })

  // 9.2 % of 375 is 34.5 and 14.5 % of 100 is 14.5, each a hair below its half in binary floating point.
  test('a global percent is worked out over decimal digits and rounded half away from zero', () => {
    const adjusted = (amount: number, kind: 'discount' | 'surcharge', value: number) =>
      calculateTotals([line(amount)], {
        type: 33,
        globalAdjustments: [{ lineNumber: 1, kind, valueType: 'percent', value }],
      }).netAmount
    expect(adjusted(375, 'discount', 9.2)).toBe(340)
    expect(adjusted(100, 'surcharge', 14.5)).toBe(115)
    expect(adjusted(100, 'discount', 14.5)).toBe(85)
  })

  // A direct caller's numbers are taken as `createDocument` writes them: the value of an adjustment with two decimals,
  // and the amount it applies to as a whole peso, each rounded half away from zero.
  test('a global adjustment takes its value with two decimals and its base as a whole peso', () => {
    const adjusted = (amount: number, valueType: 'amount' | 'percent', value: number) =>
      calculateTotals([line(amount)], {
        type: 33,
        globalAdjustments: [{ lineNumber: 1, kind: 'discount', valueType, value }],
      }).netAmount
    // 0.495 is 0.50, half a peso, and takes one off; 0.494 is 0.49, and takes none.
    expect(adjusted(1000, 'amount', 0.495)).toBe(999)
    expect(adjusted(1000, 'amount', 0.494)).toBe(1000)
    // 0.004 % is 0.00 %.
    expect(adjusted(1_000_000, 'percent', 0.004)).toBe(1_000_000)
    // Half of 10.5 is taken of 11: 5.5, which rounds to 6.
    expect(adjusted(10.5, 'percent', 50)).toBe(4.5)
  })

  test.each([1e21, Number.NaN])('a global adjustment value of %p is refused', (value) => {
    const globalAdjustments = [{ lineNumber: 1, kind: 'discount' as const, valueType: 'amount' as const, value }]
    expect(() => calculateTotals([line(1000)], { type: 33, globalAdjustments })).toThrow(
      expect.objectContaining({ code: 'INVALID_AMOUNT', details: { value: String(value) } }),
    )
  })

  test('global amount surcharge on exempt base', () => {
    const totals = calculateTotals([line(1000), line(500, 1)], {
      type: 33,
      globalAdjustments: [{ lineNumber: 1, kind: 'surcharge', valueType: 'amount', value: 100, exemptIndicator: 1 }],
    })
    expect(totals).toEqual({ netAmount: 1000, exemptAmount: 600, vatRate: 19, vatAmount: 190, totalAmount: 1790 })
  })

  test('global adjustments on the non-billable base stay out of the total', () => {
    const totals = calculateTotals([line(1000), line(300, 2)], {
      type: 33,
      globalAdjustments: [{ lineNumber: 1, kind: 'discount', valueType: 'percent', value: 50, exemptIndicator: 2 }],
    })
    expect(totals).toEqual({ netAmount: 1000, vatRate: 19, vatAmount: 190, nonBillableAmount: 150, totalAmount: 1190 })
  })

  test('no amounts at all (transfer without values)', () => {
    expect(calculateTotals([line(0)], { type: 52 })).toEqual({ vatRate: 19, totalAmount: 0 })
    expect(calculateTotals([], { type: 39 })).toEqual({ totalAmount: 0 })
  })

  test('custom VAT rate', () => {
    expect(calculateTotals([line(1000)], { type: 33, vatRate: 10 })).toEqual({
      netAmount: 1000,
      vatRate: 10,
      vatAmount: 100,
      totalAmount: 1100,
    })
  })
})

// Formato DTE 2.5: fields 121 to 123 of the header are the sums of the commission lines, and field 124, `MntTotal`,
// takes the three of them off the total. A line's `ValComIVA` is its net value by the VAT rate.
describe('calculateTotals with commissions and other charges', () => {
  test('sums the lines into the summary, in schema order, and takes them off the total', () => {
    const totals = calculateTotals([line(10000)], {
      type: 43,
      commissions: [{ netValue: 1000, exemptValue: 0, vatValue: 190 }],
    })
    expect(Object.keys(totals)).toEqual(['netAmount', 'vatRate', 'vatAmount', 'commissions', 'totalAmount'])
    expect(totals).toEqual({
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      commissions: { netValue: 1000, vatValue: 190 },
      totalAmount: 10710,
    })
  })

  test.each([
    [1000, 190],
    [1005, 191],
    [1050, 200],
    [-1050, -200],
    [-1005, -191],
    [2, 0],
  ])('a line of net %p without a VAT value gets %p: its net by the rate, rounded half away from zero', (net, vat) => {
    const { commissions, totalAmount } = calculateTotals([line(10000)], { type: 43, commissions: [{ netValue: net }] })
    expect(commissions).toEqual(vat === 0 ? { netValue: net } : { netValue: net, vatValue: vat })
    expect(totalAmount).toBe(11900 - net - vat)
  })

  test("a line's own VAT value rules over its net by the rate", () => {
    expect(
      calculateTotals([line(10000)], { type: 43, commissions: [{ netValue: 1000, vatValue: 0 }] }).commissions,
    ).toEqual({ netValue: 1000 })
    expect(
      calculateTotals([line(10000)], { type: 43, commissions: [{ netValue: 1000, vatValue: 200 }] }),
    ).toMatchObject({ commissions: { netValue: 1000, vatValue: 200 }, totalAmount: 10700 })
  })

  test('the VAT of the summary is the rate by the total net value, rounded once, not the sum of the lines', () => {
    // Three charges of 1,003 net: 190.57 each, so 191 a line and 573 if added up. The SII checks the rate by the total
    // net value, 3,009: 571.71, so 572.
    const three = [{ netValue: 1003 }, { netValue: 1003 }, { netValue: 1003 }]
    expect(calculateTotals([line(10000)], { type: 43, commissions: three })).toMatchObject({
      commissions: { netValue: 3009, vatValue: 572 },
      totalAmount: 11900 - 3009 - 572,
    })
    // 630 and -2,197: 120 and -417 a line, -297 if added up, and -298 over the total of -1,567.
    const mixed = [{ netValue: 630 }, { netValue: -2197 }]
    expect(calculateTotals([line(10000)], { type: 43, commissions: mixed })).toMatchObject({
      commissions: { netValue: -1567, vatValue: -298 },
      totalAmount: 11900 + 1567 + 298,
    })
  })

  test('a line that states its VAT makes the summary the sum of the lines, the others at their net by the rate', () => {
    const lines = [{ netValue: 1003, vatValue: 191 }, { netValue: 1003 }, { exemptValue: 50 }]
    expect(calculateTotals([line(10000)], { type: 43, commissions: lines })).toMatchObject({
      commissions: { netValue: 2006, exemptValue: 50, vatValue: 382 },
      totalAmount: 11900 - 2006 - 50 - 382,
    })
  })

  test('exempt charges are summed apart, and a rate of its own applies to the VAT of the lines', () => {
    expect(
      calculateTotals([line(10000)], {
        type: 43,
        vatRate: 10,
        commissions: [{ netValue: 1000 }, { exemptValue: 300 }, { netValue: 0, exemptValue: 200 }],
      }),
    ).toEqual({
      netAmount: 10000,
      vatRate: 10,
      vatAmount: 1000,
      commissions: { netValue: 1000, exemptValue: 500, vatValue: 100 },
      totalAmount: 11000 - 1000 - 500 - 100,
    })
  })

  test('a settlement invoice whose charges equal or exceed what it settles totals zero or less', () => {
    expect(calculateTotals([line(1000)], { type: 43, commissions: [{ netValue: 1000 }] })).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      commissions: { netValue: 1000, vatValue: 190 },
      totalAmount: 0,
    })
    expect(calculateTotals([line(1000)], { type: 43, commissions: [{ netValue: 2000 }] }).totalAmount).toBe(-1190)
  })

  test('charges on a settlement invoice with no amounts leave a negative total', () => {
    expect(calculateTotals([line(0)], { type: 43, commissions: [{ netValue: 100 }] })).toEqual({
      commissions: { netValue: 100, vatValue: 19 },
      totalAmount: -119,
    })
  })

  test('lines that cancel each other out leave no summary', () => {
    expect(
      calculateTotals([line(1000)], {
        type: 43,
        commissions: [{ netValue: 100 }, { netValue: -100 }, { exemptValue: 5 }, { exemptValue: -5 }],
      }),
    ).toEqual({ netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 })
  })

  test('a value that adds up to zero is left out of the summary, and the others stay', () => {
    expect(calculateTotals([line(10000)], { type: 43, commissions: [{ exemptValue: 500 }] })).toMatchObject({
      commissions: { exemptValue: 500 },
      totalAmount: 11400,
    })
    expect(
      calculateTotals([line(10000)], {
        type: 43,
        commissions: [{ netValue: 100 }, { netValue: -100, vatValue: 0 }],
      }),
    ).toMatchObject({ commissions: { vatValue: 19 }, totalAmount: 11881 })
  })

  test('a purchase invoice takes them off after withholding its VAT', () => {
    const totals = calculateTotals([line(1000)], { type: 46, commissions: [{ netValue: 100 }] })
    expect(Object.keys(totals)).toEqual([
      'netAmount',
      'vatRate',
      'vatAmount',
      'withholdings',
      'commissions',
      'totalAmount',
    ])
    expect(totals).toMatchObject({ commissions: { netValue: 100, vatValue: 19 }, totalAmount: 881 })
  })

  test('no commission lines, or an empty list, change nothing', () => {
    const plain = { netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 }
    expect(calculateTotals([line(1000)], { type: 43 })).toEqual(plain)
    expect(calculateTotals([line(1000)], { type: 43, commissions: [] })).toEqual(plain)
  })
})

// Formato DTE 2.5, field 117: the amount of an additional tax or withholding is its rate by the sum of the lines that
// carry its code; field 124: the additional, specific and advance taxes and the VAT on a margin add to the total, and
// the VAT a purchase invoice withholds comes off it.
describe('calculateTotals with additional taxes and withholdings', () => {
  const taxed = (amount: number, codes: readonly number[], exemptIndicator?: 1 | 2 | 6) => ({
    amount,
    exemptIndicator,
    additionalTaxCodes: codes,
  })
  const refusal = (code: string, details: Record<string, unknown>) => expect.objectContaining({ code, details })

  test('a code on one line only is the rate by that line, and adds to the total', () => {
    expect(calculateTotals([taxed(50000, [25]), line(12000)], { type: 33 })).toEqual({
      netAmount: 62000,
      vatRate: 19,
      vatAmount: 11780,
      withholdings: [{ taxCode: 25, rate: 20.5, amount: 10250 }],
      totalAmount: 84030,
    })
  })

  test('mixed codes, one line with two of them: each code is its rate by the lines that carry it', () => {
    const totals = calculateTotals([taxed(10000, [24]), taxed(5000, [27]), taxed(3000, [24, 27])], { type: 33 })
    expect(totals).toEqual({
      netAmount: 18000,
      vatRate: 19,
      vatAmount: 3420,
      withholdings: [
        { taxCode: 24, rate: 31.5, amount: 4095 },
        { taxCode: 27, rate: 10, amount: 800 },
      ],
      totalAmount: 26315,
    })
  })

  test('the amount is rounded once, half away from zero, over decimal digits', () => {
    // 10 % of 1005 is 100.5, and rounds to 101.
    expect(calculateTotals([taxed(1005, [27])], { type: 33 }).withholdings).toEqual([
      { taxCode: 27, rate: 10, amount: 101 },
    ])
    // 9.2 % of 375 is 34.5, which binary floating point makes 34.49999999999999.
    const given = calculateTotals([taxed(375, [27])], { type: 33, additionalTaxes: [{ taxCode: 27, rate: 9.2 }] })
    expect(given.withholdings).toEqual([{ taxCode: 27, rate: 9.2, amount: 35 }])
  })

  test('a code on an exempt line takes that line into its base', () => {
    expect(calculateTotals([taxed(1000, [27], 1)], { type: 33 })).toEqual({
      exemptAmount: 1000,
      withholdings: [{ taxCode: 27, rate: 10, amount: 100 }],
      totalAmount: 1100,
    })
  })

  test('a withholding beside an additional tax: the tax adds to the total and the withholding comes off it', () => {
    expect(calculateTotals([taxed(1000, [18]), taxed(2000, [34])], { type: 61 })).toEqual({
      netAmount: 3000,
      vatRate: 19,
      vatAmount: 570,
      withholdings: [
        { taxCode: 18, rate: 5, amount: 50 },
        { taxCode: 34, rate: 4, amount: 80 },
      ],
      vatNotWithheld: 490,
      totalAmount: 3540,
    })
  })

  test('a purchase invoice that does not withhold the whole VAT withholds the part its code gives', () => {
    expect(calculateTotals([taxed(10000, [34])], { type: 46, withholdVat: false })).toEqual({
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      withholdings: [{ taxCode: 34, rate: 4, amount: 400 }],
      vatNotWithheld: 1500,
      totalAmount: 11500,
    })
  })

  test('code 15 outside a withholding of the whole VAT is worked out with the rate the caller gives', () => {
    const totals = calculateTotals([taxed(10000, [15])], { type: 61, additionalTaxes: [{ taxCode: 15, rate: 19 }] })
    expect(totals.withholdings).toEqual([{ taxCode: 15, rate: 19, amount: 1900 }])
    expect(totals.totalAmount).toBe(10000)
  })

  test('a rate the caller gives takes the place of the table’s, written with the two decimals TasaImp holds', () => {
    const totals = calculateTotals([taxed(1000, [27])], { type: 33, additionalTaxes: [{ taxCode: 27, rate: 1.005 }] })
    expect(totals.withholdings).toEqual([{ taxCode: 27, rate: 1.01, amount: 10 }])
    expect(totals.totalAmount).toBe(1000 + 190 + 10)
  })

  test('an amount the caller gives is taken as it comes, with the rate of the table or the caller', () => {
    const totals = calculateTotals([taxed(100000, [28]), taxed(2000, [17])], {
      type: 33,
      additionalTaxes: [
        { taxCode: 28, rate: 1.5, amount: 6300 },
        { taxCode: 17, amount: 75 },
      ],
    })
    expect(totals.withholdings).toEqual([
      { taxCode: 28, rate: 1.5, amount: 6300 },
      { taxCode: 17, rate: 5, amount: 75 },
    ])
    expect(totals.totalAmount).toBe(102000 + 19380 + 6300 + 75)
  })

  test('a given amount needs no base, so a global adjustment beside it is applied as ever', () => {
    const totals = calculateTotals([taxed(1000, [27])], {
      type: 33,
      globalAdjustments: [{ lineNumber: 1, kind: 'discount', valueType: 'percent', value: 10 }],
      additionalTaxes: [{ taxCode: 27, amount: 90 }],
    })
    expect(totals).toMatchObject({ netAmount: 900, vatAmount: 171, totalAmount: 1161 })
  })

  test('an adjustment of exempt lines does not touch a code carried by affected ones', () => {
    const totals = calculateTotals([taxed(1000, [27]), line(500, 1)], {
      type: 33,
      globalAdjustments: [{ lineNumber: 1, kind: 'discount', valueType: 'amount', value: 100, exemptIndicator: 1 }],
    })
    expect(totals).toMatchObject({ exemptAmount: 400, withholdings: [{ taxCode: 27, rate: 10, amount: 100 }] })
  })

  // Lines at zero add nothing to a tax, whose code they keep: none is written for them. Lines with an amount carry a
  // tax of the totals, the one that rounds to zero too (field 117 a: the rate by the lines with the code).
  test('a tax of lines at zero is not written, and one that rounds to zero is', () => {
    expect(calculateTotals([taxed(0, [27])], { type: 33 })).toEqual({ vatRate: 19, totalAmount: 0 })
    // Lines at zero need no rate nor amount: whatever the rate, their tax is zero.
    for (const taxCode of [15, 14, 49])
      expect(calculateTotals([taxed(0, [taxCode]), line(1000)], { type: 61 }).withholdings).toBeUndefined()
    // With an adjustment on them, their base is no longer zero, and is the caller's to give.
    expect(() =>
      calculateTotals([taxed(0, [27]), line(1000)], {
        type: 33,
        globalAdjustments: [{ lineNumber: 1, kind: 'surcharge', valueType: 'amount', value: 50 }],
      }),
    ).toThrow(refusal('INVALID_OPTION', { field: 'globalAdjustments[0]', taxCode: 27 }))
    // 10 % of 4 is 0.4, which rounds to 0.
    expect(calculateTotals([taxed(4, [27]), taxed(1000, [25])], { type: 33 })).toEqual({
      netAmount: 1004,
      vatRate: 19,
      vatAmount: 191,
      withholdings: [
        { taxCode: 27, rate: 10, amount: 0 },
        { taxCode: 25, rate: 20.5, amount: 205 },
      ],
      totalAmount: 1400,
    })
  })

  test('a code the table does not hold, or that it does not give the type, is refused', () => {
    expect(() => calculateTotals([line(1000), taxed(1000, [16])], { type: 33 })).toThrow(
      refusal('INVALID_OPTION', { field: 'items[1].additionalTaxCodes', taxCode: 16 }),
    )
    expect(() => calculateTotals([taxed(1000, [30])], { type: 33 })).toThrow(
      refusal('INVALID_OPTION', { field: 'items[0].additionalTaxCodes', taxCode: 30 }),
    )
    for (const type of [43, 39, 110] as const)
      expect(() => calculateTotals([taxed(1000, [27])], { type })).toThrow(
        refusal('INVALID_OPTION', { field: 'items[0].additionalTaxCodes', taxCode: 27 }),
      )
  })

  // Formato DTE 2.5 marks `CodImpAdic` (page 41) and `ImptoReten` (page 30) conditional on an exempt invoice and
  // optional on a dispatch guide; the codes they take are the ones the table gives a sale invoice.
  test('an exempt invoice and a dispatch guide take the codes of a sale, and no other', () => {
    expect(calculateTotals([taxed(1000, [25])], { type: 52 })).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      withholdings: [{ taxCode: 25, rate: 20.5, amount: 205 }],
      totalAmount: 1395,
    })
    const exempt = calculateTotals([taxed(1000, [28], 1)], {
      type: 34,
      additionalTaxes: [{ taxCode: 28, amount: 60 }],
    })
    expect(exempt).toEqual({ exemptAmount: 1000, withholdings: [{ taxCode: 28, amount: 60 }], totalAmount: 1060 })
    for (const [type, taxCode] of [
      [34, 30],
      [52, 15],
      [52, 53],
    ] as const)
      expect(() => calculateTotals([taxed(1000, [taxCode])], { type, withholdVat: false })).toThrow(
        refusal('INVALID_OPTION', { field: 'items[0].additionalTaxCodes', taxCode }),
      )
  })

  // `withholdVat` puts code 15 on the lines it withholds over; a line that brings it is the same document.
  test.each([33, 43, 52, 61] as const)(
    'code 15 beside withholdVat on a %p is the withholding of the whole VAT',
    (type) => {
      const implicit = calculateTotals([line(1000)], { type, withholdVat: true })
      expect(calculateTotals([taxed(1000, [15])], { type, withholdVat: true })).toEqual(implicit)
      expect(implicit.withholdings).toEqual([{ taxCode: 15, rate: 19, amount: 190 }])
    },
  )

  test('a withholding the format does not take off a sale’s total is refused', () => {
    expect(() => calculateTotals([taxed(1000, [53])], { type: 33 })).toThrow(
      refusal('INVALID_OPTION', { field: 'items[0].additionalTaxCodes', taxCode: 53 }),
    )
  })

  test('a code other than 15 beside a withholding of the whole VAT is refused', () => {
    expect(() => calculateTotals([taxed(1000, [34])], { type: 46 })).toThrow(
      refusal('INVALID_OPTION', { field: 'withholdVat', taxCode: 34 }),
    )
  })

  test('a code whose rate neither the caller nor the table gives, or that is not the rate by its lines, needs its amount', () => {
    for (const taxCode of [28, 14, 15])
      expect(() => calculateTotals([taxed(1000, [taxCode])], { type: taxCode === 15 ? 61 : 33 })).toThrow(
        refusal('MISSING_FIELD', { field: 'additionalTaxes', taxCode }),
      )
    // Code 17 has a rate, over the slaughter base and not over the lines (field 117, b).
    expect(() =>
      calculateTotals([taxed(1000, [17])], { type: 33, additionalTaxes: [{ taxCode: 17, rate: 5 }] }),
    ).toThrow(refusal('MISSING_FIELD', { field: 'additionalTaxes', taxCode: 17 }))
  })

  // The table of codes names 51 and 52 by what they charge a volume, "1,93 UTM/KM3" and "1,40 UTM/M3", as the taxes on
  // diesel and gasoline are charged: a rate by their lines is not their amount.
  test.each([28, 35, 51, 52])(
    'specific tax %i is not worked out from a rate: its amount is the caller’s',
    (taxCode) => {
      const missing = refusal('MISSING_FIELD', { field: 'additionalTaxes', taxCode })
      const totals = (additionalTaxes: readonly { taxCode: number; rate?: number; amount?: number }[]) =>
        calculateTotals([taxed(1000, [taxCode])], { type: 33, additionalTaxes })
      expect(() => totals([])).toThrow(missing)
      expect(() => totals([{ taxCode, rate: 1.93 }])).toThrow(missing)
      expect(totals([{ taxCode, amount: 60 }]).withholdings).toEqual([{ taxCode, amount: 60 }])
      expect(totals([{ taxCode, rate: 1.93, amount: 60 }]).withholdings).toEqual([{ taxCode, rate: 1.93, amount: 60 }])
    },
  )

  // Field 116: "Se debe indicar la tasa de Impuesto adicional o retención. En el caso de impuesto específicos se puede
  // omitir".
  test('a specific tax given by its amount has no rate, and any other code needs one', () => {
    const diesel = calculateTotals([taxed(1000, [28])], { type: 33, additionalTaxes: [{ taxCode: 28, amount: 60 }] })
    expect(diesel.withholdings).toEqual([{ taxCode: 28, amount: 60 }])
    expect(diesel.totalAmount).toBe(1250)
    expect(() =>
      calculateTotals([taxed(1000, [14])], { type: 33, additionalTaxes: [{ taxCode: 14, amount: 60 }] }),
    ).toThrow(refusal('MISSING_FIELD', { field: 'additionalTaxes[0].rate', taxCode: 14 }))
  })

  test('additionalTaxes that are not a list of entries are refused as such', () => {
    const refused = (additionalTaxes: unknown, details: Record<string, unknown>) =>
      expect(() =>
        calculateTotals([taxed(1000, [27])], {
          type: 33,
          additionalTaxes: additionalTaxes as readonly { taxCode: number }[],
        }),
      ).toThrow(refusal('INVALID_OPTION', details))
    refused({}, { field: 'additionalTaxes' })
    refused([null], { field: 'additionalTaxes[0]' })
    refused(['27'], { field: 'additionalTaxes[0]' })
  })

  test.each([Number.NaN, Infinity, '10'])('a given rate of %p is refused with its field and code', (rate) => {
    expect(() =>
      calculateTotals([taxed(1000, [27])], {
        type: 33,
        additionalTaxes: [{ taxCode: 27, rate: rate as number }],
      }),
    ).toThrow(refusal('INVALID_AMOUNT', { field: 'additionalTaxes[0].rate', taxCode: 27 }))
  })

  test('code 15 given beside the whole VAT withheld is refused: withholdVat works it out', () => {
    expect(() =>
      calculateTotals([taxed(1000, [15])], { type: 46, additionalTaxes: [{ taxCode: 15, rate: 19 }] }),
    ).toThrow(refusal('INVALID_OPTION', { field: 'withholdVat', taxCode: 15 }))
  })

  test('a rate TasaImp cannot hold is refused: the table’s 0 % of code 49, or a caller’s outside 0.01 to 100', () => {
    expect(() => calculateTotals([taxed(1000, [49])], { type: 46, withholdVat: false })).toThrow(
      refusal('INVALID_AMOUNT', { field: 'items[0].additionalTaxCodes', taxCode: 49 }),
    )
    // The field named is the first line that carries the code.
    expect(() =>
      calculateTotals([line(1000), taxed(1000, [49]), taxed(500, [49])], { type: 46, withholdVat: false }),
    ).toThrow(refusal('INVALID_AMOUNT', { field: 'items[1].additionalTaxCodes', taxCode: 49 }))
    const worked = (rate: number, amount = 1000) =>
      calculateTotals([taxed(amount, [27])], { type: 33, additionalTaxes: [{ taxCode: 27, rate }] })
    // `Documento` stops its `TasaImp` at 100.00, where the `PctType` it restricts goes to 999.99.
    for (const rate of [0.004, -1, 100.005, 100.01, 150, 999.99, 1000])
      expect(() => worked(rate)).toThrow(refusal('INVALID_AMOUNT', { field: 'additionalTaxes[0].rate', taxCode: 27 }))
    // A rate is held with the two decimals it is written with.
    expect(worked(0.005, 100000).withholdings).toEqual([{ taxCode: 27, rate: 0.01, amount: 10 }])
    expect(worked(100).withholdings).toEqual([{ taxCode: 27, rate: 100, amount: 1000 }])
    expect(worked(100.004).withholdings).toEqual([{ taxCode: 27, rate: 100, amount: 1000 }])
  })

  test.each([0, -5, 1.5, Number.NaN])('a given amount of %p is refused', (amount) => {
    expect(() =>
      calculateTotals([taxed(1000, [27])], { type: 33, additionalTaxes: [{ taxCode: 27, amount }] }),
    ).toThrow(refusal('INVALID_AMOUNT', { field: 'additionalTaxes[0].amount', taxCode: 27 }))
  })

  test('a global adjustment that touches the lines of a tax worked out from them is refused', () => {
    const globalAdjustments = [
      {
        lineNumber: 1,
        kind: 'surcharge' as const,
        valueType: 'amount' as const,
        value: 10,
        exemptIndicator: 1 as const,
      },
      { lineNumber: 2, kind: 'discount' as const, valueType: 'percent' as const, value: 10 },
    ]
    expect(() => calculateTotals([taxed(1000, [27]), line(500, 1)], { type: 33, globalAdjustments })).toThrow(
      refusal('INVALID_OPTION', { field: 'globalAdjustments[1]', taxCode: 27 }),
    )
    expect(() =>
      calculateTotals([taxed(1000, [27], 2)], {
        type: 33,
        globalAdjustments: [{ lineNumber: 1, kind: 'discount', valueType: 'amount', value: 10, exemptIndicator: 2 }],
      }),
    ).toThrow(refusal('INVALID_OPTION', { field: 'globalAdjustments[0]', taxCode: 27 }))
  })

  // Each adjustment applies to the lines of its `IndExeDR` alone: the affected ones, the exempt ones (1), or the
  // non-billable ones (2), which `MontoNF` sums with those of `IndExe` 6.
  test.each([
    ['an exempt line', 1, 1],
    ['a non-billable line', 2, 2],
    ['a line of IndExe 6', 6, 2],
  ] as const)(
    'an adjustment of %s touches a code it carries, and one of affected lines does not',
    (_name, indicator, adjusted) => {
      const items = [taxed(1000, [27], indicator), line(2000)]
      const on = (exemptIndicator: 1 | 2 | undefined) => ({
        type: 33 as const,
        globalAdjustments: [
          { lineNumber: 1, kind: 'discount' as const, valueType: 'amount' as const, value: 10, exemptIndicator },
        ],
      })
      expect(() => calculateTotals(items, on(adjusted))).toThrow(
        refusal('INVALID_OPTION', { field: 'globalAdjustments[0]', taxCode: 27 }),
      )
      expect(calculateTotals(items, on(undefined)).withholdings).toEqual([{ taxCode: 27, rate: 10, amount: 100 }])
    },
  )

  test('prices with VAT included are refused beside an additional tax: MntBruto is for documents without them', () => {
    expect(() => calculateTotals([taxed(1190, [27])], { type: 33, pricesIncludeVat: true })).toThrow(
      refusal('INVALID_OPTION', { field: 'pricesIncludeVat', taxCode: 27 }),
    )
  })

  test('a given code no line carries, or given twice, is refused', () => {
    expect(() =>
      calculateTotals([taxed(1000, [27])], { type: 33, additionalTaxes: [{ taxCode: 25, rate: 20 }] }),
    ).toThrow(refusal('INVALID_OPTION', { field: 'additionalTaxes[0].taxCode', taxCode: 25 }))
    expect(() =>
      calculateTotals([taxed(1000, [27])], {
        type: 33,
        additionalTaxes: [
          { taxCode: 27, rate: 10 },
          { taxCode: 27, amount: 100 },
        ],
      }),
    ).toThrow(refusal('INVALID_OPTION', { field: 'additionalTaxes[1].taxCode', taxCode: 27 }))
  })

  test('a purchase invoice that withholds the whole VAT, with code 15 on its lines, comes out as before', () => {
    expect(calculateTotals([taxed(10000, [15]), line(500, 1)], { type: 46 })).toEqual({
      netAmount: 10000,
      exemptAmount: 500,
      vatRate: 19,
      vatAmount: 1900,
      withholdings: [{ taxCode: 15, rate: 19, amount: 1900 }],
      totalAmount: 10500,
    })
    expect(calculateTotals([line(10000), taxed(500, [], 1)], { type: 33 })).toEqual({
      netAmount: 10000,
      exemptAmount: 500,
      vatRate: 19,
      vatAmount: 1900,
      totalAmount: 12400,
    })
  })
})

// Formato DTE 2.5, field 118 (page 31): `IVANoRet` is "IVA - IVA Retenido por producto", "Sólo en facturas de Compra en
// que hay retención de IVA por el emisor y Notas de Crédito o débito que referencian facturas de compra", and "No se
// registra si es igual a 0".
describe('calculateTotals with the VAT not withheld', () => {
  const taxed = (amount: number, codes: readonly number[], exemptIndicator?: 1) => ({
    amount,
    exemptIndicator,
    additionalTaxCodes: codes,
  })
  const partly = { type: 46, withholdVat: false } as const

  // The SII's "Ejemplos de Registro de Documentos en la IECV y en la Declaración Jurada 3327 y 3328", page 8: a purchase
  // invoice of 75.000 net that withholds 8 % reads "8% IVA a retener 6.000", "11% IVA no retenido 8.250" and a total of
  // 83.250.
  test('a purchase invoice that withholds part of the VAT carries the rest, after its withholdings', () => {
    const totals = calculateTotals([taxed(75000, [32])], partly)
    expect(totals).toEqual({
      netAmount: 75000,
      vatRate: 19,
      vatAmount: 14250,
      withholdings: [{ taxCode: 32, rate: 8, amount: 6000 }],
      vatNotWithheld: 8250,
      totalAmount: 83250,
    })
    expect(Object.keys(totals)).toEqual([
      'netAmount',
      'vatRate',
      'vatAmount',
      'withholdings',
      'vatNotWithheld',
      'totalAmount',
    ])
  })

  test.each([56, 61] as const)('so does a %i that withholds part of it', (type) => {
    expect(calculateTotals([taxed(10000, [34])], { type })).toEqual({
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      withholdings: [{ taxCode: 34, rate: 4, amount: 400 }],
      vatNotWithheld: 1500,
      totalAmount: 11500,
    })
  })

  test('it is the whole VAT less every withholding, of the lines with a code and of the lines without one', () => {
    // 19 % of 16.000 is 3.040; 10 % of 5.000 is 500 and 4 % of 2.000 is 80.
    expect(calculateTotals([taxed(5000, [30]), taxed(2000, [34]), line(9000)], partly)).toMatchObject({
      vatAmount: 3040,
      vatNotWithheld: 2460,
      totalAmount: 18460,
    })
  })

  test.each([301, 321, 331, 341, 361, 371, 481])(
    'the VAT a code of total withholding, %i, withholds comes off it',
    (taxCode) => {
      // 19 % of 30.000 is 5.700, of which the line of 10.000 withholds 1.900.
      expect(
        calculateTotals([taxed(10000, [taxCode]), line(20000)], {
          ...partly,
          additionalTaxes: [{ taxCode, rate: 19 }],
        }),
      ).toEqual({
        netAmount: 30000,
        vatRate: 19,
        vatAmount: 5700,
        withholdings: [{ taxCode, rate: 19, amount: 1900 }],
        vatNotWithheld: 3800,
        totalAmount: 33800,
      })
    },
  )

  test('two codes of total withholding, each rounded, may leave one peso of the VAT', () => {
    const whole = (amount: number) =>
      calculateTotals([taxed(amount, [331]), taxed(amount, [341])], {
        ...partly,
        additionalTaxes: [
          { taxCode: 331, rate: 19 },
          { taxCode: 341, rate: 19 },
        ],
      })
    // 19 % of 1.002 is 190,38, and of 2.004 it is 380,76.
    expect(whole(1002)).toEqual({
      netAmount: 2004,
      vatRate: 19,
      vatAmount: 381,
      withholdings: [
        { taxCode: 331, rate: 19, amount: 190 },
        { taxCode: 341, rate: 19, amount: 190 },
      ],
      vatNotWithheld: 1,
      totalAmount: 2005,
    })
    // 19 % of 1.003 is 190,57, and of 2.006 it is 381,14: the two withhold a peso more than the VAT.
    expect(whole(1003)).toMatchObject({ vatAmount: 381, withholdings: [{ amount: 191 }, { amount: 191 }] })
    expect(whole(1003)).not.toHaveProperty('vatNotWithheld')
  })

  test('it is of the VAT at the rate of the document', () => {
    expect(calculateTotals([taxed(10000, [34])], { ...partly, vatRate: 10 })).toMatchObject({
      vatAmount: 1000,
      vatNotWithheld: 600,
      totalAmount: 10600,
    })
  })

  // Field 118 takes the VAT withheld by product off the VAT and nothing else.
  test('neither the credit of construction companies nor the VAT of the commissions comes off it', () => {
    expect(calculateTotals([taxed(10000, [34])], { type: 61, constructionCredit: 500 })).toMatchObject({
      vatAmount: 1900,
      vatNotWithheld: 1500,
      constructionCredit: 500,
      totalAmount: 11000,
    })
    expect(calculateTotals([taxed(10000, [34])], { ...partly, commissions: [{ netValue: 1000 }] })).toMatchObject({
      vatAmount: 1900,
      vatNotWithheld: 1500,
      commissions: { netValue: 1000, vatValue: 190 },
      totalAmount: 10310,
    })
  })

  test('it is the VAT after the global adjustments', () => {
    // 10 % off the affected lines leaves 9.000 and a VAT of 1.710; 4 % of the exempt line is 40.
    const totals = calculateTotals([taxed(1000, [34], 1), line(10000)], {
      ...partly,
      globalAdjustments: [{ lineNumber: 1, kind: 'discount', valueType: 'percent', value: 10 }],
    })
    expect(totals).toMatchObject({ netAmount: 9000, vatAmount: 1710, vatNotWithheld: 1670 })
  })

  test('a withholding that rounds to zero withholds nothing and leaves the whole VAT', () => {
    // 4 % of 10 is 0.4, written as zero (field 117 a); 19 % of 10 is 1.9.
    expect(calculateTotals([taxed(10, [34])], partly)).toEqual({
      netAmount: 10,
      vatRate: 19,
      vatAmount: 2,
      withholdings: [{ taxCode: 34, rate: 4, amount: 0 }],
      vatNotWithheld: 2,
      totalAmount: 12,
    })
  })

  test('none where the whole VAT is withheld, or the VAT less what is withheld is zero or less', () => {
    expect(calculateTotals([line(10000)], { type: 46 })).not.toHaveProperty('vatNotWithheld')
    expect(
      calculateTotals([taxed(10000, [15])], { type: 61, additionalTaxes: [{ taxCode: 15, rate: 19 }] }),
    ).not.toHaveProperty('vatNotWithheld')
    const ofRate = (rate: number) =>
      calculateTotals([taxed(10000, [30])], { ...partly, additionalTaxes: [{ taxCode: 30, rate }] })
    expect(ofRate(19)).toMatchObject({ vatAmount: 1900, withholdings: [{ taxCode: 30, rate: 19, amount: 1900 }] })
    expect(ofRate(19)).not.toHaveProperty('vatNotWithheld')
    // `IVANoRet` is an `MntImpType`, a whole number from one up: a withholding above the VAT leaves nothing to write.
    expect(ofRate(25)).toMatchObject({ vatAmount: 1900, withholdings: [{ taxCode: 30, rate: 25, amount: 2500 }] })
    expect(ofRate(25)).not.toHaveProperty('vatNotWithheld')
    expect(ofRate(18.99)).toMatchObject({ vatNotWithheld: 1 })
  })

  test('none where nothing is withheld', () => {
    expect(calculateTotals([line(10000)], partly)).not.toHaveProperty('vatNotWithheld')
    // Lines of a code that add up to nothing give no withholding.
    expect(calculateTotals([taxed(0, [34]), line(10000)], partly)).not.toHaveProperty('vatNotWithheld')
    // A tax that is not a withholding is no VAT withheld.
    expect(calculateTotals([taxed(1000, [27])], { type: 33 })).not.toHaveProperty('vatNotWithheld')
    expect(calculateTotals([taxed(1000, [18])], { type: 61 })).not.toHaveProperty('vatNotWithheld')
  })
})

// Formato DTE 2.5, fields 109, 110 and 119: the base of the slaughter of meat (`MntBase`), the base of the margins of
// trade (`MntMargenCom`) and the special credit of construction companies (`CredEC`), which field 124 takes off the
// total. Field 117 b works the advance VAT on the slaughter of meat (code 17) out of the first.
describe('calculateTotals with the totals of two sectors', () => {
  const taxed = (amount: number, codes: readonly number[]) => ({ amount, additionalTaxCodes: codes })
  const refusal = (code: string, details: Record<string, unknown>) => expect.objectContaining({ code, details })

  test('the credit of construction companies is written before the guarantee and taken off the total', () => {
    const totals = calculateTotals([line(10000)], { type: 33, constructionCredit: 1235 })
    expect(Object.keys(totals)).toEqual(['netAmount', 'vatRate', 'vatAmount', 'constructionCredit', 'totalAmount'])
    expect(totals).toEqual({
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      constructionCredit: 1235,
      totalAmount: 10665,
    })
    const charged = calculateTotals([line(1000), line(300, 3)], {
      type: 61,
      withholdVat: true,
      commissions: [{ netValue: 100 }],
      constructionCredit: 50,
    })
    expect(Object.keys(charged)).toEqual([
      'netAmount',
      'vatRate',
      'vatAmount',
      'withholdings',
      'constructionCredit',
      'depositGuarantee',
      'commissions',
      'totalAmount',
    ])
    expect(charged.totalAmount).toBe(1000 + 300 - 100 - 19 - 50)
  })

  test('the two bases are written after the exempt amount and move no amount', () => {
    const totals = calculateTotals([line(10000), line(500, 1)], { type: 33, slaughterBase: 40000, marginBase: 30000 })
    expect(Object.keys(totals)).toEqual([
      'netAmount',
      'exemptAmount',
      'slaughterBase',
      'marginBase',
      'vatRate',
      'vatAmount',
      'totalAmount',
    ])
    expect(totals).toMatchObject({ slaughterBase: 40000, marginBase: 30000, totalAmount: 12400 })
  })

  test('zero is none of the three', () => {
    const none = { constructionCredit: 0, slaughterBase: 0, marginBase: 0 }
    expect(calculateTotals([line(1000)], { type: 33, ...none })).toEqual(calculateTotals([line(1000)], { type: 33 }))
    expect(calculateTotals([line(1000, 1)], { type: 110, ...none })).toEqual({ exemptAmount: 1000, totalAmount: 1000 })
  })

  test('lines that add up to nothing keep what was given of them', () => {
    expect(calculateTotals([line(0)], { type: 33, slaughterBase: 500 })).toEqual({ slaughterBase: 500, totalAmount: 0 })
    expect(calculateTotals([line(0)], { type: 52, marginBase: 300 })).toEqual({ marginBase: 300, totalAmount: 0 })
    expect(calculateTotals([line(0)], { type: 61, constructionCredit: 100 })).toEqual({
      constructionCredit: 100,
      totalAmount: -100,
    })
  })

  // `MontoType`: a whole number of 18 digits from zero up.
  test.each(['constructionCredit', 'slaughterBase', 'marginBase'] as const)(
    'a %s that is not a whole number of 18 digits from zero up is refused',
    (field) => {
      for (const value of [-1, 1.5, '5', null, Number.NaN, Infinity, 1e18, BigInt(5)])
        expect(() => calculateTotals([line(1000)], { type: 33, [field]: value as unknown as number })).toThrow(
          refusal('INVALID_AMOUNT', { field }),
        )
      expect(calculateTotals([line(1000)], { type: 33, [field]: 1e18 - 128 })).toHaveProperty(field, 1e18 - 128)
    },
  )

  // The format gives the three to a 33, 52, 56 and 61 (code 0 on the rest), and the schema declares them in
  // `Documento` alone: a receipt, `Liquidacion` and `Exportaciones` have none.
  test.each([33, 52, 56, 61] as const)('a %i takes the credit and the bases', (type) => {
    const totals = calculateTotals([line(1000)], { type, constructionCredit: 10, slaughterBase: 20, marginBase: 30 })
    expect(totals).toMatchObject({ constructionCredit: 10, slaughterBase: 20, marginBase: 30, totalAmount: 1180 })
  })

  test.each([34, 46] as const)('a %i takes the bases, which the format marks 0 and Documento declares', (type) => {
    expect(calculateTotals([line(1000, 1)], { type, slaughterBase: 20, marginBase: 30 })).toEqual({
      exemptAmount: 1000,
      slaughterBase: 20,
      marginBase: 30,
      totalAmount: 1000,
    })
  })

  test.each([34, 39, 41, 43, 46, 110, 111, 112] as const)('a %i refuses the credit, a value of any kind', (type) => {
    for (const value of [1, -1, 'x', null])
      expect(() => calculateTotals([line(1000, 1)], { type, constructionCredit: value as unknown as number })).toThrow(
        refusal('INVALID_OPTION', { field: 'constructionCredit' }),
      )
  })

  test.each([39, 41, 43, 110, 111, 112] as const)('a %i refuses the bases', (type) => {
    for (const field of ['slaughterBase', 'marginBase'] as const)
      expect(() => calculateTotals([line(1000, 1)], { type, [field]: 1 })).toThrow(refusal('INVALID_OPTION', { field }))
  })

  // Field 117 b: "Tasa * Monto base faenamiento para Iva anticipado faenamiento carne".
  test('the advance VAT on the slaughter of meat is its rate by the slaughter base, not by its lines', () => {
    const totals = calculateTotals([taxed(2000, [17]), line(10000)], { type: 33, slaughterBase: 150000 })
    expect(totals.withholdings).toEqual([{ taxCode: 17, rate: 5, amount: 7500 }])
    expect(totals.totalAmount).toBe(12000 + 2280 + 7500)
    const rated = calculateTotals([taxed(2000, [17])], {
      type: 33,
      slaughterBase: 150000,
      additionalTaxes: [{ taxCode: 17, rate: 4.5 }],
    })
    expect(rated.withholdings).toEqual([{ taxCode: 17, rate: 4.5, amount: 6750 }])
  })

  test('it is rounded once, half away from zero, over decimal digits', () => {
    const advance = (slaughterBase: number) =>
      calculateTotals([taxed(1000, [17])], { type: 33, slaughterBase }).withholdings?.[0].amount
    expect(advance(12345)).toBe(617)
    expect(advance(12350)).toBe(618)
    // 9.2 % of 375 is 34.5 and 14.5 % of 100 is 14.5, each a hair below its half in binary floating point.
    const rated = (rate: number, slaughterBase: number) =>
      calculateTotals([taxed(1000, [17])], { type: 33, slaughterBase, additionalTaxes: [{ taxCode: 17, rate }] })
        .withholdings?.[0].amount
    expect(rated(9.2, 375)).toBe(35)
    expect(rated(14.5, 100)).toBe(15)
    expect(rated(14.5, 99)).toBe(14)
  })

  test('a given amount is taken as it comes, beside the base too', () => {
    const totals = calculateTotals([taxed(2000, [17])], {
      type: 33,
      slaughterBase: 150000,
      additionalTaxes: [{ taxCode: 17, amount: 75 }],
    })
    expect(totals.withholdings).toEqual([{ taxCode: 17, rate: 5, amount: 75 }])
  })

  test('the base is not the lines, so lines of zero and an adjustment on them do not stop it', () => {
    expect(calculateTotals([taxed(0, [17]), line(1000)], { type: 33, slaughterBase: 2000 }).withholdings).toEqual([
      { taxCode: 17, rate: 5, amount: 100 },
    ])
    const globalAdjustments = [{ lineNumber: 1, kind: 'discount', valueType: 'percent', value: 10 }] as const
    expect(
      calculateTotals([taxed(1000, [17])], { type: 33, slaughterBase: 2000, globalAdjustments }).withholdings,
    ).toEqual([{ taxCode: 17, rate: 5, amount: 100 }])
  })

  test('every other code beside the base is still its rate by its lines', () => {
    const totals = calculateTotals([taxed(1000, [27]), taxed(3000, [18, 17])], { type: 33, slaughterBase: 2000 })
    expect(totals.withholdings).toEqual([
      { taxCode: 27, rate: 10, amount: 100 },
      { taxCode: 18, rate: 5, amount: 150 },
      { taxCode: 17, rate: 5, amount: 100 },
    ])
  })

  test('without a base the advance VAT needs its amount, and the margin base works out no tax', () => {
    expect(() => calculateTotals([taxed(1000, [17])], { type: 33, marginBase: 2000 })).toThrow(
      refusal('MISSING_FIELD', { field: 'additionalTaxes', taxCode: 17 }),
    )
    expect(() => calculateTotals([taxed(1000, [14])], { type: 33, marginBase: 2000 })).toThrow(
      refusal('MISSING_FIELD', { field: 'additionalTaxes', taxCode: 14 }),
    )
  })

  // The format marks `MntBase` 0 on an exempt invoice: a base written there gives no tax.
  test('on an exempt invoice the advance VAT needs its amount, beside a base too', () => {
    const exempt = { amount: 2000, exemptIndicator: 1 as const, additionalTaxCodes: [17] }
    expect(() => calculateTotals([exempt], { type: 34, slaughterBase: 2000 })).toThrow(
      refusal('MISSING_FIELD', { field: 'additionalTaxes', taxCode: 17 }),
    )
    const given = calculateTotals([exempt], {
      type: 34,
      slaughterBase: 2000,
      additionalTaxes: [{ taxCode: 17, amount: 7 }],
    })
    expect(given).toMatchObject({ slaughterBase: 2000, withholdings: [{ taxCode: 17, rate: 5, amount: 7 }] })
    expect(
      calculateTotals([{ ...exempt, exemptIndicator: undefined }], { type: 52, slaughterBase: 2000 }).withholdings,
    ).toEqual([{ taxCode: 17, rate: 5, amount: 100 }])
  })
})

// Formato DTE 2.5 admits negative values on a settlement invoice for `MntNeto`, `MntExe`, `IVA` and `MntTotal`, and
// `Liquidacion` declares them as signed values and has no `MontoNF`.
describe('calculateTotals on a settlement invoice (43)', () => {
  test('negative lines keep their sign in the net, the VAT and the total', () => {
    expect(calculateTotals([line(-1000)], { type: 43 })).toEqual({
      netAmount: -1000,
      vatRate: 19,
      vatAmount: -190,
      totalAmount: -1190,
    })
    expect(calculateTotals([line(-1050)], { type: 43 }).vatAmount).toBe(-200)
  })

  test('negative exempt lines keep their sign', () => {
    expect(calculateTotals([line(-500, 1)], { type: 43 })).toEqual({ exemptAmount: -500, totalAmount: -500 })
    expect(calculateTotals([line(1000), line(-500, 1)], { type: 43 })).toEqual({
      netAmount: 1000,
      exemptAmount: -500,
      vatRate: 19,
      vatAmount: 190,
      totalAmount: 690,
    })
  })

  test('negative lines with VAT-included prices derive a negative net and VAT from the gross', () => {
    expect(calculateTotals([line(-2000)], { type: 43, pricesIncludeVat: true })).toEqual({
      netAmount: -1681,
      vatRate: 19,
      vatAmount: -319,
      totalAmount: -2000,
    })
  })

  test('negative charges add to the total', () => {
    expect(calculateTotals([line(-1000)], { type: 43, commissions: [{ netValue: -100 }] })).toEqual({
      netAmount: -1000,
      vatRate: 19,
      vatAmount: -190,
      commissions: { netValue: -100, vatValue: -19 },
      totalAmount: -1071,
    })
  })

  test('lines that add up to zero leave the total alone', () => {
    expect(calculateTotals([line(1000), line(-1000)], { type: 43 })).toEqual({ vatRate: 19, totalAmount: 0 })
  })

  test('non-billable lines stay out of the totals, which have no nonBillableAmount', () => {
    expect(calculateTotals([line(1000), line(-300, 2)], { type: 43 })).toEqual({
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      totalAmount: 1190,
    })
    expect(calculateTotals([line(-300, 2)], { type: 43 })).toEqual({ vatRate: 19, totalAmount: 0 })
  })

  test('any other type still drops a negative net and reports its non-billable amount', () => {
    expect(calculateTotals([line(-1000)], { type: 33 })).toEqual({ vatRate: 19, totalAmount: 0 })
    expect(calculateTotals([line(-300, 2)], { type: 33 })).toEqual({ totalAmount: 0, nonBillableAmount: -300 })
  })
})

// The amounts of an export document are in a foreign currency, with four decimals in a line and in the totals and none
// in a line's discount and surcharge, as `Exportaciones` declares them. Each is worked out over the decimal digits of
// the numbers as JavaScript writes them, so binary floating point never decides a rounding.
describe('roundHalfAwayFromZero', () => {
  test.each([
    [1.00005, 4, 1.0001],
    [0.1 + 0.2, 4, 0.3],
    [1.005, 2, 1.01],
    [-2.5, 0, -3],
    [-1.00005, 4, -1.0001],
    [2.4999, 0, 2],
    [1e-7, 6, 0],
    [5e-7, 6, 0.000001],
    [12, 4, 12],
  ])('%p to %p decimals is %p', (value, decimals, expected) => {
    expect(roundHalfAwayFromZero(value, decimals)).toBe(expected)
  })

  const refused = (value: number) =>
    expect.objectContaining({ code: 'INVALID_AMOUNT', details: { value: String(value) } })

  test.each([NaN, Infinity, -Infinity, 1e21, -1e21])('%p has no digits to round, and is refused', (value) => {
    expect(() => roundHalfAwayFromZero(value, 4)).toThrow(refused(value))
  })

  test('the largest number written in digits still rounds, and what is built on the rounding refuses the same', () => {
    expect(roundHalfAwayFromZero(999999999999999900000, 0)).toBe(999999999999999900000)
    expect(() => convertToPesos(NaN, 950)).toThrow(refused(NaN))
    expect(() => convertToPesos(100, Infinity)).toThrow(refused(Infinity))
    expect(() => calculateExportLineAmount({ quantity: Infinity, unitPrice: 1 })).toThrow(refused(Infinity))
    expect(() => calculateExportTotals([{ amount: 1e21 }] as never)).toThrow(refused(1e21))
  })
})

describe('calculateExportLineAmount', () => {
  // A whole share is the exact share rounded once: 5 % of 200989.9999 is 10049.499995, which is 10049, where rounding
  // it to four decimals first, 10049.5, and then to none would give 10050.
  test('a whole share is rounded once, from the exact share', () => {
    const line = { quantity: 1, unitPrice: 200989.9999, discountPercent: 5, wholeShares: true }
    expect(calculateExportLineAmount(line)).toMatchObject({ discountAmount: 10049, amount: 190940.9999 })
    expect(calculateExportLineAmount({ ...line, surchargePercent: 5 })).toMatchObject({
      discountAmount: 10049,
      surchargeAmount: 10049,
    })
    // Half a unit goes away from zero, as every amount does: 5 % of 10 is 0.5.
    expect(
      calculateExportLineAmount({ quantity: 1, unitPrice: 10, discountPercent: 5, wholeShares: true }),
    ).toMatchObject({ discountAmount: 1, amount: 9 })
  })

  test.each([
    [
      { quantity: 3, unitPrice: 1234.565 },
      { base: 3703.695, discountAmount: 0, surchargeAmount: 0, amount: 3703.695 },
    ],
    [
      { quantity: 0.333333, unitPrice: 100 },
      { base: 33.3333, discountAmount: 0, surchargeAmount: 0, amount: 33.3333 },
    ],
    // 1.000005 × 1.5 = 1.5000075, which rounds half away from zero to 1.5000 + 0.0001.
    [
      { quantity: 1.000005, unitPrice: 1.5 },
      { base: 1.5, discountAmount: 0, surchargeAmount: 0, amount: 1.5 },
    ],
    [
      { quantity: 1.00005, unitPrice: 1.5 },
      { base: 1.5001, discountAmount: 0, surchargeAmount: 0, amount: 1.5001 },
    ],
    // The share of a percent has the four decimals of the amount it goes into: 3 % of 1234.5 is 37.035.
    [
      { quantity: 10, unitPrice: 123.45, surchargePercent: 3 },
      { base: 1234.5, discountAmount: 0, surchargeAmount: 37.035, amount: 1271.535 },
    ],
    [
      { quantity: 1, unitPrice: 1234.5, discountPercent: 10 },
      { base: 1234.5, discountAmount: 123.45, surchargeAmount: 0, amount: 1111.05 },
    ],
    [
      { quantity: 1, unitPrice: 25, discountPercent: 10 },
      { base: 25, discountAmount: 2.5, surchargeAmount: 0, amount: 22.5 },
    ],
    // A service of 94 with a surcharge of 10 % on the line is 103.4, not 103.
    [
      { quantity: 1, unitPrice: 94, surchargePercent: 10 },
      { base: 94, discountAmount: 0, surchargeAmount: 9.4, amount: 103.4 },
    ],
    // 33.33 % of 0.3333 is 0.11108889: 0.1111 to four decimals, half away from zero.
    [
      { quantity: 1, unitPrice: 0.3333, discountPercent: 33.33 },
      { base: 0.3333, discountAmount: 0.1111, surchargeAmount: 0, amount: 0.2222 },
    ],
    // A share that is a whole number stays one.
    [
      { quantity: 2, unitPrice: 50, discountPercent: 10, surchargePercent: 5 },
      { base: 100, discountAmount: 10, surchargeAmount: 5, amount: 95 },
    ],
    [{}, { base: 0, discountAmount: 0, surchargeAmount: 0, amount: 0 }],
    [{ unitPrice: 0.1 + 0.2 }, { base: 0.3, discountAmount: 0, surchargeAmount: 0, amount: 0.3 }],
  ])('%p → %p', (input, expected) => {
    expect(calculateExportLineAmount(input)).toEqual(expected)
  })
})

describe('an amount with more digits than a number holds', () => {
  const unheld = (value: string) => expect.objectContaining({ code: 'INVALID_AMOUNT', details: { value } })

  test('is refused with its digits where it would be handed back as another amount', () => {
    expect(() => calculateExportLineAmount({ quantity: 1_000_001, unitPrice: 3_000_000.0001 })).toThrow(
      unheld('3000003000100.0001'),
    )
    expect(() => calculateExportTotals([{ amount: 3_000_003_000_100 }, { amount: 0.0001 }] as never)).toThrow(
      unheld('3000003000100.0001'),
    )
    expect(() => calculateExportTotals([{ amount: -3_000_003_000_100 }, { amount: -0.0001 }] as never)).toThrow(
      unheld('-3000003000100.0001'),
    )
  })

  test('is taken when its number writes it back, sixteen digits and all', () => {
    expect(calculateExportLineAmount({ quantity: 1, unitPrice: 123_456_789_012.3456 }).amount).toBe(
      123_456_789_012.3456,
    )
    expect(calculateExportTotals([{ amount: 150_000_000_000 }, { amount: 0.5 }] as never)).toEqual({
      exemptAmount: 150_000_000_000.5,
      totalAmount: 150_000_000_000.5,
    })
  })
})

describe('calculateExportTotals', () => {
  const adjustment = (kind: 'discount' | 'surcharge', valueType: 'percent' | 'amount', value: number) => ({
    lineNumber: 1,
    kind,
    valueType,
    value,
    exemptIndicator: 1 as const,
  })

  test('the exempt amount is the sum of the lines that are not non-billable, and the total is the exempt amount', () => {
    expect(calculateExportTotals([line(1000.5), line(0.25, 1), line(99, 2), line(7, 6)])).toEqual({
      exemptAmount: 1000.75,
      totalAmount: 1000.75,
    })
    expect(calculateExportTotals([])).toEqual({ exemptAmount: 0, totalAmount: 0 })
  })

  test('the global adjustments apply in order, a percent of the running amount rounded to four decimals', () => {
    const totals = calculateExportTotals([line(1000.5)], {
      globalAdjustments: [adjustment('surcharge', 'amount', 150.25), adjustment('discount', 'percent', 3.33)],
    })
    // 1150.75 less its 3.33 %, 38.319975, which is 38.32 to four decimals.
    expect(totals).toEqual({ exemptAmount: 1112.43, totalAmount: 1112.43 })
    expect(
      calculateExportTotals([line(100)], {
        globalAdjustments: [adjustment('discount', 'amount', 150), adjustment('surcharge', 'percent', 10)],
      }),
    ).toEqual({ exemptAmount: -55, totalAmount: -55 })
  })

  test('an export without payment totals zero, and keeps its exempt amount', () => {
    expect(calculateExportTotals([line(10.5)], { withoutPayment: true })).toEqual({
      exemptAmount: 10.5,
      totalAmount: 0,
    })
  })

  test('calculateTotals gives an export document these totals', () => {
    const items = [line(1000.5), line(3, 2)]
    const globalAdjustments = [adjustment('surcharge', 'amount', 0.5)]
    expect(calculateTotals(items, { type: 110, globalAdjustments })).toEqual({ exemptAmount: 1001, totalAmount: 1001 })
    expect(calculateTotals(items, { type: 112, withoutPayment: true, pricesIncludeVat: true })).toEqual({
      exemptAmount: 1000.5,
      totalAmount: 0,
    })
  })
})

describe('convertToPesos', () => {
  test.each([
    // 1234.5 × 950.25 = 1173083.625.
    [1234.5, 950.25, 1173084],
    // 1.015 × 100 = 101.5, exactly; in binary floating point it is 101.49999999999999.
    [1.015, 100, 102],
    [0.5, 1, 1],
    [0.4999, 1, 0],
    [8820, 950.25, 8381205],
    [12944.75, 950.25, 12300749],
    // 1234.5678 × 948.1234 = 1170522.62006652.
    [1234.5678, 948.1234, 1170523],
    [0, 950, 0],
    [-1.5, 1, -2],
  ])('%p at %p is %p pesos', (amount, rate, pesos) => {
    expect(convertToPesos(amount, rate)).toBe(pesos)
  })
})
