// Pure TypeScript Rep metrics aggregator and snapshot signal controller.
// Strictly aligned with docs/04-core-implementation.md §1.2-1.4 & §4.1.

import { roundTo } from './geometry'
import {
  buildPushupAngleDeviations,
  buildSquatAngleDeviations,
  computePushupRepScore,
  computeSquatRepScore,
} from './scoring'
import {
  FORM_ERROR_METADATA,
  MAX_SNAPSHOTS_PER_SESSION,
  type AngleDeviation,
  type FormErrorCode,
  type RepCompletedEvent,
  type RepMetricInputPayload,
  type SessionMetricsSummary,
  type SkeletonSegment,
  type SnapshotSignal,
  type SnapshotTriggerAction,
  type VisionExerciseCode,
} from './types'

const CANONICAL_ERROR_ORDER: readonly FormErrorCode[] = [
  'SQUAT_INSUFFICIENT_DEPTH',
  'SQUAT_EXCESSIVE_LEAN',
  'SQUAT_KNEE_VALGUS',
  'PUSHUP_INSUFFICIENT_DEPTH',
  'PUSHUP_HIP_SAG_OR_PIKE',
  'PUSHUP_FAST_ECCENTRIC',
]

const SNAPSHOT_ACTION_PRIORITY: Readonly<Record<SnapshotTriggerAction, number>> = {
  none: 0,
  capture_bottom_candidate: 1,
  promote_bottom_candidate: 2,
  capture_error_worst_frame: 3,
  commit_rep_snapshot: 4,
}

export function createNoSnapshotSignal(remainingQuota: number): SnapshotSignal {
  return {
    shouldCapture: false,
    action: 'none',
    reasonErrorCode: null,
    severityScore: 0,
    repIndex: null,
    remainingQuota,
  }
}

export function pickHigherPrioritySnapshotSignal(
  current: SnapshotSignal,
  candidate: SnapshotSignal,
): SnapshotSignal {
  if (SNAPSHOT_ACTION_PRIORITY[candidate.action] > SNAPSHOT_ACTION_PRIORITY[current.action]) {
    return candidate
  }
  return current
}

export function collectHighlightSegments(errorCodes: readonly FormErrorCode[]): SkeletonSegment[] {
  const seen = new Set<string>()
  const segments: SkeletonSegment[] = []
  for (const code of errorCodes) {
    const meta = FORM_ERROR_METADATA[code]
    for (const seg of meta.highlightSegments) {
      const key = `${seg[0]}-${seg[1]}`
      if (!seen.has(key)) {
        seen.add(key)
        segments.push(seg)
      }
    }
  }
  return segments
}

export function toRepMetricInputPayload(
  rep: RepCompletedEvent,
  snapshotDataUrl: string | null = null,
): RepMetricInputPayload {
  return {
    rep_index: rep.repIndex,
    quality_score: rep.qualityScore,
    duration_ms: rep.durationMs,
    eccentric_ms: rep.eccentricMs,
    min_primary_angle_deg: rep.minPrimaryAngleDeg,
    max_trunk_lean_deg: rep.maxTrunkLeanDeg,
    min_body_line_angle_deg: rep.minBodyLineAngleDeg,
    min_knee_ankle_ratio: rep.minKneeAnkleRatio,
    error_codes: [...rep.errorCodes],
    angle_deviations: rep.angleDeviations.map((d) => ({ ...d })),
    snapshot_data_url: snapshotDataUrl,
  }
}

export interface RepMetricsAggregatorOptions {
  exerciseCode: VisionExerciseCode
  maxSnapshotsPerSession?: number
}

/**
 * Tracks per-rep biomechanical extremes, error flags, quality score,
 * and deterministic worst-frame snapshot capture signals (quota <= 5 per session).
 */
export class RepMetricsAggregator {
  private readonly exerciseCode: VisionExerciseCode
  private readonly maxSnapshotsPerSession: number

  private active = false
  private startTimestampMs = 0
  private bottomTimestampMs = 0
  private lockedEccentricMs: number | null = null

  private minPrimaryAngleDeg = 180
  private maxTrunkLeanDeg = 0
  private minBodyLineAngleDeg = 180
  private minKneeAnkleRatio: number | null = null

  private readonly activeErrors = new Set<FormErrorCode>()

