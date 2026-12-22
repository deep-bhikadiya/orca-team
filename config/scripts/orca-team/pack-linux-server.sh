#!/usr/bin/env bash
# Turn upstream's Linux server tarball into the team server's: add the browser client, which team
# sign-in needs, and write the Docker bundle that installs exactly this tarball.
# Usage: pack-linux-server.sh <orca-server-linux-arm64.tar.gz> <web client dir> <release tag> <out dir>
set -euo pipefail

SOURCE="${1:?server tarball}" WEB="${2:?web client dir}" TAG="${3:?release tag}" OUT="${4:?out dir}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
NAME=orca-team-server-linux-arm64.tar.gz
BASE_URL="${ORCA_TEAM_RELEASE_BASE_URL:-https://github.com/deep-bhikadiya/orca-team/releases/download/$TAG}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

test -f "$WEB/web-index.html"
mkdir -p "$OUT"
tar -xzf "$SOURCE" -C "$WORK"
SERVER="$(echo "$WORK"/orca-server-*)"
grep -q 'target linux-arm64-glibc' "$SERVER/VERSION"
test -f "$SERVER/orcad/team-store-worker-entry.js"
mkdir -p "$SERVER/out"
cp -R "$WEB" "$SERVER/out/web"
echo "orca-team $TAG" >>"$SERVER/VERSION"
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$OUT/$NAME" -C "$WORK" "$(basename "$SERVER")"

SHA="$(shasum -a 256 "$OUT/$NAME" | awk '{print $1}')"
BUNDLE="$WORK/orca-team-docker"
cp -R "$ROOT/config/docker/orca-team" "$BUNDLE"
sed -i.bak -e "s|@VERSION@|$TAG|" -e "s|@SERVER_URL@|$BASE_URL/$NAME|" -e "s|@SERVER_SHA256@|$SHA|" "$BUNDLE/.env.example"
rm "$BUNDLE/.env.example.bak"
if grep -nE '^ORCA_TEAM_(VERSION|SERVER).*@' "$BUNDLE/.env.example"; then
  echo "::error::the Docker bundle still has an unfilled setting" >&2
  exit 1
fi
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$OUT/orca-team-docker.tar.gz" -C "$WORK" orca-team-docker
ls -l "$OUT"
