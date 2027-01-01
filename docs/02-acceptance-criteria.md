# 02 — 验收标准 (`smart-fitness-coach`)

- **文档版本**：v1.12（实时摄像头预览/开始/暂停/合成录像与持久化复盘回放 + 一键直接下载 A4 专业级评估报告 PDF 版 + 上下文感知 AI 运动教练对话抽屉 + 运动科学实验室级 HUD：关节发力轨迹尾迹与 AR 幽灵标准参考线 + 复盘页「录像 × 时间轴」帧级联动、`0.5x` 慢放切片循环与同动作跨会话进步对比 + 按今日课表连贯开练沉浸式训练流与疲劳自适应组间休息，实时纠偏页内嵌今日课表直达入口并与实时纠偏工作台一体化融合）
- **对应需求基线**：`docs/01-requirements.md`（`FR-01` ~ `FR-19`、`NFR-01` ~ `NFR-07`）
- **验证方式标签约定**：
  - `[Unit]`：纯算法/状态机/引擎离线单元测试（前端 Vitest Node 环境、后端 Pytest 零 DB 零网络环境）
  - `[Integration]`：前后端 API 契约、数据库持久化、Mock LLM 故障注入与服务编排集成测试
  - `[Manual/Sandbox]`：基于内置演示沙盒角色与预录测试视频流在真实桌面浏览器中执行的端到端人工/半自动验收

---

## 1. 需求—验收追踪矩阵（Traceability Matrix）

| 需求编号 | 需求摘要 | 对应验收标准编号 | 验证方式覆盖 |
| :--- | :--- | :--- | :--- |
| `FR-01` | 演示沙盒角色切换与数据重置 | `AC-01-1`, `AC-01-2` | `[Integration]` |
| `FR-02` | 综合准备度 KPI 与 72h 交互式人体热力图（含恢复时间轴推演与课表预演） | `AC-02-1`, `AC-02-2`, `AC-02-3`, `AC-02-4`, `AC-02-5`, `AC-02-6` | `[Unit]`, `[Integration]`, `[Manual/Sandbox]` |
| `FR-03` | 快捷状态胶囊动态调优与规则降级编排（6 项胶囊与多选护栏） | `AC-03-1`, `AC-03-2`, `AC-03-3`, `AC-03-4` | `[Unit]`, `[Integration]` |
| `FR-04` | Diff 变更对比卡片、推理依据与一键采纳 | `AC-04-1`, `AC-04-2` | `[Integration]`, `[Manual/Sandbox]` |
| `FR-05` | 端侧 MediaPipe 推理、变色骨骼、扇形角度、源切换、演示播放控制与实时摄像头合成录像 | `AC-05-1`, `AC-05-2`, `AC-05-3`, `AC-05-4`, `AC-05-5`, `AC-05-6`, `AC-05-7` | `[Unit]`, `[Integration]`, `[Manual/Sandbox]` |
| `FR-06` | 6 类动作纯逻辑状态机注册表计数与错误检测、数值参数直接输入 | `AC-06-1` ~ `AC-06-7` | `[Unit]` |
| `FR-07` | Web Speech API 语音纠偏与抗抖动冷却 | `AC-07-1`, `AC-07-2` | `[Unit]`, `[Manual/Sandbox]` |
| `FR-08` | 离屏 Canvas 异常骨骼抓拍、可选 RPE 校准与会话归档 | `AC-08-1`, `AC-08-2`, `AC-08-3`, `AC-08-4` | `[Unit]`, `[Integration]`, `[Manual/Sandbox]` |
| `FR-09` | 单组诊断摘要、双指标时间轴与力竭拐点标红 | `AC-09-1`, `AC-09-2` | `[Unit]`, `[Manual/Sandbox]` |
| `FR-10` | 异常红点联动骨骼抓拍与角度偏差对照 | `AC-10-1`, `AC-10-2` | `[Manual/Sandbox]`, `[Integration]` |
| `FR-11` | 近 4 周实测 + 未来 2 周虚线预测与风险预警 | `AC-11-1`, `AC-11-2` | `[Unit]`, `[Manual/Sandbox]` |
| `FR-12` | 周训练课表与可展开智能调优审计日志 | `AC-12-1`, `AC-12-2` | `[Integration]`, `[Manual/Sandbox]` |
| `FR-13` | 个人画像档案、头像裁剪压缩与长期约束联动 | `AC-13-1`, `AC-13-2` | `[Unit]`, `[Integration]`, `[Manual/Sandbox]` |
| `FR-14` | 小红书攻略四阶段采集提纯与 7 天计划生成采纳 | `AC-14-1`, `AC-14-2`, `AC-14-3`, `AC-14-4`, `AC-14-5` | `[Unit]`, `[Integration]`, `[Manual/Sandbox]` |
| `FR-15` | 一键导出 A4 专业级运动生物力学评估报告 PDF（直接下载、零打印弹窗、离屏亮色高分图） | `AC-15-1`, `AC-15-2`, `AC-15-3` | `[Unit]`, `[Manual/Sandbox]` |
| `FR-16` | 上下文感知 AI 运动教练对话抽屉、自然语言课表安全重排与页内 Diff 采纳 | `AC-16-1`, `AC-16-2`, `AC-16-3`, `AC-16-4` | `[Unit]`, `[Integration]`, `[Manual/Sandbox]` |
| `FR-17` | 实验室级 HUD：关节发力轨迹尾迹与 AR 幽灵标准参考线 | `AC-17-1`, `AC-17-2`, `AC-17-3` | `[Unit]`, `[Manual/Sandbox]` |
| `FR-18` | 复盘页录像 × 时间轴双向帧级联动、慢放切片循环与同动作跨会话进步对比 | `AC-18-1`, `AC-18-2`, `AC-18-3` | `[Unit]`, `[Integration]`, `[Manual/Sandbox]` |
| `FR-19` | 按今日课表连贯开练、非视觉辅助动作引导、疲劳自适应组间休息与整课战报 | `AC-19-1`, `AC-19-2`, `AC-19-3` | `[Unit]`, `[Manual/Sandbox]` |
| `NFR-01` ~ `NFR-07` | 性能、降级 SLA、架构解耦、迁移、部署与双主题 | `AC-03-2`, `AC-14-3`, `AC-NFR-01` ~ `AC-NFR-06` | `[Unit]`, `[Integration]`, `[Manual/Sandbox]` |

---

## 2. 功能需求验收标准（`FR-01` ~ `FR-19`）

### `FR-01` 演示沙盒角色切换与数据重置

#### `AC-01-1` 双预设角色切换与上下文隔离 `[Integration]`
- **Given**：系统已初始化完成并加载 `normal_trainee`（正常训练者）与 `overtrained_alert`（连续过劳预警者）两套种子数据。
- **When**：依次以 `persona_key = normal_trainee` 和 `persona_key = overtrained_alert` 请求 Dashboard 概览、复盘列表及周期趋势接口，并在前端顶栏执行角色切换。
- **Then**：
  - `normal_trainee` 返回综合准备度严格落在 `[80, 90]` 区间，10 个肌群中红区（疲劳值 `≥ 70`）数量为 `0`，且历史复盘记录 `≥ 2` 条；
  - `overtrained_alert` 返回综合准备度 `≤ 45`，至少 `2` 个下肢/下背肌群疲劳值 `≥ 70`（`red`），且周期风险预警包含 `overtraining`；
  - 角色切换后全部 4 个页面展示数据 100% 归属当前选中角色，无另一角色数据残留。

#### `AC-01-2` 演示沙盒一键重置 `[Integration]`
- **Given**：当前激活角色为 `normal_trainee`，并已在演示过程中采纳 1 次课表调整且归档 1 次新训练会话（审计日志数量与会话总数均较初始态 `+1`）。
- **When**：调用当前角色的沙盒重置接口（或点击前端“重置演示数据”按钮）。
- **Then**：
  - 接口在 `≤ 1000 ms` 内返回 HTTP 200；
  - 新增的测试训练会话、课表变更与新增审计日志全部清除，综合准备度、10 肌群疲劳值与周课表 100% 还原至初始种子快照（差异项数量 = `0`）。

---

### `FR-02` 综合准备度 KPI 与近 72 小时交互式人体肌群疲劳热力图

#### `AC-02-1` 72 小时肌群疲劳指数衰减与三色边界判定 `[Unit]`
- **Given**：`backend/app/engines/` 肌群疲劳引擎在脱离数据库与 FastAPI 环境下运行，给定参考时间 `now` 及已知单次训练肌群负荷样本（分别距 `now` 为 `0h`、`24h`、`48h`、`72h`、`80h`）。
- **When**：调用疲劳计算纯函数处理上述负荷序列及边界疲劳值测试向量（`0`, `39`, `40`, `69`, `70`, `100`, `130` 溢出样本）。
- **Then**：
  - 残余疲劳值随时间严格单调递减，超过 72 小时的历史负荷不计入 72h 窗口，衰减结果与规格公式理论值误差 `≤ 0.01`；
  - 输出疲劳值严格钳位在 `[0, 100]`；
  - 色档映射边界准确率 **100%**：`0–39 -> green`、`40–69 -> amber`、`70–100 -> red`。

#### `AC-02-2` 前后视图 SVG 交互式热力图联动展示 `[Manual/Sandbox]`
- **Given**：在浏览器中打开 Dashboard 页面，分别在 `normal_trainee` 与 `overtrained_alert` 角色下完成渲染。
- **When**：核对前后双视图人体 SVG 中全部 10 个标准肌群区域，并依次悬停与点击 `quads`（股四头肌）、`chest`（胸大肌）、`lower_back`（下背）分区。
- **Then**：
  - 10 个肌群 SVG 分区填充色与后端 API 返回的 `level`（`green` / `amber` / `red`）100% 一致；
  - 悬停/点击任一肌群时，对应分区立即高亮，详情面板在 `≤ 100 ms` 内准确显示该肌群疲劳数值、预计恢复至绿区小时数及最近一次刺激来源，无文字截断或错位。

#### `AC-02-3` 3D 人体热力图布局数据、网格命名、材质映射与相机插值 `[Unit]`
- **Given**：在 Vitest 纯 Node 环境（零 DOM、零 WebGL、不导入 `three`）下加载 `frontend/src/components/heatmap3d/` 的纯数据与纯规则模块。
- **When**：校验 3D 程序化人体布局数据、网格命名解析函数、材质样式映射、红区呼吸强度与相机方位角插值函数。
- **Then**：
  - 3D 布局数据覆盖全部 10 个标准肌群（前视图肌群中心 `z > 0`、后视图肌群中心 `z < 0`、左右成对肌块对称）；
  - 网格名解析正确还原 `{ muscleKey, side }` 且非法名返回 `null`；
  - 三色/悬停/选中材质样式与 `getMuscleVisualTokens` 色值一致，opacity、scale 与 emissiveIntensity 按普通 < 悬停 < 选中单调递增；
  - 相机方位角插值始终走最短路径（含跨越 ±π）且最终收敛至目标角度。

#### `AC-02-4` 3D 人体热力图交互联动、WebGL 回退与上下文释放 `[Manual/Sandbox]`
- **Given**：在桌面浏览器中打开 Dashboard 页面，分别在 `normal_trainee` 与 `overtrained_alert` 角色下切换至 `3D` 视图。
- **When**：依次悬停、点击 `quads`、`chest`、`lower_back` 肌块；在禁用 WebGL（如 Chrome `--disable-webgl`）条件下再次切换到 `3D`；随后在 3D 视图下跳转其他页面。
- **Then**：
  - 两个角色下详情面板与 10 肌群快捷条与 3D 悬停/点击实时同步，选中肌群后相机自动平滑转至对应正/背面；
  - 禁用 WebGL 时自动回退至 2D SVG 视图并显示明确提示，零白屏；
  - 切换页面离开 Dashboard 后无 WebGL 上下文泄漏告警。

#### `AC-02-5` 72h 疲劳恢复时间轴推演与今日课表虚拟预演确定性 `[Unit]`
- **Given**：`backend/app/engines/fatigue.py` 纯 Python 推演引擎在零数据库、零网络、显式传入参考时间 `now` 条件下运行，输入已知历史负荷记录与当日有效课表动作列表（含计次动作、计时动作与拉伸类动作）。
- **When**：
  1. 分别以 `offset_hours = 0, 24, 48, 72`（`preview_today_plan = False`）执行时间轴推演；
  2. 以 `offset_hours = 0, preview_today_plan = True` 叠加今日课表虚拟负荷；
  3. 以 `offset_hours = 48, preview_today_plan = True` 执行“课表预演 + 48h 衰减”组合推演，并重复执行 2 次比对结果；
  4. 传入 `rest` 或 `completed` 状态课表且 `preview_today_plan = True`。
- **Then**：
  - 场景 1 中各受累肌群残余疲劳随 `offset_hours` 单调不增、综合准备度单调不降，`offset_hours = 0` 时所有 `fatigue_delta == 0.0` 且 `readiness_delta == 0.0`；
  - 场景 2 中 `preview_applied == True`，今日课表涉及的目标肌群（未在基线触顶 100 时）严格满足 `fatigue_delta > 0`，所有 `fatigue_delta` 保留 2 位小数、`readiness_delta` 保留 1 位小数；
  - 场景 3 中组合推演结果两次调用 100% 一致，且较 `offset_hours = 0, preview_today_plan = True` 呈现确定性指数衰减；
  - 场景 4 中 `preview_applied == False`，结果与不开启预演完全等价。

