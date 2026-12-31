// Browser Canvas 2D overlay renderer for semantic color-coded skeleton & dynamic angle sectors.
// Strictly follows docs/01-requirements.md (FR-05), AC-05-1, and docs/04-core-implementation.md §4.1.

import { POSE_HUD_PALETTES, type PoseHudPalette } from '@/components/themeTokens'
import {
  POSE_LANDMARK_INDEX,
  calculateAngle2D,
  getExerciseStrategy,
  type ActiveBodySide,
  type FormErrorCode,
  type NormalizedLandmark,
  type SkeletonSegment,
  type VisionExerciseCode,
} from './index'
import type { GhostGuideOverlay } from './ghostGuide'
import type { TrailBand, TrailRenderSegment } from './movementTrail'

export const COLOR_COMPLIANT = '#22C55E'
export const COLOR_COMPLIANT_GLOW = 'rgba(16, 185, 129, 0.55)'
export const COLOR_ERROR = '#F43F5E'
export const COLOR_ERROR_GLOW = 'rgba(251, 113, 133, 0.72)'
export const COLOR_JOINT_NEUTRAL = '#38BDF8'
export const GHOST_GUIDE_SAFE_COLOR = '#22D3EE'
export const GHOST_GUIDE_ERROR_COLOR = '#F43F5E'

/** Colour tier for movement-trail strokes: eccentric cyan, concentric neon green, peak indigo, error coral. */
export const TRAIL_BAND_COLORS: Readonly<Record<TrailBand, string>> = {
  eccentric: '#22D3EE',
  concentric: '#4ADE80',
  bottom_or_peak: '#818CF8',
  error: '#FB7185',
}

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
  /** Theme-aware glass colors for angle pills / joint cores. Bones stay constant over video. */
  hud?: PoseHudPalette
  /** Whether to draw the top-layer movement trail (defaults to true when segments are supplied). */
  showTrail?: boolean
  /** Whether to draw the bottom-layer AR ghost guide (defaults to true when an overlay is supplied). */
  showGhostGuide?: boolean
  /** Pre-segmented trail polylines from the pure MovementTrailTracker. */
  trailSegments?: readonly TrailRenderSegment[]
  /** Pure ghost guide overlay computed for the current frame. */
  ghostGuide?: GhostGuideOverlay | null
}

