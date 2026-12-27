# 05 — 软件测试与质量保障 (`smart-fitness-coach`)

- **文档版本**：v1.5（切片 5 Dashboard 智能状态总览页面更新版）
- **运行与部署约定**：当前阶段以**本地原生启动为主**（后端 `uvicorn` + 前端 `npm run dev`），**Docker 容器化作为后续可选阶段**。
- **上游事实来源**：
  - [AGENTS.md](../AGENTS.md)
  - [01-requirements.md](./01-requirements.md)
  - [02-acceptance-criteria.md](./02-acceptance-criteria.md)
  - [03-architecture.md](./03-architecture.md)
  - [api-schema.yaml](./contracts/api-schema.yaml)
  - [04-core-implementation.md](./04-core-implementation.md)

---

## 1. 全链路需求—验收—测试追溯矩阵

下表完整打通全部 12 项功能需求（`FR-01` ~ `FR-12`）与 7 项非功能需求（`NFR-01` ~ `NFR-07`）到每一条量化验收标准（`AC-01-1` ~ `AC-12-2`、`AC-NFR-01` ~ `AC-NFR-05`）、具体测试文件与用例函数名及自动化层级。

| 需求编号 | 验收编号 | 对应测试文件与测试用例名称 | 自动化层级 | 追溯状态（当前进度） |
| :--- | :--- | :--- | :--- | :--- |
| `FR-01` | `AC-01-1` | `backend/tests/integration/test_sandbox_api.py::test_persona_switch_and_isolation` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Integration` + `Vitest Unit` | `部分完成（切片 1 & 5：角色查询/切换、双角色种子隔离、顶栏轻量切换与 Dashboard/SessionReview 实时刷新已通过；Analytics 页联动待后续切片）` |
| `FR-01` | `AC-01-2` | `backend/tests/integration/test_sandbox_api.py::test_sandbox_reset_restores_seed_snapshot` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Integration` + `Vitest Unit` | `已完成（切片 1 & 5：重置 SLA ≤ 1000ms、种子快照还原及前端重置刷新流均已通过）` |
| `FR-02` | `AC-02-1` | `backend/tests/unit/test_fatigue_engine.py::test_72h_exponential_decay_and_color_boundaries` + `frontend/tests/dashboardFormatters.spec.ts` | `Pytest Unit` + `Vitest Unit` | `已完成（切片 4 & 5：72h 指数衰减误差 ≤0.01、超窗归零、[0,100] 钳位、绿/琥珀/深红边界及前端三色/准备度环映射单测全量通过）` |
| `FR-02` | `AC-02-2` | `backend/tests/integration/test_dashboard_api.py::test_heatmap_returns_10_muscles_consistent_levels` + `frontend/tests/dashboardFormatters.spec.ts` + 浏览器沙盒核验清单 `M-01` | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `已实现闭环（切片 4 & 5：后端 10 肌群接口及前端前后视图交互式 SVG 热力图、10 肌群分区静态校验、悬停提示与点击联动负荷/动作建议面板已完成；浏览器视感核验见 M-01）` |
| `FR-03` | `AC-03-1` | `backend/tests/unit/test_plan_rules_engine.py::test_capsule_constraints_single_and_combined` + `frontend/tests/dashboardFormatters.spec.ts` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Unit` + `Vitest Unit` | `已完成（切片 4 & 5：time_15min、knee_discomfort、poor_sleep 单选/多选组合规则引擎及前端胶囊切换/请求封装全量通过）` |
| `FR-03`, `NFR-02` | `AC-03-2` | `backend/tests/integration/test_plan_adaptation_api.py::test_llm_fault_injection_4_scenarios_fallback_under_3_2s` + `frontend/tests/dashboardFormatters.spec.ts` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Integration (Mock LLM)` + `Vitest Unit` | `已完成（切片 4 & 5：Mock LLM 正常 200、HTTP 500、5s 超时≤3.2s 截断、截断非法 JSON、缺字段非法 Schema、无 Key 降级及前端降级提示展示全量通过）` |
| `FR-03` | `AC-03-3` | `backend/tests/integration/test_plan_adaptation_api.py::test_guardrail_blocks_red_zone_llm_hallucination` + `frontend/src/components/PlanDiffCard.vue` | `Pytest Integration (Mock LLM)` + `Vitest Unit` | `已完成（切片 4 & 5：overtrained_alert 红区股四头肌下安全护栏 100% 拦截 LLM 幻觉深蹲并自动修正，前端 Diff 卡片醒目标注护栏修正依据）` |
| `FR-04` | `AC-04-1` | `backend/tests/integration/test_plan_adaptation_api.py::test_adopt_revision_updates_plan_and_writes_audit_log` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Integration` + `Vitest Unit` | `已完成（切片 4 & 5：采纳草案原子更新当日/周课表并写入 adopted 审计日志，前端一键采纳并实时刷新 Dashboard 与顶栏状态）` |
| `FR-04` | `AC-04-2` | `backend/tests/integration/test_plan_adaptation_api.py::test_discard_revision_has_zero_side_effect` + `frontend/tests/dashboardApi.spec.ts` + 浏览器沙盒核验清单 `M-02` | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `已实现闭环（切片 4 & 5：前端 Diff 对比卡片原动作删除线/替换动作高亮/推理标签/降级提示及放弃重置零副作用链路已完成；浏览器交互核验见 M-02）` |
| `FR-05` | `AC-05-1` | `frontend/tests/vision/geometry.spec.ts::computes_joint_angles_and_trunk_lean_within_0_1_deg` + `frontend/src/vision/poseRunner.ts` + `frontend/src/vision/skeletonRenderer.ts` + 浏览器沙盒核验清单 `M-03` | `Vitest Unit (Node)` + `Manual/Sandbox` | `已实现（切片 2–3：纯 TS 几何与滤波单测已通过；已本地托管 MediaPipe WASM/Pose 模型并实现荧光绿/珊瑚红变色骨骼与动态角度扇形叠加渲染；浏览器端人工视感核验见 M-03）` |
| `FR-05` | `AC-05-2` | `frontend/src/vision/poseRunner.ts`（摄像头轨道释放与沙盒预录/本地上传切换）+ 浏览器沙盒核验清单 `M-04` | `Manual/Sandbox` | `已实现（切片 3：支持实时摄像头、沙盒预录演示流与本地视频上传一键切换、MediaStreamTrack 彻底 stop() 释放及无摄像头/拒权友好降级提示；人工实机切换核验见 M-04）` |
| `FR-06` | `AC-06-1` | `frontend/tests/vision/squatStateMachine.spec.ts::counts_8_reps_detects_3_errors_zero_false_positive_with_jitter` + `frontend/tests/vision/scoringAndAggregator.spec.ts` | `Vitest Unit (纯 Node)` | `已完成（切片 2–3：核心状态机零修改保持全量通过并已接入 AI Trainer 实时循环）` |
| `FR-06` | `AC-06-2` | `frontend/tests/vision/pushupStateMachine.spec.ts::counts_8_reps_detects_3_errors_zero_false_positive` + `frontend/tests/vision/scoringAndAggregator.spec.ts` | `Vitest Unit (纯 Node)` | `已完成（切片 2–3：核心状态机零修改保持全量通过并已接入 AI Trainer 实时循环）` |
| `FR-07` | `AC-07-1` | `frontend/tests/vision/speechCooldown.spec.ts::enforces_4000ms_cooldown_and_graceful_muted_fallback` | `Vitest Unit (纯 Node)` | `已完成（切片 2：4000 ms 冷却窗口精准放行 2 次及静音/无 API 零异常 Toast 降级单测已通过）` |
| `FR-07` | `AC-07-2` | `frontend/src/vision/speechSpeaker.ts` + `frontend/src/pages/TrainerPage.vue` + 浏览器沙盒核验清单 `M-05` | `Manual/Sandbox` | `已实现（切片 3：已接入 Web Speech API 中文语音播报、cancel() 防积压、4.0s 防抖冷却及一键静音降级为滚动提示；浏览器发声核验见 M-05）` |
| `FR-08` | `AC-08-1` | `backend/tests/integration/test_sessions_api.py::test_create_session_persists_snapshots_and_increases_fatigue` + `frontend/tests/sessionsApi.spec.ts` | `Pytest Integration` + `Vitest Unit` | `已完成（切片 3：POST/GET /api/v1/sessions 归档 10 次动作 + 3 张压缩抓拍、完整回读及 quads/glutes 72h 疲劳增量联动已通过）` |
| `FR-08` | `AC-08-2` | `backend/tests/integration/test_sessions_api.py::test_reject_over_5_snapshots_or_over_150kb` + `frontend/src/vision/snapshotCapture.ts` + 浏览器沙盒核验清单 `M-06` | `Pytest Integration` + `Manual/Sandbox` | `已完成后端与前端闭环（切片 3：离屏 Canvas 自动抓拍合成 ≤5 张且 ≤150 KB、后端 422 SNAPSHOT_LIMIT_EXCEEDED / UNSUPPORTED_EXERCISE_FOR_VISION 校验通过，结束本组后自动入库并跳转 /review；人工视感核验见 M-06）` |
| `FR-09` | `AC-09-1` | `backend/tests/unit/test_session_diagnosis_engine.py::test_inflection_point_sequences_a_b_c` | `Pytest Unit (无DB/无网)` | `已完成（切片 3：纯 Python 诊断引擎精确通过序列 A/B/C 力竭拐点判定，0 误差）` |
| `FR-09` | `AC-09-2` | 浏览器沙盒核验清单 `M-07`（ECharts 双纵轴时间轴与力竭拐点珊瑚红标注） | `Manual/Sandbox` | `部分完成（切片 3：SessionReviewPage 已直连后端复盘详情并展示摘要、拐点与抓拍对照；完整 ECharts 双指标时间轴待复盘切片实现）` |
| `FR-10` | `AC-10-1` | 浏览器沙盒核验清单 `M-08`（点击时间轴异常红点联动骨骼抓拍与历史会话切换） | `Manual/Sandbox` | `部分完成（切片 3：历史会话下拉切换与逐次明细联动抓拍/偏差已可用；时间轴红点点击联动待复盘切片实现）` |
| `FR-10` | `AC-10-2` | `backend/tests/integration/test_sessions_api.py::test_session_review_with_and_without_snapshot_reps` | `Pytest Integration` | `已完成（切片 3：带抓拍与超额无抓拍异常 rep 完整角度偏差返回、跨角色隔离 404 均已通过）` |
| `FR-11` | `AC-11-1` | `backend/tests/unit/test_analytics_engine.py::test_deterministic_forecast_and_plateau_overtraining_alerts` | `Pytest Unit (无DB/无网)` | `待后续切片实现` |
| `FR-11` | `AC-11-2` | `backend/tests/integration/test_analytics_audit_api.py::test_trends_alerts_differ_across_personas` + 浏览器沙盒核验清单 `M-09` | `Pytest Integration` + `Manual/Sandbox` | `待后续切片实现` |
| `FR-12` | `AC-12-1` | `backend/tests/integration/test_plan_adaptation_api.py::test_adopt_revision_updates_plan_and_writes_audit_log`（后续合并至 `test_analytics_audit_api.py`） | `Pytest Integration` | `已完成后端 API（切片 4：/api/v1/plans/weekly 7天周课表同步与 /api/v1/analytics/audit-logs 按 adopted_at 严格降序追溯已通过）` |
| `FR-12` | `AC-12-2` | 浏览器沙盒核验清单 `M-10`（审计日志折叠展开与今日待练快捷跳转 AI Trainer） | `Manual/Sandbox` | `待后续切片实现` |
| `NFR-01` | `AC-NFR-01` | `frontend/src/vision/poseRunner.ts`（内置实时与均值 FPS 监视器）+ 浏览器沙盒核验清单 `M-11` | `Manual/Sandbox` | `已实现监测能力（切片 3：工作台左上角实时展示瞬时 FPS 与累计均值 FPS；60 秒实机帧率验收见 M-11）` |
| `NFR-03` | `AC-NFR-02` | `backend/tests/integration/test_performance_sla.py::test_5_read_endpoints_p95_under_200ms` | `Pytest Integration` | `待后续切片实现` |
| `NFR-04` | `AC-NFR-03` | `frontend/tests/vision/decouplingGuard.spec.ts::pure_vision_modules_have_zero_dom_imports` + `backend/tests/unit/test_architecture_boundaries.py::test_layer_dependencies_and_zero_gpu_packages` | `Vitest Unit` + `Pytest Unit` | `已完成（切片 1–4：纯视觉算法模块零 DOM 守卫、后端 engines/api/models 单向 DAG 守卫及零服务端 GPU 依赖守卫持续全量通过）` |
| `NFR-05` | `AC-NFR-04` | `backend/tests/integration/test_migrations_and_seeds.py::test_alembic_upgrade_head_on_empty_sqlite_and_pg_compat` | `Pytest Integration` | `已完成（切片 1：空白 SQLite 迁移、幂等灌数与 PG 兼容静态检查已通过）` |
| `NFR-06`, `NFR-07` | `AC-NFR-05` | `backend/tests/integration/test_sandbox_api.py::test_health_endpoint_reports_ok_and_rule_only_without_api_key` + `frontend/tests/apiContract.spec.ts` + 浏览器暗黑视口巡检 `M-12`（Docker 冒烟为后续可选阶段） | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `部分完成（切片 1–5：/health 探活、契约对齐、本地原生启动、Dashboard & AI Trainer 暗黑布局已通过；全 4 页最终视口巡检待复盘/趋势切片完成，Docker 容器化为后续可选阶段）` |

---

## 2. 分层测试策略

### 2.1 前端 Vitest 单元测试策略（纯 Node 环境，零摄像头、零 DOM）

`frontend/vitest.config.ts` 默认配置 `environment: 'node'`，强制所有 `frontend/tests/vision/**/*.spec.ts` 在无浏览器、无 `jsdom`/`happy-dom` 环境下直接执行，从运行环境层面固化 `AGENTS.md §3.1` 零 DOM 解耦规范。

1. **合成 33 关键点帧序列生成器（`frontend/tests/vision/fixtures/landmarkBuilder.ts`）**：
   - 基于解析几何函数反算 33 个 `NormalizedLandmark` 坐标，无需真实视频或 MediaPipe 模型即可生成精确可控角度轨迹（默认 30 FPS，帧间隔 `33.33 ms`）：
     - **深蹲序列（`AC-06-1`）**：
       - `5` 组标准深蹲周期：膝角按余弦曲线从 `175° -> 88° -> 175°`（波谷保持 4 帧，总周期 `2100 ms`），躯干倾角 `25°`，双髋宽 `0.20`，双膝/双踝水平比 `0.95`；
       - `1` 组深度不足周期：膝角 `175° -> 120° -> 175°`（触发 `SQUAT_INSUFFICIENT_DEPTH`）；
       - `1` 组躯干过度前倾周期：膝角正常 `90°`，波谷前后连续 6 帧躯干倾角 `55°`（触发 `SQUAT_EXCESSIVE_LEAN`）；
       - `1` 组膝盖内扣周期：正面视角双髋宽 `0.20`、双踝宽 `0.22`，波谷连续 6 帧双膝宽 `0.143`（比值 `0.65 < 0.78`，触发 `SQUAT_KNEE_VALGUS`）；
       - `1` 段持续 `2000 ms`（60 帧）站立微抖动噪声：膝角在 `168°–178°` 确定性周期波动（验证 0 误计数）。
     - **俯卧撑序列（`AC-06-2`）**：
       - `5` 组标准俯卧撑：肘角 `172° -> 82° -> 172°`，离心耗时 `900 ms`，身体直线角 `176°`；
       - `1` 组下放不足：肘角 `172° -> 118° -> 172°`（触发 `PUSHUP_INSUFFICIENT_DEPTH`）；
       - `1` 组塌腰/翘臀：连续 6 帧肩-髋-踝夹角 `145°`（触发 `PUSHUP_HIP_SAG_OR_PIKE`）；
       - `1` 组离心过快：从 `< 150°` 到波谷仅 `250 ms`（8 帧），回升 `600 ms`（触发 `PUSHUP_FAST_ECCENTRIC`）。
2. **语音防抖冷却控制器测试（`AC-07-1`）**：
   - 使用显式注入时间戳序列 `0, 500, 1200, 2500, 3900, 4100`（不依赖真实 `setTimeout` 或 `Date.now()`），验证 4000 ms 窗口内精确放行 2 次；同时覆盖 `isMuted = true` 与 `hasSpeechApi = false`，断言 0 异常、语音回调 0 次、Toast 回调 100% 触发。
3. **纯模块解耦静态守卫测试（`decouplingGuard.spec.ts`）**：
   - 扫描 `frontend/src/vision/` 下的全部纯算法文件，静态正则/AST 断言其源码不含 `window`、`document`、`HTMLElement`、`navigator.mediaDevices`、`speechSynthesis`、`requestAnimationFrame`、`performance.now`、`from 'vue'`、`from 'pinia'` 或 `@mediapipe/tasks-vision` 运行时导入。
4. **契约 DTO 类型对齐测试（`apiContract.spec.ts`）**：
   - 校验前端 `services/types.ts` 导出的所有枚举常量（`MUSCLE_GROUP_KEYS`、`FORM_ERROR_CODES`、`STATE_CONSTRAINT_KEYS`、`PERSONA_KEYS`）与 `docs/contracts/api-schema.yaml` 完全一致。
5. **Dashboard 交互逻辑与接口封装测试（`dashboardFormatters.spec.ts`, `dashboardApi.spec.ts`）**：
   - 校验准备度进度环几何计算、本周有效容量聚合、10 肌群三色色值与默认高疲劳肌群自动选中、红/琥珀/绿三态动作建议与过劳预警文案、状态胶囊单选/多选规范序切换、7 种降级原因与 5 种 Diff 变更类型中文映射、`MuscleHeatmapSvg.vue` 10 个标准肌群分区静态完整性，以及 `dashboardApi` / `plansApi` / `useSandboxStore` 角色切换与重置刷新链路。

### 2.2 后端 Pytest 分层测试策略

#### 层级 A：纯领域引擎单元测试（`backend/tests/unit/`，零 DB、零 FastAPI、零网络）

- **`test_fatigue_engine.py`（`AC-02-1`）**：显式注入固定 `now = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)`，测试 `0h / 24h / 48h / 72h / 80h` 衰减单调性与理论值误差 `≤ 0.01`，测试边界向量 `[0, 39, 39.99, 40, 69, 69.99, 70, 100, 130]` 的钳位与三色分级 100% 准确。
- **`test_plan_rules_engine.py`（`AC-03-1`）**：构造基准 35 分钟课表（含深蹲、箭步蹲、俯卧撑、平板支撑），参数化验证 `["time_15min"]`、`["knee_discomfort"]`、`["poor_sleep"]` 及 `["time_15min", "knee_discomfort"]` 组合，严格断言时长上限、高膝压清零、容量降幅 `[20%, 40%]` 与推理标签非空。
- **`test_session_diagnosis_engine.py`（`AC-09-1`）**：按 `AC-09-1` 精确构造序列 A（稳定 -> `None`）、序列 B（连续掉分 -> `6`, `consecutive_score_drop`）、序列 C（耗时 +40% 且得分 70 -> `5`, `duration_spike_low_score`），断言误差 = 0。
- **`test_analytics_engine.py`（`AC-11-1`）**：构造数据集 1（健康渐进 -> 0 预警）、数据集 2（连续 2 周 `±2.5%` -> 触发 `plateau`）、数据集 3（`ACWR = 1.48` 以及连续 3 天 `< 50` 且下滑 10 分双分支 -> 触发 `overtraining`），并重复调用数据集 1 两次断言输出 JSON 字节级一致。
- **`test_architecture_boundaries.py`（`AC-NFR-03`）**：利用 Python `ast` 模块解析 `app/engines/`、`app/api/`、`app/models/` 全部源码：
  - 断言 `app/engines/` 零导入 `fastapi`、`sqlalchemy`、`httpx`、`requests`、`openai`；
  - 断言 `app/api/` 零导入 `app.engines`、`app.repositories`、`sqlalchemy`；
  - 断言 `app/models/` 零导入 `app.schemas`、`app.services`、`app.api`；
  - 断言后端依赖文件中零 GPU/深度学习包（`torch`、`tensorflow`、`mediapipe`、`cuda`）。

#### 层级 B：API 契约与故障注入集成测试（`backend/tests/integration/`）

所有集成测试通过 Pytest Fixture 创建独立临时 SQLite 文件数据库，执行 `alembic upgrade head` + 双角色种子初始化，挂载 FastAPI `TestClient`（或 `httpx.AsyncClient` + `ASGITransport`）运行，测试结束后自动销毁临时库。

- **LLM 故障注入测试（`AC-03-2`, `AC-03-3`）**：
  - 使用 `respx`（或注入自定义 `httpx.MockTransport`）拦截 `POST {LLM_BASE_URL}/chat/completions`，在单条参数化用例中依次注入 4 类故障：
    1. HTTP `500 Internal Server Error` $\rightarrow$ 断言返回 HTTP `200`，`orchestration_source == "rule_fallback"`，`fallback_reason == "http_error"`；
    2. `asyncio.sleep(5.0)` 模拟上游阻塞（超过 `3.0s` 硬超时） $\rightarrow$ 计时断言端到端耗时 `≤ 3.2s`，返回 HTTP `200`，`fallback_reason == "timeout"`；
    3. 截断非法 JSON `{"plan": [invalid` $\rightarrow$ 返回 HTTP `200`，`fallback_reason == "invalid_json"`；
    4. 缺必填字段 JSON `{"title": "test"}` $\rightarrow$ 返回 HTTP `200`，`fallback_reason == "schema_validation_failed"`。
  - **护栏拦截测试（`AC-03-3`）**：在 `overtrained_alert` 角色下，Mock LLM 在 `500 ms` 内返回含高负荷 `squat` 的合法 JSON $\rightarrow$ 断言响应中 `quads` 高负荷动作数 = `0`，`guardrail_triggered is True`，且 `reasoning_tags` 包含红区保护与护栏修正标签。
- **P95 延迟 SLA 测试（`AC-NFR-02`）**：对 `/dashboard/overview`、`/dashboard/fatigue-heatmap`、`/sessions/{id}`、`/analytics/trends`、`/analytics/audit-logs` 各连续请求 20 次，计算第 95 百分位耗时断言 `≤ 200 ms` 且状态码全部 `200`。
- **Alembic 迁移与方言兼容性测试（`AC-NFR-04`）**：在空白 SQLite 路径执行 `alembic upgrade head` 与种子脚本，同时静态检查迁移脚本不含 SQLite 专有 `AUTOINCREMENT` 或非标准列类型。

### 2.3 人工/沙盒端到端验收清单（`M-01` ~ `M-12`）

针对浏览器视觉渲染、摄像头轨道释放、Web Speech 发声、ECharts 交互与桌面响应式排版等强感官指标，每次里程碑交付前在 Chrome/Edge 稳定版按 `M-01` ~ `M-12` 顺序逐项勾选（对应 `docs/02-acceptance-criteria.md` 中全部 `[Manual/Sandbox]` 项）。

### 2.4 反作弊与质量门禁铁律（`AGENTS.md §6.2`）

- 严禁通过删除断言、添加 `skip`、硬编码测试分支或放宽阈值绕过失败；
- 任何测试失败必须定位根因修复；若发现与文档规格冲突，立即暂停并执行“停步提议协议”。

---

## 3. 代码质量规范与 CI 流水线规划（`.github/workflows/ci.yml`）

### 3.1 静态分析与格式化基线

| 端侧 | 工具 | 配置文件 | 强制门禁命令 |
| :--- | :--- | :--- | :--- |
| 前端 TypeScript | `vue-tsc` (strict mode) | `frontend/tsconfig.json` | `npx vue-tsc --noEmit` |
| 前端代码规范 | ESLint 9 (Flat Config + Vue3/TS) | `frontend/eslint.config.js` | `npm run lint`（0 error） |
| 前端单元测试 | Vitest (纯 Node 默认环境) | `frontend/vitest.config.ts` | `npx vitest run` |
| 前端生产构建 | Vite | `frontend/vite.config.ts` | `npm run build` |
| 后端代码规范 | Ruff (`E, F, I, B, UP`) | `backend/pyproject.toml` | `ruff check app tests`（0 error） |
| 后端自动化测试 | Pytest + pytest-asyncio + coverage | `backend/pyproject.toml` | `pytest -v`（100% 通过） |
| 契约与迁移 | OpenAPI YAML 语法校验 + Alembic | `docs/contracts/api-schema.yaml` | 解析校验 + 空白库 `alembic upgrade head` |

### 3.2 `.github/workflows/ci.yml` 流水线设计

触发条件：`push`（`main` / `develop` 分支）与 `pull_request`（面向 `main`）。流水线规划为 3 个核心本地门禁阶段（Docker 容器化冒烟作为后续可选阶段按需启用）：

```yaml
# .github/workflows/ci.yml 规划蓝图（开发阶段落地）
name: CI Quality Gate

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]

jobs:
  frontend-gate:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: frontend
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
          cache-dependency-path: frontend/package-lock.json
      - run: npm ci
      - run: npx vue-tsc --noEmit
      - run: npm run lint
      - run: npx vitest run
      - run: npm run build

  backend-gate:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: backend
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pip install -r requirements.txt -r requirements-dev.txt
      - run: ruff check app tests
      - name: Verify clean SQLite migration & seed
        env:
          DATABASE_URL: sqlite:///./ci_verify.db
        run: |
          alembic upgrade head
          python -m app.seeds.init_db
          rm -f ci_verify.db
      - name: Run unit & integration test suite
        run: pytest -v --tb=short

  openapi-contract-gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pip install pyyaml openapi-spec-validator
      - name: Validate OpenAPI 3.1 schema syntax & spec compliance
        run: |
          python -c "import yaml; from openapi_spec_validator import validate; spec=yaml.safe_load(open('docs/contracts/api-schema.yaml', encoding='utf-8')); validate(spec); print('OpenAPI 3.1 valid:', spec['info']['version'])"

  # docker-build-verify（后续可选容器化阶段按需启用）
  # docker-build-verify:
  #   runs-on: ubuntu-latest
  #   needs: [frontend-gate, backend-gate, openapi-contract-gate]
  #   steps:
  #     - uses: actions/checkout@v4
  #     - run: docker compose up -d --build && docker compose down -v
```
