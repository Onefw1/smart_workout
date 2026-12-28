// Offscreen Canvas anomalous worst-frame snapshot capturer with <= 150 KB & <= 5 quota limits.
// Strictly follows docs/04-core-implementation.md §4.1 & FR-08 / AC-08-2.

import {
  FORM_ERROR_METADATA,
  MAX_SNAPSHOTS_PER_SESSION,
  type FormErrorCode,
  type SnapshotSignal,
} from './index'
import { drawSnapshotBadge, renderPoseOverlay, type PoseRenderOptions } from './skeletonRenderer'

export const MAX_SNAPSHOT_BYTES = 153600 // 150 KB
const DEFAULT_MAX_WIDTH = 640
const FALLBACK_MAX_WIDTH = 480

export interface CapturedRepSnapshot {
  repIndex: number
  errorCode: FormErrorCode | null
  caption: string
  dataUrl: string
  mimeType: string
  sizeBytes: number
  capturedAtMs: number
}

export function estimateDataUrlDecodedBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx < 0) return 0
  const b64 = dataUrl.slice(commaIdx + 1)
  let padding = 0
  if (b64.endsWith('==')) padding = 2
  else if (b64.endsWith('=')) padding = 1
  return Math.max(0, Math.floor((3 * b64.length) / 4) - padding)
}

function getTargetDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxWidth: number,
): { width: number; height: number } {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    return { width: maxWidth, height: Math.round((maxWidth * 9) / 16) }
  }
  const scale = sourceWidth > maxWidth ? maxWidth / sourceWidth : 1
  return {
    width: Math.max(160, Math.round(sourceWidth * scale)),
    height: Math.max(120, Math.round(sourceHeight * scale)),
  }
}

function encodeCanvasWithinLimit(sourceCanvas: HTMLCanvasElement): {
  dataUrl: string
  mimeType: string
  sizeBytes: number
} {
  const candidates: Array<{ mime: string; quality: number; maxWidth?: number }> = [
    { mime: 'image/webp', quality: 0.72 },
    { mime: 'image/jpeg', quality: 0.75 },
    { mime: 'image/webp', quality: 0.6 },
    { mime: 'image/jpeg', quality: 0.6 },
    { mime: 'image/jpeg', quality: 0.45 },
    { mime: 'image/jpeg', quality: 0.45, maxWidth: FALLBACK_MAX_WIDTH },
    { mime: 'image/jpeg', quality: 0.35, maxWidth: FALLBACK_MAX_WIDTH },
  ]

  let bestUrl = ''
  let bestMime = 'image/jpeg'
  let bestBytes = Number.POSITIVE_INFINITY

  for (const step of candidates) {
    let target = sourceCanvas
    if (step.maxWidth && sourceCanvas.width > step.maxWidth) {
      const dims = getTargetDimensions(sourceCanvas.width, sourceCanvas.height, step.maxWidth)
      const resized = document.createElement('canvas')
      resized.width = dims.width
      resized.height = dims.height
      const rCtx = resized.getContext('2d')
      if (rCtx) {
        rCtx.drawImage(sourceCanvas, 0, 0, dims.width, dims.height)
        target = resized
      }
    }

    const dataUrl = target.toDataURL(step.mime, step.quality)
    // Skip webp candidate if browser silently fell back to PNG
    if (step.mime === 'image/webp' && !dataUrl.startsWith('data:image/webp;base64,')) {
      continue
    }

    const bytes = estimateDataUrlDecodedBytes(dataUrl)
    if (bytes < bestBytes) {
      bestUrl = dataUrl
      bestMime = dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'
      bestBytes = bytes
    }
    if (bytes > 0 && bytes <= MAX_SNAPSHOT_BYTES) {
      return { dataUrl, mimeType: bestMime, sizeBytes: bytes }
    }
  }

  return {
    dataUrl: bestUrl,
    mimeType: bestMime,
    sizeBytes: Number.isFinite(bestBytes) ? bestBytes : 0,
  }
}

/**
 * Manages two lightweight offscreen canvases (bottom valley cache & worst-error buffer)
 * and commits compressed skeleton-composited snapshots per anomalous repetition.
 */
export class OffscreenSnapshotCapturer {
  private readonly maxSnapshots: number
  private readonly bottomCanvas: HTMLCanvasElement
  private readonly pendingErrorCanvas: HTMLCanvasElement

  private hasBottomCandidate = false
  private hasPendingError = false
  private pendingErrorCode: FormErrorCode | null = null
  private pendingAngleLabel = ''

  private readonly committed = new Map<number, CapturedRepSnapshot>()

  constructor(maxSnapshots: number = MAX_SNAPSHOTS_PER_SESSION) {
    this.maxSnapshots = maxSnapshots
    this.bottomCanvas = document.createElement('canvas')
    this.pendingErrorCanvas = document.createElement('canvas')
  }

