// Pure TypeScript logic for Dashboard plan-adaptation reasoning steps & typewriter.
// Zero DOM / BOM / Vue / timer / implicit clock dependencies: all timestamps are
// injected by the caller so every transition is deterministic and Node-testable.

import type { OrchestrationSource, PlanAdaptResponse } from '@/services/types'

export type AdaptStepKey =
  | 'fatigue_72h'
  | 'match_constraints'
  | 'llm_orchestration'
  | 'guardrail_check'
  | 'plan_diff'

export type AdaptStepStatus = 'pending' | 'active' | 'done' | 'error'

export interface AdaptStepDefinition {
  key: AdaptStepKey
  label: string
  /** Elapsed ms after request start when the step row appears. */
  appearAfterMs: number
  /** Whether this step can be the single active step while still awaiting response. */
  canActivateBeforeResponse: boolean
  /**
   * Earliest elapsed ms a purely local frontend preparation step may show as done
   * BEFORE the response arrives. `null` means it must NEVER be marked done before
   * a successful response (orchestration, guardrail and diff rely on backend output).
   */
  localDoneAfterMs: number | null
}

export const FATIGUE_LOCAL_DONE_MS = 300
export const CONSTRAINT_LOCAL_DONE_MS = 700
export const ORCHESTRATION_APPEAR_MS = 700
export const GUARDRAIL_APPEAR_MS = 1200
export const DIFF_APPEAR_MS = 1700

export const ADAPT_STEP_DEFINITIONS: readonly AdaptStepDefinition[] = [
  {
    key: 'fatigue_72h',
    label: '读取近 72 小时肌群疲劳',
    appearAfterMs: 0,
    canActivateBeforeResponse: true,
    localDoneAfterMs: FATIGUE_LOCAL_DONE_MS,
  },
  {
    key: 'match_constraints',
    label: '匹配今日状态胶囊约束',
    appearAfterMs: FATIGUE_LOCAL_DONE_MS,
    canActivateBeforeResponse: true,
    localDoneAfterMs: CONSTRAINT_LOCAL_DONE_MS,
  },
  {
    key: 'llm_orchestration',
    label: '调用智能编排',
    appearAfterMs: ORCHESTRATION_APPEAR_MS,
    canActivateBeforeResponse: true,
    localDoneAfterMs: null,
  },
  {
    key: 'guardrail_check',
    label: '安全护栏校验',
    appearAfterMs: GUARDRAIL_APPEAR_MS,
    canActivateBeforeResponse: false,
    localDoneAfterMs: null,
  },
  {
    key: 'plan_diff',
    label: '生成课表差异',
    appearAfterMs: DIFF_APPEAR_MS,
    canActivateBeforeResponse: false,
    localDoneAfterMs: null,
  },
]

export interface AdaptStepProgressInput {
  /** 请求开始时间（ms 时间戳） */
  startedAt: number
  /** 当前时间（ms 时间戳，由调用方注入） */
  now: number
  /** 是否已返回（后端响应成功返回） */
  hasReturned: boolean
  /** 是否失败（请求异常终止） */
  hasFailed: boolean
}

export interface AdaptReasoningStepState {
  key: AdaptStepKey
  label: string
  status: AdaptStepStatus
  statusText: string
  /** false 表示该步骤尚未到出现时机（或失败后未到达），组件不渲染该行 */
  visible: boolean
}

export interface StepStatusMeta {
  statusText: string
  labelClass: string
  statusTextClass: string
}

export function getStepStatusMeta(status: AdaptStepStatus): StepStatusMeta {
  switch (status) {
    case 'done':
      return {
        statusText: '已完成',
        labelClass: 'text-linear-ink',
        statusTextClass: 'text-emerald-300',
      }
    case 'active':
      return {
        statusText: '进行中',
        labelClass: 'text-linear-ink',
        statusTextClass: 'text-linear-accent-soft',
      }
    case 'error':
      return {
        statusText: '失败',
        labelClass: 'text-linear-ink',
        statusTextClass: 'text-rose-200',
      }
    case 'pending':
    default:
      return {
        statusText: '待执行',
        labelClass: 'text-linear-subtle',
        statusTextClass: 'text-linear-subtle',
      }
  }
}

