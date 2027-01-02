import { describe, expect, it } from 'vitest'
import {
  TUI_AGENT_CONFIG,
  getTuiAgentLaunchCommand
} from '#shared/agent-launch/catalog/tui-agent-config'
import { isAgentProgram } from './agent-programs'

const modules = '/home/orca/people/20001/home/.local/lib/node_modules'

describe('isAgentProgram', () => {
  it.each(Object.entries(TUI_AGENT_CONFIG))('knows how Orca starts %s', (_, config) => {
    expect(isAgentProgram(getTuiAgentLaunchCommand(config, 'linux'))).toBe(true)
  })

  it.each([
    'claude',
    'claude -p summarize this',
    '/home/orca/people/20001/home/.local/share/claude/versions/2.1.355 --resume',
    'codex exec fix it',
    `node ${modules}/@openai/codex/bin/codex.js`,
    '/usr/local/bin/gemini -p hello',
    '/usr/bin/python3 /home/orca/people/20001/home/.local/bin/aider app.py',
    'python3 -m aider app.py',
    'opencode run hello',
    'goose',
    'goose session',
    'goose run -t clean up',
    'goose run -t why does goose up fail',
    'claude -p why does python scripts/pi.py fail',
    'acli rovodev run',
    'hermes',
    `bun ${modules}/@openai/codex/bin/codex.js`,
    `agent --use-system-ca ${modules}/cursor-agent/versions/2026.12.01/index.js`,
    'copilot -p hello',
    `node --no-warnings ${modules}/@anthropic-ai/claude-code/cli.js`,
    'node /home/orca/people/20001/home/.local/bin/copilot'
  ])('finds an agent: %s', (command) => {
    expect(isAgentProgram(command)).toBe(true)
  })

  it('finds one that runs under another command line', () => {
    expect(isAgentProgram('notes --resume', 'claude')).toBe(true)
  })

  it.each([
    ['/bin/bash --rcfile /home/orca/people/.tools/rcfile', 'bash'],
    ['npm run dev', 'npm run dev'],
    ['node server.js', 'node'],
    ['vim CLAUDE.md', 'vim'],
    ['grep -r claude .', 'grep'],
    ['git commit -m codex', 'git'],
    [`node ${modules}/npm/bin/npm-cli.js install @anthropic-ai/claude-code`, 'npm install'],
    ['goose -dir migrations postgres dsn up', 'goose'],
    ['goose up', 'goose'],
    ['copilot svc deploy', 'copilot'],
    ['copilot init --app shop --name api', 'copilot'],
    ['/workspaces/copilot/bin/copilot run local', 'copilot'],
    ['hermes -emit-binary -out app.hbc app.js', 'hermes'],
    ['/workspaces/shop/node_modules/hermes-engine/linux64-bin/hermes app.js', 'hermes'],
    ['bun run dev', 'bun'],
    ['acli jira workitem list', 'acli'],
    ['python3 /workspaces/shop/scripts/pi.py', 'python3'],
    ['orca worktree list', 'orca']
  ])('leaves ordinary work alone: %s', (command, name) => {
    expect(isAgentProgram(command, name)).toBe(false)
  })
})
