// Pure TypeScript Glute Bridge biomechanical state machine & form error detector.
// Strictly aligned with docs/04-core-implementation.md §1.3.4, §1.4 & AC-06-6.

import {
  ConsecutiveFrameCounter,
  Median3Filter,
  TRACKING_LOST_RESET_MS,
  computeHipAngle,
  computeKneeAngle,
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
  GluteBridgeFrameMetrics,
  NormalizedLandmark,
  RepCompletedEvent,
  SessionMetricsSummary,
  SnapshotSignal,
} from './types'

export const GLUTE_BRIDGE_THRESHOLDS = {
  LIFT_ENTER_DEG: 135,
  LIFT_ENTER_FRAMES: 3,
  LIFT_ABORT_DEG: 130,
  LIFT_ABORT_FRAMES: 3,
  PEAK_ENTER_DEG: 148,
  PEAK_ENTER_FRAMES: 2,
  DESCEND_DELTA_DEG: 8,
  DESCEND_ENTER_FRAMES: 2,
  COMPLETE_RESET_DEG: 132,
  COMPLETE_RESET_FRAMES: 3,
  REBOUND_MIN_DROP_DEG: 10,
  REBOUND_DELTA_DEG: 8,
  REBOUND_FRAMES: 2,
  MIN_REP_DURATION_MS: 500,
  EXTENSION_ERROR_DEG: 165,
} as const

export class GluteBridgeStateMachine implements ExerciseStateMachine<GluteBridgeFrameMetrics> {
  readonly exerciseCode = 'glute_bridge' as const
  private phase: ExercisePhase = 'IDLE'
  private readonly hipFilter = new Median3Filter()
  private readonly aggregator: RepMetricsAggregator

  private readonly liftStartCounter = new ConsecutiveFrameCounter()
  private readonly abortCounter = new ConsecutiveFrameCounter()
  private readonly peakCounter = new ConsecutiveFrameCounter()
  private readonly descendCounter = new ConsecutiveFrameCounter()
  private readonly completeCounter = new ConsecutiveFrameCounter()
  private readonly reboundCounter = new ConsecutiveFrameCounter()

  private pendingStartTs: number | null = null
  private pendingMaxHipDeg = 0
  private pendingPeakTs = 0
  private reboundStartTs: number | null = null
  private trackingLostSinceMs: number | null = null

