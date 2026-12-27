import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  clampNumericValue,
  createNumericStepperController,
  inferDecimalPrecision,
  parseAndValidateNumericInput,
  resolveStepperInputMode,
  stepNumericValue,
} from '@/components/numericStepper'

describe('NumericStepperInput pure controller and validation logic (AC-06-7)', () => {
  it('allows direct input of valid integer and decimal values on blur/Enter', () => {
    const intController = createNumericStepperController(8, { min: 1, max: 30, step: 1 })
    expect(intController.getState().inputMode).toBe('numeric')
    expect(intController.getState().draftText).toBe('8')

    intController.onFocus()
    expect(intController.onInput('18').draftText).toBe('18')
    const intCommit = intController.commit()
    expect(intCommit).toEqual({
      value: 18,
      display: '18',
      changed: true,
      valid: true,
    })
    expect(intController.getState().committedValue).toBe(18)

    // Supports decimal precision inferred from step and decimal inputmode
    const decController = createNumericStepperController(20, { min: 0.5, max: 100, step: 0.5 })
    expect(decController.getState().inputMode).toBe('decimal')

    decController.onFocus()
    expect(decController.onInput('22.5').draftText).toBe('22.5')
    const decCommit = decController.commit()
    expect(decCommit).toEqual({
      value: 22.5,
      display: '22.5',
      changed: true,
      valid: true,
    })

    // Rounds excess decimals to configured step precision
    decController.onFocus()
    decController.onInput('12.76')
    expect(decController.commit()).toEqual({
      value: 12.8,
      display: '12.8',
      changed: true,
      valid: true,
    })

    // Filters non-numeric suffixes and full-width Chinese IME characters
    expect(parseAndValidateNumericInput('15次', { min: 1, max: 30, step: 1 }, 8)).toEqual({
      valid: true,
      value: 15,
      display: '15',
    })
    expect(parseAndValidateNumericInput('１２．５kg', { min: 0, max: 50, step: 0.5 }, 8)).toEqual({
      valid: true,
      value: 12.5,
      display: '12.5',
    })
    expect(parseAndValidateNumericInput('12.7', { min: 1, max: 30, step: 1 }, 8)).toEqual({
      valid: true,
      value: 13,
      display: '13',
    })
  })

  it('preserves empty string during editing and reverts to previous valid value on blur/Enter', () => {
    const controller = createNumericStepperController(12, { min: 1, max: 30, step: 1 })
    controller.onFocus()

    // Deleting characters step-by-step must not snap back to default or 0
    expect(controller.onInput('1').draftText).toBe('1')
    expect(controller.getState().committedValue).toBe(12)

    expect(controller.onInput('').draftText).toBe('')
    expect(controller.getState().committedValue).toBe(12)

    // Blur/Enter while empty reverts back to last valid value (12)
    const emptyCommit = controller.commit()
    expect(emptyCommit).toEqual({
      value: 12,
      display: '12',
      changed: false,
      valid: false,
    })
    expect(controller.getState().draftText).toBe('12')

    // Invalid non-numeric inputs also revert cleanly to previous valid value
    for (const invalidRaw of ['   ', 'abc', '.', '-', '--5', '1.2.3', '12-3', 'Infinity']) {
      controller.onFocus()
      expect(controller.onInput(invalidRaw).draftText).toBe(invalidRaw)
      const result = controller.commit()
      expect(result.valid).toBe(false)
      expect(result.value).toBe(12)
      expect(result.display).toBe('12')
      expect(result.changed).toBe(false)
    }

    // Escape cancels uncommitted draft without changing committed value
    controller.onFocus()
    controller.onInput('25')
    const canceled = controller.onCancel()
    expect(canceled.draftText).toBe('12')
    expect(canceled.committedValue).toBe(12)
  })

  it('clamps out-of-range inputs to configured [min, max] bounds', () => {
    const controller = createNumericStepperController(8, { min: 1, max: 30, step: 1 })

    controller.onFocus()
    controller.onInput('999')
    expect(controller.commit()).toEqual({
      value: 30,
      display: '30',
      changed: true,
      valid: true,
    })

    controller.onFocus()
    controller.onInput('0')
    expect(controller.commit()).toEqual({
      value: 1,
      display: '1',
      changed: true,
      valid: true,
    })

    // Already at min (1), entering -5 clamps to 1 with changed: false
    controller.onFocus()
    controller.onInput('-5')
    expect(controller.commit()).toEqual({
      value: 1,
      display: '1',
      changed: false,
      valid: true,
    })

    // From a mid-range value (8), entering -5 clamps to 1 with changed: true
    controller.syncModelValue(8)
    controller.onFocus()
    controller.onInput('-5')
    expect(controller.commit()).toEqual({
      value: 1,
      display: '1',
      changed: true,
      valid: true,
    })

    // Handles negative ranges and normalizes -0 to 0
    expect(clampNumericValue(-15.4, { min: -10, max: 10, step: 0.5 })).toBe(-10)
    expect(Object.is(clampNumericValue(-0, { min: -10, max: 10, step: 1 }), 0)).toBe(true)
    expect(parseAndValidateNumericInput('-0', { min: -10, max: 10, step: 1 }, 3).display).toBe('0')
  })

  it('steps accurately by configured integer/decimal step and enforces boundary disabled states', () => {
    const intController = createNumericStepperController(2, { min: 1, max: 3, step: 1 })
    expect(intController.getState().isDecrementDisabled).toBe(false)
    expect(intController.getState().isIncrementDisabled).toBe(false)

    // Decrement down to min disables decrement button
    expect(intController.step(-1)).toEqual({
      value: 1,
      display: '1',
      changed: true,
      valid: true,
    })
    expect(intController.getState().isDecrementDisabled).toBe(true)
    expect(intController.getState().isIncrementDisabled).toBe(false)

    // Additional decrement at min stays clamped with changed = false
    expect(intController.step(-1)).toEqual({
      value: 1,
      display: '1',
      changed: false,
      valid: true,
    })

    // Increment up to max disables increment button
    expect(intController.step(1).value).toBe(2)
    expect(intController.getState().isDecrementDisabled).toBe(false)
    expect(intController.step(1).value).toBe(3)
    expect(intController.getState().isIncrementDisabled).toBe(true)
    expect(intController.step(1).changed).toBe(false)

    // Decimal step avoids floating-point drift (0.1 + 0.2 === 0.3)
    expect(inferDecimalPrecision(0.1)).toBe(1)
    expect(inferDecimalPrecision(0.25)).toBe(2)
    expect(inferDecimalPrecision(1e-3)).toBe(3)
    expect(resolveStepperInputMode({ min: 0, max: 1, step: 0.1 })).toBe('decimal')
    expect(resolveStepperInputMode({ min: 0, max: 10, step: 1 }, 'decimal')).toBe('decimal')
    expect(stepNumericValue(0.2, 1, { min: 0, max: 1, step: 0.1 })).toBe(0.3)

    // Stepping while draft is temporarily empty uses last valid value
    const draftController = createNumericStepperController(10, { min: 1, max: 30, step: 2 })
    draftController.onFocus()
    draftController.onInput('')
    expect(draftController.step(1)).toEqual({
      value: 12,
      display: '12',
      changed: true,
      valid: true,
    })

    // Disabled state locks both buttons and ignores edits/steps
    draftController.updateConfig({ min: 1, max: 30, step: 2 }, true)
    expect(draftController.getState().isDecrementDisabled).toBe(true)
    expect(draftController.getState().isIncrementDisabled).toBe(true)
    expect(draftController.onInput('20').draftText).toBe('12')
    expect(draftController.step(1).changed).toBe(false)

    // External modelValue sync updates displayed draft (e.g. exercise switching)
    draftController.updateConfig({ min: 1, max: 30, step: 1 }, false)
    const synced = draftController.syncModelValue(15)
    expect(synced.committedValue).toBe(15)
    expect(synced.draftText).toBe('15')
  })

  it('wires NumericStepperInput SFC properly and replaces legacy TrainerPage stepper', () => {
    const componentPath = resolve(__dirname, '../src/components/NumericStepperInput.vue')
    const componentSource = readFileSync(componentPath, 'utf-8')
    expect(componentSource).toContain('createNumericStepperController')
    expect(componentSource).toContain(':inputmode="state.inputMode"')
    expect(componentSource).toContain('role="spinbutton"')
    expect(componentSource).toContain(':disabled="state.isDecrementDisabled"')
    expect(componentSource).toContain(':disabled="state.isIncrementDisabled"')
    expect(componentSource).toContain('@keydown.enter.prevent="handleCommit"')
    expect(componentSource).toContain('@keydown.up.prevent="handleStep(1)"')
    expect(componentSource).toContain('@keydown.down.prevent="handleStep(-1)"')
    expect(componentSource).toContain('::-webkit-outer-spin-button')
    expect(componentSource).toContain('::-webkit-inner-spin-button')
    expect(componentSource).toContain('dark:border-white/[0.08]')
    expect(componentSource).toContain('border-slate-300')

    const trainerPagePath = resolve(__dirname, '../src/pages/TrainerPage.vue')
    const trainerSource = readFileSync(trainerPagePath, 'utf-8')
    expect(trainerSource).toContain('<NumericStepperInput')
    expect(trainerSource).toContain(':min="1"')
    expect(trainerSource).toContain(':max="30"')
    expect(trainerSource).not.toContain('adjustTargetReps')
  })
})
