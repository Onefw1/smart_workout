# 03 — 软件体系结构设计 (`smart-fitness-coach`)

- **文档版本**：v1.3（个人画像头像档案 + 小红书攻略提纯与 7 天周计划生成闭环版）
- **上游事实来源**：
  - [AGENTS.md](../AGENTS.md)
  - [01-requirements.md](./01-requirements.md)
  - [02-acceptance-criteria.md](./02-acceptance-criteria.md)
- **强绑定契约文件**：[api-schema.yaml](./contracts/api-schema.yaml)（OpenAPI 3.1）

---

## 1. 架构设计原则与硬性边界

本系统严格遵循 `AGENTS.md` 定义的工程总纲，围绕**端侧视觉零云端 GPU**、**前后端核心算法强解耦**、**单向分层依赖**与**AI 编排 3 秒硬超时零中断降级**四大核心原则构建：

1. **计算下沉与隐私边界（`NFR-01`, `NFR-04`）**：MediaPipe Pose Landmarker（33 关键点）模型与 WASM 运行时静态托管于前端 `public/mediapipe/`，视频解码、姿态推理、Canvas 骨骼渲染与语音合成 100% 在浏览器端完成；逐帧推理与预览原始帧不上传后端，仅在用户主动确认归档时传输限量压缩异常抓拍图（单组 `≤ 5` 张，单张解码后 `≤ 150 KB`）以及实时摄像头模式下用户点击「开始记录」并「结束记录」后生成的合成标注训练录像（WebM/MP4，单文件 `≤ 64 MiB`、有效时长 `≤ 10 min`，后端仅校验并原样存储，不转码）。
2. **前端纯算法零 DOM 解耦（`AGENTS.md §3.1`）**：`frontend/src/vision/` 拆分为**纯 TypeScript 生物力学算法层**（几何角度、策略模式动作注册表 `exerciseRegistry.ts`、6 个计次动作状态机、14 条错误规则、评分与语音冷却控制器）与**浏览器适配层**（MediaPipe 加载、媒体流切换、按注册表配置的 Canvas 绘制、离屏抓拍与 `speechSynthesis` 发声）。纯算法层严禁引用任何 DOM/BOM、Vue/Pinia 或 MediaPipe 运行时对象，确保在纯 Node Vitest 环境中离线可测。
3. **后端单向 DAG 四层架构（`AGENTS.md §3.2–§3.3`）**：
   - `api/`（路由层） $\rightarrow$ `services/`（应用服务编排层） $\rightarrow$ `engines/`（纯 Python 确定性计算引擎） & `repositories/`（数据仓储层） $\rightarrow$ `models/`（SQLAlchemy 2.0 ORM 实体）。
   - `schemas/`（Pydantic v2 值对象与 DTO）作为跨层契约供 `api`、`services`、`engines` 共享；`models/` 不依赖任何上层。
   - `engines/` 零 FastAPI、零 SQLAlchemy、零网络、零隐式时钟/随机源依赖；`api/` 严禁编写业务逻辑、直调 `engines/` 或直连数据库。
4. **混合 AI 编排可靠性（`NFR-02`, `AGENTS.md §4`）**：`services/` 调用外部 OpenAI 兼容接口进行 Dashboard 单日微调强制设定 `≤ 3.0s` 硬超时，进行整周计划生成（`POST /api/v1/plans/generate-weekly`）采用分阶段超时（外部攻略搜索与公开 SSR 解析总超时 `≤ 4.0s`、整周 LLM 提纯汇总 `≤ 8.0s`）；所有返回内容经 Pydantic v2 严格校验及 `engines/` 确定性安全护栏复核；任何异常、登录墙/风控限制或不可修复违例均无缝降级（采集回退搜索摘要/用户粘贴/精选攻略库；编排回退纯 Python 规则引擎），始终返回合法 HTTP 200 结构。
5. **数据库可移植性（`NFR-05`）**：默认 SQLite 零配置运行，ORM 实体与 Alembic 迁移脚本严守 ANSI SQL / PostgreSQL 兼容规范，通过切换 `DATABASE_URL` 即可平滑迁移至 PostgreSQL。

---

## 2. 系统总体架构图

```mermaid
flowchart TB
    subgraph Browser["浏览器客户端 (Vue 3 + TypeScript + Vite + Tailwind CSS)"]
        subgraph UILayer["前端 UI 与全局状态层"]
            Pages["5 个核心页面视图 (src/pages)\nDashboard / 画像与计划 / AI Trainer / Session Review / Analytics & Plan"]
            Components["可复用展示与交互组件 (src/components)\n10肌群前后SVG热力图 / Diff卡片 / ECharts 5 图表 / 审计日志"]
            Stores["Pinia 全局状态 (src/stores)\n当前沙盒角色 persona_key / 活跃会话状态"]
            HttpClient["统一 API 客户端与 DTO (src/services)\n严格映射 api-schema.yaml"]
        end

        subgraph VisionLayer["端侧视觉推理与生物力学层 (src/vision)"]
            VisionAdapter["浏览器视觉适配层\nMediaPipe Pose Landmarker (WASM)\n摄像头/预录沙盒视频源切换\nCanvas 变色骨骼与角度扇形 / 离屏抓拍 / Web Speech API"]
            PureVision["纯 TS 生物力学算法核心 (零 DOM/BOM 依赖)\n33关键点向量夹角 / 6 类计次动作策略注册表与状态机\n14 条实时错误规则 / 单次评分 / 语音防抖冷却控制器"]
            SandboxAssets["静态本地资产 (public/)\nmediapipe WASM与模型 / sandbox 预录测试视频流"]
        end
    end

    subgraph Backend["FastAPI 后端服务 (Python 3.11+ / 零服务端 GPU)"]
        ApiLayer["API 路由层 (app/api)\n路由声明 / Pydantic v2 鉴参 / 统一错误信封"]
        ServiceLayer["应用服务编排层 (app/services)\n用例编排 / 事务控制 / OpenAI 兼容调用 (<=3.0s) / 降级切换"]
        EngineLayer["纯 Python 计算引擎层 (app/engines - 零框架/零DB/零网络)\n72h肌群指数衰减与准备度 / 伤病护栏与规则重排\n力竭拐点诊断 / 4周聚合与2周外推及风险预警"]
        RepoLayer["数据仓储层 (app/repositories)\n唯一允许执行 SQLAlchemy 2.0 读写操作"]
        ModelLayer["ORM 实体层 (app/models) + Alembic 迁移\n兼容 SQLite 与 PostgreSQL"]
        SeedModule["演示沙盒种子模块 (app/seeds)\nnormal_trainee 与 overtrained_alert 隔离快照及重置"]
        SchemaLayer["Pydantic v2 契约模型 (app/schemas)\n跨 api / services / engines 共享"]
    end

    subgraph DataAndExternal["持久层与外部 AI 适配"]
        Database[("关系型数据库\nSQLite (默认) / PostgreSQL (兼容)")]
        ExternalLLM["OpenAI 兼容 LLM 接口\nDeepSeek / Qwen 等 (可选配置, 无Key自动降级)"]
    end

    Pages --> Components
    Pages --> Stores
    Pages --> HttpClient
    Pages --> VisionAdapter
    SandboxAssets --> VisionAdapter
    VisionAdapter -- "单向注入 (landmarks, timestampMs)" --> PureVision
    PureVision -- "状态机事件 / 错误码 / 评分 / 渲染指令" --> VisionAdapter

    HttpClient -- "HTTPS / REST JSON (/api/v1/*, /health)" --> ApiLayer
    ApiLayer --> ServiceLayer
    ServiceLayer --> EngineLayer
    ServiceLayer --> RepoLayer
    ServiceLayer --> SeedModule
    RepoLayer --> ModelLayer
    SeedModule --> RepoLayer
    ModelLayer --> Database
    ServiceLayer -- "HTTP POST (硬超时 <= 3.0s, JSON Schema)" --> ExternalLLM
    ApiLayer -. "引用 DTO" .-> SchemaLayer
    ServiceLayer -. "引用 DTO" .-> SchemaLayer
    EngineLayer -. "引用值对象" .-> SchemaLayer
```