  constructor(options: ExerciseStateMachineOptions = {}) {
    this.aggregator = new RepMetricsAggregator({
      exerciseCode: 'glute_bridge',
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
    this.hipFilter.reset()
    this.aggregator.reset()
    this.resetTransitionCounters()
    this.pendingStartTs = null
    this.pendingMaxHipDeg = 0
    this.pendingPeakTs = 0
    this.reboundStartTs = null
    this.trackingLostSinceMs = null
  }

  processFrame(
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
  ): ExerciseFrameOutput<GluteBridgeFrameMetrics> {
    const hipResult = computeHipAngle(landmarks)
    const kneeResult = computeKneeAngle(landmarks)

    const phaseTransitions: ExercisePhase[] = []
    const newlyTriggeredErrors: FormErrorCode[] = []
    let snapshotSignal: SnapshotSignal = createNoSnapshotSignal(
      this.aggregator.remainingSnapshotQuota,
    )
    let completedRep: RepCompletedEvent | null = null

    if (hipResult.angleDeg === null) {
      if (this.trackingLostSinceMs === null) {
        this.trackingLostSinceMs = timestampMs
      } else if (timestampMs - this.trackingLostSinceMs > TRACKING_LOST_RESET_MS) {
        if (this.phase !== 'IDLE') {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
        }
        this.hipFilter.reset()
        this.resetTransitionCounters()
        this.pendingStartTs = null
        this.reboundStartTs = null
      }

      const activeErrors = this.aggregator.getActiveErrorCodes()
      return {
        exerciseCode: 'glute_bridge',
        timestampMs,
        phase: this.phase,
        phaseTransitions,
        repCount: this.aggregator.repCount,
        trackingLost: true,
        metrics: {
          primaryAngleDeg: this.hipFilter.current(),
          rawPrimaryAngleDeg: null,
          secondaryAngleDeg: kneeResult.angleDeg,
          tertiaryMetricValue: null,
          rawHipAngleDeg: null,
          filteredHipAngleDeg: this.hipFilter.current(),
          kneeAngleDeg: kneeResult.angleDeg,
          activeSide: hipResult.activeSide,
        },
        activeErrors,
        newlyTriggeredErrors,
        highlightSegments: collectHighlightSegments(activeErrors),
        snapshotSignal,
        completedRep: null,
      }
    }

    this.trackingLostSinceMs = null
    const rawHipAngleDeg = hipResult.angleDeg
    const filteredHipAngleDeg = this.hipFilter.push(rawHipAngleDeg)

    switch (this.phase) {
      case 'IDLE': {
        if (filteredHipAngleDeg > GLUTE_BRIDGE_THRESHOLDS.LIFT_ENTER_DEG) {
          if (this.liftStartCounter.count === 0) {
            this.pendingStartTs = timestampMs
            this.pendingMaxHipDeg = filteredHipAngleDeg
            this.pendingPeakTs = timestampMs
          } else if (filteredHipAngleDeg > this.pendingMaxHipDeg) {
            this.pendingMaxHipDeg = filteredHipAngleDeg
            this.pendingPeakTs = timestampMs
          }

          if (this.liftStartCounter.update(true) >= GLUTE_BRIDGE_THRESHOLDS.LIFT_ENTER_FRAMES) {
            this.phase = 'ASCENDING'
            phaseTransitions.push('ASCENDING')
            this.aggregator.beginRep(this.pendingStartTs ?? timestampMs)
            snapshotSignal = pickHigherPrioritySnapshotSignal(
              snapshotSignal,
              this.aggregator.recordPrimaryAngle(this.pendingMaxHipDeg, this.pendingPeakTs, false),
            )
            this.resetTransitionCounters()
            this.pendingStartTs = null

            if (filteredHipAngleDeg >= GLUTE_BRIDGE_THRESHOLDS.PEAK_ENTER_DEG) {
              this.peakCounter.update(true)
            }
          }
        } else {
          this.liftStartCounter.reset()
          this.pendingStartTs = null
        }
        break
      }

      case 'ASCENDING': {
        snapshotSignal = pickHigherPrioritySnapshotSignal(
          snapshotSignal,
          this.aggregator.recordPrimaryAngle(filteredHipAngleDeg, timestampMs, false),
        )

        if (
          this.abortCounter.update(filteredHipAngleDeg <= GLUTE_BRIDGE_THRESHOLDS.LIFT_ABORT_DEG) >=
          GLUTE_BRIDGE_THRESHOLDS.LIFT_ABORT_FRAMES
        ) {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
          this.resetTransitionCounters()
          break
        }

        if (
          this.peakCounter.update(filteredHipAngleDeg >= GLUTE_BRIDGE_THRESHOLDS.PEAK_ENTER_DEG) >=
          GLUTE_BRIDGE_THRESHOLDS.PEAK_ENTER_FRAMES
        ) {
          this.phase = 'PEAK'
          phaseTransitions.push('PEAK')
          this.abortCounter.reset()
          this.peakCounter.reset()
          this.descendCounter.reset()
          snapshotSignal = pickHigherPrioritySnapshotSignal(
            snapshotSignal,
            this.aggregator.recordPrimaryAngle(filteredHipAngleDeg, timestampMs, true),
          )
        }
        break
      }

      case 'PEAK': {
        snapshotSignal = pickHigherPrioritySnapshotSignal(
          snapshotSignal,
          this.aggregator.recordPrimaryAngle(filteredHipAngleDeg, timestampMs, true),
        )

        const descendThreshold =
          this.aggregator.currentMaxPrimaryAngleDeg - GLUTE_BRIDGE_THRESHOLDS.DESCEND_DELTA_DEG
        if (
          this.descendCounter.update(filteredHipAngleDeg <= descendThreshold) >=
          GLUTE_BRIDGE_THRESHOLDS.DESCEND_ENTER_FRAMES
        ) {
          this.phase = 'DESCENDING'
          phaseTransitions.push('DESCENDING')
          this.descendCounter.reset()
          this.completeCounter.reset()
          this.reboundCounter.reset()
          this.reboundStartTs = null
          this.aggregator.recordResetHipAngle(filteredHipAngleDeg)

          const settledErrors: FormErrorCode[] = []
          if (
            this.aggregator.currentMaxPrimaryAngleDeg < GLUTE_BRIDGE_THRESHOLDS.EXTENSION_ERROR_DEG
          ) {
            settledErrors.push('GLUTE_BRIDGE_INCOMPLETE_EXTENSION')
          }
          const settled = this.aggregator.recordBottomSettlementErrors(settledErrors)
          newlyTriggeredErrors.push(...settled.newlyTriggered)
          snapshotSignal = pickHigherPrioritySnapshotSignal(snapshotSignal, settled.snapshotSignal)
        }
        break
      }

      case 'DESCENDING': {
        this.aggregator.recordResetHipAngle(filteredHipAngleDeg)

        const durationMet =
          timestampMs - this.aggregator.currentStartTimestampMs >=
          GLUTE_BRIDGE_THRESHOLDS.MIN_REP_DURATION_MS

        // Path A: Full reset back down to supine floor position (<= 132 deg for 3 frames)
        const resetMet =
          this.completeCounter.update(
            filteredHipAngleDeg <= GLUTE_BRIDGE_THRESHOLDS.COMPLETE_RESET_DEG,
          ) >= GLUTE_BRIDGE_THRESHOLDS.COMPLETE_RESET_FRAMES

        if (resetMet && durationMet) {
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
          this.reboundStartTs = null
          break
        }

        // Path B: Early rebound before full reset -> settle GLUTE_BRIDGE_INCOMPLETE_RESET,
        // complete current rep, and seamlessly enter ASCENDING for the next rep so rep count stays exact.
        const minResetHip = this.aggregator.currentMinResetHipAngleDeg
        const hasDescendedEnough =
          minResetHip > GLUTE_BRIDGE_THRESHOLDS.COMPLETE_RESET_DEG &&
          minResetHip <=
            this.aggregator.currentMaxPrimaryAngleDeg - GLUTE_BRIDGE_THRESHOLDS.REBOUND_MIN_DROP_DEG

        if (
          hasDescendedEnough &&
          filteredHipAngleDeg >= minResetHip + GLUTE_BRIDGE_THRESHOLDS.REBOUND_DELTA_DEG
        ) {
          if (this.reboundCounter.count === 0) {
            this.reboundStartTs = timestampMs
          }
          if (
            this.reboundCounter.update(true) >= GLUTE_BRIDGE_THRESHOLDS.REBOUND_FRAMES &&
            durationMet
          ) {
            const settled = this.aggregator.recordBottomSettlementErrors([
              'GLUTE_BRIDGE_INCOMPLETE_RESET',
            ])
            newlyTriggeredErrors.push(...settled.newlyTriggered)
            snapshotSignal = pickHigherPrioritySnapshotSignal(
              snapshotSignal,
              settled.snapshotSignal,
            )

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

            // Seamlessly begin next rep in ASCENDING phase
            this.phase = 'ASCENDING'
            phaseTransitions.push('REP_COMPLETE', 'ASCENDING')
            const nextStartTs = this.reboundStartTs ?? timestampMs
            this.resetTransitionCounters()
            this.reboundStartTs = null
            this.aggregator.beginRep(nextStartTs)
            this.aggregator.recordPrimaryAngle(filteredHipAngleDeg, timestampMs, false)
            if (filteredHipAngleDeg >= GLUTE_BRIDGE_THRESHOLDS.PEAK_ENTER_DEG) {
              this.peakCounter.update(true)
            }
          }
        } else {
          this.reboundCounter.reset()
          this.reboundStartTs = null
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
      exerciseCode: 'glute_bridge',
      timestampMs,
      phase: this.phase,
      phaseTransitions,
      repCount: this.aggregator.repCount,
      trackingLost: false,
      metrics: {
        primaryAngleDeg: filteredHipAngleDeg,
        rawPrimaryAngleDeg: rawHipAngleDeg,
        secondaryAngleDeg: kneeResult.angleDeg,
        tertiaryMetricValue: null,
        rawHipAngleDeg,
        filteredHipAngleDeg,
        kneeAngleDeg: kneeResult.angleDeg,
        activeSide: hipResult.activeSide,
      },
      activeErrors,
      newlyTriggeredErrors,
      highlightSegments: collectHighlightSegments(activeErrors),
      snapshotSignal,
      completedRep,
    }
  }

  private resetTransitionCounters(): void {
    this.liftStartCounter.reset()
    this.abortCounter.reset()
    this.peakCounter.reset()
    this.descendCounter.reset()
    this.completeCounter.reset()
    this.reboundCounter.reset()
  }
}
