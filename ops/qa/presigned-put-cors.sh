#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE' >&2
Verify presigned PUT CORS behavior (host-side).

This script helps diagnose browser upload failures where the UI reports "CORS" but the root cause
could be:
  - MINIO_API_CORS_ALLOW_ORIGIN missing the browser Origin
  - S3_PUBLIC_ENDPOINT pointing at an unreachable/mismatched host (public domain / tunnel)
  - proxy issues returning 502/403 without CORS headers (often looks like CORS in browsers)

Usage:
  bash ops/qa/presigned-put-cors.sh --origin https://example.com

Options:
  --env-file PATH     Use `docker compose --env-file PATH` (default: repo root `.env`).
  --api-base URL      API base URL (default: http://localhost:${API_PORT} from env file).
                      Example for edge/nginx: http://localhost:${NGINX_PORT}/api
  --origin ORIGIN     Browser Origin to simulate (default: http://localhost:${WEB_PORT} from env file).
                      Must be an origin (scheme://host[:port]) without trailing slash.
  --file PATH         File to upload (default: ops/seed/demo.mp4).
  --content-type TYPE Content-Type to send (default: video/mp4).
USAGE
}

ENV_FILE=""
API_BASE=""
ORIGIN=""
UPLOAD_FILE=""
UPLOAD_CONTENT_TYPE="video/mp4"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="${2:-}"
      [[ -n "${ENV_FILE}" ]] || { echo "❌ --env-file requires a path" >&2; exit 2; }
      shift 2
      ;;
    --api-base)
      API_BASE="${2:-}"
      [[ -n "${API_BASE}" ]] || { echo "❌ --api-base requires a URL" >&2; exit 2; }
      shift 2
      ;;
    --origin)
      ORIGIN="${2:-}"
      [[ -n "${ORIGIN}" ]] || { echo "❌ --origin requires a value" >&2; exit 2; }
      shift 2
      ;;
    --file)
      UPLOAD_FILE="${2:-}"
      [[ -n "${UPLOAD_FILE}" ]] || { echo "❌ --file requires a path" >&2; exit 2; }
      shift 2
      ;;
    --content-type)
      UPLOAD_CONTENT_TYPE="${2:-}"
      [[ -n "${UPLOAD_CONTENT_TYPE}" ]] || { echo "❌ --content-type requires a value" >&2; exit 2; }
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

env_file_value() {
  local key="$1"
  local file="$2"
  { grep -E "^${key}=" "$file" || true; } | head -n 1 | sed -E "s/^${key}=//"
}

API_PORT="${API_PORT:-$(env_file_value API_PORT "${ENV_FILE}")}"
WEB_PORT="${WEB_PORT:-$(env_file_value WEB_PORT "${ENV_FILE}")}"
API_PORT="${API_PORT:-8080}"
WEB_PORT="${WEB_PORT:-3000}"

if [[ -z "${API_BASE}" ]]; then
  API_BASE="http://localhost:${API_PORT}"
fi
API_BASE="${API_BASE%/}"

if [[ -z "${ORIGIN}" ]]; then
  ORIGIN="http://localhost:${WEB_PORT}"
fi
ORIGIN="${ORIGIN%/}"

AUTH_BOOTSTRAP_EMAIL="${AUTH_BOOTSTRAP_EMAIL:-$(env_file_value AUTH_BOOTSTRAP_EMAIL "${ENV_FILE}")}"
AUTH_BOOTSTRAP_PASSWORD="${AUTH_BOOTSTRAP_PASSWORD:-$(env_file_value AUTH_BOOTSTRAP_PASSWORD "${ENV_FILE}")}"

if [[ -z "${AUTH_BOOTSTRAP_EMAIL}" || -z "${AUTH_BOOTSTRAP_PASSWORD}" ]]; then
  echo "❌ AUTH_BOOTSTRAP_EMAIL/PASSWORD must be set in env file for this verifier" >&2
  exit 2
