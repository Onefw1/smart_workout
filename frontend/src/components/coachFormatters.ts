import type {
  CoachCitationKind,
  CoachEvidenceCitation,
  CoachHistoryTurn,
  CoachIntent,
  FallbackReason,
  OrchestrationSource,
  PersonaKey,
} from '@/services/types'

export const COACH_MESSAGE_MAX_LENGTH = 500
export const COACH_HISTORY_LIMIT = 6

const NORMAL_QUICK_PROMPTS = [
  '分析我最近一次训练的代偿原因',
  '今天只有 15 分钟帮我压缩课表',
  '我现在的准备度和肌群疲劳如何？',
  '帮我解读近 4 周周期趋势与平台期风险',
] as const

const OVERTRAINED_QUICK_PROMPTS = [
  '我为什么触发了过劳预警？',
  '帮我把今天课表调成低冲击恢复',
  '帮我看看红区肌群多久能恢复到绿区',
  '最近一次训练为什么出现力竭拐点？',
] as const

const ROUTE_QUICK_PROMPTS: Record<string, readonly string[]> = {
  '/review': ['分析我最近一次训练的代偿原因', '最近一次训练为什么出现力竭拐点？'],
  '/analytics': ['帮我解读近 4 周周期趋势与平台期风险', '我为什么触发了过劳预警？'],
  '/plan': ['根据我的画像给我哪些长期训练建议？', '今天只有 15 分钟帮我压缩课表'],
  '/trainer': ['深蹲时膝盖内扣怎么纠正？', '今天只有 15 分钟帮我压缩课表'],
}

export interface CoachPromptMessage {
  role: 'user' | 'assistant'
  content: string
}

export function buildCoachQuickPrompts(
  personaKey: PersonaKey,
  currentRoute: string,
  limit = 4,
): string[] {
  const base =
    personaKey === 'overtrained_alert' ? OVERTRAINED_QUICK_PROMPTS : NORMAL_QUICK_PROMPTS
  const routePath = (currentRoute.split('?')[0] || '/').replace(/\/+$/, '') || '/'
  const routePrompts = ROUTE_QUICK_PROMPTS[routePath] ?? []
  const merged = [...routePrompts, ...base]
  const result: string[] = []
  for (const prompt of merged) {
    if (!result.includes(prompt)) {
      result.push(prompt)
    }
    if (result.length >= limit) {
      break
    }
  }
  return result
}

export function buildCoachHistoryTurns(
  messages: ReadonlyArray<CoachPromptMessage & { isError?: boolean }>,
): CoachHistoryTurn[] {
  return messages
    .filter((message) => !message.isError && message.content.trim().length > 0)
    .slice(-COACH_HISTORY_LIMIT)
    .map((message) => ({
      role: message.role,
      content: message.content.trim().slice(0, 1000),
    }))
}

export function formatCoachIntentLabel(intent: CoachIntent): string {
  switch (intent) {
    case 'qa_diagnosis':
      return '复盘诊断'
    case 'plan_adapt_request':
      return '课表重排'
    case 'fatigue_recovery':
      return '疲劳恢复'
    case 'trend_risk':
      return '周期风险'
    default:
      return '训练指导'
  }
}

export function getCoachSourceLabel(source: OrchestrationSource): string {
  return source === 'llm' ? '大模型回复' : '规则引擎兜底'
}

export function getCoachSourceBadgeClass(source: OrchestrationSource): string {
  return source === 'llm'
    ? 'border-linear-accent/40 bg-linear-accent/[0.12] text-indigo-200'
    : 'border-athletic-amber/35 bg-athletic-amber/[0.1] text-amber-200'
}

export function formatCoachFallbackReason(reason: FallbackReason | null): string {
  switch (reason) {
    case 'api_key_missing':
      return '当前未配置大模型密钥，已由规则引擎基于实时数据生成回复'
    case 'timeout':
      return '上游大模型响应超时（> 3.9s），已无缝切换至规则引擎兜底'
    case 'http_error':
      return '上游大模型返回异常状态码，已无缝切换至规则引擎兜底'
    case 'network_error':
      return '上游大模型网络不可达，已无缝切换至规则引擎兜底'
    case 'invalid_json':
      return '上游大模型返回非法 JSON，已自动切换至规则引擎兜底'
    case 'schema_validation_failed':
      return '上游大模型输出未通过严格契约校验，已由规则引擎兜底'
    case 'guardrail_violation_fallback':
      return '上游方案触发安全护栏冲突，已回退至规则引擎安全方案'
    default:
      return '已由规则引擎基于实时数据生成安全回复'
  }
}

export function getCoachCitationKindLabel(kind: CoachCitationKind): string {
  switch (kind) {
    case 'readiness':
      return '准备度'
    case 'muscle_fatigue':
      return '肌群疲劳'
    case 'session_review':
      return '复盘记录'
    case 'analytics_risk':
      return '周期风险'
    default:
      return '画像约束'
  }
}

export function getCoachCitationBadgeClass(kind: CoachCitationKind): string {
  switch (kind) {
    case 'readiness':
      return 'border-linear-accent/35 bg-linear-accent/[0.1] text-indigo-200'
    case 'muscle_fatigue':
      return 'border-athletic-crimson/35 bg-athletic-crimson/[0.08] text-rose-200'
    case 'session_review':
      return 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
    case 'analytics_risk':
      return 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200'
    default:
      return 'border-tint/[0.12] bg-tint/[0.04] text-linear-muted'
  }
}

export function resolveCitationTarget(citation: CoachEvidenceCitation): {
  path: string
  query?: Record<string, string>
} {
  if (citation.kind === 'session_review' && citation.target_session_id !== null) {
    return {
      path: citation.target_route || '/review',
      query: { sessionId: String(citation.target_session_id) },
    }
  }
  return { path: citation.target_route || '/' }
}
