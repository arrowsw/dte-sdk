import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFObject } from 'pdf-lib'
import { decodePdf417, luminanceOf, type Luminance } from './pdf417'

export type PdfPageInfo = { readonly pages: number; readonly width: number; readonly height: number }

export const pdfPage = async (bytes: Uint8Array): Promise<PdfPageInfo> => {
  const document = await PDFDocument.load(bytes)
  const { width, height } = document.getPage(0).getSize()
  return { pages: document.getPageCount(), width, height }
}

/** The width and height of every page, in order. */
export const pdfPageSizes = async (bytes: Uint8Array): Promise<readonly { width: number; height: number }[]> =>
  (await PDFDocument.load(bytes)).getPages().map((page) => page.getSize())

const rawStream = (document: PDFDocument, object: PDFObject): PDFRawStream => {
  const stream = document.context.lookup(object)
  if (!(stream instanceof PDFRawStream)) throw new Error('expected a raw stream')
  return stream
}

// The content streams of a page (the first by default), decoded and read as Latin-1.
const pageContent = async (bytes: Uint8Array, index: number): Promise<string> => {
  const document = await PDFDocument.load(bytes)
  const contents = document.getPage(index).node.Contents()
  const parts = contents instanceof PDFArray ? contents.asArray() : contents === undefined ? [] : [contents]
  return parts
    .map((part) => Buffer.from(decodePDFRawStream(rawStream(document, part)).decode()).toString('latin1'))
    .join('\n')
}

/** Every string drawn on a page (the first by default), in drawing order, one per line (WinAnsi read as Latin-1). */
export const pdfText = async (bytes: Uint8Array, index = 0): Promise<string> =>
  [...(await pageContent(bytes, index)).matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)]
    .map((match) => Buffer.from(match[1], 'hex').toString('latin1'))
    .join('\n')

/** Every string drawn on a page (the first by default) with the font size it was drawn at, in drawing order. */
export const pdfTextSizes = async (
  bytes: Uint8Array,
  index = 0,
): Promise<readonly { readonly text: string; readonly size: number }[]> =>
  [
    ...(await pageContent(bytes, index)).matchAll(/\/\S+\s+([\d.]+)\s+Tf(?:(?!\bTf\b)[\s\S])*?<([0-9A-Fa-f]+)>\s*Tj/g),
  ].map((match) => ({ text: Buffer.from(match[2], 'hex').toString('latin1'), size: Number(match[1]) }))

export type PdfTextAt = {
  readonly text: string
  readonly font: string
  readonly size: number
  readonly x: number
  readonly y: number
}

/** Every string drawn on a page (the first by default) with its font, its size and its origin as the PDF holds it (`y` counts from the bottom of the page, so a line lower on the page has a smaller `y`), in drawing order. */
export const pdfTextPositions = async (bytes: Uint8Array, index = 0): Promise<readonly PdfTextAt[]> =>
  [
    ...(await pageContent(bytes, index)).matchAll(
      /\/(\S+)\s+([\d.]+)\s+Tf(?:(?!\bTf\b)[\s\S])*?1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm\s*<([0-9A-Fa-f]+)>\s*Tj/g,
    ),
  ].map((match) => ({
    text: Buffer.from(match[5], 'hex').toString('latin1'),
    font: match[1],
    size: Number(match[2]),
    x: Number(match[3]),
    y: Number(match[4]),
  }))

export type PdfBox = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Every rectangle drawn on a page (the first by default) with its bottom left corner as the PDF holds it, in drawing order. */
export const pdfBoxes = async (bytes: Uint8Array, index = 0): Promise<readonly PdfBox[]> =>
  [
    ...(await pageContent(bytes, index)).matchAll(
      /1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm(?:\s+1 0 0 1 0 0 cm)*\s+0 0 m\s+0 (-?[\d.]+) l\s+(-?[\d.]+) \3 l\s+\4 0 l\s+h/g,
    ),
  ].map((match) => ({ x: Number(match[1]), y: Number(match[2]), width: Number(match[4]), height: Number(match[3]) }))

export type PdfImage = { readonly width: number; readonly height: number; readonly pixels: Luminance | null }

const numberOf = (dict: PDFDict, key: string): number => Number(dict.get(PDFName.of(key))?.toString())

/** The image objects of a page (the first by default); `pixels` is null for an encoding the test helper cannot decode (JPEG). */
export const pdfImages = async (bytes: Uint8Array, index = 0): Promise<readonly PdfImage[]> => {
  const document = await PDFDocument.load(bytes)
  const xobjects = document.getPage(index).node.Resources()?.lookup(PDFName.of('XObject'))
  if (!(xobjects instanceof PDFDict)) return []
  const images: PdfImage[] = []
  for (const [, value] of xobjects.entries()) {
    const stream = rawStream(document, value)
    if (stream.dict.get(PDFName.of('Subtype'))?.toString() !== '/Image') continue
    const width = numberOf(stream.dict, 'Width')
    const height = numberOf(stream.dict, 'Height')
    try {
      const data = decodePDFRawStream(stream).decode()
      const mask = stream.dict.get(PDFName.of('SMask'))
      const alpha = mask === undefined ? null : decodePDFRawStream(rawStream(document, mask)).decode()
      images.push({ width, height, pixels: luminanceOf(data, width, height, alpha) })
    } catch {
      images.push({ width, height, pixels: null })
    }
  }
  return images
}

/** The TED decoded from the stamp embedded in a page of the PDF (the first by default), by an independent PDF417 reader. */
export const decodeStampInPdf = async (bytes: Uint8Array, index = 0): Promise<string> => {
  for (const image of await pdfImages(bytes, index)) {
    if (image.pixels === null) continue
    try {
      return decodePdf417(image.pixels)
    } catch {
      // not the stamp (a logo): try the next image
    }
  }
  throw new Error('no decodable stamp in the PDF')
}
