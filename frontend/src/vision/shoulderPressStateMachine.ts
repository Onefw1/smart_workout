// Pure TypeScript Overhead Shoulder Press biomechanical state machine & form error detector.
// Strictly aligned with docs/04-core-implementation.md §1.3.2, §1.4 & AC-06-4.

import {
  ConsecutiveFrameCounter,
  Median3Filter,
  TRACKING_LOST_RESET_MS,
  computeElbowAngle,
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
  NormalizedLandmark,
  RepCompletedEvent,
  SessionMetricsSummary,
  ShoulderPressFrameMetrics,
  SnapshotSignal,
} from './types'

export const SHOULDER_PRESS_THRESHOLDS = {
  PRESS_ENTER_DEG: 105,
  PRESS_ENTER_FRAMES: 3,
  PRESS_ABORT_DEG: 98,
  PRESS_ABORT_FRAMES: 3,
  PEAK_ENTER_DEG: 130,
  PEAK_ENTER_FRAMES: 2,
  DESCEND_DELTA_DEG: 12,
  DESCEND_ENTER_FRAMES: 2,
  COMPLETE_EXIT_DEG: 100,
  COMPLETE_EXIT_FRAMES: 3,
  MIN_REP_DURATION_MS: 500,
  LOCKOUT_ERROR_DEG: 160,
  TRUNK_LEAN_ERROR_DEG: 20,
  TRUNK_LEAN_ERROR_FRAMES: 3,
} as const

