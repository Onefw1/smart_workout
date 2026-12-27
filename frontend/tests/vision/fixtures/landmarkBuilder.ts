// Analytical 33-landmark synthetic pose sequence generator for offline pure-Node Vitest suites.

import {
  POSE_LANDMARK_COUNT,
  POSE_LANDMARK_INDEX,
  type NormalizedLandmark,
} from '../../../src/vision/types'

export const DEFAULT_FPS = 30
export const FRAME_INTERVAL_MS = 1000 / DEFAULT_FPS

export interface SyntheticFrame {
  timestampMs: number
  landmarks: NormalizedLandmark[]
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180
}

function createEmptyLandmarks(visibility = 0.95): NormalizedLandmark[] {
  return Array.from({ length: POSE_LANDMARK_COUNT }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility,
  }))
}

export interface SquatPoseSpec {
  kneeAngleDeg: number
  trunkLeanDeg?: number
  kneeAnkleRatio?: number | null
  sideView?: boolean
  visibility?: number
  leftVisibility?: number
  rightVisibility?: number
}

/**
 * Analytically synthesizes 33 NormalizedLandmarks with exact 2D knee angle,
 * trunk lean angle, and (in frontal mode) knee-to-ankle horizontal width ratio.
 */
export function buildSquatLandmarks(spec: SquatPoseSpec): NormalizedLandmark[] {
  const {
    kneeAngleDeg,
    trunkLeanDeg = 25,
    kneeAnkleRatio = 0.95,
    sideView = false,
    visibility = 0.95,
    leftVisibility = visibility,
    rightVisibility = visibility,
  } = spec

  const landmarks = createEmptyLandmarks(visibility)

  const centerX = 0.5
  const ankleY = 0.9
  const kneeY = 0.6
  const thighLen = 0.18
  const trunkLen = 0.24

  const ankleWidth = sideView ? 0.02 : 0.22
  const kneeWidth = sideView ? 0.02 : (kneeAnkleRatio ?? 0.95) * ankleWidth

  const leftAnkle = { x: centerX - ankleWidth / 2, y: ankleY }
  const rightAnkle = { x: centerX + ankleWidth / 2, y: ankleY }
  const leftKnee = { x: centerX - kneeWidth / 2, y: kneeY }
  const rightKnee = { x: centerX + kneeWidth / 2, y: kneeY }

  const thetaKneeRad = degToRad(kneeAngleDeg)

  const leftShinAngle = Math.atan2(leftAnkle.y - leftKnee.y, leftAnkle.x - leftKnee.x)
  const leftHip = {
    x: leftKnee.x + thighLen * Math.cos(leftShinAngle - thetaKneeRad),
    y: leftKnee.y + thighLen * Math.sin(leftShinAngle - thetaKneeRad),
  }

  const rightShinAngle = Math.atan2(rightAnkle.y - rightKnee.y, rightAnkle.x - rightKnee.x)
  const rightHip = {
    x: rightKnee.x + thighLen * Math.cos(rightShinAngle - thetaKneeRad),
    y: rightKnee.y + thighLen * Math.sin(rightShinAngle - thetaKneeRad),
  }

  const hipMid = {
    x: (leftHip.x + rightHip.x) / 2,
    y: (leftHip.y + rightHip.y) / 2,
  }

  const thetaTrunkRad = degToRad(trunkLeanDeg)
  const shoulderMid = {
    x: hipMid.x + trunkLen * Math.sin(thetaTrunkRad),
    y: hipMid.y - trunkLen * Math.cos(thetaTrunkRad),
  }
  const shoulderHalfWidth = sideView ? 0.01 : 0.1

  const leftShoulder = { x: shoulderMid.x - shoulderHalfWidth, y: shoulderMid.y }
  const rightShoulder = { x: shoulderMid.x + shoulderHalfWidth, y: shoulderMid.y }

  landmarks[POSE_LANDMARK_INDEX.LEFT_SHOULDER] = { ...leftShoulder, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_SHOULDER] = {
    ...rightShoulder,
    z: 0,
    visibility: rightVisibility,
  }
  landmarks[POSE_LANDMARK_INDEX.LEFT_ELBOW] = {
    x: leftShoulder.x - 0.04,
    y: leftShoulder.y + 0.12,
    z: 0,
    visibility: leftVisibility,
  }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_ELBOW] = {
    x: rightShoulder.x + 0.04,
    y: rightShoulder.y + 0.12,
    z: 0,
    visibility: rightVisibility,
  }
  landmarks[POSE_LANDMARK_INDEX.LEFT_WRIST] = {
    x: leftShoulder.x - 0.06,
    y: leftShoulder.y + 0.22,
    z: 0,
    visibility: leftVisibility,
  }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_WRIST] = {
    x: rightShoulder.x + 0.06,
    y: rightShoulder.y + 0.22,
    z: 0,
    visibility: rightVisibility,
  }

  landmarks[POSE_LANDMARK_INDEX.LEFT_HIP] = { ...leftHip, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP] = { ...rightHip, z: 0, visibility: rightVisibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_KNEE] = { ...leftKnee, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_KNEE] = { ...rightKnee, z: 0, visibility: rightVisibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_ANKLE] = { ...leftAnkle, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_ANKLE] = { ...rightAnkle, z: 0, visibility: rightVisibility }

  return landmarks
}

