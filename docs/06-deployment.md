# 06 — 系统部署与运维排障说明 (`smart-fitness-coach`)

- **文档版本**：v1.3（个人画像头像档案 + 小红书攻略提纯与 7 天周计划生成配置扩展版）
- **部署策略约定**：当前阶段以**本地原生启动为主**（后端 Python `venv` + `uvicorn`，前端 Node.js + Vite `npm run dev`），**Docker 容器化作为后续可选阶段**，不作为当前工程基座必需项。
- **上游事实来源**：
  - [AGENTS.md](../AGENTS.md)
  - [01-requirements.md](./01-requirements.md)（`NFR-04` ~ `NFR-07`）
  - [02-acceptance-criteria.md](./02-acceptance-criteria.md)（`AC-NFR-04`, `AC-NFR-05`, `AC-NFR-06`）
  - [03-architecture.md](./03-architecture.md)

---

## 1. 软硬件与运行时版本要求

本系统采用**端侧浏览器视觉推理 + 轻量级无 GPU 后端**架构，对宿主机资源要求极低：

| 维度 | 最低要求 | 推荐配置 | 说明 |
| :--- | :--- | :--- | :--- |
| **后端 CPU / 内存** | 1 vCPU / 512 MB RAM | 2 vCPU / 1 GB RAM | 严格零 GPU、零 CUDA、零 PyTorch/TensorFlow 依赖（`NFR-04`） |
| **客户端设备** | 普通核显或现代 CPU | 带 WebGL 加速的桌面端 | 浏览器端运行 MediaPipe Pose WASM，480p–720p 视频 `≥ 24 FPS` |
| **摄像头外设** | **非必需** | 720p USB/内置摄像头 | 无摄像头或权限受限时一键切换内置预录测试视频流 |
| **桌面浏览器** | Chrome 115+ / Edge 115+ | 最新稳定版 Chrome / Edge | 需支持 WebGL2/WASM、Canvas 2D 与可选 Web Speech API；分辨率 `1280×720` ~ `1920×1080` |
| **Python（本地开发）** | `3.11+` | `3.11` 或 `3.12` | FastAPI + Pydantic v2 + SQLAlchemy 2.0 + Alembic |
| **Node.js（本地开发）** | `20.x LTS+` | `20.x LTS` | Vue 3 + TypeScript + Vite + Vitest |
| **Docker（可选，后续阶段）** | Docker Engine `24+` + Compose `v2` | Docker Desktop 最新版 | 后续可选容器化交付阶段使用；当前阶段仅需本地 Python 与 Node.js 即可完整运行 |

---

## 2. 环境变量配置规范（`.env.example`）

在项目根目录或 `backend/` 下通过复制 `.env.example` 为 `.env` 完成配置。**重要安全与演示说明**：严禁将真实 `LLM_API_KEY` 提交至 Git 仓库；**当 `LLM_API_KEY` 留空或未配置时，系统不会启动失败，而是自动进入“纯规则引擎降级演示模式（`llm_mode = "rule_only"`）”**，确保离线与零成本答辩 100% 稳定可用。

