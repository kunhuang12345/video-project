# P4 Web UX Plan — Invite Registration + Profile + Admin Invites

> Note: this is a **historical draft** from an older phase naming. For the current post-P1 phase packs (P2/P3/P4/…), use:
> - `docs/p2-plan.md`
> - `docs/p3-plan.md`
> - `docs/p4-plan.md`
> - `docs/p5-plan.md`

Status: draft plan (web-only). Kept separate from active P3.

## Constraints / Assumptions
- Auth remains **bearer-token sessions** (`Authorization: Bearer <token>`). No cookies / `Set-Cookie` / `AUTH_COOKIE_*`.
- Registration is **invite-code only**, with **expiry** and **max uses**.
- Admins use separate admin page (admin accounts + role gating).
- Avatar upload includes **client-side auto-compress** before upload.
- Theme + interaction standards reuse P3 tokens/hover/focus system.

## Information Architecture (YouTube-like, multi-page)

### Public / Auth
- `/register?invite=...&next=...` — invite-only registration
- `/login?next=...` — existing login

### Profile Area
- `/me` — overview / account summary
- `/me/profile` — channel/profile identity
- `/me/security` — password change + session revocation
- `/me/avatar` (optional) — avatar upload/change/remove (can be folded into `/me/profile`)

### Admin Area
- `/admin` — existing admin dashboard
- `/admin/invites` — invite-code management (admin-only)

## Navigation / Entry Points
- Header right: account avatar menu when logged in
  - My profile (`/me`)
  - Channel (`/me/profile`)
  - Security (`/me/security`)
  - Logout
  - Admin (only if admin role)
- When logged out: show Login; show Register only if user has invite (explicit entry or landing link).

## Page Plans (UX + validation)

### `/register` (invite-only)
Form fields:
- Email
- Password + confirm
- Invite code (required; prefill from `?invite=`)

Validation:
- Email format
- Password min length + basic strength
- Confirm matches
- Invite code required

Errors:
- Generic “Invite invalid/expired” (avoid leaking details).
- If invite missing, show “Registration is invite-only” with prompt to enter code.

Success:
- Store bearer token.
- Redirect to `next` or `/me`.

### `/me` (Overview)
- Avatar + email + role + quick links
- Recent activity summary (optional, later)

### `/me/profile`
- Display name
- Handle (`@name`, unique)
- Bio (char count)
- Links (add/remove rows; URL validation)
- Save button: disabled until changes valid; loading state on save; success toast/banner

### `/me/security`
- Change password (current/new/confirm)
- “Log out all sessions” (server revocation)
- On auth failure: clear token + redirect to `/login?next=/me/security`

### `/me/avatar` (or section in `/me/profile`)
- Current avatar preview + remove action
- Upload: PNG/JPEG/WebP; size cap (e.g. 2–5MB pre-compress)
- Auto-compress client-side (Canvas/Web Worker); show “compressing...” state
- Upload flow: request presigned URL → PUT → complete → refresh profile
- Progress bar + error state + retry

### `/admin/invites`
List columns:
- Code
- Created by
- Expires at
- Max uses / Remaining
- Status (active/expired/exhausted/revoked)

Actions:
- Create invite (modal or inline form): expiry + max uses (defaults)
- Copy code
- Revoke / extend expiry
- Filters: active / expired / exhausted

Admin-only gate:
- If not admin, show “Unauthorized” state + link back home.

## Interaction / Theme Standards (reuse P3)
- All clickables: `cursor-pointer`, visible hover delta, consistent `focus-visible` ring.
- Disabled: `cursor-not-allowed`, readable, **no hover delta**.
- Errors/success states use shared Alert styles.
- Use semantic tokens from P3 (`background/surface/border/muted/accent/danger/ring`).

## Thumbnail / Media
- Cards (Home/Search/Admin): use existing `VideoCover` placeholder if no thumbnail.
- Watch page remains `<video>` player; optional poster use if available (defer).

## Scope Split

### P4 Core
- Invite-only registration (`/register`) with expiry/max-uses copy + validation
- Profile area (`/me`, `/me/profile`, `/me/security`)
- Avatar upload with client-side compression
- Admin invite management (`/admin/invites`)
- Nav updates (account menu + admin entry)
- P3 interaction standards reused

### Later (P4+ / Backlog)
- Remove 200MB upload cap (requires backend + storage policy changes)
- Bulk multi-select ops (admin list + batch endpoints)
- Groups UI (create/select on upload, move, group cover, search toggle)
- Manual avatar cropping / advanced editor

## Verification (manual)
1) Register with invite: `/register?invite=CODE&next=/me` → token stored → redirect `/me`.
2) Invalid/expired invite → friendly error; no open signup.
3) Profile save: edit display name → Save enabled → success feedback.
4) Security: change password; “Log out all sessions” invalidates token.
5) Avatar: upload image → compress → upload → preview updates; remove works.
6) Admin invites: create invite with expiry/max uses; copy; revoke; list reflects status.
