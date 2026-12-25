import { randomBytes } from 'node:crypto'
import { expect } from '@stablyai/playwright-test'
import type { Person, Project } from './team-people'

export async function openTerminal(person: Person, project: Project): Promise<string> {
  const { terminal } = await person.call<{ terminal: { handle: string } }>('terminal.create', {
    worktree: project.worktree
  })
  return terminal.handle
}

type Tab = { tabId: string; leafId: string }

const terminalsOf = async (person: Person): Promise<(Tab & { handle: string })[]> =>
  (await person.call<{ terminals: (Tab & { handle: string })[] }>('terminal.list', {})).terminals

/** The tab and pane a terminal is in. They stay when the terminal has to start again and gets a new name. */
export async function tabOf(person: Person, terminal: string): Promise<Tab> {
  const found = (await terminalsOf(person)).find(({ handle }) => handle === terminal)
  if (!found) {
    throw new Error(`No terminal ${terminal}`)
  }
  return { tabId: found.tabId, leafId: found.leafId }
}

/** The terminal that runs in a pane, once it does. */
export async function terminalOf(person: Person, { tabId, leafId }: Tab): Promise<string> {
  let terminal: string | undefined
  await expect
    .poll(
      async () => {
        const inPane = (await terminalsOf(person)).find(
          (one) => one.tabId === tabId && one.leafId === leafId
        )
        terminal = inPane?.handle
        return Boolean(terminal)
      },
      { timeout: 60_000, message: 'No terminal started in the tab' }
    )
    .toBe(true)
  return terminal!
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
