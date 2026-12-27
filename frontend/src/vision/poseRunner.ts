// Browser MediaPipe PoseLandmarker runner, multi-source video manager (camera / sandbox preset / local upload),
// and real-time inference loop wired directly into the pure Exercise Registry state machines.

import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import {
  FORM_ERROR_METADATA,
  MAX_SNAPSHOTS_PER_SESSION,
  POSE_LANDMARK_COUNT,
  POSE_LANDMARK_INDEX,
  PlaybackClock,
  createExerciseStateMachine,
  getExerciseStrategy,
  toRepMetricInputPayload,
  type ActiveBodySide,
  type ExercisePhase,
  type ExerciseStateMachine,
  type FormErrorCode,
  type NormalizedLandmark,
  type PlaybackStatus,
  type RepCompletedEvent,
  type SessionMetricsSummary,
  type VisionExerciseCode,
} from './index'
import { renderPoseOverlay } from './skeletonRenderer'
import { nextMonotonicTimestamp } from './monotonicTimestamp'
import { CameraCompositeRecorder, type RecordedVideoArtifact } from './cameraCompositeRecorder'
import {
  CameraRecordingSession,
  MAX_CAMERA_RECORDING_MS,
  type CameraRecordingStatus,
} from './cameraRecordingSession'
import { OffscreenSnapshotCapturer, type CapturedRepSnapshot } from './snapshotCapture'
import { VoiceCoachSpeaker } from './speechSpeaker'
import type { InputSource, PersonaKey, SessionCreateRequest } from '@/services/types'

export type PoseEngineStatus = 'idle' | 'loading' | 'ready' | 'fallback_only' | 'error'
export type VideoSourceMode = 'camera' | 'sandbox_preset' | 'sandbox_upload'
export type TrackingEngineBadge = 'mediapipe_live' | 'sandbox_calibrated'
/** `seekable`: finite timeline (sandbox preset / uploaded video). `live`: camera stream without an end. */
export type TransportKind = 'seekable' | 'live'

export interface CoachingToastItem {
  id: number
  timestampMs: number
  eventKey: string
  message: string
  severity: 'error' | 'milestone' | 'info'
  spoken: boolean
}

export interface LiveTelemetrySnapshot {
  exerciseCode: VisionExerciseCode
  phase: ExercisePhase
  repCount: number
  trackingLost: boolean
  activeErrors: FormErrorCode[]
  primaryAngleDeg: number | null
  secondaryAngleDeg: number | null
  tertiaryMetricValue: number | null
  kneeAnkleRatio: number | null
  activeSide: ActiveBodySide | null
  currentFps: number
  averageFps: number
  elapsedMs: number
  lastCompletedRep: RepCompletedEvent | null
  completedReps: readonly RepCompletedEvent[]
  sessionSummary: SessionMetricsSummary
  snapshots: CapturedRepSnapshot[]
  trackingBadge: TrackingEngineBadge
  playbackStatus: PlaybackStatus
  transportKind: TransportKind
  /** Current playback position on the demo timeline (ms). For live camera it mirrors active elapsed time. */
  positionMs: number
  /** Finite timeline duration (ms); 0 for live camera / unknown duration. */
  durationMs: number
  /** Camera-only recording lifecycle; `idle` for seekable demo sources. */
  recordingStatus: CameraRecordingStatus
  /** Whether this browser can record a composite video for the current camera session. */
  recordingSupported: boolean
  /** Local ObjectURL of the just-finished camera recording (for in-page replay). */
  localRecordingUrl: string | null
  recordingSizeBytes: number | null
}

export interface PoseRunnerCallbacks {
  onTelemetry: (snapshot: LiveTelemetrySnapshot) => void
  onToast: (toast: CoachingToastItem) => void
  onEngineStatus: (status: PoseEngineStatus, message: string) => void
  onSourceError: (message: string | null) => void
}

interface SandboxSynthFrame {
  landmarks: NormalizedLandmark[]
  cueTag: string
}

const MEDIAPIPE_WASM_PATH = '/mediapipe/wasm'
const MEDIAPIPE_MODEL_PATH = '/mediapipe/pose_landmarker_lite.task'

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180
}

function makeEmptyLandmarks(): NormalizedLandmark[] {
  return Array.from({ length: POSE_LANDMARK_COUNT }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.05,
  }))
}

function smoothRepEnvelope(u: number, start = 0.14, peakStart = 0.48, peakEnd = 0.6, end = 0.9): number {
  if (u >= start && u < peakStart) {
    const p = (u - start) / (peakStart - start)
    return 0.5 - 0.5 * Math.cos(Math.PI * p)
  }
  if (u >= peakStart && u < peakEnd) {
    return 1
  }
  if (u >= peakEnd && u < end) {
    const p = (u - peakEnd) / (end - peakEnd)
    return 0.5 + 0.5 * Math.cos(Math.PI * p)
  }
  return 0
}

function synthesizeSandboxSquatLandmarks(elapsedSec: number): SandboxSynthFrame {
  const cycleSec = 2.4
  const repIdx = Math.min(4, Math.floor(elapsedSec / cycleSec))
  const u = (elapsedSec % cycleSec) / cycleSec
  const depthFactor = smoothRepEnvelope(u)

  let targetBottomKnee = 88
  let targetTrunkLean = 22
  let targetRatio = 0.94
  let cueTag = '标准深蹲示范'

  if (repIdx === 2) {
    targetBottomKnee = 120
    cueTag = '代偿示范：下蹲深度不足'
  } else if (repIdx === 3) {
    targetBottomKnee = 92
    targetTrunkLean = 54
    cueTag = '代偿示范：躯干过度前倾'
  } else if (repIdx === 4) {
    targetBottomKnee = 90
    targetRatio = 0.64
    cueTag = '代偿示范：膝盖内扣代偿'
  }

  const kneeAngleDeg = 175 - (175 - targetBottomKnee) * depthFactor
  const trunkLeanDeg = 6 + (targetTrunkLean - 6) * depthFactor
  const kneeAnkleRatio = 0.96 - (0.96 - targetRatio) * depthFactor

  const lms = makeEmptyLandmarks()
  const thighLen = 0.21
  const shinLen = 0.21
  const torsoLen = 0.25
  const hipHalfW = 0.1
  const ankleHalfW = 0.11
  const kneeHalfW = ankleHalfW * kneeAnkleRatio

  const ankleY = 0.84
  const shinTiltDeg = Math.max(4, (175 - kneeAngleDeg) * 0.24)
  const shinRad = degToRad(shinTiltDeg)

  const kneeY = ankleY - shinLen * Math.cos(shinRad)
  const kneeCenterX = 0.5 + shinLen * Math.sin(shinRad) * 0.15

  const setPoint = (idx: number, x: number, y: number) => {
    lms[idx] = { x, y, z: 0, visibility: 0.96 }
  }

  setPoint(POSE_LANDMARK_INDEX.LEFT_KNEE, kneeCenterX - kneeHalfW, kneeY)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_KNEE, kneeCenterX + kneeHalfW, kneeY)
  setPoint(POSE_LANDMARK_INDEX.LEFT_ANKLE, 0.5 - ankleHalfW, ankleY)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_ANKLE, 0.5 + ankleHalfW, ankleY)

  const thetaKneeRad = degToRad(kneeAngleDeg)
  const adjustLeg = (hipIdx: number, kneeIdx: number, ankleIdx: number, sideX: number) => {
    const ankle = lms[ankleIdx]!
    const knee = lms[kneeIdx]!
    const vx = ankle.x - knee.x
    const vy = ankle.y - knee.y
    const vNorm = Math.hypot(vx, vy)
    const dirX = vx / vNorm
    const dirY = vy / vNorm
    const rotX = dirX * Math.cos(-thetaKneeRad) - dirY * Math.sin(-thetaKneeRad)
    const rotY = dirX * Math.sin(-thetaKneeRad) + dirY * Math.cos(-thetaKneeRad)
    setPoint(hipIdx, knee.x + rotX * thighLen + sideX * 0.01, knee.y + rotY * thighLen)
  }

  adjustLeg(
    POSE_LANDMARK_INDEX.LEFT_HIP,
    POSE_LANDMARK_INDEX.LEFT_KNEE,
    POSE_LANDMARK_INDEX.LEFT_ANKLE,
    -1,
  )
  adjustLeg(
    POSE_LANDMARK_INDEX.RIGHT_HIP,
    POSE_LANDMARK_INDEX.RIGHT_KNEE,
    POSE_LANDMARK_INDEX.RIGHT_ANKLE,
    1,
  )

  const lh = lms[POSE_LANDMARK_INDEX.LEFT_HIP]!
  const rh = lms[POSE_LANDMARK_INDEX.RIGHT_HIP]!
  const hmX = (lh.x + rh.x) / 2
  const hmY = (lh.y + rh.y) / 2
  const leanRad = degToRad(trunkLeanDeg)
  const smX = hmX + torsoLen * Math.sin(leanRad)
  const smY = hmY - torsoLen * Math.cos(leanRad)

  setPoint(POSE_LANDMARK_INDEX.LEFT_SHOULDER, smX - hipHalfW * 0.9, smY)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_SHOULDER, smX + hipHalfW * 0.9, smY)
  setPoint(POSE_LANDMARK_INDEX.LEFT_ELBOW, smX - hipHalfW - 0.05, smY + 0.1)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_ELBOW, smX + hipHalfW + 0.05, smY + 0.1)
  setPoint(POSE_LANDMARK_INDEX.LEFT_WRIST, smX - hipHalfW + 0.03, smY + 0.16)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_WRIST, smX + hipHalfW - 0.03, smY + 0.16)

  return { landmarks: lms, cueTag }
}

