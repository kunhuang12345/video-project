# P4 Feature Pack（相对 P3）

目标：把 Watch 体验推进到更像 YouTube 的“可玩、可控、可管理”，重点是 **播放器体验** 与 **观看队列（Queue）**；保持桌面端充分利用左右空间（右侧 rail/队列面板），同时不破坏 P1 验收门禁。

硬约束：
- `bash ops/qa/acceptance.sh --p0-p7` 必须持续 PASS（P1 不回退）。
- P4 对外口径：**新增功能 ≥ 15（bugfix/纯样式微调不计）**。
- 不向用户追问；benchmark YouTube，内部决策并记录。
- 禁止引入评论系统/个性化推荐（不做订阅 feed）。
- 桌面端强约束：继续使用两侧空间（Watch 两列 + 右侧 rail/Queue 面板），避免回退为“居中窄单列”。

验收口径：
- 回归门禁（必跑）：`bash ops/qa/acceptance.sh --p0-p7`
- UX 手动回归（必跑，5 分钟）：`docs/verification.md` 的 “手动 UX 回归检查” 清单
- 合入 go/no-go：以 QA 的 `--p0-p7` PASS 日志输出为准（见 `docs/verification.md` 的“流程”）

## 非计数项（bugfix / 小修复，不计入 15）

- `Account` 菜单：登录态变化后可立即刷新菜单项；点击空白处或按 `Esc` 可关闭（用于修复用户反馈，不计入 P4 15 个新功能）。

## P4 Feature Pack（≥15）

> 计数口径：以下 1–15 均为用户可感知的“新能力”（非纯样式 / 非 bugfix）。对外严格口径可直接按 1–15 计数（=15）。

### P4-Player（自定义播放器：可访问 + 更可控）

1) **自定义控制条（替代原生 controls；显式回退）**
   - AC：默认使用自定义控制条（play/pause、进度条、时间、音量、设置、全屏）；若浏览器不支持/发生错误，可一键切回原生 `controls`；键盘可用（Tab 可遍历、Enter/Space 触发）。
   - 验证：手动打开 `/watch/:id` 测试；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

2) **进度条增强：缓冲/已播可视化 + 拖拽预览时间**
   - AC：进度条清晰展示已播/已缓冲；拖拽时显示目标时间（tooltip）；拖拽结束后跳转并继续同步进度。
   - 验证：手动拖拽进度条，观察时间提示；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

3) **双击/双击区快进快退（桌面）+ 双击全屏**
   - AC：双击播放器区域切换全屏；双击左/右区域快退/快进 10s（不与点击播放冲突；有轻反馈）。
   - 验证：手动双击操作；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

4) **“Stats for nerds”（播放信息面板）**
   - AC：从设置菜单打开 Stats 面板，显示：当前时间、duration、playbackRate、buffered ranges、当前分辨率（若可取到）、是否 muted/autoplay 状态；可关闭。
   - 验证：手动打开/关闭 Stats；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

5) **Loop（循环播放）开关**
   - AC：提供 Loop toggle；开启后视频结束会从头播放；状态本地记忆（localStorage）。
   - 验证：手动开启 loop 并拖到接近结尾验证循环；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

6) **截图（保存当前帧）**
   - AC：提供 “Screenshot” 动作：将当前帧导出为 PNG（下载或复制到剪贴板，至少一种）；失败有明确提示（例如跨域/权限）。
   - 验证：手动截图→得到文件/剪贴板；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

7) **音量与静音状态持久化**
   - AC：音量 slider + mute 状态在本地记忆；刷新后保持；不会导致“静音提示遮挡视频”回归。
   - 验证：手动调整音量→刷新→仍保持；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

8) **错误/缓冲 overlay（可恢复）**
   - AC：播放失败/加载超时时展示 overlay：原因简述 + “Retry” 按钮（重刷 playback-url 并重试）；不出现无限刷新/请求风暴。
   - 验证：手动断网/刷新链接模拟失败；按 `docs/verification.md` 检查无请求风暴；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P4-Queue（观看队列：更像 YouTube 的“接下来播放”）

9) **全局 Queue（本地持久化）**
   - AC：新增本地 Queue（localStorage）：存储 videoId 列表；支持追加/移除/清空；跨页面保留。
   - 验证：手动添加 2 个视频到 queue→刷新页面→queue 仍在；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

10) **Video 卡片提供 “Add to queue / Play next”**
   - AC：在 Browse/Search 的视频卡片提供操作入口（例如 hover 菜单/⋯）：Add to queue、Play next；有 toast；不影响点击进入播放的主路径。
   - 验证：手动从 `/` 搜索结果添加；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

11) **Watch 页面展示 Queue 面板（右侧 rail）**
   - AC：桌面端 watch 两列布局右侧显示 Queue 面板（若非空）；可拖拽排序/移除；当前播放项高亮；移动端可折叠为 drawer。
   - 验证：手动添加 queue→打开 `/watch/:id`，确认面板与操作；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

