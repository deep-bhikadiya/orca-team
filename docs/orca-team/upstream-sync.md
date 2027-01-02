# Keeping the fork up to date with upstream

`deep-bhikadiya/orca-team` is a fork of `stablyai/orca`. We bring upstream changes in by **merging**
upstream `main` into a review branch and opening a PR into our `main`. A merge keeps every fork
commit as it is, so nothing of ours is lost, and the PR runs the usual checks before upstream code
reaches `main`.

Never rebase `main` onto upstream, never force-push `main`, and never use GitHub's "Discard commits"
option on the "Sync fork" button: all three throw away fork commits.

## The two ways to sync

### Weekly workflow (automatic)

`.github/workflows/orca-team-upstream-sync.yml` runs every Sunday at 22:00 IST (16:30 UTC) and can be
run by hand from the Actions tab ("orca-team upstream sync", "Run workflow"). It:

1. merges upstream `main` into `orca-team/upstream-sync`, cut fresh from our `main`;
2. if the merge is clean, pushes that branch and opens a PR (it leaves an already open one alone);
3. if the merge conflicts, or the token below is missing, opens or updates the issue
   "Upstream sync needed: stablyai/orca" with the conflicting files, for a manual sync.

Pushing and opening the PR needs a repository secret named `UPSTREAM_SYNC_TOKEN`:

1. Create a fine-grained personal access token at <https://github.com/settings/personal-access-tokens/new>.
   Resource owner: `deep-bhikadiya`; repository access: only `deep-bhikadiya/orca-team`;
   permissions: **Contents**, **Pull requests** and **Workflows**, each read and write.
2. Add it under the repo's Settings, Secrets and variables, Actions, as `UPSTREAM_SYNC_TOKEN`
   (or `gh secret set UPSTREAM_SYNC_TOKEN -R deep-bhikadiya/orca-team`).

The built-in `GITHUB_TOKEN` is not enough: it cannot push commits that change upstream's workflow
files, this repo does not allow it to open PRs, and PRs it opens do not trigger the PR checks.

The workflow never merges the PR. A Claude scheduled task on the Mac, "Sunday upstream sync", runs
about half an hour later: it does the merge when the workflow only opened an issue, waits for the
checks and merges the PR. The Mac has to be awake with the Claude app open; otherwise the task runs
the next time the app starts.

### Local script (manual, also for conflicts)

From a clean checkout of the fork (a separate worktree is best, since it switches branches):

```bash
config/scripts/orca-team/sync-upstream.sh
```

It adds the `upstream` remote (push disabled), fetches both sides, creates
`orca-team/upstream-sync` from `origin/main`, merges upstream `main`, pushes the branch and opens the
PR with `gh`. Your `gh` login needs the `workflow` scope (`gh auth refresh -s workflow`).
`--no-pr` pushes without opening a PR.

## Merging the sync PR

Use **Create a merge commit**. Squash or rebase merging replaces the merge with new commits, so git
loses track of which upstream commits we already have, and the next sync conflicts on the same
lines again.

## What protects the team features

Upstream may reach `main` only through a sync PR. "Update branch" under GitHub's "Sync fork" button, or a merge
pushed to `main` from a computer, skips everything below.

Every sync PR has to pass these checks before it is merged. Never merge around one, and look for **Team changes
survive the sync** in the PR's list of checks: a check that isn't listed didn't run, and that is not a pass.

- **Team changes survive the sync** (`.github/workflows/orca-team-sync-check.yml`) compares our changes to
  upstream before and after the merge, line by line. It fails when a hook in an upstream file is gone, when a
  line we had replaced came back, or when a team file changed. A change that really had to differ needs a line of
  its own in the PR description, which shows up in the check's output:

  ```text
  - `src/main/updater/lifecycle/updater-setup.ts`: upstream moved the check to updater-feed.ts, so the lock is there now
  ```

  It never accepts a missing team file, or a team test that is gone, skipped or has fewer cases. When upstream makes
  one obsolete, remove it in a PR of its own first.