#### `AC-02-6` 推演接口契约校验、零写库副作用与 2D/3D 热力图沙盘联动 `[Integration]` & `[Manual/Sandbox]`
- **Given**：后端加载双预设角色种子数据，前端打开 Dashboard 页面。
- **When**：
  1. 向 `GET /api/v1/dashboard/fatigue-heatmap` 传入合法参数组合（`offset_hours=0/24/48/72`、`preview_today_plan=true/false`）及越界参数（`offset_hours=-1`、`offset_hours=73`），并比对推演前后的 `muscle_fatigue_logs`、`workout_plans`、`plan_revisions` 与 `training_sessions` 数据库表行数；
  2. 在当日课表状态为 `rest` 或 `completed` 时传入 `preview_today_plan=true`；
  3. 在浏览器中操作“72h 恢复推演与课表预演”滑块、快捷刻度按钮、`预演今日课表负荷` 开关与 `回到此刻` 按钮，并在 `2D` 与 `3D` 视图间切换，最后切换沙盒角色或重置演示数据。
- **Then**：
  - 合法参数返回 HTTP `200` 且完整包含 `offset_hours`、`preview_today_plan`、`preview_applied`、`simulated_readiness_score`、`simulated_readiness_level`、`simulated_readiness_label`、`readiness_delta` 及各肌群 `fatigue_delta`；越界 `offset_hours` 返回 HTTP `422`；
  - 休息日或已完成状态下 `preview_applied == False`；所有推演请求前后数据库 4 张核心表行数与审计日志数量变化严格为 `0`；
  - 浏览器中滑块防抖响应流畅、丢弃过期并发响应，推演态清晰显示准备度对照（如 `42.0 → 68.5 (+26.5)`）与选中肌群 `fatigue_delta` 徽章，2D/3D 热力图实时同步变色，切换角色或重置数据后自动复位至 `offset_hours = 0, preview_today_plan = false`。

---

### `FR-03` 快捷状态胶囊触发动态课表调优与确定性规则降级编排

#### `AC-03-1` 快捷状态胶囊确定性规则引擎与多选组合验证 `[Unit]`
- **Given**：`backend/app/engines/` 规则编排引擎输入包含深蹲、箭步蹲、俯卧撑、平板支撑的基准日课表（总耗时 35 分钟，基准容量 100%）以及测试肌群疲劳分布。
- **When**：分别传入单选约束 `["time_15min"]`、`["knee_discomfort"]`、`["poor_sleep"]` 及组合约束 `["time_15min", "knee_discomfort"]`。
- **Then**：
  - `time_15min` 场景：输出调整后课表的总预计时长 `≤ 15 min`；
  - `knee_discomfort` 场景：原课表中所有标记为高膝压动作（如深蹲、箭步蹲）被 **100%** 移除或替换为低膝压安全动作（如臀桥、核心/上肢动作）；
  - `poor_sleep` 场景：调整后总训练容量较基准课表下降落在 `[20%, 40%]` 区间内；
  - 组合约束场景：同时满足总时长 `≤ 15 min` 且高膝压动作数量 = `0`，且每项调整均输出非空的结构化推理依据标签。

#### `AC-03-2` 大模型故障注入与 3 秒内无感规则降级 `[Integration]`
- **Given**：系统配置测试用 Mock OpenAI 兼容上游端点，当前角色为 `normal_trainee`，用户触发“膝盖微痛”状态胶囊课表调优。
- **When**：依次向 Mock LLM 端点注入以下 4 类故障场景：
  1. 返回 HTTP `500 Internal Server Error`；
  2. 人为阻塞响应 `5000 ms`（超过 3 秒硬超时阈值）；
  3. 返回截断的非法 JSON 字符串（如 `{"plan": [invalid`）；
  4. 返回语法合法但缺少必填字段的非法 Schema JSON。
- **Then**：
  - 全部 4 类故障场景下，后端调优接口均在 **≤ 3.2 秒**（其中 LLM 截断 `≤ 3.0 秒`，规则降级计算 `≤ 150 ms`）内返回 HTTP `200`；
  - 响应体 100% 通过 Pydantic 契约校验，包含合法的 Diff 变更列表、合规的降级后课表、`orchestration_source == "rule_fallback"` 及非空 `fallback_reason`；
  - 前端正常渲染 Diff 对比卡片并显示“规则引擎兜底”提示标签，浏览器控制台未捕获异常数量 = `0`。

#### `AC-03-3` 安全护栏拦截 LLM 违规高负荷幻觉 `[Integration]`
- **Given**：当前角色切换为 `overtrained_alert`（`quads` 疲劳值 `≥ 70` 红区），Mock LLM 正常在 500 ms 内返回 HTTP 200，但其输出的 JSON 方案违规包含大重量/高容量深蹲。
- **When**：后端服务层接收该 Mock LLM 响应并执行确定性安全护栏后置校验。
- **Then**：
  - 安全护栏 **100%** 检出红区肌群禁忌冲突并拦截原始幻觉动作；
  - 最终返回给前端的调整方案中针对红区肌群的高负荷动作数量 = `0`，推理标签中明确包含红区保护与护栏修正依据。

#### `AC-03-4` 新增 3 项状态胶囊（肩部不适 / 下背僵硬 / 纯徒手）单选、极端多选组合与护栏拦截 `[Unit]` & `[Integration]`
- **Given**：`backend/app/engines/plan_rules.py` 与课表编排接口载入含 `squat`、`lunge`、`pushup`、`shoulder_press`、`bicep_curl`、`plank`、`band_row`、`wall_pushup` 的基准课表。
- **When**：
  1. 分别传入单选约束 `["shoulder_discomfort"]`、`["lower_back_tight"]`、`["no_equipment"]`；
  2. 传入极端多选组合（如 `["knee_discomfort", "shoulder_discomfort", "no_equipment"]` 以及全部 6 项约束叠加红区肌群）；
  3. 向后置安全护栏输入含高肩压、高下背负荷或需器械违规动作的 LLM 幻觉提案。
- **Then**：
  - `shoulder_discomfort` 场景：输出方案中 `shoulder_press`、`pushup`、`wall_pushup` 数量 = `0`，并包含 `[肩部不适保护]` 推理标签；
  - `lower_back_tight` 场景：输出方案中 `squat`、`lunge`、`plank` 数量 = `0`，并包含 `[下背僵硬保护]` 推理标签；
  - `no_equipment` 场景：输出方案中 `bicep_curl`、`shoulder_press`、`band_row` 数量 = `0`，并包含 `[纯徒手无器械]` 推理标签；
  - 极端多选组合场景：同时满足全部已选约束，返回动作数 `≥ 1`（绝不返回空课表），违规动作数 = `0`；
  - LLM 幻觉护栏场景：违规动作被 100% 拦截替换为合规安全动作并标记 `guardrail_triggered == True`。

---

### `FR-04` 课表变更 Diff 对比卡片、结构化推理依据与一键采纳

#### `AC-04-1` 采纳变更持久化与审计日志原子联动 `[Integration]`
- **Given**：当前角色为 `normal_trainee`，已通过“仅有 15 分钟”胶囊获取一份合法的课表调优 Diff 方案。
- **When**：调用采纳接口（或在前端点击“采纳此方案”），随后刷新 Dashboard 并查询当日课表与审计日志列表。
- **Then**：
  - 采纳接口返回 HTTP `200`/`201`；
  - 数据库中当日课表已更新为调整后的方案（页面强刷后展示一致，差异项 = `0`）；
  - 审计日志表恰好新增 `1` 条记录，完整保存 `before_plan`、`after_plan`、推理依据标签与 `orchestration_source`。

#### `AC-04-2` Diff 对比卡片视觉对照与放弃操作无副作用 `[Manual/Sandbox]`
- **Given**：在浏览器 Dashboard 视图中处于 `normal_trainee` 角色，记录当前当日课表内容与审计日志条数 `N`。
- **When**：依次点击“仅有 15 分钟”“膝盖微痛”“昨晚没睡好”胶囊预览 Diff 对比卡片，最后点击“放弃”。
- **Then**：
  - 每次点击均清晰展示“原计划 vs 调整后”逐项对比（移除项划线、新增/替换项高亮、组次/时长变化量化标明）及 `≥ 2` 个结构化推理依据标签；
  - 点击“放弃”后卡片收起，当日课表保持原样，且审计日志总数仍严格等于 `N`。

---

### `FR-05` 端侧姿态推理、语义化变色骨骼、动态角度扇形与多输入源切换

#### `AC-05-1` 浏览器端侧推理、变色骨骼与动态角度扇形渲染 `[Manual/Sandbox]`
- **Given**：打开浏览器开发者工具 Network 面板并进入 AI Trainer 页面，选择“预录测试视频流”并依次加载内置的深蹲与俯卧撑测试视频（若 `public/sandbox/` 未放置对应 MP4，则自动使用内置 30 FPS 标定演示流）。
- **When**：播放视频执行端侧姿态估计与实时 Overlay Canvas 渲染至少 15 秒（若内置标定演示流的单次有限剧本不足 15 秒并自动停在终点，可点击“重播”继续播放直至累计渲染 ≥ 15 秒）。
- **Then**：
  - Network 面板中除静态加载 MediaPipe 模型/WASM 资源外，向后端上传视频流或逐帧图像的请求数 = `0`；
  - 达标姿态帧骨骼渲染为荧光绿，触发预设错误帧时涉事肢段实时切换为珊瑚红；
  - 关键评测关节（按 `FR-05` 动作注册表配置，如深蹲膝/髋、俯卧撑肘/髋）旁持续绘制动态角度扇形弧及实时度数文本（单位 `°`），数值随肢体运动连续变化。

#### `AC-05-2` 实时摄像头与预录测试视频流无缝切换及资源释放 `[Manual/Sandbox]`
- **Given**：用户处于 AI Trainer 页面。
- **When**：在“预录测试视频流”与“实时摄像头”模式间来回切换 `≥ 3` 次（或在无摄像头权限环境下尝试切换至摄像头后再切回预录视频流）。
- **Then**：
  - 每次切换耗时 `≤ 1.5 秒`，切离摄像头模式后原 `MediaStreamTrack` 状态为 `ended`（摄像头指示灯熄灭，无媒体轨道泄漏）；
  - 切换后动作计数器、错误状态与 Canvas 叠加层干净重置，无画面残影或控制台报错；
  - 无摄像头或拒绝授权时，界面展示清晰引导提示并一键回退至预录测试视频流继续演示。

#### `AC-05-3` 演示暂停/继续的会话级冻结与有效时长口径 `[Unit]` & `[Manual/Sandbox]`
- **Given**：进入 AI Trainer 工作台并加载任一「沙盒预录视频流」（内置 30 FPS 标定演示流或真实 MP4）或上传本地视频，待完成至少 1 次有效动作且触发过至少 1 条纠偏提示与 1 张异常抓拍。
- **When**：点击控制条暂停按钮（或按空格键）保持暂停 `≥ 5` 秒，再点击继续（或按空格键）恢复播放至下一次动作完成。
- **Then**：
  - 暂停期间画面冻结、HUD 明确标注“已暂停”，推理循环停止（FPS 归零且无新增 MediaPipe 推理），正在播报的语音被立即取消，浮动纠偏提示条不自动消失，暂停期间不产生新提示、新抓拍或语音补播；
  - 暂停 `≥ 5` 秒前后，动作计数、当前相位、实时均分、已抓拍快照列表与“用时”显示完全一致（变化量 = `0`）；
  - 恢复后从暂停点无缝续播且不重置计数与状态机；下一次动作的单次耗时与离心耗时判定不含暂停区间（不因暂停误报 `PUSHUP_FAST_ECCENTRIC` 等时间类错误），均值 FPS 不被暂停时长稀释；
  - 纯 TS 播放时钟模块（`frontend/tests/vision/playbackClock.spec.ts`）在零 DOM 的 Vitest Node 环境下验证暂停冻结、恢复续走、播放到终点自动停与 `seek` 重置有效计时的确定性；归档请求的 `total_duration_ms` 等于有效播放/分析时长（不含暂停区间）。

#### `AC-05-4` 演示进度条、拖动定位重播与输入源自适应 `[Manual/Sandbox]`
- **Given**：AI Trainer 工作台分别加载「沙盒预录视频流」（内置标定演示流单次有限剧本时长按动作注册表 `sandboxScriptDurationMs` 定义，如深蹲 `5 × 2.4s = 12.0s`）与上传本地视频。
- **When**：观察控制条进度与时间显示，点击/拖动进度条跳转至任意位置，播放（或拖动）至 `100%` 结束后点击“重播”；随后切换至「实时摄像头流」并点击暂停分析。
- **Then**：
  - 可定位输入源下方常驻控制条展示 `当前时间 / 总时长`（`mm:ss`）与可拖动进度条，进度随播放连续更新；点击/拖动或键盘 `←` / `→` 定位后，从目标时间点重新开始本组分析（计数、阶段、提示、抓拍与有效计时清零）并按当前播放/暂停状态继续（播放结束后拖动则自动续播）；
  - 预录与上传视频均单次完整播放，不再无限循环；到达 `100%` 自动停在终点并显示“演示完成”，主按钮变为“重播”，点击后从 `00:00` 重新播放并重置本组分析，结束态下已累计的计数、评分与抓拍保留且仍可“结束本组并生成诊断”；
  - 切换至「实时摄像头流」后进度条隐藏并标注“实时流不可拖动”，未开始时仅保留「开始记录」按钮，开始后提供暂停记录/继续记录与结束记录按钮；暂停时冻结画面与分析且不释放摄像头轨道；
  - 切换动作、切换输入源或点击“重置本组”后自动退出暂停并从 `00:00` 播放；空格键在非输入控件聚焦时切换暂停/继续；全程控制台零报错。

