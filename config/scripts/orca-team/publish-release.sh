#!/usr/bin/env bash
# Publish one GitHub release with the desktop apps, the Linux servers, the Docker bundle and one
# SHA256SUMS.txt over all of them. The release appears only once every file is uploaded, because
# installers follow releases/latest and must never find one that lacks their file.
#
# Usage: publish-release.sh [--dry-run] <tag> <orca-team-macos-arm64.zip> [files dir]
#
# The files dir has one folder for each upload of the workflow. Without it, they come from the tag's own
# run. So when GitHub has no macOS runner, build the app from the tag on a Mac, zip it, and publish from
# there once the run's other jobs are done:
#   ditto -c -k --sequesterRsrc --keepParent dist/mac-arm64/Orca.app dist/orca-team-macos-arm64.zip
#   cp dist/orca-macos-arm64.dmg dist/orca-team-macos-arm64.dmg
#   config/scripts/orca-team/publish-release.sh orca-team-v0.1.3 dist/orca-team-macos-arm64.zip
# The orca-team-macos-arm64.dmg must lie beside the zip.
set -euo pipefail

REPO=deep-bhikadiya/orca-team
WORKFLOW=orca-team-mac-build.yml
MAC_ZIP=orca-team-macos-arm64.zip
MAC_DMG=orca-team-macos-arm64.dmg
SERVERS=(orca-team-server-linux-arm64.tar.gz orca-team-server-linux-x64.tar.gz)
BUNDLE=orca-team-docker.tar.gz
# Each as <the upload it is in>/<file>. People download these by name from the latest release, so a
# release without one of the required files would break their link.
REQUIRED=(
  "${SERVERS[@]/#/orca-team-linux-server/}"
  "orca-team-linux-server/$BUNDLE"
  orca-team-windows-x64/orca-team-windows-x64-setup.exe
  orca-team-linux-desktop-x64/orca-team-linux-x64.{AppImage,deb,rpm}
  orca-team-linux-desktop-arm64/orca-team-linux-arm64.{AppImage,deb,rpm}
)
# GitHub has few of these machines, so a release doesn't wait for one that failed.
OPTIONAL=(
  orca-team-macos-x64/orca-team-macos-x64.{zip,dmg}
  orca-team-windows-arm64/orca-team-windows-arm64-setup.exe
)

fail() {
  echo "::error::$*" >&2
  exit 1
}

DRY_RUN=0
if [[ "${1:-}" == --dry-run ]]; then
  DRY_RUN=1
  shift
fi
TAG="${1:?usage: publish-release.sh [--dry-run] <tag> <macOS zip> [files dir]}"
ZIP="${2:?macOS zip}"
FILES="${3:-}"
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

if [[ -z "$FILES" ]]; then
  run="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch "$TAG" --event push --limit 1 \
    --json databaseId,headSha --jq '.[0]|"\(.databaseId) \(.headSha)"')"
  [[ -n "$SHA" && "${run#* }" == "$SHA" ]] || fail "found no workflow run for $TAG at its current commit"
  FILES="$ASSETS/download"
  gh run download "${run% *}" --repo "$REPO" --pattern 'orca-team-*' --dir "$FILES" ||
    fail "run ${run% *} has no files yet; wait for its other jobs to finish"
fi

mkdir "$ASSETS/release"
cp "$ZIP" "$ASSETS/release/"
# The sign-in page offers it to everyone on a Mac.
[[ -f "$(dirname "$ZIP")/$MAC_DMG" ]] || fail "$MAC_DMG is missing beside the zip"
cp "$(dirname "$ZIP")/$MAC_DMG" "$ASSETS/release/"
for file in "${REQUIRED[@]}"; do
  [[ -f "$FILES/$file" ]] || fail "${file#*/} is missing; wait for its job, or run that job again"
  cp "$FILES/$file" "$ASSETS/release/"
done
for file in "${OPTIONAL[@]}"; do
  if [[ -f "$FILES/$file" ]]; then
    cp "$FILES/$file" "$ASSETS/release/"
  else
    echo "::warning::${file#*/} was not built, so this release goes out without it"
  fi
done
cd "$ASSETS/release"

# A leftover zip or bundle from another version would otherwise ship under this tag.
VERSION="$(unzip -p "$MAC_ZIP" Orca.app/Contents/Resources/app.asar.unpacked/out/package.json | jq -r .version)"
[[ "$VERSION" == *"orcateam.$TAG" ]] || fail "$MAC_ZIP holds version $VERSION, not a build of $TAG"
# One built by hand easily lacks it, and then can't connect to a Linux computer over SSH.
unzip -p "$MAC_ZIP" Orca.app/Contents/Resources/orcad-template/orcad-template.json |
  jq -e '.targets | has("linux-x64-glibc") and has("linux-arm64-glibc")' >/dev/null ||
  fail "$MAC_ZIP brings no server for Linux; see release-and-rollback.md"
settings="$(tar -xzOf "$BUNDLE" orca-team-docker/.env.example)"
grep -qxF "ORCA_TEAM_VERSION=$TAG" <<<"$settings" || fail "$BUNDLE was packed for another version"
for server in "${SERVERS[@]}"; do
  suffix=""
  if [[ "$server" == *-x64.tar.gz ]]; then suffix=_X64; fi
  sha="$(shasum -a 256 "$server" | awk '{print $1}')"
  grep -qxF "ORCA_TEAM_SERVER_URL$suffix=https://github.com/$REPO/releases/download/$TAG/$server" <<<"$settings" ||
    fail "$BUNDLE does not download $server from this release"
  grep -qxF "ORCA_TEAM_SERVER_SHA256$suffix=$sha" <<<"$settings" || fail "$BUNDLE expects a different $server"
done

files=(orca-team-*)
shasum -a 256 "${files[@]}" >SHA256SUMS.txt
cat SHA256SUMS.txt

if [[ "$DRY_RUN" == 1 ]]; then
  echo "Dry run: $TAG ($VERSION) is complete and would be published with these files."
  exit 0
fi

listed() { if [[ -f "$1" ]]; then echo ", $2"; fi; }
DOCS="https://github.com/$REPO/blob/$TAG/docs/orca-team"
gh release create "$TAG" "${files[@]}" SHA256SUMS.txt --repo "$REPO" --verify-tag --latest --title "$TAG" \
  --notes "Orca Team desktop apps, and the server for Docker on computers with an ARM, Intel or AMD processor.

| System | File |
| --- | --- |
| macOS | \`orca-team-macos-arm64\` for Apple Silicon$(listed orca-team-macos-x64.zip '`orca-team-macos-x64` for Intel') |
| Windows | \`orca-team-windows-x64-setup.exe\`$(listed orca-team-windows-arm64-setup.exe '`orca-team-windows-arm64-setup.exe` for ARM') |
| Linux | \`orca-team-linux-x64\` or \`orca-team-linux-arm64\`, as \`.AppImage\`, \`.deb\` or \`.rpm\` |
| Docker server | \`$BUNDLE\`, with the [Docker guide]($DOCS/docker.md) |

- Version: \`$VERSION\`
- Commit: \`$SHA\`
- Apple Silicon app built by: ${BUILT_BY:-hand, with the workflow steps, on an Apple Silicon Mac}

The apps are not signed by a known developer, so macOS and Windows warn before the first start. The
[install guide]($DOCS/desktop-apps.md) says what to do. They don't update themselves."
