import { expectTypeOf } from 'expect-type'
import { DteError } from '../src/errors'
import {
  verifyReceivedDocuments,
  type ReceivedDocument,
  type ReceivedDocumentsVerification,
} from '../src/document/verify-received'
import { createEnvelope } from '../src/envelope/create'
import { signEnvelope } from '../src/envelope/sign'
import { verifyDocumentSignature } from '../src/document/sign'
import { issueDocument } from '../src/document/issue'
import type { Certificate } from '../src/certificate/certificate'
import { signEnveloped } from '../src/signature/xmldsig'
import { fixtureText, FIXED_NOW, ISSUER_RUT, RECEIVER_RUT } from './support/fixtures'
import {
  asIssuer,
  authority,
  dated,
  element,
  extended,
  identified,
  pemOfDer,
  reissued,
  signerOf,
  withElementAfter,
  type Authority,
  type FieldsEdit,
} from './support/trust-fixtures'
import {
  certificate,
  envelopeAround,
  envelopeOf,
  exportInput,
  invoiceInput,
  issued,
  OTHER_RUT,
  SII_NS,
  signedCaf,
  signedElsewhere,
  signerWithExponent,
  stampedWith,
  TEST_SII_KEYS,
  XSI_NS,
} from './support/received-fixtures'

// The test CAFs carry IDK 100, the certification environment's key.
const options = { siiKeys: TEST_SII_KEYS, environment: 'certification' } as const
const verify = (xml: string): ReceivedDocumentsVerification => verifyReceivedDocuments(xml, options)
const only = (xml: string): ReceivedDocument => {
  const { documents } = verify(xml)
  expect(documents).toHaveLength(1)
  return documents[0]
}

// Without `trustedCertificates` no signer is reported.
const VALID_SIGNATURE = { found: true, digestValid: true, signatureValid: true, valid: true, signer: null }
const VALID_TED = { found: true, signatureValid: true, mismatches: [], valid: true }
const VALID_CAF = {
  found: true,
  keyId: 100,
  environment: 'certification',
  issuerRut: ISSUER_RUT,
  documentType: 33,
  range: { from: 1, to: 100 },
  authorizationDate: '2026-10-31',
  mismatches: [],
  siiSignature: 'valid',
  status: 'valid',
}

const expectFailure = (run: () => unknown, code: string, details: Record<string, unknown> = {}): void => {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(DteError)
    expect((error as DteError).code).toBe(code)
    expect((error as DteError).details).toMatchObject(details)
    return
  }
  throw new Error(`expected ${code}`)
}

describe('verifyReceivedDocuments: a valid envelope', () => {
  const first = issued(1)
  const second = issued(2)
  const result = verify(envelopeOf([first, second]))

  test('checks the envelope and every document in it', () => {
    expect(result.root).toBe('EnvioDTE')
    expect(result.status).toBe('valid')
    expect(result.envelope).toEqual({ ...VALID_SIGNATURE, referenceId: expect.stringMatching(/^DTE_SetDoc_/) })
    expect(result.documents).toHaveLength(2)
  })

  test('reads each document from its own header and checks its signature, stamp and CAF', () => {
    expect(result.documents[0]).toEqual({
      xml: first.xml,
      id: 'DTE_T33F1',
      type: 33,
      folio: 1,
      issueDate: '2026-11-15',
      issuerRut: ISSUER_RUT,
      receiverRut: RECEIVER_RUT,
      totalAmount: 172550,
      signature: { ...VALID_SIGNATURE, referenceId: 'DTE_T33F1' },
      ted: VALID_TED,
      caf: VALID_CAF,
      status: 'valid',
    })
    expect(result.documents[1]).toMatchObject({ xml: second.xml, folio: 2, status: 'valid' })
  })

  test('the types say what each field holds', () => {
    expectTypeOf(verifyReceivedDocuments).returns.toEqualTypeOf<ReceivedDocumentsVerification>()
    expectTypeOf<ReceivedDocumentsVerification['root']>().toEqualTypeOf<'DTE' | 'EnvioDTE' | 'EnvioBOLETA'>()
    expectTypeOf<ReceivedDocumentsVerification['status']>().toEqualTypeOf<'valid' | 'invalid' | 'unchecked'>()
    expectTypeOf<ReceivedDocument['type']>().toEqualTypeOf<number | null>()
    expectTypeOf<ReceivedDocument['ted']['mismatches'][number]>().toEqualTypeOf<
      'issuerRut' | 'documentType' | 'folio' | 'issueDate' | 'receiverRut' | 'totalAmount'
    >()
    expectTypeOf<ReceivedDocument['caf']['mismatches'][number]>().toEqualTypeOf<
      'issuerRut' | 'documentType' | 'folio' | 'environment'
    >()
  })

  test('without the test key, the SII key 100 refuses the test CAF: the default keys are the real ones', () => {
    const real = verifyReceivedDocuments(envelopeOf([first]))
    expect(real.documents[0].caf).toMatchObject({ siiSignature: 'invalid', status: 'invalid' })
    expect(real.status).toBe('invalid')
  })

  test('a document that fails leaves the others valid', () => {
    const tampered = first.xml.replace('<GiroRecep>Comercio</GiroRecep>', '<GiroRecep>Industria</GiroRecep>')
    const mixed = verify(envelopeAround([tampered, second.xml]))
    expect(mixed.envelope?.valid).toBe(true)
    expect(mixed.documents.map((document) => document.status)).toEqual(['invalid', 'valid'])
    expect(mixed.status).toBe('invalid')
  })
})