- **A team server in use** (`.github/workflows/orca-team-e2e.yml`) builds the server of the PR and uses it as an
  owner and as members do: once over their own connections and in the browser, and once in Docker with separate
  accounts. The tests are in `tests/orca-team-e2e`. At the end it moves the Docker server, as in [move.md](move.md).

- **The team tests** in the usual PR checks run the features one by one:

  | What they protect                                                                     | Where to look first                                                                                            |
  | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
  | Team mode starts with the server, and sign-in, joining and setup work                 | `src/main/orcad/host-runtime/orcad-team-mode-start.test.ts`, `src/main/team/team-server-entry-points.test.ts`  |
  | What each role may do, over real connections of a computer, a browser and a phone     | `src/main/team/team-member-connection.test.ts`, `src/main/team/team-member-canary.test.ts`                     |
  | Every call the server has, and every field that names a project, chat or terminal     | `src/main/team/authz/team-method-census.test.ts`                                                               |
  | Chats, terminals and orchestration stay with their person                             | the other tests in `src/main/team/authz`                                                                       |
  | Agents run in chats, never in a terminal                                              | `src/main/team/agents-in-chats.test.ts`, `src/main/team/terminal-agents`, `tests/orca-team-e2e`                |
  | Members use only the AI models and effort levels they may                             | `src/main/team/agent-limits`, `src/main/team/team-member-connection.test.ts`                                   |
  | Programs run under the account of the person or the project                           | `src/main/team/accounts`, `config/scripts/orca-team/program-starts.test.mjs`                                   |
  | Whose bot is whose, and what a bot may do for its person                              | `src/main/team/bots`, `src/main/team/accounts/bot-homes-move.test.ts`, `tests/orca-team-e2e/own-bots.spec.ts`  |
  | Who sees a preview of a running app                                                   | `src/main/team/previews`, `tests/orca-team-e2e/project-previews.spec.ts`                                       |
  | A server moves to another computer whole, or not at all                               | `config/scripts/orca-team/move.test.mjs`, `config/scripts/orca-team/move-check.test.mjs`                       |
  | Who wrote a prompt, for every agent and in every history                              | `src/main/team/attribution`                                                                                    |
  | Whose workspace is whose in the side bar, and who may see a person's picture          | `src/renderer/src/components/team-sessions`, `src/main/team/admin/team-pictures.test.ts`                       |
  | Whose work is whose on the phone, with pictures                                       | `config/scripts/mobile-web-app/session/mobile-web-team-people-scenario.mjs`                                    |
  | Settings that members see locked, and the team's own pages, buttons and notices       | `src/renderer/src/components/settings/team`, `src/renderer/src/components/team-*`, `src/renderer/src/web/team` |
  | Signing in and logging out inside the desktop app, and its first start                | `src/main/team/app-sign-in`, `src/renderer/src/components/settings/team/app-sign-in`                           |
  | Servers behind Cloudflare Access                                                      | `src/shared/team/edge-access-dials.test.ts`, `src/main/team/edge-access`                                       |
  | The usual checks leave out upstream's own lines in a sync, and nothing else           | `config/scripts/orca-team/sync-comparison-base.test.mjs`                                                       |
  | The app and the server never update to the original Orca, and builds contain the team | `src/main/updater/fork-update-lock.test.ts`, `src/main/orcad/updates`, `config/scripts/orca-team`              |

  Some of them hold a list that somebody has to decide about, such as what a member may do with a new call. When
  upstream adds one, the test fails and its message says what to choose from. Decide, and add it to the list.

The same comparison on your machine, after the merge is committed:

```bash
node config/scripts/orca-team/check-fork-changes.mjs
```

## What the usual checks look at in a sync

Checks such as **ratchets** and **code quality** judge what a pull request adds to our `main`. A sync adds thousands
of upstream files, and none of them are ours to fix. So for a sync, `config/scripts/orca-team/sync-comparison-base.mjs`
compares with what our `main` and upstream already had. A line counts as ours when it was in neither: whatever was
written to solve a conflict, and every commit on top. A line that the sync removed counts as removed.