| 变量名 | 是否必填 | 默认值 | 说明与降级行为 |
| :--- | :---: | :--- | :--- |
| `APP_ENV` | 否 | `development` | 运行环境标识（`development` / `production` / `test`） |
| `APP_HOST` | 否 | `0.0.0.0` | FastAPI 监听地址 |
| `APP_PORT` | 否 | `8000` | FastAPI 监听端口 |
| `DATABASE_URL` | 否 | `sqlite:///./data/smart_fitness.db` | 数据库连接串；切换为 `postgresql+psycopg://user:pass@host:5432/smart_fitness` 即可无缝迁移 PostgreSQL（`NFR-05`） |
| `RECORDING_STORAGE_DIR` | 否 | `./data/recordings` | 实时摄像头合成训练录像（WebM/MP4）本地落盘目录；需可写，沙盒重置时同步清理对应文件 |
| `RECORDING_MAX_BYTES` | 否 | `67108864` | 单条训练录像上传字节上限（默认 `64 MiB`），超出返回 `413 RECORDING_LIMIT_EXCEEDED` |
| `RECORDING_MAX_DURATION_MS` | 否 | `600000` | 单条训练录像有效时长上限（毫秒，默认 `10 min`），超出返回 `422 VALIDATION_ERROR` |
| `CORS_ORIGINS` | 否 | `http://localhost:5173,http://127.0.0.1:5173` | 允许跨域的前端源列表（逗号分隔） |
| `LLM_ENABLED` | 否 | `true` | 是否允许尝试调用上游 OpenAI 兼容 LLM；设为 `false` 时直接强制走纯规则降级模式 |
| `LLM_API_KEY` | **否（可选）** | `""`（空） | 上游大模型 API Key（如 DeepSeek / Qwen）；**留空时自动启用纯规则引擎降级模式（`rule_only`），接口仍稳定返回 HTTP 200 与合法 Diff** |
| `LLM_BASE_URL` | 否 | `https://api.deepseek.com/v1` | OpenAI 兼容接口 Base URL（不含 `/chat/completions`） |
| `LLM_MODEL` | 否 | `deepseek-chat` | 目标模型名称（如 `deepseek-chat` / `qwen-plus`） |
| `LLM_TIMEOUT_SECONDS` | 否 | `3.0` | Dashboard 单日微调 LLM 硬超时上限（秒），程序内强制钳位 `≤ 3.0` 以满足 `NFR-02` |
| `WEEKLY_LLM_TIMEOUT_SECONDS` | 否 | `8.0` | `/plan` 整周计划提纯汇总专用 LLM 超时上限（秒），超时无缝回退纯 Python 规则引擎 |
| `SEARCH_PROVIDER` | 否 | `none` | 小红书公开攻略在线检索提供方，可选 `bocha`（博查，国内推荐）、`tavily` 或 `none`（仅走粘贴正文 + 精选攻略库） |
| `SEARCH_API_KEY` | **否（可选）** | `""`（空） | 对应在线搜索 API Key；留空时自动跳过在线检索并降级至用户粘贴/内置精选攻略库 |
| `XHS_COOKIE` | **否（可选）** | `""`（空） | 本地开发可选个人小红书会话 Cookie，仅用于公开分享页 SSR 解析且仅会发送给 `xiaohongshu.com` / `xhslink.com` 官方域白名单主机（绝不发送给第三方站点）；**严禁硬编码或提交至仓库**；留空、过期或遇登录墙/风控时自动跳过并优雅降级 |
| `XHS_ALLOWED_DOMAINS` | 否 | `xiaohongshu.com,xhslink.com` | 公开 SSR 抓取出站主机白名单（逗号分隔，自动包含全部子域）；不在白名单内或解析到内网/回环/链路本地/保留地址的 URL 一律拒绝且不发起网络请求 |
| `XHS_FETCH_TIMEOUT_SECONDS` | 否 | `4.0` | 在线搜索与公开 SSR 页面抓取阶段的总超时上限（秒） |
| `AUTO_SEED_DEMO_DATA` | 否 | `true` | 启动时若检测到数据库尚无沙盒角色，是否自动幂等写入 `normal_trainee` 与 `overtrained_alert` 种子快照 |
| `VITE_API_BASE_URL` | 否 | `""`（走 Vite 代理） | 前端构建/开发访问后端基地址；本地开发默认通过 Vite 代理转发 `/api` 与 `/health` 到 `http://localhost:8000` |

### `.env.example` 参考模板

```dotenv
# === Backend Core ===
APP_ENV=development
APP_HOST=0.0.0.0
APP_PORT=8000
DATABASE_URL=sqlite:///./data/smart_fitness.db
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
AUTO_SEED_DEMO_DATA=true
RECORDING_STORAGE_DIR=./data/recordings
RECORDING_MAX_BYTES=67108864
RECORDING_MAX_DURATION_MS=600000

# === OpenAI-Compatible LLM (可选：留空即自动启用纯规则引擎降级演示模式) ===
LLM_ENABLED=true
LLM_API_KEY=
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat
LLM_TIMEOUT_SECONDS=3.0
WEEKLY_LLM_TIMEOUT_SECONDS=8.0

# === Xiaohongshu Guide Search & Public SSR Fetch (全部可选：留空即自动走粘贴正文/精选攻略库兜底) ===
SEARCH_PROVIDER=none
SEARCH_API_KEY=
XHS_COOKIE=
XHS_ALLOWED_DOMAINS=xiaohongshu.com,xhslink.com
XHS_FETCH_TIMEOUT_SECONDS=4.0

# === Frontend ===
VITE_API_BASE_URL=
```

---

## 3. 本地开发双端启动步骤

### 3.1 启动后端服务（FastAPI + SQLite）

**Windows PowerShell：**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
Copy-Item ..\.env.example .env -ErrorAction SilentlyContinue

# 执行数据库迁移并初始化双角色沙盒种子数据
alembic upgrade head
python -m app.seeds.init_db

# 启动后端开发服务（http://localhost:8000）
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

### 3.2 启动前端服务（Vue 3 + Vite）

新开一个终端窗口：

```bash
cd frontend
npm install
npm run dev
```

启动完成后浏览器访问：`http://localhost:5173`（Vite 开发服务器自动将 `/api/*` 与 `/health` 代理至 `http://localhost:8000`）。

