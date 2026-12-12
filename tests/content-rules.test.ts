import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ADDITIONAL_TAXES, UNDESCRIBED_TAX_CODES } from '../src/catalogs/additional-taxes'
import type { DocumentType } from '../src/catalogs/document-types'
import { createDocument } from '../src/document/create'
import { DteError } from '../src/errors'
import { toSiiDocument } from '../src/model/codec'
import type { DocumentInput, Totals } from '../src/model/document'
import { issue, issuer, receiver } from './support/printed-fixtures'
import { exportInput } from './support/received-fixtures'
import { validateAgainstXsd } from './support/xsd'

// What the SII rejects or objects to in a document's content, caught by `createDocument` before a folio is stamped:
// the counts and the required elements of the schemas, the amounts their types admit, the SII's validations 55 to 57
// of the DTE, the sums of Formato DTE 2.5, and the validations 10, 12 and 56, which the SII answers with an objection
// and `createDocument` reports in `warnings`.

jest.setTimeout(30_000)

const base = { folio: 1, issueDate: '2026-11-15', issuer, receiver } as const
const build = (input: Omit<DocumentInput, 'folio' | 'issueDate' | 'issuer'> & Partial<DocumentInput>) =>
  createDocument({ ...base, ...input })
const invoice = (extra: Partial<DocumentInput> = {}) =>
  build({ type: 33, items: [{ name: 'Plan anual', unitPrice: 100000 }], ...extra })
const receipt = (extra: Partial<DocumentInput> = {}) =>
  build({ type: 39, receiver: undefined, items: [{ name: 'Café', quantity: 2, unitPrice: 1500 }], ...extra })
// Formato DTE 2.5, page 10: a credit note names the document it changes.
const changes = (code: 2 | 3): DocumentInput['references'] => [{ documentType: 33, folio: 1, date: '2026-11-01', code }]
const lines = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ name: `Ítem ${index + 1}`, unitPrice: 100 }))

const refusal = (work: () => unknown): { readonly code: string; readonly details: unknown } => {
  try {
    work()
  } catch (error) {
    expect(error).toBeInstanceOf(DteError)
    return { code: (error as DteError).code, details: (error as DteError).details }
  }
  throw new Error('expected a DteError')
}

describe('the lines a document admits', () => {
  test('60 on every type but a receipt, as each root of DTE_v10.xsd declares', () => {
    expect(invoice({ items: lines(60) }).items).toHaveLength(60)
    expect(refusal(() => invoice({ items: lines(61) }))).toEqual({
      code: 'INVALID_OPTION',
      details: { field: 'items' },
    })
    expect(refusal(() => build({ type: 52, items: lines(61) }))).toEqual({
      code: 'INVALID_OPTION',
      details: { field: 'items' },
    })
  })

  test('1,000 on a receipt, as EnvioBOLETA_v11.xsd declares', () => {
    expect(receipt({ items: lines(1000), pricesIncludeVat: true }).items).toHaveLength(1000)
    expect(refusal(() => receipt({ items: lines(1001), pricesIncludeVat: true }))).toEqual({
      code: 'INVALID_OPTION',
      details: { field: 'items' },
    })
  })

  // `MontoItem` is a `MontoType` in `Documento` and in a receipt, and a `ValorType` only in `Liquidacion`.
  test('a line amount is a whole number, and below zero only on a settlement invoice', () => {
    const refused = { code: 'INVALID_AMOUNT', details: { field: 'items[0].amount' } }
    expect(refusal(() => invoice({ items: [{ name: 'Lote', unitPrice: 1000, discountPercent: 150 }] }))).toEqual(
      refused,
    )
    expect(refusal(() => build({ type: 61, items: [{ name: 'Ajuste', amount: -5 }], references: changes(3) }))).toEqual(
      refused,
    )
    expect(refusal(() => invoice({ items: [{ name: 'Lote', amount: 10.5 }] }))).toEqual(refused)
    const settlement = build({
      type: 43,
      items: [
        { name: 'Venta liquidada', unitPrice: 10000, settledDocumentType: '33' },
        { name: 'Devolución', amount: -2000, settledDocumentType: '33' },
      ],
    })
    expect(settlement.items[1].amount).toBe(-2000)
    expect(settlement.header.totals).toMatchObject({ netAmount: 8000, totalAmount: 9520 })
  })
})

describe("the issuer's activity code", () => {
  const { activityCode, ...withoutCode } = issuer
  void activityCode

  test.each([33, 34, 43, 46, 52, 56, 61] as const)('a %s needs one, as Acteco is required on it', (type) => {
    expect(refusal(() => build({ type, issuer: withoutCode, items: lines(1) }))).toEqual({
      code: 'MISSING_FIELD',
      details: { field: 'issuer.activityCode' },
    })
  })

  test('a receipt needs none, and keeps the one it brings out of its XML', () => {
    expect(receipt({ issuer: withoutCode }).header.issuer.activityCode).toBeUndefined()
    const coded = receipt()
    expect(coded.header.issuer.activityCode).toBe(620200)
    expect(toSiiDocument(coded).Encabezado.Emisor).not.toHaveProperty('Acteco')
  })

  test.each([0, 1.5, -3, 1_000_000, Number.NaN])('%p is not a positive integer of at most six digits', (code) => {
    expect(refusal(() => invoice({ issuer: { ...issuer, activityCode: code } }))).toEqual({
      code: 'INVALID_OPTION',
      details: { field: 'issuer.activityCode' },
    })
  })

  test('999999 is the largest it admits', () => {
    expect(invoice({ issuer: { ...issuer, activityCode: 999_999 } }).header.issuer.activityCode).toBe(999_999)
  })
})

describe('the description of an informative subtotal', () => {
  const subtotal = { number: 1, totalAmount: 100000, lines: [1] }

  test('is required on every type but a receipt, as GlosaSTI is in DTE_v10.xsd', () => {
    const refused = { code: 'MISSING_FIELD', details: { field: 'subtotals[1].description' } }
    const named = { ...subtotal, description: 'Servicios' }
    expect(refusal(() => invoice({ subtotals: [named, subtotal] }))).toEqual(refused)
    expect(refusal(() => invoice({ subtotals: [named, { ...subtotal, description: '   ' }] }))).toEqual(refused)
  })

  test('is sanitized and held to its 40 characters', () => {
    expect(invoice({ subtotals: [{ ...subtotal, description: " Servicios 'A' " }] }).subtotals).toEqual([
      { ...subtotal, description: 'Servicios A' },
    ])
    expect(refusal(() => invoice({ subtotals: [{ ...subtotal, description: 'x'.repeat(41) }] }))).toMatchObject({
      code: 'FIELD_TOO_LONG',
      details: { field: 'GlosaSTI', maxLength: 40, length: 41 },
    })
  })

  test('is optional on a receipt, whose schema leaves GlosaSTI out when there is none', () => {
    const doc = receipt({ pricesIncludeVat: true, subtotals: [subtotal, { ...subtotal, number: 2, description: '' }] })
    expect(doc.subtotals).toEqual([subtotal, { ...subtotal, number: 2 }])
  })
})

describe('the amounts the types of the totals admit', () => {
  const totals = { netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 }

  test.each([
    ['netAmount', -1],
    ['exemptAmount', 10.5],
    ['vatAmount', -190],
    ['depositGuarantee', -300],
    ['depositGuarantee', 0.5],
    ['totalAmount', -1190],
  ] as const)('a %s of %p is refused on an invoice', (field, amount) => {
    expect(refusal(() => invoice({ totals: { ...totals, [field]: amount } }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: `totals.${field}` },
    })
  })

  // Worked out, the net amount and the VAT below zero are left out, and the total keeps them.
  test('a global discount larger than the lines it applies to leaves a total below zero, which is refused', () => {
    const discount = { kind: 'discount', valueType: 'amount', value: 200000 } as const
    const items = [
      { name: 'Plan anual', unitPrice: 100000 },
      { name: 'Exento', unitPrice: 50000, exempt: true },
    ]
    expect(refusal(() => invoice({ items, globalAdjustments: [discount] }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.totalAmount' },
    })
  })

  // `MontoImp` is a `ValorType` of `SiiTypes_v10.xsd`, a whole number of either sign, on every type.
  test.each([['315'], [NaN], [100.5], [null], [undefined], [Infinity], [1e18], [-1e18], [1e21]])(
    'an amount of a tax of the totals of %p is refused',
    (amount) => {
      const taxed = { ...totals, withholdings: [{ taxCode: 24, rate: 31.5, amount: amount as number }] }
      const items = [{ name: 'Pisco', unitPrice: 1000, additionalTaxCodes: [24] }]
      expect(refusal(() => invoice({ items, totals: { ...taxed, totalAmount: 1505 } }))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'totals.withholdings[0].amount' },
      })
    },
  )

  test('the amount of the second tax of the totals is named by its place, and one below zero is a whole number', () => {
    const items = [{ name: 'Pisco', unitPrice: 1000, additionalTaxCodes: [24, 25] }]
    const taxes = (second: number) => [
      { taxCode: 24, rate: 31.5, amount: 315 },
      { taxCode: 25, rate: 20.5, amount: second },
    ]
    expect(
      refusal(() => invoice({ items, totals: { ...totals, withholdings: taxes(204.9), totalAmount: 1710 } })),
    ).toEqual({ code: 'INVALID_AMOUNT', details: { field: 'totals.withholdings[1].amount' } })
    const below = { ...totals, withholdings: taxes(-205), totalAmount: 1300 }
    expect(invoice({ items, totals: below }).header.totals).toEqual(below)
    // `ValorType` holds 18 digits: the largest whole number below 10^18 a number holds is taken, of either sign. The
    // total holds 18 digits too, so the two taxes come off each other in it.
    const large = 1e18 - 128
    const withholdings = [
      { taxCode: 24, rate: 31.5, amount: large },
      { taxCode: 25, rate: 20.5, amount: -large },
    ]
    const most = { ...totals, withholdings, totalAmount: 1190 }
    expect(invoice({ items, totals: most }).header.totals).toEqual(most)
  })

  // `IVAProp` and `IVATerc` are a `MontoType` in `Documento` and a `ValorType` only in `Liquidacion`. Totals passed by
  // hand are written as they come, so one neither holds would be written and fail the schema.
  describe('the own VAT and the VAT of third parties', () => {
    const settled = { name: 'Venta liquidada', unitPrice: 1000, settledDocumentType: '33' }

    test.each([
      ['ownVatAmount', -1],
      ['ownVatAmount', 1.5],
      ['ownVatAmount', NaN],
      ['ownVatAmount', Infinity],
      ['ownVatAmount', null],
      ['ownVatAmount', '5'],
      ['ownVatAmount', 1e18],
      ['thirdPartyVatAmount', -1],
      ['thirdPartyVatAmount', 0.5],
      ['thirdPartyVatAmount', 1e18],
      ['thirdPartyVatAmount', 'abc'],
      ['thirdPartyVatAmount', BigInt(5)],
    ] as const)('a %s of %p is refused on an invoice', (field, amount) => {
      expect(refusal(() => invoice({ totals: { ...totals, [field]: amount as unknown as number } }))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: `totals.${field}` },
      })
    })

    test('they are refused after the other amounts of the totals, the own VAT first', () => {
      const both = { ownVatAmount: 0.5, thirdPartyVatAmount: 0.5 }
      expect(refusal(() => invoice({ totals: { ...totals, ...both, totalAmount: 1190.5 } }))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'totals.totalAmount' },
      })
      expect(refusal(() => invoice({ totals: { ...totals, ...both } }))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'totals.ownVatAmount' },
      })
    })

    test('whole amounts from zero up are taken, up to the largest of 18 digits a number holds', () => {
      const split = { ...totals, ownVatAmount: 0, thirdPartyVatAmount: 190 }
      expect(invoice({ totals: split }).header.totals).toEqual(split)
      const large = { ...totals, thirdPartyVatAmount: 1e18 - 128 }
      expect(invoice({ totals: large }).header.totals).toEqual(large)
    })

    test('a settlement invoice admits them below zero, but not with decimals nor past 18 digits', () => {
      const below = { ...totals, ownVatAmount: -10, thirdPartyVatAmount: 200 }
      expect(build({ type: 43, items: [settled], totals: below }).header.totals).toEqual(below)
      const least = { ...totals, ownVatAmount: -(1e18 - 128) }
      expect(build({ type: 43, items: [settled], totals: least }).header.totals).toEqual(least)
      for (const amount of [-10.5, -1e18])
        expect(
          refusal(() => build({ type: 43, items: [settled], totals: { ...totals, thirdPartyVatAmount: amount } })),
        ).toEqual({ code: 'INVALID_AMOUNT', details: { field: 'totals.thirdPartyVatAmount' } })
    })

    test('what is taken is what the schema takes', async () => {
      const signed = [
        issue({
          ...base,
          type: 33,
          items: [{ name: 'Plan', unitPrice: 1000 }],
          totals: { ...totals, ownVatAmount: 40, thirdPartyVatAmount: 150 },
        }),
        issue({
          ...base,
          type: 43,
          items: [settled],
          totals: { ...totals, ownVatAmount: -10, thirdPartyVatAmount: 200 },
        }),
      ]
      expect(signed[0].xml).toContain('<IVAProp>40</IVAProp><IVATerc>150</IVATerc>')
      expect(signed[1].xml).toContain('<IVAProp>-10</IVAProp><IVATerc>200</IVATerc>')
      for (const { xml } of signed) expect(await validateAgainstXsd(xml, 'DTE')).toEqual([])
    })
  })

  // Every amount of the totals is a number of 18 digits at most (`MontoType`, `ValorType`).
  test.each(['netAmount', 'exemptAmount', 'vatAmount', 'depositGuarantee', 'totalAmount'] as const)(
    'a %s of more than 18 digits is refused',
    (field) => {
      expect(refusal(() => invoice({ totals: { ...totals, [field]: 1e18 } }))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: `totals.${field}` },
      })
    },
  )

  // `MntBase`, `MntMargenCom` and `CredEC` are a `MontoType` of `Documento`: a whole number of 18 digits from zero up.
  // Totals passed by hand are written as they come, so one the type does not hold would be written and fail the schema.
  test.each(['slaughterBase', 'marginBase', 'constructionCredit'] as const)(
    'a %s that is not a whole number of 18 digits from zero up is refused, after the other amounts',
    (field) => {
      for (const amount of [-1, 0.5, '5', null, NaN, Infinity, BigInt(5), 1e18])
        expect(refusal(() => invoice({ totals: { ...totals, [field]: amount as unknown as number } }))).toEqual({
          code: 'INVALID_AMOUNT',
          details: { field: `totals.${field}` },
        })
      expect(refusal(() => invoice({ totals: { ...totals, thirdPartyVatAmount: 0.5, [field]: 0.5 } }))).toMatchObject({
        details: { field: 'totals.thirdPartyVatAmount' },
      })
    },
  )

  test('the bases are taken up to the largest whole number of 18 digits a number holds, and so is the credit', () => {
    const large = 1e18 - 128
    const based = { ...totals, slaughterBase: large, marginBase: large }
    expect(invoice({ totals: based }).header.totals).toEqual(based)
    // The credit comes off the total, which holds 18 digits too.
    const credited = { netAmount: large, vatRate: 19, vatAmount: 0, constructionCredit: large, totalAmount: 0 }
    expect(invoice({ totals: credited }).header.totals).toEqual(credited)
  })

  // The totals worked out here are held to the same types: a million units at 900,000,000,000 each add up to a net
  // amount of 18 digits and a total of 19.
  test('totals worked out from the lines that reach 19 digits are refused, by the first amount that does', () => {
    const items = [{ name: 'Lote', quantity: 1e6, unitPrice: 9e11 }]
    expect(refusal(() => invoice({ items }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.totalAmount' },
    })
    expect(invoice({ items: [{ name: 'Lote', quantity: 1e5, unitPrice: 9e11 }] }).header.totals.totalAmount).toBe(
      107100000000000000,
    )
  })

  test('a settlement invoice admits a negative total, but not one with decimals', () => {
    const settled = { name: 'Venta liquidada', unitPrice: 1000, settledDocumentType: '33' }
    const commissions = [{ kind: 'commission', description: 'Comisión', netValue: 2000 }] as const
    expect(build({ type: 43, items: [settled], commissions }).header.totals.totalAmount).toBe(-1190)
    expect(refusal(() => build({ type: 43, items: [settled], totals: { ...totals, totalAmount: 1190.5 } }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.totalAmount' },
    })
  })
})

