import { describe, expect, it } from 'vitest'
import {
  AVATAR_PRESETS,
  BMI_CATEGORY_STYLES,
  CHRONIC_INJURY_LABELS,
  DEFAULT_AVATAR_PRESET_ID,
  EQUIPMENT_LABELS,
  FITNESS_LEVEL_LABELS,
  GENDER_LABELS,
  GUIDE_SOURCE_META,
  LONG_TERM_CONSTRAINT_META,
  PIPELINE_STAGE_INDEX_LABELS,
  PRIMARY_GOAL_HINTS,
  PRIMARY_GOAL_LABELS,
  WEEKLY_DAY_ACTION_META,
  buildAvatarPresetDataUrl,
  classifyGuardrailNotes,
  classifyBmiCategory,
  computeBmi,
  computeBmiMarkerPercent,
  deriveLongTermConstraints,
  extractFirstHttpUrl,
  formatAvatarSizeKb,
  formatBmiValue,
  formatLongTermConstraintLabel,
  formatPipelineDuration,
  getAvatarPreset,
  getBmiCategoryStyle,
  getGuideSourceMeta,
  getLongTermConstraintMeta,
  getPipelineStageStatusMeta,
  getPipelineStageStepLabel,
  getWeeklyDayActionMeta,
  parsePastedNoteUrls,
  normalizePastedNoteUrl,
  resolveAvatarImageSrc,
  summarizeWeeklyPlanProposal,
  toggleEquipmentSelection,
  toggleInjurySelection,
} from '@/components/profileFormatters'
import {
  BMI_CATEGORIES,
  CHRONIC_INJURY_KEYS,
  EQUIPMENT_KEYS,
  FITNESS_LEVELS,
  GUIDE_SOURCE_TYPES,
  PIPELINE_STAGE_KEYS,
  PIPELINE_STAGE_STATUSES,
  PRIMARY_GOALS,
  PROFILE_GENDERS,
  WEEKLY_DAY_ACTIONS,
} from '@/services/types'

describe('profileFormatters built-in SVG avatars', () => {
  it('exposes exactly 6 dark athletic presets matching the backend allowlist tokens', () => {
    expect(AVATAR_PRESETS).toHaveLength(6)
    expect(AVATAR_PRESETS.map((item) => item.id)).toEqual([
      'preset:emerald_bolt',
      'preset:indigo_pulse',
      'preset:amber_flame',
      'preset:crimson_core',
      'preset:cyan_stride',
      'preset:violet_zen',
    ])
    expect(DEFAULT_AVATAR_PRESET_ID).toBe('preset:emerald_bolt')

    const labels = new Set(AVATAR_PRESETS.map((item) => item.label))
    expect(labels.size).toBe(6)

    for (const preset of AVATAR_PRESETS) {
      expect(preset.svg).toContain('<svg')
      expect(preset.svg).toContain('</svg>')
      expect(preset.svg).toContain(preset.accentHex)
      expect(preset.svg).toContain(preset.label.length > 0 ? 'aria-label' : '')
    }
  })

  it('builds data URLs and resolves preset / uploaded / invalid avatar inputs', () => {
    const presetDataUrl = buildAvatarPresetDataUrl('preset:emerald_bolt')
    expect(presetDataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(presetDataUrl.split(',')[1] ?? '')).toContain('</svg>')

    // Bare key is also accepted
    expect(buildAvatarPresetDataUrl('crimson_core')).toBe(
      buildAvatarPresetDataUrl('preset:crimson_core'),
    )

    const uploaded = 'data:image/jpeg;base64,AAAA'
    expect(resolveAvatarImageSrc(uploaded)).toBe(uploaded)
    expect(resolveAvatarImageSrc('preset:violet_zen')).toContain('data:image/svg+xml')
    expect(resolveAvatarImageSrc(null)).toBe(buildAvatarPresetDataUrl(DEFAULT_AVATAR_PRESET_ID))
    expect(resolveAvatarImageSrc('preset:unknown')).toBe(
      buildAvatarPresetDataUrl(DEFAULT_AVATAR_PRESET_ID),
    )
    expect(getAvatarPreset('preset:amber_flame')?.label).toBe('琥珀烈焰')
    expect(getAvatarPreset('data:image/png;base64,AAAA')).toBeNull()
  })
})

