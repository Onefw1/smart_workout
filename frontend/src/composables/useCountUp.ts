import {
  onBeforeUnmount,
  onMounted,
  ref,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue'

export const DEFAULT_COUNT_UP_DURATION_MS = 600

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

export interface UseCountUpOptions {
  durationMs?: number
}

function easeOutCubic(progress: number): number {
  const remaining = 1 - progress
  return 1 - remaining * remaining * remaining
}

/**
 * 纯计算：按 easeOutCubic 曲线计算数字滚动在 elapsedMs 时刻的瞬时值。
 * - 时间戳与时长均由调用方传入，不读取系统时钟；
 * - durationMs <= 0 或非有限时立即到达目标值；
 * - elapsedMs 小于 0 时钳制为起点，大于 durationMs 时精确返回终点。
 */
export function countUpValue(
  from: number,
  to: number,
  elapsedMs: number,
  durationMs: number,
): number {
  const safeFrom = Number.isFinite(from) ? from : 0
  const safeTo = Number.isFinite(to) ? to : safeFrom

  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return safeTo
  }
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return safeFrom
  }
  if (elapsedMs >= durationMs) {
    return safeTo
  }

  const progress = easeOutCubic(elapsedMs / durationMs)
  return safeFrom + (safeTo - safeFrom) * progress
}

function normalizeTarget(value: number): number {
  return Number.isFinite(value) ? value : 0
}

function readPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches
}

/**
 * 浏览器组合式封装：首次挂载从 0 滚动到目标值，后续目标变化从当前显示值平滑续接。
 * 用户开启“减少动态效果”时立即跳到目标值并取消进行中的帧循环。
 */
export function useCountUp(
  target: MaybeRefOrGetter<number>,
  options: UseCountUpOptions = {},
): Ref<number> {
  const durationMs = options.durationMs ?? DEFAULT_COUNT_UP_DURATION_MS
  const prefersReducedMotion = ref(readPrefersReducedMotion())
  const displayed = ref<number>(
    prefersReducedMotion.value ? normalizeTarget(toValue(target)) : 0,
  )

  let rafId: number | null = null
  let motionQuery: MediaQueryList | null = null

  function cancelFrame(): void {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId)
    }
    rafId = null
  }

  function startAnimation(from: number, to: number): void {
    cancelFrame()

    if (
      prefersReducedMotion.value ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      typeof requestAnimationFrame !== 'function'
    ) {
      displayed.value = to
      return
    }

    if (from === to) {
      displayed.value = to
      return
    }

    let startTimestamp: number | null = null

    const step = (timestamp: number): void => {
      if (prefersReducedMotion.value) {
        rafId = null
        displayed.value = normalizeTarget(toValue(target))
        return
      }
      if (startTimestamp === null) {
        startTimestamp = timestamp
      }
      const elapsedMs = timestamp - startTimestamp
      displayed.value = countUpValue(from, to, elapsedMs, durationMs)
      if (elapsedMs < durationMs) {
        rafId = requestAnimationFrame(step)
      } else {
        rafId = null
        displayed.value = to
      }
    }

    rafId = requestAnimationFrame(step)
  }

  function handleMotionPreferenceChange(event: MediaQueryListEvent): void {
    prefersReducedMotion.value = event.matches
    if (event.matches) {
      cancelFrame()
      displayed.value = normalizeTarget(toValue(target))
    }
  }

  watch(
    () => toValue(target),
    (nextTarget) => {
      const safeTarget = normalizeTarget(nextTarget)
      if (prefersReducedMotion.value) {
        cancelFrame()
        displayed.value = safeTarget
        return
      }
      startAnimation(displayed.value, safeTarget)
    },
  )

  onMounted(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      motionQuery = window.matchMedia(REDUCED_MOTION_QUERY)
      prefersReducedMotion.value = motionQuery.matches
      if (motionQuery.matches) {
        cancelFrame()
        displayed.value = normalizeTarget(toValue(target))
      }
      motionQuery.addEventListener('change', handleMotionPreferenceChange)
    }

    if (!prefersReducedMotion.value && displayed.value !== normalizeTarget(toValue(target))) {
      startAnimation(displayed.value, normalizeTarget(toValue(target)))
    }
  })

  onBeforeUnmount(() => {
    cancelFrame()
    motionQuery?.removeEventListener('change', handleMotionPreferenceChange)
    motionQuery = null
  })

  return displayed
}
