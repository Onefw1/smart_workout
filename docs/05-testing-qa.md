# 05 — 软件测试与质量保障 (`smart-fitness-coach`)

- **文档版本**：v1.8（6 项状态约束胶囊与练后 RPE 校准闭环验证版）
- **运行与部署约定**：当前阶段以**本地原生启动为主**（后端 `uvicorn` + 前端 `npm run dev`），CI 门禁已落地于 `.github/workflows/ci.yml`（不含 Docker 构建步骤）；**Docker 容器化作为后续可选阶段**。
- **上游事实来源**：
  - [AGENTS.md](../AGENTS.md)
  - [01-requirements.md](./01-requirements.md)
  - [02-acceptance-criteria.md](./02-acceptance-criteria.md)
  - [03-architecture.md](./03-architecture.md)
  - [api-schema.yaml](./contracts/api-schema.yaml)
  - [04-core-implementation.md](./04-core-implementation.md)

---

## 1. 全链路需求—验收—测试追溯矩阵

下表完整打通全部 12 项功能需求（`FR-01` ~ `FR-12`）与 7 项非功能需求（`NFR-01` ~ `NFR-07`）到每一条量化验收标准（`AC-01-1` ~ `AC-12-2`、`AC-NFR-01` ~ `AC-NFR-06`）、具体测试文件与用例函数名及自动化层级。

