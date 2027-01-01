import { generateKeyPairSync, generatePrimeSync } from 'node:crypto'
import forge from 'node-forge'
import { parseCaf } from '../src/caf/parse'
import { loadCertificateFromPem } from '../src/certificate/pem'
import { loadCertificateFromPkcs12 } from '../src/certificate/pkcs12'
import { rsaPublicKeyParts } from '../src/crypto/rsa'
import { DteError } from '../src/errors'
import { fixtureText, FIXED_NOW } from './support/fixtures'

// node-forge reads only an RSAPrivateKey of two primes and version 0 (RFC 8017, A.1.2). With more primes it used to
// read the first two, sign with them, and write a signature that does not verify and gives a factor of the modulus to
// whoever sees it (GHSA-w73w-hhm4-q25p). From 1.4.4 it refuses such a key, and dte-sdk reads every key through it.
const REFUSED = /Cannot read private key\. Only two-prime RSAPrivateKey version 0 is supported\./

const { asn1 } = forge
const big = (value: bigint): forge.jsbn.BigInteger => new forge.jsbn.BigInteger(value.toString(16), 16)
const modInverse = (value: bigint, modulus: bigint): bigint =>
  BigInt(`0x${big(value).modInverse(big(modulus)).toString(16)}`)

const integer = (value: bigint): forge.asn1.Asn1 => {
  const hex = value.toString(16)
  const bytes = forge.util.hexToBytes(hex.length % 2 === 1 ? `0${hex}` : hex)
  // A leading bit would make the number negative.
  return asn1.create(
    asn1.Class.UNIVERSAL,
    asn1.Type.INTEGER,
    false,
    bytes.charCodeAt(0) >= 0x80 ? `\x00${bytes}` : bytes,
  )
}
const sequence = (items: forge.asn1.Asn1[]): forge.asn1.Asn1 =>
  asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, items)
const oid = (value: string): forge.asn1.Asn1 =>
  asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(value).getBytes())
const octets = (bytes: string): forge.asn1.Asn1 =>
  asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, bytes)
const explicit = (item: forge.asn1.Asn1): forge.asn1.Asn1 => asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [item])
const der = (item: forge.asn1.Asn1): string => asn1.toDer(item).getBytes()

type Key = {
  /** The RSAPrivateKey, with the version and the other primes it was built with. */
  readonly rsaPrivateKey: forge.asn1.Asn1
  readonly modulus: bigint
  readonly exponent: bigint
}

const EXPONENT = 65537n

type Numbers = Record<'modulus' | 'exponent' | 'p' | 'q' | 'dP' | 'dQ', bigint>

/**
 * An RSAPrivateKey of the given primes (RFC 8017 A.1.2): the first two as always, the rest as `otherPrimeInfos`. The
 * numbers in `changed` are written in place of its own.
 */
const keyOf = (primes: readonly bigint[], version: bigint, changed: Partial<Numbers> = {}): Key => {
  const [p, q, ...others] = primes
  const d = modInverse(
    EXPONENT,
    primes.reduce((product, prime) => product * (prime - 1n), 1n),
  )
  let known = p * q
  const otherPrimeInfos = others.map((r) => {
    const info = sequence([integer(r), integer(d % (r - 1n)), integer(modInverse(known, r))])
    known *= r
    return info
  })
  const own = { modulus: known, exponent: EXPONENT, p, q, dP: d % (p - 1n), dQ: d % (q - 1n) }
  const { modulus, exponent, ...rest } = { ...own, ...changed }
  const items = [version, modulus, exponent, d, rest.p, rest.q, rest.dP, rest.dQ, modInverse(q, p)].map(integer)
  if (otherPrimeInfos.length > 0) items.push(sequence(otherPrimeInfos))
  return { rsaPrivateKey: sequence(items), modulus, exponent }
}

// Primes whose predecessors the public exponent does not divide, so the key has a private exponent.
const generatePrimes = (count: number, bits = 704): bigint[] => {
  const found: bigint[] = []
  while (found.length < count) {
    const prime = generatePrimeSync(bits, { bigint: true })
    if ((prime - 1n) % EXPONENT !== 0n && !found.includes(prime)) found.push(prime)
  }
  return found
}

const [p, q, r] = generatePrimes(3)
const threePrimes = keyOf([p, q, r], 1n)
// Two primes and a version of 1: what forge issue 1143 reports. The key is as valid as any other but for that field.
const versionOne = keyOf([p, q], 1n)

const pkcs1 = (key: Key): string => forge.pem.encode({ type: 'RSA PRIVATE KEY', body: der(key.rsaPrivateKey) })
const pkcs8 = (key: Key): string =>
  forge.pem.encode({ type: 'PRIVATE KEY', body: der(forge.pki.wrapRsaPrivateKey(key.rsaPrivateKey)) })

