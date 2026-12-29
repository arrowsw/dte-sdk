import forge from 'node-forge'
import { isCertificateExpired, daysUntilExpiry } from '../src/certificate/certificate'
import { loadCertificateFromPem } from '../src/certificate/pem'
import { loadCertificateFromPkcs12 } from '../src/certificate/pkcs12'
import { parseCertificatePem } from '../src/crypto/x509'
import { DteError } from '../src/errors'
import { fixtureBytes, fixtureText, FIXED_NOW, FIXTURE_PASSWORD } from './support/fixtures'
import { authority, dated, pemOfDer, reissued, signerOf } from './support/trust-fixtures'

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
