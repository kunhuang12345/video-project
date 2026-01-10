#!/usr/bin/env sh
set -eu

API_BASE_URL="${API_BASE_URL:-http://api:8080}"
WEB_BASE_URL="${WEB_BASE_URL:-http://web:3000}"
MINIO_BASE_URL="${MINIO_BASE_URL:-http://minio:9000}"
MINIO_BASE_URL="${MINIO_BASE_URL%/}"

SEED_DEMO="${SEED_DEMO:-true}"
SEED_DEMO_VIDEO_ID="${SEED_DEMO_VIDEO_ID:-00000000-0000-4000-8000-000000000001}"

AUTH_BOOTSTRAP_EMAIL="${AUTH_BOOTSTRAP_EMAIL:-}"
AUTH_BOOTSTRAP_PASSWORD="${AUTH_BOOTSTRAP_PASSWORD:-}"

# Admin auth: bearer preferred; legacy x-admin-key fallback is controlled by ALLOW_ADMIN_KEY.
ADMIN_LOGIN_EMAIL="${ADMIN_LOGIN_EMAIL:-}"
ADMIN_LOGIN_PASSWORD="${ADMIN_LOGIN_PASSWORD:-}"
ADMIN_BEARER_TOKEN="${ADMIN_BEARER_TOKEN:-}"
ALLOW_ADMIN_KEY="${ALLOW_ADMIN_KEY:-1}"

# P45 (merged Phase4+Phase5) opt-in checks (disabled by default to avoid false positives until endpoints land).
EXPECT_NO_X_ADMIN_KEY="${EXPECT_NO_X_ADMIN_KEY:-0}"

EXPECT_P45_REGISTER="${EXPECT_P45_REGISTER:-0}"
EXPECT_P45_INVITE_ADMIN_CREATE="${EXPECT_P45_INVITE_ADMIN_CREATE:-0}"
INVITE_CODE="${INVITE_CODE:-}"

EXPECT_P45_PROFILE="${EXPECT_P45_PROFILE:-0}"
EXPECT_P45_PASSWORD_CHANGE="${EXPECT_P45_PASSWORD_CHANGE:-0}"
NEW_PASSWORD="${NEW_PASSWORD:-p45_new_password_123}"

EXPECT_P45_AVATAR="${EXPECT_P45_AVATAR:-0}"
AVATAR_MAX_BYTES="${AVATAR_MAX_BYTES:-5000000}"
AVATAR_ACCEPT_TYPES="${AVATAR_ACCEPT_TYPES:-image/webp,image/jpeg}"
# Legacy alias (docs/older scripts): AVATAR_CONTENT_TYPES behaves like AVATAR_ACCEPT_TYPES.
AVATAR_CONTENT_TYPES="${AVATAR_CONTENT_TYPES:-${AVATAR_ACCEPT_TYPES}}"
AVATAR_OK_FILE="${AVATAR_OK_FILE:-/seed/demo.jpg}"

EXPECT_P45_ADMIN_RBAC="${EXPECT_P45_ADMIN_RBAC:-0}"
EXPECT_P45_ADMIN_PROVISIONING="${EXPECT_P45_ADMIN_PROVISIONING:-0}"

# Optional Phase 3 gate (enable only when worker is running; e.g. compose --profile phase3):
EXPECT_THUMBNAILS="${EXPECT_THUMBNAILS:-0}"
THUMBNAIL_MAX_WAIT_SECONDS="${THUMBNAIL_MAX_WAIT_SECONDS:-60}"
THUMBNAIL_ACCEPT_TYPES="${THUMBNAIL_ACCEPT_TYPES:-image/webp,image/jpeg}"

# Phase 6 (Playback & Library UX) opt-in gates (disabled by default until promoted).
EXPECT_P6_WATCH_LATER="${EXPECT_P6_WATCH_LATER:-0}"
EXPECT_P6_CONTINUE_WATCHING="${EXPECT_P6_CONTINUE_WATCHING:-0}"
EXPECT_P6_RESUME="${EXPECT_P6_RESUME:-0}"

# Phase 2 (Watch) opt-in gate (disabled by default until promoted).
EXPECT_P2_WATCH_VIDEO_GROUPS="${EXPECT_P2_WATCH_VIDEO_GROUPS:-0}"

# P3 (post P0–P7): Studio + Library opt-in gates (disabled by default until promoted).
EXPECT_P3_STUDIO="${EXPECT_P3_STUDIO:-0}"
EXPECT_P3_STUDIO_STATUS_FILTER="${EXPECT_P3_STUDIO_STATUS_FILTER:-0}"
EXPECT_P3_STUDIO_EDIT="${EXPECT_P3_STUDIO_EDIT:-0}"
EXPECT_P3_LIBRARY_META="${EXPECT_P3_LIBRARY_META:-0}"
EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER="${EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER:-0}"

# Phase 7 (Groups + Unified Home/Search) opt-in gates (disabled by default until promoted).
EXPECT_P7_GROUP_COVER="${EXPECT_P7_GROUP_COVER:-0}"
EXPECT_P7_PAGINATION="${EXPECT_P7_PAGINATION:-0}"
EXPECT_P7_ADMIN="${EXPECT_P7_ADMIN:-0}"
P7_BAD_CURSOR="${P7_BAD_CURSOR:-not-base64}"
P7_MAX_LIMIT="${P7_MAX_LIMIT:-200}"

# Iteration 1 opt-in gates (disabled by default).
EXPECT_ITER1_TAGS="${EXPECT_ITER1_TAGS:-0}"
EXPECT_ITER1_DOWNLOAD_URL="${EXPECT_ITER1_DOWNLOAD_URL:-0}"

# Iteration 2 opt-in gates (disabled by default).
EXPECT_ITER2_GROUP_ORDER="${EXPECT_ITER2_GROUP_ORDER:-0}"
EXPECT_ITER2_GROUP_COVER="${EXPECT_ITER2_GROUP_COVER:-0}"
EXPECT_ITER2_PUBLISH_REQUESTS="${EXPECT_ITER2_PUBLISH_REQUESTS:-0}"
EXPECT_ITER2_CAPTIONS="${EXPECT_ITER2_CAPTIONS:-0}"
EXPECT_ITER2_STORYBOARD="${EXPECT_ITER2_STORYBOARD:-0}"
EXPECT_ITER2_SEARCH_FILTERS="${EXPECT_ITER2_SEARCH_FILTERS:-0}"
EXPECT_ITER2_FOLLOWED_TAGS="${EXPECT_ITER2_FOLLOWED_TAGS:-0}"
EXPECT_ITER2_CHANNEL_PROFILE="${EXPECT_ITER2_CHANNEL_PROFILE:-0}"
EXPECT_ITER2_AUDIT_LOG="${EXPECT_ITER2_AUDIT_LOG:-0}"

# Iteration 3 opt-in gates (disabled by default).
EXPECT_ITER3_CHAPTERS="${EXPECT_ITER3_CHAPTERS:-0}"
EXPECT_ITER3_SUGGEST="${EXPECT_ITER3_SUGGEST:-0}"
EXPECT_ITER3_TAGS_SORT="${EXPECT_ITER3_TAGS_SORT:-0}"
EXPECT_ITER3_TAG_CREATORS="${EXPECT_ITER3_TAG_CREATORS:-0}"
EXPECT_ITER3_USER_TOP_TAGS="${EXPECT_ITER3_USER_TOP_TAGS:-0}"
EXPECT_ITER3_FEATURED="${EXPECT_ITER3_FEATURED:-0}"
EXPECT_ITER3_ADMIN_FEATURED="${EXPECT_ITER3_ADMIN_FEATURED:-0}"
EXPECT_ITER3_PLAYLISTS="${EXPECT_ITER3_PLAYLISTS:-0}"

# Iteration 4 opt-in gates (disabled by default).
EXPECT_ITER4_PLAYLIST_VISIBILITY="${EXPECT_ITER4_PLAYLIST_VISIBILITY:-0}"
EXPECT_ITER4_NEW_RELEASES="${EXPECT_ITER4_NEW_RELEASES:-0}"
EXPECT_ITER4_TAG_BUNDLES="${EXPECT_ITER4_TAG_BUNDLES:-0}"
EXPECT_ITER4_FEATURED_VIDEO="${EXPECT_ITER4_FEATURED_VIDEO:-0}"
EXPECT_ITER4_MODERATION_HIDE="${EXPECT_ITER4_MODERATION_HIDE:-0}"

# Iteration 5 opt-in gates (disabled by default).
EXPECT_ITER5_LIKES="${EXPECT_ITER5_LIKES:-0}"
EXPECT_ITER5_FOLLOWS="${EXPECT_ITER5_FOLLOWS:-0}"
EXPECT_ITER5_SUBSCRIPTIONS="${EXPECT_ITER5_SUBSCRIPTIONS:-0}"
EXPECT_ITER5_PLAYLIST_DESCRIPTION="${EXPECT_ITER5_PLAYLIST_DESCRIPTION:-0}"
EXPECT_ITER5_ADMIN_SOCIAL_DIAGNOSTICS="${EXPECT_ITER5_ADMIN_SOCIAL_DIAGNOSTICS:-0}"

# Iteration 6 opt-in gates (disabled by default).
EXPECT_ITER6_HISTORY="${EXPECT_ITER6_HISTORY:-0}"
EXPECT_ITER6_SUBSCRIPTIONS_FILTERS="${EXPECT_ITER6_SUBSCRIPTIONS_FILTERS:-0}"
EXPECT_ITER6_NOTIFICATIONS="${EXPECT_ITER6_NOTIFICATIONS:-0}"
EXPECT_ITER6_CHANNEL_BANNER="${EXPECT_ITER6_CHANNEL_BANNER:-0}"
EXPECT_ITER6_SEARCH_UNWATCHED="${EXPECT_ITER6_SEARCH_UNWATCHED:-0}"
EXPECT_ITER6_SESSIONS="${EXPECT_ITER6_SESSIONS:-0}"
EXPECT_ITER6_PLAYLIST_DUPLICATE="${EXPECT_ITER6_PLAYLIST_DUPLICATE:-0}"

# Iteration 7 opt-in gates (disabled by default).
EXPECT_ITER7_FEATURED_PLAYLIST="${EXPECT_ITER7_FEATURED_PLAYLIST:-0}"

# Iteration 8 opt-in gates (disabled by default).
EXPECT_ITER8_UPDATES_SEED="${EXPECT_ITER8_UPDATES_SEED:-0}"

tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT INT TERM

http_code() {
  curl -sS -o /dev/null -w '%{http_code}' "$@"
}

fetch_code_and_body() {
  # usage: fetch_code_and_body <out_file> [curl args...]
  out="$1"
  shift
  curl -sS -o "${out}" -w '%{http_code}' "$@"
}

extract_json_string() {
  # naive JSON string extraction: extract value of a top-level key (no escapes)
  # usage: extract_json_string token "$json"
  key="$1"
  json="$2"
  printf '%s' "$json" | sed -n "s/.*\"${key}\":\"\\([^\"]*\\)\".*/\\1/p" | head -n 1
}

extract_video_field_string() {
  # Extract a string field value from the object that matches the given videoId.
  # Very naive (no escapes), but good enough for smoke.
  # usage: extract_video_field_string "$video_id" thumbnailUrl "$json"
  vid="$1"
  key="$2"
  json="$3"
  printf '%s' "$json" | tr -d '\n' | sed -n "s/.*\"videoId\":\"${vid}\"[^}]*\"${key}\":\"\\([^\"]*\\)\".*/\\1/p" | head -n 1
}

json_has_true() {
  # usage: json_has_true isAdmin "$json"
  key="$1"
  json="$2"
  printf '%s' "$json" | tr -d '\n' | grep -q "\"${key}\":true"
}

admin_auth_header=""
admin_login() {
  email="$1"
  password="$2"
  login_code="$(curl -sS -D "${tmpdir}/admin.login.headers" -o "${tmpdir}/admin.login.json" -w '%{http_code}' \
    -X POST "${API_BASE_URL}/v1/auth/login" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"email\":\"${email}\",\"password\":\"${password}\"}")"
  [ "${login_code}" = "200" ] || return 1
  if grep -qi '^set-cookie:' "${tmpdir}/admin.login.headers"; then
    echo "❌ admin login returned Set-Cookie header (cookie sessions are out-of-scope)" >&2
    return 1
  fi
  token="$(extract_json_string token "$(cat "${tmpdir}/admin.login.json")")"
  [ -n "${token}" ] || return 1
  admin_auth_header="authorization: Bearer ${token}"
  return 0
}

admin_try_setup_bearer() {
  admin_auth_header=""
  if [ -n "${ADMIN_BEARER_TOKEN}" ]; then
    admin_auth_header="authorization: Bearer ${ADMIN_BEARER_TOKEN}"
  elif [ -n "${ADMIN_LOGIN_EMAIL}" ] && [ -n "${ADMIN_LOGIN_PASSWORD}" ]; then
    admin_login "${ADMIN_LOGIN_EMAIL}" "${ADMIN_LOGIN_PASSWORD}" || admin_auth_header=""
  fi

  # Optional fallback: if your bootstrap user is also an admin in your env.
  if [ -z "${admin_auth_header}" ] && [ -n "${AUTH_BOOTSTRAP_EMAIL}" ] && [ -n "${AUTH_BOOTSTRAP_PASSWORD}" ]; then
    admin_login "${AUTH_BOOTSTRAP_EMAIL}" "${AUTH_BOOTSTRAP_PASSWORD}" || admin_auth_header=""
  fi

  # Verify bearer token actually works for admin endpoints; otherwise clear it and let legacy fallback handle.
  if [ -n "${admin_auth_header}" ]; then
    if ! curl -fsS -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/videos?limit=1&status=all" >/dev/null 2>&1; then
      admin_auth_header=""
    fi
  fi
}

require_admin_bearer() {
  if [ -z "${admin_auth_header}" ]; then
    echo "❌ P45 checks require bearer admin auth; set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN (or ensure AUTH_BOOTSTRAP_* is admin)" >&2
    exit 1
  fi
}

admin_bearer_curl() {
  # usage: admin_bearer_curl [curl args...]
  require_admin_bearer
  curl -fsS -H "${admin_auth_header}" "$@"
}

admin_bearer_http_code() {
  # usage: admin_bearer_http_code [curl args...]
  require_admin_bearer
  http_code -H "${admin_auth_header}" "$@"
}

admin_curl() {
  # usage: admin_curl [curl args...]
  if [ -n "${admin_auth_header}" ]; then
    curl -fsS -H "${admin_auth_header}" "$@"
  elif [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ]; then
    curl -fsS -H "x-admin-key: ${ADMIN_KEY}" "$@"
  else
    curl -fsS "$@"
  fi
}

admin_http_code() {
  # usage: admin_http_code [curl args...]
  if [ -n "${admin_auth_header}" ]; then
    http_code -H "${admin_auth_header}" "$@"
  elif [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ]; then
    http_code -H "x-admin-key: ${ADMIN_KEY}" "$@"
  else
    http_code "$@"
  fi
}

is_4xx() {
  code="$1"
  case "$code" in
    4??) return 0 ;;
    *) return 1 ;;
  esac
}

p7_expect_bad_cursor() {
  name="$1"
  out="$2"
  shift 2

  code="$(fetch_code_and_body "${out}" "$@")"
  if [ "${code}" != "400" ]; then
    echo "❌ ${name}: expected 400 for invalid cursor, got ${code}" >&2
    cat "${out}" >&2 || true
    exit 1
  fi

  body="$(cat "${out}")"
  err="$(extract_json_string error "${body}")"
  if [ "${err}" != "BAD_CURSOR" ] && ! printf '%s' "${body}" | grep -q 'BAD_CURSOR'; then
    echo "❌ ${name}: expected error=BAD_CURSOR (or body contains BAD_CURSOR)" >&2
    cat "${out}" >&2 || true
    exit 1
  fi
}

p7_expect_limit_invalid_400() {
  name="$1"
  out="$2"
  shift 2

  code="$(fetch_code_and_body "${out}" "$@")"
  if [ "${code}" != "400" ]; then
    echo "❌ ${name}: expected 400 for invalid limit, got ${code}" >&2
    cat "${out}" >&2 || true
    exit 1
  fi
}

p7_expect_limit_clamp_200() {
  name="$1"
  out="$2"
  shift 2

  code="$(fetch_code_and_body "${out}" "$@")"
  if [ "${code}" != "200" ]; then
    echo "❌ ${name}: expected 200 for limit>${P7_MAX_LIMIT} (clamp), got ${code}" >&2
    cat "${out}" >&2 || true
    exit 1
  fi
}

thumbnail_wait() {
  # usage: thumbnail_wait "$video_id"
  vid="$1"

  if [ "${EXPECT_THUMBNAILS}" != "1" ]; then
    echo "ℹ thumbnails gate disabled (EXPECT_THUMBNAILS=${EXPECT_THUMBNAILS})"
    return 0
  fi

  echo "▶ thumbnails gate (opt-in): wait up to ${THUMBNAIL_MAX_WAIT_SECONDS}s for thumbnailUrl"

  now="$(date +%s)"
  deadline=$((now + THUMBNAIL_MAX_WAIT_SECONDS))
  thumb_url=""
  while [ "$(date +%s)" -lt "$deadline" ]; do
    body="$(admin_curl "${API_BASE_URL}/v1/admin/videos?limit=100&status=all" || true)"
    thumb_url="$(extract_video_field_string "${vid}" thumbnailUrl "${body}")"
    [ -n "${thumb_url}" ] && break
    sleep 2
  done

  if [ -z "${thumb_url}" ]; then
    echo "❌ EXPECT_THUMBNAILS=1 but thumbnailUrl still missing after wait" >&2
    exit 1
  fi

  # Fetch thumbnail via Host-header trick (presigned URL signed for public host like localhost:${MINIO_PORT}).
  without_scheme="${thumb_url#http://}"
  without_scheme="${without_scheme#https://}"
  signed_host="${without_scheme%%/*}"
  rest="${without_scheme#*/}"
  if [ -z "${signed_host}" ] || [ "${rest}" = "${without_scheme}" ]; then
    echo "❌ could not parse thumbnail url host/path:" >&2
    echo "${thumb_url}" >&2
    exit 1
  fi
  path_query="/${rest}"

  headers_file="${tmpdir}/thumb.headers"
  rm -f "${headers_file}"
  curl -fsSL -D "${headers_file}" -H "Host: ${signed_host}" "${MINIO_BASE_URL}${path_query}" -o /dev/null

  ct="$(grep -i '^content-type:' "${headers_file}" | head -n 1 | tr -d '\r' | cut -d' ' -f2-)"
  if [ -z "${ct}" ]; then
    echo "❌ missing Content-Type on thumbnail response" >&2
    cat "${headers_file}" >&2 || true
    exit 1
  fi

  ok="false"
  oldifs="${IFS}"
  IFS=','
  for t in ${THUMBNAIL_ACCEPT_TYPES}; do
    if [ "${ct}" = "${t}" ] || printf '%s' "${ct}" | grep -qi "^${t}\\b"; then
      ok="true"
      break
    fi
  done
  IFS="${oldifs}"

  if [ "${ok}" != "true" ]; then
    echo "❌ unexpected thumbnail Content-Type: ${ct} (accept: ${THUMBNAIL_ACCEPT_TYPES})" >&2
    exit 1
  fi

  echo "✅ thumbnails gate ok (${ct})"
}

