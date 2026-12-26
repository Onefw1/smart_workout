// Browser Canvas 2D overlay renderer for semantic color-coded skeleton & dynamic angle sectors.
// Strictly follows docs/01-requirements.md (FR-05), AC-05-1, and docs/04-core-implementation.md §4.1.

import {
  POSE_LANDMARK_INDEX,
  calculateAngle2D,
  type ActiveBodySide,
  type FormErrorCode,
  type NormalizedLandmark,
  type SkeletonSegment,
  type VisionExerciseCode,
} from './index'

export const COLOR_COMPLIANT = '#22C55E'
export const COLOR_COMPLIANT_GLOW = 'rgba(16, 185, 129, 0.55)'
export const COLOR_ERROR = '#F43F5E'
export const COLOR_ERROR_GLOW = 'rgba(251, 113, 133, 0.72)'
export const COLOR_JOINT_NEUTRAL = '#38BDF8'

const VISIBILITY_DRAW_THRESHOLD = 0.35

const BASE_SKELETON_SEGMENTS: readonly SkeletonSegment[] = [
  // Torso & shoulders
  [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_SHOULDER],
  [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_HIP],
  [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_HIP],
  [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.RIGHT_HIP],
  // Arms
  [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_ELBOW],
  [POSE_LANDMARK_INDEX.LEFT_ELBOW, POSE_LANDMARK_INDEX.LEFT_WRIST],
  [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_ELBOW],
  [POSE_LANDMARK_INDEX.RIGHT_ELBOW, POSE_LANDMARK_INDEX.RIGHT_WRIST],
  // Legs
  [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.LEFT_KNEE],
  [POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.LEFT_ANKLE],
  [POSE_LANDMARK_INDEX.RIGHT_HIP, POSE_LANDMARK_INDEX.RIGHT_KNEE],
  [POSE_LANDMARK_INDEX.RIGHT_KNEE, POSE_LANDMARK_INDEX.RIGHT_ANKLE],
]

const KEY_JOINT_INDICES: readonly number[] = [
  POSE_LANDMARK_INDEX.LEFT_SHOULDER,
  POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
  POSE_LANDMARK_INDEX.LEFT_ELBOW,
  POSE_LANDMARK_INDEX.RIGHT_ELBOW,
  POSE_LANDMARK_INDEX.LEFT_WRIST,
  POSE_LANDMARK_INDEX.RIGHT_WRIST,
  POSE_LANDMARK_INDEX.LEFT_HIP,
  POSE_LANDMARK_INDEX.RIGHT_HIP,
  POSE_LANDMARK_INDEX.LEFT_KNEE,
  POSE_LANDMARK_INDEX.RIGHT_KNEE,
  POSE_LANDMARK_INDEX.LEFT_ANKLE,
  POSE_LANDMARK_INDEX.RIGHT_ANKLE,
]

export interface PoseRenderOptions {
  landmarks: readonly NormalizedLandmark[]
  exerciseCode: VisionExerciseCode
  activeSide: ActiveBodySide | null
  activeErrors: readonly FormErrorCode[]
  highlightSegments: readonly SkeletonSegment[]
  mirrorX?: boolean
}

function segmentKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`
}

function toPixel(
  lm: NormalizedLandmark,
  width: number,
  height: number,
  mirrorX: boolean,
): { x: number; y: number } {
  return {
    x: (mirrorX ? 1 - lm.x : lm.x) * width,
    y: lm.y * height,
  }
}

function isDrawable(lm: NormalizedLandmark | undefined): lm is NormalizedLandmark {
  return Boolean(
    lm &&
      Number.isFinite(lm.x) &&
      Number.isFinite(lm.y) &&
      lm.visibility >= VISIBILITY_DRAW_THRESHOLD,
  )
}

function drawAngleSector(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number },
  vertex: { x: number; y: number },
  c: { x: number; y: number },
  angleDeg: number,
  radius: number,
  isError: boolean,
  labelPrefix: string,
): void {
  const angleA = Math.atan2(a.y - vertex.y, a.x - vertex.x)
  const angleC = Math.atan2(c.y - vertex.y, c.x - vertex.x)

  let diff = angleC - angleA
  while (diff <= -Math.PI) diff += Math.PI * 2
  while (diff > Math.PI) diff -= Math.PI * 2

  const anticlockwise = diff < 0
  const fillStyle = isError ? 'rgba(244, 63, 94, 0.34)' : 'rgba(34, 197, 94, 0.24)'
  const strokeStyle = isError ? COLOR_ERROR : COLOR_COMPLIANT

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(vertex.x, vertex.y)
  ctx.arc(vertex.x, vertex.y, radius, angleA, angleC, anticlockwise)
  ctx.closePath()
  ctx.fillStyle = fillStyle
  ctx.fill()

  ctx.beginPath()
  ctx.arc(vertex.x, vertex.y, radius, angleA, angleC, anticlockwise)
  ctx.strokeStyle = strokeStyle
  ctx.lineWidth = Math.max(2, radius * 0.08)
  ctx.stroke()

  // Position degree pill along the interior bisector
  const midAngle = angleA + diff / 2
  const labelDist = radius + Math.max(24, radius * 0.65)
  const lx = vertex.x + Math.cos(midAngle) * labelDist
  const ly = vertex.y + Math.sin(midAngle) * labelDist

  const text = `${labelPrefix} ${Math.round(angleDeg)}°`
  const fontSize = Math.max(12, Math.round(radius * 0.42))
  ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`
  const metrics = ctx.measureText(text)
  const padX = 7
  const boxW = metrics.width + padX * 2
  const boxH = fontSize + 8

  const bx = Math.max(6, Math.min(ctx.canvas.width - boxW - 6, lx - boxW / 2))
  const by = Math.max(6, Math.min(ctx.canvas.height - boxH - 6, ly - boxH / 2))

  ctx.fillStyle = 'rgba(9, 13, 22, 0.84)'
  ctx.strokeStyle = strokeStyle
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(bx, by, boxW, boxH, 6)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = isError ? '#FFE4E6' : '#DCFCE7'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, bx + boxW / 2, by + boxH / 2 + 0.5)
  ctx.restore()
}

function drawTripletSectorIfVisible(
  ctx: CanvasRenderingContext2D,
  landmarks: readonly NormalizedLandmark[],
  indices: readonly [number, number, number],
  width: number,
  height: number,
  mirrorX: boolean,
  radius: number,
  isError: boolean,
  labelPrefix: string,
): void {
  const lmA = landmarks[indices[0]]
  const lmB = landmarks[indices[1]]
  const lmC = landmarks[indices[2]]
  if (!isDrawable(lmA) || !isDrawable(lmB) || !isDrawable(lmC)) {
    return
  }
  const pA = toPixel(lmA, width, height, mirrorX)
  const pB = toPixel(lmB, width, height, mirrorX)
  const pC = toPixel(lmC, width, height, mirrorX)
  const angleDeg = calculateAngle2D(pA, pB, pC)
  if (angleDeg === null) {
    return
  }
  drawAngleSector(ctx, pA, pB, pC, angleDeg, radius, isError, labelPrefix)
}

/**
 * Renders full semantic color-coded skeleton and real-time joint angle sectors onto a Canvas 2D context.
 */
