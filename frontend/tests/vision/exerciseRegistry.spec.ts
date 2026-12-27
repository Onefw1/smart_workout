import { describe, expect, it } from 'vitest'
import {
  EXERCISE_REGISTRY,
  EXERCISE_STRATEGY_LIST,
  FORM_ERROR_METADATA,
  VISION_EXERCISE_CODES,
  createExerciseStateMachine,
  getExerciseStrategy,
  isVisionExerciseCode,
} from '../../src/vision'

describe('Exercise Strategy Registry (6-movement extensible vision core)', () => {
  it('registers_all_6_exercises_with_complete_metadata_sectors_and_factories', () => {
    expect(EXERCISE_STRATEGY_LIST).toHaveLength(6)
    expect(EXERCISE_STRATEGY_LIST.map((s) => s.code)).toEqual([...VISION_EXERCISE_CODES])

    for (const code of VISION_EXERCISE_CODES) {
      expect(isVisionExerciseCode(code)).toBe(true)
      const strategy = getExerciseStrategy(code)
      expect(strategy).toBe(EXERCISE_REGISTRY[code])
      expect(strategy.name.length).toBeGreaterThan(0)
      expect(strategy.targetMuscleTags.length).toBeGreaterThanOrEqual(2)
      expect(strategy.recommendedViewLabel.length).toBeGreaterThan(0)
      expect(strategy.phaseSteps).toHaveLength(4)
      expect(strategy.angleSectors.length).toBeGreaterThanOrEqual(1)
      expect(strategy.errorCodes.length).toBeGreaterThanOrEqual(2)

      // Every registered error code must exist in FORM_ERROR_METADATA and match exerciseCode
      for (const errCode of strategy.errorCodes) {
        const meta = FORM_ERROR_METADATA[errCode]
        expect(meta).toBeDefined()
        expect(meta.exerciseCode).toBe(code)
        expect(meta.highlightSegments.length).toBeGreaterThan(0)
      }

      // Polymorphic factory creates clean IDLE machine
      const sm = createExerciseStateMachine(code)
      expect(sm.exerciseCode).toBe(code)
      expect(sm.currentPhase).toBe('IDLE')
      expect(sm.repCount).toBe(0)
      expect(sm.getSessionSummary().exerciseCode).toBe(code)
    }

    expect(isVisionExerciseCode('plank')).toBe(false)
    expect(isVisionExerciseCode(null)).toBe(false)
  })
})