function buildStepState(
  definition: AdaptStepDefinition,
  status: AdaptStepStatus,
  visible: boolean,
  statusTextOverride?: string,
): AdaptReasoningStepState {
  return {
    key: definition.key,
    label: definition.label,
    status,
    statusText: statusTextOverride ?? getStepStatusMeta(status).statusText,
    visible,
  }
}

/**
 * Computes each step's state from { startedAt, now, hasReturned, hasFailed }.
 * Honesty guarantees:
 * - Before a successful response, only the two local page-data preparation steps
 *   can show `done` (after their local staging thresholds); orchestration stays
 *   `active` and the last two steps stay `pending` — never `done` / `已完成`.
 * - The last two steps (guardrail_check, plan_diff) become `done` only when
 *   `hasReturned === true` and `hasFailed === false`.
 * - On failure (`hasFailed === true`, takes precedence if both flags are true),
 *   earlier local steps stay `done`, the current step becomes `error`, and later
 *   steps remain `pending` and hidden so the stream stops at the failed step.
 */
export function computeAdaptStepStates(input: AdaptStepProgressInput): AdaptReasoningStepState[] {
  const safeStart = Number.isFinite(input.startedAt) ? input.startedAt : 0
  const safeNow = Number.isFinite(input.now) ? input.now : safeStart
  const elapsedMs = Math.max(0, safeNow - safeStart)

  if (input.hasFailed) {
    const activeDef = ADAPT_STEP_DEFINITIONS.find((def) => {
      if (!def.canActivateBeforeResponse || elapsedMs < def.appearAfterMs) {
        return false
      }
      return def.localDoneAfterMs === null || elapsedMs < def.localDoneAfterMs
    })
    const failedKey: AdaptStepKey = activeDef ? activeDef.key : 'llm_orchestration'
    const foundIndex = ADAPT_STEP_DEFINITIONS.findIndex((def) => def.key === failedKey)
    const failedIndex = foundIndex >= 0 ? foundIndex : 0

    return ADAPT_STEP_DEFINITIONS.map((def, index) => {
      if (index < failedIndex) {
        return buildStepState(def, 'done', true, '已就绪')
      }
      if (index === failedIndex) {
        return buildStepState(def, 'error', true)
      }
      return buildStepState(def, 'pending', false)
    })
  }

  if (input.hasReturned) {
    return ADAPT_STEP_DEFINITIONS.map((def) => buildStepState(def, 'done', true))
  }

  return ADAPT_STEP_DEFINITIONS.map((def) => {
    const visible = elapsedMs >= def.appearAfterMs
    let status: AdaptStepStatus = 'pending'
    if (def.canActivateBeforeResponse) {
      if (def.localDoneAfterMs !== null && elapsedMs >= def.localDoneAfterMs) {
        status = 'done'
      } else if (visible) {
        status = 'active'
      }
    }
    // 响应返回前仅本地数据准备步骤打勾，文案用“已就绪”而非“已完成”，避免声称响应前已完成编排
    const statusTextOverride = status === 'done' ? '已就绪' : undefined
    return buildStepState(def, status, visible, statusTextOverride)
  })
}

export const TYPEWRITER_MIN_CHAR_MS = 12
export const TYPEWRITER_MAX_CHAR_MS = 20
export const TYPEWRITER_DEFAULT_CHAR_MS = 16
export const TYPEWRITER_DEFAULT_GAP_MS = 120

export interface TypewriterOptions {
  /** Per-character delay in ms, clamped to [12, 20]. Defaults to 16 ms. */
  charMs?: number
  /** Pause between consecutive items in ms. Defaults to 120 ms. */
  gapMs?: number
  /** When true (reduced motion or user clicked expand-all), show full text immediately. */
  reducedMotion?: boolean
}

export interface TypewriterItemState {
  fullText: string
  visibleText: string
  visibleCount: number
  totalCount: number
  started: boolean
  complete: boolean
}

export interface TypewriterResult {
  items: TypewriterItemState[]
  isAllComplete: boolean
  totalDurationMs: number
}