const base64 = (value: bigint): string => {
  const hex = value.toString(16)
  return forge.util.encode64(forge.util.hexToBytes(hex.length % 2 === 1 ? `0${hex}` : hex))
}

// A certificate of the key's public half, signed by the fixture's key, so that nothing but the key is wrong with it.
const certificateOf = (key: Key): forge.pki.Certificate => {
  const issuer = forge.pki.privateKeyFromPem(fixtureText('cert.key.pem'))
  const cert = forge.pki.createCertificate()
  cert.publicKey = forge.pki.setRsaPublicKey(big(key.modulus), big(key.exponent))
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date('2026-01-01T00:00:00Z')
  cert.validity.notAfter = new Date('2046-01-01T00:00:00Z')
  cert.setSubject([{ name: 'commonName', value: 'FIRMANTE DE PRUEBA' }])
  cert.setIssuer([{ name: 'commonName', value: 'EMISOR DE PRUEBA' }])
  cert.sign(issuer, forge.md.sha256.create())
  return cert
}

// A PKCS#12 with a plain key bag (a PrivateKeyInfo) and a certificate bag, no MAC: forge's own writer takes only keys it
// made itself.
const pkcs12Of = (privateKeyInfo: forge.asn1.Asn1, cert: forge.pki.Certificate): Uint8Array => {
  const bag = (bagId: string, value: forge.asn1.Asn1): forge.asn1.Asn1 => sequence([oid(bagId), explicit(value)])
  const certBag = sequence([
    oid(forge.pki.oids.x509Certificate),
    explicit(octets(der(forge.pki.certificateToAsn1(cert)))),
  ])
  const safeContents = sequence([bag(forge.pki.oids.certBag, certBag), bag(forge.pki.oids.keyBag, privateKeyInfo)])
  const authenticatedSafe = sequence([sequence([oid(forge.pki.oids.data), explicit(octets(der(safeContents)))])])
  const pfx = sequence([integer(3n), sequence([oid(forge.pki.oids.data), explicit(octets(der(authenticatedSafe)))])])
  return new Uint8Array(Buffer.from(der(pfx), 'binary'))
}

const refusal = (fn: () => unknown): DteError => {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(DteError)
    return error as DteError
  }
  throw new Error('expected the key to be refused')
}

const keys: readonly [string, Key][] = [
  ['three primes', threePrimes],
  ['two primes and a version of 1', versionOne],
]

describe('a private key of more than two primes, or a version other than 0', () => {
  test.each(keys)('loadCertificateFromPem refuses %s, as PKCS#1 and as PKCS#8', (_name, key) => {
    const certificatePem = forge.pki.certificateToPem(certificateOf(key))
    for (const privateKeyPem of [pkcs1(key), pkcs8(key)]) {
      const error = refusal(() => loadCertificateFromPem({ privateKeyPem, certificatePem }, { now: FIXED_NOW }))
      expect(error.code).toBe('CERT_INVALID')
      expect((error.details as { reason: string }).reason).toMatch(REFUSED)
    }
  })

  // forge answers a key bag it cannot read with a null key and no error, so the loader names the key itself.
  const NOT_READ = { reason: 'private key: not an RSA key of two primes and version 0' }

  test.each(keys)('loadCertificateFromPkcs12 refuses %s in its key bag, not as a wrong password', (_name, key) => {
    const pfx = pkcs12Of(forge.pki.wrapRsaPrivateKey(key.rsaPrivateKey), certificateOf(key))
    const error = refusal(() => loadCertificateFromPkcs12(pfx, 'secret', { now: FIXED_NOW }))
    expect(error.code).toBe('CERT_INVALID')
    expect(error.details).toEqual(NOT_READ)
  })

  test('loadCertificateFromPkcs12 refuses an elliptic curve key in its key bag the same way', () => {
    const curve = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'der' })
    const pfx = pkcs12Of(forge.asn1.fromDer(curve.toString('binary')), certificateOf(threePrimes))
    const error = refusal(() => loadCertificateFromPkcs12(pfx, 'secret', { now: FIXED_NOW }))
    expect(error.code).toBe('CERT_INVALID')
    expect(error.details).toEqual(NOT_READ)
  })

  test.each(keys)('parseCaf refuses %s as the RSASK of a CAF whose public key it is', (_name, key) => {
    const caf = fixtureText('caf-33.xml')
      .replace(/<RSASK>[\s\S]*<\/RSASK>/, `<RSASK>${pkcs1(key)}</RSASK>`)
      .replace(/<M>[^<]*<\/M>/, `<M>${base64(key.modulus)}</M>`)
      .replace(/<E>[^<]*<\/E>/, `<E>${base64(key.exponent)}</E>`)
    const error = refusal(() => parseCaf(caf))
    expect(error.code).toBe('CAF_INVALID')
    expect(error.details).toEqual({ reason: 'RSASK is not a PEM private key' })
  })

  test.each(keys)('rsaPublicKeyParts refuses %s', (_name, key) => {
    expect(() => rsaPublicKeyParts(pkcs1(key))).toThrow(REFUSED)
  })

  test('the first signature with such a key throws, settles no engine, and the next key is signed', async () => {
    const keyPem = fixtureText('cert.key.pem')
    // The engine is settled once per process, so the module is loaded anew, as the engine tests do.
    await jest.isolateModulesAsync(async () => {
      const rsa = await import('../src/crypto/rsa')
      expect(() => rsa.rsaSha1SignBase64(pkcs1(threePrimes), 'abc')).toThrow(REFUSED)
      expect(rsa.rsaSigningEngine()).toBeNull()
      const md = forge.md.sha1.create()
      md.update('abc')
      expect(rsa.rsaSha1SignBase64(keyPem, 'abc')).toBe(
        forge.util.encode64(forge.pki.privateKeyFromPem(keyPem).sign(md)),
      )
      expect(['native', 'portable']).toContain(rsa.rsaSigningEngine())
    })
  })
})

