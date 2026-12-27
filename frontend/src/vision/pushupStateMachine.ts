// Pure TypeScript Pushup biomechanical state machine & form error detector.
// Strictly aligned with docs/04-core-implementation.md §1.3, §1.4 & AC-06-2.

import {
  ConsecutiveFrameCounter,
  Median3Filter,
  TRACKING_LOST_RESET_MS,
  computeBodyLineAngle,
  computeElbowAngle,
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
  PushupFrameMetrics,
  RepCompletedEvent,
  SessionMetricsSummary,
  SnapshotSignal,
} from './types'

export const PUSHUP_THRESHOLDS = {
  DESCEND_ENTER_DEG: 150,
  DESCEND_ENTER_FRAMES: 3,
  DESCEND_ABORT_DEG: 158,
  DESCEND_ABORT_FRAMES: 3,
  BOTTOM_ENTER_DEG: 130,
  BOTTOM_ENTER_FRAMES: 2,
  ASCEND_DELTA_DEG: 12,
  ASCEND_ENTER_FRAMES: 2,
  COMPLETE_EXIT_DEG: 155,
  COMPLETE_EXIT_FRAMES: 3,
  MIN_REP_DURATION_MS: 400,
  DEPTH_ERROR_DEG: 100,
  BODY_LINE_ERROR_DEG: 160,
  BODY_LINE_ERROR_FRAMES: 3,
  FAST_ECCENTRIC_MS: 400,
} as const

export interface PushupStateMachineOptions {
  maxSnapshotsPerSession?: number
}

export class PushupStateMachine implements ExerciseStateMachine<PushupFrameMetrics> {
  readonly exerciseCode = 'pushup' as const
  private phase: ExercisePhase = 'IDLE'
  private readonly elbowFilter = new Median3Filter()
  private readonly aggregator: RepMetricsAggregator

  private readonly descendCounter = new ConsecutiveFrameCounter()
  private readonly abortCounter = new ConsecutiveFrameCounter()
  private readonly bottomCounter = new ConsecutiveFrameCounter()
  private readonly ascendCounter = new ConsecutiveFrameCounter()
  private readonly completeCounter = new ConsecutiveFrameCounter()

  private readonly bodyLineErrorCounter = new ConsecutiveFrameCounter()
  private bodyLineStreakMinDeg = 180

  private pendingStartTs: number | null = null
  private pendingMinElbowDeg = 180
  private pendingBottomTs = 0
  private trackingLostSinceMs: number | null = null

