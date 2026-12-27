import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAIN_NAV_ITEMS } from '@/components/navConfig'
import { isProfileInheritedConstraint } from '@/components/dashboardFormatters'
import {
  WEEKLY_CUSTOM_GOAL_MAX_LENGTH,
  buildWeeklyCustomGoalPayload,
  isProfileDirty,
  type ProfileEditableSnapshot,
} from '@/components/profileFormatters'

function readSource(relativePath: string): string {
  return readFileSync(resolve(__dirname, '..', relativePath), 'utf-8')
}

function makeSnapshot(overrides: Partial<ProfileEditableSnapshot> = {}): ProfileEditableSnapshot {
  return {
    display_name: '林小满',
    avatar_data: 'preset:emerald_bolt',
    gender: 'female',
    age: 28,
    height_cm: 165,
    weight_kg: 58,
    fitness_level: 'intermediate',
    primary_goal: 'fat_loss',
    custom_goal_note: '工作日 35 分钟高效居家训练',
    weekly_training_days: 4,
    session_duration_min: 40,
    available_equipment: ['bodyweight', 'yoga_mat'],
    chronic_injuries: ['knee'],
    ...overrides,
  }
}

describe('dashboard inherited profile constraints', () => {
  it('marks only profile-derived capsules as inherited long-term constraints', () => {
    const derived = [
      'knee_discomfort',
      'shoulder_discomfort',
      'lower_back_tight',
      'no_equipment',
    ] as const
    for (const key of derived) {
      expect(isProfileInheritedConstraint(key, derived)).toBe(true)
    }
    expect(isProfileInheritedConstraint('time_15min', derived)).toBe(false)
    expect(isProfileInheritedConstraint('poor_sleep', derived)).toBe(false)
    expect(isProfileInheritedConstraint('knee_discomfort', undefined)).toBe(false)
    expect(isProfileInheritedConstraint('knee_discomfort', [])).toBe(false)
  })

  it('wires DashboardPage derived_constraints into StateCapsuleSelector with explicit long-term badges', () => {
    const dashboardSource = readSource('src/pages/DashboardPage.vue')
    expect(dashboardSource).toContain('useProfileStore')
    expect(dashboardSource).toContain('profileStore.fetchProfile(personaKey)')
    expect(dashboardSource).toContain('profile?.derived_constraints')
    expect(dashboardSource).toContain(':derived-constraints="inheritedConstraints"')
    expect(dashboardSource).toContain('规划整周课表 →')
    expect(dashboardSource).toContain('to="/plan"')

    const selectorSource = readSource('src/components/StateCapsuleSelector.vue')
    expect(selectorSource).toContain('已自动继承个人画像长期保护')
    expect(selectorSource).toContain('画像常驻')
    expect(selectorSource).toContain('前往画像页修改 →')
    expect(selectorSource).toContain("to=\"/plan\"")
    expect(selectorSource).toContain('isProfileInheritedConstraint')
  })
})

describe('navigation order and Plan naming disambiguation', () => {
  it('places 画像与计划 (/plan) second with sequential shortcuts', () => {
    expect(MAIN_NAV_ITEMS.map((item) => item.name)).toEqual([
      'dashboard',
      'profile-plan',
      'trainer',
      'review',
      'analytics',
    ])
    expect(MAIN_NAV_ITEMS.map((item) => item.to)).toEqual([
      '/',
      '/plan',
      '/trainer',
      '/review',
      '/analytics',
    ])
    expect(MAIN_NAV_ITEMS.map((item) => item.label)).toEqual([
      '状态总览',
      '画像与计划',
      '实时纠偏',
      '练后复盘',
      '周期趋势',
    ])
    expect(MAIN_NAV_ITEMS.map((item) => item.shortcut)).toEqual(['1', '2', '3', '4', '5'])
    const planItem = MAIN_NAV_ITEMS.find((item) => item.name === 'profile-plan')
    const analyticsItem = MAIN_NAV_ITEMS.find((item) => item.name === 'analytics')
    expect(planItem?.label).toBe('画像与计划')
    expect(analyticsItem?.label).toBe('周期趋势')
    expect(MAIN_NAV_ITEMS.every((item) => !/[A-Za-z]/.test(item.label))).toBe(true)
    expect(MAIN_NAV_ITEMS.every((item) => !('subLabel' in item))).toBe(true)
  })

  it('exposes cross-page shortcuts in weekly grid and adoption feedback banner', () => {
    const gridSource = readSource('src/components/WeeklyPlanGrid.vue')
    expect(gridSource).toContain('重新规划整周 →')
    expect(gridSource).toContain('to="/plan"')

    const profilePlanSource = readSource('src/pages/ProfilePlanPage.vue')
    expect(profilePlanSource).toContain('前往状态总览查看今日课表')
    expect(profilePlanSource).toContain('前往周期趋势查看周课表与审计')
    expect(profilePlanSource).toContain("to=\"/analytics\"")
    expect(profilePlanSource).toContain("feedbackKind === 'plan_adopted'")
  })
})

