import forge from 'node-forge'
import { isCertificateExpired, daysUntilExpiry } from '../src/certificate/certificate'
import { loadCertificateFromPem } from '../src/certificate/pem'
import { loadCertificateFromPkcs12 } from '../src/certificate/pkcs12'
import { certificateBase64, parseCertificatePem } from '../src/crypto/x509'
import { DteError } from '../src/errors'
import { fixtureBytes, fixtureText, FIXED_NOW, FIXTURE_PASSWORD } from './support/fixtures'
import {
  authority,
  context,
  dated,
  element,
  extended,
  identified,
  pemOfDer,
  reissued,
  signerOf,
  withElementAfter,
  type FieldsEdit,
} from './support/trust-fixtures'

const expectCode = (fn: () => unknown, code: string) => {
  try {
    fn()
    throw new Error('expected DteError')
  } catch (err) {
    expect(err).toBeInstanceOf(DteError)
    expect((err as DteError).code).toBe(code)
  }
}

describe('loadCertificateFromPkcs12', () => {
  test.each(['cert.pfx', 'cert-aes.pfx'])('%s: legacy and modern PKCS#12 both load', (file) => {
    const cert = loadCertificateFromPkcs12(fixtureBytes(file), FIXTURE_PASSWORD, { now: FIXED_NOW })
    expect(cert.rut).toBe('76543210-3')
    expect(cert.commonName).toBe('CAROLINA VALDES ROJAS')
    expect(cert.subject.O).toBe('COMERCIAL ANDINA SPA')
    expect(cert.notAfter.toISOString()).toBe('2046-01-01T00:00:00.000Z')
    expect(cert.privateKeyPem).toMatch(/^-----BEGIN RSA PRIVATE KEY-----/)
    expect(cert.certificatePem).toMatch(/^-----BEGIN CERTIFICATE-----/)
    expect(cert.chainPem).toBe(cert.certificatePem)
    expect(cert.certificateBase64).not.toMatch(/\s/)
    expect(cert.publicKey.exponent).toBe('AQAB')
    // The fixture names itself as its issuer.
    expect(cert.selfSigned).toBe(true)
  })

  test('wrong password', () => {
    expectCode(
      () => loadCertificateFromPkcs12(fixtureBytes('cert.pfx'), 'nope', { now: FIXED_NOW }),
      'CERT_PASSWORD_WRONG',
    )
  })

  test('garbage bytes', () => {
    expectCode(() => loadCertificateFromPkcs12(new Uint8Array([1, 2, 3]), 'x'), 'CERT_INVALID')
  })

  const fixtureKey = () => forge.pki.privateKeyFromPem(fixtureText('cert.key.pem'))
  const fixtureCert = () => forge.pki.certificateFromPem(fixtureText('cert.pem'))
  const derBytes = (asn1: forge.asn1.Asn1) => new Uint8Array(Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary'))

  test('plain (unencrypted) key bag without MAC, as `openssl pkcs12 -keypbe NONE -nomac` produces', () => {
    const pfx = forge.pkcs12.toPkcs12Asn1(fixtureKey(), [fixtureCert()], null, { useMac: false })
    expect(loadCertificateFromPkcs12(derBytes(pfx), 'ignored', { now: FIXED_NOW }).rut).toBe('76543210-3')
  })

  test('a file without a private key or without certificates is invalid', () => {
    const noKey = forge.pkcs12.toPkcs12Asn1(null, [fixtureCert()], 'pw', { algorithm: '3des' })
    expectCode(() => loadCertificateFromPkcs12(derBytes(noKey), 'pw', { now: FIXED_NOW }), 'CERT_INVALID')
    const noCert = forge.pkcs12.toPkcs12Asn1(fixtureKey(), null as unknown as forge.pki.Certificate[], 'pw', {
      algorithm: '3des',
    })
    expectCode(() => loadCertificateFromPkcs12(derBytes(noCert), 'pw', { now: FIXED_NOW }), 'CERT_INVALID')
  })

  test('a key that matches none of the certificates is rejected as a mismatch', () => {
    const other = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 }).privateKey
    const pfx = forge.pkcs12.toPkcs12Asn1(other, [fixtureCert()], 'pw', { algorithm: '3des' })
    expectCode(() => loadCertificateFromPkcs12(derBytes(pfx), 'pw', { now: FIXED_NOW }), 'CERT_INVALID')
  })

  test('valid DER that is not a PKCS#12 is invalid, not a wrong password', () => {
    const der = derBytes(forge.pki.certificateToAsn1(fixtureCert()))
    expectCode(() => loadCertificateFromPkcs12(der, 'pw', { now: FIXED_NOW }), 'CERT_INVALID')
  })

  test('a file that declares more than 1,000,000 iterations is refused before the password is tried', () => {
    const pfx = forge.asn1.fromDer(Buffer.from(fixtureBytes('cert.pfx')).toString('binary'))
    const iterations = ((pfx.value as forge.asn1.Asn1[])[2].value as forge.asn1.Asn1[])[2]
    iterations.value = forge.asn1.integerToDer(1_000_001).getBytes()
    const bytes = Uint8Array.from(Buffer.from(forge.asn1.toDer(pfx).getBytes(), 'binary'))
    expectCode(() => loadCertificateFromPkcs12(bytes, FIXTURE_PASSWORD, { now: FIXED_NOW }), 'CERT_INVALID')
  })

  test('a certificate node-forge cannot read is no certificate of the file, and an intermediate is left out', () => {
    const issuer = authority('ENTIDAD CERTIFICADORA UNO')
    const signer = signerOf({ issuer, rut: '14625621-K' })
    // The writer of a PKCS#12 takes the signed part of a certificate as it is given.
    const holding = (pem: string, edit: FieldsEdit): forge.pki.Certificate => {
      const [signedPart] = forge.asn1.fromDer(reissued(pem, issuer, edit).toString('binary')).value as forge.asn1.Asn1[]
      return Object.assign(forge.pki.certificateFromPem(pem), { tbsCertificate: signedPart })
    }
    const load = (certificates: forge.pki.Certificate[]) => {
      const key = forge.pki.privateKeyFromPem(signer.certificate.privateKeyPem)
      return loadCertificateFromPkcs12(derBytes(forge.pkcs12.toPkcs12Asn1(key, certificates, 'pw')), 'pw', {
        now: FIXED_NOW,
      })
    }
    const [leaf, intermediate] = [signer.pem, issuer.pem].map((pem) => holding(pem, () => undefined))
    expect(load([leaf, intermediate]).chainPem).toBe(`${signer.pem}${issuer.pem}`)
    const twice: FieldsEdit = (fields) => void fields.push(fields[7])
    expect(load([leaf, holding(issuer.pem, twice)]).chainPem).toBe(signer.pem)
    expectCode(() => load([holding(signer.pem, twice)]), 'CERT_INVALID')
    expectCode(() => load([holding(signer.pem, twice), intermediate]), 'CERT_INVALID')
  })

  test('expired certificate is rejected unless allowExpired', () => {
    expectCode(
      () => loadCertificateFromPkcs12(fixtureBytes('cert-expired.pfx'), FIXTURE_PASSWORD, { now: FIXED_NOW }),
      'CERT_EXPIRED',
    )
    const cert = loadCertificateFromPkcs12(fixtureBytes('cert-expired.pfx'), FIXTURE_PASSWORD, {
      now: FIXED_NOW,
      allowExpired: true,
    })
    expect(cert.notAfter.toISOString()).toBe('2021-01-01T00:00:00.000Z')
  })

  test('orders a chain leaf → intermediate → root whatever the bag order', () => {
    const makeKeyPair = () => forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 })
    const makeCert = (
      subject: string,
      keys: forge.pki.rsa.KeyPair,
      issuer: { name: string; keys: forge.pki.rsa.KeyPair } | null,
      ca: boolean,
    ) => {
      const cert = forge.pki.createCertificate()
      cert.publicKey = keys.publicKey
      cert.serialNumber = String(Math.floor(Math.random() * 1e6) + 1)
      cert.validity.notBefore = new Date('2026-01-01T00:00:00Z')
      cert.validity.notAfter = new Date('2036-01-01T00:00:00Z')
      cert.setSubject([{ name: 'commonName', value: subject }])
      cert.setIssuer([{ name: 'commonName', value: issuer ? issuer.name : subject }])
      cert.setExtensions([{ name: 'basicConstraints', cA: ca }])
      cert.sign(issuer ? issuer.keys.privateKey : keys.privateKey, forge.md.sha256.create())
      return cert
    }
    const rootKeys = makeKeyPair()
    const intermediateKeys = makeKeyPair()
    const leafKeys = makeKeyPair()
    const root = makeCert('Root CA', rootKeys, null, true)
    const intermediate = makeCert('Intermediate CA', intermediateKeys, { name: 'Root CA', keys: rootKeys }, true)
    const leaf = makeCert('Leaf', leafKeys, { name: 'Intermediate CA', keys: intermediateKeys }, false)
    const asn1 = forge.pkcs12.toPkcs12Asn1(leafKeys.privateKey, [root, leaf, intermediate], 'pw', { algorithm: '3des' })
    const bytes = new Uint8Array(Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary'))

    const cert = loadCertificateFromPkcs12(bytes, 'pw', { now: FIXED_NOW })
    expect(cert.commonName).toBe('Leaf')
    expect(cert.rut).toBeNull()
    expect(cert.selfSigned).toBe(false)
    const pems = cert.chainPem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? []
    expect(pems.length).toBe(3)
    expect(pems.map((pem) => forge.pki.certificateFromPem(pem).subject.getField('CN').value)).toEqual([
      'Leaf',
      'Intermediate CA',
      'Root CA',
    ])
  })
})