describe('verifyReceivedDocuments: each check on its own', () => {
  test('a document changed after it was signed fails its signature, and only that', () => {
    const tampered = issued(1).xml.replace('<GiroRecep>Comercio</GiroRecep>', '<GiroRecep>Industria</GiroRecep>')
    const document = only(tampered)
    expect(document.signature).toEqual({
      ...VALID_SIGNATURE,
      referenceId: 'DTE_T33F1',
      digestValid: false,
      valid: false,
    })
    expect(document.ted).toEqual(VALID_TED)
    expect(document.caf).toEqual(VALID_CAF)
    expect(document.status).toBe('invalid')
  })

  test('a document whose SignedInfo carries a second Reference fails its signature', () => {
    const xml = signedElsewhere(
      issued(1),
      ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`,
      (text) => text,
      (signedInfo) =>
        signedInfo.replace(
          /<Reference[\s\S]*<\/Reference>/,
          (reference) => `${reference}${reference.replace(/URI="[^"]*"/, 'URI="#Otro"')}`,
        ),
    )
    expect(only(xml).signature).toMatchObject({ found: true, referenceId: null, digestValid: false, valid: false })
  })

  test('a document without a signature is a failed check, not an error', () => {
    const document = only(issued(1).xml.replace(/<Signature[\s\S]*<\/Signature>/, ''))
    expect(document.signature).toEqual({
      found: false,
      referenceId: null,
      digestValid: false,
      signatureValid: false,
      valid: false,
      signer: null,
    })
    expect(document.status).toBe('invalid')
  })

  test('a DD changed after the CAF key signed it fails the stamp, and only that', () => {
    const document = only(
      stampedWith(1, signedCaf(), {
        dd: (dd) => dd.replace('<TSTED>2026-11-15T15:30:00</TSTED>', '<TSTED>2026-11-15T15:31:00</TSTED>'),
      }).xml,
    )
    expect(document.signature.valid).toBe(true)
    expect(document.ted).toEqual({ ...VALID_TED, signatureValid: false, valid: false })
    expect(document.caf).toEqual(VALID_CAF)
    expect(document.status).toBe('invalid')
  })

  test.each([
    ['issuerRut', { issuerRut: OTHER_RUT }],
    ['documentType', { documentType: 34 }],
    ['folio', { folio: 2 }],
    ['issueDate', { issueDate: '2026-11-16' }],
    ['receiverRut', { receiverRut: OTHER_RUT }],
    ['totalAmount', { totalAmount: 1 }],
  ] as const)('a DD that says another %s than the header fails the stamp', (field, fields) => {
    const document = only(stampedWith(1, signedCaf(), { fields: fields as never }).xml)
    expect(document.ted).toEqual({ ...VALID_TED, mismatches: [field], valid: false })
    expect(document.status).toBe('invalid')
  })

  test.each([
    ['issuerRut', { issuerRut: OTHER_RUT }],
    ['documentType', { type: 34 }],
    ['folio', { from: 101, to: 200 }],
  ] as const)('a CAF for another %s fails the CAF check', (field, edits) => {
    const document = only(stampedWith(1, signedCaf(edits)).xml)
    expect(document.signature.valid).toBe(true)
    expect(document.ted).toEqual(VALID_TED)
    expect(document.caf).toMatchObject({ mismatches: [field], siiSignature: 'valid', status: 'invalid' })
    expect(document.status).toBe('invalid')
  })

  test('a CAF whose FRMA does not verify fails the CAF check', () => {
    const document = only(issued(1, signedCaf({ tamperAfterSigning: true })).xml)
    expect(document.ted).toEqual(VALID_TED)
    expect(document.caf).toEqual({ ...VALID_CAF, siiSignature: 'invalid', status: 'invalid' })
    expect(document.status).toBe('invalid')
  })

  test('a CAF whose FRMA is empty is a CAF that fails its check, and the stamp still verifies with its key', () => {
    const caf = signedCaf()
    const empty = { ...caf, xml: caf.xml.replace(/(<FRMA[^>]*>)[^<]*/, '$1') }
    const document = only(stampedWith(1, empty).xml)
    expect(document.ted).toEqual(VALID_TED)
    expect(document.caf).toEqual({ ...VALID_CAF, siiSignature: 'invalid', status: 'invalid' })
  })

  test('a CAF whose IDK has no known key is unchecked, not failed', () => {
    const result = verify(envelopeOf([issued(1, signedCaf({ keyId: 999 })), issued(2)]))
    expect(result.documents[0].caf).toEqual({
      ...VALID_CAF,
      keyId: 999,
      environment: null,
      siiSignature: 'unchecked',
      status: 'unchecked',
    })
    expect(result.documents[0].status).toBe('unchecked')
    expect(result.documents[1].status).toBe('valid')
    expect(result.status).toBe('unchecked')
  })

  test('an invalid check outweighs an unchecked one', () => {
    const tampered = issued(1, signedCaf({ keyId: 999 })).xml.replace(
      '<GiroRecep>Comercio</GiroRecep>',
      '<GiroRecep>Industria</GiroRecep>',
    )
    expect(only(tampered).status).toBe('invalid')
  })

  test('a document without a TED fails the stamp and the CAF', () => {
    const xml = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text.replace(/<TED[\s\S]*<\/TED>\n?/, ''),
    )
    const document = only(xml)
    expect(document.signature.valid).toBe(true)
    expect(document.ted).toEqual({ found: false, signatureValid: false, mismatches: [], valid: false })
    expect(document.caf).toEqual({
      found: false,
      keyId: null,
      environment: null,
      issuerRut: null,
      documentType: null,
      range: null,
      authorizationDate: null,
      mismatches: [],
      siiSignature: 'invalid',
      status: 'invalid',
    })
    expect(document.status).toBe('invalid')
  })

  test.each([
    ['a comment in the TED', (ted: string) => ted.replace('<DD>', '<!-- otro --><DD>')],
    ['a TED without FRMT', (ted: string) => ted.replace(/<FRMT[^>]*>[^<]*<\/FRMT>/, '')],
    ['a second TED', (ted: string) => `${ted}${ted}`],
  ])('%s is no TED', (_label, edit) => {
    const xml = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text.replace(/<TED[\s\S]*<\/TED>/, (ted) => edit(ted)),
    )
    expect(only(xml).ted).toMatchObject({ found: false, valid: false })
  })

  test('a TED whose CAF lacks its key is a stamp that cannot verify, with no CAF', () => {
    const xml = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text.replace(/<RSAPK>[\s\S]*?<\/RSAPK>/, ''),
    )
    const document = only(xml)
    expect(document.ted).toMatchObject({ found: true, signatureValid: false, valid: false })
    expect(document.caf).toMatchObject({ found: false, siiSignature: 'invalid', status: 'invalid' })
  })

  test('an envelope changed after it was signed fails its own signature, its documents stay valid', () => {
    const xml = envelopeOf([issued(1)]).replace(/<TmstFirmaEnv>[^<]*</, '<TmstFirmaEnv>2026-11-15T16:00:00<')
    const result = verify(xml)
    expect(result.envelope).toMatchObject({ found: true, digestValid: false, valid: false })
    expect(result.documents[0].status).toBe('valid')
    expect(result.status).toBe('invalid')
  })

  test('an envelope without its own signature is a failed check', () => {
    const xml = envelopeOf([issued(1)]).replace(
      /<\/SetDTE><Signature[\s\S]*<\/Signature><\/EnvioDTE>$/,
      '</SetDTE></EnvioDTE>',
    )
    const result = verify(xml)
    expect(result.envelope).toEqual({
      found: false,
      referenceId: null,
      digestValid: false,
      signatureValid: false,
      valid: false,
      signer: null,
    })
    expect(result.status).toBe('invalid')
  })
})

// A received document names the keys its stamp and its signature are checked with, and the cost of a check grows with
// the key, so a key larger than any CAF or certificate key is refused before its signature is tried.
describe('verifyReceivedDocuments: the size of a key the document names', () => {
  // Each case writes the CAF's own key with leading zero bytes, the same number, and the CAF key signs the stamp, so it
  // verifies whenever it is tried. The SII's signature over that CAF no longer verifies; that check is not the point.
  describe.each([
    ['modulus', 'M', 512],
    ['exponent', 'E', 4],
  ] as const)('a stamp whose CAF writes the %s of its key long', (_part, tag, limit) => {
    const stampWithKeyIn = (bytes: number): ReceivedDocument => {
      const caf = signedCaf()
      const cafXml = caf.xml.replace(new RegExp(`<${tag}>([^<]*)</${tag}>`), (_match, value: string) => {
        const raw = Buffer.from(value, 'base64')
        return `<${tag}>${Buffer.concat([Buffer.alloc(bytes - raw.length), raw]).toString('base64')}</${tag}>`
      })
      return only(stampedWith(1, caf, { fields: { caf: cafXml } }).xml)
    }

    test('at the bound, the stamp is checked and verifies', () => {
      expect(stampWithKeyIn(limit).ted).toEqual(VALID_TED)
    })

    test('one byte over, the stamp is not checked', () => {
      expect(stampWithKeyIn(limit + 1).ted).toEqual({ ...VALID_TED, signatureValid: false, valid: false })
    })
  })

  // A certificate writes its key with no leading zero, so the cases are a key whose exponent takes 4 bytes and one
  // whose exponent takes 5, each the certificate's own key, which signs the document.
  test.each([
    ['of 32 bits is checked and verifies', 4294967291n, true],
    ['of 33 bits is not checked', 4294967311n, false],
  ])('a signature whose certificate has an exponent %s', (_label, exponent, valid) => {
    const signer = signerWithExponent(exponent)
    const xml = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, undefined, undefined, signer)
    expect(only(xml).signature).toEqual({
      found: true,
      referenceId: 'DTE_T33F1',
      digestValid: true,
      signatureValid: valid,
      valid,
      signer: null,
    })
  })
})