### 2.1 核心跨端数据流

1. **沙盒状态总览与热力图流（`FR-01`, `FR-02`）**：前端顶栏切换 `persona_key` $\rightarrow$ Pinia Store 更新并触发页面刷新 $\rightarrow$ `GET /api/v1/dashboard/overview` 与 `GET /api/v1/dashboard/fatigue-heatmap` $\rightarrow$ `services` 通过 `repositories` 拉取近 72h `muscle_fatigue_logs` $\rightarrow$ 传入 `engines/fatigue.py`（显式注入 `now`）计算 10 肌群残余疲劳、三色等级、恢复时长与综合准备度 $\rightarrow$ 前端渲染 KPI 与前后视图 SVG 热力图。
2. **混合自适应课表重排流（`FR-03`, `FR-04`）**：用户勾选快捷状态胶囊 $\rightarrow$ `POST /api/v1/plans/adapt` $\rightarrow$ `engines/plan_rules.py` 前置过滤红区肌群与伤病禁忌 $\rightarrow$ `services/llm_client.py` 限时 `≤ 3.0s` 请求 LLM $\rightarrow$ Pydantic v2 校验 + `engines/plan_rules.py` 安全护栏复核（异常/超时无缝切回确定性规则引擎） $\rightarrow$ 写入 `plan_revisions(status='proposed')` 返回 Diff 卡片 $\rightarrow$ 用户点击采纳 $\rightarrow$ `POST /api/v1/plans/revisions/{revision_id}/adopt` 原子更新 `workout_plans` 并将 `plan_revisions.status` 置为 `adopted`。
3. **端侧视觉训练与复盘归档流（`FR-05` ~ `FR-10`）**：浏览器本地视频流（摄像头或 `public/sandbox/` 预录视频） $\rightarrow$ MediaPipe Pose 提取 33 关键点 $\rightarrow$ 纯 TS 状态机实时判定计数/错误/得分 $\rightarrow$ Overlay Canvas 实时渲染变色骨骼与角度扇形 + Web Speech 冷却播报 + 离屏 Canvas 自动截取最多 5 张压缩异常帧；实时摄像头另经纯 TS 记录状态机（`preview → recording ⇄ paused → completed`）在记录期间合成标注画面（摄像头镜像帧 + 骨骼 + 角度扇形）并由 `MediaRecorder` 录制 $\rightarrow$ 用户结束记录/本组 $\rightarrow$ `POST /api/v1/sessions` $\rightarrow$ `engines/session_diagnosis.py` 计算综合分、力竭拐点与短板诊断 $\rightarrow$ 原子写入 `training_sessions`、`rep_metrics` 与增量 `muscle_fatigue_logs` $\rightarrow$ 若存在合成录像则 `POST /api/v1/sessions/{session_id}/recording` 上传原始二进制并落盘至 `data/recordings/` $\rightarrow$ 前端跳转 Session Review 渲染双指标时间轴、抓拍联动与录像回放（`GET /api/v1/sessions/{session_id}/recording`）。
4. **周期双轨趋势与审计追溯流（`FR-11`, `FR-12`）**：进入 Analytics & Plan $\rightarrow$ 并行请求 `GET /api/v1/analytics/trends`、`GET /api/v1/plans/weekly` 与 `GET /api/v1/analytics/audit-logs` $\rightarrow$ `engines/analytics.py` 聚合近 4 周实测并确定性外推未来 2 周趋势、评估平台期与过劳风险预警 $\rightarrow$ 渲染实虚双轨 ECharts 与可展开审计日志。
5. **个人画像与小红书攻略 7 天计划生成流（`FR-13`, `FR-14`）**：进入 `/plan`（Profile & Plan 整合页） $\rightarrow$ 通过 `GET/PUT /api/v1/profile` 读取/维护个人画像与头像（前端离屏 Canvas 裁剪压缩 `≤ 120 KB`，后端校验 `≤ 150 KB`） $\rightarrow$ 点击“生成 7 天专属计划”调用 `POST /api/v1/plans/generate-weekly` $\rightarrow$ `services/xhs_collector.py` 执行可插拔搜索（Bocha/Tavily）与公开 SSR HTML 尽力抓取（仅 `https`、默认白名单 `xiaohongshu.com`/`xhslink.com`、逐跳 DNS 公网 IP 校验、手动重定向最多 3 跳、Cookie 仅限小红书官方域、候选 URL ≤ 5 且单响应 ≤ 2 MiB；遇不合规 URL/登录墙/超时自动回退搜索摘要/用户粘贴/精选攻略库并记录降级原因） $\rightarrow$ `services/weekly_plan_service.py` 调用 LLM 结构化提纯汇总（异常回退 `engines/weekly_planner.py`） $\rightarrow$ `engines/weekly_planner.py`（画像约束 `profile_constraints.py`、SSR 解析 `xhs_ssr_extract.py`、动作别名对齐 `exercise_alignment.py`、精选攻略库 `curated_guides.py` 四个纯 Python 叶子模块）完成口语动作别名对齐（`EXERCISE_CATALOG`）、个人画像长期约束与 72h 红区疲劳安全护栏、保留本周 `completed` 天并持久化 `weekly_plan_proposals(status='proposed')` $\rightarrow$ 用户点击采纳 $\rightarrow$ `POST /api/v1/plans/weekly-proposals/{proposal_id}/adopt` 原子覆盖非 `completed` 日课表并同步写入 `plan_revisions` 审计记录。

---

## 3. 前端模块化架构与页面映射

