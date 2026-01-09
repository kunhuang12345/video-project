#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE' >&2
Cleanup stale docker-compose projects created by local QA/dev runs.

This is intended to support the "single shared integration stack" workflow:
- Keep exactly ONE shared compose project running for integrated QA.
- Tear down older per-worktree compose projects to avoid resource bloat.

Usage:
  bash ops/qa/cleanup-compose-projects.sh list
  bash ops/qa/cleanup-compose-projects.sh down <project> [<project>...]
  bash ops/qa/cleanup-compose-projects.sh down-all --except <project>
  bash ops/qa/cleanup-compose-projects.sh down-all --except <project> --volumes

Commands:
  list                Print compose projects seen on this host.
  down                docker compose -p <project> down --remove-orphans
  down-all            Down all detected projects (filtered), except one.

Options:
  --except <project>  Required for down-all.
  --volumes           Also pass -v (DANGEROUS: deletes named volumes).

Notes:
- Projects are detected by docker label com.docker.compose.project.
- This script only targets projects with prefix "vedio" by default.
USAGE
}

detect_projects() {
  docker ps -a --format '{{.Label "com.docker.compose.project"}}' \
    | sed -E '/^$/d' \
    | sort \
    | uniq
}

filter_projects() {
  # Only cleanup our own stacks by default.
  sed -E '/^vedio/d' <<<"$1" || true
}

list_projects() {
  local projects
  projects="$(detect_projects)"
  projects="$(filter_projects "$projects")"

  if [[ -z "$projects" ]]; then
    echo "(none)"
    return 0
  fi

  echo "$projects"
}

down_project() {
  local project="$1"
  local volumes_flag="$2"

  if [[ -z "$project" ]]; then
    echo "❌ missing project" >&2
    exit 2
  fi

  echo "▶ docker compose -p $project down --remove-orphans${volumes_flag:+ -v}"
  if [[ -n "$volumes_flag" ]]; then
    docker compose -p "$project" down --remove-orphans -v
  else
    docker compose -p "$project" down --remove-orphans
  fi
}

cmd="${1:-}"
shift || true

case "$cmd" in
  list)
    list_projects
    ;;
  down)
    if [[ "$#" -lt 1 ]]; then
      usage
      exit 2
    fi
    volumes=""
    for arg in "$@"; do
      if [[ "$arg" == "--volumes" ]]; then
        volumes=1
      fi
    done
    for project in "$@"; do
      [[ "$project" == "--volumes" ]] && continue
      down_project "$project" "$volumes"
    done
    ;;
  down-all)
    except=""
    volumes=""
    while [[ "$#" -gt 0 ]]; do
      case "$1" in
        --except)
          except="${2:-}"
          shift 2
          ;;
        --volumes)
          volumes=1
          shift
          ;;
        -h|--help)
          usage
          exit 0
          ;;
        *)
          echo "❌ unknown arg: $1" >&2
          usage
          exit 2
          ;;
      esac
    done

    if [[ -z "$except" ]]; then
      echo "❌ down-all requires --except <project>" >&2
      exit 2
    fi

    projects="$(list_projects)"
    if [[ "$projects" == "(none)" ]]; then
      echo "(none)"
      exit 0
    fi

    while IFS= read -r project; do
      [[ -z "$project" ]] && continue
      if [[ "$project" == "$except" ]]; then
        echo "↷ keep: $project"
        continue
      fi
      down_project "$project" "$volumes"
    done <<<"$projects"
    ;;
  -h|--help|"")
    usage
    exit 0
    ;;
  *)
    echo "❌ unknown command: $cmd" >&2
    usage
    exit 2
    ;;
esac