#### `AC-05-5` 实时摄像头预览、开始清零与记录态约束 `[Unit]` & `[Manual/Sandbox]`
- **Given**：进入 AI Trainer 页面并切换至「实时摄像头流」，等待姿态分析运行并完成至少 1 次动作，观察计数环、异常抓拍区与「结束本组并生成诊断」按钮状态。
- **When**：在未点击「开始记录」前观察预览分析；随后点击「开始记录」，再点击「暂停记录」保持 `≥ 3` 秒后点击「继续记录」，待完成 1 次有效动作后点击「结束记录」。
- **Then**：
  - 预览阶段骨骼、角度扇形、相位与实时计数持续更新，但录像未启动、异常抓拍数量保持 `0`、「结束本组并生成诊断」按钮禁用且 `buildSessionCreatePayload()` 返回 `null`；
  - 点击「开始记录」后，开始前的临时计数、得分、用时、提示条与抓拍全部清零，页面进入“记录中”态并显示 REC 计时；点击「暂停记录」后画面、分析推理、计时与录像同步冻结且暂停区间不计入有效时长，恢复后计数与录像连续；
  - 纯 TS 记录状态机模块 `frontend/src/vision/cameraRecordingSession.ts` 在 Vitest 纯 Node 环境下验证 `preview → recording ⇄ paused → completed` 全部合法/非法迁移、只有 `completed` 允许归档、只有 `recording` 允许提交抓拍与录像帧。

#### `AC-05-6` 实时摄像头合成画面录像与不支持降级 `[Unit]` & `[Manual/Sandbox]`
- **Given**：在支持 `MediaRecorder` 与 `canvas.captureStream` 的桌面浏览器中授权摄像头并完成一组含标准与代偿动作的记录；另准备禁用 `MediaRecorder` 的降级验证环境。
- **When**：点击「开始记录」并完成若干动作后点击「结束记录」，观察页内录像回放。
- **Then**：
  - 结束记录后页面展示可播放的本地录像，画面同时包含摄像头视频、语义化变色骨骼与关节角度扇形/度数标注；录像时长约等于有效记录时长（不含暂停区间）；
  - 暂停期间 `MediaRecorder` 处于 `paused` 状态且不产生新视频数据；点击「重新录制」或切换源后旧 `ObjectURL` 被回收且录制器停止；
  - 当浏览器不支持录像能力时，界面明确提示“仅记录动作指标与抓拍”，开始/暂停/结束/归档流程仍可完整走通且无未捕获异常。

#### `AC-05-7` 训练录像上传持久化、限额校验与复盘页回放 `[Integration]` & `[Manual/Sandbox]`
- **Given**：已通过 `POST /api/v1/sessions` 创建一条实时摄像头会话（`input_source = camera`），且后端录像存储目录可写。
- **When**：以原始二进制 `Content-Type: video/webm`（或 `video/mp4`）上传录像并携带 `duration_ms`，随后请求复盘详情与录像流接口；再尝试上传非法 MIME、空体、越界时长、超大文件以及跨角色访问；最后触发沙盒重置。
- **Then**：
  - 上传返回 HTTP 200，`SessionReviewDetail` 中 `has_recording = true` 且 `recording_mime_type`、`recording_size_bytes`、`recording_duration_ms` 与上传内容一致；`GET /api/v1/sessions/{session_id}/recording` 返回与上传字节完全一致的内容及对应 `Content-Type`；
  - 非法 MIME / 空体 / `duration_ms` 越界返回 HTTP 422 `VALIDATION_ERROR`，超过 `64 MiB` 返回 HTTP 413 `RECORDING_LIMIT_EXCEEDED`，跨角色或不存在会话返回 HTTP 404；
  - 前端归档流程在创建会话后自动上传本地录像；上传失败时保留已归档会话并支持一键重试上传；Session Review 页面对 `has_recording = true` 的会话渲染 `<video>` 回放并展示时长/体积，无录像会话不渲染回放区；
  - 沙盒重置后原会话及其持久化录像文件被清理，存储目录无孤儿文件残留。

---

### `FR-06` 6 类核心动作纯逻辑状态机计数与实时错误检测

#### `AC-06-1` 深蹲合成关键点序列状态机计数与错误检出精度 `[Unit]`
- **Given**：在 Vitest 纯 Node 环境下（零 DOM、零浏览器 API）加载 `frontend/src/vision/` 深蹲状态机模块，构造一组确定性合成 33 关键点帧序列（30 FPS 时间戳），严格包含：
  - `5` 次标准深蹲（最小膝角 `85°–92°`、躯干倾角 `20°–30°`、膝踝间距比 `≥ 0.92`）；
  - `1` 次下蹲深度不足深蹲（波谷最小膝角 `120°`）；
  - `1` 次弓背/躯干过度前倾深蹲（下降/波谷阶段躯干倾角 `55°`）；
  - `1` 次膝盖内扣深蹲（正面视角，波谷双膝/双踝水平间距比 `0.65`）；
  - `1` 段持续 2 秒的站立轻微抖动噪声帧（膝角在 `168°–178°` 间随机抖动）。
- **When**：按时间顺序逐帧向深蹲状态机输入该合成关键点序列。
- **Then**：
  - 状态机识别的总动作完成次数严格等于预期值（计数误差 = **0**），站立抖动噪声段误计数 = **0**；
  - 预设的 `SQUAT_INSUFFICIENT_DEPTH`、`SQUAT_EXCESSIVE_LEAN`、`SQUAT_KNEE_VALGUS` 3 类错误事件检出率均为 **100%**；
  - 5 次标准深蹲的错误误报次数 = **0**（误报率 **0%**），且单次得分均 `≥ 85` 分，异常次得分显著低于标准次。

#### `AC-06-2` 俯卧撑合成关键点序列状态机计数与错误检出精度 `[Unit]`
- **Given**：在 Vitest 纯 Node 环境下加载 `frontend/src/vision/` 俯卧撑状态机模块，构造确定性合成关键点帧序列，严格包含：
  - `5` 次标准俯卧撑（最小肘角 `75°–88°`、身体直线角 `172°–179°`、离心耗时 `900 ms`）；
  - `1` 次下放深度不足俯卧撑（波谷最小肘角 `118°`）；
  - `1` 次塌腰/翘臀失稳俯卧撑（肩-髋-踝夹角 `145°`）；
  - `1` 次离心下放过快俯卧撑（从开始下降到波谷耗时 `250 ms`）。
- **When**：逐帧向俯卧撑状态机输入该合成序列。
- **Then**：
  - 总动作完成计数误差 = **0**；
  - 预设的 `PUSHUP_INSUFFICIENT_DEPTH`、`PUSHUP_HIP_SAG_OR_PIKE`、`PUSHUP_FAST_ECCENTRIC` 3 类错误事件检出率均为 **100%**；
  - 5 次标准俯卧撑的错误误报次数 = **0**（误报率 **0%**）。

#### `AC-06-3` 哑铃弯举（`bicep_curl`）状态机计数与错误检出精度 `[Unit]`
- **Given**：在 Vitest 纯 Node 环境下经 `exerciseRegistry` 加载 `bicep_curl` 状态机，构造确定性 33 关键点帧序列，包含 `5` 次标准弯举（最小肘角 `38°–48°`、上臂偏移角 `≤ 15°`、躯干倾角 `≤ 10°`）、`1` 段垂臂微抖动噪声（肘角 `160°–175°`）、`1` 次上举幅度不足（最小肘角 `82°`）与 `1` 次肘部前移/晃动借力（连续 6 帧上臂偏移角 `42°`）。
- **When**：逐帧向 `bicep_curl` 状态机输入该合成序列。
- **Then**：
  - 总动作计数严格为 `7`（计数误差 = **0**），垂臂抖动误计数 = **0**；
  - `BICEP_CURL_INSUFFICIENT_RANGE` 与 `BICEP_CURL_ELBOW_SWING` 检出率均为 **100%**；
  - 5 次标准弯举误报率 = **0%** 且得分均 `≥ 85` 分。

#### `AC-06-4` 过头推举（`shoulder_press`）状态机计数与错误检出精度 `[Unit]`
- **Given**：在 Vitest 纯 Node 环境下经 `exerciseRegistry` 加载 `shoulder_press` 状态机，构造合成序列，包含 `5` 次标准推举（顶峰最大肘角 `168°–176°`、躯干倾角 `≤ 10°`）、`1` 段架位微抖动（肘角 `78°–96°`）、`1` 次顶部未推直（顶峰最大肘角 `142°`）与 `1` 次躯干过度后仰/侧倾（连续 6 帧躯干倾角 `32°`）。
- **When**：逐帧向 `shoulder_press` 状态机输入该合成序列。
- **Then**：
  - 总动作计数严格为 `7`（计数误差 = **0**），架位抖动误计数 = **0**；
  - `SHOULDER_PRESS_INCOMPLETE_LOCKOUT` 与 `SHOULDER_PRESS_TRUNK_LEAN` 检出率均为 **100%**；
  - 5 次标准推举误报率 = **0%** 且得分均 `≥ 85` 分。

#### `AC-06-5` 弓箭步蹲（`lunge`）状态机计数与错误检出精度 `[Unit]`
- **Given**：在 Vitest 纯 Node 环境下经 `exerciseRegistry` 加载 `lunge` 状态机，构造合成序列，包含 `5` 次标准弓箭步蹲（前侧最小膝角 `86°–94°`、躯干倾角 `≤ 16°`）、`1` 段站立微抖动（膝角 `164°–176°`）、`1` 次下蹲深度不足（最小膝角 `122°`）与 `1` 次躯干过度前倾（连续 6 帧躯干倾角 `42°`）。
- **When**：逐帧向 `lunge` 状态机输入该合成序列。
- **Then**：
  - 总动作计数严格为 `7`（计数误差 = **0**），站立抖动误计数 = **0**；
  - `LUNGE_INSUFFICIENT_DEPTH` 与 `LUNGE_EXCESSIVE_LEAN` 检出率均为 **100%**；
  - 5 次标准弓箭步蹲误报率 = **0%** 且得分均 `≥ 85` 分。

#### `AC-06-6` 仰卧臀桥（`glute_bridge`）状态机计数与错误检出精度 `[Unit]`
- **Given**：在 Vitest 纯 Node 环境下经 `exerciseRegistry` 加载 `glute_bridge` 状态机，构造合成序列，包含 `5` 次标准臀桥（顶峰最大髋角 `170°–178°`、下放复位角 `≤ 124°`）、`1` 段仰卧微抖动（髋角 `114°–126°`）、`1` 次顶峰髋部未充分伸直（最大髋角 `152°`）与 `1` 次下放未复位（顶峰 `174°` 后仅回落至 `144°` 即提前反弹进入下一次标准臀桥）。
- **When**：逐帧向 `glute_bridge` 状态机输入该合成序列。
- **Then**：
  - 总动作计数误差 = **0**，仰卧抖动误计数 = **0**；
  - `GLUTE_BRIDGE_INCOMPLETE_EXTENSION` 与 `GLUTE_BRIDGE_INCOMPLETE_RESET` 检出率均为 **100%**；
  - 标准臀桥误报率 = **0%** 且得分均 `≥ 85` 分。

#### `AC-06-7` 数值参数支持直接输入与合法性边界校验 `[Unit]`
- **Given**：在 Vitest 纯 Node 环境下加载通用数字步进组件逻辑（`NumericStepperInput` 对应的纯 TS 控制器 `numericStepper.ts`），分别以整数配置（`min = 1, max = 30, step = 1`）与小数配置（`min = 0.5, max = 50, step = 0.5`）初始化实例。
- **When**：
  1. 编辑过程中将输入暂时清空为 `""`，随后直接键入合法数值并触发 `blur` / `Enter`；
  2. 将输入清空为 `""` 或填入非法文本（如 `"abc"`、`"1.2.3"`），触发 `blur` / `Enter`；
  3. 输入带非数字单位的数值（如 `"15次"`、`"22.5kg"`）以及越界值（低于 `min` 或高于 `max`）并触发提交；
  4. 点击 `- / +` 按钮（或触发上下方向键）按步长连续增减直至触及 `min` / `max` 边界。
- **Then**：
  - 编辑过程中 `draftText` 原样保留 `""`，不强制回填默认值或 `0`；
  - 合法数字按步长精度（整数/小数）准确提交并同步更新绑定值；
  - 空值或非法文本在 `blur` / `Enter` 时 100% 回退至修改前的合法值，不触发错误值变更；
  - 带非数字后缀文本正确过滤后解析，越界值自动钳制至 `[min, max]`；
  - `- / +` 按钮严格按 `step` 增减，到达 `min` 时减号禁用、到达 `max` 时加号禁用；组件模板绑定 `inputmode`、隐藏原生微调小箭头并具备深色/浅色双主题边框、焦点高亮与高对比度样式。

---

### `FR-07` Web Speech API 实时语音纠偏与抗抖动冷却机制

#### `AC-07-1` 语音播报防抖冷却与静音/无 API 降级 `[Unit]`
- **Given**：在 Vitest 中实例化语音纠偏冷却控制器（冷却阈值配置为 `4000 ms`），并注入可控时间戳与 Mock 播报执行器。
- **When**：
  1. 在 `t = 0 ms, 500 ms, 1200 ms, 2500 ms, 3900 ms` 连续触发 5 次同类错误 `SQUAT_EXCESSIVE_LEAN`，随后在 `t = 4100 ms` 触发第 6 次；
  2. 分别设置 `muted = true` 与 `speechSynthesis = undefined` 后再次触发错误事件。
- **Then**：
  - 场景 1 中，`[0, 3900] ms` 内仅放行 `t = 0 ms` 处的 **1** 次播报（其余 4 次被冷却抑制），`t = 4100 ms` 处的第 6 次正常放行（总放行次数 = `2`）；
  - 场景 2 中，不抛出任何异常，语音执行器调用次数 = `0`，同时文本 Toast 回调 100% 收到对应纠偏文案。

