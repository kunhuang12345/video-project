#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE' >&2
Vedio Iter-8 deterministic seed/observability helper (host-side).

Seeds:
  - F112: at least 1 published video with captions/transcript data (VTT).
  - F117/F118: at least 1 notifications item after lastSeen ("Subscriptions Updates").
  - F119: deterministic "bulk add" dataset (>=N published videos tagged qa-bulk-add).

Runs entirely via nginx (http://localhost:80 by default), so presigned URLs must be nginx-reachable
(i.e. not :9000/minio).

Usage:
  bash ops/qa/iter8-seed.sh
  bash ops/qa/iter8-seed.sh --origin http://localhost:80 --bulk-count 30
  bash ops/qa/iter8-seed.sh --bulk-count 0   # skip F119 dataset

Options:
  --env-file PATH     Read bootstrap creds + NGINX_PORT from file (default: repo root `.env`).
  --origin ORIGIN     Base origin for nginx (default: http://localhost:${NGINX_PORT:-80}).
  --bulk-count N      Number of additional published videos tagged `qa-bulk-add` (default: 30).
  --file PATH         File to upload for videos (default: ops/seed/demo.mp4).
USAGE
}

ENV_FILE=""
EDGE_ORIGIN=""
BULK_COUNT="30"
UPLOAD_FILE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="${2:-}"
      [[ -n "${ENV_FILE}" ]] || { echo "❌ --env-file requires a path" >&2; exit 2; }
      shift 2
      ;;
    --origin)
      EDGE_ORIGIN="${2:-}"
      [[ -n "${EDGE_ORIGIN}" ]] || { echo "❌ --origin requires a value" >&2; exit 2; }
      shift 2
      ;;
    --bulk-count)
      BULK_COUNT="${2:-}"
      [[ -n "${BULK_COUNT}" ]] || { echo "❌ --bulk-count requires a value" >&2; exit 2; }
      shift 2
      ;;
    --file)
      UPLOAD_FILE="${2:-}"
      [[ -n "${UPLOAD_FILE}" ]] || { echo "❌ --file requires a path" >&2; exit 2; }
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

AUTH_BOOTSTRAP_EMAIL="${AUTH_BOOTSTRAP_EMAIL:-$(env_file_value AUTH_BOOTSTRAP_EMAIL "${ENV_FILE}")}"
AUTH_BOOTSTRAP_PASSWORD="${AUTH_BOOTSTRAP_PASSWORD:-$(env_file_value AUTH_BOOTSTRAP_PASSWORD "${ENV_FILE}")}"
NGINX_PORT="${NGINX_PORT:-$(env_file_value NGINX_PORT "${ENV_FILE}")}"
NGINX_PORT="${NGINX_PORT:-80}"

if [[ -z "${AUTH_BOOTSTRAP_EMAIL}" || -z "${AUTH_BOOTSTRAP_PASSWORD}" ]]; then
  echo "❌ AUTH_BOOTSTRAP_EMAIL/PASSWORD must be set in env file for this script" >&2
  exit 2
fi

if [[ -z "${EDGE_ORIGIN}" ]]; then
  EDGE_ORIGIN="http://localhost:${NGINX_PORT}"
fi
EDGE_ORIGIN="${EDGE_ORIGIN%/}"
API_BASE="${EDGE_ORIGIN}/api"

tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT INT TERM

json_get() {
  # usage: json_get <key> <<<"$json"
  local key="$1"
  python3 -c '
import json,sys
key=sys.argv[1]
try:
  obj=json.load(sys.stdin)
except Exception:
  print("")
  sys.exit(0)
val=obj.get(key, "")
if val is None:
  val=""
if isinstance(val,(dict,list)):
  print(json.dumps(val))
else:
  print(val)
' "$key"
}

json_len() {
  # usage: json_len <path_expr> <<<"$json"
  # path_expr: dot-separated keys, e.g. "items" or "items.0.video.videoId" (arrays supported by int indices).
  local path="$1"
  python3 -c '
import json,sys
path=sys.argv[1].strip()
try:
  obj=json.load(sys.stdin)
except Exception:
  print(0)
  sys.exit(0)
cur=obj
if path:
  for part in path.split("."):
    if part.isdigit():
      cur=cur[int(part)]
    else:
      cur=cur[part]
print(len(cur) if isinstance(cur, list) else 0)
' "$path"
}

