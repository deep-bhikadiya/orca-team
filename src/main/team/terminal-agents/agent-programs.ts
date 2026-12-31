// Orca Team: which running programs are AI agents that Orca knows. Goes by the command line, so it also finds
// one that somebody installed themselves, or starts by its full path, with npx or from a script.
import { recognizeAgentProcessFromCommandLine } from '../../../shared/agent-status/process/agent-process-recognition'

/** Other tools have these names too: a database migration tool, Atlassian's command line, AWS Copilot and a
 *  JavaScript engine. */
const AGENT_USES: Readonly<Record<string, RegExp>> = {
  goose:
    /goose(?:\s*$|\s+(?:session|s|run|configure|info|web|mcp|acp|recipe|schedule|project|projects|bench|term|review|serve)\b)/,
  rovo: /\srovodev\b/,
  copilot: /copilot(?!\s+(?:app|env|svc|job|task|pipeline|storage|secret|deploy)\b)/,
  hermes: /hermes(?!\s+(?:-O\b|-[a-z]{2,}|\S+\.(?:js|hbc)\b))/
}

/** Cursor's own files. It also goes by the name `agent`, which says too little. */
const CURSOR = /^\S+\s.*\/cursor-agent\/versions\/[^/\s]+\/index\.js(?:\s|$)/

/** A project's own script, such as `python tools/scripts/pi.py`. */
const OWN_PYTHON_SCRIPT = /^\S*python[\d.]*\s+(?:-\w+\s+)*(?!\S*\/site-packages\/)\S+\.pyw?(?:\s|$)/

/** `name` is what the system calls the program, whatever its command line says. */
export function isAgentProgram(command: string, name = ''): boolean {
  const args = command.slice(command.split(' ', 1)[0].length)
  return CURSOR.test(command) || [command, ...(name ? [name + args] : [])].some(isAgentCommand)
}

function isAgentCommand(line: string): boolean {
  // Bun runs the same files as Node, but only Node's are looked at.
  const agent = recognizeAgentProcessFromCommandLine(line.replace(/^\S*\bbunx?\s/, 'node '), {
    includeHeadlessOneShot: true,
    ownsForegroundGroup: () => true
  })?.agent
  return Boolean(agent && (AGENT_USES[agent]?.test(line) ?? !OWN_PYTHON_SCRIPT.test(line)))
}
