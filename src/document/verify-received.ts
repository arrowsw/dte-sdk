import {
  cafEnvironment,
  checkCafBlock,
  readCaf,
  SII_CAF_KEYS,
  type CafBlock,
  type SiiCafKeys,
  type VerificationStatus,
} from '../caf/sii-signature'
import { rsaSha1VerifyBase64 } from '../crypto/rsa'
import { trustedHolder, trustStore, type TrustStore } from '../crypto/x509'
import type { Environment } from '../catalogs/codes'
import { toSiiRut, type SiiRut } from '../model/rut'
import { verifyEnvelopedWithCertificate, type SignatureVerification } from '../signature/xmldsig'
import { chileInstant } from '../time/chile'
import {
  child,
  childElements,
  declarationsOf,
  descendants,
  integer,
  isPlain,
  named,
  signedForms,
  textAt,
  writeXml,
} from '../xml/elements'
import {
  readReceivedStructure,
  receivedAmount,
  type ReceivedDocumentElements,
  type ReceivedHeader,
  type ReceivedRoot,
} from './received-structure'

const SII_NS = 'http://www.sii.cl/SiiDte'

/**
 * EN: Options of `verifyReceivedDocuments`.
 * ES: Opciones de `verifyReceivedDocuments`.
 */
export type VerifyReceivedDocumentsOptions = {
  /** EN: The environment whose CAFs are accepted, `production` by default: a CAF signed with the other environment's SII key (100 in certification, 300 in production) is `invalid`, with the mismatch `environment`. ES: El ambiente cuyos CAF se aceptan, `production` por defecto: un CAF firmado con la llave del SII del otro ambiente (100 en certificación, 300 en producción) es `invalid`, con la diferencia `environment`. */
  readonly environment?: Environment
  /** EN: The SII keys that verify each CAF's `FRMA`, by `IDK`, in place of `SII_CAF_KEYS` (spread it to add one). ES: Las llaves del SII que verifican la `FRMA` de cada CAF, por `IDK`, en lugar de `SII_CAF_KEYS` (para agregar una, expándela). */
  readonly siiKeys?: SiiCafKeys
  /** EN: The certificates of the certification authorities the caller trusts, each a PEM text (which may hold several) or the DER bytes of one. With them, a signature that verifies reports its `signer` when one of them issued the certificate it verifies with, or is that certificate. Only a certificate that is an authority (basic constraints `cA`, and the signing of certificates in its key usage when it states one) vouches for the ones it issued; any other vouches for itself alone. A document carries the signer's certificate alone, so give the certificate of the authority that issued it. Without them no signer is reported. ES: Los certificados de las entidades certificadoras en que confía quien llama, cada uno un texto PEM (que puede traer varios) o los bytes DER de uno. Con ellos, una firma que verifica informa su `signer` cuando uno de ellos emitió el certificado con que verifica, o es ese certificado. Solo un certificado que es una entidad (restricciones básicas `cA`, y la firma de certificados en su uso de llave cuando declara uno) responde por los que emitió; cualquier otro responde solo por sí mismo. Un documento trae solo el certificado del firmante, así que se entrega el certificado de la entidad que lo emitió. Sin ellos no se informa firmante. */
  readonly trustedCertificates?: readonly (string | Uint8Array)[]
}

/**
 * EN: Who signed, as the certificate the signature verifies with says, once a certificate the caller trusts vouches
 * for it. The RUT is that of the person who holds the certificate, seldom the company's: whether that person may sign
 * for the issuer is in the SII's records, and is not checked here. No revocation is looked up.
 * ES: Quién firmó, según el certificado con que verifica la firma, una vez que un certificado en que confía quien
 * llama responde por él. El RUT es el de la persona titular del certificado, rara vez el de la empresa: si esa persona
 * puede firmar por el emisor está en los registros del SII, y no se chequea aquí. No se consulta revocación alguna.
 */
