import { describe, expect, it } from 'vitest'
import {
  PlaybackClock,
  clampPlaybackPosition,
  computeProgressRatio,
  formatPlaybackTime,
} from '../../src/vision/playbackClock'

describe('Playback clock pure module (FR-05 / AC-05-3 / AC-05-4)', () => {
  it('freezes_position_and_active_elapsed_while_paused_then_resumes_without_gap', () => {
    const clock = new PlaybackClock()
    expect(clock.status).toBe('idle')

    clock.start(1000, { durationMs: 12_000 })
    clock.tick(1500)
    expect(clock.status).toBe('playing')
    expect(clock.position).toBe(500)
    expect(clock.activeElapsedMs).toBe(500)
    expect(clock.progressRatio).toBeCloseTo(500 / 12_000, 6)

    // Pause at t=1500 and keep ticking for 5 seconds: nothing may advance.
    clock.pause(1500)
    expect(clock.status).toBe('paused')
    for (let t = 2000; t <= 6500; t += 500) {
      clock.tick(t)
    }
    expect(clock.position).toBe(500)
    expect(clock.activeElapsedMs).toBe(500)
    expect(clock.status).toBe('paused')

    // Resume at t=6500: the 5000 ms paused window must not leak into either time base.
    clock.resume(6500)
    expect(clock.status).toBe('playing')
    clock.tick(7000)
    expect(clock.position).toBe(1000)
    expect(clock.activeElapsedMs).toBe(1000)
  })

  it('auto_stops_at_timeline_end_and_ignores_further_ticks_or_resume', () => {
    const clock = new PlaybackClock()
    clock.start(0, { durationMs: 12_000 })
    clock.tick(11_900)
    expect(clock.status).toBe('playing')
    clock.tick(12_400)
    expect(clock.status).toBe('ended')
    expect(clock.position).toBe(12_000)
    expect(clock.progressRatio).toBe(1)

    clock.tick(20_000)
    clock.resume(20_000)
    expect(clock.status).toBe('ended')
    expect(clock.position).toBe(12_000)
    expect(clock.activeElapsedMs).toBe(12_000)
  })

  it('treats_duration_zero_as_live_stream_without_end_or_progress', () => {
    const clock = new PlaybackClock()
    clock.start(0, { durationMs: 0 })
    clock.tick(30_000)
    expect(clock.status).toBe('playing')
    expect(clock.position).toBe(30_000)
    expect(clock.activeElapsedMs).toBe(30_000)
    expect(clock.duration).toBe(0)
    expect(clock.progressRatio).toBe(0)
    expect(clock.isSeekable).toBe(false)
  })

  it('seek_clamps_resets_active_timer_keeps_user_pause_and_restarts_from_ended', () => {
    const clock = new PlaybackClock()
    clock.start(0, { durationMs: 12_000 })
    clock.tick(4000)

    // Seeking while playing continues playing and restarts the effective analysis timer.
    clock.seek(7000, 4000)
    expect(clock.status).toBe('playing')
    expect(clock.position).toBe(7000)
    expect(clock.activeElapsedMs).toBe(0)
    clock.tick(4500)
    expect(clock.activeElapsedMs).toBe(500)
    expect(clock.position).toBe(7500)

    // Out-of-range targets are clamped to [0, duration].
    clock.seek(-500, 4500)
    expect(clock.position).toBe(0)
    clock.seek(99_999, 4500)
    expect(clock.position).toBe(12_000)
    expect(clock.status).toBe('ended')

    // Leaving the ended state for an earlier position auto-resumes playback.
    clock.seek(2400, 5000)
    expect(clock.status).toBe('playing')
    expect(clock.position).toBe(2400)
    expect(clock.activeElapsedMs).toBe(0)

    // Seeking while paused keeps the user-chosen paused state.
    clock.tick(5300)
    clock.pause(5300)
    clock.seek(4800, 5300)
    expect(clock.status).toBe('paused')
    expect(clock.position).toBe(4800)
    expect(clock.activeElapsedMs).toBe(0)
  })

  it('syncs_external_media_position_and_detects_native_end', () => {
    const clock = new PlaybackClock()
    clock.start(0, { durationMs: 20_000 })
    clock.tick(1000, { advancePosition: false })
    expect(clock.position).toBe(0)
    expect(clock.activeElapsedMs).toBe(1000)
    clock.syncPosition(8_000)
    expect(clock.position).toBe(8000)
    expect(clock.activeElapsedMs).toBe(1000)

    clock.syncPosition(20_000)
    expect(clock.status).toBe('ended')
    expect(clock.position).toBe(20_000)

    // Unknown-duration media still ends when the native `ended` event fires.
    const unknownDuration = new PlaybackClock()
    unknownDuration.start(0, { durationMs: 0 })
    unknownDuration.tick(3000)
    unknownDuration.markEnded(3000)
    expect(unknownDuration.status).toBe('ended')
    expect(unknownDuration.position).toBe(3000)
    unknownDuration.stop()
    expect(unknownDuration.status).toBe('idle')
    expect(unknownDuration.position).toBe(0)
  })

  it('formats_time_and_clamps_progress_helpers_deterministically', () => {
    expect(formatPlaybackTime(0)).toBe('00:00')
    expect(formatPlaybackTime(999)).toBe('00:00')
    expect(formatPlaybackTime(12_000)).toBe('00:12')
    expect(formatPlaybackTime(125_900)).toBe('02:05')
    expect(formatPlaybackTime(-100)).toBe('00:00')
    expect(formatPlaybackTime(Number.NaN)).toBe('00:00')

    expect(computeProgressRatio(6000, 12_000)).toBe(0.5)
    expect(computeProgressRatio(20_000, 12_000)).toBe(1)
    expect(computeProgressRatio(-10, 12_000)).toBe(0)
    expect(computeProgressRatio(1000, 0)).toBe(0)

    expect(clampPlaybackPosition(3000, 12_000)).toBe(3000)
    expect(clampPlaybackPosition(-1, 12_000)).toBe(0)
    expect(clampPlaybackPosition(15_000, 12_000)).toBe(12_000)
    expect(clampPlaybackPosition(3000, 0)).toBe(3000)
  })
})
