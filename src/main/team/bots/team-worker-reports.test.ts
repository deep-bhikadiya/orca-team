// With separate accounts, everyone in a project can run commands as its chats do. So what `orca` does in one is all
// that any of them can do on the server that way.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { isOrcaSessionId } from '#shared/agent-session/identity/orca-session-address'
import { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import { createRootDispatch } from '../../runtime/orchestration/db/root-dispatch-test-fixture'
import { denyRpcMethodForCaller } from '../../runtime/rpc/callers/rpc-caller-scope'
import type { RpcContext } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'
import { EVERY_METHOD } from '../authz/team-method-census.test-support'
import { admitTeamProjectCall } from '../authz/team-project-scope'

const WORKER = '11111111-1111-4111-8111-111111111111'
const BOSS = '22222222-2222-4222-8222-222222222222'
const ANOTHER = '33333333-3333-4333-8333-333333333333'
const SCOPE = { kind: 'owner', teamWorker: WORKER } as const

let db: OrchestrationDb
beforeEach(() => {
  db = new OrchestrationDb(':memory:')
})
afterEach(() => db.close())

function work(coordinator: string, worker: string) {
  if (!isOrcaSessionId(coordinator)) {
    throw new Error(`not a chat: ${coordinator}`)
  }
  const run = db.runs.createRun({
    objective: 'Check the build',
    coordinatorHandle: null,
    coordinatorPaneKey: null,
    coordinatorOrcaSessionId: coordinator
  })
  const task = db.tasks.createTask({ runId: run.id, spec: 'Check the build' })
  return { run: run.id, task: task.id, dispatch: createRootDispatch(db, task.id, worker).id }
}

async function isRefused(name: string, params: object): Promise<boolean> {
  const found = EVERY_METHOD.find((method) => method.name === name)
  expect(found, `Orca no longer has ${name}: see what does its work now`).toBeDefined()
  let ran = false
  const handler = async (): Promise<void> => void (ran = true)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a stand-in for the call's own code, which returns nothing to read.
  const method = { ...found!, handler } as typeof found & object
  const admitted = admitTeamProjectCall(SCOPE, method, params)
  if ('refusal' in admitted) {
    return true
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the one read that the checks make.
  const context = {
    runtime: { parts: { orchestration: { getExistingOrchestrationDb: () => db } } }
  } as unknown as RpcContext
  try {
    await admitted.method.handler(params, context, () => {})
  } catch (error) {
    expect(error).toBeInstanceOf(TeamAdminError)
  }
  return !ran
}

it('lets a chat in a project do nothing on the server but report', () => {
  const open = EVERY_METHOD.filter(
    ({ name, permission, share }) => denyRpcMethodForCaller(SCOPE, name, permission, share) === null
  )
  expect(open.map(({ name }) => name).toSorted()).toEqual([
    'orchestration.ask',
    'orchestration.check',
    'orchestration.reply',
    'orchestration.send',
    'orchestration.taskUpdate',
    'status.get'
  ])
})

it('lets it report only to whoever gave it work, and only on that work', async () => {
  const its = work(BOSS, WORKER)
  const others = work(ANOTHER, '44444444-4444-4444-8444-444444444444')
  const send = (to: string) => isRefused('orchestration.send', { to, subject: 'Done' })
  expect(await send(`run:${its.run}`)).toBe(false)
  expect(await send(BOSS)).toBe(false)
  expect(await isRefused('orchestration.taskUpdate', { id: its.task, status: 'completed' })).toBe(
    false
  )

  expect(await send(`run:${others.run}`)).toBe(true)
  expect(await send(`dispatch:${others.dispatch}`)).toBe(true)
  expect(await send(ANOTHER)).toBe(true)
  expect(await send('@all')).toBe(true)
  expect(await isRefused('orchestration.taskUpdate', { id: others.task, status: 'failed' })).toBe(
    true
  )
})

it('refuses a chat that nobody gave work', async () => {
  const others = work(BOSS, ANOTHER)
  expect(await isRefused('orchestration.send', { to: `run:${others.run}`, subject: 'Hello' })).toBe(
    true
  )
  expect(await isRefused('orchestration.check', {})).toBe(true)
})
