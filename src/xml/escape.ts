import { DteError } from '../errors'

// The control characters XML 1.0 has no way to carry, U+0000 to U+001F but the tab, the line feed and the carriage
// return: a text with one of them is not XML 1.0, and a parser that follows it refuses the document it is written in.
// And U+007F, the delete character, which XML 1.0 carries and discourages: nobody sees it, and it says nothing.
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

/**
 * EN: Drops the control characters XML 1.0 forbids (U+0000 to U+001F but the tab, the line feed and the carriage
 * return), which no escaping can write, and U+007F, the delete character.
 * ES: Quita los caracteres de control que XML 1.0 prohíbe (U+0000 a U+001F salvo el tabulador, el salto de línea y el
 * retorno de carro), que ningún escapado puede escribir, y U+007F, el carácter de borrado.
 */
export const dropControls = (value: string): string => value.replace(CONTROLS, '')

/**
 * EN: The value as it came, once its text is seen to hold no character from U+0080 to U+009F (the C1 control
 * characters, NEL among them). ISO/IEC 8859-1 gives them no character: a text has one when it was decoded with another
 * encoding than its own, and then says something else than what was written. For what does not go through
 * `sanitizeText`, which refuses them too.
 * ES: El valor tal como vino, una vez visto que su texto no trae ningún carácter de U+0080 a U+009F (los caracteres de
 * control C1, NEL entre ellos). ISO/IEC 8859-1 no les da ningún carácter: un texto trae uno cuando se decodificó con
 * otra codificación que la suya, y entonces dice otra cosa que lo que se escribió. Para lo que no pasa por
 * `sanitizeText`, que también los rechaza.
 * @throws {DteError} EN: `ENCODING_UNSUPPORTED_CHAR { field, index, codePoint }`. ES: `ENCODING_UNSUPPORTED_CHAR { field, index, codePoint }`.
 */
export const refuseC1 = <T>(field: string, value: T): T => {
  const text = String(value)
  const index = text.search(/[\u0080-\u009F]/)
  if (index >= 0) throw new DteError('ENCODING_UNSUPPORTED_CHAR', { field, index, codePoint: text.charCodeAt(index) })
  return value
}

/**
 * EN: A text read from a document already signed, without its characters from U+0080 to U+009F. What a caller gives is
 * refused with one, so it can be written right; what a signed document says no caller can change.
 * ES: Un texto leído de un documento ya firmado, sin sus caracteres de U+0080 a U+009F. Lo que entrega quien llama se
 * rechaza si trae uno, para que se escriba bien; lo que dice un documento firmado no lo puede cambiar quien llama.
 */
export const dropC1 = (value: string): string => value.replace(/[\u0080-\u009F]/g, '')

/**
 * EN: Escapes a text node value with the five XML entities (`& < > " '`).
 * ES: Escapa el valor de un nodo de texto con las cinco entidades XML (`& < > " '`).
 */
export const escapeXmlText = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

/**
 * EN: Escapes a text node value with only `&`, `<` and `>`; quotes and apostrophes stay as they are. It is the escaping
 * of a signed XML carried as text inside a SOAP parameter.
 * ES: Escapa el valor de un nodo de texto solo con `&`, `<` y `>`; las comillas y los apóstrofes quedan como están. Es
 * el escapado de un XML firmado que viaja como texto dentro de un parámetro SOAP.
 */
export const escapeXmlMarkup = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * EN: Escapes an attribute value quoted with double quotes.
 * ES: Escapa el valor de un atributo entre comillas dobles.
 */
export const escapeXmlAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