describe('verifyReceivedDocuments: the inputs it takes', () => {
  test('a single DTE file, with or without its XML declaration', () => {
    const { xml } = issued(1)
    for (const input of [xml, `<?xml version="1.0" encoding="ISO-8859-1"?>\n${xml}\n`]) {
      const result = verify(input)
      expect(result.root).toBe('DTE')
      expect(result.envelope).toBeNull()
      expect(result.documents).toHaveLength(1)
      expect(result.documents[0]).toMatchObject({ xml, folio: 1, status: 'valid' })
      expect(result.status).toBe('valid')
    }
  })

  test('a DTE signed with only the SII namespace, with or without it in the envelope', () => {
    const signed = signedElsewhere(issued(1), ` xmlns="${SII_NS}"`)
    expect(only(signed).status).toBe('valid')
    const keeping = verify(envelopeAround([signed]))
    expect(keeping.documents[0]).toMatchObject({ xml: signed, status: 'valid' })
    const stripped = signed.replace(` xmlns="${SII_NS}"`, '')
    const relying = verify(envelopeAround([stripped]))
    expect(relying.documents[0]).toMatchObject({ xml: stripped, status: 'valid' })
    expect(relying.envelope?.valid).toBe(true)
  })

  test('a DTE signed with no namespace at all, as the example the SII publishes was', () => {
    const signed = signedElsewhere(issued(1), '')
    expect(only(signed).status).toBe('valid')
    expect(verify(envelopeAround([signed])).documents[0].status).toBe('valid')
  })

  test('a DTE that uses a prefix it inherits from the envelope verifies where it sits', () => {
    const signed = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`)
    const prefixed = signed.replace(` xmlns:xsi="${XSI_NS}" version="1.0">`, ' version="1.0" xsi:type="DTEDefType">')
    expect(verify(envelopeAround([prefixed])).documents[0]).toMatchObject({ xml: prefixed, status: 'valid' })
  })

  test('comments around the documents do not hide or add one', () => {
    const xml = envelopeOf([issued(1)]).replace('<DTE ', '<!-- <DTE>nada</DTE> --><DTE ')
    expect(verify(xml).documents).toHaveLength(1)
  })

  test('an EnvioBOLETA of receipts', () => {
    const caf = signedCaf({ type: 39, to: 1000 })
    const receipt = issueDocument({
      document: {
        type: 39,
        folio: 10,
        issueDate: '2026-11-15',
        issuer: invoiceInput(10).issuer,
        items: [{ name: 'Café', unitPrice: 1500 }],
        pricesIncludeVat: true,
      },
      caf,
      certificate,
      now: FIXED_NOW,
    })
    const xml = signEnvelope(
      createEnvelope({
        kind: 'receipt',
        documents: [receipt],
        cover: { issuerRut: ISSUER_RUT, senderRut: ISSUER_RUT, resolutionDate: '2026-01-15', resolutionNumber: 0 },
        now: FIXED_NOW,
      }),
      certificate,
    ).xml
    const result = verify(xml)
    expect(result.root).toBe('EnvioBOLETA')
    expect(result.documents[0]).toMatchObject({
      type: 39,
      receiverRut: '66666666-6',
      totalAmount: 1500,
      status: 'valid',
    })
  })

  test('a settlement invoice, signed over its Liquidacion', () => {
    const settlement = issued(
      3,
      signedCaf({ type: 43 }),
      invoiceInput(3, {
        type: 43,
        items: [{ name: 'Venta', unitPrice: 1000, settledDocumentType: '33' }],
        commissions: [{ kind: 'commission', description: 'Comisión', netValue: 100 }],
      }),
    )
    expect(only(settlement.xml)).toMatchObject({ id: 'DTE_T43F3', type: 43, status: 'valid' })
  })

  test('a settlement invoice whose charges exceed what it settles: its negative total is read, and matches its stamp', () => {
    const settlement = issued(
      4,
      signedCaf({ type: 43 }),
      invoiceInput(4, {
        type: 43,
        items: [{ name: 'Venta', unitPrice: 1000, settledDocumentType: '33' }],
        commissions: [{ kind: 'commission', description: 'Comisión', netValue: 2000 }],
      }),
    )
    expect(settlement.xml).toContain('<MntTotal>-1190</MntTotal>')
    expect(settlement.xml).toContain('<MNT>-1190</MNT>')
    expect(only(settlement.xml)).toMatchObject({
      id: 'DTE_T43F4',
      type: 43,
      totalAmount: -1190,
      ted: { found: true, signatureValid: true, mismatches: [], valid: true },
      status: 'valid',
    })
    const tampered = only(settlement.xml.replace('<MNT>-1190</MNT>', '<MNT>1190</MNT>'))
    expect(tampered.ted.mismatches).toEqual(['totalAmount'])
  })

  test('a settlement invoice that totals zero is valid too', () => {
    const settlement = issued(
      5,
      signedCaf({ type: 43 }),
      invoiceInput(5, {
        type: 43,
        items: [{ name: 'Venta', unitPrice: 1000, settledDocumentType: '33' }],
        commissions: [{ kind: 'commission', description: 'Comisión', netValue: 1000 }],
      }),
    )
    expect(settlement.xml).toContain('<MNT>0</MNT>')
    expect(only(settlement.xml)).toMatchObject({ totalAmount: 0, status: 'valid' })
  })

  test('fields the header lacks or does not give as numbers are null, and fail what compares them', () => {
    const xml = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text
        .replace('<FchEmis>2026-11-15</FchEmis>', '')
        .replace('<RUTRecep>12345678-5</RUTRecep>', '')
        .replace('<Folio>1</Folio>', '<Folio>uno</Folio>')
        .replace('<MntTotal>172550</MntTotal>', '<MntTotal>1.5</MntTotal>'),
    )
    const document = only(xml)
    expect(document).toMatchObject({ folio: null, issueDate: null, receiverRut: null, totalAmount: null })
    expect(document.ted.mismatches).toEqual(['folio', 'issueDate', 'receiverRut', 'totalAmount'])
    expect(document.caf.mismatches).toEqual(['folio'])
  })

  test('a stamp whose writer escaped its texts otherwise still verifies, its CAF too', () => {
    const caf = signedCaf({ businessName: 'COMERCIAL ÑANDÚ SPA' })
    const signed = stampedWith(1, caf, { fields: { receiverName: 'Rapel & Cía' } }).xml
    expect(only(signed).status).toBe('valid')
    // Character references, hexadecimal and decimal, where the signer wrote the characters themselves.
    const rewritten = signed.replace(/Ñ/g, '&#xD1;').replace(/Ú/g, '&#218;').replace('Cía', 'C&#xED;a')
    expect(rewritten).not.toBe(signed)
    const document = only(rewritten)
    expect(document.signature.valid).toBe(true)
    expect(document.ted).toEqual(VALID_TED)
    expect(document.caf).toMatchObject({ siiSignature: 'valid', status: 'valid' })
  })

  test('RUTs compare by value whatever their dots, and a wrong check digit differs', () => {
    const dotted = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text.replace('<RUTEmisor>76543210-3</RUTEmisor>', '<RUTEmisor>76.543.210-3</RUTEmisor>'),
    )
    const document = only(dotted)
    expect(document.issuerRut).toBe('76.543.210-3')
    expect(document.ted.mismatches).toEqual([])
    expect(document.caf.mismatches).toEqual([])
    const wrong = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text.replace('<RUTEmisor>76543210-3</RUTEmisor>', '<RUTEmisor>76543210-K</RUTEmisor>'),
    )
    expect(only(wrong).ted.mismatches).toEqual(['issuerRut'])
    expect(only(wrong).caf.mismatches).toEqual(['issuerRut'])
  })

  test('a signed element without an ID has a null id and a signature that points nowhere', () => {
    const document = only(issued(1).xml.replace(' ID="DTE_T33F1"', ''))
    expect(document.id).toBeNull()
    expect(document.signature).toMatchObject({ found: true, digestValid: false, valid: false })
  })
})

describe('verifyReceivedDocuments: the bytes checked are the bytes read', () => {
  const genuine = issued(1)
  const dd = /<DD>[\s\S]*<\/DD>/.exec(genuine.xml)![0]
  const frmt = /<FRMT[\s\S]*<\/FRMT>/.exec(genuine.xml)![0]
  const caf = /<CAF[\s\S]*<\/CAF>/.exec(dd)![0]
  const da = /<DA>[\s\S]*<\/DA>/.exec(caf)![0]
  const frma = /<FRMA[\s\S]*<\/FRMA>/.exec(caf)![0]
  // The amount a forger wants, in the header and in a DD of their own; the genuine DD and its signature ride along.
  const forgedDd = dd.replace('<MNT>172550</MNT>', '<MNT>999</MNT>')
  const forged = (ted: string): string =>
    signedElsewhere(genuine, ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text.replace(/<TED[\s\S]*<\/TED>/, () => ted).replace('<MntTotal>172550</MntTotal>', '<MntTotal>999</MntTotal>'),
    )

  test('the genuine stamp, put back the same way, passes', () => {
    const document = only(forged(`<TED version="1.0">${dd}${frmt}</TED>`))
    expect(document.ted).toEqual({ ...VALID_TED, mismatches: ['totalAmount'], valid: false })
    expect(only(signedElsewhere(genuine, ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`)).status).toBe('valid')
  })

  test.each([
    ['a genuine DD inside another child of the TED', `<X>${dd}</X>${forgedDd}${frmt}`],
    ['a second DD before the genuine one', `${forgedDd}${dd}${frmt}`],
    ['a second DD after the genuine one', `${dd}${forgedDd}${frmt}`],
    ['a genuine DD after the FRMT', `${forgedDd}${frmt}<X>${dd}</X>`],
    ['a second FRMT', `${forgedDd}${frmt}${frmt}`],
    ['the FRMT before the DD', `${frmt}${forgedDd}`],
    ['another child in the TED', `${forgedDd}${frmt}<X/>`],
  ])('%s is no stamp', (_label, content) => {
    const document = only(forged(`<TED version="1.0">${content}</TED>`))
    expect(document.ted).toMatchObject({ found: false, valid: false })
    expect(document.caf).toMatchObject({ found: false, status: 'invalid' })
    expect(document.status).toBe('invalid')
  })

  test.each([
    ['a prefixed DD beside the real one', `<x:DD xmlns:x="${SII_NS}">${dd.slice(4, -5)}</x:DD>${forgedDd}${frmt}`],
    ['the genuine DD prefixed, as the only DD', `<x:DD xmlns:x="${SII_NS}">${dd.slice(4, -5)}</x:DD>${frmt}`],
    ['a namespace declared inside the TED', `${forgedDd.replace('<DD>', `<DD xmlns="${SII_NS}">`)}${frmt}`],
    ['a name that begins like DD', `<DDX>${dd.slice(4, -5)}</DDX>${forgedDd}${frmt}`],
    ['a CDATA section in the DD', `${dd.replace(/<TSTED>([^<]*)</, '<TSTED><![CDATA[$1]]><')}${frmt}`],
  ])('%s is no stamp', (_label, content) => {
    expect(only(forged(`<TED version="1.0">${content}</TED>`)).ted).toMatchObject({ found: false, valid: false })
  })

  test('a prefixed CAF beside the forged one makes the TED no stamp', () => {
    const prefixed = `<x:CAF xmlns:x="${SII_NS}">${caf.slice(caf.indexOf('>') + 1, -6)}</x:CAF>${forgedCaf.xml}`
    const document = only(stampedWith(1, forgedCaf, { fields: { caf: prefixed } }).xml)
    expect(document.ted).toMatchObject({ found: false, valid: false })
    expect(document.caf.found).toBe(false)
  })

  test('a self-closing DD is a stamp with nothing to verify', () => {
    const document = only(forged(`<TED version="1.0"><DD/>${frmt}</TED>`))
    expect(document.ted).toMatchObject({ found: true, signatureValid: false, valid: false })
    expect(document.caf.found).toBe(false)
  })

  test('a prefixed TED beside the real one is no stamp', () => {
    const ted = /<TED[\s\S]*<\/TED>/.exec(genuine.xml)![0]
    const prefixed = `<x:TED xmlns:x="${SII_NS}" version="1.0">${dd}${frmt}</x:TED>`
    expect(only(forged(`${ted}${prefixed}`)).ted.found).toBe(false)
  })

  test('a genuine DD in an attribute value is only text: the DD read is the one checked', () => {
    const document = only(
      forged(`<TED version="1.0">${forgedDd}${frmt.replace('<FRMT ', `<FRMT nota="${dd.replace(/"/g, "'")}" `)}</TED>`),
    )
    expect(document.ted).toMatchObject({ found: true, signatureValid: false, valid: false })
  })

  test('an attribute on the DD is part of the bytes checked', () => {
    const document = only(forged(`<TED version="1.0">${dd.replace('<DD>', '<DD nota="x">')}${frmt}</TED>`))
    expect(document.ted).toMatchObject({ found: true, signatureValid: false, valid: false })
  })

  // A DD signed with a CAF key the forger holds, carrying a genuine CAF for its FRMA and a forged one for its fields.
  const forgedCaf = signedCaf({ tamperAfterSigning: true })
  const withCaf = (cafPart: string): string => stampedWith(1, forgedCaf, { fields: { caf: cafPart } }).xml

  test.each([
    ['a genuine CAF inside another child of the DD', `<X>${caf}</X>${forgedCaf.xml}`],
    ['a second CAF', `${forgedCaf.xml}${caf}`],
    ['a genuine DA inside the DD, outside the CAF', `<X>${da}</X>${forgedCaf.xml}`],
    ['a second DA in the CAF', forgedCaf.xml.replace('<DA>', `${da}<DA>`)],
    ['a second FRMA in the CAF', forgedCaf.xml.replace('</CAF>', `${frma}</CAF>`)],
    ['a DA inside another child of the CAF', caf.replace(/<DA>[\s\S]*<\/DA>/, (value) => `<X>${value}</X>`)],
    ['an FRMA inside another child of the CAF', caf.replace(/<FRMA[\s\S]*<\/FRMA>/, (value) => `<X>${value}</X>`)],
    ['a name that begins like CAF holding a genuine DA', `<CAFE>${da}</CAFE>${forgedCaf.xml}`],
    ['a self-closing CAF', '<CAF version="1.0"/>'],
  ])('%s is no CAF, and the stamp cannot verify', (_label, cafPart) => {
    const document = only(withCaf(cafPart))
    expect(document.ted).toMatchObject({ found: true, signatureValid: false, valid: false })
    expect(document.caf).toMatchObject({ found: false, siiSignature: 'invalid', status: 'invalid' })
    expect(document.status).toBe('invalid')
  })
})