#### `AC-07-2` 语音实时纠偏体验与静音切换 `[Manual/Sandbox]`
- **Given**：在桌面浏览器打开 AI Trainer，选择含错姿的预录测试视频流，开启语音开关。
- **When**：播放含连续错误的测试片段 20 秒，并在播放中途点击静音开关。
- **Then**：
  - 首次触发错误后 `≤ 500 ms` 内开始播报清晰中文纠偏语音，同类错误间隔 `≥ 4 秒`，无播报队列积压或重叠杂音；
  - 点击静音按钮后立即停止当前语音且后续不再发声，屏幕 Toast 纠偏文案持续正常显示。

---

### `FR-08` 离屏 Canvas 异常帧骨骼叠加自动抓拍与训练会话归档

#### `AC-08-1` 会话归档持久化与肌群疲劳增量联动 `[Integration]`
- **Given**：当前角色为 `normal_trainee`，先查询并记录归档前 `quads`（股四头肌）与 `glutes`（臀大肌）的 72h 疲劳值 `F_before`。
- **When**：向后端训练会话归档接口提交 1 组包含 `10` 次深蹲明细及 `3` 张 Base64 压缩异常抓拍图（每张解码后 `≤ 150 KB`）的合法请求体。
- **Then**：
  - 归档接口返回 HTTP `201` 及新建 `session_id`；
  - 通过 `session_id` 查询复盘详情接口，100% 完整读回全部 `10` 条 rep 明细与 `3` 张抓拍图，单组评分与力竭拐点字段非空且合规；
  - 重新查询 Dashboard 72h 肌群热力图接口，`quads` 与 `glutes` 的疲劳值 `F_after` 严格大于 `F_before`（增量 `> 0` 且总值 `≤ 100`）。

#### `AC-08-2` 离屏抓拍合成与结束训练自动跳转复盘 `[Manual/Sandbox]`
- **Given**：在 AI Trainer 页面加载含预设错误的深蹲预录测试视频流。
- **When**：运行完成至少 `3` 次动作（包含至少 `1` 次触发错误并自动截获离屏快照）后，点击“结束本组并生成诊断报告”。
- **Then**：
  - 单组捕获并提交的快照数量满足 `1 ≤ count ≤ 5`，且每张图像均同时清晰包含原视频人物帧、珊瑚红/荧光绿骨骼叠加线及关节角度标注，单张体积 `≤ 150 KB`；
  - 提交成功后前端自动跳转至 Session Review 页面并直接加载该新建会话的完整报告。

#### `AC-08-3` 练后 RPE 主观负荷校准纯算法与高 RPE 低分恢复建议 `[Unit]`
- **Given**：`backend/app/engines/session_diagnosis.py` 纯引擎在零数据库、零网络环境下运行。
- **When**：
  1. 分别以 `rpe_score = None / 1 / 6 / 10` 调用主观负荷校准纯函数与肌群疲劳增量计算；
  2. 以 `rpe_score = 9` 且 `overall_score < 80` 调用单组诊断函数，并与 `rpe_score = 9, overall_score >= 80` 或 `rpe_score = 6` 对照。
- **Then**：
  - 校准系数精确返回：`None -> 1.00`、`1 -> 0.70`、`6 -> 1.00`、`10 -> 1.24`；
  - 同动作同次数同质量分下，RPE 10 产生的 `initial_fatigue_delta` 精确等于 RPE 6 的 `1.24` 倍，RPE 1 精确等于 `0.70` 倍；
  - `rpe_score >= 9` 且 `overall_score < 80` 时，`next_set_advice` 确定性追加恢复提示（建议延长组间休息或降低下一组负荷）；未同时满足两条件时不误触发该恢复提示。

#### `AC-08-4` RPE 归档热力图闭环校验与越界 422 拦截 `[Integration]` & `[Manual/Sandbox]`
- **Given**：后端完成含 `rpe_score` 字段的 Alembic 迁移与双角色种子初始化。
- **When**：
  1. 在相同动作、相同次数与相同动作质量分条件下，分别重置沙盒后通过 `POST /api/v1/sessions` 提交 `rpe_score = 10` 与 `rpe_score = 2` 的训练会话，随后查询 `GET /api/v1/dashboard/fatigue-heatmap`、`GET /api/v1/sessions` 与 `GET /api/v1/sessions/{session_id}`；
  2. 向 `POST /api/v1/sessions` 提交越界 `rpe_score = 0` 与 `rpe_score = 11`；
  3. 在 AI Trainer 结束归档区操作复用 `NumericStepperInput` 的 RPE 控件并跳转至 Session Review。
- **Then**：
  - `rpe_score = 10` 组在 Dashboard 72h 热力图上的目标肌群疲劳增量严格大于 `rpe_score = 2` 组；
  - `GET /api/v1/sessions` 与 `GET /api/v1/sessions/{session_id}` 均准确返回 `rpe_score` 与 `rpe_calibration_factor`（未填时返回 `null` 与 `1.00`）；
  - `rpe_score = 0` 与 `rpe_score = 11` 均被 Pydantic 拦截并返回 HTTP `422`；
  - Session Review 顶部 KPI 区域准确展示 `RPE X · 疲劳校准 ×Y.YY`（未记录时显示 `未记录 (×1.00)`）。

---

### `FR-09` 单组综合诊断摘要、ECharts 逐次双指标时间轴与力竭拐点自动标红

#### `AC-09-1` 力竭拐点检测纯算法准确性 `[Unit]`
- **Given**：在 Pytest（或 Vitest，与实现归属一致）中加载力竭拐点检测纯函数，准备 3 组确定性 rep 序列：
  - 序列 A（全程稳定）：10 次动作得分均在 `[86, 92]`、耗时均在 `[2.0s, 2.3s]`；
  - 序列 B（连续掉分触发）：前 3 次得分均值 `90` / 耗时 `2.0s`，第 `6`、`7`、`8` 次得分依次为 `72`、`66`、`60`（较基准连续下降 `≥ 15` 分）；
  - 序列 C（耗时激增且低分触发）：前 3 次得分均值 `88` / 耗时 `2.0s`，第 `5` 次耗时 `2.8s`（延长 `+40% ≥ 35%`）且得分 `70`（`< 75`）。
- **When**：分别将序列 A、B、C 输入力竭拐点检测纯函数。
- **Then**：
  - 序列 A 返回 `inflection_rep_index = null`（无误报）；
  - 序列 B 精确返回 `inflection_rep_index = 6`（误差 = `0`）；
  - 序列 C 精确返回 `inflection_rep_index = 5`（误差 = `0`）。

#### `AC-09-2` 双指标时间轴渲染与力竭拐点标红呈现 `[Manual/Sandbox]`
- **Given**：在浏览器打开 Session Review 页面，分别加载 1 条存在力竭拐点的会话（如 `overtrained_alert` 种子复盘）与 1 条全程稳定的会话。
- **When**：观察顶部诊断摘要卡片与 ECharts 逐次动作双指标时间轴图表。
- **Then**：
  - 顶部单组综合评分、有效次数、总耗时、错误统计及短板摘要与后端 API 返回数据 100% 吻合；
  - ECharts 正确绘制双纵轴（左轴质量分 `0–100`，右轴耗时秒），数据点数量与有效次数严格一致；
  - 存在拐点的会话在对应 `Rep #k` 处以珊瑚红色高亮标记与标注线标出“力竭拐点”；无拐点会话明确显示“全程动作稳定，未出现明显力竭拐点”。

---

### `FR-10` 异常红点联动骨骼抓拍快照与角度偏差对照诊断

#### `AC-10-1` 异常红点点击联动快照与历史会话切换 `[Manual/Sandbox]`
- **Given**：在 Session Review 页面打开包含至少 `2` 个不同异常 rep（均附带离屏骨骼抓拍）的复盘会话。
- **When**：在 ECharts 时间轴中依次点击第 1 个与第 2 个异常红点，随后通过历史会话选择器切换至另一条复盘记录。
- **Then**：
  - 每次点击异常红点后，诊断联动面板在 `≤ 200 ms` 内准确切换为对应 `rep_index` 的骨骼叠加抓拍图、错误标签及“实测角度 vs 标准区间 vs 偏差值”量化对照条目；
  - 切换历史会话后，图表、摘要与抓拍面板全部同步刷新为新会话数据，无前一条会话图像或数值残留。

#### `AC-10-2` 复盘详情 API 快照结构与无图异常 rep 降级健壮性 `[Integration]`
- **Given**：数据库中存在包含带抓拍异常 rep 与不带抓拍（超过 5 张上限）异常 rep 的训练会话。
- **When**：请求该会话的复盘详情 API，并在前端点击两种异常 rep 数据点。
- **Then**：
  - 带抓拍 rep 均返回可正常加载的图像资源及完整结构化角度偏差对象（含 `joint_name`、`measured_deg`、`target_range`、`delta_deg`）；
  - 不带抓拍图的异常 rep 仍返回完整角度偏差数据，前端优雅展示占位提示与角度偏差数值对照，无破图报错或组件崩溃。

---

### `FR-11` 近 4 周实测与未来 2 周虚线预测双轨趋势看板及风险预警

#### `AC-11-1` 周期趋势外推确定性与平台期/过劳风险预警算法 `[Unit]`
- **Given**：`backend/app/engines/` 周期趋势与风险引擎在无 DB/无网络下运行，构造 3 组近 4 周测试输入数据：
  - 数据集 1（健康渐进）：负荷每周稳步递增 `+6%`，质量分 `84 -> 87`，`ACWR = 1.10`，准备度均值 `82`；
  - 数据集 2（平台期）：最近连续 2 周负荷与质量分环比变化均在 `±2.5%` 内（落在 `±3%` 区间）；
  - 数据集 3（过劳风险）：`ACWR = 1.48`（`> 1.35`），或最近连续 3 天准备度 `< 50` 且近 2 周质量分下滑 `10` 分（`≥ 8` 分）。
- **When**：分别将上述 3 组数据集输入引擎，并对数据集 1 连续执行 2 次调用对比输出。
- **Then**：
  - 输出均包含恰好 `4` 个历史实测周点与 `2` 个未来预测周点；相同输入连续执行 2 次输出 100% 字节级一致（零随机性）；
  - 数据集 1 触发预警数量 = `0`（误报率 **0%**）；
  - 数据集 2 **100%** 触发 `plateau` 平台期预警；
  - 数据集 3 **100%** 触发 `overtraining` 过劳风险预警。

#### `AC-11-2` 双轨实虚线看板与双角色预警切换呈现 `[Manual/Sandbox]`
- **Given**：打开 Analytics & Plan 页面。
- **When**：先在 `overtrained_alert` 角色下查看 6 周趋势图与预警区，再通过全局顶栏切换至 `normal_trainee` 角色。
- **Then**：
  - ECharts 图表左侧 4 周渲染为连续实线，右侧 2 周渲染为清晰虚线，并存在明确的“实测 / 预测”图例与分界标识；
  - `overtrained_alert` 角色下页面顶部展示醒目的珊瑚红色过劳风险预警横幅与减载建议；切换至 `normal_trainee` 后，过劳预警横幅消失，双轨趋势曲线同步切换。

---

### `FR-12` 周训练课表视图与可展开智能调优审计日志

#### `AC-12-1` 周课表同步与审计日志倒序追溯完整性 `[Integration]`
- **Given**：当前角色为 `normal_trainee`，在 Dashboard 通过状态胶囊触发并采纳 `1` 次课表调整。
- **When**：请求 Analytics & Plan 的周课表接口与审计日志列表接口。
- **Then**：
  - 周课表接口返回完整 7 天结构（周一至周日），当日条目反映刚采纳后的最新动作与时长，并带“已智能调优”状态标识；
  - 审计日志按时间戳严格降序返回，列表第 1 条即为本次调优记录，完整包含触发约束、决策来源（`llm` 或 `rule_fallback`）、`before_plan`、`after_plan`、推理依据标签与当时生理上下文快照。

#### `AC-12-2` 周课表一键开练跳转与审计日志展开交互 `[Manual/Sandbox]`
- **Given**：在浏览器打开 Analytics & Plan 页面，当前角色存在至少 `2` 条历史智能调优审计日志。
- **When**：
  1. 点击审计日志列表中任意条目执行展开与收起操作；
  2. 点击周课表“今日待练”卡片中的快捷开练按钮。
- **Then**：
  - 展开审计日志后完整显示调整前/后 Diff 快照、当时综合准备度、红区肌群及推理依据标签，再次点击可平滑收起，页面无布局溢出；
  - 点击快捷开练按钮后正确路由跳转至 AI Trainer 页面并预选对应训练动作。

---

### `FR-13` 个人画像档案与头像管理

#### `AC-13-1` 个人画像 CRUD、BMI 与长期约束派生、头像上限校验及沙盒隔离 `[Unit]` & `[Integration]`
- **Given**：后端完成含个人画像字段的 Alembic 迁移与双角色种子初始化；纯引擎 `backend/app/engines/weekly_planner.py` 在零 DB 零网络环境下就绪。
- **When**：
  1. 调用纯引擎计算 `height_cm = 175, weight_kg = 70` 的 BMI，并对 `chronic_injuries = ["knee", "lower_back"]`、`available_equipment = ["bodyweight"]` 派生长期保护约束；
  2. 分别对 `normal_trainee` 与 `overtrained_alert` 调用 `GET /api/v1/profile` 与 `PUT /api/v1/profile`（更新头像、身高体重、每周天数、伤病部位与自定义目标），随后切换角色核验隔离性，再触发 `POST /api/v1/sandbox/reset`；
  3. 向 `PUT /api/v1/profile` 提交非法头像（非允许 MIME/预设前缀或解码后超过 `150 KB`）及越界参数（如 `age = 10`、`weekly_training_days = 8`）；
  4. 为 `normal_trainee` 在画像中配置 `chronic_injuries = ["knee"]` 后，直接调用 Dashboard 的 `POST /api/v1/plans/adapt`（传入 `constraints = ["time_15min"]`，不额外勾选膝盖胶囊）。
