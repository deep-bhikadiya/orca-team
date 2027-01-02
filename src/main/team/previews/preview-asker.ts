// Orca Team: whom a preview asked for in a terminal or a chat counts for. The account at the other end of the
// connection says that, never the program. A chat's agent acts in the name of whoever wrote its last message, but
// only on what the project's chats started: any program of the project's account can name any of its chats.
import { isProjectAccount } from '../accounts/account-launch'
import type { TeamAccounts } from '../accounts/team-accounts'
import type { TeamDirectory } from '../authz/team-directory'
import type { PreviewActor } from './preview-rules'

export type PreviewAsker = { actor: PreviewActor; project: string; account: number }

export type AskerDeps = {
  directory: Pick<TeamDirectory, 'user' | 'everyone' | 'activeUserIdsFor'>
  accounts: Pick<TeamAccounts, 'accountOf' | 'accountOfProject'>
  /** The project whose open folder this is, or is in. */
  projectAround: (folder: string) => Promise<string | undefined>
  projectOfChat: (sessionId: string) => string | undefined
  isAgentRunning: (sessionId: string) => boolean
  writerOf: (sessionId: string) => string | null
}

const OUTSIDE = "Run this in the folder of one of your projects, in Orca's terminal or a chat."
const NO_CHAT =
  "Only a running chat of this project can ask for a preview from the project's account."
const NEXT = 'Someone who has this project should write the next message, then try again.'

/** `folder` and `chat` are the program's own words, so they only choose among what its account has. */
export async function previewAsker(
  account: number | undefined,
  { folder, chat }: { folder: string; chat?: string },
  deps: AskerDeps
): Promise<PreviewAsker | { refuse: string }> {
  const { accounts, directory } = deps
  if (account === undefined) {
    return { refuse: OUTSIDE }
  }
  const has = (userId: string, project: string): boolean =>
    directory.activeUserIdsFor(project).includes(userId)
  if (!isProjectAccount(account)) {
    const user = directory.everyone().find(({ id }) => accounts.accountOf(id) === account)
    const project = user && (await deps.projectAround(folder))
    return user && project !== undefined && has(user.id, project)
      ? { actor: user, project, account }
      : { refuse: OUTSIDE }
  }
  const project = chat === undefined ? undefined : deps.projectOfChat(chat)
  if (
    chat === undefined ||
    project === undefined ||
    accounts.accountOfProject(project) !== account ||
    !deps.isAgentRunning(chat)
  ) {
    return { refuse: NO_CHAT }
  }
  const user = directory.user(deps.writerOf(chat) ?? '')
  if (!user) {
    return {
      refuse: `No person wrote the last message in this chat, so the preview would be nobody's. ${NEXT}`
    }
  }
  return has(user.id, project)
    ? { actor: { id: user.id, role: user.role, isChat: true }, project, account }
    : { refuse: `${user.displayName} no longer has this project. ${NEXT}` }
}
