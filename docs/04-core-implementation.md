# 04 — 核心功能实现规范 (`smart-fitness-coach`)

- **文档版本**：v1.3（个人画像头像档案 + 小红书攻略提纯与 7 天周计划生成闭环版）
- **上游事实来源**：
  - [AGENTS.md](../AGENTS.md)
  - [01-requirements.md](./01-requirements.md)
  - [02-acceptance-criteria.md](./02-acceptance-criteria.md)
  - [03-architecture.md](./03-architecture.md)
  - [api-schema.yaml](./contracts/api-schema.yaml)
- **定位说明**：本文档把系统中全部“智能感”背后的确定性数学公式、状态机转移表、安全护栏、降级映射、抓拍时机与预测模型白纸黑字写透。后续编码阶段必须逐项严格实现，禁止自由发挥或私自修改阈值。

---

## 1. 端侧视觉推理与生物力学状态机（`frontend/src/vision/`）

> **零 DOM 耦合红线（`AGENTS.md §3.1`）**：本节 1.1–1.9 所述全部逻辑必须实现为纯 TypeScript 模块（`types.ts`、`geometry.ts`、`exerciseRegistry.ts`、`squatStateMachine.ts`、`pushupStateMachine.ts`、`bicepCurlStateMachine.ts`、`shoulderPressStateMachine.ts`、`lungeStateMachine.ts`、`gluteBridgeStateMachine.ts`、`scoring.ts`、`repAggregator.ts`、`speechCooldown.ts`），仅依赖纯坐标接口 `NormalizedLandmark { x: number; y: number; z: number; visibility: number }` 与调用方显式传入的 `timestampMs: number`，严禁引用任何浏览器 DOM/BOM、Vue/Pinia 或 MediaPipe 运行时实例。
>
> **策略模式 + 动作注册表（`exerciseRegistry.ts`）**：6 个计次动作全部注册为统一契约 `ExerciseStrategyDefinition`，声明动作元数据（中文名、目标肌群标签、推荐拍摄视角）、阶段进度条文案、Canvas 动态角度扇形关键点三元组与错误高亮映射，以及纯逻辑状态机工厂 `createStateMachine()`，彻底消除工作台、渲染器与推理循环中的分散 `if/else`。

### 1.1 MediaPipe Pose 33 关键点精确索引与关节夹角公式

MediaPipe Pose Landmarker 输出 33 个归一化关键点，坐标系约定为图像平面左上角为原点 $(0, 0)$，$+x$ 向右，$+y$ 向下，$x, y \in [0, 1]$，可见度置信度 $v \in [0, 1]$。

#### 精确关键点索引表（覆盖 6 类视觉动作）

| MediaPipe 索引号 | 标准关键点名称 | 下肢/核心动作（`squat`/`lunge`/`glute_bridge`）用途 | 上肢动作（`pushup`/`bicep_curl`/`shoulder_press`）用途 |
| :---: | :--- | :--- | :--- |
| `11` | `LEFT_SHOULDER` | 躯干前倾角（肩中点）、左髋角（`glute_bridge` 主角） | 左肘角起点、左身体直线角、左上臂偏移角起点 |
| `12` | `RIGHT_SHOULDER` | 躯干前倾角（肩中点）、右髋角（`glute_bridge` 主角） | 右肘角起点、右身体直线角、右上臂偏移角起点 |
| `13` | `LEFT_ELBOW` | 骨骼渲染 | 左肘角顶点、左上臂偏移角远端点 |
| `14` | `RIGHT_ELBOW` | 骨骼渲染 | 右肘角顶点、右上臂偏移角远端点 |
| `15` | `LEFT_WRIST` | 骨骼渲染 | 左肘角远端点 |
| `16` | `RIGHT_WRIST` | 骨骼渲染 | 右肘角远端点 |
| `23` | `LEFT_HIP` | 左膝角起点、躯干前倾角、左髋角顶点（`glute_bridge`） | 左身体直线角顶点、躯干垂直度基准（`bicep_curl`/`shoulder_press`） |
| `24` | `RIGHT_HIP` | 右膝角起点、躯干前倾角、右髋角顶点（`glute_bridge`） | 右身体直线角顶点、躯干垂直度基准（`bicep_curl`/`shoulder_press`） |
| `25` | `LEFT_KNEE` | 左膝角顶点（`squat`/`lunge`）、左髋角远端点（`glute_bridge`）、内扣间距 | 骨骼渲染 |
| `26` | `RIGHT_KNEE` | 右膝角顶点（`squat`/`lunge`）、右髋角远端点（`glute_bridge`）、内扣间距 | 骨骼渲染 |
| `27` | `LEFT_ANKLE` | 左膝角远端点（`squat`/`lunge`）、内扣间距 | 左身体直线角远端点 |
| `28` | `RIGHT_ANKLE` | 右膝角远端点（`squat`/`lunge`）、内扣间距 | 右身体直线角远端点 |

#### 向量点积法关节夹角计算公式（2D 图像平面）

为避免单目摄像头估算深度 `z` 抖动引入伪角度偏差，所有主关节夹角均在归一化 2D 平面 $(x, y)$ 上基于向量点积计算。给定三点 $A(x_A, y_A)$、顶点 $B(x_B, y_B)$、$C(x_C, y_C)$：

$$\vec{u} = (x_A - x_B,\; y_A - y_B), \qquad \vec{v} = (x_C - x_B,\; y_C - y_B)$$

$$\theta(A, B, C) = \arccos\!\left(\operatorname{clamp}\!\left(\frac{\vec{u} \cdot \vec{v}}{\|\vec{u}\|\,\|\vec{v}\|},\; -1.0,\; 1.0\right)\right) \times \frac{180}{\pi} \quad (\text{单位：}^\circ)$$

- 若 $\|\vec{u}\| < 10^{-6}$ 或 $\|\vec{v}\| < 10^{-6}$，返回 `null`（本帧无效，不推进状态机）。

#### 关键几何指标与左右侧选择策略

- **可见度门控与活跃侧选取**：
  - 最低可见度阈值 `VISIBILITY_MIN = 0.50`；双侧平均启用阈值 `VISIBILITY_BOTH = 0.65`。
  - 对于成对三点关节角（如左膝 `(23,25,27)` 与右膝 `(24,26,28)`）：
    1. 若左侧 3 点最小可见度 `≥ 0.65` 且右侧 3 点最小可见度 `≥ 0.65`，取双侧算术平均：$\theta = \frac{\theta_L + \theta_R}{2}$；
    2. 否则，比较左右侧 3 点平均可见度，选取较高一侧（要求该侧 3 点最小可见度 `≥ 0.50`）；
    3. 若双侧均未达到 `0.50`，判定为 `tracking_lost`，本帧暂停状态机转移（不清空当前进行中的计数，超过 `1500 ms` 持续丢失则安全复位至 `IDLE`）。
- **抗单帧毛刺滤波**：对主驱动关节角（深蹲 $\theta_{\text{knee}}$、俯卧撑 $\theta_{\text{elbow}}$）采用 **3 帧滑动中值滤波**（`median3`）。该滤波器可 100% 滤除单帧关键点跳变毛刺，同时对连续 $\ge 2$ 帧的波谷角度保持 **0° 衰减误差**。
- **6 项核心生物力学指标精确公式**：
  1. **膝关节角（$\theta_{\text{knee}}$）**：$\theta(\text{HIP}, \text{KNEE}, \text{ANKLE})$，索引 `(23,25,27)` / `(24,26,28)`。直立约 $170^\circ\text{–}180^\circ$，深蹲波谷 $\le 105^\circ$ 为深度达标。
  2. **髋关节角（$\theta_{\text{hip}}$，用于扇形角度渲染）**：$\theta(\text{SHOULDER}, \text{HIP}, \text{KNEE})$，索引 `(11,23,25)` / `(12,24,26)`。
  3. **躯干前倾角（$\theta_{\text{trunk}}$）**：
     取肩中点 $S_m = \left(\frac{x_{11}+x_{12}}{2}, \frac{y_{11}+y_{12}}{2}\right)$ 与髋中点 $H_m = \left(\frac{x_{23}+x_{24}}{2}, \frac{y_{23}+y_{24}}{2}\right)$（单侧不可见时降级为可见侧单肩与单髋），躯干向量 $\vec{t} = S_m - H_m = (\Delta x, \Delta y)$，图像坐标系垂直向上单位向量 $\vec{e}_{\text{up}} = (0, -1)$：
     $$\theta_{\text{trunk}} = \arccos\!\left(\operatorname{clamp}\!\left(\frac{-\Delta y}{\sqrt{\Delta x^2 + \Delta y^2}},\; -1.0,\; 1.0\right)\right) \times \frac{180}{\pi}$$
  4. **膝踝水平间距比（$R_{\text{ka}}$，正面/斜正面视角检测内扣）**：
     激活门控：索引 `23, 24, 25, 26, 27, 28` 最小可见度 `≥ 0.50` 且双髋水平宽 $|x_{23} - x_{24}| \ge 0.08$ 且双踝水平宽 $|x_{27} - x_{28}| \ge 0.06$：
     $$R_{\text{ka}} = \frac{|x_{25} - x_{26}|}{|x_{27} - x_{28}|}$$
  5. **肘关节角（$\theta_{\text{elbow}}$）**：$\theta(\text{SHOULDER}, \text{ELBOW}, \text{WRIST})$，索引 `(11,13,15)` / `(12,14,16)`。俯卧撑撑起约 $165^\circ\text{–}180^\circ$、下放波谷 $\le 100^\circ$；哑铃弯举垂臂约 $160^\circ\text{–}178^\circ$、顶峰收缩 $\le 60^\circ$；过头推举起始架位约 $75^\circ\text{–}95^\circ$、顶部锁定 $\ge 160^\circ$。
  6. **身体直线角（$\theta_{\text{body}}$）**：$\theta(\text{SHOULDER}, \text{HIP}, \text{ANKLE})$，索引 `(11,23,27)` / `(12,24,28)`。核心稳定呈直线约 $170^\circ\text{–}180^\circ$，塌腰或翘臀均导致该角 $< 160^\circ$。
  7. **上臂垂直偏移角（$\theta_{\text{elbow\_drift}}$，用于哑铃弯举监测肘部前移借力）**：
     取上臂向量 $\vec{a} = \text{ELBOW} - \text{SHOULDER} = (\Delta x, \Delta y)$（索引 `11->13` / `12->14`）与图像垂直向下单位向量 $\vec{e}_{\text{down}} = (0, 1)$ 夹角（可见度门控策略同成对关节角；双侧均可见时取较大偏移角防止单臂借力漏检）：
     $$\theta_{\text{elbow\_drift}} = \arccos\!\left(\operatorname{clamp}\!\left(\frac{\Delta y}{\sqrt{\Delta x^2 + \Delta y^2}},\; -1.0,\; 1.0\right)\right) \times \frac{180}{\pi}$$
  8. **主导/前侧膝关节角（$\theta_{\text{lead\_knee}}$，用于弓箭步蹲）**：
     基于左右膝角 `(23,25,27)` 与 `(24,26,28)`，当双侧最小可见度均 `≥ 0.65` 时取较弯曲一侧 $\min(\theta_L, \theta_R)$ 以锁定前侧主导发力腿；否则取满足 `≥ 0.50` 的高可见度侧。

---

### 1.2 深蹲（`squat`）完整状态转移表与错误规则

状态枚举：`IDLE`（直立待机）、`DESCENDING`（离心下蹲）、`BOTTOM`（波谷区间）、`ASCENDING`（向心回升）、`REP_COMPLETE`（瞬态结算并立即复位至 `IDLE`）。

#### 深蹲状态转移表

