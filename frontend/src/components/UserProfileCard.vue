<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import NumericStepperInput from '@/components/NumericStepperInput.vue'
import {
  AVATAR_PRESETS,
  CHRONIC_INJURY_LABELS,
  CHRONIC_INJURY_OPTIONS,
  EQUIPMENT_LABELS,
  EQUIPMENT_OPTIONS,
  FITNESS_LEVEL_LABELS,
  FITNESS_LEVEL_OPTIONS,
  GENDER_LABELS,
  PRIMARY_GOAL_HINTS,
  PRIMARY_GOAL_LABELS,
  PRIMARY_GOAL_OPTIONS,
  PROFILE_GENDER_OPTIONS,
  computeBmi,
  computeBmiMarkerPercent,
  deriveLongTermConstraints,
  formatAvatarSizeKb,
  formatBmiValue,
  getBmiCategoryStyle,
  getLongTermConstraintMeta,
  isProfileDirty,
  resolveAvatarImageSrc,
  toggleEquipmentSelection,
  toggleInjurySelection,
} from '@/components/profileFormatters'
import { processAvatarFile } from '@/components/avatarUtils'
import { updateUserProfile } from '@/services/profileApi'
import type {
  ChronicInjuryKey,
  EquipmentKey,
  FitnessLevel,
  PersonaKey,
  PrimaryGoal,
  ProfileGender,
  UserProfileResponse,
  UserProfileUpdateRequest,
} from '@/services/types'

const props = defineProps<{
  personaKey: PersonaKey
  profile: UserProfileResponse
}>()

const emit = defineEmits<{
  saved: [profile: UserProfileResponse]
  'dirty-change': [dirty: boolean]
}>()

const fileInput = ref<HTMLInputElement | null>(null)

const displayName = ref(props.profile.display_name)
const avatarData = ref<string | null>(props.profile.avatar_data)
const gender = ref<ProfileGender>(props.profile.gender)
const age = ref<number>(props.profile.age)
const heightCm = ref<number>(props.profile.height_cm)
const weightKg = ref<number>(props.profile.weight_kg)
const fitnessLevel = ref<FitnessLevel>(props.profile.fitness_level)
const primaryGoal = ref<PrimaryGoal>(props.profile.primary_goal)
const customGoalNote = ref(props.profile.custom_goal_note ?? '')
const weeklyTrainingDays = ref<number>(props.profile.weekly_training_days)
const sessionDurationMin = ref<number>(props.profile.session_duration_min)
const availableEquipment = ref<EquipmentKey[]>([...props.profile.available_equipment])
const chronicInjuries = ref<ChronicInjuryKey[]>([...props.profile.chronic_injuries])

const isSaving = ref(false)
const saveError = ref<string | null>(null)
const savedFeedback = ref<string | null>(null)
const isProcessingAvatar = ref(false)
const avatarError = ref<string | null>(null)
const avatarCompressionNote = ref<string | null>(null)

function syncFromProfile(profile: UserProfileResponse): void {
  displayName.value = profile.display_name
  avatarData.value = profile.avatar_data
  gender.value = profile.gender
  age.value = profile.age
  heightCm.value = profile.height_cm
  weightKg.value = profile.weight_kg
  fitnessLevel.value = profile.fitness_level
  primaryGoal.value = profile.primary_goal
  customGoalNote.value = profile.custom_goal_note ?? ''
  weeklyTrainingDays.value = profile.weekly_training_days
  sessionDurationMin.value = profile.session_duration_min
  availableEquipment.value = [...profile.available_equipment]
  chronicInjuries.value = [...profile.chronic_injuries]
  avatarError.value = null
}

watch(
  () => props.profile,
  (next) => {
    syncFromProfile(next)
  },
)

const avatarPreviewSrc = computed(() => resolveAvatarImageSrc(avatarData.value))

const bmiResult = computed(() => computeBmi(heightCm.value, weightKg.value))
const bmiStyle = computed(() => getBmiCategoryStyle(bmiResult.value.category))
const bmiMarkerPercent = computed(() => computeBmiMarkerPercent(bmiResult.value.value))

