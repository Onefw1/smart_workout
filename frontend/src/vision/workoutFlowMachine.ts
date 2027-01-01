// Pure TypeScript workout flow orchestration and fatigue-adaptive rest engine.
// Zero DOM/BOM/Vue/Pinia/timer/implicit-clock dependencies (AGENTS.md §3.1).
// All temporal inputs are injected by callers so every rule is deterministic and offline-testable.

import { isVisionExerciseCode } from './exerciseRegistry'
import type {
  PlanExerciseCode,
  SessionReviewDetail,
  WorkoutPlanDay,
} from '@/services/types'

export const DEFAULT_BASE_REST_SEC = 60
export const MIN_REST_SEC = 30
export const MAX_REST_SEC = 120

export const INFLECTION_REST_BONUS_SEC = 30
export const HIGH_RPE_REST_BONUS_SEC = 20
export const LOW_QUALITY_REST_BONUS_SEC = 15
export const STABLE_QUALITY_REST_DISCOUNT_SEC = 15

export const HIGH_RPE_THRESHOLD = 9
export const LOW_QUALITY_THRESHOLD = 75
export const STABLE_QUALITY_THRESHOLD = 90
export const STABLE_RPE_MAX = 6

export const NEXT_SET_REDUCTION_FACTOR = 0.85
export const MIN_SUGGESTED_REPS = 4

export type WorkoutFlowPhase = 'active_set' | 'resting' | 'summary'

export interface WorkoutFlowStep {
  stepId: string
  exerciseIndex: number
  totalExercises: number
  exerciseCode: PlanExerciseCode
  exerciseName: string
  setNumber: number
  totalSets: number
  targetReps: number
  durationSec: number
  visionSupported: boolean
}

export interface AdaptiveRestOptions {
  /** Effective target reps of the upcoming step (only relevant for same-exercise reduction). */
  nextTargetReps?: number | null
  /** Whether the upcoming step trains the same exercise as the just-finished step. */
  nextIsSameExercise?: boolean
}

export interface AdaptiveRestPlan {
  baseRestSec: number
  restSec: number
  deltaSec: number
  reasonTags: string[]
  hasInflection: boolean
  inflectionRepIndex: number | null
  highRpe: boolean
  lowQuality: boolean
  highQualityStable: boolean
  nextTargetReps: number | null
  suggestedNextReps: number | null
  reductionNote: string | null
}

export type WorkoutFlowRecordStatus = 'completed' | 'skipped'

export interface WorkoutFlowRecord {
  stepId: string
  exerciseIndex: number
  totalExercises: number
  exerciseCode: PlanExerciseCode
  exerciseName: string
  setNumber: number
  totalSets: number
  visionSupported: boolean
  targetReps: number
  status: WorkoutFlowRecordStatus
  actualReps: number | null
  qualityScore: number | null
  hasInflection: boolean
  inflectionRepIndex: number | null
  rpeScore: number | null
  sessionId: number | null
  restSecAfter: number | null
}

export interface WorkoutFlowState {
  planId: number
  planTitle: string
  steps: readonly WorkoutFlowStep[]
  currentStepIndex: number
  phase: WorkoutFlowPhase
  records: readonly WorkoutFlowRecord[]
  lastRest: AdaptiveRestPlan | null
  /** Adopted next-set target overrides keyed by stepId. */
  targetRepsOverrides: Readonly<Record<string, number>>
}

export type WorkoutSetCompletion =
  | {
      kind: 'vision'
      reviewDetail: SessionReviewDetail
      sessionId?: number | null
      rpeScore?: number | null
    }
  | {
      kind: 'non_vision'
      actualReps?: number | null
    }

