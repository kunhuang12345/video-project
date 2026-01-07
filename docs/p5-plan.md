# P5 Feature Pack（相对 P4）

目标：在不引入评论/个性化推荐的前提下，补齐 YouTube-like 的“频道（Channel）+ 标签（Tags）+ 基础统计（Views/Trending）”，让发现路径更清晰、信息更完整（卡片上能看到“谁上传/多少观看/标签是什么”）。

硬约束：
- `bash ops/qa/acceptance.sh --p0-p7` 必须持续 PASS（P1 不回退）。
- P5 对外口径：**新增功能 ≥ 15（bugfix/纯样式微调不计）**。
- 不向用户追问；产品自驱（benchmark YouTube），内部写清 AC 与验证方式。
- 仍然不做：评论系统、个性化推荐 feed（Trending/Most viewed 属于非个性化聚合，允许）。
- 桌面端优先：频道/标签/列表都使用宽栅格与两侧空间（避免窄居中单列回退）。

验收口径：
- 回归门禁（必跑）：`bash ops/qa/acceptance.sh --p0-p7`
- UX 手动回归（必跑，5 分钟）：`docs/verification.md` 的 “手动 UX 回归检查” 清单

## P5 Feature Pack（≥15）

> 计数口径：以下 1–15 均为用户可感知的“新能力”（非纯样式 / 非 bugfix）。对外严格口径可直接按 1–15 计数（=15）。

### P5-Channel（公开频道：非个性化）

1) **公开 Channel 页面 `/channel/:userId`**
   - AC：支持匿名访问 creator 的公开频道页：显示头像、displayName（缺省时展示短 ID）、“已发布视频”网格列表；仅展示 published 视频。
   - 验证：用 admin 发布至少 1 个视频→打开 `/channel/:userId` 可见；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

2) **Video 卡片显示 creator（头像 + 名称）**
   - AC：Browse/Search/Channel 列表的 video card 显示上传者（avatar + displayName），并可点击跳转对应 channel。
   - 验证：手动在 `/` 与 `/channel/:id` 检查；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

3) **Watch 页显示 creator 区块**
   - AC：`/watch/:id` 在标题下方显示 creator（avatar + displayName + channel link）；不遮挡播放器；移动端可折叠为一行。
   - 验证：手动打开 watch 页检查；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

4) **Channel 内搜索 + 分页（URL 可复现）**
   - AC：`/channel/:userId?q=...` 支持按标题/描述过滤；分页/cursor 行为稳定；刷新可复现；空结果有清晰提示。
   - 验证：手动搜索并翻页；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

5) **Channel 统计：已发布视频数量**
   - AC：Channel header 显示 published videos count（例如 “12 videos”）；与列表一致。
   - 验证：手动发布/下架后刷新 channel；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P5-Tags（标签：非个性化分类）

6) **视频标签数据模型 + 读写 API（增量）**
   - AC：支持为视频设置 tags（最多 10 个；单个 tag 1–24 字符；大小写归一化；去重）；owner/admin 可写，匿名只读（展示）。
   - 实现提示：可用 `video_tags(video_id, tag)` 表或 `videos.tags text[]`；API 可增量扩展：
     - `PATCH /v1/me/videos/:videoId { tags: string[] }`（owner）
     - `PATCH /v1/admin/videos/:videoId { tags: string[] }`（admin，可选）
   - 验证：手动给视频加 tags→刷新仍存在；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

7) **Watch 页展示 tags chips**
   - AC：watch 页面展示 tags（可点击）；点击进入标签页 `/_/tags/:tag`（或 `/tags/:tag`），不影响播放与进度同步。
   - 验证：手动点击 tag 跳转；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

8) **Tag 页面：按标签浏览视频**
   - AC：`/tags/:tag`（公开）展示带该 tag 的 published 视频；支持搜索框（在 tag 内过滤）与分页；空结果有解释。
   - 验证：手动打开 tag 页并翻页；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

9) **Search 支持 “#tag” 快捷搜索**
   - AC：在全局搜索框输入 `#travel`（或 `tag:travel`）时，切换到 tags 语义：展示 tag 结果/或直接跳 `/tags/travel`；提供提示与可清除。
   - 验证：手动输入并回车；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

10) **Admin/Studio 提供 tags 编辑入口**
   - AC：在 `/admin`（或 `/studio`）的视频详情/列表提供 tags 编辑入口（chips + 编辑框）；保存有 toast；失败有可读错误。
   - 验证：手动在 admin/studio 编辑 tags；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P5-Views/Trending（基础统计：非个性化）

11) **记录 viewCount（去重策略明确）**
   - AC：每次播放开始（play event）记录一次 view；同一用户会话/短窗口内重复播放不重复计数（例如 5 分钟内同视频只算一次）。
   - 验证：手动刷新重复播放不应快速飙升；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

12) **API 返回 viewCount（列表 + 详情）**
   - AC：`/v1/videos`、`/v1/videos/:id`、`/v1/me/videos`、`/v1/admin/videos` 返回 `viewCount` 字段（增量兼容）；值与 DB 一致。
   - 验证：手动播放→刷新列表看到 viewCount 变化；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

13) **UI 展示 viewCount（卡片 + watch）**
   - AC：视频卡片与 watch 页展示 viewCount（例如 “1,234 views”）；格式化友好；未收集时显示 “—”。
   - 验证：手动检查展示；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

14) **Trending（Most viewed）非个性化聚合区块**
   - AC：在 `/` 提供 Trending 区块（例如 Top 12）；仅 published；排序按 viewCount；支持 “See all” 到列表页（可分页）。
   - 验证：手动播放数次→Trending 顺序可解释；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

15) **排序切换：Newest / Most viewed（Browse/Search/Tag/Channel 复用）**
   - AC：列表页支持 sort 切换：Newest（按 publishedAt/createdAt）与 Most viewed（按 viewCount）；sort 写入 URL（可复现）；非法 sort 返回稳定 400（若走 API）。
   - 验证：手动切换 sort 并刷新保持；再跑 `bash ops/qa/acceptance.sh --p0-p7`。