export interface PushupPoseSpec {
  elbowAngleDeg: number
  bodyLineAngleDeg?: number
  visibility?: number
  leftVisibility?: number
  rightVisibility?: number
}

/**
 * Analytically synthesizes 33 NormalizedLandmarks with exact 2D elbow angle
 * and shoulder-hip-ankle body straight-line angle.
 */
export function buildPushupLandmarks(spec: PushupPoseSpec): NormalizedLandmark[] {
  const {
    elbowAngleDeg,
    bodyLineAngleDeg = 176,
    visibility = 0.95,
    leftVisibility = visibility,
    rightVisibility = visibility,
  } = spec

  const landmarks = createEmptyLandmarks(visibility)

  const hip = { x: 0.5, y: 0.55 }
  const ankle = { x: 0.85, y: 0.55 }
  const knee = { x: 0.675, y: 0.55 }

  const torsoLen = 0.3
  const thetaBodyRad = degToRad(bodyLineAngleDeg)
  const shoulder = {
    x: hip.x + torsoLen * Math.cos(thetaBodyRad),
    y: hip.y - torsoLen * Math.sin(thetaBodyRad),
  }

  const elbow = {
    x: shoulder.x + 0.05,
    y: shoulder.y + 0.14,
  }

  const upperArmAngle = Math.atan2(shoulder.y - elbow.y, shoulder.x - elbow.x)
  const thetaElbowRad = degToRad(elbowAngleDeg)
  const forearmLen = 0.14
  const wrist = {
    x: elbow.x + forearmLen * Math.cos(upperArmAngle - thetaElbowRad),
    y: elbow.y + forearmLen * Math.sin(upperArmAngle - thetaElbowRad),
  }

  landmarks[POSE_LANDMARK_INDEX.LEFT_SHOULDER] = { ...shoulder, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_SHOULDER] = { ...shoulder, z: 0, visibility: rightVisibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_ELBOW] = { ...elbow, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_ELBOW] = { ...elbow, z: 0, visibility: rightVisibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_WRIST] = { ...wrist, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_WRIST] = { ...wrist, z: 0, visibility: rightVisibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_HIP] = { ...hip, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP] = { ...hip, z: 0, visibility: rightVisibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_KNEE] = { ...knee, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_KNEE] = { ...knee, z: 0, visibility: rightVisibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_ANKLE] = { ...ankle, z: 0, visibility: leftVisibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_ANKLE] = { ...ankle, z: 0, visibility: rightVisibility }

  return landmarks
}

export interface SquatRepCycleConfig {
  topKneeDeg?: number
  minKneeDeg: number
  descendFrames?: number
  holdBottomFrames?: number
  ascendFrames?: number
  settleTopFrames?: number
  trunkLeanDeg?: number
  valleyTrunkLeanDeg?: number
  valleyTrunkLeanFrames?: number
  kneeAnkleRatio?: number
  valleyKneeAnkleRatio?: number
  valleyKneeAnkleFrames?: number
  sideView?: boolean
}

