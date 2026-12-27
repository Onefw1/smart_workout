// Pure TypeScript Lunge biomechanical state machine & form error detector.
// Strictly aligned with docs/04-core-implementation.md §1.3.3, §1.4 & AC-06-5.

import {
  ConsecutiveFrameCounter,
  Median3Filter,
  TRACKING_LOST_RESET_MS,
  computeHipAngle,
  computeLeadKneeAngle,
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
  ExerciseStateMachineOptions,
  FormErrorCode,
  LungeFrameMetrics,
  NormalizedLandmark,
  RepCompletedEvent,
  SessionMetricsSummary,
  SnapshotSignal,
} from './types'

export const LUNGE_THRESHOLDS = {
  DESCEND_ENTER_DEG: 150,
  DESCEND_ENTER_FRAMES: 3,
  DESCEND_ABORT_DEG: 158,
  DESCEND_ABORT_FRAMES: 3,
  BOTTOM_ENTER_DEG: 132,
  BOTTOM_ENTER_FRAMES: 2,
  ASCEND_DELTA_DEG: 12,
  ASCEND_ENTER_FRAMES: 2,
  COMPLETE_EXIT_DEG: 155,
  COMPLETE_EXIT_FRAMES: 3,
  MIN_REP_DURATION_MS: 500,
  DEPTH_ERROR_DEG: 105,
  TRUNK_LEAN_ERROR_DEG: 30,
  TRUNK_LEAN_ERROR_FRAMES: 3,
} as const

export class LungeStateMachine implements ExerciseStateMachine<LungeFrameMetrics> {
  readonly exerciseCode = 'lunge' as const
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

  private pendingStartTs: number | null = null
  private pendingMinKneeDeg = 180
  private pendingBottomTs = 0
  private trackingLostSinceMs: number | null = null