export type ReceivedSigner = {
  /** EN: The RUT the certificate names as its holder, or null when it names none. ES: El RUT que el certificado nombra como su titular, o null si no nombra ninguno. */
  readonly rut: SiiRut | null
  /** EN: The holder's name (`CN`), or null. ES: El nombre del titular (`CN`), o null. */
  readonly name: string | null
  /** EN: The instant the certificate is in force from, ISO 8601 in UTC. ES: El instante desde el que rige el certificado, ISO 8601 en UTC. */
  readonly notBefore: string
  /** EN: The instant the certificate is in force until, ISO 8601 in UTC. ES: El instante hasta el que rige el certificado, ISO 8601 en UTC. */
  readonly notAfter: string
  /** EN: The certificate was in force at the instant the signed element states (`TmstFirma`, or `TmstFirmaEnv` of an envelope), read as Chile time; null when it states none that reads. That instant is the signer's own word. ES: El certificado regía en el instante que declara el elemento firmado (`TmstFirma`, o `TmstFirmaEnv` de un sobre), leído como hora de Chile; null si no declara uno legible. Ese instante es la palabra del propio firmante. */
  readonly inForceWhenSigned: boolean | null
}

/**
 * EN: An XMLDSig signature, checked. `valid` proves the signed element is intact with respect to the certificate in
 * `KeyInfo`, which anyone can make: only `signer` says an authority the caller trusts issued that certificate. Whether
 * its holder may sign for the issuer is not checked.
 * ES: Una firma XMLDSig, chequeada. `valid` prueba que el elemento firmado está íntegro respecto del certificado de
 * `KeyInfo`, que cualquiera puede fabricar: solo `signer` dice que una entidad en que confía quien llama emitió ese
 * certificado. Que su titular pueda firmar por el emisor no se chequea.
 */
export type ReceivedSignatureCheck = SignatureVerification & {
  /** EN: A `Signature` with a `SignedInfo` sits under the root; when false every other field is false or null. ES: Hay una `Signature` con `SignedInfo` bajo el raíz; si es false, los demás campos son false o null. */
  readonly found: boolean
  /** EN: Who signed, when the signature is `valid` and one of `trustedCertificates` vouches for the certificate it verifies with; null otherwise, and always without `trustedCertificates`. ES: Quién firmó, cuando la firma es `valid` y uno de `trustedCertificates` responde por el certificado con que verifica; null si no, y siempre sin `trustedCertificates`. */
  readonly signer: ReceivedSigner | null
}

/**
 * EN: A field of the TED's `DD` compared with the document's header.
 * ES: Un campo del `DD` del TED comparado con el encabezado del documento: `issuerRut` (`RE`/`RUTEmisor`),
 * `documentType` (`TD`/`TipoDTE`), `folio` (`F`/`Folio`), `issueDate` (`FE`/`FchEmis`), `receiverRut`
 * (`RR`/`RUTRecep`), `totalAmount` (`MNT`/`MntTotal`).
 */
export type TedMismatch = 'issuerRut' | 'documentType' | 'folio' | 'issueDate' | 'receiverRut' | 'totalAmount'

/**
 * EN: The electronic stamp, checked.
 * ES: `TED` — El timbre electrónico, chequeado.
 */
export type ReceivedTedCheck = {
  /** EN: One `TED` in the document, by local name, sits in the signed element, is plain (no prefix, no namespace declaration, no comment, CDATA or instruction) and holds exactly a `DD` and then an `FRMT`, with no other `DD` or `FRMT` inside. ES: Hay un solo `TED` en el documento, por nombre local, está en el elemento firmado, es simple (sin prefijos, sin declaraciones de namespace, sin comentarios, CDATA ni instrucciones) y tiene exactamente un `DD` y luego una `FRMT`, sin otro `DD` ni `FRMT` dentro. */
  readonly found: boolean
  /** EN: `FRMT` verifies with the `RSAPK` of the CAF the TED carries, over the `DD` written from its element as ISO-8859-1 bytes: flattened, its texts escaped the SII's way or with only `&`, `<` and `>` escaped. ES: `FRMT` verifica con la `RSAPK` del CAF que trae el TED, sobre el `DD` escrito desde su elemento en bytes ISO-8859-1: aplanado, con sus textos escapados a la manera del SII o con solo `&`, `<` y `>` escapados. */
  readonly signatureValid: boolean
  /** EN: The `DD` fields that differ from the header, or that one of the two lacks. `RSR` and `IT1` are free text each issuer folds and cuts its own way, and are not compared. ES: Los campos del `DD` que difieren del encabezado, o que falta en uno de los dos. `RSR` e `IT1` son texto libre que cada emisor pliega y corta a su manera, y no se comparan. */
  readonly mismatches: readonly TedMismatch[]
  /** EN: Found, its signature verifies and nothing differs. ES: Encontrado, su firma verifica y nada difiere. */
  readonly valid: boolean
}