function synthesizeSandboxPushupLandmarks(elapsedSec: number): SandboxSynthFrame {
  const cycleSec = 2.2
  const repIdx = Math.min(4, Math.floor(elapsedSec / cycleSec))
  const u = (elapsedSec % cycleSec) / cycleSec

  let targetBottomElbow = 82
  let targetBodyLine = 176
  let descendEnd = 0.52
  let cueTag = '标准俯卧撑示范'

  if (repIdx === 2) {
    targetBottomElbow = 118
    cueTag = '代偿示范：下放深度不足'
  } else if (repIdx === 3) {
    targetBottomElbow = 86
    targetBodyLine = 146
    cueTag = '代偿示范：塌腰核心失稳'
  } else if (repIdx === 4) {
    targetBottomElbow = 85
    descendEnd = 0.25
    cueTag = '代偿示范：离心下放过快'
  }

  const depthFactor = smoothRepEnvelope(u, 0.14, descendEnd, descendEnd + 0.08, 0.9)
  const elbowAngleDeg = 172 - (172 - targetBottomElbow) * depthFactor
  const bodyLineDeg = 177 - (177 - targetBodyLine) * depthFactor

  const lms = makeEmptyLandmarks()
  const wristX = 0.25
  const wristY = 0.72
  const forearmLen = 0.14
  const upperArmLen = 0.14

  const elbowX = wristX + 0.02
  const elbowY = wristY - forearmLen

  const thetaElbowRad = degToRad(elbowAngleDeg)
  const vX = (wristX - elbowX) / forearmLen
  const vY = (wristY - elbowY) / forearmLen
  const sDirX = vX * Math.cos(thetaElbowRad) - vY * Math.sin(thetaElbowRad)
  const sDirY = vX * Math.sin(thetaElbowRad) + vY * Math.cos(thetaElbowRad)
  const shoulderX = elbowX + sDirX * upperArmLen
  const shoulderY = elbowY + sDirY * upperArmLen

  const torsoLen = 0.26
  const legLen = 0.28
  const baseSlopeRad = degToRad(14 - depthFactor * 8)
  const sagDeviationRad = degToRad((180 - bodyLineDeg) / 2)

  const hipX = shoulderX + torsoLen * Math.cos(baseSlopeRad + sagDeviationRad)
  const hipY = shoulderY + torsoLen * Math.sin(baseSlopeRad + sagDeviationRad)
  const ankleX = hipX + legLen * Math.cos(baseSlopeRad - sagDeviationRad)
  const ankleY = hipY + legLen * Math.sin(baseSlopeRad - sagDeviationRad)

  const setPair = (lIdx: number, rIdx: number, x: number, y: number) => {
    lms[lIdx] = { x, y, z: 0, visibility: 0.96 }
    lms[rIdx] = { x: x + 0.015, y: y - 0.01, z: 0, visibility: 0.92 }
  }

  setPair(POSE_LANDMARK_INDEX.LEFT_WRIST, POSE_LANDMARK_INDEX.RIGHT_WRIST, wristX, wristY)
  setPair(POSE_LANDMARK_INDEX.LEFT_ELBOW, POSE_LANDMARK_INDEX.RIGHT_ELBOW, elbowX, elbowY)
  setPair(POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_SHOULDER, shoulderX, shoulderY)
  setPair(POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.RIGHT_HIP, hipX, hipY)
  setPair(
    POSE_LANDMARK_INDEX.LEFT_KNEE,
    POSE_LANDMARK_INDEX.RIGHT_KNEE,
    (hipX + ankleX) / 2,
    (hipY + ankleY) / 2,
  )
  setPair(POSE_LANDMARK_INDEX.LEFT_ANKLE, POSE_LANDMARK_INDEX.RIGHT_ANKLE, ankleX, ankleY)

  return { landmarks: lms, cueTag }
}

function synthesizeSandboxBicepCurlLandmarks(elapsedSec: number): SandboxSynthFrame {
  const cycleSec = 2.2
  const repIdx = Math.min(3, Math.floor(elapsedSec / cycleSec))
  const u = (elapsedSec % cycleSec) / cycleSec
  const factor = smoothRepEnvelope(u)

  let targetMinElbow = 44
  let targetDrift = 8
  let targetTrunk = 4
  let cueTag = '标准哑铃弯举示范'

  if (repIdx === 2) {
    targetMinElbow = 82
    cueTag = '代偿示范：上举幅度不足'
  } else if (repIdx === 3) {
    targetMinElbow = 48
    targetDrift = 42
    targetTrunk = 14
    cueTag = '代偿示范：肘部前移借力'
  }

  const elbowAngleDeg = 166 - (166 - targetMinElbow) * factor
  const driftDeg = 4 + (targetDrift - 4) * factor
  const trunkDeg = 2 + (targetTrunk - 2) * factor

  const lms = makeEmptyLandmarks()
  const hipMid = { x: 0.5, y: 0.56 }
  const torsoLen = 0.26
  const upperArmLen = 0.16
  const forearmLen = 0.15
  const trunkRad = degToRad(trunkDeg)
  const shoulderMid = {
    x: hipMid.x - torsoLen * Math.sin(trunkRad),
    y: hipMid.y - torsoLen * Math.cos(trunkRad),
  }

  const setPoint = (idx: number, x: number, y: number) => {
    lms[idx] = { x, y, z: 0, visibility: 0.96 }
  }

  const driftRad = degToRad(driftDeg)
  const buildArm = (sIdx: number, eIdx: number, wIdx: number, xOffset: number) => {
    const s = { x: shoulderMid.x + xOffset, y: shoulderMid.y }
    const e = {
      x: s.x + upperArmLen * Math.sin(driftRad),
      y: s.y + upperArmLen * Math.cos(driftRad),
    }
    const upperAngle = Math.atan2(s.y - e.y, s.x - e.x)
    const theta = degToRad(elbowAngleDeg)
    const w = {
      x: e.x + forearmLen * Math.cos(upperAngle + theta),
      y: e.y + forearmLen * Math.sin(upperAngle + theta),
    }
    setPoint(sIdx, s.x, s.y)
    setPoint(eIdx, e.x, e.y)
    setPoint(wIdx, w.x, w.y)
  }

  buildArm(
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.LEFT_ELBOW,
    POSE_LANDMARK_INDEX.LEFT_WRIST,
    -0.07,
  )
  buildArm(
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_ELBOW,
    POSE_LANDMARK_INDEX.RIGHT_WRIST,
    0.07,
  )

  setPoint(POSE_LANDMARK_INDEX.LEFT_HIP, hipMid.x - 0.07, hipMid.y)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_HIP, hipMid.x + 0.07, hipMid.y)
  setPoint(POSE_LANDMARK_INDEX.LEFT_KNEE, hipMid.x - 0.07, 0.72)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_KNEE, hipMid.x + 0.07, 0.72)
  setPoint(POSE_LANDMARK_INDEX.LEFT_ANKLE, hipMid.x - 0.07, 0.88)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_ANKLE, hipMid.x + 0.07, 0.88)

  return { landmarks: lms, cueTag }
}

