# smart-fitness-coach

面向居家自重力量训练场景的智能健身 Web 应用，采用**文档驱动开发（Spec-Driven Development, SDD）**模式构建。系统实现 100% 浏览器端 MediaPipe 姿态推理与零服务端 GPU 架构，围绕「端侧视觉纠偏 → 疲劳建模与安全降级自适应课表编排 → 练后复盘与周期趋势追溯」形成完整闭环。

## 核心特性与页面总览

1. **Dashboard 智能状态总览（`/`）**
   - 综合准备度 KPI 进度环、近 72h 负荷摘要与状态分级（`状态极佳` / `适度疲劳` / `过劳预警`）。
   - 前后双视图交互式 SVG 与 **3D 程序化人体（`three` 懒加载独立 chunk）** 双视图 10 肌群 72h 指数衰减疲劳热力图（绿 `0–39` / 琥珀 `40–69` / 深红 `70–100`），支持 `2D / 3D` 一键切换、360° 水平旋转、点击肌群自动转向对应面及 WebGL 不可用自动回退 2D，悬停与点击实时联动恢复时长、近期刺激来源与训练建议。
   - 快捷状态胶囊（`仅有 15 分钟` / `膝盖微痛` / `昨晚没睡好`）触发混合 AI 课表重排，支持结构化 Diff 对比卡片、推理依据标签、安全护栏拦截及一键采纳/放弃；OpenAI 兼容接口硬超时 `≤ 3.0s`，异常或无 Key 时自动在 `≤ 150 ms` 内无缝降级为确定性规则引擎。
2. **AI Trainer 实时视觉纠偏工作台（`/trainer`）**
   - 本地托管 `@mediapipe/tasks-vision`（Pose Landmarker）WASM 与模型，全程零视频上传。
   - 支持**实时摄像头**、**内置沙盒预录测试视频流**（缺失 MP4 时自动无缝降级为内置 30 FPS 6 动作程序化标定演示流）与**本地视频文件**一键切换，自动释放媒体轨道。
   - 纯 TypeScript 策略模式动作注册表（`exerciseRegistry.ts`）与生物力学状态机完整覆盖 6 类核心计次动作（`squat` 深蹲、`pushup` 俯卧撑、`bicep_curl` 哑铃弯举、`shoulder_press` 过头推举、`lunge` 弓箭步蹲、`glute_bridge` 仰卧臀桥）共 **14 条**可量化实时错误规则，叠加荧光绿/珊瑚红语义变色骨骼、动态关节角度扇形、4 秒防抖 Web Speech 语音纠偏、离屏 Canvas 异常抓拍（`≤ 5` 张/组，单张 `≤ 150 KB`）及支持键盘直接输入与边界校验的通用数字步进组件 `NumericStepperInput`。
3. **Session Review 练后诊断复盘（`/review`）**
   - 单组综合评分、有效次数、错误频次统计与结构化短板诊断摘要。
   - **ECharts 5 逐次动作双指标时间轴**：左轴质量分（`0–100`）+ 右轴发力耗时（秒）+ 前 3 次基准线 + **自动标红力竭拐点（`Rep #k`）**。
   - 点击时间轴任意异常红点，下方联动切换对应 rep 的骨骼叠加抓拍图、生物力学成因、纠偏提示与「实测角度 vs 标准区间 vs 偏差值」定量对照。
4. **Analytics & Plan 周期趋势与追溯（`/analytics`）**
   - **ECharts 5 6 周双轨趋势看板**：左侧近 4 周（`W-3 ~ W0`）实线实测 + 右侧未来 2 周（`W+1 ~ W+2`）确定性 OLS 阻尼虚线预测，自动评估 ACWR 并触发**平台期**（琥珀预警）或**连续过劳风险**（珊瑚红高危预警）。
   - 完整 7 天（周一至周日）周训练课表视图，今日待练/已调优卡片支持一键跳转 AI Trainer 预选动作。
   - 按采纳时间严格倒序的**可展开智能调优审计日志时间线**，完整追溯前后课表 Diff、生理上下文快照、推理依据与护栏/降级来源。
