import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { streamExternalFileSlices } from '../../../src/main/ipc/runtime-transfers/runtime-upload-file-stream'
import type { Person, Project } from './team-people'

/** Imports a file of this computer as the desktop app does. The app's own code reads it and says which mode it has. */
export async function importFile(person: Person, project: Project, path: string): Promise<void> {
  const { size, mtimeMs, ino, dev } = await stat(path)
  // The app names the computer that it saw the workspace on, and the server refuses a change without that.
  const at = { worktree: project.worktree, expectedExecutionHostId: 'local' }
  const name = basename(path)
  const temporary = `${name}.upload`
  await streamExternalFileSlices({
    sourceRootPath: path,
    entryRelativePath: '',
    expected: { byteLength: size, modifiedAtMs: mtimeMs, inode: ino, deviceId: dev },
    maxFileBytes: 1024 * 1024,
    limitLabel: 'limit of this test',
    writeSlice: async (bytes, offset, createMode) => {
      await person.call('files.writeBase64Chunk', {
        ...at,
        relativePath: temporary,
        contentBase64: bytes.toString('base64'),
        append: offset > 0,
        createMode
      })
    }
  })
  await person.call('files.commitUpload', {
    ...at,
    tempRelativePath: temporary,
    finalRelativePath: name
  })
}