function synthesizeSandboxShoulderPressLandmarks(elapsedSec: number): SandboxSynthFrame {
  const cycleSec = 2.3
  const repIdx = Math.min(3, Math.floor(elapsedSec / cycleSec))
  const u = (elapsedSec % cycleSec) / cycleSec
  const factor = smoothRepEnvelope(u)

  let targetMaxElbow = 172
  let targetTrunk = 6
  let cueTag = '标准过头推举示范'

  if (repIdx === 2) {
    targetMaxElbow = 142
    cueTag = '代偿示范：顶部未推直'
  } else if (repIdx === 3) {
    targetMaxElbow = 168
    targetTrunk = 32
    cueTag = '代偿示范：躯干过度后仰/侧倾'
  }

  const elbowAngleDeg = 84 + (targetMaxElbow - 84) * factor
  const trunkDeg = 3 + (targetTrunk - 3) * factor

  const lms = makeEmptyLandmarks()
  const hipMid = { x: 0.5, y: 0.6 }
  const torsoLen = 0.24
  const upperArmLen = 0.14
  const forearmLen = 0.14
  const trunkRad = degToRad(trunkDeg)
  const shoulderMid = {
    x: hipMid.x + torsoLen * Math.sin(trunkRad),
    y: hipMid.y - torsoLen * Math.cos(trunkRad),
  }

  const setPoint = (idx: number, x: number, y: number) => {
    lms[idx] = { x, y, z: 0, visibility: 0.96 }
  }

  const armElevationDeg = -10 + 75 * factor
  const buildPressArm = (sIdx: number, eIdx: number, wIdx: number, dir: -1 | 1) => {
    const s = { x: shoulderMid.x + dir * 0.08, y: shoulderMid.y }
    const elevRad = degToRad(armElevationDeg)
    const e = {
      x: s.x + dir * upperArmLen * Math.cos(elevRad),
      y: s.y - upperArmLen * Math.sin(elevRad),
    }
    const upperAngle = Math.atan2(s.y - e.y, s.x - e.x)
    const theta = degToRad(elbowAngleDeg)
    const w = {
      x: e.x + forearmLen * Math.cos(upperAngle + dir * theta),
      y: e.y + forearmLen * Math.sin(upperAngle + dir * theta),
    }
    setPoint(sIdx, s.x, s.y)
    setPoint(eIdx, e.x, e.y)
    setPoint(wIdx, w.x, w.y)
  }

  buildPressArm(
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.LEFT_ELBOW,
    POSE_LANDMARK_INDEX.LEFT_WRIST,
    -1,
  )
  buildPressArm(
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_ELBOW,
    POSE_LANDMARK_INDEX.RIGHT_WRIST,
    1,
  )

  setPoint(POSE_LANDMARK_INDEX.LEFT_HIP, hipMid.x - 0.07, hipMid.y)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_HIP, hipMid.x + 0.07, hipMid.y)
  setPoint(POSE_LANDMARK_INDEX.LEFT_KNEE, hipMid.x - 0.07, 0.74)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_KNEE, hipMid.x + 0.07, 0.74)
  setPoint(POSE_LANDMARK_INDEX.LEFT_ANKLE, hipMid.x - 0.07, 0.88)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_ANKLE, hipMid.x + 0.07, 0.88)

  return { landmarks: lms, cueTag }
}

function synthesizeSandboxLungeLandmarks(elapsedSec: number): SandboxSynthFrame {
  const cycleSec = 2.4
  const repIdx = Math.min(3, Math.floor(elapsedSec / cycleSec))
  const u = (elapsedSec % cycleSec) / cycleSec
  const factor = smoothRepEnvelope(u)

  let targetMinKnee = 90
  let targetTrunk = 14
  let cueTag = '标准弓箭步蹲示范'

  if (repIdx === 2) {
    targetMinKnee = 122
    cueTag = '代偿示范：下蹲深度不足'
  } else if (repIdx === 3) {
    targetMinKnee = 92
    targetTrunk = 42
    cueTag = '代偿示范：躯干过度前倾'
  }

  const kneeAngleDeg = 172 - (172 - targetMinKnee) * factor
  const trunkDeg = 6 + (targetTrunk - 6) * factor

  const lms = makeEmptyLandmarks()
  const thighLen = 0.2
  const shinLen = 0.2
  const torsoLen = 0.24

  const frontAnkle = { x: 0.38, y: 0.85 }
  const frontKnee = { x: 0.37, y: frontAnkle.y - shinLen }
  const shinAngle = Math.atan2(frontAnkle.y - frontKnee.y, frontAnkle.x - frontKnee.x)
  const thetaKneeRad = degToRad(kneeAngleDeg)
  const hip = {
    x: frontKnee.x + thighLen * Math.cos(shinAngle - thetaKneeRad),
    y: frontKnee.y + thighLen * Math.sin(shinAngle - thetaKneeRad),
  }

  // Rear leg staggered behind hip with slightly straighter knee
  const rearKnee = { x: hip.x + 0.14, y: Math.min(0.82, hip.y + 0.14 + factor * 0.06) }
  const rearAnkle = { x: rearKnee.x + 0.14, y: 0.84 }

  const trunkRad = degToRad(trunkDeg)
  const shoulder = {
    x: hip.x - torsoLen * Math.sin(trunkRad),
    y: hip.y - torsoLen * Math.cos(trunkRad),
  }

  const setPoint = (idx: number, x: number, y: number, vis = 0.96) => {
    lms[idx] = { x, y, z: 0, visibility: vis }
  }

  setPoint(POSE_LANDMARK_INDEX.LEFT_HIP, hip.x, hip.y)
  setPoint(POSE_LANDMARK_INDEX.LEFT_KNEE, frontKnee.x, frontKnee.y)
  setPoint(POSE_LANDMARK_INDEX.LEFT_ANKLE, frontAnkle.x, frontAnkle.y)

  setPoint(POSE_LANDMARK_INDEX.RIGHT_HIP, hip.x + 0.02, hip.y, 0.9)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_KNEE, rearKnee.x, rearKnee.y, 0.9)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_ANKLE, rearAnkle.x, rearAnkle.y, 0.9)

  setPoint(POSE_LANDMARK_INDEX.LEFT_SHOULDER, shoulder.x, shoulder.y)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_SHOULDER, shoulder.x + 0.02, shoulder.y, 0.9)
  setPoint(POSE_LANDMARK_INDEX.LEFT_ELBOW, shoulder.x + 0.03, shoulder.y + 0.12)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_ELBOW, shoulder.x + 0.05, shoulder.y + 0.12, 0.9)
  setPoint(POSE_LANDMARK_INDEX.LEFT_WRIST, shoulder.x + 0.02, shoulder.y + 0.22)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_WRIST, shoulder.x + 0.04, shoulder.y + 0.22, 0.9)

  return { landmarks: lms, cueTag }
}

