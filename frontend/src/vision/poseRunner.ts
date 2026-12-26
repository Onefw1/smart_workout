// Browser MediaPipe PoseLandmarker runner, multi-source video manager (camera / sandbox preset / local upload),
// and real-time inference loop wired directly into Slice 2 pure state machines.

import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import {
  FORM_ERROR_METADATA,
  MAX_SNAPSHOTS_PER_SESSION,
  POSE_LANDMARK_COUNT,
  POSE_LANDMARK_INDEX,
  PushupStateMachine,
  SquatStateMachine,
  toRepMetricInputPayload,
  type ActiveBodySide,
  type ExerciseFrameOutput,
  type ExercisePhase,
  type FormErrorCode,
  type NormalizedLandmark,
  type PushupFrameMetrics,
  type RepCompletedEvent,
  type SessionMetricsSummary,
  type SquatFrameMetrics,
  type VisionExerciseCode,
} from './index'
import { renderPoseOverlay } from './skeletonRenderer'
import { OffscreenSnapshotCapturer, type CapturedRepSnapshot } from './snapshotCapture'
import { VoiceCoachSpeaker } from './speechSpeaker'
import type { InputSource, PersonaKey, SessionCreateRequest } from '@/services/types'

export type PoseEngineStatus = 'idle' | 'loading' | 'ready' | 'fallback_only' | 'error'
export type VideoSourceMode = 'camera' | 'sandbox_preset' | 'sandbox_upload'
export type TrackingEngineBadge = 'mediapipe_live' | 'sandbox_calibrated'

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
}

