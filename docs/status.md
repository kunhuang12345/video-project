# Vedio 实现状态（面向用户的“已实现/待完善”清单）

本清单用于回答“到底做了什么 / 还缺什么”。项目以 **`master` + `bash ops/qa/acceptance.sh --p0-p7`** 为最终验收口径（PASS 即 Done）。

当前 master：以 `git rev-parse --short HEAD` 为准。

## 已实现（可用 + 已被一键验收覆盖）

这些能力已在一键验收 `--p0-p7` 中被自动验证（PASS）：

- 启动与健康：Web/API/MinIO/Postgres 可一键启动并健康
- 登录/登出（Bearer token，无 Cookie）：`/login`、`/profile`、`/auth/*` 全流程可用
- 邀请码注册（invite-only）：Admin 可创建邀请码，用户可在 `/register` 注册并登录
- 上传：登录后在 `/upload` 上传 MP4（预签名 URL → MinIO PUT → 完成 → 可播放）
- 播放：`/watch/:id` 播放链接可用（播放 URL 预签名）
- 发布/下架/删除：Admin UI 可操作，且“发布后在首页/搜索可见”被 smoke 验证
- 缩略图（P3）：上传后异步生成 cover，60 秒内出现 `thumbnailUrl`（WebP/JPEG）
- Profile（P45）：读写资料、改密、头像上传（WebP/JPEG；PNG 稳定 4xx）
- Admin（P45+P7）：用户列表、grant/revoke admin、视频/分组管理、批量操作
- Library API（P6）：Watch Later / Watch Progress / Continue Watching 的后端能力完整
- Groups（P7）：我的分组 + 公开分组（published-only）、group cover 合同、分页 BAD_CURSOR/limit 规则
- 严格门禁：`--no-admin-key` 下禁用 `x-admin-key`（bearer admin only）

## 体验上“用户可能觉得缺”的点（优先 UX）

下面这些属于“体验增强/可发现性”，不是后端缺失，但确实会影响用户直观感受（优先修复）：

1) **播放页体验（YouTube-like：autoplay / 进度自动同步 / Watch Later）**
- 目标：打开播放页时尝试自动播放（先不静音，失败则静音重试，仍失败则提示点击播放）；观看过程中自动上报进度；再次打开能自动恢复进度；播完自动清理进度；提供 Watch Later 一键按钮
- 现状：已在 Web 播放页实现（需要登录才能启用进度/Watch Later）；若浏览器阻止自动播放，会显示明确提示

2) **Watch Later（更多入口）**
- 目标：在视频卡片/搜索列表也提供“一键加入稍后再看”按钮；Library 里可管理
- 现状：播放页已提供入口；列表卡片入口仍可增强

3) **新用户的“发布”认知成本**
- 目标：上传完成后明确提示“该视频默认 unlisted，不会出现在首页；如需公开请在 Admin 发布”
- 现状：Upload 页已增加显眼提示；仍可在更多页面（空态/详情）补充

## 修复计划（不向用户追问；按价值排序）

以“最小可感知 UX 提升”为目标：

### T0（当天，0.5 天）
- 完善文档与页面提示：上传完成/播放页/首页空态明确说明 unlisted vs published，以及到 Admin 发布的入口
- 导航可发现性：确保用户一眼能找到 Log in / Account / Upload / My groups / Admin（Admin 仅管理员可见）

### T1（1 天）
- 播放页实现 autoplay + 明确的 blocked/muted 提示（符合浏览器限制）
- 播放页增加进度上报（节流）+ 进度恢复（进入时 GET）+ 播完清理

### T2（0.5–1 天）
- 增加 Watch Later UI（播放页按钮 + 列表卡片按钮）
- Library UI 与上述入口联动（可见、可移除、Continue Watching 可跳转到恢复点）

### T3（可选，1 天+）
- Playwright 端到端 UI 回归（登录→上传→发布→搜索→分组→播放进度→Library），把“用户能感知的 UX”也纳入自动化

注：每一步都保持 `--p0-p7` 绿灯（不回退 master 的一键验收）。