  constructor(options: PushupStateMachineOptions = {}) {
    this.aggregator = new RepMetricsAggregator({
      exerciseCode: 'pushup',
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
  ): ExerciseFrameOutput<PushupFrameMetrics> {
    const elbowResult = computeElbowAngle(landmarks)
    const bodyLineResult = computeBodyLineAngle(landmarks)
    const bodyLineAngleDeg = bodyLineResult.angleDeg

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
        exerciseCode: 'pushup',
        timestampMs,
        phase: this.phase,
        phaseTransitions,
        repCount: this.aggregator.repCount,
        trackingLost: true,
        metrics: {
          primaryAngleDeg: this.elbowFilter.current(),
          rawPrimaryAngleDeg: null,
          secondaryAngleDeg: bodyLineAngleDeg,
          tertiaryMetricValue: null,
          rawElbowAngleDeg: null,
          filteredElbowAngleDeg: this.elbowFilter.current(),
          bodyLineAngleDeg,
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
        if (filteredElbowAngleDeg < PUSHUP_THRESHOLDS.DESCEND_ENTER_DEG) {
          if (this.descendCounter.count === 0) {
            this.pendingStartTs = timestampMs
            this.pendingMinElbowDeg = filteredElbowAngleDeg
            this.pendingBottomTs = timestampMs
          } else if (filteredElbowAngleDeg < this.pendingMinElbowDeg) {
            this.pendingMinElbowDeg = filteredElbowAngleDeg
            this.pendingBottomTs = timestampMs
          }

          if (this.descendCounter.update(true) >= PUSHUP_THRESHOLDS.DESCEND_ENTER_FRAMES) {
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

            if (filteredElbowAngleDeg <= PUSHUP_THRESHOLDS.BOTTOM_ENTER_DEG) {
              this.bottomCounter.update(true)
            }

            snapshotSignal = this.evaluateRealtimeErrors(
              bodyLineAngleDeg,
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
          this.aggregator.recordPrimaryAngle(filteredElbowAngleDeg, timestampMs, false),
        )

        if (
          this.abortCounter.update(filteredElbowAngleDeg >= PUSHUP_THRESHOLDS.DESCEND_ABORT_DEG) >=
          PUSHUP_THRESHOLDS.DESCEND_ABORT_FRAMES
        ) {
          this.phase = 'IDLE'
          phaseTransitions.push('IDLE')
          this.aggregator.abortRep()
          this.resetTransitionCounters()
          this.resetErrorStreaks()
          break
        }

        if (
          this.bottomCounter.update(filteredElbowAngleDeg <= PUSHUP_THRESHOLDS.BOTTOM_ENTER_DEG) >=
          PUSHUP_THRESHOLDS.BOTTOM_ENTER_FRAMES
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
          bodyLineAngleDeg,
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
          bodyLineAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const ascendThreshold =
          this.aggregator.currentMinPrimaryAngleDeg + PUSHUP_THRESHOLDS.ASCEND_DELTA_DEG
        if (
          this.ascendCounter.update(filteredElbowAngleDeg >= ascendThreshold) >=
          PUSHUP_THRESHOLDS.ASCEND_ENTER_FRAMES
        ) {
          this.phase = 'ASCENDING'
          phaseTransitions.push('ASCENDING')
          this.ascendCounter.reset()
          this.completeCounter.reset()

          const eccentricMs = this.aggregator.lockEccentricDuration()
          const settledErrors: FormErrorCode[] = []
          if (this.aggregator.currentMinPrimaryAngleDeg > PUSHUP_THRESHOLDS.DEPTH_ERROR_DEG) {
            settledErrors.push('PUSHUP_INSUFFICIENT_DEPTH')
          }
          if (eccentricMs < PUSHUP_THRESHOLDS.FAST_ECCENTRIC_MS) {
            settledErrors.push('PUSHUP_FAST_ECCENTRIC')
          }

          const settled = this.aggregator.recordBottomSettlementErrors(settledErrors)
          newlyTriggeredErrors.push(...settled.newlyTriggered)
          snapshotSignal = pickHigherPrioritySnapshotSignal(snapshotSignal, settled.snapshotSignal)
        }
        break
      }

      case 'ASCENDING': {
        snapshotSignal = this.evaluateRealtimeErrors(
          bodyLineAngleDeg,
          newlyTriggeredErrors,
          snapshotSignal,
        )

        const exitMet =
          this.completeCounter.update(
            filteredElbowAngleDeg >= PUSHUP_THRESHOLDS.COMPLETE_EXIT_DEG,
          ) >= PUSHUP_THRESHOLDS.COMPLETE_EXIT_FRAMES
        const durationMet =
          timestampMs - this.aggregator.currentStartTimestampMs >=
          PUSHUP_THRESHOLDS.MIN_REP_DURATION_MS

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
      exerciseCode: 'pushup',
      timestampMs,
      phase: this.phase,
      phaseTransitions,
      repCount: this.aggregator.repCount,
      trackingLost: false,
      metrics: {
        primaryAngleDeg: filteredElbowAngleDeg,
        rawPrimaryAngleDeg: rawElbowAngleDeg,
        secondaryAngleDeg: bodyLineAngleDeg,
        tertiaryMetricValue: null,
        rawElbowAngleDeg,
        filteredElbowAngleDeg,
        bodyLineAngleDeg,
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
    bodyLineAngleDeg: number | null,
    newlyTriggeredErrors: FormErrorCode[],
    currentSignal: SnapshotSignal,
  ): SnapshotSignal {
    let signal = currentSignal

    // PUSHUP_HIP_SAG_OR_PIKE: bodyLineAngle < 160 deg for 3 consecutive frames
    if (bodyLineAngleDeg !== null) {
      if (bodyLineAngleDeg < PUSHUP_THRESHOLDS.BODY_LINE_ERROR_DEG) {
        if (bodyLineAngleDeg < this.bodyLineStreakMinDeg) {
          this.bodyLineStreakMinDeg = bodyLineAngleDeg
        }
        if (
          this.bodyLineErrorCounter.update(true) >= PUSHUP_THRESHOLDS.BODY_LINE_ERROR_FRAMES
        ) {
          const severity = PUSHUP_THRESHOLDS.BODY_LINE_ERROR_DEG - this.bodyLineStreakMinDeg
          const res = this.aggregator.recordRealtimeError(
            'PUSHUP_HIP_SAG_OR_PIKE',
            this.bodyLineStreakMinDeg,
            severity,
          )
          if (res.isNewError) {
            newlyTriggeredErrors.push('PUSHUP_HIP_SAG_OR_PIKE')
          }
          signal = pickHigherPrioritySnapshotSignal(signal, res.snapshotSignal)
        }
      } else {
        this.bodyLineErrorCounter.reset()
        this.bodyLineStreakMinDeg = 180
        this.aggregator.recordSafeBodyLineAngle(bodyLineAngleDeg)
      }
    } else {
      this.bodyLineErrorCounter.reset()
      this.bodyLineStreakMinDeg = 180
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
    this.bodyLineErrorCounter.reset()
    this.bodyLineStreakMinDeg = 180
  }
}