// `TasaIVA` and `TasaImp` are a `PctType` of `SiiTypes_v10.xsd`, a number from 0.01 to 999.99 with two decimals, and
// `Documento` stops its `TasaImp` at 100.00, which `Liquidacion` does not. Totals passed by hand are written as they
// come, so a rate its field does not hold would be written and fail the schema.
describe('the rates the types of the totals admit', () => {
  const totals = { netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 }
  const pisco = { name: 'Pisco', unitPrice: 1000, additionalTaxCodes: [24] }
  const taxed = (rate: unknown, amount: unknown = 315): Totals => ({
    ...totals,
    withholdings: [{ taxCode: 24, rate: rate as number, amount: amount as number }],
    totalAmount: 1505,
  })
  const settled = { name: 'Venta liquidada', unitPrice: 10000, settledDocumentType: '33' }
  const withheld = (rate: number): Totals => ({
    netAmount: 10000,
    vatRate: 19,
    vatAmount: 1900,
    withholdings: [{ taxCode: 15, rate, amount: 1900 }],
    totalAmount: 10000,
  })

  test.each([['19'], ['abc'], [null], [NaN], [Infinity], [-19], [0], [0.004], [0.009], [19.123], [999.994], [1000]])(
    'a VAT rate of %p in totals passed by hand is refused',
    (vatRate) => {
      expect(refusal(() => invoice({ totals: { ...totals, vatRate: vatRate as number } }))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'totals.vatRate' },
      })
    },
  )

  test.each([0.01, 19.5, 999.99])('a VAT rate of %p is one TasaIVA holds, and is written as it comes', (vatRate) => {
    const hand = { netAmount: 100000, vatRate, vatAmount: 19000, totalAmount: 119000 }
    expect(invoice({ totals: hand }).header.totals).toEqual(hand)
  })

  test('totals without a VAT rate carry none', () => {
    const hand = { netAmount: 100000, vatAmount: 19000, totalAmount: 119000 }
    expect(invoice({ totals: hand }).header.totals).toEqual(hand)
  })

  test.each([['31.5'], [null], [NaN], [Infinity], [-1], [0], [0.004], [31.504], [100.01], [150], [1000]])(
    'a rate of %p on a tax of totals passed by hand is refused',
    (rate) => {
      expect(refusal(() => invoice({ items: [pisco], totals: taxed(rate) }))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'totals.withholdings[0].rate' },
      })
    },
  )

  test.each([0.01, 31.5, 100])('a rate of %p is one TasaImp holds, and is written as it comes', (rate) => {
    expect(invoice({ items: [pisco], totals: taxed(rate) }).header.totals.withholdings).toEqual([
      { taxCode: 24, rate, amount: 315 },
    ])
  })

  test('the rate of the second tax of the totals is named by its place, and a tax may come without a rate', () => {
    const items = [{ name: 'Diésel', unitPrice: 1000, additionalTaxCodes: [28, 24] }]
    const taxes = (rate: number) => [
      { taxCode: 28, amount: 60 },
      { taxCode: 24, rate, amount: 315 },
    ]
    const hand = (rate: number) => ({ ...totals, withholdings: taxes(rate), totalAmount: 1565 })
    expect(refusal(() => invoice({ items, totals: hand(-31.5) }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.withholdings[1].rate' },
    })
    expect(invoice({ items, totals: hand(31.5) }).header.totals.withholdings).toEqual(taxes(31.5))
  })

  test('an amount that is not a whole number is refused before a rate its field does not hold', () => {
    expect(refusal(() => invoice({ items: [pisco], totals: taxed(150, 315.5) }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.withholdings[0].amount' },
    })
    expect(refusal(() => invoice({ items: [pisco], totals: { ...taxed(150), vatRate: 0 } }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.vatRate' },
    })
    // The rates come before validation 55, which asks an invoice for its VAT.
    expect(refusal(() => invoice({ totals: { netAmount: 1000, vatRate: 0, totalAmount: 1000 } }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.vatRate' },
    })
  })

  // The table gives code 49, a purchase invoice without withholding, a rate of 0.
  test('code 49 comes without its rate of zero, which TasaImp does not hold', () => {
    const items = [{ name: 'Trigo', unitPrice: 1000, additionalTaxCodes: [49] }]
    const hand = (rate?: number): Totals => ({
      ...totals,
      withholdings: [rate === undefined ? { taxCode: 49, amount: 0 } : { taxCode: 49, rate, amount: 0 }],
    })
    expect(refusal(() => build({ type: 46, items, totals: hand(0) }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.withholdings[0].rate' },
    })
    expect(build({ type: 46, items, totals: hand() }).header.totals.withholdings).toEqual([{ taxCode: 49, amount: 0 }])
  })

  // `Liquidacion` declares its `TasaImp` a `PctType` and no more.
  test.each([150, 999.99])('a settlement invoice takes a rate of %p on a tax of its totals', (rate) => {
    const doc = build({ type: 43, items: [settled], totals: withheld(rate) })
    expect(doc.header.totals.withholdings).toEqual([{ taxCode: 15, rate, amount: 1900 }])
  })

  test.each([0, 1000])('a settlement invoice does not take a rate of %p on a tax of its totals', (rate) => {
    expect(refusal(() => build({ type: 43, items: [settled], totals: withheld(rate) }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: 'totals.withholdings[0].rate' },
    })
  })

  // The bounds are the schema's own: what is taken at each end passes `DTE_v10.xsd`.
  test('the largest rates taken pass the schema', async () => {
    const plan = { name: 'Plan anual', unitPrice: 100000 }
    const most = { netAmount: 100000, vatRate: 999.99, vatAmount: 19000, totalAmount: 119000 }
    const signed = [
      issue({ ...base, type: 33, items: [plan], totals: most }),
      issue({ ...base, type: 33, items: [pisco], totals: taxed(100) }),
      issue({ ...base, type: 43, items: [settled], totals: withheld(999.99) }),
    ]
    expect(signed.map(({ xml }) => /<TasaI(?:VA|mp)>(?:999\.99|100)</.test(xml))).toEqual([true, true, true])
    for (const { xml } of signed) expect(await validateAgainstXsd(xml, 'DTE')).toEqual([])
  })
})

// "Nuevas validaciones a la IECV, DTE y DJ 3327 y 3328", validations 55 to 57: the ones the SII runs on the DTE.
describe('the validations of an invoice and an exempt invoice', () => {
  test('55: an invoice without VAT is refused, worked out from exempt lines or given', () => {
    const refused = { code: 'MISSING_FIELD', details: { field: 'totals.vatAmount' } }
    expect(refusal(() => invoice({ items: [{ name: 'Exento', unitPrice: 1000, exempt: true }] }))).toEqual(refused)
    expect(refusal(() => invoice({ totals: { netAmount: 1000, totalAmount: 1000 } }))).toEqual(refused)
  })

  test('57: an exempt invoice whose lines add up to nothing has no exempt amount, and is refused', () => {
    expect(refusal(() => build({ type: 34, items: [{ name: 'Glosa' }] }))).toEqual({
      code: 'MISSING_FIELD',
      details: { field: 'totals.exemptAmount' },
    })
  })

  test.each([
    ['an exempt amount of zero', { exemptAmount: 0, totalAmount: 0 }, 'exemptAmount'],
    ['a net amount', { exemptAmount: 1000, netAmount: 100, totalAmount: 1100 }, 'netAmount'],
    ['a VAT', { exemptAmount: 1000, vatAmount: 19, totalAmount: 1019 }, 'vatAmount'],
  ] as const)('57: an exempt invoice with %s is refused', (_name, totals, field) => {
    expect(refusal(() => build({ type: 34, items: lines(1), totals }))).toEqual({
      code: 'INVALID_AMOUNT',
      details: { field: `totals.${field}` },
    })
  })

  test('57: a net amount and a VAT of zero are admitted on an exempt invoice', () => {
    const totals = { exemptAmount: 1000, netAmount: 0, vatAmount: 0, totalAmount: 1000 }
    expect(build({ type: 34, items: lines(1), totals }).header.totals).toEqual(totals)
  })
})

// Formato DTE 2.5, fields 124 and 126.
describe('the sums of the totals', () => {
  const mismatch = (field: string, expected: number, actual: number) => ({
    code: 'TOTAL_MISMATCH',
    details: { field, expected, actual },
  })

  test('a total that is not the net amount, the exempt amount and the VAT is refused', () => {
    const totals = { netAmount: 1000, exemptAmount: 500, vatRate: 19, vatAmount: 190, totalAmount: 1690 }
    expect(invoice({ totals }).header.totals).toEqual(totals)
    expect(refusal(() => invoice({ totals: { ...totals, totalAmount: 1700 } }))).toEqual(
      mismatch('totals.totalAmount', 1690, 1700),
    )
  })

  // Formato DTE 2.5, field 124: "Garantía por depósito de envases o embalajes" is one of the amounts added up.
  test('the deposit guarantee is added to the total', () => {
    const totals = { netAmount: 1000, vatRate: 19, vatAmount: 190, depositGuarantee: 300, totalAmount: 1490 }
    expect(invoice({ totals }).header.totals).toEqual(totals)
    expect(refusal(() => invoice({ totals: { ...totals, totalAmount: 1190 } }))).toEqual(
      mismatch('totals.totalAmount', 1490, 1190),
    )
  })

  // Formato DTE 2.5, field 124: "- Crédito empresas constructoras", the one amount that "se resta al IVA general"
  // (field 119). The two bases are "Monto informado" and are in no sum.
  test('the credit of construction companies comes off the total, and the bases move nothing', () => {
    const totals = { netAmount: 10000, vatRate: 19, vatAmount: 1900, constructionCredit: 1235, totalAmount: 10665 }
    expect(invoice({ totals }).header.totals).toEqual(totals)
    expect(refusal(() => invoice({ totals: { ...totals, totalAmount: 11900 } }))).toEqual(
      mismatch('totals.totalAmount', 10665, 11900),
    )
    const based = { netAmount: 10000, vatRate: 19, vatAmount: 1900, slaughterBase: 500, marginBase: 300 }
    expect(invoice({ totals: { ...based, totalAmount: 11900 } }).header.totals.totalAmount).toBe(11900)
    expect(refusal(() => invoice({ totals: { ...based, totalAmount: 12700 } }))).toEqual(
      mismatch('totals.totalAmount', 11900, 12700),
    )
  })

  test('the VAT withheld (code 15) and the commissions come off the total', () => {
    const withheld: Totals = {
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      withholdings: [{ taxCode: 15, rate: 19, amount: 190 }],
      totalAmount: 1000,
    }
    const purchase = (totals: Totals) => build({ type: 46, items: lines(1), totals })
    expect(purchase(withheld).header.totals).toEqual(withheld)
    expect(refusal(() => purchase({ ...withheld, totalAmount: 1190 }))).toEqual(
      mismatch('totals.totalAmount', 1000, 1190),
    )
    const charged: Totals = {
      netAmount: 10000,
      vatRate: 19,
      vatAmount: 1900,
      commissions: { netValue: 1000, exemptValue: 500, vatValue: 190 },
      totalAmount: 10210,
    }
    const settlement = (totals: Totals) =>
      build({ type: 43, items: [{ name: 'Venta', unitPrice: 10000, settledDocumentType: '33' }], totals })
    expect(settlement(charged).header.totals).toEqual(charged)
    expect(refusal(() => settlement({ ...charged, totalAmount: 11900 }))).toEqual(
      mismatch('totals.totalAmount', 10210, 11900),
    )
  })

  // Formato DTE 2.5, field 124: "+ Impuestos Adicionales + Impuestos Específicos + Iva Margen Comercialización + IVA
  // Anticipado ... - IVA Retenido productos (en caso de facturas de compra)".
  test('an additional or a specific tax adds to the total, and a withholding of a purchase comes off it', () => {
    const added: Totals = {
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      withholdings: [
        { taxCode: 24, rate: 31.5, amount: 315 },
        { taxCode: 28, amount: 640 },
      ],
      totalAmount: 2145,
    }
    expect(invoice({ totals: added }).header.totals).toEqual(added)
    expect(refusal(() => invoice({ totals: { ...added, totalAmount: 1505 } }))).toEqual(
      mismatch('totals.totalAmount', 2145, 1505),
    )
    const withheld: Totals = {
      netAmount: 1000,
      vatRate: 19,
      vatAmount: 190,
      withholdings: [{ taxCode: 30, rate: 10, amount: 100 }],
      totalAmount: 1090,
    }
    const purchase = (totals: Totals) => build({ type: 46, items: lines(1), totals })
    expect(purchase(withheld).header.totals).toEqual(withheld)
    expect(refusal(() => purchase({ ...withheld, totalAmount: 1290 }))).toEqual(
      mismatch('totals.totalAmount', 1090, 1290),
    )
  })

  // The format takes the VAT withheld off the total "en caso de facturas de compra": codes 46 and 53, withholdings the
  // table gives a sale, have no side of the sum it states, and neither has a code the table does not describe.
  test.each([46, 53, 16])(
    'with code %i the total is not checked, since its side of the sum is not known',
    (taxCode) => {
      const totals: Totals = {
        netAmount: 1000,
        vatRate: 19,
        vatAmount: 190,
        withholdings: [{ taxCode, rate: 19, amount: 190 }],
        totalAmount: 5,
      }
      expect(invoice({ totals }).header.totals).toEqual(totals)
      // Beside a code whose side is known, too.
      const mixed = { ...totals, withholdings: [{ taxCode: 24, rate: 31.5, amount: 315 }, ...totals.withholdings!] }
      expect(invoice({ totals: mixed }).header.totals).toEqual(mixed)
    },
  )

  test('a period amount that is not the total plus the non-billable amount is refused, on a receipt too', () => {
    const totals = { netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190, nonBillableAmount: 300 }
    expect(invoice({ totals: { ...totals, periodAmount: 1490 } }).header.totals.periodAmount).toBe(1490)
    expect(refusal(() => invoice({ totals: { ...totals, periodAmount: 1190 } }))).toEqual(
      mismatch('totals.periodAmount', 1490, 1190),
    )
    expect(
      refusal(() => receipt({ totals: { netAmount: 2521, vatAmount: 479, totalAmount: 3000, periodAmount: 3500 } })),
    ).toEqual(mismatch('totals.periodAmount', 3000, 3500))
  })

  // The discount is applied to the affected amounts, of which an exempt invoice has none, so the total is worked out
  // below the exempt amount the totals declare.
  test('a global amount discount on an exempt invoice that does not say it applies to exempt amounts is refused', () => {
    const discount = { kind: 'discount', valueType: 'amount', value: 100 } as const
    expect(
      refusal(() => build({ type: 34, items: [{ name: 'Asesoría', unitPrice: 1000 }], globalAdjustments: [discount] })),
    ).toEqual(mismatch('totals.totalAmount', 1000, 881))
    const exempt = { ...discount, exemptIndicator: 1 } as const
    expect(
      build({ type: 34, items: [{ name: 'Asesoría', unitPrice: 1000 }], globalAdjustments: [exempt] }).header.totals,
    ).toMatchObject({ exemptAmount: 900, totalAmount: 900 })
  })
})

describe('what the SII accepts with an objection', () => {
  const settled = { name: 'Venta liquidada', unitPrice: 1000, settledDocumentType: '33' }

  test('a document it does not object to carries no warnings', () => {
    expect(invoice()).not.toHaveProperty('warnings')
    expect(build({ type: 61, items: [{ name: 'Corrige texto' }], references: changes(2) })).not.toHaveProperty(
      'warnings',
    )
  })

  test('10: a settlement invoice whose total is zero', () => {
    const commissions = [{ kind: 'commission', description: 'Comisión', netValue: 1000 }] as const
    const doc = build({ type: 43, items: [settled], commissions })
    expect(doc.header.totals.totalAmount).toBe(0)
    expect(doc.warnings).toEqual([{ validation: 10, field: 'totals.totalAmount' }])
  })

  test('12: a settlement invoice or a purchase invoice whose net amount is zero', () => {
    const warning = [{ validation: 12, field: 'totals.netAmount' }]
    expect(build({ type: 43, items: [{ ...settled, exempt: true }] }).warnings).toEqual(warning)
    expect(build({ type: 46, items: [{ name: 'Exento', unitPrice: 1000, exempt: true }] }).warnings).toEqual(warning)
  })

  test('12 and 56: an invoice that declares a VAT of zero and no net amount', () => {
    const doc = invoice({
      items: [{ name: 'Exento', unitPrice: 1000, exempt: true }],
      totals: { exemptAmount: 1000, vatAmount: 0, totalAmount: 1000 },
    })
    expect(doc.warnings).toEqual([
      { validation: 12, field: 'totals.netAmount' },
      { validation: 56, field: 'totals.netAmount' },
    ])
  })

  test('10 and 12 on a settlement invoice that settles nothing, and they travel to the signed document', () => {
    const signed = issue({ ...base, type: 43, items: [{ ...settled, unitPrice: 0 }] })
    expect(signed.warnings).toEqual([
      { validation: 10, field: 'totals.totalAmount' },
      { validation: 12, field: 'totals.netAmount' },
    ])
    expect(signed.xml).not.toContain('warning')
  })
})

describe('the net amounts indicator of a receipt', () => {
  const indicator = (doc: ReturnType<typeof createDocument>) => doc.header.options.netAmountsIndicator

  test('a receipt (39) issued without pricesIncludeVat says its lines are net, as IndMntNeto 2', () => {
    const doc = receipt()
    expect(indicator(doc)).toBe(2)
    expect(doc.header.totals).toEqual({ netAmount: 3000, vatAmount: 570, totalAmount: 3570 })
    expect(toSiiDocument(doc).Encabezado.IdDoc).toMatchObject({ IndMntNeto: 2 })
  })

  test.each<[string, Partial<DocumentInput>, DocumentType]>([
    ['prices that include VAT', { pricesIncludeVat: true }, 39],
    ['only exempt lines', { items: [{ name: 'Libro', unitPrice: 9000, exemptIndicator: 1 }] }, 39],
    ['an exempt receipt', {}, 41],
  ])('a receipt with %s does not', (_name, extra, type) => {
    expect(indicator(receipt({ type, ...extra }))).toBeUndefined()
  })

  test('an invoice never carries it', () => {
    expect(indicator(invoice())).toBeUndefined()
  })
})

// `TipoImp` and `CodImpAdic` are an `ImpAdicDTEType` of `SiiTypes_v10.xsd`: the 40 codes of the table of Formato DTE
// 2.5 and four more the table does not describe. `calculateTotals` works out the codes of the table; totals passed by
// hand may carry the other four too, and no code the schema does not list.
describe('the tax codes of totals passed by hand', () => {
  const pisco = { name: 'Pisco', unitPrice: 1000, additionalTaxCodes: [24] }
  const taxed = (withholdings: Totals['withholdings'], totalAmount: number): Totals => ({
    netAmount: 1000,
    vatRate: 19,
    vatAmount: 190,
    withholdings,
    totalAmount,
  })

  test('the codes of the table and the four it does not describe are the ones the schema lists', () => {
    const schema = readFileSync(join(__dirname, 'fixtures', 'xsd', 'SiiTypes_v10.xsd'), 'latin1')
    const type = schema.slice(schema.indexOf('name="ImpAdicDTEType"'))
    const listed = [...type.slice(0, type.indexOf('</xs:simpleType>')).matchAll(/<xs:enumeration value="(\d+)"/g)].map(
      ([, code]) => Number(code),
    )
    const known = [...Object.keys(ADDITIONAL_TAXES).map(Number), ...UNDESCRIBED_TAX_CODES]
    expect(UNDESCRIBED_TAX_CODES).toEqual([16, 40, 54, 55])
    expect([...listed].sort((a, b) => a - b)).toEqual([...known].sort((a, b) => a - b))
    expect(listed).toHaveLength(44)
  })

  test('a code of the totals the schema does not list is refused, wherever it comes', () => {
    const unknown = { taxCode: 99, rate: 10, amount: 100 }
    expect(refusal(() => invoice({ items: lines(1), totals: taxed([unknown], 1290) }))).toEqual({
      code: 'INVALID_OPTION',
      details: { field: 'totals.withholdings[0].taxCode', taxCode: 99 },
    })
    const known = { taxCode: 24, rate: 31.5, amount: 315 }
    expect(refusal(() => invoice({ items: [pisco], totals: taxed([known, unknown], 1605) }))).toEqual({
      code: 'INVALID_OPTION',
      details: { field: 'totals.withholdings[1].taxCode', taxCode: 99 },
    })
  })

  test("a line's code the schema does not list is refused, on a line at zero too", () => {
    const sample = { name: 'Muestra', unitPrice: 0, additionalTaxCodes: [24, 99] }
    const totals = taxed([{ taxCode: 24, rate: 31.5, amount: 315 }], 1505)
    expect(refusal(() => invoice({ items: [pisco, sample], totals }))).toEqual({
      code: 'INVALID_OPTION',
      details: { field: 'items[1].additionalTaxCodes', taxCode: 99 },
    })
  })

  // A code is a number here, in the totals and on a line, whoever works the totals out.
  test('a code that is not a number is refused, as it is when the totals are worked out', () => {
    const text = '24' as unknown as number
    expect(
      refusal(() => invoice({ items: lines(1), totals: taxed([{ taxCode: text, rate: 31.5, amount: 315 }], 1505) })),
    ).toEqual({ code: 'INVALID_OPTION', details: { field: 'totals.withholdings[0].taxCode', taxCode: '24' } })
    const line = { ...pisco, additionalTaxCodes: [text] }
    const refused = { code: 'INVALID_OPTION', details: { field: 'items[0].additionalTaxCodes', taxCode: '24' } }
    expect(
      refusal(() => invoice({ items: [line], totals: taxed([{ taxCode: 24, rate: 31.5, amount: 315 }], 1505) })),
    ).toEqual(refused)
    expect(refusal(() => invoice({ items: [line] }))).toEqual(refused)
  })

  test.each(UNDESCRIBED_TAX_CODES)(
    'code %i, which the schema lists and the table does not describe, is taken',
    (taxCode) => {
      const totals = taxed([{ taxCode, rate: 10, amount: 100 }], 5)
      const doc = invoice({ items: [{ ...pisco, additionalTaxCodes: [taxCode] }], totals })
      expect(doc.header.totals).toEqual(totals)
      expect(doc.items[0].additionalTaxCodes).toEqual([taxCode])
      expect(doc).not.toHaveProperty('warnings')
    },
  )
})

// What the SII's sources ask of a document without saying that it is rejected for it: `createDocument` builds the
// document and lists it in `warnings`, by rule and field.
describe('what the sources of the SII ask without making it a rejection', () => {
  const pisco = { name: 'Pisco', unitPrice: 1000, additionalTaxCodes: [24] }
  const wine = { name: 'Vino', unitPrice: 1000, additionalTaxCodes: [25] }
  const consumer = { ...receiver, rut: '66666666-6' }

  // Formato DTE 2.5, field 50: `RUTRecep` "Corresponde al RUT del cliente". The SII's answer 001.003.6571.002: a credit
  // note that cancels a receipt of a buyer whose data could not be had names the issuer itself as its receiver.
  describe('genericReceiver: the RUT of the final consumer on a document that is not a receipt', () => {
    const warning = [{ rule: 'genericReceiver', field: 'receiver.rut' }]

    test('an invoice and a credit note to 66666666-6 are built and say so', () => {
      expect(invoice({ receiver: consumer }).warnings).toEqual(warning)
      const note = build({
        type: 61,
        receiver: consumer,
        items: [{ name: 'Devolución', unitPrice: 1000 }],
        references: [{ documentType: 39, folio: 7, date: '2026-11-01', code: 1 }],
      })
      expect(note.warnings).toEqual(warning)
      expect(note.header.receiver.rut).toBe('66666666-6')
    })

    test('a receipt takes it, given or not', () => {
      expect(receipt()).not.toHaveProperty('warnings')
      expect(receipt({ receiver: consumer })).not.toHaveProperty('warnings')
      expect(receipt({ receiver: consumer }).header.receiver.rut).toBe('66666666-6')
    })
  })

  // Formato DTE 2.5 marks the principal (field 49) 0 on a purchase invoice and the requester (field 66) 0 on a dispatch
  // guide: "Significa que el dato no debe ir en un determinado documento" (page 10). `Documento` declares both, and the
  // SII does not reject a document "por errores de contenido" (page 11), so each is written and told.
  describe('excludedByFormat: a field the format marks 0 on the type, which its schema takes', () => {
    const principalRut = '11111111-1'
    const requesterRut = '10000004-0'
    const purchase = (extra: Partial<DocumentInput> = {}) =>
      build({ type: 46, items: [{ name: 'Chatarra de fierro', unitPrice: 1000 }], ...extra })
    const guide = (extra: Partial<DocumentInput> = {}) =>
      build({
        type: 52,
        items: [{ name: 'Cajón de manzanas', quantity: 10, unitPrice: 8000 }],
        options: { transferType: 1 },
        ...extra,
      })

    test('a purchase invoice with a principal and a dispatch guide with a requester are built and say so', () => {
      const bought = purchase({ principalRut })
      expect(bought.header.principalRut).toBe(principalRut)
      expect(bought.warnings).toEqual([{ rule: 'excludedByFormat', field: 'principalRut' }])
      const moved = guide({ requesterRut })
      expect(moved.header.requesterRut).toBe(requesterRut)
      expect(moved.warnings).toEqual([{ rule: 'excludedByFormat', field: 'requesterRut' }])
    })

    test('the field the format gives the type says nothing, nor does a document without the excluded one', () => {
      expect(purchase({ requesterRut })).not.toHaveProperty('warnings')
      expect(guide({ principalRut })).not.toHaveProperty('warnings')
      expect(purchase()).not.toHaveProperty('warnings')
      expect(guide()).not.toHaveProperty('warnings')
    })

    test('it comes after the generic receiver and before the taxes and the totals given by hand', () => {
      const bought = purchase({
        receiver: consumer,
        principalRut,
        references: [{ documentType: 33, folio: 5, date: '2026-11-01', global: true }],
        totals: { netAmount: 900, vatRate: 19, vatAmount: 171, totalAmount: 1071 },
      })
      expect(bought.warnings).toEqual([
        { rule: 'globalReferenceFolio', field: 'references[0].folio' },
        { rule: 'genericReceiver', field: 'receiver.rut' },
        { rule: 'excludedByFormat', field: 'principalRut' },
        { rule: 'amountFromLines', field: 'totals.netAmount' },
      ])
      const moved = guide({
        receiver: consumer,
        requesterRut,
        items: [{ name: 'Pallet', quantity: 2, unit: 'UN', amount: 0 }],
        options: { transferType: 5 },
      })
      expect(moved.warnings).toEqual([
        { rule: 'internalTransferReceiver', field: 'receiver.rut' },
        { rule: 'genericReceiver', field: 'receiver.rut' },
        { rule: 'excludedByFormat', field: 'requesterRut' },
      ])
    })

    // Fields 109 and 110: the base of the slaughter of meat and the base of the margins of trade are 0 on an exempt
    // invoice and a purchase invoice, two of the types of `Documento`, which declares both.
    test('the bases on an exempt invoice or a purchase invoice are written and told, where they were given', () => {
      const bought = purchase({ principalRut, slaughterBase: 500, marginBase: 300 })
      expect(bought.header.totals).toMatchObject({ slaughterBase: 500, marginBase: 300 })
      expect(bought.warnings).toEqual([
        { rule: 'excludedByFormat', field: 'principalRut' },
        { rule: 'excludedByFormat', field: 'slaughterBase' },
        { rule: 'excludedByFormat', field: 'marginBase' },
      ])
      const exempt = build({
        type: 34,
        items: [{ name: 'Asesoría', unitPrice: 1000, exempt: true }],
        totals: { exemptAmount: 1000, marginBase: 300, totalAmount: 1000 },
      })
      expect(exempt.warnings).toEqual([{ rule: 'excludedByFormat', field: 'totals.marginBase' }])
    })

    test('the bases on the types the format gives them, and a base of zero, say nothing', () => {
      expect(guide({ slaughterBase: 500, marginBase: 300 })).not.toHaveProperty('warnings')
      expect(invoice({ slaughterBase: 500, marginBase: 300 })).not.toHaveProperty('warnings')
      expect(purchase({ slaughterBase: 0, marginBase: 0 })).not.toHaveProperty('warnings')
    })
  })

  // Res. Ex. SII N° 44 of 2025, resolutivo 1°: a sale above 135 UF to whoever is not a VAT taxpayer is documented with a
  // receipt that names who pays, "sus nombres y apellidos, RUT, forma de pago"; resolutivo 4° has article 97 N° 10 of
  // the Código Tributario punish what is not done, and neither it nor Formato Boletas Electrónicas 4.2 (fields 10 and
  // 18 of the header) says that the SII rejects the receipt. Resolutivo 3° fixes the threshold of a year by the UF of
  // December 31 of the year before, and resolutivo 5° starts on the sales documented from September 1, 2025.
  describe('receiptAboveThreshold: a receipt above 135 UF without its payment medium or the RUT of its buyer', () => {
    // The UF of 2024-12-31: the resolution gives its 135 as $ 5.186.253,15, the threshold of 2025.
    const ufValue = 38416.69
    const sale = (total: number, extra: Partial<DocumentInput> = {}) =>
      receipt({ items: [{ name: 'Televisor', unitPrice: total }], pricesIncludeVat: true, ufValue, ...extra })
    const told = (...fields: readonly string[]) => fields.map((field) => ({ rule: 'receiptAboveThreshold', field }))
    const buyer = { rut: receiver.rut, businessName: 'Ana Rojas' }

    test('a peso above the threshold, with no payment medium and to the final consumer, is built and says both', () => {
      const doc = sale(5186254)
      expect(doc.header.totals.totalAmount).toBe(5186254)
      expect(doc.header.receiver.rut).toBe('66666666-6')
      expect(doc.warnings).toEqual(told('options.paymentMedium', 'receiver.rut'))
    })

    test('at the threshold and below it nothing is told', () => {
      expect(sale(5186253)).not.toHaveProperty('warnings')
      expect(sale(1000)).not.toHaveProperty('warnings')
    })

    test('a threshold that is a whole number is not exceeded by a total that is the same', () => {
      expect(sale(5400000, { ufValue: 40000 })).not.toHaveProperty('warnings')
      expect(sale(5400001, { ufValue: 40000 }).warnings).toEqual(told('options.paymentMedium', 'receiver.rut'))
    })

    test('each that is given is not told', () => {
      expect(sale(9000000, { options: { paymentMedium: '3' }, receiver: buyer })).not.toHaveProperty('warnings')
      expect(sale(9000000, { options: { paymentMedium: ' 01' } }).warnings).toEqual(told('receiver.rut'))
      expect(sale(9000000, { receiver: buyer }).warnings).toEqual(told('options.paymentMedium'))
    })

    test('the bounds of the value of the UF hold the threshold where a UF puts it', () => {
      // 135 × 999 999.99 is 134 999 998.65.
      expect(sale(134999998, { ufValue: 999999.99 })).not.toHaveProperty('warnings')
      expect(sale(134999999, { ufValue: 999999.99 }).warnings).toEqual(told('options.paymentMedium', 'receiver.rut'))
      expect(sale(1350000, { ufValue: 10000 })).not.toHaveProperty('warnings')
      expect(sale(1350001, { ufValue: 10000 }).warnings).toEqual(told('options.paymentMedium', 'receiver.rut'))
    })

    test('they come before what totals given by hand are told, the other kind a receipt can carry', () => {
      const byHand = sale(6000000, { totals: { netAmount: 5000000, vatAmount: 1000000, totalAmount: 6000000 } })
      expect(byHand.warnings).toEqual([
        ...told('options.paymentMedium', 'receiver.rut'),
        { rule: 'amountFromLines', field: 'totals.netAmount' },
        { rule: 'vatFromNet', field: 'totals.vatAmount' },
      ])
    })

    test('the RUT of the final consumer given as the receiver is told, with its name', () => {
      const consumerNamed = { ...consumer, businessName: 'Ana Rojas' }
      expect(sale(9000000, { options: { paymentMedium: '2' }, receiver: consumerNamed }).warnings).toEqual(
        told('receiver.rut'),
      )
    })

    test('an exempt receipt (41) and totals given by hand are held by their total', () => {
      const exempt = build({
        type: 41,
        receiver: undefined,
        items: [{ name: 'Matrícula', unitPrice: 6000000 }],
        ufValue,
      })
      expect(exempt.warnings).toEqual(told('options.paymentMedium', 'receiver.rut'))
      const byHand = sale(6000000, { totals: { netAmount: 5042017, vatAmount: 957983, totalAmount: 6000000 } })
      expect(byHand.warnings).toEqual(told('options.paymentMedium', 'receiver.rut'))
    })

    test('without the value of the UF nothing about the threshold is told', () => {
      expect(sale(90000000, { ufValue: undefined })).not.toHaveProperty('warnings')
    })

    test('a receipt dated before September 1, 2025, when the resolution starts, is not held to it', () => {
      expect(sale(9000000, { issueDate: '2025-08-31' })).not.toHaveProperty('warnings')
      expect(sale(9000000, { issueDate: '2025-09-01' }).warnings).toEqual(told('options.paymentMedium', 'receiver.rut'))
    })
  })

  // The SII's "Instructivo sobre validaciones de DTE" (June 2026), page 6: "Si la tasa de impuesto informada en totales
  // no corresponde a la que está en las tablas". Formato DTE 2.5, field 116: `TasaImp` "Según las tasa válida al
  // momento de la transacción", which is why the caller's rate takes the place of the table's.
  describe("taxRate: a rate that is not the table's", () => {
    test("a rate given for a code the lines carry, when it is not the table's", () => {
      const doc = invoice({ items: [pisco], additionalTaxes: [{ taxCode: 24, rate: 20.5 }] })
      expect(doc.header.totals.withholdings).toEqual([{ taxCode: 24, rate: 20.5, amount: 205 }])
      expect(doc.warnings).toEqual([{ rule: 'taxRate', field: 'additionalTaxes[0].rate' }])
      const second = invoice({
        items: [pisco, wine],
        additionalTaxes: [{ taxCode: 24 }, { taxCode: 25, rate: 31.5 }],
      })
      expect(second.warnings).toEqual([{ rule: 'taxRate', field: 'additionalTaxes[1].rate' }])
    })

    test("the table's own rate, given or not, says nothing", () => {
      expect(invoice({ items: [pisco] })).not.toHaveProperty('warnings')
      expect(invoice({ items: [pisco], additionalTaxes: [{ taxCode: 24, rate: 31.5 }] })).not.toHaveProperty('warnings')
      expect(invoice({ items: [pisco], additionalTaxes: [{ taxCode: 24, rate: 31.504 }] })).not.toHaveProperty(
        'warnings',
      )
    })

    test('a rate of totals passed by hand, by its place in them', () => {
      const totals = (rate: number, amount: number): Totals => ({
        netAmount: 2000,
        vatRate: 19,
        vatAmount: 380,
        withholdings: [
          { taxCode: 25, rate: 20.5, amount: 205 },
          { taxCode: 24, rate, amount },
        ],
        totalAmount: 2585 + amount,
      })
      expect(invoice({ items: [wine, pisco], totals: totals(20.5, 205) }).warnings).toEqual([
        { rule: 'taxRate', field: 'totals.withholdings[1].rate' },
      ])
      expect(invoice({ items: [wine, pisco], totals: totals(31.5, 315) })).not.toHaveProperty('warnings')
      expect(invoice({ items: [wine, pisco], totals: totals(31.51, 315) }).warnings).toEqual([
        { rule: 'taxRate', field: 'totals.withholdings[1].rate' },
      ])
    })

    // A specific tax has no rate in the table, and neither have four codes the schema lists alone.
    test('a code the table gives no rate is held to none', () => {
      const diesel = { name: 'Diésel', unitPrice: 1000, additionalTaxCodes: [28] }
      const doc = invoice({ items: [diesel], additionalTaxes: [{ taxCode: 28, rate: 1.5, amount: 640 }] })
      expect(doc.header.totals.withholdings).toEqual([{ taxCode: 28, rate: 1.5, amount: 640 }])
      expect(doc).not.toHaveProperty('warnings')
    })

    // The table gives code 49, a purchase invoice without withholding, a rate of 0, which `TasaImp` cannot hold: the
    // rate it is written with is never the table's.
    test('code 49, whose rate in the table no document can write, is held to none', () => {
      const beans = { name: 'Porotos', unitPrice: 1000, additionalTaxCodes: [49] }
      const doc = build({
        type: 46,
        withholdVat: false,
        items: [beans],
        additionalTaxes: [{ taxCode: 49, rate: 19, amount: 190 }],
      })
      expect(doc.header.totals.withholdings).toEqual([{ taxCode: 49, rate: 19, amount: 190 }])
      expect(doc).not.toHaveProperty('warnings')
    })
  })

  // Formato DTE 2.5, field 117: `MontoImp` is "Tasa * (Suma de líneas de detalle con código de Impuesto adicional o
  // retención), excepto Diesel, Gasolina, margen de comercialización e 'Iva anticipado faenamiento carne'". The SII's
  // instructions on validations, page 6: it "debe cuadrar con lo informado en Encabezado (se considera tolerancia)",
  // a tolerance they do not state. An amount is told when it is a whole peso or more away, which no rounding gives.
  describe('taxAmount: the amount given of a tax that is not its rate by its lines', () => {
    const odd = { ...pisco, unitPrice: 1001 }
    const byHand = (amount: number, extra: Partial<Totals> = {}): Totals => ({
      netAmount: 1001,
      vatRate: 19,
      vatAmount: 190,
      withholdings: [{ taxCode: 24, rate: 31.5, amount }],
      totalAmount: 1191 + amount,
      ...extra,
    })
    const warning = [{ rule: 'taxAmount', field: 'totals.withholdings[0].amount' }]

    // 31.5 % of 1001 is 315.315.
    test.each([
      [314, true],
      [315, false],
      [316, false],
      [317, true],
    ])('an amount of %i for 31.5 %% of 1001', (amount, told) => {
      const doc = invoice({ items: [odd], totals: byHand(amount) })
      if (told) expect(doc.warnings).toEqual(warning)
      else expect(doc).not.toHaveProperty('warnings')
    })

    // Field 117 b: "Tasa * Monto base faenamiento para Iva anticipado faenamiento carne".
    test('the advance VAT on the slaughter of meat is held to its rate by the slaughter base', () => {
      const slaughter = { name: 'Servicio de faenamiento', unitPrice: 1000, additionalTaxCodes: [17] }
      const byBase = (amount: number, slaughterBase?: number): Totals => ({
        netAmount: 1000,
        ...(slaughterBase === undefined ? {} : { slaughterBase }),
        vatRate: 19,
        vatAmount: 190,
        withholdings: [{ taxCode: 17, rate: 5, amount }],
        totalAmount: 1190 + amount,
      })
      // 5 % of 2010 is 100.5.
      expect(invoice({ items: [slaughter], totals: byBase(100, 2010) })).not.toHaveProperty('warnings')
      expect(invoice({ items: [slaughter], totals: byBase(101, 2010) })).not.toHaveProperty('warnings')
      expect(invoice({ items: [slaughter], totals: byBase(99, 2010) }).warnings).toEqual(warning)
      expect(invoice({ items: [slaughter], totals: byBase(102, 2010) }).warnings).toEqual(warning)
      // Without the base nothing gives its amount, and it is held to nothing.
      expect(invoice({ items: [slaughter], totals: byBase(99) })).not.toHaveProperty('warnings')
      const given = invoice({ items: [slaughter], slaughterBase: 2010, additionalTaxes: [{ taxCode: 17, amount: 99 }] })
      expect(given.warnings).toEqual([{ rule: 'taxAmount', field: 'additionalTaxes[0].amount' }])
      const worked = invoice({ items: [slaughter], slaughterBase: 2010 })
      expect(worked.header.totals.withholdings).toEqual([{ taxCode: 17, rate: 5, amount: 101 }])
      expect(worked).not.toHaveProperty('warnings')
    })

    test('by the rate it is written with, and its entries together, told at the first', () => {
      const slaughter = { name: 'Servicio de faenamiento', unitPrice: 1000, additionalTaxCodes: [17] }
      const byBase = (withholdings: Totals['withholdings']): Totals => ({
        netAmount: 1000,
        slaughterBase: 2010,
        vatRate: 19,
        vatAmount: 190,
        withholdings,
        totalAmount: 1190 + (withholdings ?? []).reduce((sum, { amount }) => sum + amount, 0),
      })
      const rate = { rule: 'taxRate', field: 'totals.withholdings[0].rate' }
      // 4.5 % of 2010 is 90.45.
      expect(
        invoice({ items: [slaughter], totals: byBase([{ taxCode: 17, rate: 4.5, amount: 90 }]) }).warnings,
      ).toEqual([rate])
      expect(
        invoice({ items: [slaughter], totals: byBase([{ taxCode: 17, rate: 4.5, amount: 92 }]) }).warnings,
      ).toEqual([rate, warning[0]])
      const twice = (second: number, secondRate = 5) =>
        invoice({
          items: [slaughter],
          totals: byBase([
            { taxCode: 17, rate: 5, amount: 50 },
            { taxCode: 17, rate: secondRate, amount: second },
          ]),
        }).warnings
      expect(twice(50)).toBeUndefined()
      expect(twice(52)).toEqual(warning)
      // Another code beside the base is held to its lines: 31.5 % of 1000 is 315.
      const beside = byBase([{ taxCode: 24, rate: 31.5, amount: 315 }])
      expect(invoice({ items: [pisco], totals: beside })).not.toHaveProperty('warnings')
      // Entries of one code that bring different rates are held to nothing.
      expect(twice(40, 4)).toEqual([{ rule: 'taxRate', field: 'totals.withholdings[1].rate' }])
    })

    test('an amount given beside totals worked out, by its place in additionalTaxes', () => {
      const doc = invoice({
        items: [wine, pisco],
        additionalTaxes: [{ taxCode: 25 }, { taxCode: 24, amount: 300 }],
      })
      expect(doc.header.totals.withholdings).toEqual([
        { taxCode: 25, rate: 20.5, amount: 205 },
        { taxCode: 24, rate: 31.5, amount: 300 },
      ])
      expect(doc.warnings).toEqual([{ rule: 'taxAmount', field: 'additionalTaxes[1].amount' }])
      expect(invoice({ items: [pisco], additionalTaxes: [{ taxCode: 24, amount: 315 }] })).not.toHaveProperty(
        'warnings',
      )
    })

    // The whole VAT withheld is worked out here, with nothing of the caller's: an exempt line that carries its code
    // adds nothing to it, and there is no field of the caller's to name.
    test('the withholding of the whole VAT, worked out here, is held to nothing', () => {
      const doc = build({
        type: 46,
        items: [
          { name: 'Chatarra', unitPrice: 1000, additionalTaxCodes: [15] },
          { name: 'Flete exento', unitPrice: 500, exempt: true, additionalTaxCodes: [15] },
        ],
      })
      expect(doc.header.totals.withholdings).toEqual([{ taxCode: 15, rate: 19, amount: 190 }])
      expect(doc).not.toHaveProperty('warnings')
    })

    // A share worked out line by line is each line's share cut off or rounded up: 31.5 % of 100 is 31.5, so three
    // lines add up to anything from 93 to 96, and their sum at once is 94.5. The SII's "Instructivo sobre validaciones
    // de DTE" (June 2026, page 5) announces the amount of a tax by line, "Tasa* valor de línea de detalle".
    test.each([
      [92, true],
      [93, false],
      [94, false],
      [96, false],
      [97, true],
    ])('an amount of %i for 31.5 %% of three lines of 100, which add up to 93 to 96 line by line', (amount, told) => {
      const items = Array.from({ length: 3 }, () => ({ ...pisco, unitPrice: 100 }))
      const totals = byHand(amount, { netAmount: 300, vatAmount: 57, totalAmount: 357 + amount })
      const doc = invoice({ items, totals })
      if (told) expect(doc.warnings).toEqual(warning)
      else expect(doc).not.toHaveProperty('warnings')
    })

    // 31.5 % of 1000 is 315 on every line: no rounding of it gives another amount than 18900.
    test.each([
      [18899, true],
      [18900, false],
      [18901, true],
    ])('an amount of %i for 31.5 %% of sixty lines of 1000, whose share is whole', (amount, told) => {
      const items = Array.from({ length: 60 }, () => pisco)
      const totals = byHand(amount, { netAmount: 60000, vatAmount: 11400, totalAmount: 71400 + amount })
      const doc = invoice({ items, totals })
      if (told) expect(doc.warnings).toEqual(warning)
      else expect(doc).not.toHaveProperty('warnings')
    })

    test('a line at zero that carries the code leaves nothing to round', () => {
      const items = [pisco, { ...pisco, unitPrice: 0 }, { ...pisco, unitPrice: 0 }]
      const totals = (amount: number) => byHand(amount, { netAmount: 1000, totalAmount: 1190 + amount })
      expect(invoice({ items, totals: totals(315) })).not.toHaveProperty('warnings')
      expect(invoice({ items, totals: totals(316) }).warnings).toEqual(warning)
      expect(invoice({ items, totals: totals(314) }).warnings).toEqual(warning)
    })

    test('a withholding of a purchase invoice given by hand is held to its lines too', () => {
      const items = Array.from({ length: 3 }, () => ({ name: 'Chatarra', unitPrice: 1000, additionalTaxCodes: [15] }))
      const totals = (amount: number): Totals => ({
        netAmount: 3000,
        vatRate: 19,
        vatAmount: 570,
        withholdings: [{ taxCode: 15, rate: 19, amount }],
        totalAmount: 3570 - amount,
      })
      expect(build({ type: 46, items, totals: totals(570) })).not.toHaveProperty('warnings')
      expect(build({ type: 46, items, totals: totals(572) }).warnings).toEqual(warning)
    })

    // The entries of one code are added up: together they are the tax of its lines. 31.5 % of 1001 is 315.315.
    test('a code the totals carry twice is held to its lines by the sum of its entries, at the first of them', () => {
      const twice = (first: number, second: number, rate = 31.5): Totals => ({
        ...byHand(0),
        withholdings: [
          { taxCode: 24, rate: 31.5, amount: first },
          { taxCode: 24, rate, amount: second },
        ],
        totalAmount: 1191 + first + second,
      })
      expect(invoice({ items: [odd], totals: twice(115, 200) })).not.toHaveProperty('warnings')
      expect(invoice({ items: [odd], totals: twice(116, 200) })).not.toHaveProperty('warnings')
      expect(invoice({ items: [odd], totals: twice(117, 200) }).warnings).toEqual(warning)
      expect(invoice({ items: [odd], totals: twice(5000, 5000) }).warnings).toEqual(warning)
      // With two rates there is no saying which share of the lines each entry is of.
      expect(invoice({ items: [odd], totals: twice(5000, 5000, 20.5) }).warnings).toEqual([
        { rule: 'taxRate', field: 'totals.withholdings[1].rate' },
      ])
    })

    test('a code no line carries has no lines to be held to', () => {
      const plain = { name: 'Servicio', unitPrice: 1001 }
      expect(invoice({ items: [plain], totals: byHand(5) })).not.toHaveProperty('warnings')
    })

    test('a specific tax, with a rate or without one, is not worked out from its lines', () => {
      const diesel = { name: 'Diésel', unitPrice: 1001, additionalTaxCodes: [28] }
      const totals = (rate: number | undefined): Totals => ({
        ...byHand(640),
        withholdings: [rate === undefined ? { taxCode: 28, amount: 640 } : { taxCode: 28, rate, amount: 640 }],
      })
      expect(invoice({ items: [diesel], totals: totals(1.5) })).not.toHaveProperty('warnings')
      expect(invoice({ items: [diesel], totals: totals(undefined) })).not.toHaveProperty('warnings')
    })

    // Codes 51 and 52 are charged by volume (1,93 UTM/KM3 and 1,40 UTM/M3), and the same instructions leave the fuels
    // out of the rate by the line ("excepto combustibles"), which they name as 28, 35, 51 and 52.
    test.each([51, 52])('code %i, a specific tax on gas, is not worked out from its lines either', (taxCode) => {
      const gas = { name: 'Gas', unitPrice: 1001, additionalTaxCodes: [taxCode] }
      const totals: Totals = { ...byHand(500), withholdings: [{ taxCode, rate: 1.93, amount: 500 }] }
      expect(invoice({ items: [gas], totals })).not.toHaveProperty('warnings')
      const worked = invoice({ items: [gas], additionalTaxes: [{ taxCode, rate: 1.93, amount: 500 }] })
      expect(worked.header.totals.withholdings).toEqual([{ taxCode, rate: 1.93, amount: 500 }])
      expect(worked).not.toHaveProperty('warnings')
    })

    // Field 117 leaves out of its rule the VAT on a margin (14, 50) and the advance VAT on slaughter (17), over a base
    // of its own, besides the specific taxes: a rate is given with their amount, and it is not the rate of the lines.
    test('the VAT on a margin, with its rate, is not held to its lines either', () => {
      const cigars = { name: 'Puros', unitPrice: 1001, additionalTaxCodes: [14] }
      const totals: Totals = { ...byHand(50), withholdings: [{ taxCode: 14, rate: 19, amount: 50 }] }
      expect(invoice({ items: [cigars], totals })).not.toHaveProperty('warnings')
    })

    // Section D of the format: a global discount or surcharge changes the base of a tax, and it does not say how.
    test('beside a global discount or surcharge on its lines the base of a tax is not known, and nothing is told', () => {
      const discount = { kind: 'discount', valueType: 'percent', value: 10 } as const
      const totals = byHand(5, { netAmount: 901, vatAmount: 171, totalAmount: 1077 })
      expect(invoice({ items: [odd], globalAdjustments: [discount], totals })).not.toHaveProperty('warnings')
    })

    // An adjustment applies to the lines subject to VAT, to the exempt ones (`IndExeDR` 1) or to the non-billable ones
    // (2): one that applies to none of the lines of a tax leaves its base as the lines give it.
    test.each([1, 2] as const)(
      'a global discount with IndExeDR %i leaves the base of a tax on lines subject to VAT',
      (exemptIndicator) => {
        const items = [odd, { name: 'Otro', unitPrice: 500, exemptIndicator }]
        const discount = { kind: 'discount', valueType: 'percent', value: 10, exemptIndicator } as const
        const given = invoice({
          items,
          globalAdjustments: [discount],
          additionalTaxes: [{ taxCode: 24, amount: 5 }],
        })
        expect(given.warnings).toEqual([{ rule: 'taxAmount', field: 'additionalTaxes[0].amount' }])
        const right = invoice({ items, globalAdjustments: [discount], additionalTaxes: [{ taxCode: 24, amount: 315 }] })
        expect(right).not.toHaveProperty('warnings')
      },
    )

    test('a global discount on the exempt lines changes the base of a tax an exempt line carries', () => {
      const exempt = { ...odd, exemptIndicator: 1 } as const
      const discount = { kind: 'discount', valueType: 'percent', value: 10, exemptIndicator: 1 } as const
      const doc = invoice({
        items: [{ name: 'Plan', unitPrice: 1000 }, exempt],
        globalAdjustments: [discount],
        additionalTaxes: [{ taxCode: 24, amount: 5 }],
      })
      expect(doc.header.totals.withholdings).toEqual([{ taxCode: 24, rate: 31.5, amount: 5 }])
      expect(doc).not.toHaveProperty('warnings')
    })

    // `MntBruto`: the lines carry their VAT, so their sum is not the base of a tax.
    test('with prices that include VAT the lines are not the base of a tax, and nothing is told', () => {
      const gross = { ...pisco, unitPrice: 1191 }
      const totals = byHand(5, { totalAmount: 1196 })
      expect(invoice({ items: [gross], pricesIncludeVat: true, totals })).not.toHaveProperty('warnings')
    })
  })

  // Formato DTE 2.5, fields 107 and 108: the net amount is the "Suma de valores total de ítems afectos" with the global
  // discounts and surcharges, over 1 plus the VAT rate with `MntBruto`, and the exempt amount the sum of the exempt
  // ones. Totals passed by hand are the caller's: what is not what the lines add up to is told, not refused.
  describe('amountFromLines: a net or an exempt amount passed by hand that is not the one of the lines', () => {
    test('a net amount that is not the sum of the lines subject to VAT', () => {
      const totals = { netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 }
      expect(invoice({ totals }).warnings).toEqual([{ rule: 'amountFromLines', field: 'totals.netAmount' }])
      const right = { netAmount: 100000, vatRate: 19, vatAmount: 19000, totalAmount: 119000 }
      expect(invoice({ totals: right })).not.toHaveProperty('warnings')
      // The lines are whole pesos: a peso away is no rounding of their sum.
      const peso = { netAmount: 100001, vatRate: 19, vatAmount: 19000, totalAmount: 119001 }
      expect(invoice({ totals: peso }).warnings).toEqual([{ rule: 'amountFromLines', field: 'totals.netAmount' }])
    })

    test('an exempt amount that is not the sum of the exempt lines, on an exempt invoice', () => {
      const items = [{ name: 'Asesoría', unitPrice: 1000 }]
      const doc = build({ type: 34, items, totals: { exemptAmount: 900, totalAmount: 900 } })
      expect(doc.warnings).toEqual([{ rule: 'amountFromLines', field: 'totals.exemptAmount' }])
      expect(build({ type: 34, items, totals: { exemptAmount: 1000, totalAmount: 1000 } })).not.toHaveProperty(
        'warnings',
      )
      expect(build({ type: 34, items, totals: { exemptAmount: 999, totalAmount: 999 } }).warnings).toEqual([
        { rule: 'amountFromLines', field: 'totals.exemptAmount' },
      ])
    })

    // `Exportaciones` has its own totals, in the currency of the sale and with decimals: they are not held to this.
    test('the totals of an export document are not held to its lines here', () => {
      const totals = { exemptAmount: 100, totalAmount: 100 }
      const doc = createDocument(exportInput(5, { exchangeRate: 950, totals }))
      expect(doc.header.totals).toMatchObject(totals)
      expect(doc).not.toHaveProperty('warnings')
    })

    test('the global discounts and surcharges are in what the lines add up to', () => {
      const discount = { kind: 'discount', valueType: 'percent', value: 10 } as const
      const totals = { netAmount: 90000, vatRate: 19, vatAmount: 17100, totalAmount: 107100 }
      expect(invoice({ globalAdjustments: [discount], totals })).not.toHaveProperty('warnings')
      const before = { netAmount: 100000, vatRate: 19, vatAmount: 19000, totalAmount: 119000 }
      expect(invoice({ globalAdjustments: [discount], totals: before }).warnings).toEqual([
        { rule: 'amountFromLines', field: 'totals.netAmount' },
      ])
    })

    // Section D of the format does not say how the share of a discount or surcharge is rounded: 9.2 % of 375 is 34.5,
    // which is 35 here and 34 cut off, so the net amount is 340 or 341, and no other.
    test.each([
      [339, true],
      [340, false],
      [341, false],
      [342, true],
    ])('a net amount of %i after a discount of 9.2 %% on 375, which leaves 340 or 341', (netAmount, told) => {
      const discount = { kind: 'discount', valueType: 'percent', value: 9.2 } as const
      const totals = { netAmount, vatRate: 19, vatAmount: 65, totalAmount: netAmount + 65 }
      const doc = invoice({ items: [{ name: 'Plan', unitPrice: 375 }], globalAdjustments: [discount], totals })
      if (told) expect(doc.warnings).toEqual([{ rule: 'amountFromLines', field: 'totals.netAmount' }])
      else expect(doc).not.toHaveProperty('warnings')
    })

    // The same share added: 34 cut off and 35 rounded up, so the net amount is 409 or 410, and no other.
    test.each([
      [408, true],
      [409, false],
      [410, false],
      [411, true],
    ])('a net amount of %i after a surcharge of 9.2 %% on 375, which leaves 409 or 410', (netAmount, told) => {
      const surcharge = { kind: 'surcharge', valueType: 'percent', value: 9.2 } as const
      const totals = { netAmount, vatRate: 19, vatAmount: 78, totalAmount: netAmount + 78 }
      const doc = invoice({ items: [{ name: 'Plan', unitPrice: 375 }], globalAdjustments: [surcharge], totals })
      if (told) expect(doc.warnings).toEqual([{ rule: 'amountFromLines', field: 'totals.netAmount' }])
      else expect(doc).not.toHaveProperty('warnings')
    })

    const plan = [{ name: 'Plan', unitPrice: 1000 }]
    const netTold = [{ rule: 'amountFromLines', field: 'totals.netAmount' }]
    const after = (globalAdjustments: DocumentInput['globalAdjustments'], netAmount: number, vatAmount = 171) =>
      invoice({
        items: plan,
        globalAdjustments,
        totals: { netAmount, vatRate: 19, vatAmount, totalAmount: netAmount + vatAmount },
      })

    test.each([
      ['percent', 10],
      ['amount', 100],
    ] as const)('a discount in %s whose share is whole leaves one amount', (valueType, value) => {
      const discount = [{ kind: 'discount', valueType, value }] as const
      expect(after(discount, 900)).not.toHaveProperty('warnings')
      expect(after(discount, 899).warnings).toEqual(netTold)
      expect(after(discount, 901).warnings).toEqual(netTold)
    })

    // A discount of 100.5 pesos takes off 100 or 101.
    test('a discount in pesos with cents leaves its amount either way', () => {
      const discount = [{ kind: 'discount', valueType: 'amount', value: 100.5 }] as const
      expect(after(discount, 899)).not.toHaveProperty('warnings')
      expect(after(discount, 900)).not.toHaveProperty('warnings')
      expect(after(discount, 898).warnings).toEqual(netTold)
      expect(after(discount, 901).warnings).toEqual(netTold)
    })

    // Each applies in its turn to what the ones before it left: 10.05 % off 1000 leaves 899 or 900, and 50 % more on
    // those is 1348 to 1350.
    test('a surcharge after a discount is taken of each amount the discount may leave', () => {
      const both = [
        { kind: 'discount', valueType: 'percent', value: 10.05 },
        { kind: 'surcharge', valueType: 'percent', value: 50 },
      ] as const
      expect(after(both, 1348, 256)).not.toHaveProperty('warnings')
      expect(after(both, 1350, 256)).not.toHaveProperty('warnings')
      expect(after(both, 1347, 256).warnings).toEqual(netTold)
      expect(after(both, 1351, 257).warnings).toEqual(netTold)
    })

    // 100.5 pesos off 1101 leave 1000 or 1001; 200 % off those leave -1000 or -1001, the more the less; and 5000
    // more, 4000 or 3999.
    test('a discount above 100 % leaves the less the more it is taken of', () => {
      const three = [
        { kind: 'discount', valueType: 'amount', value: 100.5 },
        { kind: 'discount', valueType: 'percent', value: 200 },
        { kind: 'surcharge', valueType: 'amount', value: 5000 },
      ] as const
      const doc = (netAmount: number) =>
        invoice({
          items: [{ name: 'Plan', unitPrice: 1101 }],
          globalAdjustments: [...three],
          totals: { netAmount, vatRate: 19, vatAmount: 760, totalAmount: netAmount + 760 },
        })
      expect(doc(3999)).not.toHaveProperty('warnings')
      expect(doc(4000)).not.toHaveProperty('warnings')
      expect(doc(3998).warnings).toEqual(netTold)
      expect(doc(4001).warnings).toEqual(netTold)
    })

    // 1100.5 pesos off 1000 leave -100 or -101, and 9.2 % off those, -90.8 to -91.7: -92 to -90, and 5000 more.
    test('a share of an amount below zero is cut off and rounded up as any other', () => {
      const three = [
        { kind: 'discount', valueType: 'amount', value: 1100.5 },
        { kind: 'discount', valueType: 'percent', value: 9.2 },
        { kind: 'surcharge', valueType: 'amount', value: 5000 },
      ] as const
      const doc = (netAmount: number) =>
        invoice({
          items: plan,
          globalAdjustments: [...three],
          totals: { netAmount, vatRate: 19, vatAmount: 933, totalAmount: netAmount + 933 },
        })
      expect(doc(4908)).not.toHaveProperty('warnings')
      expect(doc(4910)).not.toHaveProperty('warnings')
      expect(doc(4907).warnings).toEqual(netTold)
      expect(doc(4911).warnings).toEqual(netTold)
    })

    test('a discount leaves its room on the amount it applies to, and none on the others', () => {
      const items = [
        { name: 'Plan', unitPrice: 375 },
        { name: 'Exento', unitPrice: 375, exempt: true },
      ]
      const onExempt = { kind: 'discount', valueType: 'percent', value: 9.2, exemptIndicator: 1 } as const
      const hand = (netAmount: number, exemptAmount: number): Totals => ({
        netAmount,
        exemptAmount,
        vatRate: 19,
        vatAmount: 71,
        totalAmount: netAmount + exemptAmount + 71,
      })
      const exemptTold = [{ rule: 'amountFromLines', field: 'totals.exemptAmount' }]
      const doc = (totals: Totals) => invoice({ items, globalAdjustments: [onExempt], totals })
      expect(doc(hand(375, 340))).not.toHaveProperty('warnings')
      expect(doc(hand(375, 341))).not.toHaveProperty('warnings')
      expect(doc(hand(375, 342)).warnings).toEqual(exemptTold)
      expect(doc(hand(375, 339)).warnings).toEqual(exemptTold)
      expect(doc(hand(376, 340)).warnings).toEqual(netTold)
      const onTaxed = { kind: 'discount', valueType: 'percent', value: 9.2 } as const
      const other = (totals: Totals) => invoice({ items, globalAdjustments: [onTaxed], totals })
      const taxed = (netAmount: number, exemptAmount: number): Totals => ({
        ...hand(netAmount, exemptAmount),
        vatAmount: 65,
        totalAmount: netAmount + exemptAmount + 65,
      })
      expect(other(taxed(341, 375))).not.toHaveProperty('warnings')
      expect(other(taxed(340, 376)).warnings).toEqual(exemptTold)
      // One on the non-billable lines (`IndExeDR` 2) changes neither amount.
      const refund = { name: 'Reembolso', unitPrice: 375, exemptIndicator: 2 } as const
      const onRefund = { kind: 'discount', valueType: 'percent', value: 9.2, exemptIndicator: 2 } as const
      const third = (totals: Totals) => invoice({ items: [...items, refund], globalAdjustments: [onRefund], totals })
      expect(third(hand(375, 375))).not.toHaveProperty('warnings')
      expect(third(hand(376, 375)).warnings).toEqual(netTold)
      expect(third(hand(375, 374)).warnings).toEqual(exemptTold)
    })

    // Formato DTE 2.5 marks the net amount, the exempt amount and the VAT optional on a dispatch guide (3, "GUIA", in
    // fields 107, 108 and 112): one that leaves them out says nothing against its lines.
    test('a dispatch guide may leave out its amounts, and one it gives is held to its lines', () => {
      const guide = (totals: Totals) =>
        build({
          type: 52,
          receiver: { ...receiver, rut: issuer.rut },
          options: { transferType: 5 },
          items: [{ name: 'Caja', quantity: 2, unitPrice: 500 }],
          totals,
        })
      expect(guide({ vatRate: 19, totalAmount: 0 })).not.toHaveProperty('warnings')
      expect(guide({ netAmount: 900, vatRate: 19, vatAmount: 171, totalAmount: 1071 }).warnings).toEqual([
        { rule: 'amountFromLines', field: 'totals.netAmount' },
      ])
      const exempt = (totals: Totals) =>
        build({
          type: 52,
          receiver: { ...receiver, rut: issuer.rut },
          options: { transferType: 5 },
          items: [{ name: 'Caja', quantity: 2, unitPrice: 500, exempt: true }],
          totals,
        })
      expect(exempt({ totalAmount: 0 })).not.toHaveProperty('warnings')
      expect(exempt({ exemptAmount: 900, totalAmount: 900 }).warnings).toEqual([
        { rule: 'amountFromLines', field: 'totals.exemptAmount' },
      ])
    })

    // The lines are added up over their decimal digits, whatever their size: 40 % of 18014398509481982 is
    // 7205759403792792.8.
    test('amounts past what a number adds up exactly are still held to their lines', () => {
      const huge = { name: 'Exento', amount: Number.MAX_SAFE_INTEGER, exempt: true }
      const discount = { kind: 'discount', valueType: 'percent', value: 60, exemptIndicator: 1 } as const
      const doc = (exemptAmount: number) =>
        build({
          type: 34,
          items: [huge, huge],
          globalAdjustments: [discount],
          totals: { exemptAmount, totalAmount: exemptAmount },
        })
      const told = [{ rule: 'amountFromLines', field: 'totals.exemptAmount' }]
      expect(doc(1000).warnings).toEqual(told)
      expect(doc(7205759403792792)).not.toHaveProperty('warnings')
      expect(doc(7205759403792793)).not.toHaveProperty('warnings')
      expect(doc(7205759403792794).warnings).toEqual(told)
    })

    // 1000 with its VAT is a net of 840.34: 840 cut off, 841 rounded up, and no other.
    test('with prices that include VAT the net amount is the lines over 1 plus the rate, cut off or rounded up', () => {
      const gross = (netAmount: number, vatAmount: number) =>
        invoice({
          items: [{ name: 'Plan mensual', unitPrice: 1000 }],
          pricesIncludeVat: true,
          totals: { netAmount, vatRate: 19, vatAmount, totalAmount: netAmount + vatAmount },
        })
      expect(gross(840, 160)).not.toHaveProperty('warnings')
      expect(gross(841, 159)).not.toHaveProperty('warnings')
      expect(gross(839, 160).warnings).toEqual(netTold)
      expect(gross(842, 160).warnings).toEqual(netTold)
    })

    // 1100 with a VAT of 10 % is a net of 1000; with one of 19 % it is 924.37.
    test('with prices that include VAT the net amount is taken with the VAT rate of the totals', () => {
      const gross = (vatRate: number | undefined, netAmount: number, vatAmount: number) =>
        build({
          type: 56,
          references: [{ documentType: 33, folio: 1, date: '2026-11-01', code: 3 }],
          items: [{ name: 'Plan mensual', unitPrice: 1100 }],
          pricesIncludeVat: true,
          totals: {
            netAmount,
            ...(vatRate === undefined ? {} : { vatRate }),
            vatAmount,
            totalAmount: netAmount + vatAmount,
          },
        })
      expect(gross(10, 1000, 100)).not.toHaveProperty('warnings')
      expect(gross(19, 1000, 190).warnings).toEqual(netTold)
      expect(gross(undefined, 924, 176)).not.toHaveProperty('warnings')
      expect(gross(undefined, 1000, 190).warnings).toEqual(netTold)
    })

    // 375 with its VAT, less 9.2 %, is 340 or 341, a net of 285.71 or 286.55: 285 to 287.
    test('with prices that include VAT a discount leaves the net amount of each amount it may leave', () => {
      const discount = { kind: 'discount', valueType: 'percent', value: 9.2 } as const
      const gross = (netAmount: number, vatAmount: number) =>
        invoice({
          items: [{ name: 'Plan', unitPrice: 375 }],
          pricesIncludeVat: true,
          globalAdjustments: [discount],
          totals: { netAmount, vatRate: 19, vatAmount, totalAmount: netAmount + vatAmount },
        })
      expect(gross(285, 54)).not.toHaveProperty('warnings')
      expect(gross(286, 54)).not.toHaveProperty('warnings')
      expect(gross(287, 54)).not.toHaveProperty('warnings')
      expect(gross(284, 54).warnings).toEqual(netTold)
      expect(gross(288, 55).warnings).toEqual(netTold)
    })

    test('a line with its own tax code adds to the net amount like any other', () => {
      const totals: Totals = {
        netAmount: 1000,
        vatRate: 19,
        vatAmount: 190,
        withholdings: [{ taxCode: 24, rate: 31.5, amount: 315 }],
        totalAmount: 1505,
      }
      expect(invoice({ items: [pisco], totals })).not.toHaveProperty('warnings')
    })

    // Totals worked out from this line would ask for the amount of its tax: its code is left aside, and the line
    // still adds to the net amount.
    test('a line whose tax is not worked out from its lines adds to the net amount too', () => {
      const diesel = { name: 'Diésel', unitPrice: 1000, additionalTaxCodes: [28] }
      const totals = (netAmount: number, vatAmount: number): Totals => ({
        netAmount,
        vatRate: 19,
        vatAmount,
        withholdings: [{ taxCode: 28, amount: 640 }],
        totalAmount: netAmount + vatAmount + 640,
      })
      expect(invoice({ items: [diesel], totals: totals(1000, 190) })).not.toHaveProperty('warnings')
      expect(invoice({ items: [diesel], totals: totals(900, 171) }).warnings).toEqual([
        { rule: 'amountFromLines', field: 'totals.netAmount' },
      ])
    })

    test('a receipt whose lines carry their VAT', () => {
      const totals = { netAmount: 2521, vatAmount: 479, totalAmount: 3000 }
      expect(receipt({ pricesIncludeVat: true, totals })).not.toHaveProperty('warnings')
      expect(receipt({ totals }).warnings).toEqual([{ rule: 'amountFromLines', field: 'totals.netAmount' }])
    })
  })

  // Formato DTE 2.5, field 112: the VAT is "= a Monto neto * tasa IVA". It is told when it is a whole peso or more
  // away from the net amount by the rate, which no rounding gives.
  describe('vatFromNet: a VAT passed by hand that is not the net amount by the rate', () => {
    const totals = (vatAmount: number | undefined, vatRate: number | undefined = 19): Totals => ({
      netAmount: 100000,
      ...(vatRate === undefined ? {} : { vatRate }),
      ...(vatAmount === undefined ? {} : { vatAmount }),
      totalAmount: 100000 + (vatAmount ?? 0),
    })
    const warning = [{ rule: 'vatFromNet', field: 'totals.vatAmount' }]

    test.each([
      [18999, true],
      [19000, false],
      [19001, true],
    ])('a VAT of %i for 19 %% of 100000', (vatAmount, told) => {
      const doc = invoice({ totals: totals(vatAmount) })
      if (told) expect(doc.warnings).toEqual(warning)
      else expect(doc).not.toHaveProperty('warnings')
    })

    test('the rate is the one of the totals, and 19 without one', () => {
      expect(invoice({ totals: totals(19500, 19.5) })).not.toHaveProperty('warnings')
      expect(invoice({ totals: totals(19000, 19.5) }).warnings).toEqual(warning)
      const guide = build({
        type: 52,
        options: { transferType: 1 },
        items: lines(1),
        totals: { netAmount: 100, vatAmount: 19, totalAmount: 119 },
      })
      expect(guide).not.toHaveProperty('warnings')
    })

    // 478.99 is 19 % of 2521: a VAT of 479, or of 478, is a rounding of it.
    test('a VAT under a peso away is a rounding', () => {
      const rounded = (vatAmount: number) =>
        receipt({ pricesIncludeVat: true, totals: { netAmount: 2521, vatAmount, totalAmount: 2521 + vatAmount } })
      expect(rounded(479)).not.toHaveProperty('warnings')
      expect(rounded(478)).not.toHaveProperty('warnings')
      expect(rounded(480).warnings).toEqual(warning)
    })

    test('a net amount without its VAT is told, but on a dispatch guide, where the VAT is optional', () => {
      const bare = { netAmount: 100, totalAmount: 100 }
      expect(build({ type: 46, items: lines(1), totals: bare }).warnings).toEqual(warning)
      const guide = build({ type: 52, options: { transferType: 1 }, items: lines(1), totals: bare })
      expect(guide).not.toHaveProperty('warnings')
      const wrong = { netAmount: 100, vatAmount: 30, totalAmount: 130 }
      expect(build({ type: 52, options: { transferType: 1 }, items: lines(1), totals: wrong }).warnings).toEqual(
        warning,
      )
    })

    // The least rate `TasaIVA` holds is a rate like any other: 0.01 % of 100000 is 10.
    test('the rate of the totals is read, however small', () => {
      expect(invoice({ totals: totals(19000, 0.01) }).warnings).toEqual(warning)
      expect(invoice({ totals: totals(10, 0.01) })).not.toHaveProperty('warnings')
    })

    // `calculateTotals` works out the VAT of lines that carry it as what they leave after the net amount. 12345 is a
    // net of 10373.95: beside 10373, cut off, the lines leave 1972, which is 1.13 from 19 % of it.
    test('with prices that include VAT, the VAT the lines leave after a net amount of theirs is not told', () => {
      const gross = (unitPrice: number, netAmount: number, vatAmount: number) =>
        invoice({
          items: [{ name: 'Plan', unitPrice }],
          pricesIncludeVat: true,
          totals: { netAmount, vatRate: 19, vatAmount, totalAmount: netAmount + vatAmount },
        })
      expect(gross(12345, 10373, 1972)).not.toHaveProperty('warnings')
      expect(gross(12345, 10374, 1971)).not.toHaveProperty('warnings')
      expect(gross(1189, 1000, 189)).not.toHaveProperty('warnings')
      // Neither 19 % of the net amount nor what the lines leave after it.
      expect(gross(12345, 10373, 1973).warnings).toEqual(warning)
      // A net amount that is not the lines' leaves a VAT that is not theirs either: both are told.
      const both = [{ rule: 'amountFromLines', field: 'totals.netAmount' }, ...warning]
      expect(gross(12345, 10375, 1970).warnings).toEqual(both)
      expect(gross(1190, 1001, 189).warnings).toEqual(both)
      expect(gross(12345, 10000, 2345).warnings).toEqual(both)
      // Without `MntBruto` the lines carry no VAT to leave: a net amount of theirs with no VAT is told.
      expect(invoice({ totals: totals(0) }).warnings).toEqual(warning)
      expect(
        invoice({ totals: { netAmount: 99000, vatRate: 19, vatAmount: 20000, totalAmount: 119000 } }).warnings,
      ).toEqual(both)
    })

    test('lines with their VAT that are all exempt leave no VAT, and none is told', () => {
      const exempt = (totals: Totals) =>
        invoice({ items: [{ name: 'Exento', unitPrice: 1000, exempt: true }], pricesIncludeVat: true, totals })
      const none = { exemptAmount: 1000, vatRate: 19, vatAmount: 0, totalAmount: 1000 }
      expect(exempt(none).warnings).toEqual([
        { validation: 12, field: 'totals.netAmount' },
        { validation: 56, field: 'totals.netAmount' },
      ])
      expect(exempt({ ...none, vatAmount: 5, totalAmount: 1005 }).warnings).toContainEqual(warning[0])
    })

    // 375 with its VAT, less 9.2 %, is 340 or 341 by how the discount is rounded: a net amount of theirs and a VAT that
    // add up to either are what the lines leave.
    test('what the lines leave after a discount is what is left of each amount it may leave', () => {
      const discount = { kind: 'discount', valueType: 'percent', value: 9.2 } as const
      const gross = (netAmount: number, vatAmount: number) =>
        invoice({
          items: [{ name: 'Plan', unitPrice: 375 }],
          pricesIncludeVat: true,
          globalAdjustments: [discount],
          totals: { netAmount, vatRate: 19, vatAmount, totalAmount: netAmount + vatAmount },
        })
      expect(gross(285, 56)).not.toHaveProperty('warnings')
      expect(gross(287, 53)).not.toHaveProperty('warnings')
      expect(gross(286, 56).warnings).toEqual(warning)
      expect(gross(287, 52).warnings).toEqual(warning)
    })

    test('totals with neither say nothing', () => {
      const items = [{ name: 'Asesoría', unitPrice: 1000 }]
      expect(build({ type: 34, items, totals: { exemptAmount: 1000, totalAmount: 1000 } })).not.toHaveProperty(
        'warnings',
      )
    })
  })

  // Formato DTE 2.5, fields 113 and 114: a company that sells on behalf of a principal may split the VAT in its own and
  // the third parties', and the field of the VAT holds the whole of it. The SII's validation 36 objects to a line of a
  // sales book whose VAT is not the two together.
  describe('vatSplit: an own VAT and a VAT of third parties passed by hand that are not the VAT together', () => {
    const totals = { netAmount: 100000, vatRate: 19, vatAmount: 19000, totalAmount: 119000 }
    const warning = [{ rule: 'vatSplit', field: 'totals.ownVatAmount' }]
    const told = (fields: Partial<Totals>) => invoice({ totals: { ...totals, ...fields } }).warnings
    const settled = { name: 'Venta liquidada', unitPrice: 1000, settledDocumentType: '33' }
    const hand = { netAmount: 1000, vatRate: 19, vatAmount: 190, totalAmount: 1190 }

    test('a split that adds up to the VAT is not told, and one that does not is', () => {
      expect(told({ ownVatAmount: 4000, thirdPartyVatAmount: 15000 })).toBeUndefined()
      expect(told({ ownVatAmount: 4000, thirdPartyVatAmount: 15001 })).toEqual(warning)
      expect(told({ ownVatAmount: 4000, thirdPartyVatAmount: 14999 })).toEqual(warning)
    })

    test('one of them alone is held with the other as zero', () => {
      expect(told({ ownVatAmount: 19000 })).toBeUndefined()
      expect(told({ thirdPartyVatAmount: 19000 })).toBeUndefined()
      expect(told({ ownVatAmount: 0, thirdPartyVatAmount: 19000 })).toBeUndefined()
      expect(told({ ownVatAmount: 0 })).toEqual(warning)
      expect(told({ thirdPartyVatAmount: 18999 })).toEqual(warning)
    })

    test('totals without either are held to nothing', () => {
      expect(told({})).toBeUndefined()
    })

    test('it is told of lines that carry their VAT too', () => {
      const gross = (thirdPartyVatAmount: number) =>
        invoice({
          pricesIncludeVat: true,
          items: [{ name: 'Plan anual', unitPrice: 119000 }],
          totals: { ...totals, ownVatAmount: 4000, thirdPartyVatAmount },
        }).warnings
      expect(gross(15000)).toBeUndefined()
      expect(gross(14000)).toEqual(warning)
    })

    // The format gives the two to an invoice, a dispatch guide, the notes, a purchase invoice and a settlement invoice.
    test.each([
      [46, {}],
      [52, { options: { transferType: 1 } }],
      [56, { references: changes(3) }],
      [61, { references: changes(3) }],
    ] as const)('it is told on a document of type %i', (type, extra) => {
      const issued = (thirdPartyVatAmount: number) =>
        build({
          type,
          items: lines(1),
          ...extra,
          totals: {
            netAmount: 100,
            vatRate: 19,
            vatAmount: 19,
            ownVatAmount: 4,
            thirdPartyVatAmount,
            totalAmount: 119,
          },
        })
      expect(issued(15).warnings).toBeUndefined()
      expect(issued(14).warnings).toEqual(warning)
    })

    test('a dispatch guide that leaves its VAT out is held to a split of zero', () => {
      const guide = (fields: Partial<Totals>) =>
        build({ type: 52, options: { transferType: 1 }, items: lines(1), totals: { totalAmount: 0, ...fields } })
      expect(guide({}).warnings).toBeUndefined()
      expect(guide({ ownVatAmount: 0, thirdPartyVatAmount: 0 }).warnings).toBeUndefined()
      expect(guide({ ownVatAmount: 4 }).warnings).toEqual(warning)
    })

    test('on a settlement invoice amounts below zero add up as any other', () => {
      const settle = (fields: Partial<Totals>) =>
        build({ type: 43, items: [settled], totals: { ...hand, ...fields } }).warnings
      expect(settle({ ownVatAmount: -10, thirdPartyVatAmount: 200 })).toBeUndefined()
      expect(settle({ ownVatAmount: -10, thirdPartyVatAmount: 199 })).toEqual(warning)
    })

    test('the split `splitVat` works out adds up, and is not told', () => {
      const commissions = [{ kind: 'commission', description: 'Comisión', netValue: 100 }] as const
      const doc = build({ type: 43, items: [settled], commissions, splitVat: true })
      expect(doc.header.totals).toMatchObject({ vatAmount: 190, ownVatAmount: 19, thirdPartyVatAmount: 171 })
      expect(doc.warnings).toBeUndefined()
    })

    test('totals without a VAT are held to a split of zero', () => {
      const exempt = (fields: Partial<Totals>) =>
        build({
          type: 34,
          items: [{ name: 'Exento', unitPrice: 1000, exempt: true }],
          totals: { exemptAmount: 1000, totalAmount: 1000, ...fields },
        }).warnings
      expect(exempt({ ownVatAmount: 0, thirdPartyVatAmount: 0 })).toBeUndefined()
      expect(exempt({ thirdPartyVatAmount: 5 })).toEqual(warning)
    })

    // 2^53 and 2^53 + 1 are one number: the amounts are added up as the whole numbers they are.
    test('amounts past what a number adds up exactly are still told', () => {
      const large = 2 ** 53
      const given = { vatRate: 19, vatAmount: large, ownVatAmount: large, totalAmount: large }
      expect(invoice({ totals: { ...given, thirdPartyVatAmount: 1 } }).warnings).toContainEqual(warning[0])
      expect(invoice({ totals: { ...given, thirdPartyVatAmount: 0 } }).warnings).not.toContainEqual(warning[0])
    })
  })

  // Formato DTE 2.5, field 118 (page 31): the VAT not withheld is "IVA - IVA Retenido por producto", marked 2 on a
  // purchase invoice and on a credit or a debit note ("Dato condicional ... pasa a ser obligatorio en determinadas
  // operaciones si se cumple una cierta condición", page 10), "Sólo en facturas de Compra en que hay retención de IVA
  // por el emisor y Notas de Crédito o débito que referencian facturas de compra", and "No se registra si es igual a 0".
  // The format does not reject a document for its content (page 11).
  describe('vatNotWithheld: a VAT not withheld passed by hand that is not the VAT less the VAT withheld', () => {
    const warning = [{ rule: 'vatNotWithheld', field: 'totals.vatNotWithheld' }]
    const wheat = { name: 'Trigo', quantity: 10, unitPrice: 1000, additionalTaxCodes: [34] }
    const purchaseReference: DocumentInput['references'] = [{ documentType: 46, folio: 7, date: '2026-11-01', code: 3 }]
    const net = { netAmount: 10000, vatRate: 19, vatAmount: 1900 }
    const partial = { ...net, withholdings: [{ taxCode: 34, rate: 4, amount: 400 }], totalAmount: 11500 }
    const bought = (totals: Totals, type: 46 | 56 | 61 = 46, items: DocumentInput['items'] = [wheat]) =>
      build({ type, items, references: type === 46 ? undefined : purchaseReference, totals })
    const told = (fields: Partial<Totals>, type: 46 | 56 | 61 = 46) => bought({ ...partial, ...fields }, type).warnings

    test('the VAT less the VAT withheld is not told, and any other amount is', () => {
      expect(told({ vatNotWithheld: 1500 })).toBeUndefined()
      expect(told({ vatNotWithheld: 1499 })).toEqual(warning)
      expect(told({ vatNotWithheld: 1501 })).toEqual(warning)
      expect(told({ vatNotWithheld: 1900 })).toEqual(warning)
    })

    test('left out, or given as zero, where the withholding leaves part of the VAT, it is told', () => {
      expect(told({})).toEqual(warning)
      expect(told({ vatNotWithheld: 0 })).toEqual(warning)
    })

    test.each([56, 61] as const)('it is told on a %i, a note of a purchase invoice', (type) => {
      expect(told({ vatNotWithheld: 1500 }, type)).toBeUndefined()
      expect(told({}, type)).toEqual(warning)
    })

    test('every withholding of a purchase comes off the VAT, the whole one too', () => {
      const two = {
        ...net,
        withholdings: [
          { taxCode: 34, rate: 4, amount: 200 },
          { taxCode: 15, rate: 19, amount: 950 },
        ],
        totalAmount: 10750,
      }
      const items = [
        { ...wheat, quantity: 5 },
        { ...wheat, quantity: 5, additionalTaxCodes: [15] },
      ]
      expect(bought({ ...two, vatNotWithheld: 750 }, 46, items).warnings).toBeUndefined()
      expect(bought(two, 46, items).warnings).toEqual(warning)
    })

    test('where the whole VAT is withheld, or nothing is, none is held, and one given is told', () => {
      const scrap = [{ name: 'Chatarra', quantity: 10, unitPrice: 1000, additionalTaxCodes: [15] }]
      const whole = { ...net, withholdings: [{ taxCode: 15, rate: 19, amount: 1900 }], totalAmount: 10000 }
      expect(bought(whole, 46, scrap).warnings).toBeUndefined()
      expect(bought({ ...whole, vatNotWithheld: 1900 }, 46, scrap).warnings).toEqual(warning)
      const plain = [{ name: 'Chatarra', quantity: 10, unitPrice: 1000 }]
      expect(bought({ ...net, totalAmount: 11900 }, 46, plain).warnings).toBeUndefined()
      expect(bought({ ...net, vatNotWithheld: 1900, totalAmount: 11900 }, 61, plain).warnings).toEqual(warning)
      // A withholding above the VAT leaves nothing: `IVANoRet` holds a whole number from one up.
      const over = { ...net, withholdings: [{ taxCode: 34, rate: 25, amount: 2500 }], totalAmount: 9400 }
      expect(bought(over).warnings).toEqual([{ rule: 'taxRate', field: 'totals.withholdings[0].rate' }])
    })

    // Formato DTE 2.5, page 6, change 30: code 49 is of a purchase invoice "que no incluye retención de IVA (retención
    // de IVA de 0%)", and the table of codes gives it "0% de retención" (page 53): it withholds nothing of the VAT.
    // Field 118 gives the field "Sólo en facturas de Compra en que hay retención de IVA", and "IVA - IVA Retenido por
    // producto" is then the whole VAT: no source says which, so either is taken.
    test('where every withholding is zero, as code 49 brings, none is told, and neither is the whole VAT', () => {
      const unwithheld = { ...net, withholdings: [{ taxCode: 49, amount: 0 }], totalAmount: 11900 }
      const exempted = (fields: Partial<Totals>) =>
        bought({ ...unwithheld, ...fields }, 46, [{ ...wheat, additionalTaxCodes: [49] }]).warnings
      expect(exempted({})).toBeUndefined()
      expect(exempted({ vatNotWithheld: 0 })).toBeUndefined()
      expect(exempted({ vatNotWithheld: 1900 })).toBeUndefined()
      expect(exempted({ vatNotWithheld: 1899 })).toEqual(warning)
      expect(exempted({ vatNotWithheld: 1 })).toEqual(warning)
      // 4 % of 10 rounds to zero.
      const few = [{ name: 'Trigo', quantity: 1, unitPrice: 10, additionalTaxCodes: [34] }]
      const rounded = (fields: Partial<Totals>) =>
        bought(
          {
            netAmount: 10,
            vatRate: 19,
            vatAmount: 2,
            withholdings: [{ taxCode: 34, rate: 4, amount: 0 }],
            totalAmount: 12,
            ...fields,
          },
          61,
          few,
        ).warnings
      expect(rounded({})).toBeUndefined()
      expect(rounded({ vatNotWithheld: 2 })).toBeUndefined()
      expect(rounded({ vatNotWithheld: 1 })).toEqual(warning)
    })

    // `MontoImp` takes either sign. Withholdings that cancel out are still VAT withheld by product: it is the amounts
    // that are zero, and not their sum, that leave a purchase invoice without a withholding.
    test('where withholdings other than zero add up to zero, the whole VAT is held', () => {
      const cancelled = {
        ...net,
        withholdings: [
          { taxCode: 34, rate: 4, amount: 400 },
          { taxCode: 32, rate: 8, amount: -400 },
        ],
        totalAmount: 11900,
      }
      expect(bought({ ...cancelled, vatNotWithheld: 1900 }).warnings).toBeUndefined()
      expect(bought(cancelled).warnings).toEqual(warning)
    })

    test('an additional tax beside a withholding of zero does not ask for it', () => {
      const items = [
        { ...wheat, additionalTaxCodes: [49] },
        { name: 'Vino', quantity: 1, unitPrice: 10000, additionalTaxCodes: [27] },
      ]
      const totals = {
        netAmount: 20000,
        vatRate: 19,
        vatAmount: 3800,
        withholdings: [
          { taxCode: 49, amount: 0 },
          { taxCode: 27, rate: 10, amount: 1000 },
        ],
        totalAmount: 24800,
      }
      expect(bought(totals, 46, items).warnings).toBeUndefined()
      expect(bought({ ...totals, vatNotWithheld: 3800 }, 46, items).warnings).toBeUndefined()
      expect(bought({ ...totals, vatNotWithheld: 2800 }, 46, items).warnings).toEqual(warning)
    })

    test('a withholding of zero beside another is no reason to leave it out', () => {
      const beside = {
        ...net,
        withholdings: [
          { taxCode: 34, rate: 4, amount: 400 },
          { taxCode: 49, amount: 0 },
        ],
        totalAmount: 11500,
      }
      expect(bought({ ...beside, vatNotWithheld: 1500 }).warnings).toBeUndefined()
      expect(bought(beside).warnings).toEqual(warning)
    })

    test('a negative withholding adds to it', () => {
      const returned = {
        ...net,
        withholdings: [
          { taxCode: 34, rate: 4, amount: 400 },
          { taxCode: 32, rate: 8, amount: -100 },
        ],
        totalAmount: 11600,
      }
      expect(bought({ ...returned, vatNotWithheld: 1600 }).warnings).toBeUndefined()
      expect(bought({ ...returned, vatNotWithheld: 1400 }).warnings).toEqual(warning)
    })

    test('a code the totals carry twice comes off twice', () => {
      const twice = {
        ...net,
        withholdings: [
          { taxCode: 34, rate: 4, amount: 150 },
          { taxCode: 34, rate: 4, amount: 250 },
        ],
        totalAmount: 11500,
      }
      expect(bought({ ...twice, vatNotWithheld: 1500 }).warnings).toBeUndefined()
      expect(bought({ ...twice, vatNotWithheld: 1750 }).warnings).toEqual(warning)
    })

    test('an additional tax beside the withholding does not come off the VAT', () => {
      const items = [wheat, { name: 'Vino', quantity: 1, unitPrice: 10000, additionalTaxCodes: [27] }]
      const totals = {
        netAmount: 20000,
        vatRate: 19,
        vatAmount: 3800,
        withholdings: [
          { taxCode: 34, rate: 4, amount: 400 },
          { taxCode: 27, rate: 10, amount: 1000 },
        ],
        totalAmount: 24400,
      }
      expect(bought({ ...totals, vatNotWithheld: 3400 }, 61, items).warnings).toBeUndefined()
      expect(bought({ ...totals, vatNotWithheld: 2400 }, 61, items).warnings).toEqual(warning)
    })

    test('a note is held by its type: what it references is not looked at', () => {
      const references: DocumentInput['references'] = [{ documentType: 33, folio: 7, date: '2026-11-01', code: 3 }]
      expect(build({ type: 61, items: [wheat], references, totals: partial }).warnings).toEqual(warning)
      expect(
        build({ type: 61, items: [wheat], references, totals: { ...partial, vatNotWithheld: 1500 } }).warnings,
      ).toBeUndefined()
    })

    test('it is not held beside a withholding of a sale or a code the table does not describe', () => {
      for (const taxCode of [53, 16]) {
        const items = [{ ...wheat, additionalTaxCodes: [34, taxCode] }]
        const totals = { ...partial, withholdings: [...partial.withholdings, { taxCode, rate: 1, amount: 100 }] }
        expect(bought(totals, 46, items).warnings ?? []).not.toContainEqual(warning[0])
      }
    })

    test.each([33, 43, 52] as const)('a %i, which does not take it, is not told: there it is refused', (type) => {
      const given = (vatNotWithheld?: number) =>
        build({
          type,
          items: [{ ...wheat, ...(type === 43 ? { settledDocumentType: '33' } : {}) }],
          options: type === 52 ? { transferType: 1 } : undefined,
          totals: { ...partial, vatNotWithheld },
        })
      expect(given().warnings).toBeUndefined()
      expect(refusal(() => given(1500))).toEqual({
        code: 'INVALID_OPTION',
        details: { field: 'totals.vatNotWithheld' },
      })
    })

    test('the totals the library works out, given back by hand, are not told', () => {
      const both = [wheat, { name: 'Novillo', quantity: 2, unitPrice: 50000, additionalTaxCodes: [32] }]
      const total = [
        { name: 'Pino', unitPrice: 1002, additionalTaxCodes: [331] },
        { name: 'Trigo', unitPrice: 1002, additionalTaxCodes: [341] },
      ]
      const rates = [
        { taxCode: 331, rate: 19 },
        { taxCode: 341, rate: 19 },
      ]
      const given = (
        input: Pick<DocumentInput, 'type' | 'items'> & Partial<DocumentInput>,
        vatNotWithheld: number | undefined,
      ) => {
        const references = input.type === 46 ? undefined : purchaseReference
        const { totals } = build({ references, ...input }).header
        expect(totals.vatNotWithheld).toBe(vatNotWithheld)
        const { items, type } = input
        expect(build({ type, items, references, totals }).warnings).toBeUndefined()
      }
      given({ type: 46, items: both, withholdVat: false }, 12500)
      given({ type: 56, items: both }, 12500)
      given({ type: 61, items: both }, 12500)
      given({ type: 46, items: total, withholdVat: false, additionalTaxes: rates }, 1)
      given({ type: 46, items: [{ ...wheat, quantity: 1, unitPrice: 10 }], withholdVat: false }, 2)
      given({ type: 46, items: [{ ...wheat, additionalTaxCodes: [15] }] }, undefined)
    })

    // Past 2^53 a number is not written with every digit it holds: the VAT here is 21179269254130752, written
    // 21179269254130750, so the difference the library works out is two pesos off the one of what is written.
    test('past 2^53 the one the library works out may be told when given back', () => {
      const items = [{ name: 'Frambuesas', quantity: 178938, unitPrice: 622952297330, additionalTaxCodes: [48] }]
      const { totals } = build({ type: 46, items, withholdVat: false }).header
      expect(totals.vatNotWithheld).toBe(5573491908981776)
      // The VAT is told too, for the same reason.
      const vat = { rule: 'vatFromNet', field: 'totals.vatAmount' }
      expect(build({ type: 46, items, totals }).warnings).toEqual([vat, ...warning])
      expect(build({ type: 46, items, totals: { ...totals, vatNotWithheld: 5573491908981774 } }).warnings).toEqual([
        vat,
      ])
    })

    // 2^54 less 1 is 2^54 in a number: the amounts are taken as the whole numbers they are written as.
    test('amounts past what a number takes off exactly are still told', () => {
      const large = 2 ** 54
      const totals = (amount: number, vatNotWithheld: number) => ({
        vatRate: 19,
        vatAmount: large,
        withholdings: [{ taxCode: 34, rate: 4, amount }],
        vatNotWithheld,
        totalAmount: large - amount,
      })
      expect(bought(totals(1, large)).warnings ?? []).toContainEqual(warning[0])
      expect(bought(totals(2, large - 2)).warnings ?? []).not.toContainEqual(warning[0])
    })

    test('it is told after vatSplit and before creditFromVat', () => {
      const doc = bought({ ...partial, ownVatAmount: 1, constructionCredit: 1500, totalAmount: 10000 }, 61)
      expect(doc.warnings).toEqual([
        { rule: 'vatSplit', field: 'totals.ownVatAmount' },
        { rule: 'vatNotWithheld', field: 'totals.vatNotWithheld' },
        { rule: 'creditFromVat', field: 'totals.constructionCredit' },
      ])
    })

    test('a document refused for something else keeps its refusal', () => {
      expect(refusal(() => bought({ ...partial, totalAmount: 11900 }))).toEqual({
        code: 'TOTAL_MISMATCH',
        details: { field: 'totals.totalAmount', expected: 11500, actual: 11900 },
      })
      expect(refusal(() => bought({ ...partial, vatNotWithheld: 1500.5 }))).toEqual({
        code: 'INVALID_AMOUNT',
        details: { field: 'totals.vatNotWithheld' },
      })
      expect(refusal(() => bought({ ...partial, withholdings: [] }))).toEqual({
        code: 'MISSING_FIELD',
        details: { field: 'totals.withholdings', taxCode: 34 },
      })
    })
  })

  // Formato DTE 2.5, field 119: the credit "Valor num. = IVA *0,65", the ceiling the SII's guide repeats for an
  // operation subject to VAT. Ley N° 21.420 and its amendments brought the factor to 0.325 and 0.1625 by the date of the
  // contract and of the works, and the article caps the credit per dwelling, so a credit below 65 % of the VAT is one
  // the law gives. The law gives a credit on a sale exempt under article 12 F too, a share of its value (the SII's
  // Circular N° 37 of 2023, 1.2.2), which a document cannot tell from another and which is told beside little or no VAT.
  // The format does not reject a document for its content (page 11).
  describe('creditFromVat: a credit of construction companies above 65 % of the VAT', () => {
    const contract = [{ name: 'Estado de pago N° 3', unitPrice: 145000 }]

    // 0.1235 of 40,000,000, the share of the value of a sale exempt under article 12 F, beside a taxed line.
    test('a credit on a sale exempt under article 12 F is told beside the little VAT, and refused on a 34', () => {
      const items = [
        { name: 'Vivienda con subsidio habitacional', unitPrice: 40000000, exempt: true },
        { name: 'Obras adicionales', unitPrice: 200000 },
      ]
      const sale = invoice({ items, constructionCredit: 4940000 })
      expect(sale.header.totals).toMatchObject({
        exemptAmount: 40000000,
        vatAmount: 38000,
        constructionCredit: 4940000,
        totalAmount: 35298000,
      })
      expect(sale.warnings).toEqual([{ rule: 'creditFromVat', field: 'constructionCredit' }])
      expect(refusal(() => build({ type: 34, items: [items[0]], constructionCredit: 4940000 }))).toEqual({
        code: 'INVALID_OPTION',
        details: { field: 'constructionCredit' },
      })
    })

    // 65 % of 27,550 is 17,907.5; 32.5 % of it is 8,953.75 and 16.25 % 4,476.875.
    test.each([
      [17909, true],
      [17908, false],
      [17907, false],
      [8954, false],
      [4477, false],
      [1, false],
    ])('a credit of %i beside a VAT of 27,550, worked out here', (constructionCredit, told) => {
      const doc = invoice({ items: contract, constructionCredit })
      if (told) expect(doc.warnings).toEqual([{ rule: 'creditFromVat', field: 'constructionCredit' }])
      else expect(doc).not.toHaveProperty('warnings')
    })

    test('given by hand, it is named in the totals', () => {
      const totals = {
        netAmount: 145000,
        vatRate: 19,
        vatAmount: 27550,
        constructionCredit: 17909,
        totalAmount: 154641,
      }
      expect(invoice({ items: contract, totals }).warnings).toEqual([
        { rule: 'creditFromVat', field: 'totals.constructionCredit' },
      ])
      const held = { ...totals, constructionCredit: 17908, totalAmount: 154642 }
      expect(invoice({ items: contract, totals: held })).not.toHaveProperty('warnings')
    })

    // A settlement invoice takes no credit, and its VAT may be below zero: there is nothing to tell.
    test('a document without a credit is told nothing, whatever its VAT', () => {
      const settled = { name: 'Venta liquidada', amount: -1000, settledDocumentType: '33' }
      const doc = build({ type: 43, items: [settled] })
      expect(doc.header.totals).toMatchObject({ netAmount: -1000, vatAmount: -190, totalAmount: -1190 })
      expect(doc).not.toHaveProperty('warnings')
    })

    test('a document without a VAT has none to take a credit off', () => {
      const guide = build({
        type: 52,
        options: { transferType: 1 },
        items: [{ name: 'Cajón', unitPrice: 1000, exempt: true }],
        totals: { exemptAmount: 1000, constructionCredit: 1, totalAmount: 999 },
      })
      expect(guide.warnings).toEqual([{ rule: 'creditFromVat', field: 'totals.constructionCredit' }])
    })

    // 65 % of 999,999,999,999,999,872 is 649,999,999,999,999,916.8: the credit of 650,000,000,000,000,000 is above it.
    test('the VAT and the credit are compared as they are written, past 2^53 too', () => {
      const vat = 1e18 - 128
      const totals = (constructionCredit: number) => ({
        netAmount: 0,
        vatRate: 19,
        vatAmount: vat,
        constructionCredit,
        totalAmount: vat - constructionCredit,
      })
      expect(invoice({ items: contract, totals: totals(650000000000000000) }).warnings).toContainEqual({
        rule: 'creditFromVat',
        field: 'totals.constructionCredit',
      })
      expect(invoice({ items: contract, totals: totals(649999999999999872) }).warnings).not.toContainEqual({
        rule: 'creditFromVat',
        field: 'totals.constructionCredit',
      })
    })

    test('it comes after the warnings of the totals given by hand', () => {
      // 65 % of 27,551 is 17,908.15.
      const totals = {
        netAmount: 145000,
        vatRate: 19,
        vatAmount: 27551,
        constructionCredit: 17910,
        totalAmount: 154641,
      }
      expect(invoice({ items: contract, totals }).warnings).toEqual([
        { rule: 'vatFromNet', field: 'totals.vatAmount' },
        { rule: 'creditFromVat', field: 'totals.constructionCredit' },
      ])
    })
  })

  // A number holds every peso up to 2^53 and not past it: from there an amount is written with the digits JavaScript
  // gives the number, and those digits are the amount the document carries. The lines and the totals are both read
  // by them, so totals that add up as they are written are told nothing.
  describe('past 2^53 an amount is the digits it is written with', () => {
    test('an exempt amount written as its one line is', () => {
      // 1e17 + 16 is written 100000000000000020.
      const items = [{ name: 'Asesoría', amount: 1e17 + 16, exemptIndicator: 1 as const }]
      const doc = build({ type: 34, items, totals: { exemptAmount: 1e17 + 16, totalAmount: 1e17 + 16 } })
      expect(toSiiDocument(doc).Encabezado.Totales.MntExe).toBe(100000000000000020)
      expect(String(toSiiDocument(doc).Detalle[0]?.MontoItem)).toBe('100000000000000020')
      expect(doc).not.toHaveProperty('warnings')
    })

    test('a net amount written as its one line is, and a VAT that is its 19 % as the two are written', () => {
      // 400000000000002000 is the number 400000000000001984, and 76000000000000380 the number 76000000000000384:
      // 19 % of the first as written is the second as written, and of neither as the numbers they are.
      const [net, vat] = [400000000000002000, 76000000000000380]
      expect([String(net), String(vat)]).toEqual(['400000000000002000', '76000000000000380'])
      const doc = invoice({
        items: [{ name: 'Plan anual', amount: net }],
        totals: { netAmount: net, vatRate: 19, vatAmount: vat, totalAmount: net + vat },
      })
      expect(doc).not.toHaveProperty('warnings')
    })

    test('the amount of a tax that is its rate by its line, as the two are written', () => {
      // 730000000000000300 is the number 730000000000000256 and 73000000000000030 the number 73000000000000032.
      const [net, tax] = [730000000000000300, 73000000000000030]
      const vat = 138700000000000060
      const doc = invoice({
        items: [{ name: 'Bebida', amount: net, additionalTaxCodes: [27] }],
        totals: {
          netAmount: net,
          vatRate: 19,
          vatAmount: vat,
          withholdings: [{ taxCode: 27, rate: 10, amount: tax }],
          totalAmount: net + vat + tax,
        },
      })
      expect(doc.warnings ?? []).not.toContainEqual({ rule: 'taxAmount', field: 'totals.withholdings[0].amount' })
    })

    test('an own VAT and a VAT of third parties that are the VAT together, as the three are written', () => {
      // The three are the numbers 80000000000000016, 75000000000000192 and 155000000000000224.
      const [own, thirdParty, vat] = [80000000000000020, 75000000000000200, 155000000000000220]
      const totals = { netAmount: 100000, vatRate: 19, vatAmount: vat, totalAmount: 100000 + vat }
      const doc = invoice({ totals: { ...totals, ownVatAmount: own, thirdPartyVatAmount: thirdParty } })
      expect(doc.warnings).toEqual([{ rule: 'vatFromNet', field: 'totals.vatAmount' }])
    })
  })

  test('they come after what the SII objects to, in the order of the rules', () => {
    const doc = invoice({
      receiver: consumer,
      items: [{ ...pisco, unitPrice: 0 }],
      totals: {
        netAmount: 1000,
        vatRate: 19,
        vatAmount: 5,
        ownVatAmount: 1,
        withholdings: [{ taxCode: 24, rate: 20.5, amount: 205 }],
        totalAmount: 1210,
      },
    })
    expect(doc.warnings).toEqual([
      { rule: 'genericReceiver', field: 'receiver.rut' },
      { rule: 'taxRate', field: 'totals.withholdings[0].rate' },
      { rule: 'taxAmount', field: 'totals.withholdings[0].amount' },
      { rule: 'amountFromLines', field: 'totals.netAmount' },
      { rule: 'vatFromNet', field: 'totals.vatAmount' },
      { rule: 'vatSplit', field: 'totals.ownVatAmount' },
    ])
  })
})
