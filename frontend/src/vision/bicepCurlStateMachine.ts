// Pure TypeScript Bicep Curl biomechanical state machine & form error detector.
// Strictly aligned with docs/04-core-implementation.md §1.3.1, §1.4 & AC-06-3.

import {
  ConsecutiveFrameCounter,
  Median3Filter,
  TRACKING_LOST_RESET_MS,
  computeElbowAngle,
  computeTrunkLeanAngle,
  computeUpperArmDriftAngle,
} from './geometry'
import {
  RepMetricsAggregator,
  collectHighlightSegments,
  createNoSnapshotSignal,
  pickHigherPrioritySnapshotSignal,
} from './repAggregator'
import type {
  BicepCurlFrameMetrics,
  ExerciseFrameOutput,
  ExercisePhase,
  ExerciseStateMachine,
  ExerciseStateMachineOptions,
  FormErrorCode,
  NormalizedLandmark,
  RepCompletedEvent,
  SessionMetricsSummary,
  SnapshotSignal,
} from './types'

export const BICEP_CURL_THRESHOLDS = {
  CURL_ENTER_DEG: 145,
  CURL_ENTER_FRAMES: 3,
  CURL_ABORT_DEG: 155,
  CURL_ABORT_FRAMES: 3,
  PEAK_ENTER_DEG: 105,
  PEAK_ENTER_FRAMES: 2,
  LOWER_DELTA_DEG: 12,
  LOWER_ENTER_FRAMES: 2,
  COMPLETE_EXIT_DEG: 150,
  COMPLETE_EXIT_FRAMES: 3,
  MIN_REP_DURATION_MS: 500,
  RANGE_ERROR_DEG: 60,
  ELBOW_DRIFT_ERROR_DEG: 30,
  TRUNK_SWAY_ERROR_DEG: 20,
  SWING_ERROR_FRAMES: 3,
} as const

export class BicepCurlStateMachine implements ExerciseStateMachine<BicepCurlFrameMetrics> {
  readonly exerciseCode = 'bicep_curl' as const
  private phase: ExercisePhase = 'IDLE'
  private readonly elbowFilter = new Median3Filter()
  private readonly aggregator: RepMetricsAggregator

  private readonly curlStartCounter = new ConsecutiveFrameCounter()
  private readonly abortCounter = new ConsecutiveFrameCounter()
  private readonly bottomCounter = new ConsecutiveFrameCounter()
  private readonly ascendCounter = new ConsecutiveFrameCounter()
  private readonly completeCounter = new ConsecutiveFrameCounter()

  private readonly swingErrorCounter = new ConsecutiveFrameCounter()
  private swingStreakMaxDriftDeg = 0
  private swingStreakMaxTrunkDeg = 0

  private pendingStartTs: number | null = null
  private pendingMinElbowDeg = 180
  private pendingBottomTs = 0
  private trackingLostSinceMs: number | null = null

