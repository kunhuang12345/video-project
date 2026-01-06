# P8 UX Replan (YouTube-inspired, no user input)

This is a UX/product replan to address “it feels unfinished” feedback without asking the user for design input.

**Constraints**
- Keep `master` green: `bash ops/qa/acceptance.sh --p0-p7` must continue to PASS.
- No breaking API/DB changes required for P8; prioritize web-only changes.
- Product D3 stays: no standalone “Log out” in the top nav; logout remains in Account/Profile.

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
- **P8.3 (components + toasts/empties)**: 2–3 days incremental; keep acceptance green on each merge.
- Total: ~4–6 working days for a meaningful “product-grade” uplift, delivered as small PRs.

## Verification
- Always run `bash ops/qa/acceptance.sh --p0-p7` on merge candidates.
- Manual UX smoke (browser): login → upload → watch → publish in admin → browse/search → watch resume → library.
