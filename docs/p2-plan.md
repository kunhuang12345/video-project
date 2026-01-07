# P2 Feature Pack（相对 P1 = P0–P7）

目标：在不改动 API/DB 合同的前提下，补齐“看起来像产品”所需的 UX/IA 体验；同时保持 `master` 的一键验收始终绿灯。

硬约束：
- `bash ops/qa/acceptance.sh --p0-p7` 必须持续 PASS（P1 不回退）。
- P2 作为“下一阶段”对外口径：**本阶段新增功能 ≥ 15（bugfix/纯样式微调不计）**。
- UX 强约束：桌面端要“利用左右空间”，避免过度居中单列（对标 YouTube）；回归时必须做 `docs/verification.md` 的 5 分钟 UX 检查。

验收口径：
- 回归门禁（必跑）：`bash ops/qa/acceptance.sh --p0-p7`
- UX 手动回归（必跑，5 分钟）：`docs/verification.md` 的 “手动 UX 回归检查” 清单
- 合入 go/no-go：以 QA 的 `--p0-p7` PASS 日志输出为准（见 `docs/verification.md` 的“流程”）

## P2 Feature Pack（≥15）

> 说明：每项都给出 AC + 可复现验证方式（命令 + 手动步骤）。若后续增加 UI 自动化，将把关键点纳入 `ops/qa/acceptance.sh` 的新 opt-in gate。
>
> 计数口径：**bugfix/纯样式微调不计**。但“信息架构/布局/交互入口变化”属于用户可感知的能力变化，默认可计入。
>
> 若用户坚持“layout/style 不算”，建议把 1–8 视为 Maintenance，并按 **9–15 + 17–24 = 15 项** 作为 “≥15 新功能包” 对外口径（其中 #16 品牌更名属于 bonus，可能被争议为 style，可不计入）。

### P2-UX（信息架构 / 版式 / 视觉系统）

1) **桌面端左侧 Sidebar 导航**
   - AC：桌面宽度下出现 Sidebar；包含 Browse / My groups / Library；当前路由高亮；移动端自动折叠。
   - 验证：手动打开 `/`、`/groups`、`/library` 逐项点击；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

2) **Header 简化 + 常驻搜索**
   - AC：Header 仅保留 Logo/Browse、Search、Upload、Account 入口；搜索框可用（Enter 触发查询；URL 可复现）。
   - 验证：手动在 `/` 输入关键词并回车，刷新后仍保持 query；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

3) **列表页更合理的宽度与栅格**
   - AC：首页/搜索列表在桌面端不再“过度居中单列”；卡片密度与间距一致；hover/focus 状态清晰。
   - 验证：手动对比桌面宽屏；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

4) **Watch 两列布局（播放器 + Up next/Related）**
   - AC：桌面端 Watch 页面为两列；右侧有 Up next rail；不遮挡播放器；移动端自动回退为单列。
   - 验证：手动打开任意 `/watch/:id`；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

