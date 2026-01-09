# ReelNook User Guide (local, UI-first)

This repo ships a local-only “YouTube-like” MVP (P0–P7). You do not need to call APIs manually: the core flows are in the Web UI.

## 1) Start the stack

From repo root:

```bash
cp .env.example .env
docker compose up -d --build
```

Open:
- Web: http://localhost:3000
- API health: http://localhost:8080/healthz

Optional (edge proxy profile):

```bash
docker compose --profile edge up -d --build
```

Open via nginx (default local bind):
- http://localhost:80

Note:
- The `edge` nginx image uses a rolling tag (`nginx:mainline-alpine`). If you want the latest nginx, run `docker compose pull nginx` before `up`.

If the UI looks stale after updating `master`, rebuild the web container:

```bash
docker compose up -d --build web
```

## 2) Log in / Log out (UI)

1. Open http://localhost:3000
2. Click the **Account** icon (top-right). If you’re logged out, you’ll land on `/login`.
3. On `/login`, click **Use demo account** (auto-fills), or enter credentials from `.env` / `.env.example`:
   - Email: `AUTH_BOOTSTRAP_EMAIL` (default: `demo@vedio.local`)
   - Password: `AUTH_BOOTSTRAP_PASSWORD` (default: `demo_password`)
4. After login, the Account icon takes you to `/profile`.
5. Log out: open `/profile` → click **Log out**.

## Navigation (key entrypoints)

- Desktop: use the left sidebar.
- Mobile: open the menu (top-left).
- Top-right icons: Upload + Account.

Direct URLs:
- Log in: http://localhost:3000/login
- Register (invite-only): http://localhost:3000/register
- Account/Profile: http://localhost:3000/profile

## 3) Upload a video (login required)

1. Log in, then open http://localhost:3000/upload
2. Choose a video file and upload (MP4 recommended for best browser compatibility)
3. After completion, you’ll be redirected to `/watch/<videoId>` and playback should work

Important note:
- New uploads are **unlisted by default** and won’t show on Browse/Search until an admin publishes them.
- You can still share the direct watch URL while unlisted.
- Client-side max upload size is configurable via `NEXT_PUBLIC_VIDEO_UPLOAD_MAX_BYTES` (default: 2GB).

Edge upload (nginx-only environments):
- Set `S3_PUBLIC_ENDPOINT` to your public nginx base URL (for local edge: `http://localhost:80`).
- Start with `docker compose --profile edge up -d --build` and use the nginx URL to access the UI.

## 4) Publish / Unpublish / Delete (Admin UI)

The demo bootstrap account is an admin in local dev by default.

1. Log in and open http://localhost:3000/admin
2. In Admin you can:
   - Publish (becomes visible on Browse/Search)
   - Unpublish (hidden from Browse/Search, still watchable via direct link)
   - Delete (watch page becomes 404)
   - Manage groups and bulk operations (P7)

## 5) Search / Groups (P7)

Browse + Search is unified on `/`:
- Use the header search (`?q=`)
- Switch `Videos` / `Groups` (`?view=videos|groups`)

My groups (login required):
- http://localhost:3000/groups
- Create groups, then add/remove videos inside the group detail page

Public groups (no login required):
- In Browse, switch to `Groups` to see public groups (published-only)

## 6) Profile / Avatar / Library (P45 + P6)

Profile:
- http://localhost:3000/profile
- Edit profile, change password, upload avatar (WebP/JPEG; PNG is rejected)

Library:
- Use the sidebar entry (login required)
- Shows Watch Later + Continue Watching

Watch page enhancements (login required for personalization):
- Autoplay fallback (may show “Click to play” or “Playing muted” depending on browser policy)
- Resume + progress sync (saves periodically and on pause/background)
- Watch Later toggle (feeds Library)
- Playback speed selector (stored in browser)
- Up next overlay at the end (autoplay-next toggle + countdown)
- Captions (CC): if captions are uploaded for the video, a **CC** toggle and language selector appear and the last choice is stored on this device
- Chapter markers: if the description contains timestamp lines (e.g. `00:00 Intro`), chapter markers appear on the timeline and the Chapters list becomes clickable
- Seek preview thumbnails: if storyboard assets are available, hovering/scrubbing the timeline shows a thumbnail preview (otherwise it falls back to time-only tooltip)
- Next/Previous buttons: navigate within the active context (Queue first, then Group context when `?groupId=` is present)

Keyboard navigation on Watch:
- When the player is focused: `Space`/`Enter` toggles play/pause; `←/→` seeks; `↑/↓` adjusts volume
- For the full list, open the player **Settings** (gear) → **Keyboard shortcuts**

## Keyboard shortcuts (Watch player)

When the player is focused (and no modal is open):
- `?`: show shortcuts help
- `K`: play / pause
- `J` / `L`: seek -10s / +10s
- `0`–`9`: jump to 0%–90% of the video
- `Shift`+`<` / `Shift`+`>`: speed down / up
- `M`: mute / unmute
- `F`: fullscreen

## 7) One-shot acceptance (for developers)

Final DONE gate (PASS = P0–P7 delivered):

```bash
bash ops/qa/acceptance.sh --p0-p7
bash ops/qa/acceptance.sh --p1 # --p0-p7 alias
```