export function appendSquatRepCycle(
  frames: SyntheticFrame[],
  startTimeMs: number,
  config: SquatRepCycleConfig,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const {
    topKneeDeg = 175,
    minKneeDeg,
    descendFrames = 24,
    holdBottomFrames = 4,
    ascendFrames = 24,
    settleTopFrames = 10,
    trunkLeanDeg = 25,
    valleyTrunkLeanDeg,
    valleyTrunkLeanFrames = 6,
    kneeAnkleRatio = 0.95,
    valleyKneeAnkleRatio,
    valleyKneeAnkleFrames = 6,
    sideView = false,
  } = config

  const kneeTrajectory: number[] = []
  for (let i = 1; i <= descendFrames; i += 1) {
    const t = i / descendFrames
    const eased = 0.5 * (1 - Math.cos(Math.PI * t))
    kneeTrajectory.push(topKneeDeg - (topKneeDeg - minKneeDeg) * eased)
  }
  for (let i = 0; i < holdBottomFrames; i += 1) {
    kneeTrajectory.push(minKneeDeg)
  }
  for (let i = 1; i <= ascendFrames; i += 1) {
    const t = i / ascendFrames
    const eased = 0.5 * (1 - Math.cos(Math.PI * t))
    kneeTrajectory.push(minKneeDeg + (topKneeDeg - minKneeDeg) * eased)
  }
  for (let i = 0; i < settleTopFrames; i += 1) {
    kneeTrajectory.push(topKneeDeg)
  }

  const valleyCenter = descendFrames + Math.floor(holdBottomFrames / 2)
  const leanHalf = Math.floor(valleyTrunkLeanFrames / 2)
  const valgusHalf = Math.floor(valleyKneeAnkleFrames / 2)

  let ts = startTimeMs
  for (let idx = 0; idx < kneeTrajectory.length; idx += 1) {
    const kneeAngleDeg = kneeTrajectory[idx] ?? topKneeDeg
    const inLeanBand =
      valleyTrunkLeanDeg !== undefined &&
      idx >= valleyCenter - leanHalf &&
      idx < valleyCenter - leanHalf + valleyTrunkLeanFrames
    const inValgusBand =
      valleyKneeAnkleRatio !== undefined &&
      idx >= valleyCenter - valgusHalf &&
      idx < valleyCenter - valgusHalf + valleyKneeAnkleFrames

    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildSquatLandmarks({
        kneeAngleDeg,
        trunkLeanDeg: inLeanBand ? valleyTrunkLeanDeg : trunkLeanDeg,
        kneeAnkleRatio: inValgusBand ? valleyKneeAnkleRatio : kneeAnkleRatio,
        sideView,
      }),
    })
    ts += frameStepMs
  }

  return ts
}

export function appendSquatStandingJitter(
  frames: SyntheticFrame[],
  startTimeMs: number,
  durationMs = 2000,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const count = Math.ceil(durationMs / frameStepMs)
  let ts = startTimeMs
  for (let i = 0; i < count; i += 1) {
    // Deterministic oscillation strictly inside [168, 178] deg
    const kneeAngleDeg = 173 + 5 * Math.sin(i * 0.85)
    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildSquatLandmarks({
        kneeAngleDeg,
        trunkLeanDeg: 18,
        kneeAnkleRatio: 0.96,
      }),
    })
    ts += frameStepMs
  }
  return ts
}

export interface PushupRepCycleConfig {
  topElbowDeg?: number
  minElbowDeg: number
  descendFrames?: number
  holdBottomFrames?: number
  ascendFrames?: number
  settleTopFrames?: number
  bodyLineAngleDeg?: number
  valleyBodyLineDeg?: number
  valleyBodyLineFrames?: number
}

export function appendPushupRepCycle(
  frames: SyntheticFrame[],
  startTimeMs: number,
  config: PushupRepCycleConfig,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const {
    topElbowDeg = 172,
    minElbowDeg,
    descendFrames = 27, // ~900 ms at 30 FPS
    holdBottomFrames = 4,
    ascendFrames = 22,
    settleTopFrames = 10,
    bodyLineAngleDeg = 176,
    valleyBodyLineDeg,
    valleyBodyLineFrames = 6,
  } = config

  const elbowTrajectory: number[] = []
  for (let i = 1; i <= descendFrames; i += 1) {
    const t = i / descendFrames
    const eased = 0.5 * (1 - Math.cos(Math.PI * t))
    elbowTrajectory.push(topElbowDeg - (topElbowDeg - minElbowDeg) * eased)
  }
  for (let i = 0; i < holdBottomFrames; i += 1) {
    elbowTrajectory.push(minElbowDeg)
  }
  for (let i = 1; i <= ascendFrames; i += 1) {
    const t = i / ascendFrames
    const eased = 0.5 * (1 - Math.cos(Math.PI * t))
    elbowTrajectory.push(minElbowDeg + (topElbowDeg - minElbowDeg) * eased)
  }
  for (let i = 0; i < settleTopFrames; i += 1) {
    elbowTrajectory.push(topElbowDeg)
  }

  const valleyCenter = descendFrames + Math.floor(holdBottomFrames / 2)
  const sagHalf = Math.floor(valleyBodyLineFrames / 2)

  let ts = startTimeMs
  for (let idx = 0; idx < elbowTrajectory.length; idx += 1) {
    const elbowAngleDeg = elbowTrajectory[idx] ?? topElbowDeg
    const inSagBand =
      valleyBodyLineDeg !== undefined &&
      idx >= valleyCenter - sagHalf &&
      idx < valleyCenter - sagHalf + valleyBodyLineFrames

    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildPushupLandmarks({
        elbowAngleDeg,
        bodyLineAngleDeg: inSagBand ? valleyBodyLineDeg : bodyLineAngleDeg,
      }),
    })
    ts += frameStepMs
  }

  return ts
}

