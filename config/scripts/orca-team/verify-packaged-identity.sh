#!/usr/bin/env bash
# Check that a packaged desktop app is the version it should be, and never updates itself from stock Orca.
# Usage: verify-packaged-identity.sh <the app's resources folder> <expected version>
set -euo pipefail

RESOURCES="${1:?usage: verify-packaged-identity.sh <resources folder> <expected version>}"
EXPECTED="${2:?expected version}"

version="$(node -p "JSON.parse(fs.readFileSync(process.argv[1], 'utf8')).version" \
  "$RESOURCES/app.asar.unpacked/out/package.json")"
if [[ "$version" != "$EXPECTED" ]]; then
  echo "::error::Expected version $EXPECTED, got $version"
  exit 1
fi

# The app has no update address at all when this file is missing, which is fine.
feed="$RESOURCES/app-update.yml"
if [[ -f "$feed" ]] && grep -qi stablyai "$feed"; then
  cat "$feed"
  echo "::error::app-update.yml points at stock Orca"
  exit 1
fi
echo "Packaged app version: $version"
