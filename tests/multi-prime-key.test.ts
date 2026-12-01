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

/** An RSAPrivateKey of the given primes (RFC 8017 A.1.2): the first two as always, the rest as `otherPrimeInfos`. */
const keyOf = (primes: readonly bigint[], version: bigint): Key => {
  const [p, q, ...others] = primes
  const modulus = primes.reduce((product, prime) => product * prime)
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
  const items = [version, modulus, EXPONENT, d, p, q, d % (p - 1n), d % (q - 1n), modInverse(q, p)].map(integer)
  if (otherPrimeInfos.length > 0) items.push(sequence(otherPrimeInfos))
  return { rsaPrivateKey: sequence(items), modulus, exponent: EXPONENT }
}

// Primes whose predecessors the public exponent does not divide, so the key has a private exponent.
const generatePrimes = (count: number): bigint[] => {
  const found: bigint[] = []
  while (found.length < count) {
    const prime = generatePrimeSync(704, { bigint: true })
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
