import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

function readSrc(relativePath: string): string {
  return readFileSync(resolve(__dirname, '../../src', relativePath), 'utf-8')
}

describe('Trainer page embedded today-plan flow entry (FR-19 / AC-19-2)', () => {
  it('renders the today-plan entry in free mode and starts flow without leaving /trainer', () => {
    const trainerSource = readSrc('pages/TrainerPage.vue')

    expect(trainerSource).toContain("import TrainerTodayPlanEntry from '@/components/trainer/TrainerTodayPlanEntry.vue'")
    expect(trainerSource).toContain("import { getDashboardOverview } from '@/services/dashboardApi'")
    expect(trainerSource).toContain('v-if="!isWorkoutFlowMode"')
    expect(trainerSource).toContain('<TrainerTodayPlanEntry')
    expect(trainerSource).toContain('@start="handleStartFlowFromTrainer"')
    expect(trainerSource).toContain('trainerStore.startWorkoutFlow(sandboxStore.activePersonaKey, plan)')
    expect(trainerSource).toContain("query: { mode: 'workout' }")
    expect(trainerSource).toContain('await syncFlowRunnerToCurrentStep()')
    expect(trainerSource).toContain('void loadTodayPlan()')
    // Unified trainer workbench: control strip + telemetry stay visible during flow mode.
    expect(trainerSource).toContain(':flow-locked="isWorkoutFlowMode"')
    expect(trainerSource).toContain('class="xl:col-span-8"')
    expect(trainerSource).not.toContain('v-show="showTelemetryRail"')
    expect(trainerSource).not.toMatch(/<TrainerControlStrip[\s\S]{0,120}v-if="!isWorkoutFlowMode"/)
  })

  it('locks conflicting manual switches in the trainer control strip while flow mode is active', () => {
    const controlStripSource = readSrc('components/trainer/TrainerControlStrip.vue')

    expect(controlStripSource).toContain('flowLocked?: boolean')
    expect(controlStripSource).toContain('课表联动中')
    expect(controlStripSource).toContain(':disabled="flowLocked"')
    expect(controlStripSource).toContain('if (props.flowLocked) return')
  })

  it('exposes the primary start button, disables it for rest/empty plans and supports retry', () => {
    const entrySource = readSrc('components/trainer/TrainerTodayPlanEntry.vue')

    expect(entrySource).toContain('canStartWorkoutFlow')
    expect(entrySource).toContain('今日课表')
    expect(entrySource).toContain('按今日课表连贯开练')
    expect(entrySource).toContain(':disabled="startDisabled"')
    expect(entrySource).toContain('重新加载今日课表')
    expect(entrySource).toContain('今日为休息日或暂无可执行动作')
    expect(entrySource).not.toMatch(/[\u4e00-\u9fff]\s*\/\s*[A-Za-z]{3,}/)
  })
})