// node-forge reads these and throws on the first signature: from 1.6.0 on for primes that are not those of the modulus,
// and from 1.7.0 on for a prime over 8192 bits, a public exponent over its bound and a dP or a dQ not less than its
// prime, with which a key can be made that takes a minute to sign. The loaders refuse them, so that no error of
// node-forge ends an issuance already begun.
describe('a private key node-forge reads and does not sign with', () => {
  const [longP, longQ] = generatePrimes(2, 1544)
  const LONG = 2n ** 64n + 1n
  const over = 2n ** 8192n + 1n
  const digest = (): forge.md.MessageDigest => forge.md.sha1.create().update('abc')

  const cafOf = (key: Key): string =>
    fixtureText('caf-33.xml')
      .replace(/<RSASK>[\s\S]*<\/RSASK>/, `<RSASK>${pkcs1(key)}</RSASK>`)
      .replace(/<M>[^<]*<\/M>/, `<M>${base64(key.modulus)}</M>`)
      .replace(/<E>[^<]*<\/E>/, `<E>${base64(key.exponent)}</E>`)

  test.each<[string, Key]>([
    ['a dP not less than its prime', keyOf([p, q], 0n, { dP: modInverse(EXPONENT, p - 1n) + p - 1n })],
    ['a dQ not less than its prime', keyOf([p, q], 0n, { dQ: modInverse(EXPONENT, q - 1n) + q - 1n })],
    ['a public exponent over the modulus', keyOf([p, q], 0n, { exponent: p * q + 2n })],
    ['a public exponent of 65 bits and a modulus over 3072', keyOf([longP, longQ], 0n, { exponent: LONG })],
    ['a prime of 8193 bits', keyOf([p, q], 0n, { p: over, modulus: over * q })],
    ['primes that are not those of the modulus', keyOf([p, q], 0n, { p: p + 2n })],
    // With a `dP` of 0, which is less than the prime, so that the prime alone is what is wrong.
    ['a prime of 1', keyOf([p, q], 0n, { p: 1n, modulus: q, dP: 0n })],
  ])('%s is refused when it is loaded', (_name, key) => {
    expect(() => forge.pki.privateKeyFromPem(pkcs1(key)).sign(digest())).toThrow(/Invalid RSA private key/)
    const reason = 'private key: its numbers are not those of an RSA key that signs'
    const certificatePem = forge.pki.certificateToPem(certificateOf(key))
    for (const privateKeyPem of [pkcs1(key), pkcs8(key)]) {
      const error = refusal(() => loadCertificateFromPem({ privateKeyPem, certificatePem }, { now: FIXED_NOW }))
      expect(error).toMatchObject({ code: 'CERT_INVALID', details: { reason } })
    }
    const pfx = pkcs12Of(forge.pki.wrapRsaPrivateKey(key.rsaPrivateKey), certificateOf(key))
    const inFile = refusal(() => loadCertificateFromPkcs12(pfx, 'secret', { now: FIXED_NOW }))
    expect(inFile).toMatchObject({ code: 'CERT_INVALID', details: { reason } })
    const inCaf = refusal(() => parseCaf(cafOf(key)))
    expect(inCaf).toMatchObject({ code: 'CAF_INVALID', details: { reason: 'RSASK is not a PEM private key' } })
  })

  test('a public exponent of 65 bits is taken with a shorter modulus, and one of 64 bits with any', () => {
    for (const key of [
      keyOf([p, q], 0n, { exponent: LONG }),
      keyOf([longP, longQ], 0n, { exponent: 2n ** 64n - 1n }),
    ]) {
      expect(parseCaf(cafOf(key)).publicKey.modulus).toBe(base64(key.modulus))
      expect(forge.pki.privateKeyFromPem(pkcs1(key)).sign(digest())).not.toBe('')
    }
  })
})
