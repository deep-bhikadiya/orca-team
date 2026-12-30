import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { collectModuleSpecifiers } from '../static-analysis/module-requests/static-module-specifiers.mjs'
import { isTestOnlySourcePath } from '../static-analysis/process-boundaries/test-only-source-path.mjs'

const ROOT = resolve(import.meta.dirname, '../../..')
const FOLDERS = ['src/main', 'src/shared', 'src/packages/process-host/src']

// With separate accounts, what people and projects run must start under their own Linux account. Most of
// Orca starts programs through @orca/process-host, which sees to that. These files start them in another
// way. The list is written by hand on purpose: a new file fails the test until somebody has decided.
const DECIDED = {
  // It asks the team code for the account: inFolderAccount, launchAsPerson or spawnInShell.
  'under an account': {
    'src/main/daemon/pty-subprocess/native-pty-spawn.ts': 'terminals',
    'src/main/git/command-runner/git-stream-child-spawn.ts': 'Git',
    'src/main/git/command-runner/host-routing/wsl-aware-spawn.ts': 'text search and file lists',
    'src/main/git/command-runner/process-capture/exec-file-capture.ts': 'Git and gh',
    'src/main/providers/local-pty/local-pty-executable-spawn.ts':
      'the terminals of local-pty-runtime-spawn.ts',
    'src/main/providers/local-pty/local-pty-runtime-spawn.ts':
      'terminals while the terminal service is out',
    'src/main/pty/rust-pty-host/node-pty-fallback.ts':
      'gets its launch from its callers, listed here',
    'src/main/pty/rust-pty-host/pty-backend.ts': 'gets its launch from its callers, listed here',
    'src/packages/process-host/src/fork-process.ts': 'its callers are listed here',
    'src/packages/process-host/src/native-process-spawn.ts': 'the shared way to start programs'
  },
  // Orca's own helpers and system tools. They run nothing that a person or a project wrote.
  "the server's own program": {
    'src/main/agent-hooks/installation/locking/managed-hook-owner-identity.ts':
      'asks about processes',
    'src/main/ai-vault/scan-service/session-scanner-service-spawn.ts': "Orca's history reader",
    'src/main/bots/bot-tools-sign-in.ts': "opens the sign-in page of a bot's tool",
    'src/main/browser/agent-browser/helper-process/agent-browser-helper-process.ts':
      "Orca's browser",
    'src/main/codex-accounts/service.ts': "the team's shared Codex sign-in",
    'src/main/computer/desktop-script/desktop-script-provider-bridge.ts': "Orca's screen helper",
    'src/main/computer/sidecar-transport/computer-sidecar-launch.ts': "Orca's screen helper",
    'src/main/daemon/endpoint/identity/daemon-process-identity-query.ts': 'asks about processes',
    'src/main/daemon/endpoint/identity/daemon-process-inspection.ts': 'asks about processes',
    'src/main/daemon/launch/daemon-launched-child-spawn.ts': "Orca's terminal service",
    'src/main/daemon/pty-subprocess/spawn-preflight.ts': 'tries whether terminals can start',
    'src/main/emulator/android/android-avd-boot.ts': 'the Android emulator',
    'src/main/ipc/filesystem/watcher-process/child-lifecycle/parcel-watcher-child-launch.ts':
      "Orca's file watcher",
    'src/main/ipc/preflight/preflight-command-exec.ts': 'asks which tools are installed',
    'src/main/orcad/launcher.cjs': 'the server itself, on the runtime it came with',
    'src/main/plugins/workers/parent-process/plugin-host-process.ts':
      "the server's plugins, which only the owner and admins install",
    'src/main/ports/port-scan-command-execution.ts': 'asks which ports are open',
    'src/main/providers/working-directory/process-cwd.ts': 'asks about processes',
    'src/main/pty/process-retirement/pty-descendant-fresh-table.ts': 'asks about processes',
    'src/main/rate-limits/providers/gemini/gemini-cli-oauth-extractor.ts': 'looks for Gemini',
    'src/main/speech/stt-worker-forked-process.ts': "Orca's dictation",
    'src/main/speech/stt-worker-utility-process.ts': "Orca's dictation",
    'src/main/startup/linux-display/ensure-virtual-display.ts': "the browser's screen",
    'src/main/utility-worker-host/utility-worker-host-process.ts': "Orca's own workers",
    'src/main/worker-thread-child-process/child-process-helper-transport.ts':
      "Orca's starter, which starts everything through @orca/process-host",
    'src/packages/process-host/src/process-tree-termination.ts': 'asks about processes',
    'src/shared/process-observation/tables/process-table-ps-capture.ts': 'asks about processes',
    'src/shared/terminal/pty/native-process/pty-slave-line-discipline-echo.ts':
      'asks about a terminal',
    'src/shared/terminal/pty/native-process/shell-process-readiness.ts': 'asks about processes'
  },
  'only to reach another computer over SSH': {
    'src/main/ipc/ssh/plain-ssh-terminal-handlers.ts': 'desktop windows only',
    'src/main/plugins/catalog/plugin-private-marketplace-ssh-shim.cjs': "the server's plugins",
    'src/main/ssh/plain-ssh-terminal/plain-ssh-terminal-sessions.ts': 'desktop windows only',
    'src/main/ssh/system-transport/file-transfer/system-ssh-file-transfer.ts': 'files',
    'src/main/ssh/system-transport/forwarding/system-ssh-dynamic-forward-process.ts': 'ports',
    'src/main/ssh/system-transport/ssh-proxy-command.ts': 'connections',
    'src/main/ssh/system-transport/system-ssh-command.ts': 'connections'
  },
  'never on a Linux server': {
    'src/main/backend-desktop/backend-supervisor-child.ts': 'desktop app',
    'src/main/computer/macos-native/macos-native-provider-transport.ts': 'macOS',
    'src/main/computer/macos-permissions/macos-computer-use-permissions.ts': 'macOS',
    'src/main/daemon/pty-subprocess/windows-conpty-warmup.ts': 'Windows',
    'src/main/emulator/serve-sim-helper-processes.ts': 'macOS',
    'src/main/emulator/serve-sim-runtime-materializer.ts': 'macOS',
    'src/main/emulator/simctl-simulator-devices.ts': 'macOS',
    'src/main/emulator/simulator-app-visibility.ts': 'macOS',
    'src/main/external-editors/external-editor-launch.ts': 'desktop app',
    'src/main/git/command-runner/host-routing/wsl-git-read-environment.ts': 'Windows',
    'src/main/git/command-runner/process-capture/spawn-command-capture.ts': 'Windows',
    'src/main/git/command-runner/process-capture/spawned-command-tree-kill.ts': 'Windows',
    'src/main/ipc/developer-permissions/developer-permissions.ts': 'macOS',
    'src/main/ipc/developer-permissions/local-network-connection-test.ts': 'macOS',
    'src/main/ipc/keyboard/macos-keyboard-input-source.ts': 'macOS',
    'src/main/ipc/keyboard/macos-keyboard-layout-snapshot.ts': 'macOS',
    'src/main/ipc/notifications/notification-authorization-status.ts': 'macOS',
    'src/main/ipc/worktrees/linked-paths/worktree-apfs-clone.ts': 'macOS',
    'src/main/local-builds/local-build-candidate.ts': 'desktop app',
    'src/main/macos-keychain/generic-password.ts': 'macOS',
    'src/main/macos-permissions/macos-tcc-prompt-watch.ts': 'macOS',
    'src/main/native-chat/transcript-filesystem/process/wsl-transcript-fs-process-spawn.ts':
      'Windows',
    'src/main/network/macos-system-resolver-health.ts': 'macOS',
    'src/main/network/macos-tailscale-dns-diagnostic.ts': 'macOS',
    'src/main/power/macos-system-sleep-assertion.ts': 'macOS',
    'src/main/providers/foreground/windows/console-attached-processes.ts': 'Windows',
    'src/main/pty/process-retirement/windows-process-tree-kill.ts': 'Windows',
    'src/main/runtime/rpc/server/pairing/network/windows-default-route-interfaces.ts': 'Windows',
    'src/main/runtime/rpc/server/pairing/network/windows-mobile-firewall.ts': 'Windows',
    'src/main/window/desktop-integration/app-icon.ts': 'desktop app',
    'src/main/wsl/discovery/wsl-console-running-distros.ts': 'Windows',
    'src/packages/process-host/src/windows-tree-kill.ts': 'Windows',
    'src/shared/remote-runtime/ephemeral-vm-recipes/ephemeral-vm-recipe-process.ts': 'desktop app',
    'src/shared/shell/testing/fish-binary-requirement.ts': 'tests'
  }
}