export interface PoseRunnerCallbacks {
  onTelemetry: (snapshot: LiveTelemetrySnapshot) => void
  onToast: (toast: CoachingToastItem) => void
  onEngineStatus: (status: PoseEngineStatus, message: string) => void
  onSourceError: (message: string | null) => void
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

/**
 * Generates deterministic 33-landmark pose for built-in sandbox preset playback
 * when no custom real-human MP4 is placed in frontend/public/sandbox/.
 * Includes both compliant reps and intentional form-error reps so the real Slice 2
 * state machine genuinely computes angles, counts, errors, scores, and snapshots.
 */
function synthesizeSandboxSquatLandmarks(elapsedSec: number): {
  landmarks: NormalizedLandmark[]
  cueTag: string
} {
  const cycleSec = 2.4
  const repIdx = Math.floor(elapsedSec / cycleSec) % 5
  const u = (elapsedSec % cycleSec) / cycleSec

  // Smooth descent -> brief valley -> ascent curve
  let depthFactor = 0
  if (u >= 0.14 && u < 0.48) {
    const p = (u - 0.14) / 0.34
    depthFactor = 0.5 - 0.5 * Math.cos(Math.PI * p)
  } else if (u >= 0.48 && u < 0.6) {
    depthFactor = 1
  } else if (u >= 0.6 && u < 0.9) {
    const p = (u - 0.6) / 0.3
    depthFactor = 0.5 + 0.5 * Math.cos(Math.PI * p)
  }

  // Rep 0,1: standard (88 deg); Rep 2: shallow (120 deg); Rep 3: excessive lean (54 deg); Rep 4: knee valgus (ratio 0.64)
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

  const thighFromVerticalRad = degToRad(180 - kneeAngleDeg - shinTiltDeg)
  const hipY = kneeY - thighLen * Math.cos(thighFromVerticalRad)
  const hipCenterX = kneeCenterX - thighLen * Math.sin(thighFromVerticalRad) * 0.35

  const leanRad = degToRad(trunkLeanDeg)
  const shoulderCenterX = hipCenterX + torsoLen * Math.sin(leanRad)
  const shoulderY = hipY - torsoLen * Math.cos(leanRad)

  const setPoint = (idx: number, x: number, y: number) => {
    lms[idx] = { x, y, z: 0, visibility: 0.96 }
  }

  setPoint(POSE_LANDMARK_INDEX.LEFT_SHOULDER, shoulderCenterX - hipHalfW, shoulderY)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_SHOULDER, shoulderCenterX + hipHalfW, shoulderY)
  setPoint(POSE_LANDMARK_INDEX.LEFT_ELBOW, shoulderCenterX - hipHalfW - 0.05, shoulderY + 0.11)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_ELBOW, shoulderCenterX + hipHalfW + 0.05, shoulderY + 0.11)
  setPoint(POSE_LANDMARK_INDEX.LEFT_WRIST, shoulderCenterX - hipHalfW - 0.02, shoulderY + 0.2)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_WRIST, shoulderCenterX + hipHalfW + 0.02, shoulderY + 0.2)

  setPoint(POSE_LANDMARK_INDEX.LEFT_HIP, hipCenterX - hipHalfW, hipY)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_HIP, hipCenterX + hipHalfW, hipY)
  setPoint(POSE_LANDMARK_INDEX.LEFT_KNEE, kneeCenterX - kneeHalfW, kneeY)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_KNEE, kneeCenterX + kneeHalfW, kneeY)
  setPoint(POSE_LANDMARK_INDEX.LEFT_ANKLE, 0.5 - ankleHalfW, ankleY)
  setPoint(POSE_LANDMARK_INDEX.RIGHT_ANKLE, 0.5 + ankleHalfW, ankleY)

  // Override exact 2D side-projected hip/knee/ankle alignment so dot-product knee angle matches target accurately
  const thetaKneeRad = degToRad(kneeAngleDeg)
  const adjustLeg = (hipIdx: number, kneeIdx: number, ankleIdx: number, sideX: number) => {
    const ankle = lms[ankleIdx]!
    const knee = lms[kneeIdx]!
    const vx = ankle.x - knee.x
    const vy = ankle.y - knee.y
    const vNorm = Math.hypot(vx, vy)
    const dirX = vx / vNorm
    const dirY = vy / vNorm
    // Rotate vector (knee->ankle) by thetaKneeRad counter-clockwise to place hip
    const rotX = dirX * Math.cos(-thetaKneeRad) - dirY * Math.sin(-thetaKneeRad)
    const rotY = dirX * Math.sin(-thetaKneeRad) + dirY * Math.cos(-thetaKneeRad)
    // Keep x width controlled for frontal valgus test while preserving exact 2D knee angle
    const targetHipX = knee.x + rotX * thighLen
    const targetHipY = knee.y + rotY * thighLen
    setPoint(hipIdx, targetHipX + sideX * 0.01, targetHipY)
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

  // Re-anchor shoulders from updated hip midpoint to preserve exact trunk lean angle
  const lh = lms[POSE_LANDMARK_INDEX.LEFT_HIP]!
  const rh = lms[POSE_LANDMARK_INDEX.RIGHT_HIP]!
  const hmX = (lh.x + rh.x) / 2
  const hmY = (lh.y + rh.y) / 2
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

function synthesizeSandboxPushupLandmarks(elapsedSec: number): {
  landmarks: NormalizedLandmark[]
  cueTag: string
} {
  const cycleSec = 2.2
  const repIdx = Math.floor(elapsedSec / cycleSec) % 5
  const u = (elapsedSec % cycleSec) / cycleSec

  // Rep 0,1: standard (82 deg, 176 deg body line);
  // Rep 2: shallow (118 deg);
  // Rep 3: hip sag (146 deg body line);
  // Rep 4: fast eccentric (reaches valley in 240ms!)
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
    descendEnd = 0.25 // ~240ms from 0.14 -> 0.25 (< 400ms fast eccentric!)
    cueTag = '代偿示范：离心下放过快'
  }

  let depthFactor = 0
  if (u >= 0.14 && u < descendEnd) {
    const p = (u - 0.14) / (descendEnd - 0.14)
    depthFactor = 0.5 - 0.5 * Math.cos(Math.PI * p)
  } else if (u >= descendEnd && u < descendEnd + 0.08) {
    depthFactor = 1
  } else if (u >= descendEnd + 0.08 && u < 0.9) {
    const p = (u - (descendEnd + 0.08)) / (0.9 - (descendEnd + 0.08))
    depthFactor = 0.5 + 0.5 * Math.cos(Math.PI * p)
  }

  const elbowAngleDeg = 172 - (172 - targetBottomElbow) * depthFactor
  const bodyLineDeg = 177 - (177 - targetBodyLine) * depthFactor

  const lms = makeEmptyLandmarks()
  const wristX = 0.25
  const wristY = 0.72
  const forearmLen = 0.14
  const upperArmLen = 0.14

  // Forearm points upward slightly backward from wrist
  const elbowX = wristX + 0.02
  const elbowY = wristY - forearmLen

  // Place shoulder around elbow at exact elbowAngleDeg from wrist->elbow->shoulder
  const thetaElbowRad = degToRad(elbowAngleDeg)
  const vX = (wristX - elbowX) / forearmLen
  const vY = (wristY - elbowY) / forearmLen
  const sDirX = vX * Math.cos(thetaElbowRad) - vY * Math.sin(thetaElbowRad)
  const sDirY = vX * Math.sin(thetaElbowRad) + vY * Math.cos(thetaElbowRad)
  const shoulderX = elbowX + sDirX * upperArmLen
  const shoulderY = elbowY + sDirY * upperArmLen

  // Place hip & ankle forming exact shoulder-hip-ankle angle = bodyLineDeg
  const torsoLen = 0.26
  const legLen = 0.28
  const baseSlopeRad = degToRad(14 - depthFactor * 8)
  const sagDeviationRad = degToRad((180 - bodyLineDeg) / 2)

  const hipX = shoulderX + torsoLen * Math.cos(baseSlopeRad + sagDeviationRad)
  const hipY = shoulderY + torsoLen * Math.sin(baseSlopeRad + sagDeviationRad)

  const ankleX = hipX + legLen * Math.cos(baseSlopeRad - sagDeviationRad)
  const ankleY = hipY + legLen * Math.sin(baseSlopeRad - sagDeviationRad)

  const kneeX = (hipX + ankleX) / 2
  const kneeY = (hipY + ankleY) / 2

  const setPair = (lIdx: number, rIdx: number, x: number, y: number) => {
    lms[lIdx] = { x, y, z: 0, visibility: 0.96 }
    lms[rIdx] = { x: x + 0.015, y: y - 0.01, z: 0, visibility: 0.92 }
  }

  setPair(POSE_LANDMARK_INDEX.LEFT_WRIST, POSE_LANDMARK_INDEX.RIGHT_WRIST, wristX, wristY)
  setPair(POSE_LANDMARK_INDEX.LEFT_ELBOW, POSE_LANDMARK_INDEX.RIGHT_ELBOW, elbowX, elbowY)
  setPair(POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_SHOULDER, shoulderX, shoulderY)
  setPair(POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.RIGHT_HIP, hipX, hipY)
  setPair(POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.RIGHT_KNEE, kneeX, kneeY)
  setPair(POSE_LANDMARK_INDEX.LEFT_ANKLE, POSE_LANDMARK_INDEX.RIGHT_ANKLE, ankleX, ankleY)

  return { landmarks: lms, cueTag }
}

