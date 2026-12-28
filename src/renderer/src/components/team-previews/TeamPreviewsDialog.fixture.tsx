import type { TeamPreviews } from '../../../../shared/team/team-previews'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { TeamPreviewsDialog } from './TeamPreviewsDialog'

function shows(answer: TeamPreviews) {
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
      <TeamPreviewsDialog
        target={{ kind: 'local' }}
        projectId="app"
        name="Example app"
        onClose={() => {}}
      />
    )
  })
}

const urlOf = (id: string): string => `https://preview-${id}.example.net`

export const start = shows({
  address: 'web',
  apps: [
    { port: 3000, startedBy: 'you', hasPreview: false },
    { port: 5173, startedBy: 'project', hasPreview: false }
  ],
  previews: []
})

export const started = shows({
  address: 'this-computer',
  apps: [{ port: 3000, startedBy: 'you', hasPreview: true }],
  previews: [
    {
      id: 'preview-mine',
      port: 3000,
      audience: 'project',
      url: urlOf('mine'),
      startedBy: null,
      canChange: true,
      isRunning: true
    },
    {
      id: 'preview-stopped',
      port: 8080,
      audience: 'everyone',
      url: urlOf('stopped'),
      startedBy: null,
      canChange: true,
      isRunning: false
    },
    {
      id: 'preview-sam',
      port: 4000,
      audience: 'project',
      url: urlOf('sam'),
      startedBy: 'Sam',
      canChange: false,
      isRunning: true
    }
  ]
})

export const nothingRuns = shows({ address: 'web', apps: [], previews: [] })
export const off = shows({ address: 'missing', apps: [], previews: [] })
