import { describe, expect, it } from 'vitest'
import { serverNameOf } from './hook-transcripts'

describe('serverNameOf', () => {
  const at = '.claude/projects/-workspaces-a/1.jsonl'
  const name = (path: string, owner?: number) => serverNameOf(path, [20002], () => owner)

  it("reads a person's conversation under the server's own name for it", () => {
    expect(name(`/home/orca/people/20002/home/${at}`, 20002)).toBe(`/home/orca/${at}`)
    expect(name(`/home/orca/people/20002/home/${at}`)).toBe(`/home/orca/${at}`)
    // A report polled again already carries the server's name.
    expect(name(`/home/orca/${at}`, 20002)).toBe(`/home/orca/${at}`)
  })

  it('reads nothing else a report names', () => {
    for (const path of [
      `/home/orca/people/20003/home/${at}`,
      '/data/profile/orca-team/team.db',
      '/home/orca/people/20002/home/.claude/projects/../../../../../.codex/auth.json',
      '/home/orca/.claude/.credentials.json'
    ]) {
      expect(name(path)).toBeUndefined()
    }
    expect(name(`/home/orca/people/20002/home/${at}`, 20003)).toBeUndefined()
    expect(serverNameOf(`/home/orca/${at}`, [], () => 20002)).toBeUndefined()
  })
})