| 需求编号 | 验收编号 | 对应测试文件与测试用例名称 | 自动化层级 | 追溯状态（全量闭环） |
| :--- | :--- | :--- | :--- | :--- |
| `FR-01` | `AC-01-1` | `backend/tests/integration/test_sandbox_api.py::test_persona_switch_and_isolation` + `backend/tests/integration/test_analytics_audit_api.py::test_trends_alerts_differ_across_personas` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Integration` + `Vitest Unit` | `已完成（全 4 页均已接入沙盒角色隔离切换与联动刷新，前后端自动化用例全量通过）` |
| `FR-01` | `AC-01-2` | `backend/tests/integration/test_sandbox_api.py::test_sandbox_reset_restores_seed_snapshot` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Integration` + `Vitest Unit` | `已完成（重置 SLA ≤ 1000ms、双角色种子快照原子还原及前端重置全页刷新通过）` |
| `FR-02` | `AC-02-1` | `backend/tests/unit/test_fatigue_engine.py::test_72h_exponential_decay_and_color_boundaries` + `frontend/tests/dashboardFormatters.spec.ts` | `Pytest Unit` + `Vitest Unit` | `已完成（72h 指数衰减误差 ≤0.01、超窗归零、[0,100] 钳位、绿/琥珀/深红边界及前端映射通过）` |
| `FR-02` | `AC-02-2` | `backend/tests/integration/test_dashboard_api.py::test_heatmap_returns_10_muscles_consistent_levels` + `frontend/tests/dashboardFormatters.spec.ts` + 浏览器沙盒核验清单 `M-01` | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `已完成闭环（后端 10 肌群接口及前端前后视图 SVG 热力图交互面板已完成；人工视感核验见 M-01）` |
| `FR-02` | `AC-02-3` | `frontend/tests/heatmap3d/muscleBody3dLayout.spec.ts` + `frontend/tests/heatmap3d/muscleBody3dMapping.spec.ts` | `Vitest Unit (纯 Node)` | `已完成（10 肌群 3D 布局/前后分布/对称性、网格名解析、三色材质映射、红区呼吸与方位角最短路径插值及纯度/懒加载静态守卫单测）` |
| `FR-02` | `AC-02-4` | `frontend/src/components/heatmap3d/MuscleBody3dStage.vue` + `frontend/src/components/MuscleHeatmapSvg.vue` + 浏览器沙盒核验清单 `M-13` | `Manual/Sandbox` | `已实现（双角色 3D 交互、WebGL 不可用/初始化失败自动回退 2D 提示及离页上下文销毁；实机浏览器核验见 M-13）` |
| `FR-02` | `AC-02-5` | `backend/tests/unit/test_fatigue_engine.py::test_timeline_simulation_monotonic_decay_and_plan_preview` + `frontend/tests/dashboardFormatters.spec.ts` | `Pytest Unit` + `Vitest Unit` | `已完成（0/24/48/72h 单调衰减与准备度回升、今日课表虚拟负荷叠加与 48h 组合推演确定性、休息/已完成不生效及前端推演差值格式化单测通过）` |
| `FR-02` | `AC-02-6` | `backend/tests/integration/test_dashboard_api.py::test_fatigue_heatmap_simulation_params_validation_and_zero_db_side_effect` + `frontend/tests/apiContract.spec.ts` + `frontend/tests/dashboardApi.spec.ts` + 浏览器沙盒核验清单 `M-14` | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `已完成闭环（推演查询参数合法/越界 422 校验、休息日 preview_applied=False、零 DB 写入副作用及前端 2D/3D 共享推演控制条已实现并通过自动化测试；实机交互核验见 M-14）` |
| `FR-03` | `AC-03-1` | `backend/tests/unit/test_plan_rules_engine.py::test_capsule_constraints_single_and_combined` + `test_knee_discomfort_and_red_shoulders_with_6_vision_exercises` + `frontend/tests/dashboardFormatters.spec.ts` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Unit` + `Vitest Unit` | `已完成（time_15min、knee_discomfort、poor_sleep 及 6 动作伤病/红区安全替换规则引擎全量通过）` |
| `FR-03`, `NFR-02` | `AC-03-2` | `backend/tests/integration/test_plan_adaptation_api.py::test_llm_fault_injection_4_scenarios_fallback_under_3_2s` + `frontend/tests/dashboardFormatters.spec.ts` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Integration (Mock LLM)` + `Vitest Unit` | `已完成（4 类故障注入与无 Key 降级均在 ≤ 3.2s 内无感返回 HTTP 200 rule_fallback）` |
| `FR-03` | `AC-03-3` | `backend/tests/integration/test_plan_adaptation_api.py::test_guardrail_blocks_red_zone_llm_hallucination` + `backend/tests/unit/test_plan_rules_engine.py::test_guardrail_repairs_red_zone_llm_hallucination` | `Pytest Integration (Mock LLM)` + `Pytest Unit` | `已完成（红区肌群高负荷 LLM 幻觉 100% 拦截修正并附加安全护栏依据标签）` |
| `FR-03` | `AC-03-4` | `backend/tests/unit/test_plan_rules_engine.py::test_new_capsules_shoulder_lower_back_no_equipment_and_extreme_combos` + `test_guardrail_intercepts_new_capsule_llm_hallucinations` + `frontend/tests/apiContract.spec.ts` + `frontend/tests/dashboardFormatters.spec.ts` | `Pytest Unit` + `Vitest Unit` | `已完成（肩部不适/下背僵硬/纯徒手单选、极端多选组合安全回退、LLM 幻觉护栏及 6 项前端胶囊 UI/契约全量通过）` |
| `FR-04` | `AC-04-1` | `backend/tests/integration/test_plan_adaptation_api.py::test_adopt_revision_updates_plan_and_writes_audit_log` + `frontend/tests/dashboardApi.spec.ts` | `Pytest Integration` + `Vitest Unit` | `已完成（采纳草案原子更新当日/周课表并写入不可篡改 adopted 审计日志）` |
| `FR-04` | `AC-04-2` | `backend/tests/integration/test_plan_adaptation_api.py::test_discard_revision_has_zero_side_effect` + `frontend/tests/dashboardApi.spec.ts` + 浏览器沙盒核验清单 `M-02` | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `已完成闭环（Diff 对比卡片逐项对照与放弃零副作用通过；浏览器交互核验见 M-02）` |
| `FR-05` | `AC-05-1` | `frontend/tests/vision/geometry.spec.ts::computes_joint_angles_and_trunk_lean_within_0_1_deg` + `frontend/src/vision/poseRunner.ts` + `frontend/src/vision/skeletonRenderer.ts` + 浏览器沙盒核验清单 `M-03` | `Vitest Unit (Node)` + `Manual/Sandbox` | `已完成闭环（纯 TS 几何/滤波单测通过；端侧 MediaPipe 本地托管、变色骨骼与动态角度扇形已实现；人工视感见 M-03）` |
| `FR-05` | `AC-05-2` | `frontend/src/vision/poseRunner.ts`（摄像头轨道释放与沙盒预录/本地上传切换）+ 浏览器沙盒核验清单 `M-04` | `Manual/Sandbox` | `已完成闭环（实时摄像头/沙盒预录/本地视频切换、MediaStreamTrack 释放及拒权降级已实现；实机切换核验见 M-04）` |
| `FR-05` | `AC-05-3` | `frontend/tests/vision/playbackClock.spec.ts`（暂停冻结/恢复续走/终点自动停/seek 重置有效计时）+ `frontend/src/vision/playbackClock.ts` + `frontend/src/vision/poseRunner.ts` + 浏览器沙盒核验清单 `M-04` | `Vitest Unit (纯 Node)` + `Manual/Sandbox` | `已完成（播放时钟纯 TS 单测通过；会话级暂停冻结推理/语音/计时、有效播放时长口径与归档时长已接入；实机暂停恢复核验见 M-04）` |
| `FR-05` | `AC-05-4` | `frontend/src/pages/TrainerPage.vue`（演示播放控制条与键盘交互）+ `frontend/src/vision/poseRunner.ts`（有限剧本单次播放/seek/重播/摄像头适配）+ 浏览器沙盒核验清单 `M-04` | `Manual/Sandbox` | `已实现（进度条显示与拖动定位、有限单次播放与结束重播、摄像头模式隐藏进度条并支持暂停分析；实机核验见 M-04）` |
| `FR-05` | `AC-05-5` | `frontend/tests/vision/cameraRecordingSession.spec.ts` + `frontend/src/vision/cameraRecordingSession.ts` + `frontend/src/vision/poseRunner.ts` + 浏览器沙盒核验清单 `M-15` | `Vitest Unit (纯 Node)` + `Manual/Sandbox` | `已完成（preview/recording/paused/completed 状态机、开始清零、暂停冻结、归档与抓拍门控单测通过；实机核验见 M-15）` |
| `FR-05` | `AC-05-6` | `frontend/src/vision/cameraCompositeRecorder.ts` + `frontend/src/vision/poseRunner.ts` + 浏览器沙盒核验清单 `M-15` | `Manual/Sandbox` | `已实现（合成画面录像、暂停同步、结束回放、不支持降级；人工视感与录像核验见 M-15）` |
| `FR-05`, `FR-08`, `FR-10` | `AC-05-7` | `backend/tests/integration/test_sessions_api.py::test_session_recording_upload_playback_and_sandbox_reset_cleanup` + `test_session_recording_validation_and_limits` + `frontend/tests/sessionsApi.spec.ts` + `frontend/tests/apiContract.spec.ts` + `frontend/src/pages/SessionReviewPage.vue` + 浏览器沙盒核验清单 `M-15` | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `已完成（上传回读字节一致、413/422/404 校验、沙盒重置清理、前端上传与复盘回放契约通过；实机核验见 M-15）` |
| `FR-06` | `AC-06-1` | `frontend/tests/vision/squatStateMachine.spec.ts::counts_8_reps_detects_3_errors_zero_false_positive_with_jitter` + `frontend/tests/vision/scoringAndAggregator.spec.ts` + `frontend/tests/vision/exerciseRegistry.spec.ts` | `Vitest Unit (纯 Node)` | `已完成（深蹲 0 误差计数、3 类错误 100% 检出、抖动 0 误报及策略注册表校验通过）` |
| `FR-06` | `AC-06-2` | `frontend/tests/vision/pushupStateMachine.spec.ts::counts_8_reps_detects_3_errors_zero_false_positive` + `frontend/tests/vision/scoringAndAggregator.spec.ts` | `Vitest Unit (纯 Node)` | `已完成（俯卧撑 0 误差计数、3 类错误 100% 检出、0 误报单测全量通过）` |
| `FR-06` | `AC-06-3` | `frontend/tests/vision/bicepCurlStateMachine.spec.ts::counts_7_reps_detects_range_and_swing_errors_zero_false_positive_with_jitter` + `aborts_micro_curl_and_debounces_2_frame_swing_glitches_and_detects_trunk_sway` | `Vitest Unit (纯 Node)` | `已完成（哑铃弯举 0 误差计数、上举幅度不足与肘部前移/躯干晃动 100% 检出、抖动与 2 帧毛刺 0 误报）` |
| `FR-06` | `AC-06-4` | `frontend/tests/vision/shoulderPressStateMachine.spec.ts::counts_7_reps_detects_lockout_and_trunk_lean_errors_zero_false_positive_with_jitter` + `aborts_micro_press_and_debounces_2_frame_lean_glitch_and_resets_after_tracking_loss` | `Vitest Unit (纯 Node)` | `已完成（过头推举 0 误差计数、顶部未推直与躯干后仰/侧倾 100% 检出、架位抖动与毛刺 0 误报）` |
| `FR-06` | `AC-06-5` | `frontend/tests/vision/lungeStateMachine.spec.ts::counts_7_reps_detects_depth_and_lean_errors_zero_false_positive_with_jitter` + `aborts_micro_lunge_and_debounces_2_frame_trunk_lean_glitch` | `Vitest Unit (纯 Node)` | `已完成（弓箭步蹲 0 误差计数、前侧下蹲深度不足与躯干前倾 100% 检出、站立抖动 0 误报）` |
| `FR-06` | `AC-06-6` | `frontend/tests/vision/gluteBridgeStateMachine.spec.ts::counts_8_reps_detects_extension_and_incomplete_reset_zero_false_positive_with_jitter` + `aborts_micro_pelvic_tilt_and_resets_after_tracking_loss` | `Vitest Unit (纯 Node)` | `已完成（仰卧臀桥 0 误差计数、顶峰髋伸不足与下放未复位提前反弹 100% 检出、仰卧抖动 0 误报）` |
| `FR-06` | `AC-06-7` | `frontend/tests/numericStepper.spec.ts` | `Vitest Unit (纯 Node)` | `已完成（NumericStepperInput 纯 TS 控制器直接输入、暂空不弹回、blur/Enter 精度归一化与边界钳制、非法值回退及双主题模板守卫通过）` |
| `FR-07` | `AC-07-1` | `frontend/tests/vision/speechCooldown.spec.ts::enforces_4000ms_cooldown_and_graceful_muted_fallback` | `Vitest Unit (纯 Node)` | `已完成（4000 ms 冷却窗口精准放行 2 次及静音/无 API 零异常 Toast 降级单测通过）` |
| `FR-07` | `AC-07-2` | `frontend/src/vision/speechSpeaker.ts` + `frontend/src/pages/TrainerPage.vue` + 浏览器沙盒核验清单 `M-05` | `Manual/Sandbox` | `已完成闭环（Web Speech API 中文纠偏、cancel() 防积压与静音降级已实现；浏览器发声核验见 M-05）` |
| `FR-08` | `AC-08-1` | `backend/tests/integration/test_sessions_api.py::test_create_session_persists_snapshots_and_increases_fatigue` + `test_create_sessions_for_4_new_exercises_and_update_heatmap_fatigue` + `backend/tests/unit/test_session_diagnosis_engine.py::test_session_fatigue_stimuli_and_diagnosis_for_4_new_exercises` + `backend/tests/integration/test_dashboard_api.py::test_archived_session_immediately_updates_heatmap_fatigue` + `frontend/tests/sessionsApi.spec.ts` | `Pytest Integration` + `Pytest Unit` + `Vitest Unit` | `已完成（全部 6 类视觉动作会话归档、异常抓拍回读及 72h 热力图肌群疲劳增量联动全量通过）` |
| `FR-08` | `AC-08-2` | `backend/tests/integration/test_sessions_api.py::test_reject_over_5_snapshots_or_over_150kb` + `frontend/src/vision/snapshotCapture.ts` + 浏览器沙盒核验清单 `M-06` | `Pytest Integration` + `Manual/Sandbox` | `已完成闭环（离屏抓拍 ≤5 张/≤150 KB、后端 422 校验及结束后自动跳转 /review 已实现；人工视感核验见 M-06）` |
| `FR-08`, `FR-09` | `AC-08-3` | `backend/tests/unit/test_session_diagnosis_engine.py::test_rpe_calibration_factor_and_fatigue_scaling` + `test_high_rpe_low_score_appends_recovery_advice` + `frontend/tests/sessionReview.spec.ts` | `Pytest Unit` + `Vitest Unit` | `已完成（RPE None/1/6/10 校准倍率、疲劳增量缩放、高 RPE 低分恢复建议与前端 RPE 格式化全量通过）` |
| `FR-08`, `FR-09` | `AC-08-4` | `backend/tests/integration/test_sessions_api.py::test_rpe_calibration_heatmap_delta_and_out_of_range_422` + `backend/tests/integration/test_migrations_and_seeds.py` + `frontend/tests/apiContract.spec.ts` + `frontend/tests/sessionsApi.spec.ts` | `Pytest Integration` + `Vitest Unit` | `已完成（高/低 RPE 同动作会话 72h 热力图疲劳增量严格对比、RPE 0/11 返回 422、Alembic 0003 迁移与双角色种子 RPE 验证通过）` |
| `FR-09` | `AC-09-1` | `backend/tests/unit/test_session_diagnosis_engine.py::test_inflection_point_sequences_a_b_c` | `Pytest Unit (无DB/无网)` | `已完成（力竭拐点纯函数序列 A/B/C 0 误差全量通过）` |
| `FR-09` | `AC-09-2` | `frontend/tests/sessionReview.spec.ts` + `frontend/src/components/RepTimelineChart.vue` + `frontend/src/pages/SessionReviewPage.vue` + 浏览器沙盒核验清单 `M-07` | `Vitest Unit` + `Manual/Sandbox` | `已完成闭环（顶部诊断摘要卡、ECharts 5 双纵轴时间轴、基准线与力竭拐点珊瑚红标注线及无拐点稳定文案已实现并通过单测；人工视感核验见 M-07）` |
| `FR-10` | `AC-10-1` | `frontend/tests/sessionReview.spec.ts` + `frontend/src/pages/SessionReviewPage.vue` + 浏览器沙盒核验清单 `M-08` | `Vitest Unit` + `Manual/Sandbox` | `已完成闭环（点击时间轴任意异常红点/快速定位条同步切换骨骼抓拍图、成因与角度偏差定量对照及历史会话下拉切换已实现；人工交互核验见 M-08）` |
| `FR-10` | `AC-10-2` | `backend/tests/integration/test_sessions_api.py::test_session_review_with_and_without_snapshot_reps` + `frontend/src/pages/SessionReviewPage.vue` | `Pytest Integration` | `已完成（带抓拍与超额无抓拍异常 rep 完整角度偏差返回、无图优雅占位及跨角色隔离 404 全量通过）` |
| `FR-11` | `AC-11-1` | `backend/tests/unit/test_analytics_engine.py::test_deterministic_forecast_and_plateau_overtraining_alerts` + `test_evaluate_analytics_trends_from_raw_logs_and_sessions` | `Pytest Unit (无DB/无网)` | `已完成（4+2 确定性外推字节级一致、健康渐进 0 误报、平台期与过劳风险双分支 100% 检出全量通过）` |
| `FR-11` | `AC-11-2` | `backend/tests/integration/test_analytics_audit_api.py::test_trends_alerts_differ_across_personas` + `frontend/tests/analyticsPlan.spec.ts` + `frontend/src/components/DualTrackTrendChart.vue` + 浏览器沙盒核验清单 `M-09` | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `已完成闭环（近 4 周实线 + 未来 2 周虚线双轨 ECharts、实测/预测分界标识与双角色过劳横幅动态切换已实现并通过前后端测试；人工视感见 M-09）` |
| `FR-12` | `AC-12-1` | `backend/tests/integration/test_analytics_audit_api.py::test_weekly_plan_sync_and_audit_logs_descending` + `backend/tests/integration/test_plan_adaptation_api.py::test_adopt_revision_updates_plan_and_writes_audit_log` | `Pytest Integration` | `已完成（7 天周课表同步“已智能调优”状态与审计日志按 adopted_at 严格降序完整追溯全量通过）` |
| `FR-12` | `AC-12-2` | `frontend/tests/analyticsPlan.spec.ts` + `frontend/src/components/WeeklyPlanGrid.vue` + `frontend/src/components/AuditLogAccordion.vue` + 浏览器沙盒核验清单 `M-10` | `Vitest Unit` + `Manual/Sandbox` | `已完成闭环（7 天周历卡片、今日待练一键跳转 AI Trainer 预选动作及审计日志折叠展开 Diff/生理快照已实现；人工交互核验见 M-10）` |
| `FR-14` | `AC-14-5` | `backend/tests/unit/test_xhs_collector_security.py`（白名单拒绝、userinfo/明文 http、内网/回环/链路本地/保留 IPv4/IPv6 DNS 拦截、重定向到内网/非白名单/超 3 跳、Cookie 不外泄、候选与响应体限额、正常小红书 SSR 成功）+ `backend/tests/integration/test_weekly_plan_api.py::test_ac_14_5_blocked_pasted_url_degrades_to_http_200_without_network_request` | `Pytest Unit (Mock DNS/Transport)` + `Pytest Integration` | `已完成（所有不合规 URL 0 网络请求并写入降级原因，仍返回 HTTP 200 与真实来源标注）` |
| `NFR-01` | `AC-NFR-01` | `frontend/src/vision/poseRunner.ts`（内置实时与均值 FPS 监视器）+ 浏览器沙盒核验清单 `M-11` | `Manual/Sandbox` | `已完成监测能力（工作台实时展示瞬时 FPS 与累计均值 FPS；60 秒实机帧率验收见 M-11）` |
| `NFR-03` | `AC-NFR-02` | `backend/tests/integration/test_performance_sla.py::test_5_read_endpoints_p95_under_200ms` | `Pytest Integration` | `已完成（5 个核心读接口各连续 20 次请求 P95 耗时均 ≤ 200 ms、0% 错误率通过）` |
| `NFR-04` | `AC-NFR-03` | `frontend/tests/vision/decouplingGuard.spec.ts::pure_vision_modules_have_zero_dom_imports` + `backend/tests/unit/test_architecture_boundaries.py::test_layer_dependencies_and_zero_gpu_packages` | `Vitest Unit` + `Pytest Unit` | `已完成（纯视觉零 DOM 守卫、后端严格单向 DAG 守卫及零服务端 GPU 包守卫全量通过）` |
| `NFR-05` | `AC-NFR-04` | `backend/tests/integration/test_migrations_and_seeds.py::test_alembic_upgrade_head_on_empty_sqlite_and_pg_compat` | `Pytest Integration` | `已完成（空白 SQLite 迁移、幂等灌数及 PostgreSQL 方言兼容性检查全量通过）` |
| `NFR-06`, `NFR-07` | `AC-NFR-05` | `backend/tests/integration/test_sandbox_api.py::test_health_endpoint_reports_ok_and_rule_only_without_api_key` + `frontend/tests/apiContract.spec.ts` + `.github/workflows/ci.yml` + 浏览器双主题视口巡检 `M-12`（Docker 为后续可选阶段） | `Pytest Integration` + `Vitest Unit` + `Manual/Sandbox` | `已完成本地原生与 CI 闭环（5 页面亮色默认 / 暗黑切换双主题与 CI 门禁均已落地，`/health` 启动探活通过；浏览器 1280×720 / 1920×1080 人工双主题巡检见 M-12，Docker 容器化为后续可选阶段）` |
| `NFR-07` | `AC-NFR-06` | `frontend/tests/theme.spec.ts`（双主题 token 对比度、store 默认亮色/切换/持久化、图表与 3D 调色板输出） + 浏览器双主题巡检 `M-12` | `Vitest Unit (纯 Node)` + `Manual/Sandbox` | `已完成（双主题语义 token 对比度均 ≥ 4.5:1，默认亮色、localStorage 持久化、沙盒重置不影响主题、5 页与图表/3D/训练叠加层适配通过；人工巡检见 M-12）` |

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
6. **Session Review 与 Analytics & Plan 图表配置及接口单测（`sessionReview.spec.ts`, `analyticsPlan.spec.ts`）**：
   - 校验 Session Review ECharts 双纵轴时间轴配置（拐点珊瑚红竖向标注线、异常红点着色、初始焦点选中策略及角度偏差格式化）；
   - 校验 Analytics & Plan 6 周双轨趋势图配置（近 4 周实线 + 未来 2 周虚线、`W0` 分界线、过劳/平台期标注及 4 种指标切换模式）以及 `getAnalyticsTrends` / `getPlanAuditLogs` 契约请求封装。
