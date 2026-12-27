// Browser adapter: composites the mirrored camera frame with the semantic skeleton
// and angle overlay on an offscreen canvas, then records it via MediaRecorder.

import { renderPoseOverlay, type PoseRenderOptions } from './skeletonRenderer'

export interface RecordedVideoArtifact {
  blob: Blob
  objectUrl: string
  mimeType: string
  sizeBytes: number
  durationMs: number
}

const MIME_CANDIDATES: readonly string[] = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4;codecs=h264',
  'video/mp4',
]

const DEFAULT_MAX_WIDTH = 640
const DEFAULT_FPS = 30
const DEFAULT_VIDEO_BITS_PER_SECOND = 1_200_000

function resolveCanvasSize(videoWidth: number, videoHeight: number): { width: number; height: number } {
  if (videoWidth <= 0 || videoHeight <= 0) {
    return { width: DEFAULT_MAX_WIDTH, height: 360 }
  }
  const rawWidth = Math.min(DEFAULT_MAX_WIDTH, videoWidth)
  const evenWidth = Math.max(2, Math.floor(rawWidth / 2) * 2)
  const scaledHeight = (evenWidth * videoHeight) / videoWidth
  const evenHeight = Math.max(2, Math.round(scaledHeight / 2) * 2)
  return { width: evenWidth, height: evenHeight }
}

function resolveBaseMimeType(mimeType: string): string {
  const base = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
  return base === 'video/mp4' ? 'video/mp4' : 'video/webm'
}

export class CameraCompositeRecorder {
  private canvas: HTMLCanvasElement | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private chunks: Blob[] = []
  private active = false
  private discarded = false
  private containerMimeType = 'video/webm'

  static isSupported(): boolean {
    return (
      typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    )
  }

  get isActive(): boolean {
    return this.active
  }

  get mimeType(): string {
    return this.containerMimeType
  }

  start(videoEl: HTMLVideoElement): boolean {
    if (this.active) {
      return true
    }
    if (!CameraCompositeRecorder.isSupported()) {
      return false
    }
    const mimeType = MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate))
    if (!mimeType) {
      return false
    }

    const dims = resolveCanvasSize(videoEl.videoWidth, videoEl.videoHeight)
    const canvas = document.createElement('canvas')
    canvas.width = dims.width
    canvas.height = dims.height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return false
    }

    this.canvas = canvas
    this.ctx = ctx
    this.paintFrame(videoEl, null)

    let stream: MediaStream | null = null
    try {
      stream = canvas.captureStream(DEFAULT_FPS)
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: DEFAULT_VIDEO_BITS_PER_SECOND,
      })
      this.chunks = []
      this.discarded = false
      this.containerMimeType = resolveBaseMimeType(mimeType)
      recorder.ondataavailable = (event: BlobEvent) => {
        if (this.recorder === recorder && !this.discarded && event.data && event.data.size > 0) {
          this.chunks.push(event.data)
        }
      }
      this.recorder = recorder
      recorder.start(250)
      this.stream = stream
      this.active = true
      return true
    } catch {
      stream?.getTracks().forEach((track) => track.stop())
      this.cleanup()
      return false
    }
  }

  drawFrame(videoEl: HTMLVideoElement, renderOpts: PoseRenderOptions): void {
    if (!this.active || !this.canvas || !this.ctx) {
      return
    }
    if (videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
      return
    }
    this.paintFrame(videoEl, renderOpts)
  }

  pause(): void {
    if (this.recorder && this.recorder.state === 'recording') {
      try {
        this.recorder.pause()
      } catch {
        // Ignore transient recorder state errors
      }
    }
  }

  resume(): void {
    if (this.recorder && this.recorder.state === 'paused') {
      try {
        this.recorder.resume()
      } catch {
        // Ignore transient recorder state errors
      }
    }
  }

  stop(durationMs: number): Promise<RecordedVideoArtifact | null> {
    return new Promise((resolve) => {
      const recorder = this.recorder
      if (!recorder || recorder.state === 'inactive') {
        this.cleanup()
        resolve(null)
        return
      }

      recorder.addEventListener(
        'stop',
        () => {
          if (this.discarded) {
            this.cleanup()
            resolve(null)
            return
          }
          const blob = new Blob(this.chunks, { type: this.containerMimeType })
          const objectUrl = URL.createObjectURL(blob)
          const artifact: RecordedVideoArtifact = {
            blob,
            objectUrl,
            mimeType: this.containerMimeType,
            sizeBytes: blob.size,
            durationMs: Math.max(0, Math.round(durationMs)),
          }
          this.cleanup()
          resolve(artifact)
        },
        { once: true },
      )

      try {
        recorder.stop()
      } catch {
        this.cleanup()
        resolve(null)
      }
    })
  }

  cancel(): void {
    this.discarded = true
    const recorder = this.recorder
    if (recorder) {
      recorder.ondataavailable = null
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop()
        } catch {
          // Ignore stop errors while discarding
        }
      }
    }
    this.cleanup()
  }

  private paintFrame(videoEl: HTMLVideoElement, renderOpts: PoseRenderOptions | null): void {
    const canvas = this.canvas
    const ctx = this.ctx
    if (!canvas || !ctx) {
      return
    }
    const width = canvas.width
    const height = canvas.height
    ctx.save()
    ctx.fillStyle = '#060708'
    ctx.fillRect(0, 0, width, height)

    // Mirror the camera frame to match the self-view preview, then align the overlay.
    ctx.save()
    ctx.translate(width, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(videoEl, 0, 0, width, height)
    ctx.restore()

    if (renderOpts) {
      const mergedOptions: PoseRenderOptions = {
        ...renderOpts,
        mirrorX: true,
        landmarks: renderOpts.landmarks,
      }
      renderPoseOverlay(ctx, width, height, mergedOptions)
    }
    ctx.restore()
  }

  private cleanup(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop()
      }
    }
    this.stream = null
    this.recorder = null
    this.canvas = null
    this.ctx = null
    this.chunks = []
    this.active = false
  }
}
