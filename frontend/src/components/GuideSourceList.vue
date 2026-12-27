<script setup lang="ts">
import { MUSCLE_NAME_MAP } from '@/components/dashboardFormatters'
import {
  formatPipelineDuration,
  getGuideSourceMeta,
  getPipelineStageStatusMeta,
  getPipelineStageStepLabel,
} from '@/components/profileFormatters'
import type {
  ExerciseAlignmentItem,
  GuideSourceItem,
  PipelineStageTrace,
  WeeklyExtractedInsights,
} from '@/services/types'

defineProps<{
  stages: PipelineStageTrace[]
  guides: GuideSourceItem[]
  insights: WeeklyExtractedInsights
}>()

function formatAlignmentMuscles(item: ExerciseAlignmentItem): string {
  return item.target_muscles.map((muscle) => MUSCLE_NAME_MAP[muscle]).join(' / ')
}
</script>

<template>
  <div class="space-y-4">
    <!-- 4-stage pipeline execution trace -->
    <div class="linear-subcard rounded-xl p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="linear-kicker font-mono">Four-Stage Orchestration Pipeline</p>
          <h4 class="mt-0.5 text-[13px] font-semibold text-linear-ink">
            四阶段编排流水线执行状态
          </h4>
        </div>
        <span class="font-mono text-[10px] text-linear-subtle">
          发现 → SSR 解析 → LLM 提纯 → 对齐与护栏
        </span>
      </div>

      <div class="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
        <div
          v-for="(stage, idx) in stages"
          :key="stage.stage_key"
          class="relative rounded-lg border border-white/[0.07] bg-linear-canvas/75 p-3"
        >
          <div class="flex items-center justify-between gap-2">
            <span
              class="flex h-5 w-5 items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.04] font-mono text-[10px] font-semibold text-linear-ink"
            >
              {{ idx + 1 }}
            </span>
            <span
              class="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium"
              :class="getPipelineStageStatusMeta(stage.status).badgeClass"
            >
              <span
                class="h-1 w-1 rounded-full"
                :class="getPipelineStageStatusMeta(stage.status).dotClass"
              />
              {{ getPipelineStageStatusMeta(stage.status).label }}
            </span>
          </div>
          <p class="mt-2 text-[12px] font-medium leading-snug text-linear-ink">
            {{ getPipelineStageStepLabel(stage.stage_key, stage.label) }}
          </p>
          <p class="mt-1 font-mono text-[10px] tabular-nums text-linear-muted">
            耗时 {{ formatPipelineDuration(stage.duration_ms) }}
          </p>
          <p class="mt-1.5 text-[11px] leading-relaxed text-linear-muted">{{ stage.detail }}</p>
          <span
            v-if="idx < stages.length - 1"
            class="pointer-events-none absolute -right-[9px] top-1/2 hidden h-px w-[9px] bg-white/[0.12] xl:block"
            aria-hidden="true"
          />
        </div>
      </div>
    </div>

    <!-- Reference guide source cards -->
    <div class="linear-subcard rounded-xl p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="linear-kicker font-mono">Reference Guides &amp; Provenance</p>
          <h4 class="mt-0.5 text-[13px] font-semibold text-linear-ink">
            参考攻略来源与提纯要点（共 {{ guides.length }} 篇）
          </h4>
        </div>
        <span class="font-mono text-[10px] text-linear-subtle">
          来源类型真实标注 · 合规采集零绕过
        </span>
      </div>

      <div class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        <article
          v-for="guide in guides"
          :key="guide.guide_id"
          class="flex flex-col rounded-lg border border-white/[0.07] bg-linear-canvas/75 p-3.5"
        >
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <span
              class="rounded-md border px-2 py-0.5 text-[10px] font-medium"
              :class="getGuideSourceMeta(guide.source_type).badgeClass"
              :title="getGuideSourceMeta(guide.source_type).description"
            >
              {{ getGuideSourceMeta(guide.source_type).label }}
            </span>
            <span class="font-mono text-[10px] text-linear-subtle">{{ guide.author_label }}</span>
          </div>
          <h5 class="mt-2 text-[12px] font-semibold leading-snug text-linear-ink">
            {{ guide.title }}
          </h5>
          <p class="mt-1.5 text-[11px] leading-relaxed text-linear-muted">{{ guide.excerpt }}</p>

          <ul v-if="guide.key_points.length > 0" class="mt-2 space-y-1">
            <li
              v-for="(point, i) in guide.key_points"
              :key="`${guide.guide_id}-point-${i}`"
              class="flex gap-1.5 text-[11px] leading-relaxed text-linear-ink/85"
            >
              <span class="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-linear-accent-soft" />
              <span>{{ point }}</span>
            </li>
          </ul>

          <div class="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
            <span class="font-mono text-[10px] text-linear-subtle">{{ guide.guide_id }}</span>
            <a
              v-if="guide.url"
              :href="guide.url"
              target="_blank"
              rel="noopener noreferrer"
              class="text-[11px] font-medium text-linear-accent-soft transition-colors hover:text-white"
            >
              查看原笔记 ↗
            </a>
            <span v-else class="text-[10px] text-linear-subtle">无公开外链（摘要/精选库）</span>
          </div>
        </article>
      </div>
    </div>

    <!-- Extracted insights, pitfalls & exercise alignment -->
    <div class="linear-subcard rounded-xl p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="linear-kicker font-mono">LLM / Rule Insights &amp; Catalog Alignment</p>
          <h4 class="mt-0.5 text-[13px] font-semibold text-linear-ink">
            周分化策略、避坑要点与口语动作目录对齐
          </h4>
        </div>
        <span
          v-if="insights.search_query"
          class="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-linear-muted"
        >
          检索关键词 · {{ insights.search_query }}
        </span>
      </div>

      <p class="mt-3 rounded-lg border border-linear-accent/25 bg-linear-accent/[0.06] p-3 text-xs leading-relaxed text-indigo-100/90">
        <span class="font-medium text-indigo-200">周分化策略：</span>{{ insights.split_summary }}
      </p>

      <div class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div class="rounded-lg border border-white/[0.07] bg-linear-canvas/70 p-3">
          <p class="text-[11px] font-semibold text-emerald-300">核心提纯要点</p>
          <ul v-if="insights.key_takeaways.length > 0" class="mt-2 space-y-1.5">
            <li
              v-for="(item, idx) in insights.key_takeaways"
              :key="`takeaway-${idx}`"
              class="flex gap-2 text-[11px] leading-relaxed text-linear-ink/85"
            >
              <span class="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-athletic-emerald" />
              <span>{{ item }}</span>
            </li>
          </ul>
          <p v-else class="mt-1.5 text-[11px] text-linear-subtle">未提取到额外要点</p>
        </div>

        <div class="rounded-lg border border-athletic-amber/25 bg-athletic-amber/[0.04] p-3">
          <p class="text-[11px] font-semibold text-amber-300">达人避坑要点</p>
          <ul v-if="insights.pitfalls.length > 0" class="mt-2 space-y-1.5">
            <li
              v-for="(item, idx) in insights.pitfalls"
              :key="`pitfall-${idx}`"
              class="flex gap-2 text-[11px] leading-relaxed text-amber-100/90"
            >
              <span class="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-athletic-amber" />
              <span>{{ item }}</span>
            </li>
          </ul>
          <p v-else class="mt-1.5 text-[11px] text-amber-200/70">未记录额外避坑提示</p>
        </div>
      </div>

      <div class="mt-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-[11px] font-semibold text-linear-ink">
            口语动作 → 标准动作目录对齐（EXERCISE_CATALOG）
          </p>
          <span class="font-mono text-[10px] text-linear-subtle">
            {{ insights.exercise_alignments.length }} 条对齐记录
          </span>
        </div>
        <div
          v-if="insights.exercise_alignments.length > 0"
          class="mt-2 grid grid-cols-1 gap-2 lg:grid-cols-2"
        >
          <div
            v-for="(item, idx) in insights.exercise_alignments"
            :key="`${item.raw_name}-${item.matched_code ?? 'unmatched'}-${idx}`"
            class="rounded-lg border p-2.5"
            :class="
              item.matched_code
                ? 'border-white/[0.07] bg-linear-canvas/70'
                : 'border-athletic-amber/30 bg-athletic-amber/[0.05]'
            "
          >
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-[11px] text-linear-muted"
              >
                {{ item.raw_name }}
              </span>
              <span class="text-[11px] text-linear-subtle">→</span>
              <span
                v-if="item.matched_code"
                class="text-[12px] font-medium text-linear-ink"
              >
                {{ item.standard_name ?? item.matched_code }}
              </span>
              <span v-else class="text-[11px] font-medium text-amber-200">未对齐（优雅降级记录）</span>
              <span
                v-if="item.vision_supported"
                class="rounded border border-linear-accent/40 bg-linear-accent/15 px-1.5 py-0.5 text-[10px] text-indigo-200"
              >
                AI 纠偏支持
              </span>
              <span
                v-if="item.matched_code"
                class="font-mono text-[10px] text-linear-subtle"
              >
                {{ item.matched_code }}
              </span>
            </div>
            <p
              v-if="item.target_muscles.length > 0"
              class="mt-1 text-[10px] text-linear-subtle"
            >
              目标肌群：{{ formatAlignmentMuscles(item) }}
            </p>
            <p class="mt-1 text-[11px] leading-relaxed text-linear-muted">
              {{ item.alignment_note }}
            </p>
          </div>
        </div>
        <p v-else class="mt-2 text-[11px] text-linear-subtle">暂无口语动作对齐记录</p>
      </div>
    </div>
  </div>
</template>
