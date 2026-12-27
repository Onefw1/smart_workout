export type NumericStepperInputMode = 'numeric' | 'decimal'

export interface NumericStepperConfig {
  min: number
  max: number
  step: number
  precision?: number
}

export interface NormalizedStepperConfig {
  min: number
  max: number
  step: number
  precision: number
}

export interface NumericParseResult {
  valid: boolean
  value: number
  display: string
}

export interface NumericStepperCommitResult {
  value: number
  display: string
  changed: boolean
  valid: boolean
}

export interface NumericStepperState {
  committedValue: number
  draftText: string
  isFocused: boolean
  disabled: boolean
  inputMode: NumericStepperInputMode
  isDecrementDisabled: boolean
  isIncrementDisabled: boolean
  config: NormalizedStepperConfig
}

const VALID_NUMERIC_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)$/

function normalizeFullWidthChars(raw: string): string {
  return raw
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, '.')
    .replace(/[－−]/g, '-')
    .replace(/＋/g, '+')
}

export function inferDecimalPrecision(step: number): number {
  if (!Number.isFinite(step) || step <= 0) {
    return 0
  }
  const text = String(step).toLowerCase()
  if (text.includes('e-')) {
    const expPart = text.split('e-')[1]
    const exp = Number(expPart)
    return Number.isInteger(exp) && exp > 0 ? Math.min(exp, 6) : 0
  }
  const dotIndex = text.indexOf('.')
  return dotIndex >= 0 ? Math.min(text.length - dotIndex - 1, 6) : 0
}

export function normalizeStepperConfig(config: NumericStepperConfig): NormalizedStepperConfig {
  const safeMin = Number.isFinite(config.min) ? config.min : 0
  const rawMax = Number.isFinite(config.max) ? config.max : 9999
  const safeMax = rawMax >= safeMin ? rawMax : safeMin
  const safeStep = Number.isFinite(config.step) && config.step > 0 ? config.step : 1
  const precision =
    typeof config.precision === 'number' &&
    Number.isInteger(config.precision) &&
    config.precision >= 0
      ? Math.min(config.precision, 6)
      : inferDecimalPrecision(safeStep)

  return {
    min: safeMin,
    max: safeMax,
    step: safeStep,
    precision,
  }
}

export function roundToPrecision(value: number, precision: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  const factor = 10 ** precision
  const scaled = (Math.sign(value) * Math.round(Math.abs(value) * factor + 1e-12)) / factor
  return scaled === 0 ? 0 : Number(scaled.toFixed(precision))
}

export function clampNumericValue(value: number, config: NumericStepperConfig): number {
  const normalized = normalizeStepperConfig(config)
  const rounded = roundToPrecision(value, normalized.precision)
  const clamped = Math.min(normalized.max, Math.max(normalized.min, rounded))
  return roundToPrecision(clamped, normalized.precision)
}

export function formatNumericValue(value: number, precision: number): string {
  const rounded = roundToPrecision(value, precision)
  return String(rounded === 0 ? 0 : rounded)
}

export function resolveStepperInputMode(
  config: NumericStepperConfig,
  explicitMode?: NumericStepperInputMode,
): NumericStepperInputMode {
  if (explicitMode) {
    return explicitMode
  }
  return normalizeStepperConfig(config).precision > 0 ? 'decimal' : 'numeric'
}

export function parseAndValidateNumericInput(
  raw: string,
  config: NumericStepperConfig,
  fallbackValue: number,
): NumericParseResult {
  const normalized = normalizeStepperConfig(config)
  const safeFallback = clampNumericValue(
    Number.isFinite(fallbackValue) ? fallbackValue : normalized.min,
    normalized,
  )

  const trimmed = normalizeFullWidthChars(raw).trim()
  if (trimmed.length === 0) {
    return {
      valid: false,
      value: safeFallback,
      display: formatNumericValue(safeFallback, normalized.precision),
    }
  }

  const stripped = trimmed.replace(/[^\d.+-]/g, '')
  if (!VALID_NUMERIC_PATTERN.test(stripped)) {
    return {
      valid: false,
      value: safeFallback,
      display: formatNumericValue(safeFallback, normalized.precision),
    }
  }

  const parsed = Number(stripped)
  if (!Number.isFinite(parsed)) {
    return {
      valid: false,
      value: safeFallback,
      display: formatNumericValue(safeFallback, normalized.precision),
    }
  }

  const finalValue = clampNumericValue(parsed, normalized)
  return {
    valid: true,
    value: finalValue,
    display: formatNumericValue(finalValue, normalized.precision),
  }
}

