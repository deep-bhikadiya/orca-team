#!/usr/bin/env bash
# Mirror upstream's stable vX.Y.Z release tags into the fork.
#
# Usage: config/scripts/orca-team/mirror-upstream-tags.sh
#
# Upstream's cross-version wire checks compare against the newest stable release tag and pin older
# ones (for example v1.4.199), and a fork does not get upstream's tags. Tags are created through the
# GitHub API (the fork shares upstream's objects), so nothing is downloaded. Fork releases use
# orca-team-v* tags, so these start no release build. Needs GH_TOKEN or a gh login with repo access.
set -euo pipefail

UPSTREAM_URL="${UPSTREAM_URL:-https://github.com/stablyai/orca.git}"
FORK_REPO="${FORK_REPO:-deep-bhikadiya/orca-team}"

# Print "<tag> <commit>" for each stable vX.Y.Z tag; annotated tags resolve to their commit.
stable_tags() {
  git ls-remote --tags "$1" 'v*' | awk '
    $2 ~ /^refs\/tags\/v[0-9]+\.[0-9]+\.[0-9]+(\^\{\})?$/ {
      tag = $2; sub(/^refs\/tags\//, "", tag)
      if (tag ~ /\^\{\}$/) { sub(/\^\{\}$/, "", tag); peeled[tag] = $1 } else { direct[tag] = $1 }
    }
    END { for (t in direct) print t, (t in peeled ? peeled[t] : direct[t]) }' | sort
}

upstream="$(stable_tags "$UPSTREAM_URL")"
fork="$(stable_tags "https://github.com/$FORK_REPO.git")"

# Tags the fork lacks, then tags upstream has since moved to another commit.
missing="$(join -v1 <(printf '%s\n' "$upstream") <(printf '%s\n' "$fork" | cut -d' ' -f1) || true)"
moved="$(join <(printf '%s\n' "$upstream") <(printf '%s\n' "$fork") | awk '$2 != $3 { print $1, $2 }')"
if [ -z "$missing$moved" ]; then
  echo "All $(printf '%s\n' "$upstream" | grep -c .) upstream release tags are already in the fork."
  exit 0
fi

count=0
failed=0
while read -r tag sha; do
  [ -n "$tag" ] || continue
  if gh api -X POST "repos/$FORK_REPO/git/refs" -f "ref=refs/tags/$tag" -f "sha=$sha" >/dev/null 2>&1; then
    count=$((count + 1))
  else
    echo "could not mirror $tag ($sha)" >&2
    failed=$((failed + 1))
  fi
done <<<"$missing"
while read -r tag sha; do
  [ -n "$tag" ] || continue
  if gh api -X PATCH "repos/$FORK_REPO/git/refs/tags/$tag" -f "sha=$sha" -F force=true >/dev/null 2>&1; then
    count=$((count + 1))
  else
    echo "could not move $tag to $sha" >&2
    failed=$((failed + 1))
  fi
done <<<"$moved"
echo "Mirrored $count upstream release tag(s); $failed failed."
[ "$failed" -eq 0 ]