export interface BicepCurlPoseSpec {
  elbowAngleDeg: number
  elbowDriftDeg?: number
  trunkLeanDeg?: number
  visibility?: number
}

/**
 * Analytically synthesizes 33 NormalizedLandmarks for bicep curl with exact
 * 2D elbow angle (11-13-15 / 12-14-16), upper-arm vertical drift angle, and trunk sway angle.
 */
export function buildBicepCurlLandmarks(spec: BicepCurlPoseSpec): NormalizedLandmark[] {
  const {
    elbowAngleDeg,
    elbowDriftDeg = 8,
    trunkLeanDeg = 4,
    visibility = 0.95,
  } = spec

  const landmarks = createEmptyLandmarks(visibility)
  const hipMid = { x: 0.5, y: 0.56 }
  const torsoLen = 0.24
  const upperArmLen = 0.16
  const forearmLen = 0.15

  const trunkRad = degToRad(trunkLeanDeg)
  const shoulderMid = {
    x: hipMid.x - torsoLen * Math.sin(trunkRad),
    y: hipMid.y - torsoLen * Math.cos(trunkRad),
  }

  const driftRad = degToRad(elbowDriftDeg)
  const thetaElbowRad = degToRad(elbowAngleDeg)

  const buildArm = (sIdx: number, eIdx: number, wIdx: number, xOffset: number) => {
    const s = { x: shoulderMid.x + xOffset, y: shoulderMid.y }
    const e = {
      x: s.x + upperArmLen * Math.sin(driftRad),
      y: s.y + upperArmLen * Math.cos(driftRad),
    }
    const upperAngle = Math.atan2(s.y - e.y, s.x - e.x)
    const w = {
      x: e.x + forearmLen * Math.cos(upperAngle + thetaElbowRad),
      y: e.y + forearmLen * Math.sin(upperAngle + thetaElbowRad),
    }
    landmarks[sIdx] = { ...s, z: 0, visibility }
    landmarks[eIdx] = { ...e, z: 0, visibility }
    landmarks[wIdx] = { ...w, z: 0, visibility }
  }

  buildArm(
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.LEFT_ELBOW,
    POSE_LANDMARK_INDEX.LEFT_WRIST,
    -0.08,
  )
  buildArm(
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_ELBOW,
    POSE_LANDMARK_INDEX.RIGHT_WRIST,
    0.08,
  )

  landmarks[POSE_LANDMARK_INDEX.LEFT_HIP] = { x: hipMid.x - 0.07, y: hipMid.y, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP] = { x: hipMid.x + 0.07, y: hipMid.y, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_KNEE] = { x: hipMid.x - 0.07, y: 0.72, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_KNEE] = { x: hipMid.x + 0.07, y: 0.72, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_ANKLE] = { x: hipMid.x - 0.07, y: 0.88, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_ANKLE] = { x: hipMid.x + 0.07, y: 0.88, z: 0, visibility }

  return landmarks
}

export interface BicepCurlRepCycleConfig {
  startElbowDeg?: number
  minElbowDeg: number
  curlFrames?: number
  holdPeakFrames?: number
  lowerFrames?: number
  settleFrames?: number
  elbowDriftDeg?: number
  peakElbowDriftDeg?: number
  peakDriftFrames?: number
  trunkLeanDeg?: number
  peakTrunkLeanDeg?: number
  peakTrunkFrames?: number
}

