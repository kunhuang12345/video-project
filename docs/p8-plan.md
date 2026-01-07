# P8 UX Roadmap (YouTube-inspired, no user questions)

This is a UX/product roadmap to address “it feels unfinished” feedback while staying self-driven (no user clarification).

## Status (user directive)

Updated directive (via Liaison):
- No freeze: **keep shipping** (after P2 continue P3/P4/P5…).
- Each phase (P2/P3/…) must ship **≥15 new user-visible features** (bugfix / pure style excluded).
- Strong UX constraint: desktop must **use side space** (avoid overly centered single-column); benchmark YouTube.
- Do not ask the user design questions; decide internally and document.

**Constraints**
- Keep `master` green: `bash ops/qa/acceptance.sh --p0-p7` must continue to PASS.
- Prefer web-only changes unless a small additive API is clearly justified and verifiable.
- Keep auth model: bearer token sessions; no cookies / `Set-Cookie`.
- Keep Product D3 spirit: no standalone top-nav “Log out” peer item; logout lives in Account/Profile menu.

## What’s already shipped (P0–P7)
- Dedicated pages exist: `/login`, `/register` (invite-only), `/profile` (Account + Log out).
- P8 shell is in progress on `master`: header search + left sidebar + decluttered auth entrypoint (Account icon; no prominent “Log in” text).
- Watch page is “YouTube-like” on behavior: autoplay fallback, resume, progress sync, Watch Later toggle.
- Admin capabilities exist and are gated (admin-only navigation + `/admin`).

## P8 goals (user-facing)
1) **More lively UI**: modern palette, contrast, typography rhythm, spacing, hover/focus/disabled states, and less “raw HTML” feel.
2) **Less crowded IA**: reduce header clutter; avoid stuffing “Log in” into primary navigation.
3) **Use the screen better**: less overly-centered single-column pages; better use of side space on desktop.
4) **Split admin vs user experience**: admin UI becomes a distinct “app” area with its own nav and layout.

## Proposed UX changes (web-only)

### P8.1 Information architecture + navigation
- **Header becomes minimal**: Logo/Browse, Search, Upload, User menu (Account icon → `/login` when logged out, `/profile` when logged in).
- **Primary sections move to a left sidebar on desktop**: Browse, My groups, Library (collapsed on mobile).
- **Admin becomes a separate shell** under `/admin/*` with its own left nav and “Exit admin” link back to Browse.

### P8.2 Layout upgrades (less “wasted sides”)
- Introduce responsive page shells:
  - List pages: max-width wider than today (e.g. `max-w-6xl` / `max-w-7xl`) with consistent gutters.
  - Watch page: two-column desktop layout (player + meta on left; Up next/related on right).
  - Admin: full-height app layout with sticky nav.

### P8.3 Visual system + component polish
- Establish a small design system (tokens already exist):
  - Buttons (primary/secondary/ghost), inputs, selects, badges, pills, cards, dialogs, toasts.
  - Consistent focus rings and accessible contrast.
- Standardize empty/loading/error states:
  - Inline “why you’re seeing this” copy (unlisted vs published, login-required).
  - Toasts for success/failure on key actions (upload complete, watch-later toggled, profile saved).

### P8.4 Auth UX tweaks (still dedicated pages)
- Keep `/login` and `/register` as dedicated pages.
- Remove prominent header “Log in” text button; keep a single Account icon/menu entrypoint (logged out → `/login?next=...`, logged in → `/profile`).
- Ensure redirects are smooth: `?next=` preserved for flows like Upload/Watch.

## Milestones / ETA (best-effort)
- **P8.1 (IA + shells)**: 1–2 days (web-only) + 0.5 day QA manual spot-check.
- **P8.2 (watch two-column + list widths)**: 1 day + 0.5 day QA spot-check.
- **P8.3 (components + toasts/empties)**: 2–3 days incremental; implemented in parallel branches and staged onto a short-lived integration branch (e.g. `release/p8`).
- Total: ~4–6 working days for a meaningful “product-grade” uplift, delivered as one integrated pack per phase.

## Verification
- Per user process: stage changes onto an integration branch (e.g. `release/p8`), then run **one** final QA go/no-go:
  - `bash ops/qa/acceptance.sh --p0-p7` (+ any phase opt-in gates)
  - `docs/verification.md` manual UX checklist (wide desktop layout, no request storms, nav OK)
- Only after QA PASS logs, merge integration branch → `master`.

## Roadmap (feature packs)

Per-phase feature packs (with AC + verification hooks) live in:
- P2: `docs/p2-plan.md`
- P3: `docs/p3-plan.md`
- P4: `docs/p4-plan.md`
- P5: `docs/p5-plan.md`

Supporting internal product notes (not authoritative for gates):
- `.codex/skills/ai-team-workflow/share/design/prod-p8-ux-ia-20260106-2230.md`
- `.codex/skills/ai-team-workflow/share/design/prod-p8-creator-groups-pack.md`
- `.codex/skills/ai-team-workflow/share/design/prod-p8-iter15-plus.md`
