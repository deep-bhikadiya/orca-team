// Orca Team: which running programs are AI agents that Orca knows. Goes by the command line, so it also finds
// one that somebody installed themselves, or starts by its full path, with npx or from a script.
import { recognizeAgentProcessFromCommandLine } from '#shared/agent-status/process/agent-process-recognition'

/** Other tools have these names too: a database migration tool, Atlassian's command line, AWS Copilot and a
 *  JavaScript engine. This is how those are used, by themselves or through one other program. */
const ORDINARY_USES: Readonly<Record<string, RegExp>> = {
  goose:
    /^(?:\S+\s+)?(?:\S*\/)?goose\s+(?!(?:session|s|run|configure|info|web|mcp|acp|recipe|schedule|project|projects|bench|term|review|serve)\b)/,
  rovo: /^(?!.*\srovodev\b)/,
  copilot:
    /^(?:\S+\s+)?(?:\S*\/)?copilot\s+(?:app|env|svc|job|task|pipeline|storage|secret|deploy|run|docs|completion|version|init\s+-)/,
  hermes: /^(?:\S+\s+)?(?:\S*\/)?hermes\s+(?:-O\b|-[a-z]{2,}|\S+\.(?:js|hbc)\b)/
}

/** A project's own script, such as `python tools/scripts/pi.py`. */
const OWN_PYTHON_SCRIPT = /^\S*python[\d.]*\s+(?:-\w+\s+)*(?!\S*\/site-packages\/)\S+\.pyw?(?:\s|$)/

/** Whether a command line that looks like `agent` is another tool's. */
export const isOrdinaryUse = (agent: string, line: string): boolean =>
  ORDINARY_USES[agent]?.test(line) || OWN_PYTHON_SCRIPT.test(line)

/** Agents' own files that say too little by their name: Cursor goes by `agent`, others by `cli.js`. */
const OWN_FILES =
  /^\S+\s(?:-\S+\s+)*\S*\/(?:cursor-agent\/versions\/[^/\s]+|node_modules\/(?:@anthropic-ai\/claude-code|@github\/copilot|@google\/gemini-cli|@qwen-code\/qwen-code|@sourcegraph\/amp))\/\S+\.[cm]?js(?:\s|$)/

/** `name` is what the system calls the program, whatever its command line says. */
export function isAgentProgram(command: string, name = ''): boolean {
  const args = command.slice(command.split(' ', 1)[0].length)
  return OWN_FILES.test(command) || [command, ...(name ? [name + args] : [])].some(isAgentCommand)
}

function isAgentCommand(line: string): boolean {
  // Bun runs the same files as Node, but only Node's are looked at.
  const agent = recognizeAgentProcessFromCommandLine(line.replace(/^\S*\bbunx?\s/, 'node '), {
    includeHeadlessOneShot: true,
    ownsForegroundGroup: () => true
  })?.agent
  return Boolean(agent && !isOrdinaryUse(agent, line))
}
