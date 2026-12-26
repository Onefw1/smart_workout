// Pure TypeScript voice cue cooldown controller (zero DOM/BOM dependencies).
// Strictly aligned with docs/04-core-implementation.md §1.5 & AC-07-1.

export const DEFAULT_SPEECH_COOLDOWN_MS = 4000

export interface SpeechDecision {
  speak: boolean
  showToast: boolean
}

export interface SpeechDispatchOptions {
  isMuted: boolean
  hasSpeechApi: boolean
  onSpeak?: (text: string) => void
  onToast?: (text: string) => void
}

/**
 * Deterministic timestamp-injected cooldown controller for voice coaching cues.
 * Suppresses duplicate triggers of the same eventKey within cooldownMs and
 * degrades gracefully to on-screen toast cues when muted or voice API is unavailable.
 */
export class SpeechCooldownController {
  private readonly cooldownMs: number
  private readonly lastSpokenAt = new Map<string, number>()

  constructor(cooldownMs: number = DEFAULT_SPEECH_COOLDOWN_MS) {
    this.cooldownMs = Math.max(0, cooldownMs)
  }

  shouldSpeak(
    eventKey: string,
    nowMs: number,
    isMuted: boolean,
    hasSpeechApi: boolean,
  ): SpeechDecision {
    const previousTs = this.lastSpokenAt.get(eventKey)
    if (previousTs !== undefined && nowMs - previousTs < this.cooldownMs) {
      return { speak: false, showToast: false }
    }

    this.lastSpokenAt.set(eventKey, nowMs)
    if (isMuted || !hasSpeechApi) {
      return { speak: false, showToast: true }
    }

    return { speak: true, showToast: true }
  }

  dispatch(
    eventKey: string,
    text: string,
    nowMs: number,
    options: SpeechDispatchOptions,
  ): SpeechDecision {
    const decision = this.shouldSpeak(eventKey, nowMs, options.isMuted, options.hasSpeechApi)
    if (decision.showToast && options.onToast) {
      options.onToast(text)
    }
    if (decision.speak && options.onSpeak) {
      options.onSpeak(text)
    }
    return decision
  }

  reset(): void {
    this.lastSpokenAt.clear()
  }
}
