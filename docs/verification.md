# ReelNook 验证/验收（P0–P7 一次性交付）

用户不需要阅读内部设计文档；以 `master` + `ops/qa/acceptance.sh` 的验收结果为准。

范围合同（P0–P7 一次性交付）：`docs/contract.md`。

## 一句话结论

- **权威验收入口**：`bash ops/qa/acceptance.sh`
- **合入 master 的门禁（always-on）**：
  - `bash ops/qa/acceptance.sh --no-up`
  - `bash ops/qa/acceptance.sh --no-up --no-admin-key`
- **Phase 7 门禁（已实现，合入门禁已升级为 always-on；始终配合 `--no-admin-key`）**：
  - `bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-group-cover`
  - `bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-pagination`
  - `bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-admin`

## 手动 UX 回归检查（建议：每个合入候选做一次）

`ops/qa/acceptance.sh` 主要覆盖 API 合同 + smoke；对 web-only / UX 改动，建议额外做一次 5 分钟手动回归，并在 QA report-up 中注明结果：

- **桌面宽屏布局（强约束；P2/P3+ 必须满足）**：浏览器宽度 ≥ 1280（建议 1440/1920），页面不应是“居中窄单列 + 两侧大量留白”。
  - App shell：左侧应有常驻侧边导航（Browse videos / Browse groups / My groups / Library；Admin 以同一 shell 承载）。
  - Browse（/）：视频/分组列表应使用宽屏空间（多列网格/更宽列表）；不应被限制在 ~800px 的窄列里。
  - Watch（/watch/:id）：应为两列布局（主播放器/信息在左，更多内容/侧栏在右；大屏下不应退化为单列）。
  - Admin（/admin）：应为 app-shell（侧栏 + 内容区），不要单页“居中窄列”。
- **请求风暴 / 反复刷新**：打开页面后静置 10s，DevTools Network 不应出现同一路径反复 GET 循环（除非明确设计为轮询）。
  - `/groups/<groupId>`（owner 视角）：不应出现详情/列表反复 GET 循环或页面闪烁。
  - `/watch/<videoId>`：不应出现进度/详情/列表请求无止境循环。
  - `/admin?mode=videos|groups`：切换不应 404，不应反复重载/刷请求。
- **导航不 404**：主要入口（Browse / Groups / Library / Upload / Admin）点击不应 404；`/login` 返回 200。
- **文案语言一致**：UI 文案保持英文一致（避免中英文混用）。
- **Console**：0 error（warning 可接受但需记录）。
- **基本交互**：hover/focus/disabled 状态可见；键盘 Tab 可遍历主要按钮/输入框。

## 一键跑 P0–P7（推荐）

当你只想“一条命令跑完 P0–P7 Done 门禁”时：

```bash
bash ops/qa/acceptance.sh --p0-p7
bash ops/qa/acceptance.sh --p1 # --p0-p7 的别名
# 或（栈已在跑）
bash ops/qa/acceptance.sh --no-up --p0-p7
```

## P0–P7 一次性交付（最终验收命令，PASS 即 DONE）

最终验收命令：

```bash
bash ops/qa/acceptance.sh --p0-p7
```

说明：`--p0-p7` 等价于开启严格模式（`--no-admin-key`）并启用 P3/P45/P6/P7 的 opt-in 验证（包含 `--thumbnails`、P45 注册/资料/改密/头像/admin-users、P6 library、P7 group-cover+pagination、P7 admin publish-all-in-group + bulk ops）。

## 本地运行（推荐）

1) 准备环境文件：

```bash
cp .env.example .env
```

2) 端到端验收（会自行 `docker compose up -d --build`）：

```bash
bash ops/qa/acceptance.sh
```

3) 如果栈已经在跑（更快）：

```bash
bash ops/qa/acceptance.sh --no-up
```

4) 严格模式（Bearer-only admin；禁用 `x-admin-key` 兜底）：

```bash
bash ops/qa/acceptance.sh --no-admin-key
# 或（栈已在跑）
bash ops/qa/acceptance.sh --no-up --no-admin-key
```

## Nginx（edge）版本更新（每迭代）

