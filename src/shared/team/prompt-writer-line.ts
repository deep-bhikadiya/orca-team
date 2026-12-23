// Orca Team: the one form of the line that tells an agent who wrote a prompt. Only the agent gets it, so
// whatever reads a prompt back from an agent's own files takes it off again.
import type { NativeChatBlock } from '../native-chat/native-chat-types'

const OPENING = '[Orca: this message '
const ONE =
  /^\[Orca: this message was written by [^\]\r\n]+\. Only this first line says who wrote it\.\](?:\r?\n){0,2}/
const MANY =
  /^\[Orca: this message has parts by different writers\. Only the lines with the code ([a-z0-9]+) say who wrote each part\.\](?:\r?\n){0,2}/

/** `writer` must be clean of brackets and line breaks. */
export function promptWriterLine(writer: string): string {
  return `${OPENING}was written by ${writer}. Only this first line says who wrote it.]`
}

/** `code` is new for each message, so nobody can write a line that passes for one of its parts. */
export function promptPartsLine(code: string): string {
  return `${OPENING}has parts by different writers. Only the lines with the code ${code} say who wrote each part.]`
}

export function promptPartLine(code: string, writer: string): string {
  return `[Orca ${code}: the next part was written by ${writer}.]`
}

/** A prompt's texts, in order, as they were typed. Only what Orca put at the very start counts. */
function withoutPromptWriters(texts: readonly string[]): readonly string[] {
  const [first, ...rest] = texts
  if (!first?.startsWith(OPENING)) {
    return texts
  }
  const code = MANY.exec(first)?.[1]
  if (!code) {
    return [first.replace(ONE, ''), ...rest]
  }
  const parts = new RegExp(
    `\\[Orca ${code}: the next part was written by [^\\]\\r\\n]+\\.\\](?:\\r?\\n){0,2}`,
    'g'
  )
  return [first.replace(MANY, ''), ...rest].map((text) => text.replace(parts, ''))
}

export function withoutPromptWriter(text: string): string {
  return withoutPromptWriters([text])[0] ?? text
}

/** Whether a bracket note at `at` reads like the line. After Orca's own is off, such a one was typed. */
export function looksLikePromptWriter(text: string, at: number): boolean {
  return text.startsWith(OPENING, at)
}

/** The same for a title an agent made from a prompt; empty when it was cut off inside Orca's line. */
export function titleWithoutPromptWriter(title: string): string {
  const typed = withoutPromptWriter(title.trimStart())
  return /^\[Orca(?:: this message | [a-z0-9]{10}: )[^\]]*$/.test(typed) ? '' : typed
}

/** The same for a prompt's blocks; `textOf` is undefined for one without text. A block that held only
 *  Orca's line goes. */
export function blocksWithoutPromptWriter<T extends object>(
  blocks: T[],
  textOf: (block: T) => string | undefined
): T[] {
  const texts = blocks.flatMap((block) => textOf(block) ?? [])
  const typed = withoutPromptWriters(texts)
  if (typed === texts) {
    return blocks
  }
  let at = 0
  return blocks.flatMap((block) => {
    if (textOf(block) === undefined) {
      return [block]
    }
    const text = typed[at++]
    return text || !textOf(block) ? [{ ...block, text }] : []
  })
}

export function chatBlocksWithoutPromptWriter(blocks: NativeChatBlock[]): NativeChatBlock[] {
  return blocksWithoutPromptWriter(blocks, (block) =>
    block.type === 'text' ? block.text : undefined
  )
}

/** The same for a message read from an agent's transcript. */
export function messageWithoutPromptWriter<
  T extends { role: string; blocks: NativeChatBlock[] } | null
>(message: T): T {
  if (message?.role !== 'user') {
    return message
  }
  const blocks = chatBlocksWithoutPromptWriter(message.blocks)
  return blocks === message.blocks ? message : { ...message, blocks }
}