const localDerivedConstraints = computed(() =>
  deriveLongTermConstraints(chronicInjuries.value, availableEquipment.value),
)

const customGoalLength = computed(() => customGoalNote.value.length)

const draftSnapshot = computed(() => ({
  display_name: displayName.value,
  avatar_data: avatarData.value,
  gender: gender.value,
  age: age.value,
  height_cm: heightCm.value,
  weight_kg: weightKg.value,
  fitness_level: fitnessLevel.value,
  primary_goal: primaryGoal.value,
  custom_goal_note: customGoalNote.value,
  weekly_training_days: weeklyTrainingDays.value,
  session_duration_min: sessionDurationMin.value,
  available_equipment: availableEquipment.value,
  chronic_injuries: chronicInjuries.value,
}))

const isDirty = computed(() => isProfileDirty(props.profile, draftSnapshot.value))

watch(
  isDirty,
  (dirty) => {
    emit('dirty-change', dirty)
  },
  { immediate: true },
)

function selectPreset(presetId: string): void {
  avatarData.value = presetId
  avatarError.value = null
  avatarCompressionNote.value = null
  savedFeedback.value = null
}

function triggerFilePicker(): void {
  fileInput.value?.click()
}

async function onAvatarFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) {
    return
  }
  isProcessingAvatar.value = true
  avatarError.value = null
  savedFeedback.value = null
  try {
    const processed = await processAvatarFile(file)
    avatarData.value = processed.dataUrl
    avatarCompressionNote.value =
      `已居中裁方 ${processed.width}×${processed.height} 并压缩至 ` +
      `${formatAvatarSizeKb(processed.bytes)}（原图 ${formatAvatarSizeKb(processed.sourceBytes)}，≤ 120 KB）`
  } catch (err) {
    avatarError.value = err instanceof Error ? err.message : '头像处理失败，请更换图片后重试'
  } finally {
    isProcessingAvatar.value = false
  }
}

function onToggleEquipment(key: EquipmentKey): void {
  availableEquipment.value = toggleEquipmentSelection(availableEquipment.value, key)
  savedFeedback.value = null
}

function onToggleInjury(key: ChronicInjuryKey): void {
  chronicInjuries.value = toggleInjurySelection(chronicInjuries.value, key)
  savedFeedback.value = null
}

function restoreDraft(): void {
  syncFromProfile(props.profile)
  saveError.value = null
  savedFeedback.value = null
}