echo "== Vedio smoke =="
echo "API_BASE_URL=${API_BASE_URL}"
echo "WEB_BASE_URL=${WEB_BASE_URL}"
echo "MINIO_BASE_URL=${MINIO_BASE_URL}"
echo "EXPECT_THUMBNAILS=${EXPECT_THUMBNAILS}"
echo "EXPECT_P2_WATCH_VIDEO_GROUPS=${EXPECT_P2_WATCH_VIDEO_GROUPS}"
echo "EXPECT_P3_STUDIO=${EXPECT_P3_STUDIO}"
echo "EXPECT_P3_STUDIO_STATUS_FILTER=${EXPECT_P3_STUDIO_STATUS_FILTER}"
echo "EXPECT_P3_STUDIO_EDIT=${EXPECT_P3_STUDIO_EDIT}"
echo "EXPECT_P3_LIBRARY_META=${EXPECT_P3_LIBRARY_META}"
echo "EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER=${EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER}"
echo "EXPECT_P7_GROUP_COVER=${EXPECT_P7_GROUP_COVER}"
echo "EXPECT_P7_PAGINATION=${EXPECT_P7_PAGINATION}"
echo "EXPECT_P7_ADMIN=${EXPECT_P7_ADMIN}"
echo "EXPECT_ITER1_TAGS=${EXPECT_ITER1_TAGS}"
echo "EXPECT_ITER1_DOWNLOAD_URL=${EXPECT_ITER1_DOWNLOAD_URL}"
echo "EXPECT_ITER2_GROUP_ORDER=${EXPECT_ITER2_GROUP_ORDER}"
echo "EXPECT_ITER2_GROUP_COVER=${EXPECT_ITER2_GROUP_COVER}"
echo "EXPECT_ITER2_PUBLISH_REQUESTS=${EXPECT_ITER2_PUBLISH_REQUESTS}"
echo "EXPECT_ITER2_CAPTIONS=${EXPECT_ITER2_CAPTIONS}"
echo "EXPECT_ITER2_STORYBOARD=${EXPECT_ITER2_STORYBOARD}"
echo "EXPECT_ITER2_SEARCH_FILTERS=${EXPECT_ITER2_SEARCH_FILTERS}"
echo "EXPECT_ITER2_FOLLOWED_TAGS=${EXPECT_ITER2_FOLLOWED_TAGS}"
echo "EXPECT_ITER2_CHANNEL_PROFILE=${EXPECT_ITER2_CHANNEL_PROFILE}"
echo "EXPECT_ITER2_AUDIT_LOG=${EXPECT_ITER2_AUDIT_LOG}"
echo "EXPECT_ITER3_CHAPTERS=${EXPECT_ITER3_CHAPTERS}"
echo "EXPECT_ITER3_SUGGEST=${EXPECT_ITER3_SUGGEST}"
echo "EXPECT_ITER3_TAGS_SORT=${EXPECT_ITER3_TAGS_SORT}"
echo "EXPECT_ITER3_TAG_CREATORS=${EXPECT_ITER3_TAG_CREATORS}"
echo "EXPECT_ITER3_USER_TOP_TAGS=${EXPECT_ITER3_USER_TOP_TAGS}"
echo "EXPECT_ITER3_FEATURED=${EXPECT_ITER3_FEATURED}"
echo "EXPECT_ITER3_ADMIN_FEATURED=${EXPECT_ITER3_ADMIN_FEATURED}"
echo "EXPECT_ITER3_PLAYLISTS=${EXPECT_ITER3_PLAYLISTS}"
echo "EXPECT_ITER4_PLAYLIST_VISIBILITY=${EXPECT_ITER4_PLAYLIST_VISIBILITY}"
echo "EXPECT_ITER4_NEW_RELEASES=${EXPECT_ITER4_NEW_RELEASES}"
echo "EXPECT_ITER4_TAG_BUNDLES=${EXPECT_ITER4_TAG_BUNDLES}"
echo "EXPECT_ITER4_FEATURED_VIDEO=${EXPECT_ITER4_FEATURED_VIDEO}"
echo "EXPECT_ITER4_MODERATION_HIDE=${EXPECT_ITER4_MODERATION_HIDE}"
echo "EXPECT_ITER5_LIKES=${EXPECT_ITER5_LIKES}"
echo "EXPECT_ITER5_FOLLOWS=${EXPECT_ITER5_FOLLOWS}"
echo "EXPECT_ITER5_SUBSCRIPTIONS=${EXPECT_ITER5_SUBSCRIPTIONS}"
echo "EXPECT_ITER5_PLAYLIST_DESCRIPTION=${EXPECT_ITER5_PLAYLIST_DESCRIPTION}"
echo "EXPECT_ITER5_ADMIN_SOCIAL_DIAGNOSTICS=${EXPECT_ITER5_ADMIN_SOCIAL_DIAGNOSTICS}"
echo "EXPECT_ITER6_HISTORY=${EXPECT_ITER6_HISTORY}"
echo "EXPECT_ITER6_SUBSCRIPTIONS_FILTERS=${EXPECT_ITER6_SUBSCRIPTIONS_FILTERS}"
echo "EXPECT_ITER6_NOTIFICATIONS=${EXPECT_ITER6_NOTIFICATIONS}"
echo "EXPECT_ITER6_CHANNEL_BANNER=${EXPECT_ITER6_CHANNEL_BANNER}"
echo "EXPECT_ITER6_SEARCH_UNWATCHED=${EXPECT_ITER6_SEARCH_UNWATCHED}"
echo "EXPECT_ITER6_SESSIONS=${EXPECT_ITER6_SESSIONS}"
echo "EXPECT_ITER6_PLAYLIST_DUPLICATE=${EXPECT_ITER6_PLAYLIST_DUPLICATE}"
echo "EXPECT_ITER7_FEATURED_PLAYLIST=${EXPECT_ITER7_FEATURED_PLAYLIST}"
echo "EXPECT_ITER8_UPDATES_SEED=${EXPECT_ITER8_UPDATES_SEED}"

echo "▶ api health"
curl -fsS "${API_BASE_URL}/healthz" >/dev/null 2>&1 || curl -fsS "${API_BASE_URL}/health" >/dev/null

echo "▶ web proxy health"
curl -fsS "${WEB_BASE_URL}/api/healthz" >/dev/null 2>&1 || curl -fsS "${WEB_BASE_URL}/api/health" >/dev/null

echo "▶ minio ready"
curl -fsS "${MINIO_BASE_URL}/minio/health/ready" >/dev/null

echo "▶ guardrails: invalid input is 400 (not 500)"
[ "$(http_code "${API_BASE_URL}/v1/videos?limit=200")" = "200" ] || exit 1
[ "$(http_code "${API_BASE_URL}/v1/videos/not-a-uuid")" = "400" ] || exit 1
[ "$(http_code "${API_BASE_URL}/v1/videos/not-a-uuid/playback-url")" = "400" ] || exit 1

echo "▶ public list"
curl -fsS "${API_BASE_URL}/v1/videos?limit=1" >/dev/null

if [ "${ALLOW_ADMIN_KEY}" = "1" ]; then
  echo "▶ admin auth (bearer preferred; legacy x-admin-key allowed)"
else
  echo "▶ admin auth (bearer-only; x-admin-key disabled)"
fi
admin_try_setup_bearer
if [ -n "${admin_auth_header}" ]; then
  echo "✅ admin auth: bearer token"
elif [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ]; then
  echo "⚠ admin auth: deprecated x-admin-key fallback (ADMIN_KEY); merged P4+P5 target is bearer/admin-login only" >&2
else
  if [ "${ALLOW_ADMIN_KEY}" != "1" ]; then
    # Give a clearer failure reason when strict mode is enabled but auth endpoints are missing.
    strict_probe_code="$(http_code -X POST "${API_BASE_URL}/v1/auth/login" -H 'content-type: application/json' -d '{}')"
    if [ "${strict_probe_code}" = "404" ]; then
      echo "❌ strict admin mode requires bearer auth, but POST /v1/auth/login is 404 (not implemented/wired); expected gate to remain RED until auth + admin RBAC land" >&2
      exit 1
    fi
  fi
  if [ "${ALLOW_ADMIN_KEY}" = "1" ]; then
    echo "❌ admin auth missing; set ADMIN_LOGIN_EMAIL/PASSWORD (preferred) or ADMIN_BEARER_TOKEN; legacy: ADMIN_KEY" >&2
  else
    echo "❌ admin auth missing; set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN (x-admin-key/ADMIN_KEY disabled via ALLOW_ADMIN_KEY=0)" >&2
  fi
  exit 1
fi

if [ "${EXPECT_NO_X_ADMIN_KEY}" = "1" ]; then
  echo "▶ x-admin-key negative probe (must not authorize)"
  probe_code="$(http_code -H "x-admin-key: ${ADMIN_KEY:-__bogus__}" "${API_BASE_URL}/v1/admin/videos?limit=1&status=all")"
  case "${probe_code}" in
    401|403) : ;;
    *) echo "❌ x-admin-key must be rejected (expected 401/403, got ${probe_code})" >&2; exit 1 ;;
  esac
fi

echo "▶ admin list"
admin_curl "${API_BASE_URL}/v1/admin/videos?limit=1&status=all" >/dev/null
[ "$(admin_http_code "${API_BASE_URL}/v1/admin/videos?status=bogus")" = "400" ] || exit 1

auth_available="false"
auth_probe_code="$(http_code -X POST "${API_BASE_URL}/v1/auth/login" -H 'content-type: application/json' -d '{}')"
if [ "${auth_probe_code}" != "404" ]; then
  auth_available="true"
  echo "▶ auth detected (POST /v1/auth/login -> ${auth_probe_code})"
fi

auth_header=""
if [ "${auth_available}" = "true" ]; then
  echo "▶ auth gating: unauth upload writes must be denied (401/403)"
  unauth_code="$(http_code -X POST "${API_BASE_URL}/v1/videos" -H 'content-type: application/json' -d '{"title":"x","description":"y"}')"
  if [ "${unauth_code}" != "401" ] && [ "${unauth_code}" != "403" ]; then
    echo "❌ expected 401/403 for unauth POST /v1/videos, got ${unauth_code}" >&2
    exit 1
  fi

  if [ -z "${AUTH_BOOTSTRAP_EMAIL}" ] || [ -z "${AUTH_BOOTSTRAP_PASSWORD}" ]; then
    echo "❌ auth is enabled but AUTH_BOOTSTRAP_EMAIL/PASSWORD not set (needed for smoke login)" >&2
    exit 1
  fi

  echo "▶ login issues bearer token; MUST NOT set cookies (Phase 2 freeze)"
  login_code="$(curl -sS -D "${tmpdir}/login.headers" -o "${tmpdir}/login.json" -w '%{http_code}' \
    -X POST "${API_BASE_URL}/v1/auth/login" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"email\":\"${AUTH_BOOTSTRAP_EMAIL}\",\"password\":\"${AUTH_BOOTSTRAP_PASSWORD}\"}")"
  [ "${login_code}" = "200" ] || exit 1
  if grep -qi '^set-cookie:' "${tmpdir}/login.headers"; then
    echo "❌ login returned Set-Cookie header (cookie sessions are out-of-scope for Phase 2)" >&2
    exit 1
  fi
  login_json="$(cat "${tmpdir}/login.json")"
  token="$(extract_json_string token "${login_json}")"
  if [ -z "${token}" ]; then
    echo "❌ could not extract token from login response" >&2
    echo "${login_json}" >&2
    exit 1
  fi
  auth_header="authorization: Bearer ${token}"
fi

########################################
# P45 (merged Phase4+Phase5) opt-in gates
########################################

p45_reg_email=""
p45_reg_password=""
p45_reg_user_id=""
p45_reg_token=""
p45_reg_auth_header=""

p45_user_auth_header() {
  if [ -n "${p45_reg_auth_header}" ]; then
    printf '%s' "${p45_reg_auth_header}"
  elif [ -n "${auth_header}" ]; then
    printf '%s' "${auth_header}"
  else
    printf '%s' ""
  fi
}

p45_create_invite_code() {
  invite_json="$(admin_bearer_curl -X POST "${API_BASE_URL}/v1/admin/invite-codes" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"maxUses":5}')" || return 1
  invite_code="$(extract_json_string inviteCode "${invite_json}")"
  if [ -z "${invite_code}" ]; then
    echo "❌ could not extract inviteCode from admin invite-codes create response" >&2
    echo "${invite_json}" >&2
    exit 1
  fi

  # Admin UI depends on list + revoke routes; ensure list endpoint exists (avoid silent 404 regressions).
  invite_list_json="$(admin_bearer_curl "${API_BASE_URL}/v1/admin/invite-codes")" || return 1
  printf '%s' "${invite_list_json}" | grep -q "\"inviteCodeId\":\"${invite_code}\"" || {
    echo "❌ expected created invite code to appear in admin invite-codes list" >&2
    echo "${invite_list_json}" >&2
    exit 1
  }

  # Ensure revoke route exists without revoking the invite code needed for registration.
  revoke_json="$(admin_bearer_curl -X POST "${API_BASE_URL}/v1/admin/invite-codes" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"maxUses":1}')" || return 1
  revoke_code="$(extract_json_string inviteCode "${revoke_json}")"
  if [ -z "${revoke_code}" ]; then
    echo "❌ could not extract inviteCode for revoke test" >&2
    echo "${revoke_json}" >&2
    exit 1
  fi
  revoke_http_code="$(admin_bearer_http_code -X POST "${API_BASE_URL}/v1/admin/invite-codes/${revoke_code}/revoke")"
  if [ "${revoke_http_code}" != "200" ]; then
    echo "❌ expected revoke to return 200, got ${revoke_http_code}" >&2
    exit 1
  fi

  printf '%s' "${invite_code}"
}

p45_register_user() {
  if [ "${EXPECT_P45_REGISTER}" != "1" ]; then
    return 0
  fi

  if [ "${auth_available}" != "true" ]; then
    echo "❌ EXPECT_P45_REGISTER=1 requires auth endpoints (POST /v1/auth/login/register)" >&2
    exit 1
  fi

  if [ -z "${INVITE_CODE}" ] && [ "${EXPECT_P45_INVITE_ADMIN_CREATE}" = "1" ]; then
    echo "▶ P45 invite admin-create (opt-in)"
    INVITE_CODE="$(p45_create_invite_code)"
  fi

  if [ -z "${INVITE_CODE}" ]; then
    echo "❌ EXPECT_P45_REGISTER=1 requires INVITE_CODE (or EXPECT_P45_INVITE_ADMIN_CREATE=1)" >&2
    exit 1
  fi

  p45_reg_email="p45user+$(date +%s)@vedio.local"
  p45_reg_password="p45_password_123"

  echo "▶ P45 register (invalid invite -> stable 4xx; not 500)"
  invalid_code="$(http_code -X POST "${API_BASE_URL}/v1/auth/register" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"inviteCode\":\"invalid\",\"email\":\"${p45_reg_email}\",\"password\":\"${p45_reg_password}\"}")"
  if ! is_4xx "${invalid_code}"; then
    echo "❌ expected 4xx for invalid invite, got ${invalid_code}" >&2
    exit 1
  fi

  echo "▶ P45 register (valid invite -> 200 + no Set-Cookie)"
  reg_code="$(curl -sS -D "${tmpdir}/p45.register.headers" -o "${tmpdir}/p45.register.json" -w '%{http_code}' \
    -X POST "${API_BASE_URL}/v1/auth/register" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"inviteCode\":\"${INVITE_CODE}\",\"email\":\"${p45_reg_email}\",\"password\":\"${p45_reg_password}\"}")"
  [ "${reg_code}" = "200" ] || exit 1
  if grep -qi '^set-cookie:' "${tmpdir}/p45.register.headers"; then
    echo "❌ register returned Set-Cookie header (cookie sessions are out-of-scope)" >&2
    exit 1
  fi
  reg_json="$(cat "${tmpdir}/p45.register.json")"
  p45_reg_token="$(extract_json_string token "${reg_json}")"
  p45_reg_user_id="$(extract_json_string userId "${reg_json}")"
  if [ -z "${p45_reg_token}" ]; then
    echo "❌ could not extract token from register response" >&2
    echo "${reg_json}" >&2
    exit 1
  fi
  p45_reg_auth_header="authorization: Bearer ${p45_reg_token}"
}

p45_register_user

if [ "${EXPECT_P45_PROFILE}" = "1" ]; then
  if [ "${auth_available}" != "true" ]; then
    echo "❌ EXPECT_P45_PROFILE=1 requires auth/profile endpoints" >&2
    exit 1
  fi
  p45_user_header="$(p45_user_auth_header)"
  if [ -z "${p45_user_header}" ]; then
    echo "❌ EXPECT_P45_PROFILE=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  echo "▶ P45 profile me (GET/PATCH)"
  curl -fsS -H "${p45_user_header}" "${API_BASE_URL}/v1/profile/me" >/dev/null
  curl -fsS -X PATCH -H "${p45_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"displayName":"QA P45"}' "${API_BASE_URL}/v1/profile/me" >/dev/null
fi

if [ "${EXPECT_P45_PASSWORD_CHANGE}" = "1" ]; then
  if [ "${auth_available}" != "true" ]; then
    echo "❌ EXPECT_P45_PASSWORD_CHANGE=1 requires auth endpoints" >&2
    exit 1
  fi
  if [ -z "${p45_reg_email}" ] || [ -z "${p45_reg_password}" ] || [ -z "${p45_reg_token}" ]; then
    echo "❌ EXPECT_P45_PASSWORD_CHANGE=1 requires EXPECT_P45_REGISTER=1 (uses a newly registered test user)" >&2
    exit 1
  fi

  echo "▶ P45 password change keeps current session, revokes other sessions (opt-in)"
  token_a="${p45_reg_token}"
  auth_a="authorization: Bearer ${token_a}"

  login_b_code="$(curl -sS -D "${tmpdir}/p45.loginb.headers" -o "${tmpdir}/p45.loginb.json" -w '%{http_code}' \
    -X POST "${API_BASE_URL}/v1/auth/login" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"email\":\"${p45_reg_email}\",\"password\":\"${p45_reg_password}\"}")"
  [ "${login_b_code}" = "200" ] || exit 1
  if grep -qi '^set-cookie:' "${tmpdir}/p45.loginb.headers"; then
    echo "❌ login (tokenB) returned Set-Cookie header (cookie sessions are out-of-scope)" >&2
    exit 1
  fi
  token_b="$(extract_json_string token "$(cat "${tmpdir}/p45.loginb.json")")"
  [ -n "${token_b}" ] || exit 1

  change_code="$(http_code -X POST "${API_BASE_URL}/v1/auth/change-password" \
    -H "${auth_a}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"currentPassword\":\"${p45_reg_password}\",\"newPassword\":\"${NEW_PASSWORD}\"}")"
  [ "${change_code}" = "200" ] || exit 1

  [ "$(http_code -H "${auth_a}" "${API_BASE_URL}/v1/auth/me")" = "200" ] || exit 1
  b_code="$(http_code -H "authorization: Bearer ${token_b}" "${API_BASE_URL}/v1/auth/me")"
  if [ "${b_code}" != "401" ] && [ "${b_code}" != "403" ]; then
    echo "❌ expected tokenB to be revoked (401/403), got ${b_code}" >&2
    exit 1
  fi

  # Best-effort restore password so repeated runs are less surprising.
  http_code -X POST "${API_BASE_URL}/v1/auth/change-password" \
    -H "${auth_a}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"currentPassword\":\"${NEW_PASSWORD}\",\"newPassword\":\"${p45_reg_password}\"}" >/dev/null || true
fi

if [ "${EXPECT_P45_AVATAR}" = "1" ]; then
  if [ "${auth_available}" != "true" ]; then
    echo "❌ EXPECT_P45_AVATAR=1 requires auth endpoints" >&2
    exit 1
  fi
  p45_user_header="$(p45_user_auth_header)"
  if [ -z "${p45_user_header}" ]; then
    echo "❌ EXPECT_P45_AVATAR=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ ! -f "${AVATAR_OK_FILE}" ]; then
    echo "❌ EXPECT_P45_AVATAR=1 requires AVATAR_OK_FILE to exist (default: ${AVATAR_OK_FILE}); mount ./ops/seed to /seed in compose" >&2
    exit 1
  fi

  echo "▶ P45 avatar upload (presign -> PUT -> complete)"
  av_up_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/profile/avatar-upload-url" \
    -H "${p45_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"contentType":"image/jpeg"}')"
  av_upload_id="$(extract_json_string uploadId "${av_up_json}")"
  av_put_url="$(extract_json_string url "${av_up_json}")"
  if [ -z "${av_upload_id}" ] || [ -z "${av_put_url}" ]; then
    echo "❌ could not extract uploadId/url from avatar-upload-url response:" >&2
    echo "${av_up_json}" >&2
    exit 1
  fi

  av_put_without_scheme="${av_put_url#http://}"
  av_put_without_scheme="${av_put_without_scheme#https://}"
  av_put_signed_host="${av_put_without_scheme%%/*}"
  av_put_rest="${av_put_without_scheme#*/}"
  if [ -z "${av_put_signed_host}" ] || [ "${av_put_rest}" = "${av_put_without_scheme}" ]; then
    echo "❌ could not parse avatar put url host/path:" >&2
    echo "${av_put_url}" >&2
    exit 1
  fi
  av_put_path_query="/${av_put_rest}"

  curl -fsS -X PUT -H "Host: ${av_put_signed_host}" -H 'Content-Type: image/jpeg' --data-binary "@${AVATAR_OK_FILE}" "${MINIO_BASE_URL}${av_put_path_query}" >/dev/null
  complete_code="$(http_code -X POST "${API_BASE_URL}/v1/profile/avatar-upload-complete" \
    -H "${p45_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"uploadId\":\"${av_upload_id}\"}")"
  [ "${complete_code}" = "200" ] || exit 1

  echo "▶ P45 avatar negative probe: png must be rejected stable 4xx (recommended 415)"
  png_code="$(http_code -X POST "${API_BASE_URL}/v1/profile/avatar-upload-url" \
    -H "${p45_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"contentType":"image/png"}')"
  if ! is_4xx "${png_code}"; then
    echo "❌ expected 4xx for image/png avatar-upload-url, got ${png_code}" >&2
    exit 1
  fi
fi

if [ "${EXPECT_P45_ADMIN_RBAC}" = "1" ]; then
  if [ "${auth_available}" != "true" ]; then
    echo "❌ EXPECT_P45_ADMIN_RBAC=1 requires auth endpoints" >&2
    exit 1
  fi
  require_admin_bearer

  echo "▶ P45 admin RBAC: anon 401, non-admin 403, admin 200"
  anon_code="$(http_code "${API_BASE_URL}/v1/admin/users?limit=1&q=a")"
  if [ "${anon_code}" != "401" ] && [ "${anon_code}" != "403" ]; then
    echo "❌ expected anon admin endpoint to be 401/403, got ${anon_code}" >&2
    exit 1
  fi

  if [ -z "${p45_reg_auth_header}" ]; then
    echo "❌ EXPECT_P45_ADMIN_RBAC=1 requires a known non-admin user token (enable EXPECT_P45_REGISTER=1)" >&2
    exit 1
  fi
  non_admin_code="$(http_code -H "${p45_reg_auth_header}" "${API_BASE_URL}/v1/admin/users?limit=1&q=a")"
  if [ "${non_admin_code}" != "403" ]; then
    echo "❌ expected non-admin to get 403 on admin endpoints, got ${non_admin_code}" >&2
    exit 1
  fi

  [ "$(admin_bearer_http_code "${API_BASE_URL}/v1/admin/users?limit=1&q=a")" = "200" ] || exit 1

  if [ "${EXPECT_NO_X_ADMIN_KEY}" = "1" ]; then
    echo "▶ P45 negative probe: x-admin-key must NOT authorize (401/403; not 500)"
    x_code="$(http_code -H "x-admin-key: any" "${API_BASE_URL}/v1/admin/users?limit=1&q=a")"
    if [ "${x_code}" != "401" ] && [ "${x_code}" != "403" ]; then
      echo "❌ expected x-admin-key probe to be 401/403, got ${x_code}" >&2
      exit 1
    fi
  fi