| 模块目录 | 职责与核心文件 | 约束说明 |
| :--- | :--- | :--- |
| `frontend/src/pages/` | 5 个一级页面：`DashboardPage.vue`、`ProfilePlanPage.vue`（`/plan` 整合页）、`TrainerPage.vue`、`SessionReviewPage.vue`、`AnalyticsPlanPage.vue` | 仅负责视图装配、状态订阅与事件分发；禁止直接写裸 `fetch` 或生物力学公式 |
| `frontend/src/components/` | **布局**：`AppShell.vue`、`SideNavRail.vue`、`TopSandboxBar.vue`（联动展示当前角色头像）<br>**Dashboard**：`ReadinessKpiStrip.vue`、`MuscleHeatmapSvg.vue`、`StateCapsuleSelector.vue`、`PlanDiffCard.vue`<br>**画像与周计划**：`UserProfileCard.vue`、`AvatarPickerModal.vue`（或内联头像选择器 + 纯 TS 裁剪/预设工具 `profileFormatters.ts` / `avatarUtils.ts`）、`WeeklyPlanGenerator.vue`、`GuideSourceList.vue`<br>**复盘/趋势/课表**：`RepTimelineChart.vue`、`DualTrackTrendChart.vue`、`WeeklyPlanGrid.vue`、`AuditLogAccordion.vue`<br>**通用输入**：`NumericStepperInput.vue` + 纯 TS 控制器 `numericStepper.ts`<br>**纯 TS 格式化**：`dashboardFormatters.ts`、`reviewFormatters.ts`、`analyticsFormatters.ts`、`profileFormatters.ts` | 纯展示/受控交互组件；统一样式遵循双主题 token（默认亮色、`html.dark` 暗黑，均满足 WCAG AA `≥ 4.5:1`），禁止散落硬编码色值 |
| `frontend/src/components/heatmap3d/` | **纯 TS 数据与规则**：`muscleBody3dLayout.ts`（程序化底模与 10 肌群图元常量布局）、`muscleBody3dMapping.ts`（网格命名、三色材质样式、红区呼吸与最短路径方位角插值）<br>**three.js 适配层**：`muscleBody3dScene.ts`（`MuscleBody3dScene` 渲染、Raycaster 拾取、OrbitControls 与资源释放）<br>**Vue 适配层**：`MuscleBody3dStage.vue`（canvas 挂载、WebGL 检测回退、指针事件节流与生命周期） | 仅由 `MuscleHeatmapSvg.vue` 通过 `defineAsyncComponent` 动态懒加载并拆分为独立 chunk；纯 TS 文件严禁导入 `three`、Vue 或 DOM/BOM；不使用外部模型素材 |
| `frontend/src/vision/` | **纯算法**：`types.ts`、`geometry.ts`、`exerciseRegistry.ts`、`squatStateMachine.ts`、`pushupStateMachine.ts`、`bicepCurlStateMachine.ts`、`shoulderPressStateMachine.ts`、`lungeStateMachine.ts`、`gluteBridgeStateMachine.ts`、`scoring.ts`、`repAggregator.ts`、`speechCooldown.ts`、`playbackClock.ts`（演示播放有效时钟/暂停/定位纯状态机）、`cameraRecordingSession.ts`（实时摄像头记录阶段状态机）、`monotonicTimestamp.ts`（MediaPipe 输入单调时间戳分配器）<br>**浏览器适配**：`poseRunner.ts`、`skeletonRenderer.ts`、`snapshotCapture.ts`、`speechSpeaker.ts`、`cameraCompositeRecorder.ts`（离屏合成画布 + `MediaRecorder` 适配） | 纯算法文件严禁导入 DOM/BOM/Vue/Pinia/MediaPipe 实例；所有时间戳显式传参 |
| `frontend/src/services/` | `httpClient.ts`、`types.ts`、`systemApi.ts`、`sandboxApi.ts`、`profileApi.ts`、`dashboardApi.ts`、`plansApi.ts`、`sessionsApi.ts`、`analyticsApi.ts` | 字段名与枚举 100% 对齐 `docs/contracts/api-schema.yaml` |
| `frontend/src/stores/` | `sandboxStore.ts`（当前角色、角色列表、头像同步与重置状态）、`trainerStore.ts`（预选动作、最近归档会话 ID）、`themeStore.ts`（主题 `light`/`dark`，默认 `light`，`localStorage` 持久化，`themeRevision` 驱动图表与 3D 重绘） | 管理跨页面共享状态与沙盒角色联动刷新；主题切换不触发任何后端请求、不受沙盒重置影响 |

#### 3.1 双主题样式架构

- **语义 token 层**：`frontend/src/style.css` 以 CSS 变量定义 `:root`（亮色，Linear 浅灰白）与 `html.dark`（暗黑，Linear 石墨黑）两套值；`tailwind.config.js` 将 `linear-*`、`tint` 等颜色映射到 `rgb(var(--token) / <alpha-value>)`。组件仍使用 `bg-linear-panel` 等语义类，主题切换只切换 `html` 上的 `dark` 类。
- **状态与防闪烁**：`themeStore.ts` 读写 `localStorage`（键 `sfc:theme`）并同步 `document.documentElement.classList`；`index.html` 内联首屏前置脚本在应用挂载前套用已存主题。默认亮色，不读取 `prefers-color-scheme` 自动覆盖用户选择。
- **可视化调色板注入**：ECharts option、3D 场景光照/材质、SVG 热力图与训练页 Canvas 叠加层均从 `themeStore` 派生调色板（纯 TS 调色板模块可离线单测），随 `themeRevision` 重绘；`frontend/src/vision/` 纯算法模块保持零 DOM 耦合，渲染配色由适配层注入。
- **内容边界**：6 款 SVG 预设头像与预录沙盒视频本身属于内容资源，不随主题重绘；仅其容器边框与背景走主题 token。

---

## 4. 数据库设计与 ER 图

### 4.1 实体关系图（ER Diagram）

```mermaid
erDiagram
    USERS ||--o{ WORKOUT_PLANS : "owns daily plans"
    USERS ||--o{ PLAN_REVISIONS : "has audit revisions"
    USERS ||--o{ WEEKLY_PLAN_PROPOSALS : "generates weekly drafts"
    USERS ||--o{ TRAINING_SESSIONS : "completes sessions"
    USERS ||--o{ MUSCLE_FATIGUE_LOGS : "accumulates load"
    WORKOUT_PLANS ||--o{ PLAN_REVISIONS : "revised by"
    WORKOUT_PLANS ||--o{ TRAINING_SESSIONS : "optionally links"
    TRAINING_SESSIONS ||--|{ REP_METRICS : "contains reps"
    TRAINING_SESSIONS ||--o{ MUSCLE_FATIGUE_LOGS : "generates fatigue"

    USERS {
        integer id PK
        varchar persona_key UK "normal_trainee | overtrained_alert"
        varchar display_name
        text description
        varchar fitness_level "beginner|intermediate|advanced"
        boolean is_active
        double baseline_weekly_load
        text avatar_data "preset:* or data:image/* <= 150KB"
        varchar gender "male|female|other|prefer_not_to_say"
        smallint age "14..85"
        double height_cm "120..230"
        double weight_kg "30..200"
        varchar primary_goal "fat_loss|muscle_gain|posture_correction|core_strength|recovery_wellness"
        varchar custom_goal_note
        smallint weekly_training_days "2..6"
        smallint session_duration_min "15..90"
        json available_equipment
        json chronic_injuries
        timestamptz created_at
        timestamptz updated_at
    }

    WEEKLY_PLAN_PROPOSALS {
        integer id PK
        integer user_id FK
        varchar status "proposed|adopted|discarded"
        json profile_snapshot
        varchar custom_goal_input
        json source_guides
        json extracted_insights
        json pipeline_stages
        varchar orchestration_source "llm|rule_fallback"
        varchar fallback_reason
        boolean guardrail_triggered
        json guardrail_notes
        json before_week
        json after_week
        json day_diffs
        integer latency_ms
        timestamptz created_at
        timestamptz adopted_at
    }

    WORKOUT_PLANS {
        integer id PK
        integer user_id FK
        date plan_date
        smallint day_of_week "1..7"
        varchar title
        varchar status "completed|scheduled_today|adjusted|upcoming|rest"
        integer estimated_duration_min
        double total_volume_score
        json target_muscles
        json exercises
        timestamptz created_at
        timestamptz updated_at
    }

    PLAN_REVISIONS {
        integer id PK
        integer user_id FK
        integer workout_plan_id FK
        date plan_date
        varchar status "proposed|adopted|discarded"
        json constraints
        varchar custom_note
        varchar orchestration_source "llm|rule_fallback"
        varchar fallback_reason
        boolean guardrail_triggered
        json guardrail_notes
        json reasoning_tags
        text explanation
        json physiological_snapshot
        json before_plan
        json after_plan
        json diff_items
        integer duration_delta_min
        double volume_delta_pct
        integer latency_ms
        timestamptz created_at
        timestamptz adopted_at
    }

    TRAINING_SESSIONS {
        integer id PK
        integer user_id FK
        integer workout_plan_id FK
        varchar exercise_code "squat|pushup|bicep_curl|shoulder_press|lunge|glute_bridge"
        varchar exercise_name
        varchar input_source "camera|sandbox_video"
        timestamptz started_at
        timestamptz ended_at
        integer total_duration_ms
        integer valid_reps
        double overall_score
        double baseline_score
        double baseline_duration_ms
        integer inflection_rep_index
        varchar inflection_reason
        double session_load_score
        smallint rpe_score "nullable 1..10"
        json error_summary
        text weakness_summary
        text next_set_advice
        varchar recording_path "nullable relative file in data/recordings"
        varchar recording_mime_type "nullable video/webm|video/mp4"
        integer recording_size_bytes "nullable <= 64MiB"
        integer recording_duration_ms "nullable <= 600000"
        timestamptz created_at
    }

    REP_METRICS {
        integer id PK
        integer session_id FK
        integer rep_index "1..N"
        double quality_score
        integer duration_ms
        integer eccentric_ms
        double min_primary_angle_deg
        double max_trunk_lean_deg
        double min_body_line_angle_deg
        double min_knee_ankle_ratio
        json error_codes
        json angle_deviations
        boolean is_anomalous
        boolean is_inflection_point
        varchar snapshot_path
        text snapshot_data_url
        varchar snapshot_mime_type
        integer snapshot_size_bytes
    }

    MUSCLE_FATIGUE_LOGS {
        integer id PK
        integer user_id FK
        integer session_id FK
        varchar muscle_key "10 standard muscles"
        varchar exercise_code
        varchar stimulus_source
        varchar role "primary|secondary"
        double raw_volume
        double muscle_weight
        double initial_fatigue_delta
        timestamptz recorded_at
    }
```