describe('verifyReceivedDocuments: each text is its element', () => {
  test('a DTE hidden in an attribute value, beside a real one the text cannot see, is not paired with it', () => {
    const real = issued(1).xml
    const forged = issued(2).xml
    // The validator and xmldom accept `<` in an attribute value; `/>` in one hides a start tag from a reader of text.
    const hidden = real.replace('<DTE ', '<DTE nota="/>" ')
    const xml = envelopeAround([hidden]).replace(
      '<Caratula version="1.0">',
      () => `<Caratula nota="${forged.replace(/"/g, "'")}" version="1.0">`,
    )
    const result = verify(xml)
    expect(result.documents).toHaveLength(1)
    expect(result.documents[0]).toMatchObject({ xml: hidden, folio: 1 })
  })

  // Searching the text for each `<DTE` took quadratic time: 0.2 MB of these took 3 s, so 2 MB would take minutes.
  test('elements nested deeper than any document are XML_PARSE_FAILED, never a stack overflow', () => {
    const nested = (depth: number): string => `<DTE>${'<a>'.repeat(depth)}${'</a>'.repeat(depth)}</DTE>`
    for (const depth of [100, 5000, 20000])
      expectFailure(() => verify(nested(depth)), 'XML_PARSE_FAILED', { reason: 'nested deeper than 100 elements' })
  })

  test('megabytes of start and closing tags in attribute values are read in linear time', () => {
    const xml = envelopeOf([issued(1)]).replace(
      '</SetDTE>',
      `<Extra a="${'<DTE '.repeat(200000)}" b="${'</DTE'.repeat(200000)}" c="${'<TED <DD <CAF '.repeat(70000)}"/></SetDTE>`,
    )
    expect(xml.length).toBeGreaterThan(2_900_000)
    const started = Date.now()
    expect(verify(xml).documents).toHaveLength(1)
    expect(Date.now() - started).toBeLessThan(5000)
  }, 15000)

  test('positions hold across CR LF, a byte order mark and characters outside the BMP', () => {
    const { xml } = issued(1)
    const crlf = `\u{FEFF}<?xml version="1.0" encoding="ISO-8859-1"?>\r\n<!-- \u{1F600} -->\r\n${xml}\r\n`
    expect(verify(crlf).documents[0]).toMatchObject({ xml, status: 'valid' })
  })
})