fi

if [ "${EXPECT_P45_ADMIN_PROVISIONING}" = "1" ]; then
  if [ "${auth_available}" != "true" ]; then
    echo "❌ EXPECT_P45_ADMIN_PROVISIONING=1 requires auth endpoints" >&2
    exit 1
  fi
  require_admin_bearer
  if [ -z "${p45_reg_email}" ] || [ -z "${p45_reg_user_id}" ] || [ -z "${p45_reg_password}" ]; then
    echo "❌ EXPECT_P45_ADMIN_PROVISIONING=1 requires EXPECT_P45_REGISTER=1 (creates a target user to grant/revoke admin)" >&2
    exit 1
  fi

  echo "▶ P45 admin provisioning: grant/revoke + last-admin guard (best-effort)"
  target_user_id="${p45_reg_user_id}"

  [ "$(admin_bearer_http_code -X POST "${API_BASE_URL}/v1/admin/users/${target_user_id}/grant-admin")" = "200" ] || exit 1

  token_promoted_code="$(curl -sS -D "${tmpdir}/p45.promote.headers" -o "${tmpdir}/p45.promote.json" -w '%{http_code}' \
    -X POST "${API_BASE_URL}/v1/auth/login" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"email\":\"${p45_reg_email}\",\"password\":\"${p45_reg_password}\"}")"
  [ "${token_promoted_code}" = "200" ] || exit 1
  if grep -qi '^set-cookie:' "${tmpdir}/p45.promote.headers"; then
    echo "❌ login (post-grant) returned Set-Cookie header (cookie sessions are out-of-scope)" >&2
    exit 1
  fi
  promoted_token="$(extract_json_string token "$(cat "${tmpdir}/p45.promote.json")")"
  [ -n "${promoted_token}" ] || exit 1
  me_json="$(curl -fsS -H "authorization: Bearer ${promoted_token}" "${API_BASE_URL}/v1/auth/me")"
  json_has_true isAdmin "${me_json}" || { echo "❌ expected granted user to have isAdmin=true" >&2; exit 1; }

  [ "$(admin_bearer_http_code -X POST "${API_BASE_URL}/v1/admin/users/${target_user_id}/revoke-admin")" = "200" ] || exit 1
  me_json2="$(curl -fsS -H "authorization: Bearer ${promoted_token}" "${API_BASE_URL}/v1/auth/me")"
  if json_has_true isAdmin "${me_json2}"; then
    echo "❌ expected revoked user to have isAdmin=false" >&2
    exit 1
  fi

  all_users_code="$(admin_bearer_http_code "${API_BASE_URL}/v1/admin/users?limit=200")"
  if [ "${all_users_code}" = "200" ]; then
    all_users="$(admin_bearer_curl "${API_BASE_URL}/v1/admin/users?limit=200")"
    admin_count="$(printf '%s' "${all_users}" | tr -d '\n' | grep -o '\"isAdmin\":true' | wc -l | tr -d ' ')"
    if [ "${admin_count}" = "1" ]; then
      admin_me="$(curl -fsS -H "${admin_auth_header}" "${API_BASE_URL}/v1/auth/me")"
      admin_user_id="$(extract_json_string userId "${admin_me}")"
      [ -n "${admin_user_id}" ] || exit 1
      guard_code="$(admin_bearer_http_code -X POST "${API_BASE_URL}/v1/admin/users/${admin_user_id}/revoke-admin")"
      [ "${guard_code}" = "409" ] || { echo "❌ expected last-admin revoke to be 409, got ${guard_code}" >&2; exit 1; }
    fi
  fi
fi

########################################
# Phase 6 (Playback & Library UX) opt-in gates
########################################

p6_user_header="$(p45_user_auth_header)"
p6_seed_video_id="${SEED_DEMO_VIDEO_ID}"

if [ "${EXPECT_P6_WATCH_LATER}" = "1" ] || [ "${EXPECT_P6_CONTINUE_WATCHING}" = "1" ] || [ "${EXPECT_P6_RESUME}" = "1" ] || [ "${EXPECT_P3_LIBRARY_META}" = "1" ] || [ "${EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER}" = "1" ]; then
  if [ "${auth_available}" != "true" ]; then
    echo "❌ Phase 6 / P3 library gates require auth endpoints" >&2
    exit 1
  fi
  if [ -z "${p6_user_header}" ]; then
    echo "❌ Phase 6 / P3 library gates require a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ "${SEED_DEMO}" != "true" ]; then
    echo "❌ Phase 6 / P3 library gates expect SEED_DEMO=true (need a stable videoId to test)" >&2
    exit 1
  fi
fi

if [ "${EXPECT_P6_WATCH_LATER}" = "1" ]; then
  echo "▶ P6 watch later (PUT -> list -> DELETE)"
  [ "$(http_code -X PUT -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later/${p6_seed_video_id}")" = "200" ] || exit 1

  wl_json="$(curl -fsS -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later?limit=100")"
  printf '%s' "${wl_json}" | grep -q "\"videoId\":\"${p6_seed_video_id}\"" || { echo "❌ expected seed video to appear in watch-later list" >&2; exit 1; }

  [ "$(http_code -X DELETE -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later/${p6_seed_video_id}")" = "200" ] || exit 1
  wl_json2="$(curl -fsS -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later?limit=100")"
  if printf '%s' "${wl_json2}" | grep -q "\"videoId\":\"${p6_seed_video_id}\""; then
    echo "❌ expected seed video to be removed from watch-later list" >&2
    exit 1
  fi
fi

if [ "${EXPECT_P6_RESUME}" = "1" ]; then
  echo "▶ P6 resume (PUT progress -> GET progress)"
  [ "$(http_code -X PUT -H "${p6_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"positionSeconds":12,"durationSeconds":120}' \
    "${API_BASE_URL}/v1/me/watch-progress/${p6_seed_video_id}")" = "200" ] || exit 1

  prog_json="$(curl -fsS -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-progress/${p6_seed_video_id}")"
  printf '%s' "${prog_json}" | grep -q "\"positionSeconds\":12" || { echo "❌ expected watch-progress positionSeconds=12" >&2; echo "${prog_json}" >&2; exit 1; }
fi

if [ "${EXPECT_P6_CONTINUE_WATCHING}" = "1" ]; then
  echo "▶ P6 continue watching (PUT progress -> list -> complete clears)"
  [ "$(http_code -X PUT -H "${p6_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"positionSeconds":10,"durationSeconds":100}' \
    "${API_BASE_URL}/v1/me/watch-progress/${p6_seed_video_id}")" = "200" ] || exit 1

  cw_json="$(curl -fsS -H "${p6_user_header}" "${API_BASE_URL}/v1/me/continue-watching?limit=100")"
  printf '%s' "${cw_json}" | grep -q "\"videoId\":\"${p6_seed_video_id}\"" || { echo "❌ expected seed video to appear in continue-watching list" >&2; exit 1; }

  # Completion clears progress so it does not remain stuck in "continue".
  [ "$(http_code -X PUT -H "${p6_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"positionSeconds":100,"durationSeconds":100}' \
    "${API_BASE_URL}/v1/me/watch-progress/${p6_seed_video_id}")" = "200" ] || exit 1

  cw_json2="$(curl -fsS -H "${p6_user_header}" "${API_BASE_URL}/v1/me/continue-watching?limit=100")"
  if printf '%s' "${cw_json2}" | grep -q "\"videoId\":\"${p6_seed_video_id}\""; then
    echo "❌ expected completed video to be removed from continue-watching list" >&2
    exit 1
  fi

  prog_code="$(http_code -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-progress/${p6_seed_video_id}")"
  [ "${prog_code}" = "404" ] || { echo "❌ expected GET watch-progress to be 404 after completion, got ${prog_code}" >&2; exit 1; }
fi

if [ "${EXPECT_P3_LIBRARY_META}" = "1" ]; then
  echo "▶ P3 library metadata (opt-in): watch-later/continue-watching return video metadata"

  [ "$(http_code -X PUT -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later/${p6_seed_video_id}")" = "200" ] || exit 1
  wl_meta_json="$(curl -fsS -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later?limit=100")"
  printf '%s' "${wl_meta_json}" | grep -q "\"videoId\":\"${p6_seed_video_id}\"" || { echo "❌ expected seed video to appear in watch-later list (for P3 meta gate)" >&2; exit 1; }
  printf '%s' "${wl_meta_json}" | grep -q "\"title\"" || { echo "❌ expected watch-later items to include title (P3 meta gate)" >&2; echo "${wl_meta_json}" >&2; exit 1; }
  printf '%s' "${wl_meta_json}" | grep -q "\"thumbnailUrl\"" || { echo "❌ expected watch-later items to include thumbnailUrl (P3 meta gate)" >&2; echo "${wl_meta_json}" >&2; exit 1; }

  [ "$(http_code -X PUT -H "${p6_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"positionSeconds":10,"durationSeconds":100}' \
    "${API_BASE_URL}/v1/me/watch-progress/${p6_seed_video_id}")" = "200" ] || exit 1
  cw_meta_json="$(curl -fsS -H "${p6_user_header}" "${API_BASE_URL}/v1/me/continue-watching?limit=100")"
  printf '%s' "${cw_meta_json}" | grep -q "\"videoId\":\"${p6_seed_video_id}\"" || { echo "❌ expected seed video to appear in continue-watching list (for P3 meta gate)" >&2; exit 1; }
  printf '%s' "${cw_meta_json}" | grep -q "\"title\"" || { echo "❌ expected continue-watching items to include title (P3 meta gate)" >&2; echo "${cw_meta_json}" >&2; exit 1; }
  printf '%s' "${cw_meta_json}" | grep -q "\"thumbnailUrl\"" || { echo "❌ expected continue-watching items to include thumbnailUrl (P3 meta gate)" >&2; echo "${cw_meta_json}" >&2; exit 1; }

  # Best-effort cleanup so repeated runs remain stable.
  http_code -X DELETE -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later/${p6_seed_video_id}" >/dev/null || true
  http_code -X PUT -H "${p6_user_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"positionSeconds":100,"durationSeconds":100}' \
    "${API_BASE_URL}/v1/me/watch-progress/${p6_seed_video_id}" >/dev/null || true
fi

if [ "${EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER}" = "1" ]; then
  echo "▶ P3 library clear watch-later (opt-in): DELETE /v1/me/watch-later clears all"

  [ "$(http_code -X PUT -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later/${p6_seed_video_id}")" = "200" ] || exit 1
  clear_code="$(http_code -X DELETE -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later")"
  if [ "${clear_code}" != "200" ]; then
    echo "❌ expected 200 for DELETE /v1/me/watch-later, got ${clear_code}" >&2
    exit 1
  fi

  wl_after_json="$(curl -fsS -H "${p6_user_header}" "${API_BASE_URL}/v1/me/watch-later?limit=100")"
  if printf '%s' "${wl_after_json}" | grep -q "\"videoId\":\"${p6_seed_video_id}\""; then
    echo "❌ expected watch-later list to be cleared (seed video should not remain)" >&2
    echo "${wl_after_json}" >&2
    exit 1
  fi
fi

if [ "${SEED_DEMO}" != "true" ]; then
  echo "⚠ SEED_DEMO=${SEED_DEMO}; upload loop requires a source MP4; skipping" >&2
  echo "✅ smoke ok"
  exit 0
fi

echo "▶ seed playback-url presign reachable (use GET; HEAD may 403)"
seed_playback_json="$(curl -fsS "${API_BASE_URL}/v1/videos/${SEED_DEMO_VIDEO_ID}/playback-url")"
seed_playback_url="$(extract_json_string url "${seed_playback_json}")"
if [ -z "${seed_playback_url}" ]; then
  echo "❌ could not extract seed playback url from JSON:" >&2
  echo "${seed_playback_json}" >&2
  exit 1
fi

without_scheme="${seed_playback_url#http://}"
without_scheme="${without_scheme#https://}"
signed_host="${without_scheme%%/*}"
rest="${without_scheme#*/}"
if [ -z "${signed_host}" ] || [ "${rest}" = "${without_scheme}" ]; then
  echo "❌ could not parse seed playback url host/path:" >&2
  echo "${seed_playback_url}" >&2
  exit 1
fi
seed_path_query="/${rest}"

seed_tmp_mp4="${tmpdir}/seed.mp4"
curl -fsSL -H "Host: ${signed_host}" "${MINIO_BASE_URL}${seed_path_query}" -o "${seed_tmp_mp4}"

echo "▶ upload loop: create -> upload-url -> PUT -> upload-complete -> playback-url"
create_body='{"title":"QA smoke upload","description":"uploaded by ops/qa/smoke.sh"}'
if [ -n "${auth_header}" ]; then
  create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' -d "${create_body}")"
else
  create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" -H 'content-type: application/json' -H 'accept: application/json' -d "${create_body}")"
fi
video_id="$(extract_json_string videoId "${create_json}")"
if [ -z "${video_id}" ]; then
  echo "❌ could not extract videoId from create response" >&2
  echo "${create_json}" >&2
  exit 1
fi

if [ -n "${auth_header}" ]; then
  upload_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${video_id}/upload-url" -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' -d '{}')"
else
  upload_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${video_id}/upload-url" -H 'content-type: application/json' -H 'accept: application/json' -d '{}')"
fi
upload_id="$(extract_json_string uploadId "${upload_json}")"
put_url="$(extract_json_string url "${upload_json}")"
if [ -z "${upload_id}" ] || [ -z "${put_url}" ]; then
  echo "❌ could not extract uploadId/put url:" >&2
  echo "${upload_json}" >&2
  exit 1
fi

put_without_scheme="${put_url#http://}"
put_without_scheme="${put_without_scheme#https://}"
put_signed_host="${put_without_scheme%%/*}"
put_rest="${put_without_scheme#*/}"
if [ -z "${put_signed_host}" ] || [ "${put_rest}" = "${put_without_scheme}" ]; then
  echo "❌ could not parse put url host/path:" >&2
  echo "${put_url}" >&2
  exit 1
fi
put_path_query="/${put_rest}"

# Like playback URLs, presigned upload URLs are signed for the public host (usually localhost:${MINIO_PORT}).
# From inside Docker, we must still talk to MinIO (minio:9000) but preserve the signed Host header.
curl -fsS -X PUT -H "Host: ${put_signed_host}" -H 'Content-Type: video/mp4' --upload-file "${seed_tmp_mp4}" "${MINIO_BASE_URL}${put_path_query}" >/dev/null

complete_body="{\"uploadId\":\"${upload_id}\"}"
if [ -n "${auth_header}" ]; then
  complete_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${video_id}/upload-complete" -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' -d "${complete_body}")"
else
  complete_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${video_id}/upload-complete" -H 'content-type: application/json' -H 'accept: application/json' -d "${complete_body}")"
fi
status="$(extract_json_string status "${complete_json}")"
[ "${status}" = "ready" ] || exit 1

echo "▶ unlisted by default (not in public list until published)"
if curl -fsS "${API_BASE_URL}/v1/videos?limit=100" | grep -q "${video_id}"; then
  echo "❌ uploaded video unexpectedly appears in public list before publish" >&2
  exit 1
fi

if [ "${EXPECT_P3_STUDIO}" = "1" ] || [ "${EXPECT_P3_STUDIO_STATUS_FILTER}" = "1" ] || [ "${EXPECT_P3_STUDIO_EDIT}" = "1" ]; then
  if [ "${auth_available}" != "true" ]; then
    echo "❌ P3 Studio gates require auth endpoints" >&2
    exit 1
  fi
  if [ -z "${auth_header}" ]; then
    echo "❌ P3 Studio gates require a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
fi

if [ "${EXPECT_P3_STUDIO}" = "1" ]; then
  echo "▶ P3 Studio (opt-in): me/videos list + search + delete"

  p3_id="$(date +%s)"
  p3_title="qa p3 studio ${p3_id}"
  p3_create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${p3_title}\",\"description\":\"p3 studio gate\"}")"
  p3_video_id="$(extract_json_string videoId "${p3_create_json}")"
  if [ -z "${p3_video_id}" ]; then
    echo "❌ P3 Studio: could not extract videoId from create response" >&2
    echo "${p3_create_json}" >&2
    exit 1
  fi

  me_list_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/videos?limit=50&q=${p3_id}")"
  printf '%s' "${me_list_json}" | grep -q "\"videoId\":\"${p3_video_id}\"" || { echo "❌ P3 Studio: expected created video to appear in /v1/me/videos?q=${p3_id}" >&2; echo "${me_list_json}" >&2; exit 1; }
  printf '%s' "${me_list_json}" | grep -q "\"title\":\"${p3_title}\"" || { echo "❌ P3 Studio: expected /v1/me/videos to include title" >&2; echo "${me_list_json}" >&2; exit 1; }
  printf '%s' "${me_list_json}" | grep -q "\"createdAt\"" || { echo "❌ P3 Studio: expected /v1/me/videos items to include createdAt" >&2; echo "${me_list_json}" >&2; exit 1; }
  printf '%s' "${me_list_json}" | grep -q "\"status\"" || { echo "❌ P3 Studio: expected /v1/me/videos items to include status" >&2; echo "${me_list_json}" >&2; exit 1; }
  printf '%s' "${me_list_json}" | grep -q "\"thumbnailUrl\"" || { echo "❌ P3 Studio: expected /v1/me/videos items to include thumbnailUrl (string or null)" >&2; echo "${me_list_json}" >&2; exit 1; }

  del_code="$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/videos/${p3_video_id}")"
  [ "${del_code}" = "204" ] || { echo "❌ P3 Studio: expected 204 for DELETE /v1/me/videos/:id, got ${del_code}" >&2; exit 1; }
  [ "$(http_code "${API_BASE_URL}/v1/videos/${p3_video_id}")" = "404" ] || { echo "❌ P3 Studio: expected GET /v1/videos/:id to be 404 after delete" >&2; exit 1; }
  [ "$(http_code "${API_BASE_URL}/v1/videos/${p3_video_id}/playback-url")" = "404" ] || { echo "❌ P3 Studio: expected GET /v1/videos/:id/playback-url to be 404 after delete" >&2; exit 1; }

  me_list_json2="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/videos?limit=50&q=${p3_id}")"
  if printf '%s' "${me_list_json2}" | grep -q "\"videoId\":\"${p3_video_id}\""; then
    echo "❌ P3 Studio: deleted video still appears in /v1/me/videos?q=${p3_id}" >&2
    echo "${me_list_json2}" >&2
    exit 1
  fi
fi

if [ "${EXPECT_P3_STUDIO_STATUS_FILTER}" = "1" ]; then
  echo "▶ P3 Studio status filter (opt-in): GET /v1/me/videos?status=..."

  p3_status_id="$(date +%s)"

  p3_upload_complete_video() {
    vid="$1"

    p3_upload_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${vid}/upload-url" \
      -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
      -d '{}')"
    p3_upload_id="$(extract_json_string uploadId "${p3_upload_json}")"
    p3_put_url="$(extract_json_string url "${p3_upload_json}")"
    if [ -z "${p3_upload_id}" ] || [ -z "${p3_put_url}" ]; then
      return 1
    fi

    p3_put_without_scheme="${p3_put_url#http://}"
    p3_put_without_scheme="${p3_put_without_scheme#https://}"
    p3_put_signed_host="${p3_put_without_scheme%%/*}"
    p3_put_rest="${p3_put_without_scheme#*/}"
    if [ -z "${p3_put_signed_host}" ] || [ "${p3_put_rest}" = "${p3_put_without_scheme}" ]; then
      return 1
    fi
    p3_put_path_query="/${p3_put_rest}"

    curl -fsS -X PUT -H "Host: ${p3_put_signed_host}" -H 'Content-Type: video/mp4' --upload-file "${seed_tmp_mp4}" "${MINIO_BASE_URL}${p3_put_path_query}" >/dev/null

    p3_complete_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${vid}/upload-complete" \
      -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
      -d "{\"uploadId\":\"${p3_upload_id}\"}")"
    p3_complete_status="$(extract_json_string status "${p3_complete_json}")"
    [ "${p3_complete_status}" = "ready" ]
  }

  ready_title="qa p3 studio status ready ${p3_status_id}"
  ready_create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${ready_title}\",\"description\":\"\"}")"
  ready_vid="$(extract_json_string videoId "${ready_create_json}")"
  if [ -z "${ready_vid}" ] || ! p3_upload_complete_video "${ready_vid}"; then
    echo "❌ P3 Studio status gate: failed to create+upload ready video" >&2
    echo "${ready_create_json}" >&2
    exit 1
  fi

  pub_title="qa p3 studio status published ${p3_status_id}"
  pub_create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${pub_title}\",\"description\":\"\"}")"
  pub_vid="$(extract_json_string videoId "${pub_create_json}")"
  if [ -z "${pub_vid}" ] || ! p3_upload_complete_video "${pub_vid}"; then
    echo "❌ P3 Studio status gate: failed to create+upload publishable video" >&2
    echo "${pub_create_json}" >&2
    admin_curl -X DELETE "${API_BASE_URL}/v1/admin/videos/${ready_vid}" -o /dev/null -w '%{http_code}\n' >/dev/null 2>&1 || true
    exit 1
  fi
  admin_curl -X POST "${API_BASE_URL}/v1/videos/${pub_vid}/publish" >/dev/null

  published_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/videos?limit=50&q=${p3_status_id}&status=published")"
  printf '%s' "${published_json}" | grep -q "\"videoId\":\"${pub_vid}\"" || { echo "❌ expected published video to appear in /v1/me/videos?status=published" >&2; echo "${published_json}" >&2; exit 1; }
  if printf '%s' "${published_json}" | grep -q "\"videoId\":\"${ready_vid}\""; then
    echo "❌ expected ready video to be excluded from /v1/me/videos?status=published" >&2
    echo "${published_json}" >&2
    exit 1
  fi

  ready_json2="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/videos?limit=50&q=${p3_status_id}&status=ready")"
  printf '%s' "${ready_json2}" | grep -q "\"videoId\":\"${ready_vid}\"" || { echo "❌ expected ready video to appear in /v1/me/videos?status=ready" >&2; echo "${ready_json2}" >&2; exit 1; }
  if printf '%s' "${ready_json2}" | grep -q "\"videoId\":\"${pub_vid}\""; then
    echo "❌ expected published video to be excluded from /v1/me/videos?status=ready" >&2
    echo "${ready_json2}" >&2
    exit 1
  fi

  admin_curl -X DELETE "${API_BASE_URL}/v1/admin/videos/${ready_vid}" -o /dev/null -w '%{http_code}\n' | grep -q '^204$' || exit 1
  admin_curl -X DELETE "${API_BASE_URL}/v1/admin/videos/${pub_vid}" -o /dev/null -w '%{http_code}\n' | grep -q '^204$' || exit 1
