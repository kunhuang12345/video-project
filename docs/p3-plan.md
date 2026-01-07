# P3 Feature Pack（相对 P2）

> 命名说明：这里的 **P3** 指 “P1=P0–P7 一次性交付” 之后的下一阶段（P2→P3→…）。它 **不是** 历史的 “Phase 3 缩略图” 概念（缩略图门禁仍包含在 `--p0-p7` 中）。

目标：在保持 P1（P0–P7）验收绿灯的前提下，补齐 YouTube-like 的“创作者管理 + Library 可用性 + Browse 发现性”，并持续满足桌面端“用满两侧空间、不是居中单列”的强 UX 约束。

硬约束：
- `bash ops/qa/acceptance.sh --p0-p7` 必须持续 PASS（P1 不回退）。
- P3 对外口径：**新增功能 ≥ 15（bugfix/纯样式微调不计）**。
- 不向用户追问；以仓库文档为准，自主决策（benchmark YouTube）。
- 桌面端优先：更宽栅格/侧栏/两列 watch；避免“窄居中单列”回退。

验收口径：
- 回归门禁（必跑）：`bash ops/qa/acceptance.sh --p0-p7`
- UX 手动回归（必跑，5 分钟）：`docs/verification.md` 的 “手动 UX 回归检查” 清单
- 合入 go/no-go：以 QA 的 `--p0-p7` PASS 日志输出为准（见 `docs/verification.md` 的“流程”）
- 合入方式（整包）：先集成到短期分支 `release/p3`，QA **一次性**全量回归/验收 PASS 后再合入 `master`（避免把 ≥15 功能拆成多次小合入）

## P3 Feature Pack（≥15）

> 计数口径：以下 1–18 均为用户可感知的“新能力”（非纯样式 / 非 bugfix）。
>
> 若用户坚持“严格只算非常明确的功能（不算偏 UI 小增强）”，建议按 **1–6 + 8 + 10–13 + 15–18 = 15 项** 作为严格口径。
> - #7（编辑视频信息）、#9（Library tabs 深链）、#14（进度条展示）更偏“体验增强/展示增强”，可作为 bonus（不计入 15）以避免争议或降低后端改动优先级。

### P3-Studio（创作者管理）

1) **新增 Studio 入口（我的视频管理）**
   - AC：登录后可从 Account 菜单进入 `/studio`（或等价路由）；未登录访问会跳转 `/login?next=...`；页面布局沿用“侧栏 + 宽内容区”。
   - 验证：手动登录→打开 `/studio`；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

2) **Studio：我的视频列表（真实数据，不是设备本地）**
   - AC：`/studio` 展示“我上传的视频”列表，来源为 `GET /v1/me/videos`；每行至少包含：封面、标题、状态（uploading/ready/published）、创建时间。
   - 验证：手动上传 1 个视频→进入 `/studio` 可见；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

3) **Studio：搜索（q）+ URL 可复现**
   - AC：`/studio?q=...` 支持按标题/描述过滤；刷新/复制 URL 后仍保持同一查询结果；空结果有友好 empty state。
   - 验证：手动在 `/studio` 搜索；刷新页面；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

4) **Studio：状态筛选（All / Uploading / Ready / Published）**
   - AC：支持按状态筛选，并保持在 URL（例如 `?status=published`）；后端推荐增加一个纯增量 query：`GET /v1/me/videos?status=...`（不改 DB schema）。
   - 验证：手动切换筛选；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

5) **Studio：单视频快捷操作（Open / Copy link / Delete）**
   - AC：每个视频提供：
     - `Open`：打开 `/watch/:id`；
     - `Copy link`：复制 watch 链接（含 toast）；
     - `Delete`：二次确认后删除（owner-only，调用 `DELETE /v1/me/videos/:videoId`），删除后 `/watch/:id` 变为 404。
   - 验证：手动删除并验证 404；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