/**
 * Draws a dark athletic studio backdrop + subtle human silhouette onto the sandbox generator canvas
 * so `<video>` receives a genuine 30 FPS MediaStream when no custom MP4 file is placed in public/sandbox/.
 */
function drawSandboxStudioFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: readonly NormalizedLandmark[],
  cueTag: string,
  exerciseCode: VisionExerciseCode,
): void {
  // Deep dark tech studio gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height)
  grad.addColorStop(0, '#0B1220')
  grad.addColorStop(0.75, '#0F172A')
  grad.addColorStop(1, '#111827')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)

  // Subtle calibration grid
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

  // Ground mat horizon line
  const floorY = Math.round(height * 0.85)
  ctx.strokeStyle = 'rgba(34, 197, 94, 0.28)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(width * 0.08, floorY)
  ctx.lineTo(width * 0.92, floorY)
  ctx.stroke()

  // Draw stylized athletic silhouette behind the overlay canvas skeleton
  const ls = landmarks[POSE_LANDMARK_INDEX.LEFT_SHOULDER]
  const rs = landmarks[POSE_LANDMARK_INDEX.RIGHT_SHOULDER]
  const lh = landmarks[POSE_LANDMARK_INDEX.LEFT_HIP]
  const rh = landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP]
  if (ls && rs && lh && rh) {
    const headX = ((ls.x + rs.x) / 2) * width
    const headY = ((ls.y + rs.y) / 2) * height - (exerciseCode === 'squat' ? 34 : 18)
    ctx.save()
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)'
    ctx.beginPath()
    ctx.arc(headX, headY, 19, 0, Math.PI * 2)
    ctx.fill()

    // Torso silhouette quad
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

  // Top-left studio HUD watermark
  ctx.save()
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)'
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(14, 14, 290, 32, 8)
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

  private videoEl: HTMLVideoElement | null = null
  private overlayCanvas: HTMLCanvasElement | null = null

  private exerciseCode: VisionExerciseCode = 'squat'
  private sourceMode: VideoSourceMode = 'sandbox_preset'
  private targetReps = 8
  private squatSm = new SquatStateMachine()
  private pushupSm = new PushupStateMachine()

  private running = false
  private rafId: number | null = null
  private lastVideoTime = -1
  private lastDetectTsMs = 0

  private activeMediaStream: MediaStream | null = null
  private activeObjectUrl: string | null = null
  private syntheticCanvas: HTMLCanvasElement | null = null
  private syntheticStartPerfMs = 0
  private usingBuiltInSyntheticStream = false

  private sessionStartedAtIso: string | null = null
  private sessionStartPerfMs = 0
  private toastIdSeq = 0
  private halfwayAnnounced = false
  private targetCompleteAnnounced = false

  // FPS metrics (AC-NFR-01)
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
    this.videoEl = videoEl
    this.overlayCanvas = overlayCanvas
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
    this.resetWorkoutState()
  }

  resetWorkoutState(): void {
    this.squatSm.reset()
    this.pushupSm.reset()
    this.capturer.reset()
    this.speaker.reset()
    this.sessionStartedAtIso = new Date().toISOString()
    this.sessionStartPerfMs = performance.now()
    this.syntheticStartPerfMs = performance.now()
    this.halfwayAnnounced = false
    this.targetCompleteAnnounced = false
    this.frameTimestamps = []
    this.totalRenderedFrames = 0
    this.fpsStartMs = performance.now()
    this.clearOverlayCanvas()
    this.emitIdleTelemetry()
  }

  private clearOverlayCanvas(): void {
    if (!this.overlayCanvas) return
    const ctx = this.overlayCanvas.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height)
    }
  }

  /**
   * Releases active camera tracks (setting readyState = 'ended') and object URLs cleanly (AC-05-2).
   */
  stopCurrentMedia(): void {
    this.stopLoop()
    this.usingBuiltInSyntheticStream = false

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
    this.resetWorkoutState()

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.callbacks.onSourceError(
        '当前浏览器环境不支持摄像头调用（请使用 localhost/HTTPS 或切换至「沙盒预录视频流」继续体验）。',
      )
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
      this.startLoop()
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
      return false
    }
  }

  async startSandboxPresetSource(exerciseCode: VisionExerciseCode): Promise<void> {
    if (!this.videoEl) return
    this.stopCurrentMedia()
    this.exerciseCode = exerciseCode
    this.sourceMode = 'sandbox_preset'
    this.callbacks.onSourceError(null)
    this.resetWorkoutState()

    const presetUrl =
      exerciseCode === 'squat' ? '/sandbox/squat-demo.mp4' : '/sandbox/pushup-demo.mp4'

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
      this.videoEl.loop = true
      this.videoEl.muted = true
      await this.videoEl.play()
      this.startLoop()
      return
    }

    // Seamless built-in 30 FPS biomechanical sandbox stream piped into <video>
    this.usingBuiltInSyntheticStream = true
    const synthCanvas = document.createElement('canvas')
    synthCanvas.width = 640
    synthCanvas.height = 360
    this.syntheticCanvas = synthCanvas
    this.syntheticStartPerfMs = performance.now()

    const initialPose =
      exerciseCode === 'squat'
        ? synthesizeSandboxSquatLandmarks(0)
        : synthesizeSandboxPushupLandmarks(0)
    const sCtx = synthCanvas.getContext('2d')
    if (sCtx) {
      drawSandboxStudioFrame(sCtx, 640, 360, initialPose.landmarks, initialPose.cueTag, exerciseCode)
    }

    if (typeof synthCanvas.captureStream === 'function') {
      const stream = synthCanvas.captureStream(30)
      this.activeMediaStream = stream
      this.videoEl.srcObject = stream
      this.videoEl.muted = true
      await this.videoEl.play().catch(() => {
        // Autoplay may be deferred until first interaction; loop still drives canvas safely
      })
    }

    this.startLoop()
  }

  async startUploadedVideoSource(file: File): Promise<void> {
    if (!this.videoEl) return
    this.stopCurrentMedia()
    this.sourceMode = 'sandbox_upload'
    this.callbacks.onSourceError(null)
    this.resetWorkoutState()

    await this.initializeModel()

    const objectUrl = URL.createObjectURL(file)
    this.activeObjectUrl = objectUrl
    this.usingBuiltInSyntheticStream = false
    this.videoEl.src = objectUrl
    this.videoEl.loop = true
    this.videoEl.muted = true
    try {
      await this.videoEl.play()
      this.startLoop()
    } catch {
      this.callbacks.onSourceError('无法解码播放所选视频文件，请确认其为浏览器支持的 MP4 / WebM 格式。')
    }
  }

  private startLoop(): void {
    if (this.running) return
    this.running = true
    this.fpsStartMs = performance.now()
    this.totalRenderedFrames = 0
    this.frameTimestamps = []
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

    this.processCurrentFrame(nowPerfMs)

    if (this.running) {
      this.rafId = window.requestAnimationFrame(this.tick)
    }
  }

  private processCurrentFrame(nowPerfMs: number): void {
    const videoEl = this.videoEl
    const overlayCanvas = this.overlayCanvas
    if (!videoEl || !overlayCanvas) return

    // Update FPS counters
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

    // Monotonic timestamp strictly increasing for MediaPipe detectForVideo
    const detectTsMs = Math.max(nowPerfMs, this.lastDetectTsMs + 1)
    this.lastDetectTsMs = detectTsMs

    if (this.usingBuiltInSyntheticStream && this.syntheticCanvas) {
      const elapsedSec = (nowPerfMs - this.syntheticStartPerfMs) / 1000
      const synth =
        this.exerciseCode === 'squat'
          ? synthesizeSandboxSquatLandmarks(elapsedSec)
          : synthesizeSandboxPushupLandmarks(elapsedSec)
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
      landmarks = synth.landmarks
      trackingBadge = 'sandbox_calibrated'
    } else if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      if (videoEl.currentTime !== this.lastVideoTime || this.sourceMode === 'camera') {
        this.lastVideoTime = videoEl.currentTime
        if (this.landmarker) {
          try {
            const result = this.landmarker.detectForVideo(videoEl, detectTsMs)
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

    // Match overlay canvas intrinsic dimensions to video frame for pixel-accurate skeleton alignment
    const targetW = videoEl.videoWidth || this.syntheticCanvas?.width || 640
    const targetH = videoEl.videoHeight || this.syntheticCanvas?.height || 360
    if (overlayCanvas.width !== targetW || overlayCanvas.height !== targetH) {
      overlayCanvas.width = targetW
      overlayCanvas.height = targetH
    }

    const ctx = overlayCanvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, targetW, targetH)

    // Run unmodified Slice 2 pure biomechanical state machine
    const output: ExerciseFrameOutput<SquatFrameMetrics | PushupFrameMetrics> =
      this.exerciseCode === 'squat'
        ? this.squatSm.processFrame(landmarks, detectTsMs)
        : this.pushupSm.processFrame(landmarks, detectTsMs)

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

    // Angle summary string for offscreen snapshot HUD badge
    let primaryAngleDeg: number | null = null
    let secondaryAngleDeg: number | null = null
    let kneeAnkleRatio: number | null = null
    let angleBadgeText = ''

    if (this.exerciseCode === 'squat') {
      const m = output.metrics as SquatFrameMetrics
      primaryAngleDeg = m.filteredKneeAngleDeg
      secondaryAngleDeg = m.trunkLeanAngleDeg
      kneeAnkleRatio = m.kneeAnkleRatio
      if (primaryAngleDeg !== null) {
        angleBadgeText = `膝角 ${Math.round(primaryAngleDeg)}°`
        if (secondaryAngleDeg !== null) {
          angleBadgeText += ` · 前倾 ${Math.round(secondaryAngleDeg)}°`
        }
      }
    } else {
      const m = output.metrics as PushupFrameMetrics
      primaryAngleDeg = m.filteredElbowAngleDeg
      secondaryAngleDeg = m.bodyLineAngleDeg
      if (primaryAngleDeg !== null) {
        angleBadgeText = `肘角 ${Math.round(primaryAngleDeg)}°`
        if (secondaryAngleDeg !== null) {
          angleBadgeText += ` · 身体角 ${Math.round(secondaryAngleDeg)}°`
        }
      }
    }

    // Offscreen worst-frame snapshot capture
    if (output.snapshotSignal.shouldCapture) {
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

    // Real-time voice coaching with 4000 ms cooldown & toast fallback
    for (const errCode of output.newlyTriggeredErrors) {
      const meta = FORM_ERROR_METADATA[errCode]
      const decision = this.speaker.notify(errCode, meta.voiceCue, detectTsMs, (cueText) => {
        this.pushToast(errCode, `${meta.label}：${cueText}`, 'error', false, detectTsMs)
      })
      if (decision.speak) {
        // Mark the just-pushed toast as spoken if needed; avoid duplicate entries
      }
    }

    // Milestone voice cues (halfway & target reached)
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

    const summary =
      this.exerciseCode === 'squat'
        ? this.squatSm.getSessionSummary()
        : this.pushupSm.getSessionSummary()
    const completedReps =
      this.exerciseCode === 'squat'
        ? this.squatSm.getCompletedReps()
        : this.pushupSm.getCompletedReps()

    this.callbacks.onTelemetry({
      exerciseCode: this.exerciseCode,
      phase: output.phase,
      repCount: output.repCount,
      trackingLost: output.trackingLost,
      activeErrors: output.activeErrors,
      primaryAngleDeg,
      secondaryAngleDeg,
      kneeAnkleRatio,
      activeSide: output.metrics.activeSide,
      currentFps,
      averageFps,
      elapsedMs: Math.max(0, Math.round(nowPerfMs - this.sessionStartPerfMs)),
      lastCompletedRep: output.completedRep,
      completedReps,
      sessionSummary: summary,
      snapshots: this.capturer.getAllSnapshots(),
      trackingBadge,
    })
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
    const summary =
      this.exerciseCode === 'squat'
        ? this.squatSm.getSessionSummary()
        : this.pushupSm.getSessionSummary()
    this.callbacks.onTelemetry({
      exerciseCode: this.exerciseCode,
      phase: 'IDLE',
      repCount: 0,
      trackingLost: false,
      activeErrors: [],
      primaryAngleDeg: null,
      secondaryAngleDeg: null,
      kneeAnkleRatio: null,
      activeSide: null,
      currentFps: 0,
      averageFps: 0,
      elapsedMs: 0,
      lastCompletedRep: null,
      completedReps: [],
      sessionSummary: summary,
      snapshots: [],
      trackingBadge: this.usingBuiltInSyntheticStream ? 'sandbox_calibrated' : 'mediapipe_live',
    })
  }

  /**
   * Builds the strict api-schema.yaml SessionCreateRequest payload for POST /api/v1/sessions.
   */
  buildSessionCreatePayload(
    personaKey: PersonaKey,
    workoutPlanId: number | null = null,
  ): SessionCreateRequest | null {
    const completedReps =
      this.exerciseCode === 'squat'
        ? this.squatSm.getCompletedReps()
        : this.pushupSm.getCompletedReps()
    if (completedReps.length === 0) {
      return null
    }

    const endedAt = new Date()
    const startedAtIso =
      this.sessionStartedAtIso ?? new Date(endedAt.getTime() - 5000).toISOString()
    const totalDurationMs = Math.max(
      500,
      Math.round(performance.now() - this.sessionStartPerfMs),
    )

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
      reps: repsPayload,
    }
  }

  dispose(): void {
    this.stopCurrentMedia()
    this.speaker.reset()
    this.capturer.reset()
    if (this.landmarker) {
      this.landmarker.close()
      this.landmarker = null
    }
  }
}
