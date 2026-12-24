#!/usr/bin/env node
// Prove that merging upstream kept every change this fork made to it.
//
// Usage: check-fork-changes.mjs [--base origin/main] [--head HEAD] [--upstream upstream/main]
//        [--notes <file with the pull request description>]
//
// The fork's changes are read twice, against the upstream commit each side contains: once for `base`
// and once for `head`. A changed line that `base` had and `head` doesn't is a change the merge lost.
// One that had to change is named in the pull request description, on a line of its own:
//   - `src/path/file.ts`: why, and what replaces it
// Team files that are gone, and team tests that are gone, skipped or fewer, are never accepted.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/
const TEST_CASE = /^\s*(?:it|test)(?:\.(?:each|concurrent|runIf|skipIf|for)\b.*?)?\s*[(`]/gm
const SKIPPED = /\b(?:describe|it|test)\.(?:skip|only|todo|fails)\b/g
const MIN_REASON_LENGTH = 15

const count = (text, pattern) => text.match(pattern)?.length ?? 0

/** Brackets, `else {` and the like say nothing about which change they belong to. */
const isTelling = (line) => (line.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 5

export function gitIn(root) {
  return (...args) =>
    execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1 << 30
    })
}

/** The fork's changes to `upstream` in `side`: what each file gained and lost, line by line. */
function changesOf(git, upstream, side) {
  const files = new Map()
  const range = [upstream, side, '--']
  const status = git('diff', '--no-renames', '--name-status', '-z', ...range).split('\0')
  for (let index = 0; index + 1 < status.length; index += 2) {
    files.set(status[index + 1], { status: status[index][0], delta: new Map() })
  }
  const patch = git('diff', '--no-renames', '--no-ext-diff', '--no-color', '-U0', ...range)
  let file = null
  let inHunk = false
  for (const row of patch.split('\n')) {
    if (row.startsWith('diff --git ')) {
      file = null
      inHunk = false
    } else if (row.startsWith('@@ ')) {
      inHunk = true
    } else if (!inHunk) {
      const named = /^(?:---|\+\+\+) [ab]\/(.*?)\t?$/.exec(row)
      file = named ? files.get(named[1]) : file
    } else if (file && (row[0] === '+' || row[0] === '-')) {
      const line = row.slice(1).trim()
      if (isTelling(line)) {
        file.delta.set(line, (file.delta.get(line) ?? 0) + (row[0] === '+' ? 1 : -1))
      }
    }
  }
  return files
}

/** The changes in `before` that `after` lacks, less those that moved to another file. `cameBack` picks from
 *  the lines we had removed the ones that are really there again: upstream may have dropped them as well. */
function lostLines(before, after, cameBack) {
  const lost = new Map()
  const gained = new Map()
  for (const [path, { status, delta }] of after) {
    for (const [line, amount] of delta) {
      const extra = amount - (before.get(path)?.delta.get(line) ?? 0)
      if (extra > 0 && !(status === 'A' && before.has(path))) {
        gained.set(line, (gained.get(line) ?? 0) + extra)
      }
    }
  }
  for (const [path, { status, delta }] of before) {
    if (status === 'A') {
      continue
    }
    const added = []
    const notRemoved = []
    for (const [line, amount] of delta) {
      const missing = amount - (after.get(path)?.delta.get(line) ?? 0)
      if (amount > 0 && missing > 0) {
        const moved = Math.min(missing, gained.get(line) ?? 0)
        gained.set(line, (gained.get(line) ?? 0) - moved)
        if (missing > moved) {
          added.push(line)
        }
      } else if (amount < 0 && missing < 0) {
        notRemoved.push(line)
      }
    }
    const returned = notRemoved.length > 0 ? cameBack(path, notRemoved) : []
    if (added.length + returned.length > 0) {
      lost.set(path, { added, returned })
    }
  }
  return lost
}

function blobsOf(git, commit, paths) {
  const wanted = new Set(paths)
  const blobs = new Map()
  for (const row of git('ls-tree', '-r', '-z', commit).split('\0')) {
    const [meta, path] = row.split('\t')
    if (wanted.has(path)) {
      blobs.set(path, meta.split(' ')[2])
    }
  }
  return blobs
}

/** Reasons given in the pull request description, by path. */
export function explainedPaths(notes) {
  const reasons = new Map()
  for (const [, path, reason] of notes.matchAll(/^\s*[-*]\s+`([^`]+)`\s*[:–-]\s*(.+)$/gm)) {
    if (reason.trim().length >= MIN_REASON_LENGTH) {
      reasons.set(path, reason.trim())
    }
  }
  return reasons
}

function problemInTests(git, path, base, head) {
  const [before, after] = [base, head].map((side) => git('show', `${side}:${path}`))
  if (count(after, TEST_CASE) < count(before, TEST_CASE)) {
    return `has ${count(after, TEST_CASE)} tests, and had ${count(before, TEST_CASE)}`
  }
  return count(after, SKIPPED) > count(before, SKIPPED) ? 'has tests that no longer run' : null
}

/**
 * Compares the fork's changes in `base` and `head`.
 * `refused` can't be merged. `unexplained` can, once the description says why.
 */
export function compareForkChanges({ git, base, head, upstream, notes = '' }) {
  const [oldUpstream, newUpstream] = [base, head].map((side) =>
    git('merge-base', side, upstream).trim()
  )
  const result = { oldUpstream, newUpstream, refused: [], unexplained: [], explained: [] }
  if (oldUpstream === newUpstream) {
    return result
  }
  const before = changesOf(git, oldUpstream, base)
  const after = changesOf(git, newUpstream, head)
  if (before.size === 0) {
    throw new Error(`${base} has no changes to upstream ${oldUpstream}: compare other commits.`)
  }
  const reasons = explainedPaths(notes)
  const report = (path, what, lines = []) => {
    const reason = reasons.get(path)
    result[reason ? 'explained' : 'unexplained'].push({ path, what, lines, reason })
  }

  const [allBefore, allAfter] = [base, head].map((side) => blobsOf(git, side, [...before.keys()]))
  const own = [...before].filter(([, { status }]) => status === 'A').map(([path]) => path)
  for (const path of own) {
    if (!allAfter.has(path)) {
      result.refused.push({ path, what: 'is gone', lines: [] })
    } else if (allAfter.get(path) !== allBefore.get(path)) {
      const problem = TEST_FILE.test(path) ? problemInTests(git, path, base, head) : null
      if (problem) {
        result.refused.push({ path, what: problem, lines: [] })
      } else {
        report(path, 'is a team file that this merge changed')
      }
    }
  }
  const linesOf = (blob) => {
    const counts = new Map()
    for (const line of blob ? git('cat-file', 'blob', blob).split('\n') : []) {
      counts.set(line.trim(), (counts.get(line.trim()) ?? 0) + 1)
    }
    return counts
  }
  const cameBack = (path, lines) => {
    const [had, has] = [allBefore, allAfter].map((blobs) => linesOf(blobs.get(path)))
    return lines.filter((line) => (has.get(line) ?? 0) > (had.get(line) ?? 0))
  }
  for (const [path, { added, returned }] of lostLines(before, after, cameBack)) {
    const lines = [
      ...added.map((line) => `lost:      ${line}`),
      ...returned.map((line) => `came back: ${line}`)
    ]
    report(path, 'lost a change of ours', lines)
  }
  return result
}

function describe({ path, what, lines }) {
  const shown = lines.slice(0, 12).map((line) => `      ${line}`)
  const rest = lines.length - shown.length
  return [`  ${path} ${what}`, ...shown, ...(rest > 0 ? [`      … and ${rest} more`] : [])].join(
    '\n'
  )
}

function main() {
  const { values } = parseArgs({
    options: {
      base: { type: 'string', default: 'origin/main' },
      head: { type: 'string', default: 'HEAD' },
      upstream: { type: 'string', default: 'upstream/main' },
      notes: { type: 'string' }
    }
  })
  const notes = values.notes ? readFileSync(values.notes, 'utf8') : (process.env.PR_BODY ?? '')
  const result = compareForkChanges({ ...values, git: gitIn(process.cwd()), notes })
  if (result.oldUpstream === result.newUpstream) {
    console.log('No new upstream commits here, so there is nothing to compare.')
    return
  }
  console.log(`Upstream moves from ${result.oldUpstream} to ${result.newUpstream}.`)
  for (const { path, reason } of result.explained) {
    console.log(['  explained', path, reason].join(': '))
  }
  if (result.refused.length > 0) {
    console.error(
      "\nA sync can't remove these. Put them back, or remove them in a pull request of their own:"
    )
    console.error(result.refused.map(describe).join('\n'))
  }
  if (result.unexplained.length > 0) {
    console.error(
      '\nTeam changes that did not survive the merge. Put each one back. If one has to differ now,'
    )
    console.error('add a line to the pull request description: - `path`: why, and what replaces it')
    console.error(result.unexplained.map(describe).join('\n'))
  }
  if (result.refused.length + result.unexplained.length > 0) {
    process.exitCode = 1
    return
  }
  console.log('Every team change is still there.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