- It asks `stablyai/orca` which commits are in its `main`. A commit that isn't there counts as ours.
- An ordinary pull request is compared with `main`, as always.
- If upstream can't be reached, the check fails on GitHub with "Could not tell whether this change brings upstream
  commits". Run the job again. On a computer it goes on with `main` and a warning. There it needs git 2.38 or newer.

What a red check means then:

- **It names a line that we wrote in the sync.** Fix it there. That includes an old line of ours that had to change,
  such as an import of a file that upstream moved. The check on relative imports rewrites those itself, with `--fix`.
- **It names an old line of ours.** In a few files, a conflict can't be taken apart: without the new lines, the rest is
  no code any more. Then all our lines in that file count. Fix what the check names, or accept it as its message says.
- **It says that a function grew.** Hooks of ours count when they had to be put back into code that upstream rewrote.
  Move them into a helper, or give the reason in the comment that the message shows.
- **It names a reply that older servers don't send.** Our servers in use answer what `main` has, so a new field has to
  be optional, also when it came from upstream.
- **It names upstream's own lines.** A few checks still compare a sync with `main`: folders that import each other, the
  runtime launcher protocol, the skill digests, the flaky test patterns, new files and folders at the top level, and the
  Bun AOT policy. Most messages say how to accept a change that is meant to be. A new top-level file or folder of
  upstream goes into `REVIEWED_ROOT_ENTRIES` in `.github/scripts/check-root-directory-entries.mjs`. Skill digests may
  never be dropped: put the missing ones back. Don't switch a check off.

Folders that import each other have a blind spot in a sync. That check counts pairs of folders, and upstream removes
pairs all the time, so a new pair of ours can hide behind them. Look for one in the commits you add.

To see what counts as ours, after the merge is committed:

```bash
node --input-type=module -e "
import { resolveComparisonBase } from './config/scripts/git/pr-diff-base/changed-sources.mjs'
console.log(resolveComparisonBase(process.cwd()))"
git diff --stat <that commit> HEAD
```

## Resolving conflicts

When the script stops on conflicts, the merge is left in progress on `orca-team/upstream-sync`.
For each file listed:

- **Our own files** (`src/main/team/`, `src/shared/team/`, `docs/orca-team/`, `config/scripts/orca-team/`,
  `config/docker/orca-team/`, `.github/workflows/orca-team-*`): upstream should never touch these. Keep ours:
  `git checkout --ours <file>`.
- **Upstream files we hooked into** (small edits so the team code can plug in): take upstream's
  version of the file and put our hook back on top. Keep the hook as small as it was, and prefer
  moving logic into `src/main/team/` over growing the hook. `git log -p origin/main -- <file>`
  shows what we changed and why.
- **Upstream files we never meant to change**: take theirs, `git checkout --theirs <file>`.
- **Upstream workflow files** (`.github/workflows/` other than `orca-team-*`): always take upstream's
  version. We do not edit or disable upstream workflows.
- **Lockfiles** (`pnpm-lock.yaml`): take upstream's, then run `pnpm install` so it picks up any
  dependencies we added, and commit the result.

Then:

```bash
git add <resolved files>
pnpm typecheck && pnpm test   # or the subset the changed files need
config/scripts/orca-team/sync-upstream.sh --continue
```

`--continue` refuses while conflicts remain, commits the merge, pushes and opens the PR. Write a
line in the PR description for each conflict you resolved by hand, so reviewers can check it.

## Keeping future syncs easy

- Put fork code in new files under `src/main/team/` and `src/shared/team/`; touch upstream files only
  for small, clearly marked hooks.
- Sync often. A weekly merge of a few dozen commits is far easier than a quarterly one.
- If upstream changes a file we hook into in a way that breaks the hook, fix it in the sync PR
  rather than in a follow-up, so `main` never has a broken merge.

## Release tags

A fork does not get upstream's tags, but upstream's "cross-version wire compatibility" check needs
the newest stable `vX.Y.Z` release tag to compare against. The script and the workflow mirror that
one tag into the fork on each sync. Plain `vX.Y.Z` tags therefore mean upstream releases here; our
own releases are tagged `orca-team-vX.Y.Z` (see `release-and-rollback.md`).
