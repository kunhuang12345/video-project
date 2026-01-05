# Vedio 验证/验收（P0–P7 一次性交付）

用户不需要阅读内部设计文档；以 `master` + `ops/qa/acceptance.sh` 的验收结果为准。

范围合同（P0–P7 一次性交付）：`docs/contract.md`。

## 一句话结论

- **权威验收入口**：`bash ops/qa/acceptance.sh`
- **合入 master 的门禁（always-on）**：
  - `bash ops/qa/acceptance.sh --no-up`
  - `bash ops/qa/acceptance.sh --no-up --no-admin-key`
- **Phase 7 分阶段门禁（实现后再开启；始终配合 `--no-admin-key`）**：
  - `bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-group-cover`
  - `bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-pagination`

## 一键跑 P0–P7（推荐）

当你只想“一条命令跑完 P0–P7 Done 门禁”时：

```bash
bash ops/qa/acceptance.sh --p0-p7
# 或（栈已在跑）
bash ops/qa/acceptance.sh --no-up --p0-p7
```

## P0–P7 一次性交付（最终 DONE 命令）

当我们宣告“一次性做完（P0–P7）”时，以这个命令的 PASS 作为最终验收：

```bash
bash ops/qa/acceptance.sh --p0-p7
```

说明：`--p0-p7` 等价于开启严格模式（`--no-admin-key`）并启用 P3/P45/P6/P7 的 opt-in 验证（包含 `--thumbnails`、P45 注册/资料/改密/头像/admin-users、P6 library、P7 group-cover+pagination）。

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
# 自行编辑端口/MINIO_API_CORS_ALLOW_ORIGIN（需匹配 WEB_PORT）

bash ops/qa/acceptance.sh --env-file "$tmp_env" --project-name vedio-verify
docker compose --env-file "$tmp_env" --project-name vedio-verify down -v --remove-orphans
```

## Phase 7 门禁（实现后启用）

- `--p7-group-cover`：验证 public groups 列表中 `coverThumbnailUrl` 合同（以及 “空组不出现在 public 列表” 等规则）。
- `--p7-pagination`：验证 cursor/limit 规则（含 `BAD_CURSOR` 必须稳定 400、不允许 500；limit 规则等）。

这些门禁应当**只在对应 API/UI 落地后**开启；否则会以“缺少接口/缺少能力”的方式失败（这属于预期）。