describe('verifyReceivedDocuments: the node checked is the node read', () => {
  // A review's attack on reading each DTE's text by position: a valid DTE in a comment just before the real one, and a
  // comment with U+2029 after the real one's start tag, where xmldom's column count restarts. Comments are outside
  // C14N, so every signature still holds.
  const decoyed = (envelope: string, decoy: string): string => {
    const start = envelope.indexOf('<DTE')
    const tagEnd = envelope.indexOf('>', start) + 1
    const head = `${envelope.slice(0, start)}<!--${decoy}-->`
    const lineStart = head.lastIndexOf('\n') + 1
    const pad = lineStart + head.length - (start + 4) - 1 - (head.length + tagEnd - start) - 4
    return `${head}${envelope.slice(start, tagEnd)}<!--${'x'.repeat(pad)}\u{2029}-->${envelope.slice(tagEnd)}`
  }
  const decoy = issued(2).xml

  test('a genuine envelope with a decoy in a comment reports its own document', () => {
    const result = verify(decoyed(envelopeOf([issued(1)]), decoy))
    expect(result.documents).toHaveLength(1)
    expect(result.documents[0]).toMatchObject({ folio: 1, status: 'valid' })
    expect(result.status).toBe('valid')
  })

  test('a forged document cannot hide behind a decoy in a comment', () => {
    const forged = stampedWith(1, signedCaf(), { dd: (dd) => dd.replace(/<MNT>\d+<\/MNT>/, '<MNT>999</MNT>') }).xml
    const result = verify(decoyed(envelopeAround([forged]), decoy))
    expect(result.documents).toHaveLength(1)
    expect(result.documents[0]).toMatchObject({ folio: 1, ted: { signatureValid: false }, status: 'invalid' })
    expect(result.documents[0].xml).not.toBe(decoy)
    expect(result.status).toBe('invalid')
  })

  test.each([
    ['a lone CR', '\r'],
    ['NEL', '\x85'],
    ['CR NEL', '\r\x85'],
    ['LS', '\u{2028}'],
    ['PS', '\u{2029}'],
  ])('%s in text and around tags changes nothing', (_label, mark) => {
    const signed = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text
        .replace('<GiroRecep>Comercio</GiroRecep>', `<GiroRecep>Comer${mark}cio</GiroRecep>`)
        .replace('</Encabezado>', `</Encabezado>${mark}`),
    )
    expect(only(signed)).toMatchObject({ folio: 1, status: 'valid' })
    const envelope = envelopeAround([`${mark}${signed}${mark}`])
    const result = verify(envelope)
    expect(result.documents).toHaveLength(1)
    expect(result.documents[0]).toMatchObject({ folio: 1, status: 'valid' })
    expect(result.status).toBe('valid')
  })

  // XML 1.0 has U+0085 for a character, so the issuer's keys signed it as itself: the CAF's over the stamp and the SII's
  // over the CAF. What is reported writes it as a reference, and verifies again.
  test('a stamp and a CAF signed over a raw U+0085 are valid, and so is the document written from the element', () => {
    const caf = signedCaf({ businessName: 'COMERCIAL\u0085ANDINA SPA' })
    const { xml } = stampedWith(1, caf, {
      writtenDd: (dd) => dd.replace('<IT1>Licencia<', '<IT1>LICENCIA\u0085ANUAL<'),
    })
    const document = only(xml)
    expect(document).toMatchObject({ signature: VALID_SIGNATURE, ted: VALID_TED, caf: VALID_CAF, status: 'valid' })
    expect(document.xml).toContain('<IT1>LICENCIA&#x85;ANUAL</IT1>')
    expect(only(document.xml)).toMatchObject({ ted: VALID_TED, caf: VALID_CAF, status: 'valid', xml: document.xml })
    expect(only(xml.replace('LICENCIA\u0085', 'LICENCIA\n'))).toMatchObject({
      signature: { digestValid: false },
      ted: { signatureValid: false },
      status: 'invalid',
    })
  })

  // Written as references, NEL and LS read the same to a reader that takes the raw characters for line ends, as XML 1.1
  // does and xmldom by default.
  test.each([
    ['NEL', '&#x85;'],
    ['LS', '&#x2028;'],
  ])('a %s reference stays itself in text and attribute values, both ways', (_label, reference) => {
    const signedWith = (text: string, attribute: string): string =>
      signedElsewhere(issued(1), ` xmlns="${SII_NS}"`, (xml) =>
        xml.replace('<GiroRecep>Comercio</GiroRecep>', `<GiroRecep nota="a${attribute}b">Comer${text}cio</GiroRecep>`),
      )
    // A line feed swapped for the reference after signing, in the text or in the attribute, fails.
    const signedWithLf = signedWith('\n', '&#xA;')
    for (const tampered of [
      signedWithLf.replace('Comer\ncio', `Comer${reference}cio`),
      signedWithLf.replace('a&#xA;b', `a${reference}b`),
    ]) {
      expect(tampered).not.toBe(signedWithLf)
      expect(verifyDocumentSignature(tampered).valid).toBe(false)
      expect(only(tampered).signature.valid).toBe(false)
    }
    // A document signed with the reference itself verifies, and its xml keeps it.
    const genuine = only(signedWith(reference, reference))
    expect(genuine.status).toBe('valid')
    expect(genuine.xml).toContain(`<GiroRecep nota="a${reference}b">Comer${reference}cio</GiroRecep>`)
  })

  test('a closing DTE tag in a comment, an instruction or a CDATA section inside the document is only text', () => {
    const signed = signedElsewhere(issued(1), ` xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}"`, (text) =>
      text
        .replace('<Encabezado>', '<!-- </DTE> --><?nota </DTE>?><Encabezado>')
        .replace('<GiroRecep>Comercio</GiroRecep>', '<GiroRecep><![CDATA[Comercio </DTE>]]></GiroRecep>'),
    )
    const document = verify(envelopeAround([signed])).documents[0]
    expect(document.status).toBe('valid')
    // `xml` is written from the element: the comment and the instruction stay, the CDATA section becomes escaped text.
    expect(document.xml).toContain('<!-- </DTE> --><?nota </DTE>?><Encabezado>')
    expect(document.xml).toContain('<GiroRecep>Comercio &lt;/DTE&gt;</GiroRecep>')
  })

  test('xml is the element written from the DOM, which reads back the same', () => {
    const { xml } = issued(1)
    const quoted = xml.replace('<GiroRecep>Comercio</GiroRecep>', '<GiroRecep>Comercio &#x41;</GiroRecep>')
    expect(only(quoted).xml).toBe(xml.replace('<GiroRecep>Comercio</GiroRecep>', '<GiroRecep>Comercio A</GiroRecep>'))
  })
})

