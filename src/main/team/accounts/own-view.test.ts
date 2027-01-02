import { afterEach, describe, expect, it, vi } from 'vitest'
import { gitView, ownViews } from './own-view'
import { viewFor } from './own-view-launch'

const SHELF = '/home/orca/orca'
const open: Record<string, string[]> = {
  shop: [`${SHELF}/projects/shop`, `${SHELF}/workspaces/shop/fix`],
  blog: [`${SHELF}/projects/blog`, `${SHELF}/workspaces/mixed/blog`],
  docs: [`${SHELF}/workspaces/mixed/docs`]
}
const views = () =>
  ownViews({
    people: new Map([
      ['ann', 20_001],
      ['mia', 20_002],
      ['gone', 20_003]
    ]),
    projects: new Map([
      ['shop', 30_001],
      ['blog', 30_002],
      ['docs', 30_003]
    ]),
    roleOf: (id) => ({ ann: 'owner', mia: 'member' })[id],
    peopleOf: (project) => (project === 'docs' ? ['ann'] : ['ann', 'mia']),
    openFor: (project) => open[project]
  })

const projectFolders = (view: string[] | null | undefined): string[] =>
  [...new Set(view)].filter((arg) => arg.startsWith(SHELF))

afterEach(() => vi.unstubAllEnvs())

describe('what programs see of the server', () => {
  it("holds a member's own projects, and the folder of worktrees that only one of them uses", () => {
    expect(projectFolders(views()['20002'])).toEqual([
      `${SHELF}/projects/blog`,
      `${SHELF}/projects/shop`,
      `${SHELF}/workspaces/mixed/blog`,
      `${SHELF}/workspaces/shop`,
      `${SHELF}/workspaces/shop/fix`
    ])
  })

  it('holds one project for its chats, and none for someone who is no longer active', () => {
    expect(projectFolders(views()['30003'])).toEqual([`${SHELF}/workspaces/mixed/docs`])
    expect(projectFolders(views()['20003'])).toEqual([])
  })

  it("never holds the server's data, all of the home folder, or someone else's home", () => {
    for (const view of [...Object.values(views()), gitView(30_001)]) {
      expect(view ?? []).not.toEqual(expect.arrayContaining(['/data']))
      expect(view ?? []).not.toEqual(expect.arrayContaining(['/home/orca']))
      expect(view ?? []).not.toEqual(expect.arrayContaining(['/home/orca/people']))
    }
  })

  it("holds the team's sign-ins for chats only, not for people's terminals or Git hooks", () => {
    const signIns = '/home/orca/people/.sign-ins'
    expect(views()['30001']).toContain(signIns)
    expect(views()['20002']).not.toContain(signIns)
    expect(gitView(30_001)).not.toContain(signIns)
  })

  it('is the whole server for the owner, and refused for an account the server has not listed', () => {
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
    vi.stubEnv('ORCA_TEAM_OWN_VIEW', '1')
    expect(viewFor('20001', views)).toEqual([])
    expect(viewFor('20002', views).at(-1)).toBe('--')
    expect(() => viewFor('20009', views)).toThrow('not ready')
    expect(() => viewFor('20002', () => undefined)).toThrow('not ready')
  })
})