export function appendBicepCurlRepCycle(
  frames: SyntheticFrame[],
  startTimeMs: number,
  config: BicepCurlRepCycleConfig,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const {
    startElbowDeg = 166,
    minElbowDeg,
    curlFrames = 22,
    holdPeakFrames = 4,
    lowerFrames = 22,
    settleFrames = 10,
    elbowDriftDeg = 8,
    peakElbowDriftDeg,
    peakDriftFrames = 6,
    trunkLeanDeg = 4,
    peakTrunkLeanDeg,
    peakTrunkFrames = 6,
  } = config

  const trajectory: number[] = []
  for (let i = 1; i <= curlFrames; i += 1) {
    const eased = 0.5 * (1 - Math.cos((Math.PI * i) / curlFrames))
    trajectory.push(startElbowDeg - (startElbowDeg - minElbowDeg) * eased)
  }
  for (let i = 0; i < holdPeakFrames; i += 1) {
    trajectory.push(minElbowDeg)
  }
  for (let i = 1; i <= lowerFrames; i += 1) {
    const eased = 0.5 * (1 - Math.cos((Math.PI * i) / lowerFrames))
    trajectory.push(minElbowDeg + (startElbowDeg - minElbowDeg) * eased)
  }
  for (let i = 0; i < settleFrames; i += 1) {
    trajectory.push(startElbowDeg)
  }

  const peakCenter = curlFrames + Math.floor(holdPeakFrames / 2)
  const driftHalf = Math.floor(peakDriftFrames / 2)
  const trunkHalf = Math.floor(peakTrunkFrames / 2)

  let ts = startTimeMs
  for (let idx = 0; idx < trajectory.length; idx += 1) {
    const inDrift =
      peakElbowDriftDeg !== undefined &&
      idx >= peakCenter - driftHalf &&
      idx < peakCenter - driftHalf + peakDriftFrames
    const inTrunk =
      peakTrunkLeanDeg !== undefined &&
      idx >= peakCenter - trunkHalf &&
      idx < peakCenter - trunkHalf + peakTrunkFrames

    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildBicepCurlLandmarks({
        elbowAngleDeg: trajectory[idx] ?? startElbowDeg,
        elbowDriftDeg: inDrift ? peakElbowDriftDeg : elbowDriftDeg,
        trunkLeanDeg: inTrunk ? peakTrunkLeanDeg : trunkLeanDeg,
      }),
    })
    ts += frameStepMs
  }
  return ts
}

export function appendBicepCurlJitter(
  frames: SyntheticFrame[],
  startTimeMs: number,
  durationMs = 2000,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const count = Math.ceil(durationMs / frameStepMs)
  let ts = startTimeMs
  for (let i = 0; i < count; i += 1) {
    const elbowAngleDeg = 167 + 7 * Math.sin(i * 0.8)
    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildBicepCurlLandmarks({ elbowAngleDeg, elbowDriftDeg: 6, trunkLeanDeg: 3 }),
    })
    ts += frameStepMs
  }
  return ts
}

export interface ShoulderPressPoseSpec {
  elbowAngleDeg: number
  trunkLeanDeg?: number
  visibility?: number
}

/**
 * Analytically synthesizes 33 NormalizedLandmarks for overhead shoulder press
 * with exact 2D elbow angle (11-13-15 / 12-14-16) and trunk vertical tilt angle.
 */
export function buildShoulderPressLandmarks(spec: ShoulderPressPoseSpec): NormalizedLandmark[] {
  const { elbowAngleDeg, trunkLeanDeg = 6, visibility = 0.95 } = spec

  const landmarks = createEmptyLandmarks(visibility)
  const hipMid = { x: 0.5, y: 0.6 }
  const torsoLen = 0.24
  const upperArmLen = 0.14
  const forearmLen = 0.14

  const trunkRad = degToRad(trunkLeanDeg)
  const shoulderMid = {
    x: hipMid.x + torsoLen * Math.sin(trunkRad),
    y: hipMid.y - torsoLen * Math.cos(trunkRad),
  }

  const thetaElbowRad = degToRad(elbowAngleDeg)
  const buildArm = (sIdx: number, eIdx: number, wIdx: number, dir: -1 | 1) => {
    const s = { x: shoulderMid.x + dir * 0.08, y: shoulderMid.y }
    const e = { x: s.x + dir * upperArmLen * 0.8, y: s.y - upperArmLen * 0.6 }
    const upperAngle = Math.atan2(s.y - e.y, s.x - e.x)
    const w = {
      x: e.x + forearmLen * Math.cos(upperAngle + dir * thetaElbowRad),
      y: e.y + forearmLen * Math.sin(upperAngle + dir * thetaElbowRad),
    }
    landmarks[sIdx] = { ...s, z: 0, visibility }
    landmarks[eIdx] = { ...e, z: 0, visibility }
    landmarks[wIdx] = { ...w, z: 0, visibility }
  }

  buildArm(
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.LEFT_ELBOW,
    POSE_LANDMARK_INDEX.LEFT_WRIST,
    -1,
  )
  buildArm(
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_ELBOW,
    POSE_LANDMARK_INDEX.RIGHT_WRIST,
    1,
  )

  landmarks[POSE_LANDMARK_INDEX.LEFT_HIP] = { x: hipMid.x - 0.07, y: hipMid.y, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP] = { x: hipMid.x + 0.07, y: hipMid.y, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_KNEE] = { x: hipMid.x - 0.07, y: 0.74, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_KNEE] = { x: hipMid.x + 0.07, y: 0.74, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_ANKLE] = { x: hipMid.x - 0.07, y: 0.88, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_ANKLE] = { x: hipMid.x + 0.07, y: 0.88, z: 0, visibility }

  return landmarks
}

