import { describe, expect, it } from 'vitest'
import type {
  PlanExerciseItem,
  SessionReviewDetail,
  WorkoutPlanDay,
} from '@/services/types'
import { isVisionExerciseCode } from '@/vision'
import {
  DEFAULT_BASE_REST_SEC,
  advanceAfterSetComplete,
  applyNextSetTargetReps,
  buildWorkoutFlowSteps,
  buildWorkoutFlowSummary,
  canStartWorkoutFlow,
  computeAdaptiveRestPlan,
  computeFlowProgressPercent,
  createWorkoutFlowState,
  finishRestAndAdvance,
  finishWorkoutEarly,
  getCurrentFlowStep,
  getEffectiveTargetReps,
  getNextFlowStep,
  skipCurrentStep,
} from '@/vision/workoutFlowMachine'

function makeExercise(
  code: PlanExerciseItem['exercise_code'],
  overrides: Partial<PlanExerciseItem> = {},
): PlanExerciseItem {
  return {
    exercise_code: code,
    name: overrides.name ?? `动作-${code}`,
    sets: 1,
    reps: 10,
    duration_sec: 40,
    estimated_min: 3,
    volume_score: 10,
    knee_load: 'low',
    vision_supported: isVisionExerciseCode(code),
    primary_muscles: ['quads'],
    secondary_muscles: [],
    ...overrides,
  }
}

function makePlan(
  exercises: PlanExerciseItem[],
  overrides: Partial<WorkoutPlanDay> = {},
): WorkoutPlanDay {
  return {
    plan_id: 901,
    plan_date: '2027-01-01',
    day_of_week: 5,
    day_label: '周五',
    title: '今日综合训练',
    status: 'scheduled_today',
    estimated_duration_min: 30,
    total_volume_score: 42,
    target_muscles: ['quads', 'abs'],
    exercises,
    can_launch_trainer: exercises.some((ex) => ex.vision_supported),
    default_vision_exercise: null,
    ...overrides,
  }
}

function makeReview(overrides: Partial<SessionReviewDetail> = {}): SessionReviewDetail {
  return {
    session_id: 101,
    persona_key: 'normal_trainee',
    workout_plan_id: 901,
    exercise_code: 'squat',
    exercise_name: '自重深蹲',
    input_source: 'sandbox_video',
    started_at: '2027-01-01T09:00:00+08:00',
    ended_at: '2027-01-01T09:01:00+08:00',
    total_duration_ms: 60000,
    valid_reps: 10,
    overall_score: 85,
    baseline_score: 85,
    baseline_duration_ms: 2500,
    inflection_rep_index: null,
    inflection_reason: null,
    inflection_message: '全程动作稳定，未出现明显力竭拐点',
    session_load_score: 42,
    rpe_score: null,
    rpe_calibration_factor: 1,
    error_summary: {},
    weakness_summary: '动作整体稳定',
    next_set_advice: '保持节奏',
    reps: [],
    has_recording: false,
    recording_mime_type: null,
    recording_size_bytes: null,
    recording_duration_ms: null,
    ...overrides,
  }
}

const mixedPlan = makePlan([
  makeExercise('squat', { name: '自重深蹲', sets: 2, reps: 12, duration_sec: 40 }),
  makeExercise('plank', { name: '平板支撑', sets: 1, reps: 1, duration_sec: 45 }),
  makeExercise('glute_bridge', { name: '仰卧臀桥', sets: 1, reps: 12, duration_sec: 35 }),
])

