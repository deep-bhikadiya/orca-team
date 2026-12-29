// Whom `orca-preview` counts for. A program can say any chat and folder, but not another account.
import { expect, it } from 'vitest'
import { previewAsker, type AskerDeps } from './preview-asker'

const MIA = 20_003
const GONE = 20_009
const SHOP_CHATS = 30_001
const people: Record<string, string[]> = { shop: ['mia', 'ben'], bank: ['ben'] }
const chats: Record<string, string> = { 'shop-chat': 'shop', idle: 'shop', 'bank-chat': 'bank' }
const writers: Record<string, string | null> = { 'shop-chat': 'mia', 'bank-chat': 'ben' }

const team = ['mia', 'ben', 'sam'].map((id) => ({
  id,
  role: 'member' as const,
  status: 'active' as const,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null
}))

const deps: AskerDeps = {
  directory: {
    user: (userId) => team.find(({ id }) => id === userId),
    everyone: () => team,
    activeUserIdsFor: (project) => people[project] ?? []
  },
  accounts: {
    accountOf: (id) => (id === 'mia' ? MIA : undefined),
    projectOfAccount: (account) => (account === SHOP_CHATS ? 'shop' : undefined)
  },
  projectAround: async (folder) => /^\/work\/(\w+)/.exec(folder)?.[1],
  projectOfChat: (chat) => chats[chat],
  isAgentRunning: (chat) => chat !== 'idle',
  writerOf: (chat) => writers[chat] ?? null
}
const ask = (account: number | undefined, folder: string, chat?: string) =>
  previewAsker(account, { folder, chat }, deps)

it("counts a terminal's for its person, only in a project they have", async () => {
  expect(await ask(MIA, '/work/shop/web')).toMatchObject({ actor: { id: 'mia' }, project: 'shop' })
  // A chat's name gives a person's program nothing.
  expect(await ask(MIA, '/work/bank', 'bank-chat')).toHaveProperty('refuse')
  for (const account of [undefined, 0, 10_001, GONE]) {
    expect(await ask(account, '/work/shop'), String(account)).toHaveProperty('refuse')
  }
})

it("counts a chat's for its last writer, in the project of its account", async () => {
  // The folder it says is not what decides.
  expect(await ask(SHOP_CHATS, '/work/bank', 'shop-chat')).toMatchObject({
    actor: { id: 'mia', isChat: true },
    project: 'shop'
  })
  for (const chat of [undefined, 'none', 'idle', 'bank-chat']) {
    expect(await ask(SHOP_CHATS, '/work/shop', chat), chat).toHaveProperty('refuse')
  }
  writers['shop-chat'] = null
  expect(await ask(SHOP_CHATS, '/work/shop', 'shop-chat')).toHaveProperty('refuse')
  writers['shop-chat'] = 'sam'
  expect(await ask(SHOP_CHATS, '/work/shop', 'shop-chat')).toMatchObject({
    refuse: expect.stringContaining('sam no longer has this project')
  })
})