/**
 * EN: What the CAF must match: `issuerRut` (`RE` against `RUTEmisor`), `documentType` (`TD` against `TipoDTE`),
 * `folio` (`Folio` inside `RNG`), and `environment` (the environment of the SII key its `IDK` names against the
 * `environment` option).
 * ES: Lo que el CAF debe cumplir: `issuerRut` (`RE` frente a `RUTEmisor`), `documentType` (`TD` frente a `TipoDTE`),
 * `folio` (`Folio` dentro de `RNG`) y `environment` (el ambiente de la llave del SII que nombra su `IDK` frente a la
 * opción `environment`).
 */
export type CafMismatch = 'issuerRut' | 'documentType' | 'folio' | 'environment'

/**
 * EN: The CAF the TED carries, checked against the document and against the SII's signature.
 * ES: `TED/DD/CAF` — El CAF que trae el TED, chequeado contra el documento y contra la firma del SII.
 */
export type ReceivedCafCheck = {
  /** EN: The stamp was found and its `DD` holds one `CAF`, `DA` and `FRMA` by local name, the `CAF` a direct child of the `DD` with the other two as its direct children, and the `DA` has `RE`, `TD`, `RNG`, `RSAPK` and `IDK`; when false every other field is null or empty and the status is `invalid`. ES: Se encontró el timbre y su `DD` tiene un solo `CAF`, `DA` y `FRMA` por nombre local, el `CAF` hijo directo del `DD` con los otros dos como hijos directos suyos, y el `DA` tiene `RE`, `TD`, `RNG`, `RSAPK` e `IDK`; si es false, los demás campos son null o vacíos y el estado es `invalid`. */
  readonly found: boolean
  /** EN: Id of the SII key that signed it; 100 marks certification and 300 production. ES: `DA/IDK` — Id de la llave del SII que lo firmó; 100 marca certificación y 300 producción. */
  readonly keyId: number | null
  /** EN: The environment of that SII key: `certification` for 100, `production` for 300, null for another. ES: El ambiente de esa llave del SII: `certification` para 100, `production` para 300, null para otra. */
  readonly environment: Environment | null
  /** EN: The issuer the CAF authorizes, as written. ES: `DA/RE` — El emisor que autoriza el CAF, tal como viene. */
  readonly issuerRut: string | null
  /** EN: The type the CAF authorizes. ES: `DA/TD` — El tipo que autoriza el CAF. */
  readonly documentType: number | null
  /** EN: The folios the CAF authorizes, inclusive. ES: `DA/RNG` — Los folios que autoriza el CAF, inclusivo. */
  readonly range: { readonly from: number; readonly to: number } | null
  /** EN: Authorization date as written, `YYYY-MM-DD` in the SII's CAFs. ES: `DA/FA` — Fecha de autorización tal como viene, `AAAA-MM-DD` en los CAF del SII. */
  readonly authorizationDate: string | null
  /** EN: What the CAF does not cover of the document: another issuer, another type, a folio outside its range, or a CAF of the other environment than the `environment` option. ES: Lo que el CAF no cubre del documento: otro emisor, otro tipo, un folio fuera de su rango, o un CAF del otro ambiente que la opción `environment`. */
  readonly mismatches: readonly CafMismatch[]
  /** EN: The SII's signature over `DA` (`FRMA`): `unchecked` when no SII key is known for `keyId`. ES: La firma del SII sobre `DA` (`FRMA`): `unchecked` si no se conoce la llave del SII para `keyId`. */
  readonly siiSignature: VerificationStatus
  /** EN: `invalid` when not found, a mismatch or an `FRMA` that fails; `unchecked` when only the `FRMA` could not be checked. ES: `invalid` si no se encontró, hay una diferencia o la `FRMA` falla; `unchecked` si solo la `FRMA` no se pudo chequear. */
  readonly status: VerificationStatus
}

