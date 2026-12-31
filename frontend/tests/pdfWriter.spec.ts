import { describe, expect, it } from 'vitest'
import {
  A4_PAGE_HEIGHT_PT,
  A4_PAGE_WIDTH_PT,
  buildA4ImagePdf,
  dataUrlToBytes,
  decodeBase64ToBytes,
  type PdfImagePage,
} from '@/components/report/pdfWriter'

function latin1(bytes: Uint8Array): string {
  let out = ''
  for (let index = 0; index < bytes.length; index += 1) {
    out += String.fromCharCode(bytes[index] ?? 0)
  }
  return out
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, from = 0): number {
  outer: for (let i = from; i <= haystack.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        continue outer
      }
    }
    return i
  }
  return -1
}

describe('PDF writer byte assembly (FR-15 / AC-15-3)', () => {
  const jpegOne = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])
  const jpegTwo = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 9, 8, 7, 0xff, 0xd9])
  const pages: PdfImagePage[] = [
    { jpegBytes: jpegOne, pixelWidth: 1240, pixelHeight: 1754 },
    { jpegBytes: jpegTwo, pixelWidth: 1240, pixelHeight: 1754 },
  ]

  it('assembles a valid multi-page A4 PDF 1.4 with JPEG image XObjects and a consistent xref table', () => {
    const pdf = buildA4ImagePdf(pages)
    const text = latin1(pdf)

    expect(text.startsWith('%PDF-1.4\n')).toBe(true)
    expect(text.endsWith('%%EOF\n')).toBe(true)
    expect(A4_PAGE_WIDTH_PT).toBe(595.28)
    expect(A4_PAGE_HEIGHT_PT).toBe(841.89)

    expect(text).toContain('/Type /Catalog /Pages 2 0 R')
    expect(text).toContain('/Type /Pages /Kids [3 0 R 6 0 R] /Count 2')
    expect(text).toContain('/Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89]')
    expect(text).toContain('/Resources << /XObject << /Im0 5 0 R >> >>')
    expect(text).toContain('/Resources << /XObject << /Im0 8 0 R >> >>')
    expect(text).toContain('/Subtype /Image /Width 1240 /Height 1754')
    expect(text).toContain('/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode')
    expect(text).toContain('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q')

    // Original JPEG byte streams are preserved verbatim inside the image objects.
    const firstJpegOffset = indexOfBytes(pdf, jpegOne)
    const secondJpegOffset = indexOfBytes(pdf, jpegTwo)
    expect(firstJpegOffset).toBeGreaterThan(0)
    expect(secondJpegOffset).toBeGreaterThan(firstJpegOffset)

    // startxref must point at the xref table, and each entry must point at "N 0 obj".
    const xrefIndex = text.lastIndexOf('\nxref\n') + 1
    expect(xrefIndex).toBeGreaterThan(0)
    const startxrefMatch = /startxref\n(\d+)\n%%EOF\n$/.exec(text)
    expect(startxrefMatch).not.toBeNull()
    expect(Number(startxrefMatch?.[1])).toBe(xrefIndex)

    const xrefBlock = text.slice(xrefIndex).split('trailer\n')[0] ?? ''
    expect(xrefBlock).toContain('xref\n0 9\n0000000000 65535 f \n')
    const offsets = Array.from(xrefBlock.matchAll(/^(\d{10}) 00000 n $/gm)).map((match) =>
      Number(match[1]),
    )
    expect(offsets).toHaveLength(8)
    offsets.forEach((offset, index) => {
      const expected = `${index + 1} 0 obj\n`
      expect(text.slice(offset, offset + expected.length)).toBe(expected)
    })

    expect(text).toContain('trailer\n<< /Size 9 /Root 1 0 R >>')
  })

  it('rejects an empty page list with a clear error', () => {
    expect(() => buildA4ImagePdf([])).toThrow('至少需要一页')
  })

  it('decodes base64 data URLs into raw bytes', () => {
    expect(Array.from(dataUrlToBytes('data:image/jpeg;base64,AQIDBA=='))).toEqual([1, 2, 3, 4])
    expect(Array.from(decodeBase64ToBytes('//8='))).toEqual([255, 255])
    expect(() => dataUrlToBytes('not-a-data-url')).toThrow('无效的图片 Data URL')
  })
})
