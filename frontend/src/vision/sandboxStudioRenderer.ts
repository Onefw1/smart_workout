// Canvas adapter that paints the built-in sandbox studio backdrop with cue label.
// Browser/DOM adapter module (allow-listed in tests/vision/decouplingGuard.spec.ts).

import { POSE_LANDMARK_INDEX, type NormalizedLandmark, type VisionExerciseCode } from './types'

export function drawSandboxStudioFrame(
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
