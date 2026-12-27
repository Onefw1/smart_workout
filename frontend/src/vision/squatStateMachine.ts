// Pure TypeScript Squat biomechanical state machine & form error detector.
// Strictly aligned with docs/04-core-implementation.md §1.2, §1.4 & AC-06-1.

import {
  ConsecutiveFrameCounter,
  Median3Filter,
  TRACKING_LOST_RESET_MS,
  computeHipAngle,
  computeKneeAngle,
  computeKneeAnkleRatio,
  computeTrunkLeanAngle,
} from './geometry'
import {
  RepMetricsAggregator,
  collectHighlightSegments,
  createNoSnapshotSignal,
  pickHigherPrioritySnapshotSignal,
} from './repAggregator'
import type {
  ExerciseFrameOutput,
  ExercisePhase,
  ExerciseStateMachine,
  FormErrorCode,
  NormalizedLandmark,
  RepCompletedEvent,
  SessionMetricsSummary,
  SnapshotSignal,
  SquatFrameMetrics,
} from './types'

export const SQUAT_THRESHOLDS = {
  DESCEND_ENTER_DEG: 155,
  DESCEND_ENTER_FRAMES: 3,
  DESCEND_ABORT_DEG: 162,
  DESCEND_ABORT_FRAMES: 3,
  BOTTOM_ENTER_DEG: 135,
  BOTTOM_ENTER_FRAMES: 2,
  ASCEND_DELTA_DEG: 12,
  ASCEND_ENTER_FRAMES: 2,
  COMPLETE_EXIT_DEG: 160,
  COMPLETE_EXIT_FRAMES: 3,
  MIN_REP_DURATION_MS: 500,
  DEPTH_ERROR_DEG: 105,
  TRUNK_LEAN_ERROR_DEG: 45,
  TRUNK_LEAN_ERROR_FRAMES: 3,
  KNEE_VALGUS_ERROR_RATIO: 0.78,
  KNEE_VALGUS_ERROR_FRAMES: 3,
} as const

export interface SquatStateMachineOptions {
  maxSnapshotsPerSession?: number
}

export class SquatStateMachine implements ExerciseStateMachine<SquatFrameMetrics> {
  readonly exerciseCode = 'squat' as const
  private phase: ExercisePhase = 'IDLE'
  private readonly kneeFilter = new Median3Filter()
  private readonly aggregator: RepMetricsAggregator

  private readonly descendCounter = new ConsecutiveFrameCounter()
  private readonly abortCounter = new ConsecutiveFrameCounter()
  private readonly bottomCounter = new ConsecutiveFrameCounter()
  private readonly ascendCounter = new ConsecutiveFrameCounter()
  private readonly completeCounter = new ConsecutiveFrameCounter()

  private readonly leanErrorCounter = new ConsecutiveFrameCounter()
  private leanStreakMaxDeg = 0
  private readonly valgusErrorCounter = new ConsecutiveFrameCounter()
  private valgusStreakMinRatio = Number.POSITIVE_INFINITY

  private pendingStartTs: number | null = null
  private pendingMinKneeDeg = 180
  private pendingBottomTs = 0
  private trackingLostSinceMs: number | null = null

  constructor(options: SquatStateMachineOptions = {}) {
    this.aggregator = new RepMetricsAggregator({
      exerciseCode: 'squat',
      maxSnapshotsPerSession: options.maxSnapshotsPerSession,
    })
  }

  get currentPhase(): ExercisePhase {
    return this.phase
  }

  get repCount(): number {
    return this.aggregator.repCount
  }

  getCompletedReps(): readonly RepCompletedEvent[] {
    return this.aggregator.getCompletedReps()
  }

  getSessionSummary(): SessionMetricsSummary {
    return this.aggregator.getSessionSummary()
  }

  reset(): void {
    this.phase = 'IDLE'
    this.kneeFilter.reset()
    this.aggregator.reset()
    this.resetTransitionCounters()
    this.resetErrorStreaks()
    this.pendingStartTs = null
    this.pendingMinKneeDeg = 180
    this.pendingBottomTs = 0
    this.trackingLostSinceMs = null
  }

