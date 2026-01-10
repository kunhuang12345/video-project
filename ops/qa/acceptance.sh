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
  --env-file PATH Use `docker compose --env-file PATH` (default: repo root `.env`).
  --project-name NAME Use `docker compose --project-name NAME` (helps avoid port/project collisions).
  --p0-p7        One-shot integrated P0–P7 gate. Implies: --no-admin-key + --thumbnails + --p45-all + --p45-avatar + --p6-all + --p7-all.
  --p1           Alias of --p0-p7.
  --p2-watch-groups Enable P2 watch groups endpoint gate in smoke (GET /v1/me/videos/:videoId/groups).
  --p3-studio    Enable P3 Studio API gate in smoke (GET /v1/me/videos + DELETE /v1/me/videos/:videoId).
  --p3-studio-status Enable P3 Studio status filter gate in smoke (GET /v1/me/videos?status=...).
  --p3-studio-edit Enable P3 Studio edit gate in smoke (PATCH /v1/me/videos/:videoId).
  --p3-library-meta Enable P3 Library metadata gate in smoke (watch-later/continue-watching return video metadata).
  --p3-library-clear Enable P3 Library clear-watch-later gate in smoke (DELETE /v1/me/watch-later).
  --p45-all      Enable P45 gates (register/profile/password/admin users). (Note: avatar is separate; use --p45-avatar.)
  --p6-all       Enable P6 gates (watch later / watch progress / continue watching).
  --p7-all       Enable P7 gates (groups cover + pagination invariants + admin bulk/publish-all).
  --p45          Alias of --p45-all.
  --p6           Alias of --p6-all.
  --p7           Alias of --p7-all.
  --thumbnails   Enable Phase 3 thumbnail gate in smoke (requires phase3 profile).
  --no-admin-key Disable legacy ADMIN_KEY / x-admin-key fallback in smoke.
  --p45-avatar   Enable P45 avatar upload gate in smoke (requires AUTH_BOOTSTRAP_* creds + /seed mount).
  --p7-group-cover Enable P7 group cover contract gate in smoke (requires auth + group endpoints).
  --p7-pagination Enable P7 pagination invariants gate in smoke (BAD_CURSOR + limit clamp/400).
  --p7-admin     Enable P7 admin gates in smoke (publish-all-in-group + bulk ops).
  --iter1-tags   Enable Iter-1 tags index API gate in smoke (GET /v1/tags + BAD_CURSOR + q filter).
  --iter1-download-url Enable Iter-1 download-url API gate in smoke (GET /v1/videos/:videoId/download-url).
  --iter1-studio-edit Alias of --p3-studio-edit (PATCH /v1/me/videos/:videoId title/description).
  --iter2-group-order Enable Iter-2 groups reorder API gate in smoke (PATCH /v1/me/groups/:groupId/videos/order).
  --iter2-group-cover Enable Iter-2 groups custom cover API gate in smoke (PATCH /v1/me/groups/:groupId {coverVideoId}).
  --iter2-publish-requests Enable Iter-2 publish request flow gate in smoke (POST /v1/me/videos/:id/request-publish + POST /v1/admin/videos/:id/approve-publish-request).
  --iter2-captions Enable Iter-2 captions upload+list API gate in smoke (POST /v1/me/videos/:id/captions/upload-url + upload-complete + GET /v1/videos/:id/captions).
  --iter2-storyboard Enable Iter-2 storyboard API gate in smoke (GET /v1/videos/:id/storyboard).
  --iter2-search-filters Enable Iter-2 search filters API gate in smoke (GET /v1/videos?duration=&uploaded=).
  --iter2-followed-tags Enable Iter-2 followed tags API gate in smoke (PUT/DELETE/GET /v1/me/followed-tags).
  --iter2-channel-profile Enable Iter-2 channel bio/links API gate in smoke (PATCH /v1/profile/me bio/links + GET /v1/users/:id includes fields).
  --iter2-audit-log Enable Iter-2 admin audit log API gate in smoke (GET /v1/admin/audit-log).
  --iter3-chapters Enable Iter-3 chapters API gate in smoke (GET/PUT /v1/me/videos/:id/chapters + public GET /v1/videos/:id/chapters).
  --iter3-suggest Enable Iter-3 search suggest API gate in smoke (GET /v1/search/suggest?q=...).
  --iter3-tags-sort Enable Iter-3 tags sort API gate in smoke (GET /v1/tags?sort=popular|az + cursor binding).
  --iter3-tag-creators Enable Iter-3 tag creators aggregation gate in smoke (GET /v1/tags/:tag/creators).
  --iter3-user-top-tags Enable Iter-3 user top tags aggregation gate in smoke (GET /v1/users/:id/top-tags).
  --iter3-featured Enable Iter-3 featured shelf API gate in smoke (GET /v1/featured).
  --iter3-admin-featured Enable Iter-3 featured admin API gate in smoke (GET/PUT /v1/admin/featured).
  --iter3-playlists Enable Iter-3 playlists rule gate in smoke (allow saving published non-owned videos into groups).
  --iter4-playlist-visibility Enable Iter-4 playlist visibility gate in smoke (groups.visibility private|unlisted|public).
  --iter4-new-releases Enable Iter-4 new releases filter gate in smoke (GET /v1/videos?publishedWithinDays=7 + cursor binding).
  --iter4-tag-bundles Enable Iter-4 tag bundles gate in smoke (GET /v1/tag-bundles + admin CRUD under /v1/admin/tag-bundles).
  --iter4-featured-video Enable Iter-4 channel featured video gate in smoke (PATCH /v1/profile/me featuredVideoId + GET /v1/users/:id includes).
  --iter4-moderation-hide Enable Iter-4 moderation hide/unhide gate in smoke (admin hide/unhide for videos+groups + public 404/exclusion).
  --iter5-likes   Enable Iter-5 likes gates in smoke (likes endpoints + likeCount/likedByMe + sort=likes cursor binding).
  --iter5-follows Enable Iter-5 follows gates in smoke (follow/unfollow + followerCount/followedByMe + creators directory).
  --iter5-subscriptions Enable Iter-5 subscriptions gates in smoke (subscriptions feed cursor + published-only).
  --iter5-playlist-description Enable Iter-5 playlist description gate in smoke (groups.description create/edit/public).
  --iter5-admin-social-diagnostics Enable Iter-5 admin social diagnostics gate in smoke (GET /v1/admin/diagnostics/social).
  --iter6-history Enable Iter-6 history gates in smoke (history list + pause + mark watched/unwatched + cursor binding).
  --iter6-subscriptions-filters Enable Iter-6 subscriptions filters gates in smoke (unwatched + creatorUserId + cursor binding).
  --iter6-notifications Enable Iter-6 notifications gates in smoke (notifications list + mark-all-seen + per-creator notify toggle validation).
  --iter6-channel-banner Enable Iter-6 channel banner upload gate in smoke (banner upload-url + upload-complete + users/:id bannerUrl).
  --iter6-search-unwatched Enable Iter-6 search unwatched filter gate in smoke (GET /v1/videos?unwatched=1 + cursor binding).
  --iter6-sessions Enable Iter-6 sessions management gate in smoke (GET /v1/auth/sessions + revoke validation).
  --iter6-playlist-duplicate Enable Iter-6 playlist duplicate gate in smoke (POST /v1/me/groups/:id/duplicate).
  --iter7-featured-playlist Enable Iter-7 featured playlist gate in smoke (PATCH /v1/profile/me featuredPlaylistId + GET /v1/users/:id includes).
  --iter8-updates-seed Enable Iter-8 deterministic Updates seed gate in smoke (create an unseen notifications item; supports F117/F118 observability).
  --no-build     Skip --build on bring-up.
  --no-up        Skip bring-up (assume stack already running; script will not start/modify services).