| 当前状态 | 目标状态 | 进入/退出角度与时长阈值 | 防抖连续帧数 | 副作用与计数触发点 |
| :--- | :--- | :--- | :---: | :--- |
| `IDLE` | `DESCENDING` | $\theta_{\text{knee}} < 155^\circ$（过滤 `168°–178°` 站立抖动噪声） | `3` 帧 | 记录**首帧**低于 `155°` 的时刻为 `repStartTs`；初始化 `minKnee = 180°`, `maxTrunkLean = 0°`, `minKneeAnkleRatio = null`, `activeErrors = Set()`；自 `DESCENDING` 起每帧持续刷新 `minKnee` 与对应 `bottomTs` |
| `DESCENDING` | `IDLE`（中止） | 未进入 `BOTTOM` 前回弹至 $\theta_{\text{knee}} \ge 162^\circ$ | `3` 帧 | 判定为无效微蹲/晃动，放弃本次周期，**不计数** |
| `DESCENDING` | `BOTTOM` | $\theta_{\text{knee}} \le 135^\circ$（涵盖标准深蹲与 `120°` 浅蹲尝试） | `2` 帧 | 进入波谷追踪阶段；继续每帧刷新 `minKnee` 及对应时刻 `bottomTs` |
| `BOTTOM` | `ASCENDING` | $\theta_{\text{knee}} \ge \text{minKnee} + 12^\circ$ | `2` 帧 | 锁定 `eccentricMs = bottomTs - repStartTs`；立即检查深度不足规则（`minKnee > 105°`） |
| `ASCENDING` | `REP_COMPLETE` | $\theta_{\text{knee}} \ge 160^\circ$ 且 `(timestampMs - repStartTs) >= 500 ms` | `3` 帧 | **计数触发点**：`repCount += 1`，冻结本 rep 全部错误码、角度偏差与评分，输出 `RepCompletedEvent` |
| `REP_COMPLETE` | `IDLE` | 无条件瞬态迁移 | `0` 帧（即时） | 重置单次极值缓存，等待下一次下蹲 |

#### 深蹲 3 条可计算错误判定规则（与 `FR-06` / `AC-06-1` 100% 对齐）

| 错误码 (`FormErrorCode`) | 生效阶段 | 精确数学触发条件 | 防抖要求 | 涉事变红骨骼段 | 语音纠偏文案 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `SQUAT_INSUFFICIENT_DEPTH` | `BOTTOM -> ASCENDING` 结算 | $\theta_{\text{knee,min}} > 105^\circ$ | 极值锁定即判定 | 髋-膝-踝（双下肢） | 下蹲再深一点，大腿尽量平行地面 |
| `SQUAT_EXCESSIVE_LEAN` | `DESCENDING` / `BOTTOM` / `ASCENDING` | $\theta_{\text{trunk}} > 45^\circ$ | 连续 `3` 帧 | 肩-髋（躯干中轴） | 保持背部挺直，减少身体过度前倾 |
| `SQUAT_KNEE_VALGUS` | `DESCENDING` / `BOTTOM` | 正面门控通过且 $R_{\text{ka}} < 0.78$ | 连续 `3` 帧 | 左/右膝-踝段及双膝节点 | 膝盖不要内扣，顺着脚尖方向外展 |

---

### 1.3 俯卧撑（`pushup`）完整状态转移表与错误规则

#### 俯卧撑状态转移表

| 当前状态 | 目标状态 | 进入/退出角度与时长阈值 | 防抖连续帧数 | 副作用与计数触发点 |
| :--- | :--- | :--- | :---: | :--- |
| `IDLE` | `DESCENDING` | $\theta_{\text{elbow}} < 150^\circ$ | `3` 帧 | 记录**首帧**低于 `150°` 的时刻为 `repStartTs`（保证快速离心精确计测）；初始化 `minElbow = 180°`, `minBodyLine = 180°`, `activeErrors = Set()`；自 `DESCENDING` 起每帧持续刷新 `minElbow` 与 `bottomTs`（避免超快离心在切入 `BOTTOM` 前错过波谷） |
| `DESCENDING` | `IDLE`（中止） | 未进入 `BOTTOM` 前回弹至 $\theta_{\text{elbow}} \ge 158^\circ$ | `3` 帧 | 判定为无效微屈，放弃本次周期，**不计数** |
| `DESCENDING` | `BOTTOM` | $\theta_{\text{elbow}} \le 130^\circ$（涵盖标准 `75°–88°` 与浅放 `118°`） | `2` 帧 | 进入波谷追踪阶段；继续每帧刷新 `minElbow` 及对应时刻 `bottomTs` |
| `BOTTOM` | `ASCENDING` | $\theta_{\text{elbow}} \ge \text{minElbow} + 12^\circ$ | `2` 帧 | 锁定 `eccentricMs = bottomTs - repStartTs`；立即检查下放不足（`minElbow > 100°`）与离心过快（`eccentricMs < 400 ms`） |
| `ASCENDING` | `REP_COMPLETE` | $\theta_{\text{elbow}} \ge 155^\circ$ 且 `(timestampMs - repStartTs) >= 400 ms` | `3` 帧 | **计数触发点**：`repCount += 1`，冻结本 rep 全部错误码、角度偏差与评分，输出 `RepCompletedEvent` |
| `REP_COMPLETE` | `IDLE` | 无条件瞬态迁移 | `0` 帧（即时） | 重置单次极值缓存，等待下一次下放 |

#### 俯卧撑 3 条可计算错误判定规则（与 `FR-06` / `AC-06-2` 100% 对齐）

| 错误码 (`FormErrorCode`) | 生效阶段 | 精确数学触发条件 | 防抖要求 | 涉事变红骨骼段 | 语音纠偏文案 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `PUSHUP_INSUFFICIENT_DEPTH` | `BOTTOM -> ASCENDING` 结算 | $\theta_{\text{elbow,min}} > 100^\circ$ | 极值锁定即判定 | 肩-肘-腕（双上肢） | 胸部再下放低一些，充分屈肘 |
| `PUSHUP_HIP_SAG_OR_PIKE` | `DESCENDING` / `BOTTOM` / `ASCENDING` | $\theta_{\text{body}} < 160^\circ$ | 连续 `3` 帧 | 肩-髋-踝（核心躯干链） | 收紧核心和臀部，保持身体呈一条直线 |
| `PUSHUP_FAST_ECCENTRIC` | `BOTTOM -> ASCENDING` 结算 | $\text{eccentricMs} < 400\text{ ms}$ | 阶段锁定即判定 | 肩-肘-腕（双上肢） | 下放速度太快了，请控制离心节奏 |

---

### 1.3.1 哑铃弯举（`bicep_curl`）状态转移表与错误规则

核心肌群标签：`肱二头肌 / 前臂 / 三角肌前束`；推荐视角：`正面 / 45° 斜侧面`；主驱动角：$\theta_{\text{elbow}}$（`11-13-15` / `12-14-16`，`median3` 滤波）。

| 当前状态 | 目标状态 | 进入/退出角度与时长阈值 | 防抖连续帧数 | 副作用与计数触发点 |
| :--- | :--- | :--- | :---: | :--- |
| `IDLE` | `DESCENDING`（向心上举） | $\theta_{\text{elbow}} < 145^\circ$（过滤垂臂 `160°–178°` 抖动） | `3` 帧 | 记录首帧时刻 `repStartTs`，持续追踪 `minElbow`、`maxElbowDrift`、`maxTrunkLean` |
| `DESCENDING` | `IDLE`（中止） | 未进入 `BOTTOM` 前回弹至 $\theta_{\text{elbow}} \ge 155^\circ$ | `3` 帧 | 判定为无效微晃，不计数 |
| `DESCENDING` | `BOTTOM`（弯举顶峰区间） | $\theta_{\text{elbow}} \le 105^\circ$（覆盖标准 `35°–55°` 与幅度不足 `75°–95°`） | `2` 帧 | 持续刷新 `minElbow` 与 `bottomTs` |
| `BOTTOM` | `ASCENDING`（离心下放） | $\theta_{\text{elbow}} \ge \text{minElbow} + 12^\circ$ | `2` 帧 | 锁定阶段耗时；结算 `BICEP_CURL_INSUFFICIENT_RANGE`（`minElbow > 60°`） |
| `ASCENDING` | `REP_COMPLETE` | $\theta_{\text{elbow}} \ge 150^\circ$ 且 `(timestampMs - repStartTs) >= 500 ms` | `3` 帧 | **计数触发点**：`repCount += 1`，冻结评分、角度偏差与抓拍信号 |
| `REP_COMPLETE` | `IDLE` | 无条件瞬态迁移 | `0` 帧 | 重置单次极值缓存 |

| 错误码 (`FormErrorCode`) | 生效阶段 | 精确数学触发条件 | 防抖要求 | 涉事变红骨骼段 | 语音纠偏文案 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `BICEP_CURL_INSUFFICIENT_RANGE` | `BOTTOM -> ASCENDING` 结算 | $\theta_{\text{elbow,min}} > 60^\circ$ | 极值锁定即判定 | 肩-肘-腕（双上肢） | 弯举再抬高一点，充分收缩肱二头肌 |
| `BICEP_CURL_ELBOW_SWING` | `DESCENDING` / `BOTTOM` / `ASCENDING` | $\theta_{\text{elbow\_drift}} > 30^\circ$ 或 $\theta_{\text{trunk}} > 20^\circ$ | 连续 `3` 帧 | 肩-肘、肩-髋 | 大臂贴紧躯干，不要前移肘部或晃身借力 |

---

### 1.3.2 过头推举（`shoulder_press`）状态转移表与错误规则

核心肌群标签：`三角肌 / 肱三头肌 / 核心稳定`；推荐视角：`正面 / 45° 斜侧面`；主驱动角：$\theta_{\text{elbow}}$（`11-13-15` / `12-14-16`，`median3` 滤波，顶峰型状态机 `IDLE -> ASCENDING -> PEAK -> DESCENDING -> REP_COMPLETE`）。

| 当前状态 | 目标状态 | 进入/退出角度与时长阈值 | 防抖连续帧数 | 副作用与计数触发点 |
| :--- | :--- | :--- | :---: | :--- |
| `IDLE` | `ASCENDING`（上推发力） | $\theta_{\text{elbow}} > 105^\circ$（过滤架位 `75°–98°` 抖动） | `3` 帧 | 记录 `repStartTs`，持续追踪 `maxElbow` 与 `maxTrunkLean` |
| `ASCENDING` | `IDLE`（中止） | 未进入 `PEAK` 前回落至 $\theta_{\text{elbow}} \le 98^\circ$ | `3` 帧 | 判定为无效蓄力晃动，不计数 |
| `ASCENDING` | `PEAK`（顶峰锁定区间） | $\theta_{\text{elbow}} \ge 130^\circ$（覆盖标准 `165°–178°` 与未推直 `138°–155°`） | `2` 帧 | 持续刷新 `maxElbow` 与 `peakTs` |
| `PEAK` | `DESCENDING`（离心回落） | $\theta_{\text{elbow}} \le \text{maxElbow} - 12^\circ$ | `2` 帧 | 结算 `SHOULDER_PRESS_INCOMPLETE_LOCKOUT`（`maxElbow < 160°`） |
| `DESCENDING` | `REP_COMPLETE` | $\theta_{\text{elbow}} \le 100^\circ$ 且 `(timestampMs - repStartTs) >= 500 ms` | `3` 帧 | **计数触发点**：`repCount += 1`，`eccentricMs = timestampMs - peakTs`，主极值角记为 `maxElbow` |
| `REP_COMPLETE` | `IDLE` | 无条件瞬态迁移 | `0` 帧 | 重置单次极值缓存 |

| 错误码 (`FormErrorCode`) | 生效阶段 | 精确数学触发条件 | 防抖要求 | 涉事变红骨骼段 | 语音纠偏文案 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `SHOULDER_PRESS_INCOMPLETE_LOCKOUT` | `PEAK -> DESCENDING` 结算 | $\theta_{\text{elbow,max}} < 160^\circ$ | 极值锁定即判定 | 肩-肘-腕（双上肢） | 手臂再向上推直一些，顶部充分锁定 |
| `SHOULDER_PRESS_TRUNK_LEAN` | `ASCENDING` / `PEAK` / `DESCENDING` | $\theta_{\text{trunk}} > 20^\circ$ | 连续 `3` 帧 | 肩-髋（躯干中轴） | 收紧核心与肋骨，不要后仰或侧倾借力 |

---

### 1.3.3 弓箭步蹲（`lunge`）状态转移表与错误规则

核心肌群标签：`股四头肌 / 臀大肌 / 腘绳肌`；推荐视角：`侧面 90°`；主驱动角：$\theta_{\text{lead\_knee}}$（`23-25-27` / `24-26-28`，`median3` 滤波）。

