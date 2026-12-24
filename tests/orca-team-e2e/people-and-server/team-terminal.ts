import { randomBytes } from 'node:crypto'
import { expect } from '@stablyai/playwright-test'
import type { Person, Project } from './team-people'

export async function openTerminal(person: Person, project: Project): Promise<string> {
  const { terminal } = await person.call<{ terminal: { handle: string } }>('terminal.create', {
    worktree: project.worktree
  })
  return terminal.handle
}

export async function screenOf(person: Person, terminal: string): Promise<string> {
  const read = await person.call<{ terminal: { tail: string[] } }>('terminal.read', { terminal })
  return read.terminal.tail.join('\n')
}

/** Types a command and returns what it printed. */
export async function runInTerminal(
  person: Person,
  terminal: string,
  command: string
): Promise<string> {
  const mark = randomBytes(4).toString('hex')
  // Split, so that the typed line itself never looks like the end of the output.
  const text = `printf '%s%s\\n' beg ${mark}; { ${command} ; } 2>&1; printf '%s%s\\n' end ${mark}`
  await person.call('terminal.send', { terminal, text, enter: true })
  let output = ''
  await expect
    .poll(
      async () => {
        output = await screenOf(person, terminal)
        return output.includes(`end${mark}`)
      },
      { timeout: 60_000, message: `"${command}" did not finish` }
    )
    .toBe(true)
  return output.slice(output.indexOf(`beg${mark}`) + 11, output.indexOf(`end${mark}`)).trim()
}