Examples:
  bash ops/qa/acceptance.sh
  bash ops/qa/acceptance.sh --env-file .env.example --project-name vedioqa
  bash ops/qa/acceptance.sh --thumbnails
  bash ops/qa/acceptance.sh --p2-watch-groups
  bash ops/qa/acceptance.sh --p45-avatar
USAGE
}

THUMBNAILS=0
NO_ADMIN_KEY=0
P2_WATCH_GROUPS=0
P3_STUDIO=0
P3_STUDIO_STATUS_FILTER=0
P3_STUDIO_EDIT=0
P3_LIBRARY_META=0
P3_LIBRARY_CLEAR_WATCH_LATER=0
P45_AVATAR=0
P45_ALL=0
P6_ALL=0
P7_GROUP_COVER=0
P7_PAGINATION=0
P7_ADMIN=0
P7_ALL=0
P0_P7=0
ITER1_TAGS=0
ITER1_DOWNLOAD_URL=0
ITER1_STUDIO_EDIT=0
ITER2_GROUP_ORDER=0
ITER2_GROUP_COVER=0
ITER2_PUBLISH_REQUESTS=0
ITER2_CAPTIONS=0
ITER2_STORYBOARD=0
ITER2_SEARCH_FILTERS=0
ITER2_FOLLOWED_TAGS=0
ITER2_CHANNEL_PROFILE=0
ITER2_AUDIT_LOG=0
ITER3_CHAPTERS=0
ITER3_SUGGEST=0
ITER3_TAGS_SORT=0
ITER3_TAG_CREATORS=0
ITER3_USER_TOP_TAGS=0
ITER3_FEATURED=0
ITER3_ADMIN_FEATURED=0
ITER3_PLAYLISTS=0
ITER4_PLAYLIST_VISIBILITY=0
ITER4_NEW_RELEASES=0
ITER4_TAG_BUNDLES=0
ITER4_FEATURED_VIDEO=0
ITER4_MODERATION_HIDE=0
ITER5_LIKES=0
ITER5_FOLLOWS=0
ITER5_SUBSCRIPTIONS=0
ITER5_PLAYLIST_DESCRIPTION=0
ITER5_ADMIN_SOCIAL_DIAGNOSTICS=0
ITER6_HISTORY=0
ITER6_SUBSCRIPTIONS_FILTERS=0
ITER6_NOTIFICATIONS=0
ITER6_CHANNEL_BANNER=0
ITER6_SEARCH_UNWATCHED=0
ITER6_SESSIONS=0
ITER6_PLAYLIST_DUPLICATE=0
ITER7_FEATURED_PLAYLIST=0
ITER8_UPDATES_SEED=0
NO_BUILD=0
NO_UP=0
ENV_FILE=""
PROJECT_NAME=""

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
    --p0-p7) P0_P7=1; shift ;;
    --p1) P0_P7=1; shift ;;
    --p2-watch-groups) P2_WATCH_GROUPS=1; shift ;;
    --p3-studio) P3_STUDIO=1; shift ;;
    --p3-studio-status) P3_STUDIO_STATUS_FILTER=1; shift ;;
    --p3-studio-edit) P3_STUDIO_EDIT=1; shift ;;
    --p3-library-meta) P3_LIBRARY_META=1; shift ;;
    --p3-library-clear) P3_LIBRARY_CLEAR_WATCH_LATER=1; shift ;;
    --p45|--p45-all) P45_ALL=1; shift ;;
    --p6|--p6-all) P6_ALL=1; shift ;;
    --p7|--p7-all) P7_ALL=1; shift ;;
    --thumbnails) THUMBNAILS=1; shift ;;
    --no-admin-key) NO_ADMIN_KEY=1; shift ;;
    --p45-avatar) P45_AVATAR=1; shift ;;
    --p7-group-cover) P7_GROUP_COVER=1; shift ;;
    --p7-pagination) P7_PAGINATION=1; shift ;;
    --p7-admin) P7_ADMIN=1; shift ;;
    --iter1-tags) ITER1_TAGS=1; shift ;;
    --iter1-download-url) ITER1_DOWNLOAD_URL=1; shift ;;
    --iter1-studio-edit) ITER1_STUDIO_EDIT=1; shift ;;
    --iter2-group-order) ITER2_GROUP_ORDER=1; shift ;;
    --iter2-group-cover) ITER2_GROUP_COVER=1; shift ;;
    --iter2-publish-requests) ITER2_PUBLISH_REQUESTS=1; shift ;;
    --iter2-captions) ITER2_CAPTIONS=1; shift ;;
    --iter2-storyboard) ITER2_STORYBOARD=1; shift ;;
    --iter2-search-filters) ITER2_SEARCH_FILTERS=1; shift ;;
    --iter2-followed-tags) ITER2_FOLLOWED_TAGS=1; shift ;;
    --iter2-channel-profile) ITER2_CHANNEL_PROFILE=1; shift ;;
    --iter2-audit-log) ITER2_AUDIT_LOG=1; shift ;;
    --iter3-chapters) ITER3_CHAPTERS=1; shift ;;
    --iter3-suggest) ITER3_SUGGEST=1; shift ;;
    --iter3-tags-sort) ITER3_TAGS_SORT=1; shift ;;
    --iter3-tag-creators) ITER3_TAG_CREATORS=1; shift ;;
    --iter3-user-top-tags) ITER3_USER_TOP_TAGS=1; shift ;;
    --iter3-featured) ITER3_FEATURED=1; shift ;;
    --iter3-admin-featured) ITER3_ADMIN_FEATURED=1; shift ;;
    --iter3-playlists) ITER3_PLAYLISTS=1; shift ;;
    --iter4-playlist-visibility) ITER4_PLAYLIST_VISIBILITY=1; shift ;;
    --iter4-new-releases) ITER4_NEW_RELEASES=1; shift ;;
    --iter4-tag-bundles) ITER4_TAG_BUNDLES=1; shift ;;
    --iter4-featured-video) ITER4_FEATURED_VIDEO=1; shift ;;
    --iter4-moderation-hide) ITER4_MODERATION_HIDE=1; shift ;;
    --iter5-likes) ITER5_LIKES=1; shift ;;
    --iter5-follows) ITER5_FOLLOWS=1; shift ;;
    --iter5-subscriptions) ITER5_SUBSCRIPTIONS=1; shift ;;
    --iter5-playlist-description) ITER5_PLAYLIST_DESCRIPTION=1; shift ;;
    --iter5-admin-social-diagnostics) ITER5_ADMIN_SOCIAL_DIAGNOSTICS=1; shift ;;
    --iter6-history) ITER6_HISTORY=1; shift ;;
    --iter6-subscriptions-filters) ITER6_SUBSCRIPTIONS_FILTERS=1; shift ;;
    --iter6-notifications) ITER6_NOTIFICATIONS=1; shift ;;
    --iter6-channel-banner) ITER6_CHANNEL_BANNER=1; shift ;;
    --iter6-search-unwatched) ITER6_SEARCH_UNWATCHED=1; shift ;;
    --iter6-sessions) ITER6_SESSIONS=1; shift ;;
    --iter6-playlist-duplicate) ITER6_PLAYLIST_DUPLICATE=1; shift ;;
    --iter7-featured-playlist) ITER7_FEATURED_PLAYLIST=1; shift ;;
    --iter8-updates-seed) ITER8_UPDATES_SEED=1; shift ;;
    --no-build) NO_BUILD=1; shift ;;
    --no-up) NO_UP=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "❌ unknown arg: $1" >&2; usage; exit 2 ;;
  esac