export class ShoulderPressStateMachine
  implements ExerciseStateMachine<ShoulderPressFrameMetrics>
{
  readonly exerciseCode = 'shoulder_press' as const
  private phase: ExercisePhase = 'IDLE'
  private readonly elbowFilter = new Median3Filter()
  private readonly aggregator: RepMetricsAggregator

  private readonly pressStartCounter = new ConsecutiveFrameCounter()
  private readonly abortCounter = new ConsecutiveFrameCounter()
  private readonly peakCounter = new ConsecutiveFrameCounter()
  private readonly descendCounter = new ConsecutiveFrameCounter()
  private readonly completeCounter = new ConsecutiveFrameCounter()

  private readonly leanErrorCounter = new ConsecutiveFrameCounter()
  private leanStreakMaxDeg = 0

  private pendingStartTs: number | null = null
  private pendingMaxElbowDeg = 0
  private pendingPeakTs = 0
  private trackingLostSinceMs: number | null = null

  constructor(options: ExerciseStateMachineOptions = {}) {
    this.aggregator = new RepMetricsAggregator({
      exerciseCode: 'shoulder_press',
      extremumMode: 'max',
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
    this.elbowFilter.reset()
    this.aggregator.reset()
    this.resetTransitionCounters()
    this.resetErrorStreaks()
    this.pendingStartTs = null
    this.pendingMaxElbowDeg = 0
    this.pendingPeakTs = 0
    this.trackingLostSinceMs = null
  }

  processFrame(
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
  ): ExerciseFrameOutput<ShoulderPressFrameMetrics> {
    const elbowResult = computeElbowAngle(landmarks)
    const trunkLeanAngleDeg = computeTrunkLeanAngle(landmarks)

    const phaseTransitions: ExercisePhase[] = []
    const newlyTriggeredErrors: FormErrorCode[] = []
    let snapshotSignal: SnapshotSignal = createNoSnapshotSignal(
      this.aggregator.remainingSnapshotQuota,
    )
    let completedRep: RepCompletedEvent | null = null

    if (elbowResult.angleDeg === null) {
      if (this.trackingLostSinceMs === null) {
        this.trackingLostSinceMs = timestampMs
      } else if (timestampMs - this.trackingLostSinceMs > TRACKING_LOST_RESET_MS) {
        if (this.phase !== 'IDLE') {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
        }
        this.elbowFilter.reset()
        this.resetTransitionCounters()
        this.resetErrorStreaks()
        this.pendingStartTs = null
      }

      const activeErrors = this.aggregator.getActiveErrorCodes()
      return {
        exerciseCode: 'shoulder_press',
        timestampMs,
        phase: this.phase,
        phaseTransitions,
        repCount: this.aggregator.repCount,
        trackingLost: true,
        metrics: {
          primaryAngleDeg: this.elbowFilter.current(),
          rawPrimaryAngleDeg: null,
          secondaryAngleDeg: trunkLeanAngleDeg,
          tertiaryMetricValue: null,
          rawElbowAngleDeg: null,
          filteredElbowAngleDeg: this.elbowFilter.current(),
          trunkLeanAngleDeg,
          activeSide: elbowResult.activeSide,
        },
        activeErrors,
        newlyTriggeredErrors,
        highlightSegments: collectHighlightSegments(activeErrors),
        snapshotSignal,
        completedRep: null,
      }
    }

    this.trackingLostSinceMs = null
    const rawElbowAngleDeg = elbowResult.angleDeg
    const filteredElbowAngleDeg = this.elbowFilter.push(rawElbowAngleDeg)

    switch (this.phase) {
      case 'IDLE': {
        if (filteredElbowAngleDeg > SHOULDER_PRESS_THRESHOLDS.PRESS_ENTER_DEG) {
          if (this.pressStartCounter.count === 0) {
            this.pendingStartTs = timestampMs
            this.pendingMaxElbowDeg = filteredElbowAngleDeg
            this.pendingPeakTs = timestampMs
          } else if (filteredElbowAngleDeg > this.pendingMaxElbowDeg) {
            this.pendingMaxElbowDeg = filteredElbowAngleDeg
            this.pendingPeakTs = timestampMs
          }

          if (
            this.pressStartCounter.update(true) >= SHOULDER_PRESS_THRESHOLDS.PRESS_ENTER_FRAMES
          ) {
            this.phase = 'ASCENDING'
            phaseTransitions.push('ASCENDING')
            this.aggregator.beginRep(this.pendingStartTs ?? timestampMs)
            snapshotSignal = pickHigherPrioritySnapshotSignal(
              snapshotSignal,
              this.aggregator.recordPrimaryAngle(
                this.pendingMaxElbowDeg,
                this.pendingPeakTs,
                false,
              ),
            )
            this.resetTransitionCounters()
            this.resetErrorStreaks()
            this.pendingStartTs = null

            if (filteredElbowAngleDeg >= SHOULDER_PRESS_THRESHOLDS.PEAK_ENTER_DEG) {
              this.peakCounter.update(true)
            }

            snapshotSignal = this.evaluateRealtimeErrors(
              trunkLeanAngleDeg,
              newlyTriggeredErrors,
              snapshotSignal,
            )
          }
        } else {
          this.pressStartCounter.reset()
          this.pendingStartTs = null
        }
        break
      }

      case 'ASCENDING': {
        snapshotSignal = pickHigherPrioritySnapshotSignal(
          snapshotSignal,
          this.aggregator.recordPrimaryAngle(filteredElbowAngleDeg, timestampMs, false),
        )

        if (
          this.abortCounter.update(
            filteredElbowAngleDeg <= SHOULDER_PRESS_THRESHOLDS.PRESS_ABORT_DEG,
          ) >= SHOULDER_PRESS_THRESHOLDS.PRESS_ABORT_FRAMES
        ) {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
          this.resetTransitionCounters()
          this.resetErrorStreaks()
          break
        }

        if (
          this.peakCounter.update(
            filteredElbowAngleDeg >= SHOULDER_PRESS_THRESHOLDS.PEAK_ENTER_DEG,
          ) >= SHOULDER_PRESS_THRESHOLDS.PEAK_ENTER_FRAMES
        ) {
          this.phase = 'PEAK'
          phaseTransitions.push('PEAK')
          this.abortCounter.reset()
          this.peakCounter.reset()
          this.descendCounter.reset()
          snapshotSignal = pickHigherPrioritySnapshotSignal(
            snapshotSignal,
            this.aggregator.recordPrimaryAngle(filteredElbowAngleDeg, timestampMs, true),
          )
        }

        snapshotSignal = this.evaluateRealtimeErrors(
          trunkLeanAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )
        break
      }

      case 'PEAK': {
        snapshotSignal = pickHigherPrioritySnapshotSignal(
          snapshotSignal,
          this.aggregator.recordPrimaryAngle(filteredElbowAngleDeg, timestampMs, true),
        )

        snapshotSignal = this.evaluateRealtimeErrors(
          trunkLeanAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const descendThreshold =
          this.aggregator.currentMaxPrimaryAngleDeg - SHOULDER_PRESS_THRESHOLDS.DESCEND_DELTA_DEG
        if (
          this.descendCounter.update(filteredElbowAngleDeg <= descendThreshold) >=
          SHOULDER_PRESS_THRESHOLDS.DESCEND_ENTER_FRAMES
        ) {
          this.phase = 'DESCENDING'
          phaseTransitions.push('DESCENDING')
          this.descendCounter.reset()
          this.completeCounter.reset()

          const settledErrors: FormErrorCode[] = []
          if (
            this.aggregator.currentMaxPrimaryAngleDeg < SHOULDER_PRESS_THRESHOLDS.LOCKOUT_ERROR_DEG
          ) {
            settledErrors.push('SHOULDER_PRESS_INCOMPLETE_LOCKOUT')
          }
          const settled = this.aggregator.recordBottomSettlementErrors(settledErrors)
          newlyTriggeredErrors.push(...settled.newlyTriggered)
          snapshotSignal = pickHigherPrioritySnapshotSignal(snapshotSignal, settled.snapshotSignal)
        }
        break
      }

      case 'DESCENDING': {
        snapshotSignal = this.evaluateRealtimeErrors(
          trunkLeanAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const exitMet =
          this.completeCounter.update(
            filteredElbowAngleDeg <= SHOULDER_PRESS_THRESHOLDS.COMPLETE_EXIT_DEG,
          ) >= SHOULDER_PRESS_THRESHOLDS.COMPLETE_EXIT_FRAMES
        const durationMet =
          timestampMs - this.aggregator.currentStartTimestampMs >=
          SHOULDER_PRESS_THRESHOLDS.MIN_REP_DURATION_MS

        if (exitMet && durationMet) {
          const eccentricMs = Math.max(
            0,
            Math.round(timestampMs - this.aggregator.currentBottomTimestampMs),
          )
          const completed = this.aggregator.completeRep(timestampMs, eccentricMs)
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

      case 'BOTTOM':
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
      exerciseCode: 'shoulder_press',
      timestampMs,
      phase: this.phase,
      phaseTransitions,
      repCount: this.aggregator.repCount,
      trackingLost: false,
      metrics: {
        primaryAngleDeg: filteredElbowAngleDeg,
        rawPrimaryAngleDeg: rawElbowAngleDeg,
        secondaryAngleDeg: trunkLeanAngleDeg,
        tertiaryMetricValue: null,
        rawElbowAngleDeg,
        filteredElbowAngleDeg,
        trunkLeanAngleDeg,
        activeSide: elbowResult.activeSide,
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
      if (trunkLeanAngleDeg > SHOULDER_PRESS_THRESHOLDS.TRUNK_LEAN_ERROR_DEG) {
        if (trunkLeanAngleDeg > this.leanStreakMaxDeg) {
          this.leanStreakMaxDeg = trunkLeanAngleDeg
        }
        if (
          this.leanErrorCounter.update(true) >= SHOULDER_PRESS_THRESHOLDS.TRUNK_LEAN_ERROR_FRAMES
        ) {
          const severity = this.leanStreakMaxDeg - SHOULDER_PRESS_THRESHOLDS.TRUNK_LEAN_ERROR_DEG
          const res = this.aggregator.recordRealtimeError(
            'SHOULDER_PRESS_TRUNK_LEAN',
            this.leanStreakMaxDeg,
            severity,
          )
          if (res.isNewError) {
            newlyTriggeredErrors.push('SHOULDER_PRESS_TRUNK_LEAN')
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
    this.pressStartCounter.reset()
    this.abortCounter.reset()
    this.peakCounter.reset()
    this.descendCounter.reset()
    this.completeCounter.reset()
  }

  private resetErrorStreaks(): void {
    this.leanErrorCounter.reset()
    this.leanStreakMaxDeg = 0
  }
}