/**
 * EN: One received document with its checks. The header fields are null when absent, and the numbers when they are not
 * whole numbers.
 * ES: Un documento recibido con sus chequeos. Los campos del encabezado son null si faltan, y los números si no son
 * enteros.
 */
export type ReceivedDocument = {
  /** EN: The `<DTE>` written from its element (`writeXml`): the elements, attributes, own namespace declarations, text, comments and instructions of the input, which read back and verify the same, but not the input byte for byte (a CDATA section becomes escaped text, a character reference the character, but a NEL or an LS a reference however it came, an empty element `<X/>`); the namespaces it inherits from the envelope are not added. To archive a received document, keep the input's own bytes, since this is a rewrite. ES: El `<DTE>` escrito desde su elemento (`writeXml`): los elementos, atributos, declaraciones de namespace propias, texto, comentarios e instrucciones de la entrada, que se leen y verifican igual, pero no la entrada byte a byte (una sección CDATA pasa a texto escapado, una referencia de carácter al carácter, salvo un NEL o un LS, que va como referencia venga como venga, un elemento vacío a `<X/>`); no se agregan los namespaces que hereda del sobre. Para archivar un documento recibido, guarda los bytes de la propia entrada, porque esto es una reescritura. */
  readonly xml: string
  /** EN: `ID` of the signed element. ES: `Documento/@ID` (o `Liquidacion/@ID`, `Exportaciones/@ID`) — `ID` del elemento firmado. */
  readonly id: string | null
  /** EN: Document type, any SII code. ES: `TipoDTE` — Tipo de documento, cualquier código del SII. */
  readonly type: number | null
  /** EN: Folio. ES: `Folio`. */
  readonly folio: number | null
  /** EN: Issue date as written. ES: `FchEmis` — Fecha de emisión tal como viene. */
  readonly issueDate: string | null
  /** EN: Issuer RUT as written. ES: `RUTEmisor` — RUT del emisor tal como viene. */
  readonly issuerRut: string | null
  /** EN: Receiver RUT as written. ES: `RUTRecep` — RUT del receptor tal como viene. */
  readonly receiverRut: string | null
  /** EN: Total amount; zero or negative on a settlement invoice whose charges reach or exceed what it settles. ES: `MntTotal` — Monto total; cero o negativo en una liquidación factura cuyos cargos igualan o superan lo que liquida. */
  readonly totalAmount: number | null
  /** EN: The document's XMLDSig signature over its signed element. ES: La firma XMLDSig del documento sobre su elemento firmado. */
  readonly signature: ReceivedSignatureCheck
  /** EN: The electronic stamp. ES: `TED` — El timbre electrónico. */
  readonly ted: ReceivedTedCheck
  /** EN: The CAF the stamp carries. ES: `TED/DD/CAF` — El CAF que trae el timbre. */
  readonly caf: ReceivedCafCheck
  /** EN: `invalid` when a check fails; `unchecked` when none fails but the CAF's `FRMA` could not be checked; `valid` otherwise. ES: `invalid` si falla un chequeo; `unchecked` si ninguno falla pero la `FRMA` del CAF no se pudo chequear; `valid` en otro caso. */
  readonly status: VerificationStatus
}

/**
 * EN: Result of `verifyReceivedDocuments`.
 * ES: Resultado de `verifyReceivedDocuments`.
 */
export type ReceivedDocumentsVerification = {
  /** EN: Root of the input: one document or an envelope. ES: Raíz de la entrada: un documento o un sobre. */
  readonly root: ReceivedRoot
  /** EN: The envelope's own signature over `SetDTE`; null for a single `DTE`. ES: La firma del propio sobre sobre `SetDTE`; null para un `DTE` solo. */
  readonly envelope: ReceivedSignatureCheck | null
  /** EN: Every document, in the order of the input. ES: Cada documento, en el orden de la entrada. */
  readonly documents: readonly ReceivedDocument[]
  /** EN: The worst of the envelope and the documents. ES: El peor estado entre el sobre y los documentos. */
  readonly status: VerificationStatus
}

