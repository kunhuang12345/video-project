#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE' >&2
Vedio edge upload verifier (host-side).

Goal:
  Prove that presigned upload/playback URLs can be routed via nginx (compose profile: edge),
  without requiring direct browser access to MinIO (:9000).

What it does (via nginx):
  - login (AUTH_BOOTSTRAP_EMAIL/PASSWORD)
  - create draft video
  - request upload-url (optionally with contentType)
  - PUT upload to the presigned URL (to nginx)
  - upload-complete
  - fetch playback-url and GET it via nginx

Usage:
  bash ops/qa/edge-upload.sh
  bash ops/qa/edge-upload.sh --env-file .env.example --project-name vedio-edge
  bash ops/qa/edge-upload.sh --file ops/seed/demo.mp4 --content-type video/mp4

Options:
  --env-file PATH     Use `docker compose --env-file PATH` (default: repo root `.env`).
  --project-name NAME Use `docker compose --project-name NAME`.
  --no-build          Skip --build on bring-up.
  --no-up             Skip bring-up (assume stack already running with edge profile).
  --file PATH         File to upload (default: ops/seed/demo.mp4).
  --content-type TYPE Content-Type to sign and send (default: video/mp4).
USAGE
}

ENV_FILE=""
PROJECT_NAME=""
NO_BUILD=0
NO_UP=0
UPLOAD_FILE=""
UPLOAD_CONTENT_TYPE="video/mp4"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="${2:-}"
      if [[ -z "${ENV_FILE}" ]]; then
        echo "❌ --env-file requires a path" >&2
        exit 2
      fi
      shift 2
      ;;
    --project-name)
      PROJECT_NAME="${2:-}"
      if [[ -z "${PROJECT_NAME}" ]]; then
        echo "❌ --project-name requires a value" >&2
        exit 2
      fi
      shift 2
      ;;
    --no-build) NO_BUILD=1; shift ;;
    --no-up) NO_UP=1; shift ;;
    --file)
      UPLOAD_FILE="${2:-}"
      if [[ -z "${UPLOAD_FILE}" ]]; then
        echo "❌ --file requires a path" >&2
        exit 2
      fi
      shift 2
      ;;
    --content-type)
      UPLOAD_CONTENT_TYPE="${2:-}"
      if [[ -z "${UPLOAD_CONTENT_TYPE}" ]]; then
        echo "❌ --content-type requires a value" >&2
        exit 2
      fi
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    *) echo "❌ unknown arg: $1" >&2; usage; exit 2 ;;
  esac
done

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

if [[ -z "${ENV_FILE}" ]]; then
  ENV_FILE=".env"
fi
if [[ ! -f "${ENV_FILE}" ]]; then
  echo "❌ env file not found: ${ENV_FILE}" >&2
  exit 2
fi

if [[ -z "${UPLOAD_FILE}" ]]; then
  UPLOAD_FILE="ops/seed/demo.mp4"
fi
if [[ ! -f "${UPLOAD_FILE}" ]]; then
  echo "❌ upload file not found: ${UPLOAD_FILE}" >&2
  exit 2
fi

env_file_value() {
  local key="$1"
  local file="$2"
  { grep -E "^${key}=" "$file" || true; } | head -n 1 | sed -E "s/^${key}=//"
}

compose_base_args=()
if [[ -n "${ENV_FILE}" ]]; then
  compose_base_args+=(--env-file "${ENV_FILE}")
fi
if [[ -n "${PROJECT_NAME}" ]]; then
  compose_base_args+=(--project-name "${PROJECT_NAME}")
fi

dc() {
  docker compose "${compose_base_args[@]}" "$@"
}

AUTH_BOOTSTRAP_EMAIL="${AUTH_BOOTSTRAP_EMAIL:-$(env_file_value AUTH_BOOTSTRAP_EMAIL "${ENV_FILE}")}"
AUTH_BOOTSTRAP_PASSWORD="${AUTH_BOOTSTRAP_PASSWORD:-$(env_file_value AUTH_BOOTSTRAP_PASSWORD "${ENV_FILE}")}"
NGINX_PORT="${NGINX_PORT:-$(env_file_value NGINX_PORT "${ENV_FILE}")}"
NGINX_PORT="${NGINX_PORT:-80}"

if [[ -z "${AUTH_BOOTSTRAP_EMAIL}" || -z "${AUTH_BOOTSTRAP_PASSWORD}" ]]; then
  echo "❌ AUTH_BOOTSTRAP_EMAIL/PASSWORD must be set in env file for this script" >&2
  exit 2
fi

EDGE_ORIGIN="http://localhost:${NGINX_PORT}"

tmp_env="$(mktemp)"
trap 'rm -f "$tmp_env"' EXIT INT TERM
cp "${ENV_FILE}" "$tmp_env"

if grep -qE '^S3_PUBLIC_ENDPOINT=' "$tmp_env"; then
  sed -i -E "s|^S3_PUBLIC_ENDPOINT=.*$|S3_PUBLIC_ENDPOINT=${EDGE_ORIGIN}|" "$tmp_env"
else
  printf '\nS3_PUBLIC_ENDPOINT=%s\n' "${EDGE_ORIGIN}" >>"$tmp_env"
fi

compose_base_args=()
compose_base_args+=(--env-file "$tmp_env")
if [[ -n "${PROJECT_NAME}" ]]; then
  compose_base_args+=(--project-name "${PROJECT_NAME}")
fi

echo "== Vedio edge upload =="
echo "repo_root=${repo_root}"
echo "env_file=${ENV_FILE} (override S3_PUBLIC_ENDPOINT=${EDGE_ORIGIN})"
if [[ -n "${PROJECT_NAME}" ]]; then
  echo "project_name=${PROJECT_NAME}"
