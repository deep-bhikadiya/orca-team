// Orca Team: the github.com repositories that a project's own Git settings name.
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import { parseGitHubOwnerRepo } from '../../github/repositories/github-remote-identity-parsing'

export type ProjectRemote = {
  /** Null for a submodule. */
  remote: string | null
  address: string
  fullName: string
}

/** `origin` first, submodules in use last. None for a folder without Git. Anyone in the project can change these. */
export async function readProjectRemotes(folder: string): Promise<ProjectRemote[]> {
  const { stdout } = await gitExecFileAsync(
    [
      'config',
      '--local',
      '--null',
      '--get-regexp',
      '^(remote\\..*\\.(url|pushurl)|submodule\\..*\\.url)$'
    ],
    { cwd: folder }
  ).catch(() => ({ stdout: '' }))
  return remotesIn(stdout)
}

export function remotesIn(settings: string): ProjectRemote[] {
  const remotes = settings.split('\0').flatMap((line) => {
    const [key = '', address = ''] = line.split('\n')
    const found = parseGitHubOwnerRepo(address)
    const remote = key.startsWith('remote.')
      ? key.slice('remote.'.length, key.lastIndexOf('.'))
      : null
    return found ? [{ remote, address, fullName: `${found.owner}/${found.repo}` }] : []
  })
  const rank = ({ remote }: ProjectRemote): number =>
    remote === 'origin' ? 0 : remote === null ? 2 : 1
  return remotes.toSorted((a, b) => rank(a) - rank(b))
}