const NOT_FOUND: ReceivedSignatureCheck = {
  found: false,
  referenceId: null,
  digestValid: false,
  signatureValid: false,
  valid: false,
  signer: null,
}

// Who signed: said only of a signature that verifies, and of the very certificate it verified with, when the store
// vouches for it. `signedAt` is the instant the signed element states.
const signerOf = (
  verification: SignatureVerification,
  certificateBase64: string,
  store: TrustStore | null,
  signedAt: string | null,
): ReceivedSigner | null => {
  const holder = verification.valid && store !== null ? trustedHolder(certificateBase64, store) : null
  if (holder === null) return null
  const at = signedAt === null ? null : chileInstant(signedAt)
  return {
    rut: holder.rut,
    name: holder.name,
    notBefore: holder.notBefore.toISOString(),
    notAfter: holder.notAfter.toISOString(),
    inForceWhenSigned: at === null ? null : at >= holder.notBefore && at <= holder.notAfter,
  }
}

const rutKey = (rut: string): string => {
  try {
    return toSiiRut(rut)
  } catch {
    return rut.toUpperCase()
  }
}

const sameRut = (a: string | null, b: string | null): boolean => a !== null && b !== null && rutKey(a) === rutKey(b)

const worst = (statuses: readonly VerificationStatus[]): VerificationStatus =>
  statuses.includes('invalid') ? 'invalid' : statuses.includes('unchecked') ? 'unchecked' : 'valid'

const passed = (valid: boolean): VerificationStatus => (valid ? 'valid' : 'invalid')

// The namespace declarations in scope at an element from its ancestors, the nearest winning.
const inheritedDeclarations = (element: Element): ReadonlyMap<string, string> => {
  const ancestors: Element[] = []
  for (let node = element.parentNode; node !== null && node.nodeType === 1; node = node.parentNode) {
    ancestors.unshift(node as Element)
  }
  return new Map(ancestors.flatMap(declarationsOf))
}

/**
 * EN: The forms a document's signature may cover, in the order they are tried, each written from its element
 * (`writeXml`): where it sits (every namespace it inherits), on its own with the SII namespace (as it is signed before
 * it goes into an envelope), and on its own as written (the example the SII publishes is signed with no namespace at
 * all). They differ only in the namespaces declared at the root, which carry no content.
 * ES: Las formas que puede cubrir la firma de un documento, en el orden en que se prueban, cada una escrita desde su
 * elemento (`writeXml`): donde está (todos los namespaces que hereda), solo con el namespace del SII (como se firma antes de ir en un sobre) y solo tal como viene
 * (el ejemplo que publica el SII está firmado sin namespace alguno). Difieren solo en los namespaces declarados en el
 * raíz, que no llevan contenido.
 */
const namespaceForms = (element: Element): readonly string[] => {
  const own = new Map(declarationsOf(element))
  const asWritten = writeXml(element)
  const inPlace = writeXml(
    element,
    Array.from(inheritedDeclarations(element)).filter(([name]) => !own.has(name)),
  )
  const alone = own.has('xmlns') ? asWritten : writeXml(element, [['xmlns', SII_NS]])
  return [...new Set([inPlace, alone, asWritten])]
}

const hasSignature = (root: Element): boolean => child(child(root, 'Signature'), 'SignedInfo') !== undefined

// The result where the document sits, unless the document verifies in one of the other forms.
const checkSignature = (
  root: Element,
  forms: readonly string[],
  signed: Element,
  store: TrustStore | null,
): ReceivedSignatureCheck => {
  if (!hasSignature(root)) return NOT_FOUND
  const target = { elementTag: signed.tagName, rootTag: 'DTE' }
  const [first, ...others] = forms
  // Every form is written from the same element, so each is checked with the same certificate.
  const inPlace = verifyEnvelopedWithCertificate(first, target)
  const verification = inPlace.verification.valid
    ? inPlace.verification
    : (others.map((form) => verifyEnvelopedWithCertificate(form, target).verification).find((r) => r.valid) ??
      inPlace.verification)
  const signer = signerOf(verification, inPlace.certificateBase64, store, textAt(signed, 'TmstFirma'))
  return { found: true, ...verification, signer }
}