describe('Workout flow step expansion (FR-19 / AC-19-1)', () => {
  it('expands vision and non-vision exercises in order with accurate metadata', () => {
    const steps = buildWorkoutFlowSteps(mixedPlan)

    expect(steps).toHaveLength(4)
    expect(steps.map((step) => step.exerciseCode)).toEqual([
      'squat',
      'squat',
      'plank',
      'glute_bridge',
    ])
    expect(steps.map((step) => step.setNumber)).toEqual([1, 2, 1, 1])
    expect(steps.map((step) => step.totalSets)).toEqual([2, 2, 1, 1])
    expect(steps.map((step) => step.exerciseIndex)).toEqual([1, 1, 2, 3])
    expect(steps.every((step) => step.totalExercises === 3)).toBe(true)
    expect(steps.map((step) => step.visionSupported)).toEqual([true, true, false, true])
    expect(steps[0]?.stepId).not.toBe(steps[1]?.stepId)
    expect(steps[0]?.targetReps).toBe(12)
    expect(steps[2]?.durationSec).toBe(45)

    for (const step of steps) {
      expect(step.visionSupported).toBe(isVisionExerciseCode(step.exerciseCode))
    }
    expect(canStartWorkoutFlow(mixedPlan)).toBe(true)
  })

  it('treats sets below 1 as a single set and returns empty steps for rest / empty plans', () => {
    const zeroSetPlan = makePlan([makeExercise('pushup', { sets: 0, reps: 0 })])
    const zeroSteps = buildWorkoutFlowSteps(zeroSetPlan)
    expect(zeroSteps).toHaveLength(1)
    expect(zeroSteps[0]?.totalSets).toBe(1)
    expect(zeroSteps[0]?.targetReps).toBe(1)

    const restPlan = makePlan([], { status: 'rest', title: '完全休息日' })
    expect(buildWorkoutFlowSteps(restPlan)).toEqual([])
    expect(canStartWorkoutFlow(restPlan)).toBe(false)
    expect(canStartWorkoutFlow(makePlan([]))).toBe(false)
    expect(canStartWorkoutFlow(null)).toBe(false)

    const restWithExercise = makePlan([makeExercise('squat')], { status: 'rest' })
    expect(buildWorkoutFlowSteps(restWithExercise)).toEqual([])
  })
})