5. **全局演示沙盒模式（顶栏）**
   - 内置 `normal_trainee`（正常训练者）与 `overtrained_alert`（连续过劳预警者）双隔离角色，支持全站 4 页面一键切换与一键还原初始种子快照。

## 技术栈与架构约束

| 端侧 | 锁定选型 | 核心工程规范 |
| :--- | :--- | :--- |
| 前端 | Vue 3 (`<script setup>`) + TypeScript (strict) + Vite + Tailwind CSS + ECharts 5 + `three`（仅 3D 热力图懒加载）+ `@mediapipe/tasks-vision` | `src/vision/` 纯算法模块与 `components/heatmap3d/` 布局映射模块零 DOM/BOM/Three 依赖，纯 Node 环境 Vitest 离线可测 |
| 后端 | Python 3.11+ + FastAPI + Pydantic v2 + SQLAlchemy 2.0 + Alembic + SQLite（PostgreSQL 兼容） | 严格单向 DAG（`api -> services -> engines & repositories -> models`），`engines/` 零框架/零 DB/零网络，零服务端 GPU 依赖 |
| AI 编排 | OpenAI 兼容接口（DeepSeek / Qwen 等）+ 确定性规则引擎兜底 | 硬超时 `≤ 3.0s`，未配置 `LLM_API_KEY` 自动进入 `rule_only` 零中断演示模式 |

## 快速本地启动

### 环境要求

- Python `3.11+`
- Node.js `20.x LTS+`

### 1. 启动后端（FastAPI + SQLite）

**Windows PowerShell：**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
Copy-Item ..\.env.example .env -ErrorAction SilentlyContinue

# 一键迁移并幂等灌入双角色演示种子数据
alembic upgrade head
python -m app.seeds.init_db

# 启动后端服务 (http://localhost:8000)
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**macOS / Linux Bash：**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
cp -n ../.env.example .env || true

alembic upgrade head
python -m app.seeds.init_db
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

> 提示：无需配置 `LLM_API_KEY` 即可完整运行（系统自动切换为 `llm_mode = "rule_only"` 确定性规则引擎演示模式）；如需强制重置双角色数据库快照，可执行 `python -m app.seeds.init_db --reset` 或点击前端顶栏“重置演示数据”。

### 2. 启动前端（Vue 3 + Vite）

新开终端窗口：

```bash
cd frontend
npm install
npm run dev
```

打开浏览器访问 `http://localhost:5173`（Vite 已自动配置 `/api` 与 `/health` 代理至 `http://127.0.0.1:8000`）。

## 自动化测试与质量门禁

```bash
# 后端门禁（在 backend/ 目录并激活 .venv 后执行）
ruff check app tests
pytest -v

# 前端门禁（在 frontend/ 目录执行）
npx vue-tsc --noEmit
npm run lint
npx vitest run
npm run build
```

CI 流水线配置位于 [.github/workflows/ci.yml](.github/workflows/ci.yml)，自动覆盖前端类型检查/ESLint/Vitest/构建、后端 Ruff/空白 SQLite 迁移与灌数/Pytest 及 OpenAPI 3.1 契约校验。

## 项目文档索引（SSOT）

- [AGENTS.md](./AGENTS.md) — AI 编码工程总纲与架构门禁
- [docs/01-requirements.md](./docs/01-requirements.md) — 功能与非功能需求基线（`FR-01` ~ `FR-12`, `NFR-01` ~ `NFR-07`）
- [docs/02-acceptance-criteria.md](./docs/02-acceptance-criteria.md) — 量化验收标准（`AC-01-1` ~ `AC-12-2`, `AC-NFR-01` ~ `AC-NFR-05`）
- [docs/03-architecture.md](./docs/03-architecture.md) — 软件体系结构、ER 图与分层设计
- [docs/contracts/api-schema.yaml](./docs/contracts/api-schema.yaml) — 前后端唯一 OpenAPI 3.1 API 契约
- [docs/04-core-implementation.md](./docs/04-core-implementation.md) — 核心算法、状态机、安全护栏与预测数学规范
- [docs/05-testing-qa.md](./docs/05-testing-qa.md) — 全链路测试追溯矩阵与 QA 规范
- [docs/06-deployment.md](./docs/06-deployment.md) — 本地部署运维、健康检查与答辩排障指南
