// Minimal, dependency-free PDF 1.4 writer for FR-15.
// Pure TypeScript (no DOM / Vue / Pinia): every A4 page is embedded as a
// full-page JPEG image XObject (DCTDecode), so Chinese text is rasterized by
// the canvas renderer and never requires PDF font embedding.

export interface PdfImagePage {
  jpegBytes: Uint8Array
  pixelWidth: number
  pixelHeight: number
}

/** A4 portrait dimensions in PostScript points (210mm x 297mm). */
export const A4_PAGE_WIDTH_PT = 595.28
export const A4_PAGE_HEIGHT_PT = 841.89

function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index += 1) {
    out[index] = text.charCodeAt(index) & 0xff
  }
  return out
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

export function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const commaIndex = dataUrl.indexOf(',')
  if (commaIndex < 0) {
    throw new Error('无效的图片 Data URL，无法写入 PDF')
  }
  return decodeBase64ToBytes(dataUrl.slice(commaIndex + 1))
}

/**
 * Assemble a valid PDF 1.4 file whose pages each contain one full-bleed
 * JPEG image. Object layout per page: Page -> Contents -> Image XObject.
 */
export function buildA4ImagePdf(pages: readonly PdfImagePage[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('生成 PDF 至少需要一页报告内容')
  }

  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0

  const push = (part: Uint8Array | string): void => {
    const bytes = typeof part === 'string' ? asciiBytes(part) : part
    chunks.push(bytes)
    length += bytes.length
  }
  const startObject = (id: number): void => {
    offsets[id] = length
    push(`${id} 0 obj\n`)
  }

  push('%PDF-1.4\n')
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))

  const pageCount = pages.length
  const pageObjectId = (index: number): number => 3 + index * 3
  const contentObjectId = (index: number): number => 4 + index * 3
  const imageObjectId = (index: number): number => 5 + index * 3

  startObject(1)
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

  startObject(2)
  const kids = Array.from({ length: pageCount }, (_, index) => `${pageObjectId(index)} 0 R`).join(' ')
  push(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>\nendobj\n`)

  pages.forEach((page, index) => {
    const pageId = pageObjectId(index)
    const contentId = contentObjectId(index)
    const imageId = imageObjectId(index)
    const contentBytes = asciiBytes(
      `q ${A4_PAGE_WIDTH_PT} 0 0 ${A4_PAGE_HEIGHT_PT} 0 0 cm /Im0 Do Q\n`,
    )

    startObject(pageId)
    push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_PAGE_WIDTH_PT} ${A4_PAGE_HEIGHT_PT}] ` +
        `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    )

    startObject(contentId)
    push(`<< /Length ${contentBytes.length} >>\nstream\n`)
    push(contentBytes)
    push('endstream\nendobj\n')

    startObject(imageId)
    push(
      `<< /Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`,
    )
    push(page.jpegBytes)
    push('\nendstream\nendobj\n')
  })

  const objectCount = 2 + pageCount * 3
  const xrefStart = length
  const xrefLines: string[] = ['xref\n', `0 ${objectCount + 1}\n`, '0000000000 65535 f \n']
  for (let id = 1; id <= objectCount; id += 1) {
    const offset = offsets[id] ?? 0
    xrefLines.push(`${String(offset).padStart(10, '0')} 00000 n \n`)
  }
  push(xrefLines.join(''))
  push(`trailer\n<< /Size ${objectCount + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`)

  return concatBytes(chunks)
}