done

# Flag implications (derive once so logs reflect reality).
if [[ "$P0_P7" == "1" ]]; then
  NO_ADMIN_KEY=1
  THUMBNAILS=1
  P45_ALL=1
  P45_AVATAR=1
  P6_ALL=1
  P7_ALL=1
fi
if [[ "$P7_ALL" == "1" ]]; then
  P7_GROUP_COVER=1
  P7_PAGINATION=1
  P7_ADMIN=1
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

if [[ -z "${PROJECT_NAME}" && -f "${repo_root}/.git" ]]; then
  echo "⚠ detected git worktree. Without --project-name, docker compose will derive a per-folder project name and may create a new stack." >&2
  echo "  Recommendation: run against the shared integration stack by passing --project-name <shared> (and prefer --no-up)." >&2
fi

compose_base_args=()
env_file_for_parse=".env"
if [[ -n "${ENV_FILE}" ]]; then
  if [[ ! -f "${ENV_FILE}" ]]; then
    echo "❌ --env-file not found: ${ENV_FILE}" >&2
    exit 2
  fi
  compose_base_args+=(--env-file "${ENV_FILE}")
  env_file_for_parse="${ENV_FILE}"
fi
if [[ -n "${PROJECT_NAME}" ]]; then
  compose_base_args+=(--project-name "${PROJECT_NAME}")
