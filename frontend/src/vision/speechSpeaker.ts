// Browser Web Speech API coaching speaker wrapping Slice 2 pure SpeechCooldownController.
// Strictly follows docs/04-core-implementation.md §1.5 & FR-07 / AC-07-2.

import {
  DEFAULT_SPEECH_COOLDOWN_MS,
  SpeechCooldownController,
  type SpeechDecision,
} from './index'

export class VoiceCoachSpeaker {
  private readonly controller: SpeechCooldownController
  private muted = false

  constructor(cooldownMs: number = DEFAULT_SPEECH_COOLDOWN_MS) {
    this.controller = new SpeechCooldownController(cooldownMs)
  }

  get isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.speechSynthesis !== 'undefined' &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    )
  }

  get isMuted(): boolean {
    return this.muted
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (muted) {
      this.cancelPending()
    }
  }

  notify(
    eventKey: string,
    text: string,
    nowMs: number,
    onToast?: (cueText: string) => void,
  ): SpeechDecision {
    return this.controller.dispatch(eventKey, text, nowMs, {
      isMuted: this.muted,
      hasSpeechApi: this.isSupported,
      onToast,
      onSpeak: (spokenText) => {
        this.speakNow(spokenText)
      },
    })
  }

  private speakNow(text: string): void {
    if (!this.isSupported) return
    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'zh-CN'
      utterance.rate = 1.1
      utterance.pitch = 1.0
      utterance.volume = 1.0
      window.speechSynthesis.speak(utterance)
    } catch {
      // Graceful silent degradation if browser blocks autoplay speech
    }
  }

  cancelPending(): void {
    if (!this.isSupported) return
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Ignore synthesis cancel errors
    }
  }

  reset(): void {
    this.cancelPending()
    this.controller.reset()
  }
}