6) **Studio：批量选择 + 批量删除**
   - AC：支持多选视频并批量删除；完成后展示 summary（成功/失败/跳过）；失败原因可读（不吞错）。
   - 验证：手动上传 2–3 个视频→批量删除；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

7) **Studio：编辑视频信息（title/description）**
   - AC：支持编辑自己的视频标题/描述（例如 drawer/modal）；保存后列表与 `/watch/:id` 的展示一致。
   - 实现提示：新增纯增量 API：`PATCH /v1/me/videos/:videoId { title?, description? }`（owner-only；非 owner 403；不存在 404）。
   - 验证：手动编辑→刷新页面仍生效；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

8) **Upload：拖拽上传（Drag & drop）**
   - AC：`/upload` 支持拖拽 MP4 到上传区域自动选中文件；仍保留 file picker；错误状态（非 mp4 / 空文件）提示清晰。
   - 验证：手动拖拽文件→上传→可播放；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P3-Library（可用性提升：显示真实卡片 + 可管理）

9) **Library：支持 Tabs（Continue Watching / Watch Later）并可深链**
   - AC：`/library?tab=continue|later`（或等价）可直接打开指定区块；刷新可复现；默认仍显示两块内容。
   - 验证：手动切换 tab；复制 URL 新开标签页；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

10) **Watch Later 返回“视频元数据”，Library 展示真实卡片**
   - AC：`GET /v1/me/watch-later` 返回每项至少包含：`videoId,title,description,thumbnailUrl,status,createdAt/publishedAt(可选)`；Library 不再显示 “Untitled/空封面”。
   - 实现提示：后端可在 watch_later 查询中 join videos + thumbnails 并签名缩略图（字段新增为兼容性增量）。
   - 验证：手动把视频加入 Watch Later → `/library` 显示正确标题/封面；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

11) **Continue Watching 返回“视频元数据”，Library 展示真实卡片**
   - AC：`GET /v1/me/continue-watching` 返回每项包含：`videoId,positionSeconds,durationSeconds,updatedAt` + `title/thumbnailUrl/...`；卡片显示 “Resume at …” 且封面/标题正确。
   - 验证：手动播放一段后退出→`/library` 可见 continue watching 卡片；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

12) **Library：从 Continue Watching 清除进度（Start over / Remove）**
   - AC：对每个 continue-watching 项提供 “Start over/Remove progress”；清除后该项从列表消失或变为 “Start from 0:00”。
   - 实现提示：可复用现有语义：对同一 videoId 调用 `PUT /v1/me/watch-progress/:videoId`，传 `positionSeconds >= durationSeconds` 触发删除。
   - 验证：手动清除→刷新仍清除；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

13) **Library：Watch Later 一键清空**
   - AC：提供 “Clear Watch Later” 按钮（二次确认）；清空后列表为 empty state；有成功/失败 toast。
   - 实现提示：新增纯增量 API：`DELETE /v1/me/watch-later`（清空当前用户）；避免前端 N 次调用导致请求风暴。
   - 验证：手动加入 2 个视频→一键清空；按 `docs/verification.md` 检查无请求风暴；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

14) **Library：Continue Watching 卡片显示进度条**
   - AC：continue-watching 卡片展示进度条（position/duration）；不遮挡封面关键内容；移动端可简化。
   - 验证：手动播放 10s → `/library` 可见进度条；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P3-Browse/Search（发现性：更像 YouTube 的首页）

15) **Browse：首页增加 Continue Watching rail（登录态）**
   - AC：登录后在 `/` 顶部显示 Continue Watching rail（最多 N 项，可配置为 8–12）；点击直接进入 `/watch/:id` 并从上次位置恢复。
   - 验证：手动播放→返回首页→可见 rail；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

16) **Browse：首页增加 Watch Later rail（登录态）**
   - AC：登录后在 `/` 显示 Watch Later rail；点击进入视频；可跳转 “View all” 到 `/library?tab=later`。
   - 验证：手动加入 Watch Later→首页可见；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