fi

dc() {
  docker compose "${compose_base_args[@]}" "$@"
}

env_file_value() {
  local key="$1"
  local file="${2:-$env_file_for_parse}"
  # naive KEY=VALUE extraction (no quotes/escapes) — good enough for our .env style
  if [[ -f "$file" ]]; then
    { grep -E "^${key}=" "$file" || true; } | head -n 1 | sed -E "s/^${key}=//"
  fi
}

API_PORT="${API_PORT:-}"
WEB_PORT="${WEB_PORT:-}"
MINIO_PORT="${MINIO_PORT:-}"
if [[ -z "${API_PORT}" ]]; then API_PORT="$(env_file_value API_PORT)"; fi
if [[ -z "${WEB_PORT}" ]]; then WEB_PORT="$(env_file_value WEB_PORT)"; fi
if [[ -z "${MINIO_PORT}" ]]; then MINIO_PORT="$(env_file_value MINIO_PORT)"; fi
API_PORT="${API_PORT:-8080}"
WEB_PORT="${WEB_PORT:-3000}"
MINIO_PORT="${MINIO_PORT:-9000}"
HEALTH_MAX_WAIT_SECONDS="${HEALTH_MAX_WAIT_SECONDS:-60}"
HEALTH_POLL_SECONDS="${HEALTH_POLL_SECONDS:-2}"