function synthesizeSandboxGluteBridgeLandmarks(elapsedSec: number): SandboxSynthFrame {
  const cycleSec = 2.2
  const repIdx = Math.min(3, Math.floor(elapsedSec / cycleSec))
  const u = (elapsedSec % cycleSec) / cycleSec
  const factor = smoothRepEnvelope(u)

  const startHip = 118
  let peakHip = 174
  let endHip = 118
  let cueTag = '标准仰卧臀桥示范'

  if (repIdx === 2) {
    peakHip = 152
    cueTag = '代偿示范：顶峰髋部未充分伸直'
  } else if (repIdx === 3) {
    // Rep 3 lowers only to 144 deg instead of resetting <= 132 deg
    peakHip = 174
    endHip = 144
    cueTag = '代偿示范：下放未复位'
  }

  let hipAngleDeg: number
  if (u < 0.54) {
    hipAngleDeg = startHip + (peakHip - startHip) * factor
  } else {
    hipAngleDeg = endHip + (peakHip - endHip) * factor
  }

  const lms = makeEmptyLandmarks()
  const shoulder = { x: 0.26, y: 0.78 }
  const torsoLen = 0.24
  const thighLen = 0.22
  const liftFrac = Math.max(0, Math.min(1, (hipAngleDeg - 115) / 65))
  const torsoElevRad = degToRad(8 + liftFrac * 24)
  const hip = {
    x: shoulder.x + torsoLen * Math.cos(torsoElevRad),
    y: shoulder.y - torsoLen * Math.sin(torsoElevRad),
  }
  const hipToShoulderAngle = Math.atan2(shoulder.y - hip.y, shoulder.x - hip.x)
  const thetaHipRad = degToRad(hipAngleDeg)
  const knee = {
    x: hip.x + thighLen * Math.cos(hipToShoulderAngle + thetaHipRad),
    y: hip.y + thighLen * Math.sin(hipToShoulderAngle + thetaHipRad),
  }
  const ankle = { x: knee.x + 0.08, y: 0.82 }

  const setPair = (lIdx: number, rIdx: number, x: number, y: number) => {
    lms[lIdx] = { x, y, z: 0, visibility: 0.96 }
    lms[rIdx] = { x: x + 0.015, y: y - 0.01, z: 0, visibility: 0.92 }
  }

  setPair(POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_SHOULDER, shoulder.x, shoulder.y)
  setPair(POSE_LANDMARK_INDEX.LEFT_ELBOW, POSE_LANDMARK_INDEX.RIGHT_ELBOW, shoulder.x + 0.1, 0.8)
  setPair(POSE_LANDMARK_INDEX.LEFT_WRIST, POSE_LANDMARK_INDEX.RIGHT_WRIST, shoulder.x + 0.2, 0.81)
  setPair(POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.RIGHT_HIP, hip.x, hip.y)
  setPair(POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.RIGHT_KNEE, knee.x, knee.y)
  setPair(POSE_LANDMARK_INDEX.LEFT_ANKLE, POSE_LANDMARK_INDEX.RIGHT_ANKLE, ankle.x, ankle.y)

  return { landmarks: lms, cueTag }
}

const SANDBOX_SYNTHESIZERS: Readonly<
  Record<VisionExerciseCode, (elapsedSec: number) => SandboxSynthFrame>
> = {
  squat: synthesizeSandboxSquatLandmarks,
  pushup: synthesizeSandboxPushupLandmarks,
  bicep_curl: synthesizeSandboxBicepCurlLandmarks,
  shoulder_press: synthesizeSandboxShoulderPressLandmarks,
  lunge: synthesizeSandboxLungeLandmarks,
  glute_bridge: synthesizeSandboxGluteBridgeLandmarks,
}

function drawSandboxStudioFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: readonly NormalizedLandmark[],
  cueTag: string,
  exerciseCode: VisionExerciseCode,
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, height)
  grad.addColorStop(0, '#0B1220')
  grad.addColorStop(0.75, '#0F172A')
  grad.addColorStop(1, '#111827')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)'
  ctx.lineWidth = 1
  for (let x = 40; x < width; x += 40) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }
  for (let y = 40; y < height; y += 40) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
    ctx.stroke()
  }

  const floorY = Math.round(height * 0.85)
  ctx.strokeStyle = 'rgba(34, 197, 94, 0.28)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(width * 0.08, floorY)
  ctx.lineTo(width * 0.92, floorY)
  ctx.stroke()

  const ls = landmarks[POSE_LANDMARK_INDEX.LEFT_SHOULDER]
  const rs = landmarks[POSE_LANDMARK_INDEX.RIGHT_SHOULDER]
  const lh = landmarks[POSE_LANDMARK_INDEX.LEFT_HIP]
  const rh = landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP]
  if (ls && rs && lh && rh) {
    const isHorizontal = exerciseCode === 'pushup' || exerciseCode === 'glute_bridge'
    const headX = ((ls.x + rs.x) / 2) * width - (exerciseCode === 'glute_bridge' ? 24 : 0)
    const headY = ((ls.y + rs.y) / 2) * height - (isHorizontal ? 14 : 32)
    ctx.save()
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)'
    ctx.beginPath()
    ctx.arc(headX, headY, 18, 0, Math.PI * 2)
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(ls.x * width, ls.y * height)
    ctx.lineTo(rs.x * width, rs.y * height)
    ctx.lineTo(rh.x * width, rh.y * height)
    ctx.lineTo(lh.x * width, lh.y * height)
    ctx.closePath()
    ctx.fillStyle = 'rgba(100, 116, 139, 0.26)'
    ctx.fill()
    ctx.restore()
  }

  ctx.save()
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)'
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(14, 14, 320, 32, 8)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#E2E8F0'
  ctx.font = '600 13px "Inter", "Microsoft YaHei", sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillText(`SANDBOX STREAM · ${cueTag}`, 26, 30)
  ctx.restore()
}

export class PoseWorkoutRunner {
  private readonly callbacks: PoseRunnerCallbacks
  private readonly speaker = new VoiceCoachSpeaker()
  private readonly capturer = new OffscreenSnapshotCapturer(MAX_SNAPSHOTS_PER_SESSION)

  private landmarker: PoseLandmarker | null = null
  private engineStatus: PoseEngineStatus = 'idle'

  private readonly cameraSession = new CameraRecordingSession()
  private readonly compositeRecorder = new CameraCompositeRecorder()
  private recordedVideo: RecordedVideoArtifact | null = null
  private recordingCaptureFailed = false
  private recordingStartedAtIso: string | null = null
  private recordingEndedAtIso: string | null = null

  private videoEl: HTMLVideoElement | null = null
  private overlayCanvas: HTMLCanvasElement | null = null

  private exerciseCode: VisionExerciseCode = 'squat'
  private sourceMode: VideoSourceMode = 'sandbox_preset'
  private targetReps = 8
  private stateMachine: ExerciseStateMachine = createExerciseStateMachine('squat')

  private running = false
  private rafId: number | null = null
  private lastVideoTime = -1
  private lastDetectTsMs = 0
  /**
   * MediaPipe VIDEO mode requires strictly increasing frame timestamps for the entire
   * lifetime of the landmarker. Keep this sequence independent from the playback timeline:
   * seek / replay / reset-set / source or exercise switches must never rewind it.
   */
  private lastPoseInputTsMs = 0

  private readonly clock = new PlaybackClock()
  private sourceDurationMs = 0
  private lastTelemetry: LiveTelemetrySnapshot | null = null

  private activeMediaStream: MediaStream | null = null
  private activeObjectUrl: string | null = null
  private syntheticCanvas: HTMLCanvasElement | null = null
  private usingBuiltInSyntheticStream = false

  private sessionStartedAtIso: string | null = null
  private toastIdSeq = 0
  private halfwayAnnounced = false
  private targetCompleteAnnounced = false

  private frameTimestamps: number[] = []
  private totalRenderedFrames = 0
  private fpsStartMs = 0

  constructor(callbacks: PoseRunnerCallbacks) {
    this.callbacks = callbacks
  }

  get voiceSupported(): boolean {
    return this.speaker.isSupported
  }

  get isMuted(): boolean {
    return this.speaker.isMuted
  }

  setMuted(muted: boolean): void {
    this.speaker.setMuted(muted)
  }

  setTargetReps(targetReps: number): void {
    this.targetReps = Math.max(1, targetReps)
  }

  attachElements(videoEl: HTMLVideoElement, overlayCanvas: HTMLCanvasElement): void {
    if (this.videoEl && this.videoEl !== videoEl) {
      this.videoEl.removeEventListener('ended', this.handleVideoEnded)
    }
    this.videoEl = videoEl
    this.overlayCanvas = overlayCanvas
    this.videoEl.addEventListener('ended', this.handleVideoEnded)
  }

  /** Returns the completed local recording artifact (blob + ObjectURL) if available. */
  getRecordingArtifact(): RecordedVideoArtifact | null {
    return this.recordedVideo
  }

  private get recordingSupported(): boolean {
    return CameraCompositeRecorder.isSupported() && !this.recordingCaptureFailed
  }

  private get exposedPlaybackStatus(): PlaybackStatus {
    if (this.sourceMode === 'camera') {
      return this.cameraSession.exposedPlaybackStatus
    }
    return this.clock.status
  }

