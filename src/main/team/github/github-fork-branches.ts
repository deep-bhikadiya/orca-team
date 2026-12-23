// Orca Team: GitHub reads `owner:branch` and `owner:name:branch` as a branch of another repository that was
// forked from the same one, also a private one of the person whose account is used.
import { isRepositoryName } from './github-repository'
import { WHERE, type Refusal } from './go-between-rules'

/** Refuses a branch of a repository that the project isn't linked to. A branch's own name has no colon. */
export async function checkBranches(
  branches: readonly string[],
  repository: string,
  linkFor: (name: string) => Promise<unknown>
): Promise<Refusal | undefined> {
  const [, ownName = ''] = repository.split('/')
  for (const branch of branches) {
    const [owner = '', ...rest] = branch.split(':')
    // Without a name GitHub looks for the owner's fork, whatever it is called. Forks mostly keep their name.
    const name = `${owner}/${rest.length === 2 ? rest[0] : ownName}`
    const isOwn = rest.length === 0 || name.toLowerCase() === repository.toLowerCase()
    if (!isOwn && (rest.length > 2 || !isRepositoryName(name) || !(await linkFor(name)))) {
      return {
        refuse: `"${branch}" is a branch of a repository that is not linked to this project. Link that one under ${WHERE}, or name a branch of ${repository}.`
      }
    }
  }
  return undefined
}