  // Per-rep worst-frame snapshot tracking (docs/04-core-implementation.md §4.1)
  private hasRealtimeErrorSnapshot = false
  private worstRealtimeSeverity = -1
  private worstRealtimeErrorCode: FormErrorCode | null = null
  private hasBottomCandidate = false
  private promotedBottomErrorCode: FormErrorCode | null = null

  // Session-level accumulation
  private readonly completedReps: RepCompletedEvent[] = []
  private readonly errorCounts: Partial<Record<FormErrorCode, number>> = {}
  private committedSnapshotCount = 0

  constructor(options: RepMetricsAggregatorOptions) {
    this.exerciseCode = options.exerciseCode
    this.maxSnapshotsPerSession = options.maxSnapshotsPerSession ?? MAX_SNAPSHOTS_PER_SESSION
  }

  get repCount(): number {
    return this.completedReps.length
  }

  get isRepActive(): boolean {
    return this.active
  }

  get currentStartTimestampMs(): number {
    return this.startTimestampMs
  }

  get currentBottomTimestampMs(): number {
    return this.bottomTimestampMs
  }

  get currentMinPrimaryAngleDeg(): number {
    return this.minPrimaryAngleDeg
  }

  get remainingSnapshotQuota(): number {
    return Math.max(0, this.maxSnapshotsPerSession - this.committedSnapshotCount)
  }

  getActiveErrorCodes(): FormErrorCode[] {
    return CANONICAL_ERROR_ORDER.filter((code) => this.activeErrors.has(code))
  }

  beginRep(startTimestampMs: number): void {
    this.active = true
    this.startTimestampMs = startTimestampMs
    this.bottomTimestampMs = startTimestampMs
    this.lockedEccentricMs = null

    this.minPrimaryAngleDeg = 180
    this.maxTrunkLeanDeg = 0
    this.minBodyLineAngleDeg = 180
    this.minKneeAnkleRatio = null

    this.activeErrors.clear()
    this.hasRealtimeErrorSnapshot = false
    this.worstRealtimeSeverity = -1
    this.worstRealtimeErrorCode = null
    this.hasBottomCandidate = false
    this.promotedBottomErrorCode = null
  }

  abortRep(): void {
    this.active = false
    this.lockedEccentricMs = null
    this.activeErrors.clear()
    this.hasRealtimeErrorSnapshot = false
    this.worstRealtimeSeverity = -1
    this.worstRealtimeErrorCode = null
    this.hasBottomCandidate = false
    this.promotedBottomErrorCode = null
  }

  /**
   * Updates minimum primary joint angle (knee for squat, elbow for pushup) and its timestamp.
   * Uses strict `<` so an isometric hold at the valley preserves the earliest bottom arrival time.
   */
  recordPrimaryAngle(
    angleDeg: number,
    timestampMs: number,
    inBottomPhase: boolean,
  ): SnapshotSignal {
    if (!this.active) {
      return createNoSnapshotSignal(this.remainingSnapshotQuota)
    }

    const improvedMinimum = angleDeg < this.minPrimaryAngleDeg
    if (improvedMinimum) {
      this.minPrimaryAngleDeg = angleDeg
      this.bottomTimestampMs = timestampMs
    }

    const shouldRefreshBottomCache =
      (inBottomPhase && (!this.hasBottomCandidate || improvedMinimum)) ||
      (!inBottomPhase && improvedMinimum)

    if (
      shouldRefreshBottomCache &&
      !this.hasRealtimeErrorSnapshot &&
      this.remainingSnapshotQuota > 0
    ) {
      this.hasBottomCandidate = true
      return {
        shouldCapture: true,
        action: 'capture_bottom_candidate',
        reasonErrorCode: null,
        severityScore: 0,
        repIndex: null,
        remainingQuota: this.remainingSnapshotQuota,
      }
    }

    return createNoSnapshotSignal(this.remainingSnapshotQuota)
  }

  recordSafeTrunkLean(trunkLeanDeg: number): void {
    if (!this.active) return
    if (trunkLeanDeg > this.maxTrunkLeanDeg) {
      this.maxTrunkLeanDeg = trunkLeanDeg
    }
  }

  recordSafeKneeAnkleRatio(ratio: number): void {
    if (!this.active) return
    if (this.minKneeAnkleRatio === null || ratio < this.minKneeAnkleRatio) {
      this.minKneeAnkleRatio = ratio
    }
  }