fi

if [[ -z "${UPLOAD_FILE}" ]]; then
  UPLOAD_FILE="ops/seed/demo.mp4"
fi
if [[ ! -f "${UPLOAD_FILE}" ]]; then
  echo "❌ upload file not found: ${UPLOAD_FILE}" >&2
  exit 2
fi

extract_json_string() {
  local key="$1"
  local json="$2"
  printf '%s' "$json" | sed -n "s/.*\"${key}\":\"\\([^\"]*\\)\".*/\\1/p" | head -n 1
}

origin_from_url() {
  local url="$1"
  if [[ "${url}" =~ ^(https?)://([^/]+) ]]; then
    echo "${BASH_REMATCH[1]}://${BASH_REMATCH[2]}"
    return 0
  fi
  return 1
}

header_value() {
  # usage: header_value access-control-allow-origin headers.txt
  local needle="$1"
  local path="$2"
  awk -v needle="$needle" -F': ' '
    BEGIN{IGNORECASE=1}
    tolower($1)==tolower(needle){
      v=$2
      sub(/\r$/, "", v)
      print v
      exit
    }
  ' "$path" 2>/dev/null || true
}

tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT INT TERM

echo "== Presigned PUT CORS verifier =="
echo "repo_root=${repo_root}"
echo "env_file=${ENV_FILE}"
echo "api_base=${API_BASE}"
echo "origin=${ORIGIN}"
echo "upload_file=${UPLOAD_FILE}"
echo "content_type=${UPLOAD_CONTENT_TYPE}"

echo "▶ login (API)"
login_json="$(curl -fsS -X POST "${API_BASE}/v1/auth/login" \
  -H 'content-type: application/json' -H 'accept: application/json' \
  -d "{\"email\":\"${AUTH_BOOTSTRAP_EMAIL}\",\"password\":\"${AUTH_BOOTSTRAP_PASSWORD}\"}")"
token="$(extract_json_string token "${login_json}")"
if [[ -z "${token}" ]]; then
  echo "❌ could not extract token from login response:" >&2
  echo "${login_json}" >&2
  exit 1
fi
auth_header="authorization: Bearer ${token}"

echo "▶ create draft video (API)"
create_json="$(curl -fsS -X POST "${API_BASE}/v1/videos" \
  -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
  -d '{"title":"Presigned PUT CORS check","description":"host-side verifier"}')"
video_id="$(extract_json_string videoId "${create_json}")"
if [[ -z "${video_id}" ]]; then
  echo "❌ could not extract videoId from create response:" >&2
  echo "${create_json}" >&2
  exit 1
fi

echo "▶ request upload-url (API)"
upload_json="$(curl -fsS -X POST "${API_BASE}/v1/videos/${video_id}/upload-url" \
  -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
  -d "{\"contentType\":\"${UPLOAD_CONTENT_TYPE}\"}")"
upload_id="$(extract_json_string uploadId "${upload_json}")"
put_url="$(extract_json_string url "${upload_json}")"
if [[ -z "${upload_id}" || -z "${put_url}" ]]; then
  echo "❌ could not extract uploadId/url from upload-url response:" >&2
  echo "${upload_json}" >&2
  exit 1
fi

put_origin="$(origin_from_url "${put_url}" || true)"
if [[ -z "${put_origin}" ]]; then
  echo "❌ could not parse presigned PUT url origin: ${put_url}" >&2
  exit 1
fi
echo "put_origin=${put_origin}"
echo "put_url=${put_url}"