用户要求：每迭代一版本更新 nginx 最新 master 代码。

实现方式：`compose.yaml` 的 `nginx` 服务使用滚动标签 `nginx:mainline-alpine`（compose profile：`edge`），避免每次手动 bump 版本号。

注意：滚动标签不会自动 `pull`；每次迭代（或需要更新时）请执行：

```bash
docker compose pull nginx
# 或（只拉 edge profile）
docker compose --profile edge pull nginx
```

验收说明：
- 默认 `ops/qa/acceptance.sh` 不启用 `edge` profile（主要覆盖 API 合同 + smoke）。
- 如需验证 nginx edge 通路（预签名 URL 经 nginx 路由等），可运行：`bash ops/qa/edge-upload.sh`。

## Web 登录/登出（不需要手动调用 API）

启动后打开 http://localhost:3000：

1) 点击右上角 **Log in**（如果看不到 Log in，请先更新到最新 `master` 并重建 web：`docker compose up -d --build web`）
2) 使用 demo 账号（默认来自 `.env` / `.env.example` 的 bootstrap 配置）：
   - Email：`AUTH_BOOTSTRAP_EMAIL`（默认 `demo@vedio.local`）
   - Password：`AUTH_BOOTSTRAP_PASSWORD`（默认 `demo_password`）
   - 或者在登录页点 **Use demo account** 自动填充默认值
3) 登录后可以直接打开 http://localhost:3000/upload 上传 MP4（上传需要登录）
4) 退出登录：进入 **Account**（/profile）后点击 Log out

可直接访问的页面 URL：
- 登录页： http://localhost:3000/login
- 注册页（邀请码注册）： http://localhost:3000/register
- 账号/资料页： http://localhost:3000/profile

## 导航（用户入口）

Web 顶部导航栏包含主要入口：Browse / My groups / Library /（Admin 仅管理员可见）/ Log in 或 Account。

（可选）邀请码注册：
- 先用 demo admin 登录，打开 http://localhost:3000/admin 生成邀请码，然后打开 http://localhost:3000/register 注册新账号。

### 严格模式需要的凭据

严格模式会使用 bearer admin 进行管理操作，支持三种方式（任选其一）：
- `.env` 里设置 `ADMIN_LOGIN_EMAIL` + `ADMIN_LOGIN_PASSWORD`（推荐，本地可复用 bootstrap 账号）
- `.env` 里设置 `ADMIN_BEARER_TOKEN`
- `.env` 里启用并提供 `AUTH_BOOTSTRAP_EMAIL` / `AUTH_BOOTSTRAP_PASSWORD`，且 `AUTH_BOOTSTRAP_IS_ADMIN=true`（会被 smoke 尝试作为 admin 登录）

## 端口冲突/多工作区并行（可复现）

使用 `--env-file` + `--project-name` 跑隔离环境（示例）：

```bash
tmp_env=/tmp/vedio_verify.env
cp .env.example "$tmp_env"
# 自行编辑端口；MINIO_API_CORS_ALLOW_ORIGIN 需包含浏览器 Origin（可用逗号分隔多个；或 dev-only 用 `*`）。

bash ops/qa/acceptance.sh --env-file "$tmp_env" --project-name vedio-verify
docker compose --env-file "$tmp_env" --project-name vedio-verify down -v --remove-orphans
```

## Phase 7 门禁（实现后启用）

- `--p7-group-cover`：验证 public groups 列表中 `coverThumbnailUrl` 合同（以及 “空组不出现在 public 列表” 等规则）。
- `--p7-pagination`：验证 cursor/limit 规则（含 `BAD_CURSOR` 必须稳定 400、不允许 500；limit 规则等）。

这些门禁应当**只在对应 API/UI 落地后**开启；否则会以“缺少接口/缺少能力”的方式失败（这属于预期）。

## 每 Phase（>=15 新功能）验证矩阵（流程）

用户要求：每个 Phase（P2/P3/…）必须交付 **>=15 个新增“用户可感知”功能**（bugfix / 纯样式不计入）。

建议流程：用“功能 → 验证方式”的矩阵管理，并在每次合入候选时更新与回归：`docs/verification-matrix.md`。