| 当前状态 | 目标状态 | 进入/退出角度与时长阈值 | 防抖连续帧数 | 副作用与计数触发点 |
| :--- | :--- | :--- | :---: | :--- |
| `IDLE` | `DESCENDING`（离心下蹲） | $\theta_{\text{lead\_knee}} < 150^\circ$（过滤站立 `162°–178°` 抖动） | `3` 帧 | 记录 `repStartTs`，持续追踪 `minKnee` 与 `maxTrunkLean` |
| `DESCENDING` | `IDLE`（中止） | 未进入 `BOTTOM` 前回弹至 $\theta_{\text{lead\_knee}} \ge 158^\circ$ | `3` 帧 | 判定为无效微屈，不计数 |
| `DESCENDING` | `BOTTOM`（波谷区间） | $\theta_{\text{lead\_knee}} \le 132^\circ$（覆盖标准 `85°–98°` 与浅蹲 `115°–126°`） | `2` 帧 | 持续刷新 `minKnee` 与 `bottomTs` |
| `BOTTOM` | `ASCENDING`（向心站起） | $\theta_{\text{lead\_knee}} \ge \text{minKnee} + 12^\circ$ | `2` 帧 | 锁定 `eccentricMs`；结算 `LUNGE_INSUFFICIENT_DEPTH`（`minKnee > 105°`） |
| `ASCENDING` | `REP_COMPLETE` | $\theta_{\text{lead\_knee}} \ge 155^\circ$ 且 `(timestampMs - repStartTs) >= 500 ms` | `3` 帧 | **计数触发点**：`repCount += 1`，冻结评分与偏差 |
| `REP_COMPLETE` | `IDLE` | 无条件瞬态迁移 | `0` 帧 | 重置单次极值缓存 |

| 错误码 (`FormErrorCode`) | 生效阶段 | 精确数学触发条件 | 防抖要求 | 涉事变红骨骼段 | 语音纠偏文案 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `LUNGE_INSUFFICIENT_DEPTH` | `BOTTOM -> ASCENDING` 结算 | $\theta_{\text{lead\_knee,min}} > 105^\circ$ | 极值锁定即判定 | 髋-膝-踝（双下肢） | 弓箭步再蹲深一点，前侧膝角尽量接近九十度 |
| `LUNGE_EXCESSIVE_LEAN` | `DESCENDING` / `BOTTOM` / `ASCENDING` | $\theta_{\text{trunk}} > 30^\circ$ | 连续 `3` 帧 | 肩-髋（躯干中轴） | 挺直上半身，核心收紧不要向前倾倒 |

---

### 1.3.4 仰卧臀桥（`glute_bridge`）状态转移表与错误规则

核心肌群标签：`臀大肌 / 腘绳肌 / 核心稳定`；推荐视角：`侧面 90°`；主驱动角：$\theta_{\text{hip}}$（`11-23-25` / `12-24-26`，`median3` 滤波，顶峰型状态机 `IDLE -> ASCENDING -> PEAK -> DESCENDING -> REP_COMPLETE`）。

| 当前状态 | 目标状态 | 进入/退出角度与时长阈值 | 防抖连续帧数 | 副作用与计数触发点 |
| :--- | :--- | :--- | :---: | :--- |
| `IDLE` | `ASCENDING`（顶髋上抬） | $\theta_{\text{hip}} > 135^\circ$（过滤仰卧 `110°–130°` 抖动） | `3` 帧 | 记录 `repStartTs`，持续追踪 `maxHip` |
| `ASCENDING` | `IDLE`（中止） | 未进入 `PEAK` 前回落至 $\theta_{\text{hip}} \le 130^\circ$ | `3` 帧 | 判定为无效骨盆微抬，不计数 |
| `ASCENDING` | `PEAK`（顶峰伸髋区间） | $\theta_{\text{hip}} \ge 148^\circ$（覆盖标准 `168°–178°` 与未伸直 `150°–162°`） | `2` 帧 | 持续刷新 `maxHip` 与 `peakTs` |
| `PEAK` | `DESCENDING`（离心回落） | $\theta_{\text{hip}} \le \text{maxHip} - 8^\circ$ | `2` 帧 | 结算 `GLUTE_BRIDGE_INCOMPLETE_EXTENSION`（`maxHip < 165°`），启动 `minResetHip` 追踪 |
| `DESCENDING` | `REP_COMPLETE -> IDLE`（完整复位） | $\theta_{\text{hip}} \le 132^\circ$ 且 `(timestampMs - repStartTs) >= 500 ms` | `3` 帧 | **计数触发点**：`repCount += 1`，无下放未复位错误 |
| `DESCENDING` | `REP_COMPLETE -> ASCENDING`（提前反弹） | `minResetHip > 132°` 且 `minResetHip <= maxHip - 10°` 时，连续回升至 $\theta_{\text{hip}} \ge \text{minResetHip} + 8^\circ$ 且总时长 `>= 500 ms` | `2` 帧 | 触发 `GLUTE_BRIDGE_INCOMPLETE_RESET` 并结算当前 rep，随即无缝切入下一次 `ASCENDING` 保持零漏计 |

| 错误码 (`FormErrorCode`) | 生效阶段 | 精确数学触发条件 | 防抖要求 | 涉事变红骨骼段 | 语音纠偏文案 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `GLUTE_BRIDGE_INCOMPLETE_EXTENSION` | `PEAK -> DESCENDING` 结算 | $\theta_{\text{hip,max}} < 165^\circ$ | 极值锁定即判定 | 肩-髋-膝（双髋伸展链） | 顶峰时夹紧臀部，将髋部充分顶起伸直 |
| `GLUTE_BRIDGE_INCOMPLETE_RESET` | `DESCENDING` 提前反弹结算 | $\theta_{\text{hip,reset\_min}} > 132^\circ$ | 反弹连续 `2` 帧 | 肩-髋-膝（双髋伸展链） | 每次下放让臀部充分回落接近地面，再进行下一次顶髋 |

---

### 1.4 单次动作评分公式（`0–100`）与角度偏差对象生成

每次进入 `REP_COMPLETE` 时，以满分 `100.0` 为起点执行确定性扣分并钳位至 `[0.0, 100.0]`（保留 1 位小数）：

- **深蹲扣分公式**：
  - 深度扣分：$P_{\text{depth}} = \begin{cases} \min(35,\; 15 + 0.8 \cdot (\theta_{\text{knee,min}} - 105)), & \theta_{\text{knee,min}} > 105^\circ \\ 0.3 \cdot (\theta_{\text{knee,min}} - 95), & 95^\circ < \theta_{\text{knee,min}} \le 105^\circ \\ 0, & \theta_{\text{knee,min}} \le 95^\circ \end{cases}$
  - 前倾扣分：$P_{\text{lean}} = \begin{cases} \min(30,\; 12 + 0.9 \cdot (\theta_{\text{trunk,max}} - 45)), & \theta_{\text{trunk,max}} > 45^\circ \\ 0.2 \cdot (\theta_{\text{trunk,max}} - 35), & 35^\circ < \theta_{\text{trunk,max}} \le 45^\circ \\ 0, & \theta_{\text{trunk,max}} \le 35^\circ \end{cases}$
  - 内扣扣分（仅触发 `SQUAT_KNEE_VALGUS` 时）：$P_{\text{valgus}} = \min(25,\; 12 + 80 \cdot (0.78 - R_{\text{ka,min}}))$
  - $\text{Score}_{\text{squat}} = \operatorname{round}(\operatorname{clamp}(100 - P_{\text{depth}} - P_{\text{lean}} - P_{\text{valgus}},\; 0,\; 100),\; 1)$
- **俯卧撑扣分公式**：
  - 深度扣分：$P_{\text{depth}} = \begin{cases} \min(35,\; 15 + 0.8 \cdot (\theta_{\text{elbow,min}} - 100)), & \theta_{\text{elbow,min}} > 100^\circ \\ 0.3 \cdot (\theta_{\text{elbow,min}} - 90), & 90^\circ < \theta_{\text{elbow,min}} \le 100^\circ \\ 0, & \theta_{\text{elbow,min}} \le 90^\circ \end{cases}$
  - 核心失稳扣分：$P_{\text{core}} = \begin{cases} \min(30,\; 14 + 0.8 \cdot (160 - \theta_{\text{body,min}})), & \theta_{\text{body,min}} < 160^\circ \\ 0.25 \cdot (168 - \theta_{\text{body,min}}), & 160^\circ \le \theta_{\text{body,min}} < 168^\circ \\ 0, & \theta_{\text{body,min}} \ge 168^\circ \end{cases}$
  - 离心过快扣分（$\text{eccentricMs} < 400$）：$P_{\text{ecc}} = \min(20,\; 10 + 0.04 \cdot (400 - \text{eccentricMs}))$
  - $\text{Score}_{\text{pushup}} = \operatorname{round}(\operatorname{clamp}(100 - P_{\text{depth}} - P_{\text{core}} - P_{\text{ecc}},\; 0,\; 100),\; 1)$
- **哑铃弯举（`bicep_curl`）扣分公式**：
  - 幅度扣分：$P_{\text{range}} = \begin{cases} \min(35,\; 15 + 0.8 \cdot (\theta_{\text{elbow,min}} - 60)), & \theta_{\text{elbow,min}} > 60^\circ \\ 0.3 \cdot (\theta_{\text{elbow,min}} - 50), & 50^\circ < \theta_{\text{elbow,min}} \le 60^\circ \\ 0, & \theta_{\text{elbow,min}} \le 50^\circ \end{cases}$
  - 肘移/晃动扣分（令 $\delta_{\text{swing}} = \max(\theta_{\text{drift,max}} - 30,\; \theta_{\text{trunk,max}} - 20,\; 0)$）：若触发 `BICEP_CURL_ELBOW_SWING` 或 $\delta_{\text{swing}} > 0$，$P_{\text{swing}} = \min(30,\; 14 + 0.9 \cdot \delta_{\text{swing}})$；否则若 $\theta_{\text{drift,max}} > 22^\circ$，$P_{\text{swing}} = 0.25 \cdot (\theta_{\text{drift,max}} - 22)$；否则 $0$。
  - $\text{Score}_{\text{bicep\_curl}} = \operatorname{round}(\operatorname{clamp}(100 - P_{\text{range}} - P_{\text{swing}},\; 0,\; 100),\; 1)$
- **过头推举（`shoulder_press`）扣分公式**：
  - 顶部锁定扣分：$P_{\text{lockout}} = \begin{cases} \min(35,\; 15 + 0.8 \cdot (160 - \theta_{\text{elbow,max}})), & \theta_{\text{elbow,max}} < 160^\circ \\ 0.3 \cdot (166 - \theta_{\text{elbow,max}}), & 160^\circ \le \theta_{\text{elbow,max}} < 166^\circ \\ 0, & \theta_{\text{elbow,max}} \ge 166^\circ \end{cases}$
  - 躯干倾斜扣分：$P_{\text{lean}} = \begin{cases} \min(30,\; 12 + 0.9 \cdot (\theta_{\text{trunk,max}} - 20)), & \theta_{\text{trunk,max}} > 20^\circ \\ 0.25 \cdot (\theta_{\text{trunk,max}} - 14), & 14^\circ < \theta_{\text{trunk,max}} \le 20^\circ \\ 0, & \theta_{\text{trunk,max}} \le 14^\circ \end{cases}$
  - $\text{Score}_{\text{shoulder\_press}} = \operatorname{round}(\operatorname{clamp}(100 - P_{\text{lockout}} - P_{\text{lean}},\; 0,\; 100),\; 1)$
- **弓箭步蹲（`lunge`）扣分公式**：
  - 深度扣分：$P_{\text{depth}} = \begin{cases} \min(35,\; 15 + 0.8 \cdot (\theta_{\text{knee,min}} - 105)), & \theta_{\text{knee,min}} > 105^\circ \\ 0.3 \cdot (\theta_{\text{knee,min}} - 95), & 95^\circ < \theta_{\text{knee,min}} \le 105^\circ \\ 0, & \theta_{\text{knee,min}} \le 95^\circ \end{cases}$
  - 前倾扣分：$P_{\text{lean}} = \begin{cases} \min(30,\; 12 + 0.9 \cdot (\theta_{\text{trunk,max}} - 30)), & \theta_{\text{trunk,max}} > 30^\circ \\ 0.25 \cdot (\theta_{\text{trunk,max}} - 22), & 22^\circ < \theta_{\text{trunk,max}} \le 30^\circ \\ 0, & \theta_{\text{trunk,max}} \le 22^\circ \end{cases}$
  - $\text{Score}_{\text{lunge}} = \operatorname{round}(\operatorname{clamp}(100 - P_{\text{depth}} - P_{\text{lean}},\; 0,\; 100),\; 1)$
