#!/usr/bin/env bash
# Merge stablyai/orca main into this fork on a review branch and open a PR.
#
# Usage: config/scripts/orca-team/sync-upstream.sh [--no-pr | --continue]
#
# Also mirrors upstream's newest stable vX.Y.Z tag into the fork (upstream checks need it).
#
# - Never touches main directly: work happens on orca-team/upstream-sync,
#   cut from origin/main, so fork commits are kept and the PR checks run.
# - On conflicts it stops with the merge in progress so you can resolve
#   them (see docs/orca-team/upstream-sync.md), then run it again with
#   --continue.
# - Run it from a clean worktree; it refuses to run with local changes.
#   The sync branch belongs to this process and is force-pushed each run.
set -euo pipefail

UPSTREAM_URL="${UPSTREAM_URL:-https://github.com/stablyai/orca.git}"
UPSTREAM_BRANCH="${UPSTREAM_BRANCH:-main}"
FORK_REPO="${FORK_REPO:-deep-bhikadiya/orca-team}"
BASE_BRANCH="${BASE_BRANCH:-main}"
SYNC_BRANCH="${SYNC_BRANCH:-orca-team/upstream-sync}"

open_pr=1
continue_merge=0
for arg in "$@"; do
  case "$arg" in
    --no-pr) open_pr=0 ;;
    --continue) continue_merge=1 ;;
    -h | --help)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      echo "unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

cd "$(git rev-parse --show-toplevel)"

if ! git remote get-url upstream >/dev/null 2>&1; then
  git remote add upstream "$UPSTREAM_URL"
fi
# Never push to upstream by accident.
git remote set-url --push upstream DISABLED

# Upstream checks (daemon protocol crossing) compare against the newest stable vX.Y.Z tag, and a
# fork does not get upstream's tags. Mirror the newest one; fork releases use orca-team-v* tags.
mirror_latest_release_tag() {
  local line tag sha
  line="$(git ls-remote --tags upstream 'v*' |
    sed -nE 's#^([0-9a-f]+)[[:space:]]+refs/tags/(v[0-9]+\.[0-9]+\.[0-9]+)\^\{\}$#\2 \1#p' |
    sort -t. -k1,1V -k2,2n -k3,3n | tail -1)"
  if [ -z "$line" ]; then
    line="$(git ls-remote --tags --refs upstream 'v*' |
      sed -nE 's#^([0-9a-f]+)[[:space:]]+refs/tags/(v[0-9]+\.[0-9]+\.[0-9]+)$#\2 \1#p' |
      sort -t. -k1,1V -k2,2n -k3,3n | tail -1)"
  fi
  [ -n "$line" ] || return 0
  tag="${line%% *}"
  sha="${line##* }"
  if git ls-remote --exit-code --tags origin "refs/tags/$tag" >/dev/null 2>&1; then
    return 0
  fi
  echo "Mirroring upstream release tag $tag."
  gh api -X POST "repos/$FORK_REPO/git/refs" -f "ref=refs/tags/$tag" -f "sha=$sha" >/dev/null ||
    echo "Could not mirror $tag; the cross-version wire check needs it." >&2
}

push_and_pr() {
  # The PR has the same check, which also reads the reasons in its description.
  node config/scripts/orca-team/check-fork-changes.mjs \
    --base "origin/$BASE_BRANCH" --upstream "upstream/$UPSTREAM_BRANCH" ||
    echo "The PR can't be merged until each of these is put back or explained in its description." >&2
  git push --force -u origin "$SYNC_BRANCH"
  if [ "$open_pr" -eq 0 ]; then
    return
  fi
  if gh pr view "$SYNC_BRANCH" -R "$FORK_REPO" --json state --jq .state 2>/dev/null | grep -q OPEN; then
    echo "Sync PR already open; it now has the new commits:"
    gh pr view "$SYNC_BRANCH" -R "$FORK_REPO" --json url --jq .url
    return
  fi
  local behind
  behind="$(git rev-list --count "origin/$BASE_BRANCH..upstream/$UPSTREAM_BRANCH")"
  gh pr create -R "$FORK_REPO" --base "$BASE_BRANCH" --head "$SYNC_BRANCH" \
    --title "chore(orca-team): merge upstream stablyai/orca $(date -u +%Y-%m-%d)" \
    --body "Merges ${behind} new commits from stablyai/orca \`${UPSTREAM_BRANCH}\` into \`${BASE_BRANCH}\`.

Merge this PR with **Create a merge commit**, not squash or rebase, so the next sync only brings newer upstream commits. See \`docs/orca-team/upstream-sync.md\`."
}

if [ "$continue_merge" -eq 1 ]; then
  if [ -n "$(git diff --name-only --diff-filter=U)" ]; then
    echo "Unresolved conflicts remain:" >&2
    git diff --name-only --diff-filter=U >&2
    exit 1
  fi
  if git rev-parse -q --verify MERGE_HEAD >/dev/null; then
    git commit --no-edit
  fi
  push_and_pr
  exit 0
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "Working tree has changes; commit or stash them, or use a separate worktree." >&2
  exit 1
fi

git fetch origin "$BASE_BRANCH"
git fetch upstream "$UPSTREAM_BRANCH"
mirror_latest_release_tag

behind="$(git rev-list --count "origin/$BASE_BRANCH..upstream/$UPSTREAM_BRANCH")"
if [ "$behind" -eq 0 ]; then
  echo "Fork $BASE_BRANCH already has everything from upstream $UPSTREAM_BRANCH."
  exit 0
fi
echo "Upstream has $behind commit(s) not in $BASE_BRANCH."

git switch -C "$SYNC_BRANCH" "origin/$BASE_BRANCH"
if ! git merge --no-ff --no-edit "upstream/$UPSTREAM_BRANCH" \
  -m "chore(orca-team): merge upstream stablyai/orca $UPSTREAM_BRANCH"; then
  echo
  echo "Merge stopped on conflicts in:"
  git diff --name-only --diff-filter=U | sed 's/^/  /'
  echo
  echo "Resolve them (docs/orca-team/upstream-sync.md), 'git add' each file,"
  echo "run the checks, then: config/scripts/orca-team/sync-upstream.sh --continue"
  exit 1
fi

push_and_pr
