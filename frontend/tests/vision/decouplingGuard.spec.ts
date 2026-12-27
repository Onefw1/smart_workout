import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ADAPTER_FILES = new Set([
  'poseRunner.ts',
  'sandboxStudioRenderer.ts',
  'skeletonRenderer.ts',
  'snapshotCapture.ts',
  'speechSpeaker.ts',
  'cameraCompositeRecorder.ts',
])

const FORBIDDEN_PATTERNS = [
  /\bwindow\b/,
  /\bdocument\b/,
  /\bHTMLElement\b/,
  /\bHTMLVideoElement\b/,
  /\bHTMLCanvasElement\b/,
  /\bCanvasRenderingContext2D\b/,
  /navigator\.mediaDevices/,
  /\bspeechSynthesis\b/,
  /\brequestAnimationFrame\b/,
  /performance\.now/,
  /from\s+['"]vue['"]/,
  /from\s+['"]pinia['"]/,
  /@mediapipe\/tasks-vision/,
]

describe('Vision pure-module decoupling guard (AC-NFR-03)', () => {
  it('pure_vision_modules_have_zero_dom_imports', () => {
    const visionDir = resolve(__dirname, '../../src/vision')
    const tsFiles = readdirSync(visionDir).filter(
      (file) => file.endsWith('.ts') && !ADAPTER_FILES.has(file),
    )

    expect(tsFiles.length).toBeGreaterThanOrEqual(1)

    for (const file of tsFiles) {
      const source = readFileSync(resolve(visionDir, file), 'utf-8')
      for (const pattern of FORBIDDEN_PATTERNS) {
        expect(source, `Forbidden DOM/framework reference ${pattern} in ${file}`).not.toMatch(
          pattern,
        )
      }
    }
  })
})
