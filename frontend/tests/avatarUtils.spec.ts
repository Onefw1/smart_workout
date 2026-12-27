import { describe, expect, it } from 'vitest'
import {
  AVATAR_HARD_LIMIT_BYTES,
  AVATAR_MAX_BYTES,
  AVATAR_TARGET_SIZE,
  computeCenteredSquareCrop,
  estimateBase64DecodedBytes,
  estimateDataUrlBytes,
  isAcceptedAvatarMimeType,
  processAvatarFile,
  resolveAvatarMimeType,
} from '@/components/avatarUtils'

function base64Of(text: string): string {
  return Buffer.from(text, 'utf-8').toString('base64')
}

describe('avatarUtils pure crop and size helpers', () => {
  it('enforces 256x256 target and <= 120 KB budget within backend 150 KB hard cap', () => {
    expect(AVATAR_TARGET_SIZE).toBe(256)
    expect(AVATAR_MAX_BYTES).toBe(120 * 1024)
    expect(AVATAR_HARD_LIMIT_BYTES).toBe(150 * 1024)
    expect(AVATAR_MAX_BYTES).toBeLessThanOrEqual(AVATAR_HARD_LIMIT_BYTES)
  })

  it('computes centered square crop for landscape, portrait and square sources', () => {
    expect(computeCenteredSquareCrop(800, 600)).toEqual({ sx: 100, sy: 0, size: 600 })
    expect(computeCenteredSquareCrop(600, 900)).toEqual({ sx: 0, sy: 150, size: 600 })
    expect(computeCenteredSquareCrop(512, 512)).toEqual({ sx: 0, sy: 0, size: 512 })
    expect(computeCenteredSquareCrop(0, 512)).toEqual({ sx: 0, sy: 0, size: 0 })
    expect(computeCenteredSquareCrop(Number.NaN, 512)).toEqual({ sx: 0, sy: 0, size: 0 })
    // Odd dimensions floor cleanly without exceeding bounds
    const odd = computeCenteredSquareCrop(101, 75)
    expect(odd).toEqual({ sx: 13, sy: 0, size: 75 })
    expect(odd.sx * 2 + odd.size).toBeLessThanOrEqual(101)
  })

  it('estimates decoded bytes of base64 payloads and data URLs', () => {
    const b64 = base64Of('smart-fitness-coach')
    expect(estimateBase64DecodedBytes(b64)).toBe('smart-fitness-coach'.length)
    expect(estimateBase64DecodedBytes('')).toBe(0)
    expect(estimateDataUrlBytes(`data:image/jpeg;base64,${b64}`)).toBe(
      'smart-fitness-coach'.length,
    )
    expect(estimateDataUrlBytes('not-a-data-url')).toBe(0)

    // Base64 with padding ("hi" -> "aGk=") decodes to 2 bytes
    expect(estimateBase64DecodedBytes('aGk=')).toBe(2)
  })

  it('validates accepted avatar MIME types and extensions case-insensitively', () => {
    expect(isAcceptedAvatarMimeType('image/png')).toBe(true)
    expect(isAcceptedAvatarMimeType('IMAGE/JPEG')).toBe(true)
    expect(isAcceptedAvatarMimeType('image/gif')).toBe(false)
    expect(resolveAvatarMimeType({ type: 'image/webp', name: 'a.bin' })).toBe('image/webp')
    expect(resolveAvatarMimeType({ type: '', name: 'Photo.JPG' })).toBe('image/jpeg')
    expect(resolveAvatarMimeType({ type: '', name: 'avatar.jpeg' })).toBe('image/jpeg')
    expect(resolveAvatarMimeType({ type: '', name: 'avatar.png' })).toBe('image/png')
    expect(resolveAvatarMimeType({ type: '', name: 'avatar.heic' })).toBeNull()
  })

  it('rejects unsupported files and missing browser canvas environment', async () => {
    const gifFile = { type: 'image/gif', name: 'a.gif', size: 1024 } as File
    await expect(processAvatarFile(gifFile)).rejects.toThrow('仅支持 PNG / JPG / JPEG / WebP')

    const pngFile = { type: 'image/png', name: 'a.png', size: 1024 } as File
    // Vitest runs in pure Node environment where document is undefined
    expect(typeof document).toBe('undefined')
    await expect(processAvatarFile(pngFile)).rejects.toThrow('当前环境不支持本地头像裁剪')
  })
})