type Header = ReceivedHeader

const NO_TED: ReceivedTedCheck = { found: false, signatureValid: false, mismatches: [], valid: false }
const NO_CAF: ReceivedCafCheck = {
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
}

// `MNT` is read as its root declares `MntTotal`: with decimals on an export document.
const tedMismatches = (dd: Element, header: Header, signed: Element): readonly TedMismatch[] => {
  const differs: Readonly<Record<TedMismatch, boolean>> = {
    issuerRut: !sameRut(textAt(dd, 'RE'), header.issuerRut),
    documentType: header.type === null || integer(textAt(dd, 'TD')) !== header.type,
    folio: header.folio === null || integer(textAt(dd, 'F')) !== header.folio,
    issueDate: header.issueDate === null || textAt(dd, 'FE') !== header.issueDate,
    receiverRut: !sameRut(textAt(dd, 'RR'), header.receiverRut),
    totalAmount: header.totalAmount === null || receivedAmount(signed, textAt(dd, 'MNT')) !== header.totalAmount,
  }
  return (Object.keys(differs) as TedMismatch[]).filter((field) => differs[field])
}

// The SII keys that may verify a CAF's FRMA, and the environment whose CAFs are accepted.
type StampRules = { readonly keys: SiiCafKeys; readonly environment: Environment }

const checkCaf = (block: CafBlock, header: Header, rules: StampRules): ReceivedCafCheck => {
  const { da } = block
  const issuerRut = textAt(da, 'RE')
  const documentType = integer(textAt(da, 'TD'))
  const from = integer(textAt(da, 'RNG', 'D'))
  const to = integer(textAt(da, 'RNG', 'H'))
  const hasKey = textAt(da, 'RSAPK', 'M') !== null && textAt(da, 'RSAPK', 'E') !== null
  if (issuerRut === null || documentType === null || from === null || to === null || !hasKey) return NO_CAF
  const environment = cafEnvironment(block.keyId)
  const differs: Readonly<Record<CafMismatch, boolean>> = {
    issuerRut: !sameRut(issuerRut, header.issuerRut),
    documentType: documentType !== header.type,
    folio: header.folio === null || header.folio < from || header.folio > to,
    environment: environment !== null && environment !== rules.environment,
  }
  const mismatches = (Object.keys(differs) as CafMismatch[]).filter((field) => differs[field])
  const siiSignature = checkCafBlock(block, rules.keys)
  return {
    found: true,
    keyId: block.keyId,
    environment,
    issuerRut,
    documentType,
    range: { from, to },
    authorizationDate: textAt(da, 'FA'),
    mismatches,
    siiSignature,
    status: mismatches.length > 0 ? 'invalid' : siiSignature,
  }
}

const NO_STAMP = { ted: NO_TED, caf: NO_CAF } as const

// The DD, the FRMT's value and nothing else: the TED holds a DD and then an FRMT, and no other DD or FRMT inside.
const stampParts = (ted: Element): { readonly dd: Element; readonly signature: string } | undefined => {
  const [dd, frmt, ...others] = childElements(ted)
  const inside = descendants(ted)
  const signature = String(frmt?.textContent).replace(/\s+/g, '')
  return dd?.tagName === 'DD' &&
    frmt?.tagName === 'FRMT' &&
    others.length === 0 &&
    named(inside, 'DD').length === 1 &&
    named(inside, 'FRMT').length === 1 &&
    signature !== ''
    ? { dd, signature }
    : undefined
}