### 4.2 核心数据表字段与约束定义（PostgreSQL / SQLite 双兼容）

> **方言兼容性约束**：所有 ORM 模型使用 SQLAlchemy 2.0 标准类型（`Integer`、`SmallInteger`、`String(n)`、`Text`、`Float`/`Double`、`Boolean`、`Date`、`DateTime(timezone=True)`、`JSON`），主键使用默认整数自增映射（不写 SQLite 专有 `AUTOINCREMENT` 关键字），布尔值显式使用 `True/False`，所有时间统一以 UTC 存储。

#### 表 1：`users`（演示沙盒角色表）

| 字段名 | 数据类型 | 空值 | 键与约束 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NOT NULL | `PRIMARY KEY` | 自增主键 |
| `persona_key` | `VARCHAR(32)` | NOT NULL | `UNIQUE`, `CHECK (persona_key IN ('normal_trainee','overtrained_alert'))` | 沙盒角色唯一标识 |
| `display_name` | `VARCHAR(64)` | NOT NULL | — | 角色展示名（正常训练者 / 连续过劳预警者） |
| `description` | `TEXT` | NOT NULL | — | 角色画像说明 |
| `fitness_level` | `VARCHAR(32)` | NOT NULL | — | 训练水平标签（如 `intermediate`） |
| `is_active` | `BOOLEAN` | NOT NULL | DEFAULT `false` | 当前全局默认激活沙盒角色标记 |
| `baseline_weekly_load` | `DOUBLE PRECISION` | NOT NULL | `CHECK (baseline_weekly_load >= 0)` | 角色基准周负荷参考值 |
| `avatar_data` | `TEXT` | NULL | — | 头像标识（`preset:<key>` 或压缩 Data URL `data:image/jpeg\|webp\|png;base64,...`，解码上限 `150 KB`） |
| `gender` | `VARCHAR(24)` | NOT NULL | DEFAULT `'prefer_not_to_say'`, `CHECK (gender IN ('male','female','other','prefer_not_to_say'))` | 性别 |
| `age` | `SMALLINT` | NOT NULL | DEFAULT `26`, `CHECK (age BETWEEN 14 AND 85)` | 年龄（岁） |
| `height_cm` | `DOUBLE PRECISION` | NOT NULL | DEFAULT `172.0`, `CHECK (height_cm BETWEEN 120 AND 230)` | 身高（cm） |
| `weight_kg` | `DOUBLE PRECISION` | NOT NULL | DEFAULT `68.0`, `CHECK (weight_kg BETWEEN 30 AND 200)` | 体重（kg） |
| `primary_goal` | `VARCHAR(32)` | NOT NULL | DEFAULT `'fat_loss'`, `CHECK (primary_goal IN ('fat_loss','muscle_gain','posture_correction','core_strength','recovery_wellness'))` | 长期主训练目标 |
| `custom_goal_note` | `VARCHAR(300)` | NULL | — | 自定义训练目标补充说明 |
| `weekly_training_days` | `SMALLINT` | NOT NULL | DEFAULT `4`, `CHECK (weekly_training_days BETWEEN 2 AND 6)` | 每周计划训练天数 |
| `session_duration_min` | `SMALLINT` | NOT NULL | DEFAULT `35`, `CHECK (session_duration_min BETWEEN 15 AND 90)` | 单次可用训练时长（分钟） |
| `available_equipment` | `JSON` | NOT NULL | — | 可用器械数组（`EquipmentKey[]`，默认 `["bodyweight"]`） |
| `chronic_injuries` | `JSON` | NOT NULL | — | 长期慢性伤病/敏感部位数组（`ChronicInjuryKey[]`，默认 `[]`） |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 创建时间（UTC） |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 更新时间（UTC） |

#### 表 2：`workout_plans`（每日/周训练课表）

| 字段名 | 数据类型 | 空值 | 键与约束 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NOT NULL | `PRIMARY KEY` | 课表记录主键 |
| `user_id` | `INTEGER` | NOT NULL | `FK -> users(id) ON DELETE CASCADE` | 所属沙盒角色 |
| `plan_date` | `DATE` | NOT NULL | `UNIQUE(user_id, plan_date)` | 计划日期（周一至周日） |
| `day_of_week` | `SMALLINT` | NOT NULL | `CHECK (day_of_week BETWEEN 1 AND 7)` | 星期几（1=周一 … 7=周日） |
| `title` | `VARCHAR(128)` | NOT NULL | — | 当日训练主题（如“下肢与核心力量”） |
| `status` | `VARCHAR(32)` | NOT NULL | `CHECK (status IN ('completed','scheduled_today','adjusted','upcoming','rest'))` | 课表状态 |
| `estimated_duration_min` | `INTEGER` | NOT NULL | `CHECK (estimated_duration_min >= 0)` | 预计总时长（分钟） |
| `total_volume_score` | `DOUBLE PRECISION` | NOT NULL | `CHECK (total_volume_score >= 0)` | 计划总有效容量分 |
| `target_muscles` | `JSON` | NOT NULL | — | 目标肌群标识数组（`MuscleGroupKey[]`） |
| `exercises` | `JSON` | NOT NULL | — | 有序训练动作清单（`PlanExerciseItem[]`） |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 创建时间 |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 最后更新时间 |

- **索引**：`idx_workout_plans_user_date (user_id, plan_date)`。

#### 表 3：`plan_revisions`（课表调优草案与不可篡改审计日志表）

