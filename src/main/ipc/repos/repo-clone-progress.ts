import type { WebContents } from 'electron'
import { parseCloneProgress } from '../../../shared/git/clone/clone-progress'

export function emitCloneProgressFromText(
  sender: Pick<WebContents, 'isDestroyed' | 'send'>,
  text: string
): void {
  const progress = parseCloneProgress(text)
  if (progress && !sender.isDestroyed()) {
    try {
      sender.send('repos:clone-progress', progress)
    } catch {
      // A renderer can close between the liveness check and send.
    }
  }
}
