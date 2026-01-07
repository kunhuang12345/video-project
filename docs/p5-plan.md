# P5 Feature Pack（相对 P4）

目标：把“上传后处理 + 播放质量”推进一阶（更接近 YouTube 的体验），同时保持可复现、可验收、可回归。

硬约束：
- 不允许停止：P4 完成后立刻进入 P5。
- 每个 Phase **≥15 个新功能**（bugfix/纯样式不计）。
- UX 强约束：桌面端要利用左右空间（避免过度居中单列）。
- 不向用户追问；由 Product 自驱对标 YouTube 并写清 AC。

验收口径：
- 必跑：`bash ops/qa/acceptance.sh --p0-p7`
- 必跑：`docs/verification.md` 的 5 分钟 UX 回归清单（本 phase 相关页面必须覆盖）
- 本 phase 预计新增 worker/profile：必须把环境改动与门禁一起交付（compose profile + opt-in acceptance）

## P5 Feature Pack（≥15）

### P5-Processing（异步处理能力）

1) **转码 worker（compose profile）**
   - AC：新增 `transcode-worker`（或等价）在 compose profile 下可选开启；不影响默认 P0–P7 一键验收。
   - 验证：`bash ops/qa/acceptance.sh --p0-p7` 仍 PASS；开启 profile 的 opt-in 验收也 PASS。

2) **HLS 生成（基础自适应）**
   - AC：上传 MP4 后异步生成 HLS（至少 1 套清晰度）；播放端自动使用 HLS（失败回退原始 MP4）。
   - 验证：新增 opt-in 门禁（例如 `--p5-hls`）验证生成与可播放；给出 PASS 输出。

3) **处理状态可见（UI + API）**
   - AC：视频显示 processing 状态（queued/running/done/failed）；失败可重试；UI 有明确提示。
   - 验证：手动上传并观察状态；跑 `bash ops/qa/acceptance.sh --p0-p7`。

4) **重试与幂等**
   - AC：对同一视频重复触发处理不会重复生成脏数据；失败可重试；结果可复现。
   - 验证：opt-in 门禁覆盖重复触发；给 PASS 输出。

5) **处理失败的可诊断错误**
   - AC：失败原因可在 Admin/Studio 看到（简要 code + message）；不会把内部堆栈暴露给匿名用户。
   - 验证：手动模拟失败（上传非 mp4/损坏文件）并观察；跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P5-Playback（播放质量与体验）

6) **清晰度选择器（当 HLS 可用）**
   - AC：HLS 可用时出现 Quality 菜单；记忆用户选择（localStorage）；不可用时隐藏/禁用。
   - 验证：手动切换 quality；跑 `bash ops/qa/acceptance.sh --p0-p7`。

7) **播放器缓冲与网络状态提示**
   - AC：弱网下显示 buffering UI；不闪烁；可恢复播放。
   - 验证：手动限速测试；记录 Console；跑 `bash ops/qa/acceptance.sh --p0-p7`。

8) **更稳的时间戳分享（HLS/MP4 一致）**
   - AC：`?t=` 在 HLS 与 MP4 回退路径一致；seek 精度合理；不会卡死。
   - 验证：手动复制带 `t=` 链接新开；跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P5-Upload（上传体验增强）

9) **分片上传（或断点续传）**
   - AC：大文件上传支持分片/续传；失败可重试；不需要重新上传全部。
   - 验证：opt-in 门禁（例如 `--p5-resumable-upload`）+ 手动断网续传验证。

10) **上传前校验与友好提示**
   - AC：对格式/大小做前置校验；错误提示可理解；不会 500。
   - 验证：手动上传错误文件；跑 `bash ops/qa/acceptance.sh --p0-p7`。

11) **上传后自动进入处理队列 + 反馈**
   - AC：上传完成后 UI 明确提示“正在处理”；可复制链接并看到处理状态。
   - 验证：手动上传；跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P5-Admin（运营/修复工具）

12) **Admin：重新处理/重新转码**
   - AC：admin 可对视频触发重新处理；幂等；能看到状态变化。
   - 验证：opt-in 门禁覆盖触发；给 PASS 输出。

13) **Admin：批量触发处理**
   - AC：admin 批量选择视频触发处理；结果汇总可复现；失败项可定位。
   - 验证：手动 + opt-in 门禁；给 PASS 输出。

### P5-Cost/Safety（资源与稳定性）

14) **处理并发与限流（默认保守）**
   - AC：worker 并发有上限；不会压垮机子；默认值保守且可通过 env 调整（记录到 ops/env.md）。
   - 验证：在文档记录 env；跑 `bash ops/qa/acceptance.sh --p0-p7`。

15) **存储清理策略（最小可控）**
   - AC：处理产物与原始文件的保留策略可控（默认保留原始）；提供清理脚本/管理入口（仅 admin）。
   - 验证：记录到 docs/ops；手动触发并观察；跑 `bash ops/qa/acceptance.sh --p0-p7`。
