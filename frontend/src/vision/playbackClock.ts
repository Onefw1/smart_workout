// Pure TypeScript playback clock & transport state machine for the AI Trainer demo stage.
// Zero DOM/BOM/Vue/MediaPipe dependencies; every timestamp is injected by the adapter layer.
// Strictly aligned with docs/04-core-implementation.md §1.6, FR-05, AC-05-3 & AC-05-4.

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'ended'

export interface PlaybackClockStartOptions {
  /** Finite timeline duration in ms. 0 (or omitted) means a live stream without an end. */
  durationMs?: number
  startPositionMs?: number
}

export interface PlaybackTickOptions {
  /**
   * Whether `tick` advances the timeline position. External media sources (real MP4 / upload)
   * pass `false` and feed the timeline through `syncPosition(video.currentTime * 1000)` instead,
   * so buffering or stalls can never push the position to the end prematurely.
   */
  advancePosition?: boolean
}

export function clampPlaybackPosition(targetMs: number, durationMs: number): number {
  if (!Number.isFinite(targetMs) || targetMs <= 0) {
    return 0
  }
  if (Number.isFinite(durationMs) && durationMs > 0) {
    return Math.min(targetMs, durationMs)
  }
  return targetMs
}

export function computeProgressRatio(positionMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return 0
  }
  if (!Number.isFinite(positionMs) || positionMs <= 0) {
    return 0
  }
  return Math.min(1, positionMs / durationMs)
}

export function formatPlaybackTime(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0
  const totalSec = Math.floor(safeMs / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

/**
 * Deterministic playback clock with two time bases:
 * - `position`: media/script timeline position (drives the progress bar and seeking)
 * - `activeElapsedMs`: effective playback/analysis time since the last start/seek (excludes pauses)
 *
 * Pausing freezes both time bases, so injected frame timestamps, speech cooldown,
 * rep durations and archived `total_duration_ms` never include paused intervals.
 */
export class PlaybackClock {
  private durationMs = 0
  private positionMs = 0
  private activeMs = 0
  private paused = false
  private ended = false
  private started = false
  private lastTickMs = 0

  start(nowMs: number, options: PlaybackClockStartOptions = {}): void {
    const rawDuration = options.durationMs ?? 0
    this.durationMs = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0
    this.positionMs = clampPlaybackPosition(options.startPositionMs ?? 0, this.durationMs)
    this.activeMs = 0
    this.paused = false
    this.ended = false
    this.started = true
    this.lastTickMs = nowMs
  }

  stop(): void {
    this.started = false
    this.paused = false
    this.ended = false
    this.durationMs = 0
    this.positionMs = 0
    this.activeMs = 0
    this.lastTickMs = 0
  }

  tick(nowMs: number, options: PlaybackTickOptions = {}): void {
    if (!this.started || this.paused || this.ended) {
      this.lastTickMs = nowMs
      return
    }
    const deltaMs = Math.max(0, nowMs - this.lastTickMs)
    this.lastTickMs = nowMs
    if (options.advancePosition === false) {
      this.activeMs += deltaMs
      return
    }
    if (this.durationMs > 0) {
      const remainingMs = Math.max(0, this.durationMs - this.positionMs)
      if (deltaMs >= remainingMs) {
        this.activeMs += remainingMs
        this.positionMs = this.durationMs
        this.ended = true
        this.paused = true
        return
      }
    }
    this.activeMs += deltaMs
    this.positionMs += deltaMs
  }

  /** Corrects timeline position from external media time (e.g. `video.currentTime * 1000`). */
  syncPosition(positionMs: number): void {
    if (!this.started || this.ended || !Number.isFinite(positionMs)) {
      return
    }
    this.positionMs = clampPlaybackPosition(positionMs, this.durationMs)
    if (this.durationMs > 0 && this.positionMs >= this.durationMs) {
      this.positionMs = this.durationMs
      this.ended = true
      this.paused = true
    }
  }

  /** Returns true when the clock is now paused; false if it already ended on this tick. */
  pause(nowMs: number): boolean {
    if (!this.started || this.paused || this.ended) {
      return false
    }
    this.tick(nowMs)
    if (this.ended) {
      return false
    }
    this.paused = true
    this.lastTickMs = nowMs
    return true
  }

  resume(nowMs: number): void {
    if (!this.started || this.ended || !this.paused) {
      return
    }
    this.paused = false
    this.lastTickMs = nowMs
  }

  /**
   * Repositions the timeline and restarts the effective analysis timer (`activeElapsedMs = 0`).
   * Keeps the user-chosen paused/playing state, except when leaving the `ended` state for an
   * earlier position, which automatically resumes playback.
   */
  seek(targetMs: number, nowMs: number): void {
    if (!this.started) {
      return
    }
    const wasEnded = this.ended
    this.positionMs = clampPlaybackPosition(targetMs, this.durationMs)
    this.activeMs = 0
    this.lastTickMs = nowMs

    if (this.durationMs > 0 && this.positionMs >= this.durationMs) {
      this.positionMs = this.durationMs
      this.ended = true
      this.paused = true
      return
    }
    this.ended = false
    if (wasEnded) {
      this.paused = false
    }
  }

  /** Marks playback as finished (e.g. native `ended` event when duration was unavailable). */
  markEnded(nowMs: number): void {
    if (!this.started || this.ended) {
      return
    }
    this.tick(nowMs)
    if (this.durationMs > 0) {
      this.positionMs = this.durationMs
    }
    this.ended = true
    this.paused = true
    this.lastTickMs = nowMs
  }

  get status(): PlaybackStatus {
    if (!this.started) return 'idle'
    if (this.ended) return 'ended'
    return this.paused ? 'paused' : 'playing'
  }

  get isSeekable(): boolean {
    return this.started && this.durationMs > 0
  }

  get position(): number {
    return this.positionMs
  }

  get activeElapsedMs(): number {
    return this.activeMs
  }

  get duration(): number {
    return this.durationMs
  }

  get progressRatio(): number {
    return computeProgressRatio(this.positionMs, this.durationMs)
  }
}