| 字段名 | 数据类型 | 空值 | 键与约束 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NOT NULL | `PRIMARY KEY` | 调优版本/审计记录主键（`revision_id`） |
| `user_id` | `INTEGER` | NOT NULL | `FK -> users(id) ON DELETE CASCADE` | 所属沙盒角色 |
| `workout_plan_id` | `INTEGER` | NOT NULL | `FK -> workout_plans(id) ON DELETE CASCADE` | 关联目标日课表 |
| `plan_date` | `DATE` | NOT NULL | — | 调整对应的计划日期 |
| `status` | `VARCHAR(24)` | NOT NULL | `CHECK (status IN ('proposed','adopted','discarded'))` | `proposed`=待确认草案；`adopted`=已采纳（进入审计日志）；`discarded`=已放弃 |
| `constraints` | `JSON` | NOT NULL | — | 触发的状态约束胶囊数组（`StateConstraintKey[]`） |
| `custom_note` | `VARCHAR(200)` | NULL | — | 可选自定义补充约束文本 |
| `orchestration_source` | `VARCHAR(24)` | NOT NULL | `CHECK (orchestration_source IN ('llm','rule_fallback'))` | 编排决策来源（API DTO 同步派生只读布尔字段 `is_fallback`） |
| `fallback_reason` | `VARCHAR(64)` | NULL | — | 触发降级的原因枚举（LLM 成功时为 `NULL`） |
| `guardrail_triggered` | `BOOLEAN` | NOT NULL | DEFAULT `false` | 是否触发确定性安全护栏修正/拦截 |
| `guardrail_notes` | `JSON` | NOT NULL | — | 安全护栏拦截明细说明数组 |
| `reasoning_tags` | `JSON` | NOT NULL | — | 结构化推理依据标签数组（如 `["[膝盖微痛保护]","[规则引擎兜底]"]`） |
| `explanation` | `TEXT` | NOT NULL | — | 可解释中文调整综述 |
| `physiological_snapshot` | `JSON` | NOT NULL | — | 调整时刻生理快照（综合准备度、等级、红区/琥珀区肌群列表） |
| `before_plan` | `JSON` | NOT NULL | — | 调整前完整课表快照（`PlanSnapshot`） |
| `after_plan` | `JSON` | NOT NULL | — | 调整后完整课表快照（`PlanSnapshot`） |
| `diff_items` | `JSON` | NOT NULL | — | 逐动作结构化 Diff 明细数组（`PlanDiffItem[]`） |
| `duration_delta_min` | `INTEGER` | NOT NULL | — | 总预计时长变化量（分钟，负数为压缩） |
| `volume_delta_pct` | `DOUBLE PRECISION` | NOT NULL | — | 总容量变化百分比（如 `-30.0` 表示下调 30%） |
| `latency_ms` | `INTEGER` | NOT NULL | `CHECK (latency_ms >= 0)` | 编排端到端处理耗时（毫秒） |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 草案生成时间 |
| `adopted_at` | `TIMESTAMP WITH TIME ZONE` | NULL | — | 采纳生效时间（仅 `adopted` 非空，审计日志按此倒序） |

- **索引**：`idx_plan_revisions_audit (user_id, status, adopted_at DESC)`、`idx_plan_revisions_plan (workout_plan_id)`。
- **不可篡改约束**：服务层禁止对 `status = 'adopted'` 的记录执行任何 `UPDATE`（仅在沙盒重置接口中按角色清理重置）。

#### 表 4：`training_sessions`（单组训练会话归档表）

| 字段名 | 数据类型 | 空值 | 键与约束 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NOT NULL | `PRIMARY KEY` | 训练会话主键（`session_id`） |
| `user_id` | `INTEGER` | NOT NULL | `FK -> users(id) ON DELETE CASCADE` | 所属沙盒角色 |
| `workout_plan_id` | `INTEGER` | NULL | `FK -> workout_plans(id) ON DELETE SET NULL` | 可选关联的当日课表 ID |
| `exercise_code` | `VARCHAR(32)` | NOT NULL | `CHECK (exercise_code IN ('squat','pushup','bicep_curl','shoulder_press','lunge','glute_bridge'))` | 实时视觉动作编码（6 类核心计次动作） |
| `exercise_name` | `VARCHAR(64)` | NOT NULL | — | 动作中文名称 |
| `input_source` | `VARCHAR(24)` | NOT NULL | `CHECK (input_source IN ('camera','sandbox_video'))` | 端侧视频输入源 |
| `started_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 本组开始时间 |
| `ended_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 本组结束时间 |
| `total_duration_ms` | `INTEGER` | NOT NULL | `CHECK (total_duration_ms > 0)` | 本组总耗时（毫秒） |
| `valid_reps` | `INTEGER` | NOT NULL | `CHECK (valid_reps >= 1)` | 有效完成次数 |
| `overall_score` | `DOUBLE PRECISION` | NOT NULL | `CHECK (overall_score >= 0 AND overall_score <= 100)` | 单组综合动作质量评分 |
| `baseline_score` | `DOUBLE PRECISION` | NOT NULL | — | 前 `min(3, N)` 次基准质量分 |
| `baseline_duration_ms` | `DOUBLE PRECISION` | NOT NULL | — | 前 `min(3, N)` 次基准耗时（毫秒） |
| `inflection_rep_index` | `INTEGER` | NULL | `CHECK (inflection_rep_index IS NULL OR inflection_rep_index >= 2)` | 力竭拐点序号（无拐点时为 `NULL`） |
| `inflection_reason` | `VARCHAR(64)` | NULL | `CHECK (inflection_reason IS NULL OR inflection_reason IN ('consecutive_score_drop','duration_spike_low_score'))` | 触发拐点的判定分支 |
| `session_load_score` | `DOUBLE PRECISION` | NOT NULL | `CHECK (session_load_score >= 0)` | 本组换算后的有效负荷值（含可选 RPE 校准） |
| `rpe_score` | `SMALLINT` | NULL | `CHECK (rpe_score IS NULL OR (rpe_score >= 1 AND rpe_score <= 10))` | 可选练后主观疲劳度 RPE（1–10 整数；未填时按中性倍率 `1.00` 计算） |
| `recording_path` | `VARCHAR(512)` | NULL | — | 可选实时摄像头合成录像相对文件名（如 `session_42.webm`，实际位于 `RECORDING_STORAGE_DIR`） |
| `recording_mime_type` | `VARCHAR(64)` | NULL | `CHECK (recording_mime_type IS NULL OR recording_mime_type IN ('video/webm','video/mp4'))` | 录像容器 MIME 类型 |
| `recording_size_bytes` | `INTEGER` | NULL | `CHECK (recording_size_bytes IS NULL OR (recording_size_bytes > 0 AND recording_size_bytes <= 67108864))` | 录像文件字节数（硬上限 `64 MiB`） |
| `recording_duration_ms` | `INTEGER` | NULL | `CHECK (recording_duration_ms IS NULL OR (recording_duration_ms > 0 AND recording_duration_ms <= 600000))` | 记录态有效时长（不含暂停区间，上限 `10 min`） |
| `error_summary` | `JSON` | NOT NULL | — | 错误类型频次统计对象（`{FormErrorCode: count}`） |
| `weakness_summary` | `TEXT` | NOT NULL | — | 结构化短板诊断摘要 |
| `next_set_advice` | `TEXT` | NOT NULL | — | 下一组可执行改进建议 |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 归档时间 |

- **索引**：`idx_training_sessions_user_ended (user_id, ended_at DESC)`。

#### 表 5：`rep_metrics`（逐次动作明细与离屏抓拍表）