export function stepNumericValue(
  currentValue: number,
  direction: 1 | -1,
  config: NumericStepperConfig,
): number {
  const normalized = normalizeStepperConfig(config)
  const base = clampNumericValue(currentValue, normalized)
  return clampNumericValue(base + direction * normalized.step, normalized)
}

export interface NumericStepperController {
  getState: () => NumericStepperState
  updateConfig: (config: NumericStepperConfig, disabled?: boolean, inputMode?: NumericStepperInputMode) => NumericStepperState
  syncModelValue: (modelValue: number) => NumericStepperState
  onFocus: () => NumericStepperState
  onInput: (rawText: string) => NumericStepperState
  onCancel: () => NumericStepperState
  commit: () => NumericStepperCommitResult
  step: (direction: 1 | -1) => NumericStepperCommitResult
}

export function createNumericStepperController(
  initialValue: number,
  initialConfig: NumericStepperConfig,
  options: { disabled?: boolean; inputMode?: NumericStepperInputMode } = {},
): NumericStepperController {
  let config = normalizeStepperConfig(initialConfig)
  let disabled = Boolean(options.disabled)
  let explicitInputMode = options.inputMode
  let committedValue = clampNumericValue(
    Number.isFinite(initialValue) ? initialValue : config.min,
    config,
  )
  let draftText = formatNumericValue(committedValue, config.precision)
  let isFocused = false

  function getState(): NumericStepperState {
    return {
      committedValue,
      draftText,
      isFocused,
      disabled,
      inputMode: resolveStepperInputMode(config, explicitInputMode),
      isDecrementDisabled: disabled || committedValue <= config.min,
      isIncrementDisabled: disabled || committedValue >= config.max,
      config: { ...config },
    }
  }

  function updateConfig(
    nextConfig: NumericStepperConfig,
    nextDisabled = disabled,
    nextInputMode = explicitInputMode,
  ): NumericStepperState {
    config = normalizeStepperConfig(nextConfig)
    disabled = Boolean(nextDisabled)
    explicitInputMode = nextInputMode
    committedValue = clampNumericValue(committedValue, config)
    if (!isFocused) {
      draftText = formatNumericValue(committedValue, config.precision)
    }
    return getState()
  }

  function syncModelValue(modelValue: number): NumericStepperState {
    const normalizedValue = clampNumericValue(
      Number.isFinite(modelValue) ? modelValue : config.min,
      config,
    )
    committedValue = normalizedValue
    draftText = formatNumericValue(normalizedValue, config.precision)
    return getState()
  }

  function onFocus(): NumericStepperState {
    if (!disabled) {
      isFocused = true
    }
    return getState()
  }

  function onInput(rawText: string): NumericStepperState {
    if (disabled) {
      return getState()
    }
    // Preserve raw draft verbatim during active editing (including empty string "")
    draftText = rawText
    return getState()
  }

  function onCancel(): NumericStepperState {
    draftText = formatNumericValue(committedValue, config.precision)
    return getState()
  }

  function commit(): NumericStepperCommitResult {
    isFocused = false
    const previous = committedValue
    const parsed = parseAndValidateNumericInput(draftText, config, previous)
    committedValue = parsed.value
    draftText = parsed.display
    return {
      value: committedValue,
      display: draftText,
      changed: committedValue !== previous,
      valid: parsed.valid,
    }
  }

  function step(direction: 1 | -1): NumericStepperCommitResult {
    if (disabled) {
      return {
        value: committedValue,
        display: draftText,
        changed: false,
        valid: true,
      }
    }
    const previous = committedValue
    const base = parseAndValidateNumericInput(draftText, config, previous).value
    const nextValue = stepNumericValue(base, direction, config)
    committedValue = nextValue
    draftText = formatNumericValue(nextValue, config.precision)
    return {
      value: committedValue,
      display: draftText,
      changed: committedValue !== previous,
      valid: true,
    }
  }

  return {
    getState,
    updateConfig,
    syncModelValue,
    onFocus,
    onInput,
    onCancel,
    commit,
    step,
  }
}
