<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { getSessionReviewDetail, listTrainingSessions } from '@/services/sessionsApi'
import type { SessionReviewDetail, SessionSummaryItem } from '@/services/types'
import { useSandboxStore } from '@/stores/sandboxStore'
import { useTrainerStore } from '@/stores/trainerStore'

const route = useRoute()
const sandboxStore = useSandboxStore()
const trainerStore = useTrainerStore()

const sessions = ref<SessionSummaryItem[]>([])
const activeDetail = ref<SessionReviewDetail | null>(null)
const selectedRepIndex = ref<number | null>(null)
const isLoading = ref(false)
const errorMessage = ref<string | null>(null)

async function loadSessionsAndDetail(preferredSessionId?: number): Promise<void> {
  isLoading.value = true
  errorMessage.value = null
  try {
    const listResp = await listTrainingSessions(sandboxStore.activePersonaKey, 20)
    sessions.value = listResp.items

    const targetId =
      preferredSessionId ??
      trainerStore.lastArchivedSessionId ??
      listResp.items[0]?.session_id ??
      null

    if (targetId !== null) {
      const detail = await getSessionReviewDetail(targetId, sandboxStore.activePersonaKey)
      activeDetail.value = detail
      const firstAnomalous = detail.reps.find((r) => r.is_anomalous)
      selectedRepIndex.value = firstAnomalous?.rep_index ?? detail.reps[0]?.rep_index ?? null
    } else {
      activeDetail.value = null
      selectedRepIndex.value = null
    }
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '加载训练复盘记录失败'
  } finally {
    isLoading.value = false
  }
}

async function selectSession(sessionId: number): Promise<void> {
  await loadSessionsAndDetail(sessionId)
}

watch(
  () => sandboxStore.revisionTick,
  () => {
    trainerStore.clearArchivedSession()
    void loadSessionsAndDetail()
  },
)

onMounted(() => {
  const queryId = Number(route.query.sessionId)
  const initialId = Number.isInteger(queryId) && queryId >= 1 ? queryId : undefined
  void loadSessionsAndDetail(initialId)
})
</script>