- **仰卧臀桥（`glute_bridge`）扣分公式**：
  - 顶峰伸髋扣分：$P_{\text{ext}} = \begin{cases} \min(35,\; 15 + 0.8 \cdot (165 - \theta_{\text{hip,max}})), & \theta_{\text{hip,max}} < 165^\circ \\ 0.3 \cdot (170 - \theta_{\text{hip,max}}), & 165^\circ \le \theta_{\text{hip,max}} < 170^\circ \\ 0, & \theta_{\text{hip,max}} \ge 170^\circ \end{cases}$
  - 下放未复位扣分（触发 `GLUTE_BRIDGE_INCOMPLETE_RESET` 时）：$P_{\text{reset}} = \min(25,\; 12 + 0.8 \cdot \max(0,\; \theta_{\text{hip,reset\_min}} - 132))$
  - $\text{Score}_{\text{glute\_bridge}} = \operatorname{round}(\operatorname{clamp}(100 - P_{\text{ext}} - P_{\text{reset}},\; 0,\; 100),\; 1)$
- **标准动作验算**：深蹲标准动作（膝角 `85°–92°`、前倾 `20°–30°`、比值 `≥ 0.92`）得分 `100.0 ≥ 85`；浅蹲 `120°` 得分 `100 - (15 + 12) = 73.0`；俯卧撑标准动作（肘角 `75°–88°`、直线角 `172°–179°`、离心 `900 ms`）得分 `100.0 ≥ 85`。完全满足 `AC-06-1`、`AC-06-2`。

### 1.5 语音播报冷却控制器（`speechCooldown.ts`）

- 纯函数/状态类 `SpeechCooldownController(cooldownMs = 4000)`：
  - 维护 `lastSpokenAt: Map<string, number>`，按 `eventKey`（错误码或里程碑键）记录上次放行时间戳。
  - 判定方法 `shouldSpeak(eventKey: string, nowMs: number, isMuted: boolean, hasSpeechApi: boolean): { speak: boolean; showToast: boolean }`：
    1. `showToast` 始终在冷却窗口外（或每次新错误事件）返回 `true`，确保静音或无 `speechSynthesis` API 时屏幕 Toast 100% 展示（满足 `AC-07-1`）。
    2. 若 `lastSpokenAt.has(eventKey)` 且 `nowMs - lastSpokenAt.get(eventKey)! < cooldownMs`：返回 `{ speak: false, showToast: false }`（防抖抑制）。
    3. 更新 `lastSpokenAt.set(eventKey, nowMs)`；若 `isMuted === true` 或 `hasSpeechApi === false`，返回 `{ speak: false, showToast: true }`，否则返回 `{ speak: true, showToast: true }`。
  - 适配层 `speechSpeaker.ts` 在 `speak === true` 时先调用 `window.speechSynthesis.cancel()` 清除积压队列，再 `speak(new SpeechSynthesisUtterance(text))`（`lang = 'zh-CN'`, `rate = 1.1`），并在点击静音时立即 `cancel()`。

### 1.6 演示播放有效时钟（`playbackClock.ts`）

- 纯 TypeScript 状态类 `PlaybackClock`（零 DOM/BOM，所有时间戳由调用方显式传入），作为 AI Trainer 工作台“进度条 + 会话级暂停 + 拖动定位 + 单次播放”的唯一时间事实来源，严格对齐 `FR-05` / `AC-05-3` / `AC-05-4`：
  - **状态机**：`idle -> playing <-> paused -> ended`；`start(nowMs, { durationMs, startPositionMs })` 重置并进入 `playing`；`tick(nowMs)` 在 `playing` 时按 `nowMs - lastTickMs` 推进 `positionMs` 与 `activeMs`，当 `durationMs > 0` 且到达总时长时钳位至终点并自动置为 `ended`（`durationMs = 0` 表示摄像头直播流，无终点、不自动结束）。
  - **双计时口径**：`positionMs` 为媒体/剧本时间轴位置（驱动进度条显示与定位，真实视频可由 `syncPosition(video.currentTime * 1000)` 纠偏）；`activeMs` 为自最近一次 `start` / `seek` 起累计的**有效播放/分析时长**（不含暂停区间，`seek` 后重新累计），驱动工作台“用时”与归档 `total_duration_ms`。
  - **暂停/继续**：`pause(nowMs)` 先结算至当前时刻再冻结；`resume(nowMs)` 仅重置 `lastTickMs`，不改变 `positionMs` / `activeMs`，因此暂停区间不会进入状态机帧时间戳、语音冷却与动作耗时判定。
  - **定位**：`seek(targetMs, nowMs)` 将位置钳位至 `[0, durationMs]` 并重置 `activeMs = 0`；若原为 `ended` 且目标 `< durationMs`，清除结束态并恢复 `playing`（自动续播）；若原为暂停或播放中则保持原状态。
  - **纯函数**：`formatPlaybackTime(ms)`（`mm:ss`，分钟可超过 59）、`computeProgressRatio(positionMs, durationMs)`（`0..1` 钳位，`durationMs <= 0` 返回 0）、`clampPlaybackPosition(targetMs, durationMs)`。
- 适配层 `poseRunner.ts` 集成约定：暂停时停止 `requestAnimationFrame` 推理循环、取消当前语音播报并保留最后遥测快照（`playbackStatus = 'paused'`）；恢复时重置 FPS 统计窗口；`seek` 后重置状态机、抓拍器、语音冷却、里程碑标记与叠加层（等同于从目标时间点重新开始本组分析）；合成演示流以注册表 `sandboxScriptDurationMs` 为有限时长，真实 MP4 与上传视频以 `video.duration` 为时长且 `loop = false`，播放结束停在终点等待重播。

### 1.7 实时摄像头记录会话与合成录像（`cameraRecordingSession.ts` / `cameraCompositeRecorder.ts` / `poseRunner.ts`）

- **纯 TypeScript 记录状态机 `cameraRecordingSession.ts`**（零 DOM/BOM，可脱离浏览器单测）：
  - 状态集合：`idle`（未进入摄像头源）、`preview`（预览分析，不保存）、`recording`（正式记录与录像）、`paused`（分析/录像同步暂停）、`completed`（记录完成）。
  - 合法迁移：`enterPreview()`（`idle -> preview`）、`start()`（仅 `preview -> recording`）、`pause()`（`recording -> paused`）、`resume()`（`paused -> recording`）、`finish()`（`recording|paused -> completed`）、`reset()`（`-> idle`）、`restartPreview()`（`completed|preview -> preview`）；非法迁移返回 `false` 且不改变状态。
  - 派生约束：仅 `recording` 允许提交异常抓拍与绘制录像合成帧；仅 `completed`（且存在 ≥ 1 次有效动作）允许归档；对外展示的播放状态映射为 `preview -> idle`、`recording -> playing`、`paused -> paused`、`completed -> ended`。
- **时间口径**：记录持续时间复用 `PlaybackClock`（`durationMs = 0` 直播模式）；`start()` 时调用 `clock.start(now, {durationMs: 0})` 并清零状态机/抓拍器/语音冷却/里程碑/起点时间；`pause()` 调用 `clock.pause(now)` 冻结有效时长；`finish()` 调用 `clock.markEnded(now)` 保留 `activeElapsedMs` 作为录像时长与归档 `total_duration_ms`（不含暂停区间）。`MediaPipe` 输入时间戳由独立且终身单调的 `monotonicTimestamp.ts` 分配，`resetAnalysisState` 不得回拨该序列。
- **合成录像适配层 `cameraCompositeRecorder.ts`**：
  - 以离屏 `<canvas>` 作为录制源，宽度上限 `640 px` 等比缩放，逐帧绘制顺序：深色底 $\rightarrow$ 水平镜像绘制的摄像头帧（与页面自拍预览一致） $\rightarrow$ 调用 `renderPoseOverlay(..., { mirrorX: true })` 叠加变色骨骼与角度扇形/度数标注；通过 `canvas.captureStream(30)` 生成视频轨并交给 `MediaRecorder`（`videoBitsPerSecond ≈ 1_200_000`）。
  - MIME 协商顺序：`video/webm;codecs=vp9` → `video/webm;codecs=vp8` → `video/webm` → `video/mp4;codecs=h264` → `video/mp4`；`start(250)` 分片收集数据，`pause()` / `resume()` 同步控制录制状态，`stop()` 合并为 `Blob` 并生成 `ObjectURL`；`cancel()` / 重新录制 / 切换源 / 卸载时停止流轨并回收 `ObjectURL`。
  - **降级**：`MediaRecorder` 或 `canvas.captureStream` 不可用时 `recordingSupported = false`，仅提示并继续记录动作指标与抓拍，不阻塞开始/暂停/结束/归档。
- **适配层 `poseRunner.ts` 摄像头生命周期**：
  - `startCameraSource()` 仅进入 `preview` 并启动预览推理循环（骨骼/角度/实时计数可见），不启动 `MediaRecorder`、不提交抓拍、不累计有效用时；
  - `startCameraRecording()`：重置分析状态（计数/得分/用时/提示/抓拍清零，`started_at = now`），进入 `recording` 并启动合成录像；`pauseCameraRecording()` / `resumeCameraRecording()` 同步冻结/恢复推理循环、视频元素、时钟与 `MediaRecorder`；`finishCameraRecording()` 停止时钟与录制并生成录像产物（结束后 `completed`，页内可回放）；
  - 仅 `recording` 阶段将状态机快照信号交给 `OffscreenSnapshotCapturer`；`buildSessionCreatePayload()` 在摄像头模式下仅在 `completed` 时返回载荷，`started_at` / `ended_at` 取开始与结束记录时刻，`total_duration_ms` 取 `clock.activeElapsedMs`；
  - `startCameraRecording()` 或 `resetWorkoutState()`/`setExercise()`/源切换/`dispose()` 触发录制清理时，停止并释放 `MediaRecorder`、`MediaStreamTrack` 与 `ObjectURL`。
- **后端录像持久化**：`POST /api/v1/sessions/{session_id}/recording` 以原始二进制请求体（`Content-Type: video/webm` 或 `video/mp4`）+ `duration_ms` 查询参数接收录像；`services/session_service.py` 流式校验 `≤ 64 MiB`、`100 ≤ duration_ms ≤ 600000` 并写入 `RECORDING_STORAGE_DIR/session_{id}.{webm|mp4}`，数据库仅保存相对文件名与元数据；`GET /api/v1/sessions/{session_id}/recording` 经 `FileResponse` 流式返回；沙盒重置删除会话前收集 `recording_path` 并同步清理磁盘文件。

---

## 2. 近 72 小时肌群疲劳衰减与准备度引擎（`backend/app/engines/fatigue.py`）

> **纯 Python 红线（`AGENTS.md §3.2`）**：本模块零 FastAPI、零 SQLAlchemy、零网络、零隐式 `datetime.now()`；参考时间 `now: datetime` 必须显式传参。

### 2.1 动作容量到主要/次要肌群权重映射表

单次训练会话归档（或历史计划完成）产生 `muscle_fatigue_logs` 时的精确映射系数如下：

| 动作编码 (`exercise_code`) | 基准容量系数 (`base_load`) | 膝关节负荷 (`knee_load`) | 视觉支持 | 主要肌群 (`primary`, 权重) | 次要肌群 (`secondary`, 权重) |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `squat`（自重深蹲） | `2.5 / 次` | `high` | 是 | `quads: 0.75`, `glutes: 0.55` | `hamstrings: 0.25`, `abs: 0.20`, `lower_back: 0.20` |
| `pushup`（标准俯卧撑） | `2.4 / 次` | `low` | 是 | `chest: 0.75`, `triceps: 0.55` | `shoulders: 0.35`, `abs: 0.25` |
| `bicep_curl`（哑铃弯举）\* | `1.8 / 次` | `low` | 是 | `upper_back: 0.55`, `shoulders: 0.45` | `triceps: 0.20`, `abs: 0.15` |
| `shoulder_press`（过头推举） | `2.2 / 次` | `low` | 是 | `shoulders: 0.75`, `triceps: 0.55` | `upper_back: 0.25`, `abs: 0.25` |
| `lunge`（弓箭步蹲） | `2.6 / 次` | `high` | 是 | `quads: 0.70`, `glutes: 0.65` | `hamstrings: 0.30`, `calves: 0.20` |
| `glute_bridge`（仰卧臀桥） | `1.6 / 次` | `low` | 是 | `glutes: 0.65` | `hamstrings: 0.30`, `abs: 0.15` |
| `plank`（平板支撑） | `2.5 / 10秒` | `low` | 否 | `abs: 0.70` | `shoulders: 0.25`, `lower_back: 0.25` |
| `band_row`（弹力带划船） | `2.0 / 次` | `low` | 否 | `upper_back: 0.75` | `shoulders: 0.30`, `triceps: 0.15` |
| `bird_dog`（鸟狗式核心） | `1.2 / 次` | `low` | 否 | `abs: 0.45`, `lower_back: 0.40` | `glutes: 0.20` |
| `wall_pushup`（扶墙俯卧撑） | `1.2 / 次` | `low` | 否 | `chest: 0.50`, `triceps: 0.35` | `shoulders: 0.20` |
| `calf_raise`（站姿提踵） | `1.5 / 次` | `low` | 否 | `calves: 0.75` | `glutes: 0.10` |
| `dynamic_stretch`（动态拉伸） | `0.5 / 分钟` | `low` | 否 | `hamstrings: 0.10`, `lower_back: 0.10` | `shoulders: 0.10`, `calves: 0.10` |

