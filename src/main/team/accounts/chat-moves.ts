// Orca Team: remembers which account each chat's conversation was last given to. Until the first time, it
// may still be in the home of whoever started the chat. Later that home no longer counts: a chat's agent
// could otherwise name another of that person's conversations and be given it.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'
import { replaceFile } from './kept-folders'

/** Whose files count as a chat's own, by the account that owns them on disk. */
export type ChatOwners = {
  /** The one the chat's agent runs under now. */
  account: number
  /** The one it had before, or its starter's as long as nothing was moved. */
  earlier: readonly number[]
}

type Moves = {
  /** The account each chat's conversation was last given to. */
  chats: Record<string, number>
  /** By account: conversations it has a copy of, while the conversation itself stayed someone else's. */
  lent: Record<string, string[]>
}

export class ChatMoves {
  private known: Promise<Moves> | null = null
  private saving: Promise<void> = Promise.resolve()

  constructor(
    private readonly file: string,
    private readonly starterAccounts: (sessionId: string) => readonly number[],
    private readonly projectFolders: () => Promise<readonly { path: string; account: number }[]>
  ) {}

  async allowedOwners(sessionId: string, account: number): Promise<ChatOwners> {
    const last = (await this.load()).chats[sessionId]
    return {
      account,
      earlier: last === undefined ? this.starterAccounts(sessionId) : [last]
    }
  }

  /** The conversations these accounts were lent, relative to a home. */
  async lentTo(accounts: readonly number[]): Promise<Set<string>> {
    const { lent } = await this.load()
    return new Set(accounts.flatMap((account) => lent[account] ?? []))
  }

  /** Whether both folders are of one project: a worktree, or a folder below one, has its project's account. */
  async isSameProject(one: string, other: string): Promise<boolean> {
    const folders = await this.projectFolders()
    const accountOf = (path: string): number | undefined =>
      folders
        .filter((folder) => isPathInsideOrEqual(folder.path, resolve(path)))
        .toSorted((a, b) => b.path.length - a.path.length)[0]?.account
    const account = accountOf(one)
    return account !== undefined && account === accountOf(other)
  }

  /** Everything the chat had is in the home of `account` now, `lent` as copies of what stayed elsewhere. */
  async noteMoved(sessionId: string, account: number, lent: readonly string[]): Promise<void> {
    const saved = this.saving.then(async () => {
      const known = await this.load()
      const had = known.lent[account] ?? []
      const added = lent.filter((file) => !had.includes(file))
      if (known.chats[sessionId] === account && added.length === 0) {
        return
      }
      const next: Moves = {
        chats: { ...known.chats, [sessionId]: account },
        lent: added.length > 0 ? { ...known.lent, [account]: [...had, ...added] } : known.lent
      }
      await replaceFile(this.file, JSON.stringify(next))
      this.known = Promise.resolve(next)
    })
    this.saving = saved.catch(() => undefined)
    await saved
  }

  /** Throws for a damaged file: taking it for an empty one would let every starter's home count again. */
  private load(): Promise<Moves> {
    this.known ??= readMoves(this.file).catch((error: unknown) => {
      this.known = null
      throw error
    })
    return this.known
  }
}

async function readMoves(file: string): Promise<Moves> {
  const text = await readFile(file, 'utf8').catch((error: unknown) => {
    if (isENOENT(error)) {
      return null
    }
    throw error
  })
  if (text === null) {
    return { chats: {}, lent: {} }
  }
  const moves = parsed(text)
  if (!isMoves(moves)) {
    throw new Error(
      `${file} is damaged, so no chat can start. Restore it from a backup. Without the file, each chat's conversation is looked for once more in the home of whoever started the chat.`
    )
  }
  return moves
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isMoves = (value: unknown): value is Moves =>
  isObject(value) &&
  'chats' in value &&
  isObject(value.chats) &&
  Object.values(value.chats).every((account) => typeof account === 'number') &&
  'lent' in value &&
  isObject(value.lent) &&
  Object.values(value.lent).every(
    (files) => Array.isArray(files) && files.every((file) => typeof file === 'string')
  )

let chatMoves: ChatMoves | null = null

/** Set once team mode knows its people. */
export function setChatMoves(next: ChatMoves | null): void {
  chatMoves = next
}

export const activeChatMoves = (): ChatMoves | null => chatMoves
