import { expect, it } from 'vitest'
import { teamWorkspacePeople } from './team-workspace-people'

const mia = { id: 'mia', displayName: 'Mia Chen' }
const ben = { id: 'ben', displayName: 'Ben Adler' }

it('names whoever made the workspace first, and each person once', () => {
  const people = teamWorkspacePeople({ ...ben, isYou: false }, [
    { owner: mia, access: 'own' },
    { owner: ben, access: 'view' },
    { owner: mia, access: 'own' },
    { owner: null, access: 'control' }
  ])
  expect(people).toEqual([
    { ...ben, isYou: false },
    { ...mia, isYou: true }
  ])
  expect(teamWorkspacePeople(null, [])).toEqual([])
})