export interface WorkoutFlowSummary {
  totalSets: number
  completedSets: number
  skippedSets: number
  pendingSets: number
  visionSetsCompleted: number
  nonVisionSetsCompleted: number
  totalValidReps: number
  averageQualityScore: number | null
  inflectionSetCount: number
  archivedSessionIds: number[]
  totalElapsedMs: number
  formattedElapsed: string
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function formatElapsedMs(totalMs: number): string {
  const safeMs = Math.max(0, Math.round(totalMs))
  const totalSec = Math.floor(safeMs / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function canStartWorkoutFlow(plan: WorkoutPlanDay | null | undefined): boolean {
  return buildWorkoutFlowSteps(plan).length > 0
}

export function buildWorkoutFlowSteps(plan: WorkoutPlanDay | null | undefined): WorkoutFlowStep[] {
  if (!plan || plan.status === 'rest' || !plan.exercises || plan.exercises.length === 0) {
    return []
  }

  const totalExercises = plan.exercises.length
  const steps: WorkoutFlowStep[] = []

  plan.exercises.forEach((exercise, index) => {
    const totalSets = Math.max(1, Math.floor(Number(exercise.sets) || 1))
    const targetReps = Math.max(1, Math.round(Number(exercise.reps) || 1))
    const durationSec = Math.max(0, Math.round(Number(exercise.duration_sec) || 0))
    const visionSupported = isVisionExerciseCode(exercise.exercise_code)

    for (let setNumber = 1; setNumber <= totalSets; setNumber += 1) {
      steps.push({
        stepId: `${exercise.exercise_code}-${index + 1}-${setNumber}`,
        exerciseIndex: index + 1,
        totalExercises,
        exerciseCode: exercise.exercise_code,
        exerciseName: exercise.name,
        setNumber,
        totalSets,
        targetReps,
        durationSec,
        visionSupported,
      })
    }
  })

  return steps
}

export function computeAdaptiveRestPlan(
  reviewDetail: SessionReviewDetail | null,
  baseRestSec: number = DEFAULT_BASE_REST_SEC,
  options: AdaptiveRestOptions = {},
): AdaptiveRestPlan {
  const normalizedBase = clamp(
    Number.isFinite(baseRestSec) ? Math.round(baseRestSec) : DEFAULT_BASE_REST_SEC,
    MIN_REST_SEC,
    MAX_REST_SEC,
  )
  const reasonTags: string[] = []
  let rawRestSec = normalizedBase

  let hasInflection = false
  let inflectionRepIndex: number | null = null
  let highRpe = false
  let lowQuality = false
  let highQualityStable = false

  if (reviewDetail) {
    inflectionRepIndex = reviewDetail.inflection_rep_index
    hasInflection = inflectionRepIndex !== null
    if (hasInflection) {
      rawRestSec += INFLECTION_REST_BONUS_SEC
      reasonTags.push(`检出力竭拐点（第 ${inflectionRepIndex} 次），延长恢复`)
    }

    const rpeScore = reviewDetail.rpe_score
    if (rpeScore !== null && rpeScore >= HIGH_RPE_THRESHOLD) {
      highRpe = true
      rawRestSec += HIGH_RPE_REST_BONUS_SEC
      reasonTags.push(`高 RPE 负荷（RPE ${rpeScore}）`)
    }

    if (reviewDetail.overall_score < LOW_QUALITY_THRESHOLD) {
      lowQuality = true
      rawRestSec += LOW_QUALITY_REST_BONUS_SEC
      reasonTags.push('动作质量波动，建议充分调整呼吸')
    }

    const stableRpe = rpeScore === null || rpeScore <= STABLE_RPE_MAX
    if (
      reviewDetail.overall_score >= STABLE_QUALITY_THRESHOLD &&
      !hasInflection &&
      stableRpe
    ) {
      highQualityStable = true
      rawRestSec -= STABLE_QUALITY_REST_DISCOUNT_SEC
      reasonTags.push('全程动作稳定，可紧凑衔接下一组')
    }
  }

  const restSec = clamp(rawRestSec, MIN_REST_SEC, MAX_REST_SEC)
  const deltaSec = restSec - normalizedBase

  const rawNextTarget = options.nextTargetReps
  const nextTargetReps =
    typeof rawNextTarget === 'number' && Number.isFinite(rawNextTarget) && rawNextTarget > 0
      ? Math.max(1, Math.round(rawNextTarget))
      : null
  const sameExercise = options.nextIsSameExercise !== false

  let suggestedNextReps: number | null = null
  let reductionNote: string | null = null
  if ((hasInflection || highRpe) && nextTargetReps !== null && sameExercise) {
    suggestedNextReps = Math.max(
      MIN_SUGGESTED_REPS,
      Math.round(nextTargetReps * NEXT_SET_REDUCTION_FACTOR),
    )
    reductionNote =
      suggestedNextReps < nextTargetReps
        ? `本组${hasInflection ? '出现力竭拐点' : '主观负荷偏高'}，下一组建议由 ${nextTargetReps} 次减量至 ${suggestedNextReps} 次以稳住动作质量`
        : `本组${hasInflection ? '出现力竭拐点' : '主观负荷偏高'}，下一组建议维持 ${suggestedNextReps} 次并放慢节奏`
  }

  return {
    baseRestSec: normalizedBase,
    restSec,
    deltaSec,
    reasonTags,
    hasInflection,
    inflectionRepIndex,
    highRpe,
    lowQuality,
    highQualityStable,
    nextTargetReps,
    suggestedNextReps,
    reductionNote,
  }
}

export function createWorkoutFlowState(plan: WorkoutPlanDay): WorkoutFlowState {
  const steps = buildWorkoutFlowSteps(plan)
  return {
    planId: plan.plan_id,
    planTitle: plan.title,
    steps,
    currentStepIndex: 0,
    phase: steps.length === 0 ? 'summary' : 'active_set',
    records: [],
    lastRest: null,
    targetRepsOverrides: {},
  }
}

export function getCurrentFlowStep(state: WorkoutFlowState): WorkoutFlowStep | null {
  if (state.phase === 'summary') return null
  return state.steps[state.currentStepIndex] ?? null
}

export function getNextFlowStep(state: WorkoutFlowState): WorkoutFlowStep | null {
  if (state.phase === 'summary') return null
  return state.steps[state.currentStepIndex + 1] ?? null
}

export function getEffectiveTargetReps(state: WorkoutFlowState, step: WorkoutFlowStep): number {
  const override = state.targetRepsOverrides[step.stepId]
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return Math.round(override)
  }
  return step.targetReps
}

export function computeFlowProgressPercent(state: WorkoutFlowState): number {
  if (state.steps.length === 0) return 0
  return clamp(Math.round((state.records.length / state.steps.length) * 100), 0, 100)
}

function buildRecordFromStep(
  step: WorkoutFlowStep,
  targetReps: number,
  overrides: Partial<WorkoutFlowRecord>,
): WorkoutFlowRecord {
  return {
    stepId: step.stepId,
    exerciseIndex: step.exerciseIndex,
    totalExercises: step.totalExercises,
    exerciseCode: step.exerciseCode,
    exerciseName: step.exerciseName,
    setNumber: step.setNumber,
    totalSets: step.totalSets,
    visionSupported: step.visionSupported,
    targetReps,
    status: 'completed',
    actualReps: null,
    qualityScore: null,
    hasInflection: false,
    inflectionRepIndex: null,
    rpeScore: null,
    sessionId: null,
    restSecAfter: null,
    ...overrides,
  }
}

export function advanceAfterSetComplete(
  state: WorkoutFlowState,
  completion: WorkoutSetCompletion,
): WorkoutFlowState {
  if (state.phase !== 'active_set') return state
  const step = getCurrentFlowStep(state)
  if (!step) return state

  const targetReps = getEffectiveTargetReps(state, step)
  const nextStep = state.steps[state.currentStepIndex + 1] ?? null
  let record: WorkoutFlowRecord
  let restPlan: AdaptiveRestPlan | null = null

  if (completion.kind === 'vision') {
    if (!step.visionSupported) return state
    const detail = completion.reviewDetail
    const sessionId =
      typeof completion.sessionId === 'number' ? completion.sessionId : detail.session_id
    const rpeScore =
      completion.rpeScore !== undefined ? completion.rpeScore : detail.rpe_score

    if (nextStep) {
      restPlan = computeAdaptiveRestPlan(detail, DEFAULT_BASE_REST_SEC, {
        nextTargetReps: getEffectiveTargetReps(state, nextStep),
        nextIsSameExercise: nextStep.exerciseCode === step.exerciseCode,
      })
    }

    record = buildRecordFromStep(step, targetReps, {
      status: 'completed',
      actualReps: Math.max(0, Math.round(detail.valid_reps)),
      qualityScore: detail.overall_score,
      hasInflection: detail.inflection_rep_index !== null,
      inflectionRepIndex: detail.inflection_rep_index,
      rpeScore,
      sessionId,
      restSecAfter: restPlan ? restPlan.restSec : null,
    })
  } else {
    if (step.visionSupported) return state
    if (nextStep) {
      restPlan = computeAdaptiveRestPlan(null, DEFAULT_BASE_REST_SEC, {
        nextTargetReps: getEffectiveTargetReps(state, nextStep),
        nextIsSameExercise: nextStep.exerciseCode === step.exerciseCode,
      })
    }
    const actualReps =
      typeof completion.actualReps === 'number' && Number.isFinite(completion.actualReps)
        ? Math.max(0, Math.round(completion.actualReps))
        : targetReps
    record = buildRecordFromStep(step, targetReps, {
      status: 'completed',
      actualReps,
      restSecAfter: restPlan ? restPlan.restSec : null,
    })
  }

  const records = [...state.records, record]
  if (!nextStep) {
    return {
      ...state,
      records,
      phase: 'summary',
      lastRest: null,
    }
  }

  return {
    ...state,
    records,
    phase: 'resting',
    lastRest: restPlan,
  }
}

export function finishRestAndAdvance(state: WorkoutFlowState): WorkoutFlowState {
  if (state.phase !== 'resting') return state
  const nextIndex = state.currentStepIndex + 1
  if (nextIndex >= state.steps.length) {
    return {
      ...state,
      phase: 'summary',
      lastRest: null,
    }
  }
  return {
    ...state,
    currentStepIndex: nextIndex,
    phase: 'active_set',
    lastRest: null,
  }
}

export function applyNextSetTargetReps(state: WorkoutFlowState, reps: number): WorkoutFlowState {
  if (state.phase !== 'resting') return state
  const nextStep = state.steps[state.currentStepIndex + 1] ?? null
  if (!nextStep) return state
  if (!Number.isFinite(reps)) return state
  const clamped = clamp(Math.round(reps), 1, 50)
  if (getEffectiveTargetReps(state, nextStep) === clamped) return state
  return {
    ...state,
    targetRepsOverrides: {
      ...state.targetRepsOverrides,
      [nextStep.stepId]: clamped,
    },
  }
}

export function skipCurrentStep(state: WorkoutFlowState): WorkoutFlowState {
  if (state.phase !== 'active_set') return state
  const step = getCurrentFlowStep(state)
  if (!step) return state

  const record = buildRecordFromStep(step, getEffectiveTargetReps(state, step), {
    status: 'skipped',
    actualReps: 0,
  })
  const records = [...state.records, record]
  const nextIndex = state.currentStepIndex + 1
  if (nextIndex >= state.steps.length) {
    return {
      ...state,
      records,
      phase: 'summary',
      lastRest: null,
    }
  }
  return {
    ...state,
    records,
    currentStepIndex: nextIndex,
    phase: 'active_set',
    lastRest: null,
  }
}

export function finishWorkoutEarly(state: WorkoutFlowState): WorkoutFlowState {
  if (state.phase === 'summary') return state
  return {
    ...state,
    phase: 'summary',
    lastRest: null,
  }
}

export function buildWorkoutFlowSummary(
  records: readonly WorkoutFlowRecord[],
  totalElapsedMs: number,
  totalSets?: number,
): WorkoutFlowSummary {
  const completed = records.filter((record) => record.status === 'completed')
  const skipped = records.filter((record) => record.status === 'skipped')
  const visionCompleted = completed.filter((record) => record.visionSupported)
  const scoredVision = visionCompleted.filter(
    (record): record is WorkoutFlowRecord & { qualityScore: number } =>
      record.qualityScore !== null,
  )

  const totalValidReps = visionCompleted.reduce(
    (sum, record) => sum + Math.max(0, record.actualReps ?? 0),
    0,
  )
  const averageQualityScore =
    scoredVision.length > 0
      ? Math.round(
          (scoredVision.reduce((sum, record) => sum + record.qualityScore, 0) /
            scoredVision.length) *
            10,
        ) / 10
      : null
  const inflectionSetCount = records.filter((record) => record.hasInflection).length
  const archivedSessionIds = records
    .map((record) => record.sessionId)
    .filter((id): id is number => typeof id === 'number')

  const resolvedTotalSets = Math.max(records.length, Math.round(totalSets ?? records.length))
  const elapsedMs = Math.max(0, Math.round(Number.isFinite(totalElapsedMs) ? totalElapsedMs : 0))

  return {
    totalSets: resolvedTotalSets,
    completedSets: completed.length,
    skippedSets: skipped.length,
    pendingSets: Math.max(0, resolvedTotalSets - completed.length - skipped.length),
    visionSetsCompleted: visionCompleted.length,
    nonVisionSetsCompleted: completed.length - visionCompleted.length,
    totalValidReps,
    averageQualityScore,
    inflectionSetCount,
    archivedSessionIds,
    totalElapsedMs: elapsedMs,
    formattedElapsed: formatElapsedMs(elapsedMs),
  }
}