---

## 4. Docker Compose 容器化部署（后续可选阶段）

> **阶段说明**：本系统当前阶段采用第 3 节所述的**本地原生启动为主**模式，仓库暂不生成 `Dockerfile` 与 `docker-compose.yml`。以下容器拓扑规划作为后续可选容器化交付阶段的参考方案保留：

### 4.1 可选容器拓扑与启动命令规划

后续启用容器化交付时，可在根目录补齐 `docker-compose.yml` 编排两个轻量容器：
- `backend`（`python:3.11-slim`）：启动入口脚本自动执行 `alembic upgrade head` 与幂等种子初始化 `python -m app.seeds.init_db`，随后拉起 `uvicorn`，持久化 SQLite 文件挂载至具名卷 `sqlite_data:/app/data`，暴露 `8000` 端口并配置 `/health` 健康探针。
- `frontend`（多阶段构建 `node:20-alpine` $\rightarrow$ `nginx:1.27-alpine`）：托管静态构建产物、`public/mediapipe/` 本地 WASM/模型与 `public/sandbox/` 预录测试视频，并由 Nginx 将 `/api/` 与 `/health` 反向代理至 `http://backend:8000`，对外暴露 `5173`（或 `8080`）端口。

在项目根目录执行单条命令完成构建、迁移、灌数与启动（目标冷启动 `≤ 120s`，满足 `NFR-06`、`AC-NFR-05`）：

```bash
# 首次构建并前台启动（如需纯规则演示模式，无需配置任何外部 API Key）
docker compose up --build

# 后台守护模式启动
docker compose up -d --build

# 查看服务健康与实时日志
docker compose ps
docker compose logs -f backend

# 停止并清理容器（保留 SQLite 卷）；如需彻底清空数据库加 -v
docker compose down
```

---

## 5. 数据库迁移（Alembic）与种子数据运维命令

| 运维场景 | 执行命令（在 `backend/` 目录下） | 说明 |
| :--- | :--- | :--- |
| 空白库建表 / 升级至最新版本 | `alembic upgrade head` | 创建 `users`（含画像与头像列）、`workout_plans`、`plan_revisions`、`weekly_plan_proposals`、`training_sessions`、`rep_metrics`、`muscle_fatigue_logs` 全部 7 张表与索引 |
| 查看当前迁移版本号 | `alembic current` | 确认与 `head` 一致 |
| 模型变更后生成新迁移脚本 | `alembic revision --autogenerate -m "describe_change"` | 生成后须人工复核确认无 SQLite 专有语法 |
| 幂等初始化双角色种子数据 | `python -m app.seeds.init_db` | 已存在角色时跳过，不覆盖演示过程中的修改 |
| 强制重建全量双角色种子数据 | `python -m app.seeds.init_db --reset` | 清空并重建 `normal_trainee` 与 `overtrained_alert` 全部历史与当日数据 |
| 切换至 PostgreSQL | 设置 `DATABASE_URL=postgresql+psycopg://...` 后执行 `alembic upgrade head && python -m app.seeds.init_db` | 零业务代码改动平滑迁移 |

---

## 6. 端到端健康检查清单

在本地启动或容器部署完成后，按以下 6 步核对全链路健康状态：

1. **后端健康与运行模式检查**：
   ```bash
   curl -s http://localhost:8000/health
   ```
   预期返回 HTTP `200` 且包含 `"status": "ok"`, `"database": "ok"`，未配 Key 时 `"llm_mode": "rule_only"`，已配 Key 时 `"llm_mode": "hybrid_llm"`。
2. **双角色种子初始化校验**：
   ```bash
   curl -s http://localhost:8000/api/v1/sandbox/personas
   ```
   预期返回恰好 2 个角色：`normal_trainee`（准备度 `80–90`、红区肌群数 `0`）与 `overtrained_alert`（准备度 `≤ 45`、红区肌群数 `≥ 2`）。
3. **72h 热力图 10 肌群校验**：
   ```bash
   curl -s "http://localhost:8000/api/v1/dashboard/fatigue-heatmap?persona_key=overtrained_alert"
   ```
   预期返回 HTTP `200`，`muscles` 数组长度为 `10`，且包含至少 `2` 个 `level: "red"` 下肢/下背肌群。
4. **自适应重排与规则降级探活**：
   ```bash
   curl -s -X POST http://localhost:8000/api/v1/plans/adapt \
     -H "Content-Type: application/json" \
     -d '{"persona_key":"normal_trainee","constraints":["time_15min","knee_discomfort"]}'
   ```
   预期在 `≤ 3.2s` 内返回 HTTP `200`，调整后计划 `estimated_duration_min <= 15` 且无高膝压动作（无 Key 时 `orchestration_source == "rule_fallback"`）。
