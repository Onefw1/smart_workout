import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { SessionReviewDetail, VisionExerciseCode } from '@/services/types'

export const useTrainerStore = defineStore('trainer', () => {
  const selectedExercise = ref<VisionExerciseCode>('squat')
  const targetReps = ref<number>(8)
  const linkedWorkoutPlanId = ref<number | null>(null)
  const lastArchivedSessionId = ref<number | null>(null)
  const lastArchivedSession = ref<SessionReviewDetail | null>(null)

  function setExercisePreset(
    exerciseCode: VisionExerciseCode,
    reps = 8,
    workoutPlanId: number | null = null,
  ): void {
    selectedExercise.value = exerciseCode
    targetReps.value = Math.max(1, Math.min(50, reps))
    linkedWorkoutPlanId.value = workoutPlanId
  }

  function recordArchivedSession(detail: SessionReviewDetail): void {
    lastArchivedSessionId.value = detail.session_id
    lastArchivedSession.value = detail
  }

  function clearArchivedSession(): void {
    lastArchivedSessionId.value = null
    lastArchivedSession.value = null
  }

  return {
    selectedExercise,
    targetReps,
    linkedWorkoutPlanId,
    lastArchivedSessionId,
    lastArchivedSession,
    setExercisePreset,
    recordArchivedSession,
    clearArchivedSession,
  }
})
