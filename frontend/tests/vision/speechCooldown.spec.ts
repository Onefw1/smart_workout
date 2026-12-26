import { describe, expect, it, vi } from 'vitest'
import { SpeechCooldownController } from '../../src/vision/speechCooldown'

describe('Speech cooldown controller (FR-07 / AC-07-1)', () => {
  it('enforces_4000ms_cooldown_and_graceful_muted_fallback', () => {
    // Scenario 1: timestamps 0, 500, 1200, 2500, 3900, 4100 ms with 4000 ms cooldown -> exactly 2 speaks
    const controller = new SpeechCooldownController(4000)
    const onSpeak = vi.fn()
    const onToast = vi.fn()

    const timestamps = [0, 500, 1200, 2500, 3900, 4100]
    const decisions = timestamps.map((ts) =>
      controller.dispatch('SQUAT_EXCESSIVE_LEAN', '保持背部挺直，减少身体过度前倾', ts, {
        isMuted: false,
        hasSpeechApi: true,
        onSpeak,
        onToast,
      }),
    )

    expect(decisions[0]).toEqual({ speak: true, showToast: true })
    expect(decisions[1]).toEqual({ speak: false, showToast: false })
    expect(decisions[2]).toEqual({ speak: false, showToast: false })
    expect(decisions[3]).toEqual({ speak: false, showToast: false })
    expect(decisions[4]).toEqual({ speak: false, showToast: false })
    expect(decisions[5]).toEqual({ speak: true, showToast: true })
    expect(onSpeak).toHaveBeenCalledTimes(2)
    expect(onToast).toHaveBeenCalledTimes(2)

    // Scenario 2a: muted = true -> 0 throws, 0 speaks, 100% toast delivery
    const mutedController = new SpeechCooldownController(4000)
    const mutedSpeak = vi.fn()
    const mutedToast = vi.fn()

    expect(() =>
      mutedController.dispatch('SQUAT_KNEE_VALGUS', '膝盖不要内扣，顺着脚尖方向外展', 0, {
        isMuted: true,
        hasSpeechApi: true,
        onSpeak: mutedSpeak,
        onToast: mutedToast,
      }),
    ).not.toThrow()
    expect(mutedSpeak).toHaveBeenCalledTimes(0)
    expect(mutedToast).toHaveBeenCalledTimes(1)

    // Scenario 2b: voice API unavailable (hasSpeechApi = false) -> 0 throws, 0 speaks, 100% toast delivery
    const noApiController = new SpeechCooldownController(4000)
    const noApiSpeak = vi.fn()
    const noApiToast = vi.fn()

    expect(() =>
      noApiController.dispatch('PUSHUP_HIP_SAG_OR_PIKE', '收紧核心和臀部，保持身体呈一条直线', 0, {
        isMuted: false,
        hasSpeechApi: false,
        onSpeak: noApiSpeak,
        onToast: noApiToast,
      }),
    ).not.toThrow()
    expect(noApiSpeak).toHaveBeenCalledTimes(0)
    expect(noApiToast).toHaveBeenCalledTimes(1)

    // Independent event keys maintain separate cooldown timers and reset clears state
    const multiKey = new SpeechCooldownController(4000)
    expect(multiKey.shouldSpeak('SQUAT_EXCESSIVE_LEAN', 100, false, true).speak).toBe(true)
    expect(multiKey.shouldSpeak('SQUAT_KNEE_VALGUS', 200, false, true).speak).toBe(true)
    expect(multiKey.shouldSpeak('SQUAT_EXCESSIVE_LEAN', 500, false, true).speak).toBe(false)
    multiKey.reset()
    expect(multiKey.shouldSpeak('SQUAT_EXCESSIVE_LEAN', 500, false, true).speak).toBe(true)
  })
})