17) **Search：高亮匹配词（title/description）**
   - AC：`/?q=...` 搜索结果中，高亮标题/描述中命中的关键词（不破坏可访问性；不注入 HTML）。
   - 验证：手动搜索一个词，确认高亮；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

18) **Search：Recent searches（本地建议 + 一键清除）**
   - AC：搜索框支持 recent searches 下拉建议（本地存储，最多 5–10 条）；可一键清除；不影响匿名用户使用。
   - 验证：手动搜索 2–3 次→出现建议；清除后不再出现；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

## P3 验证矩阵（功能 → 验证方式）

> 目标：把“≥15 新功能”落到可执行的 QA 动作上（自动 gate 或明确手动步骤），避免口径争议。
>
> 自动 gate 设计原则：
> - 只覆盖 **API 合同/稳定行为**（适合写到 `ops/qa/smoke.sh`）。
> - UI/布局/交互依然以 `docs/verification.md` 的 5 分钟手动回归为准（可选 Playwright 另起 opt-in）。

| # | 新功能（用户可感知） | 验证类型 | 自动 gate（命令/ENV） | 手动步骤（简版） | PASS 标准 |
|---|----------------------|----------|------------------------|------------------|-----------|
| 1 | Studio 入口（路由守卫 + 宽屏布局） | 手动 UX | — | 登录→访问 `/studio`；未登录访问应跳 `/login?next=...` | 布局不回退为窄居中单列；路由/重定向稳定 |
| 2 | Studio 我的视频列表（`/v1/me/videos`） | 自动 + 手动 | `--p3-studio` → `EXPECT_P3_STUDIO=1` | 上传 1 个视频→`/studio` 可见 | `GET /v1/me/videos` 返回可渲染的 items（含 title/thumbnail/status/createdAt） |
| 3 | Studio 搜索（q）+ URL 可复现 | 自动 + 手动 | `--p3-studio` → `EXPECT_P3_STUDIO=1` | `/studio?q=...` 刷新/复制 URL 复现 | `GET /v1/me/videos?q=...` 结果稳定，空结果有 empty state |
| 4 | Studio 状态筛选（status） | 自动 + 手动 | `--p3-studio-status` → `EXPECT_P3_STUDIO_STATUS_FILTER=1` | 切换 All/Uploading/Ready/Published | `GET /v1/me/videos?status=...` 过滤正确（不会混入其他状态） |
| 5 | Studio 单视频操作（Open/Copy/Delete） | 自动 + 手动 | `--p3-studio` → `EXPECT_P3_STUDIO=1` | Delete 二次确认后，`/watch/:id` 404 | `DELETE /v1/me/videos/:videoId` 204；删除后 video/playback-url 404 |
| 6 | Studio 批量选择 + 批量删除 | 手动 UX | — | 选择 2–3 个视频批量删除 | 成功/失败/跳过有 summary；失败原因可读 |
| 7 | Studio 编辑 title/description（bonus） | 自动 + 手动 | `--p3-studio-edit` → `EXPECT_P3_STUDIO_EDIT=1` | 编辑→刷新仍生效；watch 展示一致 | `PATCH /v1/me/videos/:videoId` 生效且权限/404/403 行为稳定 |
| 8 | Upload 拖拽上传 | 手动 UX | — | `/upload` 拖拽 MP4 上传 | 非 mp4/空文件提示清晰；成功后可播放 |
| 9 | Library Tabs + 深链（bonus） | 手动 UX | — | `/library?tab=continue|later` 刷新复现 | 深链稳定；默认仍可看到两块内容 |
| 10 | Watch Later 返回元数据（真卡片） | 自动 + 手动 | `--p3-library-meta` → `EXPECT_P3_LIBRARY_META=1` | 加入 Watch Later→`/library` 展示真实标题/封面 | `GET /v1/me/watch-later` items 含 title/thumbnailUrl/status 等字段 |
| 11 | Continue Watching 返回元数据（真卡片） | 自动 + 手动 | `--p3-library-meta` → `EXPECT_P3_LIBRARY_META=1` | 播放一段→`/library` 展示 Resume 卡片 | `GET /v1/me/continue-watching` items 含 progress + title/thumbnailUrl 等字段 |
| 12 | Continue Watching 清除进度（Start over/Remove） | 手动 UX（API 已覆盖） | `--p0-p7`（含 P6） | 在 `/library` 清除后刷新仍清除 | UI 行为正确；无请求风暴；API 语义不回退 |
| 13 | Watch Later 一键清空 | 自动 + 手动 | `--p3-library-clear` → `EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER=1` | 加入 2 个→清空→检查无请求风暴 | `DELETE /v1/me/watch-later` 清空稳定；前端不做 N 次删除 |
| 14 | Library 进度条（bonus） | 手动 UX | — | 播放 10s→`/library` 看到进度条 | 进度条表达 position/duration，移动端可简化 |
| 15 | Browse：Continue Watching rail | 手动 UX（API 已覆盖） | `--p0-p7`（含 P6） | 登录→首页顶部出现 rail | rail 可点进 `/watch/:id` 并从上次位置恢复 |
| 16 | Browse：Watch Later rail | 手动 UX（API 已覆盖） | `--p0-p7`（含 P6） | 登录→首页出现 rail + “View all” 深链 | rail/深链稳定；不引入请求风暴 |
| 17 | Search：命中词高亮 | 手动 UX | — | 搜索→标题/描述高亮 | 不注入 HTML；可访问性不破坏 |
| 18 | Search：Recent searches（本地建议 + 清除） | 手动 UX | — | 搜索 2–3 次→建议→清除 | 本地存储 ≤10；清除后不再出现 |

