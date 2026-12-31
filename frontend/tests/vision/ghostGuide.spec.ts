import { describe, expect, it } from 'vitest'
import {
  GHOST_BICEP_CURL_DRIFT_LIMIT_DEG,
  GHOST_GLUTE_BRIDGE_HIP_MIN_DEG,
  GHOST_LUNGE_TORSO_LIMIT_DEG,
  GHOST_PUSHUP_BODY_LINE_MIN_DEG,
  GHOST_SHOULDER_PRESS_TRUNK_LIMIT_DEG,
  GHOST_SQUAT_TORSO_LIMIT_DEG,
  computeGhostGuide,
  type GhostGuideLinePrimitive,
  type GhostGuideOverlay,
  type GhostGuidePolygonPrimitive,
} from '../../src/vision/ghostGuide'
import {
  POSE_LANDMARK_INDEX,
  type ActiveBodySide,
  type NormalizedLandmark,
  type VisionExerciseCode,
} from '../../src/vision/types'
import {
  buildBicepCurlLandmarks,
  buildGluteBridgeLandmarks,
  buildLungeLandmarks,
  buildPushupLandmarks,
  buildShoulderPressLandmarks,
  buildSquatLandmarks,
} from './fixtures/landmarkBuilder'

function cloneLandmarks(landmarks: readonly NormalizedLandmark[]): NormalizedLandmark[] {
  return landmarks.map((lm) => ({ ...lm }))
}

function lines(overlay: GhostGuideOverlay): GhostGuideLinePrimitive[] {
  return overlay.primitives.filter(
    (primitive): primitive is GhostGuideLinePrimitive => primitive.kind === 'line',
  )
}

function polygons(overlay: GhostGuideOverlay): GhostGuidePolygonPrimitive[] {
  return overlay.primitives.filter(
    (primitive): primitive is GhostGuidePolygonPrimitive => primitive.kind === 'polygon',
  )
}

function expectFinitePrimitives(overlay: GhostGuideOverlay): void {
  for (const primitive of overlay.primitives) {
    if (primitive.kind === 'line') {
      for (const value of [primitive.x1, primitive.y1, primitive.x2, primitive.y2]) {
        expect(Number.isFinite(value)).toBe(true)
      }
    } else {
      expect(primitive.points.length).toBeGreaterThanOrEqual(3)
      for (const point of primitive.points) {
        expect(Number.isFinite(point.x)).toBe(true)
        expect(Number.isFinite(point.y)).toBe(true)
      }
    }
  }
}

function standardPose(code: VisionExerciseCode): {
  landmarks: NormalizedLandmark[]
  activeSide: ActiveBodySide | null
} {
  switch (code) {
    case 'squat':
      return {
        landmarks: buildSquatLandmarks({ kneeAngleDeg: 120, trunkLeanDeg: 25 }),
        activeSide: 'both',
      }
    case 'lunge':
      return {
        landmarks: buildLungeLandmarks({ leadKneeAngleDeg: 120, trunkLeanDeg: 12 }),
        activeSide: 'left',
      }
    case 'pushup':
      return {
        landmarks: buildPushupLandmarks({ elbowAngleDeg: 120, bodyLineAngleDeg: 176 }),
        activeSide: 'both',
      }
    case 'bicep_curl':
      return {
        landmarks: buildBicepCurlLandmarks({ elbowAngleDeg: 80, elbowDriftDeg: 8 }),
        activeSide: null,
      }
    case 'shoulder_press':
      return {
        landmarks: buildShoulderPressLandmarks({ elbowAngleDeg: 150, trunkLeanDeg: 6 }),
        activeSide: null,
      }
    case 'glute_bridge':
      return {
        landmarks: buildGluteBridgeLandmarks({ hipAngleDeg: 170 }),
        activeSide: null,
      }
  }
}

