#!/usr/bin/env sh
set -eu

REPO_DIR="${DEPLOY_REPO_DIR:-/repo}"
REMOTE="${DEPLOY_REMOTE:-origin}"
BRANCH="${DEPLOY_BRANCH:-master}"
INTERVAL="${DEPLOY_POLL_INTERVAL_SECONDS:-10}"
COMPOSE_PROJECT="${DEPLOY_COMPOSE_PROJECT:-vedio-project}"
COMPOSE_PROFILES="${DEPLOY_COMPOSE_PROFILES:-edge}"

cd "$REPO_DIR"

while :; do
  git fetch "$REMOTE" "$BRANCH" >/dev/null 2>&1 || true

  local_sha="$(git rev-parse HEAD)"
  remote_sha="$(git rev-parse "$REMOTE/$BRANCH" 2>/dev/null || echo "")"

  if [ -n "$remote_sha" ] && [ "$local_sha" != "$remote_sha" ]; then
    echo "Detected update: $local_sha -> $remote_sha"
    git reset --hard "$remote_sha"
    docker compose -p "$COMPOSE_PROJECT" --profile "$COMPOSE_PROFILES" up -d --build --remove-orphans
  fi

  sleep "$INTERVAL"
done