| 字段名 | 数据类型 | 空值 | 键与约束 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NOT NULL | `PRIMARY KEY` | 逐次动作主键 |
| `session_id` | `INTEGER` | NOT NULL | `FK -> training_sessions(id) ON DELETE CASCADE` | 所属训练会话 |
| `rep_index` | `INTEGER` | NOT NULL | `UNIQUE(session_id, rep_index)`, `CHECK (rep_index >= 1)` | 组内 1-based 序号 |
| `quality_score` | `DOUBLE PRECISION` | NOT NULL | `CHECK (quality_score >= 0 AND quality_score <= 100)` | 单次动作得分 |
| `duration_ms` | `INTEGER` | NOT NULL | `CHECK (duration_ms > 0)` | 单次动作总耗时（毫秒） |
| `eccentric_ms` | `INTEGER` | NOT NULL | `CHECK (eccentric_ms >= 0)` | 单次离心下降阶段耗时（毫秒） |
| `min_primary_angle_deg` | `DOUBLE PRECISION` | NOT NULL | — | 关键主关节极值角（下蹲/俯卧撑/弯举/弓箭步取最小角；过头推举/臀桥取顶峰最大角） |
| `max_trunk_lean_deg` | `DOUBLE PRECISION` | NULL | — | 最大躯干倾角（`squat` 前倾、`bicep_curl` 摆动、`shoulder_press` 后仰/侧倾、`lunge` 前倾；`pushup` / `glute_bridge` 为 `NULL`） |
| `min_body_line_angle_deg` | `DOUBLE PRECISION` | NULL | — | 最小身体直线角（仅 `pushup`，其余动作为 `NULL`） |
| `min_knee_ankle_ratio` | `DOUBLE PRECISION` | NULL | — | 最小膝踝水平间距比（仅 `squat` 正面/斜正面视角；侧视或其余动作为 `NULL`） |
| `error_codes` | `JSON` | NOT NULL | — | 本次触发的 `FormErrorCode[]` 数组 |
| `angle_deviations` | `JSON` | NOT NULL | — | 角度偏差对照数组（`AngleDeviation[]`） |
| `is_anomalous` | `BOOLEAN` | NOT NULL | DEFAULT `false` | 是否触发任意错误码（时间轴标红点依据） |
| `is_inflection_point` | `BOOLEAN` | NOT NULL | DEFAULT `false` | 是否为本组力竭拐点 |
| `snapshot_path` | `VARCHAR(255)` | NULL | — | 可选静态抓拍图路径（如种子预设示例图路径） |
| `snapshot_data_url` | `TEXT` | NULL | — | 离屏 Canvas 压缩抓拍图 Base64 Data URL（`data:image/jpeg;base64,...` 或 `webp`，与 API 字段 `snapshot_data_url` 一致） |
| `snapshot_mime_type` | `VARCHAR(32)` | NULL | `CHECK (snapshot_mime_type IS NULL OR snapshot_mime_type IN ('image/jpeg','image/webp','image/png','image/svg+xml'))` | 抓拍图 MIME 类型 |
| `snapshot_size_bytes` | `INTEGER` | NULL | `CHECK (snapshot_size_bytes IS NULL OR (snapshot_size_bytes > 0 AND snapshot_size_bytes <= 153600))` | 抓拍图解码后字节数（硬上限 `150 KB = 153600 B`） |

- **索引**：`idx_rep_metrics_session_rep (session_id, rep_index)`。

#### 表 6：`muscle_fatigue_logs`（肌群刺激负荷流水表）