if [[ "${ORIGIN}" != "${put_origin}" ]]; then
  echo "▶ CORS preflight (OPTIONS) for cross-origin PUT"
  preflight_code="$(curl -sS -o "${tmpdir}/preflight.body" -D "${tmpdir}/preflight.headers" -w '%{http_code}' \
    -X OPTIONS "${put_url}" \
    -H "Origin: ${ORIGIN}" \
    -H 'Access-Control-Request-Method: PUT' \
    -H 'Access-Control-Request-Headers: content-type')"

  if [[ "${preflight_code}" != "200" && "${preflight_code}" != "204" ]]; then
    echo "❌ preflight failed: http ${preflight_code}" >&2
    sed -n '1,120p' "${tmpdir}/preflight.headers" >&2 || true
    exit 1
  fi

  preflight_acao="$(header_value access-control-allow-origin "${tmpdir}/preflight.headers")"
  if [[ "${preflight_acao}" != "*" && "${preflight_acao}" != "${ORIGIN}" ]]; then
    echo "❌ preflight missing/incorrect Access-Control-Allow-Origin (expected ${ORIGIN} or *)" >&2
    echo "Hint: set MINIO_API_CORS_ALLOW_ORIGIN to include your web Origin(s), then recreate minio:" >&2
    echo "  MINIO_API_CORS_ALLOW_ORIGIN=${ORIGIN} docker compose up -d --force-recreate minio" >&2
    sed -n '1,120p' "${tmpdir}/preflight.headers" >&2 || true
    exit 1
  fi
  if ! grep -qiE "^access-control-allow-methods:.*\\bPUT\\b" "${tmpdir}/preflight.headers"; then
    echo "❌ preflight missing Access-Control-Allow-Methods: PUT" >&2
    sed -n '1,120p' "${tmpdir}/preflight.headers" >&2 || true
    exit 1
  fi
  if ! grep -qiE "^access-control-allow-headers:.*\\bcontent-type\\b" "${tmpdir}/preflight.headers"; then
    echo "❌ preflight missing Access-Control-Allow-Headers: content-type" >&2
    sed -n '1,120p' "${tmpdir}/preflight.headers" >&2 || true
    exit 1
  fi
else
  echo "▶ same-origin PUT url; browser should not require CORS (origin matches presigned url origin)"
fi

echo "▶ PUT upload"
put_code="$(curl -sS -o "${tmpdir}/put.body" -D "${tmpdir}/put.headers" -w '%{http_code}' \
  -X PUT "${put_url}" \
  -H "Origin: ${ORIGIN}" \
  -H "Content-Type: ${UPLOAD_CONTENT_TYPE}" \
  --upload-file "${UPLOAD_FILE}")"
if [[ "${put_code}" != "200" && "${put_code}" != "204" ]]; then
  echo "❌ upload PUT failed: http ${put_code}" >&2
  echo "-- response headers (first 60 lines) --" >&2
  sed -n '1,60p' "${tmpdir}/put.headers" >&2 || true
  echo "-- response body (first 60 lines) --" >&2
  sed -n '1,60p' "${tmpdir}/put.body" >&2 || true
  exit 1
fi

if [[ "${ORIGIN}" != "${put_origin}" ]]; then
  put_acao="$(header_value access-control-allow-origin "${tmpdir}/put.headers")"
  if [[ "${put_acao}" != "*" && "${put_acao}" != "${ORIGIN}" ]]; then
    echo "❌ PUT response missing/incorrect Access-Control-Allow-Origin (expected ${ORIGIN} or *)" >&2
    echo "Note: browsers require ACAO on the actual response too; otherwise it will still look like CORS." >&2
    sed -n '1,60p' "${tmpdir}/put.headers" >&2 || true
    exit 1
  fi
fi

echo "▶ upload-complete (API)"
complete_json="$(curl -fsS -X POST "${API_BASE}/v1/videos/${video_id}/upload-complete" \
  -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
  -d "{\"uploadId\":\"${upload_id}\"}")"
status="$(extract_json_string status "${complete_json}")"
if [[ "${status}" != "ready" ]]; then
  echo "❌ upload-complete failed (expected status=ready):" >&2
  echo "${complete_json}" >&2
  exit 1
fi

echo "OK presigned PUT upload"
echo "video_id=${video_id}"
echo "upload_id=${upload_id}"
