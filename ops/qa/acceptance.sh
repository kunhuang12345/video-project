#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE' >&2
Vedio QA acceptance runner (host-side).

Runs:
  - docker compose bring-up
  - health checks (api/web/minio)
  - containerized smoke runner: docker compose --profile qa run --rm smoke

Optional:
  --thumbnails   Enable Phase 3 thumbnail gate in smoke (requires phase3 profile).
  --no-admin-key Disable legacy ADMIN_KEY / x-admin-key fallback in smoke.
  --p45-avatar   Enable P45 avatar upload gate in smoke (requires AUTH_BOOTSTRAP_* creds + /seed mount).
  --p7-group-cover Enable P7 group cover contract gate in smoke (requires auth + group endpoints).
  --no-build     Skip --build on bring-up.
  --no-up        Skip bring-up (assume stack already running).

Examples:
  bash ops/qa/acceptance.sh
  bash ops/qa/acceptance.sh --thumbnails
  bash ops/qa/acceptance.sh --p45-avatar
USAGE
}

THUMBNAILS=0
NO_ADMIN_KEY=0
P45_AVATAR=0
P7_GROUP_COVER=0
NO_BUILD=0
NO_UP=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --thumbnails) THUMBNAILS=1; shift ;;
    --no-admin-key) NO_ADMIN_KEY=1; shift ;;
    --p45-avatar) P45_AVATAR=1; shift ;;
    --p7-group-cover) P7_GROUP_COVER=1; shift ;;
    --no-build) NO_BUILD=1; shift ;;
    --no-up) NO_UP=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "❌ unknown arg: $1" >&2; usage; exit 2 ;;
  esac
done

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

API_PORT="${API_PORT:-8080}"
WEB_PORT="${WEB_PORT:-3000}"
MINIO_PORT="${MINIO_PORT:-9000}"
HEALTH_MAX_WAIT_SECONDS="${HEALTH_MAX_WAIT_SECONDS:-60}"
HEALTH_POLL_SECONDS="${HEALTH_POLL_SECONDS:-2}"

echo "== Vedio acceptance =="
echo "repo_root=$repo_root"
echo "API_PORT=$API_PORT WEB_PORT=$WEB_PORT MINIO_PORT=$MINIO_PORT"
echo "THUMBNAILS=$THUMBNAILS"
echo "P45_AVATAR=$P45_AVATAR"
echo "P7_GROUP_COVER=$P7_GROUP_COVER"

env_file_value() {
  local key="$1"
  local file="${2:-.env}"
  # naive KEY=VALUE extraction (no quotes/escapes) — good enough for our .env style
  if [[ -f "$file" ]]; then
    { grep -E "^${key}=" "$file" || true; } | head -n 1 | sed -E "s/^${key}=//"
  fi
}

ADMIN_LOGIN_EMAIL="${ADMIN_LOGIN_EMAIL:-$(env_file_value ADMIN_LOGIN_EMAIL)}"
ADMIN_LOGIN_PASSWORD="${ADMIN_LOGIN_PASSWORD:-$(env_file_value ADMIN_LOGIN_PASSWORD)}"
ADMIN_BEARER_TOKEN="${ADMIN_BEARER_TOKEN:-$(env_file_value ADMIN_BEARER_TOKEN)}"

AUTH_BOOTSTRAP_EMAIL="${AUTH_BOOTSTRAP_EMAIL:-$(env_file_value AUTH_BOOTSTRAP_EMAIL)}"
AUTH_BOOTSTRAP_PASSWORD="${AUTH_BOOTSTRAP_PASSWORD:-$(env_file_value AUTH_BOOTSTRAP_PASSWORD)}"

# Legacy admin-key fallback (to be removed once P4+P5 bearer-only admin is fully migrated).
ADMIN_KEY_IN_ENV_FILE="$(env_file_value ADMIN_KEY)"

smoke_env_args=()
if [[ -n "$ADMIN_BEARER_TOKEN" ]]; then
  smoke_env_args+=(-e "ADMIN_BEARER_TOKEN=${ADMIN_BEARER_TOKEN}")
elif [[ -n "$ADMIN_LOGIN_EMAIL" && -n "$ADMIN_LOGIN_PASSWORD" ]]; then
  smoke_env_args+=(-e "ADMIN_LOGIN_EMAIL=${ADMIN_LOGIN_EMAIL}" -e "ADMIN_LOGIN_PASSWORD=${ADMIN_LOGIN_PASSWORD}")
