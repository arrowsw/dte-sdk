import { buildXml } from '../xml/build'
import { refuseC1 } from '../xml/escape'
import type { Envelope } from './create'

const SII_NS = 'http://www.sii.cl/SiiDte'
const XSI_NS = 'http://www.w3.org/2001/XMLSchema-instance'

/**
 * EN: Root element of an envelope kind.
 * ES: Elemento raíz de cada tipo de sobre.
 */
export const envelopeRootName = (kind: Envelope['kind']): 'EnvioDTE' | 'EnvioBOLETA' =>
  kind === 'receipt' ? 'EnvioBOLETA' : 'EnvioDTE'

const stripProlog = (xml: string): string => xml.replace(/^\s*<\?xml[^>]*\?>\s*/, '').trim()

/**
 * EN: Renders the unsigned envelope: ISO-8859-1 prolog, root with schema location, `SetDTE` with `Caratula` and the
 * signed documents one per line (their namespaces stay: the digests depend on them).
 * ES: Renderiza el sobre sin firma: prólogo ISO-8859-1, raíz con schemaLocation, `SetDTE` con `Caratula` y los
 * documentos firmados uno por línea (conservan sus namespaces: los digests dependen de ellos).
 * @throws {DteError} EN: `ENCODING_UNSUPPORTED_CHAR { field, index, codePoint }` for a character from U+0080 to U+009F in the cover, whose `signedAt` is written as given, or in the id of an envelope put together by hand. ES: `ENCODING_UNSUPPORTED_CHAR { field, index, codePoint }` ante un carácter de U+0080 a U+009F en la carátula, cuyo `signedAt` se escribe tal como se entrega, o en el id de un sobre armado a mano.
 */
export const buildEnvelopeXml = (envelope: Envelope): string => {
  const root = envelopeRootName(envelope.kind)
  const schema = envelope.kind === 'receipt' ? 'EnvioBOLETA_v11.xsd' : 'EnvioDTE_v10.xsd'
  const c = envelope.cover
  const caratula = buildXml({
    Caratula: {
      '@_version': '1.0',
      RutEmisor: c.issuerRut,
      RutEnvia: c.senderRut,
      RutReceptor: c.receiverRut,
      FchResol: c.resolutionDate,
      NroResol: c.resolutionNumber,
      TmstFirmaEnv: c.signedAt,
      SubTotDTE: c.subtotals.map((s) => ({ TpoDTE: s.type, NroDTE: s.count })),
    },
  })
  const documents = envelope.documents.map((document) => stripProlog(document.xml)).join('\n')
  return `<?xml version="1.0" encoding="ISO-8859-1"?>\n<${root} xmlns="${SII_NS}" xmlns:xsi="${XSI_NS}" xsi:schemaLocation="${SII_NS} ${schema}" version="1.0"><SetDTE ID="${refuseC1('ID', envelope.setId)}">${caratula}${documents}</SetDTE></${root}>`
}