wait_for() {
  local url="$1"
  local seconds="${2:-60}"
  local deadline=$(( $(date +%s) + seconds ))
  while true; do
    if curl -fsS "$url" >/dev/null 2>&1; then
      return 0
    fi
    if [[ "$(date +%s)" -ge "${deadline}" ]]; then
      echo "❌ not ready after ${seconds}s: ${url}" >&2
      return 1
    fi
    sleep 1
  done
}

curl_json_or_die() {
  # usage: curl_json_or_die <method> <url> [curl args...]
  local method="$1"
  local url="$2"
  shift 2
  local out="${tmpdir}/resp.$(date +%s%N).json"
  local code
  code="$(curl -sS -o "${out}" -w '%{http_code}' -X "${method}" "$@" "${url}")"
  if [[ "${code}" -lt 200 || "${code}" -ge 300 ]]; then
    echo "❌ ${method} ${url} failed: http ${code}" >&2
    cat "${out}" >&2 || true
    exit 1
  fi
  cat "${out}"
}

curl_expect_code() {
  # usage: curl_expect_code <expected> <method> <url> [curl args...]
  local expected="$1"
  local method="$2"
  local url="$3"
  shift 3
  local out="${tmpdir}/resp.$(date +%s%N).txt"
  local code
  code="$(curl -sS -o "${out}" -w '%{http_code}' -X "${method}" "$@" "${url}")"
  if [[ "${code}" != "${expected}" ]]; then
    echo "❌ ${method} ${url} failed: expected http ${expected}, got ${code}" >&2
    cat "${out}" >&2 || true
    exit 1
  fi
}

require_nginx_presign() {
  local url="$1"
  if [[ "${url}" == *":9000"* || "${url}" == *"minio"* ]]; then
    echo "❌ presigned url unexpectedly points at MinIO (expected nginx-reachable url): ${url}" >&2
    exit 1
  fi
}

echo "== Iter-8 seed =="
echo "origin=${EDGE_ORIGIN}"
echo "api_base=${API_BASE}"
echo "env_file=${ENV_FILE}"
echo "upload_file=${UPLOAD_FILE}"
echo "bulk_count=${BULK_COUNT}"

echo "▶ wait for nginx -> api (healthz)"
wait_for "${API_BASE}/healthz" 60

echo "▶ admin login (bootstrap)"
admin_login_json="$(curl_json_or_die POST "${API_BASE}/v1/auth/login" \
  -H 'content-type: application/json' -H 'accept: application/json' \
  -d "{\"email\":\"${AUTH_BOOTSTRAP_EMAIL}\",\"password\":\"${AUTH_BOOTSTRAP_PASSWORD}\"}")"
admin_token="$(json_get token <<<"${admin_login_json}")"
if [[ -z "${admin_token}" ]]; then
  echo "❌ could not extract admin token from login response:" >&2
  echo "${admin_login_json}" >&2
  exit 1
fi
admin_auth="authorization: Bearer ${admin_token}"

echo "▶ create invite code (admin)"
invite_json="$(curl_json_or_die POST "${API_BASE}/v1/admin/invite-codes" -H "${admin_auth}" \
  -H 'content-type: application/json' -H 'accept: application/json' \
  -d '{"maxUses":5}')"
invite_code="$(json_get inviteCode <<<"${invite_json}")"
if [[ -z "${invite_code}" ]]; then
  echo "❌ could not extract inviteCode from admin invite-codes response:" >&2
  echo "${invite_json}" >&2
  exit 1
fi

creator_email="qa.creator+$(date +%s)@vedio.local"
creator_password="qa_creator_password_123"