> \*注：标准 10 肌群人体热力图未单列肱二头肌/前臂分区，哑铃弯举在 UI 中标注核心肌群为“肱二头肌 / 前臂”，其 72h 疲劳负荷按上肢拉链与肩肘稳定协同机制映射至 `upper_back`（0.55）与 `shoulders`（0.45）主区及 `triceps`（0.20）、`abs`（0.15）次区，确保无缝计入 10 肌群热力图与安全护栏。

- **单组训练会话原始容量、代偿放大系数与主观 RPE 校准系数**：
  $$\text{raw\_volume} = \text{valid\_reps} \times \text{base\_load}$$
  $$\text{strain\_factor} = 1.0 + \max\!\left(0.0,\; \frac{80.0 - \text{overall\_score}}{200.0}\right) \in [1.0,\; 1.4]$$
  $$\text{rpe\_factor} = \begin{cases} 1.00, & \text{rpe\_score is None} \\ \operatorname{round}\!\left(\operatorname{clamp}\!\left(1.0 + (\text{rpe\_score} - 6) \times 0.06,\; 0.70,\; 1.25\right),\; 2\right), & \text{rpe\_score} \in \{1,\dots,10\} \end{cases}$$
  $$\Delta F_{0, m} = \operatorname{round}(\text{raw\_volume} \times w_m \times \text{strain\_factor} \times \text{rpe\_factor},\; 4)$$
  其中 $w_m$ 为上表对应肌群权重；典型 RPE 校准倍率：`None -> 1.00`、`RPE 1 -> 0.70`、`RPE 6 -> 1.00`、`RPE 9 -> 1.18`、`RPE 10 -> 1.24`。例如提交 10 次标准深蹲（`overall_score = 90`、未填 RPE）：`raw_volume = 25.0`，`strain_factor = 1.0`，`rpe_factor = 1.0`，`quads` 立即获得 $\Delta F_0 = 18.75$，`glutes` 获得 $\Delta F_0 = 13.75$；若同组记录 `rpe_score = 10`（`rpe_factor = 1.24`），则 `quads` 获得 $\Delta F_0 = 23.25$。

### 2.2 72 小时指数时间衰减公式与三色分级

对 10 个标准肌群 $m$ 分别定义生理恢复半衰期 $H_m$（大肌群恢复更慢，小肌群与核心恢复更快）：

- **大肌群（$H_m = 36.0\text{ h}$）**：`quads`、`glutes`、`hamstrings`、`lower_back`、`upper_back`、`chest`
- **小肌群/核心（$H_m = 28.0\text{ h}$）**：`shoulders`、`triceps`、`abs`、`calves`

给定显式参考时刻 $t_{\text{now}}$ 与该肌群的历史负荷集合 $\mathcal{L}_m = \{(\Delta F_{0,i},\; t_i)\}$，令经过小时数 $\Delta t_i = \frac{t_{\text{now}} - t_i}{3600\text{ s}}$：

1. **72 小时严格窗口裁剪**：仅纳入 $0 \le \Delta t_i \le 72.0$ 的记录；凡 $\Delta t_i > 72.0$ 或 $\Delta t_i < 0$ 的记录贡献严格为 `0.0`（满足 `AC-02-1`）。
2. **指数衰减叠加**：
   $$F_{\text{raw}}(m, t_{\text{now}}) = \sum_{\substack{i \in \mathcal{L}_m \\ 0 \le \Delta t_i \le 72.0}} \Delta F_{0,i} \cdot e^{-\lambda_m \Delta t_i} = \sum_{\substack{i \in \mathcal{L}_m \\ 0 \le \Delta t_i \le 72.0}} \Delta F_{0,i} \cdot 2^{-\Delta t_i / H_m}, \qquad \lambda_m = \frac{\ln 2}{H_m}$$
3. **钳位与精度**：
   $$F(m, t_{\text{now}}) = \operatorname{round}\!\left(\operatorname{clamp}\!\left(F_{\text{raw}}(m, t_{\text{now}}),\; 0.0,\; 100.0\right),\; 2\right)$$
4. **绿/琥珀/深红三色精确数值区间（连续实数无间隙覆盖）**：

| 色档 (`FatigueLevel`) | 精确实数区间（算法判定） | 整数展示区间（UI 标注） | 中文语义 (`level_label`) | 推荐色值（暗黑 / 亮色双主题） |
| :--- | :---: | :---: | :--- | :---: |
| `green` | $0.00 \le F < 40.00$ | `0–39` | 低疲劳/已恢复 | `#22C55E`（荧光绿，亮色 `#16A34A`） |
| `amber` | $40.00 \le F < 70.00$ | `40–69` | 中疲劳/谨慎加载 | `#F59E0B`（琥珀黄，亮色 `#D97706`） |
| `red` | $70.00 \le F \le 100.00$ | `70–100` | 高疲劳/禁止超载 | `#F43F5E`（珊瑚深红，亮色 `#E11D48`） |

> 双主题说明：色档语义（绿/琥珀/红）在亮暗两套主题下保持一致；括号内为亮色主题下用于文字与描边的加深色值，确保与浅色背景对比度满足 WCAG AA `≥ 4.5:1`。实际色值统一由前端语义 token 提供，后端引擎只输出 `green` / `amber` / `red` 枚举。

5. **预计恢复至绿区所需小时数（`hours_to_green`）**：
   - 若 $F(m, t_{\text{now}}) < 40.0$，返回 `0.0`。
   - 否则，因为部分记录会随时间滑出 72h 窗口，在 $h \in [0.0, 72.0]$ 上以步长 `0.5 h`（或二分查找精确至 `0.1 h`）求解最小 $h$ 使得 $F(m, t_{\text{now}} + h) < 40.0$，保留 1 位小数。

### 2.3 综合准备度评分公式（`0–100`）

为同时刻画全身平均疲劳与局部红区高危过载，取 10 肌群疲劳均值 $\bar{F}$、最高疲劳前 3 个肌群均值 $\bar{F}_{\text{top3}}$ 及红区肌群数量 $N_{\text{red}} = |\{m : F_m \ge 70.0\}|$：

$$\text{Readiness} = \operatorname{round}\!\left(\operatorname{clamp}\!\left(100.0 - \left(0.45\,\bar{F} + 0.55\,\bar{F}_{\text{top3}} + 4.0\,N_{\text{red}}\right),\; 0.0,\; 100.0\right),\; 1\right)$$

- **状态等级映射 (`ReadinessLevel`)**：
  - `optimal`（状态极佳）：$\text{Readiness} \ge 75.0$
  - `moderate`（适度疲劳）：$50.0 \le \text{Readiness} < 75.0$
  - `overtrained`（过劳预警）：$\text{Readiness} < 50.0$

### 2.4 72 小时疲劳恢复时间轴推演与今日课表虚拟预演（What-If Fatigue Simulator）

为支持用户在 Dashboard 交互式预估未来 `0 ~ 72` 小时的肌群恢复趋势以及“完成今日课表后”的瞬时与后续疲劳负荷，`backend/app/engines/fatigue.py` 提供纯确定性推演函数 `simulate_muscle_fatigue(...)`（纯只读，严禁写入数据库或审计日志）：

1. **基线评估**：在显式参考时刻 $t_{\text{now}}$（即 `offset_hours = 0, preview_today_plan = False`）执行 `evaluate_muscle_fatigue(logs, now=t_now)`，得到各肌群基线疲劳 $F_{\text{base}}(m)$ 与基线综合准备度 $R_{\text{base}}$。
2. **今日课表虚拟负荷折算（`build_virtual_plan_fatigue_logs`）**：
   - 仅当 `preview_today_plan = True`、当日课表状态 $\notin \{\text{rest}, \text{completed}\}$ 且包含至少 1 项有效训练动作时生效，并置 `preview_applied = True`（否则置 `preview_applied = False`，不叠加虚拟负荷）。
   - 对今日课表中的每个动作 $e$，取 §2.1 动作负荷权重表中的 `base_load` 与各肌群权重 $w_m$，固定代偿系数 $\text{strain\_factor} = 1.0$：
     - **计次动作**（`squat`, `pushup`, `bicep_curl`, `shoulder_press`, `lunge`, `glute_bridge`, `band_row`, `bird_dog`, `wall_pushup`, `calf_raise`）：
       $$\text{raw\_volume}(e) = \text{sets} \times \text{reps} \times \text{base\_load}$$
     - **计时动作**（`plank`）：
       $$\text{raw\_volume}(e) = \text{sets} \times \left(\frac{\text{duration\_sec}}{10.0}\right) \times \text{base\_load}$$
     - **拉伸类动作**（`dynamic_stretch`）：
       $$\text{raw\_volume}(e) = \text{estimated\_min} \times \text{base\_load}$$
   - 为每个涉及肌群生成 `recorded_at = t_now`、`session_id = None` 的虚拟只读 `FatigueLogInput`：
     $$\Delta F_{0,m}(e) = \operatorname{round}\!\left(\text{raw\_volume}(e) \times w_m \times 1.0,\; 4\right)$$
3. **目标时刻推演与差值计算**：
   - 令推演偏移小时数 $h \in \{0, 1, \dots, 72\}$，推演目标时刻 $t_{\text{target}} = t_{\text{now}} + h\text{ hours}$。
   - 在 $t_{\text{target}}$ 上对合并后的负荷序列（原始 72h 日志 + 可选虚拟课表日志）执行标准 72h 指数衰减评估，得到推演疲劳 $F_{\text{sim}}(m)$、三色分级、$h_{\text{to\_green}}$ 及推演综合准备度 $R_{\text{sim}}$（对应 `simulated_readiness_score` / `simulated_readiness_level` / `simulated_readiness_label`）。
   - 计算相对此刻基线的确定性差值（消除 `-0.0`）：
     $$\Delta F_{\text{sim}}(m) = \operatorname{round}\!\left(F_{\text{sim}}(m) - F_{\text{base}}(m),\; 2\right), \qquad \Delta R = \operatorname{round}\!\left(R_{\text{sim}} - R_{\text{base}},\; 1\right)$$

---

## 3. 混合自适应课表编排与确定性降级（`services/plan_orchestrator.py` + `engines/plan_rules.py`）

### 3.1 全链路编排与降级流程图

```mermaid
flowchart TD
    Start["接收 POST /api/v1/plans/adapt\n(persona_key, constraints, custom_note)"] --> LoadCtx["服务层加载基准课表 + 计算实时 10 肌群 72h 疲劳与准备度"]
    LoadCtx --> PreFilter["Stage 1: engines/plan_rules.py 确定性前置过滤\n计算 forbidden_exercises (高膝压 / 红区主肌群)\n与 max_duration_min / target_volume_ratio"]
    PreFilter --> CheckKey{"LLM_ENABLED=true\n且 LLM_API_KEY 非空?"}
    CheckKey -- "否 (api_key_missing)" --> RuleFallback["Stage 4: engines/plan_rules.py 确定性规则重排\n生成安全课表 + Diff + 推理标签\norchestration_source = rule_fallback"]
    CheckKey -- "是" --> CallLLM["Stage 2: services/llm_client.py\n组装结构化 Prompt 调用 OpenAI 兼容接口\n硬超时 <= 3.0s, response_format=json_object"]
    CallLLM --> CatchErr{"超时 / 网络异常 /\nHTTP 非 2xx / 非法 JSON?"}
    CatchErr -- "是 (记录 fallback_reason)" --> RuleFallback
    CatchErr -- "否" --> PydanticVal{"Stage 3a: Pydantic v2\nLLMPlanProposal 严格校验"}
    PydanticVal -- "失败 (schema_validation_failed)" --> RuleFallback
    PydanticVal -- "通过" --> Guardrail{"Stage 3b: engines/plan_rules.py\n确定性安全护栏复核\n(红区禁载 / 膝盖保护 / 时长与容量边界)"}
    Guardrail -- "全部合规" --> BuildDiffLLM["计算结构化 Diff 与生理快照\norchestration_source = llm\nguardrail_triggered = false"]
    Guardrail -- "检出违例" --> Repair["护栏确定性修正:\n按 SAFE_REPLACEMENT_MAP 替换违规动作\n强制裁剪时长/容量, 附加护栏推理标签"]
    Repair --> CheckRepaired{"修正后满足全部安全不变量\n且剩余动作数 >= 1?"}
    CheckRepaired -- "是" --> BuildDiffRepaired["输出护栏修正方案\norchestration_source = llm\nguardrail_triggered = true"]
    CheckRepaired -- "否 (guardrail_violation_fallback)" --> RuleFallback
    BuildDiffLLM --> PersistDraft["写入 plan_revisions (status = proposed)\n返回 HTTP 200 PlanAdaptResponse"]
    BuildDiffRepaired --> PersistDraft
    RuleFallback --> PersistDraft
```

