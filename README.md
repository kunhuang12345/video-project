# Video — Verification (P0–P7)

Local-only “YouTube-like” stack with a single acceptance entrypoint; merges to `master` are gated by acceptance PASS.

## Quick start

From repo root:

```bash
cp .env.example .env
docker compose up -d --build
```

Then open:
- Web: http://localhost:3000
- API: http://localhost:8080
- MinIO (S3): http://localhost:9000
- MinIO Console: http://localhost:9001

Login (UI):
1. Open http://localhost:3000
2. Click the **Account** icon (top-right). If you're logged out, you’ll be redirected to `/login`.
   - If the UI looks stale, rebuild the web container after updating `master`: `docker compose up -d --build web`
3. Use the demo account from `.env` / `.env.example`:
   - Email: `AUTH_BOOTSTRAP_EMAIL` (default: `demo@vedio.local`)
   - Password: `AUTH_BOOTSTRAP_PASSWORD` (default: `demo_password`)
   - Or click **Use demo account** on the login page (auto-fills the defaults)
4. After login, go to http://localhost:3000/upload to upload an MP4.

Direct URLs (UI):
- Log in: http://localhost:3000/login
- Register (invite-only): http://localhost:3000/register
- Account/Profile: http://localhost:3000/profile

Navigation (header):
- Desktop: use the left sidebar (or the mobile menu) for Browse, My groups, Library, Admin.
- Top-right icons: Upload + Account.

Invite-only register (optional):
- Log in as the demo admin, open http://localhost:3000/admin to create an invite code, then open http://localhost:3000/register.

End-user guide:
- `docs/user-guide.md`
- `docs/status.md` (implemented vs missing UX checklist)

## Phase 0 smoke

Health:

```bash
curl -fsS http://localhost:8080/healthz || curl -fsS http://localhost:8080/health
curl -fsS http://localhost:3000/api/healthz || curl -fsS http://localhost:3000/api/health
```

Demo playback (no manual seed):
1. Open http://localhost:3000
2. Click the first video card
3. Press play in the `<video>` player

Upload smoke:
1. Open http://localhost:3000/upload
2. Upload an MP4 (single PUT to MinIO via presigned URL)
3. After completion you’re redirected to the watch page and playback works

Reset (wipes Postgres + MinIO data):

```bash
docker compose down -v
```

## Acceptance / Verification

Authoritative acceptance runner:

```bash
bash ops/qa/acceptance.sh
```

Recommended for merge candidates (stack already running):

```bash
bash ops/qa/acceptance.sh --no-up
bash ops/qa/acceptance.sh --no-up --no-admin-key
bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-group-cover
bash ops/qa/acceptance.sh --no-up --no-admin-key --p7-pagination
```

One-shot integrated milestone (P0–P7):

```bash
bash ops/qa/acceptance.sh --p0-p7
```

More details: `docs/verification.md` and `docs/contract.md`.

## Notes

- MinIO bootstrap (`minio-init`) runs automatically on first `docker compose up` and is safe to re-run.
- Browser uploads/downloads use **presigned URLs**. For public/tunnel setups, prefer routing presigned URLs via nginx (compose profile `edge`); nginx handles browser CORS/preflight on bucket paths. For direct MinIO access, configure MinIO CORS (`MINIO_API_CORS_ALLOW_ORIGIN`).