export function renderPoseOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: PoseRenderOptions,
): void {
  const { landmarks, exerciseCode, activeSide, activeErrors, highlightSegments, mirrorX = false } =
    options

  if (landmarks.length === 0 || width <= 0 || height <= 0) {
    return
  }

  const errorSegmentKeys = new Set<string>()
  const errorJointIndices = new Set<number>()
  for (const [a, b] of highlightSegments) {
    errorSegmentKeys.add(segmentKey(a, b))
    errorJointIndices.add(a)
    errorJointIndices.add(b)
  }

  const baseScale = Math.max(0.75, Math.min(1.6, width / 640))
  const sectorRadius = Math.round(28 * baseScale)

  // 1. Dynamic angle sectors under joints for clarity
  const drawLeft = activeSide === 'left' || activeSide === 'both' || activeSide === null
  const drawRight = activeSide === 'right' || activeSide === 'both'

  if (exerciseCode === 'squat') {
    const kneeErr =
      activeErrors.includes('SQUAT_INSUFFICIENT_DEPTH') ||
      activeErrors.includes('SQUAT_KNEE_VALGUS')
    const hipErr = activeErrors.includes('SQUAT_EXCESSIVE_LEAN')

    if (drawLeft) {
      drawTripletSectorIfVisible(
        ctx,
        landmarks,
        [
          POSE_LANDMARK_INDEX.LEFT_HIP,
          POSE_LANDMARK_INDEX.LEFT_KNEE,
          POSE_LANDMARK_INDEX.LEFT_ANKLE,
        ],
        width,
        height,
        mirrorX,
        sectorRadius,
        kneeErr,
        '膝',
      )
      drawTripletSectorIfVisible(
        ctx,
        landmarks,
        [
          POSE_LANDMARK_INDEX.LEFT_SHOULDER,
          POSE_LANDMARK_INDEX.LEFT_HIP,
          POSE_LANDMARK_INDEX.LEFT_KNEE,
        ],
        width,
        height,
        mirrorX,
        Math.round(sectorRadius * 0.9),
        hipErr,
        '髋',
      )
    }
    if (drawRight) {
      drawTripletSectorIfVisible(
        ctx,
        landmarks,
        [
          POSE_LANDMARK_INDEX.RIGHT_HIP,
          POSE_LANDMARK_INDEX.RIGHT_KNEE,
          POSE_LANDMARK_INDEX.RIGHT_ANKLE,
        ],
        width,
        height,
        mirrorX,
        sectorRadius,
        kneeErr,
        '膝',
      )
      if (activeSide === 'right') {
        drawTripletSectorIfVisible(
          ctx,
          landmarks,
          [
            POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
            POSE_LANDMARK_INDEX.RIGHT_HIP,
            POSE_LANDMARK_INDEX.RIGHT_KNEE,
          ],
          width,
          height,
          mirrorX,
          Math.round(sectorRadius * 0.9),
          hipErr,
          '髋',
        )
      }
    }
  } else {
    const elbowErr =
      activeErrors.includes('PUSHUP_INSUFFICIENT_DEPTH') ||
      activeErrors.includes('PUSHUP_FAST_ECCENTRIC')
    const bodyErr = activeErrors.includes('PUSHUP_HIP_SAG_OR_PIKE')

    if (drawLeft) {
      drawTripletSectorIfVisible(
        ctx,
        landmarks,
        [
          POSE_LANDMARK_INDEX.LEFT_SHOULDER,
          POSE_LANDMARK_INDEX.LEFT_ELBOW,
          POSE_LANDMARK_INDEX.LEFT_WRIST,
        ],
        width,
        height,
        mirrorX,
        sectorRadius,
        elbowErr,
        '肘',
      )
      drawTripletSectorIfVisible(
        ctx,
        landmarks,
        [
          POSE_LANDMARK_INDEX.LEFT_SHOULDER,
          POSE_LANDMARK_INDEX.LEFT_HIP,
          POSE_LANDMARK_INDEX.LEFT_ANKLE,
        ],
        width,
        height,
        mirrorX,
        Math.round(sectorRadius * 0.95),
        bodyErr,
        '髋',
      )
    }
    if (drawRight) {
      drawTripletSectorIfVisible(
        ctx,
        landmarks,
        [
          POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
          POSE_LANDMARK_INDEX.RIGHT_ELBOW,
          POSE_LANDMARK_INDEX.RIGHT_WRIST,
        ],
        width,
        height,
        mirrorX,
        sectorRadius,
        elbowErr,
        '肘',
      )
      if (activeSide === 'right') {
        drawTripletSectorIfVisible(
          ctx,
          landmarks,
          [
            POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
            POSE_LANDMARK_INDEX.RIGHT_HIP,
            POSE_LANDMARK_INDEX.RIGHT_ANKLE,
          ],
          width,
          height,
          mirrorX,
          Math.round(sectorRadius * 0.95),
          bodyErr,
          '髋',
        )
      }
    }
  }

  // 2. Render extra error segments (e.g. knee-to-knee valgus indicator line)
  const segmentsToDraw: SkeletonSegment[] = [...BASE_SKELETON_SEGMENTS]
  const baseKeys = new Set(BASE_SKELETON_SEGMENTS.map(([a, b]) => segmentKey(a, b)))
  for (const seg of highlightSegments) {
    if (!baseKeys.has(segmentKey(seg[0], seg[1]))) {
      segmentsToDraw.push(seg)
    }
  }

  // 3. Draw skeleton bones (compliant fluorescent green vs error coral red)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const [idxA, idxB] of segmentsToDraw) {
    const lmA = landmarks[idxA]
    const lmB = landmarks[idxB]
    if (!isDrawable(lmA) || !isDrawable(lmB)) continue

    const pA = toPixel(lmA, width, height, mirrorX)
    const pB = toPixel(lmB, width, height, mirrorX)
    const isErr = errorSegmentKeys.has(segmentKey(idxA, idxB))

    ctx.beginPath()
    ctx.moveTo(pA.x, pA.y)
    ctx.lineTo(pB.x, pB.y)
    ctx.strokeStyle = isErr ? COLOR_ERROR : COLOR_COMPLIANT
    ctx.lineWidth = (isErr ? 5.5 : 3.8) * baseScale
    ctx.shadowColor = isErr ? COLOR_ERROR_GLOW : COLOR_COMPLIANT_GLOW
    ctx.shadowBlur = isErr ? 14 : 8
    ctx.stroke()
  }
  ctx.restore()

  // 4. Draw key joint nodes
  ctx.save()
  for (const idx of KEY_JOINT_INDICES) {
    const lm = landmarks[idx]
    if (!isDrawable(lm)) continue
    const p = toPixel(lm, width, height, mirrorX)
    const isErr = errorJointIndices.has(idx)
    const outerRadius = (isErr ? 7.5 : 5.2) * baseScale

    if (isErr) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, outerRadius + 4 * baseScale, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.5)'
      ctx.lineWidth = 2 * baseScale
      ctx.stroke()
    }

    ctx.beginPath()
    ctx.arc(p.x, p.y, outerRadius, 0, Math.PI * 2)
    ctx.fillStyle = isErr ? COLOR_ERROR : COLOR_COMPLIANT
    ctx.fill()

    ctx.beginPath()
    ctx.arc(p.x, p.y, outerRadius * 0.45, 0, Math.PI * 2)
    ctx.fillStyle = '#090D16'
    ctx.fill()
  }
  ctx.restore()
}

/**
 * Draws a bottom-left dark HUD caption badge onto offscreen snapshot frames.
 */
export function drawSnapshotBadge(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  caption: string,
): void {
  const fontSize = Math.max(12, Math.round(width * 0.022))
  ctx.save()
  ctx.font = `600 ${fontSize}px "Inter", "Microsoft YaHei", sans-serif`
  const padX = 12
  const textWidth = ctx.measureText(caption).width
  const boxW = Math.min(width - 24, textWidth + padX * 2)
  const boxH = fontSize + 16
  const x = 12
  const y = height - boxH - 12

  ctx.fillStyle = 'rgba(9, 13, 22, 0.88)'
  ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(x, y, boxW, boxH, 8)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = '#F8FAFC'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(caption, x + padX, y + boxH / 2 + 0.5, boxW - padX * 2)
  ctx.restore()
}