fi

if [ "${EXPECT_P3_STUDIO_EDIT}" = "1" ]; then
  echo "▶ P3 Studio edit (opt-in): PATCH /v1/me/videos/:id updates title/description"

  p3_edit_id="$(date +%s)"
  edit_old_title="qa p3 studio edit old ${p3_edit_id}"
  edit_new_title="qa p3 studio edit new ${p3_edit_id}"

  edit_create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${edit_old_title}\",\"description\":\"old\"}")"
  edit_vid="$(extract_json_string videoId "${edit_create_json}")"
  if [ -z "${edit_vid}" ]; then
    echo "❌ P3 Studio edit gate: could not extract videoId from create response" >&2
    echo "${edit_create_json}" >&2
    exit 1
  fi

  patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/videos/${edit_vid}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${edit_new_title}\",\"description\":\"new\"}")"
  case "${patch_code}" in
    200|204) : ;;
    *)
      echo "❌ expected 200/204 for PATCH /v1/me/videos/:id, got ${patch_code}" >&2
      admin_curl -X DELETE "${API_BASE_URL}/v1/admin/videos/${edit_vid}" -o /dev/null -w '%{http_code}\n' >/dev/null 2>&1 || true
      exit 1
      ;;
  esac

  edit_q="edit%20new%20${p3_edit_id}"
  me_edit_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/videos?limit=50&q=${edit_q}")"
  printf '%s' "${me_edit_json}" | grep -q "\"videoId\":\"${edit_vid}\"" || { echo "❌ expected edited video to appear in /v1/me/videos?q=${edit_q}" >&2; echo "${me_edit_json}" >&2; exit 1; }
  printf '%s' "${me_edit_json}" | grep -q "\"title\":\"${edit_new_title}\"" || { echo "❌ expected /v1/me/videos to reflect updated title" >&2; echo "${me_edit_json}" >&2; exit 1; }

  admin_curl -X DELETE "${API_BASE_URL}/v1/admin/videos/${edit_vid}" -o /dev/null -w '%{http_code}\n' | grep -q '^204$' || exit 1
fi

if [ "${EXPECT_P7_ADMIN}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_P7_ADMIN=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ -z "${admin_auth_header}" ] && ! ( [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ] ); then
    echo "❌ EXPECT_P7_ADMIN=1 requires admin auth (set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN; legacy: ADMIN_KEY if allowed)" >&2
    exit 1
  fi

  echo "▶ P7 admin publish-all-in-group (opt-in): ready videos become published"
  p7_admin_group_name="qa-smoke-admin-publish-all-$(date +%s)"
  p7_admin_group_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"${p7_admin_group_name}\"}")"
  p7_admin_group_id="$(extract_json_string groupId "${p7_admin_group_json}")"
  if [ -z "${p7_admin_group_id}" ]; then
    echo "❌ could not extract groupId from create group response (P7 admin publish-all)" >&2
    echo "${p7_admin_group_json}" >&2
    exit 1
  fi

  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${p7_admin_group_id}/videos/${video_id}" -H "${auth_header}" >/dev/null

  p7_publish_all_json="$(admin_curl -X POST "${API_BASE_URL}/v1/admin/groups/${p7_admin_group_id}/publish-all")"
  p7_publish_all_one_line="$(printf '%s' "${p7_publish_all_json}" | tr -d '\n')"
  printf '%s' "${p7_publish_all_one_line}" | grep -q '"ok":true' || {
    echo "❌ publish-all-in-group expected ok=true" >&2
    echo "${p7_publish_all_json}" >&2
    exit 1
  }
  printf '%s' "${p7_publish_all_one_line}" | grep -q '"totalInGroup":1' || {
    echo "❌ publish-all-in-group expected totalInGroup=1" >&2
    echo "${p7_publish_all_json}" >&2
    exit 1
  }
  printf '%s' "${p7_publish_all_one_line}" | grep -q '"publishedNow":1' || {
    echo "❌ publish-all-in-group expected publishedNow=1 for a ready video" >&2
    echo "${p7_publish_all_json}" >&2
    exit 1
  }

  curl -fsS "${API_BASE_URL}/v1/videos?limit=100" | grep -q "${video_id}" || {
    echo "❌ publish-all-in-group expected video to be visible in public list" >&2
    exit 1
  }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${p7_admin_group_id}" -H "${auth_header}" >/dev/null
fi

echo "▶ publish -> visible on Home/Search"
admin_curl -X POST "${API_BASE_URL}/v1/videos/${video_id}/publish" >/dev/null
curl -fsS "${API_BASE_URL}/v1/videos?limit=100" | grep -q "${video_id}" || exit 1
curl -fsS "${API_BASE_URL}/v1/videos?limit=50&q=QA%20smoke%20upload" | grep -q "${video_id}" || exit 1

########################################
# Iter-2 opt-in gates (API-only; no UI)
########################################

create_ready_video() {
  # usage: create_ready_video "<title>" -> prints videoId
  title="$1"

  if [ -z "${auth_header}" ]; then
    echo "❌ create_ready_video requires a user bearer token" >&2
    return 1
  fi

  create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${title}\",\"description\":\"iter2 gate\"}")" || return 1
  vid="$(extract_json_string videoId "${create_json}")"
  if [ -z "${vid}" ]; then
    echo "❌ iter2: could not extract videoId from create response" >&2
    echo "${create_json}" >&2
    return 1
  fi

  upload_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${vid}/upload-url" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{}')" || return 1
  upload_id="$(extract_json_string uploadId "${upload_json}")"
  put_url="$(extract_json_string url "${upload_json}")"
  if [ -z "${upload_id}" ] || [ -z "${put_url}" ]; then
    echo "❌ iter2: could not extract uploadId/url for upload-url" >&2
    echo "${upload_json}" >&2
    return 1
  fi

  put_without_scheme="${put_url#http://}"
  put_without_scheme="${put_without_scheme#https://}"
  put_signed_host="${put_without_scheme%%/*}"
  put_rest="${put_without_scheme#*/}"
  if [ -z "${put_signed_host}" ] || [ "${put_rest}" = "${put_without_scheme}" ]; then
    echo "❌ iter2: could not parse put url host/path" >&2
    echo "${put_url}" >&2
    return 1
  fi
  put_path_query="/${put_rest}"

  curl -fsS -X PUT -H "Host: ${put_signed_host}" -H 'Content-Type: video/mp4' --upload-file "${seed_tmp_mp4}" "${MINIO_BASE_URL}${put_path_query}" >/dev/null || return 1

  complete_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${vid}/upload-complete" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"uploadId\":\"${upload_id}\"}")" || return 1
  status="$(extract_json_string status "${complete_json}")"
  if [ "${status}" != "ready" ]; then
    echo "❌ iter2: expected upload-complete status=ready, got '${status}'" >&2
    echo "${complete_json}" >&2
    return 1
  fi

  printf '%s' "${vid}"
}

create_ready_video_for_auth_header() {
  # usage: create_ready_video_for_auth_header "<authorization: Bearer ...>" "<title>" -> prints videoId
  user_auth_header="$1"
  title="$2"

  if [ -z "${user_auth_header}" ]; then
    echo "❌ create_ready_video_for_auth_header requires a user bearer token" >&2
    return 1
  fi

  create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" \
    -H "${user_auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${title}\",\"description\":\"iter8 updates seed\"}")" || return 1
  vid="$(extract_json_string videoId "${create_json}")"
  if [ -z "${vid}" ]; then
    echo "❌ iter8: could not extract videoId from create response" >&2
    echo "${create_json}" >&2
    return 1
  fi

  upload_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${vid}/upload-url" \
    -H "${user_auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{}')" || return 1
  upload_id="$(extract_json_string uploadId "${upload_json}")"
  put_url="$(extract_json_string url "${upload_json}")"
  if [ -z "${upload_id}" ] || [ -z "${put_url}" ]; then
    echo "❌ iter8: could not extract uploadId/url for upload-url" >&2
    echo "${upload_json}" >&2
    return 1
  fi

  put_without_scheme="${put_url#http://}"
  put_without_scheme="${put_without_scheme#https://}"
  put_signed_host="${put_without_scheme%%/*}"
  put_rest="${put_without_scheme#*/}"
  if [ -z "${put_signed_host}" ] || [ "${put_rest}" = "${put_without_scheme}" ]; then
    echo "❌ iter8: could not parse put url host/path" >&2
    echo "${put_url}" >&2
    return 1
  fi
  put_path_query="/${put_rest}"

  curl -fsS -X PUT -H "Host: ${put_signed_host}" -H 'Content-Type: video/mp4' --upload-file "${seed_tmp_mp4}" "${MINIO_BASE_URL}${put_path_query}" >/dev/null || return 1

  complete_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos/${vid}/upload-complete" \
    -H "${user_auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"uploadId\":\"${upload_id}\"}")" || return 1
  status="$(extract_json_string status "${complete_json}")"
  if [ "${status}" != "ready" ]; then
    echo "❌ iter8: expected upload-complete status=ready, got '${status}'" >&2
    echo "${complete_json}" >&2
    return 1
  fi

  printf '%s' "${vid}"
}

if [ "${EXPECT_ITER2_GROUP_ORDER}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER2_GROUP_ORDER=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-2 groups reorder (opt-in): PATCH /v1/me/groups/:groupId/videos/order {orderedVideoIds[]}"

  v1="$(create_ready_video "qa iter2 group order v1 $(date +%s)")" || exit 1
  v2="$(create_ready_video "qa iter2 group order v2 $(date +%s)")" || exit 1

  group_name="qa-smoke-iter2-order-$(date +%s)"
  group_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"${group_name}\"}")"
  group_id="$(extract_json_string groupId "${group_json}")"
  if [ -z "${group_id}" ]; then
    echo "❌ iter2 group order: could not extract groupId from create group response" >&2
    echo "${group_json}" >&2
    exit 1
  fi

  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${group_id}/videos/${v1}" -H "${auth_header}" >/dev/null
  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${group_id}/videos/${v2}" -H "${auth_header}" >/dev/null

  dup_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/groups/${group_id}/videos/order" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"orderedVideoIds\":[\"${v1}\",\"${v1}\"]}")"
  [ "${dup_code}" = "400" ] || { echo "❌ iter2 group order: expected 400 for duplicate orderedVideoIds, got ${dup_code}" >&2; exit 1; }

  bogus="00000000-0000-4000-8000-000000000099"
  bogus_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/groups/${group_id}/videos/order" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"orderedVideoIds\":[\"${v1}\",\"${bogus}\"]}")"
  [ "${bogus_code}" = "400" ] || { echo "❌ iter2 group order: expected 400 for non-member videoId, got ${bogus_code}" >&2; exit 1; }

  ok_json="$(curl -fsS -X PATCH "${API_BASE_URL}/v1/me/groups/${group_id}/videos/order" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"orderedVideoIds\":[\"${v2}\",\"${v1}\"]}")"
  printf '%s' "${ok_json}" | tr -d '\n' | grep -q '"ok":true' || {
    echo "❌ iter2 group order: expected {ok:true} response" >&2
    echo "${ok_json}" >&2
    exit 1
  }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${group_id}" -H "${auth_header}" >/dev/null
fi

if [ "${EXPECT_ITER2_GROUP_COVER}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER2_GROUP_COVER=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-2 groups custom cover (opt-in): PATCH /v1/me/groups/:groupId {coverVideoId}"

  cover_vid="$(create_ready_video "qa iter2 group cover $(date +%s)")" || exit 1

  group_name="qa-smoke-iter2-cover-$(date +%s)"
  group_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"${group_name}\"}")"
  group_id="$(extract_json_string groupId "${group_json}")"
  if [ -z "${group_id}" ]; then
    echo "❌ iter2 group cover: could not extract groupId from create group response" >&2
    echo "${group_json}" >&2
    exit 1
  fi

  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${group_id}/videos/${cover_vid}" -H "${auth_header}" >/dev/null

  ok_json="$(curl -fsS -X PATCH "${API_BASE_URL}/v1/me/groups/${group_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"coverVideoId\":\"${cover_vid}\"}")"
  printf '%s' "${ok_json}" | tr -d '\n' | grep -q '"ok":true' || {
    echo "❌ iter2 group cover: expected {ok:true} response" >&2
    echo "${ok_json}" >&2
    exit 1
  }

  bogus="00000000-0000-4000-8000-000000000099"
  bad_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/groups/${group_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"coverVideoId\":\"${bogus}\"}")"
  [ "${bad_code}" = "400" ] || { echo "❌ iter2 group cover: expected 400 for coverVideoId not in group, got ${bad_code}" >&2; exit 1; }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${group_id}" -H "${auth_header}" >/dev/null
fi

if [ "${EXPECT_ITER2_PUBLISH_REQUESTS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER2_PUBLISH_REQUESTS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ -z "${admin_auth_header}" ] && ! ( [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ] ); then
    echo "❌ EXPECT_ITER2_PUBLISH_REQUESTS=1 requires admin auth (set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN; legacy: ADMIN_KEY if allowed)" >&2
    exit 1
  fi

  echo "▶ Iter-2 publish requests (opt-in): request-publish + admin approve -> public visible"
  req_vid="$(create_ready_video "qa iter2 publish request $(date +%s)")" || exit 1

  bad_req_code="$(http_code -X POST "${API_BASE_URL}/v1/me/videos/not-a-uuid/request-publish" -H "${auth_header}")"
  [ "${bad_req_code}" = "400" ] || { echo "❌ iter2 publish request: expected 400 for invalid videoId, got ${bad_req_code}" >&2; exit 1; }

  req_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/videos/${req_vid}/request-publish" -H "${auth_header}")"
  printf '%s' "${req_json}" | tr -d '\n' | grep -q '"ok":true' || {
    echo "❌ iter2 publish request: expected {ok:true} from request-publish" >&2
    echo "${req_json}" >&2
    exit 1
  }

  approve_json="$(admin_curl -X POST "${API_BASE_URL}/v1/admin/videos/${req_vid}/approve-publish-request")"
  printf '%s' "${approve_json}" | tr -d '\n' | grep -q '"ok":true' || {
    echo "❌ iter2 publish request: expected {ok:true} from approve-publish-request" >&2
    echo "${approve_json}" >&2
    exit 1
  }

  deadline=$(( $(date +%s) + 10 ))
  while [ "$(date +%s)" -lt "${deadline}" ]; do
    if curl -fsS "${API_BASE_URL}/v1/videos?limit=200" | grep -q "${req_vid}"; then
      break
    fi
    sleep 1
  done
  curl -fsS "${API_BASE_URL}/v1/videos?limit=200" | grep -q "${req_vid}" || {
    echo "❌ iter2 publish request: expected approved video to appear in public list" >&2
    exit 1
  }
fi

if [ "${EXPECT_ITER2_CAPTIONS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER2_CAPTIONS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-2 captions (opt-in): upload-url -> PUT -> upload-complete -> GET /v1/videos/:id/captions"

  captions_vid="$(create_ready_video "qa iter2 captions $(date +%s)")" || exit 1
  admin_curl -X POST "${API_BASE_URL}/v1/videos/${captions_vid}/publish" >/dev/null

  unauth_code="$(http_code -X POST "${API_BASE_URL}/v1/me/videos/${captions_vid}/captions/upload-url" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"lang":"en","label":"English","contentType":"text/vtt"}')"
  if [ "${unauth_code}" != "401" ] && [ "${unauth_code}" != "403" ]; then
    echo "❌ iter2 captions: expected 401/403 for unauth upload-url, got ${unauth_code}" >&2
    exit 1
  fi

  bad_ct_code="$(http_code -X POST "${API_BASE_URL}/v1/me/videos/${captions_vid}/captions/upload-url" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"lang":"en","label":"English","contentType":"text/plain"}')"
  [ "${bad_ct_code}" = "400" ] || { echo "❌ iter2 captions: expected 400 for contentType!=text/vtt, got ${bad_ct_code}" >&2; exit 1; }

  up_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/videos/${captions_vid}/captions/upload-url" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"lang":"en","label":"English","contentType":"text/vtt"}')"
  cap_upload_id="$(extract_json_string uploadId "${up_json}")"
  cap_put_url="$(extract_json_string url "${up_json}")"
  if [ -z "${cap_upload_id}" ] || [ -z "${cap_put_url}" ]; then
    echo "❌ iter2 captions: could not extract uploadId/url from upload-url response" >&2
    echo "${up_json}" >&2
    exit 1
  fi

  cap_file="${tmpdir}/iter2.en.vtt"
  cat >"${cap_file}" <<'EOF'
WEBVTT

00:00.000 --> 00:01.000
hello
EOF

  cap_without_scheme="${cap_put_url#http://}"
  cap_without_scheme="${cap_without_scheme#https://}"
  cap_signed_host="${cap_without_scheme%%/*}"
  cap_rest="${cap_without_scheme#*/}"
  if [ -z "${cap_signed_host}" ] || [ "${cap_rest}" = "${cap_without_scheme}" ]; then
    echo "❌ iter2 captions: could not parse put url host/path" >&2
    echo "${cap_put_url}" >&2
    exit 1
  fi
  cap_path_query="/${cap_rest}"

  curl -fsS -X PUT -H "Host: ${cap_signed_host}" -H 'Content-Type: text/vtt' --upload-file "${cap_file}" "${MINIO_BASE_URL}${cap_path_query}" >/dev/null

  complete_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/videos/${captions_vid}/captions/upload-complete" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"uploadId\":\"${cap_upload_id}\"}")"
  printf '%s' "${complete_json}" | tr -d '\n' | grep -q '"ok":true' || {
    echo "❌ iter2 captions: expected {ok:true} from upload-complete" >&2
    echo "${complete_json}" >&2
    exit 1
  }

  caps_list_json="$(curl -fsS "${API_BASE_URL}/v1/videos/${captions_vid}/captions")"
  caps_one_line="$(printf '%s' "${caps_list_json}" | tr -d '\n')"
  printf '%s' "${caps_one_line}" | grep -q '"items"' || { echo "❌ iter2 captions: expected items in captions list" >&2; echo "${caps_list_json}" >&2; exit 1; }
  printf '%s' "${caps_one_line}" | grep -q '"lang":"en"' || { echo "❌ iter2 captions: expected captions list to include lang=en" >&2; echo "${caps_list_json}" >&2; exit 1; }
  printf '%s' "${caps_one_line}" | grep -q '"url":"' || { echo "❌ iter2 captions: expected captions list items to include url" >&2; echo "${caps_list_json}" >&2; exit 1; }
  printf '%s' "${caps_one_line}" | grep -q '"expiresAt":"' || { echo "❌ iter2 captions: expected captions list items to include expiresAt" >&2; echo "${caps_list_json}" >&2; exit 1; }
fi

if [ "${EXPECT_ITER2_STORYBOARD}" = "1" ]; then
  echo "▶ Iter-2 storyboard (opt-in): GET /v1/videos/:id/storyboard returns 200 + items[] (may be empty)"

  out="${tmpdir}/iter2.storyboard.json"
  code="$(fetch_code_and_body "${out}" "${API_BASE_URL}/v1/videos/${video_id}/storyboard")"
  if [ "${code}" != "200" ]; then
    echo "❌ iter2 storyboard: expected 200, got ${code}" >&2
    cat "${out}" >&2 || true
    exit 1
  fi
  body="$(cat "${out}")"
  printf '%s' "${body}" | tr -d '\n' | grep -q '"items"' || {
    echo "❌ iter2 storyboard: expected response to include items" >&2
    echo "${body}" >&2
    exit 1
  }
fi

if [ "${EXPECT_ITER2_SEARCH_FILTERS}" = "1" ]; then
  echo "▶ Iter-2 search filters (opt-in): GET /v1/videos supports duration+uploaded and rejects mismatched cursor"

  good_code="$(http_code "${API_BASE_URL}/v1/videos?limit=1&duration=short&uploaded=week")"
  [ "${good_code}" = "200" ] || { echo "❌ iter2 search filters: expected 200 for valid filters, got ${good_code}" >&2; exit 1; }

  bad_code="$(http_code "${API_BASE_URL}/v1/videos?limit=1&duration=bogus")"
  [ "${bad_code}" = "400" ] || { echo "❌ iter2 search filters: expected 400 for duration=bogus, got ${bad_code}" >&2; exit 1; }

  out="${tmpdir}/iter2.filters.list.json"
  code="$(fetch_code_and_body "${out}" "${API_BASE_URL}/v1/videos?limit=1&duration=short&uploaded=week")"
  [ "${code}" = "200" ] || { echo "❌ iter2 search filters: expected 200 list response, got ${code}" >&2; cat "${out}" >&2 || true; exit 1; }

  next_cursor="$(extract_json_string nextCursor "$(cat "${out}")")"
  if [ -n "${next_cursor}" ] && [ "${next_cursor}" != "null" ]; then
    cursor_same_code="$(http_code "${API_BASE_URL}/v1/videos?limit=1&duration=short&uploaded=week&cursor=${next_cursor}")"
    [ "${cursor_same_code}" = "200" ] || { echo "❌ iter2 search filters: expected 200 when reusing cursor with same filters, got ${cursor_same_code}" >&2; exit 1; }

    cursor_mismatch_code="$(http_code "${API_BASE_URL}/v1/videos?limit=1&duration=long&uploaded=week&cursor=${next_cursor}")"
    [ "${cursor_mismatch_code}" = "400" ] || { echo "❌ iter2 search filters: expected 400 for cursor filter mismatch, got ${cursor_mismatch_code}" >&2; exit 1; }
  else
    echo "ℹ iter2 search filters: nextCursor empty/null; cursor-mismatch check skipped"
  fi
fi

if [ "${EXPECT_ITER2_FOLLOWED_TAGS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER2_FOLLOWED_TAGS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-2 followed tags (opt-in): PUT/DELETE/GET /v1/me/followed-tags"
  tag="qa-iter2-$(date +%s)"

  unauth_put_code="$(http_code -X PUT "${API_BASE_URL}/v1/me/followed-tags/${tag}")"
  if [ "${unauth_put_code}" != "401" ] && [ "${unauth_put_code}" != "403" ]; then
    echo "❌ iter2 followed tags: expected 401/403 for unauth PUT, got ${unauth_put_code}" >&2
    exit 1
  fi

  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/followed-tags/${tag}")" = "200" ] || exit 1
  list_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/followed-tags")"
  printf '%s' "${list_json}" | tr -d '\n' | grep -q "\"tag\":\"${tag}\"" || {
    echo "❌ iter2 followed tags: expected followed-tags list to include ${tag}" >&2
    echo "${list_json}" >&2
    exit 1
  }

  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/followed-tags/${tag}")" = "200" ] || exit 1
  list_json2="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/followed-tags")"
  if printf '%s' "${list_json2}" | tr -d '\n' | grep -q "\"tag\":\"${tag}\""; then
    echo "❌ iter2 followed tags: expected unfollowed tag to be absent from list" >&2
    echo "${list_json2}" >&2
    exit 1
  fi