export interface ShoulderPressRepCycleConfig {
  rackElbowDeg?: number
  maxElbowDeg: number
  pressFrames?: number
  holdPeakFrames?: number
  lowerFrames?: number
  settleFrames?: number
  trunkLeanDeg?: number
  peakTrunkLeanDeg?: number
  peakTrunkFrames?: number
}

export function appendShoulderPressRepCycle(
  frames: SyntheticFrame[],
  startTimeMs: number,
  config: ShoulderPressRepCycleConfig,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const {
    rackElbowDeg = 85,
    maxElbowDeg,
    pressFrames = 22,
    holdPeakFrames = 4,
    lowerFrames = 22,
    settleFrames = 10,
    trunkLeanDeg = 6,
    peakTrunkLeanDeg,
    peakTrunkFrames = 6,
  } = config

  const trajectory: number[] = []
  for (let i = 1; i <= pressFrames; i += 1) {
    const eased = 0.5 * (1 - Math.cos((Math.PI * i) / pressFrames))
    trajectory.push(rackElbowDeg + (maxElbowDeg - rackElbowDeg) * eased)
  }
  for (let i = 0; i < holdPeakFrames; i += 1) {
    trajectory.push(maxElbowDeg)
  }
  for (let i = 1; i <= lowerFrames; i += 1) {
    const eased = 0.5 * (1 - Math.cos((Math.PI * i) / lowerFrames))
    trajectory.push(maxElbowDeg - (maxElbowDeg - rackElbowDeg) * eased)
  }
  for (let i = 0; i < settleFrames; i += 1) {
    trajectory.push(rackElbowDeg)
  }

  const peakCenter = pressFrames + Math.floor(holdPeakFrames / 2)
  const trunkHalf = Math.floor(peakTrunkFrames / 2)

  let ts = startTimeMs
  for (let idx = 0; idx < trajectory.length; idx += 1) {
    const inTrunk =
      peakTrunkLeanDeg !== undefined &&
      idx >= peakCenter - trunkHalf &&
      idx < peakCenter - trunkHalf + peakTrunkFrames

    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildShoulderPressLandmarks({
        elbowAngleDeg: trajectory[idx] ?? rackElbowDeg,
        trunkLeanDeg: inTrunk ? peakTrunkLeanDeg : trunkLeanDeg,
      }),
    })
    ts += frameStepMs
  }
  return ts
}

export function appendShoulderPressJitter(
  frames: SyntheticFrame[],
  startTimeMs: number,
  durationMs = 2000,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const count = Math.ceil(durationMs / frameStepMs)
  let ts = startTimeMs
  for (let i = 0; i < count; i += 1) {
    // Oscillates strictly inside [78, 96] deg (below 105 enter threshold)
    const elbowAngleDeg = 87 + 9 * Math.sin(i * 0.75)
    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildShoulderPressLandmarks({ elbowAngleDeg, trunkLeanDeg: 5 }),
    })
    ts += frameStepMs
  }
  return ts
}

export interface LungePoseSpec {
  leadKneeAngleDeg: number
  rearKneeAngleDeg?: number
  trunkLeanDeg?: number
  visibility?: number
}

/**
 * Analytically synthesizes 33 NormalizedLandmarks for side-view lunge with exact
 * lead knee angle (left leg), rear knee angle (right leg), and trunk forward lean angle.
 */