### 3.2 确定性编排伪代码（前置过滤 + 安全护栏 + 规则映射降级）

为完整支撑 6 项状态约束胶囊及其任意多选组合，`EXERCISE_CATALOG` 为 12 项标准动作冻结以下 4 维安全过滤元数据：
- `knee_load`（高膝压过滤，`knee_discomfort`）：`high` 包含 `squat`、`lunge`；
- `shoulder_load`（高肩压过滤，`shoulder_discomfort`）：`high` 包含 `shoulder_press`、`pushup`、`wall_pushup`（附加 `[肩部不适保护]` 推理标签）；
- `lower_back_load`（高下背负荷过滤，`lower_back_tight`）：`high` 包含 `squat`、`lunge`、`plank`（优先替换为温和稳定/上肢动作 `glute_bridge`、`bird_dog`、`bicep_curl`、`band_row`、`dynamic_stretch`，附加 `[下背僵硬保护]` 标签）；
- `requires_equipment: bool`（纯徒手过滤，`no_equipment`）：`True` 包含 `bicep_curl`、`shoulder_press`、`band_row`（仅允许纯自重动作，附加 `[纯徒手无器械]` 标签）。

```python
SAFE_REPLACEMENT_MAP: dict[str, list[str]] = {
    "squat": ["glute_bridge", "bird_dog", "bicep_curl", "band_row", "shoulder_press", "plank", "calf_raise", "wall_pushup", "dynamic_stretch"],
    "lunge": ["glute_bridge", "bird_dog", "bicep_curl", "calf_raise", "band_row", "plank", "dynamic_stretch"],
    "pushup": ["bicep_curl", "band_row", "glute_bridge", "bird_dog", "plank", "wall_pushup", "calf_raise", "dynamic_stretch"],
    "bicep_curl": ["glute_bridge", "bird_dog", "plank", "wall_pushup", "calf_raise", "dynamic_stretch"],
    "shoulder_press": ["bicep_curl", "band_row", "glute_bridge", "bird_dog", "plank", "calf_raise", "dynamic_stretch"],
    "glute_bridge": ["bird_dog", "bicep_curl", "shoulder_press", "band_row", "plank", "calf_raise", "wall_pushup", "dynamic_stretch"],
    "plank": ["bird_dog", "glute_bridge", "bicep_curl", "band_row", "calf_raise", "dynamic_stretch"],
    "band_row": ["bicep_curl", "bird_dog", "glute_bridge", "plank", "wall_pushup", "calf_raise", "dynamic_stretch"],
    "bird_dog": ["glute_bridge", "bicep_curl", "band_row", "plank", "calf_raise", "dynamic_stretch"],
    "wall_pushup": ["bicep_curl", "band_row", "bird_dog", "glute_bridge", "plank", "calf_raise", "dynamic_stretch"],
    "calf_raise": ["bird_dog", "glute_bridge", "plank", "dynamic_stretch"],
    "dynamic_stretch": ["dynamic_stretch"],
}

def build_safety_context(base_plan, fatigue_map, readiness_score, constraints):
    forbidden: set[str] = set()
    red_muscles = {m for m, item in fatigue_map.items() if item.fatigue_score >= 70.0}

    # 1. 伤病与器械禁忌过滤（4 项确定性过滤规则支持任意多选叠加）
    if "knee_discomfort" in constraints:
        for code, meta in EXERCISE_CATALOG.items():
            if meta.knee_load == "high":  # squat, lunge
                forbidden.add(code)
    if "shoulder_discomfort" in constraints:
        for code, meta in EXERCISE_CATALOG.items():
            if meta.shoulder_load == "high":  # shoulder_press, pushup, wall_pushup
                forbidden.add(code)
    if "lower_back_tight" in constraints:
        for code, meta in EXERCISE_CATALOG.items():
            if meta.lower_back_load == "high":  # squat, lunge, plank
                forbidden.add(code)
    if "no_equipment" in constraints:
        for code, meta in EXERCISE_CATALOG.items():
            if meta.requires_equipment:  # bicep_curl, shoulder_press, band_row
                forbidden.add(code)

    # 2. 红区肌群禁载护栏（防止对 >=70 红区肌群继续安排高/中负荷动作；recovery 拉伸永不禁用）
    for code, meta in EXERCISE_CATALOG.items():
        if meta.intensity_tier != "recovery" and any(m in red_muscles for m in meta.primary_muscles):
            forbidden.add(code)

    max_duration_min = 15 if "time_15min" in constraints else base_plan.estimated_duration_min
    volume_ratio = 0.70 if "poor_sleep" in constraints else (0.65 if readiness_score < 50.0 else 1.0)
    return SafetyContext(forbidden, red_muscles, max_duration_min, volume_ratio)


def deterministic_fallback_adapt(base_plan, safety_ctx, constraints, fallback_reason):
    adapted_items = []
    used_codes = set()
    tags = build_base_reasoning_tags(constraints, safety_ctx.red_muscles)
    tags.append("[规则引擎兜底]")

    # Step 1: 替换或移除所有禁忌动作
    for item in base_plan.exercises:
        if item.exercise_code in safety_ctx.forbidden:
            replacement_code = pick_first_safe(
                SAFE_REPLACEMENT_MAP.get(item.exercise_code, ["dynamic_stretch"]),
                forbidden=safety_ctx.forbidden,
                used=used_codes,
            )
            if replacement_code:
                adapted_items.append(build_safe_replacement_item(item, replacement_code))
                used_codes.add(replacement_code)
        else:
            adapted_items.append(copy_item(item))
            used_codes.add(item.exercise_code)

    if not adapted_items:
        adapted_items.append(build_recovery_stretch_item(duration_min=min(10, safety_ctx.max_duration_min)))

    # Step 2: poor_sleep / 过劳降载（保证总容量下降严格落在 [20%, 40%]）
    if "poor_sleep" in constraints or safety_ctx.volume_ratio < 1.0:
        adapted_items = scale_volume_within_band(
            adapted_items,
            base_volume=base_plan.total_volume_score,
            target_reduction_min=0.20,
            target_reduction_max=0.40,
            target_reduction=0.30,
        )

    # Step 3: time_15min 硬压缩（保证 sum(estimated_min) <= 15）
    if "time_15min" in constraints:
        adapted_items = compress_duration_to_cap(adapted_items, cap_min=15)

    # Step 4: 生成逐项结构化 Diff
    diff_items = compute_plan_diff(base_plan.exercises, adapted_items, constraints, safety_ctx)
    return build_adapt_result(
        after_items=adapted_items,
        diff_items=diff_items,
        reasoning_tags=dedupe_min_two(tags),
        orchestration_source="rule_fallback",
        fallback_reason=fallback_reason,
    )
```

- **安全护栏后置校验不变量（`validate_and_guard_llm_proposal`）**：
  1. 提案内所有 `exercise_code` 必须属于 `PlanExerciseCode` 白名单；
  2. 提案内任意动作均不得出现在 `safety_ctx.forbidden` 中（红区肌群高负荷动作数严格为 `0`，且 `knee_discomfort` / `shoulder_discomfort` / `lower_back_tight` / `no_equipment` 对应的禁忌动作数严格为 `0`）；
  3. 若含 `time_15min`，`sum(estimated_min) <= 15`；
  4. 若含 `poor_sleep`，总容量降幅必须处于 `[20%, 40%]`（允许因组合 `time_15min` 时降幅更大，但不得小于 `20%`）。
  5. 若 LLM 输出触发第 1/2 条违例（例如 `AC-03-3` 模拟 LLM 幻觉输出高负荷深蹲），护栏自动拦截违规条目并依据 `SAFE_REPLACEMENT_MAP` 替换为安全动作、标记 `guardrail_triggered = True`，并在 `reasoning_tags` 中追加 `"[安全护栏修正]"` 与红区肌群标签（如 `"[股四头肌红区保护]"`）；若替换后无法满足时长/有效动作不变量，则整体切换至 `deterministic_fallback_adapt(..., fallback_reason="guardrail_violation_fallback")`。

### 3.3 LLM 输出 JSON Schema 与结构化 Prompt 模板

