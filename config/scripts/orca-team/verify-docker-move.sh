#!/usr/bin/env bash
# Prove that the Docker bundle of a release starts, and that a server moves between two computers with
# different types of processor. Run it with pack on the first and with unpack on the second.
# Usage: verify-docker-move.sh <pack|unpack> <folder with the release's files> <packed file>
set -euo pipefail

STEP="${1:?pack or unpack}" FILES="${2:?release files}" PACKED="${3:?packed file}"
mkdir -p "$(dirname "$PACKED")"
PACKED="$(cd "$(dirname "$PACKED")" && pwd)/$(basename "$PACKED")"
BUNDLE="$(cd "$FILES" && pwd)/orca-team-docker.tar.gz"
# A server with made-up data, gone when the run ends.
PASSWORD=only-for-this-check

# The release's own addresses don't exist before it is published.
python3 -m http.server 8099 --bind 127.0.0.1 --directory "$FILES" >/dev/null 2>&1 &
trap 'kill $! 2>/dev/null || true' EXIT
cd "$(mktemp -d)"

case "$STEP" in
  pack)
    # This server would take the place of a real one, with its data.
    [ -z "$(docker ps -aq --filter label=com.docker.compose.project=orca-team)$(docker volume ls -q --filter name=orca-team_)" ] ||
      { echo 'verify-docker-move.sh: this computer already has a team server. Run it on one without.' >&2; exit 1; }
    tar -xzf "$BUNDLE"
    cd orca-team-docker
    sed -E 's|^(ORCA_TEAM_SERVER_URL[^=]*)=.*/|\1=http://127.0.0.1:8099/|' .env.example >.env
    docker compose build
    docker compose up -d --wait --wait-timeout 180
    echo "$PASSWORD" | docker compose exec -T -u orca orca \
      orca-team setup-owner --email owner@example.com --name 'Olivia Owner' --password-stdin
    ./move.sh pack "$PACKED" --yes
    ;;
  unpack)
    tar -xzf "$PACKED" orca-team-docker
    ./orca-team-docker/move.sh unpack "$PACKED"
    jq -n --arg password "$PASSWORD" \
      '{email: "owner@example.com", password: $password, clientKind: "web", deviceName: "check"}' |
      curl -fsS -o /dev/null -H 'content-type: application/json' --data-binary @- \
        http://127.0.0.1:6768/team/api/sign-in
    echo 'The owner signed in to the moved server.'
    ;;
  *) echo "verify-docker-move.sh: unknown step $STEP" >&2; exit 64 ;;
esac