fi
echo "nginx_origin=${EDGE_ORIGIN}"
echo "upload_file=${UPLOAD_FILE}"
echo "content_type=${UPLOAD_CONTENT_TYPE}"

if [[ "${NO_UP}" != "1" ]]; then
  up_args=(up -d)
  if [[ "${NO_BUILD}" != "1" ]]; then
    up_args+=(--build)
  fi
  dc "${up_args[@]}"

  # Start nginx after api/web are up, to avoid nginx caching stale upstream IPs during container recreation.
  dc --profile edge up -d --force-recreate nginx
fi

extract_json_string() {
  # naive JSON string extraction: extract value of a top-level key (no escapes)
  # usage: extract_json_string token "$json"
  local key="$1"
  local json="$2"
  printf '%s' "$json" | sed -n "s/.*\"${key}\":\"\\([^\"]*\\)\".*/\\1/p" | head -n 1
}

echo "▶ wait for nginx -> api (healthz)"
deadline=$(( $(date +%s) + 60 ))
while true; do
  if curl -fsS "${EDGE_ORIGIN}/api/healthz" >/dev/null 2>&1; then
    break
  fi
  if [[ "$(date +%s)" -ge "${deadline}" ]]; then
    echo "❌ nginx/api not ready after 60s: ${EDGE_ORIGIN}/api/healthz" >&2
    exit 1
  fi
  sleep 1
done

echo "▶ login (via nginx)"
login_json="$(curl -fsS -X POST "${EDGE_ORIGIN}/api/v1/auth/login" \
  -H 'content-type: application/json' -H 'accept: application/json' \
  -d "{\"email\":\"${AUTH_BOOTSTRAP_EMAIL}\",\"password\":\"${AUTH_BOOTSTRAP_PASSWORD}\"}")"
token="$(extract_json_string token "${login_json}")"
if [[ -z "${token}" ]]; then
  echo "❌ could not extract token from login response:" >&2
  echo "${login_json}" >&2
  exit 1
fi
auth_header="authorization: Bearer ${token}"

echo "▶ create draft video (via nginx)"
create_json="$(curl -fsS -X POST "${EDGE_ORIGIN}/api/v1/videos" \
  -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
  -d '{"title":"Edge upload check","description":"uploaded via nginx edge"}')"
video_id="$(extract_json_string videoId "${create_json}")"
if [[ -z "${video_id}" ]]; then
  echo "❌ could not extract videoId from create response:" >&2
  echo "${create_json}" >&2
  exit 1
fi

echo "▶ request upload-url (via nginx)"
upload_json="$(curl -fsS -X POST "${EDGE_ORIGIN}/api/v1/videos/${video_id}/upload-url" \
  -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
  -d "{\"contentType\":\"${UPLOAD_CONTENT_TYPE}\"}")"
upload_id="$(extract_json_string uploadId "${upload_json}")"
put_url="$(extract_json_string url "${upload_json}")"
if [[ -z "${upload_id}" || -z "${put_url}" ]]; then
  echo "❌ could not extract uploadId/url from upload-url response:" >&2
  echo "${upload_json}" >&2
  exit 1
fi
echo "put_url=${put_url}"

if [[ "${put_url}" == *":9000"* || "${put_url}" == *"minio"* ]]; then
  echo "❌ presigned PUT url unexpectedly points at MinIO (should be nginx-reachable): ${put_url}" >&2
  exit 1
fi

echo "▶ PUT upload to presigned url (via nginx)"
put_code="$(curl -sS -o /dev/null -w '%{http_code}' -X PUT \
  -H "Content-Type: ${UPLOAD_CONTENT_TYPE}" \
  --upload-file "${UPLOAD_FILE}" \
  "${put_url}")"
if [[ "${put_code}" != "200" && "${put_code}" != "204" ]]; then
  echo "❌ upload PUT failed: http ${put_code}" >&2
  exit 1
fi
echo "put_http=${put_code}"

echo "▶ upload-complete (via nginx)"
complete_json="$(curl -fsS -X POST "${EDGE_ORIGIN}/api/v1/videos/${video_id}/upload-complete" \
  -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
  -d "{\"uploadId\":\"${upload_id}\"}")"
status="$(extract_json_string status "${complete_json}")"
if [[ "${status}" != "ready" ]]; then
  echo "❌ upload-complete failed (expected status=ready):" >&2
  echo "${complete_json}" >&2
  exit 1
fi

echo "▶ playback-url (via nginx) and GET via nginx"
playback_json="$(curl -fsS "${EDGE_ORIGIN}/api/v1/videos/${video_id}/playback-url")"
playback_url="$(extract_json_string url "${playback_json}")"
if [[ -z "${playback_url}" ]]; then
  echo "❌ could not extract playback url from JSON:" >&2
  echo "${playback_json}" >&2
  exit 1
fi
echo "playback_url=${playback_url}"

if [[ "${playback_url}" == *":9000"* || "${playback_url}" == *"minio"* ]]; then
  echo "❌ presigned playback url unexpectedly points at MinIO (should be nginx-reachable): ${playback_url}" >&2
  exit 1
fi

play_code="$(curl -sS -o /dev/null -w '%{http_code}' "${playback_url}")"
if [[ "${play_code}" != "200" ]]; then
  echo "❌ playback GET failed: http ${play_code}" >&2
  exit 1
fi
echo "playback_http=${play_code}"

echo "✅ edge upload ok"
echo "video_id=${video_id}"
echo "upload_id=${upload_id}"