describe('verifyReceivedDocuments: an export document', () => {
  const exported = (): string => issued(5, signedCaf({ type: 110 }), exportInput(5)).xml

  test('is read under Exportaciones, with a total that has decimals, and its signature, stamp and CAF verify', () => {
    const document = only(exported())
    expect(document).toMatchObject({ id: 'DTE_T110F5', type: 110, folio: 5, totalAmount: 1234.5, status: 'valid' })
    expect(document.signature).toEqual({ ...VALID_SIGNATURE, referenceId: 'DTE_T110F5' })
    expect(document.ted).toEqual(VALID_TED)
    expect(document.caf).toEqual({ ...VALID_CAF, documentType: 110 })
  })

  test('its stamp is compared by the value of its total: rounded to a whole number it is a mismatch', () => {
    const xml = exported()
    expect(xml).toContain('<MNT>1234.5</MNT>')
    expect(only(xml.replace('<MNT>1234.5</MNT>', '<MNT>1235</MNT>')).ted.mismatches).toEqual(['totalAmount'])
    expect(only(xml.replace('<MNT>1234.5</MNT>', '<MNT>1234.50</MNT>')).ted.mismatches).toEqual([])
    expect(only(xml.replace('<MNT>1234.5</MNT>', '<MNT>USD</MNT>')).ted.mismatches).toEqual(['totalAmount'])
  })

  test('a Documento still reads its total as a whole number only', () => {
    const xml = issued(1).xml
    const total = /<MntTotal>(\d+)<\/MntTotal>/.exec(xml)?.[1]
    expect(only(xml.replace(`<MntTotal>${total}</MntTotal>`, `<MntTotal>${total}.5</MntTotal>`)).totalAmount).toBeNull()
  })
})

describe('verifyReceivedDocuments: the environment', () => {
  const production = { siiKeys: { 300: TEST_SII_KEYS[100] } }

  test('in production by default, a certification CAF is invalid, with the mismatch environment', () => {
    const document = verifyReceivedDocuments(issued(1).xml, { siiKeys: TEST_SII_KEYS }).documents[0]
    expect(document.caf).toEqual({ ...VALID_CAF, mismatches: ['environment'], status: 'invalid' })
    expect(document.status).toBe('invalid')
  })

  test('a production CAF passes in production and is invalid in certification', () => {
    const { xml } = issued(1, signedCaf({ keyId: 300 }))
    const valid = verifyReceivedDocuments(xml, production).documents[0]
    expect(valid.caf).toEqual({ ...VALID_CAF, keyId: 300, environment: 'production' })
    expect(valid.status).toBe('valid')
    const other = verifyReceivedDocuments(xml, { ...production, environment: 'certification' }).documents[0]
    expect(other.caf).toMatchObject({ environment: 'production', mismatches: ['environment'], status: 'invalid' })
  })
})

describe('verifyReceivedDocuments: malformed input throws', () => {
  test.each([
    ['empty text', ''],
    ['blank text', '  \n'],
    ['text that is not XML', 'no es XML'],
    ['XML that is not well formed', '<DTE version="1.0"><Documento>'],
  ])('%s is XML_PARSE_FAILED', (_label, xml) => {
    expectFailure(() => verify(xml), 'XML_PARSE_FAILED')
  })

  test('a value that is not a string is XML_PARSE_FAILED', () => {
    expectFailure(() => verifyReceivedDocuments(undefined as unknown as string), 'XML_PARSE_FAILED')
  })

  test('another root is XML_PARSE_FAILED, naming it', () => {
    expectFailure(() => verify('<EnvioLibro version="1.0"/>'), 'XML_PARSE_FAILED', {
      field: 'root',
      root: 'EnvioLibro',
    })
  })

  test('an envelope without SetDTE is XML_PARSE_FAILED', () => {
    expectFailure(() => verify(`<EnvioDTE xmlns="${SII_NS}" version="1.0"/>`), 'XML_PARSE_FAILED', { field: 'SetDTE' })
  })

  test('an envelope with a second SetDTE is XML_PARSE_FAILED, whichever one is signed', () => {
    const xml = envelopeOf([issued(1)])
    const set = /<SetDTE[\s\S]*<\/SetDTE>/.exec(xml)![0]
    const decoy = set.replace(/ ID="[^"]*"/, ' ID="Otro"')
    expectFailure(() => verify(xml.replace(set, () => `${decoy}${set}`)), 'XML_PARSE_FAILED', { field: 'SetDTE' })
  })

  test('an envelope without documents is ENVELOPE_EMPTY', () => {
    const xml = `<EnvioDTE xmlns="${SII_NS}" version="1.0"><SetDTE ID="S"><Caratula version="1.0"/></SetDTE></EnvioDTE>`
    expectFailure(() => verify(xml), 'ENVELOPE_EMPTY')
  })

  test.each([
    [
      'a DTE inside another element',
      (xml: string) =>
        xml.replace(
          '<Caratula version="1.0">',
          `<Caratula version="1.0"><Extra><DTE version="1.0"><Documento ID="X"/></DTE></Extra>`,
        ),
    ],
    [
      'a prefixed DTE',
      (xml: string) => xml.replace('</SetDTE>', `<x:DTE xmlns:x="${SII_NS}" version="1.0"/></SetDTE>`),
    ],
  ])('%s is XML_PARSE_FAILED', (_label, edit) => {
    expectFailure(() => verify(edit(envelopeOf([issued(1)]))), 'XML_PARSE_FAILED', { field: 'DTE' })
  })

  test.each([
    [
      'before the others',
      (xml: string) => xml.replace('<Caratula version="1.0">', '<DTE version="1.0"/><Caratula version="1.0">'),
    ],
    ['after the others', (xml: string) => xml.replace('</SetDTE>', '<DTE version="1.0"/></SetDTE>')],
  ])('an empty DTE %s is XML_PARSE_FAILED', (_label, edit) => {
    expectFailure(() => verify(edit(envelopeOf([issued(1)]))), 'XML_PARSE_FAILED')
  })

  test.each([
    ['an internal subset that declares an entity', '<!DOCTYPE EnvioDTE [<!ENTITY e "<DTE/>">]>'],
    ['an external id', '<!DOCTYPE EnvioDTE SYSTEM "EnvioDTE.dtd">'],
  ])('a DOCTYPE with %s is XML_PARSE_FAILED, before it is parsed', (_label, doctype) => {
    const xml = envelopeOf([issued(1)]).replace('<EnvioDTE ', `${doctype}<EnvioDTE `)
    expectFailure(() => verify(xml), 'XML_PARSE_FAILED', { field: 'DOCTYPE' })
  })

  test('a Documento with a prefix is XML_PARSE_FAILED, beside the real one or alone', () => {
    const { xml } = issued(1)
    const prefixed = xml.replace('</Documento>', `</Documento><x:Documento xmlns:x="${SII_NS}" ID="Otro"/>`)
    expectFailure(() => verify(prefixed), 'XML_PARSE_FAILED', { field: 'Documento' })
    const alone = xml
      .replace('<Documento ', `<x:Documento xmlns:x="${SII_NS}" `)
      .replace('</Documento>', '</x:Documento>')
    expectFailure(() => verify(alone), 'XML_PARSE_FAILED', { field: 'Documento' })
  })

  test('a DTE without one Documento, Liquidacion or Exportaciones is XML_PARSE_FAILED, with its index', () => {
    const second = issued(2)
      .xml.replace(/<Documento /, '<Boleta ')
      .replace('</Documento>', '</Boleta>')
    expectFailure(() => verify(envelopeAround([issued(1).xml, second])), 'XML_PARSE_FAILED', {
      field: 'Documento',
      index: 1,
    })
  })
})

