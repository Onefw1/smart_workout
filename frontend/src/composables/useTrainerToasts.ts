import { ref, watch, type ComputedRef } from 'vue'
import type { PlaybackStatus } from '@/vision'
import type { CoachingToastItem } from '@/vision/poseRunner'

export const BANNER_VISIBLE_MS = 3600

export function useTrainerToasts(
  playbackStatus: ComputedRef<PlaybackStatus>,
  options: { onReplayReset: () => void },
) {
  const toastList = ref<CoachingToastItem[]>([])
  const activeBannerToast = ref<CoachingToastItem | null>(null)
  let bannerTimer: ReturnType<typeof setTimeout> | null = null
  let bannerRemainingMs = BANNER_VISIBLE_MS
  let bannerStartedAtMs = 0

  function clearBannerTimer(): void {
    if (bannerTimer) {
      clearTimeout(bannerTimer)
      bannerTimer = null
    }
    bannerRemainingMs = 0
  }

  function startBannerCountdown(): void {
    if (bannerTimer) {
      clearTimeout(bannerTimer)
    }
    bannerStartedAtMs = Date.now()
    bannerTimer = setTimeout(() => {
      bannerTimer = null
      activeBannerToast.value = null
      bannerRemainingMs = 0
    }, Math.max(0, bannerRemainingMs))
  }

  function freezeBannerCountdown(): void {
    if (!bannerTimer) return
    clearTimeout(bannerTimer)
    bannerTimer = null
    bannerRemainingMs = Math.max(0, bannerRemainingMs - (Date.now() - bannerStartedAtMs))
  }

  function clearFloatingBanner(): void {
    clearBannerTimer()
    activeBannerToast.value = null
  }

  function showFloatingBanner(toast: CoachingToastItem): void {
    activeBannerToast.value = toast
    bannerRemainingMs = BANNER_VISIBLE_MS
    startBannerCountdown()
  }

  function pushToast(toast: CoachingToastItem): void {
    toastList.value = [toast, ...toastList.value].slice(0, 24)
    showFloatingBanner(toast)
  }

  function clearToastLog(): void {
    toastList.value = []
  }

  watch(playbackStatus, (status, prev) => {
    if (status === 'paused' || status === 'ended') {
      if (prev === 'playing') {
        freezeBannerCountdown()
      }
    } else if (status === 'playing') {
      if (prev === 'ended') {
        // Replay restarts the set analysis: drop stale cues from the previous run
        toastList.value = []
        clearFloatingBanner()
        options.onReplayReset()
      } else if (prev === 'paused' && activeBannerToast.value) {
        startBannerCountdown()
      }
    }
  })

  return {
    toastList,
    activeBannerToast,
    clearBannerTimer,
    clearFloatingBanner,
    showFloatingBanner,
    pushToast,
    clearToastLog,
  }
}