## 建议新增 opt-in QA gates（P3）

> 供 QA 在 `release/p3` 上做最终 go/no-go 时叠加使用：
>
> - 基线回归：`bash ops/qa/acceptance.sh --p0-p7`
> - P3 opt-ins：`bash ops/qa/acceptance.sh --p3-studio --p3-library-meta --p3-library-clear`

- `--p3-studio`（`EXPECT_P3_STUDIO=1`）：覆盖 Studio 依赖的核心 API 合同（`GET /v1/me/videos` + `q`，`DELETE /v1/me/videos/:id`）。
- `--p3-studio-status`（`EXPECT_P3_STUDIO_STATUS_FILTER=1`）：覆盖 `GET /v1/me/videos?status=...` 状态筛选语义。
- `--p3-studio-edit`（`EXPECT_P3_STUDIO_EDIT=1`）：覆盖 `PATCH /v1/me/videos/:id`（title/description）权限与一致性。
- `--p3-library-meta`（`EXPECT_P3_LIBRARY_META=1`）：覆盖 `GET /v1/me/watch-later` / `GET /v1/me/continue-watching` 返回元数据字段（真卡片所需）。
- `--p3-library-clear`（`EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER=1`）：覆盖 `DELETE /v1/me/watch-later` 一键清空（避免前端 N 次删除导致请求风暴）。

## 交付策略（整包集成）

- Dev 并行实现（避免互相阻塞），但对 `master` 的合入/上线必须按“整包”一次性集成：先汇总到 `release/p3`，再由 QA 进行一次性全量回归/验收，最后合入 `master`。
- QA 最终 go/no-go（合入 `master` 的唯一依据）必须包含：
  1) `bash ops/qa/acceptance.sh --p0-p7` PASS
  2) 本 phase 新增的 opt-in gates（如有）PASS
  3) `docs/verification.md` 的 UX 回归清单 PASS（在 QA report-up 中记录）
- Dev 自测只做快速自检（lint/build/单点验证）以避免明显坏提交；不重复跑全量验收。
