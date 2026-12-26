# Sandbox Pre-recorded Video Assets

将自定义预录测试视频放于本目录即可自动被 AI Trainer 工作台「沙盒预录视频流」加载，用于端侧 MediaPipe Pose 推理复现：

- `squat-demo.mp4`：深蹲标准与含错测试视频（480p–720p，建议 24–30 FPS）
- `pushup-demo.mp4`：俯卧撑标准与含错测试视频（480p–720p，建议 24–30 FPS）

若本目录暂未放置真实 MP4 文件，AI Trainer 工作台将自动无缝降级为内置 30 FPS 生物力学沙盒演示流，亦支持在页面上直接点击「上传本地测试视频」选择任意本地 `.mp4` / `.webm` 视频执行 100% 端侧 MediaPipe 姿态推理。