- **Then**：
  - 场景 1：精确返回 `bmi = 22.9`（区间标签 `正常`），派生长期约束集合严格等于 `["knee_discomfort", "lower_back_tight", "no_equipment"]`；
  - 场景 2：双角色画像与头像完全隔离互不串扰；`PUT /api/v1/profile` 持久化生效；执行沙盒重置后画像字段与头像 100% 还原至初始种子快照；
  - 场景 3：越界参数与超限头像均被拦截并返回 HTTP `422`（`error.code == "VALIDATION_ERROR"`）；
  - 场景 4：Dashboard 当日微调自动继承画像长期保护，输出方案中高膝压动作数 = `0`。

#### `AC-13-2` 「画像与计划」页面头像上传压缩、预设切换与顶栏联动 `[Manual/Sandbox]`
- **Given**：在桌面浏览器进入 `/plan`（画像与计划）整合页。
- **When**：
  1. 依次点击切换 2 款内置运动风 SVG 预设头像并点击保存；
  2. 上传一张体积 `> 500 KB` 的本地 PNG/JPG 照片作为头像并保存；
  3. 修改身高/体重（通过 `NumericStepperInput` 直接键入）与慢性伤病选项后刷新页面并切换沙盒角色。
- **Then**：
  - 预设头像切换即时生效且顶栏 `TopSandboxBar` 同步显示对应头像；
  - 上传大图时前端离屏 Canvas 自动居中裁方并压缩至 `≤ 120 KB`（`≤ 150 KB` 硬上限），保存返回 HTTP `200` 且刷新后稳定展示；
  - BMI 数值随身高/体重提交即时重算，底部清晰展示当前自动生效的长期保护约束标签。

---

### `FR-14` 小红书健身攻略四阶段采集提纯与 7 天训练计划生成采纳

#### `AC-14-1` SSR 纯 HTML 解析、登录墙识别、口语动作对齐与确定性周计划引擎 `[Unit]`
- **Given**：`backend/app/engines/weekly_planner.py` 在零数据库、零网络、显式传入 `now` 环境下运行。
- **When**：
  1. 分别向 `extract_ssr_note_from_html` 传入含 `window.__INITIAL_STATE__` 的合法公开笔记 HTML、仅含 `<meta name="description">` 的 HTML 以及模拟小红书登录墙/滑块验证页 HTML；
  2. 向口语动作对齐函数传入典型小红书口语动作列表（如 `"徒手深蹲"`、`"标准俯卧撑"`、`"哑铃二头弯举"`、`"箭步蹲"`、`"平板支撑"`、`"未知网红器械动作"`）；
  3. 给定含 `chronic_injuries = ["shoulder"]`、`available_equipment = ["bodyweight"]`、`weekly_training_days = 4` 的用户画像，以及 `quads` 红区（`82` 分）的 72h 疲劳快照，叠加本周已有 `2` 天状态为 `completed` 的既有周课表，分别运行确定性 7 天计划生成与 LLM 违规周草案后置护栏校验。
- **Then**：
  - 场景 1：合法 SSR/Meta HTML 100% 提取出非空标题与正文；登录墙/验证页 100% 识别为 `access_restricted` 且返回空正文（绝不伪造内容）；
  - 场景 2：受支持口语动作 100% 精准映射为对应标准 `PlanExerciseCode` 并补齐 `vision_supported` 与目标肌群元数据；未匹配动作优雅降级映射或记录在未对齐提示中，不抛出异常；
  - 场景 3：输出严格为 7 天结构，其中原 2 个 `completed` 历史天动作与时长 **100% 原样保留**（`day_action == "preserved_completed"`）；其余待练日严格满足训练日数量目标、高肩压与需器械动作数 = `0`、今日红区肌群高负荷动作数 = `0`，且重复调用两次输出 100% 字节级一致。

#### `AC-14-2` 在线检索/SSR 登录墙降级、用户粘贴正文与 LLM 故障注入 `[Integration]`
- **Given**：后端配置 Mock 搜索端点、Mock SSR 页面端点与 Mock LLM 端点，当前角色为 `normal_trainee`。
- **When**：依次执行以下 4 类场景请求 `POST /api/v1/plans/generate-weekly`：
  1. Mock 搜索正常返回公开 URL 且 Mock SSR 返回合法笔记 HTML，Mock LLM 正常返回合法 7 天 JSON；
  2. Mock SSR 返回 HTTP `403`/登录墙验证页，同时搜索返回了摘要片段；
  3. 未配置 `SEARCH_API_KEY`（`SEARCH_PROVIDER = none`），且用户提交 1 段手动粘贴的小红书笔记正文；
  4. 未配置 `SEARCH_API_KEY` 且无粘贴文本，同时 Mock LLM 注入超时（`> 8.0s`）或非法 JSON。
- **Then**：
  - 全部 4 类场景均返回 **HTTP 200** 且响应严格通过 OpenAPI v1.3.0 Schema 校验，包含完整 4 阶段 `pipeline_stages`、`source_guides`、`extracted_insights`、`after_week` 与 `day_diffs`；
  - 场景 1 中 `source_guides` 包含 `source_type == "xhs_ssr_live"` 且 `orchestration_source == "llm"`；
  - 场景 2 中受限链接自动回退为 `source_type == "search_snippet"`（绝不报错或重试绕过验证）；
  - 场景 3 中 `source_guides` 包含 `source_type == "user_pasted"`；
  - 场景 4 中自动切换 `source_type == "curated_fallback"` 与 `orchestration_source == "rule_fallback"`，非空 `fallback_reason`，前端零报错。

#### `AC-14-3` 整周计划草案采纳（保留 `completed` 天 + 审计日志联动）与放弃零副作用 `[Integration]`
- **Given**：当前角色 `normal_trainee` 本周课表包含若干 `completed` 历史天与 `scheduled_today / upcoming / rest` 日，记录采纳前已完成天数据与审计日志条数 `N`。
- **When**：
  1. 生成 1 份整周计划草案 `proposal_id`，先调用 `POST /api/v1/plans/weekly-proposals/{proposal_id}/discard`；
  2. 重新生成 1 份整周草案 `proposal_id_2`，调用 `POST /api/v1/plans/weekly-proposals/{proposal_id_2}/adopt`；
  3. 尝试对已采纳的 `proposal_id_2` 再次调用 `adopt`。
- **Then**：
  - 场景 1：放弃返回 HTTP `200`，数据库 `workout_plans` 与审计日志条数 `N` 严格零变化；
  - 场景 2：采纳返回 HTTP `200`，查询 `GET /api/v1/plans/weekly` 确认原 `completed` 历史天 **0 改动**，其余日已更新为草案计划；查询 `GET /api/v1/analytics/audit-logs` 确认新增 1 条带 `[整周计划生成]` 推理标签的审计记录（总数 = `N + 1`）；
  - 场景 3：重复采纳返回 HTTP `409`（`error.code == "REVISION_STATE_CONFLICT"`）。

#### `AC-14-4` 「画像与计划」整合页端到端体验与多页面联动 `[Manual/Sandbox]`
- **Given**：在 `1280×720` 与 `1920×1080` 视口下打开 `/plan` 整合页。
- **When**：填写自定义目标（可选粘贴一段小红书健身攻略文本），点击“生成 7 天专属计划”，查看四阶段流水线状态、参考攻略卡片与 7 天 Diff，最后点击“采纳此周计划”并切换查看 Dashboard 与 Analytics & Plan。
- **Then**：
  - 完整呈现四阶段流水线状态、带真实来源徽章的参考攻略卡片、口语动作 → 标准动作对齐标签及 7 天 Diff（明确标示 `已完成（自动保留）` 天）；
  - 点击采纳后，Dashboard 今日课表与 Analytics & Plan 周课表/审计日志均实时同步为最新计划，两档桌面分辨率下无卡片遮挡或横向溢出。

#### `AC-14-5` 攻略采集出站请求安全：白名单、SSRF 防护、手动重定向、Cookie 隔离与抓取限额 `[Unit]`
- **Given**：`XhsCollector` 支持注入 `httpx.MockTransport` 与可覆盖 DNS 解析器（`resolver`）及白名单覆盖（`allowed_domains`），默认白名单为 `xiaohongshu.com` / `xhslink.com` 及其子域，默认拒绝明文 `http`，且配置了 `XHS_COOKIE`。
- **When**：
  1. 传入非白名单域名（如 `https://evil.example.com/note`）、带 userinfo 的 URL（`https://user:pass@www.xiaohongshu.com/x`）、明文 `http://` URL 或无法解析的主机名；
  2. 白名单域名经 DNS 解析返回私网/回环/链路本地/保留地址（`127.0.0.1`、`10.0.0.5`、`172.16.0.1`、`192.168.1.1`、`169.254.169.254`、`0.0.0.0`、`::1`、`fc00::1`、`fe80::1` 等）；
  3. 白名单域名返回 `302` 重定向至内网 IP 或非白名单域名，或连续重定向超过 `3` 跳；
  4. 搜索接口命中第三方站点 URL，同时配置了 `XHS_COOKIE`；或小红书域重定向至其他白名单域；
  5. 用户粘贴 3 条 URL 且搜索返回 5 条 URL；或单个响应体超过 `2 MiB`；
  6. 正常 `https://www.xiaohongshu.com/explore/...` 解析到公网 IP 并返回合法 SSR HTML。
- **Then**：
  - 场景 1、2、3 中不合规 URL 均 **0 次**通过 `transport` 发出网络请求（含重定向后的内网地址 **0 次**请求），失败原因（如 `host_not_allowed` / `insecure_scheme` / `userinfo_not_allowed` / `blocked_ip` / `dns_resolution_failed` / `too_many_redirects`）写入 `ssr_stage.detail` 与 `ssr_degraded_reason`，阶段状态降级为 `degraded`，最终仍通过现有降级链路返回合法攻略集合；
  - 场景 4 中第三方站点请求绝对不携带 `Cookie` 请求头（默认白名单下直接拒绝请求；自定义白名单场景下亦不附带 Cookie），`XHS_COOKIE` 仅发送给 `xiaohongshu.com` / `xhslink.com` 官方域；
  - 场景 5 中实际发起抓取的候选 URL 总数 `≤ 5`（优先用户粘贴 URL），超限响应体被中止并记为 `response_too_large`，不产生内存放大或未捕获异常；
  - 场景 6 中单次 GET 成功返回 `xhs_ssr_live` 攻略，`ssr_parse` 阶段为 `ok`，且不改变任何 OpenAPI 契约字段；集成层验证以上被拦截场景仍返回 HTTP `200` 与 `source_type` 真实来源标注。

---

### `FR-15` A4 专业评估报告 PDF 直接下载

#### `AC-15-1` 单次复盘报告视图模型纯 TS 构造与边界容错 `[Unit]`
- **Given**：Vitest 纯 Node 环境下加载 `frontend/src/components/report/reportBuilder.ts`（零 DOM/BOM/Vue 依赖），构造合成 `SessionReviewDetail` 测试样本：
  1. 存在力竭拐点（`inflection_rep_index = 2`，`consecutive_score_drop`）、带离屏抓拍图与角度偏差条目的异常 rep、`rpe_score = 9` 且 `rpe_calibration_factor = 1.18`；
  2. 全程稳定无异常、未记录 RPE（`rpe_score = null`）；
  3. 存在 7 个异常 rep 且仅前 6 个带抓拍图；以及存在异常 rep 但全部无抓拍图。
- **When**：分别调用 `buildSessionReportModel(detail, { personaKey, generatedAt })`。
- **Then**：
  - 场景 1：`summaryRows` 完整覆盖动作名称、综合评分、有效次数、总耗时、RPE 校准倍率（含 `RPE 9`、`×1.18` 与语义档位）与力竭拐点结论（`danger` 语气且附带拐点原因）；`anomalyItems` 含对应 `rep_index` 的骨骼抓拍图 Data URL、错误标签及“实测角度 / 标准范围 / 偏差值”格式化对照（如 `118.0°` / `≤ 105°` / `+13.0°`）；`chartOption` 为亮色主题 `buildRepTimelineChartOption(detail, null, 'light')` 产物（异常点珊瑚红、正常点浅色主题绿）；
  - 场景 2：`cleanSession == true`、`anomalyItems` 为空、`anomalyNote` 包含“全程姿态达标”；RPE 行显示 `未记录 (×1.00)`；力竭拐点结论语气为 `ok`；`errorItems` 为空且 `hasErrors == false`；
  - 场景 3：`anomalyItems.length <= 5` 且 `anomalyOverflowCount == 1`，`anomalyNote` 如实提示未保留抓拍图数量与配额截断；仅有异常 rep 但全部无抓拍图时 `anomalyItems == []` 且给出降级提示；全程无异常抛出；
  - 所有模型均携带 `REPORT_SAFETY_DISCLAIMER`，其文本明确“仅作动作质量与训练负荷参考，不构成医疗诊断”。

#### `AC-15-2` 周期评估与处方报告视图模型构造、预警聚合与容错 `[Unit]`
- **Given**：Vitest 纯 Node 环境下加载 `reportBuilder.ts`，分别构造：
  1. 正常训练者（`profile` 完整、综合准备度 `85`、`ACWR = 1.09`、`quality_score_2w_delta = +3.0`、10 肌群无红区、`risk_alerts = []`、6 条审计日志）；
  2. 连续过劳预警者（综合准备度 `42`、`ACWR = 1.87`、`quality_score_2w_delta = -11.9`、3 个红区肌群、`risk_alerts` 同时含 `overtraining` 与 `plateau`，且 `overview.active_risk_alerts` 与 `trends.risk_alerts` 存在重复 `overtraining`）；
  3. 画像缺失（`profile = null`）且审计日志为空数组。
