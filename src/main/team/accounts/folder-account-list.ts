// Orca Team: the list that has every program Orca starts in a project run under the project's account.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { folderAccountsFile, type FolderAccounts } from '@orca/process-host/folder-accounts'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'
import { ORCA_AS, personHome, personTmp } from './account-launch'
import { gitView } from './own-view'
import { areOwnViewsOn, type OwnViews } from './own-view-launch'
import { replaceFile } from './kept-folders'

export type FolderAccount = { path: string; account: number }

const listFile = (userDataPath: string): string | null =>
  folderAccountsFile({ ...process.env, ORCA_USER_DATA_PATH: userDataPath })

/** The folders on the list now. Throws when there is a list that can't be read. */
export async function listedFolderAccounts(userDataPath: string): Promise<FolderAccount[]> {
  const file = listFile(userDataPath)
  if (!file) {
    return []
  }
  const text = await readFile(file, 'utf8').catch((error: unknown) => {
    if (isENOENT(error)) {
      return null
    }
    throw error
  })
  if (text === null) {
    return []
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only this server writes the file.
  const { folders } = JSON.parse(text) as FolderAccounts
  return folders.map(({ path, account }) => ({ path, account }))
}

/** Written before a folder opens to anyone, so Orca never works there with its own rights. */
export async function writeFolderAccounts(
  userDataPath: string,
  folders: readonly FolderAccount[],
  /** What the programs of an account get besides, by account. */
  extraEnv: ReadonlyMap<number, Record<string, string>> = new Map(),
  views?: OwnViews
): Promise<void> {
  const file = listFile(userDataPath)
  if (!file) {
    return
  }
  const list: FolderAccounts = {
    helper: ORCA_AS,
    ...(views ? { views } : {}),
    folders: folders.map(({ path, account }) => {
      const home = personHome(account)
      const name = `p${account}`
      return {
        path,
        account,
        ...(areOwnViewsOn() ? { view: gitView(account) } : {}),
        env: {
          HOME: home,
          USER: name,
          LOGNAME: name,
          TMPDIR: personTmp(account),
          ...extraEnv.get(account)
        },
        replacedEnv: {
          CLAUDE_CONFIG_DIR: join(home, '.claude'),
          ORCA_CLAUDE_CONFIG_DIR: join(home, '.claude'),
          CODEX_HOME: join(home, '.codex')
        }
      }
    })
  }
  await replaceFile(file, JSON.stringify(list))
}
