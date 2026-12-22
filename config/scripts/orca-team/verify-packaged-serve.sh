#!/usr/bin/env bash
# Prove a packaged Orca.app can run the team server the way the LaunchDaemon does: on orcad (Orca's
# Node server, which needs no desktop login), with team mode on.
# Usage: verify-packaged-serve.sh <path to Orca.app> [port]
set -euo pipefail

APP="$(cd "${1:?usage: verify-packaged-serve.sh <Orca.app> [port]}" && pwd)"
PORT="${2:-47699}"
RESOURCES="$APP/Contents/Resources"
UNPACKED="$RESOURCES/app.asar.unpacked"
WORK="$(mktemp -d)"
SERVER_PID=""

cleanup() {
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  # The terminal daemon outlives its server on purpose; this one belongs to the scratch profile.
  pkill -f "$WORK" 2>/dev/null || true
  rm -rf "$WORK" 2>/dev/null || true
}
trap cleanup EXIT

fail() {
  echo "::error::$*"
  [[ -f "$WORK/serve.log" ]] && tail -40 "$WORK/serve.log"
  exit 1
}

[[ -f "$RESOURCES/orcad-template/orcad-template.json" ]] ||
  fail "the app has no orcad template, so orca serve cannot run without a desktop login"

mkdir -p "$WORK/home" "$WORK/profile"
# Only what launchd would give the service: nothing inherited from this shell can make it pass.
run_clean() {
  env -i HOME="$WORK/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin TMPDIR="${TMPDIR:-/tmp}" "$@"
}

selection="$(run_clean ORCA_SERVE_RUNTIME=orcad ELECTRON_RUN_AS_NODE=1 "$APP/Contents/MacOS/Orca" \
  "$UNPACKED/out/main/orcad/orcad-local-serve-selection-entry.js" \
  --user-data "$WORK/profile" --app-root "$UNPACKED")"
echo "$selection"
[[ "$selection" == *'"kind":"orcad"'* ]] || fail "orca serve would not choose orcad: $selection"

run_clean ORCA_SERVE_RUNTIME=orcad ORCA_USER_DATA_PATH="$WORK/profile" \
  ORCA_TEAM_MODE=1 ORCA_TEAM_PUBLIC_ADDRESS=https://team.example.com \
  "$RESOURCES/bin/orca" serve --no-pairing --port "$PORT" --bind 127.0.0.1 \
  >"$WORK/serve.log" 2>&1 &
SERVER_PID=$!

status=""
for _ in $(seq 1 60); do
  status="$(curl -fsS "http://127.0.0.1:$PORT/team/api/status" 2>/dev/null || true)"
  [[ -n "$status" ]] && break
  kill -0 "$SERVER_PID" 2>/dev/null || fail "the server exited before it answered"
  sleep 1
done
[[ "$status" == *'"teamMode":true'* ]] || fail "team mode did not answer: ${status:-no answer in 60 seconds}"
lsof -nP -iTCP:"$PORT" -sTCP:LISTEN | grep -q "127.0.0.1:$PORT" || fail "the server is not bound to loopback"
if pgrep -fl "$APP/Contents/MacOS/Orca" | grep -v "$UNPACKED" | grep -q -- "--serve"; then
  fail "the server fell back to Electron"
fi
echo "packaged team server OK on orcad: $status"
