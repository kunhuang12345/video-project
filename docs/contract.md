# ReelNook 合同（P0–P7 一次性交付）

本仓库以 **`master` + `ops/qa/acceptance.sh`** 的验收结果为准；实现以“可复现验收”为第一优先级。

如果你只想跑验收：看 `docs/verification.md`。

## P0 基线（必须始终可用）

- Web 可打开首页、上传页、播放页；上传使用 MinIO 预签名 URL；播放可用。
- API/Web/MinIO 健康检查可用（由 `acceptance.sh` 负责验证）。

## 认证与权限（严格门禁）

- 认证使用 **Bearer token**（无 Cookie / 无 CSRF 设计）。
- 需要至少支持：
  - `POST /v1/auth/login` → `{ token }`
  - `POST /v1/auth/logout`
  - `GET /v1/auth/me`
- 管理端（`/v1/admin/*`）必须走 bearer admin；`x-admin-key` 仅作为历史兼容路径，并应在严格门禁下禁用。

对应门禁（必须合入前通过）：
- `bash ops/qa/acceptance.sh --no-up`
- `bash ops/qa/acceptance.sh --no-up --no-admin-key`

一键跑 P0–P7（等价门禁；用于“是否 Done”的一次性验收）：
- `bash ops/qa/acceptance.sh --p0-p7`
- `bash ops/qa/acceptance.sh --p1`（`--p0-p7` 的别名）
- `bash ops/qa/acceptance.sh --no-up --p0-p7`

## P45：账号体系（注册 / 资料 / 头像 / 密码 / Admin 用户管理）

> 以 `ops/qa/smoke.sh` 的 opt-in gates 作为合同来源。

用户侧：
- `POST /v1/auth/register`：邀请码注册（无效邀请码必须稳定 4xx，不能 500；成功返回 `{token,userId}` 且不能 `Set-Cookie`）。
- `GET/PATCH /v1/profile/me`：读取/更新资料。
- `POST /v1/profile/avatar-upload-url` + `PUT` + `POST /v1/profile/avatar-upload-complete`：头像上传（校验类型；使用预签名 URL）。
- `POST /v1/auth/change-password`：修改密码（保留当前 session、吊销其它 session），修改后可用新密码登录。

管理侧（bearer admin）：
- `POST /v1/admin/invite-codes`：创建邀请码（用于注册 gate 自动获取邀请码）。
- `GET /v1/admin/invite-codes`：邀请码列表（用于 Admin 页展示与撤销）。
- `POST /v1/admin/invite-codes/:inviteCodeId/revoke`：撤销邀请码（使其不可再用于注册）。
- `GET /v1/admin/users`：用户列表（含 `isAdmin`）。
- `POST /v1/admin/users/:id/grant-admin` / `.../revoke-admin`：授予/撤销管理员（最后一个管理员撤销必须 `409`）。

## P6：Playback & Library（稍后再看 / 观看进度 / 继续观看）

> 以 `ops/qa/smoke.sh` 的 opt-in gates 作为合同来源。

- `PUT/DELETE /v1/me/watch-later/:videoId` + `GET /v1/me/watch-later?limit=...`
- `PUT /v1/me/watch-progress/:videoId` + `GET /v1/me/watch-progress/:videoId`
  - 完播后进度应被清理；此后 `GET` 应返回 `404`。
- `GET /v1/me/continue-watching?limit=...`

## P7：Groups（用户分组 + 公共分组）

### 用户侧（我的分组）

- 支持创建/重命名/删除分组。
- 支持向分组添加/移除视频（以“用户拥有的视频”为边界）。

### 公共侧（公开分组）

- 公开列表只展示“至少包含 1 个已发布视频”的分组。
- 对于公开分组详情：若分组没有任何已发布视频，必须返回 `404`（而不是空列表）。
- `coverThumbnailUrl` 合同：来自该分组中“第一个已发布视频”的封面（以分组成员顺序为准）。

对应门禁（实现后才启用）：
- `bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-group-cover`

## P7：分页（Cursor + BAD_CURSOR）

- 列表接口使用 cursor 分页（`nextCursor` 或等价字段）。
- **无效 cursor 必须稳定返回 400（`BAD_CURSOR`）**，不能 500。
- `limit` 需校验与裁剪策略保持一致（由门禁锁定）。

对应门禁（实现后才启用）：
- `bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-pagination`

## P7：Admin（规模化管理）

- 支持 Videos ↔ Groups 的管理视图切换、搜索、分页。
- 支持批量操作（bulk）与“发布某个分组内全部视频”（publish-all-in-group），且结果汇总应可重复/确定。

对应门禁（推荐与 `--no-admin-key` 一起跑）：
- `bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-admin`

## P7：Web 体验（UX-first）

- 统一 Home + Search：视频/分组可切换，支持无限滚动，URL 状态可复现（mode/query/cursor）。
- Groups 页与 Admin 页必须对齐 API 合同与分页/错误行为（BAD_CURSOR/401/403/404/400）。