- **When**：分别调用 `buildAnalyticsReportModel(input)`。
- **Then**：
  - 场景 1：`profileRows` 包含身高 `175 cm`、体重 `70 kg`、BMI `22.9（正常）`、训练目标中文标签与长期保护约束中文标签；`alerts` 为空且 `healthyBannerText` 给出周期状态健康提示；`acwrStatusLabel == "安全区间"`、`qualityDeltaText == "+3.0 分"`；`muscleRows.length == 10` 且按标准 10 肌群顺序排列并标注绿 / 琥珀 / 红分级与预计恢复小时数；`weeklyRows.length == 7` 且动作已格式化“组 × 次”；`auditRows.length == 5`（超出按采纳时间倒序截断）；
  - 场景 2：`alerts` 按 `overtraining` 优先且去重后恰好 2 条（`过劳高危预警` 语气为 `danger`、`平台期提示` 语气为 `warn`），均保留 `recommendation` 处方建议；`readinessTone == "danger"`、`acwrStatusLabel` 标注高于 `1.35` 阈值、`qualityDeltaTone == "danger"`、`lowReadinessTone == "danger"`；红区肌群行 `tone == "danger"` 且 `redMuscleCount` 准确；
  - 场景 3：`profileMissing == true` 且各画像字段优雅显示“未填写 / 未设置”，不抛出异常；`auditRows == []` 且 `auditEmptyText` 非空；`chartOption` 为亮色主题 `buildDualTrackTrendChartOption(trends, 'combined', 'light')` 产物并包含 6 个周点。

#### `AC-15-3` PDF 字节组装纯 TS 校验、A4 画布分页绘制与点击直接下载 `[Unit]`, `[Manual/Sandbox]`
- **Given**：
  - Vitest 纯 Node 环境下加载 `frontend/src/components/report/pdfWriter.ts`（零 DOM/Vue 依赖）；
  - 桌面浏览器分别以亮色默认主题与暗黑主题打开 Session Review（加载含拐点与抓拍的复盘）与 Analytics & Plan 页面；
  - 静态检查 `reportCanvasRenderer.ts`、`printChartRenderer.ts`、`reportBuilder.ts` 以及前后端依赖清单。
- **When**：
  1. 纯 Node 单测调用 `buildA4ImagePdf([page1, page2])`（每页含合成 JPEG 字节与 `pixelWidth/pixelHeight`）、`dataUrlToBytes` 与 `buildReportFileName`；
  2. 在 Session Review 点击「导出复盘报告」；
  3. 在 Analytics & Plan 点击「导出周期报告」；
  4. 检查 `package.json`、`docs/contracts/api-schema.yaml` 与页面源码。
- **Then**：
  - 纯 Node 单测：输出字节以 `%PDF-1.4` 开头、以 `%%EOF` 结尾；包含 Catalog / Pages（`/Count 2`）/ Page（`/MediaBox [0 0 595.28 841.89]`）/ Image（`/Filter /DCTDecode`）对象；`startxref` 指向合法 xref 偏移且各对象偏移量与 `N 0 obj` 实际位置一致；原始 JPEG 字节完整保留在流中；空页数组抛出明确错误；`dataUrlToBytes` 正确解码 base64；`buildReportFileName` 产出 `{报告标题}_{YYYYMMDDHHmm}.pdf` 且移除非法字符；
  - 浏览器点击导出后**不弹出系统打印对话框、不调用 `window.print()`**，直接触发 `.pdf` 文件下载（`application/pdf` Blob + `<a download>`），文件名以 `.pdf` 结尾；按钮在生成期间显示加载态并防止重复点击，异常时给出可关闭的中文错误提示，完成后状态自动复位；
  - 两处按钮在复盘详情 / 趋势与周课表未就绪时禁用；导出的 PDF 为 A4 纵向多页（内容超页自动分页、表格逐行不截断且跨页重复表头），包含全部规定区块与页脚免责声明；
  - 离屏 ECharts 以 `'light'` 主题与 `animation: false` 渲染并 `getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' })` 导出后立即 `dispose()` 并移除离屏节点；暗黑主题下 PDF 画布仍为白底深字，不切换或闪烁页面主题；抓拍图不可读取时以占位框降级不阻塞导出；
  - 未新增 `jspdf` / `html2canvas` / `html2pdf` 等 npm 依赖，`api-schema.yaml` 与后端零改动；按钮文案、PDF 标题与表头均为纯中文。

### `FR-16` 上下文感知 AI 运动教练对话抽屉与自然语言课表重排

#### `AC-16-1` 确定性意图识别、约束抽取、证据引用与规则兜底回复引擎 `[Unit]`
- **Given**：在零数据库、零 FastAPI 上下文、零外部网络环境下加载纯 Python 引擎 `backend/app/engines/coach_copilot.py`，构造 `normal_trainee`（准备度 `80–90`、无红区、含最近复盘）与 `overtrained_alert`（低准备度、红区肌群、过劳预警、含力竭拐点）两套纯值对象上下文。
- **When**：
  1. 调用 `detect_coach_intent_and_constraints` 依次处理“今天只有 15 分钟帮我压缩课表”“爬山后膝盖疼，帮我换掉练腿”“昨晚没睡好，今天太累减量”“肩膀不舒服想调课”“腰酸下背紧，换一下课表”“没哑铃，纯徒手重排”“分析我最近一次训练的代偿原因”“我现在的疲劳恢复得怎么样？”“我为什么触发了过劳预警？”以及多约束组合“只有 15 分钟而且膝盖疼，帮我调课”“没睡好又没哑铃，今天减量重排”；
  2. 调用 `build_coach_context_and_citations` 与 `build_deterministic_coach_reply` 覆盖 5 类 `CoachIntent`；
  3. 调用 `build_coach_llm_messages` 检查 System/User Prompt。
- **Then**：
  - 前 6 条分别命中 `plan_adapt_request` 并准确抽取 `time_15min` / `knee_discomfort` / `poor_sleep` / `shoulder_discomfort` / `lower_back_tight` / `no_equipment`；后 3 条分别命中 `qa_diagnosis` / `fatigue_recovery` / `trend_risk`；多约束组合同时返回对应约束集合且无重复；无关闲聊回落 `general_guidance`；
  - 证据引用包含 `readiness`、`muscle_fatigue`、`analytics_risk`、`profile_constraint`，存在历史会话时还包含带 `target_session_id` 的 `session_review`；可点击目标路由为系统既有路由（`/`、`/review`、`/analytics`、`/plan`）；
  - 5 类意图的确定性回复均引用上下文中的真实数值（精确准备度、红区肌群名称与百分比、最近复盘得分 / 力竭拐点序号 / 最高频代偿、ACWR 数值与预警文案），不编造未提供指标、不含医学诊断结论，并返回 2–3 条非空中文后续追问；
  - LLM Prompt 明确要求严格 JSON 输出（`reply` + `follow_up_prompts`）、引用真实数值、不得编造、不做医学诊断；引擎源码零 `fastapi` / `sqlalchemy` / 网络库 / ORM 导入且不调用隐式 `datetime.now()`。

#### `AC-16-2` 教练对话 API 集成：LLM 成功、无 Key / 超时 / 非法 JSON 降级与自然语言调课采纳 `[Integration]`
- **Given**：使用隔离 SQLite 数据库与双角色种子数据启动 FastAPI 测试客户端；分别构造无 `LLM_API_KEY`、Mock LLM 正常返回、Mock LLM 超时、Mock LLM 返回非法 JSON 四种运行态。
- **When**：
  1. `POST /api/v1/coach/chat` 发送“分析我最近一次训练的代偿原因”与“我现在的疲劳恢复得怎么样？”；
  2. 注入 Mock LLM 返回合法 `{"reply": "...", "follow_up_prompts": [...]}` 后再次请求；
  3. 注入 Mock LLM 超时（客户端超时预算配置为短时上限）与非法 JSON 后请求；
  4. 发送“今天只有 15 分钟帮我压缩课表”，随后调用 `POST /api/v1/plans/revisions/{revision_id}/adopt` 采纳回复中 `suggested_adapt.proposal.revision_id`；
  5. 发送空字符串、纯空白与长度 `501` 的 `message`，非法 `persona_key` 枚举与非法 `history` 角色。
- **Then**：
  - 无 Key 场景返回 HTTP 200，`orchestration_source == "rule_fallback"`、`fallback_reason == "api_key_missing"`、`reply` 与 `citations` 含当前角色真实指标、`follow_up_prompts` 长度 2–3；
  - Mock LLM 正常场景返回 `orchestration_source == "llm"`、`fallback_reason is None`，回复文本与 Prompt 要求严格 JSON 校验通过，响应字段完整；
  - 超时与非法 JSON 场景均返回 HTTP 200 且 `orchestration_source == "rule_fallback"`，`fallback_reason` 分别为 `timeout` 与 `invalid_json`，`reply` 仍含真实指标，端到端耗时 `≤ 4.5 s`；
  - 调课场景 `intent == "plan_adapt_request"`、`suggested_adapt.detected_constraints == ["time_15min"]`、`suggested_adapt.proposal` 非空且 `after_plan.estimated_duration_min ≤ 15`；采纳后审计日志总数 `+1`、今日课表状态变为 `adjusted` 且 7 天周课表同步；未采纳前审计日志总数不变；
  - 空 / 纯空白 / 超长消息、非法 `persona_key` 枚举与非法 `history` 角色均返回 422（`VALIDATION_ERROR`）；`POST /api/v1/coach/chat` 契约字段与 `api-schema.yaml` 一致。

#### `AC-16-3` 前端教练 Store 会话隔离、重置口径与页内 Diff 采纳联动 `[Unit]` & `[Integration]`
- **Given**：Vitest 纯 Node 环境下加载 `frontend/src/stores/coachStore.ts`、`frontend/src/components/coachFormatters.ts`（零 DOM/Vue 依赖的核心逻辑）与 `frontend/src/services/coachApi.ts`，配合 Mock `fetch`。
- **When**：
  1. 分别在 `normal_trainee` 与 `overtrained_alert` 角色下发送消息并切换角色；
  2. 手动递增 `sandboxStore.revisionTick` 与 `sandboxStore.resetTick`；
  3. 对带 `suggested_adapt.proposal` 的助手消息执行采纳与放弃；
  4. 调用 `buildCoachQuickPrompts(personaKey, route)` 遍历两类角色与 `/`、`/review`、`/analytics`、`/plan`。
- **Then**：
  - 两类角色的消息记录互相隔离、切换角色不串话；`revisionTick` 递增不清空当前角色对话，`resetTick` 递增仅清空当前角色历史；
  - `sendCoachChat` 正确向 `/api/v1/coach/chat` 发送 `POST` 请求体（含 `persona_key`、`message`、最多最近 6 条 `history` 与 `current_route`）；加载态防重复提交，网络异常给出中文提示；
  - 采纳成功调用 `POST /api/v1/plans/revisions/{id}/adopt` 后触发 `sandboxStore.notifyExternalMutation()`（刷新 `refreshPersonas()` 并递增 `revisionTick`、不递增 `resetTick`），消息采纳状态更新为已采纳；放弃调用 `discardPlanRevision` 且不影响 `revisionTick`；
  - 快捷提问每类角色 / 页面均返回 3–4 条纯中文问题：`overtrained_alert` 在 `/` 必含“我为什么触发了过劳预警？”与“帮我把今天课表调成低冲击恢复”；`normal_trainee` 在 `/` 必含“分析我最近一次训练的代偿原因”与“今天只有 15 分钟帮我压缩课表”；`/review` 优先展示复盘诊断类问题，`/analytics` 优先展示周期风险类问题；
  - `COACH_INTENTS` 与 `COACH_CITATION_KINDS` 与 `api-schema.yaml` 完全一致，`apiContract.spec.ts` 断言通过。

#### `AC-16-4` 教练抽屉交互、来源徽标、证据引用跳转与接口架构边界 `[Manual/Sandbox]` & `[Unit]`
- **Given**：浏览器分别以亮色与暗黑主题打开任一页面；静态检查 `AppShell.vue`、`TopSandboxBar.vue`、`CoachCopilotDrawer.vue`、`backend/app/api/coach.py` 与 `backend/app/services/coach_service.py`。
- **When**：
  1. 点击顶栏「AI 教练」按钮呼出抽屉，按 `Esc` 或点击遮罩关闭；
  2. 在 `overtrained_alert` 角色下查看空态快捷提问并发送“我为什么触发了过劳预警？”；
  3. 点击回复中的证据引用胶囊与后续追问胶囊；
  4. 发送自然语言调课问题并在气泡内 Diff 卡片点击采纳/放弃；
  5. 切换角色与重置演示数据后再次查看抽屉；执行后端架构导入检查。
- **Then**：
  - 抽屉挂载于 `AppShell.vue`、入口位于 `TopSandboxBar.vue`，打开后顶部展示当前角色名、准备度标签与 `InfoTip` 说明，支持 `Esc` 与遮罩点击关闭；
  - 助手气泡展示 `大模型回复` / `规则引擎兜底` 来源徽标与降级原因提示（降级时），证据引用胶囊可点击跳转对应页面/会话，后续追问胶囊点击后直接发起新提问；
  - 调课回复内直接复用 `PlanDiffCard.vue` 展示原/新方案对比，采纳后卡片切换为已采纳提示且 `Dashboard` / `Analytics & Plan` / 周课表数据同步刷新，放弃后原课表不变；对话在 `revisionTick` 刷新后仍保留；
  - 亮/暗两套主题下抽屉、气泡、徽标、提示与按钮对比度满足 WCAG AA（`≥ 4.5:1`），无英文眉标、无英文副标题、无“中文 / English”双语拼接；
  - `backend/app/api/coach.py` 仅包含路由声明、`Depends` 注入与 `CoachService` 调用，无任何业务判断、引擎/仓储直接调用或 SQLAlchemy 查询；`backend/app/engines/coach_copilot.py` 保持纯 Python 确定性导入边界。

