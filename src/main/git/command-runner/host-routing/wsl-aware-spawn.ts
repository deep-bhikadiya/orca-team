import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { inFolderAccount } from '@orca/process-host/native-process-spawn'
import { recordSubprocessSpawn } from '../../../diagnostics/main-thread-churn-probe'
import {
  commandLineLength,
  MAX_COMMAND_LINE_CHARS,
  WindowsCommandLineBudgetError
} from '../../../../shared/shell/launch/windows-command-line-budget'
import { resolveCommand, withWslPreparation } from './wsl-command-resolution'

export function wslAwareSpawn(
  command: string,
  args: string[],
  options: SpawnOptions & {
    cwd?: string
    wslDistro?: string
    literalArgIndices?: readonly number[]
    useWslLoginShell?: boolean
    wslShellCommand?: string
    cwdFailureExitCode?: number
    preparation?: { script: string; args: string[] }
  }
): ChildProcess {
  const {
    wslDistro,
    useWslLoginShell,
    literalArgIndices,
    wslShellCommand,
    cwdFailureExitCode,
    preparation,
    ...spawnOptions
  } = options
  let resolved = resolveCommand(command, args, options.cwd, wslDistro, {
    useWslLoginShell,
    literalArgIndices,
    wslShellCommand,
    env: options.env,
    ...(cwdFailureExitCode === undefined ? {} : { cwdFailureExitCode })
  })
  if (preparation && resolved.wsl) {
    resolved = withWslPreparation(resolved, preparation)
    if (commandLineLength([resolved.binary, ...resolved.args]) > MAX_COMMAND_LINE_CHARS) {
      throw new WindowsCommandLineBudgetError()
    }
  }
  const spawnStartedAt = performance.now()
  // Orca Team: only on Linux, and only in a folder with an account of its own, is this another launch.
  const own = inFolderAccount(resolved.binary, resolved.args, {
    ...spawnOptions,
    windowsHide: true,
    cwd: resolved.cwd
  })
  const child = spawn(own.program, own.args, own.options)
  recordSubprocessSpawn(resolved.binary, resolved.args, performance.now() - spawnStartedAt)
  return child
}