| 字段名 | 数据类型 | 空值 | 键与约束 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NOT NULL | `PRIMARY KEY` | 疲劳流水主键 |
| `user_id` | `INTEGER` | NOT NULL | `FK -> users(id) ON DELETE CASCADE` | 所属沙盒角色 |
| `session_id` | `INTEGER` | NULL | `FK -> training_sessions(id) ON DELETE SET NULL` | 关联 AI Trainer 会话（计划外/种子历史负荷可为 `NULL`） |
| `muscle_key` | `VARCHAR(32)` | NOT NULL | `CHECK (muscle_key IN ('chest','shoulders','abs','quads','upper_back','triceps','lower_back','glutes','hamstrings','calves'))` | 标准 10 肌群标识 |
| `exercise_code` | `VARCHAR(32)` | NOT NULL | — | 触发负荷的动作编码 |
| `stimulus_source` | `VARCHAR(128)` | NOT NULL | — | 刺激来源可读文案（如“自重深蹲 (10次)”） |
| `role` | `VARCHAR(16)` | NOT NULL | `CHECK (role IN ('primary','secondary'))` | 该肌群在此动作中的主/次角色 |
| `raw_volume` | `DOUBLE PRECISION` | NOT NULL | `CHECK (raw_volume >= 0)` | 动作原始有效容量 |
| `muscle_weight` | `DOUBLE PRECISION` | NOT NULL | `CHECK (muscle_weight > 0 AND muscle_weight <= 1)` | 肌群映射权重 |
| `initial_fatigue_delta` | `DOUBLE PRECISION` | NOT NULL | `CHECK (initial_fatigue_delta >= 0)` | 刺激时刻初始疲劳增量 $\Delta F_0$ |
| `recorded_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 训练完成时间戳（72h 衰减与 28 天 ACWR 计算基准） |

- **索引**：`idx_fatigue_logs_user_time (user_id, recorded_at DESC)`、`idx_fatigue_logs_user_muscle_time (user_id, muscle_key, recorded_at DESC)`。

#### 表 7：`weekly_plan_proposals`（整周计划生成草案与小红书攻略溯源表）

| 字段名 | 数据类型 | 空值 | 键与约束 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NOT NULL | `PRIMARY KEY` | 整周草案主键（`proposal_id`） |
| `user_id` | `INTEGER` | NOT NULL | `FK -> users(id) ON DELETE CASCADE` | 所属沙盒角色 |
| `status` | `VARCHAR(24)` | NOT NULL | `CHECK (status IN ('proposed','adopted','discarded'))` | 草案状态 |
| `profile_snapshot` | `JSON` | NOT NULL | — | 生成时刻的个人画像快照（含 BMI 与派生长期约束） |
| `custom_goal_input` | `VARCHAR(300)` | NULL | — | 本次生成输入的补充目标说明 |
| `source_guides` | `JSON` | NOT NULL | — | 采集/命中的小红书攻略溯源数组（`GuideSourceItem[]`） |
| `extracted_insights` | `JSON` | NOT NULL | — | LLM 或规则提纯的结构化训练要点与避坑建议 |
| `pipeline_stages` | `JSON` | NOT NULL | — | 四阶段流水线执行状态与耗时数组（`PipelineStageTrace[]`） |
| `orchestration_source` | `VARCHAR(24)` | NOT NULL | `CHECK (orchestration_source IN ('llm','rule_fallback'))` | 周计划编排来源 |
| `fallback_reason` | `VARCHAR(64)` | NULL | — | 触发规则兜底原因（LLM 成功时为 `NULL`） |
| `guardrail_triggered` | `BOOLEAN` | NOT NULL | DEFAULT `false` | 是否触发安全护栏修正/拦截 |
| `guardrail_notes` | `JSON` | NOT NULL | — | 安全护栏说明数组 |
| `before_week` | `JSON` | NOT NULL | — | 变更前 7 天课表快照（`WorkoutPlanDay[]`） |
| `after_week` | `JSON` | NOT NULL | — | 生成后 7 天课表快照（`WorkoutPlanDay[]`） |
| `day_diffs` | `JSON` | NOT NULL | — | 逐日变更 Diff 明细（含 `preserved_completed` 标记） |
| `latency_ms` | `INTEGER` | NOT NULL | `CHECK (latency_ms >= 0)` | 全链路端到端耗时（毫秒） |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | — | 草案生成时间（UTC） |
| `adopted_at` | `TIMESTAMP WITH TIME ZONE` | NULL | — | 采纳生效时间（UTC，仅 `adopted` 非空） |

- **索引**：`idx_weekly_proposals_user_created (user_id, created_at DESC)`。

---

## 5. REST API 契约总览与统一错误码规范

本节为 [docs/contracts/api-schema.yaml](./contracts/api-schema.yaml) 的人类可读总览，所有路径、HTTP 方法、请求/响应字段名及枚举值均与 OpenAPI 3.1 契约**完全冻结一致**。

### 5.1 接口清单总览

| 分组 | Method & Path | 对应 FR / AC | 核心职责与返回特征 |
| :--- | :--- | :--- | :--- |
| **系统健康** | `GET /health` | `NFR-06` | 返回服务状态、数据库连通性及 AI 编排运行模式（`hybrid_llm` / `rule_only`） |
| **沙盒管理** | `GET /api/v1/sandbox/personas` | `FR-01`, `AC-01-1` | 获取双预设角色清单、当前激活标记及准备度摘要 |
| **沙盒管理** | `POST /api/v1/sandbox/switch` | `FR-01`, `AC-01-1` | 切换当前全局激活沙盒角色并返回目标角色概览 |
| **沙盒管理** | `POST /api/v1/sandbox/reset` | `FR-01`, `AC-01-2` | 将指定角色数据原子还原至初始种子快照（`≤ 1000 ms`） |
| **Dashboard** | `GET /api/v1/dashboard/overview` | `FR-02`, `AC-01-1`, `AC-NFR-02` | 获取综合准备度 KPI、状态等级、72h 负荷摘要、今日课表与激活风险提示 |
| **Dashboard** | `GET /api/v1/dashboard/fatigue-heatmap` | `FR-02`, `AC-02-1`, `AC-02-2`, `AC-NFR-02` | 获取标准 10 肌群 72h 实时残余疲劳值、绿/琥珀/红分级、预计恢复小时数与最近刺激来源 |
| **课表编排** | `POST /api/v1/plans/adapt` | `FR-03`, `FR-04`, `AC-03-1`~`AC-03-3` | 根据快捷状态胶囊触发混合自适应重排（含 3s 超时规则降级与安全护栏），生成草案 `revision_id` 与结构化 Diff |
| **课表编排** | `POST /api/v1/plans/revisions/{revision_id}/adopt` | `FR-04`, `AC-04-1`, `AC-12-1` | 原子采纳调优方案覆盖当日课表，并固化不可篡改审计日志 |
| **课表编排** | `POST /api/v1/plans/revisions/{revision_id}/discard` | `FR-04`, `AC-04-2` | 标记调优草案为已放弃，不改动课表且不写入审计日志 |
| **周课表** | `GET /api/v1/plans/weekly` | `FR-12`, `AC-12-1`, `AC-12-2` | 获取当前角色完整 7 天（周一至周日）课表及今日快捷开练入口参数 |
| **训练复盘** | `POST /api/v1/sessions` | `FR-08`, `AC-08-1` | 归档端侧单组训练明细与限量离屏抓拍图（HTTP `201`），计算力竭拐点并自动追加肌群疲劳增量 |
| **训练复盘** | `GET /api/v1/sessions` | `FR-10`, `AC-10-1` | 按时间倒序获取当前角色的历史训练会话列表 |
| **训练复盘** | `GET /api/v1/sessions/{session_id}` | `FR-09`, `FR-10`, `AC-08-1`, `AC-10-2`, `AC-NFR-02` | 获取单组诊断摘要、力竭拐点、逐次明细、角度偏差对照、异常抓拍图及录像元数据 |
| **训练复盘** | `POST /api/v1/sessions/{session_id}/recording` | `FR-05`, `FR-08`, `AC-05-7` | 上传实时摄像头合成录像原始二进制（`video/webm` / `video/mp4`，`≤ 64 MiB`）并持久化元数据 |
| **训练复盘** | `GET /api/v1/sessions/{session_id}/recording` | `FR-10`, `AC-05-7` | 流式回放指定会话的持久化训练录像 |
| **周期趋势** | `GET /api/v1/analytics/trends` | `FR-11`, `AC-11-1`, `AC-11-2`, `AC-NFR-02` | 获取近 4 周实测 + 未来 2 周确定性虚线预测数据、ACWR 与平台期/过劳风险预警 |
| **审计日志** | `GET /api/v1/analytics/audit-logs` | `FR-12`, `AC-04-1`, `AC-12-1`, `AC-NFR-02` | 按 `adopted_at DESC` 获取已采纳的智能调优审计日志列表（含前后计划与生理快照） |
| **个人画像** | `GET /api/v1/profile` | `FR-13`, `AC-13-1` | 获取当前角色个人画像档案、头像数据、实时 BMI 及自动派生的长期保护约束 |
| **个人画像** | `PUT /api/v1/profile` | `FR-13`, `AC-13-1`, `AC-13-2` | 更新持久化个人画像与头像（严格校验格式与 `≤ 150 KB` 体积上限） |
| **整周计划** | `POST /api/v1/plans/generate-weekly` | `FR-14`, `AC-14-1`, `AC-14-2` | 执行四阶段“小红书攻略发现 → SSR 解析 → LLM 提纯 → 动作对齐与安全护栏”，返回整周草案与溯源 |
| **整周计划** | `POST /api/v1/plans/weekly-proposals/{proposal_id}/adopt` | `FR-14`, `AC-14-3` | 原子采纳整周草案：保留本周 `completed` 天、覆盖未完成日，并同步写入审计日志 |
| **整周计划** | `POST /api/v1/plans/weekly-proposals/{proposal_id}/discard` | `FR-14`, `AC-14-3` | 标记整周草案为 `discarded`，零课表与审计日志副作用 |

### 5.2 核心公共枚举冻结表

| 枚举名 | 允许值 |
| :--- | :--- |
| `PersonaKey` | `normal_trainee`, `overtrained_alert` |
| `MuscleGroupKey` | `chest`, `shoulders`, `abs`, `quads`, `upper_back`, `triceps`, `lower_back`, `glutes`, `hamstrings`, `calves` |
| `MuscleViewSide` | `front`, `back` |
| `FatigueLevel` | `green`, `amber`, `red` |
| `ReadinessLevel` | `optimal`, `moderate`, `overtrained` |
| `StateConstraintKey` | `time_15min`, `knee_discomfort`, `poor_sleep`, `shoulder_discomfort`, `lower_back_tight`, `no_equipment` |
| `VisionExerciseCode` | `squat`, `pushup`, `bicep_curl`, `shoulder_press`, `lunge`, `glute_bridge` |
| `PlanExerciseCode` | `squat`, `pushup`, `bicep_curl`, `shoulder_press`, `lunge`, `glute_bridge`, `plank`, `band_row`, `bird_dog`, `wall_pushup`, `calf_raise`, `dynamic_stretch` |
| `KneeLoadLevel` | `low`, `moderate`, `high` |
| `FormErrorCode` | `SQUAT_INSUFFICIENT_DEPTH`, `SQUAT_EXCESSIVE_LEAN`, `SQUAT_KNEE_VALGUS`, `PUSHUP_INSUFFICIENT_DEPTH`, `PUSHUP_HIP_SAG_OR_PIKE`, `PUSHUP_FAST_ECCENTRIC`, `BICEP_CURL_INSUFFICIENT_RANGE`, `BICEP_CURL_ELBOW_SWING`, `SHOULDER_PRESS_INCOMPLETE_LOCKOUT`, `SHOULDER_PRESS_TRUNK_LEAN`, `LUNGE_INSUFFICIENT_DEPTH`, `LUNGE_EXCESSIVE_LEAN`, `GLUTE_BRIDGE_INCOMPLETE_EXTENSION`, `GLUTE_BRIDGE_INCOMPLETE_RESET` |
| `OrchestrationSource` | `llm`, `rule_fallback` |
| `FallbackReason` | `api_key_missing`, `timeout`, `http_error`, `network_error`, `invalid_json`, `schema_validation_failed`, `guardrail_violation_fallback` |
| `DiffChangeType` | `kept`, `removed`, `replaced`, `modified`, `added` |
| `PlanDayStatus` | `completed`, `scheduled_today`, `adjusted`, `upcoming`, `rest` |
| `RevisionStatus` | `proposed`, `adopted`, `discarded` |
| `InputSource` | `camera`, `sandbox_video` |
| `InflectionReason` | `consecutive_score_drop`, `duration_spike_low_score` |
| `RiskAlertType` | `plateau`, `overtraining` |
| `RiskAlertSeverity` | `warning`, `critical` |
| `ProfileGender` | `male`, `female`, `other`, `prefer_not_to_say` |
| `FitnessLevel` | `beginner`, `intermediate`, `advanced` |
| `PrimaryGoal` | `fat_loss`, `muscle_gain`, `posture_correction`, `core_strength`, `recovery_wellness` |
| `EquipmentKey` | `bodyweight`, `dumbbells`, `resistance_band`, `yoga_mat` |
| `ChronicInjuryKey` | `knee`, `shoulder`, `lower_back` |
| `GuideSourceType` | `xhs_ssr_live`, `search_snippet`, `user_pasted`, `curated_fallback` |
| `PipelineStageStatus` | `ok`, `degraded`, `skipped` |
| `WeeklyDayAction` | `preserved_completed`, `updated`, `unchanged` |

### 5.3 统一错误响应信封与错误码规范

所有非 2xx 接口错误必须由 FastAPI 全局异常处理器转换为统一 JSON 结构 `ErrorResponse`：

```json
{
  "error": {
    "code": "INVALID_PERSONA",
    "message": "未找到指定的演示沙盒角色",
    "details": {
      "persona_key": "unknown_user"
    },
    "request_id": "req_20261226_9f4b2c"
  }
}
```

| 错误码 (`error.code`) | HTTP 状态码 | 触发场景与处理约定 |
| :--- | :--- | :--- |
| `VALIDATION_ERROR` | `422` | Pydantic v2 路径/查询/请求体参数缺失、类型不符或范围越界 |
| `INVALID_PERSONA` | `404` | `persona_key` 不属于预置双角色 |
| `RESOURCE_NOT_FOUND` | `404` | 指定的 `session_id`、`workout_plan_id` 或 `revision_id` 不存在或不属于该角色 |
| `REVISION_STATE_CONFLICT` | `409` | 对已采纳（`adopted`）或已放弃（`discarded`）的课表草案重复采纳或修改 |
| `SNAPSHOT_LIMIT_EXCEEDED` | `422` | 单组归档异常抓拍图超过 `5` 张，或单张解码后体积超过 `150 KB`（`153600` 字节） |
| `RECORDING_LIMIT_EXCEEDED` | `413` | 上传的训练录像体积超过 `64 MiB`（`67108864` 字节）硬上限 |
| `UNSUPPORTED_EXERCISE_FOR_VISION` | `422` | 训练会话归档接口收到非 6 类受支持视觉动作编码（`squat`/`pushup`/`bicep_curl`/`shoulder_press`/`lunge`/`glute_bridge` 之外） |
| `SANDBOX_RESET_FAILED` | `500` | 沙盒数据重置事务异常（自动回滚，不留脏数据） |
| `INTERNAL_SERVER_ERROR` | `500` | 未预期系统异常（隐藏内部堆栈，仅返回 `request_id` 供日志定位） |

> **关键降级约束**：上游 LLM 未配置 Key、超时（`> 3.0s`）、返回 5xx/非 2xx、非法 JSON、Schema 校验失败或触发安全护栏回退**绝不返回 4xx/5xx 错误码**；`POST /api/v1/plans/adapt` 必须无缝切换确定性规则引擎并返回 **HTTP 200**，通过 `orchestration_source = "rule_fallback"` 与 `fallback_reason` 显式告知前端。

---

## 6. 关键架构决策记录（ADR）

| 决策编号 | 决策主题 | 最终选型与理由 |
| :--- | :--- | :--- |
| `ADR-01` | 异常抓拍图存储方式 | `rep_metrics` 同时定义 `snapshot_data_url`（压缩 Base64 Data URL，上限 150 KB）与可选 `snapshot_path`。端侧新建会话直接写入校验后的压缩 Data URL，保证沙盒重置原子清理、SQLite/PostgreSQL 无状态迁移及离线单元测试零文件系统残留。 |
| `ADR-02` | 课表调优两阶段（草案 $\rightarrow$ 采纳） | `POST /api/v1/plans/adapt` 仅持久化 `status='proposed'` 草案；用户点击“采纳”才经 `adopt` 端点原子更新课表并变为 `adopted`。既防止客户端篡改 Diff 载荷，又确保“放弃”操作零污染审计日志（满足 `AC-04-1`, `AC-04-2`）。 |
| `ADR-03` | 历史每日准备度计算方式 | 不另建冗余 `daily_readiness_snapshots` 表，而由 `engines/analytics.py` 复用 `engines/fatigue.py`（传入目标历史日期 `day_end`）对 `muscle_fatigue_logs` 确定性回放计算，彻底消除日志与历史准备度不一致的漂移风险。 |
| `ADR-04` | MediaPipe 静态模型本地托管 | 将 `@mediapipe/tasks-vision` WASM 文件与 `pose_landmarker_lite.task` 打包至 `frontend/public/mediapipe/`，避免答辩现场无外网或 CDN 抖动导致端侧推理加载失败。 |
| `ADR-05` | 头像存储与客户端压缩策略 | 与 `ADR-01` 保持一致，`users.avatar_data` 存储预设标识符（`preset:*`）或经前端离屏 `<canvas>` 裁方（256×256）压缩后的 Base64 Data URL（前端目标 `≤ 120 KB`，后端硬上限 `150 KB`），零对象存储依赖且天然支持沙盒一键还原与跨数据库迁移。 |
| `ADR-06` | 小红书攻略采集零 Cookie 强依赖、出站白名单与三级降级 | 不破解小红书私有搜索签名、不绕过验证码；采用“合规 Web 搜索 API（Bocha/Tavily）+ 标准 HTTP GET 公开 SSR 尽力解析（仅 `https`、主机限定 `XHS_ALLOWED_DOMAINS` 默认 `xiaohongshu.com`/`xhslink.com` 及其子域、DNS 解析结果拒绝私网/回环/链路本地/保留地址、关闭自动重定向改为最多 3 跳逐跳校验、`XHS_COOKIE` 仅发送至小红书官方域、候选 URL 上限 5 个且单响应体上限 2 MiB）+ 用户粘贴链接/正文 + 本地精选攻略库兜底”架构；任何不合规 URL 不发起网络请求，其失败原因进入 `PipelineStageTrace` 与降级原因字段，确保离线/风控/恶意输入环境下 100% 稳定可演示并返回合法 HTTP 200，在响应中透明标注每条攻略真实来源。 |
| `ADR-07` | 实时摄像头合成录像的客户端录制与服务端持久化 | 浏览器端在实时摄像头记录态用离屏 `<canvas>` 合成「镜像摄像头画面 + 语义化变色骨骼 + 动态角度扇形」并经 `MediaRecorder` 录制为 `video/webm`/`video/mp4`，暂停时同步暂停录制；归档创建会话后以原始二进制上传，后端仅做 MIME/大小（`≤ 64 MiB`）/时长（`≤ 10 min`）校验并落盘至 `RECORDING_STORAGE_DIR`（默认 `backend/data/recordings`），`training_sessions` 仅存相对文件名与元数据，`GET /api/v1/sessions/{session_id}/recording` 流式回放；不引入服务端转码、对象存储或云端视频管线，沙盒重置时同步清理文件，保持 SQLite/PostgreSQL 可迁移与零重依赖。 |
