// Orca Team: the list that has every program Orca starts in a project run under the project's account.
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { folderAccountsFile, type FolderAccounts } from '@orca/process-host/folder-accounts'
import { ORCA_AS, personHome, personTmp } from './account-launch'

export type FolderAccount = { path: string; account: number }

/** Written before a folder opens to anyone, so Orca never works there with its own rights. */
export async function writeFolderAccounts(
  userDataPath: string,
  folders: readonly FolderAccount[]
): Promise<void> {
  const file = folderAccountsFile({ ...process.env, ORCA_USER_DATA_PATH: userDataPath })
  if (!file) {
    return
  }
  const list: FolderAccounts = {
    helper: ORCA_AS,
    folders: folders.map(({ path, account }) => {
      const home = personHome(account)
      const name = `p${account}`
      return {
        path,
        account,
        env: { HOME: home, USER: name, LOGNAME: name, TMPDIR: personTmp(account) },
        replacedEnv: {
          CLAUDE_CONFIG_DIR: join(home, '.claude'),
          ORCA_CLAUDE_CONFIG_DIR: join(home, '.claude'),
          CODEX_HOME: join(home, '.codex')
        }
      }
    })
  }
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  await writeFile(`${file}.new`, JSON.stringify(list), { mode: 0o600 })
  await rename(`${file}.new`, file)
}
