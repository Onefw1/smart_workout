import type { DemoTourStep } from './demoTourMachine'

export type { DemoTourStep, TourStepAction } from './demoTourMachine'

/**
 * Preset demo tour script covering the full closed loop via existing routes only.
 * `targetSelector` supports comma-separated selectors so several key regions
 * are highlighted together; `action: 'manual'` prompts user click and offers an
 * in-bubble auto-run fallback that reuses the page's native capsule flow.
 *
 * Step order (10 steps, all 5 routes covered):
 * 1-3 dashboard readiness / capsules / today-plan flow, 4-5 trainer vision + HUD,
 * 6-7 review inflection / comparison / report export, 8 analytics, 9 weekly plan,
 * 10 global coach copilot drawer (auto-opened by the overlay).
 */
export const DEMO_TOUR_STEPS: readonly DemoTourStep[] = [
  {
    route: '/',
    targetSelector: '[data-tour="dashboard-kpi"], [data-tour="dashboard-heatmap"]',
    title: '准备度与疲劳热力图推演',
    body: '综合准备度由近七十二小时训练刺激与恢复情况计算得出；肌群疲劳随时间逐步衰减，按绿、琥珀、红三区划分，红区代表高疲劳，课表编排与调优会自动限制红区肌群超载。下方人体热力图支持二维与三维视图联动，并可拖动时间轴推演未来恢复与今日负荷预演。',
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
    route: '/',
    targetSelector: '[data-tour="today-plan-card"], [data-tour="workout-flow-entry"]',
    title: '今日课表连贯开练与自适应组休',
    body: '从今日课表一键进入连贯开练模式，按顺序串行执行全部动作与组数，兼顾视觉纠偏动作与辅助计时动作；每组归档后依据力竭拐点与主观疲劳度动态调整组间休息时长与下组减量建议，全部完成后汇总整课战报。',
    action: 'auto',
  },
  {
    route: '/trainer',
    targetSelector: '[data-tour="sandbox-source"], [data-tour="trainer-stage"]',
    title: '端侧姿态推理与实时计次',
    body: '支持沙盒预录流、实时摄像头与本地视频一键切换，实时摄像头包含预览、暂停、合成录像与归档的完整阶段；关键点识别全程在浏览器本地运行，原始画面不上传服务器。相位状态机依据关节角度与防抖规则识别动作周期并计次，结合六类动作状态机完成着色骨骼渲染与语音纠偏。',
    action: 'auto',
  },
  {
    route: '/trainer',
    targetSelector: '[data-tour="trainer-hud-toggles"], [data-tour="trainer-angle-scope"]',
    title: '发力轨迹、幽灵参考线与角度波形',
    body: '可按需开关「发力轨迹」与「幽灵参考线」：前者以阶段色带呈现关节运动路径，后者按当前身体比例实时投影达标深度与安全倾角包络，越界时边界变色提醒；下方关节角度波形示波器同步联动，让发力节奏与极值停顿一目了然。',
    action: 'auto',
  },
  {
    route: '/review',
    targetSelector:
      '[data-tour="review-video-sync"], [data-tour="review-timeline"], [data-tour="review-snapshot"]',
    title: '拐点标红、抓拍与录像帧级联动',
    body: '时间轴以红色菱形与虚线自动标出异常代偿与力竭拐点，并给出基准质量分参考线；点击任意一次可联动下方骨骼抓拍与角度偏差对照。含录制录像的会话支持点击次数自动定位、半速慢放与单次切片循环回放，并反向同步图表高亮游标。',
    action: 'auto',
  },
  {
    route: '/review',
    targetSelector: '[data-tour="review-comparison"], [data-tour="review-export-report"]',
    title: '跨会话进步对比与评估报告导出',
    body: '可在顶栏选择同动作的历史会话并在时间轴上叠图对比，量化追踪综合分提升、力竭拐点推迟与异常收敛；点击导出按钮即可直接生成白底高清排版的专业生物力学评估文档，便于打印留档。',
    action: 'auto',
  },
  {
    route: '/analytics',
    targetSelector:
      '[data-tour="risk-alerts"], [data-tour="dual-track-trend"], [data-tour="analytics-export-report"]',
    title: '双轨趋势、风险预警与周期报告',
    body: '实线展示近四周实测曲线，虚线呈现未来两周确定性预测趋势；上方横幅基于急慢性负荷比与质量滑坡触发平台期或过劳预警并给出处置建议。点击导出周期报告可一键生成涵盖肌群疲劳与周课表的完整周期评估文档。',
    action: 'auto',
  },
  {
    route: '/plan',
    targetSelector: '[data-tour="weekly-plan-generator"]',
    title: '画像驱动的七天周计划生成',
    body: '结合个人画像中的训练目标、可用器械、慢性伤病与长期保护约束，检索并提炼公开训练攻略后编排七天课表草案；搜索或大模型不可用时会自动降级至精选攻略与规则引擎，保证流程不中断，采纳后全站课表同步更新。',
    action: 'auto',
  },
  {
    route: '/',
    targetSelector: '[data-tour="coach-copilot-drawer"]',
    title: '全局智能运动教练对话抽屉',
    body: '在任意页面均可通过顶栏按钮呼出智能教练抽屉，自动挂载当前角色的疲劳状态、复盘偏差、周期预警与伤病画像，进行带证据链的问答；也可用自然语言直接生成安全调课对比并一键采纳；离线或大模型不可用时自动切换规则引擎兜底。回到首页即可直接体验。',
    action: 'auto',
  },
]