7. **3D 热力图布局与映射纯算法单测（`tests/heatmap3d/muscleBody3dLayout.spec.ts`, `tests/heatmap3d/muscleBody3dMapping.spec.ts`）**：
   - 校验 10 个标准肌群的 3D 图元覆盖、网格名全局唯一与双向解析、前/后视图 `z` 半空间分布与左右对称性；
   - 校验 `resolveMuscleMaterialStyle` 9 组状态颜色与 `getMuscleVisualTokens` 一致及视觉参数单调递增、红区呼吸周期与 `reducedMotion` 降级、相机方位角跨 `±π` 最短路径插值收敛；
   - 通过静态源码守卫确认纯 TS 模块零 `three`/Vue/DOM/BOM 引用、`MuscleHeatmapSvg.vue` 懒加载 `MuscleBody3dStage.vue` 且页面层不静态导入 `three`。
8. **通用可编辑数字步进组件纯算法单测（`tests/numericStepper.spec.ts`，对应 `AC-06-7`）**：
   - 校验整数/小数精度推断与 `inputmode`、编辑态允许暂时清空而不强制弹回、`blur`/`Enter` 过滤单位字符与 `[min, max]` 钳制、空值/非法值回退原合法值、`- / +` 边界禁用及双主题样式契约。
9. **双主题 token 与主题状态单测（`tests/theme.spec.ts`，对应 `AC-NFR-06`）**：
   - 校验亮/暗两套主题的语义 token 表（画布、面板、卡片、主/次/弱文字、状态文字、边框、叠层、色档）关键前景/背景对比度均 `≥ 4.5:1`（纯函数 WCAG 相对亮度公式，无 DOM）；
   - 校验 `themeStore` 默认 `light`、`toggleTheme` 在亮/暗间切换并写入 `localStorage`、初始读取非法值回退亮色、`themeRevision` 随切换递增；
   - 校验 ECharts / 3D / SVG 热力图 / 训练叠加层调色板在双主题下返回各自完整且不相同的颜色集合，且纯 TS 调色板模块零 DOM/BOM 引用。