---

### `FR-17` 运动科学实验室级 HUD：关节发力轨迹尾迹与 AR 幽灵标准参考线

#### `AC-17-1` 纯 TS 发力轨迹引擎锚点提取、时间窗口裁剪、断线与色档映射 `[Unit]`
- **Given**：Vitest 纯 Node 环境（无 DOM、无 Canvas、无 MediaPipe 运行时）下加载 `frontend/src/vision/movementTrail.ts`，以 `tests/vision/fixtures/landmarkBuilder.ts` 合成的 6 类动作关键点序列驱动 `MovementTrailTracker`。
- **When**：
  1. 分别对 `squat`、`lunge`、`glute_bridge`、`pushup`、`bicep_curl`、`shoulder_press` 推入单帧并读取采样点坐标；
  2. 连续推入 200 帧（间隔 30 ms）及跨越 `> 5500 ms` 的 45 帧序列；
  3. 在连续采样中插入 `trackingLost = true`、`> 500 ms` 时间间隔及归一化位移跳变，并调用 `reset()`；
  4. 分别以 `DESCENDING`、`ASCENDING`、`BOTTOM`、`PEAK`、`IDLE` 搭配 `hasError = false / true` 推入采样点；构造纯垂直轨迹与带横向偏移的轨迹。
- **Then**：
  - 锚点坐标与关键点严格一致：`squat` / `lunge` / `glute_bridge` 取双髋中点（单侧低可见度时回落至活跃侧或高可见度侧髋点）；`pushup` 取肩中点或活跃侧肩点；`bicep_curl` / `shoulder_press` 在双腕均 `≥ 0.65` 可见时取腕中点，否则取活跃侧或高可见度侧腕关节；所有采样点均在归一化坐标内；
  - 采样点数量始终 `≤ 180`，且所有点满足 `latestTimestamp - timestampMs ≤ 5500 ms`；每点包含 `{ x, y, timestampMs, phase, hasError, repIndex, segmentKind }`；
  - `trackingLost = true` 时不写入无效采样且下一有效点开启新折线段；`> 500 ms` 时间差与位移跳变同样断开折线，渲染段内任意相邻点均不跨断点；`reset()` 后采样点、渲染段与 `horizontalDriftRatio` 归零；
  - 色档映射准确率 100%：`DESCENDING -> eccentric`、`ASCENDING -> concentric`、`BOTTOM` / `PEAK -> bottom_or_peak`、`IDLE` / `REP_COMPLETE -> concentric`，且 `hasError = true` 时一律优先为 `error`；
  - 纯垂直轨迹 `horizontalDriftRatio` 约等于 `0`，存在明显横向偏移时严格大于 `0`；模块源码零 DOM/BOM/Canvas/Vue/`@mediapipe/tasks-vision` 引用。

#### `AC-17-2` 纯 TS 幽灵标准参考几何输出、低可见度隐藏与越界红区标记 `[Unit]`
- **Given**：Vitest 纯 Node 环境下加载 `frontend/src/vision/ghostGuide.ts`，使用 6 类动作的合成关键点构造输入，并额外构造关键点 `visibility < 0.50` 与 `trackingLost = true` 场景。
- **When**：调用 `computeGhostGuide` 分别处理 6 类动作的标准姿态与越界姿态（深蹲躯干前倾 `> 45°`、弓箭步前倾 `> 30°`、俯卧撑身体直线角 `< 160°`、弯举上臂偏移 `> 30°`、过头推举躯干倾角 `> 20°`、臀桥髋角 `< 165°`）。
- **Then**：
  - 6 类动作标准姿态均返回非空 `GhostGuideOverlay`，图元坐标全部位于归一化 `[0, 1]` 区间（允许包络弧点按身体尺度自然外扩至画布边界被裁剪）：
    - `squat` 输出膝关节高度水平虚线（`y1 == y2 == 膝关节 y`）与以髋为顶点、`±45°` 半角的扇形包络；`lunge` 同样式但半角为 `±30°`；
    - `pushup` 输出连接肩-踝的虚线基准轴；`bicep_curl` 输出以肩为顶点向下的垂直参考线与 `±30°` 锥形区；`shoulder_press` 输出以髋为顶点向上 `±20°` 走廊与位于肩部上方的顶部伸肘水平参考线；`glute_bridge` 输出连接肩-膝的基准直线；
  - 任一所需关键点 `visibility < 0.50` 或 `trackingLost = true` 时返回 `null`，不抛出异常；
  - 标准姿态 `outOfBounds == false` 且包络图元 `tone == "safe"`；越界姿态 `outOfBounds == true`、`measuredAngleDeg` 准确反映实测角度且包络边界图元 `tone == "error"`（珊瑚红）；`safeLimitDeg` 与规格阈值一致（`45 / 30 / 160 / 30 / 20 / 165`）。

#### `AC-17-3` Overlay 渲染层级、Runner 轨迹清空门控与双开关接入 `[Unit]`, `[Manual/Sandbox]`
- **Given**：桌面浏览器分别以亮色与暗黑主题打开 AI Trainer；静态检查 `skeletonRenderer.ts`、`poseRunner.ts`、`TrainerControlStrip.vue`、`TrainerPage.vue`。
- **When**：
  1. 在沙盒预录视频流、内置程序化标定流、本地上传视频与实时摄像头四种输入源下播放并开启/关闭「发力轨迹」「幽灵参考线」；
  2. 执行 `seek`、重置本组、切换动作、切换输入源、点击「开始记录」与摄像头录像归档/异常抓拍；
  3. 检查 Deep Source 与 `PoseRenderOptions` 扩展字段。
- **Then**：
  - `PoseRenderOptions` 支持可选 `showTrail`、`showGhostGuide`、`trailSegments`、`ghostGuide`；Draw 顺序严格为幽灵参考线/包络（底层）→ 语义骨骼与角度扇形（中层）→ 渐变粗细轨迹尾迹与当前锚点光晕（顶层），且 `mirrorX = true` 时所有图元水平镜像一致；
  - Runner 提供 `setOverlayOptions({ showTrail, showGhostGuide })`，两开关默认开启；`seekTo` / 重置本组 / 切换动作 / 切换输入源 / `startCameraRecording` 均清空轨迹缓存，重新播放不出现跨断点飞线；
  - 控制条提供「发力轨迹」「幽灵参考线」两个纯中文切换胶囊与 `InfoTip`（说明青蓝离心 / 绿向心 / 红代偿与幽灵参考线作用），亮/暗双主题下对比度满足 WCAG AA，无装饰性英文眉标；
  - 实时摄像头合成录像与离屏异常抓拍图复用同一 `renderOpts`，自动包含轨迹尾迹与幽灵参考线；480p–720p 下持续渲染帧率仍满足 `NFR-01`（`≥ 24 FPS`）；零新增 npm 依赖与后端/OpenAPI 改动。

---

### `FR-18` 复盘页「录像 × 时间轴」双向帧级联动、`0.5x` 慢动作切片循环回放与同动作跨会话双曲线进步对比

#### `AC-18-1` 逐次动作有效时间偏移记录、持久化契约与旧数据兼容 `[Unit]` & `[Integration]`
- **Given**：
  - 前端 `RepMetricsAggregator` 以外部注入的有效帧时间戳驱动（暂停区间不产生时间戳推进），历史种子会话与旧客户端提交的 `reps` 均不携带偏移量字段；
  - 后端已执行 `0006_add_rep_timing_offsets` 迁移（空白 SQLite 库 `alembic upgrade head` + 灌入双角色种子数据通过）。
- **When**：
  1. 构造包含暂停跳变、起点早于/晚于组起始点的多次 rep 聚合场景并调用 `completeRep` 与 `toRepMetricInputPayload`；
  2. 通过 `POST /api/v1/sessions` 提交携带合法 `start_offset_ms` / `end_offset_ms` 的会话并随后 `GET /api/v1/sessions/{session_id}` 回读；
  3. 提交 `end_offset_ms < start_offset_ms`（或负值）的会话；
  4. 提交不携带偏移量字段的老客户端会话并回读历史种子会话。
- **Then**：
  - 聚合输出的 `startOffsetMs`、`endOffsetMs` 恒为非负整数且 `endOffsetMs >= startOffsetMs`（即使终点时间早于起点亦钳位保证大小关系），暂停期间不计入偏移；DTO 携带同名字段提交；
  - 合法偏移会话创建返回 HTTP `201`，响应与详情回读的每一条 rep 均精确保留 `start_offset_ms`、`end_offset_ms`（可为 `null` 的单边缺省）；
  - 非法区间返回 HTTP `422` 且错误码为 `VALIDATION_ERROR`，数据库不产生脏数据；
  - 老客户端与历史种子会话返回 `start_offset_ms = null`、`end_offset_ms = null`，全流程零报错；`RepMetricInput` 与 `RepMetricDetail` 的 OpenAPI 契约（`api-schema.yaml` v1.6.0）与前端 `types.ts` 字段一致。

#### `AC-18-2` 纯 TS 时间窗解析、切片边界、时间反查与双向联动回放 `[Unit]` & `[Manual/Sandbox]`
- **Given**：`frontend/src/components/reviewVideoSync.ts` 在纯 Node 环境运行（零 DOM/Vue 依赖）；打开一条 `has_recording = true` 的复盘会话，同时准备一条无偏移量字段的历史会话。
- **When**：
  1. 分别以真实偏移、全量 `null` 偏移（旧数据）、混合偏移调用 `resolveRepTimeWindows(reps, totalDurationMs)`；
  2. 以若干播放时刻调用 `findRepIndexAtTimeMs` 与 `computeSliceBoundsSec`（含超出视频总时长钳位场景）；
  3. 在复盘页切换 `0.5x 慢放` / `0.75x` / `1.0x 原速` 并开启「单次切片循环」，点击时间轴异常红点、再手动拖动进度条播放。
- **Then**：
  - 真实偏移直接映射为 `isEstimated: false` 的时间窗；偏移为 `null` 的 rep 按 `duration_ms` 累加占比映射到 `totalDurationMs` 生成确定性 `isEstimated: true` 估算窗，不出现 `NaN`、负值或 `end < start`，旧会话不报错不白屏；
  - `findRepIndexAtTimeMs` 在窗口内返回对应 `rep_index`，窗口外返回 `null`；`computeSliceBoundsSec` 默认前导 `500 ms`、尾随 `300 ms` 且起止均被钳位在 `[0, maxDurationSec]` 内；
  - 倍速按钮切换后 `videoEl.playbackRate` 同步为 `0.5` / `0.75` / `1.0`；点击时间轴数据点后视频 `currentTime` 定位至该次动作起点前 `0.5s`，编程跳转锁阻止反向 `timeupdate` 误触发；工具条定位提示显示为 `当前定位：第 N 次动作（mm:ss.s – mm:ss.s）`（估算时间窗追加「估算时间窗」）；
  - 开启单次切片循环后播放至选中切片结束边界自动跳回该次切片起点循环；未开启循环时播放/拖动进度条实时高亮当前 rep（`playingRepIndex`）并联动底部抓拍诊断面板；全部新增文案为纯中文、双主题对比度满足 WCAG AA。

#### `AC-18-3` 同动作跨会话双曲线对比与对比态隔离 `[Unit]` & `[Manual/Sandbox]`
- **Given**：当前角色下存在至少 2 条相同 `exercise_code` 的历史会话（如深蹲），以及若干其他动作会话；当前复盘会话的 `exercise_code` 为 `squat`。
- **When**：
  1. 以两组会话数据调用 `computeSessionComparisonSummary(current, baseline)`；
  2. 在复盘页打开「对比历史」下拉框并选择一条同动作历史会话；
  3. 分别验证存在拐点/无拐点、拐点推迟/提前、异常次数增减与平均耗时变化文案；
  4. 切换沙盒角色、重置沙盒或切换当前会话。
- **Then**：
  - 对比下拉框仅列出 `exercise_code` 相同且 `session_id !== activeDetail.session_id` 的会话，默认选中「不对比」；
  - 选中后 `RepTimelineChart` 顶部展示量化对比徽章条（综合分变化、力竭拐点变化、异常次数变化，如 `拐点推迟 +2 次`、`本次全程稳定`），ECharts 图中以半透明虚线叠加「对比会话质量分」曲线并标注对比会话力竭拐点虚线，横轴按两次会话最大 rep 数对齐；亮色与暗黑主题下曲线、徽章与标注均清晰可读；
  - `computeSessionComparisonSummary` 返回的 `scoreDelta`、`inflectionDelta`、`anomalyDelta`、`avgDurationDeltaMs` 数值与对应中文标签准确一致（无拐点场景 `inflectionChangeLabel === '本次全程稳定'`）；
  - 切换角色、重置沙盒或切换当前会话后对比态自动清空，无上一会话对比曲线或徽章残留。

---

### `FR-19` 按今日课表连贯开练、非视觉辅助动作引导、疲劳自适应组间休息与整课战报

