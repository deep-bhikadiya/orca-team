import { expect, it } from 'vitest'
import { TEAM_PICTURE_SIZE } from '#shared/team/team-pictures'
import { TeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'
import { isTeamPicture, maySeePicture } from './team-pictures'

/** The parts of a JPEG that say what it is: its start, its size and its end. */
function jpeg(width: number, height: number, end = [0xff, 0xd9]): string {
  const size = [height >> 8, height & 255, width >> 8, width & 255]
  const frame = [0xff, 0xc0, 0, 11, 8, ...size, 1, 1, 0x11, 0]
  return Buffer.from([0xff, 0xd8, ...frame, ...end]).toString('base64')
}

it('takes only a whole JPEG of the size the app sends', () => {
  const side = TEAM_PICTURE_SIZE
  expect(isTeamPicture(jpeg(side, side))).toBe(true)
  expect(isTeamPicture(jpeg(side, side * 2))).toBe(false)
  expect(isTeamPicture(jpeg(side, side, [0, 0]))).toBe(false)
  expect(isTeamPicture(Buffer.from('<svg onload="alert(1)"/>').toString('base64'))).toBe(false)
  expect(isTeamPicture(`${jpeg(side, side)}"><script>`)).toBe(false)
})

const person = (id: string, role: TeamUser['role'], status: TeamUser['status'] = 'active') => ({
  id,
  role,
  status,
  displayName: id,
  email: `${id}@example.com`,
  gitName: null,
  gitEmail: null,
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})

it('shows members the pictures of people they share a project with', () => {
  const [olivia, mia] = [person('olivia', 'owner'), person('mia', 'member')]
  const directory = new TeamDirectory()
  directory.replace(
    [
      olivia,
      mia,
      person('ben', 'member'),
      person('zoe', 'member'),
      person('newcomer', 'member'),
      person('gone', 'member', 'removed')
    ],
    [],
    [
      { userId: 'mia', projectId: 'shop' },
      { userId: 'ben', projectId: 'shop' },
      { userId: 'zoe', projectId: 'billing' }
    ],
    { owners: [] }
  )
  const seenBy = (actor: Pick<TeamUser, 'id' | 'role'>): string[] =>
    ['olivia', 'mia', 'ben', 'zoe', 'newcomer', 'gone', 'nobody'].filter((id) =>
      maySeePicture(directory, actor, id)
    )
  expect(seenBy(mia)).toEqual(['olivia', 'mia', 'ben'])
  expect(seenBy({ id: 'newcomer', role: 'member' })).toEqual(['newcomer'])
  expect(seenBy(olivia)).toEqual(['olivia', 'mia', 'ben', 'zoe', 'newcomer', 'gone'])
})