12) **Queue 驱动 Up next（优先用 queue，其次回退默认推荐）**
   - AC：当 queue 非空时，Up next/自动下一条优先使用 queue；queue 为空时回退现有 “More videos” 逻辑；用户暂停时不强行续播。
   - 验证：手动验证 queue 有/无两种分支；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

13) **Queue 管理页 `/queue`（可深链）**
   - AC：新增 `/queue`：展示队列、排序、移除、清空；提供 “Play from start” 按钮进入 watch；未登录也可用（queue 为本地功能）。
   - 验证：手动打开 `/queue` 并操作；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

14) **从 Search 结果 “Play all results”（构建 queue）**
   - AC：在搜索结果页提供 “Play all”：
     - 以当前结果集（前 N 条，例如 25）构建 queue；
     - 从第一条开始播放；
     - URL 可复现（例如保留 `q=` + `play=1`）。
   - 验证：手动搜索→Play all→看到 queue + 顺序播放；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

15) **Queue 分享链接（可复现深链）**
   - AC：提供 “Copy queue link”：生成包含 videoId 列表的 URL（需长度限制，超限提示）；打开该 URL 可恢复 queue（无需后端）。
   - 验证：手动复制链接→新开标签页→queue 恢复；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

## QA：功能→验证矩阵（P4 1–15）

> 用途：把 “>=15 新功能” 落到可执行的 PASS/FAIL 动作上，供 release/p4 go/no-go 直接复用。
>
> 约定：
> - **回归门禁（必跑）**：`bash ops/qa/acceptance.sh --p0-p7`（P1 不回退）
> - **通用 UX 回归（必跑，5 分钟）**：`docs/verification.md` “手动 UX 回归检查”（宽屏布局 + 无请求风暴 + 导航不 404 等）
> - P4 大多是 **纯前端交互/本地状态**，因此不建议在 `ops/qa/smoke.sh` 增加大量新 gate（避免 flaky）；以 **手动 checklist** 为主。

| # | 新功能（用户可感知） | 验证类型 | 自动 gate（命令/ENV） | 手动步骤（简版） | PASS 标准 |
|---|----------------------|----------|------------------------|------------------|-----------|
| 1 | 自定义控制条 + 显式回退原生 controls + 键盘可用 | 手动 UX | `bash ops/qa/acceptance.sh --p0-p7` | `/watch/:id`：确认自定义 controls；触发回退→原生 controls 生效；Tab/Space/Enter 可操作 | 可播放/可全屏/可调进度；回退可用；键盘可达主要控件 |
| 2 | 进度条：已播/缓冲可视化 + 拖拽预览时间 | 手动 UX | 同上 | 拖拽进度条：显示 tooltip 时间；松手后跳转并继续同步进度 | tooltip 正确；跳转成功；无卡死/无请求风暴 |
| 3 | 双击交互：双击全屏；左右区快退/快进 10s | 手动 UX | 同上 | 双击播放器区域切全屏；双击左右区触发 ±10s；不与单击播放冲突 | 行为符合 AC；有轻反馈；不误触 |
| 4 | Stats for nerds 面板 | 手动 UX | 同上 | 设置菜单打开/关闭 Stats；查看字段（time/duration/rate/buffered/分辨率等） | 可打开/可关闭；字段显示合理；无 console error |
| 5 | Loop 开关 + 本地记忆 | 手动 UX | 同上 | 开启 loop；拖到接近结尾验证会从头继续；刷新后 loop 状态仍在 | loop 生效；刷新后状态保持 |
| 6 | Screenshot（导出当前帧） | 手动 UX | 同上 | 点击 Screenshot：下载 PNG 或复制剪贴板；失败有明确提示 | 得到截图或明确错误提示；不影响播放 |
| 7 | 音量/静音状态持久化 | 手动 UX | 同上 | 调整音量/静音；刷新页面；再次进入 watch | 音量/静音保留；UI 不遮挡/不回退 |
| 8 | 错误/缓冲 overlay（可恢复）+ Retry | 手动 UX | 同上 | 模拟失败（断网/过期 playback-url），应出现 overlay；点 Retry 恢复；按 `docs/verification.md` 观察无请求风暴 | overlay 文案明确；Retry 可恢复；无无限刷新 |
| 9 | 全局 Queue（localStorage 持久化） | 手动 UX | 同上 | 添加 2+ 视频到 queue；刷新/切页；queue 仍存在 | queue 可追加/移除/清空；跨页持久 |
|10 | 卡片操作：Add to queue / Play next | 手动 UX | 同上 | Browse/Search 视频卡片（⋯/hover）添加到 queue；Play next 插入到下一条 | toast 明确；不破坏主点击路径 |
|11 | Watch 右侧 Queue 面板（桌面）+ 移动端 drawer | 手动 UX | 同上 | queue 非空时 `/watch/:id` 右侧显示队列；排序/移除；当前项高亮；移动端可折叠 | 面板出现且可操作；当前项高亮；布局为两列 |
|12 | Up next 优先用 queue；空则回退默认 More videos | 手动 UX | 同上 | queue 有/无两种分支：验证下一条选择来源；暂停时不强制续播 | 选择逻辑符合 AC；不强制续播 |
|13 | `/queue` 管理页（深链） | 手动 UX | 同上 | 打开 `/queue`：排序/移除/清空；Play from start 进入 watch；未登录可用 | 页面可用且可深链；操作生效 |
|14 | Search “Play all results”（构建 queue） | 手动 UX | 同上 | 搜索 → Play all：以结果集前 N 条构建 queue；从第一条播放；URL 可复现（保留 `q=` + `play=1`） | queue 构建正确；可复现；顺序播放 |
|15 | Queue 分享链接（URL 恢复 queue） | 手动 UX | 同上 | Copy queue link → 新标签页打开 → queue 恢复；超长提示 | 恢复成功；超限提示明确且不崩溃 |

