# AGENTS.md — `smart-fitness-coach` AI 编码工程总纲

本文件是 `smart-fitness-coach` 项目的最高工程行为准则，适用于所有参与本仓库开发的 AI 编程代理与人类协作者。任何代码生成、重构、测试与文档变更均须严格遵守本总纲，不得以“方便实现”“顺手优化”为由绕过约束。

---

## 1. 项目概览与锁定技术栈

`smart-fitness-coach` 是采用**文档驱动开发（Spec-Driven Development, SDD）**模式构建的智能健身 Web 应用。技术栈与基础设施边界如下，未经用户书面批准严禁擅自替换或引入额外重型中间件：

| 维度 | 锁定选型 | 硬性约束 |
| :--- | :--- | :--- |
| 前端框架与构建 | Vue 3 (`<script setup>`) + TypeScript (strict) + Vite | 禁止混用 Options API 或 JS 业务文件 |
| 样式与可视化 | Tailwind CSS + ECharts 5 | 默认 Linear 浅灰白亮色主题 + 可切换暗黑双主题（CSS 变量语义 token，`html.dark` 为暗色），两套主题均须满足 WCAG AA `≥ 4.5:1`；禁止引入第二套图表库或重型 UI 组件库 |
| 3D 可视化 | `three`（仅 Dashboard 热力图 3D 视图） | 必须动态 `import` 懒加载、独立 chunk；禁止外部模型素材；禁止引入其他 3D/动画库 |
| 端侧视觉推理 | `@mediapipe/tasks-vision` (Pose Landmarker) | 100% 浏览器端推理，零服务端 GPU 依赖 |
| 后端框架与校验 | Python 3.11+ + FastAPI + Pydantic v2 | 全量类型注解，禁止使用 Pydantic v1 兼容语法 |
| 持久层与迁移 | SQLAlchemy 2.0 + Alembic + SQLite（默认） | ORM/DDL 必须保持 PostgreSQL 兼容，禁止 SQLite 专有语法破坏迁移 |
| AI 编排与降级 | OpenAI 兼容 HTTP 接口（DeepSeek / Qwen 等） | 必须内置确定性规则引擎兜底，LLM 不可用时全流程零中断 |
| 自动化测试 | 前端 Vitest；后端 Pytest | 核心算法与状态机必须脱离浏览器/数据库独立单测 |

### Monorepo 目录职责映射

```text
.
├── AGENTS.md                        # 本文件：AI 编码工程总纲与门禁
├── docs/
│   ├── 01-requirements.md           # 功能与非功能需求基线（FR-01 ~ FR-14, NFR-01 ~ NFR-07）
│   ├── 02-acceptance-criteria.md    # 量化验收标准（AC-01-* ~ AC-14-*, AC-NFR-*）
│   └── contracts/
│       └── api-schema.yaml          # 前后端唯一 API 契约（OpenAPI 3.1，v1.3.0）
├── frontend/
│   ├── public/sandbox/              # 预录测试视频流与沙盒静态资产
│   ├── src/
│   │   ├── pages/                   # 5 个核心页面视图装配层（含 /plan 画像与计划整合页）
│   │   ├── components/              # 可复用展示/交互组件（热力图、Diff 卡片、图表封装等）
│   │   ├── vision/                  # 生物力学与姿态状态机核心（纯 TS 算法与受控适配层严格分离）
│   │   ├── services/                # 统一 HTTP 客户端与契约 DTO 类型定义
│   │   └── stores/                  # Pinia 全局状态（当前演示角色、活跃会话等）
│   └── tests/                       # 前端 Vitest 单元测试与契约校验测试
├── backend/
│   ├── app/
│   │   ├── api/                     # FastAPI 路由层（仅路由、鉴参、调用 services）
│   │   ├── schemas/                 # Pydantic v2 请求/响应与值对象模型
│   │   ├── services/                # 用例编排、事务控制、LLM 调用与降级切换
│   │   ├── engines/                 # 纯 Python 确定性领域引擎（零框架/零 DB/零网络依赖）
│   │   ├── models/                  # SQLAlchemy 2.0 ORM 实体定义
│   │   ├── repositories/            # 数据访问仓储层（封装所有 SQLAlchemy 查询与写库）
│   │   └── seeds/                   # 演示沙盒两套预设角色种子数据与重置脚本
│   └── tests/                       # 后端 Pytest 单元测试与 API 集成测试
└── .github/workflows/               # CI 门禁流水线定义
```

