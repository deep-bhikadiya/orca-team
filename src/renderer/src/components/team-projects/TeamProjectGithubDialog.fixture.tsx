import type { TeamProjectGithub } from '../../../../shared/team/team-records'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { TeamProjectGithubDialog } from './TeamProjectGithubDialog'

const app = { repoId: 1, fullName: 'example/app', canPush: true, addedBy: 'Mia' }
const docs = { repoId: 2, fullName: 'example/docs', canPush: false, addedBy: 'Tom' }

function shows(answer: TeamProjectGithub) {
  return defineFixture({
    width: 720,
    setup: () => {
      window.api.runtime.call = async () => ({
        id: 'example',
        ok: true,
        result: answer,
        _meta: { runtimeId: 'example' }
      })
    },
    render: () => (
      <TeamProjectGithubDialog
        target={{ kind: 'local' }}
        projectId="app"
        name="Example app"
        onClose={() => {}}
      />
    )
  })
}

export const firstLink = shows({
  linked: [],
  found: [
    { remote: 'origin', fullName: 'example/app', canLink: true },
    { remote: 'upstream', fullName: 'other/app', canLink: false }
  ],
  canUnlink: false
})

export const manager = shows({
  linked: [app, docs],
  found: [
    { remote: 'upstream', fullName: 'other/app', canLink: true },
    { remote: null, fullName: 'example/lib', canLink: true }
  ],
  canUnlink: true
})

export const nothingFound = shows({ linked: [], found: [], canUnlink: false })
