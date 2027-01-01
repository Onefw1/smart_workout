// Pure TypeScript review video-sync helpers: rep time-window resolution,
// reverse lookup, slow-motion slice bounds, and cross-session comparison summary.
// Zero DOM / Vue / Pinia dependencies so it runs offline in a pure Node environment.

export interface RepTimingLike {
  rep_index: number
  duration_ms: number
  start_offset_ms?: number | null
  end_offset_ms?: number | null
}

export interface RepTimeWindow {
  repIndex: number
  startMs: number
  endMs: number
  isEstimated: boolean
}

export interface SliceBoundsSec {
  startSec: number
  endSec: number
}

export interface ComparisonRepLike {
  rep_index: number
  duration_ms: number
  is_anomalous: boolean
}

export interface ComparisonSessionLike {
  overall_score: number
  valid_reps: number
  inflection_rep_index: number | null
  reps: ReadonlyArray<ComparisonRepLike>
}

export interface SessionComparisonSummary {
  scoreDelta: number
  scoreDeltaLabel: string
  inflectionDelta: number | null
  inflectionChangeLabel: string
  anomalyDelta: number
  anomalyChangeLabel: string
  avgDurationDeltaMs: number
  avgDurationChangeLabel: string
}

function roundTo1(value: number): number {
  return Math.round(value * 10) / 10
}

function roundToMs(value: number): number {
  return Math.round(value)
}

function roundTo3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Resolves each rep's effective timeline window.
 * Uses persisted `start_offset_ms` / `end_offset_ms` when both are valid non-negative
 * numbers with `end >= start`; otherwise deterministically estimates the window by
 * mapping cumulative `duration_ms` proportions onto `totalDurationMs`
 * (`isEstimated: true`) so legacy sessions without offsets still work gracefully.
 */
export function resolveRepTimeWindows(
  reps: ReadonlyArray<RepTimingLike>,
  totalDurationMs: number,
): RepTimeWindow[] {
  if (!Array.isArray(reps) || reps.length === 0) {
    return []
  }

  const durations = reps.map((rep) =>
    isFiniteNumber(rep.duration_ms) && rep.duration_ms > 0 ? rep.duration_ms : 0,
  )
  const totalRepDuration = durations.reduce((acc, value) => acc + value, 0)
  const safeTotalMs =
    isFiniteNumber(totalDurationMs) && totalDurationMs > 0
      ? totalDurationMs
      : totalRepDuration > 0
        ? totalRepDuration
        : reps.length * 1000

  let cursor = 0
  return reps.map((rep, idx) => {
    const durationMs = durations[idx] ?? 0
    const estimatedStart =
      totalRepDuration > 0
        ? (cursor / totalRepDuration) * safeTotalMs
        : (idx / reps.length) * safeTotalMs
    const estimatedEnd =
      totalRepDuration > 0
        ? ((cursor + durationMs) / totalRepDuration) * safeTotalMs
        : ((idx + 1) / reps.length) * safeTotalMs
    cursor += durationMs

    const start = rep.start_offset_ms
    const end = rep.end_offset_ms
    const hasRealOffsets =
      isFiniteNumber(start) &&
      isFiniteNumber(end) &&
      start >= 0 &&
      end >= start

    if (hasRealOffsets) {
      return {
        repIndex: rep.rep_index,
        startMs: roundToMs(start),
        endMs: roundToMs(end),
        isEstimated: false,
      }
    }

    const startMs = roundToMs(Math.max(0, Math.min(estimatedStart, safeTotalMs)))
    const endMs = roundToMs(Math.max(startMs, Math.min(estimatedEnd, safeTotalMs)))
    return {
      repIndex: rep.rep_index,
      startMs,
      endMs,
      isEstimated: true,
    }
  })
}

/**
 * Reverse-looks up the rep index located at the given playback time (ms).
 * Returns `null` when currentTime falls outside every rep window.
 */
export function findRepIndexAtTimeMs(
  windows: ReadonlyArray<RepTimeWindow>,
  currentTimeMs: number,
): number | null {
  if (!Array.isArray(windows) || windows.length === 0 || !isFiniteNumber(currentTimeMs)) {
    return null
  }
  let matched: RepTimeWindow | null = null
  for (const window of windows) {
    if (currentTimeMs >= window.startMs && currentTimeMs <= window.endMs) {
      if (!matched || window.startMs >= matched.startMs) {
        matched = window
      }
    }
  }
  return matched ? matched.repIndex : null
}

/**
 * Computes the slow-motion slice bounds (seconds) for a rep window with lead-in and
 * tail-out padding, clamped to `[0, maxDurationSec]` when the video duration is known.
 */
