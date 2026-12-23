// Orca Team: the files of one Codex conversation. Rewinding a chat starts another file of the same thread,
// and a thread forked from another reads the first part of its history from that one's file.
import { lstat } from 'node:fs/promises'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { readRolloutHeader } from '../../codex/history/cleanup/codex-rollout-history-base-header'
import {
  preferPlainRolloutTwin,
  rolloutTwinPath
} from '../../codex/history/rollouts/codex-rollout-compressed-twin'
import { parseCodexRolloutThreadId } from '../../codex/history/rollouts/codex-rollout-thread-id'
import { listCodexSessionRolloutFilesIncrementally } from '../../codex/history/rollouts/codex-session-file-listing'

type Rollout = { path: string; threadId: string; id: string }
type Found = Rollout & { owner: number; base: string | null }
export type CodexFile = Pick<Found, 'path' | 'owner'>

export type CodexFileRules = {
  isOwn: (file: CodexFile) => boolean
  /** Whether `reader` may bring this one along by saying that it was forked from it. */
  isParent: (file: CodexFile, reader: CodexFile) => boolean
  /** Whether a conversation held in this folder is one of the chat's project. */
  isHere: (folder: string) => Promise<boolean>
  /** Whether the account that starts has the file. */
  isThere: (file: CodexFile) => boolean
}

/** `own` are the thread's files, oldest first; `parents` those it reads from that still have to be copied,
 *  the farthest first. Only files these rules allow count, whatever another file says. */
export async function codexChatFiles(
  sessions: string,
  threadId: string,
  rules: CodexFileRules
): Promise<{ own: CodexFile[]; parents: CodexFile[] }> {
  const rollouts = await listRollouts(sessions)
  const thread = threadId.toLowerCase()
  const { here: own, elsewhere } = await belonging(
    rollouts.filter((rollout) => rollout.threadId === thread),
    rules.isOwn,
    rules.isHere
  )
  const left = elsewhere.find((file) => !rules.isThere(file))
  if (own.length === 0 && left) {
    throw new Error(`${left.path} was held in a folder that is not known to be of this project`)
  }
  const seen = new Set(own.map(({ id }) => id))
  const parents: Found[] = []
  // The loop also visits the parents it adds: a parent may be a fork itself.
  const readers = [...own]
  for (const reader of readers) {
    const { base } = reader
    if (!base || seen.has(base)) {
      continue
    }
    const { here: found } = await belonging(
      rollouts.filter(({ id }) => id === base),
      (file) => rules.isParent(file, reader),
      rules.isHere
    )
    if (found.length > 0) {
      seen.add(base)
      parents.unshift(...found)
      readers.push(...found)
    } else if (!rules.isThere(reader)) {
      // Codex can't read a fork without it, and nobody would know why.
      throw new Error(`${reader.path} begins in ${base}, which is missing or not this chat's`)
    }
  }
  return { own, parents: parents.filter((file) => !rules.isThere(file)) }
}

async function listRollouts(sessions: string): Promise<Rollout[]> {
  const rollouts: Rollout[] = []
  const files = listCodexSessionRolloutFilesIncrementally(
    sessions,
    { batchSize: 512, yieldMs: 0 },
    (_folder, error) => {
      // A part that can't be seen must not be left out without a word.
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
  )
  for await (const path of files) {
    const named = parseCodexRolloutThreadId(path)
    if (named) {
      const id = named.segmentId.split('_').at(-1) ?? named.threadId
      rollouts.push({ path, threadId: named.threadId, id })
    }
  }
  return rollouts.toSorted((a, b) => (a.path < b.path ? -1 : 1))
}

async function belonging(
  rollouts: readonly Rollout[],
  isAllowed: (file: CodexFile) => boolean,
  isHere: CodexFileRules['isHere']
): Promise<{ here: Found[]; elsewhere: Found[] }> {
  const allowed: (Rollout & { owner: number })[] = []
  for (const rollout of rollouts) {
    const file = { ...rollout, owner: (await lstat(rollout.path)).uid }
    if (isAllowed(file)) {
      allowed.push(file)
    }
  }
  const here: Found[] = []
  const elsewhere: Found[] = []
  for (const rollout of allowed) {
    // Codex may keep one rollout plain and compressed; only the newer one is whole.
    const twin = rolloutTwinPath(rollout.path)
    if (
      allowed.some(({ path }) => path === twin) &&
      (await preferPlainRolloutTwin(rollout.path)) !== rollout.path
    ) {
      continue
    }
    const header = await readRolloutHeader(rollout.path)
    if (header.kind === 'error') {
      throw new Error(`${rollout.path} can't be read`)
    }
    if (header.kind === 'settled') {
      const isOfProject = !!header.cwd && (await isHere(header.cwd))
      const files = isOfProject ? here : elsewhere
      files.push({ ...rollout, base: header.base })
    }
  }
  return { here, elsewhere }
}
