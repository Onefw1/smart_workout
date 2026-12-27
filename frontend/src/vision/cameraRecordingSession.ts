// Pure TypeScript camera recording lifecycle state machine.
// Zero DOM/BOM/framework dependencies; all transitions are synchronous and deterministic.

import type { PlaybackStatus } from './playbackClock'

export type CameraRecordingStatus = 'idle' | 'preview' | 'recording' | 'paused' | 'completed'

export const MAX_CAMERA_RECORDING_MS = 600_000

/**
 * Camera-only lifecycle:
 *   idle -> preview -> recording <-> paused -> completed
 * Preview analysis is visible but never persisted; only `recording` may commit
 * snapshots/video frames, and only `completed` may archive a session.
 */
export class CameraRecordingSession {
  private current: CameraRecordingStatus = 'idle'

  get status(): CameraRecordingStatus {
    return this.current
  }

  get isIdle(): boolean {
    return this.current === 'idle'
  }

  get isPreview(): boolean {
    return this.current === 'preview'
  }

  get isRecording(): boolean {
    return this.current === 'recording'
  }

  get isPaused(): boolean {
    return this.current === 'paused'
  }

  get isCompleted(): boolean {
    return this.current === 'completed'
  }

  /** Whether abnormal snapshot capture may commit frames. */
  get allowsSnapshots(): boolean {
    return this.current === 'recording'
  }

  /** Whether composite recording frames may be drawn into the recorder canvas. */
  get allowsVideoFrames(): boolean {
    return this.current === 'recording'
  }

  /** Whether the session may be archived to the backend. */
  get canArchive(): boolean {
    return this.current === 'completed'
  }

  /** Playback-facing status mapped from the camera lifecycle. */
  get exposedPlaybackStatus(): PlaybackStatus {
    switch (this.current) {
      case 'preview':
        return 'idle'
      case 'recording':
        return 'playing'
      case 'paused':
        return 'paused'
      case 'completed':
        return 'ended'
      default:
        return 'idle'
    }
  }

  reset(): void {
    this.current = 'idle'
  }

  enterPreview(): boolean {
    if (this.current !== 'idle') {
      return false
    }
    this.current = 'preview'
    return true
  }

  /** Start a formal recording from preview; callers reset counters/snapshots separately. */
  start(): boolean {
    if (this.current !== 'preview') {
      return false
    }
    this.current = 'recording'
    return true
  }

  pause(): boolean {
    if (this.current !== 'recording') {
      return false
    }
    this.current = 'paused'
    return true
  }

  resume(): boolean {
    if (this.current !== 'paused') {
      return false
    }
    this.current = 'recording'
    return true
  }

  finish(): boolean {
    if (this.current !== 'recording' && this.current !== 'paused') {
      return false
    }
    this.current = 'completed'
    return true
  }

  /** Discard a completed recording and return to preview for another take. */
  restartPreview(): boolean {
    if (this.current !== 'completed' && this.current !== 'preview') {
      return false
    }
    this.current = 'preview'
    return true
  }
}