export function computeSliceBoundsSec(
  window: RepTimeWindow,
  leadInMs = 500,
  tailOutMs = 300,
  maxDurationSec?: number | null,
): SliceBoundsSec {
  const lead = isFiniteNumber(leadInMs) ? Math.max(0, leadInMs) : 0
  const tail = isFiniteNumber(tailOutMs) ? Math.max(0, tailOutMs) : 0
  const rawStartMs = Math.max(0, window.startMs - lead)
  const rawEndMs = Math.max(rawStartMs, window.endMs + tail)

  let startMs = rawStartMs
  let endMs = rawEndMs

  if (isFiniteNumber(maxDurationSec) && maxDurationSec > 0) {
    const maxMs = maxDurationSec * 1000
    endMs = Math.min(rawEndMs, maxMs)
    startMs = Math.min(rawStartMs, endMs)
  }

  return {
    startSec: roundTo3(Math.max(0, startMs / 1000)),
    endSec: roundTo3(Math.max(0, endMs / 1000)),
  }
}

function formatSignedDelta(value: number, digits: number): string {
  const fixed = value.toFixed(digits)
  return value > 0 ? `+${fixed}` : fixed
}

/**
 * Summarizes progress between the current session and a same-exercise baseline session.
 */
export function computeSessionComparisonSummary(
  current: ComparisonSessionLike,
  baseline: ComparisonSessionLike,
): SessionComparisonSummary {
  const scoreDelta = roundTo1(current.overall_score - baseline.overall_score)
  const scoreDeltaLabel =
    scoreDelta > 0
      ? `综合分 ${formatSignedDelta(scoreDelta, 1)} 分`
      : scoreDelta < 0
        ? `综合分 ${scoreDelta.toFixed(1)} 分`
        : '综合分持平'

  let inflectionDelta: number | null = null
  let inflectionChangeLabel: string
  const currentInflection = current.inflection_rep_index
  const baselineInflection = baseline.inflection_rep_index
  if (currentInflection === null) {
    inflectionChangeLabel = '本次全程稳定'
  } else if (baselineInflection === null) {
    inflectionChangeLabel = `本次出现拐点 第 ${currentInflection} 次`
  } else {
    inflectionDelta = currentInflection - baselineInflection
    if (inflectionDelta > 0) {
      inflectionChangeLabel = `拐点推迟 +${inflectionDelta} 次`
    } else if (inflectionDelta < 0) {
      inflectionChangeLabel = `拐点提前 ${Math.abs(inflectionDelta)} 次`
    } else {
      inflectionChangeLabel = `拐点位置持平（第 ${currentInflection} 次）`
    }
  }

  const countAnomalies = (session: ComparisonSessionLike): number =>
    session.reps.reduce((acc, rep) => acc + (rep.is_anomalous ? 1 : 0), 0)
  const anomalyDelta = countAnomalies(current) - countAnomalies(baseline)
  const anomalyChangeLabel =
    anomalyDelta > 0
      ? `异常 +${anomalyDelta} 次`
      : anomalyDelta < 0
        ? `异常 ${anomalyDelta} 次`
        : '异常持平'

  const averageDuration = (session: ComparisonSessionLike): number => {
    if (session.reps.length === 0) {
      return 0
    }
    const sum = session.reps.reduce(
      (acc, rep) => acc + (isFiniteNumber(rep.duration_ms) ? rep.duration_ms : 0),
      0,
    )
    return sum / session.reps.length
  }
  const avgDurationDeltaMs = roundToMs(averageDuration(current) - averageDuration(baseline))
  const avgDurationChangeLabel =
    avgDurationDeltaMs > 0
      ? `平均耗时 +${avgDurationDeltaMs} ms`
      : avgDurationDeltaMs < 0
        ? `平均耗时 ${avgDurationDeltaMs} ms`
        : '平均耗时持平'

  return {
    scoreDelta,
    scoreDeltaLabel,
    inflectionDelta,
    inflectionChangeLabel,
    anomalyDelta,
    anomalyChangeLabel,
    avgDurationDeltaMs,
    avgDurationChangeLabel,
  }
}

/**
 * Formats milliseconds as `mm:ss.s` (e.g. 18200 -> `00:18.2`).
 */
export function formatOffsetClock(ms: number): string {
  const safeMs = isFiniteNumber(ms) ? Math.max(0, ms) : 0
  const totalTenths = Math.round(safeMs / 100)
  const tenths = totalTenths % 10
  const totalSeconds = Math.floor(totalTenths / 10)
  const seconds = totalSeconds % 60
  const minutes = Math.floor(totalSeconds / 60)
  const pad2 = (value: number): string => String(value).padStart(2, '0')
  return `${pad2(minutes)}:${pad2(seconds)}.${tenths}`
}
