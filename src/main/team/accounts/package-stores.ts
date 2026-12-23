// Orca Team: one pnpm store for each project. pnpm refuses a `node_modules` that was made with another store,
// and would otherwise look for one in the home of whoever runs it. In the project's `.git`, no commit sees it,
// everyone in the project can use it, and its files have names only inside the project.
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  folderAccountOf,
  readFolderAccounts,
  type FolderAccounts
} from '@orca/process-host/folder-accounts'
import type { TeamProjectFolder } from './team-folder-plan'

/** pnpm 11 and later reads the first, earlier ones the second. */
const STORE_KEYS = ['pnpm_config_store_dir', 'npm_config_store_dir']

/** By account. None for a project that is not a repository. */
export async function packageStores(
  folders: readonly TeamProjectFolder[],
  accountOf: (project: string) => number | undefined
): Promise<Map<number, Record<string, string>>> {
  const stores = new Map<number, Record<string, string>>()
  for (const { project, path, own } of folders) {
    const account = accountOf(project)
    if (!own || account === undefined || stores.has(account)) {
      continue
    }
    const git = join(path, '.git')
    if ((await lstat(git).catch(() => null))?.isDirectory()) {
      const store = join(git, 'orca-pnpm-store')
      // npm warns of a setting it doesn't know each time it runs, so only pnpm's projects get that one.
      const usesPnpm = await Promise.any(
        ['pnpm-lock.yaml', 'pnpm-workspace.yaml'].map((name) => lstat(join(path, name)))
      ).then(
        () => true,
        () => false
      )
      const keys = usesPnpm ? STORE_KEYS : STORE_KEYS.slice(0, 1)
      stores.set(account, Object.fromEntries(keys.map((key) => [key, store])))
    }
  }
  return stores
}

/** For a program that starts in a project under a person's account. */
export function folderPackageStore(cwd: string | undefined): Record<string, string> {
  const accounts = readFolderAccounts()
  return storeOf(cwd && accounts ? folderAccountOf(cwd, accounts) : undefined)
}

/** For one that runs under the project's own. */
export function accountPackageStore(account: number): Record<string, string> {
  return storeOf(readFolderAccounts()?.folders.find((folder) => folder.account === account))
}

function storeOf(folder: FolderAccounts['folders'][number] | undefined): Record<string, string> {
  return Object.fromEntries(
    STORE_KEYS.flatMap((key) => {
      const store = folder?.env[key]
      return store ? [[key, store]] : []
    })
  )
}
