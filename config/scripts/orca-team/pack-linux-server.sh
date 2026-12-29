#!/usr/bin/env bash
# Turn upstream's Linux server tarballs into the team server's: add the browser client, which team
# sign-in needs, and write the Docker bundle that installs exactly these tarballs.
# Usage: pack-linux-server.sh <web client dir> <release tag> <out dir> <orca-server-linux-ARCH.tar.gz>...
# A release gives both, arm64 and x64. With one, the bundle works on that type of processor only.
set -euo pipefail

WEB="${1:?web client dir}" TAG="${2:?release tag}" OUT="${3:?out dir}"
shift 3
[[ $# -gt 0 ]] || { echo 'pack-linux-server.sh: no server tarball' >&2; exit 64; }
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
BASE_URL="${ORCA_TEAM_RELEASE_BASE_URL:-https://github.com/deep-bhikadiya/orca-team/releases/download/$TAG}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

test -f "$WEB/web-index.html"
mkdir -p "$OUT"
BUNDLE="$WORK/orca-team-docker"
cp -R "$ROOT/config/docker/orca-team" "$BUNDLE"
SETTINGS="$BUNDLE/.env.example"

fill_in() {
  sed -i.bak -e "s|@$1@|$2|" "$SETTINGS"
  rm "$SETTINGS.bak"
}

fill_in VERSION "$TAG"
for SOURCE in "$@"; do
  ARCH="$(basename "$SOURCE" .tar.gz)"
  ARCH="${ARCH#orca-server-linux-}"
  case "$ARCH" in
    arm64) SETTING='' ;;
    x64) SETTING=_X64 ;;
    *) echo "::error::$SOURCE is not a server for arm64 or x64" >&2; exit 1 ;;
  esac
  NAME="orca-team-server-linux-$ARCH.tar.gz"
  mkdir "$WORK/$ARCH"
  tar -xzf "$SOURCE" -C "$WORK/$ARCH"
  SERVER="$(echo "$WORK/$ARCH"/orca-server-*)"
  grep -q "target linux-$ARCH-glibc" "$SERVER/VERSION"
  test -f "$SERVER/orcad/team-store-worker-entry.js"
  mkdir -p "$SERVER/out"
  cp -R "$WEB" "$SERVER/out/web"
  echo "orca-team $TAG" >>"$SERVER/VERSION"
  COPYFILE_DISABLE=1 tar --no-xattrs -czf "$OUT/$NAME" -C "$WORK/$ARCH" "$(basename "$SERVER")"
  rm -rf "${WORK:?}/$ARCH"
  fill_in "SERVER_URL$SETTING" "$BASE_URL/$NAME"
  fill_in "SERVER_SHA256$SETTING" "$(shasum -a 256 "$OUT/$NAME" | awk '{print $1}')"
done

if [[ $# -eq 1 ]]; then
  # Compose wants a value for arm64 even where Docker never uses it.
  for setting in SERVER_URL SERVER_SHA256 SERVER_URL_X64 SERVER_SHA256_X64; do
    fill_in "$setting" not-in-this-bundle
  done
fi
if grep -nE '^ORCA_TEAM_(VERSION|SERVER).*@' "$SETTINGS"; then
  echo "::error::the Docker bundle still has an unfilled setting" >&2
  exit 1
fi
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$OUT/orca-team-docker.tar.gz" -C "$WORK" orca-team-docker
ls -l "$OUT"