echo "== Vedio acceptance =="
echo "repo_root=$repo_root"
if [[ -n "${ENV_FILE}" ]]; then
  echo "env_file=${ENV_FILE}"
else
  echo "env_file=.env (default)"
fi
if [[ -n "${PROJECT_NAME}" ]]; then
  echo "project_name=${PROJECT_NAME}"
fi
echo "API_PORT=$API_PORT WEB_PORT=$WEB_PORT MINIO_PORT=$MINIO_PORT"
echo "THUMBNAILS=$THUMBNAILS"
echo "P2_WATCH_GROUPS=$P2_WATCH_GROUPS"
echo "P3_STUDIO=$P3_STUDIO"
echo "P3_STUDIO_STATUS_FILTER=$P3_STUDIO_STATUS_FILTER"
echo "P3_STUDIO_EDIT=$P3_STUDIO_EDIT"
echo "P3_LIBRARY_META=$P3_LIBRARY_META"
echo "P3_LIBRARY_CLEAR_WATCH_LATER=$P3_LIBRARY_CLEAR_WATCH_LATER"
echo "P45_AVATAR=$P45_AVATAR"
echo "P45_ALL=$P45_ALL"
echo "P6_ALL=$P6_ALL"
echo "P7_GROUP_COVER=$P7_GROUP_COVER"
echo "P7_PAGINATION=$P7_PAGINATION"
echo "P7_ADMIN=$P7_ADMIN"
echo "P7_ALL=$P7_ALL"
echo "P0_P7=$P0_P7"
echo "ITER1_TAGS=$ITER1_TAGS"
echo "ITER1_DOWNLOAD_URL=$ITER1_DOWNLOAD_URL"
echo "ITER1_STUDIO_EDIT=$ITER1_STUDIO_EDIT"
echo "ITER2_GROUP_ORDER=$ITER2_GROUP_ORDER"
echo "ITER2_GROUP_COVER=$ITER2_GROUP_COVER"
echo "ITER2_PUBLISH_REQUESTS=$ITER2_PUBLISH_REQUESTS"
echo "ITER2_CAPTIONS=$ITER2_CAPTIONS"
echo "ITER2_STORYBOARD=$ITER2_STORYBOARD"
echo "ITER2_SEARCH_FILTERS=$ITER2_SEARCH_FILTERS"
echo "ITER2_FOLLOWED_TAGS=$ITER2_FOLLOWED_TAGS"
echo "ITER2_CHANNEL_PROFILE=$ITER2_CHANNEL_PROFILE"
echo "ITER2_AUDIT_LOG=$ITER2_AUDIT_LOG"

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
  export ALLOW_ADMIN_KEY=0
