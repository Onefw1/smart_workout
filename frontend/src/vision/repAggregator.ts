// Pure TypeScript Rep metrics aggregator and snapshot signal controller for all 6 exercises.
// Strictly aligned with docs/04-core-implementation.md §1.2-1.4 & §4.1.

import { roundTo } from './geometry'
import {
  buildBicepCurlAngleDeviations,
  buildGluteBridgeAngleDeviations,
  buildLungeAngleDeviations,
  buildPushupAngleDeviations,
  buildShoulderPressAngleDeviations,
  buildSquatAngleDeviations,
  computeBicepCurlRepScore,
  computeGluteBridgeRepScore,
  computeLungeRepScore,
  computePushupRepScore,
  computeShoulderPressRepScore,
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
  'BICEP_CURL_INSUFFICIENT_RANGE',
  'BICEP_CURL_ELBOW_SWING',
  'SHOULDER_PRESS_INCOMPLETE_LOCKOUT',
  'SHOULDER_PRESS_TRUNK_LEAN',
  'LUNGE_INSUFFICIENT_DEPTH',
  'LUNGE_EXCESSIVE_LEAN',
  'GLUTE_BRIDGE_INCOMPLETE_EXTENSION',
  'GLUTE_BRIDGE_INCOMPLETE_RESET',
]

const SNAPSHOT_ACTION_PRIORITY: Readonly<Record<SnapshotTriggerAction, number>> = {
  none: 0,
  capture_bottom_candidate: 1,
  promote_bottom_candidate: 2,
  capture_error_worst_frame: 3,
  commit_rep_snapshot: 4,
}

export type ExtremumMode = 'min' | 'max'

interface AggregatedRepExtremes {
  primaryExtremumDeg: number
  maxTrunkLeanDeg: number
  minBodyLineAngleDeg: number
  minKneeAnkleRatio: number | null
  maxElbowDriftDeg: number
  minResetHipAngleDeg: number
  eccentricMs: number
  errorCodes: readonly FormErrorCode[]
}

interface RepScoringOutcome {
  qualityScore: number
  angleDeviations: AngleDeviation[]
  maxTrunkLeanDeg: number | null
  minBodyLineAngleDeg: number | null
  minKneeAnkleRatio: number | null
}

type RepScoringStrategy = (extremes: AggregatedRepExtremes) => RepScoringOutcome

const REP_SCORING_STRATEGIES: Readonly<Record<VisionExerciseCode, RepScoringStrategy>> = {
  squat: (e) => {
    const input = {
      minKneeAngleDeg: e.primaryExtremumDeg,
      maxTrunkLeanDeg: e.maxTrunkLeanDeg,
      minKneeAnkleRatio: e.minKneeAnkleRatio,
      errorCodes: e.errorCodes,
    }
    return {
      qualityScore: computeSquatRepScore(input),
      angleDeviations: buildSquatAngleDeviations(input),
      maxTrunkLeanDeg: roundTo(e.maxTrunkLeanDeg, 1),
      minBodyLineAngleDeg: null,
      minKneeAnkleRatio: e.minKneeAnkleRatio !== null ? roundTo(e.minKneeAnkleRatio, 2) : null,
    }
  },
  pushup: (e) => {
    const input = {
      minElbowAngleDeg: e.primaryExtremumDeg,
      minBodyLineAngleDeg: e.minBodyLineAngleDeg,
      eccentricMs: e.eccentricMs,
      errorCodes: e.errorCodes,
    }
    return {
      qualityScore: computePushupRepScore(input),
      angleDeviations: buildPushupAngleDeviations(input),
      maxTrunkLeanDeg: null,
      minBodyLineAngleDeg: roundTo(e.minBodyLineAngleDeg, 1),
      minKneeAnkleRatio: null,
    }
  },
  bicep_curl: (e) => {
    const input = {
      minElbowAngleDeg: e.primaryExtremumDeg,
      maxElbowDriftDeg: e.maxElbowDriftDeg,
      maxTrunkLeanDeg: e.maxTrunkLeanDeg,
      errorCodes: e.errorCodes,
    }
    return {
      qualityScore: computeBicepCurlRepScore(input),
      angleDeviations: buildBicepCurlAngleDeviations(input),
      maxTrunkLeanDeg: roundTo(e.maxTrunkLeanDeg, 1),
      minBodyLineAngleDeg: null,
      minKneeAnkleRatio: null,
    }
  },
  shoulder_press: (e) => {
    const input = {
      maxElbowAngleDeg: e.primaryExtremumDeg,
      maxTrunkLeanDeg: e.maxTrunkLeanDeg,
      errorCodes: e.errorCodes,
    }
    return {
      qualityScore: computeShoulderPressRepScore(input),
      angleDeviations: buildShoulderPressAngleDeviations(input),
      maxTrunkLeanDeg: roundTo(e.maxTrunkLeanDeg, 1),
      minBodyLineAngleDeg: null,
      minKneeAnkleRatio: null,
    }
  },
  lunge: (e) => {
    const input = {
      minKneeAngleDeg: e.primaryExtremumDeg,
      maxTrunkLeanDeg: e.maxTrunkLeanDeg,
      errorCodes: e.errorCodes,
    }
    return {
      qualityScore: computeLungeRepScore(input),
      angleDeviations: buildLungeAngleDeviations(input),
      maxTrunkLeanDeg: roundTo(e.maxTrunkLeanDeg, 1),
      minBodyLineAngleDeg: null,
      minKneeAnkleRatio: null,
    }
  },
  glute_bridge: (e) => {
    const input = {
      maxHipAngleDeg: e.primaryExtremumDeg,
      minResetHipAngleDeg: e.minResetHipAngleDeg,
      errorCodes: e.errorCodes,
    }
    return {
      qualityScore: computeGluteBridgeRepScore(input),
      angleDeviations: buildGluteBridgeAngleDeviations(input),
      maxTrunkLeanDeg: null,
      minBodyLineAngleDeg: null,
      minKneeAnkleRatio: null,
    }
  },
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
    start_offset_ms: Math.max(0, Math.round(rep.startOffsetMs ?? 0)),
    end_offset_ms: Math.max(
      Math.max(0, Math.round(rep.startOffsetMs ?? 0)),
      Math.round(rep.endOffsetMs ?? rep.durationMs ?? 0),
    ),
  }
}

