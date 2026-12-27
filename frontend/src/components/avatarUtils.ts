// Browser-side avatar crop/compress utility (offscreen canvas, centered square 256x256,
// compressed to <= 120 KB Data URL; backend hard cap remains 150 KB).

export const AVATAR_TARGET_SIZE = 256
export const AVATAR_MAX_BYTES = 120 * 1024
export const AVATAR_HARD_LIMIT_BYTES = 150 * 1024
export const AVATAR_CANVAS_BG = '#0F1012'
export const AVATAR_ACCEPTED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const AVATAR_OUTPUT_QUALITIES = [0.9, 0.82, 0.74, 0.66, 0.58, 0.5, 0.42] as const

export interface AvatarCropRect {
  sx: number
  sy: number
  size: number
}

export interface ProcessedAvatar {
  dataUrl: string
  width: number
  height: number
  bytes: number
  quality: number
  sourceBytes: number
  sourceFileName: string
}

export function isAcceptedAvatarMimeType(mime: string): boolean {
  return (AVATAR_ACCEPTED_MIME_TYPES as readonly string[]).includes(mime.toLowerCase())
}

export function resolveAvatarMimeType(file: Pick<File, 'type' | 'name'>): string | null {
  if (isAcceptedAvatarMimeType(file.type)) {
    return file.type.toLowerCase()
  }
  const extension = file.name.toLowerCase().split('.').pop() ?? ''
  if (extension === 'png') {
    return 'image/png'
  }
  if (extension === 'jpg' || extension === 'jpeg') {
    return 'image/jpeg'
  }
  if (extension === 'webp') {
    return 'image/webp'
  }
  return null
}

/**
 * Pure geometry: centered square crop rectangle within a source image.
 */
export function computeCenteredSquareCrop(width: number, height: number): AvatarCropRect {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { sx: 0, sy: 0, size: 0 }
  }
  const size = Math.floor(Math.min(width, height))
  return {
    sx: Math.floor((width - size) / 2),
    sy: Math.floor((height - size) / 2),
    size,
  }
}

export function estimateBase64DecodedBytes(base64: string): number {
  const cleaned = base64.replace(/\s+/g, '')
  if (cleaned.length === 0) {
    return 0
  }
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding)
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIndex = dataUrl.indexOf(',')
  if (commaIndex < 0) {
    return 0
  }
  return estimateBase64DecodedBytes(dataUrl.slice(commaIndex + 1))
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('头像图片读取失败，请更换图片后重试'))
    image.src = src
  })
}

/**
 * Validate, center-crop to 256x256 on a detached canvas and compress to a
 * JPEG Data URL whose decoded payload stays <= 120 KB.
 */
export async function processAvatarFile(file: File): Promise<ProcessedAvatar> {
  const mime = resolveAvatarMimeType(file)
  if (!mime) {
    throw new Error('仅支持 PNG / JPG / JPEG / WebP 格式的图片作为头像')
  }
  if (typeof document === 'undefined') {
    throw new Error('当前环境不支持本地头像裁剪')
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await loadImageElement(objectUrl)
    const sourceWidth = image.naturalWidth || image.width
    const sourceHeight = image.naturalHeight || image.height
    const crop = computeCenteredSquareCrop(sourceWidth, sourceHeight)
    if (crop.size <= 0) {
      throw new Error('无法识别图片尺寸，请更换图片后重试')
    }

    const canvas = document.createElement('canvas')
    canvas.width = AVATAR_TARGET_SIZE
    canvas.height = AVATAR_TARGET_SIZE
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('浏览器不支持 Canvas 2D，无法裁剪头像')
    }

    ctx.fillStyle = AVATAR_CANVAS_BG
    ctx.fillRect(0, 0, AVATAR_TARGET_SIZE, AVATAR_TARGET_SIZE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(
      image,
      crop.sx,
      crop.sy,
      crop.size,
      crop.size,
      0,
      0,
      AVATAR_TARGET_SIZE,
      AVATAR_TARGET_SIZE,
    )

    let lastBytes = 0
    for (const quality of AVATAR_OUTPUT_QUALITIES) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality)
      const bytes = estimateDataUrlBytes(dataUrl)
      lastBytes = bytes
      if (bytes > 0 && bytes <= AVATAR_MAX_BYTES) {
        return {
          dataUrl,
          width: AVATAR_TARGET_SIZE,
          height: AVATAR_TARGET_SIZE,
          bytes,
          quality,
          sourceBytes: file.size,
          sourceFileName: file.name,
        }
      }
    }

    throw new Error(
      `头像压缩后仍为 ${(lastBytes / 1024).toFixed(1)} KB，超过 120 KB 上限`,
    )
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