export function buildLungeLandmarks(spec: LungePoseSpec): NormalizedLandmark[] {
  const {
    leadKneeAngleDeg,
    rearKneeAngleDeg = Math.min(176, leadKneeAngleDeg + 8),
    trunkLeanDeg = 12,
    visibility = 0.95,
  } = spec

  const landmarks = createEmptyLandmarks(visibility)
  const thighLen = 0.2
  const shinLen = 0.2
  const torsoLen = 0.24

  const leftAnkle = { x: 0.36, y: 0.86 }
  const leftKnee = { x: 0.36, y: leftAnkle.y - shinLen }
  const leftShinAngle = Math.atan2(leftAnkle.y - leftKnee.y, leftAnkle.x - leftKnee.x)
  const leftHip = {
    x: leftKnee.x + thighLen * Math.cos(leftShinAngle - degToRad(leadKneeAngleDeg)),
    y: leftKnee.y + thighLen * Math.sin(leftShinAngle - degToRad(leadKneeAngleDeg)),
  }

  const rightHip = { x: leftHip.x + 0.02, y: leftHip.y }
  const rightKnee = { x: rightHip.x + 0.06, y: rightHip.y + thighLen }
  const rightThighAngle = Math.atan2(rightHip.y - rightKnee.y, rightHip.x - rightKnee.x)
  const rightAnkle = {
    x: rightKnee.x + shinLen * Math.cos(rightThighAngle + degToRad(rearKneeAngleDeg)),
    y: rightKnee.y + shinLen * Math.sin(rightThighAngle + degToRad(rearKneeAngleDeg)),
  }

  const hipMid = { x: (leftHip.x + rightHip.x) / 2, y: (leftHip.y + rightHip.y) / 2 }
  const trunkRad = degToRad(trunkLeanDeg)
  const shoulderMid = {
    x: hipMid.x - torsoLen * Math.sin(trunkRad),
    y: hipMid.y - torsoLen * Math.cos(trunkRad),
  }

  landmarks[POSE_LANDMARK_INDEX.LEFT_HIP] = { ...leftHip, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_KNEE] = { ...leftKnee, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_ANKLE] = { ...leftAnkle, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP] = { ...rightHip, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_KNEE] = { ...rightKnee, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_ANKLE] = { ...rightAnkle, z: 0, visibility }

  landmarks[POSE_LANDMARK_INDEX.LEFT_SHOULDER] = { x: shoulderMid.x - 0.01, y: shoulderMid.y, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_SHOULDER] = { x: shoulderMid.x + 0.01, y: shoulderMid.y, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_ELBOW] = { x: shoulderMid.x - 0.01, y: shoulderMid.y + 0.12, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_ELBOW] = { x: shoulderMid.x + 0.01, y: shoulderMid.y + 0.12, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.LEFT_WRIST] = { x: shoulderMid.x - 0.01, y: shoulderMid.y + 0.22, z: 0, visibility }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_WRIST] = { x: shoulderMid.x + 0.01, y: shoulderMid.y + 0.22, z: 0, visibility }

  return landmarks
}

export interface LungeRepCycleConfig {
  topKneeDeg?: number
  minKneeDeg: number
  descendFrames?: number
  holdBottomFrames?: number
  ascendFrames?: number
  settleTopFrames?: number
  trunkLeanDeg?: number
  valleyTrunkLeanDeg?: number
  valleyTrunkLeanFrames?: number
}

export function appendLungeRepCycle(
  frames: SyntheticFrame[],
  startTimeMs: number,
  config: LungeRepCycleConfig,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const {
    topKneeDeg = 172,
    minKneeDeg,
    descendFrames = 24,
    holdBottomFrames = 4,
    ascendFrames = 24,
    settleTopFrames = 10,
    trunkLeanDeg = 14,
    valleyTrunkLeanDeg,
    valleyTrunkLeanFrames = 6,
  } = config

  const trajectory: number[] = []
  for (let i = 1; i <= descendFrames; i += 1) {
    const eased = 0.5 * (1 - Math.cos((Math.PI * i) / descendFrames))
    trajectory.push(topKneeDeg - (topKneeDeg - minKneeDeg) * eased)
  }
  for (let i = 0; i < holdBottomFrames; i += 1) {
    trajectory.push(minKneeDeg)
  }
  for (let i = 1; i <= ascendFrames; i += 1) {
    const eased = 0.5 * (1 - Math.cos((Math.PI * i) / ascendFrames))
    trajectory.push(minKneeDeg + (topKneeDeg - minKneeDeg) * eased)
  }
  for (let i = 0; i < settleTopFrames; i += 1) {
    trajectory.push(topKneeDeg)
  }

  const valleyCenter = descendFrames + Math.floor(holdBottomFrames / 2)
  const leanHalf = Math.floor(valleyTrunkLeanFrames / 2)

  let ts = startTimeMs
  for (let idx = 0; idx < trajectory.length; idx += 1) {
    const inLean =
      valleyTrunkLeanDeg !== undefined &&
      idx >= valleyCenter - leanHalf &&
      idx < valleyCenter - leanHalf + valleyTrunkLeanFrames

    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildLungeLandmarks({
        leadKneeAngleDeg: trajectory[idx] ?? topKneeDeg,
        trunkLeanDeg: inLean ? valleyTrunkLeanDeg : trunkLeanDeg,
      }),
    })
    ts += frameStepMs
  }
  return ts
}

export function appendLungeJitter(
  frames: SyntheticFrame[],
  startTimeMs: number,
  durationMs = 2000,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const count = Math.ceil(durationMs / frameStepMs)
  let ts = startTimeMs
  for (let i = 0; i < count; i += 1) {
    const leadKneeAngleDeg = 170 + 6 * Math.sin(i * 0.8)
    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildLungeLandmarks({ leadKneeAngleDeg, trunkLeanDeg: 10 }),
    })
    ts += frameStepMs
  }
  return ts
}

