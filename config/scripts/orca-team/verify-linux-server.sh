#!/usr/bin/env bash
# Prove the packed Linux server runs in a plain container, as an unprivileged user and with team mode
# on, using only what the tarball carries.
# Usage: verify-linux-server.sh <orca-team-server-linux-ARCH.tar.gz> [image]
set -euo pipefail

TARBALL="$(cd "$(dirname "${1:?usage: verify-linux-server.sh <tarball> [image]}")" && pwd)/$(basename "$1")"
IMAGE="${2:-debian:12-slim}"
case "$TARBALL" in
  *-arm64.tar.gz) PLATFORM=linux/arm64 ;;
  *-x64.tar.gz) PLATFORM=linux/amd64 ;;
  *) echo "::error::$TARBALL doesn't name arm64 or x64" >&2; exit 1 ;;
esac

docker run --rm --init --platform "$PLATFORM" --name "${ORCA_TEAM_VERIFY_CONTAINER:-orca-team-verify}" \
  --user 10001:10001 --cap-drop ALL --security-opt no-new-privileges -e HOME=/tmp/home \
  -e ORCA_USER_DATA_PATH=/tmp/profile -e ORCA_TEAM_MODE=1 \
  -e ORCA_TEAM_PUBLIC_ADDRESS=https://team.example.com \
  -v "$TARBALL:/server.tar.gz:ro" "$IMAGE" bash -euc '
    mkdir -p /tmp/home /tmp/server
    tar -xzf /server.tar.gz -C /tmp/server --strip-components=1
    cat /tmp/server/VERSION
    /tmp/server/bin/orca-ide serve --no-pairing --port 6768 --bind 127.0.0.1 >/tmp/serve.log 2>&1 &
    server=$!
    cat >/tmp/check.mjs <<"JS"
      const get = async (path) => {
        const response = await fetch(`http://127.0.0.1:6768${path}`)
        if (!response.ok) throw new Error(`${path} answered ${response.status}`)
        return response.text()
      }
      const status = await get("/team/api/status")
      if (JSON.parse(status).teamMode !== true) throw new Error(`team mode is off: ${status}`)
      if (!(await get("/web-index.html")).includes("<script")) throw new Error("no web client")
      console.log(`Linux team server OK: ${status}`)
JS
    node=$(echo /tmp/server/runtimes/node-*/bin/node)
    for _ in $(seq 1 60); do
      if "$node" /tmp/check.mjs 2>/tmp/check.log; then exit 0; fi
      kill -0 "$server" 2>/dev/null || break
      sleep 1
    done
    echo "::error::the Linux server did not answer in team mode"
    tail -5 /tmp/check.log
    tail -40 /tmp/serve.log
    exit 1
  '
