# ReelNook 实现状态（面向用户的“已实现/待完善”清单）

本清单用于回答“到底做了什么 / 还缺什么”。项目以 **`master` + `bash ops/qa/acceptance.sh --p0-p7`** 为最终验收口径（PASS 即 Done）。

当前 master：以 `git rev-parse --short HEAD` 为准。

## 已实现（可用 + 已被一键验收覆盖）

这些能力已在一键验收 `--p0-p7` 中被自动验证（PASS）：

- 启动与健康：Web/API/MinIO/Postgres 可一键启动并健康
- 登录/登出（Bearer token，无 Cookie）：`/login`、`/profile`、`/auth/*` 全流程可用
- 邀请码注册（invite-only）：Admin 可创建邀请码，用户可在 `/register` 注册并登录
- 上传：登录后在 `/upload` 上传视频（`video/*`，推荐 MP4；预签名 URL → MinIO PUT → 完成 → 可播放；edge/nginx 环境可将预签名 URL 指向 nginx 入口）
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

1) **整体 UI“像 Demo”而非产品**
- 现状：功能都在，但缺少统一的视觉系统（排版节奏、间距、按钮/输入框状态、反馈），导致用户直觉上认为“几乎没做”。

2) **导航与信息架构（IA）不够清晰**
- 现状：顶部导航容易显得拥挤；用户期望“普通用户体验”和“管理员后台”是两套明显不同的入口与布局。

3) **页面布局偏“居中单列”**
- 现状：在桌面宽屏上浪费左右空间；尤其是播放页更适合两列（播放器/信息 + 相关推荐）。

## P8（UX 重新规划，不向用户追问）

我们将把“产品级 UI/IA”作为 **P8** 进行改造（YouTube-inspired），并保持 `--p0-p7` 绿灯不回退。

P8 计划与 ETA：`docs/p8-plan.md`。