fi

if [ "${EXPECT_ITER2_CHANNEL_PROFILE}" = "1" ]; then
  if [ "${auth_available}" != "true" ]; then
    echo "❌ EXPECT_ITER2_CHANNEL_PROFILE=1 requires auth endpoints" >&2
    exit 1
  fi
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER2_CHANNEL_PROFILE=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-2 channel profile (opt-in): PATCH /v1/profile/me bio/links and public /v1/users/:id includes fields"

  me_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/auth/me")"
  me_user_id="$(extract_json_string userId "${me_json}")"
  if [ -z "${me_user_id}" ]; then
    echo "❌ iter2 channel profile: could not extract userId from /v1/auth/me" >&2
    echo "${me_json}" >&2
    exit 1
  fi

  stamp="$(date +%s)"
  bio="qa bio ${stamp}"
  url="https://example.com/${stamp}"

  patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"bio\":\"${bio}\",\"links\":[{\"label\":\"site\",\"url\":\"${url}\"}]}")"
  case "${patch_code}" in
    200|204) : ;;
    *) echo "❌ iter2 channel profile: expected 200/204 for PATCH /v1/profile/me, got ${patch_code}" >&2; exit 1 ;;
  esac

  user_json="$(curl -fsS "${API_BASE_URL}/v1/users/${me_user_id}")"
  one_line="$(printf '%s' "${user_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q "\"bio\":\"${bio}\"" || { echo "❌ iter2 channel profile: expected public user to include bio" >&2; echo "${user_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q "${url}" || { echo "❌ iter2 channel profile: expected public user to include links url" >&2; echo "${user_json}" >&2; exit 1; }
fi

if [ "${EXPECT_ITER2_AUDIT_LOG}" = "1" ]; then
  if [ -z "${admin_auth_header}" ] && ! ( [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ] ); then
    echo "❌ EXPECT_ITER2_AUDIT_LOG=1 requires admin auth (set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN; legacy: ADMIN_KEY if allowed)" >&2
    exit 1
  fi

  echo "▶ Iter-2 audit log (opt-in): GET /v1/admin/audit-log returns items + nextCursor + BAD_CURSOR"

  audit_json="$(admin_curl "${API_BASE_URL}/v1/admin/audit-log?limit=5")"
  audit_one_line="$(printf '%s' "${audit_json}" | tr -d '\n')"
  printf '%s' "${audit_one_line}" | grep -q '"items"' || { echo "❌ iter2 audit log: expected response to include items" >&2; echo "${audit_json}" >&2; exit 1; }
  printf '%s' "${audit_one_line}" | grep -q '"nextCursor"' || { echo "❌ iter2 audit log: expected response to include nextCursor" >&2; echo "${audit_json}" >&2; exit 1; }

  if [ -n "${admin_auth_header}" ]; then
    p7_expect_bad_cursor "iter2 audit-log bad cursor" "${tmpdir}/iter2.audit.badcursor.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/audit-log?limit=2&cursor=${P7_BAD_CURSOR}"
  else
    p7_expect_bad_cursor "iter2 audit-log bad cursor (x-admin-key fallback)" "${tmpdir}/iter2.audit.badcursor.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/audit-log?limit=2&cursor=${P7_BAD_CURSOR}"
  fi
fi

########################################
# Iter-3 opt-in gates (API-only; no UI)
########################################

me_user_id_for_iter3() {
  if [ -z "${auth_header}" ]; then
    echo "❌ iter3 gate requires a user bearer token" >&2
    return 1
  fi
  me_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/auth/me")" || return 1
  uid="$(extract_json_string userId "${me_json}")"
  if [ -z "${uid}" ]; then
    echo "❌ iter3: could not extract userId from /v1/auth/me" >&2
    echo "${me_json}" >&2
    return 1
  fi
  printf '%s' "${uid}"
}

if [ "${EXPECT_ITER3_CHAPTERS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER3_CHAPTERS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ -z "${admin_auth_header}" ] && ! ( [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ] ); then
    echo "❌ EXPECT_ITER3_CHAPTERS=1 requires admin auth (bearer preferred; legacy: ADMIN_KEY if allowed)" >&2
    exit 1
  fi

  echo "▶ Iter-3 chapters (opt-in): GET/PUT /v1/me/videos/:id/chapters + public GET /v1/videos/:id/chapters"

  vid="$(create_ready_video "qa-smoke-iter3-chapters-$(date +%s)")"

  ok_put="$(http_code -X PUT "${API_BASE_URL}/v1/me/videos/${vid}/chapters" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"items":[{"tSeconds":0,"title":"Intro"},{"tSeconds":10,"title":"Part 1"},{"tSeconds":60,"title":"Outro"}]}')"
  [ "${ok_put}" = "200" ] || { echo "❌ iter3 chapters: expected 200 for PUT, got ${ok_put}" >&2; exit 1; }

  me_get="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/videos/${vid}/chapters")"
  me_one_line="$(printf '%s' "${me_get}" | tr -d '\n')"
  printf '%s' "${me_one_line}" | grep -q '"tSeconds":0' || { echo "❌ iter3 chapters: expected GET /me/... to include tSeconds" >&2; echo "${me_get}" >&2; exit 1; }

  bad_put="$(http_code -X PUT "${API_BASE_URL}/v1/me/videos/${vid}/chapters" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"items":[{"tSeconds":10,"title":"B"},{"tSeconds":0,"title":"A"}]}')"
  [ "${bad_put}" = "400" ] || { echo "❌ iter3 chapters: expected 400 for unsorted chapters, got ${bad_put}" >&2; exit 1; }

  vid2="$(create_ready_video "qa-smoke-iter3-chapters-nonpub-$(date +%s)")"
  nonpub_code="$(http_code "${API_BASE_URL}/v1/videos/${vid2}/chapters")"
  [ "${nonpub_code}" = "404" ] || { echo "❌ iter3 chapters: expected 404 for non-published public chapters, got ${nonpub_code}" >&2; exit 1; }

  admin_curl -X POST "${API_BASE_URL}/v1/videos/${vid}/publish" >/dev/null
  pub_get="$(curl -fsS "${API_BASE_URL}/v1/videos/${vid}/chapters")"
  pub_one_line="$(printf '%s' "${pub_get}" | tr -d '\n')"
  printf '%s' "${pub_one_line}" | grep -q '"items"' || { echo "❌ iter3 chapters: expected public GET to include items" >&2; echo "${pub_get}" >&2; exit 1; }
  printf '%s' "${pub_one_line}" | grep -q 'Intro' || { echo "❌ iter3 chapters: expected public GET to include chapter title" >&2; echo "${pub_get}" >&2; exit 1; }
fi

if [ "${EXPECT_ITER3_SUGGEST}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER3_SUGGEST=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-3 suggest (opt-in): GET /v1/search/suggest?q=... (published-only; invalid q -> 400)"

  me_uid="$(me_user_id_for_iter3)"
  suggest_stamp="$(date +%s)"
  suggest_q="i3${suggest_stamp}"
  suggest_tag="${suggest_q}"
  suggest_title="iter3-suggest-${suggest_q}"
  suggest_name="i3 channel ${suggest_q}"

  profile_code="$(http_code -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"displayName\":\"${suggest_name}\"}")"
  case "${profile_code}" in
    200|204) : ;;
    *) echo "❌ iter3 suggest: expected 200/204 for PATCH /v1/profile/me, got ${profile_code}" >&2; exit 1 ;;
  esac

  video_patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/videos/${video_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"${suggest_title}\",\"tags\":[\"${suggest_tag}\"]}")"
  case "${video_patch_code}" in
    200|204) : ;;
    *) echo "❌ iter3 suggest: expected 200/204 for PATCH /v1/me/videos/:id, got ${video_patch_code}" >&2; exit 1 ;;
  esac

  suggest_json="$(curl -fsS "${API_BASE_URL}/v1/search/suggest?q=${suggest_q}")"
  one_line="$(printf '%s' "${suggest_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q "\"tag\":\"${suggest_tag}\"" || { echo "❌ iter3 suggest: expected tags[] to include ${suggest_tag}" >&2; echo "${suggest_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q "\"videoId\":\"${video_id}\"" || { echo "❌ iter3 suggest: expected videos[] to include videoId" >&2; echo "${suggest_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q "\"userId\":\"${me_uid}\"" || { echo "❌ iter3 suggest: expected channels[] to include userId" >&2; echo "${suggest_json}" >&2; exit 1; }

  empty_code="$(http_code "${API_BASE_URL}/v1/search/suggest?q=")"
  [ "${empty_code}" = "400" ] || { echo "❌ iter3 suggest: expected 400 for empty q, got ${empty_code}" >&2; exit 1; }
fi

if [ "${EXPECT_ITER3_TAGS_SORT}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER3_TAGS_SORT=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-3 tags sort (opt-in): GET /v1/tags?sort=popular|az (cursor binds to q+sort)"

  stamp="$(date +%s)"
  prefix="i3s${stamp}"
  tag_a="${prefix}a"
  tag_b="${prefix}b"

  patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/videos/${video_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"tags\":[\"${tag_b}\",\"${tag_a}\"]}")"
  case "${patch_code}" in
    200|204) : ;;
    *) echo "❌ iter3 tags sort: expected 200/204 for PATCH /v1/me/videos/:id (tags), got ${patch_code}" >&2; exit 1 ;;
  esac

  tags_json="$(curl -fsS "${API_BASE_URL}/v1/tags?limit=1&q=${prefix}&sort=az")"
  one_line="$(printf '%s' "${tags_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q "\"tag\":\"${tag_a}\"" || { echo "❌ iter3 tags sort: expected az sort to return ${tag_a} first (filtered by q)" >&2; echo "${tags_json}" >&2; exit 1; }
  cursor="$(extract_json_string nextCursor "${tags_json}")"
  [ -n "${cursor}" ] || { echo "❌ iter3 tags sort: expected nextCursor" >&2; echo "${tags_json}" >&2; exit 1; }

  p7_expect_bad_cursor "iter3 tags cursor mismatch sort" "${tmpdir}/iter3.tags.badcursor.json" \
    "${API_BASE_URL}/v1/tags?limit=1&q=${prefix}&sort=popular&cursor=${cursor}"

  invalid_sort_code="$(http_code "${API_BASE_URL}/v1/tags?sort=bad")"
  [ "${invalid_sort_code}" = "400" ] || { echo "❌ iter3 tags sort: expected 400 for invalid sort, got ${invalid_sort_code}" >&2; exit 1; }
fi

if [ "${EXPECT_ITER3_TAG_CREATORS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER3_TAG_CREATORS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-3 tag creators (opt-in): GET /v1/tags/:tag/creators (published-only)"

  me_uid="$(me_user_id_for_iter3)"
  stamp="$(date +%s)"
  tag="i3creators${stamp}"

  patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/videos/${video_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"tags\":[\"${tag}\"]}")"
  case "${patch_code}" in
    200|204) : ;;
    *) echo "❌ iter3 tag creators: expected 200/204 for PATCH /v1/me/videos/:id, got ${patch_code}" >&2; exit 1 ;;
  esac

  creators_json="$(curl -fsS "${API_BASE_URL}/v1/tags/${tag}/creators?limit=10")"
  one_line="$(printf '%s' "${creators_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q "\"userId\":\"${me_uid}\"" || { echo "❌ iter3 tag creators: expected items[] to include current userId" >&2; echo "${creators_json}" >&2; exit 1; }

  bad_limit_code="$(http_code "${API_BASE_URL}/v1/tags/${tag}/creators?limit=0")"
  [ "${bad_limit_code}" = "400" ] || { echo "❌ iter3 tag creators: expected 400 for limit=0, got ${bad_limit_code}" >&2; exit 1; }
fi

if [ "${EXPECT_ITER3_USER_TOP_TAGS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER3_USER_TOP_TAGS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-3 user top-tags (opt-in): GET /v1/users/:id/top-tags (published-only)"

  me_uid="$(me_user_id_for_iter3)"
  stamp="$(date +%s)"
  tag="i3toptags${stamp}"

  patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/videos/${video_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"tags\":[\"${tag}\"]}")"
  case "${patch_code}" in
    200|204) : ;;
    *) echo "❌ iter3 user top-tags: expected 200/204 for PATCH /v1/me/videos/:id, got ${patch_code}" >&2; exit 1 ;;
  esac

  top_json="$(curl -fsS "${API_BASE_URL}/v1/users/${me_uid}/top-tags?limit=50")"
  one_line="$(printf '%s' "${top_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q "\"tag\":\"${tag}\"" || { echo "❌ iter3 user top-tags: expected items[] to include tag" >&2; echo "${top_json}" >&2; exit 1; }
fi

if [ "${EXPECT_ITER3_ADMIN_FEATURED}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER3_ADMIN_FEATURED=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  require_admin_bearer

  echo "▶ Iter-3 admin featured (opt-in): GET/PUT /v1/admin/featured (bearer-admin only)"

  group_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter3-featured-${RANDOM}\"}")"
  group_id="$(extract_json_string groupId "${group_json}")"
  [ -n "${group_id}" ] || { echo "❌ iter3 admin featured: could not extract groupId" >&2; echo "${group_json}" >&2; exit 1; }

  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${group_id}/videos/${video_id}" -H "${auth_header}" >/dev/null

  admin_bearer_curl -X PUT "${API_BASE_URL}/v1/admin/featured" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"videos\":[{\"videoId\":\"${video_id}\",\"position\":0}],\"groups\":[{\"groupId\":\"${group_id}\",\"position\":0}]}" >/dev/null

  admin_featured_json="$(admin_bearer_curl "${API_BASE_URL}/v1/admin/featured")"
  one_line="$(printf '%s' "${admin_featured_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q "\"videoId\":\"${video_id}\"" || { echo "❌ iter3 admin featured: expected admin list to include videoId" >&2; echo "${admin_featured_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q "\"groupId\":\"${group_id}\"" || { echo "❌ iter3 admin featured: expected admin list to include groupId" >&2; echo "${admin_featured_json}" >&2; exit 1; }

  bad_missing_code="$(admin_bearer_http_code "${API_BASE_URL}/v1/admin/featured" -X PUT \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"videos":[{"videoId":"00000000-0000-4000-8000-000000000099","position":0}],"groups":[]}')"
  [ "${bad_missing_code}" = "404" ] || { echo "❌ iter3 admin featured: expected 404 for missing video id, got ${bad_missing_code}" >&2; exit 1; }

  draft_vid="$(create_ready_video "qa-smoke-iter3-featured-draft-$(date +%s)")"
  bad_unpub_code="$(admin_bearer_http_code "${API_BASE_URL}/v1/admin/featured" -X PUT \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"videos\":[{\"videoId\":\"${draft_vid}\",\"position\":0}],\"groups\":[]}")"
  [ "${bad_unpub_code}" = "400" ] || { echo "❌ iter3 admin featured: expected 400 for non-published video, got ${bad_unpub_code}" >&2; exit 1; }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${group_id}" -H "${auth_header}" >/dev/null
fi

if [ "${EXPECT_ITER3_FEATURED}" = "1" ]; then
  echo "▶ Iter-3 featured shelf (opt-in): GET /v1/featured returns videos+groups (published-only)"

  featured_json="$(curl -fsS "${API_BASE_URL}/v1/featured")"
  one_line="$(printf '%s' "${featured_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q '"videos"' || { echo "❌ iter3 featured: expected response to include videos" >&2; echo "${featured_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q '"groups"' || { echo "❌ iter3 featured: expected response to include groups" >&2; echo "${featured_json}" >&2; exit 1; }
fi

if [ "${EXPECT_ITER3_PLAYLISTS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER3_PLAYLISTS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-3 playlists rule (opt-in): allow saving published non-owned videos into groups"

  group_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter3-playlists-${RANDOM}\"}")"
  group_id="$(extract_json_string groupId "${group_json}")"
  [ -n "${group_id}" ] || { echo "❌ iter3 playlists: could not extract groupId" >&2; echo "${group_json}" >&2; exit 1; }

  code="$(http_code -X PUT "${API_BASE_URL}/v1/me/groups/${group_id}/videos/${SEED_DEMO_VIDEO_ID}" -H "${auth_header}")"
  [ "${code}" = "200" ] || { echo "❌ iter3 playlists: expected 200 for adding published non-owned seed video, got ${code}" >&2; exit 1; }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${group_id}" -H "${auth_header}" >/dev/null
fi

########################################
# Iter-4 opt-in gates (API-stability only)
########################################

if [ "${EXPECT_ITER4_PLAYLIST_VISIBILITY}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER4_PLAYLIST_VISIBILITY=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-4 playlist visibility (opt-in): groups.visibility private|unlisted|public + no-leak discovery"

  stamp="$(date +%s)"

  g_private_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter4-private-${stamp}\",\"visibility\":\"private\"}")"
  g_private_id="$(extract_json_string groupId "${g_private_json}")"
  [ -n "${g_private_id}" ] || { echo "❌ iter4 visibility: could not extract groupId (private)" >&2; echo "${g_private_json}" >&2; exit 1; }
  printf '%s' "${g_private_json}" | tr -d '\n' | grep -q '"visibility":"private"' || {
    echo "❌ iter4 visibility: expected create private group to return visibility=private" >&2
    echo "${g_private_json}" >&2
    exit 1
  }

  g_unlisted_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter4-unlisted-${stamp}\",\"visibility\":\"unlisted\"}")"
  g_unlisted_id="$(extract_json_string groupId "${g_unlisted_json}")"
  [ -n "${g_unlisted_id}" ] || { echo "❌ iter4 visibility: could not extract groupId (unlisted)" >&2; echo "${g_unlisted_json}" >&2; exit 1; }

  g_public_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter4-public-${stamp}\",\"visibility\":\"public\"}")"
  g_public_id="$(extract_json_string groupId "${g_public_json}")"
  [ -n "${g_public_id}" ] || { echo "❌ iter4 visibility: could not extract groupId (public)" >&2; echo "${g_public_json}" >&2; exit 1; }

  # Ensure public/unlisted visibility checks run against groups that contain at least one published video.
  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${g_private_id}/videos/${video_id}" -H "${auth_header}" >/dev/null
  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${g_unlisted_id}/videos/${video_id}" -H "${auth_header}" >/dev/null
  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${g_public_id}/videos/${video_id}" -H "${auth_header}" >/dev/null

  [ "$(http_code "${API_BASE_URL}/v1/groups/${g_private_id}")" = "404" ] || {
    echo "❌ iter4 visibility: expected 404 for anonymous GET /v1/groups/:id (private)" >&2
    exit 1
  }
  [ "$(http_code "${API_BASE_URL}/v1/groups/${g_unlisted_id}")" = "200" ] || {
    echo "❌ iter4 visibility: expected 200 for anonymous GET /v1/groups/:id (unlisted)" >&2
    exit 1
  }
  [ "$(http_code "${API_BASE_URL}/v1/groups/${g_public_id}")" = "200" ] || {
    echo "❌ iter4 visibility: expected 200 for anonymous GET /v1/groups/:id (public)" >&2
    exit 1
  }

  g_list_json="$(curl -fsS "${API_BASE_URL}/v1/groups?limit=200")"
  if printf '%s' "${g_list_json}" | grep -q "\"groupId\":\"${g_private_id}\""; then
    echo "❌ iter4 visibility: private group must not appear in public list" >&2
    echo "${g_list_json}" >&2
    exit 1
  fi
  if printf '%s' "${g_list_json}" | grep -q "\"groupId\":\"${g_unlisted_id}\""; then
    echo "❌ iter4 visibility: unlisted group must not appear in public list" >&2
    echo "${g_list_json}" >&2
    exit 1
  fi
  printf '%s' "${g_list_json}" | grep -q "\"groupId\":\"${g_public_id}\"" || {
    echo "❌ iter4 visibility: public group must appear in public list" >&2
    echo "${g_list_json}" >&2
    exit 1
  }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${g_private_id}" -H "${auth_header}" >/dev/null
  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${g_unlisted_id}" -H "${auth_header}" >/dev/null
  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${g_public_id}" -H "${auth_header}" >/dev/null
fi

if [ "${EXPECT_ITER4_NEW_RELEASES}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER4_NEW_RELEASES=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-4 new releases (opt-in): GET /v1/videos?publishedWithinDays=7 + cursor binding + BAD_CURSOR"

  nr_vid="$(create_ready_video "qa-smoke-iter4-new-releases-$(date +%s)")" || exit 1
  admin_curl -X POST "${API_BASE_URL}/v1/videos/${nr_vid}/publish" >/dev/null

  out="${tmpdir}/iter4.new-releases.list.json"
  code="$(fetch_code_and_body "${out}" "${API_BASE_URL}/v1/videos?publishedWithinDays=7&limit=1")"
  if [ "${code}" != "200" ]; then
    echo "❌ iter4 new releases: expected 200, got ${code}" >&2
    cat "${out}" >&2 || true
    exit 1
  fi
  body="$(cat "${out}")"
  cursor="$(extract_json_string nextCursor "${body}")"
  if [ -z "${cursor}" ]; then
    echo "❌ iter4 new releases: expected nextCursor to be present (need >=2 items for limit=1)" >&2
    echo "${body}" >&2
    exit 1
  fi

  ok_code="$(http_code "${API_BASE_URL}/v1/videos?publishedWithinDays=7&limit=1&cursor=${cursor}")"
  [ "${ok_code}" = "200" ] || { echo "❌ iter4 new releases: expected 200 when reusing cursor with same filter, got ${ok_code}" >&2; exit 1; }

  p7_expect_bad_cursor "iter4 new releases cursor mismatch" "${tmpdir}/iter4.new-releases.badcursor.json" \
    "${API_BASE_URL}/v1/videos?publishedWithinDays=8&limit=1&cursor=${cursor}"

  [ "$(http_code "${API_BASE_URL}/v1/videos?publishedWithinDays=0")" = "400" ] || {
    echo "❌ iter4 new releases: expected 400 for publishedWithinDays=0" >&2
    exit 1
  }

  admin_curl -X DELETE "${API_BASE_URL}/v1/admin/videos/${nr_vid}" >/dev/null
fi

if [ "${EXPECT_ITER4_TAG_BUNDLES}" = "1" ]; then
  echo "▶ Iter-4 tag bundles (opt-in): public list + admin CRUD + validation"

  stamp="$(date +%s)"
  create_json="$(admin_curl -X POST "${API_BASE_URL}/v1/admin/tag-bundles" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"qa-smoke-iter4-bundle-${stamp}\",\"description\":\"smoke\",\"tags\":[\"travel\",\"Travel\",\"music\",\"travel\"]}")"
  bundle_id="$(extract_json_string bundleId "${create_json}")"
  [ -n "${bundle_id}" ] || { echo "❌ iter4 tag bundles: could not extract bundleId" >&2; echo "${create_json}" >&2; exit 1; }

  admin_list_json="$(admin_curl "${API_BASE_URL}/v1/admin/tag-bundles")"
  printf '%s' "${admin_list_json}" | grep -q "\"bundleId\":\"${bundle_id}\"" || {
    echo "❌ iter4 tag bundles: expected created bundle to appear in admin list" >&2
    echo "${admin_list_json}" >&2
    exit 1
  }

  public_list_json="$(curl -fsS "${API_BASE_URL}/v1/tag-bundles")"
  printf '%s' "${public_list_json}" | grep -q "\"bundleId\":\"${bundle_id}\"" || {
    echo "❌ iter4 tag bundles: expected created bundle to appear in public list" >&2
    echo "${public_list_json}" >&2
    exit 1
  }
  printf '%s' "${public_list_json}" | grep -q "\"travel\"" || { echo "❌ iter4 tag bundles: expected normalized tags to include 'travel'" >&2; echo "${public_list_json}" >&2; exit 1; }
  printf '%s' "${public_list_json}" | grep -q "\"music\"" || { echo "❌ iter4 tag bundles: expected tags to include 'music'" >&2; echo "${public_list_json}" >&2; exit 1; }

  bad_tags=""
  i=1
  while [ "${i}" -le 21 ]; do
    if [ -n "${bad_tags}" ]; then bad_tags="${bad_tags},"; fi
    bad_tags="${bad_tags}\"t${i}\""
    i=$((i + 1))
  done
  too_many_code="$(admin_http_code -X POST "${API_BASE_URL}/v1/admin/tag-bundles" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"title\":\"qa-smoke-iter4-too-many-${stamp}\",\"tags\":[${bad_tags}]}")"
  [ "${too_many_code}" = "400" ] || { echo "❌ iter4 tag bundles: expected 400 for >20 tags, got ${too_many_code}" >&2; exit 1; }

  reorder_code="$(admin_http_code -X PATCH "${API_BASE_URL}/v1/admin/tag-bundles/${bundle_id}" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"position":0}')"
  [ "${reorder_code}" = "200" ] || { echo "❌ iter4 tag bundles: expected 200 for reorder PATCH, got ${reorder_code}" >&2; exit 1; }

  admin_curl -X DELETE "${API_BASE_URL}/v1/admin/tag-bundles/${bundle_id}" >/dev/null
fi

if [ "${EXPECT_ITER4_FEATURED_VIDEO}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER4_FEATURED_VIDEO=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-4 featured video (opt-in): PATCH /v1/profile/me featuredVideoId + GET /v1/users/:id includes"

  me_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/profile/me")"
  me_uid="$(extract_json_string userId "${me_json}")"
  [ -n "${me_uid}" ] || { echo "❌ iter4 featured video: could not extract userId from /v1/profile/me" >&2; echo "${me_json}" >&2; exit 1; }

  set_code="$(http_code -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"featuredVideoId\":\"${video_id}\"}")"
  [ "${set_code}" = "200" ] || { echo "❌ iter4 featured video: expected 200 setting featuredVideoId, got ${set_code}" >&2; exit 1; }

  user_json="$(curl -fsS "${API_BASE_URL}/v1/users/${me_uid}")"
  printf '%s' "${user_json}" | grep -q "\"featuredVideoId\":\"${video_id}\"" || {
    echo "❌ iter4 featured video: expected GET /v1/users/:id to include featuredVideoId" >&2
    echo "${user_json}" >&2
    exit 1
  }

  missing_code="$(http_code -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"featuredVideoId":"00000000-0000-4000-8000-000000000099"}')"
  [ "${missing_code}" = "404" ] || { echo "❌ iter4 featured video: expected 404 for missing featuredVideoId, got ${missing_code}" >&2; exit 1; }

  nonpub_vid="$(create_ready_video "qa-smoke-iter4-featured-nonpub-$(date +%s)")" || exit 1
  nonpub_code="$(http_code -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"featuredVideoId\":\"${nonpub_vid}\"}")"
  [ "${nonpub_code}" = "400" ] || { echo "❌ iter4 featured video: expected 400 for non-published featuredVideoId, got ${nonpub_code}" >&2; exit 1; }
  admin_curl -X DELETE "${API_BASE_URL}/v1/admin/videos/${nonpub_vid}" >/dev/null

  curl -fsS -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"featuredVideoId":null}' >/dev/null
fi

if [ "${EXPECT_ITER4_MODERATION_HIDE}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER4_MODERATION_HIDE=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-4 moderation hide (opt-in): admin hide/unhide for videos+groups + public exclusion + 404 no-leak"

  hide_vid_code="$(admin_http_code -X POST "${API_BASE_URL}/v1/admin/videos/${video_id}/hide" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"reason":"smoke"}')"
  [ "${hide_vid_code}" = "200" ] || { echo "❌ iter4 moderation: expected 200 hiding video, got ${hide_vid_code}" >&2; exit 1; }

  [ "$(http_code "${API_BASE_URL}/v1/videos/${video_id}")" = "404" ] || { echo "❌ iter4 moderation: expected 404 for public GET /v1/videos/:id when hidden" >&2; exit 1; }
  [ "$(http_code "${API_BASE_URL}/v1/videos/${video_id}/playback-url")" = "404" ] || { echo "❌ iter4 moderation: expected 404 for playback-url when hidden" >&2; exit 1; }
  if curl -fsS "${API_BASE_URL}/v1/videos?limit=200" | grep -q "\"videoId\":\"${video_id}\""; then
    echo "❌ iter4 moderation: expected hidden video to be excluded from public list" >&2
    exit 1
  fi

  unhide_vid_code="$(admin_http_code -X POST "${API_BASE_URL}/v1/admin/videos/${video_id}/unhide" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{}')"
  [ "${unhide_vid_code}" = "200" ] || { echo "❌ iter4 moderation: expected 200 unhiding video, got ${unhide_vid_code}" >&2; exit 1; }
  [ "$(http_code "${API_BASE_URL}/v1/videos/${video_id}")" = "200" ] || { echo "❌ iter4 moderation: expected 200 for public GET /v1/videos/:id after unhide" >&2; exit 1; }

  stamp="$(date +%s)"
  g_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter4-hide-group-${stamp}\",\"visibility\":\"public\"}")"
  g_id="$(extract_json_string groupId "${g_json}")"
  [ -n "${g_id}" ] || { echo "❌ iter4 moderation: could not extract groupId" >&2; echo "${g_json}" >&2; exit 1; }
  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${g_id}/videos/${video_id}" -H "${auth_header}" >/dev/null

  [ "$(http_code "${API_BASE_URL}/v1/groups/${g_id}")" = "200" ] || { echo "❌ iter4 moderation: expected 200 for public GET /v1/groups/:id before hide" >&2; exit 1; }

  hide_group_code="$(admin_http_code -X POST "${API_BASE_URL}/v1/admin/groups/${g_id}/hide" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"reason":"smoke"}')"
  [ "${hide_group_code}" = "200" ] || { echo "❌ iter4 moderation: expected 200 hiding group, got ${hide_group_code}" >&2; exit 1; }

  [ "$(http_code "${API_BASE_URL}/v1/groups/${g_id}")" = "404" ] || { echo "❌ iter4 moderation: expected 404 for public GET /v1/groups/:id when hidden" >&2; exit 1; }
  if curl -fsS "${API_BASE_URL}/v1/groups?limit=200" | grep -q "\"groupId\":\"${g_id}\""; then
    echo "❌ iter4 moderation: expected hidden group to be excluded from public list" >&2
    exit 1
  fi

  unhide_group_code="$(admin_http_code -X POST "${API_BASE_URL}/v1/admin/groups/${g_id}/unhide" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{}')"
  [ "${unhide_group_code}" = "200" ] || { echo "❌ iter4 moderation: expected 200 unhiding group, got ${unhide_group_code}" >&2; exit 1; }
  [ "$(http_code "${API_BASE_URL}/v1/groups/${g_id}")" = "200" ] || { echo "❌ iter4 moderation: expected 200 for public GET /v1/groups/:id after unhide" >&2; exit 1; }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${g_id}" -H "${auth_header}" >/dev/null
fi

########################################
# Iter-5 opt-in gates (API-stability only)
########################################

pick_other_user_id_for_iter5() {
  me="$1"
  json="$2"
  printf '%s' "${json}" | tr -d '\n' | awk -v me="${me}" -F'"userId":"' '{
    for (i = 2; i <= NF; i++) {
      split($i, a, "\"")
      if (a[1] != me) { print a[1]; exit }
    }
  }'
}

