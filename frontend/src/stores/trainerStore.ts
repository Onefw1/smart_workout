import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  PersonaKey,
  SessionReviewDetail,
  VisionExerciseCode,
  WorkoutPlanDay,
} from '@/services/types'
import { isVisionExerciseCode } from '@/vision'
import {
  advanceAfterSetComplete,
  applyNextSetTargetReps as applyNextSetTargetRepsInState,
  buildWorkoutFlowSummary,
  computeFlowProgressPercent,
  createWorkoutFlowState,
  finishRestAndAdvance,
  finishWorkoutEarly,
  getCurrentFlowStep,
  getEffectiveTargetReps,
  getNextFlowStep,
  skipCurrentStep,
  type WorkoutFlowPhase,
  type WorkoutFlowState,
  type WorkoutFlowStep,
  type WorkoutFlowSummary,
} from '@/vision/workoutFlowMachine'

export const useTrainerStore = defineStore('trainer', () => {
  const selectedExercise = ref<VisionExerciseCode>('squat')
  const targetReps = ref<number>(8)
  const linkedWorkoutPlanId = ref<number | null>(null)
  const lastArchivedSessionId = ref<number | null>(null)
  const lastArchivedSession = ref<SessionReviewDetail | null>(null)

  // ---------- Immersive Workout Flow (FR-19) ----------
  const workoutFlow = ref<WorkoutFlowState | null>(null)
  const workoutFlowPersonaKey = ref<PersonaKey | null>(null)
  const flowElapsedMs = ref(0)
  let flowStartedAtMs: number | null = null

  const flowPhase = computed<WorkoutFlowPhase | null>(() => workoutFlow.value?.phase ?? null)
  const flowSteps = computed<readonly WorkoutFlowStep[]>(() => workoutFlow.value?.steps ?? [])
  const flowCurrentStep = computed<WorkoutFlowStep | null>(() =>
    workoutFlow.value ? getCurrentFlowStep(workoutFlow.value) : null,
  )
  const flowNextStep = computed<WorkoutFlowStep | null>(() =>
    workoutFlow.value ? getNextFlowStep(workoutFlow.value) : null,
  )
  const flowCurrentTargetReps = computed<number | null>(() => {
    const flow = workoutFlow.value
    const step = flowCurrentStep.value
    if (!flow || !step) return null
    return getEffectiveTargetReps(flow, step)
  })
  const flowNextTargetReps = computed<number | null>(() => {
    const flow = workoutFlow.value
    const step = flowNextStep.value
    if (!flow || !step) return null
    return getEffectiveTargetReps(flow, step)
  })
  const flowProgressPercent = computed(() =>
    workoutFlow.value ? computeFlowProgressPercent(workoutFlow.value) : 0,
  )
  const workoutFlowSummary = computed<WorkoutFlowSummary | null>(() => {
    const flow = workoutFlow.value
    if (!flow || flow.phase !== 'summary') return null
    return buildWorkoutFlowSummary(flow.records, flowElapsedMs.value, flow.steps.length)
  })

  function freezeFlowElapsed(): void {
    flowElapsedMs.value =
      flowStartedAtMs !== null ? Math.max(0, Date.now() - flowStartedAtMs) : flowElapsedMs.value
  }

  function applyFlowState(next: WorkoutFlowState): void {
    workoutFlow.value = next
    if (next.phase === 'summary') {
      freezeFlowElapsed()
    }
  }

  function startWorkoutFlow(personaKey: PersonaKey, plan: WorkoutPlanDay): boolean {
    const state = createWorkoutFlowState(plan)
    if (state.steps.length === 0) {
      clearWorkoutFlow()
      return false
    }
    workoutFlow.value = state
    workoutFlowPersonaKey.value = personaKey
    flowStartedAtMs = Date.now()
    flowElapsedMs.value = 0
    linkedWorkoutPlanId.value = plan.plan_id
    lastArchivedSessionId.value = null
    lastArchivedSession.value = null

    const firstVisionStep = state.steps.find((step) => step.visionSupported)
    const firstVisionCode = firstVisionStep?.exerciseCode
    if (firstVisionCode && isVisionExerciseCode(firstVisionCode)) {
      selectedExercise.value = firstVisionCode
      targetReps.value = firstVisionStep?.targetReps ?? 8
    }
    return true
  }

  function clearWorkoutFlow(): void {
    workoutFlow.value = null
    workoutFlowPersonaKey.value = null
    flowElapsedMs.value = 0
    flowStartedAtMs = null
  }

  function recordFlowVisionSet(personaKey: PersonaKey, detail: SessionReviewDetail): boolean {
    const flow = workoutFlow.value
    if (!flow || flow.phase !== 'active_set') return false
    if (workoutFlowPersonaKey.value !== personaKey) return false
    const step = flowCurrentStep.value
    if (!step || !step.visionSupported) return false
    if (detail.exercise_code !== step.exerciseCode) return false

    const next = advanceAfterSetComplete(flow, {
      kind: 'vision',
      reviewDetail: detail,
    })
    if (next === flow) return false
    applyFlowState(next)
    return true
  }

  function markFlowNonVisionSet(personaKey: PersonaKey, actualReps?: number | null): boolean {
    const flow = workoutFlow.value
    if (!flow || flow.phase !== 'active_set') return false
    if (workoutFlowPersonaKey.value !== personaKey) return false
    const step = flowCurrentStep.value
    if (!step || step.visionSupported) return false

    const next = advanceAfterSetComplete(flow, {
      kind: 'non_vision',
      actualReps: actualReps ?? null,
    })
    if (next === flow) return false
    applyFlowState(next)
    return true
  }

  function skipCurrentFlowStep(personaKey?: PersonaKey): boolean {
    const flow = workoutFlow.value
    if (!flow || flow.phase !== 'active_set') return false
    if (personaKey && workoutFlowPersonaKey.value !== personaKey) return false
    const next = skipCurrentStep(flow)
    if (next === flow) return false
    applyFlowState(next)
    return true
  }

  function applyNextSetTargetReps(reps: number): boolean {
    const flow = workoutFlow.value
    if (!flow) return false
    const next = applyNextSetTargetRepsInState(flow, reps)
    if (next === flow) return false
    workoutFlow.value = next
    return true
  }

  function completeRest(personaKey?: PersonaKey): boolean {
    const flow = workoutFlow.value
    if (!flow || flow.phase !== 'resting') return false
    if (personaKey && workoutFlowPersonaKey.value !== personaKey) return false
    const next = finishRestAndAdvance(flow)
    if (next === flow) return false
    applyFlowState(next)
    return true
  }

  function finishFlowEarly(): boolean {
    const flow = workoutFlow.value
    if (!flow || flow.phase === 'summary') return false
    const next = finishWorkoutEarly(flow)
    if (next === flow) return false
    applyFlowState(next)
    return true
  }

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
    workoutFlow,
    workoutFlowPersonaKey,
    flowPhase,
    flowSteps,
    flowCurrentStep,
    flowNextStep,
    flowCurrentTargetReps,
    flowNextTargetReps,
    flowProgressPercent,
    workoutFlowSummary,
    startWorkoutFlow,
    clearWorkoutFlow,
    recordFlowVisionSet,
    markFlowNonVisionSet,
    skipCurrentFlowStep,
    applyNextSetTargetReps,
    completeRest,
    finishFlowEarly,
    setExercisePreset,
    recordArchivedSession,
    clearArchivedSession,
  }
})
