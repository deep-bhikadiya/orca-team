#!/usr/bin/env bash
# Publish one GitHub release with the macOS app, the Linux arm64 server, the Docker bundle and one
# SHA256SUMS.txt over all of them. The release appears only once every file is uploaded, because
# installers follow releases/latest and must never find one that lacks their file.
#
# Usage: publish-release.sh [--dry-run] <tag> <orca-team-macos-arm64.zip> [linux dir]
#
# Without a linux dir, the Linux files come from the tag's own workflow run. So when GitHub has no
# macOS runner, build the app from the tag on a Mac, zip it, and publish from there:
#   ditto -c -k --sequesterRsrc --keepParent dist/mac-arm64/Orca.app dist/orca-team-macos-arm64.zip
#   config/scripts/orca-team/publish-release.sh orca-team-v0.1.3 dist/orca-team-macos-arm64.zip
# An orca-team-macos-arm64.dmg beside the zip is published too.
set -euo pipefail

REPO=deep-bhikadiya/orca-team
WORKFLOW=orca-team-mac-build.yml
MAC_ZIP=orca-team-macos-arm64.zip
MAC_DMG=orca-team-macos-arm64.dmg
SERVER=orca-team-server-linux-arm64.tar.gz
BUNDLE=orca-team-docker.tar.gz

fail() {
  echo "::error::$*" >&2
  exit 1
}

DRY_RUN=0
if [[ "${1:-}" == --dry-run ]]; then
  DRY_RUN=1
  shift
fi
TAG="${1:?usage: publish-release.sh [--dry-run] <tag> <macOS zip> [linux dir]}"
ZIP="${2:?macOS zip}"
LINUX="${3:-}"
[[ "$(basename "$ZIP")" == "$MAC_ZIP" ]] || fail "the macOS zip must be named $MAC_ZIP"

ASSETS="$(mktemp -d)"
trap 'rm -rf "$ASSETS"' EXIT

SHA=""
if [[ "$DRY_RUN" == 0 ]]; then
  [[ "$TAG" == orca-team-v* ]] || fail "$TAG is not an orca-team-v* tag"
  if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
    fail "$TAG is already released; replacing its files would break the published checksums"
  fi
  SHA="$(gh api "repos/$REPO/commits/refs/tags/$TAG" --jq .sha)" || fail "$TAG is not pushed to $REPO"
  # The workflow passes the commit it built, so a tag moved during the build can't publish old files.
  [[ -z "${BUILT_SHA:-}" || "$BUILT_SHA" == "$SHA" ]] ||
    fail "$TAG now points at $SHA, but these files were built from $BUILT_SHA"
fi

if [[ -z "$LINUX" ]]; then
  run="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch "$TAG" --event push --limit 1 \
    --json databaseId,headSha --jq '.[0]|"\(.databaseId) \(.headSha)"')"
  [[ -n "$SHA" && "${run#* }" == "$SHA" ]] || fail "found no workflow run for $TAG at its current commit"
  LINUX="$ASSETS/download"
  gh run download "${run% *}" --repo "$REPO" --name orca-team-linux-arm64 --dir "$LINUX" ||
    fail "run ${run% *} has no Linux files yet; wait for its Linux jobs to finish"
fi

mkdir "$ASSETS/release"
cp "$ZIP" "$LINUX/$SERVER" "$LINUX/$BUNDLE" "$ASSETS/release/"
if [[ -f "$(dirname "$ZIP")/$MAC_DMG" ]]; then cp "$(dirname "$ZIP")/$MAC_DMG" "$ASSETS/release/"; fi
cd "$ASSETS/release"

# A leftover zip or bundle from another version would otherwise ship under this tag.
VERSION="$(unzip -p "$MAC_ZIP" Orca.app/Contents/Resources/app.asar.unpacked/out/package.json | jq -r .version)"
[[ "$VERSION" == *"orcateam.$TAG" ]] || fail "$MAC_ZIP holds version $VERSION, not a build of $TAG"
settings="$(tar -xzOf "$BUNDLE" orca-team-docker/.env.example)"
server_sha="$(shasum -a 256 "$SERVER" | awk '{print $1}')"
grep -qxF "ORCA_TEAM_VERSION=$TAG" <<<"$settings" || fail "$BUNDLE was packed for another version"
grep -qxF "ORCA_TEAM_SERVER_URL=https://github.com/$REPO/releases/download/$TAG/$SERVER" <<<"$settings" ||
  fail "$BUNDLE does not download the server from this release"
grep -qxF "ORCA_TEAM_SERVER_SHA256=$server_sha" <<<"$settings" || fail "$BUNDLE expects a different $SERVER"

files=(orca-team-*)
shasum -a 256 "${files[@]}" >SHA256SUMS.txt
cat SHA256SUMS.txt

if [[ "$DRY_RUN" == 1 ]]; then
  echo "Dry run: $TAG ($VERSION) is complete and would be published with these files."
  exit 0
fi

gh release create "$TAG" "${files[@]}" SHA256SUMS.txt --repo "$REPO" --verify-tag --latest --title "$TAG" \
  --notes "Orca Team server for Apple Silicon Macs, and for Docker on Linux arm64.

- Version: \`$VERSION\`
- Commit: \`$SHA\`
- macOS app built by: ${BUILT_BY:-hand, with the workflow steps, on an Apple Silicon Mac}

macOS: ad-hoc signed, not notarized. Self-update is disabled in this build.
If macOS blocks it after a browser download, run: \`xattr -dr com.apple.quarantine /Applications/Orca.app\`

Docker: unpack \`$BUNDLE\` and follow the [Docker guide](https://github.com/$REPO/blob/$TAG/docs/orca-team/docker.md)."
