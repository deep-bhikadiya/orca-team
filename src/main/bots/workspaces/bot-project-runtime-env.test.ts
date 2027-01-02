import { afterEach, describe, expect, it } from 'vitest'
import type { Project, ProjectHostSetup } from '#shared/project/project-types'
import { ProjectSecretResolver } from '../../credentials/project-secrets/project-secret-resolver'
import type {
  ProjectRuntimeContextStore,
  ResolveProjectRuntimeContextArgs
} from '../../runtime/project-context/project-runtime-context-resolver'
import { TeamDirectory, setActiveTeamDirectory } from '../../team/authz/team-directory'
import type { TeamUser } from '../../team/store/team-store-types'
import {
  mergeBotEffectiveSkillRepoIds,
  resolveBotProjectRuntimeEnv
} from './bot-project-runtime-env'
import { buildBotBoundProjectInstructions } from './bot-project-session-context'

const sampleProject: Project = {
  id: 'proj_bot',
  displayName: 'Bot Project',
  badgeColor: '#3b82f6',
  sourceRepoIds: ['repo-api'],
  members: [
    { id: 'm1', displayName: 'api', kind: 'git', repoId: 'repo-api' },
    { id: 'm2', displayName: 'docs', kind: 'git', repoId: 'repo-docs' }
  ],
  config: {
    envVars: { APP_ENV: 'staging' },
    secretDeclarations: [
      { name: 'API_KEY', required: true },
      { name: 'UNBOUND_SECRET', required: true }
    ]
  },
  createdAt: 1,
  updatedAt: 1
}

function makeStore(): ProjectRuntimeContextStore {
  const setup: ProjectHostSetup = {
    id: 'setup-1',
    projectId: 'proj_bot',
    repoId: 'repo-api',
    hostId: 'local',
    displayName: 'api',
    path: '/tmp/api',
    setupState: 'ready',
    setupMethod: 'legacy-repo',
    createdAt: 1,
    updatedAt: 1
  }
  return {
    getRepo: () => undefined,
    getProjects: () => [sampleProject],
    getProjectHostSetups: () => [setup]
  }
}

function makeSecretResolver(): NonNullable<ResolveProjectRuntimeContextArgs['resolveSecrets']> {
  const resolver = new ProjectSecretResolver({
    readHostVaultSecret: async () => 'secret-api-value'
  })
  return (args) =>
    resolver.resolve({
      projectId: args.projectId,
      declarations: args.declarations,
      stage: args.stage,
      bindings: [
        {
          projectId: 'proj_bot',
          hostId: 'local',
          name: 'API_KEY',
          value: { kind: 'host-vault', sealedRef: 'api' },
          updatedAt: 1
        }
      ]
    })
}

describe('resolveBotProjectRuntimeEnv', () => {
  it('injects granted secrets only on owner turns and fails closed when a granted secret is unbound', async () => {
    const store = makeStore()
    const resolveSecrets = makeSecretResolver()

    const ownerOk = await resolveBotProjectRuntimeEnv({
      bot: {
        id: 'bot-2',
        projectId: 'proj_bot',
        projectSecretGrants: ['API_KEY'],
        skillProjects: ['repo-extra']
      },
      store,
      isOwnerTurn: true,
      resolveSecrets
    })
    expect(ownerOk.env).toEqual({ APP_ENV: 'staging', API_KEY: 'secret-api-value' })
    expect(ownerOk.effectiveSkillRepoIds).toEqual(['repo-api', 'repo-docs', 'repo-extra'])

    const nonOwner = await resolveBotProjectRuntimeEnv({
      bot: {
        id: 'bot-2',
        projectId: 'proj_bot',
        projectSecretGrants: ['API_KEY', 'UNBOUND_SECRET']
      },
      store,
      isOwnerTurn: false,
      resolveSecrets
    })
    expect(nonOwner.env).toEqual({ APP_ENV: 'staging' })

    await expect(
      resolveBotProjectRuntimeEnv({
        bot: {
          id: 'bot-2',
          projectId: 'proj_bot',
          projectSecretGrants: ['UNBOUND_SECRET']
        },
        store,
        isOwnerTurn: true,
        resolveSecrets
      })
    ).rejects.toThrow(/UNBOUND_SECRET/)
  })
})

describe("a bot's launch on a team server", () => {
  afterEach(() => setActiveTeamDirectory(null))

  it('has nothing of a project that its person lost, and the saved bot still names it', async () => {
    const directory = new TeamDirectory()
    const bot = {
      id: 'bot-2',
      folderWorkspaceId: 'scout',
      projectId: 'proj_bot',
      projectSecretGrants: ['API_KEY'],
      skillProjects: ['repo-extra', 'repo-other']
    }
    const launchOf = async (role: TeamUser['role'], projects: readonly string[]) => {
      const mia = { id: 'mia', email: 'mia@example.com', displayName: 'Mia', role }
      directory.replace(
        [
          {
            ...mia,
            gitName: null,
            gitEmail: null,
            status: 'active',
            hasPassword: true,
            createdAt: 0,
            updatedAt: 0,
            lastSignInAt: null
          }
        ],
        [],
        projects.map((projectId) => ({ userId: 'mia', projectId })),
        {},
        {},
        [{ projectId: 'folder:scout', userId: 'mia' }]
      )
      setActiveTeamDirectory(directory)
      const store = makeStore()
      const resolveSecrets = makeSecretResolver()
      const runtime = { bot, store, isOwnerTurn: true, resolveSecrets }
      return {
        env: (await resolveBotProjectRuntimeEnv(runtime)).env,
        skills: mergeBotEffectiveSkillRepoIds(bot, store),
        prompt: (await buildBotBoundProjectInstructions(bot, store)) !== null
      }
    }
    const env = { APP_ENV: 'staging', API_KEY: 'secret-api-value' }
    expect(await launchOf('member', ['repo-api', 'repo-docs', 'repo-extra'])).toEqual({
      env,
      skills: ['repo-api', 'repo-docs', 'repo-extra'],
      prompt: true
    })
    // One of the project's two repositories is not enough.
    expect(await launchOf('member', ['repo-api', 'repo-other'])).toEqual({
      env: {},
      skills: ['repo-other'],
      prompt: false
    })
    expect(bot.projectId).toBe('proj_bot')
    expect(await launchOf('admin', [])).toEqual({
      env,
      skills: ['repo-api', 'repo-docs', 'repo-extra', 'repo-other'],
      prompt: true
    })
  })
})