  constructor(options: ExerciseStateMachineOptions = {}) {
    this.aggregator = new RepMetricsAggregator({
      exerciseCode: 'bicep_curl',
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
    this.elbowFilter.reset()
    this.aggregator.reset()
    this.resetTransitionCounters()
    this.resetErrorStreaks()
    this.pendingStartTs = null
    this.pendingMinElbowDeg = 180
    this.pendingBottomTs = 0
    this.trackingLostSinceMs = null
  }

  processFrame(
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
  ): ExerciseFrameOutput<BicepCurlFrameMetrics> {
    const elbowResult = computeElbowAngle(landmarks)
    const elbowDriftAngleDeg = computeUpperArmDriftAngle(landmarks)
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
        exerciseCode: 'bicep_curl',
        timestampMs,
        phase: this.phase,
        phaseTransitions,
        repCount: this.aggregator.repCount,
        trackingLost: true,
        metrics: {
          primaryAngleDeg: this.elbowFilter.current(),
          rawPrimaryAngleDeg: null,
          secondaryAngleDeg: elbowDriftAngleDeg,
          tertiaryMetricValue: trunkLeanAngleDeg,
          rawElbowAngleDeg: null,
          filteredElbowAngleDeg: this.elbowFilter.current(),
          elbowDriftAngleDeg,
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
        if (filteredElbowAngleDeg < BICEP_CURL_THRESHOLDS.CURL_ENTER_DEG) {
          if (this.curlStartCounter.count === 0) {
            this.pendingStartTs = timestampMs
            this.pendingMinElbowDeg = filteredElbowAngleDeg
            this.pendingBottomTs = timestampMs
          } else if (filteredElbowAngleDeg < this.pendingMinElbowDeg) {
            this.pendingMinElbowDeg = filteredElbowAngleDeg
            this.pendingBottomTs = timestampMs
          }

          if (this.curlStartCounter.update(true) >= BICEP_CURL_THRESHOLDS.CURL_ENTER_FRAMES) {
            this.phase = 'DESCENDING'
            phaseTransitions.push('DESCENDING')
            this.aggregator.beginRep(this.pendingStartTs ?? timestampMs)
            snapshotSignal = pickHigherPrioritySnapshotSignal(
              snapshotSignal,
              this.aggregator.recordPrimaryAngle(
                this.pendingMinElbowDeg,
                this.pendingBottomTs,
                false,
              ),
            )
            this.resetTransitionCounters()
            this.resetErrorStreaks()
            this.pendingStartTs = null

            if (filteredElbowAngleDeg <= BICEP_CURL_THRESHOLDS.PEAK_ENTER_DEG) {
              this.bottomCounter.update(true)
            }

            snapshotSignal = this.evaluateRealtimeErrors(
              elbowDriftAngleDeg,
              trunkLeanAngleDeg,
              newlyTriggeredErrors,
              snapshotSignal,
            )
          }
        } else {
          this.curlStartCounter.reset()
          this.pendingStartTs = null
        }
        break
      }

      case 'DESCENDING': {
        snapshotSignal = pickHigherPrioritySnapshotSignal(
          snapshotSignal,
          this.aggregator.recordPrimaryAngle(filteredElbowAngleDeg, timestampMs, false),
        )

        if (
          this.abortCounter.update(filteredElbowAngleDeg >= BICEP_CURL_THRESHOLDS.CURL_ABORT_DEG) >=
          BICEP_CURL_THRESHOLDS.CURL_ABORT_FRAMES
        ) {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
          this.resetTransitionCounters()
          this.resetErrorStreaks()
          break
        }

        if (
          this.bottomCounter.update(filteredElbowAngleDeg <= BICEP_CURL_THRESHOLDS.PEAK_ENTER_DEG) >=
          BICEP_CURL_THRESHOLDS.PEAK_ENTER_FRAMES
        ) {
          this.phase = 'BOTTOM'
          phaseTransitions.push('BOTTOM')
          this.abortCounter.reset()
          this.bottomCounter.reset()
          this.ascendCounter.reset()
          snapshotSignal = pickHigherPrioritySnapshotSignal(
            snapshotSignal,
            this.aggregator.recordPrimaryAngle(filteredElbowAngleDeg, timestampMs, true),
          )
        }

        snapshotSignal = this.evaluateRealtimeErrors(
          elbowDriftAngleDeg,
          trunkLeanAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )
        break
      }

      case 'BOTTOM': {
        snapshotSignal = pickHigherPrioritySnapshotSignal(
          snapshotSignal,
          this.aggregator.recordPrimaryAngle(filteredElbowAngleDeg, timestampMs, true),
        )

        snapshotSignal = this.evaluateRealtimeErrors(
          elbowDriftAngleDeg,
          trunkLeanAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const lowerThreshold =
          this.aggregator.currentMinPrimaryAngleDeg + BICEP_CURL_THRESHOLDS.LOWER_DELTA_DEG
        if (
          this.ascendCounter.update(filteredElbowAngleDeg >= lowerThreshold) >=
          BICEP_CURL_THRESHOLDS.LOWER_ENTER_FRAMES
        ) {
          this.phase = 'ASCENDING'
          phaseTransitions.push('ASCENDING')
          this.ascendCounter.reset()
          this.completeCounter.reset()

          const settledErrors: FormErrorCode[] = []
          if (this.aggregator.currentMinPrimaryAngleDeg > BICEP_CURL_THRESHOLDS.RANGE_ERROR_DEG) {
            settledErrors.push('BICEP_CURL_INSUFFICIENT_RANGE')
          }
          const settled = this.aggregator.recordBottomSettlementErrors(settledErrors)
          newlyTriggeredErrors.push(...settled.newlyTriggered)
          snapshotSignal = pickHigherPrioritySnapshotSignal(snapshotSignal, settled.snapshotSignal)
        }
        break
      }

      case 'ASCENDING': {
        snapshotSignal = this.evaluateRealtimeErrors(
          elbowDriftAngleDeg,
          trunkLeanAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const exitMet =
          this.completeCounter.update(
            filteredElbowAngleDeg >= BICEP_CURL_THRESHOLDS.COMPLETE_EXIT_DEG,
          ) >= BICEP_CURL_THRESHOLDS.COMPLETE_EXIT_FRAMES
        const durationMet =
          timestampMs - this.aggregator.currentStartTimestampMs >=
          BICEP_CURL_THRESHOLDS.MIN_REP_DURATION_MS

        if (exitMet && durationMet) {
          // For bicep curl, eccentric lowering phase is from peak flexion (bottomTs) to full extension
          const eccentricMs = Math.max(0, Math.round(timestampMs - this.aggregator.currentBottomTimestampMs))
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
      exerciseCode: 'bicep_curl',
      timestampMs,
      phase: this.phase,
      phaseTransitions,
      repCount: this.aggregator.repCount,
      trackingLost: false,
      metrics: {
        primaryAngleDeg: filteredElbowAngleDeg,
        rawPrimaryAngleDeg: rawElbowAngleDeg,
        secondaryAngleDeg: elbowDriftAngleDeg,
        tertiaryMetricValue: trunkLeanAngleDeg,
        rawElbowAngleDeg,
        filteredElbowAngleDeg,
        elbowDriftAngleDeg,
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
    elbowDriftAngleDeg: number | null,
    trunkLeanAngleDeg: number | null,
    newlyTriggeredErrors: FormErrorCode[],
    currentSignal: SnapshotSignal,
  ): SnapshotSignal {
    let signal = currentSignal

    const driftExceeded =
      elbowDriftAngleDeg !== null &&
      elbowDriftAngleDeg > BICEP_CURL_THRESHOLDS.ELBOW_DRIFT_ERROR_DEG
    const trunkExceeded =
      trunkLeanAngleDeg !== null && trunkLeanAngleDeg > BICEP_CURL_THRESHOLDS.TRUNK_SWAY_ERROR_DEG

    if (driftExceeded || trunkExceeded) {
      if (elbowDriftAngleDeg !== null && elbowDriftAngleDeg > this.swingStreakMaxDriftDeg) {
        this.swingStreakMaxDriftDeg = elbowDriftAngleDeg
      }
      if (trunkLeanAngleDeg !== null && trunkLeanAngleDeg > this.swingStreakMaxTrunkDeg) {
        this.swingStreakMaxTrunkDeg = trunkLeanAngleDeg
      }

      if (this.swingErrorCounter.update(true) >= BICEP_CURL_THRESHOLDS.SWING_ERROR_FRAMES) {
        if (this.swingStreakMaxTrunkDeg > 0) {
          this.aggregator.recordSafeTrunkLean(this.swingStreakMaxTrunkDeg)
        }
        const driftSeverity = Math.max(
          0,
          this.swingStreakMaxDriftDeg - BICEP_CURL_THRESHOLDS.ELBOW_DRIFT_ERROR_DEG,
        )
        const trunkSeverity = Math.max(
          0,
          this.swingStreakMaxTrunkDeg - BICEP_CURL_THRESHOLDS.TRUNK_SWAY_ERROR_DEG,
        )
        const severity = Math.max(driftSeverity, trunkSeverity)
        const res = this.aggregator.recordRealtimeError(
          'BICEP_CURL_ELBOW_SWING',
          this.swingStreakMaxDriftDeg,
          severity,
        )
        if (res.isNewError) {
          newlyTriggeredErrors.push('BICEP_CURL_ELBOW_SWING')
        }
        signal = pickHigherPrioritySnapshotSignal(signal, res.snapshotSignal)
      }
    } else {
      this.swingErrorCounter.reset()
      this.swingStreakMaxDriftDeg = 0
      this.swingStreakMaxTrunkDeg = 0
      if (elbowDriftAngleDeg !== null) {
        this.aggregator.recordSafeElbowDrift(elbowDriftAngleDeg)
      }
      if (trunkLeanAngleDeg !== null) {
        this.aggregator.recordSafeTrunkLean(trunkLeanAngleDeg)
      }
    }

    return signal
  }

  private resetTransitionCounters(): void {
    this.curlStartCounter.reset()
    this.abortCounter.reset()
    this.bottomCounter.reset()
    this.ascendCounter.reset()
    this.completeCounter.reset()
  }

  private resetErrorStreaks(): void {
    this.swingErrorCounter.reset()
    this.swingStreakMaxDriftDeg = 0
    this.swingStreakMaxTrunkDeg = 0
  }
}
