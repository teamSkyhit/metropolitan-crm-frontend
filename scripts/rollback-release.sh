#!/usr/bin/env bash
# Manual production rollback for the Next.js standalone releases.
# Invoked over SSH by .github/workflows/rollback.yml. Reloads only
# metropolitan-crm and never builds on the droplet.
set -euo pipefail
shopt -s nullglob

DEPLOY_PATH="${DEPLOY_PATH:?DEPLOY_PATH is required}"
TARGET_SHA="${TARGET_SHA:-}"
HEALTH_RETRIES="${HEALTH_RETRIES:-12}"
HEALTH_DELAY_SECONDS="${HEALTH_DELAY_SECONDS:-3}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8402}"
APP_NAME="metropolitan-crm"

log() {
  printf '[rollback] %s\n' "$*"
}

fail() {
  printf '[rollback] ERROR: %s\n' "$*" >&2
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
  fail "Service did not become healthy at $HEALTH_URL"
}

resolve_target_sha() {
  local current_path current_sha previous_path previous_sha candidate newest=""

  current_path="$(read_link_target "$DEPLOY_PATH/current" || true)"
  current_sha=""
  if [[ -n "$current_path" ]]; then
    current_sha="$(basename "$current_path")"
  fi

  if [[ -n "$TARGET_SHA" ]]; then
    [[ "$TARGET_SHA" =~ ^[0-9a-f]{7,40}$ ]] || fail "target_sha must be a git SHA"
  else
    previous_path="$(read_link_target "$DEPLOY_PATH/previous" || true)"
    if [[ -n "$previous_path" && -d "$previous_path" ]]; then
      previous_sha="$(basename "$previous_path")"
      TARGET_SHA="$previous_sha"
      log "Using previous release $TARGET_SHA"
    else
      for candidate in $(find "$DEPLOY_PATH/releases" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' | sort -nr | awk '{ print $2 }'); do
        if [[ "$candidate" != "$current_sha" ]]; then
          newest="$candidate"
          break
        fi
      done
      [[ -n "$newest" ]] || fail "No previous release found in $DEPLOY_PATH/releases. Pass target_sha."
      TARGET_SHA="$newest"
      log "Using newest non-current release $TARGET_SHA"
    fi
  fi

  [[ -d "$DEPLOY_PATH/releases/$TARGET_SHA" ]] || fail "Release $TARGET_SHA is not present in $DEPLOY_PATH/releases"
  [[ -f "$DEPLOY_PATH/releases/$TARGET_SHA/server.js" ]] || fail "Release $TARGET_SHA is missing server.js"

  if [[ -n "$current_sha" && "$TARGET_SHA" == "$current_sha" ]]; then
    fail "Target SHA $TARGET_SHA is already current. Pass a different target_sha to roll back further."
  fi

  log "Current SHA: ${current_sha:-none}"
  log "Rollback target SHA: $TARGET_SHA"
}

NODE_BIN="$(resolve_system_node_20)"
export NODE_BIN
PM2_BIN="$(resolve_pm2)"
export PM2_BIN

log "Using Node $("$NODE_BIN" -v) at $NODE_BIN"
log "Using PM2 at $PM2_BIN"

[[ -d "$DEPLOY_PATH/releases" ]] || fail "Releases directory does not exist: $DEPLOY_PATH/releases"
resolve_target_sha

CURRENT_PATH="$(read_link_target "$DEPLOY_PATH/current" || true)"
if [[ -n "$CURRENT_PATH" && -d "$CURRENT_PATH" ]]; then
  ln -sfn "releases/$(basename "$CURRENT_PATH")" "$DEPLOY_PATH/previous.next"
  mv -Tf "$DEPLOY_PATH/previous.next" "$DEPLOY_PATH/previous"
fi

[[ -f "$DEPLOY_PATH/releases/$TARGET_SHA/ecosystem.config.cjs" ]] || fail "Release $TARGET_SHA is missing ecosystem.config.cjs"
cp "$DEPLOY_PATH/releases/$TARGET_SHA/ecosystem.config.cjs" "$DEPLOY_PATH/ecosystem.config.cjs"
atomic_switch_current "$TARGET_SHA"
reload_pm2
health_check
log "Rollback complete"
