import { MAX_SNAPSHOTS_PER_SESSION, type VisionExerciseCode } from '@/vision'
import type { LiveTelemetrySnapshot } from '@/vision/poseRunner'

export function createInitialTelemetry(exerciseCode: VisionExerciseCode): LiveTelemetrySnapshot {
  return {
    exerciseCode,
    phase: 'IDLE',
    repCount: 0,
    trackingLost: false,
    activeErrors: [],
    primaryAngleDeg: null,
    secondaryAngleDeg: null,
    tertiaryMetricValue: null,
    kneeAnkleRatio: null,
    activeSide: null,
    currentFps: 0,
    averageFps: 0,
    elapsedMs: 0,
    lastCompletedRep: null,
    completedReps: [],
    sessionSummary: {
      exerciseCode,
      validReps: 0,
      overallScore: 0,
      totalDurationMs: 0,
      errorCounts: {},
      committedSnapshotCount: 0,
      remainingSnapshotQuota: MAX_SNAPSHOTS_PER_SESSION,
    },
    snapshots: [],
    trackingBadge: 'mediapipe_live',
    playbackStatus: 'idle',
    transportKind: 'seekable',
    positionMs: 0,
    durationMs: 0,
    recordingStatus: 'idle',
    recordingSupported: true,
    localRecordingUrl: null,
    recordingSizeBytes: null,
  }
}