echo "▶ register creator user"
creator_reg_json="$(curl_json_or_die POST "${API_BASE}/v1/auth/register" \
  -H 'content-type: application/json' -H 'accept: application/json' \
  -d "{\"inviteCode\":\"${invite_code}\",\"email\":\"${creator_email}\",\"password\":\"${creator_password}\"}")"
creator_token="$(json_get token <<<"${creator_reg_json}")"
creator_user_id="$(json_get userId <<<"${creator_reg_json}")"
if [[ -z "${creator_token}" || -z "${creator_user_id}" ]]; then
  echo "❌ could not extract creator token/userId from register response:" >&2
  echo "${creator_reg_json}" >&2
  exit 1
fi
creator_auth="authorization: Bearer ${creator_token}"

create_ready_video() {
  local title="$1"
  local description="$2"
  local tags_json="${3:-}"

  create_json="$(curl_json_or_die POST "${API_BASE}/v1/videos" \
    -H "${creator_auth}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${title}\",\"description\":\"${description}\"}")"
  video_id="$(json_get videoId <<<"${create_json}")"
  [[ -n "${video_id}" ]] || { echo "❌ create video failed: ${create_json}" >&2; exit 1; }

  upload_json="$(curl_json_or_die POST "${API_BASE}/v1/videos/${video_id}/upload-url" \
    -H "${creator_auth}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"contentType":"video/mp4"}')"
  upload_id="$(json_get uploadId <<<"${upload_json}")"
  put_url="$(json_get url <<<"${upload_json}")"
  [[ -n "${upload_id}" && -n "${put_url}" ]] || { echo "❌ upload-url failed: ${upload_json}" >&2; exit 1; }
  require_nginx_presign "${put_url}"

  put_code="$(curl -sS -o /dev/null -w '%{http_code}' -X PUT -H 'Content-Type: video/mp4' --upload-file "${UPLOAD_FILE}" "${put_url}")"
  if [[ "${put_code}" != "200" && "${put_code}" != "204" ]]; then
    echo "❌ video PUT upload failed: http ${put_code}" >&2
    exit 1
  fi

  complete_json="$(curl_json_or_die POST "${API_BASE}/v1/videos/${video_id}/upload-complete" \
    -H "${creator_auth}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"uploadId\":\"${upload_id}\"}")"
  status="$(json_get status <<<"${complete_json}")"
  [[ "${status}" == "ready" ]] || { echo "❌ upload-complete expected status=ready, got: ${complete_json}" >&2; exit 1; }

  if [[ -n "${tags_json}" ]]; then
    curl_json_or_die PATCH "${API_BASE}/v1/me/videos/${video_id}" \
      -H "${creator_auth}" -H 'content-type: application/json' -H 'accept: application/json' \
      -d "{\"tags\":${tags_json}}" >/dev/null
  fi

  printf '%s' "${video_id}"
}

publish_video() {
  local video_id="$1"
  curl_expect_code 200 POST "${API_BASE}/v1/videos/${video_id}/publish" -H "${admin_auth}"
}

upload_captions_en_vtt() {
  local video_id="$1"
  local cap_file="${tmpdir}/iter8.en.vtt"
  cat >"${cap_file}" <<'EOF'
WEBVTT

00:00.000 --> 00:01.000
hello from iter8 seed
EOF

  up_json="$(curl_json_or_die POST "${API_BASE}/v1/me/videos/${video_id}/captions/upload-url" \
    -H "${creator_auth}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"lang":"en","label":"English","contentType":"text/vtt"}')"
  cap_upload_id="$(json_get uploadId <<<"${up_json}")"
  cap_put_url="$(json_get url <<<"${up_json}")"
  [[ -n "${cap_upload_id}" && -n "${cap_put_url}" ]] || { echo "❌ captions upload-url failed: ${up_json}" >&2; exit 1; }
  require_nginx_presign "${cap_put_url}"

  cap_put_code="$(curl -sS -o /dev/null -w '%{http_code}' -X PUT -H 'Content-Type: text/vtt' --upload-file "${cap_file}" "${cap_put_url}")"
  if [[ "${cap_put_code}" != "200" && "${cap_put_code}" != "204" ]]; then
    echo "❌ captions PUT upload failed: http ${cap_put_code}" >&2
    exit 1
  fi

  complete_json="$(curl_json_or_die POST "${API_BASE}/v1/me/videos/${video_id}/captions/upload-complete" \
    -H "${creator_auth}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"uploadId\":\"${cap_upload_id}\"}")"
  if ! printf '%s' "${complete_json}" | tr -d '\n' | grep -q '"ok":true'; then
    echo "❌ captions upload-complete expected {ok:true}, got:" >&2
    echo "${complete_json}" >&2
    exit 1
  fi

  # As the owner, captions should be readable even before publish.
  caps_list_json="$(curl_json_or_die GET "${API_BASE}/v1/videos/${video_id}/captions" -H "${creator_auth}")"
  caps_count="$(json_len items <<<"${caps_list_json}")"
  if [[ "${caps_count}" -lt 1 ]]; then
    echo "❌ expected captions list items.length>=1, got:" >&2
    echo "${caps_list_json}" >&2
    exit 1
  fi
}