#### `AC-19-1` 课表步骤展开、自适应休息算法与流程状态机纯函数 `[Unit]`
- **Given**：Vitest 纯 Node 环境（无 DOM、无 Vue/Pinia、无定时器、无 `Date.now()`）下加载 `frontend/src/vision/workoutFlowMachine.ts`，构造包含视觉动作（如 `squat`、`glute_bridge`）与非视觉辅助动作（如 `plank`、`dynamic_stretch`）混排的今日课表样本、休息日空课表样本，以及覆盖各类诊断指标的 `SessionReviewDetail` 样本。
- **When**：
  1. 调用 `buildWorkoutFlowSteps(plan)` 展开混排课表与休息日/空动作课表；
  2. 分别以 `null`、力竭拐点（`inflection_rep_index !== null`）、高 RPE（`rpe_score = 9`）、低质量分（`overall_score < 75`）、全程高分稳定（`overall_score >= 90` 且无力竭拐点且 `rpe_score <= 6` 或 `null`）及组合场景调用 `computeAdaptiveRestPlan`，覆盖 `baseRestSec` 钳位边界 `[30, 120]` 与下组减量建议参数；
  3. 依次驱动 `advanceAfterSetComplete`、`finishRestAndAdvance`、`skipCurrentStep`、`finishWorkoutEarly` 与 `buildWorkoutFlowSummary(records, totalElapsedMs)`，覆盖全部组正常完成、中途跳过、提前结算与视觉/辅助混排。
- **Then**：
  - `buildWorkoutFlowSteps` 输出步骤数等于各动作 `sets`（至少 1 组）之和，顺序、`stepId`、`exerciseIndex / totalExercises`、`setNumber / totalSets`、`targetReps`、`durationSec` 准确，`visionSupported` 与 `isVisionExerciseCode` 完全一致；休息日与无动作课表返回 `[]`；
  - 自适应休息基准 `60s`：仅力竭拐点 `+30`（`90s`）、仅高 RPE `+20`（`80s`）、仅低质量分 `+15`（`75s`）、仅高分稳定 `-15`（`45s`），组合调整叠加且最终结果严格钳位在 `[30, 120]`；`reviewDetail = null` 时返回基准 `60s` 无额外标签；原因标签文案与规格一致（含力竭拐点序号 k 与 RPE 数值）；触发力竭拐点或高 RPE 且同动作下一组时 `suggestedNextReps === max(4, Math.round(nextTargetReps * 0.85))` 并附提示文案，未触发或非同动作时 `suggestedNextReps === null` 且保持原目标；
  - `advanceAfterSetComplete` 在完成非末组后进入 `resting` 并生成下一组自适应休息计划，完成末组直接进入 `summary`；`finishRestAndAdvance` 推进到下一组 `active_set`；`skipCurrentStep` 记录跳过组并直接推进（末组进入 `summary`）；`finishWorkoutEarly` 保持已记录组并进入 `summary`；`buildWorkoutFlowSummary` 准确汇总完成组数、跳过组数、视觉组累计有效次数、视觉组平均质量分（无视觉组时为 `null`）、力竭拐点组数与按序 `session_id` 列表及耗时格式化；
  - 源码零 DOM/BOM/Vue/Pinia/`Date.now()`/`setInterval` 引用，`decouplingGuard.spec.ts` 通过。

#### `AC-19-2` 连贯训练流 Store、入口按钮与沙盒隔离 `[Manual/Sandbox]` & `[Unit]`
- **Given**：`frontend/src/stores/trainerStore.ts`、`DashboardPage.vue`、`AnalyticsPlanPage.vue`、`WeeklyPlanGrid.vue`、`TrainerPage.vue` 与 `sandboxStore` 已加载，分处 `normal_trainee` 与 `overtrained_alert` 两套角色。
- **When**：
  1. 在 Dashboard 今日课表卡片、周期趋势页今日课表卡片以及实时纠偏页自由模式顶部的「今日课表」入口卡查看并点击「按今日课表连贯开练」，对休息日/无动作课表验证禁用态；
  2. 调用 `trainerStore.startWorkoutFlow(personaKey, plan)` 启动后依次执行 `recordFlowVisionSet`、`markFlowNonVisionSet`、`applyNextSetTargetReps`、`completeRest`、`skipCurrentFlowStep`、`finishFlowEarly` 与 `clearWorkoutFlow`；
  3. 在训练流激活期间切换 `sandboxStore.activePersonaKey` 并点击重置演示数据（递增 `resetTick`）。
- **Then**：
  - 今日课表卡片新增主按钮「按今日课表连贯开练」，休息日或无动作时禁用；点击后调用 `startWorkoutFlow(sandboxStore.activePersonaKey, todayPlan)` 并跳转 `/trainer?mode=workout`；原有单动作「一键开练 / 前往实时纠偏」路径保持可用；
  - 实时纠偏页自由模式顶部读取当前角色今日课表并展示「今日课表」入口卡（含课表标题、动作摘要与主按钮「按今日课表连贯开练」），休息日/无动作/加载中禁用；点击后无需离开 `/trainer` 即调用 `startWorkoutFlow` 并切换为连贯课表模式，顶部入口卡隐藏并显示 `WorkoutFlowBanner`，同时自动同步首个步骤的视觉动作/目标次数或辅助动作引导卡；切换角色或重置演示数据后入口卡同步刷新为当前角色今日课表；
  - `startWorkoutFlow` 对空步骤课表返回失败且不进入训练流；`setExercisePreset` 单动作预设行为保持不变；`recordFlowVisionSet` 仅接受当前角色且当前动作为视觉组并校验动作一致，`markFlowNonVisionSet` 仅接受当前辅助组；`applyNextSetTargetReps` 仅更新下一组有效目标次数；`finishFlowEarly` 冻结整课战报供汇总展示；
  - 切换角色或重置演示数据时，当前连贯训练流、剩余休息状态与倒计时定时器立即清理终止，不产生跨角色归档、串数据或残留计时；重新登录/直接进入 `/trainer` 仍为单动作自由模式。

#### `AC-19-3` 沉浸式训练流工作台、非视觉引导卡与整课战报交互 `[Manual/Sandbox]`
- **Given**：桌面浏览器亮色与暗黑双主题下，分别以 `normal_trainee` 与 `overtrained_alert` 进入 `/trainer?mode=workout`，今日课表同时包含视觉动作与非视觉辅助动作。
- **When**：
  1. 观察顶部 `WorkoutFlowBanner.vue` 与主舞台，依次完成视觉组归档、组间休息（含 `+15 秒`、`跳过休息立即开练`、一键采纳下组减量）、辅助动作引导卡（倒计时、完成本组、跳过本组）与提前结算/退出课表模式二次确认；
  2. 全部组完成或提前结算后查看 `WorkoutSummaryModal.vue`，点击已归档视觉组的「查看单组复盘」与「返回状态总览」；
  3. 在连贯训练流激活期间切换沙盒角色与重置演示数据。
- **Then**：
  - 顶部横幅仅训练流激活时展示课表名称、横向进度条、`动作 X/Y · 第 M/N 组`、当前动作标签、下一组预告与「提前结算战报」「退出课表模式」按钮，退出前弹出二次确认；连贯课表模式与实时纠偏为同一工作台界面：控制条保持可见并显示「课表联动中」，手动动作切换/输入源切换/目标次数修改被禁用，`重置本组`、叠加层开关与目标次数只读显示随当前步骤同步，视觉动作阶段舞台始终显示实时姿态推理与遥测，不跳转到独立界面或隐藏原有纠偏工作台；
  - 视觉组归档复用 `POST /api/v1/sessions` 与已有录像上传但不跳离 `/trainer`，随后进入组间休息面板：展示上一组综合分、力竭拐点状态、动态倒计时大字、原因标签与 `InfoTip` 规则口径、下一组预告；`+15 秒` 可延长倒计时、`跳过休息立即开练` 立即进入下一组；存在减量建议时可一键采纳并更新下一组有效目标次数；进入休息与最后 3 秒通过 `VoiceCoachSpeaker` 播报中文提示且遵循静音状态；
  - `visionSupported === false` 时释放视觉推理循环并展示辅助动作引导卡（按时长或默认 45 秒倒计时、动作要点、完成本组进入休息/跳过本组），完成后下一组若为视觉动作则自动重启视觉引擎并切换动作与目标次数；
  - 整课战报展示完成进度、总有效次数、视觉组平均质量分、力竭预警摘要与全部已归档视觉组列表，「查看单组复盘」跳转 `/review?sessionId=...`，「返回状态总览」跳转 `/` 且 72h 肌群热力图已反映归档会话实时累加的疲劳增量；
  - 切换角色或重置演示数据后训练流与倒计时立即终止清理，页面回到单动作自由模式；全部新增文案为纯中文、无装饰性英文眉标，亮/暗双主题对比度满足 WCAG AA；零后端/OpenAPI 改动、零新增第三方依赖。

---

## 3. 非功能与工程门禁验收标准（`AC-NFR-01` ~ `AC-NFR-06`）

#### `AC-NFR-01` 端侧视觉推理渲染帧率达标（对应 `NFR-01`） `[Manual/Sandbox]`
- **Given**：在主流桌面 Chrome/Edge 浏览器（无独立 GPU 加速依赖）打开 AI Trainer，加载内置 480p/720p 深蹲预录测试视频流。
- **When**：开启实时骨骼渲染、角度扇形绘制与状态机检测并连续运行 `60` 秒，采集前端内置 FPS 监视器平均值。
- **Then**：60 秒持续运行平均渲染帧率 **≥ 24 FPS**，无浏览器标签页卡死或内存持续暴涨现象。

#### `AC-NFR-02` 常规 API 响应性能达标（对应 `NFR-03`） `[Integration]`
- **Given**：后端使用默认 SQLite 数据库并载入双角色种子数据正常启动。
- **When**：对 Dashboard 总览、72h 热力图、复盘详情、周期趋势及审计日志共 5 个读接口分别连续发起 `20` 次 HTTP GET 请求。
- **Then**：全部 5 个接口的 P95 响应耗时均 **≤ 200 ms**，错误率 = `0%`。

#### `AC-NFR-03` 核心逻辑强解耦与零服务端 GPU 边界验证（对应 `NFR-04` & `AGENTS.md`） `[Unit]`
- **Given**：前后端代码按 `AGENTS.md` 分层规范实现完成。
- **When**：
  1. 在纯 Node 环境（禁用 DOM/jsdom）执行 `frontend/src/vision/` 单元测试套件；
  2. 在无数据库文件、断网环境下执行 `backend/app/engines/` 单元测试套件；
  3. 静态审查 `backend/` 依赖清单及 `api/`、`engines/`、`vision/` 模块导入图。
- **Then**：
  - 前后端纯算法测试 100% 通过；
  - `frontend/src/vision/` 纯算法模块 DOM/BOM 引用数 = `0`；
  - `backend/app/engines/` 对 `fastapi`/`sqlalchemy`/网络库的导入数 = `0`；
  - `backend/app/api/` 直接执行 DB 查询或调用 `engines/` 的违规处 = `0`；
  - 后端依赖清单中 GPU/深度学习推理包（PyTorch/TensorFlow/CUDA/MediaPipe）数量 = `0`。

#### `AC-NFR-04` SQLite 迁移与 PostgreSQL 架构兼容性验证（对应 `NFR-05`） `[Integration]`
- **Given**：准备一个全新的空白 SQLite 数据库路径。
- **When**：执行 `alembic upgrade head` 并随后执行种子初始化脚本；同时对 ORM 模型与迁移脚本进行方言合规检查。
- **Then**：
  - Alembic 迁移与种子写入一次性执行成功，退出码 = `0`；
  - ORM 与迁移脚本中不含破坏 PostgreSQL 兼容性的 SQLite 专有语法或隐式不兼容类型定义。

#### `AC-NFR-05` 容器化一键启动与桌面视口可用性（对应 `NFR-06`, `NFR-07`） `[Manual/Sandbox]`
- **Given**：干净的宿主机 Docker 环境，不预置手工建库或前置初始化步骤。
- **When**：在项目根目录执行 `docker compose up --build`，待服务就绪后在 `1280×720` 与 `1920×1080` 两种视口分辨率下，以亮色默认主题与切换后的暗黑主题分别巡检全部 5 个页面。
- **Then**：
  - 从执行命令到前后端健康检查通过且双角色演示数据可访问的总耗时 **≤ 120 秒**；
  - 全部 5 个页面在亮色与暗黑两套主题下均风格一致，文本与关键指标清晰可读（满足 WCAG AA `≥ 4.5:1`），两种分辨率下均无核心卡片遮挡或非预期横向滚动条。

#### `AC-NFR-06` 双主题切换、持久化与全量视觉一致性（对应 `NFR-07`） `[Unit]` + `[Manual/Sandbox]`
- **Given**：浏览器首次访问（`localStorage` 无主题记录）与已有主题记录的两种初始状态。
- **When**：打开任一页面并点击顶栏主题切换按钮，随后刷新页面、切换沙盒角色、重置演示数据，并依次访问 Dashboard、AI Trainer、Session Review、Analytics & Plan 与 `/plan` 画像与计划整合页。
- **Then**：
  - 首次访问默认呈现亮色主题；切换后页面壳层、卡片、表单、状态徽章、ECharts 图表、2D/3D 热力图、训练页骨骼/角度叠加层在同一帧内整体切换，无混合配色残留；
  - 主题选择写入 `localStorage`，刷新后保持且首屏无亮暗闪烁；切换角色与重置沙盒不改变主题；主题状态不产生任何后端请求或数据库字段；
  - 两套主题的语义 token 对比度单元测试全部通过：正文/弱化文字/状态文字与其背景对比度均 `≥ 4.5:1`，色档色值在亮暗主题下语义一致；
  - 5 个页面在两种主题、两种分辨率下均无不可读文本、无对比度不足控件、无非预期横向滚动条。
