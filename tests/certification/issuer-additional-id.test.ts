import type { Caf } from '../../src/caf/parse'
import type { DocumentType } from '../../src/catalogs/document-types'
import { createFolioAllocator } from '../../src/certification/folios'
import { issueTestSet, type IssuableSetPlan, type IssueSetOptions } from '../../src/certification/issue-set'
import { issueReceiptsSet } from '../../src/certification/receipts'
import { parseReceiptsTestSet } from '../../src/certification/receipts-set'
import { planCertificationSets } from '../../src/certification/set-plan'
import { parseTestSetText } from '../../src/certification/set-text'
import { issueSimulation } from '../../src/certification/simulation'
import type { SignedDocument } from '../../src/document/sign'
import {
  cafFor,
  certificate,
  certificationCafs,
  fullPlan,
  issueOptions,
  issuer,
} from '../support/certification-fixtures'
import { SUPPLIER_RUT } from '../support/book-fixtures'
import { FIXED_NOW } from '../support/fixtures'
import { RECEIPTS_SET_TEXT } from '../support/receipts-set-samples'
import { EXPORT_SET_TEXT, SETTLEMENT_SET_TEXT } from '../support/test-set-samples'

// Every set of a run signs its documents and its envelope: CI's coverage job runs several times slower.
jest.setTimeout(120_000)

// One issuer for the whole run, with the additional identifier Formato DTE 2.5 gives "Para documentos utilizados en
// exportaciones" (field 48): the run writes it where the type takes it without a word, a dispatch guide (52) and the
// export documents (110, 111, 112), and leaves it out of every other type, where `createDocument` would tell it (33, 34,
// 46, 56, 61) or refuse it (43, 39, 41).
const ID = 'LOC-42'
const withId = { ...issuer, additionalId: ID }
const RATES = { 'FRANCO SZ': 1075, YEN: 7, 'DOLAR USA': 950 }
const cafs: readonly Caf[] = [
  ...certificationCafs(),
  cafFor(43),
  cafFor(110, { from: 1, to: 10 }),
  cafFor(111, { from: 1, to: 10 }),
  cafFor(112, { from: 1, to: 10 }),
]
const options = (): IssueSetOptions => ({ ...issueOptions(cafs), issuer: withId, exportSets: { exchangeRates: RATES } })

const plans = { ...fullPlan(), ...planCertificationSets(parseTestSetText(EXPORT_SET_TEXT)) }
const settlement = planCertificationSets(parseTestSetText(SETTLEMENT_SET_TEXT)).settlement!

// What a document carries of the identifier: its value in the XML and in the header, and the warnings that name it.
const carried = (document: SignedDocument) => ({
  xml: /<IdAdicEmisor>([^<]*)<\/IdAdicEmisor>/.exec(document.xml)?.[1],
  header: document.header.issuer.additionalId,
  warnings: (document.warnings ?? []).filter(({ field }) => field === 'issuer.additionalId'),
})
const written = { xml: ID, header: ID, warnings: [] }
const left = { xml: undefined, header: undefined, warnings: [] }

describe('the issuer’s additional identifier in a certification run', () => {
  test.each<[string, () => IssuableSetPlan, readonly DocumentType[]]>([
    ['basic', () => plans.basic!, [33, 33, 33, 61, 61, 61, 56, 56]],
    ['exempt', () => plans.exempt!, [34, 61, 61, 56]],
    ['guide', () => plans.guide!, [52, 52, 52]],
    ['purchase', () => plans.purchase!, [46, 61, 56]],
    ['settlement', () => settlement, [43, 43, 43, 43]],
    ['export1', () => plans.export1!, [110, 112, 111]],
    ['export2', () => plans.export2!, [110, 110, 110]],
  ])('the %s set writes it on a guide and an export document alone, and tells nothing', async (_kind, plan, types) => {
    const set = await issueTestSet(plan(), options())
    expect(set.cases.map(({ type }) => type)).toEqual(types)
    for (const { type, document } of set.cases)
      expect(carried(document)).toEqual([52, 110, 111, 112].includes(type) ? written : left)
  })

  test('the receipts set leaves it out of every receipt', async () => {
    const set = await issueReceiptsSet(parseReceiptsTestSet(RECEIPTS_SET_TEXT), {
      issuer: withId,
      certificate,
      folios: createFolioAllocator([cafFor(39)]),
      resolution: { number: 0, date: '2026-01-01' },
      now: () => FIXED_NOW,
    })
    expect(set.receipts).toHaveLength(4)
    for (const { document } of set.receipts) expect(carried(document)).toEqual(left)
  })

  // The simulation writes a fixed list of the issuer's fields, the identifier not among them, on every type.
  test('the simulation writes it on no document, a guide included', async () => {
    const simulation = await issueSimulation(
      { guide: { ...plans.guide!, guides: [plans.guide!.guides[0]] } },
      { ...options(), minimumDocuments: 0 },
    )
    expect(simulation.cases.map(({ type }) => type)).toEqual([52])
    expect(carried(simulation.cases[0].document)).toEqual(left)
  })
})

// The supplier the issuer names: `DTE_v10.xsd` declares it in `Documento` alone, so `createDocument` refuses it on a
// receipt, a settlement invoice and the export documents. A run leaves it out of those, and stops at none.
describe('the supplier the issuer names in a certification run', () => {
  const supplied = { ...issuer, supplierRut: SUPPLIER_RUT, supplierName: 'Proveedor de Prueba' }

  test.each<[string, () => IssuableSetPlan]>([
    ['basic', () => plans.basic!],
    ['exempt', () => plans.exempt!],
    ['guide', () => plans.guide!],
    ['purchase', () => plans.purchase!],
    ['settlement', () => settlement],
    ['export1', () => plans.export1!],
    ['export2', () => plans.export2!],
  ])('the %s set writes it on the types that take it, and on no other', async (_kind, plan) => {
    const set = await issueTestSet(plan(), { ...options(), issuer: supplied })
    for (const { type, document } of set.cases) {
      const taken = [33, 34, 46, 52, 56, 61].includes(type)
      expect(document.xml.includes('<RUTProveedor>')).toBe(taken)
      expect(document.xml.includes('<RznSocProveedor>Proveedor de Prueba</RznSocProveedor>')).toBe(taken)
    }
  })

  test('the receipts set leaves it out of every receipt', async () => {
    const set = await issueReceiptsSet(parseReceiptsTestSet(RECEIPTS_SET_TEXT), {
      issuer: supplied,
      certificate,
      folios: createFolioAllocator([cafFor(39)]),
      resolution: { number: 0, date: '2026-01-01' },
      now: () => FIXED_NOW,
    })
    expect(set.receipts).toHaveLength(4)
    for (const { document } of set.receipts) expect(document.xml).not.toMatch(/<(RUTProveedor|RznSocProveedor)>/)
  })
})
