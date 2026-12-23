import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { AgentSessionProviderHandleLink } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { conversationFiles } from './chat-conversation'

const THREAD = '01a2a243-8fc7-7a41-b106-2b123fe71150'
const ROLLOUT = `.codex/sessions/2026/12/23/rollout-2026-12-23T09-37-46-${THREAD}.jsonl`

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'chat-conversation-'))
  await mkdir(join(home, '.codex/sessions/2026/12/23'), { recursive: true })
  const meta = { type: 'session_meta', payload: { id: THREAD, cwd: '/w/shared' } }
  await writeFile(join(home, ROLLOUT), `${JSON.stringify(meta)}\n{}\n`)
})
afterEach(() => rm(home, { recursive: true, force: true }))

function chat(
  agent: string,
  nativeId: string,
  origin: AgentSessionProviderHandleLink['origin'] = 'created'
): AgentSessionProviderHandleLink[] {
  return [
    {
      linkId: 'link',
      handle: { transport: agent === 'codex' ? 'codex-app-server' : 'claude-sdk', agent, nativeId },
      origin,
      mintedAtFence: 1,
      observedAt: 1
    }
  ]
}

it("names a Claude chat's conversation in the chat's own folder only", async () => {
  expect(
    await conversationFiles({ providerHandleChain: chat('claude', 'abc-1') }, '/w/shared', home)
  ).toEqual(['.claude/projects/-w-shared/abc-1.jsonl'])
  expect(
    await conversationFiles({ providerHandleChain: chat('claude', '../x/abc') }, '/w/shared', home)
  ).toEqual([])
})

it('names a Codex conversation only when it was held in the same folder', async () => {
  const record = { providerHandleChain: chat('codex', THREAD) }
  expect(await conversationFiles(record, '/w/shared', home)).toEqual([ROLLOUT])
  expect(await conversationFiles(record, '/w/other', home)).toEqual([])
})

it("leaves a conversation the chat was started from alone, since it may be someone else's", async () => {
  const adopted = chat('claude', 'abc-1', 'adopted')
  expect(await conversationFiles({ providerHandleChain: adopted }, '/w/shared', home)).toEqual([])
  const codex = { providerHandleChain: chat('codex', THREAD, 'adopted') }
  expect(await conversationFiles(codex, '/w/shared', home)).toEqual([])
})