  recordSafeBodyLineAngle(bodyLineDeg: number): void {
    if (!this.active) return
    if (bodyLineDeg < this.minBodyLineAngleDeg) {
      this.minBodyLineAngleDeg = bodyLineDeg
    }
  }

  /**
   * Records a confirmed real-time process error (after 3-frame debounce) and decides
   * whether the browser adapter should capture/overwrite the rep's worst-frame snapshot.
   */
  recordRealtimeError(
    errorCode: FormErrorCode,
    extremeValue: number,
    severityScore: number,
  ): { isNewError: boolean; snapshotSignal: SnapshotSignal } {
    if (!this.active) {
      return {
        isNewError: false,
        snapshotSignal: createNoSnapshotSignal(this.remainingSnapshotQuota),
      }
    }

    const isNewError = !this.activeErrors.has(errorCode)
    this.activeErrors.add(errorCode)

    if (errorCode === 'SQUAT_EXCESSIVE_LEAN') {
      if (extremeValue > this.maxTrunkLeanDeg) {
        this.maxTrunkLeanDeg = extremeValue
      }
    } else if (errorCode === 'SQUAT_KNEE_VALGUS') {
      if (this.minKneeAnkleRatio === null || extremeValue < this.minKneeAnkleRatio) {
        this.minKneeAnkleRatio = extremeValue
      }
    } else if (errorCode === 'PUSHUP_HIP_SAG_OR_PIKE') {
      if (extremeValue < this.minBodyLineAngleDeg) {
        this.minBodyLineAngleDeg = extremeValue
      }
    }

    const quota = this.remainingSnapshotQuota
    if (quota > 0 && (!this.hasRealtimeErrorSnapshot || severityScore > this.worstRealtimeSeverity)) {
      this.hasRealtimeErrorSnapshot = true
      this.worstRealtimeSeverity = severityScore
      this.worstRealtimeErrorCode = errorCode
      return {
        isNewError,
        snapshotSignal: {
          shouldCapture: true,
          action: 'capture_error_worst_frame',
          reasonErrorCode: errorCode,
          severityScore: roundTo(severityScore, 2),
          repIndex: null,
          remainingQuota: quota,
        },
      }
    }

    return {
      isNewError,
      snapshotSignal: createNoSnapshotSignal(quota),
    }
  }

  lockEccentricDuration(): number {
    if (!this.active) return 0
    const eccentricMs = Math.max(0, Math.round(this.bottomTimestampMs - this.startTimestampMs))
    this.lockedEccentricMs = eccentricMs
    return eccentricMs
  }

  /**
   * Records errors settled at BOTTOM -> ASCENDING transition (insufficient depth / fast eccentric).
   * Promotes the cached bottom frame if no real-time error snapshot exists yet and quota allows.
   */
  recordBottomSettlementErrors(errorCodes: readonly FormErrorCode[]): {
    newlyTriggered: FormErrorCode[]
    snapshotSignal: SnapshotSignal
  } {
    if (!this.active || errorCodes.length === 0) {
      return {
        newlyTriggered: [],
        snapshotSignal: createNoSnapshotSignal(this.remainingSnapshotQuota),
      }
    }

    const newlyTriggered: FormErrorCode[] = []
    for (const code of errorCodes) {
      if (!this.activeErrors.has(code)) {
        this.activeErrors.add(code)
        newlyTriggered.push(code)
      }
    }

    const quota = this.remainingSnapshotQuota
    const primaryError = errorCodes[0] ?? null
    if (
      primaryError !== null &&
      !this.hasRealtimeErrorSnapshot &&
      this.hasBottomCandidate &&
      quota > 0
    ) {
      this.promotedBottomErrorCode = primaryError
      return {
        newlyTriggered,
        snapshotSignal: {
          shouldCapture: true,
          action: 'promote_bottom_candidate',
          reasonErrorCode: primaryError,
          severityScore: 1,
          repIndex: null,
          remainingQuota: quota,
        },
      }
    }

    return {
      newlyTriggered,
      snapshotSignal: createNoSnapshotSignal(quota),
    }
  }