#### LLM 响应 JSON Schema（由 Pydantic v2 `LLMPlanProposal` 严格校验）

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["title", "explanation", "reasoning_tags", "exercises"],
  "properties": {
    "title": { "type": "string", "minLength": 2, "maxLength": 64 },
    "explanation": { "type": "string", "minLength": 10, "maxLength": 300 },
    "reasoning_tags": {
      "type": "array",
      "minItems": 2,
      "maxItems": 6,
      "items": { "type": "string", "minLength": 2, "maxLength": 24 }
    },
    "exercises": {
      "type": "array",
      "minItems": 1,
      "maxItems": 6,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["exercise_code", "sets", "reps", "duration_sec", "estimated_min", "reason_tag", "reason_detail"],
        "properties": {
          "exercise_code": {
            "type": "string",
            "enum": ["squat", "pushup", "bicep_curl", "shoulder_press", "lunge", "glute_bridge", "plank", "band_row", "bird_dog", "wall_pushup", "calf_raise", "dynamic_stretch"]
          },
          "sets": { "type": "integer", "minimum": 1, "maximum": 6 },
          "reps": { "type": "integer", "minimum": 0, "maximum": 40 },
          "duration_sec": { "type": "integer", "minimum": 0, "maximum": 180 },
          "estimated_min": { "type": "integer", "minimum": 1, "maximum": 20 },
          "reason_tag": { "type": "string", "minLength": 2, "maxLength": 24 },
          "reason_detail": { "type": "string", "minLength": 4, "maxLength": 100 }
        }
      }
    }
  }
}
```

#### 结构化 Prompt 模板

- **System Prompt**：
  ```text
  你是 smart-fitness-coach 的智能训练编排引擎。请严格根据用户的生理疲劳状态、红区禁载列表、伤病约束与基准课表输出当日调整方案。
  硬性安全约束：
  1. 只能从 allowed_exercises 列表中选择 exercise_code，严禁输出 forbidden_exercises 中的任何动作（包括红区肌群禁忌及膝盖微痛/肩部不适/下背僵硬/纯徒手无器械约束所禁用的动作）。
  2. 若包含 time_15min，所有动作 estimated_min 之和必须 <= 15。
  3. 若包含 poor_sleep，总训练容量须较基准课表下调 20% 至 40%。
  4. 严禁给出医疗诊断或处方，仅输出运动强度与动作安全编排建议。
  5. 仅输出合法 JSON 对象，禁止 Markdown 代码块包裹或任何额外解释文本。
  ```
- **User Prompt（JSON 负载注入）**：包含 `readiness_score`、`red_muscles`、`constraints`、`custom_note`、`forbidden_exercises`、`allowed_exercises`、`before_plan` 及上述 JSON Schema 字段要求。
- **调用超时控制**：HTTP 客户端 `connect_timeout = 1.5s`，总请求预算经 `asyncio.wait_for(..., timeout=3.0)` 硬截断，确保含降级计算在内端到端响应 `≤ 3.2s`（满足 `NFR-02`、`AC-03-2`）。

---

## 4. 离屏抓拍、力竭拐点与 2 周趋势预测算法

### 4.1 离屏 Canvas 异常最差帧抓拍规范（`frontend/src/vision/snapshotCapture.ts`）

> **实时摄像头记录门控**：`preview`（未点击开始）与 `completed`（已结束记录）阶段不向 `OffscreenSnapshotCapturer` 提交任何抓拍信号，确保“开始前可分析但不保存记录”；仅 `recording` 阶段提交并受单组 `≤ 5` 张配额约束。

1. **单次动作最差帧捕获时机**：
   - **过程型实时错误**（`SQUAT_EXCESSIVE_LEAN`、`SQUAT_KNEE_VALGUS`、`PUSHUP_HIP_SAG_OR_PIKE`、`BICEP_CURL_ELBOW_SWING`、`SHOULDER_PRESS_TRUNK_LEAN`、`LUNGE_EXCESSIVE_LEAN`）：在单次动作进行期间，首次触发错误帧立即抓拍至当前 rep 暂存槽 `pendingRepSnapshot`；若同一 rep 后续帧出现更严重的偏离极值（更大躯干倾角/上臂偏移角、更小膝踝比或更小身体直线角），覆盖更新该 rep 暂存槽，确保归档的是该次动作的**最差代偿帧**。
   - **极值/结算型错误**（`SQUAT_INSUFFICIENT_DEPTH`、`PUSHUP_INSUFFICIENT_DEPTH`、`PUSHUP_FAST_ECCENTRIC`、`BICEP_CURL_INSUFFICIENT_RANGE`、`SHOULDER_PRESS_INCOMPLETE_LOCKOUT`、`LUNGE_INSUFFICIENT_DEPTH`、`GLUTE_BRIDGE_INCOMPLETE_EXTENSION`、`GLUTE_BRIDGE_INCOMPLETE_RESET`）：在 `BOTTOM` 或 `PEAK` 阶段每当主关节角刷新极值时，刷新一个轻量级 `lastBottomFrameCanvas` 缓存；在极值退出结算检出幅度/深度/锁定不足、离心过快或下放未复位且当前 rep 尚无实时错误抓拍时，将 `lastBottomFrameCanvas` 提升为本 rep 异常抓拍图。
   - **归档配额控制**：每次进入 `REP_COMPLETE` 且 `error_codes.length > 0` 时，若已保留抓拍总数 `< 5`（`MAX_SNAPSHOTS_PER_SESSION = 5`），将本 rep 最差帧编码保存至 `snapshot_data_url` 并与 `rep_index` 绑定；超出 5 张后不再编码存图（`snapshot_data_url = null`，但仍完整上报该 rep 的 `error_codes` 与 `angle_deviations`，满足 `FR-08`、`AC-10-2`）。
2. **图像合成、分辨率与压缩上限**：
   - 离屏 Canvas 目标尺寸：宽上限 `640 px`，按原视频宽高比等比缩放（通常为 `640 × 360` 或 `640 × 480`）。
   - 叠加图层顺序：视频帧 $\rightarrow$ 语义化变色骨骼（错误肢段珊瑚红 `#F43F5E`，正常肢段荧光绿 `#22C55E`） $\rightarrow$ 关键关节角度扇形与度数文本 $\rightarrow$ 左下角深色半透明角标（`Rep #k | 错误简标 | 实测角°`）。
   - 编码与体积硬控制：优先导出 `image/webp`（初始质量 `0.72`），浏览器不支持时回退 `image/jpeg`（初始质量 `0.75`）；计算 Base64 解码字节数 $B = \lfloor 3 \times \text{len}(b64) / 4 \rfloor - \text{padding}$，若 $B > 153600$（`150 KB`），依次降质 `0.60 -> 0.45` 并按需将宽度缩至 `480 px`，确保提交至后端的每张图严格 `≤ 150 KB`。

### 4.2 单组力竭拐点判定与短板诊断算法（`backend/app/engines/session_diagnosis.py`）

给定单组按 `rep_index`（`1..N`）升序排列的动作序列 $r_1, \dots, r_N$：

1. **基准窗口计算**：取前 $B = \min(3, N)$ 次动作：
   $$\text{baseline\_score} = \operatorname{round}\!\left(\frac{1}{B}\sum_{i=1}^{B} \text{score}_i,\; 2\right), \qquad \text{baseline\_duration\_ms} = \operatorname{round}\!\left(\frac{1}{B}\sum_{i=1}^{B} \text{duration\_ms}_i,\; 2\right)$$
2. **力竭拐点判定（扫描 $k = 2, 3, \dots, N$，取首次命中的最小 $k$）**：
   - **分支 1（`consecutive_score_drop`）**：存在 $k \le N - 1$，使得第 $k$ 次与第 $k+1$ 次连续两次得分较基准均下降 `≥ 15.0` 分：
     $$(\text{baseline\_score} - \text{score}_k \ge 15.0) \;\land\; (\text{baseline\_score} - \text{score}_{k+1} \ge 15.0)$$
   - **分支 2（`duration_spike_low_score`）**：第 $k$ 次耗时较基准延长 `≥ 35%` 且该次得分 `< 75.0`：
     $$(\text{duration\_ms}_k \ge 1.35 \times \text{baseline\_duration\_ms}) \;\land\; (\text{score}_k < 75.0)$$
   - **输出映射**：
     - 命中时：`inflection_rep_index = k`，`inflection_reason` 为对应分支枚举，`inflection_message = f"力竭拐点 Rep #{k}"`，并将第 $k$ 条 rep 标记 `is_inflection_point = True`。
     - 未命中时：`inflection_rep_index = None`，`inflection_reason = None`，`inflection_message = "全程动作稳定，未出现明显力竭拐点"`。
3. **综合分、短板摘要与高 RPE 低分恢复分支**：
   - `overall_score = round(mean(score_i), 1)`。
   - 统计 `error_summary` 频次，按频次降序（平局按固定错误码字典序，保证确定性）提取最高频错误，拼接结构化 `weakness_summary` 与 `next_set_advice`；若 0 错误则输出稳定保持建议。
   - **高 RPE 低分确定性恢复提示**：当 `rpe_score is not None` 且 `rpe_score >= 9` 且 `overall_score < 80.0` 时，在 `next_set_advice` 末尾确定性追加恢复提示，建议延长组间休息或降低下一组负荷。

### 4.3 近 4 周统计聚合、未来 2 周确定性趋势预测与风险预警（`backend/app/engines/analytics.py`）

1. **4 周历史窗口划分（`W-3, W-2, W-1, W0`）**：
   - 以显式参数 `now` 所在自然周为 `W0`（或以 `[now - 28d, now]` 连续切分 4 个 7 天桶，统一锁定为以 `now.date()` 为 `W0` 结束日的 4 个连续 7 天滚动桶：`W0 = [D-6..D0]`、`W-1 = [D-13..D-7]`、`W-2 = [D-20..D-14]`、`W-3 = [D-27..D-21]`，确保 `L_{W0}` 与 7 天急性负荷严格等价、`mean(L_{W-3..W0})` 与 28 天慢性负荷严格等价）。
   - 每周汇总 3 项指标：
     - `weekly_load`：该周所有 `muscle_fatigue_logs.initial_fatigue_delta` 之和（保留 1 位小数）；
     - `avg_quality_score`：该周所有 `training_sessions.overall_score` 的均值（若某周无会话记录，则确定性沿用最近有效历史周均值，全部为空时取 `80.0`）；
     - `avg_readiness_score`：复用 `engines/fatigue.py` 在该周 7 个日期的 `23:59:59 UTC` 逐日回放计算准备度的 7 日均值。
2. **未来 2 周确定性外推预测（`W+1, W+2`）**：
   - 对 4 周序列 $y_0, y_1, y_2, y_3$（对应 $x \in \{0, 1, 2, 3\}$，均值 $\bar{x} = 1.5$，$\sum (x_i - \bar{x})^2 = 5.0$）计算确定性普通最小二乘（OLS）线性回归系数：
     $$\hat{\beta}_1 = \frac{\sum_{i=0}^{3} (x_i - 1.5)(y_i - \bar{y})}{5.0}, \qquad \hat{\beta}_0 = \bar{y} - 1.5\,\hat{\beta}_1$$
   - **负荷预测**（融合阻尼趋势与当前已编排周课表计划总负荷 $L_{\text{planned}}$，阻尼系数 $\gamma_L = 0.75$，锚定权重 `0.40`）：
     $$\hat{L}(x) = \operatorname{round}\!\left(\max\!\left(0.0,\; 0.60 \cdot (\hat{\beta}_{0,L} + 0.75\,\hat{\beta}_{1,L}\,x) + 0.40 \cdot L_{\text{planned}}\right),\; 1\right), \quad x \in \{4, 5\}$$
   - **动作质量与准备度预测**（阻尼系数 $\gamma = 0.70$，钳位 `[0, 100]`）：
     $$\hat{Q}(x) = \operatorname{round}(\operatorname{clamp}(\hat{\beta}_{0,Q} + 0.70\,\hat{\beta}_{1,Q}\,x,\; 0.0,\; 100.0),\; 1)$$
     $$\hat{R}(x) = \operatorname{round}(\operatorname{clamp}(\hat{\beta}_{0,R} + 0.70\,\hat{\beta}_{1,R}\,x - \text{overload\_drag}(x),\; 0.0,\; 100.0),\; 1)$$
     其中若预测周负荷 $\hat{L}(x) > 1.35 \times \bar{L}_{4w}$，施加确定性过载拖累项 $\text{overload\_drag}(x) = 3.0 \times (x - 3)$，否则为 `0.0`。
   - 全流程零随机源，保证相同输入多次调用输出 100% 字节级一致（满足 `AC-11-1`）。
3. **平台期与过劳风险预警判定规则**：
   - **平台期预警（`alert_type = "plateau"`, `severity = "warning"`）**：
     计算最近连续两周环比变化率（$w \in \{2, 3\}$，即 `W-1` 相对 `W-2`、`W0` 相对 `W-1`）：
     $$\Delta_{\text{load}}(w) = \frac{L_w - L_{w-1}}{\max(L_{w-1}, 1.0)}, \qquad \Delta_{\text{qual}}(w) = \frac{Q_w - Q_{w-1}}{\max(Q_{w-1}, 1.0)}$$
     当且仅当两周的 $|\Delta_{\text{load}}(w)| \le 0.03$ 且 $|\Delta_{\text{qual}}(w)| \le 0.03$ 全部成立（且存在有效训练负荷 $L_{W0} > 0$）时触发。
   - **过劳风险预警（`alert_type = "overtraining"`, `severity = "critical"`）**：
     - 急慢性负荷比：$\text{ACWR} = \operatorname{round}\!\left(\frac{L_{W0}}{\max(\frac{1}{4}\sum_{w=0}^{3} L_w,\; 1.0)},\; 2\right)$；
     - 连续低准备度天数：`consecutive_low_readiness_days` = 自 `D0` 向前连续满足每日准备度 `< 50.0` 的天数；
     - 近 2 周质量分变化：`quality_score_2w_delta` = $\operatorname{round}\!\left(\frac{Q_{W-1} + Q_{W0}}{2} - \frac{Q_{W-3} + Q_{W-2}}{2},\; 2\right)$；
     - 触发条件：满足 **$\text{ACWR} > 1.35$**，**或**同时满足 **`consecutive_low_readiness_days >= 3` 且 `quality_score_2w_delta <= -8.0`**。

---

## 5. 个人画像、小红书攻略提纯与 7 天周计划编排引擎（`backend/app/engines/weekly_planner.py`）

> **纯 Python 领域引擎红线（`AGENTS.md §3.2`）**：`backend/app/engines/weekly_planner.py` 严禁导入 `fastapi`、`sqlalchemy`、`httpx`/`requests`/`openai` 或调用无参 `datetime.now()` / 非确定性随机源。所有外部网络请求（搜索 API、公开 SSR HTTP GET、LLM 请求）必须严格隔离在 `backend/app/services/xhs_collector.py` 与 `backend/app/services/weekly_plan_service.py` 中，并仅将采集到的原始 HTML 字符串、文本片段与显式 `now` 传入本引擎。

### 5.1 BMI 计算、头像校验与长期约束派生

1. **BMI 确定性计算**：
   $$\text{BMI} = \operatorname{round}\!\left(\frac{\text{weight\_kg}}{(\text{height\_cm} / 100)^2},\; 1\right)$$
   区间标签映射（中国成人标准）：
   - `< 18.5` $\rightarrow$ `"偏瘦"`
   - `18.5 <= BMI < 24.0` $\rightarrow$ `"正常"`
   - `24.0 <= BMI < 28.0` $\rightarrow$ `"超重"`
   - `>= 28.0` $\rightarrow$ `"肥胖"`
