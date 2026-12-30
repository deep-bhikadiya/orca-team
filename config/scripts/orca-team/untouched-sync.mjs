// The sync as it would be if nobody had written anything in it: what sync-comparison-base.mjs compares with.
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fetchObjects, git, has, runGit } from './sync-git.mjs'

const REGULAR_FILE = /^100/
const SCRIPT = /\.[cm]?[jt]sx?$/
const NOT_THERE = { mode: 0, object: '0'.repeat(40) }

// The same input always makes the same commit, so checks that run side by side agree.
const IDENTITY = Object.fromEntries(
  ['AUTHOR', 'COMMITTER'].flatMap((role) => [
    [`GIT_${role}_NAME`, 'orca-team sync base'],
    [`GIT_${role}_EMAIL`, 'sync-base@example.com'],
    [`GIT_${role}_DATE`, '2000-01-01T00:00:00Z']
  ])
)

/** Splits git's `<mode> <object> <stage>` or `<mode> <type> <object>`, a tab and a path. */
function parseEntry(row) {
  const [meta, file] = row.split(/\t(.*)/s)
  return { file, fields: meta.split(' ') }
}

function filesOf(root, commit) {
  const rows = git(root, ['ls-tree', '-r', '-z', commit]).split('\0').filter(Boolean)
  return new Map(
    rows.map((row) => {
      const { file, fields } = parseEntry(row)
      return [file, { mode: fields[0], object: fields[2] }]
    })
  )
}

/** Git's merge of two trees that both started from `start`, and each file it could not merge as it was on the sides. */
function mergeTrees(root, start, ours, theirs) {
  const commit = (tree, ...parents) =>
    git(root, ['commit-tree', tree, ...parents.flatMap((parent) => ['-p', parent])], {
      input: 'side',
      env: IDENTITY
    })
  // Commits of their own, because the real ones may lie outside a shallow history.
  const origin = commit(start)
  const args = ['merge-tree', '--write-tree', '--no-messages', '-z']
  const { status, stdout, stderr } = runGit(root, [
    '-c',
    'merge.renameLimit=200000',
    // A file of ours in a folder that upstream renamed is ours to move.
    '-c',
    'merge.directoryRenames=false',
    ...args,
    commit(ours, origin),
    commit(theirs, origin)
  ])
  if (status !== 0 && status !== 1) {
    throw new Error(`git merge-tree failed: ${stderr.toString('utf8').trim()}`)
  }
  const [tree, ...rows] = stdout.toString('utf8').split('\0').filter(Boolean)
  const clashes = new Map()
  for (const row of rows) {
    const { file, fields } = parseEntry(row)
    const [mode, object, stage] = fields
    clashes.set(file, { ...clashes.get(file), [stage]: { mode, object } })
  }
  return { tree, clashes }
}

