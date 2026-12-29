import { XMLBuilder } from 'fast-xml-parser'
import { dropControls, refuseC1 } from './escape'

const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  format: false,
  tagValueProcessor: refuseC1,
  attributeValueProcessor: refuseC1,
})

/**
 * EN: Serializes a plain object to compact XML. Keys become elements in insertion order, `@_name` keys become
 * attributes, arrays repeat the element and values are entity-escaped. A control character XML 1.0 forbids has no
 * escaping: it is dropped, whatever value brought it, so what is written is always XML. U+007F is dropped with them. A
 * character from U+0080 to U+009F is refused: ISO/IEC 8859-1 gives it no character, a text has it when it was decoded
 * with another encoding than its own, and U+0085 among them is a line feed to some readers, which work out another
 * digest.
 * ES: Serializa un objeto plano a XML compacto. Las claves son elementos en orden de inserción, las claves `@_nombre`
 * son atributos, los arreglos repiten el elemento y los valores se escapan con entidades. Un carácter de control que
 * XML 1.0 prohíbe no tiene escapado: se quita, venga del valor que venga, así lo escrito siempre es XML. U+007F se
 * quita con ellos. Un carácter de U+0080 a U+009F se rechaza: ISO/IEC 8859-1 no le da ningún carácter, un texto lo trae
 * cuando se decodificó con otra codificación que la suya, y U+0085 entre ellos es un salto de línea para algunos
 * lectores, que calculan otro digest.
 * @throws {DteError} EN: `ENCODING_UNSUPPORTED_CHAR { field, index, codePoint }` for a character from U+0080 to U+009F, `field` being the element or the attribute. ES: `ENCODING_UNSUPPORTED_CHAR { field, index, codePoint }` ante un carácter de U+0080 a U+009F; `field` es el elemento o el atributo.
 */
export const buildXml = (value: Readonly<Record<string, unknown>>): string =>
  dropControls(builder.build(value) as string)
