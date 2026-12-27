import { describe, expect, it } from 'vitest'
import {
  CameraRecordingSession,
  MAX_CAMERA_RECORDING_MS,
} from '../../src/vision/cameraRecordingSession'

describe('Camera recording lifecycle state machine (FR-05 / AC-05-5)', () => {
  it('enforces preview -> recording <-> paused -> completed with correct gates', () => {
    const session = new CameraRecordingSession()
    expect(session.status).toBe('idle')
    expect(session.canArchive).toBe(false)
    expect(session.allowsSnapshots).toBe(false)
    expect(session.allowsVideoFrames).toBe(false)
    expect(session.exposedPlaybackStatus).toBe('idle')

    expect(session.start()).toBe(false)
    expect(session.pause()).toBe(false)
    expect(session.resume()).toBe(false)
    expect(session.finish()).toBe(false)
    expect(session.restartPreview()).toBe(false)

    // Preview: analysis is visible but nothing may be persisted.
    expect(session.enterPreview()).toBe(true)
    expect(session.status).toBe('preview')
    expect(session.exposedPlaybackStatus).toBe('idle')
    expect(session.canArchive).toBe(false)
    expect(session.allowsSnapshots).toBe(false)
    expect(session.allowsVideoFrames).toBe(false)
    expect(session.enterPreview()).toBe(false)

    // Recording: snapshots and composite video frames are allowed, archiving is not.
    expect(session.start()).toBe(true)
    expect(session.status).toBe('recording')
    expect(session.exposedPlaybackStatus).toBe('playing')
    expect(session.canArchive).toBe(false)
    expect(session.allowsSnapshots).toBe(true)
    expect(session.allowsVideoFrames).toBe(true)
    expect(session.start()).toBe(false)

    // Paused: frozen, no snapshot/video commits, still not archivable.
    expect(session.pause()).toBe(true)
    expect(session.status).toBe('paused')
    expect(session.exposedPlaybackStatus).toBe('paused')
    expect(session.allowsSnapshots).toBe(false)
    expect(session.allowsVideoFrames).toBe(false)
    expect(session.canArchive).toBe(false)
    expect(session.pause()).toBe(false)

    expect(session.resume()).toBe(true)
    expect(session.status).toBe('recording')
    expect(session.exposedPlaybackStatus).toBe('playing')

    // Completed: only now may the session be archived; snapshots stop.
    expect(session.finish()).toBe(true)
    expect(session.status).toBe('completed')
    expect(session.exposedPlaybackStatus).toBe('ended')
    expect(session.canArchive).toBe(true)
    expect(session.allowsSnapshots).toBe(false)
    expect(session.allowsVideoFrames).toBe(false)
    expect(session.finish()).toBe(false)

    // Re-recording returns to a clean preview.
    expect(session.restartPreview()).toBe(true)
    expect(session.status).toBe('preview')
    expect(session.canArchive).toBe(false)
    expect(session.allowsSnapshots).toBe(false)
  })

  it('allows finishing while paused and reset returns to idle from any state', () => {
    const session = new CameraRecordingSession()
    session.enterPreview()
    session.start()
    session.pause()
    expect(session.finish()).toBe(true)
    expect(session.status).toBe('completed')

    session.reset()
    expect(session.status).toBe('idle')
    expect(session.canArchive).toBe(false)
    expect(session.exposedPlaybackStatus).toBe('idle')

    // A paused recording can be cancelled by resetting back to idle -> preview.
    session.enterPreview()
    session.start()
    session.pause()
    session.reset()
    expect(session.status).toBe('idle')
    expect(session.enterPreview()).toBe(true)
  })

  it('keeps the 10-minute recording cap aligned with the API contract', () => {
    expect(MAX_CAMERA_RECORDING_MS).toBe(600_000)
  })
})