describe('/plan dirty tracking and temporary preference semantics', () => {
  it('detects any unsaved profile field change including arrays and nullable fields', () => {
    const persisted = makeSnapshot()
    expect(isProfileDirty(persisted, makeSnapshot())).toBe(false)
    expect(isProfileDirty(persisted, makeSnapshot({ display_name: '改名' }))).toBe(true)
    expect(isProfileDirty(persisted, makeSnapshot({ avatar_data: null }))).toBe(true)
    expect(isProfileDirty(persisted, makeSnapshot({ custom_goal_note: null }))).toBe(true)
    expect(isProfileDirty(persisted, makeSnapshot({ primary_goal: 'muscle_gain' }))).toBe(true)
    expect(
      isProfileDirty(persisted, makeSnapshot({ available_equipment: ['bodyweight'] })),
    ).toBe(true)
    expect(isProfileDirty(persisted, makeSnapshot({ chronic_injuries: [] }))).toBe(true)
    expect(isProfileDirty(persisted, makeSnapshot({ session_duration_min: 45 }))).toBe(true)
  })

  it('returns null for blank temporary preference so profile goal is auto-inherited', () => {
    expect(WEEKLY_CUSTOM_GOAL_MAX_LENGTH).toBe(300)
    expect(buildWeeklyCustomGoalPayload('画像目标', '')).toBeNull()
    expect(buildWeeklyCustomGoalPayload('画像目标', '   ')).toBeNull()
    expect(buildWeeklyCustomGoalPayload(null, '   ')).toBeNull()
  })

  it('uses temporary preference alone or merges it as an add-on with saved profile goal', () => {
    expect(buildWeeklyCustomGoalPayload(null, '本周强化臀腿')).toBe('本周强化臀腿')
    expect(buildWeeklyCustomGoalPayload('', ' 本周强化臀腿 ')).toBe('本周强化臀腿')
    expect(buildWeeklyCustomGoalPayload('工作日 35 分钟居家训练', '本周强化臀腿')).toBe(
      '工作日 35 分钟居家训练；补充偏好：本周强化臀腿',
    )
  })

  it('wires dirty-change emit and unsaved amber warning in /plan components', () => {
    const cardSource = readSource('src/components/UserProfileCard.vue')
    expect(cardSource).toContain("'dirty-change': [dirty: boolean]")
    expect(cardSource).toContain('isProfileDirty(props.profile, draftSnapshot.value)')
    expect(cardSource).toContain("emit('dirty-change', dirty)")

    const generatorSource = readSource('src/components/WeeklyPlanGenerator.vue')
    expect(generatorSource).toContain('将沿用上方画像目标')
    expect(generatorSource).toContain('本次临时追加偏好（选填，留空自动沿用上方画像目标）')
    expect(generatorSource).toContain('上方个人画像有未保存修改，建议先保存画像再生成')
    expect(generatorSource).toContain('buildWeeklyCustomGoalPayload')
    expect(generatorSource).toContain('profileDirty')

    const pageSource = readSource('src/pages/ProfilePlanPage.vue')
    expect(pageSource).toContain('@dirty-change="onProfileDirtyChange"')
    expect(pageSource).toContain(':profile-dirty="profileDirty"')
  })
})