  completeRep(endTimestampMs: number): { rep: RepCompletedEvent; snapshotSignal: SnapshotSignal } {
    const repIndex = this.completedReps.length + 1
    const durationMs = Math.max(1, Math.round(endTimestampMs - this.startTimestampMs))
    const eccentricMs =
      this.lockedEccentricMs ??
      Math.max(0, Math.round(this.bottomTimestampMs - this.startTimestampMs))
    const errorCodes = this.getActiveErrorCodes()
    const minPrimaryAngleDeg = roundTo(this.minPrimaryAngleDeg, 1)

    let qualityScore: number
    let angleDeviations: AngleDeviation[]
    let maxTrunkLeanDeg: number | null = null
    let minBodyLineAngleDeg: number | null = null
    let minKneeAnkleRatio: number | null = null

    if (this.exerciseCode === 'squat') {
      maxTrunkLeanDeg = roundTo(this.maxTrunkLeanDeg, 1)
      minKneeAnkleRatio =
        this.minKneeAnkleRatio !== null ? roundTo(this.minKneeAnkleRatio, 2) : null

      const scoringInput = {
        minKneeAngleDeg: this.minPrimaryAngleDeg,
        maxTrunkLeanDeg: this.maxTrunkLeanDeg,
        minKneeAnkleRatio: this.minKneeAnkleRatio,
        errorCodes,
      }
      qualityScore = computeSquatRepScore(scoringInput)
      angleDeviations = buildSquatAngleDeviations(scoringInput)
    } else {
      minBodyLineAngleDeg = roundTo(this.minBodyLineAngleDeg, 1)

      const scoringInput = {
        minElbowAngleDeg: this.minPrimaryAngleDeg,
        minBodyLineAngleDeg: this.minBodyLineAngleDeg,
        eccentricMs,
        errorCodes,
      }
      qualityScore = computePushupRepScore(scoringInput)
      angleDeviations = buildPushupAngleDeviations(scoringInput)
    }

    const isAnomalous = errorCodes.length > 0
    const shouldCaptureSnapshot = isAnomalous && this.remainingSnapshotQuota > 0
    const snapshotErrorCode = shouldCaptureSnapshot
      ? (this.worstRealtimeErrorCode ?? this.promotedBottomErrorCode ?? errorCodes[0] ?? null)
      : null

    let snapshotSignal: SnapshotSignal
    if (shouldCaptureSnapshot) {
      this.committedSnapshotCount += 1
      snapshotSignal = {
        shouldCapture: true,
        action: 'commit_rep_snapshot',
        reasonErrorCode: snapshotErrorCode,
        severityScore: Math.max(0, roundTo(this.worstRealtimeSeverity, 2)),
        repIndex,
        remainingQuota: this.remainingSnapshotQuota,
      }
    } else {
      snapshotSignal = createNoSnapshotSignal(this.remainingSnapshotQuota)
    }

    const rep: RepCompletedEvent = {
      repIndex,
      exerciseCode: this.exerciseCode,
      startTimestampMs: this.startTimestampMs,
      bottomTimestampMs: this.bottomTimestampMs,
      endTimestampMs,
      durationMs,
      eccentricMs,
      minPrimaryAngleDeg,
      maxTrunkLeanDeg,
      minBodyLineAngleDeg,
      minKneeAnkleRatio,
      errorCodes,
      angleDeviations,
      qualityScore,
      isAnomalous,
      shouldCaptureSnapshot,
      snapshotErrorCode,
    }

    this.completedReps.push(rep)
    for (const code of errorCodes) {
      this.errorCounts[code] = (this.errorCounts[code] ?? 0) + 1
    }

    this.abortRep()
    return { rep, snapshotSignal }
  }

  getCompletedReps(): readonly RepCompletedEvent[] {
    return this.completedReps
  }

  getSessionSummary(): SessionMetricsSummary {
    const validReps = this.completedReps.length
    const totalDurationMs = this.completedReps.reduce((acc, rep) => acc + rep.durationMs, 0)
    const overallScore =
      validReps > 0
        ? roundTo(
            this.completedReps.reduce((acc, rep) => acc + rep.qualityScore, 0) / validReps,
            1,
          )
        : 0

    return {
      exerciseCode: this.exerciseCode,
      validReps,
      overallScore,
      totalDurationMs,
      errorCounts: { ...this.errorCounts },
      committedSnapshotCount: this.committedSnapshotCount,
      remainingSnapshotQuota: this.remainingSnapshotQuota,
    }
  }

  reset(): void {
    this.abortRep()
    this.completedReps.length = 0
    for (const key of Object.keys(this.errorCounts) as FormErrorCode[]) {
      delete this.errorCounts[key]
    }
    this.committedSnapshotCount = 0
  }
}
