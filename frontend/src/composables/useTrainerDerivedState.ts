import { computed, type ComputedRef, type Ref } from 'vue'
import {
  computeRpeCalibrationFactor,
  getRpeBadgeClass,
  getRpeTierLabel,
} from '@/components/reviewFormatters'
import { getExerciseStrategy, type VisionExerciseCode } from '@/vision'
import type { LiveTelemetrySnapshot } from '@/vision/poseRunner'

export interface TrainerDerivedStateOptions {
  exerciseCode: Ref<VisionExerciseCode>
  recordRpe: Ref<boolean>
  rpeScore: Ref<number>
  telemetry: Ref<LiveTelemetrySnapshot>
  sourceError: Ref<string | null>
  isCameraMode: ComputedRef<boolean>
  isCameraCompleted: ComputedRef<boolean>
}

export function useTrainerDerivedState(options: TrainerDerivedStateOptions) {
  const { exerciseCode, recordRpe, rpeScore, telemetry, sourceError, isCameraMode, isCameraCompleted } =
    options

  const activeStrategy = computed(() => getExerciseStrategy(exerciseCode.value))
  const activePhaseSteps = computed(() => activeStrategy.value.phaseSteps)
  const activeMetricsDisplay = computed(() => activeStrategy.value.metricsDisplay)

  const hasActiveError = computed(() => telemetry.value.activeErrors.length > 0)

  const formattedElapsed = computed(() => {
    const totalSec = Math.floor(telemetry.value.elapsedMs / 1000)
    const mins = Math.floor(totalSec / 60)
    const secs = totalSec % 60
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  })

  const activePhaseIndex = computed(() => {
    const idx = activePhaseSteps.value.findIndex((s) => s.key === telemetry.value.phase)
    return idx >= 0 ? idx : 0
  })

  const activePhaseLabel = computed(() => {
    const found = activePhaseSteps.value.find((s) => s.key === telemetry.value.phase)
    return found?.subLabel ?? '准备中'
  })

  const tertiaryFormattedValue = computed(() => {
    const mode = activeMetricsDisplay.value.tertiaryMode
    if (mode === 'ratio') {
      return telemetry.value.tertiaryMetricValue !== null
        ? telemetry.value.tertiaryMetricValue.toFixed(2)
        : '侧视忽略'
    }
    if (mode === 'angle') {
      return telemetry.value.tertiaryMetricValue !== null
        ? `${Math.round(telemetry.value.tertiaryMetricValue)}°`
        : '--'
    }
    return telemetry.value.sessionSummary.validReps > 0
      ? telemetry.value.sessionSummary.overallScore.toFixed(1)
      : '--'
  })

  const recentCompletedReps = computed(() => [...telemetry.value.completedReps].reverse())
  const effectiveRpeScore = computed<number | null>(() => (recordRpe.value ? rpeScore.value : null))
  const rpePreviewFactor = computed(() => computeRpeCalibrationFactor(effectiveRpeScore.value))
  const rpeTierLabel = computed(() => getRpeTierLabel(effectiveRpeScore.value))
  const rpeBadgeClass = computed(() => getRpeBadgeClass(effectiveRpeScore.value))

  const canArchiveSession = computed(() => {
    if (sourceError.value) return false
    if (isCameraMode.value) {
      return isCameraCompleted.value && telemetry.value.repCount >= 1
    }
    return telemetry.value.repCount >= 1
  })

  return {
    activePhaseSteps,
    activeMetricsDisplay,
    hasActiveError,
    formattedElapsed,
    activePhaseIndex,
    activePhaseLabel,
    tertiaryFormattedValue,
    recentCompletedReps,
    effectiveRpeScore,
    rpePreviewFactor,
    rpeTierLabel,
    rpeBadgeClass,
    canArchiveSession,
  }
}