echo "▶ seed F112: published video with captions"
captions_video_id="$(create_ready_video "QA Iter8 Captions $(date +%s)" "seeded for F112 transcript/captions" '["qa-iter8","qa-captions"]')"
upload_captions_en_vtt "${captions_video_id}"
publish_video "${captions_video_id}"
curl_json_or_die GET "${API_BASE}/v1/videos/${captions_video_id}/captions" >/dev/null
echo "f112_video_id=${captions_video_id}"

echo "▶ seed F117/F118: notifications item after lastSeen"
notif_video_id="$(create_ready_video "QA Iter8 Notif $(date +%s)" "seeded for F117/F118 notifications" '["qa-iter8","qa-notifications"]')"
curl_expect_code 204 PUT "${API_BASE}/v1/me/following/${creator_user_id}" -H "${admin_auth}"
curl_expect_code 200 PATCH "${API_BASE}/v1/me/following/${creator_user_id}" -H "${admin_auth}" \
  -H 'content-type: application/json' -H 'accept: application/json' \
  -d '{"notifyEnabled":true}'
curl_expect_code 204 POST "${API_BASE}/v1/me/notifications/mark-all-seen" -H "${admin_auth}"
sleep 2
publish_video "${notif_video_id}"
notifications_json="$(curl_json_or_die GET "${API_BASE}/v1/me/notifications?limit=5" -H "${admin_auth}")"
notifications_count="$(json_len items <<<"${notifications_json}")"
if [[ "${notifications_count}" -lt 1 ]]; then
  echo "❌ expected notifications items.length>=1 after seeding, got:" >&2
  echo "${notifications_json}" >&2
  exit 1
fi
echo "f117_video_id=${notif_video_id}"

if [[ "${BULK_COUNT}" != "0" ]]; then
  if ! [[ "${BULK_COUNT}" =~ ^[0-9]+$ ]]; then
    echo "❌ --bulk-count must be an integer, got: ${BULK_COUNT}" >&2
    exit 2
  fi

  echo "▶ seed F119: ${BULK_COUNT} published videos tagged qa-bulk-add"
  i=1
  while [[ "${i}" -le "${BULK_COUNT}" ]]; do
    vid="$(create_ready_video "QA Bulk Add ${i} $(date +%s)" "seeded for F119 bulk add dataset" '["qa-bulk-add"]')"
    publish_video "${vid}"
    i=$(( i + 1 ))
  done

  # Quick sanity: tag index should show qa-bulk-add with a positive count (public endpoint).
  tags_json="$(curl_json_or_die GET "${API_BASE}/v1/tags?limit=200&q=qa-bulk-add")"
  if ! printf '%s' "${tags_json}" | tr -d '\n' | grep -q '"tag":"qa-bulk-add"'; then
    echo "❌ expected /v1/tags?q=qa-bulk-add to include the tag after seeding, got:" >&2
    echo "${tags_json}" >&2
    exit 1
  fi
fi

echo "✅ iter8 seed ok"
echo "creator_email=${creator_email}"
echo "creator_user_id=${creator_user_id}"
