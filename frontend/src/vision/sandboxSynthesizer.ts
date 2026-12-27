// Pure-TS synthetic landmark generators for built-in sandbox demo streams.
// Zero DOM/BOM/Vue/MediaPipe runtime dependencies (AGENTS.md §3.1).

import {
  POSE_LANDMARK_COUNT,
  POSE_LANDMARK_INDEX,
  type NormalizedLandmark,
  type VisionExerciseCode,
} from './types'

export interface SandboxSynthFrame {
  landmarks: NormalizedLandmark[]
  cueTag: string
}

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

export const SANDBOX_SYNTHESIZERS: Readonly<
  Record<VisionExerciseCode, (elapsedSec: number) => SandboxSynthFrame>
> = {
  squat: synthesizeSandboxSquatLandmarks,
  pushup: synthesizeSandboxPushupLandmarks,
  bicep_curl: synthesizeSandboxBicepCurlLandmarks,
  shoulder_press: synthesizeSandboxShoulderPressLandmarks,
  lunge: synthesizeSandboxLungeLandmarks,
  glute_bridge: synthesizeSandboxGluteBridgeLandmarks,
}