---

## 2. 铁律一：Spec-First（文档与契约唯一事实来源）

1. **唯一事实来源（SSOT）**：`docs/01-requirements.md`、`docs/02-acceptance-criteria.md` 及冻结后的 `docs/contracts/api-schema.yaml` 构成系统的唯一事实来源。代码必须服从文档，而非以代码倒推文档。
2. **禁止擅自扩充**：严禁在未更新文档的情况下，私自新增任何 API 路由、请求/响应字段、数据库表列、错误码枚举、前端页面路由或额外训练动作算法。
3. **停步提议协议（Stop-and-Propose）**：在实现过程中若发现需求歧义、契约冲突，或确有必要增删字段与接口时，**必须立即停止编码**，向用户提交简洁的变更提案（注明受影响的 FR/AC 编号、契约 Diff 与影响面），待用户明确确认并先更新对应文档/契约后，方可继续修改代码。
4. **文档同步责任**：任何经批准的契约或行为变更，必须在同一交付切片内同步更新 `docs/` 下的对应章节及 `docs/contracts/api-schema.yaml`。

---

## 3. 铁律二：核心逻辑强解耦与分层架构约束

### 3.1 前端视觉核心（`frontend/src/vision/`）零 DOM 耦合规范

1. **纯 TypeScript 算法模块**：`frontend/src/vision/` 中的以下核心模块必须为**纯 TypeScript（Pure TS）**函数/状态机：
   - 关键点几何与关节角度计算（膝角、髋角、躯干倾角、肘角、身体直线角、膝踝距比等）
   - 实时摄像头记录阶段状态机（`preview / recording / paused / completed` 生命周期与归档/抓拍门控，`cameraRecordingSession.ts`）与 MediaPipe/合成录像单调时间戳分配（`monotonicTimestamp.ts`）
   - 6 类计次动作（`squat`、`pushup`、`bicep_curl`、`shoulder_press`、`lunge`、`glute_bridge`）的策略模式动作注册表（`exerciseRegistry.ts`）、相位状态机与计数防抖逻辑
   - 动作错误检测规则、单次评分算法与力竭拐点判定辅助逻辑
   - 语音播报冷却判定控制器（纯时间戳状态判定）
2. **绝对禁止依赖清单**：上述纯算法模块中**严禁**导入或引用以下任何对象与库：
   - 浏览器 DOM / BOM：`window`、`document`、`HTMLElement`、`HTMLVideoElement`、`HTMLCanvasElement`、`CanvasRenderingContext2D`、`navigator.mediaDevices`、`speechSynthesis`、`requestAnimationFrame`、`performance.now()`（时间戳必须由调用方作为参数显式注入，保证确定性可测）。
   - 前端框架状态：Vue API（`ref`/`reactive`/`computed`）、Pinia Store、路由或 HTTP 客户端。
   - `@mediapipe/tasks-vision` 运行时实例（纯算法模块仅依赖纯坐标接口类型 `NormalizedLandmark`）。
3. **适配层隔离**：MediaPipe 实例加载、摄像头/视频流读取、Canvas 骨骼/角度扇形绘制、离屏 Canvas 异常抓拍与 `speechSynthesis` 发声必须置于独立的浏览器适配文件或组件层中，通过向纯算法模块单向输入 `(landmarks, timestampMs)` 获取状态机输出与渲染指令。
4. **可测性保证**：`frontend/src/vision/` 的纯算法单元测试必须在 Vitest 的纯 Node 环境（无需 `jsdom`/`happy-dom` 或真实摄像头）下 100% 离线跑通。