elif [[ -n "$ADMIN_KEY_IN_ENV_FILE" ]]; then
  echo "⚠ admin auth: using deprecated x-admin-key fallback (ADMIN_KEY from .env); merged P4+P5 target is bearer/admin-login only" >&2
  # No need to pass ADMIN_KEY explicitly; compose passes it into the smoke container.
else
  echo "⚠ admin auth: no ADMIN_LOGIN_* or ADMIN_BEARER_TOKEN found; smoke will require legacy ADMIN_KEY or fail (depending on API admin auth mode)" >&2
fi

if [[ "$NO_ADMIN_KEY" == "1" ]]; then
  smoke_env_args+=(-e "ALLOW_ADMIN_KEY=0")
  smoke_env_args+=(-e "EXPECT_NO_X_ADMIN_KEY=1")
fi

if [[ "$P45_AVATAR" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ --p45-avatar requires AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
  smoke_env_args+=(-e "EXPECT_P45_AVATAR=1")
fi

if [[ "$P7_GROUP_COVER" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ --p7-group-cover requires AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
  smoke_env_args+=(-e "EXPECT_P7_GROUP_COVER=1")
fi

wait_for_ok() {
  local name="$1"
  shift

  local deadline=$(( $(date +%s) + HEALTH_MAX_WAIT_SECONDS ))
  while (( $(date +%s) < deadline )); do
    if "$@" >/dev/null 2>&1; then
      echo "✅ health ok: $name"
      return 0
    fi
    sleep "$HEALTH_POLL_SECONDS"
  done

  echo "❌ health check timed out: $name" >&2
  return 1
}

if [[ "$NO_UP" != "1" ]]; then
  echo "▶ bring-up"
  if [[ "$NO_BUILD" == "1" ]]; then
    docker compose up -d
  else
    docker compose up -d --build
  fi
fi

echo "▶ health: api/web/minio"
wait_for_ok api \
  bash -lc "curl -fsS --connect-timeout 1 --max-time 2 'http://localhost:${API_PORT}/healthz' || curl -fsS --connect-timeout 1 --max-time 2 'http://localhost:${API_PORT}/health'"
wait_for_ok web \
  bash -lc "curl -fsS --connect-timeout 1 --max-time 2 'http://localhost:${WEB_PORT}/api/healthz' || curl -fsS --connect-timeout 1 --max-time 2 'http://localhost:${WEB_PORT}/api/health'"
wait_for_ok minio \
  curl -fsS --connect-timeout 1 --max-time 2 "http://localhost:${MINIO_PORT}/minio/health/ready"

if [[ "$P45_AVATAR" == "1" && "$NO_UP" != "1" ]]; then
  echo "▶ refresh minio bootstrap (policy/buckets) for avatar gate"
  # Self-heal upgraded persistent MinIO volumes: rerun bootstrap so policy updates (e.g. avatars bucket)
  # take effect even if a previous minio-init container already completed successfully.
  #
  # Use the named service container (not `docker compose run --rm`) so `api`'s
  # `depends_on: minio-init` remains satisfiable for subsequent `docker compose up --no-deps api`
  # workflows (some compose versions treat one-off `run` containers as not satisfying depends_on).
  docker compose rm -sf minio-init >/dev/null 2>&1 || true
  docker compose up -d --force-recreate minio-init

  minio_init_id="$(docker compose ps -q minio-init || true)"
  if [[ -z "$minio_init_id" ]]; then
    echo "❌ failed to start minio-init for avatar gate" >&2
    exit 1
  fi

  exit_code="$(docker wait "$minio_init_id" || true)"
  if [[ "$exit_code" != "0" ]]; then
    echo "❌ minio-init failed (exit=$exit_code); see: docker logs $minio_init_id" >&2
    exit 1
  fi
fi

if [[ "$THUMBNAILS" == "1" ]]; then
  echo "▶ ensure phase3 services enabled (worker must be running for thumbnail gate)"
  docker compose --profile phase3 up -d --build
  echo "▶ smoke (with thumbnails gate)"
  docker compose --profile qa run --rm \
    "${smoke_env_args[@]}" \
    -e EXPECT_THUMBNAILS=1 \
    -e THUMBNAIL_MAX_WAIT_SECONDS="${THUMBNAIL_MAX_WAIT_SECONDS:-60}" \
    smoke
else
  echo "▶ smoke"
  docker compose --profile qa run --rm \
    "${smoke_env_args[@]}" \
    smoke
fi

echo "✅ acceptance ok"