  private drawCompositeTo(
    targetCanvas: HTMLCanvasElement,
    frameSource: HTMLVideoElement | HTMLCanvasElement,
    renderOptions: PoseRenderOptions,
  ): boolean {
    const vw =
      frameSource instanceof HTMLVideoElement ? frameSource.videoWidth : frameSource.width
    const vh =
      frameSource instanceof HTMLVideoElement ? frameSource.videoHeight : frameSource.height
    if (vw <= 0 || vh <= 0) {
      return false
    }

    const { width, height } = getTargetDimensions(vw, vh, DEFAULT_MAX_WIDTH)
    targetCanvas.width = width
    targetCanvas.height = height

    const ctx = targetCanvas.getContext('2d')
    if (!ctx) return false

    ctx.save()
    if (renderOptions.mirrorX) {
      ctx.translate(width, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(frameSource, 0, 0, width, height)
    ctx.restore()

    renderPoseOverlay(ctx, width, height, renderOptions)
    return true
  }

  handleSignal(
    signal: SnapshotSignal,
    frameSource: HTMLVideoElement | HTMLCanvasElement,
    renderOptions: PoseRenderOptions,
    angleSummary: string,
    timestampMs: number,
  ): CapturedRepSnapshot | null {
    if (!signal.shouldCapture || signal.action === 'none') {
      return null
    }

    if (signal.action === 'capture_bottom_candidate') {
      if (this.committed.size >= this.maxSnapshots) return null
      if (this.drawCompositeTo(this.bottomCanvas, frameSource, renderOptions)) {
        this.hasBottomCandidate = true
      }
      return null
    }

    if (signal.action === 'capture_error_worst_frame') {
      if (this.committed.size >= this.maxSnapshots) return null
      if (this.drawCompositeTo(this.pendingErrorCanvas, frameSource, renderOptions)) {
        this.hasPendingError = true
        this.pendingErrorCode = signal.reasonErrorCode
        this.pendingAngleLabel = angleSummary
      }
      return null
    }

    if (signal.action === 'promote_bottom_candidate') {
      if (this.committed.size >= this.maxSnapshots) return null
      if (!this.hasPendingError && this.hasBottomCandidate) {
        this.pendingErrorCanvas.width = this.bottomCanvas.width
        this.pendingErrorCanvas.height = this.bottomCanvas.height
        const ctx = this.pendingErrorCanvas.getContext('2d')
        if (ctx) {
          ctx.drawImage(this.bottomCanvas, 0, 0)
          this.hasPendingError = true
          this.pendingErrorCode = signal.reasonErrorCode
          this.pendingAngleLabel = angleSummary
        }
      }
      return null
    }

    if (signal.action === 'commit_rep_snapshot' && signal.repIndex !== null) {
      if (this.committed.size >= this.maxSnapshots) {
        this.clearRepBuffers()
        return null
      }

      if (!this.hasPendingError) {
        if (this.hasBottomCandidate) {
          this.pendingErrorCanvas.width = this.bottomCanvas.width
          this.pendingErrorCanvas.height = this.bottomCanvas.height
          const bCtx = this.pendingErrorCanvas.getContext('2d')
          if (bCtx) {
            bCtx.drawImage(this.bottomCanvas, 0, 0)
            this.hasPendingError = true
          }
        } else {
          this.hasPendingError = this.drawCompositeTo(
            this.pendingErrorCanvas,
            frameSource,
            renderOptions,
          )
        }
      }

      if (!this.hasPendingError || this.pendingErrorCanvas.width === 0) {
        this.clearRepBuffers()
        return null
      }

      const errorCode = signal.reasonErrorCode ?? this.pendingErrorCode
      const errorLabel = errorCode ? FORM_ERROR_METADATA[errorCode].label : '动作异常'
      const anglePart = this.pendingAngleLabel || angleSummary
      const caption = anglePart
        ? `Rep #${signal.repIndex} | ${errorLabel} | ${anglePart}`
        : `Rep #${signal.repIndex} | ${errorLabel}`

      const ctx = this.pendingErrorCanvas.getContext('2d')
      if (ctx) {
        drawSnapshotBadge(
          ctx,
          this.pendingErrorCanvas.width,
          this.pendingErrorCanvas.height,
          caption,
          renderOptions.hud,
        )
      }

      const encoded = encodeCanvasWithinLimit(this.pendingErrorCanvas)
      this.clearRepBuffers()

      if (!encoded.dataUrl || encoded.sizeBytes === 0 || encoded.sizeBytes > MAX_SNAPSHOT_BYTES) {
        return null
      }

      const record: CapturedRepSnapshot = {
        repIndex: signal.repIndex,
        errorCode,
        caption,
        dataUrl: encoded.dataUrl,
        mimeType: encoded.mimeType,
        sizeBytes: encoded.sizeBytes,
        capturedAtMs: timestampMs,
      }
      this.committed.set(signal.repIndex, record)
      return record
    }

    return null
  }

  getSnapshotForRep(repIndex: number): CapturedRepSnapshot | null {
    return this.committed.get(repIndex) ?? null
  }

  getAllSnapshots(): CapturedRepSnapshot[] {
    return Array.from(this.committed.values()).sort((a, b) => a.repIndex - b.repIndex)
  }

  get count(): number {
    return this.committed.size
  }

  clearRepBuffers(): void {
    this.hasBottomCandidate = false
    this.hasPendingError = false
    this.pendingErrorCode = null
    this.pendingAngleLabel = ''
  }

  reset(): void {
    this.clearRepBuffers()
    this.committed.clear()
  }
}