### 3.2 后端计算引擎（`backend/app/engines/`）纯 Python 规范

1. **纯确定性领域模块**：`backend/app/engines/` 负责全部核心业务规则与量化计算，包括：
   - 肌群近 72 小时时间衰减疲劳计算与绿/琥珀/红三色分级
   - 综合准备度评分计算
   - 伤病/状态约束过滤与安全护栏校验（拦截红区肌群超载与伤病禁忌动作）
   - 确定性降级课表编排与 Diff 生成
   - 个人画像 BMI/长期约束派生、公开攻略 HTML 纯文本解析、精选攻略检索、口语动作别名对齐与 7 天周计划确定性编排/安全护栏
   - 单组训练力竭拐点识别与短板诊断摘要生成
   - 近 4 周统计聚合、未来 2 周确定性外推预测与平台期/过劳风险预警判定
2. **绝对禁止依赖清单**：`backend/app/engines/` 下的所有文件**严禁**导入或依赖：
   - `fastapi`（如 `Request`、`Depends`、`HTTPException`、`Response`）
   - `sqlalchemy`（`Session`、`Engine`、ORM `models`）
   - 外部网络与 LLM 客户端（`httpx`、`requests`、`openai` 等）
   - 隐式系统时钟或非确定性随机源（当前时间 `now` 必须由调用方显式传参，严禁使用无种子随机数破坏确定性）。
3. **可测性保证**：`backend/app/engines/` 的全部 Pytest 单元测试必须在零数据库、零 FastAPI 上下文、零外部网络条件下秒级通过。

### 3.3 后端严格单向分层依赖

后端依赖拓扑严格锁定为以下单向有向无环图（DAG），严禁跨层逆向调用：

```text
api (路由层)
  └──> services (应用服务编排层)
         ├──> engines (纯 Python 计算引擎层)
         └──> repositories (数据仓储层)
                └──> models (SQLAlchemy ORM 实体层)
```

> 说明：`schemas/`（Pydantic v2 DTO 与值对象）可被 `api`、`services`、`engines` 引用，作为层间显式数据契约；`models` 不得依赖 `schemas` 或任何上层模块。

- **`backend/app/api/`（路由层禁令）**：仅允许定义路由、解析路径/查询/请求体参数（Pydantic v2）、调用 `services` 方法并序列化返回模型。**严禁**在路由函数内编写业务判断逻辑、直接调用 `engines/`、直接调用 `repositories/`，或直接操作 SQLAlchemy `Session` 执行任何 `select/insert/update/delete`。
- **`backend/app/repositories/`（仓储层边界）**：唯一允许直接执行 SQLAlchemy ORM 查询与持久化操作的层次。禁止包含业务编排、LLM 请求或 HTTP 异常语义。
- **`backend/app/services/`（服务层边界）**：负责跨仓储事务编排、将 ORM 实体转换为 `schemas` 值对象后传入 `engines/`、调用 OpenAI 兼容客户端并在超时/异常/护栏触发时切换确定性规则降级、记录审计日志。
- **前端数据流边界**：`pages/` 与 `components/` 禁止直接硬编码后端 URL 或散落裸 `fetch` 调用，所有 API 通信统一经 `frontend/src/services/` 封装并与 `docs/contracts/api-schema.yaml` 保持字段级一致。

---

## 4. 铁律三：AI 编排可靠性与安全约束