const STARTING_MODULE = /^(?:node:)?child_process$|^node-pty(?:\/lib\/\w+Terminal\.js)?$/
const STARTING_CALL =
  /\bspawnUnifiedPty\(|\bspawnPtyExecutable\(|\.spawnPty\(|\bforkProcess\(|\butilityProcess\.fork\(|\bBun\.spawn/
const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm

function startsPrograms(file) {
  const text = readFileSync(join(ROOT, file), 'utf8')
  return (
    STARTING_CALL.test(text.replace(COMMENTS, '')) ||
    (/child_process|node-pty/.test(text) &&
      collectModuleSpecifiers(file, text, { runtimeOnly: true }).some((name) =>
        STARTING_MODULE.test(name)
      ))
  )
}

it('has a decision about the Linux account for every file that starts programs its own way', () => {
  const words =
    'child_process|node-pty|[sS]pawnUnifiedPty|spawnPty|forkProcess|utilityProcess|Bun.spawn'
  const mentions = execFileSync('git', ['grep', '--untracked', '-lE', words, '--', ...FOLDERS], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024
  })
    .trim()
    .split('\n')
  const found = mentions.filter(
    (file) => /\.[cm]?[jt]sx?$/.test(file) && !isTestOnlySourcePath(file) && startsPrograms(file)
  )
  // Upstream often only moves a file. That is no new decision, as long as there is no doubt which file it is.
  const decided = Object.values(DECIDED)
    .flatMap((files) => Object.keys(files))
    .map((file) => {
      const namesakes = found.filter((other) => basename(other) === basename(file))
      return existsSync(join(ROOT, file)) || namesakes.length !== 1 ? file : namesakes[0]
    })
  expect(
    found.filter((file) => !decided.includes(file)),
    'New files start programs their own way. If a person or a project decides what runs, start it through @orca/process-host in its folder, or through launchAsPerson. Then add the file to DECIDED.'
  ).toEqual([])
  expect(
    decided.filter((file) => !found.includes(file)),
    'These no longer start programs their own way, or are gone. Look where their work went, and take them out of DECIDED.'
  ).toEqual([])
}, 120_000)