### 2.2 后端 Pytest 分层测试策略

#### 层级 A：纯领域引擎单元测试（`backend/tests/unit/`，零 DB、零 FastAPI、零网络）

- **`test_fatigue_engine.py`（`AC-02-1`, `AC-02-5`）**：显式注入固定 `now = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)`，测试 `0h / 24h / 48h / 72h / 80h` 衰减单调性与理论值误差 `≤ 0.01`，测试边界向量 `[0, 39, 39.99, 40, 69, 69.99, 70, 100, 130]` 的钳位与三色分级 100% 准确；同时验证时间轴推演 `offset_hours = 0/24/48/72` 疲劳单调衰减与准备度回升、`preview_today_plan=True` 叠加今日课表虚拟负荷后目标肌群 `fatigue_delta > 0`、“课表预演 + 48h 衰减”组合推演确定性以及 `rest`/`completed` 状态 `preview_applied=False`。
- **`test_plan_rules_engine.py`（`AC-03-1`）**：构造基准 35 分钟课表（含深蹲、箭步蹲、俯卧撑、平板支撑），参数化验证 `["time_15min"]`、`["knee_discomfort"]`、`["poor_sleep"]` 及 `["time_15min", "knee_discomfort"]` 组合，严格断言时长上限、高膝压清零、容量降幅 `[20%, 40%]` 与推理标签非空。
- **`test_session_diagnosis_engine.py`（`AC-09-1`）**：按 `AC-09-1` 精确构造序列 A（稳定 -> `None`）、序列 B（连续掉分 -> `6`, `consecutive_score_drop`）、序列 C（耗时 +40% 且得分 70 -> `5`, `duration_spike_low_score`），断言误差 = 0。
- **`test_analytics_engine.py`（`AC-11-1`）**：构造数据集 1（健康渐进 -> 0 预警）、数据集 2（连续 2 周 `±2.5%` -> 触发 `plateau`）、数据集 3（`ACWR = 1.48` 以及连续 3 天 `< 50` 且下滑 10 分双分支 -> 触发 `overtraining`），并重复调用数据集 1 两次断言输出 JSON 字节级一致。
- **`test_xhs_collector_security.py`（`AC-14-5`）**：`XhsCollector` 注入 `httpx.MockTransport` 与可控 DNS `resolver`，离线验证：非白名单域名/带 userinfo/明文 http/解析失败主机 0 次网络请求；DNS 返回私网、回环、链路本地、保留地址（IPv4 与 IPv6）一律 `blocked_ip`；`follow_redirects=False` 下手动逐跳校验，重定向到内网或非白名单域立即中止且 0 次请求内网目标、超过 3 跳报 `too_many_redirects`；`XHS_COOKIE` 仅在 `xiaohongshu.com` / `xhslink.com` 官方域请求头出现，第三方或跨站重定向绝不携带；候选 URL 上限 5 个、单响应体 `> 2 MiB` 拒绝；正常小红书公网 SSR 返回 `xhs_ssr_live`。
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