1. **硬超时与零中断降级**：
   - Dashboard 单日课表微调（`POST /api/v1/plans/adapt`）的上游 OpenAI 兼容 API 调用必须配置显式硬超时（`≤ 3.0s`）；
   - 画像驱动的 7 天整周计划生成（`POST /api/v1/plans/generate-weekly`）须配置分阶段独立超时预算（外部搜索与公开 SSR 解析总超时 `≤ 4.0s`、整周 LLM 提纯汇总超时 `≤ 8.0s`）。
   - 上述任一环节遇到未配置 API Key、网络错误、超时、登录墙/风控限制、非 2xx 状态码、非法 JSON 或 Pydantic Schema 校验失败时，服务层必须捕获并无缝降级（外部采集降级至搜索摘要/用户粘贴正文/精选攻略库；LLM 降级至 `engines/` 确定性规则引擎），返回合法 HTTP 200 结构并如实标注 `orchestration_source`、`fallback_reason` 与参考攻略真实来源。
   - **合规采集红线**：公开 SSR 页面解析仅允许标准 HTTP GET 与可选用户自备 `.env` 环境变量，**严禁**任何反爬签名破解、验证码绕过或身份伪造行为；遇平台访问限制立即停止抓取并优雅降级。
2. **确定性安全护栏后置校验**：即便大模型返回了合法 JSON，仍必须经过 `engines/` 安全护栏校验（确保不含红区高疲劳肌群超载动作、用户个人画像长期伤病/器械禁忌动作或当日伤病胶囊关联的禁忌动作），违规方案必须由护栏自动修正或回退至安全规则方案。
3. **密钥与隐私保护**：严禁在源码、测试文件或文档中硬编码任何真实 API Key 或 Cookie（包括 `LLM_API_KEY`、`SEARCH_API_KEY`、`XHS_COOKIE`）；所有外部凭证仅通过 `.env` 注入。浏览器摄像头逐帧推理与预览原始帧严禁上传至后端；仅允许在用户主动点击「开始记录」并「结束记录」后归档时上传带骨骼与角度标注的合成训练录像（单文件 `≤ 64 MiB`、有效时长 `≤ 10 min`，后端仅校验并原样存储、不转码）、归档时截获的限量压缩异常抓拍图，以及用户在画像页主动裁剪压缩至 `≤ 150 KB` 的头像数据。

---

## 5. 铁律四：范围护栏（禁止范围蔓延）

以下功能明确属于非目标范围（详见 `docs/01-requirements.md` 非目标章节），任何代理**严禁**私自设计、预留复杂骨架或实现：

- **禁止社交化功能**：动态广场、好友系统、关注/点赞/评论、排行榜、分享海报社区。
- **禁止商业化/电商功能**：会员订阅、付费课程、商城购物车、第三方支付网关。
- **禁止外设与第三方健康 SDK 对接**：蓝牙心率带、智能手表/手环 BLE 协议、Apple Health / Google Fit。
- **禁止复杂鉴权与多租户 RBAC**：注册/找回密码、邮件/短信验证码、OAuth2 登录、多角色后台权限矩阵（系统仅支持免登录本地演示与预设沙盒角色一键切换）。
- **禁止云端视觉推理与重型基建**：服务端视频转码、服务端 GPU 模型推理、Redis/Kafka/Celery 分布式队列、GraphQL、微服务拆分。
- **禁止擅自扩充视觉动作库**：实时姿态状态机仅严格实现 `docs/01-requirements.md` §2 冻结的 6 个计次动作——深蹲（`squat`）、俯卧撑（`pushup`）、哑铃弯举（`bicep_curl`）、过头推举（`shoulder_press`）、弓箭步蹲（`lunge`）、仰卧臀桥（`glute_bridge`），不得未经批准新增其他动作状态机或错误码。

---

## 6. 铁律五：交付验证门禁（Verification Gate）

### 6.1 强制验证清单

在后续进入代码开发阶段后，每完成一个切片任务或提交变更前，**必须全部跑通以下对应层的门禁检查**（任一项失败均视为未完成，不得跳过）：