if [ "${EXPECT_ITER5_LIKES}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER5_LIKES=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-5 likes (opt-in): like/unlike idempotent + me/likes + likeCount/likedByMe + sort=likes cursor binding"

  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/likes/not-a-uuid")" = "400" ] || exit 1
  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/likes/not-a-uuid")" = "400" ] || exit 1

  missing_like_id="00000000-0000-4000-8000-000000000099"
  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/likes/${missing_like_id}")" = "404" ] || exit 1
  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/likes/${missing_like_id}")" = "404" ] || exit 1

  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/likes/${video_id}")" = "204" ] || exit 1
  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/likes/${video_id}")" = "204" ] || exit 1

  detail_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/videos/${video_id}")"
  printf '%s' "${detail_json}" | grep -q "\"likeCount\":" || { echo "❌ iter5 likes: expected /v1/videos/:id to include likeCount" >&2; echo "${detail_json}" >&2; exit 1; }
  printf '%s' "${detail_json}" | grep -q "\"likedByMe\":true" || { echo "❌ iter5 likes: expected /v1/videos/:id to include likedByMe=true after like" >&2; echo "${detail_json}" >&2; exit 1; }

  likes_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/likes?limit=50")"
  printf '%s' "${likes_json}" | grep -q "\"videoId\":\"${video_id}\"" || { echo "❌ iter5 likes: expected liked video to appear in /v1/me/likes" >&2; echo "${likes_json}" >&2; exit 1; }
  p7_expect_bad_cursor "iter5 me/likes bad cursor" "${tmpdir}/iter5.likes.badcursor.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/likes?limit=2&cursor=${P7_BAD_CURSOR}"

  p7_expect_bad_cursor "iter5 sort=likes bad cursor" "${tmpdir}/iter5.sortlikes.badcursor.json" \
    "${API_BASE_URL}/v1/videos?sort=likes&limit=1&cursor=${P7_BAD_CURSOR}"

  sort_json="$(curl -fsS "${API_BASE_URL}/v1/videos?sort=likes&limit=1")"
  cursor_likes="$(extract_json_string nextCursor "${sort_json}")"
  [ -n "${cursor_likes}" ] || { echo "❌ iter5 sort=likes: expected nextCursor (need >1 published videos)" >&2; echo "${sort_json}" >&2; exit 1; }
  p7_expect_bad_cursor "iter5 sort=likes cursor mismatch (sort=new)" "${tmpdir}/iter5.sortlikes.mismatch.json" \
    "${API_BASE_URL}/v1/videos?sort=new&limit=1&cursor=${cursor_likes}"

  # Tag sort=likes: require stable BAD_CURSOR behavior at minimum.
  p7_expect_bad_cursor "iter5 tag sort=likes bad cursor" "${tmpdir}/iter5.tags.sortlikes.badcursor.json" \
    "${API_BASE_URL}/v1/tags/travel?sort=likes&limit=1&cursor=${P7_BAD_CURSOR}"

  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/likes/${video_id}")" = "204" ] || exit 1
  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/likes/${video_id}")" = "204" ] || exit 1
fi

if [ "${EXPECT_ITER5_FOLLOWS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER5_FOLLOWS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-5 follows (opt-in): follow/unfollow idempotent + followerCount/followedByMe + creators directory"

  me_uid="$(me_user_id_for_iter3)" || exit 1

  seed_json="$(curl -fsS "${API_BASE_URL}/v1/videos/${SEED_DEMO_VIDEO_ID}")"
  target_uid="$(extract_json_string creatorUserId "${seed_json}")"
  if [ -z "${target_uid}" ] || [ "${target_uid}" = "${me_uid}" ]; then
    creators_json="$(curl -fsS "${API_BASE_URL}/v1/creators?limit=20")"
    target_uid="$(pick_other_user_id_for_iter5 "${me_uid}" "${creators_json}")"
  fi
  if [ -z "${target_uid}" ] || [ "${target_uid}" = "${me_uid}" ]; then
    if [ -z "${admin_auth_header}" ]; then
      echo "❌ iter5 follows: could not pick a non-self follow target userId (and no admin bearer to create a test user)" >&2
      exit 1
    fi

    echo "⚠ iter5 follows: creating a new test user to follow (no existing non-self creators found)" >&2
    invite_code="$(p45_create_invite_code)"
    follow_email="iter5follow+$(date +%s)@vedio.local"
    follow_password="iter5_password_123"
    reg_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/auth/register" \
      -H 'content-type: application/json' -H 'accept: application/json' \
      -d "{\"inviteCode\":\"${invite_code}\",\"email\":\"${follow_email}\",\"password\":\"${follow_password}\"}")"
    target_uid="$(extract_json_string userId "${reg_json}")"
    if [ -z "${target_uid}" ] || [ "${target_uid}" = "${me_uid}" ]; then
      echo "❌ iter5 follows: failed to create a non-self follow target via /v1/auth/register" >&2
      echo "${reg_json}" >&2
      exit 1
    fi
  fi

  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/following/not-a-uuid")" = "400" ] || exit 1
  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/following/${me_uid}")" = "400" ] || exit 1

  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/following/${target_uid}")" = "204" ] || exit 1
  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/following/${target_uid}")" = "204" ] || exit 1

  user_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/users/${target_uid}")"
  printf '%s' "${user_json}" | grep -q "\"followerCount\":" || { echo "❌ iter5 follows: expected /v1/users/:id to include followerCount" >&2; echo "${user_json}" >&2; exit 1; }
  printf '%s' "${user_json}" | grep -q "\"followedByMe\":true" || { echo "❌ iter5 follows: expected /v1/users/:id to include followedByMe=true after follow" >&2; echo "${user_json}" >&2; exit 1; }

  anon_user_json="$(curl -fsS "${API_BASE_URL}/v1/users/${target_uid}")"
  if printf '%s' "${anon_user_json}" | grep -q "\"followedByMe\""; then
    echo "❌ iter5 follows: expected followedByMe to be omitted when anonymous" >&2
    echo "${anon_user_json}" >&2
    exit 1
  fi

  p7_expect_bad_cursor "iter5 creators bad cursor" "${tmpdir}/iter5.creators.badcursor.json" \
    "${API_BASE_URL}/v1/creators?limit=2&cursor=${P7_BAD_CURSOR}"

  following_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/following?limit=200")"
  printf '%s' "${following_json}" | grep -q "\"userId\":\"${target_uid}\"" || {
    echo "❌ iter5 follows: expected followed user to appear in /v1/me/following" >&2
    echo "${following_json}" >&2
    exit 1
  }

  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/following/${target_uid}")" = "204" ] || exit 1
  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/following/${target_uid}")" = "204" ] || exit 1
fi

