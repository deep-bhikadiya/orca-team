// Git for sync-comparison-base.mjs: never at the wrong repository, and never without an end.
import { spawnSync } from 'node:child_process'
import process from 'node:process'

const FETCH_TRIES = 3
// A connection can trickle for minutes. A new one usually helps, so only the first gets a limit of its own.
const FIRST_FETCH_LIMIT_MS = 75_000
// Git sets these for hooks and aliases, and they win over the folder a command runs in.
const REPOSITORY_VARIABLES = new Set([
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_COMMON_DIR',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
  'GIT_SHALLOW_FILE'
])

let deadline = Infinity

/** Runs `work`, which fails once its git commands took longer than `milliseconds` together. */
export function withDeadline(milliseconds, work) {
  deadline = Date.now() + milliseconds
  try {
    return work()
  } finally {
    deadline = Infinity
  }
}

export function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

export function runGit(cwd, args, { input, env, limit = Infinity } = {}) {
  const inherited = Object.entries(process.env).filter(([name]) => !REPOSITORY_VARIABLES.has(name))
  const timeout = Math.min(limit, deadline - Date.now())
  const result = spawnSync('git', ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args], {
    cwd,
    input,
    env: {
      ...Object.fromEntries(inherited),
      GIT_TERMINAL_PROMPT: '0',
      GIT_HTTP_LOW_SPEED_LIMIT: '1000',
      GIT_HTTP_LOW_SPEED_TIME: '30',
      ...env
    },
    timeout: Number.isFinite(timeout) ? Math.max(1, timeout) : undefined,
    maxBuffer: 1 << 30,
    windowsHide: true
  })
  if (result.error?.code === 'ETIMEDOUT') {
    throw new Error(`git ${args[0]} took too long`)
  }
  if (result.error) {
    throw result.error
  }
  return result
}

/** What git prints, without the space around it; throws when it fails. */
export function git(cwd, args, options) {
  const { status, stdout, stderr } = runGit(cwd, args, options)
  if (status !== 0) {
    throw new Error(`git ${args[0]} failed: ${stderr.toString('utf8').trim()}`)
  }
  return stdout.toString('utf8').trim()
}

export function fetchObjects(cwd, ...args) {
  const options = ['--quiet', '--no-tags', '--no-write-fetch-head']
  for (let attempt = 1; ; attempt += 1) {
    try {
      git(cwd, ['fetch', ...options, ...args], {
        limit: attempt === 1 ? FIRST_FETCH_LIMIT_MS : Infinity
      })
      return
    } catch (error) {
      if (attempt === FETCH_TRIES || Date.now() >= deadline) {
        throw error
      }
      sleep(attempt * 2000)
    }
  }
}

/** Present here already, without fetching it now. */
export const has = (cwd, object) =>
  runGit(cwd, ['cat-file', '-e', object], { env: { GIT_NO_LAZY_FETCH: '1' } }).status === 0