// A signature that verifies says that whoever holds the key of the certificate it carries signed the element, and
// anyone can make a certificate. Who signed is said only when a certificate the caller trusts vouches for that one.
describe('verifyReceivedDocuments: who signed', () => {
  const authorityA = authority('ENTIDAD CERTIFICADORA UNO')
  const authorityB = authority('ENTIDAD CERTIFICADORA DOS')
  const person = signerOf({ issuer: authorityA, rut: '14625621-K', name: 'PEDRO PRUEBA SOTO' })
  const signedBy = (signer: { readonly certificate: Certificate }, timestamp?: string): string =>
    issueDocument({
      document: invoiceInput(21),
      caf: signedCaf(),
      certificate: signer.certificate,
      now: FIXED_NOW,
      timestamp,
    }).xml
  const signerWith = (xml: string, trustedCertificates: readonly (string | Uint8Array)[]) =>
    verifyReceivedDocuments(xml, { ...options, trustedCertificates }).documents[0].signature
  const PERSON = {
    rut: '14625621-K',
    name: 'PEDRO PRUEBA SOTO',
    notBefore: '2026-01-01T00:00:00.000Z',
    notAfter: '2028-01-01T00:00:00.000Z',
    inForceWhenSigned: true,
  }

  test('without trusted certificates no signer is reported, on the documents or on the envelope', () => {
    const result = verify(envelopeOf([issued(1)]))
    expect(result.envelope).toMatchObject({ valid: true, signer: null })
    expect(result.documents[0].signature).toMatchObject({ valid: true, signer: null })
    expect(
      verifyReceivedDocuments(signedBy(person), { ...options, trustedCertificates: [] }).documents[0].signature,
    ).toMatchObject({
      valid: true,
      signer: null,
    })
  })

  test('a certificate the trusted authority issued reports who it names', () => {
    expect(signerWith(signedBy(person), [authorityA.pem])).toEqual({
      ...VALID_SIGNATURE,
      referenceId: 'DTE_T33F21',
      signer: PERSON,
    })
  })

  test('the authority is taken as PEM, as a PEM with several certificates, and as DER bytes', () => {
    const xml = signedBy(person)
    expect(signerWith(xml, [`${authorityB.pem}\n${authorityA.pem}`]).signer).toEqual(PERSON)
    expect(signerWith(xml, [authorityB.der, authorityA.der]).signer).toEqual(PERSON)
    expect(signerWith(xml, [authorityB.pem, authorityB.der]).signer).toBeNull()
  })

  test('the signer`s own certificate may be the trusted one, and the envelope reports its signer too', () => {
    const result = verifyReceivedDocuments(envelopeOf([issued(1)]), {
      ...options,
      trustedCertificates: [fixtureText('cert.pem')],
    })
    const holder = { rut: ISSUER_RUT, name: 'CAROLINA VALDES ROJAS', inForceWhenSigned: true }
    expect(result.envelope?.signer).toMatchObject(holder)
    expect(result.documents[0].signature.signer).toMatchObject(holder)
    expect(result.documents[0].signature.signer?.notAfter).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  })

  test('a certificate that names no RUT, or no name, reports none', () => {
    const anonymous = signerOf({ issuer: authorityA, name: 'SIN RUT' })
    expect(signerWith(signedBy(anonymous), [authorityA.pem]).signer).toMatchObject({ rut: null, name: 'SIN RUT' })
    const nameless = signerOf({ issuer: authorityA, rut: '14625621-K', name: null })
    expect(signerWith(signedBy(nameless), [authorityA.pem]).signer).toMatchObject({ rut: '14625621-K', name: null })
  })

  // What anyone can make: a certificate that names whoever it likes.
  test('a certificate nobody trusted issued reports no signer, whatever it names', () => {
    const selfMade = signerOf({ issuer: null, rut: '14625621-K', name: 'PEDRO PRUEBA SOTO' })
    const forged = signerWith(signedBy(selfMade), [authorityA.pem])
    expect(forged).toMatchObject({ ...VALID_SIGNATURE, signer: null })
    // An authority of the same name with another key: its certificates are not the trusted authority's.
    const impostor = authority('ENTIDAD CERTIFICADORA UNO', 'impostor')
    const underImpostor = signerOf({ issuer: impostor, rut: '14625621-K', name: 'PEDRO PRUEBA SOTO' })
    expect(signerWith(signedBy(underImpostor), [authorityA.pem])).toMatchObject({ ...VALID_SIGNATURE, signer: null })
    expect(signerWith(signedBy(underImpostor), [impostor.pem]).signer).toEqual(PERSON)
    // Issued by another authority than the trusted one.
    expect(signerWith(signedBy(person), [authorityB.pem]).signer).toBeNull()
  })

  // Trusting one signer's certificate is not trusting whatever its holder signs with it.
  test('a trusted certificate that is not an authority vouches for itself alone', () => {
    const trusted = signerOf({ issuer: authorityB, rut: '14625621-K' })
    const minted = signerOf({ issuer: asIssuer(trusted), rut: '11111111-1', name: 'OTRA PERSONA' })
    expect(signerWith(signedBy(trusted), [trusted.pem]).signer).toMatchObject({ rut: '14625621-K' })
    expect(signerWith(signedBy(minted), [trusted.pem])).toMatchObject({ ...VALID_SIGNATURE, signer: null })
    // The same certificate issued by a real authority of that name is taken, so the refusal is of the issuer.
    const real = authority('PEDRO PRUEBA SOTO', 'authority')
    const underReal = signerOf({ issuer: real, rut: '11111111-1', name: 'OTRA PERSONA' })
    expect(signerWith(signedBy(underReal), [real.pem]).signer).toMatchObject({ rut: '11111111-1' })
  })

  test('an authority is one by its basic constraints, and by its key usage when it states one', () => {
    const issuedBy = (issuer: Authority) => signerWith(signedBy(signerOf({ issuer, rut: '14625621-K' })), [issuer.pem])
    // No key usage: the basic constraints say it.
    expect(issuedBy(authority('ENTIDAD SIMPLE', '', [{ name: 'basicConstraints', cA: true }])).signer).toEqual(PERSON)
    // A key usage that leaves out the signing of certificates.
    const noSigning = [
      { name: 'basicConstraints', cA: true },
      { name: 'keyUsage', digitalSignature: true },
    ]
    expect(issuedBy(authority('ENTIDAD SIN FIRMA', '', noSigning)).signer).toBeNull()
    // Basic constraints that say it is not one, and none at all.
    expect(issuedBy(authority('NO ES ENTIDAD', '', [{ name: 'basicConstraints', cA: false }])).signer).toBeNull()
    expect(issuedBy(authority('SIN RESTRICCIONES', '', [])).signer).toBeNull()
  })

  test('a certificate with a critical extension the check does not know reports no signer', () => {
    const odd = signerOf({
      issuer: authorityA,
      rut: '14625621-K',
      extensions: [{ name: 'extKeyUsage', critical: true, emailProtection: true }],
    })
    expect(signerWith(signedBy(odd), [authorityA.pem])).toMatchObject({ ...VALID_SIGNATURE, signer: null })
  })

  test('a signature that does not verify reports no signer, though its certificate is a trusted one', () => {
    const tampered = signedBy(person).replace('<MntTotal>', '<MntTotal>1')
    expect(signerWith(tampered, [authorityA.pem])).toMatchObject({ found: true, valid: false, signer: null })
  })

  test('whether the certificate was in force is held against the instant the document says it was signed', () => {
    const later = signerOf({
      issuer: authorityA,
      rut: '14625621-K',
      notBefore: '2027-01-01T00:00:00Z',
      notAfter: '2028-01-01T00:00:00Z',
    })
    // Signed in November 2026, before the certificate was in force.
    expect(signerWith(signedBy(later), [authorityA.pem]).signer).toMatchObject({
      rut: '14625621-K',
      inForceWhenSigned: false,
    })
    // The same certificate over a document that says it was signed inside its validity, and after it.
    expect(signerWith(signedBy(later, '2027-06-01T12:00:00'), [authorityA.pem]).signer?.inForceWhenSigned).toBe(true)
    expect(signerWith(signedBy(later, '2028-01-02T12:00:00'), [authorityA.pem]).signer?.inForceWhenSigned).toBe(false)
    // The first and the last instant count, read as Chile time: midnight UTC of January is 21:00 of the day before.
    expect(signerWith(signedBy(later, '2026-12-31T21:00:00'), [authorityA.pem]).signer?.inForceWhenSigned).toBe(true)
    expect(signerWith(signedBy(later, '2026-12-31T20:59:59'), [authorityA.pem]).signer?.inForceWhenSigned).toBe(false)
    expect(signerWith(signedBy(later, '2027-12-31T21:00:00'), [authorityA.pem]).signer?.inForceWhenSigned).toBe(true)
    expect(signerWith(signedBy(later, '2027-12-31T21:00:01'), [authorityA.pem]).signer?.inForceWhenSigned).toBe(false)
  })

  test('a document that states no instant that reads leaves it unknown', () => {
    expect(signerWith(signedBy(person, '2026-13-45T00:00:00'), [authorityA.pem]).signer).toEqual({
      ...PERSON,
      inForceWhenSigned: null,
    })
    expect(signerWith(signedBy(person, 'sin fecha'), [authorityA.pem]).signer?.inForceWhenSigned).toBeNull()
    // No `TmstFirma` at all, signed again without it.
    const bare = signEnveloped({
      xml: signedBy(person)
        .replace(/<Signature xmlns=[\s\S]*<\/Signature>/, '')
        .replace(/<TmstFirma>[^<]*<\/TmstFirma>/, ''),
      elementTag: 'Documento',
      rootTag: 'DTE',
      certificate: person.certificate,
    }).xml
    expect(bare).not.toContain('<TmstFirma>')
    expect(signerWith(bare, [authorityA.pem])).toMatchObject({
      valid: true,
      signer: { ...PERSON, inForceWhenSigned: null },
    })
  })

  // No signature covers the certificate a document carries: it is replaced here in a document already signed.
  const carrying = (base64: string): string =>
    signedBy(person).replace(
      /<X509Certificate>[^<]*<\/X509Certificate>/,
      `<X509Certificate>${base64}</X509Certificate>`,
    )

  test.each([
    ['notBefore', '260231000000Z'],
    ['notAfter', '270231000000Z'],
    ['notAfter', '281301000000Z'],
  ] as const)('a certificate whose %s is %s, a date no calendar has, is vouched for by nobody', (which, utcTime) => {
    const der = reissued(person.pem, authorityA, dated(which, utcTime))
    const xml = carrying(der.toString('base64'))
    expect(signerWith(xml, [authorityA.pem])).toMatchObject({ valid: true, signer: null })
    expect(signerWith(xml, [pemOfDer(der)])).toMatchObject({ valid: true, signer: null })
  })

  test('a certificate that is not the bytes its authority signed is not vouched for by it', () => {
    const base64 = person.certificate.certificateBase64
    expect(signerWith(carrying(base64), [authorityA.pem]).signer).toEqual(PERSON)
    // Its serial number, 2, written with a leading zero, and the two lengths that hold it one longer.
    const der = Buffer.from(base64, 'base64')
    const at = der.indexOf(Buffer.from([0x02, 0x01, 0x02, 0x30]))
    const longer = Buffer.concat([der.subarray(0, at), Buffer.from([0x02, 0x02, 0x00, 0x02]), der.subarray(at + 3)])
    for (const offset of [2, 6]) longer.writeUInt16BE(longer.readUInt16BE(offset) + 1, offset)
    expect(signerWith(carrying(longer.toString('base64')), [authorityA.pem]).signer).toBeNull()
    // A "=" where an "A" opens a group of four, which node-forge 1.4.5 and older read as it read the "A".
    expect(base64[16]).toBe('A')
    const padded = `${base64.slice(0, 16)}=${base64.slice(17)}`
    expect(signerWith(carrying(padded), [authorityA.pem]).signer).toBeNull()
  })

  // Nothing signs what comes after a certificate's signature: anyone could add it to somebody's certificate.
  test('a certificate with an element after its signature is no certificate, and its document does not verify', () => {
    const longer = withElementAfter(person.certificate.certificateBase64)
    const refused = { found: true, digestValid: true, signatureValid: false, valid: false, signer: null }
    expect(signerWith(carrying(longer.toString('base64')), [authorityA.pem])).toMatchObject(refused)
    expect(verify(carrying(longer.toString('base64'))).documents[0].signature).toMatchObject(refused)
    expectFailure(() => signerWith(signedBy(person), [longer]), 'INVALID_OPTION', {
      field: 'trustedCertificates',
      index: 0,
    })
  })

  const unknown = extended('1.3.6.1.4.1.99999.7', element('NULL', ''), true)

  test.each([
    ['issuerUniqueID', 1],
    ['subjectUniqueID', 2],
  ] as const)('the extensions of a certificate with an %s are read: its RUT, and a critical one', (_, which) => {
    const withId = identified(which, '\x01\x02')
    const issuedWith = (edit: FieldsEdit) =>
      signerWith(carrying(reissued(person.pem, authorityA, edit).toString('base64')), [authorityA.pem])
    expect(issuedWith(withId)).toMatchObject({ valid: true, signer: PERSON })
    // The extensions first, while they are in their usual place.
    const critical: FieldsEdit = (fields) => [unknown, withId].forEach((edit) => edit(fields))
    expect(issuedWith(critical)).toMatchObject({ valid: true, signer: null })
    // An authority with one is an authority.
    const authorityWithId = reissued(authorityA.pem, authorityA, withId)
    expect(signerWith(signedBy(person), [authorityWithId])).toMatchObject({ valid: true, signer: PERSON })
  })

  test('a key usage whose bits read as another value is still a key usage', () => {
    // The signing of certificates and of revocation lists, in two bytes: `06 00` is an empty object identifier too.
    const usage = extended('2.5.29.15', element('BITSTRING', '\0\x06\0'), true)
    const issuer = reissued(authorityA.pem, authorityA, usage)
    expect(signerWith(signedBy(person), [issuer]).signer).toEqual(PERSON)
  })

  test('an entry that is not a certificate is refused, with its position', () => {
    const refused = (trustedCertificates: readonly (string | Uint8Array)[], index: number): void =>
      expectFailure(
        () => verifyReceivedDocuments(signedBy(person), { ...options, trustedCertificates }),
        'INVALID_OPTION',
        { field: 'trustedCertificates', index },
      )
    refused(['no es un certificado'], 0)
    refused([authorityA.pem, ''], 1)
    refused([authorityA.pem, new Uint8Array([1, 2, 3])], 1)
    refused(['-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----'], 0)
    refused([authorityA.der, authorityA.pem, null as unknown as string], 2)
    refused([`-----BEGIN CERTIFICATE-----\nMIIB\n${authorityA.pem}`], 0)
  })
})