- **前端门禁（`frontend/`）**：
  1. 类型检查：`npx vue-tsc --noEmit`（零错误）
  2. 代码规范：`npm run lint`（ESLint 零 error）
  3. 单元测试：`npx vitest run`（全量通过，含 `src/vision/` 纯算法测试）
  4. 生产构建：`npm run build`（Vite 构建无报错）
- **后端门禁（`backend/`）**：
  1. 静态检查：`ruff check app tests`（及配置后的类型检查零 error）
  2. 自动化测试：`pytest`（全量通过，含 `app/engines/` 纯引擎单测与 API 集成测试）
  3. 迁移检查（涉及模型变更时）：`alembic upgrade head` 在空白 SQLite 库上执行通过
- **分层与解耦自检**：确认 `frontend/src/vision/` 纯算法文件零 DOM 导入、`backend/app/engines/` 零 FastAPI/SQLAlchemy/网络导入、`backend/app/api/` 零业务逻辑与直连 DB 代码。

### 6.2 反作弊与诚实汇报铁律（Anti-Gaming Rule）

1. **严禁篡改测试糊弄通过**：绝对禁止通过删除测试用例、注释断言、添加 `@pytest.mark.skip` / `it.skip`、人为放宽精度或验收阈值来制造“测试通过”的假象。
2. **严禁硬编码假响应绕过引擎**：严禁在 `api/`、`services/` 或 `engines/` 中编写针对特定测试输入的硬编码分支或静态伪造数据以规避真实算法实现。
3. **根因修复原则**：测试失败时必须排查实现缺陷并修复根因；如确认原规格本身存在矛盾，必须触发“停步提议协议”请用户裁决。
4. **实事求是汇报**：每次任务交付必须如实附带执行的检查命令、通过/失败计数与已知限制，不得隐瞒失败项或编造未执行过的测试结果。

---

## 7. 铁律六：前端 UI 文案极简与纯中文规范

1. **纯中文优先，禁止装饰性英文与双语对照**：页面顶部、侧边栏、卡片/区块标题上方禁止出现全大写英文眉标（kicker/brow），禁止英文副标题、英文品牌 tagline 及“中文 / English”双语拼接。路由标题、导航标签、按钮、弹窗、空状态、图表标题/图例/提示与状态标签统一使用自然、克制的纯中文。仅允许保留通用物理/工程单位与约定俗成行业简称（如 `kg`、`min`、`s`、`FPS`、`RPE`、`KB`、`SVG`、`BMI`、`ACWR` 等），以及确无更佳中文替代的技术术语（如 `JSON`、`SSR`），不得以英文做装饰性重复。
2. **标题下禁止冗余解释，关键口径收敛为 `ⓘ` 提示**：页面大标题、卡片标题与区块标题下方不得平铺仅复述标题含义或空泛介绍模块功能的副标题/说明段，应直接删除。仅当内容属于关键业务口径或防误解约束（如 72 小时疲劳衰减口径、拍摄机位建议、RPE 校准口径、规则降级/安全护栏原因、头像体积上限、医疗免责声明等）时，收敛为标题右侧紧凑的 `ⓘ` 悬停/点击提示，统一复用 `frontend/src/components/InfoTip.vue`（支持鼠标悬停、键盘聚焦、点击固定、Escape 与点击外部关闭）。
3. **同步回收间距与对齐**：删除英文眉标与副标题后，必须重新校准页头与卡片头部的 `padding`、`gap`、标题层级和左右对齐，保持“主标题 + 可选状态徽标 + `ⓘ`”的紧凑标题行，禁止残留大段空白、孤立分隔线或悬空的 `mt-*` 偏移。
4. **主题对比度**：当前应用仅提供深色主题，`ⓘ` 触发按钮与提示气泡须在深色界面下保持清晰对比度，不得使用低对比暗字或与背景融为一体的配色。
5. **门禁自检**：新增或修改页面、卡片、图表封装、弹窗、空状态与图表 tooltip/legend 时，须逐项检查无英文眉标、无双语标题、无空泛副标题；前端交付门禁中同步复核上述规范。
