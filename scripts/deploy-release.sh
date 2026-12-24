#!/usr/bin/env bash
# Production deploy for the compiled Next.js standalone bundle.
# Invoked over SSH by .github/workflows/deploy.yml. Does not run npm, next, or
# any other build step, and never reloads PM2 apps other than metropolitan-crm.
set -euo pipefail
shopt -s nullglob

DEPLOY_PATH="${DEPLOY_PATH:?DEPLOY_PATH is required}"
DEPLOY_SHA="${DEPLOY_SHA:?DEPLOY_SHA is required}"
TARBALL="${TARBALL:-$DEPLOY_PATH/incoming/${DEPLOY_SHA}.tar.gz}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
HEALTH_RETRIES="${HEALTH_RETRIES:-12}"
HEALTH_DELAY_SECONDS="${HEALTH_DELAY_SECONDS:-3}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8402}"
APP_NAME="metropolitan-crm"
PREV_RELEASE=""
PM2_WAS_RUNNING=0

log() {
  printf '[deploy] %s\n' "$*"
}

fail() {
  printf '[deploy] ERROR: %s\n' "$*" >&2
  exit 1
}

is_node_20() {
  local bin="$1"
  local version major
  version="$("$bin" -p 'process.versions.node' 2>/dev/null || true)"
  major="${version%%.*}"
  [[ "$major" == "20" ]]
}

resolve_system_node_20() {
  local candidate
  for candidate in /usr/bin/node /usr/local/bin/node; do
    if [[ -x "$candidate" ]] && is_node_20 "$candidate"; then
      printf '%s\n' "$candidate"
      return
    fi
  done
  if command -v node >/dev/null 2>&1 && is_node_20 "$(command -v node)"; then
    command -v node
    return
  fi
  fail "System Node 20 was not found. Leave nvm Node 22 for metropolitan-backend and keep /usr/bin/node on v20."
}