export interface RepMetricsAggregatorOptions {
  exerciseCode: VisionExerciseCode
  extremumMode?: ExtremumMode
  maxSnapshotsPerSession?: number
  /** Effective set origin timestamp (ms) used to derive rep offsets; defaults to 0. */
  sessionOriginMs?: number
}

/**
 * Tracks per-rep biomechanical extremes, error flags, quality score,
 * and deterministic worst-frame snapshot capture signals (quota <= 5 per session).
 */
export class RepMetricsAggregator {
  private readonly exerciseCode: VisionExerciseCode
  private readonly extremumMode: ExtremumMode
  private readonly maxSnapshotsPerSession: number
  private sessionOriginMs: number

  private active = false
  private startTimestampMs = 0
  private bottomTimestampMs = 0
  private lockedEccentricMs: number | null = null

  private primaryExtremumDeg = 180
  private maxTrunkLeanDeg = 0
  private minBodyLineAngleDeg = 180
  private minKneeAnkleRatio: number | null = null
  private maxElbowDriftDeg = 0
  private minResetHipAngleDeg = 180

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
    this.extremumMode = options.extremumMode ?? 'min'
    this.maxSnapshotsPerSession = options.maxSnapshotsPerSession ?? MAX_SNAPSHOTS_PER_SESSION
    this.sessionOriginMs =
      options.sessionOriginMs !== undefined && Number.isFinite(options.sessionOriginMs)
        ? options.sessionOriginMs
        : 0
    this.primaryExtremumDeg = this.extremumMode === 'min' ? 180 : 0
  }

  /**
   * Sets the effective set origin (e.g. click moment of "开始记录") from which rep
   * timing offsets are measured. Pure arithmetic only; never reads a system clock.
   */
  setSessionOriginMs(originMs: number): void {
    this.sessionOriginMs = Number.isFinite(originMs) ? originMs : 0
  }

  get sessionOriginTimestampMs(): number {
    return this.sessionOriginMs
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
    return this.primaryExtremumDeg
  }

  get currentMaxPrimaryAngleDeg(): number {
    return this.primaryExtremumDeg
  }

  get currentMinResetHipAngleDeg(): number {
    return this.minResetHipAngleDeg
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

    this.primaryExtremumDeg = this.extremumMode === 'min' ? 180 : 0
    this.maxTrunkLeanDeg = 0
    this.minBodyLineAngleDeg = 180
    this.minKneeAnkleRatio = null
    this.maxElbowDriftDeg = 0
    this.minResetHipAngleDeg = 180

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
   * Updates primary joint extremum angle (minimum for valley exercises; maximum for peak exercises)
   * and its timestamp. Uses strict inequality so isometric holds preserve earliest extremum arrival.
   */
  recordPrimaryAngle(
    angleDeg: number,
    timestampMs: number,
    inExtremumPhase: boolean,
  ): SnapshotSignal {
    if (!this.active) {
      return createNoSnapshotSignal(this.remainingSnapshotQuota)
    }

    const improved =
      this.extremumMode === 'min'
        ? angleDeg < this.primaryExtremumDeg
        : angleDeg > this.primaryExtremumDeg

    if (improved) {
      this.primaryExtremumDeg = angleDeg
      this.bottomTimestampMs = timestampMs
    }

    const shouldRefreshCache =
      (inExtremumPhase && (!this.hasBottomCandidate || improved)) ||
      (!inExtremumPhase && improved)

    if (shouldRefreshCache && !this.hasRealtimeErrorSnapshot && this.remainingSnapshotQuota > 0) {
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

  recordSafeElbowDrift(elbowDriftDeg: number): void {
    if (!this.active) return
    if (elbowDriftDeg > this.maxElbowDriftDeg) {
      this.maxElbowDriftDeg = elbowDriftDeg
    }
  }

  recordResetHipAngle(hipAngleDeg: number): void {
    if (!this.active) return
    if (hipAngleDeg < this.minResetHipAngleDeg) {
      this.minResetHipAngleDeg = hipAngleDeg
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

    if (
      errorCode === 'SQUAT_EXCESSIVE_LEAN' ||
      errorCode === 'SHOULDER_PRESS_TRUNK_LEAN' ||
      errorCode === 'LUNGE_EXCESSIVE_LEAN'
    ) {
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
    } else if (errorCode === 'BICEP_CURL_ELBOW_SWING') {
      if (extremeValue > this.maxElbowDriftDeg) {
        this.maxElbowDriftDeg = extremeValue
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

  lockEccentricDuration(explicitMs?: number): number {
    if (!this.active) return 0
    const eccentricMs =
      explicitMs !== undefined
        ? Math.max(0, Math.round(explicitMs))
        : Math.max(0, Math.round(this.bottomTimestampMs - this.startTimestampMs))
    this.lockedEccentricMs = eccentricMs
    return eccentricMs
  }

  /**
   * Records errors settled at extremum exit (e.g. insufficient depth / lockout / fast eccentric / incomplete reset).
   * Promotes the cached extremum frame if no real-time error snapshot exists yet and quota allows.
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

  completeRep(
    endTimestampMs: number,
    eccentricMsOverride?: number,
  ): { rep: RepCompletedEvent; snapshotSignal: SnapshotSignal } {
    const repIndex = this.completedReps.length + 1
    const durationMs = Math.max(1, Math.round(endTimestampMs - this.startTimestampMs))
    const startOffsetMs = Math.max(
      0,
      Math.round(this.startTimestampMs - this.sessionOriginMs),
    )
    const endOffsetMs = Math.max(
      startOffsetMs,
      Math.round(endTimestampMs - this.sessionOriginMs),
    )
    const eccentricMs =
      eccentricMsOverride !== undefined
        ? Math.max(0, Math.round(eccentricMsOverride))
        : (this.lockedEccentricMs ??
          Math.max(0, Math.round(this.bottomTimestampMs - this.startTimestampMs)))
    const errorCodes = this.getActiveErrorCodes()
    const minPrimaryAngleDeg = roundTo(this.primaryExtremumDeg, 1)

    const strategy = REP_SCORING_STRATEGIES[this.exerciseCode]
    const scored = strategy({
      primaryExtremumDeg: this.primaryExtremumDeg,
      maxTrunkLeanDeg: this.maxTrunkLeanDeg,
      minBodyLineAngleDeg: this.minBodyLineAngleDeg,
      minKneeAnkleRatio: this.minKneeAnkleRatio,
      maxElbowDriftDeg: this.maxElbowDriftDeg,
      minResetHipAngleDeg: this.minResetHipAngleDeg,
      eccentricMs,
      errorCodes,
    })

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
      startOffsetMs,
      endOffsetMs,
      durationMs,
      eccentricMs,
      minPrimaryAngleDeg,
      maxTrunkLeanDeg: scored.maxTrunkLeanDeg,
      minBodyLineAngleDeg: scored.minBodyLineAngleDeg,
      minKneeAnkleRatio: scored.minKneeAnkleRatio,
      errorCodes,
      angleDeviations: scored.angleDeviations,
      qualityScore: scored.qualityScore,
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
