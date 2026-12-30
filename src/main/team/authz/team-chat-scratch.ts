// Orca Team: the folder where a chat's agent puts pages and images. Calls name it by its path, not by a
// project, so the chat it belongs to decides who may open it.
import { basename, join, relative, sep } from 'node:path'
import { realPath } from '@orca/process-host/folder-accounts'
import {
  isNativeChatScratchFolderName,
  nativeChatScratchFolderFor,
  nativeChatScratchFolderName,
  nativeChatScratchRootFor
} from '../../native-chat/conversation-files/native-chat-scratch-folder'
import { candidatePaths } from '../../native-chat/conversation-files/native-chat-visual-image-read'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import type { RuntimeParts } from '../../runtime/parts/runtime-part-list'

type RecordStore = Awaited<ReturnType<RuntimeParts['host']['openAgentSessionRecordStore']>>
type Chats = Pick<RecordStore, 'getConversation' | 'listConversations'>

/** The chat folder a workspace selector names. Only the spelling Orca's file calls accept counts. */
export function scratchFolderNamed(selector: string): string | null {
  if (!selector.startsWith('path:')) {
    return null
  }
  const folder = selector.slice('path:'.length)
  const name = basename(folder)
  return isNativeChatScratchFolderName(name) &&
    folder === join(nativeChatScratchRootFor(getProfileUserDataPath()), name)
    ? folder
    : null
}

/** The chat folder that a file, already followed through links, lies in. */
export function scratchFolderAround(path: string): string | null {
  const root = realPath(nativeChatScratchRootFor(getProfileUserDataPath()))
  const [name = ''] = relative(root, path).split(sep)
  return isNativeChatScratchFolderName(name) ? join(root, name) : null
}

/** Folder name to chat id. The name is made from the id, so a pair never changes. */
const chatOfName = new Map<string, string>()

/** The chat a scratch folder belongs to; undefined once the chat is deleted. */
export function chatOfScratchFolder(folder: string, chats: Chats): string | undefined {
  const name = basename(folder)
  if (!chatOfName.has(name)) {
    for (const { sessionId } of chats.listConversations()) {
      chatOfName.set(nativeChatScratchFolderName(sessionId), sessionId)
    }
  }
  const chat = chatOfName.get(name)
  return chat !== undefined && chats.getConversation(chat) ? chat : undefined
}

/** Every file that an image named by a chat's page may turn out to be. A relative one is looked for in the
 *  chat's own folder, then in those of the chats it was forked from. */
export function visualImagePaths(
  params: { sessionId?: unknown; scratchFolder?: unknown; src?: unknown },
  chats: Pick<Chats, 'getConversation'>
): string[] {
  const { sessionId, scratchFolder, src } = params
  if (typeof src !== 'string') {
    return []
  }
  const named = typeof scratchFolder === 'string' ? scratchFolderNamed(scratchFolder) : null
  const folders = new Set(named ? [named] : [])
  let chat = typeof sessionId === 'string' ? sessionId : undefined
  while (chat) {
    const folder = nativeChatScratchFolderFor(getProfileUserDataPath(), chat)
    if (folders.has(folder)) {
      break
    }
    folders.add(folder)
    chat = chats.getConversation(chat)?.forkedFrom?.sessionId
  }
  return [...folders].flatMap((folder) => candidatePaths(folder, src))
}
