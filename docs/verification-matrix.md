# Vedio 每 Phase 功能→验证矩阵（>=15 新功能/Phase）

用户约束：
- 不再 Freeze；P2 之后继续 P3/P4/P5…
- **每个 Phase 必须交付 >=15 个新增“用户可感知”功能**（bugfix / 纯样式不计入）
- 产品自驱（对标 YouTube）；不要向用户追问澄清
- 桌面宽屏要用侧边空间：侧栏导航 + 更宽的网格；Watch 两列；Admin 为 app-shell

目的：
- 把每个 Phase 的“新增功能”落到可执行的验收动作上（自动 gate 或明确的手动步骤）
- 让 Ops/QA 在跑 `ops/qa/acceptance.sh` 之外，也能对 UX 约束给出明确 PASS/FAIL

## 如何使用（最小流程）

1) Prod/PM 列出本 Phase 的 >=15 个“用户可感知”功能（每条一句话，必须可在 UI 中感知）。
2) QA 为每条功能选择验证方式：
   - 自动 gate：写入 `ops/qa/acceptance.sh` flag + `ops/qa/smoke.sh` EXPECT_* 检查（适合 API 合同/稳定行为）
   - 手动检查：写出“步骤 + 期望 + PASS/FAIL 标准”（适合布局/交互/视觉）
3) 合入候选时，至少执行：
   - `bash ops/qa/acceptance.sh --no-up`
   - `bash ops/qa/acceptance.sh --no-up --no-admin-key`
   - 本 Phase 相关的 `--pX-*` opt-in gates
   - 本 Phase 相关的手动 UX 检查项（并在 QA report-up 中注明 PASS/FAIL）

## 矩阵模板（复制一份用于新 Phase）

### Phase: P2

| # | 新功能（用户可感知） | 验证类型 | 自动 gate（命令/ENV） | 手动步骤（简版） | PASS 标准 |
|---|----------------------|----------|------------------------|------------------|-----------|
| 1 | 桌面宽屏布局：侧栏 + 宽网格 + Watch 两列 | 手动 UX | — | 见 `docs/verification.md` “桌面宽屏布局（强约束）” | 1440/1920 宽屏下不为居中窄单列；侧栏存在；Watch 为两列 |
| 2 | Watch：视频所属分组可查询（避免 N+1） | 自动（API gate） | `bash ops/qa/acceptance.sh --p2-watch-groups` → `EXPECT_P2_WATCH_VIDEO_GROUPS=1` | — | `GET /v1/me/videos/:videoId/groups` 200 且 items 包含 `{groupId,name}` |
| … | …（直到 >=15） | — | — | — | — |

### Phase: P3

| # | 新功能（用户可感知） | 验证类型 | 自动 gate（命令/ENV） | 手动步骤（简版） | PASS 标准 |
|---|----------------------|----------|------------------------|------------------|-----------|
| 1 | … | … | … | … | … |

（后续 Phase 继续追加）

## 备注：Playwright（可选）

布局/交互类的强约束（侧栏、宽网格、Watch 两列）更适合用浏览器自动化做 smoke（Playwright）：
- 作为 opt-in runner（不影响默认 `ops/qa/smoke.sh`）
- 只做少量稳定断言（“侧栏可见”“Watch 大屏为 grid 两列”），避免过多像素级断言导致 flaky

