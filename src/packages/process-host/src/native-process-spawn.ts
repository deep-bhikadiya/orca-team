import {
  spawn,
  spawnSync,
  execFileSync,
  type ChildProcess,
  type SpawnOptions,
  type SpawnSyncOptions,
  type SpawnSyncReturns,
  type ExecFileSyncOptions
} from 'node:child_process'
import { constants, getPriority, setPriority } from 'node:os'
import { fileURLToPath } from 'node:url'
import { readFolderAccounts, underFolderAccount } from './folder-accounts'
import {
  nativeExecutableResolver,
  type NativeExecutableSelection
} from './native-executable-resolution'
import { resolveWindowsPathExecutable } from './windows-path-executable'
import { syncSpawnBoundary } from './spawn-observer'

type AttemptObserver = (file: string, args: readonly string[], blockMs: number) => void

function eligible(options: SpawnOptions): boolean {
  const stdio = options.stdio
  return (
    !options.shell &&
    options.uid === undefined &&
    options.gid === undefined &&
    (stdio === undefined ||
      typeof stdio === 'string' ||
      stdio.every(
        (value) =>
          value == null ||
          typeof value === 'number' ||
          value === 'pipe' ||
          value === 'ignore' ||
          value === 'inherit' ||
          value === 'overlapped'
      ))
  )
}

function spawnFailure(error: unknown): boolean {
  return (
    error instanceof Error &&
    'syscall' in error &&
    typeof error.syscall === 'string' &&
    /^spawn(?:Sync)?(?: |$)/.test(error.syscall)
  )
}

// Chromium's kPresentation nice (base/threading/platform_thread_linux.cc).
const CHROMIUM_UI_THREAD_NICE = -8

/** Chromium runs Electron's UI thread at nice -8 and children copy it, so reset theirs (#14639). */
export function dropInheritedNiceBoost(pid: number | undefined): void {
  if (process.platform !== 'linux' || !pid) {
    return
  }
  try {
    // Only -8 is reset so a user-chosen nice passes through; raising a
    // same-user child's nice needs no privilege.
    if (getPriority(pid) === CHROMIUM_UI_THREAD_NICE) {
      setPriority(pid, constants.priority.PRIORITY_NORMAL)
    }
  } catch {
    /* Best effort: the child may already be gone. */
  }
}

type Launch<T> = { program: string; args: readonly string[]; options: T }

/** The launch under the account of the folder it works in. Every way to start a program goes through here,
 *  because Git is also started without the worker thread. */
export function inFolderAccount<T extends Pick<SpawnOptions, 'cwd' | 'env'>>(
  program: string,
  args: readonly string[],
  options: T
): Launch<T> {
  if (process.platform !== 'linux') {
    return { program, args, options }
  }
  const { cwd, env } = options
  const spec = underFolderAccount({
    program,
    args,
    cwd: cwd === undefined || typeof cwd === 'string' ? cwd : fileURLToPath(cwd),
    env
  })
  return {
    program: spec.program,
    args: spec.args ?? [],
    options: spec.env === env ? options : { ...options, env: spec.env }
  }
}

/** A command line for a shell. People and projects write these, so with a list of accounts they never run
 *  with the server's rights, such as in a bot's home or a folder that several projects share. */
export function spawnInShell(command: string, options: SpawnOptions): ChildProcess {
  const shell = typeof options.shell === 'string' ? options.shell : '/bin/sh'
  const own = inFolderAccount(shell, ['-c', command], options)
  if (own.program !== shell) {
    return spawn(own.program, [...own.args], { ...own.options, shell: false })
  }
  if (readFolderAccounts()) {
    throw new Error("This command can't run here: the folder belongs to no project.")
  }
  return spawn(command, own.options)
}

export function spawnNativeProcess(
  askedProgram: string,
  askedArgs: readonly string[],
  askedOptions: SpawnOptions,
  selection?: NativeExecutableSelection,
  observe?: AttemptObserver
): ChildProcess {
  const { program, args, options } = inFolderAccount(askedProgram, askedArgs, askedOptions)
  let startedAt = performance.now()
  // A shell owns lookup of its command line; qualifying it would corrupt the command.
  const safeProgram = options.shell ? program : resolveWindowsPathExecutable(program, options.env)
  // Node cleans spawn timeout/abort state on exit, which a failed candidate never emits.
  const selected =
    eligible(options) && options.timeout === undefined && options.signal === undefined
      ? (selection ?? nativeExecutableResolver.resolve(safeProgram, options.env))
      : { program: safeProgram, file: safeProgram }
  const file = nativeExecutableResolver.file(selected, options.env)
  const launch = (binary: string): ChildProcess => {
    const boundary = syncSpawnBoundary
    const start = boundary?.enter('child_process.spawn', options.shell ? '<shell>' : binary)
    try {
      const child = spawn(binary, [...args], {
        ...options,
        ...(binary !== safeProgram ? { argv0: options.argv0 || safeProgram } : {})
      })
      dropInheritedNiceBoost(child.pid)
      return child
    } finally {
      if (start !== undefined) {
        boundary?.exit(start, 'child_process.spawn', options.shell ? '<shell>' : binary)
      }
      observe?.(binary, args, performance.now() - startedAt)
      startedAt = performance.now()
    }
  }
  let child: ChildProcess
  try {
    child = launch(file)
  } catch (error) {
    if (file === safeProgram || !spawnFailure(error)) {
      throw error
    }
    const fallback = launch(safeProgram)
    if (fallback.pid && fallback.pid > 0) {
      nativeExecutableResolver.nativeFallbackStarted(selected)
    }
    return fallback
  }
  if (file === safeProgram || (child.pid && child.pid > 0)) {
    return child
  }
  // No operation started; Node owns closing this private failed handle and its pipes.
  child.on('error', () => {})
  const fallback = launch(safeProgram)
  if (fallback.pid && fallback.pid > 0) {
    nativeExecutableResolver.nativeFallbackStarted(selected)
  }
  return fallback
}

