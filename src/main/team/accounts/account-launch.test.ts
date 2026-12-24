import { afterEach, describe, expect, it, vi } from 'vitest'
import { givenFiles, launchAsPerson, peopleToolPath, personLaunch } from './account-launch'

const launch = (env: Record<string, string>) => ({ file: '/bin/bash', args: ['-l'], env })

describe('starting a program as a person', () => {
  it("starts the program through the helper, with the person's own home", () => {
    const started = personLaunch(
      launch({
        ORCA_TEAM_ACCOUNT: '20002',
        ORCA_TEAM_USER_NAME: 'Mia',
        ORCA_TEAM_PROVIDER_ENV_FILE: '/run/secret',
        HOME: '/home/orca',
        PATH: '/data/profile/cli/bin:/home/orca/.local/bin:/usr/bin',
        HISTFILE: '/data/profile/terminal-history/0123456789abcdef/bash_history',
        ORCA_WORKTREE_ID: 'a::/home/orca/orca/workspaces/a/x'
      }),
      '/data/profile'
    )
    expect([started.file, ...started.args]).toEqual([
      '/usr/local/lib/orca-team/orca-as',
      '20002',
      '--',
      '/bin/bash',
      '-l'
    ])
    expect(started.env).toEqual({
      ORCA_TEAM_USER_NAME: 'Mia',
      HOME: '/home/orca/people/20002/home',
      CLAUDE_SECURESTORAGE_CONFIG_DIR: '/home/orca/people/.sign-ins/claude',
      USER: 'p20002',
      LOGNAME: 'p20002',
      TMPDIR: '/home/orca/people/20002/tmp',
      PATH: '/home/orca/people/.tools/cli/bin:/home/orca/people/20002/home/.local/bin:/usr/bin',
      HISTFILE: '/home/orca/people/20002/home/.orca/terminal-history/0123456789abcdef-bash_history',
      ORCA_WORKTREE_ID: 'a::/home/orca/orca/workspaces/a/x'
    })
  })

  it("uses an account added in Orca with the person's own settings and conversations", () => {
    const profile = '/data/profile/claude-profiles/c-1/home'
    const { env } = personLaunch(
      launch({
        ORCA_TEAM_ACCOUNT: '20002',
        CLAUDE_CONFIG_DIR: profile,
        ORCA_CLAUDE_INJECTED_CONFIG_DIR: profile,
        ORCA_CLAUDE_PROFILE_POINTER: '/data/profile/claude-profiles/selected-host',
        CLAUDE_CODE_OAUTH_TOKEN: 'other-account',
        CODEX_HOME: '/data/profile/codex-accounts/x_2/home',
        ORCA_CODEX_HOME: '/data/profile/codex-accounts/../../home'
      }),
      '/data/profile'
    )
    expect(env).toEqual({
      HOME: '/home/orca/people/20002/home',
      USER: 'p20002',
      LOGNAME: 'p20002',
      TMPDIR: '/home/orca/people/20002/tmp',
      CLAUDE_SECURESTORAGE_CONFIG_DIR: '/home/orca/people/.sign-ins/claude-c-1',
      CODEX_HOME: '/home/orca/people/20002/home/.codex-accounts/x_2',
      ORCA_CODEX_HOME: '/home/orca/people/20002/home/.codex'
    })
  })

  it("keeps the gh folder and the Git name that a project's chat gets, and no other", () => {
    const started = (GH_CONFIG_DIR: string, account = '30001') =>
      personLaunch(
        launch({ ORCA_TEAM_ACCOUNT: account, GH_CONFIG_DIR, GIT_AUTHOR_NAME: 'Mia' }),
        ''
      ).env
    const made = '/home/orca/people/.github/30001/gh'
    expect(started(made).GH_CONFIG_DIR).toBe(made)
    // The chat's Git settings hold the name of its last writer, which these would hide.
    expect(started(made)).not.toHaveProperty('GIT_AUTHOR_NAME')
    expect(started('/home/orca/.config/gh')).not.toHaveProperty('GH_CONFIG_DIR')
    expect(started(made, '20002')).not.toHaveProperty('GH_CONFIG_DIR')
    expect(started(made, '20002').GIT_AUTHOR_NAME).toBe('Mia')
  })

  it("turns Orca's hooks off in the person's own Codex folders", () => {
    const off = (codexHome: string) =>
      `hooks.state={"${codexHome}/hooks.json:stop:0:0"={enabled=false}}`
    const { args } = personLaunch(
      {
        file: 'codex',
        args: ['-c', off('/home/orca/.codex'), off('/data/profile/codex-accounts/x/home')],
        env: { ORCA_TEAM_ACCOUNT: '20002' }
      },
      '/data/profile'
    )
    const home = '/home/orca/people/20002/home'
    expect(args.slice(-2)).toEqual([off(`${home}/.codex`), off(`${home}/.codex-accounts/x`)])
  })

  it('never falls back to the server account', () => {
    for (const account of [undefined, '', '0', '10001', '20001 ', '-20001', '99999']) {
      expect(() =>
        personLaunch(launch(account === undefined ? {} : { ORCA_TEAM_ACCOUNT: account }), '')
      ).toThrow(/whose account/)
    }
  })

  it('changes nothing where people have no own accounts', async () => {
    const plain = launch({ HOME: '/home/orca' })
    expect(await launchAsPerson(plain)).toBe(plain)
  })
})

describe('files that people hand to agents', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("are kept where people's agents can open them, and stay the server's own without accounts", () => {
    vi.stubGlobal('process', { ...process, platform: 'linux' })
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
    const { folder, fileMode } = givenFiles('pastes', '/tmp')
    expect(folder.startsWith('/home/orca/people/')).toBe(true)
    expect(fileMode & 0o004).toBe(0o004)
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '')
    expect(givenFiles('pastes', '/tmp')).toEqual({
      folder: '/tmp',
      fileMode: 0o600,
      folderMode: 0o700
    })
  })

  it("name the server's tools by the copy that people can open", () => {
    const plugin = '/data/profile/claude-agent-view/ab12/orca-agent-view'
    vi.stubGlobal('process', { ...process, platform: 'linux' })
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
    expect(peopleToolPath(plugin, '/data/profile')).toBe(
      '/home/orca/people/.tools/claude-agent-view/ab12/orca-agent-view'
    )
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '')
    expect(peopleToolPath(plugin, '/data/profile')).toBe(plugin)
  })
})