function hexToRgba(hex: string, alpha: number): string {
  const normalized = hex.replace('#', '')
  const value =
    normalized.length === 3
      ? normalized
          .split('')
          .map((c) => c + c)
          .join('')
      : normalized
  const parsed = Number.parseInt(value, 16)
  if (!Number.isFinite(parsed)) return `rgba(255, 255, 255, ${alpha})`
  const r = (parsed >> 16) & 255
  const g = (parsed >> 8) & 255
  const b = parsed & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function drawGhostGuide(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlay: GhostGuideOverlay,
  mirrorX: boolean,
  baseScale: number,
): void {
  const mapX = (x: number): number => (mirrorX ? 1 - x : x) * width
  const mapY = (y: number): number => y * height
  const dashPattern = [Math.max(4, 7 * baseScale), Math.max(4, 6 * baseScale)]

  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  for (const primitive of overlay.primitives) {
    const toneColor =
      primitive.tone === 'error' ? GHOST_GUIDE_ERROR_COLOR : GHOST_GUIDE_SAFE_COLOR

    if (primitive.kind === 'polygon') {
      if (primitive.points.length < 3) continue
      ctx.beginPath()
      for (let i = 0; i < primitive.points.length; i += 1) {
        const point = primitive.points[i]
        if (!point) continue
        const px = mapX(point.x)
        const py = mapY(point.y)
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fillStyle = hexToRgba(toneColor, primitive.tone === 'error' ? 0.16 : 0.11)
      ctx.fill()
      ctx.setLineDash(primitive.dashed ? dashPattern : [])
      ctx.strokeStyle = hexToRgba(toneColor, primitive.tone === 'error' ? 0.92 : 0.72)
      ctx.lineWidth = (primitive.tone === 'error' ? 2.2 : 1.5) * baseScale
      ctx.stroke()
      continue
    }

    ctx.beginPath()
    ctx.moveTo(mapX(primitive.x1), mapY(primitive.y1))
    ctx.lineTo(mapX(primitive.x2), mapY(primitive.y2))
    ctx.setLineDash(primitive.dashed ? dashPattern : [])
    ctx.strokeStyle = hexToRgba(toneColor, 0.9)
    ctx.lineWidth = (primitive.tone === 'error' ? 2.4 : 1.7) * baseScale
    ctx.stroke()
  }

  ctx.setLineDash([])
  ctx.restore()
}

function drawTrail(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  segments: readonly TrailRenderSegment[],
  mirrorX: boolean,
  baseScale: number,
): void {
  const mapX = (x: number): number => (mirrorX ? 1 - x : x) * width
  const mapY = (y: number): number => y * height
  let anchorPoint: { x: number; y: number } | null = null
  let anchorColor: string | null = null

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const segment of segments) {
    const points = segment.points
    if (points.length === 0) continue
    const color = TRAIL_BAND_COLORS[segment.band] ?? COLOR_COMPLIANT
    const last = points[points.length - 1]
    if (last) {
      anchorPoint = { x: mapX(last.x), y: mapY(last.y) }
      anchorColor = color
    }
    if (points.length < 2) continue

    const denom = Math.max(1, points.length - 1)
    for (let i = 1; i < points.length; i += 1) {
      const from = points[i - 1]
      const to = points[i]
      if (!from || !to) continue
      const t = i / denom
      ctx.beginPath()
      ctx.moveTo(mapX(from.x), mapY(from.y))
      ctx.lineTo(mapX(to.x), mapY(to.y))
      ctx.strokeStyle = hexToRgba(color, 0.22 + 0.68 * t)
      ctx.lineWidth = (1.4 + 4.4 * t) * baseScale
      ctx.stroke()
    }
  }

  if (anchorPoint && anchorColor) {
    const glowRadius = 13 * baseScale
    const gradient = ctx.createRadialGradient(
      anchorPoint.x,
      anchorPoint.y,
      0,
      anchorPoint.x,
      anchorPoint.y,
      glowRadius,
    )
    gradient.addColorStop(0, hexToRgba(anchorColor, 0.6))
    gradient.addColorStop(1, hexToRgba(anchorColor, 0))
    ctx.beginPath()
    ctx.arc(anchorPoint.x, anchorPoint.y, glowRadius, 0, Math.PI * 2)
    ctx.fillStyle = gradient
    ctx.fill()

    ctx.beginPath()
    ctx.arc(anchorPoint.x, anchorPoint.y, 4 * baseScale, 0, Math.PI * 2)
    ctx.fillStyle = anchorColor
    ctx.fill()

    ctx.beginPath()
    ctx.arc(anchorPoint.x, anchorPoint.y, 1.6 * baseScale, 0, Math.PI * 2)
    ctx.fillStyle = '#FFFFFF'
    ctx.fill()
  }

  ctx.restore()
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
  hud: PoseHudPalette,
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

  ctx.fillStyle = hud.pillBg
  ctx.strokeStyle = strokeStyle
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(bx, by, boxW, boxH, 6)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = isError ? hud.pillTextError : hud.pillTextOk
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
  hud: PoseHudPalette,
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
  drawAngleSector(ctx, pA, pB, pC, angleDeg, radius, isError, labelPrefix, hud)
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
  const hud = options.hud ?? POSE_HUD_PALETTES.light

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

  // 0. Bottom layer: AR ghost standard-reference lines & safety envelopes
  if (options.showGhostGuide !== false && options.ghostGuide) {
    drawGhostGuide(ctx, width, height, options.ghostGuide, mirrorX, baseScale)
  }

  // 1. Registry-driven dynamic angle sectors rendered under joints for clarity
  const drawLeft = activeSide === 'left' || activeSide === 'both' || activeSide === null
  const strategy = getExerciseStrategy(exerciseCode)

  for (const sector of strategy.angleSectors) {
    const isSectorError = sector.errorCodes.some((code) => activeErrors.includes(code))
    const radius = Math.round(sectorRadius * sector.radiusScale)

    if (drawLeft) {
      drawTripletSectorIfVisible(
        ctx,
        landmarks,
        sector.leftTriplet,
        width,
        height,
        mirrorX,
        radius,
        isSectorError,
        sector.labelPrefix,
        hud,
      )
    }

    const shouldDrawRight =
      activeSide === 'right' || (activeSide === 'both' && sector.drawRightWhenBoth)
    if (shouldDrawRight) {
      drawTripletSectorIfVisible(
        ctx,
        landmarks,
        sector.rightTriplet,
        width,
        height,
        mirrorX,
        radius,
        isSectorError,
        sector.labelPrefix,
        hud,
      )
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
    ctx.fillStyle = hud.jointCore
    ctx.fill()
  }
  ctx.restore()

  // 5. Top layer: gradient-thickness movement trail & current anchor glow
  if (options.showTrail !== false && options.trailSegments && options.trailSegments.length > 0) {
    drawTrail(ctx, width, height, options.trailSegments, mirrorX, baseScale)
  }
}

/**
 * Draws a bottom-left HUD caption badge onto offscreen snapshot frames.
 */
export function drawSnapshotBadge(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  caption: string,
  hud: PoseHudPalette = POSE_HUD_PALETTES.light,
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

  ctx.fillStyle = hud.snapshotBadgeBg
  ctx.strokeStyle = hud.snapshotBadgeStroke
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(x, y, boxW, boxH, 8)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = hud.snapshotBadgeText
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(caption, x + padX, y + boxH / 2 + 0.5, boxW - padX * 2)
  ctx.restore()
}
