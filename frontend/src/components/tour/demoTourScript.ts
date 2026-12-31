import type { DemoTourStep } from './demoTourMachine'

export type { DemoTourStep, TourStepAction } from './demoTourMachine'

/**
 * Preset demo tour script covering the core closed loop via existing routes only.
 * `targetSelector` supports comma-separated selectors so several key regions
 * are highlighted together; `action: 'manual'` prompts user click and offers an
 * in-bubble auto-run fallback that reuses the page's native capsule flow.
 */
export const DEMO_TOUR_STEPS: readonly DemoTourStep[] = [
  {
    route: '/',
    targetSelector: '[data-tour="dashboard-kpi"], [data-tour="dashboard-heatmap"]',
    title: '准备度与 72 小时疲劳衰减',
    body: '准备度综合近 72 小时训练刺激与恢复情况计算；肌群疲劳随时间逐步衰减，按绿、琥珀、红三区划分，红区代表高疲劳，课表编排与调优会自动限制红区肌群超载。下方人体热力图支持二维与三维视图切换及恢复推演。',
    action: 'auto',
  },
  {
    route: '/',
    targetSelector: '[data-tour="state-capsule"], [data-tour="plan-diff"]',
    title: '状态胶囊与课表动态调优',
    body: '点击状态胶囊可触发课表重排，系统会结合当日临时状态与画像长期保护进行安全护栏校验，并展示推理依据与调整前后对比；确认采纳后才会写入正式课表。您可直接点击高亮区域的胶囊，或点击下方「自动执行」。',
    action: 'manual',
  },
  {
    route: '/trainer',
    targetSelector: '[data-tour="sandbox-source"], [data-tour="trainer-stage"]',
    title: '端侧姿态推理与实时计次',
    body: '默认使用沙盒预录视频流，也可切换实时摄像头或本地视频；姿态关键点识别完全在浏览器本地运行，原始画面不上传服务器。相位状态机依据关节角度与防抖规则识别动作周期并计次，发现代偿错误时实时提示与语音纠偏。',
    action: 'auto',
  },
  {
    route: '/review',
    targetSelector: '[data-tour="review-timeline"], [data-tour="review-snapshot"]',
    title: '拐点标红与抓拍联动',
    body: '时间轴以红色菱形与红色虚线标出异常代偿和力竭拐点，并给出基准质量分参考线，加载时默认选中关键异常次。您可以直接点击高亮图表上的数据点，下方卡片会联动展示该次的骨骼叠加抓拍、实测角度偏差与纠偏建议。',
    action: 'auto',
  },
  {
    route: '/analytics',
    targetSelector: '[data-tour="risk-alerts"], [data-tour="dual-track-trend"]',
    title: '双轨趋势与风险预警',
    body: '实线展示近四周实测趋势，虚线展示未来两周确定性外推预测；上方横幅展示周期健康状态，或平台期与过劳风险预警及处置建议，帮助判断当前训练节奏是否可持续。',
    action: 'auto',
  },
  {
    route: '/plan',
    targetSelector: '[data-tour="weekly-plan-generator"]',
    title: '画像驱动的七天周计划生成',
    body: '结合个人画像中的训练目标、可用器械、慢性伤病与长期保护约束，检索并提炼公开训练攻略后编排七天课表草案；搜索或大模型不可用时会自动降级至精选攻略与规则引擎，保证流程不中断，采纳后全站课表同步更新。',
    action: 'auto',
  },
]
