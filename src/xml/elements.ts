import { canonicalAttribute, canonicalText } from './c14n'
import { escapeXmlAttribute, escapeXmlMarkup, escapeXmlText } from './escape'

const ELEMENT_NODE = 1
const TEXT_NODE = 3
const CDATA_NODE = 4
const PROCESSING_INSTRUCTION_NODE = 7
const COMMENT_NODE = 8

/**
 * EN: The child elements of an element, in document order.
 * ES: Los elementos hijos de un elemento, en el orden del documento.
 */
export const childElements = (parent: Element): readonly Element[] =>
  Array.from(parent.childNodes).filter((node): node is Element => node.nodeType === ELEMENT_NODE)

/**
 * EN: The first child element named `tag`, or undefined.
 * ES: El primer elemento hijo llamado `tag`, o undefined.
 */
export const child = (parent: Element | undefined, tag: string): Element | undefined =>
  parent === undefined ? undefined : childElements(parent).find((element) => element.tagName === tag)

/**
 * EN: The trimmed text at a path of child elements, or null when the path is missing or the text is empty.
 * ES: El texto recortado en una ruta de elementos hijos, o null si falta la ruta o el texto está vacío.
 */
export const textAt = (parent: Element | undefined, ...path: readonly string[]): string | null => {
  const element = path.reduce<Element | undefined>(child, parent)
  const text = element?.textContent?.trim()
  return text === undefined || text === '' ? null : text
}

/**
 * EN: The text as a whole number, or null when it is not one written in digits.
 * ES: El texto como número entero, o null si no es uno escrito en dígitos.
 */
export const integer = (text: string | null): number | null =>
  text !== null && /^\d+$/.test(text) ? Number(text) : null

/**
 * EN: The text as a whole number that may carry a minus sign, or null when it is not one. For the amounts the schema
 * declares as signed, such as the total of a settlement invoice.
 * ES: El texto como número entero que puede llevar signo menos, o null si no lo es. Para los montos que el esquema
 * declara con signo, como el total de una liquidación factura.
 */
export const signedInteger = (text: string | null): number | null =>
  text !== null && /^-?\d+$/.test(text) ? Number(text) : null

/**
 * EN: The text as a number written in digits, with a minus sign and decimals if it has them, or null when it is not
 * one. For the amounts the schema declares as decimals, such as the total of an export document.
 * ES: El texto como número escrito en dígitos, con signo menos y decimales si los trae, o null si no lo es. Para los
 * montos que el esquema declara como decimales, como el total de un documento de exportación.
 */
export const decimalNumber = (text: string | null): number | null =>
  text !== null && /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null

/**
 * EN: Every element below an element, in document order.
 * ES: Todos los elementos bajo un elemento, en el orden del documento.
 */
export const descendants = (element: Element): readonly Element[] => Array.from(element.getElementsByTagName('*'))

/**
 * EN: The elements among `elements` whose local name is `name`, whatever their prefix.
 * ES: Los elementos de `elements` cuyo nombre local es `name`, con cualquier prefijo.
 */
export const named = (elements: readonly Element[], name: string): readonly Element[] =>
  elements.filter((element) => element.localName === name)

/**
 * EN: The namespace declarations an element carries (`xmlns`, `xmlns:*`), as name and value.
 * ES: Las declaraciones de namespace que lleva un elemento (`xmlns`, `xmlns:*`), como nombre y valor.
 */
export const declarationsOf = (element: Element): readonly (readonly [string, string])[] =>
  Array.from(element.attributes)
    .filter((attribute) => attribute.name === 'xmlns' || attribute.name.startsWith('xmlns:'))
    .map((attribute) => [attribute.name, attribute.value] as const)

const UNREAD_NODES: readonly number[] = [CDATA_NODE, PROCESSING_INSTRUCTION_NODE, COMMENT_NODE]

// Text nodes have no child list in xmldom.
const nodesOf = (node: Node): readonly Node[] => [node, ...Array.from(node.childNodes ?? []).flatMap(nodesOf)]

/**
 * EN: The text of every comment, CDATA section and processing instruction of a node and of what it holds, in document
 * order: the places where a text can hold tags that are no tags.
 * ES: El texto de cada comentario, sección CDATA e instrucción de procesamiento de un nodo y de lo que contiene, en el
 * orden del documento: los lugares donde un texto puede traer etiquetas que no son etiquetas.
 */
export const unreadTexts = (node: Node): readonly string[] =>
  nodesOf(node)
    .filter((inner) => UNREAD_NODES.includes(inner.nodeType))
    .map((inner) => (inner as CharacterData).data)

/**
 * EN: True when an element and everything in it is plain: no prefixed element, no namespace declaration, and no
 * comment, CDATA section or processing instruction. Its element names then mean the same to every reader, whether it
 * matches names by prefix or by namespace, and its text is all in text nodes.
 * ES: True cuando un elemento y todo lo que contiene es simple: ningún elemento con prefijo, ninguna declaración de
 * namespace, y ningún comentario, sección CDATA ni instrucción de procesamiento. Sus nombres de elemento significan
 * entonces lo mismo para cualquier lector, compare nombres por prefijo o por namespace, y todo su texto está en nodos de
 * texto.
 */
export const isPlain = (element: Element): boolean =>
  nodesOf(element).every(
    (node) =>
      !UNREAD_NODES.includes(node.nodeType) &&
      (node.nodeType !== ELEMENT_NODE ||
        (!(node as Element).tagName.includes(':') && declarationsOf(node as Element).length === 0)),
  )

