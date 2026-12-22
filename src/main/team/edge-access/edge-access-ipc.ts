import { ipcMain } from 'electron'
import type { EdgeAccessSave } from '../../../shared/team/edge-access-api'
import { EdgeAccessStore } from './edge-access-store'

/** Resolves once saved tokens are loaded, so the first connection already carries them. */
export async function registerEdgeAccess(userDataPath: string): Promise<void> {
  const store = EdgeAccessStore.in(userDataPath)
  const loaded = store.load()
  const handle = <T>(channel: string, run: (argument: T) => Promise<unknown>): void => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (_event, argument: T) => {
      await loaded
      return run(argument)
    })
  }
  handle<string>('teamEdgeAccess:read', (endpoint) => store.read(endpoint))
  handle<EdgeAccessSave>('teamEdgeAccess:save', (token) => store.save(token))
  handle<string>('teamEdgeAccess:remove', (endpoint) => store.remove(endpoint))
  await loaded
}
