#!/usr/bin/env bash
# Install an Orca Team release on the Mac mini, keeping the current app as a fallback.
# Usage: deploy-macos.sh            install the latest release (or $ORCA_TEAM_RELEASE)
#        deploy-macos.sh --rollback put the previous app back
set -euo pipefail

REPO="deep-bhikadiya/orca-team"
ASSET="orca-team-macos-arm64.zip"
RELEASE="${ORCA_TEAM_RELEASE:-latest}"
APP_PATH="${ORCA_APP_PATH:-/Applications/Orca.app}"
PREVIOUS_PATH="${APP_PATH%.app}.previous.app"
SERVICE_LABEL="${ORCA_SERVICE_LABEL:-com.stablyai.orca.serve}"
# Full launchd target; set to system/com.sedani.orca-team.serve (with sudo) once the service-user daemon is installed.
SERVICE_TARGET="${ORCA_SERVICE_TARGET:-}"
HEALTH_URL="${ORCA_HEALTH_URL:-https://code.sedani.digital/web-index.html}"
HEALTH_TIMEOUT_SECONDS=90

log() { printf '[orca-team deploy] %s\n' "$*"; }
fail() { log "ERROR: $*"; exit 1; }

service_target() {
  if [[ -n "$SERVICE_TARGET" ]]; then
    printf '%s' "$SERVICE_TARGET"
  else
    printf 'gui/%s/%s' "$(id -u)" "$SERVICE_LABEL"
  fi
}

stop_service() {
  log "stopping $(service_target)"
  launchctl kill SIGTERM "$(service_target)" 2>/dev/null || true
  sleep 3
}

start_service() {
  log "starting $(service_target)"
  launchctl kickstart -k "$(service_target)"
}

wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT_SECONDS))
  while ((SECONDS < deadline)); do
    if [[ "$(curl -s -o /dev/null -w '%{http_code}' "$HEALTH_URL" || true)" == "200" ]]; then
      log "health check passed: ${HEALTH_URL}"
      return 0
    fi
    sleep 5
  done
  return 1
}

rollback() {
  [[ -d "$PREVIOUS_PATH" ]] || fail "no previous app at ${PREVIOUS_PATH}"
  stop_service
  local failed="${APP_PATH%.app}.failed.app"
  rm -rf "$failed"
  if [[ -d "$APP_PATH" ]]; then
    mv "$APP_PATH" "$failed"
  fi
  mv "$PREVIOUS_PATH" "$APP_PATH"
  start_service
  wait_healthy || fail "service still unhealthy after rollback; check the launchd logs"
  log "rolled back; the replaced build is at ${failed}"
}

if [[ "${1:-}" == "--rollback" ]]; then
  rollback
  exit 0
fi

[[ "$(uname -s)" == "Darwin" && "$(uname -m)" == "arm64" ]] || fail "needs macOS on Apple Silicon"

if [[ "$RELEASE" == "latest" ]]; then
  BASE_URL="https://github.com/${REPO}/releases/latest/download"
else
  BASE_URL="https://github.com/${REPO}/releases/download/${RELEASE}"
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

log "downloading ${RELEASE} from ${REPO}"
curl -fsSL -o "${WORK_DIR}/${ASSET}" "${BASE_URL}/${ASSET}"
curl -fsSL -o "${WORK_DIR}/SHA256SUMS.txt" "${BASE_URL}/SHA256SUMS.txt"

expected="$(awk -v asset="$ASSET" '$2 == asset || $2 == "*"asset {print $1}' "${WORK_DIR}/SHA256SUMS.txt")"
[[ -n "$expected" ]] || fail "${ASSET} is not listed in SHA256SUMS.txt"
actual="$(shasum -a 256 "${WORK_DIR}/${ASSET}" | awk '{print $1}')"
[[ "$expected" == "$actual" ]] || fail "checksum mismatch for ${ASSET}"
log "checksum ok"

ditto -x -k "${WORK_DIR}/${ASSET}" "${WORK_DIR}/unzipped"
NEW_APP="$(find "${WORK_DIR}/unzipped" -maxdepth 2 -name '*.app' -type d | head -n 1)"
[[ -n "$NEW_APP" ]] || fail "no .app found in ${ASSET}"
xattr -dr com.apple.quarantine "$NEW_APP" 2>/dev/null || true
codesign --verify --deep "$NEW_APP" || fail "the new app's signature does not verify"

stop_service
rm -rf "$PREVIOUS_PATH"
if [[ -d "$APP_PATH" ]]; then
  mv "$APP_PATH" "$PREVIOUS_PATH"
  log "kept the current app at ${PREVIOUS_PATH}"
fi
ditto "$NEW_APP" "$APP_PATH"
start_service

if wait_healthy; then
  log "deployed ${RELEASE}"
  exit 0
fi

log "health check failed; rolling back"
rollback
exit 1