  private get displayedElapsedMs(): number {
    if (this.sourceMode === 'camera' && this.cameraSession.isPreview) {
      return 0
    }
    return this.clock.activeElapsedMs
  }

  private clearRecordedVideo(): void {
    if (this.recordedVideo) {
      URL.revokeObjectURL(this.recordedVideo.objectUrl)
      this.recordedVideo = null
    }
  }

  /** Start formal camera recording from preview: resets all pre-start analysis records. */
  async startCameraRecording(): Promise<boolean> {
    if (!this.videoEl || this.sourceMode !== 'camera') return false
    if (!this.cameraSession.start()) return false

    this.clearRecordedVideo()
    this.recordingCaptureFailed = false
    const now = performance.now()
    this.clock.start(now, { durationMs: 0 })
    this.resetAnalysisState(now)
    this.recordingStartedAtIso = this.sessionStartedAtIso ?? new Date().toISOString()
    this.recordingEndedAtIso = null

    if (CameraCompositeRecorder.isSupported()) {
      let started = false
      try {
        started = this.compositeRecorder.start(this.videoEl)
      } catch {
        started = false
      }
      if (!started) {
        this.recordingCaptureFailed = true
      }
    }
    if (this.videoEl.paused) {
      try {
        await this.videoEl.play()
      } catch {
        // Ignore autoplay rejection: the preview stream keeps driving the loop.
      }
    }
    this.resetFpsWindow(now)
    if (!this.running) {
      this.startLoop()
    }
    this.emitIdleTelemetry()
    return true
  }

  pauseCameraRecording(): void {
    if (this.sourceMode !== 'camera' || !this.cameraSession.pause()) return
    const now = performance.now()
    const pausedOk = this.clock.pause(now)
    if (!pausedOk) {
      this.cameraSession.resume()
      return
    }
    this.stopLoop()
    this.speaker.cancelPending()
    if (this.videoEl && !this.usingBuiltInSyntheticStream) {
      this.videoEl.pause()
    }
    this.compositeRecorder.pause()
    this.emitTransportTelemetry()
  }

  resumeCameraRecording(): void {
    if (this.sourceMode !== 'camera' || !this.cameraSession.resume()) return
    const now = performance.now()
    this.clock.resume(now)
    this.resetFpsWindow(now)
    if (this.videoEl && !this.usingBuiltInSyntheticStream) {
      void this.videoEl.play().catch(() => {
        this.cameraSession.pause()
        this.clock.pause(performance.now())
        this.compositeRecorder.pause()
        this.stopLoop()
        this.emitTransportTelemetry()
      })
    }
    this.compositeRecorder.resume()
    this.startLoop()
    this.emitTransportTelemetry()
  }

  async finishCameraRecording(): Promise<RecordedVideoArtifact | null> {
    if (this.sourceMode !== 'camera' || !this.cameraSession.finish()) return null
    const now = performance.now()
    this.clock.markEnded(now)
    this.stopLoop()
    this.speaker.cancelPending()
    if (this.videoEl && !this.usingBuiltInSyntheticStream) {
      this.videoEl.pause()
    }
    this.recordingEndedAtIso = new Date().toISOString()
    const durationMs = Math.max(0, Math.round(this.clock.activeElapsedMs))

    let artifact: RecordedVideoArtifact | null = null
    if (this.compositeRecorder.isActive) {
      artifact = await this.compositeRecorder.stop(durationMs)
      if (artifact) {
        this.clearRecordedVideo()
        this.recordedVideo = artifact
      } else {
        this.recordingCaptureFailed = true
      }
    }
    this.emitTransportTelemetry()
    return artifact
  }

  private get transportKind(): TransportKind {
    return this.sourceMode === 'camera' ? 'live' : 'seekable'
  }

  /** Space key / primary control button entry: playing -> pause, paused -> resume, ended -> replay. */
  togglePlayback(): void {
    if (this.sourceMode === 'camera') {
      if (this.cameraSession.isRecording) {
        this.pauseCameraRecording()
      } else if (this.cameraSession.isPaused) {
        this.resumeCameraRecording()
      }
      return
    }
    const status = this.clock.status
    if (status === 'playing') {
      this.pausePlayback()
    } else if (status === 'paused') {
      this.resumePlayback()
    } else if (status === 'ended') {
      this.replayPlayback()
    }
  }

  pausePlayback(): void {
    if (this.sourceMode === 'camera') {
      this.pauseCameraRecording()
      return
    }
    if (this.clock.status !== 'playing') return
    const now = performance.now()
    const pausedOk = this.clock.pause(now)
    if (!pausedOk) {
      // Reached the end exactly on the pause tick.
      this.handlePlaybackEnded()
      return
    }
    this.stopLoop()
    this.speaker.cancelPending()
    if (this.videoEl && !this.usingBuiltInSyntheticStream) {
      this.videoEl.pause()
    }
    this.emitTransportTelemetry()
  }

  resumePlayback(): void {
    if (this.sourceMode === 'camera') {
      this.resumeCameraRecording()
      return
    }
    if (this.clock.status !== 'paused') return
    const now = performance.now()
    this.clock.resume(now)
    this.resetFpsWindow(now)
    if (this.videoEl && !this.usingBuiltInSyntheticStream) {
      void this.videoEl.play().catch(() => {
        // Autoplay rejection: revert to a consistent frozen state.
        this.clock.pause(performance.now())
        this.stopLoop()
        this.emitTransportTelemetry()
      })
    }
    this.startLoop()
    this.emitTransportTelemetry()
  }

  replayPlayback(): void {
    if (this.sourceMode === 'camera') return
    if (!this.clock.isSeekable) return
    this.seekTo(0)
  }

  /**
   * Repositions a seekable demo timeline. Seeking restarts the current set analysis
   * (state machine, counters, snapshots, speech cooldown and effective timer) from the target point.
   */
  seekTo(positionMs: number): void {
    if (!this.videoEl) return
    const status = this.clock.status
    if (status === 'idle' || !this.clock.isSeekable) return

    const now = performance.now()
    this.clock.seek(positionMs, now)
    this.resetAnalysisState(now)
    const targetMs = this.clock.position

    if (this.usingBuiltInSyntheticStream) {
      this.renderSyntheticFrame(targetMs)
    } else {
      try {
        this.videoEl.currentTime = targetMs / 1000
      } catch {
        // Ignore transient seek errors while the media element is loading
      }
    }

    const nextStatus = this.clock.status
    if (nextStatus === 'playing') {
      if (!this.usingBuiltInSyntheticStream) {
        void this.videoEl.play().catch(() => {
          this.clock.pause(performance.now())
          this.stopLoop()
          this.emitTransportTelemetry()
        })
      }
      this.resetFpsWindow(now)
      this.startLoop()
    } else {
      // Paused or sought straight to the end: no inference loop may keep running.
      this.stopLoop()
      if (!this.usingBuiltInSyntheticStream) {
        this.videoEl.pause()
      }
      if (nextStatus === 'ended') {
        this.speaker.cancelPending()
      }
    }

    this.emitIdleTelemetry()
  }