describe('Fatigue-adaptive rest engine (FR-19 / AC-19-1)', () => {
  it('returns baseline rest for null review without extra tags', () => {
    const plan = computeAdaptiveRestPlan(null)
    expect(plan.baseRestSec).toBe(DEFAULT_BASE_REST_SEC)
    expect(plan.restSec).toBe(60)
    expect(plan.deltaSec).toBe(0)
    expect(plan.reasonTags).toEqual([])
    expect(plan.hasInflection).toBe(false)
    expect(plan.highRpe).toBe(false)
    expect(plan.lowQuality).toBe(false)
    expect(plan.highQualityStable).toBe(false)
    expect(plan.suggestedNextReps).toBeNull()
  })

  it('applies each single adjustment branch deterministically', () => {
    const inflection = computeAdaptiveRestPlan(
      makeReview({ inflection_rep_index: 5, overall_score: 85, rpe_score: null }),
    )
    expect(inflection.restSec).toBe(90)
    expect(inflection.deltaSec).toBe(30)
    expect(inflection.reasonTags).toEqual(['检出力竭拐点（第 5 次），延长恢复'])
    expect(inflection.hasInflection).toBe(true)

    const highRpe = computeAdaptiveRestPlan(
      makeReview({ rpe_score: 9, overall_score: 85, inflection_rep_index: null }),
    )
    expect(highRpe.restSec).toBe(80)
    expect(highRpe.deltaSec).toBe(20)
    expect(highRpe.reasonTags).toEqual(['高 RPE 负荷（RPE 9）'])
    expect(highRpe.highRpe).toBe(true)

    const lowQuality = computeAdaptiveRestPlan(
      makeReview({ overall_score: 70, rpe_score: 6, inflection_rep_index: null }),
    )
    expect(lowQuality.restSec).toBe(75)
    expect(lowQuality.deltaSec).toBe(15)
    expect(lowQuality.reasonTags).toEqual(['动作质量波动，建议充分调整呼吸'])
    expect(lowQuality.lowQuality).toBe(true)

    const stableNullRpe = computeAdaptiveRestPlan(
      makeReview({ overall_score: 92, rpe_score: null, inflection_rep_index: null }),
    )
    expect(stableNullRpe.restSec).toBe(45)
    expect(stableNullRpe.deltaSec).toBe(-15)
    expect(stableNullRpe.reasonTags).toEqual(['全程动作稳定，可紧凑衔接下一组'])
    expect(stableNullRpe.highQualityStable).toBe(true)

    const stableLowRpe = computeAdaptiveRestPlan(
      makeReview({ overall_score: 90, rpe_score: 6, inflection_rep_index: null }),
    )
    expect(stableLowRpe.restSec).toBe(45)
    expect(stableLowRpe.highQualityStable).toBe(true)
  })

  it('does not grant the stable discount when RPE is 7-8 or an inflection is present', () => {
    const moderateRpe = computeAdaptiveRestPlan(
      makeReview({ overall_score: 95, rpe_score: 7, inflection_rep_index: null }),
    )
    expect(moderateRpe.restSec).toBe(60)
    expect(moderateRpe.deltaSec).toBe(0)
    expect(moderateRpe.reasonTags).toEqual([])
    expect(moderateRpe.highQualityStable).toBe(false)

    const inflectionHighScore = computeAdaptiveRestPlan(
      makeReview({ overall_score: 95, rpe_score: 6, inflection_rep_index: 4 }),
    )
    expect(inflectionHighScore.restSec).toBe(90)
    expect(inflectionHighScore.highQualityStable).toBe(false)
    expect(inflectionHighScore.reasonTags).toEqual(['检出力竭拐点（第 4 次），延长恢复'])
  })

  it('stacks all positive adjustments and clamps to [30, 120]', () => {
    const combined = computeAdaptiveRestPlan(
      makeReview({ inflection_rep_index: 3, rpe_score: 10, overall_score: 68 }),
    )
    expect(combined.restSec).toBe(120)
    expect(combined.deltaSec).toBe(60)
    expect(combined.reasonTags).toEqual([
      '检出力竭拐点（第 3 次），延长恢复',
      '高 RPE 负荷（RPE 10）',
      '动作质量波动，建议充分调整呼吸',
    ])
    expect(combined.lowQuality).toBe(true)
    expect(combined.highRpe).toBe(true)

    const lowerClamp = computeAdaptiveRestPlan(
      makeReview({ overall_score: 96, rpe_score: 5, inflection_rep_index: null }),
      30,
    )
    expect(lowerClamp.baseRestSec).toBe(30)
    expect(lowerClamp.restSec).toBe(30)
    expect(lowerClamp.deltaSec).toBe(0)

    const normalizedLowBase = computeAdaptiveRestPlan(null, 12)
    expect(normalizedLowBase.baseRestSec).toBe(30)
    expect(normalizedLowBase.restSec).toBe(30)

    const normalizedHighBase = computeAdaptiveRestPlan(null, 150)
    expect(normalizedHighBase.baseRestSec).toBe(120)
    expect(normalizedHighBase.restSec).toBe(120)
  })

  it('suggests next-set rep reduction only for inflection / high RPE on the same exercise', () => {
    const inflectionReduction = computeAdaptiveRestPlan(
      makeReview({ inflection_rep_index: 7, overall_score: 85, rpe_score: null }),
      60,
      { nextTargetReps: 12, nextIsSameExercise: true },
    )
    expect(inflectionReduction.suggestedNextReps).toBe(10)
    expect(inflectionReduction.nextTargetReps).toBe(12)
    expect(inflectionReduction.reductionNote).toContain('12 次')
    expect(inflectionReduction.reductionNote).toContain('10 次')

    const highRpeReduction = computeAdaptiveRestPlan(
      makeReview({ rpe_score: 9, overall_score: 85, inflection_rep_index: null }),
      60,
      { nextTargetReps: 8, nextIsSameExercise: true },
    )
    expect(highRpeReduction.suggestedNextReps).toBe(7)

    const minimumFloor = computeAdaptiveRestPlan(
      makeReview({ rpe_score: 9, overall_score: 85 }),
      60,
      { nextTargetReps: 4, nextIsSameExercise: true },
    )
    expect(minimumFloor.suggestedNextReps).toBe(4)

    const differentExercise = computeAdaptiveRestPlan(
      makeReview({ rpe_score: 9, overall_score: 85 }),
      60,
      { nextTargetReps: 12, nextIsSameExercise: false },
    )
    expect(differentExercise.suggestedNextReps).toBeNull()
    expect(differentExercise.reductionNote).toBeNull()

    const noTrigger = computeAdaptiveRestPlan(
      makeReview({ rpe_score: 6, overall_score: 95, inflection_rep_index: null }),
      60,
      { nextTargetReps: 12, nextIsSameExercise: true },
    )
    expect(noTrigger.suggestedNextReps).toBeNull()
    expect(noTrigger.reductionNote).toBeNull()

    const noContext = computeAdaptiveRestPlan(makeReview({ rpe_score: 9, overall_score: 85 }))
    expect(noContext.suggestedNextReps).toBeNull()
  })
})