  constructor(options: ExerciseStateMachineOptions = {}) {
    this.aggregator = new RepMetricsAggregator({
      exerciseCode: 'lunge',
      extremumMode: 'min',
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
  ): ExerciseFrameOutput<LungeFrameMetrics> {
    const kneeResult = computeLeadKneeAngle(landmarks)
    const hipResult = computeHipAngle(landmarks)
    const trunkLeanAngleDeg = computeTrunkLeanAngle(landmarks)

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
        exerciseCode: 'lunge',
        timestampMs,
        phase: this.phase,
        phaseTransitions,
        repCount: this.aggregator.repCount,
        trackingLost: true,
        metrics: {
          primaryAngleDeg: this.kneeFilter.current(),
          rawPrimaryAngleDeg: null,
          secondaryAngleDeg: trunkLeanAngleDeg,
          tertiaryMetricValue: hipResult.angleDeg,
          rawKneeAngleDeg: null,
          filteredKneeAngleDeg: this.kneeFilter.current(),
          hipAngleDeg: hipResult.angleDeg,
          trunkLeanAngleDeg,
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
        if (filteredKneeAngleDeg < LUNGE_THRESHOLDS.DESCEND_ENTER_DEG) {
          if (this.descendCounter.count === 0) {
            this.pendingStartTs = timestampMs
            this.pendingMinKneeDeg = filteredKneeAngleDeg
            this.pendingBottomTs = timestampMs
          } else if (filteredKneeAngleDeg < this.pendingMinKneeDeg) {
            this.pendingMinKneeDeg = filteredKneeAngleDeg
            this.pendingBottomTs = timestampMs
          }

          if (this.descendCounter.update(true) >= LUNGE_THRESHOLDS.DESCEND_ENTER_FRAMES) {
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

            if (filteredKneeAngleDeg <= LUNGE_THRESHOLDS.BOTTOM_ENTER_DEG) {
              this.bottomCounter.update(true)
            }

            snapshotSignal = this.evaluateRealtimeErrors(
              trunkLeanAngleDeg,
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
          this.abortCounter.update(filteredKneeAngleDeg >= LUNGE_THRESHOLDS.DESCEND_ABORT_DEG) >=
          LUNGE_THRESHOLDS.DESCEND_ABORT_FRAMES
        ) {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
          this.resetTransitionCounters()
          this.resetErrorStreaks()
          break
        }

        if (
          this.bottomCounter.update(filteredKneeAngleDeg <= LUNGE_THRESHOLDS.BOTTOM_ENTER_DEG) >=
          LUNGE_THRESHOLDS.BOTTOM_ENTER_FRAMES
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
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const ascendThreshold =
          this.aggregator.currentMinPrimaryAngleDeg + LUNGE_THRESHOLDS.ASCEND_DELTA_DEG
        if (
          this.ascendCounter.update(filteredKneeAngleDeg >= ascendThreshold) >=
          LUNGE_THRESHOLDS.ASCEND_ENTER_FRAMES
        ) {
          this.phase = 'ASCENDING'
          phaseTransitions.push('ASCENDING')
          this.ascendCounter.reset()
          this.completeCounter.reset()

          this.aggregator.lockEccentricDuration()
          const settledErrors: FormErrorCode[] = []
          if (this.aggregator.currentMinPrimaryAngleDeg > LUNGE_THRESHOLDS.DEPTH_ERROR_DEG) {
            settledErrors.push('LUNGE_INSUFFICIENT_DEPTH')
          }
          const settled = this.aggregator.recordBottomSettlementErrors(settledErrors)
          newlyTriggeredErrors.push(...settled.newlyTriggered)
          snapshotSignal = pickHigherPrioritySnapshotSignal(snapshotSignal, settled.snapshotSignal)
        }
        break
      }

      case 'ASCENDING': {
        snapshotSignal = this.evaluateRealtimeErrors(
          trunkLeanAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const exitMet =
          this.completeCounter.update(
            filteredKneeAngleDeg >= LUNGE_THRESHOLDS.COMPLETE_EXIT_DEG,
          ) >= LUNGE_THRESHOLDS.COMPLETE_EXIT_FRAMES
        const durationMet =
          timestampMs - this.aggregator.currentStartTimestampMs >=
          LUNGE_THRESHOLDS.MIN_REP_DURATION_MS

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

      case 'PEAK':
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
      exerciseCode: 'lunge',
      timestampMs,
      phase: this.phase,
      phaseTransitions,
      repCount: this.aggregator.repCount,
      trackingLost: false,
      metrics: {
        primaryAngleDeg: filteredKneeAngleDeg,
        rawPrimaryAngleDeg: rawKneeAngleDeg,
        secondaryAngleDeg: trunkLeanAngleDeg,
        tertiaryMetricValue: hipResult.angleDeg,
        rawKneeAngleDeg,
        filteredKneeAngleDeg,
        hipAngleDeg: hipResult.angleDeg,
        trunkLeanAngleDeg,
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
    newlyTriggeredErrors: FormErrorCode[],
    currentSignal: SnapshotSignal,
  ): SnapshotSignal {
    let signal = currentSignal

    if (trunkLeanAngleDeg !== null) {
      if (trunkLeanAngleDeg > LUNGE_THRESHOLDS.TRUNK_LEAN_ERROR_DEG) {
        if (trunkLeanAngleDeg > this.leanStreakMaxDeg) {
          this.leanStreakMaxDeg = trunkLeanAngleDeg
        }
        if (this.leanErrorCounter.update(true) >= LUNGE_THRESHOLDS.TRUNK_LEAN_ERROR_FRAMES) {
          const severity = this.leanStreakMaxDeg - LUNGE_THRESHOLDS.TRUNK_LEAN_ERROR_DEG
          const res = this.aggregator.recordRealtimeError(
            'LUNGE_EXCESSIVE_LEAN',
            this.leanStreakMaxDeg,
            severity,
          )
          if (res.isNewError) {
            newlyTriggeredErrors.push('LUNGE_EXCESSIVE_LEAN')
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
  }
}
