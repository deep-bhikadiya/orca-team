import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as AccountLaunch from './account-launch'
import { openChatFolder } from './chat-folder'

const ran = vi.hoisted(() => ({ commands: Array.of<string>(), rules: '', isBroken: false }))
vi.mock('node:fs/promises', () => ({ mkdir: async () => undefined }))
vi.mock('./account-launch', async (original) => ({
  ...(await original<typeof AccountLaunch>()),
  areTeamAccountsEnabled: () => true
}))
vi.mock('./account-commands', () => ({
  SETFACL: 'setfacl',
  runAccountCommand: async (file: string, args: string[]) => {
    if (file.endsWith('getfacl')) {
      return ran.rules
    }
    if (ran.isBroken && file.endsWith('orca-as')) {
      throw new Error('no such account')
    }
    ran.commands.push([file.split('/').at(-1), ...args].join(' '))
    return ''
  }
}))

beforeEach(() => {
  ran.commands = []
  ran.isBroken = false
  ran.rules = `user::rwx\nuser:${process.getuid?.()}:rwx\nuser:20001:rwx\ngroup::---\ndefault:user:20001:rwx\n`
})
afterEach(() => vi.restoreAllMocks())

it("opens a chat's earlier files to its project before its starter loses the folder", async () => {
  await openChatFolder('chat', { ORCA_TEAM_ACCOUNT: '30001' })
  expect(ran.commands[0]).toMatch(/^orca-as 20001 -- \/usr\/bin\/find .*-user 20001 .*u:30001:rwX/)
  expect(ran.commands[1]).toMatch(/^setfacl --set .*u:30001:rwx/)
  expect(ran.commands[1]).not.toContain('20001')
  expect(ran.commands).toHaveLength(2)
})

it('starts the chat all the same when that fails', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  ran.isBroken = true
  await openChatFolder('chat', { ORCA_TEAM_ACCOUNT: '30001' })
  expect(ran.commands).toHaveLength(1)
  expect(warn).toHaveBeenCalledOnce()
})