resolve_pm2() {
  if [[ -n "${PM2_BIN:-}" && -x "$PM2_BIN" ]]; then
    printf '%s\n' "$PM2_BIN"
    return
  fi
  if command -v pm2 >/dev/null 2>&1; then
    command -v pm2
    return
  fi
  local candidate
  for candidate in \
    "$HOME/.nvm/versions/node/"*/bin/pm2 \
    /usr/local/bin/pm2 \
    /usr/bin/pm2; do
    if [[ -x "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return
    fi
  done
  fail "pm2 was not found. Install PM2 for the deploy user and keep pm2-deploy.service running."
}

read_link_target() {
  local link_path="$1"
  if [[ -L "$link_path" ]]; then
    readlink -f "$link_path"
  fi
  return 0
}

atomic_switch_current() {
  local sha="$1"
  local next_link="$DEPLOY_PATH/current.next"
  ln -sfn "releases/${sha}" "$next_link"
  mv -Tf "$next_link" "$DEPLOY_PATH/current"
  log "current -> releases/${sha}"
}

install_ecosystem() {
  local release_dir="$1"
  [[ -f "$release_dir/ecosystem.config.cjs" ]] || fail "Release is missing ecosystem.config.cjs"
  cp "$release_dir/ecosystem.config.cjs" "$DEPLOY_PATH/ecosystem.config.cjs"
}

reload_pm2() {
  export DEPLOY_PATH
  export NODE_BIN
  if "$PM2_BIN" describe "$APP_NAME" >/dev/null 2>&1; then
    log "Reloading PM2 app $APP_NAME only"
    "$PM2_BIN" startOrReload "$DEPLOY_PATH/ecosystem.config.cjs" --only "$APP_NAME" --update-env
  else
    log "Starting PM2 app $APP_NAME"
    "$PM2_BIN" start "$DEPLOY_PATH/ecosystem.config.cjs" --only "$APP_NAME"
  fi
  "$PM2_BIN" save
}

http_ok() {
  local url="$1"
  local code
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$url" 2>/dev/null || true)"
  [[ "$code" =~ ^[23][0-9][0-9]$ ]]
}

health_check() {
  local attempt
  log "Checking $HEALTH_URL"
  for attempt in $(seq 1 "$HEALTH_RETRIES"); do
    if http_ok "$HEALTH_URL"; then
      log "Health check passed on attempt $attempt"
      return 0
    fi
    log "Health check attempt $attempt/$HEALTH_RETRIES failed; retrying in ${HEALTH_DELAY_SECONDS}s"
    sleep "$HEALTH_DELAY_SECONDS"
  done

  "$PM2_BIN" describe "$APP_NAME" || true
  "$PM2_BIN" logs "$APP_NAME" --lines 80 --nostream || true
  log "Service did not become healthy at $HEALTH_URL"
  return 1
}

prune_releases() {
  local current_path previous_path current_name="" previous_name=""
  local release_dir name index=0
  local -a release_dirs=()

  current_path="$(read_link_target "$DEPLOY_PATH/current" || true)"
  previous_path="$(read_link_target "$DEPLOY_PATH/previous" || true)"
  if [[ -n "$current_path" ]]; then
    current_name="$(basename "$current_path")"
  fi
  if [[ -n "$previous_path" ]]; then
    previous_name="$(basename "$previous_path")"
  fi

  mapfile -t release_dirs < <(find "$DEPLOY_PATH/releases" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' | sort -nr | awk '{ print $2 }')

  for release_dir in "${release_dirs[@]}"; do
    name="$(basename "$release_dir")"
    index=$((index + 1))
    if ((index <= KEEP_RELEASES)); then
      continue
    fi
    if [[ "$name" == "$current_name" || "$name" == "$previous_name" ]]; then
      continue
    fi
    log "Removing old release $name"
    rm -rf "$release_dir"
  done
}

rollback_to_previous() {
  local previous_sha
  previous_sha="$(basename "$PREV_RELEASE")"
  log "Automatic rollback: pointing current back to $previous_sha"
  atomic_switch_current "$previous_sha"
  ln -sfn "releases/${previous_sha}" "$DEPLOY_PATH/previous.next"
  mv -Tf "$DEPLOY_PATH/previous.next" "$DEPLOY_PATH/previous"
  install_ecosystem "$DEPLOY_PATH/current"
  reload_pm2
}

finish_failed_deploy() {
  if [[ -z "$PREV_RELEASE" || ! -d "$PREV_RELEASE" ]]; then
    log "Skipping automatic rollback (no previous release exists)."
    fail "Deploy failed health check"
  fi

  if rollback_to_previous && health_check; then
    log "Automatic rollback to $(basename "$PREV_RELEASE") succeeded and the service is healthy."
  else
    log "Automatic rollback to $(basename "$PREV_RELEASE") failed."
  fi

  fail "Deploy failed health check"
}

NODE_BIN="$(resolve_system_node_20)"
export NODE_BIN
PM2_BIN="$(resolve_pm2)"
export PM2_BIN

log "Using Node $("$NODE_BIN" -v) at $NODE_BIN"
log "Using PM2 at $PM2_BIN"

[[ "$DEPLOY_SHA" =~ ^[0-9a-f]{7,40}$ ]] || fail "DEPLOY_SHA must be a git SHA"
[[ -f "$TARBALL" ]] || fail "Release tarball not found: $TARBALL"

mkdir -p "$DEPLOY_PATH/releases" "$DEPLOY_PATH/incoming"
RELEASE_DIR="$DEPLOY_PATH/releases/$DEPLOY_SHA"

if [[ -d "$DEPLOY_PATH/current" || -L "$DEPLOY_PATH/current" ]]; then
  PREV_RELEASE="$(read_link_target "$DEPLOY_PATH/current" || true)"
fi
if "$PM2_BIN" describe "$APP_NAME" >/dev/null 2>&1; then
  PM2_WAS_RUNNING=1
fi
log "Previous release: ${PREV_RELEASE:-none}"
log "PM2 app $APP_NAME was running: $PM2_WAS_RUNNING"

rm -rf "$RELEASE_DIR"
mkdir -p "$RELEASE_DIR"
tar -xzf "$TARBALL" -C "$RELEASE_DIR"
[[ -f "$RELEASE_DIR/server.js" ]] || fail "Extracted release is missing server.js"
[[ -d "$RELEASE_DIR/.next/static" ]] || fail "Extracted release is missing .next/static"
[[ -f "$RELEASE_DIR/ecosystem.config.cjs" ]] || fail "Extracted release is missing ecosystem.config.cjs"

if [[ -n "$PREV_RELEASE" && -d "$PREV_RELEASE" ]]; then
  ln -sfn "releases/$(basename "$PREV_RELEASE")" "$DEPLOY_PATH/previous.next"
  mv -Tf "$DEPLOY_PATH/previous.next" "$DEPLOY_PATH/previous"
fi

install_ecosystem "$RELEASE_DIR"
atomic_switch_current "$DEPLOY_SHA"
reload_pm2

if health_check; then
  prune_releases
  rm -f "$TARBALL"
  log "Deploy complete"
  exit 0
fi

finish_failed_deploy