### 2.3 人工/沙盒端到端验收清单（`M-01` ~ `M-15`）

针对浏览器视觉渲染、摄像头轨道释放、Web Speech 发声、ECharts 交互、3D WebGL 视图与桌面响应式排版等强感官指标，每次里程碑交付前在 Chrome/Edge 稳定版按 `M-01` ~ `M-15` 顺序逐项勾选（对应 `docs/02-acceptance-criteria.md` 中全部 `[Manual/Sandbox]` 项）。

- `M-13`（对应 `AC-02-4`）：在 `normal_trainee` 与 `overtrained_alert` 两个角色下分别切至 Dashboard 热力图 `3D` 视图，依次悬停与点击 `quads` / `chest` / `lower_back`，确认详情面板与 10 肌群快捷条实时同步且相机自动转向对应正/背面；使用 Chrome `--disable-webgl` 验证禁用 WebGL 时自动回退 2D SVG 并显示琥珀色提示、零白屏；在 3D 视图下切换至其他页面确认控制台无 WebGL 上下文泄漏告警。
- `M-14`（对应 `AC-02-6`）：在 Dashboard 热力图模块拖动 `0h ~ 72h` 时间轴滑块并点击 `此刻 / +12h / +24h / +48h / +72h` 快捷刻度与 `预演今日课表负荷` 开关，确认 2D 与 3D 人体热力图实时同步变色、推演态显示准备度对照（如 `42.0 → 68.5 (+26.5)`）与选中肌群 `fatigue_delta` 徽章；点击 `回到此刻` 及切换沙盒角色/重置演示数据时自动复位至 `0h / 未预演`。
- `M-15`（对应 `AC-05-5`, `AC-05-6`, `AC-05-7`）：在 Chrome/Edge 中切至「实时摄像头流」，确认预览阶段骨骼/角度/计数可见但无录像、无抓拍且「结束本组并生成诊断」禁用；点击「开始记录」确认计数清零并显示 REC 计时，完成动作后暂停 `≥ 3` 秒再继续，确认画面/推理/计时/录像冻结且有效时长不含暂停区间；点击「结束记录」确认页内可播放包含骨骼与角度标注的合成录像；点击「结束本组并生成诊断」确认归档成功并跳转复盘页，复盘页可播放持久化录像；随后切换角色/重置演示数据确认录像文件被清理且无报错；在禁用 `MediaRecorder` 的环境中确认出现降级提示且指标归档仍可用。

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

### 3.2 `.github/workflows/ci.yml` 流水线实现说明

流水线已落地于仓库根目录 [.github/workflows/ci.yml](../.github/workflows/ci.yml)，触发条件为 `push`（`main` / `develop`）与 `pull_request`（`main`），包含 3 个并行门禁 Job（不包含 Docker 构建步骤）：
- `frontend-gate`：`npm ci` → `npx vue-tsc --noEmit` → `npm run lint` → `npx vitest run` → `npm run build`
- `backend-gate`：安装 `requirements.txt` + `requirements-dev.txt` → `ruff check app tests` → 空白 SQLite 执行 `alembic upgrade head && python -m app.seeds.init_db` → `pytest -v --tb=short`
- `openapi-contract-gate`：基于 `openapi-spec-validator` 校验 `docs/contracts/api-schema.yaml` OpenAPI 3.1 规范合规性。
