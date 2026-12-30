// What a sync of this fork with upstream is judged against.
//
// Checks such as "ratchets" and "code quality" look at what a change adds to its base, our main. A sync brings
// thousands of upstream commits along, and all of them would count as ours. So a sync is compared with what our
// main and upstream already had. What is left is what we wrote: the clashes solved by hand, and every commit on top.
//
// Only commits that really are in upstream's main are left out, and upstream itself is asked for them. Any other
// change keeps the base it had. When upstream can't be reached, the check fails on CI: against main, everything
// that upstream removed would make room for something of ours. On a computer it goes on with main and says so.
import { mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fetchObjects, git, has, runGit, sleep, withDeadline } from './sync-git.mjs'
import { commitUntouchedSync } from './untouched-sync.mjs'

const UPSTREAM_URL = 'https://github.com/stablyai/orca.git'
const RESULT_FILE = 'orca-team-sync-base.json'
const TIME_LIMIT_MS = 240_000
// Longer than the time limit, so whoever holds a lock this old was stopped.
const LOCK_STALE_MS = 270_000
const FAILURE_COUNTS_MS = 120_000

/** Each base made for a sync here, with the commits its history starts from. */
const pasts = new Map()

const linesOf = (text) => text.split('\n').filter(Boolean)

/** The tip of the change itself. CI checks out a merge of it with main, and it is the second parent there. */
function changeTip(root, eventName) {
  const [head, ...parents] = git(root, ['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ')
  return { head, tip: eventName === 'pull_request' && parents.length >= 2 ? parents[1] : head }
}

/**
 * Whether the change merged anything besides main, or started anywhere but on main's own line. It needs no network,
 * so an ordinary change costs nothing. A commit without parents is where a shallow clone ends: what lies behind it is unknown.
 */
function mayBringUpstream(root, base, tip) {
  const commits = linesOf(git(root, ['rev-list', '--parents', `${base}..${tip}`])).map((row) =>
    row.split(' ')
  )
  const own = new Set(commits.map(([commit]) => commit))
  const main = new Set(linesOf(git(root, ['rev-list', '--first-parent', base])))
  return commits.some(
    ([, ...parents]) =>
      parents.length === 0 ||
      parents.some((parent, index) => (own.has(parent) ? index > 0 : !main.has(parent)))
  )
}

/** The newest upstream commit of the change (`after`) and what it has in common with main; null without a new one. */
function findUpstreamCommits(root, base, tip) {
  const origin = git(root, ['remote', 'get-url', 'origin'])
  const graph = mkdtempSync(path.join(tmpdir(), 'orca-team-graph-'))
  try {
    git(graph, ['init', '--quiet', '--bare', '--object-format=sha1'])
    // Commits only: the whole history, without a single folder or file.
    const commitsOnly = '--filter=tree:0'
    fetchObjects(graph, commitsOnly, origin, base)
    fetchObjects(graph, commitsOnly, UPSTREAM_URL, '+refs/heads/main:refs/orca-team/upstream')
    const pushed =
      runGit(graph, ['fetch', '--quiet', '--no-tags', commitsOnly, origin, tip]).status === 0
    const upstream = new Set(
      linesOf(git(graph, ['rev-list', 'refs/orca-team/upstream', `^${base}`]))
    )
    // A branch that isn't pushed yet is only known here.
    const brought = git(pushed ? graph : root, ['rev-list', '--topo-order', `${base}..${tip}`])
    const after = linesOf(brought).find((commit) => upstream.has(commit))
    if (after) {
      const before = git(graph, ['merge-base', base, after])
      const [beforeTree, afterTree] = [before, after].map((commit) =>
        git(graph, ['rev-parse', `${commit}^{tree}`])
      )
      return { beforeTree, after, afterTree }
    }
    if (!pushed && git(root, ['rev-parse', '--is-shallow-repository']) === 'true') {
      throw new Error('its history is cut short here, and origin did not give the rest')
    }
    return null
  } finally {
    rmSync(graph, { recursive: true, force: true, maxRetries: 10 })
  }
}

function isAbandoned(lock) {
  try {
    if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) {
      return true
    }
    process.kill(Number(readFileSync(lock, 'utf8')), 0)
    return false
  } catch (error) {
    return error.code === 'ESRCH'
  }
}

/** Runs `work` in one process at a time: the ratchets all start together. */
function withLock(lock, work) {
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx' })
      break
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error
      }
      if (isAbandoned(lock)) {
        rmSync(lock, { force: true })
      } else {
        sleep(200)
      }
    }
  }
  try {
    return work()
  } finally {
    rmSync(lock, { force: true })
  }
}

/** What an earlier check found out about the same change; its failure counts for a short while only. */
function remembered(root, file, key) {
  let known
  try {
    known = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
  if (known.key !== key) {
    return null
  }
  if (known.failure && Date.now() - known.at < FAILURE_COUNTS_MS) {
    throw new Error(known.failure)
  }
  return known.past && has(root, known.commit) ? known : null
}

function remember(file, result) {
  const draft = `${file}.${process.pid}`
  writeFileSync(draft, JSON.stringify(result))
  renameSync(draft, file)
}

function findBase(root, base, tip) {
  const upstream = findUpstreamCommits(root, base, tip)
  return upstream
    ? { commit: commitUntouchedSync(root, base, upstream), past: [upstream.after, base] }
    : { commit: base, past: [base] }
}

/** The commit to compare a change with: `base` itself, unless the change brings new upstream commits. */
export function syncComparisonBase(root, base, eventName = process.env.GITHUB_EVENT_NAME) {
  try {
    const { head, tip } = changeTip(root, eventName)
    if (!mayBringUpstream(root, base, tip)) {
      return base
    }
    const file = path.resolve(root, git(root, ['rev-parse', '--git-common-dir']), RESULT_FILE)
    const key = `${base}..${head}`
    const { commit, past } = withLock(`${file}.lock`, () => {
      const known = remembered(root, file, key)
      if (known) {
        return known
      }
      try {
        const found = withDeadline(TIME_LIMIT_MS, () => findBase(root, base, tip))
        remember(file, { key, ...found })
        return found
      } catch (error) {
        remember(file, { key, failure: error.message, at: Date.now() })
        throw error
      }
    })
    if (commit !== base) {
      pasts.set(commit, past)
      console.error(
        `A sync: compared with what our main and upstream already had (${commit.slice(0, 12)}), so only what we wrote counts.`
      )
    }
    return commit
  } catch (error) {
    const problem = `Could not tell whether this change brings upstream commits: ${error.message}`
    if (process.env.CI) {
      throw new Error(`${problem}. Run the job again.`, { cause: error })
    }
    console.error(
      `::warning::${problem}. It is compared with main, so upstream's lines count as ours.`
    )
    return base
  }
}

/** Where the history behind a comparison base starts: for a sync that is both upstream and our main. */
export function historyBehind(commit) {
  return pasts.get(commit) ?? [commit]
}