describe('GhostGuide pure reference geometry engine (FR-17 / AC-17-2)', () => {
  it('outputs_normalized_primitives_for_all_six_exercises', () => {
    for (const code of [
      'squat',
      'lunge',
      'pushup',
      'bicep_curl',
      'shoulder_press',
      'glute_bridge',
    ] as const) {
      const { landmarks, activeSide } = standardPose(code)
      const overlay = computeGhostGuide({ exerciseCode: code, landmarks, activeSide })
      expect(overlay, `${code} overlay`).not.toBeNull()
      expect(overlay!.exerciseCode).toBe(code)
      expect(overlay!.outOfBounds).toBe(false)
      expect(overlay!.primitives.length).toBeGreaterThanOrEqual(1)
      expectFinitePrimitives(overlay!)
      for (const primitive of lines(overlay!)) {
        for (const value of [primitive.x1, primitive.x2]) {
          expect(value).toBeGreaterThanOrEqual(0)
          expect(value).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  it('squat_and_lunge_draw_knee_height_depth_line_and_trunk_sector', () => {
    // Squat: 0-45 deg sector around hip vertex + horizontal dashed knee-height line
    const squatLm = buildSquatLandmarks({ kneeAngleDeg: 120, trunkLeanDeg: 25 })
    const squat = computeGhostGuide({
      exerciseCode: 'squat',
      landmarks: squatLm,
      activeSide: 'both',
    })!
    expect(squat.safeLimitDeg).toBe(GHOST_SQUAT_TORSO_LIMIT_DEG)
    expect(squat.measuredAngleDeg).toBeCloseTo(25, 0)
    const squatDepthLine = lines(squat).find((line) => line.y1 === line.y2 && line.dashed)
    expect(squatDepthLine).toBeDefined()
    const squatKneeY = (squatLm[POSE_LANDMARK_INDEX.LEFT_KNEE]!.y + squatLm[POSE_LANDMARK_INDEX.RIGHT_KNEE]!.y) / 2
    expect(squatDepthLine!.y1).toBeCloseTo(squatKneeY, 4)
    expect(squatDepthLine!.tone).toBe('safe')
    const squatSector = polygons(squat)[0]!
    expect(squatSector.tone).toBe('safe')
    const squatHipMid = {
      x: (squatLm[POSE_LANDMARK_INDEX.LEFT_HIP]!.x + squatLm[POSE_LANDMARK_INDEX.RIGHT_HIP]!.x) / 2,
      y: (squatLm[POSE_LANDMARK_INDEX.LEFT_HIP]!.y + squatLm[POSE_LANDMARK_INDEX.RIGHT_HIP]!.y) / 2,
    }
    expect(squatSector.points[0]!.x).toBeCloseTo(squatHipMid.x, 4)
    expect(squatSector.points[0]!.y).toBeCloseTo(squatHipMid.y, 4)
    // all sector arc points sit above or level with the hip vertex (upward envelope)
    for (const point of squatSector.points.slice(1)) {
      expect(point.y).toBeLessThanOrEqual(squatHipMid.y + 1e-6)
    }

    // Lunge: same geometry with 0-30 deg limit and lead knee height
    const lungeLm = buildLungeLandmarks({ leadKneeAngleDeg: 120, trunkLeanDeg: 12 })
    const lunge = computeGhostGuide({
      exerciseCode: 'lunge',
      landmarks: lungeLm,
      activeSide: 'left',
    })!
    expect(lunge.safeLimitDeg).toBe(GHOST_LUNGE_TORSO_LIMIT_DEG)
    const lungeDepthLine = lines(lunge).find((line) => line.y1 === line.y2 && line.dashed)
    expect(lungeDepthLine!.y1).toBeCloseTo(lungeLm[POSE_LANDMARK_INDEX.LEFT_KNEE]!.y, 4)
    expect(polygons(lunge)[0]!.tone).toBe('safe')
  })

  it('marks_out_of_bounds_squat_and_lunge_sector_boundaries_as_error', () => {
    const squatLm = buildSquatLandmarks({ kneeAngleDeg: 120, trunkLeanDeg: 60 })
    const squat = computeGhostGuide({ exerciseCode: 'squat', landmarks: squatLm })!
    expect(squat.outOfBounds).toBe(true)
    expect(squat.measuredAngleDeg).toBeCloseTo(60, 1)
    expect(polygons(squat)[0]!.tone).toBe('error')
    expect(squat.safeLimitDeg).toBe(45)

    const lungeLm = buildLungeLandmarks({ leadKneeAngleDeg: 120, trunkLeanDeg: 38 })
    const lunge = computeGhostGuide({ exerciseCode: 'lunge', landmarks: lungeLm })!
    expect(lunge.outOfBounds).toBe(true)
    expect(lunge.measuredAngleDeg).toBeCloseTo(38, 1)
    expect(polygons(lunge)[0]!.tone).toBe('error')
    expect(lunge.safeLimitDeg).toBe(30)
  })

  it('pushup_draws_shoulder_to_ankle_axis_and_flags_sag_sag_pike', () => {
    const goodLm = buildPushupLandmarks({ elbowAngleDeg: 120, bodyLineAngleDeg: 176 })
    const good = computeGhostGuide({ exerciseCode: 'pushup', landmarks: goodLm })!
    expect(good.outOfBounds).toBe(false)
    expect(good.safeLimitDeg).toBe(GHOST_PUSHUP_BODY_LINE_MIN_DEG)
    expect(good.measuredAngleDeg).toBeCloseTo(176, 0)
    const axis = lines(good)[0]!
    expect(axis.dashed).toBe(true)
    expect(axis.tone).toBe('safe')
    const shoulderMid = {
      x: (goodLm[11]!.x + goodLm[12]!.x) / 2,
      y: (goodLm[11]!.y + goodLm[12]!.y) / 2,
    }
    const ankleMid = {
      x: (goodLm[27]!.x + goodLm[28]!.x) / 2,
      y: (goodLm[27]!.y + goodLm[28]!.y) / 2,
    }
    expect(axis.x1).toBeCloseTo(shoulderMid.x, 4)
    expect(axis.y1).toBeCloseTo(shoulderMid.y, 4)
    expect(axis.x2).toBeCloseTo(ankleMid.x, 4)
    expect(axis.y2).toBeCloseTo(ankleMid.y, 4)

    const sagLm = buildPushupLandmarks({ elbowAngleDeg: 120, bodyLineAngleDeg: 145 })
    const sag = computeGhostGuide({ exerciseCode: 'pushup', landmarks: sagLm })!
    expect(sag.outOfBounds).toBe(true)
    expect(sag.measuredAngleDeg).toBeCloseTo(145, 0)
    expect(lines(sag)[0]!.tone).toBe('error')
  })

  it('bicep_curl_draws_vertical_upper_arm_reference_and_30_degree_cone', () => {
    const goodLm = buildBicepCurlLandmarks({ elbowAngleDeg: 80, elbowDriftDeg: 8 })
    const good = computeGhostGuide({ exerciseCode: 'bicep_curl', landmarks: goodLm })!
    expect(good.outOfBounds).toBe(false)
    expect(good.safeLimitDeg).toBe(GHOST_BICEP_CURL_DRIFT_LIMIT_DEG)
    expect(good.measuredAngleDeg).toBeCloseTo(8, 0)

    const leftShoulder = goodLm[POSE_LANDMARK_INDEX.LEFT_SHOULDER]!
    const cone = polygons(good)[0]!
    expect(cone.tone).toBe('safe')
    expect(cone.points[0]!.x).toBeCloseTo(leftShoulder.x, 4)
    expect(cone.points[0]!.y).toBeCloseTo(leftShoulder.y, 4)
    for (const point of cone.points.slice(1)) {
      expect(point.y).toBeGreaterThanOrEqual(leftShoulder.y - 1e-6)
    }
    const verticalRef = lines(good)[0]!
    expect(verticalRef.dashed).toBe(true)
    expect(verticalRef.x1).toBeCloseTo(leftShoulder.x, 4)
    expect(verticalRef.x2).toBeCloseTo(leftShoulder.x, 4)
    expect(verticalRef.y1).toBeCloseTo(leftShoulder.y, 4)
    expect(verticalRef.y2).toBeGreaterThan(leftShoulder.y)

    const swungLm = buildBicepCurlLandmarks({ elbowAngleDeg: 80, elbowDriftDeg: 45 })
    const swung = computeGhostGuide({ exerciseCode: 'bicep_curl', landmarks: swungLm })!
    expect(swung.outOfBounds).toBe(true)
    expect(swung.measuredAngleDeg).toBeCloseTo(45, 1)
    expect(polygons(swung)[0]!.tone).toBe('error')
  })

  it('shoulder_press_draws_20_degree_trunk_corridor_and_top_lockout_line', () => {
    const goodLm = buildShoulderPressLandmarks({ elbowAngleDeg: 150, trunkLeanDeg: 6 })
    const good = computeGhostGuide({ exerciseCode: 'shoulder_press', landmarks: goodLm })!
    expect(good.outOfBounds).toBe(false)
    expect(good.safeLimitDeg).toBe(GHOST_SHOULDER_PRESS_TRUNK_LIMIT_DEG)
    expect(good.measuredAngleDeg).toBeCloseTo(6, 1)

    const corridor = polygons(good)[0]!
    const hipMid = {
      x: (goodLm[23]!.x + goodLm[24]!.x) / 2,
      y: (goodLm[23]!.y + goodLm[24]!.y) / 2,
    }
    expect(corridor.tone).toBe('safe')
    expect(corridor.points[0]!.x).toBeCloseTo(hipMid.x, 4)
    expect(corridor.points[0]!.y).toBeCloseTo(hipMid.y, 4)
    for (const point of corridor.points.slice(1)) {
      expect(point.y).toBeLessThanOrEqual(hipMid.y + 1e-6)
    }

    const shoulderMidY = (goodLm[11]!.y + goodLm[12]!.y) / 2
    const topLine = lines(good).find((line) => line.y1 === line.y2 && line.dashed)!
    expect(topLine).toBeDefined()
    expect(topLine.y1).toBeLessThan(shoulderMidY)
    expect(topLine.tone).toBe('safe')

    const leanLm = buildShoulderPressLandmarks({ elbowAngleDeg: 150, trunkLeanDeg: 35 })
    const lean = computeGhostGuide({ exerciseCode: 'shoulder_press', landmarks: leanLm })!
    expect(lean.outOfBounds).toBe(true)
    expect(lean.measuredAngleDeg).toBeCloseTo(35, 1)
    expect(polygons(lean)[0]!.tone).toBe('error')
  })

  it('glute_bridge_draws_shoulder_to_knee_extension_line_and_flags_incomplete_lockout', () => {
    const goodLm = buildGluteBridgeLandmarks({ hipAngleDeg: 170 })
    const good = computeGhostGuide({ exerciseCode: 'glute_bridge', landmarks: goodLm })!
    expect(good.outOfBounds).toBe(false)
    expect(good.safeLimitDeg).toBe(GHOST_GLUTE_BRIDGE_HIP_MIN_DEG)
    expect(good.measuredAngleDeg).toBeCloseTo(170, 0)
    const extLine = lines(good)[0]!
    expect(extLine.dashed).toBe(true)
    expect(extLine.tone).toBe('safe')
    expect(extLine.x1).toBeCloseTo(goodLm[11]!.x, 4)
    expect(extLine.y1).toBeCloseTo(goodLm[11]!.y, 4)
    expect(extLine.x2).toBeCloseTo(goodLm[25]!.x, 4)
    expect(extLine.y2).toBeCloseTo(goodLm[25]!.y, 4)

    const lowLm = buildGluteBridgeLandmarks({ hipAngleDeg: 140 })
    const low = computeGhostGuide({ exerciseCode: 'glute_bridge', landmarks: lowLm })!
    expect(low.outOfBounds).toBe(true)
    expect(low.measuredAngleDeg).toBeCloseTo(140, 0)
    expect(lines(low)[0]!.tone).toBe('error')
  })

  it('hides_gracefully_when_required_landmarks_are_below_0_50_or_tracking_lost', () => {
    // every exercise returns null when its required keypoints drop below 0.50 visibility
    const hidePairs: Array<{
      code: VisionExerciseCode
      landmarks: NormalizedLandmark[]
      indices: number[]
    }> = [
      {
        code: 'squat',
        landmarks: buildSquatLandmarks({ kneeAngleDeg: 120 }),
        indices: [POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.RIGHT_KNEE],
      },
      {
        code: 'lunge',
        landmarks: buildLungeLandmarks({ leadKneeAngleDeg: 120 }),
        indices: [POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.RIGHT_KNEE],
      },
      {
        code: 'pushup',
        landmarks: buildPushupLandmarks({ elbowAngleDeg: 120 }),
        indices: [POSE_LANDMARK_INDEX.LEFT_ANKLE, POSE_LANDMARK_INDEX.RIGHT_ANKLE],
      },
      {
        code: 'bicep_curl',
        landmarks: buildBicepCurlLandmarks({ elbowAngleDeg: 80 }),
        indices: [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_SHOULDER],
      },
      {
        code: 'shoulder_press',
        landmarks: buildShoulderPressLandmarks({ elbowAngleDeg: 150 }),
        indices: [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.RIGHT_HIP],
      },
      {
        code: 'glute_bridge',
        landmarks: buildGluteBridgeLandmarks({ hipAngleDeg: 170 }),
        indices: [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.RIGHT_HIP],
      },
    ]

    for (const kill of hidePairs) {
      const landmarks = cloneLandmarks(kill.landmarks)
      for (const index of kill.indices) {
        landmarks[index] = { ...landmarks[index]!, visibility: 0.49 }
      }
      expect(
        computeGhostGuide({ exerciseCode: kill.code, landmarks }),
        `${kill.code} low visibility`,
      ).toBeNull()

      // boundary: visibility exactly 0.50 is accepted
      for (const index of kill.indices) {
        landmarks[index] = { ...landmarks[index]!, visibility: 0.5 }
      }
      expect(
        computeGhostGuide({ exerciseCode: kill.code, landmarks }),
        `${kill.code} boundary visibility`,
      ).not.toBeNull()

      // trackingLost short-circuits even with perfect visibility
      expect(
        computeGhostGuide({ exerciseCode: kill.code, landmarks: kill.landmarks, trackingLost: true }),
      ).toBeNull()
    }
  })
})