/**
 * EN: Checks the stamp and its CAF from their elements alone: the signed bytes are written from the `DD` and the `DA`
 * whose fields are read (`signedForms`), never searched for in the text. A stamp is read only when its structure leaves
 * no doubt: one `TED` in the document by local name, a direct child of the signed element, plain (`isPlain`: no
 * prefix, no namespace declaration, no comment, CDATA or instruction), holding a `DD` and then an `FRMT` and nothing
 * else. Its CAF is read as `readCaf` reads it inside the `DD`; otherwise there is no CAF and no key to verify the
 * `FRMT` with.
 * ES: Chequea el timbre y su CAF solo desde sus elementos: los bytes firmados se escriben desde el `DD` y el `DA` cuyos
 * campos se leen (`signedForms`), nunca se buscan en el texto. Un timbre se lee solo cuando su estructura no deja dudas:
 * un `TED` en el documento por nombre local, hijo directo del elemento firmado, simple (`isPlain`: sin prefijos, sin
 * declaraciones de namespace, sin comentarios, CDATA ni instrucciones), con un `DD` y luego una `FRMT` y nada más. Su
 * CAF se lee como lo lee `readCaf` dentro del `DD`; si no, no hay CAF ni llave con que verificar la `FRMT`.
 */
const checkStamp = (
  root: Element,
  signed: Element,
  header: Header,
  rules: StampRules,
): { readonly ted: ReceivedTedCheck; readonly caf: ReceivedCafCheck } => {
  const teds = named(descendants(root), 'TED')
  const parts = teds.length === 1 && teds[0].parentNode === signed && isPlain(teds[0]) ? stampParts(teds[0]) : undefined
  if (parts === undefined) return NO_STAMP
  const block = readCaf(parts.dd)
  const key = { modulus: textAt(block?.da, 'RSAPK', 'M') ?? '', exponent: textAt(block?.da, 'RSAPK', 'E') ?? '' }
  const signatureValid = signedForms(parts.dd).some((data) => rsaSha1VerifyBase64(key, data, 'latin1', parts.signature))
  const mismatches = tedMismatches(parts.dd, header, signed)
  return {
    ted: { found: true, signatureValid, mismatches, valid: signatureValid && mismatches.length === 0 },
    caf: block === null ? NO_CAF : checkCaf(block, header, rules),
  }
}

// Everything is read from the element itself: the signature is checked over forms written from it, and the header and
// the stamp are read from it, so what is checked and what is reported are the same node.
const verifyDocument = (
  { element, signed, header }: ReceivedDocumentElements,
  rules: StampRules,
  store: TrustStore | null,
): ReceivedDocument => {
  const signature = checkSignature(element, namespaceForms(element), signed, store)
  const { ted, caf } = checkStamp(element, signed, header, rules)
  return {
    xml: writeXml(element),
    id: signed.getAttribute('ID') || null,
    ...header,
    signature,
    ted,
    caf,
    status: worst([passed(signature.valid), passed(ted.valid), caf.status]),
  }
}

const checkEnvelope = (xml: string, root: Element, store: TrustStore | null): ReceivedSignatureCheck => {
  if (!hasSignature(root)) return NOT_FOUND
  const { verification, certificateBase64 } = verifyEnvelopedWithCertificate(xml, {
    elementTag: 'SetDTE',
    rootTag: root.tagName,
  })
  const signedAt = textAt(child(root, 'SetDTE'), 'Caratula', 'TmstFirmaEnv')
  return { found: true, ...verification, signer: signerOf(verification, certificateBase64, store, signedAt) }
}

