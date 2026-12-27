// Pure monotonic timestamp allocator for frame-based inference adapters.
// Zero DOM/BOM/framework dependencies; every candidate value is injected by the caller.

/**
 * Returns the next strictly increasing integer millisecond timestamp.
 * Uses `candidateMs` when it moves forward; otherwise returns `prevMs + 1`
 * so downstream consumers that require monotonic input never receive a
 * duplicate or rewind (e.g. after a timeline reset or source switch).
 */
export function nextMonotonicTimestamp(prevMs: number, candidateMs: number): number {
  const prev = Number.isFinite(prevMs) && prevMs > 0 ? Math.floor(prevMs) : 0
  const candidate = Number.isFinite(candidateMs) ? Math.floor(candidateMs) : 0
  return Math.max(candidate, prev + 1)
}