describe('profileFormatters enum label maps and metadata', () => {
  it('covers every frozen enum value with non-empty Chinese labels', () => {
    for (const gender of PROFILE_GENDERS) {
      expect(GENDER_LABELS[gender].length).toBeGreaterThan(0)
    }
    for (const level of FITNESS_LEVELS) {
      expect(FITNESS_LEVEL_LABELS[level].length).toBeGreaterThan(0)
    }
    for (const goal of PRIMARY_GOALS) {
      expect(PRIMARY_GOAL_LABELS[goal].length).toBeGreaterThan(0)
      expect(PRIMARY_GOAL_HINTS[goal].length).toBeGreaterThan(0)
    }
    for (const equipment of EQUIPMENT_KEYS) {
      expect(EQUIPMENT_LABELS[equipment].length).toBeGreaterThan(0)
    }
    for (const injury of CHRONIC_INJURY_KEYS) {
      expect(CHRONIC_INJURY_LABELS[injury].length).toBeGreaterThan(0)
    }
    for (const source of GUIDE_SOURCE_TYPES) {
      const meta = getGuideSourceMeta(source)
      expect(meta.label.length).toBeGreaterThan(0)
      expect(meta.badgeClass).toContain('border-')
    }
    for (const status of PIPELINE_STAGE_STATUSES) {
      const meta = getPipelineStageStatusMeta(status)
      expect(meta.label.length).toBeGreaterThan(0)
      expect(meta.dotClass.length).toBeGreaterThan(0)
    }
    for (const action of WEEKLY_DAY_ACTIONS) {
      const meta = getWeeklyDayActionMeta(action)
      expect(meta.label.length).toBeGreaterThan(0)
      expect(meta.cardClass).toContain('border-')
    }
    for (const stageKey of PIPELINE_STAGE_KEYS) {
      expect(PIPELINE_STAGE_INDEX_LABELS[stageKey]).toContain('阶段')
    }
    for (const category of BMI_CATEGORIES) {
      expect(BMI_CATEGORY_STYLES[category].badgeClass).toContain('border-')
      expect(BMI_CATEGORY_STYLES[category].advice.length).toBeGreaterThan(0)
    }
  })

  it('maps key labels used in acceptance criteria', () => {
    expect(PRIMARY_GOAL_LABELS.fat_loss).toBe('减脂塑形')
    expect(PRIMARY_GOAL_LABELS.recovery_wellness).toBe('恢复减压')
    expect(EQUIPMENT_LABELS.resistance_band).toBe('弹力带')
    expect(GUIDE_SOURCE_META.xhs_ssr_live.label).toContain('SSR')
    expect(GUIDE_SOURCE_META.curated_fallback.label).toContain('精选')
    expect(AVATAR_PRESETS.find((item) => item.id === 'preset:crimson_core')?.label).toBe('赤红核心')
    expect(WEEKLY_DAY_ACTION_META.preserved_completed.label).toBe('已完成（自动保留）')
    expect(WEEKLY_DAY_ACTION_META.updated.label).toBe('待更新')
    expect(getPipelineStageStepLabel('align_guardrail', 'fallback')).toContain('阶段 4')
    expect(getPipelineStageStepLabel('discover', 'fallback')).toContain('阶段 1')
    expect(formatPipelineDuration(120)).toBe('120 ms')
    expect(formatPipelineDuration(1500)).toBe('1.50 s')
  })
})