5) **Admin 作为独立 Shell（/admin/*）**
   - AC：`/admin` 使用独立布局与左侧导航；提供 “Exit admin” 返回用户侧；非 admin 不可见入口且 403/重定向行为稳定。
   - 验证：用 demo admin 登录访问 `/admin`；用非 admin 账号验证不可访问；再跑 `bash ops/qa/acceptance.sh --no-up --no-admin-key`。

6) **统一组件规范（按钮/输入框/选择器/对话框）**
   - AC：按钮与输入框在全站一致（primary/secondary/ghost）；focus ring 可见且可访问；disabled 状态清晰。
   - 验证：手动在 `/login`、`/upload`、`/admin` 检查交互态；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

7) **统一 Empty/Loading/Error 状态**
   - AC：空列表/加载中/错误页面有一致的文案与样式；不出现“闪烁/反复请求风暴”；Console 无 error。
   - 验证：按 `docs/verification.md` 的 UX 回归清单；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

8) **关键动作 Toast 反馈**
   - AC：上传完成、加入/移除分组、保存资料、Admin 批量操作均有成功/失败 toast；失败信息可理解且不吞错。
   - 验证：手动走一遍“登录→上传→加入分组→播放→Admin 操作”；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P2-Groups（创作者/分组体验增强，基于现有 P7 合同）

9) **上传完成页：Copy link / Add to group / View video**
   - AC：上传完成后出现三个 CTA；Copy link 为当前视频 watch 链接；Add to group 打开分组选择；View video 跳转 `/watch/:id`。
   - 验证：手动上传 MP4；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

10) **Upload 页：Add to group + Inline Create group**
   - AC：无分组时可直接创建；创建后可立即选择；成功/失败有 toast；不会造成页面闪烁或重复请求循环。
   - 验证：手动上传并创建分组；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

11) **Recent uploads（最近 5 个上传记录）**
   - AC：在 `/upload` 或 `/profile` 展示 **device-local 最近 5 个上传**（title + watch link）；超过 5 个自动淘汰最旧；不影响服务端合同。
   - 验证：手动连续上传 2–3 次；刷新页面仍可见；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

12) **Watch：加入/移除分组（多选）**
   - AC：在 `/watch/:id`（仅当登录且为该视频 owner）可多选分组；保存后立即生效；toast 反馈；不会触发反复 refetch/请求风暴。
   - 实现提示（避免 N+1）：新增一个**纯增量** API（不改 DB schema）用于反查该视频所属分组，供 UI 初始化多选状态：
     - `GET /v1/me/videos/:videoId/groups` → `200 { items: [{groupId,name}] }`
       - `401`：未登录；`404`：video 不存在；`403`：非 owner（可选：admin override）
       - 无分组返回 `200 {items:[]}`；顺序不做要求（UI 自行排序）
     - （计划）增加 P2 opt-in 门禁：`bash ops/qa/acceptance.sh --p2-watch-groups`（smoke env：`EXPECT_P2_WATCH_VIDEO_GROUPS=1`），覆盖：
       - 创建 2 个分组并将同一视频加入两者，断言 endpoint 返回两条 `{groupId,name}`
       - 负例：无 auth 调用返回 `401`
   - 验证：手动创建多个分组并在 watch 中多选；按 `docs/verification.md` 检查无请求风暴；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

13) **Watch：分组徽标（In groups: …）**
   - AC：登录且为 owner 时展示“所属分组”徽标（来自上面反查 endpoint，避免前端穷举探测）；点击可进入对应 group；未登录或非 owner 不展示。
   - 验证：手动添加分组后打开 watch；按 `docs/verification.md` 检查无请求风暴；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

14) **Group-context Up next rail**
   - AC：从某个 group 进入 watch 时，右侧 Up next 优先展示该 group 内视频；否则回退到通用 Up next。
   - 验证：手动从 group 页面点击视频进入 watch；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

15) **Group 页面：Play all + 单视频快捷操作**
   - AC：公开 group 支持 Play all（从第一个已发布视频开始）；group 内视频支持 Copy watch link + Remove（无需全量刷新；toast）。
   - 验证：手动创建 group 并加入多个已发布视频；验证 Play all 与快捷操作；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P2-Player / Account / Brand（web-only，尽量不改 API/DB 合同）

16) **Brand refresh：替换 “Vedio/Video” 文案 + favicon/icon + 页面标题**
   - AC：Header wordmark、favicon、`<title>`/metadata 统一为新品牌名（推荐：ReelNook，见 `.codex/skills/ai-team-workflow/share/design/prod-p8-brand.md`）；不改 URL，不影响验收脚本。
   - 计数备注：如需严格排除“品牌/视觉更名”，将此项视为 bonus（不计入 15）。
   - 验证：手动打开 `/`、`/watch/:id`、`/upload`、`/admin` 检查标题与 favicon；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

17) **Account 入口升级为菜单（不新增 TopNav “Log out”）**
   - AC：Header Account icon 点击打开菜单：
     - Logged out：`Log in` / `Register`；
     - Logged in：`Account (Profile)` / `Library` /（admin 才显示）`Admin` / `Log out`；
     - 作为唯一的 auth 入口（保持 D3：TopNav 不出现并列的 “Log out”）；保持 `?next=` 重定向逻辑不变（上传/访问受限页时可回跳）。
   - 验证：手动验证 logged-out / logged-in / admin 三种状态；再跑 `bash ops/qa/acceptance.sh --no-up --no-admin-key`。

18) **Watch 键盘快捷键 + “?” 帮助面板**
   - AC：在 `/watch/:id` 支持常见快捷键：
     - `Space`/`k` 播放暂停，`m` 静音，`f` 全屏，左右方向键快进/快退（10s）；
     - `?` 打开快捷键说明（可关闭；支持 `ESC` 关闭；不遮挡播放器核心内容；输入框聚焦时不劫持快捷键）。
   - 验证：手动打开 `/watch/:id` 测试快捷键与帮助面板；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

19) **Watch “Theatre mode” 切换（更像 YouTube 的沉浸观看）**
   - AC：桌面端可切换 theatre mode（播放器区域更宽、右侧 rail 仍可用或折叠）；移动端不显示该开关；状态可本地记忆（localStorage）。
   - 验证：手动在桌面切换并刷新确认记忆；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

20) **Share：Copy link（支持带时间戳）**
   - AC：`/watch/:id` 提供 Share/Copy link 动作：
     - 默认复制当前 watch 链接；
     - 可选 “Copy at current time” 复制带 `t=` query 的链接（不需要后端支持）。
   - 验证：手动复制并粘贴到新标签页能跳转；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P2-Groups UX（分享 / 快捷操作；web-only）

21) **My groups：分组卡片快捷菜单（Copy link / Rename / Delete）**
   - AC：在 `/groups` 的分组卡片上提供快捷菜单：
     - `Copy link` 复制该分组链接；
     - `Rename` 在卡片上直接改名（或弹出对话框）；
     - `Delete` 需要二次确认；成功后列表即时更新；均有 toast。
   - 验证：手动在 `/groups` 创建/重命名/删除；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

22) **Group 页：Copy group link + Open public view**
   - AC：在 `/groups/:id`：
     - 始终提供 `Copy group link`（复制当前 group URL）；
     - 若该 group 存在 published videos，则提供 `Open public view`（打开公开视角）；实现建议使用 query param（例如 `?public=1`）强制隐藏 owner/manage 区域，即使已登录也能验证公开视角；若无 published，则该入口不可用/不展示（避免 404 迷惑）。
   - 验证：手动进入任意 `/groups/:id`，分别验证有/无 published 的两种状态，以及 `?public=1` 的公开视角；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

### P2-Player（补足“非布局类”新功能；web-only）

23) **Picture-in-Picture（PiP）按钮**
   - AC：在 `/watch/:id` 为支持 PiP 的浏览器提供 PiP 开关；不支持时隐藏/禁用或给出明确提示；进入/退出 PiP 不影响进度同步与 Up next 行为。
   - 验证：手动在支持 PiP 的浏览器触发 PiP；退出后播放与进度仍正常；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

24) **全局搜索快捷键（YouTube-like）**
   - AC：在任意页面：
     - 按 `/` 或 `Ctrl+K` 聚焦到 Header 搜索框；
     - `Esc` 关闭搜索建议/弹层并取消聚焦（不影响表单输入框的正常按键）。
   - 验证：手动在 `/`、`/watch/:id`、`/groups` 测试快捷键；再跑 `bash ops/qa/acceptance.sh --p0-p7`。

## 交付策略（避免“大爆炸”）

- 开发实现可以并行分支推进（避免互相阻塞），但**对 master 的合入/上线必须按“整包”一次性集成**：先把 P2 的全部功能汇总到短期集成分支（例如 `release/p2`），再由 QA **一次性**跑全量回归后合入 master。
- QA 全量回归（合入 go/no-go）必须包含：
  1) `bash ops/qa/acceptance.sh --p0-p7` PASS（如涉及本 phase 的 opt-in gate，也必须 PASS）
  2) `docs/verification.md` 的 UX 回归清单 PASS（在 QA report-up 中记录）
- Dev 只做快速自检（lint/build/单点验证）以避免明显坏提交；不重复跑全量验收。