function noChildSyncFailure(result: unknown): boolean {
  if (result === null || typeof result !== 'object') {
    return false
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Every read is compared with an exact value or passed to the unknown-value error guard.
  const value = result as {
    pid?: number
    status?: number | null
    signal?: unknown
    error?: unknown
  }
  return (
    value.pid === 0 &&
    value.status === null &&
    value.signal === null &&
    spawnFailure(value.error ?? result)
  )
}

function logicalError(error: unknown, file: string, program: string): void {
  if (!(error instanceof Error) || file === program) {
    return
  }
  for (const prefix of ['Command failed: ', 'spawnSync ', 'spawn ']) {
    if (error.message.startsWith(`${prefix}${file}`)) {
      error.message = `${prefix}${program}${error.message.slice(prefix.length + file.length)}`
      break
    }
  }
}

function runNativeSync<T>(
  source: string,
  { program, args, options }: Launch<SpawnSyncOptions>,
  run: (file: string, args: string[], options: SpawnSyncOptions) => T,
  started: (result: T) => boolean,
  observe?: AttemptObserver
): T {
  let startedAt = performance.now()
  // A shell owns lookup of its command line; qualifying it would corrupt the command.
  const safeProgram = options.shell ? program : resolveWindowsPathExecutable(program, options.env)
  const deadline = options.timeout && options.timeout > 0 ? startedAt + options.timeout : null
  const selected = eligible(options)
    ? nativeExecutableResolver.resolve(safeProgram, options.env)
    : { program: safeProgram, file: safeProgram }
  const file = nativeExecutableResolver.file(selected, options.env)
  const launch = (binary: string): T => {
    const boundary = syncSpawnBoundary
    const start = boundary?.enter(source, options.shell ? '<shell>' : binary)
    try {
      return run(binary, [...args], {
        ...options,
        ...(binary !== safeProgram ? { argv0: options.argv0 || safeProgram } : {}),
        ...(deadline ? { timeout: Math.max(1, Math.ceil(deadline - performance.now())) } : {})
      })
    } catch (error) {
      logicalError(error, binary, program)
      throw error
    } finally {
      if (start !== undefined) {
        boundary?.exit(start, source, options.shell ? '<shell>' : binary)
      }
      observe?.(binary, args, performance.now() - startedAt)
      startedAt = performance.now()
    }
  }
  let result: T
  try {
    result = launch(file)
  } catch (error) {
    if (
      file === safeProgram ||
      !noChildSyncFailure(error) ||
      (deadline && performance.now() >= deadline)
    ) {
      throw error
    }
    try {
      const fallback = launch(safeProgram)
      if (started(fallback)) {
        nativeExecutableResolver.nativeFallbackStarted(selected)
      }
      return fallback
    } catch (fallbackError) {
      if (
        fallbackError &&
        typeof fallbackError === 'object' &&
        'pid' in fallbackError &&
        typeof fallbackError.pid === 'number' &&
        fallbackError.pid > 0
      ) {
        nativeExecutableResolver.nativeFallbackStarted(selected)
      }
      throw fallbackError
    }
  }
  if (
    file !== safeProgram &&
    noChildSyncFailure(result) &&
    (!deadline || performance.now() < deadline)
  ) {
    result = launch(safeProgram)
    if (started(result)) {
      nativeExecutableResolver.nativeFallbackStarted(selected)
    }
  }
  if (result && typeof result === 'object' && 'error' in result) {
    logicalError(result.error, file, program)
  }
  return result
}

export function spawnNativeProcessSync(
  program: string,
  args: readonly string[],
  options: SpawnSyncOptions,
  observe?: AttemptObserver
): SpawnSyncReturns<Buffer> {
  return runNativeSync(
    'child_process.spawnSync',
    inFolderAccount(program, args, options),
    (file, own, opts) => spawnSync(file, own, { ...opts, encoding: null }),
    (result) => result.pid > 0,
    observe
  )
}

export function execNativeFileSync(
  program: string,
  args: readonly string[],
  options: ExecFileSyncOptions,
  observe?: AttemptObserver
): string | Buffer {
  return runNativeSync(
    'child_process.execFileSync',
    inFolderAccount(program, args, options),
    (file, own, opts) => execFileSync(file, own, opts),
    () => true,
    observe
  )
}