if [ "${EXPECT_ITER5_SUBSCRIPTIONS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER5_SUBSCRIPTIONS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-5 subscriptions (opt-in): /v1/me/subscriptions is published-only + BAD_CURSOR"

  me_uid="$(me_user_id_for_iter3)" || exit 1
  creators_json="$(curl -fsS "${API_BASE_URL}/v1/creators?limit=20")"
  target_uid="$(pick_other_user_id_for_iter5 "${me_uid}" "${creators_json}")"
  if [ -n "${target_uid}" ] && [ "${target_uid}" != "${me_uid}" ]; then
    http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/following/${target_uid}" >/dev/null || true
  fi

  subs_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/subscriptions?limit=20")"
  one_line="$(printf '%s' "${subs_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q '"items"' || { echo "❌ iter5 subscriptions: expected response to include items" >&2; echo "${subs_json}" >&2; exit 1; }
  if printf '%s' "${one_line}" | grep -q '"status":"ready"'; then
    echo "❌ iter5 subscriptions: expected published-only items (found status=ready)" >&2
    echo "${subs_json}" >&2
    exit 1
  fi

  p7_expect_bad_cursor "iter5 subscriptions bad cursor" "${tmpdir}/iter5.subscriptions.badcursor.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/subscriptions?limit=2&cursor=${P7_BAD_CURSOR}"
fi

if [ "${EXPECT_ITER5_PLAYLIST_DESCRIPTION}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER5_PLAYLIST_DESCRIPTION=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-5 playlist description (opt-in): create/edit/public shows description + stable 400"

  stamp="$(date +%s)"
  desc="qa-smoke-iter5-desc-${stamp}"
  g_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter5-group-${stamp}\",\"visibility\":\"public\",\"description\":\"${desc}\"}")"
  g_id="$(extract_json_string groupId "${g_json}")"
  [ -n "${g_id}" ] || { echo "❌ iter5 playlist desc: could not extract groupId" >&2; echo "${g_json}" >&2; exit 1; }
  printf '%s' "${g_json}" | tr -d '\n' | grep -q "\"description\":\"${desc}\"" || { echo "❌ iter5 playlist desc: expected create response to include description" >&2; echo "${g_json}" >&2; exit 1; }

  desc2="qa-smoke-iter5-desc2-${stamp}"
  patch_json="$(curl -fsS -X PATCH "${API_BASE_URL}/v1/me/groups/${g_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"description\":\"${desc2}\"}")"
  printf '%s' "${patch_json}" | tr -d '\n' | grep -q "\"description\":\"${desc2}\"" || { echo "❌ iter5 playlist desc: expected patch response to include updated description" >&2; echo "${patch_json}" >&2; exit 1; }

  long_desc="$(awk 'BEGIN{for(i=0;i<2001;i++)printf "a"}')"
  [ "$(http_code -X PATCH "${API_BASE_URL}/v1/me/groups/${g_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"description\":\"${long_desc}\"}")" = "400" ] || exit 1

  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${g_id}/videos/${video_id}" -H "${auth_header}" >/dev/null
  public_json="$(curl -fsS "${API_BASE_URL}/v1/groups/${g_id}?limit=1")"
  printf '%s' "${public_json}" | tr -d '\n' | grep -q "\"description\":\"${desc2}\"" || {
    echo "❌ iter5 playlist desc: expected public group GET to include description" >&2
    echo "${public_json}" >&2
    exit 1
  }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${g_id}" -H "${auth_header}" >/dev/null
fi

if [ "${EXPECT_ITER5_ADMIN_SOCIAL_DIAGNOSTICS}" = "1" ]; then
  echo "▶ Iter-5 admin social diagnostics (opt-in): admin-only + totals/top lists"

  anon_code="$(http_code "${API_BASE_URL}/v1/admin/diagnostics/social")"
  case "${anon_code}" in
    401|403) : ;;
    *) echo "❌ iter5 diagnostics: expected 401/403 when unauthenticated, got ${anon_code}" >&2; exit 1 ;;
  esac

  diag_json="$(admin_curl "${API_BASE_URL}/v1/admin/diagnostics/social")"
  one_line="$(printf '%s' "${diag_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q '"totals"' || { echo "❌ iter5 diagnostics: expected totals" >&2; echo "${diag_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q '"topLikedVideos"' || { echo "❌ iter5 diagnostics: expected topLikedVideos" >&2; echo "${diag_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q '"topFollowedCreators"' || { echo "❌ iter5 diagnostics: expected topFollowedCreators" >&2; echo "${diag_json}" >&2; exit 1; }
fi

########################################
# Iter-6 opt-in gates (API-stability only)
########################################

if [ "${EXPECT_ITER6_HISTORY}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER6_HISTORY=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ -z "${admin_auth_header}" ] && ! ( [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ] ); then
    echo "❌ EXPECT_ITER6_HISTORY=1 requires admin auth (bearer preferred; legacy: ADMIN_KEY if allowed)" >&2
    exit 1
  fi

  echo "▶ Iter-6 history (opt-in): history list + pause + mark watched/unwatched + cursor binding"

  extra_vid="$(create_ready_video "qa-smoke-iter6-history-$(date +%s)")" || exit 1
  admin_curl -X POST "${API_BASE_URL}/v1/videos/${extra_vid}/publish" >/dev/null

  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/history")" = "204" ] || exit 1
  [ "$(http_code -H "${auth_header}" "${API_BASE_URL}/v1/me/history?limit=5")" = "200" ] || exit 1

  [ "$(http_code -X PUT "${API_BASE_URL}/v1/me/history/${video_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{}')" = "204" ] || exit 1
  [ "$(http_code -X PUT "${API_BASE_URL}/v1/me/history/${video_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{}')" = "204" ] || exit 1

  [ "$(http_code -X PUT "${API_BASE_URL}/v1/me/history/${extra_vid}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{}')" = "204" ] || exit 1

  hist_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/history?limit=50")"
  printf '%s' "${hist_json}" | grep -q "\"videoId\":\"${video_id}\"" || {
    echo "❌ iter6 history: expected history list to include videoId ${video_id}" >&2
    echo "${hist_json}" >&2
    exit 1
  }

  page1_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/history?limit=1")"
  cursor="$(extract_json_string nextCursor "${page1_json}")"
  if [ -z "${cursor}" ]; then
    echo "❌ iter6 history: expected nextCursor for limit=1 with >=2 history items" >&2
    echo "${page1_json}" >&2
    exit 1
  fi

  mismatch_code="$(http_code -H "${auth_header}" "${API_BASE_URL}/v1/me/history?limit=1&q=mismatch&cursor=${cursor}")"
  [ "${mismatch_code}" = "400" ] || { echo "❌ iter6 history: expected 400 for cursor/q mismatch, got ${mismatch_code}" >&2; exit 1; }

  p7_expect_bad_cursor "iter6 history bad cursor" "${tmpdir}/iter6.history.badcursor.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/history?limit=2&cursor=${P7_BAD_CURSOR}"

  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/history/pause")" = "204" ] || exit 1
  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/history/pause")" = "204" ] || exit 1

  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/history/${video_id}")" = "204" ] || exit 1
  hist2_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/history?limit=50")"
  if printf '%s' "${hist2_json}" | grep -q "\"videoId\":\"${video_id}\""; then
    echo "❌ iter6 history: expected deleted entry to be removed from list" >&2
    echo "${hist2_json}" >&2
    exit 1
  fi

  [ "$(http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/me/history")" = "204" ] || exit 1

  # Best-effort cleanup extra video.
  http_code -X DELETE -H "${auth_header}" "${API_BASE_URL}/v1/videos/${extra_vid}" >/dev/null || true
fi

if [ "${EXPECT_ITER6_SUBSCRIPTIONS_FILTERS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER6_SUBSCRIPTIONS_FILTERS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-6 subscriptions filters (opt-in): unwatched + creatorUserId + cursor binding"

  [ "$(http_code -H "${auth_header}" "${API_BASE_URL}/v1/me/subscriptions?limit=5&creatorUserId=not-a-uuid")" = "400" ] || exit 1
  [ "$(http_code -H "${auth_header}" "${API_BASE_URL}/v1/me/subscriptions?limit=5&unwatched=1&cursor=${P7_BAD_CURSOR}")" = "400" ] || exit 1

  p7_expect_bad_cursor "iter6 subscriptions bad cursor (unwatched=1)" "${tmpdir}/iter6.subs.badcursor.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/subscriptions?limit=2&unwatched=1&cursor=${P7_BAD_CURSOR}"

  me_uid="$(me_user_id_for_iter3)" || exit 1
  creators_json="$(curl -fsS "${API_BASE_URL}/v1/creators?limit=20" || true)"
  target_uid="$(pick_other_user_id_for_iter5 "${me_uid}" "${creators_json}")"
  if [ -n "${target_uid}" ] && [ "${target_uid}" != "${me_uid}" ]; then
    [ "$(http_code -H "${auth_header}" "${API_BASE_URL}/v1/me/subscriptions?limit=5&creatorUserId=${target_uid}")" = "200" ] || exit 1
    [ "$(http_code -H "${auth_header}" "${API_BASE_URL}/v1/me/subscriptions?limit=5&creatorUserId=${target_uid}&unwatched=1")" = "200" ] || exit 1
  fi
fi

if [ "${EXPECT_ITER6_NOTIFICATIONS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER6_NOTIFICATIONS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-6 notifications (opt-in): list + mark-all-seen + notifyEnabled validation"

  notifs_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/notifications?limit=10")"
  one_line="$(printf '%s' "${notifs_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q '"items"' || { echo "❌ iter6 notifications: expected items" >&2; echo "${notifs_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q '"nextCursor"' || { echo "❌ iter6 notifications: expected nextCursor" >&2; echo "${notifs_json}" >&2; exit 1; }

  p7_expect_bad_cursor "iter6 notifications bad cursor" "${tmpdir}/iter6.notifs.badcursor.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/notifications?limit=2&cursor=${P7_BAD_CURSOR}"

  [ "$(http_code -X POST -H "${auth_header}" "${API_BASE_URL}/v1/me/notifications/mark-all-seen")" = "204" ] || exit 1

  [ "$(http_code -X PATCH "${API_BASE_URL}/v1/me/following/not-a-uuid" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"notifyEnabled":true}')" = "400" ] || exit 1

  # Best-effort: if we can pick a follow target, toggle notifyEnabled.
  me_uid="$(me_user_id_for_iter3)" || exit 1
  creators_json="$(curl -fsS "${API_BASE_URL}/v1/creators?limit=20" || true)"
  target_uid="$(pick_other_user_id_for_iter5 "${me_uid}" "${creators_json}")"
  if [ -n "${target_uid}" ] && [ "${target_uid}" != "${me_uid}" ]; then
    http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/following/${target_uid}" >/dev/null || true
    code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/following/${target_uid}" \
      -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
      -d '{"notifyEnabled":true}')"
    case "${code}" in
      200|204) : ;;
      *) echo "❌ iter6 notifications: expected 200/204 for notifyEnabled=true, got ${code}" >&2; exit 1 ;;
    esac
  fi
fi

if [ "${EXPECT_ITER6_CHANNEL_BANNER}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER6_CHANNEL_BANNER=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ ! -f "/seed/demo.jpg" ]; then
    echo "❌ EXPECT_ITER6_CHANNEL_BANNER=1 requires /seed/demo.jpg to exist; mount ./ops/seed to /seed in compose" >&2
    exit 1
  fi

  echo "▶ Iter-6 channel banner (opt-in): upload-url -> PUT -> upload-complete -> users/:id bannerUrl"

  up_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/profile/banner-upload-url" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"contentType":"image/jpeg"}')"
  upload_id="$(extract_json_string uploadId "${up_json}")"
  put_url="$(extract_json_string url "${up_json}")"
  if [ -z "${upload_id}" ] || [ -z "${put_url}" ]; then
    echo "❌ iter6 banner: could not extract uploadId/url from banner-upload-url response" >&2
    echo "${up_json}" >&2
    exit 1
  fi

  put_without_scheme="${put_url#http://}"
  put_without_scheme="${put_without_scheme#https://}"
  put_signed_host="${put_without_scheme%%/*}"
  put_rest="${put_without_scheme#*/}"
  if [ -z "${put_signed_host}" ] || [ "${put_rest}" = "${put_without_scheme}" ]; then
    echo "❌ iter6 banner: could not parse put url host/path" >&2
    echo "${put_url}" >&2
    exit 1
  fi
  put_path_query="/${put_rest}"

  curl -fsS -X PUT -H "Host: ${put_signed_host}" -H 'Content-Type: image/jpeg' --data-binary "@/seed/demo.jpg" "${MINIO_BASE_URL}${put_path_query}" >/dev/null

  complete_code="$(http_code -X POST "${API_BASE_URL}/v1/profile/banner-upload-complete" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"uploadId\":\"${upload_id}\"}")"
  case "${complete_code}" in
    200|204) : ;;
    *) echo "❌ iter6 banner: expected 200/204 from banner-upload-complete, got ${complete_code}" >&2; exit 1 ;;
  esac

  me_uid="$(me_user_id_for_iter3)" || exit 1
  user_json="$(curl -fsS "${API_BASE_URL}/v1/users/${me_uid}")"
  printf '%s' "${user_json}" | tr -d '\n' | grep -q '"bannerUrl"' || {
    echo "❌ iter6 banner: expected /v1/users/:id to include bannerUrl" >&2
    echo "${user_json}" >&2
    exit 1
  }
fi

if [ "${EXPECT_ITER6_SEARCH_UNWATCHED}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER6_SEARCH_UNWATCHED=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-6 search unwatched (opt-in): /v1/videos?unwatched=1 excludes watched + BAD_CURSOR"

  http_code -X PUT "${API_BASE_URL}/v1/me/history/${video_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{}' >/dev/null || true

  unwatched_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/videos?limit=200&unwatched=1")"
  if printf '%s' "${unwatched_json}" | grep -q "\"videoId\":\"${video_id}\""; then
    echo "❌ iter6 search unwatched: expected watched video to be excluded" >&2
    echo "${unwatched_json}" >&2
    exit 1
  fi

  p7_expect_bad_cursor "iter6 videos unwatched bad cursor" "${tmpdir}/iter6.videos.unwatched.badcursor.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/videos?limit=2&unwatched=1&cursor=${P7_BAD_CURSOR}"
fi

if [ "${EXPECT_ITER6_SESSIONS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER6_SESSIONS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-6 sessions (opt-in): sessions list + revoke validation"

  sessions_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/auth/sessions")"
  one_line="$(printf '%s' "${sessions_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q '"items"' || { echo "❌ iter6 sessions: expected items" >&2; echo "${sessions_json}" >&2; exit 1; }

  [ "$(http_code -X POST "${API_BASE_URL}/v1/auth/sessions/not-a-uuid/revoke" -H "${auth_header}")" = "400" ] || exit 1
fi

if [ "${EXPECT_ITER6_PLAYLIST_DUPLICATE}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER6_PLAYLIST_DUPLICATE=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-6 playlist duplicate (opt-in): duplicate returns new groupId and preserves videos"

  stamp="$(date +%s)"
  g_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter6-dup-${stamp}\",\"visibility\":\"public\"}")"
  g_id="$(extract_json_string groupId "${g_json}")"
  [ -n "${g_id}" ] || { echo "❌ iter6 dup: could not extract groupId" >&2; echo "${g_json}" >&2; exit 1; }
  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${g_id}/videos/${video_id}" -H "${auth_header}" >/dev/null

  dup_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups/${g_id}/duplicate" -H "${auth_header}")"
  new_id="$(extract_json_string groupId "${dup_json}")"
  if [ -z "${new_id}" ]; then
    new_id="$(extract_json_string newGroupId "${dup_json}")"
  fi
  [ -n "${new_id}" ] || { echo "❌ iter6 dup: could not extract new groupId" >&2; echo "${dup_json}" >&2; exit 1; }

  public_json="$(curl -fsS "${API_BASE_URL}/v1/groups/${new_id}?limit=50")"
  printf '%s' "${public_json}" | grep -q "\"videoId\":\"${video_id}\"" || {
    echo "❌ iter6 dup: expected duplicated playlist to include original video" >&2
    echo "${public_json}" >&2
    exit 1
  }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${g_id}" -H "${auth_header}" >/dev/null
  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${new_id}" -H "${auth_header}" >/dev/null || true
fi

if [ "${EXPECT_ITER7_FEATURED_PLAYLIST}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER7_FEATURED_PLAYLIST=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-7 featured playlist (opt-in): PATCH /v1/profile/me featuredPlaylistId -> GET /v1/users/:id includes"

  [ "$(http_code -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"featuredPlaylistId":"not-a-uuid"}')" = "400" ] || exit 1

  stamp="$(date +%s)"
  g_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"qa-smoke-iter7-featured-${stamp}\",\"visibility\":\"public\"}")"
  g_id="$(extract_json_string groupId "${g_json}")"
  [ -n "${g_id}" ] || { echo "❌ iter7 featured playlist: could not extract groupId" >&2; echo "${g_json}" >&2; exit 1; }

  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${g_id}/videos/${video_id}" -H "${auth_header}" >/dev/null

  patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"featuredPlaylistId\":\"${g_id}\"}")"
  [ "${patch_code}" = "200" ] || { echo "❌ iter7 featured playlist: expected 200 from PATCH /v1/profile/me, got ${patch_code}" >&2; exit 1; }

  me_uid="$(me_user_id_for_iter3)" || exit 1
  user_json="$(curl -fsS "${API_BASE_URL}/v1/users/${me_uid}")"
  printf '%s' "${user_json}" | tr -d '\n' | grep -q "\"featuredPlaylistId\":\"${g_id}\"" || {
    echo "❌ iter7 featured playlist: expected /v1/users/:id to include featuredPlaylistId=${g_id}" >&2
    echo "${user_json}" >&2
    exit 1
  }

  http_code -X PATCH "${API_BASE_URL}/v1/profile/me" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"featuredPlaylistId":null}' >/dev/null || true

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${g_id}" -H "${auth_header}" >/dev/null || true
fi

if [ "${EXPECT_ITER8_UPDATES_SEED}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER8_UPDATES_SEED=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ -z "${admin_auth_header}" ] && ! ( [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ] ); then
    echo "❌ EXPECT_ITER8_UPDATES_SEED=1 requires admin auth (bearer preferred; legacy: ADMIN_KEY if allowed)" >&2
    exit 1
  fi

  echo "▶ Iter-8 updates seed (opt-in): create unseen notifications item for Updates UI (F117/F118)"

  invite_json="$(admin_curl -X POST "${API_BASE_URL}/v1/admin/invite-codes" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"maxUses":5}')" || exit 1
  invite_code="$(extract_json_string inviteCode "${invite_json}")"
  if [ -z "${invite_code}" ]; then
    echo "❌ iter8 updates seed: could not extract inviteCode from admin invite-codes response" >&2
    echo "${invite_json}" >&2
    exit 1
  fi

  creator_email="iter8updates+$(date +%s)@vedio.local"
  creator_password="iter8_updates_password_123"
  reg_code="$(curl -sS -o "${tmpdir}/iter8.creator.register.json" -w '%{http_code}' \
    -X POST "${API_BASE_URL}/v1/auth/register" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"inviteCode\":\"${invite_code}\",\"email\":\"${creator_email}\",\"password\":\"${creator_password}\"}")"
  if [ "${reg_code}" != "200" ]; then
    echo "❌ iter8 updates seed: expected 200 from POST /v1/auth/register, got ${reg_code}" >&2
    cat "${tmpdir}/iter8.creator.register.json" >&2 || true
    exit 1
  fi

  reg_json="$(cat "${tmpdir}/iter8.creator.register.json")"
  creator_token="$(extract_json_string token "${reg_json}")"
  creator_user_id="$(extract_json_string userId "${reg_json}")"
  if [ -z "${creator_token}" ] || [ -z "${creator_user_id}" ]; then
    echo "❌ iter8 updates seed: could not extract token/userId from register response" >&2
    echo "${reg_json}" >&2
    exit 1
  fi
  creator_auth_header="authorization: Bearer ${creator_token}"

  notif_vid="$(create_ready_video_for_auth_header "${creator_auth_header}" "qa-smoke-iter8-updates-$(date +%s)")" || exit 1

  [ "$(http_code -X PUT -H "${auth_header}" "${API_BASE_URL}/v1/me/following/${creator_user_id}")" = "204" ] || exit 1
  notify_patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/following/${creator_user_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"notifyEnabled":true}')"
  case "${notify_patch_code}" in
    200|204) : ;;
    *) echo "❌ iter8 updates seed: expected 200/204 for notifyEnabled=true, got ${notify_patch_code}" >&2; exit 1 ;;
  esac

  [ "$(http_code -X POST -H "${auth_header}" "${API_BASE_URL}/v1/me/notifications/mark-all-seen")" = "204" ] || exit 1
  sleep 2

  notifs_before_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/notifications?limit=5")"
  notifs_before_compact="$(printf '%s' "${notifs_before_json}" | tr -d '\n\r\t ')"
  if ! printf '%s' "${notifs_before_compact}" | grep -q '"items":\\[\\]'; then
    echo "❌ iter8 updates seed: expected notifications list to be empty after mark-all-seen" >&2
    echo "${notifs_before_json}" >&2
    exit 1
  fi

  admin_curl -X POST "${API_BASE_URL}/v1/videos/${notif_vid}/publish" >/dev/null

  tries=0
  while true; do
    notifs_after_json="$(curl -fsS -H "${auth_header}" "${API_BASE_URL}/v1/me/notifications?limit=5")"
    notifs_after_compact="$(printf '%s' "${notifs_after_json}" | tr -d '\n\r\t ')"
    if ! printf '%s' "${notifs_after_compact}" | grep -q '"items":\\[\\]'; then
      break
    fi
    tries=$((tries + 1))
    if [ "${tries}" -ge 10 ]; then
      echo "❌ iter8 updates seed: notifications list remained empty after publish (expected >=1 item)" >&2
      echo "${notifs_after_json}" >&2
      exit 1
    fi
    sleep 1
  done

  echo "✅ Iter-8 updates seed ok (created unseen notifications item)"
fi

if [ "${EXPECT_ITER1_TAGS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_ITER1_TAGS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ Iter-1 tags (opt-in): GET /v1/tags returns published tag counts + BAD_CURSOR + q filter"
  iter1_tag="travel"

  patch_code="$(http_code -X PATCH "${API_BASE_URL}/v1/me/videos/${video_id}" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"tags\":[\"${iter1_tag}\"]}")"
  case "${patch_code}" in
    200|204) : ;;
    *)
      echo "❌ iter1 tags: expected 200/204 for PATCH /v1/me/videos/:id (tags), got ${patch_code}" >&2
      exit 1
      ;;
  esac

  tags_json="$(curl -fsS "${API_BASE_URL}/v1/tags?limit=50")"
  one_line="$(printf '%s' "${tags_json}" | tr -d '\n')"
  printf '%s' "${one_line}" | grep -q '"items"' || { echo "❌ iter1 tags: expected response to include items" >&2; echo "${tags_json}" >&2; exit 1; }
  printf '%s' "${one_line}" | grep -q '"nextCursor"' || { echo "❌ iter1 tags: expected response to include nextCursor" >&2; echo "${tags_json}" >&2; exit 1; }

  count="$(printf '%s' "${one_line}" | sed -n "s/.*\\\"tag\\\":\\\"${iter1_tag}\\\"[^}]*\\\"publishedVideoCount\\\":\\([0-9][0-9]*\\).*/\\1/p" | head -n 1)"
  if [ -z "${count}" ]; then
    echo "❌ iter1 tags: expected tag '${iter1_tag}' to appear with publishedVideoCount" >&2
    echo "${tags_json}" >&2
    exit 1
  fi
  if [ "${count}" -lt 1 ]; then
    echo "❌ iter1 tags: expected publishedVideoCount>=1 for '${iter1_tag}', got ${count}" >&2
    echo "${tags_json}" >&2
    exit 1
  fi

  tags_q_json="$(curl -fsS "${API_BASE_URL}/v1/tags?limit=50&q=trav")"
  printf '%s' "${tags_q_json}" | tr -d '\n' | grep -q "\"tag\":\"${iter1_tag}\"" || {
    echo "❌ iter1 tags: expected q=trav to match '${iter1_tag}'" >&2
    echo "${tags_q_json}" >&2
    exit 1
  }

  p7_expect_bad_cursor "iter1 tags bad cursor" "${tmpdir}/iter1.tags.badcursor.json" \
    "${API_BASE_URL}/v1/tags?cursor=${P7_BAD_CURSOR}&limit=10"
fi

if [ "${EXPECT_ITER1_DOWNLOAD_URL}" = "1" ]; then
  echo "▶ Iter-1 download-url (opt-in): GET /v1/videos/:videoId/download-url returns {url,expiresAt}"

  # Prefer the demo seed videoId when available so the gate doesn't depend on prior upload steps.
  # Fall back to the just-uploaded video or public list parsing when the seed video isn't present.
  download_video_id="${SEED_DEMO_VIDEO_ID}"
  if [ -n "${download_video_id}" ]; then
    seed_probe_code="$(http_code "${API_BASE_URL}/v1/videos/${download_video_id}/download-url")"
    if [ "${seed_probe_code}" != "200" ]; then
      download_video_id=""
    fi
  fi
  if [ -z "${download_video_id}" ] && [ -n "${video_id}" ]; then
    upload_probe_code="$(http_code "${API_BASE_URL}/v1/videos/${video_id}/download-url")"
    if [ "${upload_probe_code}" = "200" ]; then
      download_video_id="${video_id}"
    fi
  fi
  if [ -z "${download_video_id}" ]; then
    list_json="$(curl -fsS "${API_BASE_URL}/v1/videos?limit=1")"
    download_video_id="$(printf '%s' "${list_json}" | tr -d '\n' | sed -n 's/.*"videoId":"\\([^"]*\\)".*/\\1/p' | head -n 1)"
    if [ -z "${download_video_id}" ]; then
      echo "❌ iter1 download-url: could not determine a videoId (seed/upload/list)" >&2
      echo "${list_json}" >&2
      exit 1
    fi
  fi

  out="${tmpdir}/iter1.download-url.json"
  code="$(fetch_code_and_body "${out}" "${API_BASE_URL}/v1/videos/${download_video_id}/download-url")"
  if [ "${code}" != "200" ]; then
    echo "❌ iter1 download-url: expected 200, got ${code}" >&2
    cat "${out}" >&2 || true
    exit 1
  fi

  body="$(cat "${out}")"
  url="$(extract_json_string url "${body}")"
  expires_at="$(extract_json_string expiresAt "${body}")"
  if [ -z "${url}" ] || [ -z "${expires_at}" ]; then
    echo "❌ iter1 download-url: expected {url,expiresAt} in response" >&2
    echo "${body}" >&2
    exit 1
  fi
  printf '%s' "${url}" | grep -qi 'response-content-disposition=attachment' || {
    echo "❌ iter1 download-url: expected presigned url to include response-content-disposition=attachment" >&2
    echo "${body}" >&2
    exit 1
  }
fi

thumbnail_wait "${video_id}"

if [ "${EXPECT_P2_WATCH_VIDEO_GROUPS}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_P2_WATCH_VIDEO_GROUPS=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ P2 watch video groups (opt-in): /v1/me/videos/:videoId/groups returns membership"
  unauth_groups_code="$(http_code "${API_BASE_URL}/v1/me/videos/${video_id}/groups")"
  if [ "${unauth_groups_code}" != "401" ] && [ "${unauth_groups_code}" != "403" ]; then
    echo "❌ expected 401/403 for unauth GET /v1/me/videos/:videoId/groups, got ${unauth_groups_code}" >&2
    exit 1
  fi

  p2_group_a_name="qa-smoke-p2-video-groups-a-$(date +%s)"
  p2_group_a_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"${p2_group_a_name}\"}")"
  p2_group_a_id="$(extract_json_string groupId "${p2_group_a_json}")"
  if [ -z "${p2_group_a_id}" ]; then
    echo "❌ could not extract groupId from create group response (P2 video groups)" >&2
    echo "${p2_group_a_json}" >&2
    exit 1
  fi

  p2_group_b_name="qa-smoke-p2-video-groups-b-$(date +%s)"
  p2_group_b_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"${p2_group_b_name}\"}")"
  p2_group_b_id="$(extract_json_string groupId "${p2_group_b_json}")"
  if [ -z "${p2_group_b_id}" ]; then
    echo "❌ could not extract groupId from create group response (P2 video groups)" >&2
    echo "${p2_group_b_json}" >&2
    exit 1
  fi

  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${p2_group_a_id}/videos/${video_id}" -H "${auth_header}" >/dev/null
  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${p2_group_b_id}/videos/${video_id}" -H "${auth_header}" >/dev/null

  p2_out="${tmpdir}/p2.video.groups.json"
  p2_code="$(fetch_code_and_body "${p2_out}" -H "${auth_header}" "${API_BASE_URL}/v1/me/videos/${video_id}/groups")"
  if [ "${p2_code}" != "200" ]; then
    echo "❌ expected 200 for GET /v1/me/videos/:videoId/groups, got ${p2_code}" >&2
    cat "${p2_out}" >&2 || true
    exit 1
  fi

  p2_one_line="$(cat "${p2_out}" | tr -d '\n')"
  printf '%s' "${p2_one_line}" | grep -q "\"groupId\":\"${p2_group_a_id}\"" || {
    echo "❌ expected groups response to include groupId ${p2_group_a_id} (P2 video groups)" >&2
    cat "${p2_out}" >&2 || true
    exit 1
  }
  printf '%s' "${p2_one_line}" | grep -q "\"groupId\":\"${p2_group_b_id}\"" || {
    echo "❌ expected groups response to include groupId ${p2_group_b_id} (P2 video groups)" >&2
    cat "${p2_out}" >&2 || true
    exit 1
  }
  printf '%s' "${p2_one_line}" | grep -q "\"name\":\"${p2_group_a_name}\"" || {
    echo "❌ expected groups response to include group name ${p2_group_a_name} (P2 video groups)" >&2
    cat "${p2_out}" >&2 || true
    exit 1
  }
  printf '%s' "${p2_one_line}" | grep -q "\"name\":\"${p2_group_b_name}\"" || {
    echo "❌ expected groups response to include group name ${p2_group_b_name} (P2 video groups)" >&2
    cat "${p2_out}" >&2 || true
    exit 1
  }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${p2_group_a_id}" -H "${auth_header}" >/dev/null
  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${p2_group_b_id}" -H "${auth_header}" >/dev/null
  echo "✅ P2 watch video groups gate ok"
fi

if [ "${EXPECT_P7_GROUP_COVER}" = "1" ]; then
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_P7_GROUP_COVER=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi

  echo "▶ P7 groups cover (opt-in): list items include coverThumbnailUrl (first published in group)"
  group_name="qa-smoke-group-$(date +%s)"

  group_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/me/groups" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"name\":\"${group_name}\",\"visibility\":\"public\"}")"
  group_id="$(extract_json_string groupId "${group_json}")"
  if [ -z "${group_id}" ]; then
    echo "❌ could not extract groupId from create group response" >&2
    echo "${group_json}" >&2
    exit 1
  fi

  curl -fsS -X PUT "${API_BASE_URL}/v1/me/groups/${group_id}/videos/${video_id}" -H "${auth_header}" >/dev/null

  groups_json="$(curl -fsS "${API_BASE_URL}/v1/groups?limit=1&q=${group_name}")"
  one_line_groups="$(printf '%s' "${groups_json}" | tr -d '\n')"

  group_obj="$(printf '%s' "${one_line_groups}" | sed -n "s/.*\\({[^}]*\\\"groupId\\\":\\\"${group_id}\\\"[^}]*}\\).*/\\1/p" | head -n 1)"
  if [ -z "${group_obj}" ]; then
    echo "❌ expected group to appear in public /v1/groups list" >&2
    echo "${groups_json}" >&2
    exit 1
  fi

  printf '%s' "${group_obj}" | grep -q "\"name\":\"${group_name}\"" || { echo "❌ expected /v1/groups item to include group name" >&2; exit 1; }
  printf '%s' "${group_obj}" | grep -q "\"videoCount\":1" || { echo "❌ expected /v1/groups item videoCount=1 for a new group with one published video" >&2; exit 1; }
  printf '%s' "${group_obj}" | grep -Eq "\"coverThumbnailUrl\":null|\"coverThumbnailUrl\":\"" || { echo "❌ expected /v1/groups item to include coverThumbnailUrl (string or null)" >&2; exit 1; }

  curl -fsS -X DELETE "${API_BASE_URL}/v1/me/groups/${group_id}" -H "${auth_header}" >/dev/null
fi

if [ "${EXPECT_P7_PAGINATION}" = "1" ]; then
  echo "▶ P7 pagination invariants (opt-in): BAD_CURSOR + limit clamp/400"

  # Public list endpoints (must parse cursor + clamp limit).
  p7_expect_bad_cursor "P7 public videos BAD_CURSOR" "${tmpdir}/p7.videos.bad_cursor.json" \
    "${API_BASE_URL}/v1/videos?limit=2&cursor=${P7_BAD_CURSOR}"
  p7_expect_limit_invalid_400 "P7 public videos limit=0" "${tmpdir}/p7.videos.limit0.json" \
    "${API_BASE_URL}/v1/videos?limit=0"
  p7_expect_limit_invalid_400 "P7 public videos limit=NaN" "${tmpdir}/p7.videos.limitnan.json" \
    "${API_BASE_URL}/v1/videos?limit=NaN"
  p7_expect_limit_clamp_200 "P7 public videos clamp" "${tmpdir}/p7.videos.limitbig.json" \
    "${API_BASE_URL}/v1/videos?limit=999999"

  p7_expect_bad_cursor "P7 public groups BAD_CURSOR" "${tmpdir}/p7.groups.bad_cursor.json" \
    "${API_BASE_URL}/v1/groups?limit=2&cursor=${P7_BAD_CURSOR}"
  p7_expect_limit_invalid_400 "P7 public groups limit=0" "${tmpdir}/p7.groups.limit0.json" \
    "${API_BASE_URL}/v1/groups?limit=0"
  p7_expect_limit_invalid_400 "P7 public groups limit=NaN" "${tmpdir}/p7.groups.limitnan.json" \
    "${API_BASE_URL}/v1/groups?limit=NaN"
  p7_expect_limit_clamp_200 "P7 public groups clamp" "${tmpdir}/p7.groups.limitbig.json" \
    "${API_BASE_URL}/v1/groups?limit=999999"

  # User-owned endpoints require a user bearer token.
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_P7_PAGINATION=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  p7_expect_bad_cursor "P7 me/groups BAD_CURSOR" "${tmpdir}/p7.me.groups.bad_cursor.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/groups?limit=2&cursor=${P7_BAD_CURSOR}"
  p7_expect_limit_invalid_400 "P7 me/groups limit=0" "${tmpdir}/p7.me.groups.limit0.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/groups?limit=0"
  p7_expect_limit_invalid_400 "P7 me/groups limit=NaN" "${tmpdir}/p7.me.groups.limitnan.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/groups?limit=NaN"
  p7_expect_limit_clamp_200 "P7 me/groups clamp" "${tmpdir}/p7.me.groups.limitbig.json" \
    -H "${auth_header}" "${API_BASE_URL}/v1/me/groups?limit=999999"

  # Admin endpoints require admin auth (bearer preferred; legacy fallback may exist until --no-admin-key promotion).
  if [ -z "${admin_auth_header}" ] && ! ( [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ] ); then
    echo "❌ EXPECT_P7_PAGINATION=1 requires admin auth (set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN; legacy: ADMIN_KEY if allowed)" >&2
    exit 1
  fi
  # Use admin_curl fallback logic by passing through curl args to get the right header.
  # For these probes, we call curl directly to capture bodies and codes, preferring bearer if available.
  if [ -n "${admin_auth_header}" ]; then
    p7_expect_bad_cursor "P7 admin/videos BAD_CURSOR" "${tmpdir}/p7.admin.videos.bad_cursor.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/videos?status=all&limit=2&cursor=${P7_BAD_CURSOR}"
    p7_expect_limit_invalid_400 "P7 admin/videos limit=0" "${tmpdir}/p7.admin.videos.limit0.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/videos?status=all&limit=0"
    p7_expect_limit_invalid_400 "P7 admin/videos limit=NaN" "${tmpdir}/p7.admin.videos.limitnan.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/videos?status=all&limit=NaN"
    p7_expect_limit_clamp_200 "P7 admin/videos clamp" "${tmpdir}/p7.admin.videos.limitbig.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/videos?status=all&limit=999999"

    p7_expect_bad_cursor "P7 admin/groups BAD_CURSOR" "${tmpdir}/p7.admin.groups.bad_cursor.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/groups?limit=2&cursor=${P7_BAD_CURSOR}"
    p7_expect_limit_invalid_400 "P7 admin/groups limit=0" "${tmpdir}/p7.admin.groups.limit0.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/groups?limit=0"
    p7_expect_limit_invalid_400 "P7 admin/groups limit=NaN" "${tmpdir}/p7.admin.groups.limitnan.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/groups?limit=NaN"
    p7_expect_limit_clamp_200 "P7 admin/groups clamp" "${tmpdir}/p7.admin.groups.limitbig.json" \
      -H "${admin_auth_header}" "${API_BASE_URL}/v1/admin/groups?limit=999999"
  else
    p7_expect_bad_cursor "P7 admin/videos BAD_CURSOR (x-admin-key fallback)" "${tmpdir}/p7.admin.videos.bad_cursor.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/videos?status=all&limit=2&cursor=${P7_BAD_CURSOR}"
    p7_expect_limit_invalid_400 "P7 admin/videos limit=0 (x-admin-key fallback)" "${tmpdir}/p7.admin.videos.limit0.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/videos?status=all&limit=0"
    p7_expect_limit_invalid_400 "P7 admin/videos limit=NaN (x-admin-key fallback)" "${tmpdir}/p7.admin.videos.limitnan.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/videos?status=all&limit=NaN"
    p7_expect_limit_clamp_200 "P7 admin/videos clamp (x-admin-key fallback)" "${tmpdir}/p7.admin.videos.limitbig.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/videos?status=all&limit=999999"

    p7_expect_bad_cursor "P7 admin/groups BAD_CURSOR (x-admin-key fallback)" "${tmpdir}/p7.admin.groups.bad_cursor.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/groups?limit=2&cursor=${P7_BAD_CURSOR}"
    p7_expect_limit_invalid_400 "P7 admin/groups limit=0 (x-admin-key fallback)" "${tmpdir}/p7.admin.groups.limit0.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/groups?limit=0"
    p7_expect_limit_invalid_400 "P7 admin/groups limit=NaN (x-admin-key fallback)" "${tmpdir}/p7.admin.groups.limitnan.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/groups?limit=NaN"
    p7_expect_limit_clamp_200 "P7 admin/groups clamp (x-admin-key fallback)" "${tmpdir}/p7.admin.groups.limitbig.json" \
      -H "x-admin-key: ${ADMIN_KEY}" "${API_BASE_URL}/v1/admin/groups?limit=999999"
  fi

  echo "✅ P7 pagination invariants ok"
fi

if [ "${EXPECT_P7_ADMIN}" = "1" ]; then
  echo "▶ P7 admin bulk ops (opt-in): bulk publish/unpublish/delete"
  if [ -z "${auth_header}" ]; then
    echo "❌ EXPECT_P7_ADMIN=1 requires a user bearer token (enable auth bootstrap or EXPECT_P45_REGISTER)" >&2
    exit 1
  fi
  if [ -z "${admin_auth_header}" ] && ! ( [ "${ALLOW_ADMIN_KEY}" = "1" ] && [ -n "${ADMIN_KEY:-}" ] ); then
    echo "❌ EXPECT_P7_ADMIN=1 requires admin auth (set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN; legacy: ADMIN_KEY if allowed)" >&2
    exit 1
  fi

  p7_bogus_video_id="11111111-1111-4111-8111-111111111111"

  bulk_publish_json="$(admin_curl -X POST "${API_BASE_URL}/v1/admin/videos/bulk-publish" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"videoIds\":[\"${video_id}\",\"${p7_bogus_video_id}\"]}")"
  bulk_publish_one_line="$(printf '%s' "${bulk_publish_json}" | tr -d '\n')"
  printf '%s' "${bulk_publish_one_line}" | grep -q '"ok":true' || { echo "❌ bulk-publish expected ok=true" >&2; echo "${bulk_publish_json}" >&2; exit 1; }
  printf '%s' "${bulk_publish_one_line}" | grep -q '"requested":2' || { echo "❌ bulk-publish expected requested=2" >&2; echo "${bulk_publish_json}" >&2; exit 1; }
  printf '%s' "${bulk_publish_one_line}" | grep -q '"matched":1' || { echo "❌ bulk-publish expected matched=1" >&2; echo "${bulk_publish_json}" >&2; exit 1; }
  printf '%s' "${bulk_publish_one_line}" | grep -q '"updated":1' || { echo "❌ bulk-publish expected updated=1" >&2; echo "${bulk_publish_json}" >&2; exit 1; }
  printf '%s' "${bulk_publish_one_line}" | grep -q '"notFound":1' || { echo "❌ bulk-publish expected notFound=1" >&2; echo "${bulk_publish_json}" >&2; exit 1; }

  bulk_del_create_json="$(curl -fsS -X POST "${API_BASE_URL}/v1/videos" \
    -H "${auth_header}" -H 'content-type: application/json' -H 'accept: application/json' \
    -d '{"title":"qa smoke bulk delete","description":""}')"
  bulk_del_video_id="$(extract_json_string videoId "${bulk_del_create_json}")"
  if [ -z "${bulk_del_video_id}" ]; then
    echo "❌ could not extract videoId from create video response (bulk-delete)" >&2
    echo "${bulk_del_create_json}" >&2
    exit 1
  fi

  bulk_delete_json="$(admin_curl -X POST "${API_BASE_URL}/v1/admin/videos/bulk-delete" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"videoIds\":[\"${bulk_del_video_id}\",\"${p7_bogus_video_id}\"]}")"
  bulk_delete_one_line="$(printf '%s' "${bulk_delete_json}" | tr -d '\n')"
  printf '%s' "${bulk_delete_one_line}" | grep -q '"ok":true' || { echo "❌ bulk-delete expected ok=true" >&2; echo "${bulk_delete_json}" >&2; exit 1; }
  printf '%s' "${bulk_delete_one_line}" | grep -q '"requested":2' || { echo "❌ bulk-delete expected requested=2" >&2; echo "${bulk_delete_json}" >&2; exit 1; }
  printf '%s' "${bulk_delete_one_line}" | grep -q '"matched":1' || { echo "❌ bulk-delete expected matched=1" >&2; echo "${bulk_delete_json}" >&2; exit 1; }
  printf '%s' "${bulk_delete_one_line}" | grep -q '"updated":1' || { echo "❌ bulk-delete expected updated=1" >&2; echo "${bulk_delete_json}" >&2; exit 1; }
  printf '%s' "${bulk_delete_one_line}" | grep -q '"notFound":1' || { echo "❌ bulk-delete expected notFound=1" >&2; echo "${bulk_delete_json}" >&2; exit 1; }
  [ "$(http_code "${API_BASE_URL}/v1/videos/${bulk_del_video_id}")" = "404" ] || { echo "❌ bulk-delete expected GET /v1/videos/:id to be 404" >&2; exit 1; }

  bulk_unpublish_json="$(admin_curl -X POST "${API_BASE_URL}/v1/admin/videos/bulk-unpublish" \
    -H 'content-type: application/json' -H 'accept: application/json' \
    -d "{\"videoIds\":[\"${video_id}\",\"${p7_bogus_video_id}\"]}")"
  bulk_unpublish_one_line="$(printf '%s' "${bulk_unpublish_json}" | tr -d '\n')"
  printf '%s' "${bulk_unpublish_one_line}" | grep -q '"ok":true' || { echo "❌ bulk-unpublish expected ok=true" >&2; echo "${bulk_unpublish_json}" >&2; exit 1; }
  printf '%s' "${bulk_unpublish_one_line}" | grep -q '"requested":2' || { echo "❌ bulk-unpublish expected requested=2" >&2; echo "${bulk_unpublish_json}" >&2; exit 1; }
  printf '%s' "${bulk_unpublish_one_line}" | grep -q '"matched":1' || { echo "❌ bulk-unpublish expected matched=1" >&2; echo "${bulk_unpublish_json}" >&2; exit 1; }
  printf '%s' "${bulk_unpublish_one_line}" | grep -q '"updated":1' || { echo "❌ bulk-unpublish expected updated=1" >&2; echo "${bulk_unpublish_json}" >&2; exit 1; }
  printf '%s' "${bulk_unpublish_one_line}" | grep -q '"notFound":1' || { echo "❌ bulk-unpublish expected notFound=1" >&2; echo "${bulk_unpublish_json}" >&2; exit 1; }

  if curl -fsS "${API_BASE_URL}/v1/videos?limit=100" | grep -q "${video_id}"; then
    echo "❌ bulk-unpublish expected video to be hidden from public list" >&2
    exit 1
  fi
  curl -fsS "${API_BASE_URL}/v1/videos/${video_id}/playback-url" >/dev/null
fi

echo "▶ unpublish -> hidden but playable"
admin_curl -X POST "${API_BASE_URL}/v1/admin/videos/${video_id}/unpublish" >/dev/null
if curl -fsS "${API_BASE_URL}/v1/videos?limit=100" | grep -q "${video_id}"; then
  echo "❌ video still appears in public list after unpublish" >&2
  exit 1
fi
curl -fsS "${API_BASE_URL}/v1/videos/${video_id}/playback-url" >/dev/null

echo "▶ delete -> API 404 on video + playback-url"
admin_curl -X DELETE "${API_BASE_URL}/v1/admin/videos/${video_id}" -o /dev/null -w '%{http_code}\n' | grep -q '^204$' || exit 1
[ "$(http_code "${API_BASE_URL}/v1/videos/${video_id}")" = "404" ] || exit 1
[ "$(http_code "${API_BASE_URL}/v1/videos/${video_id}/playback-url")" = "404" ] || exit 1

echo "✅ smoke ok"
