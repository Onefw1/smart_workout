// Pure TypeScript fixed-capacity ring buffer and Y-axis range helpers for the
// live joint-angle oscilloscope (TrainerAngleScope.vue).
// Zero DOM / Vue / browser-timing dependencies: callers inject every timestamp
// explicitly so the logic is deterministic and testable in the Node environment.

export interface AngleScopeSample {
  timestampMs: number
  primary: number | null
  secondary: number | null
}

export interface AngleRange {
  minDeg: number
  maxDeg: number
}

/** Rolling display span of the oscilloscope. */
export const ANGLE_SCOPE_WINDOW_MS = 6000
/** Fixed ring capacity: covers 6 s at 120 FPS (720 samples) with headroom. */
export const ANGLE_SCOPE_CAPACITY = 1024
/** Minimum vertical span so a flat line still has a readable scale. */
export const ANGLE_SCOPE_MIN_SPAN_DEG = 30
/** Extra vertical breathing room above/below the plotted values. */
export const ANGLE_SCOPE_PADDING_DEG = 8
export const ANGLE_SCOPE_MIN_ANGLE_DEG = 0
export const ANGLE_SCOPE_MAX_ANGLE_DEG = 180

const EMPTY_READOUT = Number.NaN

function encodeValue(value: number | null): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : EMPTY_READOUT
}

function decodeValue(value: number): number | null {
  return Number.isFinite(value) ? value : null
}

export class AngleScopeBuffer {
  readonly capacity: number
  readonly windowMs: number
  private readonly timestamps: Float64Array
  private readonly primaries: Float32Array
  private readonly secondaries: Float32Array
  private writeIndex = 0
  private length = 0
  private latestTs: number | null = null

  constructor(capacity: number = ANGLE_SCOPE_CAPACITY, windowMs: number = ANGLE_SCOPE_WINDOW_MS) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('AngleScopeBuffer capacity must be a positive integer')
    }
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
      throw new RangeError('AngleScopeBuffer windowMs must be a positive number')
    }
    this.capacity = capacity
    this.windowMs = windowMs
    this.timestamps = new Float64Array(capacity)
    this.primaries = new Float32Array(capacity)
    this.secondaries = new Float32Array(capacity)
  }

  get size(): number {
    return this.length
  }

  get latestTimestampMs(): number | null {
    return this.latestTs
  }

  clear(): void {
    this.writeIndex = 0
    this.length = 0
    this.latestTs = null
  }

  /**
   * Appends one sample, overwriting the oldest entry when full, then trims every
   * entry that falls outside `[timestampMs - windowMs, timestampMs]`.
   * A timestamp older than the newest stored sample (replay / seek rewind)
   * starts a fresh timeline instead of corrupting chronological order.
   */
  push(sample: AngleScopeSample): void {
    if (!Number.isFinite(sample.timestampMs)) {
      return
    }
    if (this.latestTs !== null && sample.timestampMs < this.latestTs) {
      this.clear()
    }
    const index = this.writeIndex
    this.timestamps[index] = sample.timestampMs
    this.primaries[index] = encodeValue(sample.primary)
    this.secondaries[index] = encodeValue(sample.secondary)
    this.writeIndex = (index + 1) % this.capacity
    if (this.length < this.capacity) {
      this.length += 1
    }
    this.latestTs = sample.timestampMs
    this.pruneBefore(sample.timestampMs - this.windowMs)
  }

  /**
   * Returns the samples inside `[end - windowMs, end]` in chronological order.
   * `end` defaults to the newest sample timestamp, so a paused feed keeps a
   * frozen trace instead of sliding away.
   */
  readWindow(endTimestampMs: number | null = this.latestTs): AngleScopeSample[] {
    const end = endTimestampMs ?? this.latestTs
    if (end === null || this.length === 0) {
      return []
    }
    const cutoff = end - this.windowMs
    const result: AngleScopeSample[] = []
    for (let offset = 0; offset < this.length; offset += 1) {
      const index = this.slotAt(offset)
      const ts = this.timestamps[index]
      if (ts === undefined || ts < cutoff || ts > end) {
        continue
      }
      result.push({
        timestampMs: ts,
        primary: decodeValue(this.primaries[index] ?? EMPTY_READOUT),
        secondary: decodeValue(this.secondaries[index] ?? EMPTY_READOUT),
      })
    }
    return result
  }

  /** Chronological slot index of the `offset`-th oldest stored sample. */
  private slotAt(offset: number): number {
    const start = this.writeIndex - this.length
    return ((start + offset) % this.capacity + this.capacity) % this.capacity
  }

  private pruneBefore(cutoffMs: number): void {
    while (this.length > 0) {
      const oldestIndex = this.slotAt(0)
      const oldestTs = this.timestamps[oldestIndex]
      if (oldestTs === undefined || oldestTs >= cutoffMs) {
        break
      }
      this.length -= 1
    }
  }
}

/**
 * Computes the Y-axis range (degrees) from the visible samples plus any
 * "interior" band bounds (0° / 180° band edges are the axis limits themselves
 * and must not drag the whole scale to zero). Adds padding, enforces a minimum
 * span, clamps to `[hardMinDeg, hardMaxDeg]` and rounds outward to integers.
 */
export function computeAngleRange(
  samples: readonly AngleScopeSample[],
  bands: readonly AngleRange[],
  hardMinDeg: number = ANGLE_SCOPE_MIN_ANGLE_DEG,
  hardMaxDeg: number = ANGLE_SCOPE_MAX_ANGLE_DEG,
): AngleRange {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  const absorb = (value: number): void => {
    if (!Number.isFinite(value)) {
      return
    }
    if (value < min) min = value
    if (value > max) max = value
  }

  for (const sample of samples) {
    if (sample.primary !== null) absorb(sample.primary)
    if (sample.secondary !== null) absorb(sample.secondary)
  }
  for (const band of bands) {
    if (band.minDeg > hardMinDeg) absorb(band.minDeg)
    if (band.maxDeg < hardMaxDeg) absorb(band.maxDeg)
  }

  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { minDeg: hardMinDeg, maxDeg: hardMaxDeg }
  }

  min -= ANGLE_SCOPE_PADDING_DEG
  max += ANGLE_SCOPE_PADDING_DEG

  const span = max - min
  if (span < ANGLE_SCOPE_MIN_SPAN_DEG) {
    const grow = (ANGLE_SCOPE_MIN_SPAN_DEG - span) / 2
    min -= grow
    max += grow
  }

  if (min < hardMinDeg) {
    max += hardMinDeg - min
    min = hardMinDeg
  }
  if (max > hardMaxDeg) {
    min -= max - hardMaxDeg
    max = hardMaxDeg
  }

  const minDeg = Math.max(hardMinDeg, Math.floor(min))
  const maxDeg = Math.min(hardMaxDeg, Math.ceil(max))
  return {
    minDeg,
    maxDeg: Math.max(maxDeg, Math.min(hardMaxDeg, minDeg + 1)),
  }
}