5. **周期双轨趋势与审计日志探活**：
   ```bash
   curl -s "http://localhost:8000/api/v1/analytics/trends?persona_key=overtrained_alert"
   curl -s "http://localhost:8000/api/v1/analytics/audit-logs?persona_key=overtrained_alert"
   ```
   预期 `trends` 返回 `4` 条 `history_weeks`（`W-3..W0`）、`2` 条 `forecast_weeks`（`W+1..W+2`）及 `overtraining` 风险预警；`audit-logs` 按 `adopted_at` 倒序返回已采纳调优记录。
6. **前端 5 页面与双主题视觉巡检**：访问 `http://localhost:5173`，依次浏览 **Dashboard**、**AI Trainer**、**Session Review**、**Analytics & Plan** 与 `/plan` 画像与计划整合页；确认首屏默认亮色、顶栏切换按钮可即时切到暗黑，刷新后保持所选主题，切换前后 ECharts 图表、2D/3D 热力图与训练页叠加层配色整体跟随，控制台 0 未捕获报错、无横向滚动条。
7. **AI Trainer 端侧零上传验证**：打开 DevTools Network 面板并播放预录深蹲测试视频 10 秒，确认除本地 `/mediapipe/` 与 `/sandbox/` 静态资产外，向后端上传视频流/帧请求数为 `0`。

---

## 7. 答辩与现场演示常见排障表

| 现场突发故障现象 | 根因分析 | 30 秒应急处置方案 |
| :--- | :--- | :--- |
| **摄像头无法打开 / 浏览器提示权限被拒绝 / 非 HTTPS 域名被拦截** | 教室电脑无摄像头、被投屏软件占用，或通过局域网 IP（非 `localhost`）访问导致浏览器禁用 `getUserMedia` | 1. 优先使用 `http://localhost:5173` 访问；<br>2. 直接点击 AI Trainer 顶部的**“预录测试视频流”**切换按钮，加载内置的 6 类动作测试视频流（缺失 MP4 时自动无缝启用内置 30 FPS 程序化标定演示流），完整演示变色骨骼、角度扇形、实时语音、离屏抓拍与复盘归档全流程。 |
| **答辩现场断网 / 外网延迟极高导致大模型超时** | 教室 Wi-Fi 不稳定或断网无法访问 DeepSeek/Qwen API | 1. **无需任何手工改动**：后端 3.0 秒硬超时后自动无缝降级为确定性规则引擎（也可提前在 `.env` 留空 `LLM_API_KEY` 直接零等待走纯规则引擎）；<br>2. MediaPipe WASM 与模型文件均已打包在 `frontend/public/mediapipe/` 本地静态托管，纯断网仍可流畅跑满 `≥ 24 FPS` 视觉推理。 |
| **前一轮彩排后演示数据被改乱（如课表已改、审计日志变多）** | 彩排时采纳了新课表或归档了测试会话 | 直接点击前端全局顶栏的**“重置演示数据”**按钮（触发 `POST /api/v1/sandbox/reset`），1 秒内无损还原当前角色的初始种子快照；或在后端执行 `python -m app.seeds.init_db --reset`。 |
| **浏览器无声音 / Web Speech API 未发声** | 教室电脑静音、系统未安装中文 TTS 语音包，或未经过用户点击交互被浏览器自动播放策略拦截 | 1. 先点击页面内任意按钮激活音频上下文并确认静音开关处于开启状态；<br>2. 若操作系统缺少中文语音包，系统已自动降级为屏幕高亮纠偏 Toast 文字提示，不会阻塞状态机与画面渲染。 |
| **本地启动提示端口 `8000` 或 `5173` 被占用** | 旧进程未退出或与其他本地服务冲突 | Windows：`netstat -ano \| findstr :8000` 查 PID 后 `taskkill /PID <pid> /F`；macOS/Linux：`lsof -ti:8000 \| xargs kill -9`，或通过 `--port` 更换端口。 |
| **AI Trainer 端侧渲染帧率偏低（`< 24 FPS`）** | 笔记本处于省电模式或浏览器关闭硬件加速 | 1. 连接电源并开启 Chrome 设置中的“使用图形加速”；<br>2. 关闭多余标签页并确保预录测试视频使用内置 480p/720p 资产而非 4K 摄像头输入。 |
| **Docker Compose 首次构建拉取镜像缓慢** | 基础镜像或 PyPI/npm 源网络抖动 | 提前在答辩前 1 天离线执行一次 `docker compose build` 预热本地镜像缓存，答辩现场直接 `docker compose up` 即可在 10 秒内秒启。 |