describe('Workout flow state machine transitions (FR-19 / AC-19-1)', () => {
  it('advances sets with adaptive rest, preserves adopted target reps and closes into summary', () => {
    let state = createWorkoutFlowState(mixedPlan)
    expect(state.phase).toBe('active_set')
    expect(getCurrentFlowStep(state)?.stepId).toBe('squat-1-1')
    expect(getNextFlowStep(state)?.stepId).toBe('squat-1-2')
    expect(computeFlowProgressPercent(state)).toBe(0)

    // Set 1: squat — high RPE triggers 80s rest and same-exercise reduction 12 -> 10.
    state = advanceAfterSetComplete(state, {
      kind: 'vision',
      reviewDetail: makeReview({
        session_id: 201,
        valid_reps: 12,
        overall_score: 84,
        rpe_score: 9,
        inflection_rep_index: null,
      }),
    })
    expect(state.phase).toBe('resting')
    expect(state.records).toHaveLength(1)
    expect(state.lastRest?.restSec).toBe(80)
    expect(state.lastRest?.suggestedNextReps).toBe(10)
    expect(getCurrentFlowStep(state)?.stepId).toBe('squat-1-1')
    expect(getNextFlowStep(state)?.stepId).toBe('squat-1-2')
    expect(computeFlowProgressPercent(state)).toBe(25)

    const resting = state
    state = applyNextSetTargetReps(state, 10)
    expect(state).not.toBe(resting)
    const nextStep = getNextFlowStep(state)
    expect(nextStep && getEffectiveTargetReps(state, nextStep)).toBe(10)
    expect(applyNextSetTargetReps(state, 10)).toBe(state)

    state = finishRestAndAdvance(state)
    expect(state.phase).toBe('active_set')
    expect(state.lastRest).toBeNull()
    expect(getCurrentFlowStep(state)?.stepId).toBe('squat-1-2')
    expect(getCurrentFlowStep(state)?.targetReps).toBe(12)
    const currentStep = getCurrentFlowStep(state)
    expect(currentStep && getEffectiveTargetReps(state, currentStep)).toBe(10)
    expect(finishRestAndAdvance(state)).toBe(state)

    // Set 2: squat — high quality stable -> 45s rest, next step is non-vision plank.
    state = advanceAfterSetComplete(state, {
      kind: 'vision',
      reviewDetail: makeReview({
        session_id: 202,
        valid_reps: 10,
        overall_score: 95,
        rpe_score: 5,
        inflection_rep_index: null,
      }),
    })
    expect(state.phase).toBe('resting')
    expect(state.lastRest?.restSec).toBe(45)
    expect(state.lastRest?.reasonTags).toEqual(['全程动作稳定，可紧凑衔接下一组'])
    expect(state.records[1]?.targetReps).toBe(10)

    state = finishRestAndAdvance(state)
    expect(state.phase).toBe('active_set')
    expect(getCurrentFlowStep(state)?.exerciseCode).toBe('plank')
    expect(getCurrentFlowStep(state)?.visionSupported).toBe(false)

    // Auxiliary set: no review detail -> baseline 60s rest.
    state = advanceAfterSetComplete(state, { kind: 'non_vision' })
    expect(state.phase).toBe('resting')
    expect(state.lastRest?.restSec).toBe(60)
    expect(state.lastRest?.reasonTags).toEqual([])
    expect(state.records[2]?.actualReps).toBe(1)
    expect(state.records[2]?.sessionId).toBeNull()

    state = finishRestAndAdvance(state)
    expect(state.phase).toBe('active_set')
    expect(getCurrentFlowStep(state)?.exerciseCode).toBe('glute_bridge')

    // Final set: completes directly into summary without a rest panel.
    state = advanceAfterSetComplete(state, {
      kind: 'vision',
      reviewDetail: makeReview({
        session_id: 203,
        exercise_code: 'glute_bridge',
        exercise_name: '仰卧臀桥',
        valid_reps: 12,
        overall_score: 80,
        rpe_score: 7,
        inflection_rep_index: 9,
      }),
    })
    expect(state.phase).toBe('summary')
    expect(state.lastRest).toBeNull()
    expect(state.records).toHaveLength(4)
    expect(getCurrentFlowStep(state)).toBeNull()
    expect(getNextFlowStep(state)).toBeNull()
    expect(computeFlowProgressPercent(state)).toBe(100)

    const summary = buildWorkoutFlowSummary(state.records, 125400, state.steps.length)
    expect(summary.totalSets).toBe(4)
    expect(summary.completedSets).toBe(4)
    expect(summary.skippedSets).toBe(0)
    expect(summary.pendingSets).toBe(0)
    expect(summary.visionSetsCompleted).toBe(3)
    expect(summary.nonVisionSetsCompleted).toBe(1)
    expect(summary.totalValidReps).toBe(34)
    expect(summary.averageQualityScore).toBe(86.3)
    expect(summary.inflectionSetCount).toBe(1)
    expect(summary.archivedSessionIds).toEqual([201, 202, 203])
    expect(summary.totalElapsedMs).toBe(125400)
    expect(summary.formattedElapsed).toBe('02:05')
  })

  it('rejects mismatched completion kinds without mutating state', () => {
    const state = createWorkoutFlowState(mixedPlan)
    expect(advanceAfterSetComplete(state, { kind: 'non_vision' })).toBe(state)

    let auxState = createWorkoutFlowState(
      makePlan([makeExercise('plank', { name: '平板支撑', sets: 1, reps: 1 })]),
    )
    expect(
      advanceAfterSetComplete(auxState, {
        kind: 'vision',
        reviewDetail: makeReview(),
      }),
    ).toBe(auxState)
    auxState = advanceAfterSetComplete(auxState, { kind: 'non_vision', actualReps: 1 })
    expect(auxState.phase).toBe('summary')
    expect(advanceAfterSetComplete(auxState, { kind: 'non_vision' })).toBe(auxState)
  })

  it('skips steps directly, marks them skipped and finishes at the last step', () => {
    let state = createWorkoutFlowState(mixedPlan)
    state = skipCurrentStep(state)
    expect(state.phase).toBe('active_set')
    expect(state.currentStepIndex).toBe(1)
    expect(state.lastRest).toBeNull()
    expect(state.records).toHaveLength(1)
    expect(state.records[0]).toMatchObject({
      stepId: 'squat-1-1',
      status: 'skipped',
      actualReps: 0,
      qualityScore: null,
      sessionId: null,
    })

    state = skipCurrentStep(state)
    state = skipCurrentStep(state)
    expect(state.phase).toBe('active_set')
    expect(state.currentStepIndex).toBe(3)

    state = skipCurrentStep(state)
    expect(state.phase).toBe('summary')
    expect(state.records).toHaveLength(4)
    expect(state.records.every((record) => record.status === 'skipped')).toBe(true)
    expect(skipCurrentStep(state)).toBe(state)

    const summary = buildWorkoutFlowSummary(state.records, 20000, state.steps.length)
    expect(summary.completedSets).toBe(0)
    expect(summary.skippedSets).toBe(4)
    expect(summary.pendingSets).toBe(0)
    expect(summary.visionSetsCompleted).toBe(0)
    expect(summary.totalValidReps).toBe(0)
    expect(summary.averageQualityScore).toBeNull()
    expect(summary.inflectionSetCount).toBe(0)
    expect(summary.archivedSessionIds).toEqual([])
    expect(summary.formattedElapsed).toBe('00:20')
  })

  it('finishes early from resting or active_set while preserving recorded sets', () => {
    let state = createWorkoutFlowState(mixedPlan)
    state = advanceAfterSetComplete(state, {
      kind: 'vision',
      reviewDetail: makeReview({ session_id: 301, valid_reps: 8, overall_score: 88 }),
    })
    expect(state.phase).toBe('resting')

    const early = finishWorkoutEarly(state)
    expect(early.phase).toBe('summary')
    expect(early.lastRest).toBeNull()
    expect(early.records).toHaveLength(1)
    expect(finishWorkoutEarly(early)).toBe(early)

    const summary = buildWorkoutFlowSummary(early.records, 45000, early.steps.length)
    expect(summary.totalSets).toBe(4)
    expect(summary.completedSets).toBe(1)
    expect(summary.skippedSets).toBe(0)
    expect(summary.pendingSets).toBe(3)
    expect(summary.totalValidReps).toBe(8)
    expect(summary.averageQualityScore).toBe(88)
    expect(summary.archivedSessionIds).toEqual([301])
    expect(summary.formattedElapsed).toBe('00:45')

    const fresh = createWorkoutFlowState(mixedPlan)
    const earlyNothing = finishWorkoutEarly(fresh)
    expect(earlyNothing.phase).toBe('summary')
    expect(earlyNothing.records).toHaveLength(0)
    const emptySummary = buildWorkoutFlowSummary(earlyNothing.records, 5000, earlyNothing.steps.length)
    expect(emptySummary.completedSets).toBe(0)
    expect(emptySummary.pendingSets).toBe(4)
    expect(emptySummary.averageQualityScore).toBeNull()
    expect(emptySummary.formattedElapsed).toBe('00:05')
  })
})