/** What turns one file into another: `removed` lines from line `at` on became `added` lines from `newAt` on. */
function hunksBetween(root, from, to) {
  const options = [
    '--text',
    '--unified=0',
    '--inter-hunk-context=0',
    '--no-ext-diff',
    '--no-textconv'
  ]
  const diff = git(root, ['diff', '--no-color', ...options, from.object, to.object])
  return [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(
    ([, ...numbers]) => {
      const [line, removed, newLine, added] = numbers.map((number) => Number(number ?? 1))
      // Git counts from 1, and names the line before a gap.
      return { at: line - (removed && 1), removed, newAt: newLine - (added && 1), added }
    }
  )
}

const isAdded = (hunks, line) =>
  hunks.some(({ newAt, added }) => line >= newAt && line < newAt + added)

/** Where a line went, or null when it is gone. */
function follow(hunks, line) {
  let shift = 0
  for (const { at, removed, added } of hunks) {
    if (line < at) {
      break
    }
    if (line < at + removed) {
      return null
    }
    shift += added - removed
  }
  return line + shift
}

// Latin-1 keeps every byte as it is.
const linesOf = (root, { object }) =>
  runGit(root, ['cat-file', 'blob', object])
    .stdout.toString('latin1')
    .match(/[^\n]*\n|[^\n]+/g) ?? []

const joined = (lines) =>
  lines
    .map((line, index) => (index < lines.length - 1 ? line.replace(/\n?$/, '\n') : line))
    .join('')

function isReadable(file, text) {
  const source = Buffer.from(text, 'latin1').toString('utf8')
  if (file.endsWith('.json')) {
    try {
      JSON.parse(source)
      return true
    } catch {
      return false
    }
  }
  if (!SCRIPT.test(file)) {
    return true
  }
  const { parseSync } = createRequire(import.meta.url)('rolldown/utils')
  // With the semantic errors too: a name that is there twice also stops a check from reading the file.
  return parseSync(file, source, { showSemanticErrors: true }).errors.length === 0
}

// How to take the sync out of one place, best first. A bracket that joins two blocks may have to stay, and a line
// of ours may have to go because upstream has it in its own words by now.
const WAYS = [true, false].flatMap((withOurOwn) =>
  [false, true].map((withBrackets) => ({ withOurOwn, withBrackets }))
)

/** A file that both sides changed, as it is now: without the lines written in the sync, with those it removed. */
function withoutTheSync(root, file, { before, ours, upstream, now }) {
  const [oursLines, upstreamLines, nowLines] = [ours, upstream, now].map((side) =>
    linesOf(root, side)
  )
  const oursToUpstream = hunksBetween(root, ours, upstream)
  const upstreamToNow = hunksBetween(root, upstream, now)
  const beforeToOurs = before && hunksBetween(root, before, ours)
  const oursToNow = hunksBetween(root, ours, now)

  // What upstream had removed is not missing. What only upstream had gives no room for something of ours.
  const isMissing = (line, withOurOwn) => {
    const theirs = follow(oursToUpstream, line)
    if (theirs === null) {
      return withOurOwn && (!before || isAdded(beforeToOurs, line))
    }
    // Of two equal lines, one can be left: it stands for one of them only.
    const left = follow(upstreamToNow, theirs)
    return left === null || !isAdded(oursToNow, left)
  }
  const withoutPlace = ({ at, removed, newAt, added }, { withOurOwn, withBrackets }) => {
    const missing = oursLines
      .slice(at, at + removed)
      .filter((_, index) => isMissing(at + index, withOurOwn))
    const kept = nowLines.slice(newAt, newAt + added).map((line, index) => {
      const same = missing.indexOf(line)
      if (same !== -1) {
        missing.splice(same, 1)
      }
      const isOld = same !== -1 || !isAdded(upstreamToNow, newAt + index)
      return isOld || (withBrackets && !/\w/.test(line)) ? line : null
    })
    kept.splice(Math.max(0, kept.indexOf(null)), 0, ...missing)
    return kept.filter((line) => line !== null)
  }
  /** With the way for each place; one without a way stays as it is now. */
  const rebuild = (ways) => {
    const text = []
    let next = 0
    for (const [index, place] of oursToNow.entries()) {
      const end = place.newAt + place.added
      text.push(...nowLines.slice(next, place.newAt))
      text.push(
        ...(ways[index] ? withoutPlace(place, ways[index]) : nowLines.slice(place.newAt, end))
      )
      next = end
    }
    return joined([...text, ...nowLines.slice(next)])
  }

  // Half of a change can be no code at all, which a check would misread. Then each place goes its own way, and
  // when that doesn't help either, the file is upstream's.
  const isFine = (ways) => isReadable(file, rebuild(ways))
  const sameWay = WAYS.map((way) => oursToNow.map(() => way)).find(isFine)
  if (sameWay) {
    return rebuild(sameWay)
  }
  const ways = oursToNow.map(() => null)
  for (const index of ways.keys()) {
    const way = WAYS.find((one) => isFine(ways.with(index, one)))
    if (!way) {
      return joined(upstreamLines)
    }
    ways[index] = way
  }
  return rebuild(ways)
}

/** What a file looked like before the sync wrote in it, or null when it wasn't there. */
function settle(root, file, { before, ours, upstream, now }) {
  if (!now) {
    return ours && upstream ? upstream : null
  }
  if (!ours || !upstream) {
    return ours ?? upstream ?? null
  }
  const mode = ours.mode === now.mode ? now.mode : upstream.mode
  if ([ours, upstream, now].every((side) => REGULAR_FILE.test(side.mode))) {
    const text = withoutTheSync(root, file, { before, ours, upstream, now })
    const input = Buffer.from(text, 'latin1')
    return { mode, object: git(root, ['hash-object', '-w', '--stdin'], { input }) }
  }
  return [ours, upstream].find(({ object }) => object === now.object) ?? upstream
}

/** Each file that git's merge gets wrong, or that the sync corrected or left out, as it was before the sync. */
function settleFiles(root, { tree, clashes }, commits) {
  const [merged, beforeFiles, oursFiles, upstreamFiles, files] = [tree, ...commits].map((commit) =>
    filesOf(root, commit)
  )
  const settled = new Map()
  for (const file of new Set([...clashes.keys(), ...merged.keys()])) {
    const clash = clashes.get(file)
    const [before, main, upstream, now] = [beforeFiles, oursFiles, upstreamFiles, files].map(
      (side) => side.get(file)
    )
    const ours = clash ? main : merged.get(file)
    const isCorrected =
      now && upstream && ![now.object, upstream.object].includes(merged.get(file)?.object)
    if (clash) {
      const sides = { before: clash[1] ?? before, ours, upstream: clash[3] ?? upstream, now }
      settled.set(file, settle(root, file, sides))
    } else if (isCorrected) {
      settled.set(file, settle(root, file, { before, ours, upstream, now }))
    } else if (!now && !main) {
      settled.set(file, null)
    }
  }
  return settled
}

/**
 * Commits what a sync (HEAD) has from our main (`base`) and from upstream (`after`): git's own merge of the two.
 * Where they didn't fit together, it has the lines of the sync that were in one of them, and those it removed.
 */
export function commitUntouchedSync(root, base, { beforeTree, after, afterTree }) {
  if (!has(root, after)) {
    fetchObjects(root, '--depth=1', 'origin', after)
  }
  for (const tree of [afterTree, beforeTree]) {
    if (!has(root, tree)) {
      // By its tree, because fetching the commit would move the point where a shallow history ends.
      fetchObjects(root, 'origin', tree)
    }
  }
  const ours = git(root, ['rev-parse', `${base}^{tree}`])
  const merge = mergeTrees(root, beforeTree, ours, afterTree)
  const settled = settleFiles(root, merge, [beforeTree, ours, afterTree, 'HEAD'])
  const entries = [...settled].map(([file, entry]) => {
    const { mode, object } = entry ?? NOT_THERE
    return `${mode} ${object}\t${file}\0`
  })
  const scratch = mkdtempSync(path.join(tmpdir(), 'orca-team-index-'))
  try {
    const index = { env: { GIT_INDEX_FILE: path.join(scratch, 'index') } }
    git(root, ['read-tree', merge.tree], index)
    git(root, ['update-index', '-z', '--index-info'], { ...index, input: entries.join('') })
    const untouched = git(root, ['write-tree', '--missing-ok'], index)
    return git(root, ['commit-tree', untouched, '-p', after], {
      input: `Our main ${base} with upstream ${after}, without what the sync wrote`,
      env: IDENTITY
    })
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 10 })
  }
}
