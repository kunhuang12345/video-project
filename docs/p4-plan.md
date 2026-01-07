# P4 Feature Pack（相对 P3）

目标：把 Watch 体验推进到更像 YouTube 的“可玩、可控、可管理”，重点是 **播放器体验** 与 **观看队列（Queue）**；保持桌面端充分利用左右空间（右侧 rail/队列面板），同时不破坏 P1 验收门禁。

硬约束：
- `bash ops/qa/acceptance.sh --p0-p7` 必须持续 PASS（P1 不回退）。
- P4 对外口径：**新增功能 ≥ 15（bugfix/纯样式微调不计）**。
- 不向用户追问；benchmark YouTube，内部决策并记录。
- 禁止引入评论系统/个性化推荐（不做订阅 feed）。

验收口径：
- 回归门禁（必跑）：`bash ops/qa/acceptance.sh --p0-p7`
- UX 手动回归（必跑，5 分钟）：`docs/verification.md` 的 “手动 UX 回归检查” 清单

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

15) **Queue 分享（可选，偏 power-user）**
   - AC：提供 “Copy queue link”：生成包含 videoId 列表的 URL（需长度限制，超限提示）；打开该 URL 可恢复 queue（无需后端）。
   - 验证：手动复制链接→新开标签页→queue 恢复；再跑 `bash ops/qa/acceptance.sh --p0-p7`。
