# Vedio 合同（P0–P7 一次性交付）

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

（后续门禁会在实现后补齐为 `acceptance.sh` 的 opt-in flag。）

## P7：Web 体验（UX-first）

- 统一 Home + Search：视频/分组可切换，支持无限滚动，URL 状态可复现（mode/query/cursor）。
- Groups 页与 Admin 页必须对齐 API 合同与分页/错误行为（BAD_CURSOR/401/403/404/400）。