describe('loadCertificateFromPem', () => {
  const privateKeyPem = fixtureText('cert.key.pem')
  const certificatePem = fixtureText('cert.pem')

  test('a certificate not valid yet is rejected by the same clock, unless allowExpired', () => {
    const validFrom = new Date('2026-01-01T00:00:00.000Z')
    expectCode(
      () => loadCertificateFromPem({ privateKeyPem, certificatePem }, { now: new Date(validFrom.getTime() - 1000) }),
      'CERT_NOT_YET_VALID',
    )
    const early = (() => {
      try {
        return loadCertificateFromPem({ privateKeyPem, certificatePem }, { now: new Date('2025-06-01T00:00:00Z') })
      } catch (error) {
        return error as DteError
      }
    })()
    expect(early).toMatchObject({ details: { validFrom }, message: 'Certificate is not valid yet' })
    expect(loadCertificateFromPem({ privateKeyPem, certificatePem }, { now: validFrom }).notBefore).toEqual(validFrom)
    expect(
      loadCertificateFromPem(
        { privateKeyPem, certificatePem },
        { now: new Date('2025-06-01T00:00:00Z'), allowExpired: true },
      ).rut,
    ).toBe('76543210-3')
    expectCode(
      () =>
        loadCertificateFromPkcs12(fixtureBytes('cert.pfx'), FIXTURE_PASSWORD, {
          now: new Date('2025-06-01T00:00:00Z'),
        }),
      'CERT_NOT_YET_VALID',
    )
  })

  test('loads a matching key/cert pair', () => {
    const cert = loadCertificateFromPem({ privateKeyPem, certificatePem }, { now: FIXED_NOW })
    expect(cert.rut).toBe('76543210-3')
    expect(cert.chainPem).toBe(certificatePem)
    expect(cert.selfSigned).toBe(true)
    expect(loadCertificateFromPem({ privateKeyPem, certificatePem }).rut).toBe('76543210-3')
    expect(
      loadCertificateFromPem({ privateKeyPem, certificatePem, chainPem: 'CHAIN' }, { now: FIXED_NOW }).chainPem,
    ).toBe('CHAIN')
  })

  test('rejects a key that does not match the certificate', () => {
    const other = forge.pki.privateKeyToPem(forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 }).privateKey)
    expectCode(
      () => loadCertificateFromPem({ privateKeyPem: other, certificatePem }, { now: FIXED_NOW }),
      'CERT_INVALID',
    )
    expectCode(
      () => loadCertificateFromPem({ privateKeyPem: 'not a key', certificatePem }, { now: FIXED_NOW }),
      'CERT_INVALID',
    )
  })

  test.each([
    ['notBefore', '390231000000Z'],
    ['notAfter', '270231000000Z'],
    ['notAfter', '200231000000Z'],
  ] as const)('a certificate whose %s is %s, a date no calendar has, is invalid', (which, utcTime) => {
    const issuer = authority('ENTIDAD CERTIFICADORA UNO')
    const signer = signerOf({ issuer, rut: '14625621-K' })
    const damaged = pemOfDer(reissued(signer.pem, issuer, dated(which, utcTime)))
    const pair = { privateKeyPem: signer.certificate.privateKeyPem, certificatePem: damaged }
    expectCode(() => parseCertificatePem(damaged), 'CERT_INVALID')
    expectCode(() => loadCertificateFromPem(pair, { now: FIXED_NOW }), 'CERT_INVALID')
    expectCode(() => loadCertificateFromPem(pair, { allowExpired: true }), 'CERT_INVALID')
  })

  test('a PEM block left open before the certificate or the key is not skipped', () => {
    const open = (label: string): string => `-----BEGIN ${label}-----\nMIIB\n`
    expectCode(() => parseCertificatePem(`${open('CERTIFICATE')}${certificatePem}`), 'CERT_INVALID')
    expectCode(
      () => loadCertificateFromPem({ privateKeyPem: `${open('PRIVATE KEY')}${privateKeyPem}`, certificatePem }),
      'CERT_INVALID',
    )
  })

  // OpenSSL passes over a first block like these and reads the one after it; alone, each is read.
  test.each([
    ['text after its END', (pem: string) => `${pem.trimEnd()} # titular\n`],
    ['another END and BEGIN on the line of its END', (pem: string) => `${pem.trimEnd()}${certificatePem}`],
    ['its text on one line', (pem: string) => `${pem.replace(/\s*\n/g, '')}\n`],
    ['a character of no base64 in its body', (pem: string) => pem.replace(/\n/, '\n:')],
  ])('a PEM text whose first block has %s is refused when another block follows', (_, written) => {
    const pair = { privateKeyPem, certificatePem }
    expect(loadCertificateFromPem({ ...pair, certificatePem: written(certificatePem) }).rut).toBe('76543210-3')
    expect(loadCertificateFromPem({ ...pair, privateKeyPem: written(privateKeyPem) }).rut).toBe('76543210-3')
    const followed = (pem: string): string => `${written(pem)}${certificatePem}`
    expectCode(() => parseCertificatePem(followed(certificatePem)), 'CERT_INVALID')
    expectCode(() => loadCertificateFromPem({ ...pair, certificatePem: followed(certificatePem) }), 'CERT_INVALID')
    expectCode(() => loadCertificateFromPem({ ...pair, privateKeyPem: followed(privateKeyPem) }), 'CERT_INVALID')
  })

  test.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('a PEM text with the attributes OpenSSL writes around its blocks loads, its lines ended in %s', (_, end) => {
    const attributes = 'Bag Attributes\n    friendlyName: andina\n    localKeyID: 01 02 \nsubject=CN=CAROLINA\n'
    const written = (...pems: string[]): string =>
      pems.map((pem) => `${attributes}${pem}\n`.replace(/\r?\n/g, end)).join('')
    const chain = written(certificatePem, authority('ENTIDAD CERTIFICADORA UNO').pem)
    const pair = { privateKeyPem: written(privateKeyPem, certificatePem), certificatePem: chain }
    expect(loadCertificateFromPem(pair, { now: FIXED_NOW }).commonName).toBe('CAROLINA VALDES ROJAS')
  })

  const mail = element('IA5STRING', 'pedro@ejemplo.cl')
  const rutName = context(0, [
    element('OID', forge.asn1.oidToDer('1.3.6.1.4.1.8321.1').getBytes()),
    context(0, [element('IA5STRING', '14625621-K')]),
  ])
  const [KEY_USAGE, ALTERNATIVE_NAMES, KEY_PURPOSES] = ['2.5.29.15', '2.5.29.17', '2.5.29.37']

  test.each<[string, FieldsEdit]>([
    ['an element after its extensions', (fields) => void fields.push(element('NULL', ''))],
    ['an element before its extensions', (fields) => void fields.splice(7, 0, element('NULL', ''))],
    ['its extensions twice', (fields) => void fields.push(fields[7])],
    ['its alternative names in a SET', extended(ALTERNATIVE_NAMES, element('SET', [rutName]))],
    ['a mail address in parts', extended(ALTERNATIVE_NAMES, element('SEQUENCE', [rutName, context(1, [mail])]))],
    // `9f 01`, the number of a mail address written the way the numbers above 30 are.
    ['a tag in two bytes', extended(ALTERNATIVE_NAMES, element('SEQUENCE', [rutName, context(31, '\x01a')]))],
    ['its key usage in parts', extended(KEY_USAGE, element('BITSTRING', [element('BITSTRING', '\x06\xc0')]))],
    ['the purposes of its key outside a SEQUENCE', extended(KEY_PURPOSES, mail)],
  ])('a certificate with %s is invalid', (_, edit) => {
    const issuer = authority('ENTIDAD CERTIFICADORA UNO')
    const signer = signerOf({ issuer, rut: '14625621-K' })
    const damaged = pemOfDer(reissued(signer.pem, issuer, edit))
    expectCode(() => parseCertificatePem(damaged), 'CERT_INVALID')
    const pair = { privateKeyPem: signer.certificate.privateKeyPem, certificatePem: damaged }
    expectCode(() => loadCertificateFromPem(pair, { now: FIXED_NOW }), 'CERT_INVALID')
  })

  test('a certificate with an element after its signature is invalid', () => {
    const damaged = pemOfDer(withElementAfter(certificateBase64(certificatePem)))
    expectCode(() => parseCertificatePem(damaged), 'CERT_INVALID')
    expectCode(() => loadCertificateFromPem({ privateKeyPem, certificatePem: damaged }), 'CERT_INVALID')
  })

  test('a certificate with unique identifiers gives its RUT, and the bytes it was issued with', () => {
    const issuer = authority('ENTIDAD CERTIFICADORA UNO')
    const signer = signerOf({ issuer, rut: '14625621-K' })
    const der = reissued(signer.pem, issuer, (fields) => {
      identified(2, '\x01\x02')(fields)
      identified(1, '\x7f')(fields)
    })
    const pair = { privateKeyPem: signer.certificate.privateKeyPem, certificatePem: pemOfDer(der) }
    const loaded = loadCertificateFromPem(pair, { now: FIXED_NOW })
    expect(loaded.rut).toBe('14625621-K')
    expect(loaded.certificateBase64).toBe(der.toString('base64'))
  })

  test('expiry helpers', () => {
    const cert = loadCertificateFromPem({ privateKeyPem, certificatePem }, { now: FIXED_NOW })
    expect(isCertificateExpired(cert, { now: FIXED_NOW })).toBe(false)
    expect(isCertificateExpired(cert, { now: new Date('2046-01-02T00:00:00Z') })).toBe(true)
    expect(isCertificateExpired(cert, { now: new Date('2045-12-20T00:00:00Z'), marginDays: 30 })).toBe(true)
    expect(daysUntilExpiry(cert, { now: new Date('2045-12-22T00:00:00Z') })).toBe(10)
    expect(isCertificateExpired(cert)).toBe(false)
    expect(daysUntilExpiry(cert)).toBeGreaterThan(0)
  })
})
