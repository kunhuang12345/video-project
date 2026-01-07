# P4 Feature Pack（相对 P3）

目标：在不做个性化推荐、不做评论的前提下，把“发现 + 搜索”做得更像 YouTube（更可发现、更可复现、更可验收）。

硬约束：
- 不允许停止：P3 完成后立刻进入 P4。
- 每个 Phase **≥15 个新功能**（bugfix/纯样式不计）。
- UX 强约束：桌面端要利用左右空间（避免过度居中单列）。
- 不向用户追问；由 Product 自驱对标 YouTube 并写清 AC。

验收口径：
- 必跑：`bash ops/qa/acceptance.sh --p0-p7`
- 必跑：`docs/verification.md` 的 5 分钟 UX 回归清单（本 phase 相关页面必须覆盖）
- 本 phase 预计涉及 API 增量：必须新增 opt-in 门禁（例如 `--p4-discovery`），并给出 PASS 输出

## P4 Feature Pack（≥15）

### P4-Discovery（首页/发现）

1) **首页 Tab：Latest / Popular / Featured（非个性化）**
   - AC：首页提供三个 tab；切换不丢失滚动与 query 状态（URL 可复现）；每个 tab 有明确空态与加载态。
   - 验证：手动切换 + 刷新复现；跑 `bash ops/qa/acceptance.sh --p0-p7`。

2) **排序（公开列表与搜索一致）**
   - AC：支持 sort=latest|popular（或等价）；排序规则在 API 文档与 UI 一致；URL 可复现。
   - 验证：手动切换 sort；跑 `bash ops/qa/acceptance.sh --p0-p7`。

3) **筛选：时长 / 上传时间（轻量）**
   - AC：提供基本筛选（例如 <4min / 4–20min / >20min；last 24h/7d/30d）；筛选可复现。
   - 验证：手动筛选 + 刷新；跑 `bash ops/qa/acceptance.sh --p0-p7`。

4) **搜索建议（typeahead）**
   - AC：输入时出现建议（基于已有标题/关键词聚合即可）；支持键盘上下选择；Enter 搜索。
   - 验证：手动输入/选择；跑 `bash ops/qa/acceptance.sh --p0-p7`。

5) **搜索结果页：模式与筛选持久化**
   - AC：视频/分组 mode 切换保持 query 与筛选；返回上一页不丢状态。
   - 验证：手动切换 mode + back/forward；跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P4-Collections（非个性化聚合）

6) **专题合集（Collections）页面**
   - AC：支持展示若干固定/可配置专题（例如 “Editor picks”）；专题内视频列表可分页；无推荐/个性化。
   - 验证：手动打开专题并播放；跑 `bash ops/qa/acceptance.sh --p0-p7`。

7) **专题分享与 SEO metadata**
   - AC：专题页包含正确标题/描述/OG tags；分享链接预览合理。
   - 验证：手动查看页面标题/metadata；跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P4-UX（更强可发现性）

8) **视频卡片信息密度与可读性升级**
   - AC：卡片展示更完整（时长/发布时间/观看量等如可得）；hover/focus 清晰；宽屏栅格合理。
   - 验证：手动检查首页与搜索；跑 `bash ops/qa/acceptance.sh --p0-p7`。

9) **Watch 右侧 rail：Related（非个性化）**
   - AC：Related 采用非个性化规则（同 tag/同专题/最新等）；不出现空白 rail；支持无限滚动或 load-more。
   - 验证：手动打开 watch 并滚动 rail；跑 `bash ops/qa/acceptance.sh --p0-p7`。

10) **Watch “From this collection/group” 上下文入口**
   - AC：从专题/分组进入 watch 时，rail 优先展示该上下文；提供返回入口。
   - 验证：从专题/分组进入 watch；跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P4-Search API（可验收的增量合同）

11) **统一 cursor 合同扩展（含 sort/filter）**
   - AC：cursor 编码必须绑定 sort/filter；不匹配返回 `400 BAD_CURSOR`；limit 规则一致。
   - 验证：新增 opt-in 门禁 `--p4-discovery` 覆盖 BAD_CURSOR/limit；跑 PASS 输出。

12) **搜索 API 支持 sort/filter（并可复现）**
   - AC：API 支持 sort/filter 参数；无效参数稳定 400；不 500。
   - 验证：opt-in 门禁 + 手动 smoke；跑 PASS 输出。

13) **搜索建议 API（限流/上限）**
   - AC：建议 API 有长度上限与结果数上限；无效输入 400；不会造成 DB 压力爆炸。
   - 验证：opt-in 门禁对 bad input；跑 PASS 输出。

### P4-Admin（内容运营工具）

14) **Admin：专题/合集管理（最小集）**
   - AC：admin 可创建/编辑专题并添加/移除视频；变更立即反映到公开专题页。
   - 验证：admin 操作后刷新专题页；跑 `bash ops/qa/acceptance.sh --no-up --no-admin-key`。

15) **Admin：曝光位编辑（非个性化）**
   - AC：首页 Featured 可由 admin 配置（固定一组视频/专题）；不依赖推荐算法。
   - 验证：admin 配置后访问首页；跑 `bash ops/qa/acceptance.sh --p0-p7`。