export interface GluteBridgePoseSpec {
  hipAngleDeg: number
  visibility?: number
}

/**
 * Analytically synthesizes 33 NormalizedLandmarks for side-view supine glute bridge
 * with exact shoulder-hip-knee hip extension angle (11-23-25 / 12-24-26).
 */
export function buildGluteBridgeLandmarks(spec: GluteBridgePoseSpec): NormalizedLandmark[] {
  const { hipAngleDeg, visibility = 0.95 } = spec

  const landmarks = createEmptyLandmarks(visibility)
  const shoulder = { x: 0.25, y: 0.78 }
  const torsoLen = 0.24
  const thighLen = 0.22
  const hip = { x: shoulder.x + torsoLen, y: shoulder.y - 0.08 }

  const hipToShoulderAngle = Math.atan2(shoulder.y - hip.y, shoulder.x - hip.x)
  const knee = {
    x: hip.x + thighLen * Math.cos(hipToShoulderAngle + degToRad(hipAngleDeg)),
    y: hip.y + thighLen * Math.sin(hipToShoulderAngle + degToRad(hipAngleDeg)),
  }
  const ankle = { x: knee.x + 0.08, y: 0.82 }

  const setPair = (lIdx: number, rIdx: number, p: { x: number; y: number }) => {
    landmarks[lIdx] = { x: p.x, y: p.y, z: 0, visibility }
    landmarks[rIdx] = { x: p.x, y: p.y, z: 0, visibility }
  }

  setPair(POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_SHOULDER, shoulder)
  setPair(POSE_LANDMARK_INDEX.LEFT_ELBOW, POSE_LANDMARK_INDEX.RIGHT_ELBOW, {
    x: shoulder.x + 0.1,
    y: 0.8,
  })
  setPair(POSE_LANDMARK_INDEX.LEFT_WRIST, POSE_LANDMARK_INDEX.RIGHT_WRIST, {
    x: shoulder.x + 0.2,
    y: 0.81,
  })
  setPair(POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.RIGHT_HIP, hip)
  setPair(POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.RIGHT_KNEE, knee)
  setPair(POSE_LANDMARK_INDEX.LEFT_ANKLE, POSE_LANDMARK_INDEX.RIGHT_ANKLE, ankle)

  return landmarks
}

export interface GluteBridgeRepCycleConfig {
  startHipDeg?: number
  maxHipDeg: number
  endHipDeg?: number
  liftFrames?: number
  holdPeakFrames?: number
  lowerFrames?: number
  settleFrames?: number
}

export function appendGluteBridgeRepCycle(
  frames: SyntheticFrame[],
  startTimeMs: number,
  config: GluteBridgeRepCycleConfig,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const {
    startHipDeg = 120,
    maxHipDeg,
    endHipDeg = 120,
    liftFrames = 22,
    holdPeakFrames = 4,
    lowerFrames = 22,
    settleFrames = 10,
  } = config

  const trajectory: number[] = []
  for (let i = 1; i <= liftFrames; i += 1) {
    const eased = 0.5 * (1 - Math.cos((Math.PI * i) / liftFrames))
    trajectory.push(startHipDeg + (maxHipDeg - startHipDeg) * eased)
  }
  for (let i = 0; i < holdPeakFrames; i += 1) {
    trajectory.push(maxHipDeg)
  }
  for (let i = 1; i <= lowerFrames; i += 1) {
    const eased = 0.5 * (1 - Math.cos((Math.PI * i) / lowerFrames))
    trajectory.push(maxHipDeg - (maxHipDeg - endHipDeg) * eased)
  }
  for (let i = 0; i < settleFrames; i += 1) {
    trajectory.push(endHipDeg)
  }

  let ts = startTimeMs
  for (const hipAngleDeg of trajectory) {
    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildGluteBridgeLandmarks({ hipAngleDeg }),
    })
    ts += frameStepMs
  }
  return ts
}

export function appendGluteBridgeJitter(
  frames: SyntheticFrame[],
  startTimeMs: number,
  durationMs = 2000,
  frameStepMs = FRAME_INTERVAL_MS,
): number {
  const count = Math.ceil(durationMs / frameStepMs)
  let ts = startTimeMs
  for (let i = 0; i < count; i += 1) {
    // Oscillates strictly inside [114, 126] deg (below 135 lift threshold)
    const hipAngleDeg = 120 + 6 * Math.sin(i * 0.8)
    frames.push({
      timestampMs: Math.round(ts),
      landmarks: buildGluteBridgeLandmarks({ hipAngleDeg }),
    })
    ts += frameStepMs
  }
  return ts
}
