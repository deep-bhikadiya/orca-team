import { expect, it, vi } from 'vitest'
import { TeamAccounts } from './team-accounts'
import { preparePersonHome } from './team-homes'

vi.mock('./team-homes', () => ({
  openWayToHomes: async () => {},
  prepareCodexAccounts: async () => {},
  preparePersonHome: vi.fn(async () => ({ isNew: false }))
}))
vi.mock('./transcript-mirror', () => ({
  adoptServerTranscripts: async () => {},
  mirrorTranscripts: async () => {}
}))
vi.mock('./shared-sign-ins', () => ({ shareSignIns: async () => {} }))
vi.mock('./server-tools', () => ({ publishServerTools: async () => {} }))
vi.mock('./folder-account-list', () => ({
  listedFolderAccounts: async () => [],
  writeFolderAccounts: async () => {}
}))
vi.mock('./kept-folders', () => ({
  KeptFolders: class {
    load = async () => []
    keep = async () => {}
  }
}))
vi.mock('./added-accounts', () => ({
  AddedAccounts: class {
    share = async () => {}
    codexIds = () => []
  }
}))

it("sets up a new person's home once when updates overlap", async () => {
  const accounts = new TeamAccounts({
    store: {
      ensureUserAccounts: async () => [{ userId: 'u1', uid: 20_001 }],
      ensureProjectAccount: async () => 30_001
    },
    directory: {
      activeUserIdsFor: () => ['u1'],
      owner: () => undefined,
      user: () => ({
        id: 'u1',
        role: 'owner',
        status: 'active',
        displayName: 'Mia',
        email: 'mia@example.com',
        gitName: null,
        gitEmail: null
      })
    },
    projectFolders: async () => [],
    userDataPath: '/nowhere',
    onStopped: () => {}
  })
  await Promise.all([accounts.sync(), accounts.sync()])
  expect(preparePersonHome).toHaveBeenCalledTimes(1)
  expect(accounts.accountOf('u1')).toBe(20_001)
})