  async initializeModel(): Promise<void> {
    if (this.landmarker || this.engineStatus === 'loading') {
      return
    }
    this.engineStatus = 'loading'
    this.callbacks.onEngineStatus('loading', '正在加载本地 MediaPipe Pose 模型...')

    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH)
      try {
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: MEDIAPIPE_MODEL_PATH,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        })
      } catch {
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: MEDIAPIPE_MODEL_PATH,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        })
      }

      this.engineStatus = 'ready'
      this.callbacks.onEngineStatus('ready', 'MediaPipe Pose 端侧引擎就绪（零云端传输）')
    } catch {
      this.engineStatus = 'fallback_only'
      this.callbacks.onEngineStatus(
        'fallback_only',
        '端侧 WebGL/WASM 初始化受限，沙盒演示流仍可正常运行状态机与纠偏闭环',
      )
    }
  }

  setExercise(exerciseCode: VisionExerciseCode): void {
    this.exerciseCode = exerciseCode
    this.stateMachine = createExerciseStateMachine(exerciseCode)
    this.resetWorkoutState()
  }

  private resetAnalysisState(nowPerfMs: number): void {
    this.stateMachine.reset()
    this.capturer.reset()
    this.speaker.reset()
    this.sessionStartedAtIso = new Date().toISOString()
    this.halfwayAnnounced = false
    this.targetCompleteAnnounced = false
    this.lastDetectTsMs = 0
    this.lastVideoTime = -1
    this.resetFpsWindow(nowPerfMs)
    this.clearOverlayCanvas()
  }

  private resetFpsWindow(nowPerfMs: number): void {
    this.fpsStartMs = nowPerfMs
    this.totalRenderedFrames = 0
    this.frameTimestamps = []
  }

  /**
   * Camera-only reset: stop/discard any active or completed recording, clear analysis
   * records and return to preview while keeping the live stream and inference loop alive.
   */
  private resetCameraPreviewState(): void {
    if (this.cameraSession.isRecording || this.cameraSession.isPaused) {
      this.compositeRecorder.cancel()
    }
    this.clearRecordedVideo()
    this.recordingCaptureFailed = false
    this.recordingStartedAtIso = null
    this.recordingEndedAtIso = null
    this.cameraSession.reset()
    this.cameraSession.enterPreview()

    const now = performance.now()
    this.clock.start(now, { durationMs: 0 })
    this.stateMachine.reset()
    this.capturer.reset()
    this.speaker.reset()
    this.sessionStartedAtIso = null
    this.halfwayAnnounced = false
    this.targetCompleteAnnounced = false
    this.lastDetectTsMs = 0
    this.lastVideoTime = -1
    this.resetFpsWindow(now)
    this.clearOverlayCanvas()
    if (this.videoEl?.paused) {
      void this.videoEl.play().catch(() => {
        // Ignore autoplay rejection: preview frames resume on the next user gesture.
      })
    }
    if (!this.running) {
      this.startLoop()
    }
    this.emitIdleTelemetry()
  }

  /**
   * "重置本组": clears analysis and restarts the active demo from 00:00 in playing state
   * (exits pause / ended states for seekable timelines, resumes a frozen camera stream).
   */
  resetWorkoutState(): void {
    if (this.sourceMode === 'camera') {
      this.resetCameraPreviewState()
      return
    }
    const now = performance.now()
    const status = this.clock.status
    if (status === 'idle' || !this.videoEl) {
      this.resetAnalysisState(now)
      this.emitIdleTelemetry()
      return
    }

    if (this.clock.isSeekable) {
      this.clock.start(now, { durationMs: this.sourceDurationMs })
      this.resetAnalysisState(now)
      if (this.usingBuiltInSyntheticStream) {
        this.renderSyntheticFrame(0)
      } else {
        try {
          this.videoEl.currentTime = 0
        } catch {
          // Ignore transient seek errors while the media element is loading
        }
        void this.videoEl.play().catch(() => {
          this.clock.pause(performance.now())
          this.emitTransportTelemetry()
        })
      }
      this.startLoop()
      this.emitIdleTelemetry()
      return
    }

    // Media without readable duration (camera sources return earlier): restart from the beginning.
    this.clock.start(now, { durationMs: 0 })
    this.resetAnalysisState(now)
    try {
      this.videoEl.currentTime = 0
    } catch {
      // Ignore transient seek errors while the media element is loading
    }
    void this.videoEl.play().catch(() => {
      this.clock.pause(performance.now())
      this.emitTransportTelemetry()
    })
    this.startLoop()
    this.emitIdleTelemetry()
  }

  private renderSyntheticFrame(elapsedMs: number): NormalizedLandmark[] {
    const elapsedSec = Math.max(0, elapsedMs) / 1000
    const synth = SANDBOX_SYNTHESIZERS[this.exerciseCode](elapsedSec)
    if (this.syntheticCanvas) {
      const sCtx = this.syntheticCanvas.getContext('2d')
      if (sCtx) {
        drawSandboxStudioFrame(
          sCtx,
          this.syntheticCanvas.width,
          this.syntheticCanvas.height,
          synth.landmarks,
          synth.cueTag,
          this.exerciseCode,
        )
      }
    }
    return synth.landmarks
  }

  private waitForVideoDuration(videoEl: HTMLVideoElement, timeoutMs = 4000): Promise<number> {
    return new Promise((resolve) => {
      const readDurationMs = (): number => {
        const d = videoEl.duration
        return Number.isFinite(d) && d > 0 ? d * 1000 : 0
      }
      if (videoEl.readyState >= 1) {
        resolve(readDurationMs())
        return
      }
      let settled = false
      const finish = (value: number): void => {
        if (settled) return
        settled = true
        videoEl.removeEventListener('loadedmetadata', onMeta)
        videoEl.removeEventListener('error', onError)
        clearTimeout(timer)
        resolve(value)
      }
      const onMeta = (): void => finish(readDurationMs())
      const onError = (): void => finish(0)
      const timer = setTimeout(() => finish(readDurationMs()), timeoutMs)
      videoEl.addEventListener('loadedmetadata', onMeta)
      videoEl.addEventListener('error', onError)
    })
  }

  private handleVideoEnded = (): void => {
    if (this.sourceMode === 'camera' || this.usingBuiltInSyntheticStream) return
    if (this.clock.status === 'idle' || this.clock.status === 'ended') return
    this.clock.markEnded(performance.now())
    this.handlePlaybackEnded()
  }

  private handlePlaybackEnded(): void {
    this.stopLoop()
    this.speaker.cancelPending()
    if (this.videoEl && !this.usingBuiltInSyntheticStream) {
      this.videoEl.pause()
    }
    this.emitTransportTelemetry()
  }

  private clearOverlayCanvas(): void {
    if (!this.overlayCanvas) return
    const ctx = this.overlayCanvas.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height)
    }
  }

  stopCurrentMedia(): void {
    this.stopLoop()
    this.compositeRecorder.cancel()
    this.clearRecordedVideo()
    this.cameraSession.reset()
    this.recordingCaptureFailed = false
    this.recordingStartedAtIso = null
    this.recordingEndedAtIso = null
    this.usingBuiltInSyntheticStream = false
    this.clock.stop()
    this.sourceDurationMs = 0

    if (this.activeMediaStream) {
      for (const track of this.activeMediaStream.getTracks()) {
        track.stop()
      }
      this.activeMediaStream = null
    }

    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl)
      this.activeObjectUrl = null
    }

    if (this.videoEl) {
      this.videoEl.pause()
      this.videoEl.srcObject = null
      this.videoEl.removeAttribute('src')
      this.videoEl.load()
    }

    this.syntheticCanvas = null
    this.lastVideoTime = -1
    this.clearOverlayCanvas()
  }

  async startCameraSource(): Promise<boolean> {
    if (!this.videoEl) return false
    this.stopCurrentMedia()
    this.sourceMode = 'camera'
    this.callbacks.onSourceError(null)
    this.resetAnalysisState(performance.now())
    this.emitIdleTelemetry()

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.callbacks.onSourceError(
        '当前浏览器环境不支持摄像头调用（请使用 localhost/HTTPS 或切换至「沙盒预录视频流」继续体验）。',
      )
      this.emitIdleTelemetry()
      return false
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      })

      this.activeMediaStream = stream
      this.videoEl.srcObject = stream
      this.videoEl.loop = false
      this.videoEl.muted = true
      await this.videoEl.play()

      await this.initializeModel()
      this.sourceDurationMs = 0
      this.resetCameraPreviewState()
      return true
    } catch (err) {
      const name = err instanceof Error ? err.name : ''
      let friendly = '无法访问摄像头，已暂停实时采集。可点击下方按钮一键切换至沙盒预录视频流。'
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        friendly = '未获得摄像头授权，请在浏览器地址栏允许访问，或一键切回「沙盒预录视频流」演示。'
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        friendly = '未检测到可用摄像头设备，建议切换至「沙盒预录视频流」或上传本地训练视频。'
      } else if (name === 'NotReadableError') {
        friendly = '摄像头正被其他应用占用，请关闭占用程序或切换至「沙盒预录视频流」。'
      }
      this.callbacks.onSourceError(friendly)
      this.emitIdleTelemetry()
      return false
    }
  }

  async startSandboxPresetSource(exerciseCode: VisionExerciseCode): Promise<void> {
    if (!this.videoEl) return
    this.stopCurrentMedia()
    this.exerciseCode = exerciseCode
    this.stateMachine = createExerciseStateMachine(exerciseCode)
    this.sourceMode = 'sandbox_preset'
    this.callbacks.onSourceError(null)
    this.resetAnalysisState(performance.now())
    this.emitIdleTelemetry()

    const strategy = getExerciseStrategy(exerciseCode)
    const presetUrl = strategy.sandboxVideoPath

    let hasRealVideoAsset = false
    try {
      const head = await fetch(presetUrl, { method: 'HEAD' })
      const contentType = head.headers.get('content-type') ?? ''
      hasRealVideoAsset = head.ok && contentType.startsWith('video/')
    } catch {
      hasRealVideoAsset = false
    }

    await this.initializeModel()

    if (hasRealVideoAsset) {
      this.usingBuiltInSyntheticStream = false
      this.videoEl.src = presetUrl
      this.videoEl.loop = false
      this.videoEl.muted = true
      const durationMs = await this.waitForVideoDuration(this.videoEl)
      this.sourceDurationMs = durationMs
      try {
        await this.videoEl.play()
      } catch {
        this.callbacks.onSourceError(
          '无法播放预录测试视频，请检查视频资产格式或切换至内置标定演示流。',
        )
        this.emitIdleTelemetry()
        return
      }
      this.clock.start(performance.now(), { durationMs: this.sourceDurationMs })
      this.startLoop()
      return
    }

    // Seamless built-in 30 FPS biomechanical sandbox stream piped into <video>.
    // Plays a finite scripted set once (standards + error reps), then stops at the end for replay.
    this.usingBuiltInSyntheticStream = true
    const synthCanvas = document.createElement('canvas')
    synthCanvas.width = 640
    synthCanvas.height = 360
    this.syntheticCanvas = synthCanvas
    this.sourceDurationMs = strategy.sandboxScriptDurationMs
    this.renderSyntheticFrame(0)

    if (typeof synthCanvas.captureStream === 'function') {
      const stream = synthCanvas.captureStream(30)
      this.activeMediaStream = stream
      this.videoEl.srcObject = stream
      this.videoEl.loop = false
      this.videoEl.muted = true
      await this.videoEl.play().catch(() => {
        // Autoplay may be deferred until first interaction; loop still drives canvas safely
      })
    }

    this.clock.start(performance.now(), { durationMs: this.sourceDurationMs })
    this.startLoop()
  }

  async startUploadedVideoSource(file: File): Promise<void> {
    if (!this.videoEl) return
    this.stopCurrentMedia()
    this.sourceMode = 'sandbox_upload'
    this.callbacks.onSourceError(null)
    this.resetAnalysisState(performance.now())
    this.emitIdleTelemetry()

    await this.initializeModel()

    const objectUrl = URL.createObjectURL(file)
    this.activeObjectUrl = objectUrl
    this.usingBuiltInSyntheticStream = false
    this.videoEl.src = objectUrl
    this.videoEl.loop = false
    this.videoEl.muted = true
    const durationMs = await this.waitForVideoDuration(this.videoEl)
    this.sourceDurationMs = durationMs
    try {
      await this.videoEl.play()
    } catch {
      this.callbacks.onSourceError('无法解码播放所选视频文件，请确认其为浏览器支持的 MP4 / WebM 格式。')
      this.emitIdleTelemetry()
      return
    }
    this.clock.start(performance.now(), { durationMs: this.sourceDurationMs })
    this.startLoop()
  }

  private startLoop(): void {
    if (this.running) return
    this.running = true
    this.resetFpsWindow(performance.now())
    this.rafId = window.requestAnimationFrame(this.tick)
  }

  private stopLoop(): void {
    this.running = false
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  private tick = (nowPerfMs: number): void => {
    if (!this.running) return

    const shouldContinue = this.processCurrentFrame(nowPerfMs)
    if (!shouldContinue) {
      this.handlePlaybackEnded()
      return
    }

    if (this.running) {
      this.rafId = window.requestAnimationFrame(this.tick)
    }
  }

  private processCurrentFrame(nowPerfMs: number): boolean {
    const videoEl = this.videoEl
    const overlayCanvas = this.overlayCanvas
    if (!videoEl || !overlayCanvas) return false

    const externalTimeline = !this.usingBuiltInSyntheticStream && this.sourceMode !== 'camera'
    this.clock.tick(nowPerfMs, { advancePosition: !externalTimeline })
    if (externalTimeline && videoEl.readyState >= 2 && Number.isFinite(videoEl.currentTime)) {
      this.clock.syncPosition(videoEl.currentTime * 1000)
    }
    if (this.clock.status === 'ended') {
      return false
    }

    this.totalRenderedFrames += 1
    this.frameTimestamps.push(nowPerfMs)
    const oneSecAgo = nowPerfMs - 1000
    while (this.frameTimestamps.length > 0 && (this.frameTimestamps[0] ?? 0) < oneSecAgo) {
      this.frameTimestamps.shift()
    }
    const currentFps = this.frameTimestamps.length
    const totalElapsedSec = Math.max(0.25, (nowPerfMs - this.fpsStartMs) / 1000)
    const averageFps = Math.round((this.totalRenderedFrames / totalElapsedSec) * 10) / 10

    let landmarks: NormalizedLandmark[] = []
    let trackingBadge: TrackingEngineBadge = 'mediapipe_live'

    // Frame timestamps come from the effective playback clock (paused time excluded).
    const detectTsMs = Math.max(Math.round(this.clock.position), this.lastDetectTsMs + 1)
    this.lastDetectTsMs = detectTsMs

    if (this.usingBuiltInSyntheticStream && this.syntheticCanvas) {
      landmarks = this.renderSyntheticFrame(this.clock.position)
      trackingBadge = 'sandbox_calibrated'
    } else if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      if (videoEl.currentTime !== this.lastVideoTime || this.sourceMode === 'camera') {
        this.lastVideoTime = videoEl.currentTime
        if (this.landmarker) {
          const poseInputTsMs = nextMonotonicTimestamp(this.lastPoseInputTsMs, nowPerfMs)
          this.lastPoseInputTsMs = poseInputTsMs
          try {
            const result = this.landmarker.detectForVideo(videoEl, poseInputTsMs)
            const firstPose = result.landmarks[0]
            if (firstPose && firstPose.length > 0) {
              landmarks = firstPose.map((lm) => ({
                x: lm.x,
                y: lm.y,
                z: lm.z,
                visibility: typeof lm.visibility === 'number' ? lm.visibility : 1.0,
              }))
            }
          } catch {
            // Skip transient frame inference error without breaking RAF loop
          }
        }
      }
    }

    const targetW = videoEl.videoWidth || this.syntheticCanvas?.width || 640
    const targetH = videoEl.videoHeight || this.syntheticCanvas?.height || 360
    if (overlayCanvas.width !== targetW || overlayCanvas.height !== targetH) {
      overlayCanvas.width = targetW
      overlayCanvas.height = targetH
    }

    const ctx = overlayCanvas.getContext('2d')
    if (!ctx) return false
    ctx.clearRect(0, 0, targetW, targetH)

    // Polymorphic pure state machine execution via Exercise Registry
    const output = this.stateMachine.processFrame(landmarks, detectTsMs)
    const strategy = getExerciseStrategy(this.exerciseCode)

    const mirrorX = this.sourceMode === 'camera'
    const renderOpts = {
      landmarks,
      exerciseCode: this.exerciseCode,
      activeSide: output.metrics.activeSide,
      activeErrors: output.activeErrors,
      highlightSegments: output.highlightSegments,
      mirrorX,
    }

    renderPoseOverlay(ctx, targetW, targetH, renderOpts)
    if (this.sourceMode === 'camera' && this.cameraSession.allowsVideoFrames) {
      this.compositeRecorder.drawFrame(videoEl, renderOpts)
    }

    const primaryAngleDeg = output.metrics.primaryAngleDeg
    const secondaryAngleDeg = output.metrics.secondaryAngleDeg
    const tertiaryMetricValue = output.metrics.tertiaryMetricValue
    const kneeAnkleRatio = this.exerciseCode === 'squat' ? tertiaryMetricValue : null

    let angleBadgeText = ''
    if (primaryAngleDeg !== null) {
      angleBadgeText = `${strategy.metricsDisplay.primaryShortBadge} ${Math.round(primaryAngleDeg)}°`
      if (secondaryAngleDeg !== null) {
        angleBadgeText += ` · ${strategy.metricsDisplay.secondaryShortBadge} ${Math.round(secondaryAngleDeg)}°`
      }
    }

    const snapshotsAllowed =
      this.sourceMode !== 'camera' || this.cameraSession.allowsSnapshots
    if (snapshotsAllowed && output.snapshotSignal.shouldCapture) {
      const frameSource: HTMLVideoElement | HTMLCanvasElement =
        this.usingBuiltInSyntheticStream && this.syntheticCanvas ? this.syntheticCanvas : videoEl
      this.capturer.handleSignal(
        output.snapshotSignal,
        frameSource,
        renderOpts,
        angleBadgeText,
        detectTsMs,
      )
    }

    for (const errCode of output.newlyTriggeredErrors) {
      const meta = FORM_ERROR_METADATA[errCode]
      this.speaker.notify(errCode, meta.voiceCue, detectTsMs, (cueText) => {
        this.pushToast(errCode, `${meta.label}：${cueText}`, 'error', false, detectTsMs)
      })
    }

    if (output.completedRep) {
      const count = output.repCount
      const halfway = Math.ceil(this.targetReps / 2)
      if (!this.halfwayAnnounced && this.targetReps >= 4 && count === halfway && count < this.targetReps) {
        this.halfwayAnnounced = true
        this.speaker.notify('MILESTONE_HALFWAY', '已完成一半，保持呼吸与核心稳定', detectTsMs, (cue) => {
          this.pushToast('MILESTONE_HALFWAY', cue, 'milestone', !this.speaker.isMuted && this.speaker.isSupported, detectTsMs)
        })
      }
      if (!this.targetCompleteAnnounced && count === this.targetReps) {
        this.targetCompleteAnnounced = true
        this.speaker.notify('MILESTONE_COMPLETE', '本组目标次数已完成，可以点击结束并生成复盘报告', detectTsMs, (cue) => {
          this.pushToast('MILESTONE_COMPLETE', cue, 'milestone', !this.speaker.isMuted && this.speaker.isSupported, detectTsMs)
        })
      }
    }

    const summary = this.stateMachine.getSessionSummary()
    const completedReps = this.stateMachine.getCompletedReps()

    const snapshot: LiveTelemetrySnapshot = {
      exerciseCode: this.exerciseCode,
      phase: output.phase,
      repCount: output.repCount,
      trackingLost: output.trackingLost,
      activeErrors: output.activeErrors,
      primaryAngleDeg,
      secondaryAngleDeg,
      tertiaryMetricValue,
      kneeAnkleRatio,
      activeSide: output.metrics.activeSide,
      currentFps,
      averageFps,
      elapsedMs: Math.round(this.displayedElapsedMs),
      lastCompletedRep: output.completedRep,
      completedReps,
      sessionSummary: summary,
      snapshots: this.capturer.getAllSnapshots(),
      trackingBadge,
      playbackStatus: this.exposedPlaybackStatus,
      transportKind: this.transportKind,
      positionMs: Math.round(this.clock.position),
      durationMs: Math.round(this.clock.duration),
      recordingStatus: this.cameraSession.status,
      recordingSupported: this.recordingSupported,
      localRecordingUrl: this.recordedVideo?.objectUrl ?? null,
      recordingSizeBytes: this.recordedVideo?.sizeBytes ?? null,
    }
    this.lastTelemetry = snapshot
    this.callbacks.onTelemetry(snapshot)

    if (
      this.sourceMode === 'camera' &&
      this.cameraSession.isRecording &&
      this.clock.activeElapsedMs >= MAX_CAMERA_RECORDING_MS
    ) {
      void this.finishCameraRecording()
    }
    return true
  }

  private pushToast(
    eventKey: string,
    message: string,
    severity: CoachingToastItem['severity'],
    spoken: boolean,
    timestampMs: number,
  ): void {
    this.toastIdSeq += 1
    this.callbacks.onToast({
      id: this.toastIdSeq,
      timestampMs,
      eventKey,
      message,
      severity,
      spoken: spoken || (!this.speaker.isMuted && this.speaker.isSupported),
    })
  }

  private emitIdleTelemetry(): void {
    const summary = this.stateMachine.getSessionSummary()
    const snapshot: LiveTelemetrySnapshot = {
      exerciseCode: this.exerciseCode,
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
      elapsedMs: Math.round(this.displayedElapsedMs),
      lastCompletedRep: null,
      completedReps: [],
      sessionSummary: summary,
      snapshots: [],
      trackingBadge: this.usingBuiltInSyntheticStream ? 'sandbox_calibrated' : 'mediapipe_live',
      playbackStatus: this.exposedPlaybackStatus,
      transportKind: this.transportKind,
      positionMs: Math.round(this.clock.position),
      durationMs: Math.round(this.clock.duration),
      recordingStatus: this.cameraSession.status,
      recordingSupported: this.recordingSupported,
      localRecordingUrl: this.recordedVideo?.objectUrl ?? null,
      recordingSizeBytes: this.recordedVideo?.sizeBytes ?? null,
    }
    this.lastTelemetry = snapshot
    this.callbacks.onTelemetry(snapshot)
  }

  /** Re-emits the frozen last snapshot with updated transport fields (pause / resume / ended). */
  private emitTransportTelemetry(): void {
    if (!this.lastTelemetry) {
      this.emitIdleTelemetry()
      return
    }
    const status = this.exposedPlaybackStatus
    const snapshot: LiveTelemetrySnapshot = {
      ...this.lastTelemetry,
      playbackStatus: status,
      transportKind: this.transportKind,
      positionMs: Math.round(this.clock.position),
      durationMs: Math.round(this.clock.duration),
      elapsedMs: Math.round(this.displayedElapsedMs),
      currentFps: status === 'playing' ? this.lastTelemetry.currentFps : 0,
      recordingStatus: this.cameraSession.status,
      recordingSupported: this.recordingSupported,
      localRecordingUrl: this.recordedVideo?.objectUrl ?? null,
      recordingSizeBytes: this.recordedVideo?.sizeBytes ?? null,
    }
    this.lastTelemetry = snapshot
    this.callbacks.onTelemetry(snapshot)
  }

  buildSessionCreatePayload(
    personaKey: PersonaKey,
    workoutPlanId: number | null = null,
    rpeScore: number | null = null,
  ): SessionCreateRequest | null {
    if (this.sourceMode === 'camera' && !this.cameraSession.canArchive) {
      return null
    }
    const completedReps = this.stateMachine.getCompletedReps()
    if (completedReps.length === 0) {
      return null
    }

    const endedAt =
      this.sourceMode === 'camera' && this.recordingEndedAtIso
        ? new Date(this.recordingEndedAtIso)
        : new Date()
    const startedAtIso =
      this.sourceMode === 'camera'
        ? (this.recordingStartedAtIso ?? new Date(endedAt.getTime() - 5000).toISOString())
        : (this.sessionStartedAtIso ?? new Date(endedAt.getTime() - 5000).toISOString())
    // Effective playback/analysis duration: paused intervals are excluded.
    const totalDurationMs = Math.max(500, Math.round(this.clock.activeElapsedMs))

    const inputSource: InputSource = this.sourceMode === 'camera' ? 'camera' : 'sandbox_video'

    const repsPayload = completedReps.map((rep) => {
      const snap = this.capturer.getSnapshotForRep(rep.repIndex)
      return toRepMetricInputPayload(rep, snap ? snap.dataUrl : null)
    })

    return {
      persona_key: personaKey,
      workout_plan_id: workoutPlanId,
      exercise_code: this.exerciseCode,
      input_source: inputSource,
      started_at: startedAtIso,
      ended_at: endedAt.toISOString(),
      total_duration_ms: totalDurationMs,
      rpe_score: rpeScore,
      reps: repsPayload,
    }
  }

  dispose(): void {
    this.stopCurrentMedia()
    if (this.videoEl) {
      this.videoEl.removeEventListener('ended', this.handleVideoEnded)
    }
    this.speaker.reset()
    this.capturer.reset()
    if (this.landmarker) {
      this.landmarker.close()
      this.landmarker = null
    }
    this.lastPoseInputTsMs = 0
  }
}