  processFrame(
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
  ): ExerciseFrameOutput<SquatFrameMetrics> {
    const kneeResult = computeKneeAngle(landmarks)
    const hipResult = computeHipAngle(landmarks)
    const trunkLeanAngleDeg = computeTrunkLeanAngle(landmarks)
    const kneeAnkleRatio = computeKneeAnkleRatio(landmarks)

    const phaseTransitions: ExercisePhase[] = []
    const newlyTriggeredErrors: FormErrorCode[] = []
    let snapshotSignal: SnapshotSignal = createNoSnapshotSignal(
      this.aggregator.remainingSnapshotQuota,
    )
    let completedRep: RepCompletedEvent | null = null

    if (kneeResult.angleDeg === null) {
      if (this.trackingLostSinceMs === null) {
        this.trackingLostSinceMs = timestampMs
      } else if (timestampMs - this.trackingLostSinceMs > TRACKING_LOST_RESET_MS) {
        if (this.phase !== 'IDLE') {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
        }
        this.kneeFilter.reset()
        this.resetTransitionCounters()
        this.resetErrorStreaks()
        this.pendingStartTs = null
      }

      const activeErrors = this.aggregator.getActiveErrorCodes()
      return {
        exerciseCode: 'squat',
        timestampMs,
        phase: this.phase,
        phaseTransitions,
        repCount: this.aggregator.repCount,
        trackingLost: true,
        metrics: {
          primaryAngleDeg: this.kneeFilter.current(),
          rawPrimaryAngleDeg: null,
          secondaryAngleDeg: trunkLeanAngleDeg,
          tertiaryMetricValue: kneeAnkleRatio,
          rawKneeAngleDeg: null,
          filteredKneeAngleDeg: this.kneeFilter.current(),
          hipAngleDeg: hipResult.angleDeg,
          trunkLeanAngleDeg,
          kneeAnkleRatio,
          activeSide: kneeResult.activeSide,
        },
        activeErrors,
        newlyTriggeredErrors,
        highlightSegments: collectHighlightSegments(activeErrors),
        snapshotSignal,
        completedRep: null,
      }
    }

    this.trackingLostSinceMs = null
    const rawKneeAngleDeg = kneeResult.angleDeg
    const filteredKneeAngleDeg = this.kneeFilter.push(rawKneeAngleDeg)

    switch (this.phase) {
      case 'IDLE': {
        if (filteredKneeAngleDeg < SQUAT_THRESHOLDS.DESCEND_ENTER_DEG) {
          if (this.descendCounter.count === 0) {
            this.pendingStartTs = timestampMs
            this.pendingMinKneeDeg = filteredKneeAngleDeg
            this.pendingBottomTs = timestampMs
          } else if (filteredKneeAngleDeg < this.pendingMinKneeDeg) {
            this.pendingMinKneeDeg = filteredKneeAngleDeg
            this.pendingBottomTs = timestampMs
          }

          if (this.descendCounter.update(true) >= SQUAT_THRESHOLDS.DESCEND_ENTER_FRAMES) {
            this.phase = 'DESCENDING'
            phaseTransitions.push('DESCENDING')
            this.aggregator.beginRep(this.pendingStartTs ?? timestampMs)
            snapshotSignal = pickHigherPrioritySnapshotSignal(
              snapshotSignal,
              this.aggregator.recordPrimaryAngle(
                this.pendingMinKneeDeg,
                this.pendingBottomTs,
                false,
              ),
            )
            this.resetTransitionCounters()
            this.resetErrorStreaks()
            this.pendingStartTs = null

            if (filteredKneeAngleDeg <= SQUAT_THRESHOLDS.BOTTOM_ENTER_DEG) {
              this.bottomCounter.update(true)
            }

            snapshotSignal = this.evaluateRealtimeErrors(
              trunkLeanAngleDeg,
              kneeAnkleRatio,
              true,
              newlyTriggeredErrors,
              snapshotSignal,
            )
          }
        } else {
          this.descendCounter.reset()
          this.pendingStartTs = null
        }
        break
      }

      case 'DESCENDING': {
        snapshotSignal = pickHigherPrioritySnapshotSignal(
          snapshotSignal,
          this.aggregator.recordPrimaryAngle(filteredKneeAngleDeg, timestampMs, false),
        )

        if (
          this.abortCounter.update(filteredKneeAngleDeg >= SQUAT_THRESHOLDS.DESCEND_ABORT_DEG) >=
          SQUAT_THRESHOLDS.DESCEND_ABORT_FRAMES
        ) {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
          this.resetTransitionCounters()
          this.resetErrorStreaks()
          break
        }

        if (
          this.bottomCounter.update(filteredKneeAngleDeg <= SQUAT_THRESHOLDS.BOTTOM_ENTER_DEG) >=
          SQUAT_THRESHOLDS.BOTTOM_ENTER_FRAMES
        ) {
          this.phase = 'BOTTOM'
          phaseTransitions.push('BOTTOM')
          this.abortCounter.reset()
          this.bottomCounter.reset()
          this.ascendCounter.reset()
          snapshotSignal = pickHigherPrioritySnapshotSignal(
            snapshotSignal,
            this.aggregator.recordPrimaryAngle(filteredKneeAngleDeg, timestampMs, true),
          )
        }

        snapshotSignal = this.evaluateRealtimeErrors(
          trunkLeanAngleDeg,
          kneeAnkleRatio,
          true,
          newlyTriggeredErrors,
          snapshotSignal,
        )
        break
      }

      case 'BOTTOM': {
        snapshotSignal = pickHigherPrioritySnapshotSignal(
          snapshotSignal,
          this.aggregator.recordPrimaryAngle(filteredKneeAngleDeg, timestampMs, true),
        )

        snapshotSignal = this.evaluateRealtimeErrors(
          trunkLeanAngleDeg,
          kneeAnkleRatio,
          true,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const ascendThreshold =
          this.aggregator.currentMinPrimaryAngleDeg + SQUAT_THRESHOLDS.ASCEND_DELTA_DEG
        if (
          this.ascendCounter.update(filteredKneeAngleDeg >= ascendThreshold) >=
          SQUAT_THRESHOLDS.ASCEND_ENTER_FRAMES
        ) {
          this.phase = 'ASCENDING'
          phaseTransitions.push('ASCENDING')
          this.ascendCounter.reset()
          this.completeCounter.reset()
          this.valgusErrorCounter.reset()
          this.valgusStreakMinRatio = Number.POSITIVE_INFINITY

          this.aggregator.lockEccentricDuration()
          const settledErrors: FormErrorCode[] = []
          if (this.aggregator.currentMinPrimaryAngleDeg > SQUAT_THRESHOLDS.DEPTH_ERROR_DEG) {
            settledErrors.push('SQUAT_INSUFFICIENT_DEPTH')
          }
          const settled = this.aggregator.recordBottomSettlementErrors(settledErrors)
          newlyTriggeredErrors.push(...settled.newlyTriggered)
          snapshotSignal = pickHigherPrioritySnapshotSignal(snapshotSignal, settled.snapshotSignal)
        }
        break
      }

      case 'ASCENDING': {
        // SQUAT_EXCESSIVE_LEAN applies in DESCENDING / BOTTOM / ASCENDING;
        // SQUAT_KNEE_VALGUS applies only in DESCENDING / BOTTOM.
        snapshotSignal = this.evaluateRealtimeErrors(
          trunkLeanAngleDeg,
          kneeAnkleRatio,
          false,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const exitMet =
          this.completeCounter.update(
            filteredKneeAngleDeg >= SQUAT_THRESHOLDS.COMPLETE_EXIT_DEG,
          ) >= SQUAT_THRESHOLDS.COMPLETE_EXIT_FRAMES
        const durationMet =
          timestampMs - this.aggregator.currentStartTimestampMs >=
          SQUAT_THRESHOLDS.MIN_REP_DURATION_MS

        if (exitMet && durationMet) {
          const completed = this.aggregator.completeRep(timestampMs)
          completedRep = completed.rep
          snapshotSignal = pickHigherPrioritySnapshotSignal(
            snapshotSignal,
            completed.snapshotSignal,
          )
          this.phase = 'IDLE'
          phaseTransitions.push('REP_COMPLETE', 'IDLE')
          this.resetTransitionCounters()
          this.resetErrorStreaks()
        }
        break
      }

      case 'REP_COMPLETE': {
        this.phase = 'IDLE'
        phaseTransitions.push('IDLE')
        break
      }
    }

    const activeErrors = completedRep
      ? completedRep.errorCodes
      : this.aggregator.getActiveErrorCodes()

    return {
      exerciseCode: 'squat',
      timestampMs,
      phase: this.phase,
      phaseTransitions,
      repCount: this.aggregator.repCount,
      trackingLost: false,
      metrics: {
        primaryAngleDeg: filteredKneeAngleDeg,
        rawPrimaryAngleDeg: rawKneeAngleDeg,
        secondaryAngleDeg: trunkLeanAngleDeg,
        tertiaryMetricValue: kneeAnkleRatio,
        rawKneeAngleDeg,
        filteredKneeAngleDeg,
        hipAngleDeg: hipResult.angleDeg,
        trunkLeanAngleDeg,
        kneeAnkleRatio,
        activeSide: kneeResult.activeSide,
      },
      activeErrors,
      newlyTriggeredErrors,
      highlightSegments: collectHighlightSegments(activeErrors),
      snapshotSignal,
      completedRep,
    }
  }

  private evaluateRealtimeErrors(
    trunkLeanAngleDeg: number | null,
    kneeAnkleRatio: number | null,
    checkValgus: boolean,
    newlyTriggeredErrors: FormErrorCode[],
    currentSignal: SnapshotSignal,
  ): SnapshotSignal {
    let signal = currentSignal

    // 1. SQUAT_EXCESSIVE_LEAN: trunkLean > 45 deg for 3 consecutive frames
    if (trunkLeanAngleDeg !== null) {
      if (trunkLeanAngleDeg > SQUAT_THRESHOLDS.TRUNK_LEAN_ERROR_DEG) {
        if (trunkLeanAngleDeg > this.leanStreakMaxDeg) {
          this.leanStreakMaxDeg = trunkLeanAngleDeg
        }
        if (this.leanErrorCounter.update(true) >= SQUAT_THRESHOLDS.TRUNK_LEAN_ERROR_FRAMES) {
          const severity = this.leanStreakMaxDeg - SQUAT_THRESHOLDS.TRUNK_LEAN_ERROR_DEG
          const res = this.aggregator.recordRealtimeError(
            'SQUAT_EXCESSIVE_LEAN',
            this.leanStreakMaxDeg,
            severity,
          )
          if (res.isNewError) {
            newlyTriggeredErrors.push('SQUAT_EXCESSIVE_LEAN')
          }
          signal = pickHigherPrioritySnapshotSignal(signal, res.snapshotSignal)
        }
      } else {
        this.leanErrorCounter.reset()
        this.leanStreakMaxDeg = 0
        this.aggregator.recordSafeTrunkLean(trunkLeanAngleDeg)
      }
    } else {
      this.leanErrorCounter.reset()
      this.leanStreakMaxDeg = 0
    }

    // 2. SQUAT_KNEE_VALGUS: frontal gate passed && R_ka < 0.78 for 3 consecutive frames (DESCENDING/BOTTOM)
    if (checkValgus && kneeAnkleRatio !== null) {
      if (kneeAnkleRatio < SQUAT_THRESHOLDS.KNEE_VALGUS_ERROR_RATIO) {
        if (kneeAnkleRatio < this.valgusStreakMinRatio) {
          this.valgusStreakMinRatio = kneeAnkleRatio
        }
        if (this.valgusErrorCounter.update(true) >= SQUAT_THRESHOLDS.KNEE_VALGUS_ERROR_FRAMES) {
          const severity = (SQUAT_THRESHOLDS.KNEE_VALGUS_ERROR_RATIO - this.valgusStreakMinRatio) * 100
          const res = this.aggregator.recordRealtimeError(
            'SQUAT_KNEE_VALGUS',
            this.valgusStreakMinRatio,
            severity,
          )
          if (res.isNewError) {
            newlyTriggeredErrors.push('SQUAT_KNEE_VALGUS')
          }
          signal = pickHigherPrioritySnapshotSignal(signal, res.snapshotSignal)
        }
      } else {
        this.valgusErrorCounter.reset()
        this.valgusStreakMinRatio = Number.POSITIVE_INFINITY
        this.aggregator.recordSafeKneeAnkleRatio(kneeAnkleRatio)
      }
    } else {
      this.valgusErrorCounter.reset()
      this.valgusStreakMinRatio = Number.POSITIVE_INFINITY
    }

    return signal
  }

  private resetTransitionCounters(): void {
    this.descendCounter.reset()
    this.abortCounter.reset()
    this.bottomCounter.reset()
    this.ascendCounter.reset()
    this.completeCounter.reset()
  }

  private resetErrorStreaks(): void {
    this.leanErrorCounter.reset()
    this.leanStreakMaxDeg = 0
    this.valgusErrorCounter.reset()
    this.valgusStreakMinRatio = Number.POSITIVE_INFINITY
  }
}
