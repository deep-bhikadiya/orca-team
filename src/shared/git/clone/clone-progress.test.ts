import { expect, it } from 'vitest'
import { parseCloneProgress } from './clone-progress'

it("reads the last step of Git's progress, with size and speed while it downloads", () => {
  expect(
    parseCloneProgress(
      'remote: Counting objects:  50% (1/2)\rReceiving objects:   1% (1/99)\rReceiving objects:  12% (12/99), 1.20 MiB | 140.00 KiB/s\r'
    )
  ).toEqual({ phase: 'Receiving objects', percent: 12, transfer: '1.20 MiB | 140.00 KiB/s' })
  expect(parseCloneProgress('Resolving deltas: 100% (9/9), done.\n')).toEqual({
    phase: 'Resolving deltas',
    percent: 100
  })
  expect(parseCloneProgress("Cloning into 'x'...\n")).toBeNull()
})
