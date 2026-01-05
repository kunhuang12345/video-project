# Vedio — Phase 0

Local-only “YouTube-like” MVP stack for Phase 0: **web reachable → API health → demo playback → upload/playback loop**.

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

## Notes

- MinIO bootstrap (`minio-init`) runs automatically on first `docker compose up` and is safe to re-run.
- Browser uploads/downloads to MinIO via **presigned URLs**; CORS is enabled via MinIO server-level CORS (`MINIO_API_CORS_ALLOW_ORIGIN`).