<template>
  <section class="space-y-4">
    <div
      class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-obsidian-700 bg-obsidian-850 px-5 py-4"
    >
      <div>
        <h2 class="text-base font-semibold text-slate-50">Session Review 练后诊断复盘</h2>
        <p class="mt-0.5 text-xs text-slate-400">
          已接入后端 `/api/v1/sessions` 归档与复盘详情接口（完整 ECharts 双指标时间轴将在复盘切片增强）。
        </p>
      </div>

      <div v-if="sessions.length > 0" class="flex items-center gap-2">
        <label for="session-selector" class="text-xs text-slate-400">历史会话</label>
        <select
          id="session-selector"
          class="rounded-xl border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 text-xs text-slate-100"
          :value="activeDetail?.session_id ?? ''"
          @change="selectSession(Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="item in sessions" :key="item.session_id" :value="item.session_id">
            #{{ item.session_id }} · {{ item.exercise_name }} ({{ item.valid_reps }}次 · {{ item.overall_score.toFixed(1) }}分)
          </option>
        </select>
      </div>
    </div>

    <div
      v-if="errorMessage"
      class="rounded-xl border border-athletic-crimson/60 bg-athletic-crimson/10 p-4 text-xs text-rose-200"
    >
      {{ errorMessage }}
    </div>

    <div
      v-else-if="isLoading"
      class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-6 text-sm text-slate-300"
    >
      正在加载复盘诊断数据...
    </div>

    <template v-else-if="activeDetail">
      <!-- Summary KPI Strip -->
      <div class="grid grid-cols-1 gap-3 md:grid-cols-4">
        <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-4">
          <p class="text-xs text-slate-400">单组综合评分</p>
          <p class="mt-1 font-mono text-3xl font-extrabold text-emerald-300">
            {{ activeDetail.overall_score.toFixed(1) }}
          </p>
        </div>
        <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-4">
          <p class="text-xs text-slate-400">训练动作与次数</p>
          <p class="mt-1 text-lg font-bold text-slate-100">
            {{ activeDetail.exercise_name }} · {{ activeDetail.valid_reps }} 次
          </p>
        </div>
        <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-4">
          <p class="text-xs text-slate-400">力竭拐点判定</p>
          <p
            class="mt-1 text-sm font-semibold"
            :class="activeDetail.inflection_rep_index ? 'text-rose-300' : 'text-emerald-300'"
          >
            {{ activeDetail.inflection_message }}
          </p>
        </div>
        <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-4">
          <p class="text-xs text-slate-400">本组有效负荷</p>
          <p class="mt-1 font-mono text-2xl font-bold text-sky-300">
            +{{ activeDetail.session_load_score.toFixed(1) }}
          </p>
        </div>
      </div>

      <!-- Diagnosis Summary -->
      <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-5 space-y-2">
        <p class="text-sm font-semibold text-slate-100">短板诊断与下一组建议</p>
        <p class="text-xs leading-relaxed text-slate-200">{{ activeDetail.weakness_summary }}</p>
        <p class="text-xs leading-relaxed text-emerald-200">{{ activeDetail.next_set_advice }}</p>
      </div>

      <!-- Per-Rep Selector + Snapshot & Angle Deviations Preview -->
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-4 lg:col-span-5">
          <h3 class="text-sm font-semibold text-slate-100">逐次动作明细</h3>
          <div class="mt-3 max-h-96 space-y-2 overflow-y-auto pr-1">
            <button
              v-for="rep in activeDetail.reps"
              :key="rep.rep_index"
              type="button"
              class="flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition"
              :class="
                selectedRepIndex === rep.rep_index
                  ? 'border-athletic-cyan bg-athletic-cyan/15 text-white'
                  : rep.is_anomalous
                    ? 'border-athletic-crimson/40 bg-obsidian-900 text-rose-100 hover:border-athletic-crimson'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-200 hover:border-slate-500'
              "
              @click="selectedRepIndex = rep.rep_index"
            >
              <div>
                <span class="font-semibold">Rep #{{ rep.rep_index }}</span>
                <span
                  v-if="rep.is_inflection_point"
                  class="ml-2 rounded bg-athletic-crimson/25 px-1.5 py-0.5 text-[10px] text-rose-200"
                >
                  力竭拐点
                </span>
                <span
                  v-if="rep.has_snapshot"
                  class="ml-1.5 rounded bg-athletic-sky/20 px-1.5 py-0.5 text-[10px] text-sky-200"
                >
                  含抓拍
                </span>
                <p class="mt-0.5 text-[11px] text-slate-400">
                  耗时 {{ rep.duration_sec.toFixed(2) }}s · 极值 {{ rep.min_primary_angle_deg }}°
                </p>
              </div>
              <span class="font-mono text-base font-bold">{{ rep.quality_score.toFixed(0) }}</span>
            </button>
          </div>
        </div>

        <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-4 lg:col-span-7">
          <template
            v-for="rep in activeDetail.reps.filter((r) => r.rep_index === selectedRepIndex)"
            :key="rep.rep_index"
          >
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-semibold text-slate-100">
                Rep #{{ rep.rep_index }} 抓拍与角度偏差对照
              </h3>
              <span class="font-mono text-xs text-slate-400">
                得分 {{ rep.quality_score.toFixed(1) }}
              </span>
            </div>

            <div class="mt-3">
              <img
                v-if="rep.snapshot_data_url"
                :src="rep.snapshot_data_url"
                :alt="`Rep #${rep.rep_index} 骨骼抓拍`"
                class="aspect-video w-full rounded-xl border border-obsidian-700 bg-obsidian-950 object-contain"
              />
              <div
                v-else
                class="rounded-xl border border-dashed border-obsidian-700 bg-obsidian-900/60 px-4 py-6 text-center text-xs text-slate-400"
              >
                {{
                  rep.is_anomalous
                    ? '本次异常动作未保留抓拍图（超出单组 5 张抓拍配额），下方仍提供完整角度偏差对照。'
                    : '本次动作达标，未触发异常抓拍。'
                }}
              </div>
            </div>

            <div class="mt-4 space-y-2">
              <div
                v-for="dev in rep.angle_deviations"
                :key="dev.metric_key"
                class="flex items-center justify-between rounded-xl border px-3 py-2 text-xs"
                :class="
                  dev.is_error
                    ? 'border-athletic-crimson/50 bg-athletic-crimson/10 text-rose-100'
                    : 'border-obsidian-700 bg-obsidian-900 text-slate-200'
                "
              >
                <span class="font-medium">{{ dev.joint_name }}</span>
                <span class="font-mono">
                  实测 {{ dev.measured_deg }}{{ dev.unit === 'deg' ? '°' : dev.unit === 'ms' ? 'ms' : '' }}
                  | 标准 {{ dev.target_range }}
                  | 偏差 {{ dev.delta_deg > 0 ? `+${dev.delta_deg}` : dev.delta_deg }}
                </span>
              </div>
            </div>
          </template>
        </div>
      </div>
    </template>
  </section>
</template>