fi

if [[ "$P45_ALL" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_P45_REGISTER=1" -e "EXPECT_P45_INVITE_ADMIN_CREATE=1")
  smoke_env_args+=(-e "EXPECT_P45_PROFILE=1" -e "EXPECT_P45_PASSWORD_CHANGE=1")
  smoke_env_args+=(-e "EXPECT_P45_ADMIN_RBAC=1" -e "EXPECT_P45_ADMIN_PROVISIONING=1")
fi

if [[ "$P6_ALL" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_P6_WATCH_LATER=1" -e "EXPECT_P6_RESUME=1" -e "EXPECT_P6_CONTINUE_WATCHING=1")
fi

if [[ "$P45_AVATAR" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ --p45-avatar requires AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
  smoke_env_args+=(-e "EXPECT_P45_AVATAR=1")
fi

if [[ "$P2_WATCH_GROUPS" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ --p2-watch-groups requires AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
  smoke_env_args+=(-e "EXPECT_P2_WATCH_VIDEO_GROUPS=1")
fi

if [[ "$ITER1_TAGS" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ --iter1-tags requires AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
fi

if [[ "$ITER1_STUDIO_EDIT" == "1" ]]; then
  P3_STUDIO_EDIT=1
fi

if [[ "$ITER2_GROUP_ORDER" == "1" || "$ITER2_GROUP_COVER" == "1" || "$ITER2_PUBLISH_REQUESTS" == "1" || "$ITER2_CAPTIONS" == "1" || "$ITER2_FOLLOWED_TAGS" == "1" || "$ITER2_CHANNEL_PROFILE" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ Iter-2 opt-in gates require AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
fi

if [[ "$ITER2_PUBLISH_REQUESTS" == "1" || "$ITER2_AUDIT_LOG" == "1" ]]; then
  has_admin_bearer="0"
  if [[ -n "$ADMIN_BEARER_TOKEN" || ( -n "$ADMIN_LOGIN_EMAIL" && -n "$ADMIN_LOGIN_PASSWORD" ) ]]; then
    has_admin_bearer="1"
  fi

  if [[ "$has_admin_bearer" != "1" ]]; then
    if [[ "$NO_ADMIN_KEY" == "1" ]]; then
      echo "❌ Iter-2 admin opt-in gates require bearer admin auth when --no-admin-key is enabled (set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN)" >&2
      exit 1
    fi
    if [[ -z "$ADMIN_KEY_IN_ENV_FILE" ]]; then
      echo "❌ Iter-2 admin opt-in gates require admin auth: set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN (preferred), or legacy ADMIN_KEY in .env (only when not using --no-admin-key)" >&2
      exit 1
    fi
  fi
fi

if [[ "$ITER5_LIKES" == "1" || "$ITER5_FOLLOWS" == "1" || "$ITER5_SUBSCRIPTIONS" == "1" || "$ITER5_PLAYLIST_DESCRIPTION" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ Iter-5 opt-in gates require AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
fi

if [[ "$ITER5_ADMIN_SOCIAL_DIAGNOSTICS" == "1" ]]; then
  has_admin_bearer="0"
  if [[ -n "$ADMIN_BEARER_TOKEN" || ( -n "$ADMIN_LOGIN_EMAIL" && -n "$ADMIN_LOGIN_PASSWORD" ) ]]; then
    has_admin_bearer="1"
  fi

  if [[ "$has_admin_bearer" != "1" ]]; then
    if [[ "$NO_ADMIN_KEY" == "1" ]]; then
      echo "❌ Iter-5 admin diagnostics gate requires bearer admin auth when --no-admin-key is enabled (set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN)" >&2
      exit 1
    fi
    if [[ -z "$ADMIN_KEY_IN_ENV_FILE" ]]; then
      echo "❌ Iter-5 admin diagnostics gate requires admin auth: set ADMIN_LOGIN_EMAIL/PASSWORD or ADMIN_BEARER_TOKEN (preferred), or legacy ADMIN_KEY in .env (only when not using --no-admin-key)" >&2
      exit 1
    fi
  fi
fi

if [[ "$P3_STUDIO" == "1" || "$P3_STUDIO_STATUS_FILTER" == "1" || "$P3_STUDIO_EDIT" == "1" || "$P3_LIBRARY_META" == "1" || "$P3_LIBRARY_CLEAR_WATCH_LATER" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ P3 gates require AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
fi
if [[ "$P3_STUDIO" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_P3_STUDIO=1")
fi
if [[ "$P3_STUDIO_STATUS_FILTER" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_P3_STUDIO_STATUS_FILTER=1")
fi
if [[ "$P3_STUDIO_EDIT" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_P3_STUDIO_EDIT=1")
fi
if [[ "$P3_LIBRARY_META" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_P3_LIBRARY_META=1")
fi
if [[ "$P3_LIBRARY_CLEAR_WATCH_LATER" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_P3_LIBRARY_CLEAR_WATCH_LATER=1")
fi

if [[ "$P7_GROUP_COVER" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ --p7-group-cover requires AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
  smoke_env_args+=(-e "EXPECT_P7_GROUP_COVER=1")
fi

if [[ "$P7_PAGINATION" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ --p7-pagination requires AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
  smoke_env_args+=(-e "EXPECT_P7_PAGINATION=1")
fi

if [[ "$P7_ADMIN" == "1" ]]; then
  if [[ -z "$AUTH_BOOTSTRAP_EMAIL" || -z "$AUTH_BOOTSTRAP_PASSWORD" ]]; then
    echo "❌ --p7-admin requires AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD (set via env or .env)" >&2
    exit 1
  fi
  smoke_env_args+=(-e "EXPECT_P7_ADMIN=1")
fi

if [[ "$ITER1_TAGS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER1_TAGS=1")
fi
if [[ "$ITER1_DOWNLOAD_URL" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER1_DOWNLOAD_URL=1")
fi
if [[ "$ITER2_GROUP_ORDER" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_GROUP_ORDER=1")
fi
if [[ "$ITER2_GROUP_COVER" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_GROUP_COVER=1")
fi
if [[ "$ITER2_PUBLISH_REQUESTS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_PUBLISH_REQUESTS=1")
fi
if [[ "$ITER2_CAPTIONS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_CAPTIONS=1")
fi
if [[ "$ITER2_STORYBOARD" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_STORYBOARD=1")
fi
if [[ "$ITER2_SEARCH_FILTERS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_SEARCH_FILTERS=1")
fi
if [[ "$ITER2_FOLLOWED_TAGS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_FOLLOWED_TAGS=1")
fi
if [[ "$ITER2_CHANNEL_PROFILE" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_CHANNEL_PROFILE=1")
fi
if [[ "$ITER2_AUDIT_LOG" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER2_AUDIT_LOG=1")
fi
if [[ "$ITER3_CHAPTERS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER3_CHAPTERS=1")
fi
if [[ "$ITER3_SUGGEST" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER3_SUGGEST=1")
fi
if [[ "$ITER3_TAGS_SORT" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER3_TAGS_SORT=1")
fi
if [[ "$ITER3_TAG_CREATORS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER3_TAG_CREATORS=1")
fi
if [[ "$ITER3_USER_TOP_TAGS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER3_USER_TOP_TAGS=1")
fi
if [[ "$ITER3_FEATURED" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER3_FEATURED=1")
fi
if [[ "$ITER3_ADMIN_FEATURED" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER3_ADMIN_FEATURED=1")
fi
if [[ "$ITER3_PLAYLISTS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER3_PLAYLISTS=1")
fi
if [[ "$ITER4_PLAYLIST_VISIBILITY" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER4_PLAYLIST_VISIBILITY=1")
fi
if [[ "$ITER4_NEW_RELEASES" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER4_NEW_RELEASES=1")
fi
if [[ "$ITER4_TAG_BUNDLES" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER4_TAG_BUNDLES=1")
fi
if [[ "$ITER4_FEATURED_VIDEO" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER4_FEATURED_VIDEO=1")
fi
if [[ "$ITER4_MODERATION_HIDE" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER4_MODERATION_HIDE=1")
fi
if [[ "$ITER5_LIKES" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER5_LIKES=1")
fi
if [[ "$ITER5_FOLLOWS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER5_FOLLOWS=1")
fi
if [[ "$ITER5_SUBSCRIPTIONS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER5_SUBSCRIPTIONS=1")
fi
if [[ "$ITER5_PLAYLIST_DESCRIPTION" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER5_PLAYLIST_DESCRIPTION=1")
fi
if [[ "$ITER5_ADMIN_SOCIAL_DIAGNOSTICS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER5_ADMIN_SOCIAL_DIAGNOSTICS=1")
fi
if [[ "$ITER6_HISTORY" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER6_HISTORY=1")
fi
if [[ "$ITER6_SUBSCRIPTIONS_FILTERS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER6_SUBSCRIPTIONS_FILTERS=1")
fi
if [[ "$ITER6_NOTIFICATIONS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER6_NOTIFICATIONS=1")
fi
if [[ "$ITER6_CHANNEL_BANNER" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER6_CHANNEL_BANNER=1")
fi
if [[ "$ITER6_SEARCH_UNWATCHED" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER6_SEARCH_UNWATCHED=1")
fi
if [[ "$ITER6_SESSIONS" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER6_SESSIONS=1")
fi
if [[ "$ITER6_PLAYLIST_DUPLICATE" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER6_PLAYLIST_DUPLICATE=1")
fi
if [[ "$ITER7_FEATURED_PLAYLIST" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER7_FEATURED_PLAYLIST=1")
fi
if [[ "$ITER8_UPDATES_SEED" == "1" ]]; then
  smoke_env_args+=(-e "EXPECT_ITER8_UPDATES_SEED=1")
fi

if [[ "$NO_ADMIN_KEY" != "1" && ( "$P7_GROUP_COVER" == "1" || "$P7_PAGINATION" == "1" || "$P7_ADMIN" == "1" ) ]]; then
  echo "⚠ recommended: run Phase 7 gates with --no-admin-key (promotion order is baseline -> --no-admin-key -> --p7-group-cover -> --p7-pagination)" >&2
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
    dc up -d
  else
    dc up -d --build
  fi
fi

if [[ "$NO_UP" == "1" ]]; then
  echo "▶ preflight: verify stack already running (--no-up)"
  running_services="$(dc ps --status running --services 2>/dev/null || true)"
  missing=()
  for svc in api web minio postgres; do
    if ! grep -qx "$svc" <<<"$running_services"; then
      missing+=("$svc")
    fi
  done
  if [[ "${#missing[@]}" -gt 0 ]]; then
    echo "❌ --no-up requires an already-running stack for this compose project. Missing running services: ${missing[*]}" >&2
    echo "   Tip: start the shared stack first (e.g. 'docker compose up -d' and '--profile phase3' if thumbnails are required)," >&2
    echo "   or pass --project-name to target the already-running shared stack." >&2
    exit 1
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
  dc rm -sf minio-init >/dev/null 2>&1 || true
  dc up -d --force-recreate minio-init

  minio_init_id="$(dc ps -q minio-init || true)"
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
  if [[ "$NO_UP" != "1" ]]; then
    echo "▶ ensure phase3 services enabled (worker must be running for thumbnail gate)"
    dc --profile phase3 up -d --build
  else
    echo "▶ thumbnails gate: verify thumb-worker already running (--no-up)"
    if ! dc ps --status running --services 2>/dev/null | grep -qx "thumb-worker"; then
      echo "❌ thumbnails gate requires thumb-worker to be running. Start the stack with '--profile phase3' or rerun without --no-up." >&2
      exit 1
    fi
  fi
  echo "▶ smoke (with thumbnails gate)"
  dc --profile qa run --rm --no-deps \
    "${smoke_env_args[@]}" \
    -e EXPECT_THUMBNAILS=1 \
    -e THUMBNAIL_MAX_WAIT_SECONDS="${THUMBNAIL_MAX_WAIT_SECONDS:-60}" \
    smoke
else
  echo "▶ smoke"
  dc --profile qa run --rm --no-deps \
    "${smoke_env_args[@]}" \
    smoke
fi

echo "✅ acceptance ok"