/**
 * EN: Verifies the documents of a `DTE`, `EnvioDTE` or `EnvioBOLETA` as received from a supplier, and the envelope's
 * own signature. Each document is read from its element in the parsed input, never from a cut of the text: its
 * signature is checked over forms written from that element, and its fields and stamp are read from it. It is
 * checked for: its XMLDSig signature; its TED, whose `FRMT` must verify with the key of the CAF the TED carries and
 * whose `DD` must agree with the header; that CAF against the document (the issuer, the type, the folio inside the
 * range); and the SII's signature over the CAF (`FRMA`) with the SII key of its `IDK` (`SII_CAF_KEYS`, or
 * `siiKeys`), for the CAFs of `environment` only (production by default). A document that fails a check is a result,
 * not an error; a CAF whose `IDK` has no known key leaves the document `unchecked`. A key larger than any CAF or
 * certificate key (a modulus over 4096 bits or an exponent over 32 bits) fails its check without its signature being
 * tried. A signature that verifies proves no more than that whoever holds the key of the certificate it carries signed
 * the element, and anyone can make a certificate: with `trustedCertificates`, each signature also reports its `signer`
 * when one of those certificates issued the one it verifies with, with the RUT and the name it names, the dates it is
 * in force between and whether it was in force when the element says it was signed. Pure: no clock, no network. Not
 * checked: whether the signer may sign for the issuer, whether the certificate was revoked, and whether the CAF had
 * expired.
 * ES: Verifica los documentos de un `DTE`, `EnvioDTE` o `EnvioBOLETA` tal como llega de un proveedor, y la firma del
 * propio sobre. Cada documento se lee desde su elemento en la entrada parseada, nunca de un trozo del texto: su
 * firma se chequea sobre formas escritas desde ese elemento, y sus campos y su timbre se leen de él. Se chequea: su
 * firma XMLDSig; su TED, cuya `FRMT` debe verificar con la llave del CAF que trae el TED y cuyo `DD` debe coincidir
 * con el encabezado; ese CAF contra el documento (el emisor, el tipo, el folio dentro del rango); y la firma del SII
 * sobre el CAF (`FRMA`) con la llave del SII de su `IDK` (`SII_CAF_KEYS`, o `siiKeys`), solo para los CAF de
 * `environment` (producción por defecto). Un documento que falla un chequeo es un resultado, no un error; un CAF
 * cuyo `IDK` no tiene llave conocida deja el documento `unchecked`. Una llave mayor que cualquier llave de CAF o de
 * certificado (un módulo de más de 4096 bits o un exponente de más de 32 bits) falla su chequeo sin que se pruebe su
 * firma. Una firma que verifica no prueba más que quien tiene la llave del certificado que trae firmó el elemento, y
 * cualquiera puede fabricar un certificado: con `trustedCertificates`, cada firma informa además su `signer` cuando uno
 * de esos certificados emitió aquel con que verifica, con el RUT y el nombre que nombra, las fechas entre las que rige
 * y si regía cuando el elemento dice que se firmó. Pura: sin reloj ni red. No se chequea: si el firmante puede firmar
 * por el emisor, si el certificado fue revocado, ni si el CAF estaba vencido.
 * @throws {DteError} EN: `XML_PARSE_FAILED` for empty or malformed XML, a DOCTYPE, another root, an envelope without exactly one `SetDTE`, a `DTE` out of place or prefixed, or a `DTE` without one unprefixed `Documento`, `Liquidacion` or `Exportaciones`; `ENVELOPE_EMPTY` for an envelope without documents. `INVALID_OPTION { field: 'trustedCertificates', index }` for an entry of `trustedCertificates` that is not a certificate. ES: `XML_PARSE_FAILED` para XML vacío o malformado, un DOCTYPE, otro raíz, un sobre sin exactamente un `SetDTE`, un `DTE` fuera de lugar o con prefijo, o un `DTE` sin un `Documento`, `Liquidacion` o `Exportaciones` sin prefijo; `ENVELOPE_EMPTY` para un sobre sin documentos. `INVALID_OPTION { field: 'trustedCertificates', index }` para una entrada de `trustedCertificates` que no es un certificado.
 */
export const verifyReceivedDocuments = (
  xml: string,
  options: VerifyReceivedDocumentsOptions = {},
): ReceivedDocumentsVerification => {
  const { rootTag, root, documents: read } = readReceivedStructure(xml)
  const rules = { keys: options.siiKeys ?? SII_CAF_KEYS, environment: options.environment ?? 'production' }
  const store = options.trustedCertificates === undefined ? null : trustStore(options.trustedCertificates)
  const documents = read.map((document) => verifyDocument(document, rules, store))
  const envelope = rootTag === 'DTE' ? null : checkEnvelope(xml, root, store)
  return {
    root: rootTag,
    envelope,
    documents,
    status: worst([...(envelope === null ? [] : [passed(envelope.valid)]), ...documents.map((d) => d.status)]),
  }
}