## QA：P4 手动 UX Checklist（release/p4 go/no-go）

> 目标：在不引入 flaky 自动化的前提下，把 P4 的“播放器 + Queue”关键交互压缩成一次 5–8 分钟的 PASS/FAIL 结论。
>
> 前置：
> - 桌面宽屏（≥1280，推荐 1440/1920）
> - 至少 2 个已发布视频（方便验证 watch 右侧 rail/queue）

- [ ] **宽屏布局**：App shell 有左侧侧栏；`/watch/:id` 为两列布局，右侧可容纳 rail/queue（不回退居中窄单列）
- [ ] **控制条 + 回退**：默认自定义 controls 可用；可一键切回原生 `controls`（fallback toggle）且可恢复
- [ ] **键盘可用**：Tab 可遍历主要控件；Space/Enter 可触发关键按钮（播放/暂停、全屏等）
- [ ] **Scrub + tooltip**：拖动进度条时显示目标时间 tooltip；松手后跳转成功且继续同步进度
- [ ] **双击交互**：双击全屏；双击左右区快退/快进 10s（不与单击播放冲突）
- [ ] **Loop + 音量持久化**：loop toggle 生效且刷新后保持；音量/静音状态刷新后保持
- [ ] **Screenshot**：可下载 PNG（或复制剪贴板其一）；失败有明确提示且不影响播放
- [ ] **错误 overlay + Retry**：模拟失败（过期 playback-url/断网）出现 overlay；点击 Retry 可恢复；不会触发无限刷新/请求风暴
- [ ] **Queue 基本能力**：从卡片 Add to queue / Play next；watch 右侧 queue 面板显示、当前项高亮；可移除/清空/拖拽排序
- [ ] **Queue 深链/复现**：`/queue` 可管理并 “Play from start”；Copy queue link 可恢复 queue；Search Play all results 生成可复现 URL（`q=` + `play=1`）
- [ ] **无请求风暴**：页面静置 10s，Network 无同一路径反复循环请求（按 `docs/verification.md` 标准判定）

### P4（建议）可选自动化：仅做“稳定、不 flake”的 UI smoke

P4 交互类能力不建议用 `curl` smoke 断言（很容易 flaky）。如果需要把 release/p4 的“无请求风暴/宽屏布局”做成半自动证据，建议仅做：
- Headless Chrome 截图（用于 PR/报告证据）
- NetLog 统计（用于判定“同一路径无限循环请求”）

其余 Queue/播放器交互仍建议以手动 checklist 判定 PASS/FAIL（并在 QA report-up 记录结论与截图路径）。

### QA：go/no-go 证据格式（日志/截图命名）

建议在每次 go/no-go 固化一份 “证据包目录”，避免散落难追溯：

- 目录：`.codex/skills/ai-team-workflow/share/ops/verify/<sha>-p4-go-no-go-<yyyymmdd-hhmm>/`
- 必含：
  - `acceptance.p0p7.log`：`bash ops/qa/acceptance.sh --p0-p7` 的完整输出（建议用 `tee` 保存）
  - `ux.home-1440.png`：`/`（Browse）宽屏截图（侧栏 + 宽网格）
  - `ux.watch-1440.png`：`/watch/:id` 宽屏截图（两列 + 右侧 rail/queue）
  - `ux.queue-1440.png`：`/queue` 宽屏截图（可管理/可深链）
  - `ux.search-playall-1440.png`：搜索结果页 “Play all” 与可复现 URL（`q=` + `play=1`）
- 可选（推荐，用于“无请求风暴”证据）：
  - `netlog.home.json`、`netlog.watch.json`：Headless Chrome `--log-net-log` 输出
  - `netlog.summary.txt`：统计结果（例如同一路径重复次数；应无无限循环）

最终 QA report-up 建议按固定字段输出：`sha`、`acceptance_cmd`、`acceptance_log_path`、`screenshots[]`、`checklist_result`（PASS/FAIL + 失败项）。
