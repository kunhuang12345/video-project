# Vedio 使用指南（面向最终用户 / 本地运行）

本项目是本地单机可运行的视频站（P0–P7 一次性交付）。你不需要手动调用 API：所有核心流程都有 Web UI。

## 1) 启动

在仓库根目录：

```bash
cp .env.example .env
docker compose up -d --build
```

打开：
- Web：http://localhost:3000
- API：http://localhost:8080/healthz

## 2) 登录 / 登出（UI）

1. 打开 Web 首页 http://localhost:3000
2. 右上角点击 **Log in**
3. 登录页点击 **Use demo account**（会自动填充本地 demo 账号）或手动输入：
   - Email：`.env` / `.env.example` 的 `AUTH_BOOTSTRAP_EMAIL`（默认 `demo@vedio.local`）
   - Password：`.env` / `.env.example` 的 `AUTH_BOOTSTRAP_PASSWORD`（默认 `demo_password`）
4. 登录成功后，右上角会显示 **Account**（进入 Profile）
5. 登出：进入 **Account**（/profile）→ **Log out**

## 导航（关键入口）

页面顶部导航栏提供主要入口：
- Browse（首页 / 搜索 / 分组切换）
- My groups（需要登录）
- Library（需要登录）
- Admin（仅管理员登录后显示）
- Log in / Account（登录入口与个人资料）

## 3) 上传视频（需要登录）

1. 登录后打开 http://localhost:3000/upload
2. 选择一个 MP4 文件上传
3. 上传完成后会跳转到播放页（/watch/...），直接可播放（即使未发布也可播放：unlisted）

重要说明（常见误解）：
- **上传后的新视频默认不出现在首页列表**，因为首页只展示 **已发布** 的视频。
- 你仍然可以把播放页链接分享给别人观看（unlisted）。

## 4) 发布/下架/删除（管理员在 Admin UI 操作）

demo 账号默认是管理员（本地开发配置）。

1. 登录后进入 **Account**（/profile）
2. 点击 **Open Admin** → 进入 http://localhost:3000/admin
3. 在 Admin 里可以：
   - Publish：发布（发布后首页/搜索可见）
   - Unpublish：下架（从首页/搜索隐藏，但播放页仍可播放）
   - Delete：删除（播放页变 404）
   - 批量操作（bulk）与 Groups 管理（P7）

## 5) 搜索 / 分组（P7）

首页支持统一 Browse + Search：
- 在首页顶部输入框搜索（`?q=`）
- 右侧切换 `Videos` / `Groups`（`?view=videos|groups`）

我的分组（需要登录）：
- http://localhost:3000/groups
- 创建分组、在分组详情页添加/移除视频

公开分组（无需登录）：
- 首页切换到 `Groups` 会展示公开分组（仅含至少 1 个已发布视频的分组）

## 6) Profile / Avatar / Library（P45 + P6）

Profile：
- http://localhost:3000/profile
- 支持修改资料、改密码、上传头像（WebP/JPEG，PNG 会被拒绝）

Library：
- 在 Profile 里点击 **Library**
- 展示 Watch Later / Continue Watching

观看页增强（需要登录）：
- 打开播放页会自动尝试播放（如浏览器限制，会提示“Click to play”或“Playing muted”）
- 自动恢复上次进度，并每 ~10 秒自动同步进度
- 可在播放页一键加入/移除 Watch Later（用于 Library 管理）
- 可在播放页选择倍速（0.25×–2×），会记住上次选择（浏览器本地保存）

## 7) 一键验收（开发者）

最终 DONE 命令（PASS 即 P0–P7 一次性交付完成）：

```bash
bash ops/qa/acceptance.sh --p0-p7
```