export function resolveTypewriterCharMs(charMs?: number): number {
  if (charMs === undefined || !Number.isFinite(charMs)) {
    return TYPEWRITER_DEFAULT_CHAR_MS
  }
  return Math.min(TYPEWRITER_MAX_CHAR_MS, Math.max(TYPEWRITER_MIN_CHAR_MS, charMs))
}

/**
 * Pure typewriter scheduler: items reveal one after another in order; each item
 * reveals characters at `charMs` (clamped to 12~20 ms/char). With reducedMotion
 * (or user expand-all) every item returns its full text immediately.
 * Splits by Unicode code points (Array.from) so surrogate pairs never tear.
 */
export function computeTypewriterProgress(
  texts: readonly string[],
  elapsedMs: number,
  options: TypewriterOptions = {},
): TypewriterResult {
  const charMs = resolveTypewriterCharMs(options.charMs)
  const gapMs =
    options.gapMs !== undefined && Number.isFinite(options.gapMs)
      ? Math.max(0, options.gapMs)
      : TYPEWRITER_DEFAULT_GAP_MS
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0
  const forceFullText = options.reducedMotion === true

  let cursorMs = 0
  let totalDurationMs = 0

  const items = texts.map((fullText) => {
    const chars = Array.from(fullText)
    const totalCount = chars.length
    const startMs = cursorMs
    const endMs = startMs + totalCount * charMs
    totalDurationMs = endMs
    cursorMs = endMs + gapMs

    if (forceFullText || totalCount === 0) {
      return {
        fullText,
        visibleText: fullText,
        visibleCount: totalCount,
        totalCount,
        started: true,
        complete: true,
      }
    }

    if (safeElapsed < startMs) {
      return {
        fullText,
        visibleText: '',
        visibleCount: 0,
        totalCount,
        started: false,
        complete: false,
      }
    }

    const visibleCount = Math.min(totalCount, Math.floor((safeElapsed - startMs) / charMs) + 1)
    return {
      fullText,
      visibleText: chars.slice(0, visibleCount).join(''),
      visibleCount,
      totalCount,
      started: true,
      complete: visibleCount >= totalCount,
    }
  })

  return {
    items,
    isAllComplete: items.every((item) => item.complete),
    totalDurationMs,
  }
}

export type ReasoningBasisKind = 'tag' | 'guardrail' | 'explanation'

export interface ReasoningBasisItem {
  key: string
  kind: ReasoningBasisKind
  categoryLabel: string
  text: string
}

function uniqueTrimmedStrings(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const trimmed = value.trim()
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

/**
 * Builds structured reasoning entries strictly from fields already present on
 * PlanAdaptResponse (reasoning_tags, guardrail_notes, explanation). Never invents
 * or fabricates rationale text.
 */
export function buildReasoningBasisItems(
  response: Pick<PlanAdaptResponse, 'reasoning_tags' | 'guardrail_notes' | 'explanation'>,
): ReasoningBasisItem[] {
  const items: ReasoningBasisItem[] = []

  uniqueTrimmedStrings(response.reasoning_tags).forEach((tag, index) => {
    items.push({
      key: `tag-${index}`,
      kind: 'tag',
      categoryLabel: '推理标签',
      text: tag,
    })
  })

  uniqueTrimmedStrings(response.guardrail_notes).forEach((note, index) => {
    items.push({
      key: `guardrail-${index}`,
      kind: 'guardrail',
      categoryLabel: '护栏修正',
      text: note,
    })
  })

  const explanation = response.explanation.trim()
  if (explanation.length > 0) {
    items.push({
      key: 'explanation',
      kind: 'explanation',
      categoryLabel: '综合说明',
      text: explanation,
    })
  }

  return items
}

export interface AdaptSourceMeta {
  label: string
  badgeClass: string
}

export function getAdaptSourceMeta(source: OrchestrationSource): AdaptSourceMeta {
  switch (source) {
    case 'llm':
      return {
        label: '大模型编排',
        badgeClass: 'border-linear-accent/45 bg-linear-accent/[0.12] text-indigo-200',
      }
    case 'rule_fallback':
    default:
      return {
        label: '规则引擎兜底',
        badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.08] text-amber-200',
      }
  }
}

export function formatWaitedSeconds(elapsedMs: number): string {
  const safeMs = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0
  return (safeMs / 1000).toFixed(1)
}