async function onSave(): Promise<void> {
  if (isSaving.value || isProcessingAvatar.value) {
    return
  }
  saveError.value = null
  savedFeedback.value = null
  const trimmedName = displayName.value.trim()
  if (!trimmedName) {
    saveError.value = '显示名称不能为空'
    return
  }
  if (availableEquipment.value.length === 0) {
    saveError.value = '至少保留 1 项可用器械 / 场地（例如徒手自重）'
    return
  }

  const payload: UserProfileUpdateRequest = {
    persona_key: props.personaKey,
    display_name: trimmedName,
    avatar_data: avatarData.value,
    gender: gender.value,
    age: age.value,
    height_cm: heightCm.value,
    weight_kg: weightKg.value,
    fitness_level: fitnessLevel.value,
    primary_goal: primaryGoal.value,
    custom_goal_note: customGoalNote.value.trim() ? customGoalNote.value.trim() : null,
    weekly_training_days: weeklyTrainingDays.value,
    session_duration_min: sessionDurationMin.value,
    available_equipment: [...availableEquipment.value],
    chronic_injuries: [...chronicInjuries.value],
  }

  isSaving.value = true
  try {
    const updated = await updateUserProfile(payload)
    emit('saved', updated)
    savedFeedback.value =
      `画像已保存 · BMI ${formatBmiValue(updated.bmi)}（${updated.bmi_category}）· ` +
      `长期保护约束 ${updated.derived_constraints.length} 项已生效`
  } catch (err) {
    saveError.value = err instanceof Error ? err.message : '保存个人画像失败，请稍后重试'
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <section class="linear-card overflow-hidden rounded-xl" aria-label="个人画像与头像档案">
    <!-- Header -->
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-linear-canvas/60 px-4 py-3.5 lg:px-5"
    >
      <div>
        <p class="linear-kicker font-mono">Personal Profile &amp; Avatar Archive · FR-13</p>
        <h3 class="mt-0.5 text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          个人画像与头像档案
        </h3>
        <p class="mt-0.5 text-xs text-linear-muted">
          头像、体征与长期目标按沙盒角色隔离存储；慢性伤病与无器械条件会自动派生为长期保护底线。
        </p>
      </div>
      <span
        class="rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-linear-muted"
      >
        当前角色 · {{ personaKey }}
      </span>
    </div>

    <div class="space-y-5 p-4 lg:p-5">
      <!-- Avatar management -->
      <div class="linear-subcard rounded-xl p-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p class="text-[13px] font-semibold text-linear-ink">头像管理</p>
            <p class="mt-0.5 text-xs text-linear-muted">
              6 款暗黑运动风 SVG 预设一键切换，或上传本地图片自动居中裁方 256×256 并压缩至 ≤ 120 KB。
            </p>
          </div>
          <span class="font-mono text-[10px] text-linear-subtle">后端硬上限 ≤ 150 KB</span>
        </div>

        <div class="mt-3.5 grid grid-cols-1 gap-4 lg:grid-cols-[auto_1fr]">
          <!-- Current preview -->
          <div class="flex items-center gap-4">
            <div
              class="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-white/[0.1] bg-linear-canvas shadow-linear-card ring-1 ring-white/[0.06]"
            >
              <img
                :src="avatarPreviewSrc"
                :alt="`${displayName || '当前角色'}头像预览`"
                class="h-full w-full object-cover"
              />
            </div>
            <div class="min-w-0 space-y-1.5">
              <p class="truncate text-[13px] font-semibold text-linear-ink">
                {{ displayName || '未命名训练者' }}
              </p>
              <p class="font-mono text-[10px] text-linear-subtle">
                {{
                  avatarData && avatarData.startsWith('data:image/')
                    ? '已上传 · Canvas 压缩 Data URL'
                    : '内置 SVG 预设头像'
                }}
              </p>
              <button
                type="button"
                :disabled="isProcessingAvatar || isSaving"
                class="linear-btn-ghost rounded-md px-2.5 py-1 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-45"
                @click="triggerFilePicker"
              >
                {{ isProcessingAvatar ? '裁剪压缩中...' : '上传本地图片' }}
              </button>
              <input
                ref="fileInput"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                class="hidden"
                @change="onAvatarFileChange"
              />
            </div>
          </div>

          <!-- Preset grid + compression feedback -->
          <div class="space-y-2">
            <div class="grid grid-cols-3 gap-2 sm:grid-cols-6">
              <button
                v-for="preset in AVATAR_PRESETS"
                :key="preset.id"
                type="button"
                :aria-pressed="avatarData === preset.id"
                class="group flex flex-col items-center gap-1.5 rounded-lg border px-1.5 py-2 transition-all"
                :class="
                  avatarData === preset.id
                    ? 'border-linear-accent/65 bg-linear-accent/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'border-white/[0.06] bg-linear-canvas/70 hover:border-white/[0.14] hover:bg-linear-elevated'
                "
                :title="`${preset.label} · ${preset.tagline}`"
                @click="selectPreset(preset.id)"
              >
                <img
                  :src="resolveAvatarImageSrc(preset.id)"
                  :alt="preset.label"
                  class="h-10 w-10 rounded-lg border border-white/[0.08]"
                />
                <span
                  class="text-[10px] font-medium"
                  :class="avatarData === preset.id ? 'text-white' : 'text-linear-muted'"
                >
                  {{ preset.label }}
                </span>
              </button>
            </div>
            <p v-if="avatarCompressionNote" class="text-[11px] text-emerald-300">
              {{ avatarCompressionNote }}
            </p>
            <p v-if="avatarError" class="text-[11px] text-rose-300">{{ avatarError }}</p>
          </div>
        </div>
      </div>

      <!-- Two-column form grid -->
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <!-- Basic vitals -->
        <div class="linear-subcard space-y-4 rounded-xl p-4">
          <div class="flex items-center justify-between">
            <p class="text-[13px] font-semibold text-linear-ink">基础体征与实时 BMI</p>
            <span class="font-mono text-[10px] text-linear-subtle">年龄 14–85 · 身高 120–230 · 体重 30–200</span>
          </div>

          <label class="block space-y-1.5">
            <span class="text-[11px] text-linear-muted">显示名称</span>
            <input
              v-model="displayName"
              type="text"
              maxlength="64"
              placeholder="请输入显示名称"
              class="w-full rounded-lg border border-white/[0.08] bg-linear-canvas px-3 py-2 text-xs text-linear-ink placeholder-linear-subtle transition-colors focus:border-linear-accent/70 focus:outline-none"
            />
          </label>

          <div class="space-y-1.5">
            <span class="text-[11px] text-linear-muted">性别</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="option in PROFILE_GENDER_OPTIONS"
                :key="option"
                type="button"
                :aria-pressed="gender === option"
                class="rounded-lg border px-3 py-1.5 text-xs font-medium transition-all"
                :class="
                  gender === option
                    ? 'border-linear-accent/65 bg-linear-accent/[0.14] text-white'
                    : 'border-white/[0.07] bg-linear-canvas text-linear-muted hover:border-white/[0.14] hover:text-linear-ink'
                "
                @click="gender = option"
              >
                {{ GENDER_LABELS[option] }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div class="space-y-1.5">
              <span class="block text-[11px] text-linear-muted">年龄</span>
              <NumericStepperInput
                v-model="age"
                :min="14"
                :max="85"
                :step="1"
                label="年龄"
                unit="岁"
                size="md"
                input-width-class="w-10"
                aria-label="年龄"
              />
            </div>
            <div class="space-y-1.5">
              <span class="block text-[11px] text-linear-muted">身高</span>
              <NumericStepperInput
                v-model="heightCm"
                :min="120"
                :max="230"
                :step="0.5"
                :precision="1"
                label="身高"
                unit="cm"
                size="md"
                input-width-class="w-14"
                aria-label="身高"
              />
            </div>
            <div class="space-y-1.5">
              <span class="block text-[11px] text-linear-muted">体重</span>
              <NumericStepperInput
                v-model="weightKg"
                :min="30"
                :max="200"
                :step="0.5"
                :precision="1"
                label="体重"
                unit="kg"
                size="md"
                input-width-class="w-14"
                aria-label="体重"
              />
            </div>
          </div>

          <!-- Live BMI card -->
          <div class="linear-inset rounded-lg p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-baseline gap-2">
                <span class="text-[11px] text-linear-muted">实时 BMI</span>
                <span class="font-mono text-2xl font-semibold tabular-nums" :class="bmiStyle.textClass">
                  {{ formatBmiValue(bmiResult.value) }}
                </span>
                <span
                  class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
                  :class="bmiStyle.badgeClass"
                >
                  {{ bmiResult.category }}
                </span>
              </div>
              <span class="font-mono text-[10px] text-linear-subtle">
                中国成人标准 · 正常 18.5–23.9
              </span>
            </div>
            <div class="mt-3">
              <div class="relative h-2 overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  class="absolute inset-y-0 left-0 rounded-full opacity-60"
                  :class="bmiStyle.barClass"
                  :style="{ width: `${bmiMarkerPercent}%` }"
                />
              </div>
              <div class="mt-1 flex justify-between font-mono text-[9px] text-linear-subtle">
                <span>14</span>
                <span>18.5 偏瘦</span>
                <span>24 正常</span>
                <span>28 超重</span>
                <span>36 肥胖</span>
              </div>
            </div>
            <p class="mt-2 text-[11px] leading-relaxed text-linear-muted">{{ bmiStyle.advice }}</p>
          </div>
        </div>

        <!-- Training background & constraints -->
        <div class="linear-subcard space-y-4 rounded-xl p-4">
          <div class="flex items-center justify-between">
            <p class="text-[13px] font-semibold text-linear-ink">训练背景与长期约束</p>
            <span class="font-mono text-[10px] text-linear-subtle">每周 2–6 天 · 单次 15–90 分钟</span>
          </div>

          <div class="space-y-1.5">
            <span class="text-[11px] text-linear-muted">健身经验</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="option in FITNESS_LEVEL_OPTIONS"
                :key="option"
                type="button"
                :aria-pressed="fitnessLevel === option"
                class="rounded-lg border px-3 py-1.5 text-xs font-medium transition-all"
                :class="
                  fitnessLevel === option
                    ? 'border-linear-accent/65 bg-linear-accent/[0.14] text-white'
                    : 'border-white/[0.07] bg-linear-canvas text-linear-muted hover:border-white/[0.14] hover:text-linear-ink'
                "
                @click="fitnessLevel = option"
              >
                {{ FITNESS_LEVEL_LABELS[option] }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div class="space-y-1.5">
              <span class="block text-[11px] text-linear-muted">每周可练天数</span>
              <NumericStepperInput
                v-model="weeklyTrainingDays"
                :min="2"
                :max="6"
                :step="1"
                label="每周"
                unit="天"
                size="md"
                input-width-class="w-10"
                aria-label="每周可练天数"
              />
            </div>
            <div class="space-y-1.5">
              <span class="block text-[11px] text-linear-muted">单次可用时长</span>
              <NumericStepperInput
                v-model="sessionDurationMin"
                :min="15"
                :max="90"
                :step="5"
                label="时长"
                unit="分钟"
                size="md"
                input-width-class="w-10"
                aria-label="单次可用时长"
              />
            </div>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-[11px] text-linear-muted">可用器械 / 场地（多选，至少 1 项）</span>
              <span class="font-mono text-[10px] text-linear-subtle">
                {{ availableEquipment.length }} 项
              </span>
            </div>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                v-for="option in EQUIPMENT_OPTIONS"
                :key="option"
                type="button"
                :aria-pressed="availableEquipment.includes(option)"
                class="rounded-lg border px-2.5 py-2 text-[11px] font-medium transition-all"
                :class="
                  availableEquipment.includes(option)
                    ? 'border-athletic-emerald/50 bg-athletic-emerald/[0.1] text-emerald-200'
                    : 'border-white/[0.07] bg-linear-canvas text-linear-muted hover:border-white/[0.14] hover:text-linear-ink'
                "
                @click="onToggleEquipment(option)"
              >
                {{ EQUIPMENT_LABELS[option] }}
              </button>
            </div>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-[11px] text-linear-muted">慢性伤病 / 敏感部位（多选）</span>
              <span class="font-mono text-[10px] text-linear-subtle">
                已选 {{ chronicInjuries.length }} 项
              </span>
            </div>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                v-for="option in CHRONIC_INJURY_OPTIONS"
                :key="option"
                type="button"
                :aria-pressed="chronicInjuries.includes(option)"
                class="rounded-lg border px-2.5 py-2 text-[11px] font-medium transition-all"
                :class="
                  chronicInjuries.includes(option)
                    ? 'border-athletic-amber/50 bg-athletic-amber/[0.1] text-amber-200'
                    : 'border-white/[0.07] bg-linear-canvas text-linear-muted hover:border-white/[0.14] hover:text-linear-ink'
                "
                @click="onToggleInjury(option)"
              >
                {{ CHRONIC_INJURY_LABELS[option] }}
              </button>
            </div>
          </div>

          <div class="space-y-1.5">
            <span class="text-[11px] text-linear-muted">长期训练主目标</span>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                v-for="option in PRIMARY_GOAL_OPTIONS"
                :key="option"
                type="button"
                :aria-pressed="primaryGoal === option"
                class="rounded-lg border p-2.5 text-left transition-all"
                :class="
                  primaryGoal === option
                    ? 'border-linear-accent/65 bg-linear-accent/[0.12]'
                    : 'border-white/[0.07] bg-linear-canvas hover:border-white/[0.14]'
                "
                @click="primaryGoal = option"
              >
                <span
                  class="block text-xs font-medium"
                  :class="primaryGoal === option ? 'text-white' : 'text-linear-ink'"
                >
                  {{ PRIMARY_GOAL_LABELS[option] }}
                </span>
                <span class="mt-0.5 block text-[10px] leading-snug text-linear-muted">
                  {{ PRIMARY_GOAL_HINTS[option] }}
                </span>
              </button>
            </div>
          </div>

          <label class="block space-y-1.5">
            <span class="flex items-center justify-between text-[11px] text-linear-muted">
              <span>自定义目标补充说明（可选）</span>
              <span class="font-mono text-[10px] text-linear-subtle">
                {{ customGoalLength }} / 300
              </span>
            </span>
            <textarea
              v-model="customGoalNote"
              rows="2"
              maxlength="300"
              placeholder="例如：工作日 35 分钟高效居家力量与核心塑形，避免高冲击跳跃"
              class="w-full resize-none rounded-lg border border-white/[0.08] bg-linear-canvas px-3 py-2 text-xs leading-relaxed text-linear-ink placeholder-linear-subtle transition-colors focus:border-linear-accent/70 focus:outline-none"
            />
          </label>
        </div>
      </div>

      <!-- Derived long-term protection constraints -->
      <div class="rounded-xl border border-athletic-emerald/25 bg-athletic-emerald/[0.04] p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="h-1.5 w-1.5 rounded-full bg-athletic-emerald" />
            <p class="text-[13px] font-semibold text-emerald-100">自动生效的长期保护约束</p>
          </div>
          <span class="font-mono text-[10px] text-emerald-300/80">
            Dashboard 当日微调 + 7 天周计划生成共用
          </span>
        </div>
        <div class="mt-2.5 flex flex-wrap items-center gap-2">
          <span
            v-for="constraint in localDerivedConstraints"
            :key="constraint"
            class="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium"
            :class="getLongTermConstraintMeta(constraint).badgeClass"
            :title="getLongTermConstraintMeta(constraint).description"
          >
            [{{ getLongTermConstraintMeta(constraint).label }}]
          </span>
          <span
            v-if="localDerivedConstraints.length === 0"
            class="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] text-linear-muted"
          >
            当前未选择慢性伤病且器械齐全，暂无额外长期保护底线
          </span>
        </div>
        <p class="mt-2 text-[11px] leading-relaxed text-linear-muted">
          慢性伤病（膝 / 肩 / 下背）与无器械条件（未同时具备哑铃与弹力带）将自动合并去重到当日调优与整周计划生成的安全护栏中；本页面仅提供运动安全约束，不构成医疗诊断。
        </p>
      </div>
    </div>

    <!-- Footer actions -->
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] bg-linear-canvas/70 px-4 py-3 lg:px-5"
    >
      <div class="min-w-0 flex-1 space-y-1">
        <p v-if="saveError" class="text-xs text-rose-300">{{ saveError }}</p>
        <p v-else-if="savedFeedback" class="text-xs text-emerald-300">{{ savedFeedback }}</p>
        <p v-else-if="isDirty" class="text-xs text-amber-200">
          当前个人画像有未保存修改：保存后顶栏头像、长期保护约束与周计划生成才会同步生效。
        </p>
        <p v-else class="text-xs text-linear-subtle">
          保存后顶栏当前角色头像与全站长期保护约束将立即同步。
        </p>
      </div>
      <div class="flex items-center gap-2">
        <button
          type="button"
          :disabled="isSaving || isProcessingAvatar"
          class="linear-btn-ghost rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
          @click="restoreDraft"
        >
          还原修改
        </button>
        <button
          type="button"
          :disabled="isSaving || isProcessingAvatar"
          class="linear-btn-primary rounded-lg px-4 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
          @click="onSave"
        >
          {{ isSaving ? '保存中...' : '保存画像' }}
        </button>
      </div>
    </div>
  </section>
</template>