2. **长期约束自动派生（`derive_profile_constraints(profile)`）**：
   - `"knee" in chronic_injuries` $\rightarrow$ 追加 `knee_discomfort`
   - `"shoulder" in chronic_injuries` $\rightarrow$ 追加 `shoulder_discomfort`
   - `"lower_back" in chronic_injuries` $\rightarrow$ 追加 `lower_back_tight`
   - `("dumbbells" not in available_equipment) and ("resistance_band" not in available_equipment)` $\rightarrow$ 追加 `no_equipment`
   - **Dashboard 当日调优继承规则**：`PlanOrchestratorService.adapt_plan` 在调用 `engines/plan_rules.py` 前，将 `derive_profile_constraints(user_profile)` 与请求体 `constraints` 合并去重，确保用户画像中的长期伤病与无器械条件在每日微调时永不被绕过。
3. **头像数据合法性校验（`validate_avatar_data(avatar_data)`）**：
   - 允许内置预设白名单：`preset:emerald_bolt`、`preset:indigo_pulse`、`preset:amber_flame`、`preset:crimson_core`、`preset:cyan_stride`、`preset:violet_zen`；
   - 允许前端裁剪压缩 Data URL：前缀严格匹配 `data:image/(jpeg|webp|png);base64,`，且 Base64 解码后字节数 `0 < size_bytes <= 153600`（`150 KB`）；
   - 其他任意格式或超限体积一律抛出参数校验错误（API 层返回 HTTP `422` + `VALIDATION_ERROR`）。

### 5.2 公开 SSR HTML 纯文本解析与登录墙识别（`extract_ssr_note_from_html`）

本纯函数仅接收 `(html: str, url: str)`，零网络依赖：

1. **访问受限/登录墙检测**：若 HTML 文本包含典型登录拦截或风控验证特征（如 `captcha`、`验证码`、`请先登录`、`扫码登录`、`安全验证`、`403 Forbidden`、`noteDetailMap":{}` 且无有效正文），立即返回 `{ ok: False, status: "access_restricted", title: "", content: "", tags: [] }`，由服务层透明降级，绝不编造正文。
2. **多策略无侵入正文提取（按优先级）**：
   - **优先级 1（SSR 状态对象）**：正则匹配 `window.__INITIAL_STATE__\s*=\s*(\{.*?\})(?:;|</script>)`，将 JS 中的 `undefined` 规范替换为 `null` 后做 `json.loads`，提取笔记 `title`、`desc` 及 `tagList[].name`；
   - **优先级 2（OpenGraph / Meta 标签）**：通过 Python 标准库 `html.parser` 提取 `<meta property="og:title">`、`<meta name="description">` / `<meta property="og:description">` 与 `<title>`；
   - 清洗控制字符并截断单篇正文至 `≤ 1200` 字符。若提取后正文长度 `< 20` 字符，判定为 `insufficient_content` 交由服务层回退搜索摘要或精选攻略库。

### 5.3 小红书口语动作 → 系统动作目录对齐引擎（健身版“高德 POI 对齐”）

定义确定性映射表 `EXERCISE_ALIAS_MAP: dict[str, PlanExerciseCode]`，按关键词最长匹配 + 归一化（去空格/标点/小写）将攻略文本或 LLM 输出中的中文口语动作对齐至 [plan_rules.py](file:///d:/code/py_code/smart_workout/backend/app/engines/plan_rules.py) 的 12 个标准 `PlanExerciseCode`：

| 口语/小红书常见别名示例 | 标准 `PlanExerciseCode` | 视觉纠偏支持 |
| :--- | :--- | :---: |
| 深蹲、自重深蹲、空气深蹲、徒手深蹲、相扑深蹲、高脚杯深蹲 | `squat` | 是 |
| 俯卧撑、标准俯卧撑、宽距俯卧撑、窄距俯卧撑、跪姿俯卧撑 | `pushup` | 是 |
| 哑铃弯举、二头弯举、锤式弯举、肱二头肌弯举 | `bicep_curl` | 是 |
| 过头推举、哑铃推举、肩推、阿诺德推举、站姿推举 | `shoulder_press` | 是 |
| 弓箭步蹲、箭步蹲、保加利亚分腿蹲、后撤箭步蹲、剪蹲 | `lunge` | 是 |
| 仰卧臀桥、臀桥、单腿臀桥、负重臀桥 | `glute_bridge` | 是 |
| 平板支撑、侧平板、死虫、卷腹、核心支撑 | `plank` | 否（辅助） |
| 弹力带划船、哑铃划船、俯身划船、高位下拉、W字背肌、超人式 | `band_row` | 否（辅助） |
| 鸟狗式、猫牛式、下背稳定 | `bird_dog` | 否（辅助） |
| 扶墙俯卧撑、上斜俯卧撑、推墙训练 | `wall_pushup` | 否（辅助） |
| 站姿提踵、提踵、小腿拉伸发力 | `calf_raise` | 否（辅助） |
| 动态拉伸、全身拉伸、开肩拉伸、泡沫轴放松、有氧热身、燃脂操 | `dynamic_stretch` | 否（辅助） |

- 每次对齐生成结构化 `ExerciseAlignmentItem`（`raw_name`、`matched_code`、`standard_name`、`vision_supported`、`target_muscles`、`alignment_note`），用于前端直观展示“攻略原词 → 标准动作 + AI 视觉支持”映射关系。

### 5.4 内置小红书风格精选攻略知识库与确定性检索（`CURATED_XHS_GUIDES`）

在 `backend/app/engines/weekly_planner.py` 内置至少 **10 篇**结构化精选攻略样本，每篇包含 `guide_id`、`title`、`author_style`、`goal_tags`、`equipment_tags`、`injury_safe_tags`、`split_pattern`、`key_takeaways`、`pitfalls`、`recommended_exercises`。

确定性匹配打分函数 `match_curated_guides(profile, custom_goal_input, top_k=3)`：
- 主目标匹配 `+40` 分；
- 器械条件匹配（纯徒手用户匹配徒手攻略，或器械齐全匹配对应攻略）`+25` 分；
- 伤病友好标签匹配（用户存在某部位伤病且攻略标明该部位友好）`+25` 分；
- `custom_goal_input` / `custom_goal_note` 命中攻略关键词（如“马甲线/减脂/圆肩/翘臀/新手/膝盖/无器械/15分钟”）每命中 1 词 `+10` 分（封顶 `+30` 分）；
- 按总分降序（平局按 `guide_id` 字典序）稳定返回前 `top_k` 篇。

### 5.5 7 天周计划确定性编排、历史天保护与后置安全护栏

1. **已完成历史天绝对保护**：遍历当前角色本周 7 天既有 `workout_plans`，凡 `day.status == "completed"` 的日期直接原样锁定保留（`day_action = "preserved_completed"`），**不计入可改写槽位，也绝不修改其动作或负荷**。
2. **剩余日分化排布**：
   - 计算剩余需要安排的训练日数：`remaining_train_days = clamp(profile.weekly_training_days - completed_count, 0, editable_days_count)`；
   - 按主目标选择分化模板（如 `fat_loss`：全身循环+核心燃脂；`muscle_gain`：推/拉/下肢/核心分化；`posture_correction`：上背+核心+髋部激活；`core_strength`：核心强化+复合稳定；`recovery_wellness`：低负荷激活+拉伸恢复），并尽量避免连续两天重度刺激同一主肌群；
   - 每个待训练日单日总预计时长钳位至 `<= profile.session_duration_min`（误差允许 `+3 min` 以内，若单次 `<= 15 min` 则严格 `<= 15 min`）。
3. **统一安全护栏校验（`enforce_weekly_guardrails`）**：
   - 构造每日安全上下文：所有可编辑日强制执行 `derive_profile_constraints(profile)`（长期伤病与无器械保护）；其中**今日（`scheduled_today` / `adjusted`）**额外叠加当前 72h 肌群热力图中的红区肌群（`fatigue >= 70`）禁载规则；
   - 无论来源是 LLM 提纯还是确定性规则引擎，每个动作均经白名单与禁忌集合复核；违规动作自动按 `SAFE_REPLACEMENT_MAP` 替换并标记 `guardrail_triggered = True`，确保：
     - 长期伤病/器械违规动作数 = `0`；
     - 今日红区高负荷动作数 = `0`；
     - 非休息日有效动作数 `>= 1`（绝不生成空课表）。
4. **整周 LLM 提纯 Prompt 与分阶段超时约定（服务层实现）**：
   - `services/xhs_collector.py`：当 `SEARCH_PROVIDER == "bocha"` 时调用博查 Web Search REST API，当 `SEARCH_PROVIDER == "tavily"` 时调用 Tavily Search REST API；对命中的公开小红书 URL 与用户粘贴 URL 发起标准 `httpx.AsyncClient` GET（总采集预算 `<= XHS_FETCH_TIMEOUT_SECONDS`，默认 `4.0s`），将 HTML 交由 `extract_ssr_note_from_html` 提取；若有效外部笔记数 `< 2`，自动补充 `match_curated_guides` 兜底样本至 `3` 篇。
   - **`services/xhs_collector.py` 出站安全与降级细则（`FR-14`, `AC-14-5`）**：
     - **候选与限额**：候选 URL 合并顺序为“用户粘贴 URL → 搜索命中 URL（去重）”，单次采集最多保留 `MAX_CANDIDATE_URLS = 5` 个候选；单 URL 响应体上限 `MAX_RESPONSE_BYTES = 2 * 1024 * 1024`（2 MiB），优先检查 `Content-Length`，流式读取累计超限立即中止并返回 `response_too_large`。
     - **逐 URL 校验（`_validate_target_url`）**：仅允许 `https`（`http` 默认以 `insecure_scheme` 拒绝；仅当测试注入 `allow_http_localhost=True` 时允许 `http://localhost` / `127.0.0.1` / `[::1]`）；拒绝非法 URL、userinfo（`username`/`password` 或 netloc 含 `@`）、非法端口、非白名单域名（默认 `xiaohongshu.com` 与 `xhslink.com` 及其子域，可由 `XHS_ALLOWED_DOMAINS` 或构造参数 `allowed_domains` 覆盖）；通过可注入 `resolver(host)` 解析全部 IPv4/IPv6 地址（默认 `loop.getaddrinfo`），无结果或解析异常记 `dns_resolution_failed`，任一地址非全局可路由（`is_global=False` 或命中私网/回环/链路本地/保留/未指定/组播，含 IPv4 映射 IPv6 展开校验）记 `blocked_ip` 并拒绝请求。
     - **手动重定向与逐跳校验**：SSR 抓取客户端固定 `follow_redirects=False`；`_fetch_public_html` 对 `301/302/303/307/308` 取 `Location` 以 `urljoin` 解析后重新执行完整校验（scheme/白名单/DNS/IP），最多跟随 `MAX_REDIRECT_HOPS = 3` 跳，超出记 `too_many_redirects`，缺失 `Location` 记 `invalid_redirect`。
     - **Cookie 隔离**：`XHS_COOKIE` 仅在目标主机属于小红书官方域（`xiaohongshu.com` / `xhslink.com` 及其子域）时加入 `Cookie` 请求头；第三方/自定义白名单域请求与跨站重定向绝对不附带 Cookie，且搜索 API 请求亦不携带。
     - **失败归因与零中断降级**：任何不合规 URL 在发起网络请求前即返回失败原因（`invalid_url` / `insecure_scheme` / `userinfo_not_allowed` / `invalid_port` / `host_not_allowed` / `dns_resolution_failed` / `blocked_ip` / `too_many_redirects` 等），与既有 `timeout` / `network_error` / `http_*` / `access_restricted` 统一进入 `failure_reasons`（`url=reason`），写入 `ssr_parse` 阶段 `PipelineStageTrace.detail` 与 `ssr_degraded_reason`；搜索失败仍写入 `discover_degraded_reason`。最终始终返回合法 HTTP 200 响应与真实来源标注，不改变任何契约字段。
   - `services/weekly_plan_service.py`：调用 OpenAI 兼容 LLM（`timeout = WEEKLY_LLM_TIMEOUT_SECONDS`，默认 `8.0s`），要求返回严格 JSON（`split_summary`、`key_takeaways`、`pitfalls`、`exercise_alignments`、`days`），经 Pydantic v2 与 `enforce_weekly_guardrails` 校验；超时/异常/未配置 Key 时无缝回退 `build_rule_weekly_plan`。