describe('profileFormatters BMI and long-term constraint derivation', () => {
  it('computes BMI rounded to 1 decimal with Chinese adult categories', () => {
    expect(computeBmi(175, 70)).toEqual({ value: 22.9, category: '正常' })
    expect(classifyBmiCategory(18.4)).toBe('偏瘦')
    expect(classifyBmiCategory(18.5)).toBe('正常')
    expect(classifyBmiCategory(23.9)).toBe('正常')
    expect(classifyBmiCategory(24.0)).toBe('超重')
    expect(classifyBmiCategory(28.0)).toBe('肥胖')
    expect(computeBmi(0, 70).value).toBe(0)
    expect(computeBmi(175, -1).value).toBe(0)
    expect(formatBmiValue(22.857)).toBe('22.9')
    expect(getBmiCategoryStyle('正常').rangeLabel).toBe('18.5 – 23.9')
  })

  it('clamps BMI marker position within 0..100 percent', () => {
    expect(computeBmiMarkerPercent(14)).toBe(0)
    expect(computeBmiMarkerPercent(36)).toBe(100)
    expect(computeBmiMarkerPercent(25)).toBe(50)
    expect(computeBmiMarkerPercent(Number.NaN)).toBe(0)
  })

  it('derives long-term constraints matching backend ordering and conditions', () => {
    expect(deriveLongTermConstraints(['knee', 'lower_back'], ['bodyweight'])).toEqual([
      'knee_discomfort',
      'lower_back_tight',
      'no_equipment',
    ])
    expect(
      deriveLongTermConstraints(['shoulder', 'knee', 'lower_back'], ['dumbbells']),
    ).toEqual(['knee_discomfort', 'shoulder_discomfort', 'lower_back_tight'])
    expect(deriveLongTermConstraints([], ['bodyweight', 'resistance_band'])).toEqual([])
    expect(deriveLongTermConstraints([], ['bodyweight'])).toEqual(['no_equipment'])
    expect(deriveLongTermConstraints([], ['bodyweight', 'yoga_mat'])).toEqual(['no_equipment'])

    expect(formatLongTermConstraintLabel('knee_discomfort')).toBe('膝盖微痛保护')
    expect(getLongTermConstraintMeta('no_equipment').label).toBe('纯徒手无器械')
    expect(Object.keys(LONG_TERM_CONSTRAINT_META)).toHaveLength(6)
  })

  it('toggles equipment (never empty) and injuries in canonical enum order', () => {
    expect(toggleEquipmentSelection(['bodyweight'], 'bodyweight')).toEqual(['bodyweight'])
    expect(toggleEquipmentSelection(['bodyweight'], 'dumbbells')).toEqual([
      'bodyweight',
      'dumbbells',
    ])
    expect(toggleEquipmentSelection(['bodyweight', 'dumbbells'], 'bodyweight')).toEqual([
      'dumbbells',
    ])
    expect(toggleInjurySelection(['lower_back'], 'knee')).toEqual(['knee', 'lower_back'])
    expect(toggleInjurySelection(['knee', 'lower_back'], 'knee')).toEqual(['lower_back'])
  })

  it('parses pasted XHS URLs with dedupe, length filter and 3-item cap', () => {
    const raw = [
      'https://www.xiaohongshu.com/explore/aaa1111111',
      'short',
      'https://www.xiaohongshu.com/explore/aaa1111111',
      'https://www.xiaohongshu.com/explore/bbb2222222',
      'https://www.xiaohongshu.com/explore/ccc3333333',
      'https://www.xiaohongshu.com/explore/ddd4444444',
    ].join('\n')
    expect(parsePastedNoteUrls(raw)).toEqual([
      'https://www.xiaohongshu.com/explore/aaa1111111',
      'https://www.xiaohongshu.com/explore/bbb2222222',
      'https://www.xiaohongshu.com/explore/ccc3333333',
    ])
    expect(formatAvatarSizeKb(120 * 1024)).toBe('120.0 KB')
  })

  it('extracts http(s) URL from full Xiaohongshu share copy text', () => {
    const shareText =
      '43 【新手0基础健身房攻略|不请私教|快速通关✅ - 米斯特杨 | 小红书】 😆 g76PqaaykLp6eFz 😆 ' +
      'https://www.xiaohongshu.com/discovery/item/6afaeee9000000001603260d' +
      '?source=webshare&xhsshare=pc_web&xsec_token=ABa2fo_kNZZ-Tw2qVNderR0mQTosSWUSUBhnAT-wfBzdw=&xsec_source=pc_share'
    const expectedUrl =
      'https://www.xiaohongshu.com/discovery/item/6afaeee9000000001603260d' +
      '?source=webshare&xhsshare=pc_web&xsec_token=ABa2fo_kNZZ-Tw2qVNderR0mQTosSWUSUBhnAT-wfBzdw=&xsec_source=pc_share'
    expect(extractFirstHttpUrl(shareText)).toBe(expectedUrl)
    expect(normalizePastedNoteUrl(shareText)).toBe(expectedUrl)
    expect(extractFirstHttpUrl('没有链接的普通文本')).toBeNull()
    expect(normalizePastedNoteUrl('   ')).toBeNull()
    expect(normalizePastedNoteUrl('普通文本')).toBe('普通文本')
    expect(parsePastedNoteUrls(`${shareText}\nhttps://xhslink.com/abc123`)).toEqual([
      expectedUrl,
      'https://xhslink.com/abc123',
    ])
  })

  it('summarizes weekly proposal training/rest days, duration, volume and diff counts', () => {
    const trainingDurations = [30, 35, 40, 25]
    const trainingVolumes = [80, 90, 100, 70]
    const afterWeek = Array.from({ length: 7 }, (_, idx) => {
      if (idx < 4) {
        return {
          status: idx === 0 ? ('completed' as const) : ('upcoming' as const),
          exercises: [{}, {}],
          estimated_duration_min: trainingDurations[idx] ?? 0,
          total_volume_score: trainingVolumes[idx] ?? 0,
        }
      }
      return {
        status: 'rest' as const,
        exercises: [],
        estimated_duration_min: 0,
        total_volume_score: 0,
      }
    })
    const dayDiffs = Array.from({ length: 7 }, (_, idx) => ({
      day_action:
        idx < 2
          ? ('preserved_completed' as const)
          : idx === 6
            ? ('unchanged' as const)
            : ('updated' as const),
    }))

    const summary = summarizeWeeklyPlanProposal({
      after_week: afterWeek,
      day_diffs: dayDiffs,
      preserved_completed_days: 2,
    })

    expect(summary).toEqual({
      totalDays: 7,
      trainingDays: 4,
      restDays: 3,
      totalDurationMin: 130,
      totalVolumeScore: 340,
      preservedDays: 2,
      updatedDays: 4,
      unchangedDays: 1,
      exerciseCount: 8,
    })

    expect(
      summarizeWeeklyPlanProposal({
        after_week: [],
        day_diffs: [],
        preserved_completed_days: 0,
      }),
    ).toEqual({
      totalDays: 0,
      trainingDays: 0,
      restDays: 0,
      totalDurationMin: 0,
      totalVolumeScore: 0,
      preservedDays: 0,
      updatedDays: 0,
      unchangedDays: 0,
      exerciseCount: 0,
    })
  })

  it('classifies completed-history, structure calibration and safety guardrail notes', () => {
    const historyNote = '周一为已完成历史训练，护栏已阻止改写并原样保留'
    const structureNote = '草案可编辑训练日数（1 天）与目标（0 天）不符，已由护栏确定性校准'
    const safetyNote = '已移除红区股四头肌高负荷动作并替换为低负荷恢复'
    expect(classifyGuardrailNotes([historyNote, structureNote, safetyNote])).toEqual({
      historicalNotes: [historyNote],
      structureNotes: [structureNote],
      safetyNotes: [safetyNote],
    })
    expect(classifyGuardrailNotes([historyNote, '周二为已完成历史训练，护栏已阻止改写并原样保留'])).toEqual({
      historicalNotes: [
        historyNote,
        '周二为已完成历史训练，护栏已阻止改写并原样保留',
      ],
      structureNotes: [],
      safetyNotes: [],
    })
    expect(classifyGuardrailNotes(['周一单日时长已由护栏钳位至 ≤ 35 分钟'])).toEqual({
      historicalNotes: [],
      structureNotes: ['周一单日时长已由护栏钳位至 ≤ 35 分钟'],
      safetyNotes: [],
    })
    expect(classifyGuardrailNotes([])).toEqual({
      historicalNotes: [],
      structureNotes: [],
      safetyNotes: [],
    })
  })
})