const flatten = (element: Element, escape: (text: string) => string): string => {
  const attributes = Array.from(
    element.attributes,
    (attribute) => ` ${attribute.name}="${escapeXmlAttribute(attribute.value)}"`,
  )
  const elements = childElements(element)
  const content =
    elements.length > 0 ? elements.map((inner) => flatten(inner, escape)).join('') : escape(String(element.textContent))
  return `<${element.tagName}${attributes.join('')}>${content}</${element.tagName}>`
}

/**
 * EN: The texts an SII-style signature over an element (`DA` under `FRMA`, `DD` under `FRMT`) may cover, written from
 * the element itself, so the bytes checked are the bytes read: the element flattened, with no whitespace between tags
 * and its attributes in document order, its texts escaped the SII's way (the five XML entities, any other character as
 * itself) or with only `&`, `<` and `>` escaped, as other writers do. The signature is over their ISO-8859-1 bytes.
 * ES: Los textos que puede cubrir una firma al estilo del SII sobre un elemento (`DA` bajo `FRMA`, `DD` bajo `FRMT`),
 * escritos desde el propio elemento, así los bytes chequeados son los bytes leídos: el elemento aplanado, sin espacios
 * entre etiquetas y con sus atributos en el orden del documento, sus textos escapados a la manera del SII (las cinco
 * entidades XML, todo otro carácter tal cual) o con solo `&`, `<` y `>` escapados, como hacen otros escritores. La firma
 * es sobre sus bytes ISO-8859-1.
 */
export const signedForms = (element: Element): readonly string[] => [
  ...new Set([flatten(element, escapeXmlText), flatten(element, escapeXmlMarkup)]),
]

// A raw NEL (U+0085) or LS (U+2028) is a character to a reader of XML 1.0 and a line feed to one that follows XML 1.1,
// as xmldom does when nothing is asked of it; a reference to either is the character to both, and LS has no other way
// into ISO-8859-1. So a form written from an element keeps them as references, in text and in attribute values alike
// (CR, tab and LF are already escaped by C14N's rules), and reads the same wherever it goes. C14N's own output is left
// as it is.
const keepBreaks = (text: string): string => text.replace(/\x85/g, '&#x85;').replace(/\u{2028}/gu, '&#x2028;')
/**
 * EN: A text with the two references `writeXml` writes for NEL and LS read as the characters. For a reader of the
 * library that keeps a numeric reference as it is written, as the one of a book line does, so what was written from an
 * element reads as the file it came from.
 * ES: Un texto con las dos referencias que `writeXml` escribe para NEL y LS leídas como los caracteres. Para un lector
 * de la librería que deja una referencia numérica tal como está escrita, como el de la línea de un libro, así lo
 * escrito desde un elemento se lee como el archivo del que vino.
 */
export const readBreaks = (text: string): string => text.replace(/&#x85;/g, '\x85').replace(/&#x2028;/g, '\u{2028}')
const writeText = (text: string): string => keepBreaks(canonicalText(text))
const writeAttribute = (value: string): string => keepBreaks(canonicalAttribute(value))

const writeNode = (node: Node): string => {
  if (node.nodeType === ELEMENT_NODE) return writeXml(node as Element)
  if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_NODE) return writeText((node as CharacterData).data)
  if (node.nodeType === COMMENT_NODE) return `<!--${(node as CharacterData).data}-->`
  const instruction = node as ProcessingInstruction
  return `<?${instruction.target} ${instruction.data}?>`
}

/**
 * EN: An element written as XML from the DOM, with the same content: its name, its attributes (its own namespace
 * declarations included) in document order, its text, comments and instructions, and its elements. It reads back into
 * the same elements, attributes and text, but it is not the input byte for byte: a CDATA section becomes escaped text,
 * a character reference the character (but NEL and LS, which are written as references however they came, since a reader
 * that follows XML 1.1 takes the raw ones for line ends), an empty element `<X/>`, and every attribute takes double
 * quotes.
 * `declarations` adds namespace declarations to the element, such as the ones it inherits.
 * ES: Un elemento escrito como XML desde el DOM, con el mismo contenido: su nombre, sus atributos (incluidas sus propias
 * declaraciones de namespace) en el orden del documento, su texto, comentarios e instrucciones, y sus elementos. Se lee
 * de vuelta en los mismos elementos, atributos y texto, pero no es la entrada byte a byte: una sección CDATA pasa a
 * texto escapado, una referencia de carácter al carácter (salvo NEL y LS, que se escriben como referencias vengan como
 * vengan, porque un lector que sigue XML 1.1 toma los crudos por fines de línea), un elemento vacío a `<X/>`, y todo
 * atributo lleva comillas dobles. `declarations` agrega declaraciones de namespace al elemento, como las que hereda.
 */
export const writeXml = (element: Element, declarations: readonly (readonly [string, string])[] = []): string => {
  const attributes = [
    ...declarations,
    ...Array.from(element.attributes, (attribute) => [attribute.name, attribute.value]),
  ]
    .map(([name, value]) => ` ${name}="${writeAttribute(value)}"`)
    .join('')
  const content = Array.from(element.childNodes, writeNode).join('')
  return element.childNodes.length === 0
    ? `<${element.tagName}${attributes}/>`
    : `<${element.tagName}${attributes}>${content}</${element.tagName}>`
}
