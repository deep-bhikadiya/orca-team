// Finds what a person can press on the open Settings page and presses all of it.
import { act, cleanup, fireEvent } from '@testing-library/react'
import { AGENT_CATALOG } from '@/lib/agent-catalog/agent-catalog'
import {
  REFUSED_CALLS,
  SERVER_SETTINGS
} from '../../../../../shared/team/member-refused-settings.test-support'
import type { TeamRole } from '../../../../../shared/team/team-records'
import { isRefused, startServer, type App, type ServerCall } from './team-server.test-support'
import { openSettings, quitApp, settle, settlePage } from './team-settings.test-support'

const CONTROLS =
  'button, input:not([type="file"]), textarea, select, [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"]'
const OPENED = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'
/** Rows that repeat, such as one per agent, are pressed this often. */
const ENOUGH = 2
const AGENTS = new RegExp(
  AGENT_CATALOG.map(({ label }) => label.replaceAll(/[.()]/g, '\\$&'))
    .toSorted((a, b) => b.length - a.length)
    .join('|'),
  'g'
)

/** happy-dom presses what a disabled fieldset turns off, so look for the fieldset too. */
export const canPress = (element: Element): boolean =>
  !element.matches(':disabled, [aria-disabled="true"], [data-disabled]') &&
  element.closest('fieldset[disabled]') === null

const shell = (): Element | null => document.querySelector('.settings-view-shell')
const page = (): Element | null => document.querySelector('[data-settings-active-section]')
/** The button for Project Settings is only an icon with a label. */
const titleOf = (button: Element): string =>
  button.textContent || button.getAttribute('aria-label') || ''
const pageName = (): string => {
  const current = document.querySelector('[data-settings-sidebar] [data-current="true"]')
  return current ? titleOf(current) : ''
}

/** What a person can reach on the page, and in the menu, list or dialog it opened. */
export const controls = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>(CONTROLS)].filter(
    (element) =>
      element.closest('[aria-hidden="true"], [hidden]') === null &&
      (page()?.contains(element) === true || shell()?.contains(element) !== true)
  )

export function nameOf(element: Element): string {
  const label =
    element instanceof HTMLInputElement
      ? [...(element.labels ?? [])].map(({ textContent }) => textContent).join(' ')
      : ''
  const name =
    element.getAttribute('aria-label') ||
    label ||
    element.getAttribute('placeholder') ||
    element.textContent ||
    ''
  const text = name.trim().slice(0, 60).replaceAll(AGENTS, 'agent')
  return `${element.getAttribute('role') ?? element.localName} "${text}"`
}

/** The dialog a control is in: "Connect" is another button in each. */
function dialogOf(element: Element): string {
  const labelledBy = element
    .closest('[role="dialog"], [role="alertdialog"]')
    ?.getAttribute('aria-labelledby')
  const title = labelledBy ? document.getElementById(labelledBy)?.textContent : null
  return title ? ` in "${title.slice(0, 60)}"` : ''
}

async function press(element: HTMLElement): Promise<void> {
  const isField = element.matches('textarea, input:not([type="radio"], [type="checkbox"])')
  await act(async () => {
    if (isField) {
      element.focus()
      fireEvent.change(element, { target: { value: '7' } })
      fireEvent.keyDown(element, { key: 'Enter' })
      fireEvent.blur(element)
    } else if (element.matches('[role="combobox"], [aria-haspopup="menu"]')) {
      fireEvent.keyDown(element, { key: 'Enter' })
    } else {
      fireEvent.click(element)
    }
  })
  await settle()
}

const pages = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>('[data-settings-sidebar] button')].filter(
    (button) => !/^(Back to app|Skip to settings content)$|checklist/.test(titleOf(button))
  )

/** The pages in the sidebar, as this person sees them. */
export const pageNames = (): string[] => pages().map(titleOf)

export async function openPage(name: string): Promise<void> {
  const button = pages().find((page) => titleOf(page) === name)
  if (!button) {
    throw new Error(`The sidebar has no page "${name}".`)
  }
  await act(async () => {
    fireEvent.click(button)
  })
  await settlePage()
}

async function closeWhatIsOpen(): Promise<'nothing' | 'closed' | 'stuck'> {
  const open = [...document.querySelectorAll(OPENED)].at(-1)
  if (!open) {
    return 'nothing'
  }
  await act(async () => {
    fireEvent.keyDown(open, { key: 'Escape' })
  })
  await settle()
  return open.isConnected ? 'stuck' : 'closed'
}

/** A choice can change the rest of the page: some pages pick their server in it. */
const isFirst = (element: Element): boolean => element.getAttribute('role') === 'combobox'
/** What closes a dialog, folds a group or leaves a page comes last. */
const isLast = (element: Element): boolean =>
  element.getAttribute('aria-expanded') === 'true' ||
  /"(Back|Close|Cancel|Done|Reset)/.test(nameOf(element))

/** Leads out of one of a project's own pages. */
const wayBack = (): string =>
  controls()
    .map(nameOf)
    .find((name) => name.includes('"Back')) ?? ''

type Press = { control: string; calls: ServerCall[] }
/** What was pressed on each page of Settings, and what each press asked of the server. */
export type Walk = ReadonlyMap<string, readonly Press[]>

/** Presses everything on a page, and all that shows up by it. */
async function pressEverything(calls: ServerCall[], open: () => Promise<void>): Promise<Press[]> {
  await open()
  const home = pageName()
  const presses: Press[] = [{ control: 'opening it', calls: [] }]
  let heard = 0
  const pressed = new Set<string>()
  const choices = new Map<string, number>()
  let list = ''
  let back = ''
  let subpage = ''
  let lookedAgain = false
  for (;;) {
    // A call can come late, such as while the page opens again: it belongs to what was pressed last.
    presses.at(-1)?.calls.push(...calls.slice(heard))
    heard = calls.length
    const seen = new Map<string, number>()
    const waiting = controls().flatMap((element) => {
      const label = nameOf(element) + dialogOf(element)
      const nth = (seen.get(label) ?? 0) + 1
      seen.set(label, nth)
      const control = nth === 1 ? label : `${label} (${nth})`
      return nth > ENOUGH || pressed.has(control) || !canPress(element)
        ? []
        : [{ control, element }]
    })
    const next =
      waiting.find(({ element }) => isFirst(element)) ??
      waiting.find(({ element }) => !isLast(element)) ??
      waiting[0]
    if (!next) {
      const closing = await closeWhatIsOpen()
      if (closing === 'stuck') {
        // A dialog stays while it waits for this computer, which never answers here.
        await open()
      }
      if (closing !== 'nothing') {
        continue
      }
      if (lookedAgain) {
        return presses
      }
      // Some calls and dialogs wait for code that loads on first use.
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
      await settlePage()
      lookedAgain = true
      continue
    }
    lookedAgain = false
    const from = wayBack()
    pressed.add(next.control)
    if (next.control === from) {
      back = next.control
    } else {
      pressed.delete(back)
    }
    if (next.element.getAttribute('role') === 'combobox') {
      list = next.control
    } else if (next.element.getAttribute('role') === 'option' && waiting.length > 1) {
      // A list closes with each choice, so open it again for the next few.
      const count = (choices.get(list) ?? 0) + 1
      choices.set(list, count)
      if (count <= ENOUGH) {
        pressed.delete(list)
      }
    }
    presses.push({ control: next.control, calls: [] })
    await press(next.element)
    if (pageName() !== home) {
      await open()
      // What is left on the project's page it was on.
      pressed.delete(subpage)
    } else if (wayBack() !== from && next.control !== from) {
      subpage = next.control
    }
  }
}

/** `only` keeps to one page; `answers` are the server's where they differ from what it usually says. */
export async function walkSettings(
  app: App,
  role: TeamRole,
  { only, answers }: { only?: string; answers?: Readonly<Record<string, unknown>> } = {}
): Promise<Walk> {
  const walked = new Map<string, Press[]>()
  startServer(app, role, answers)
  await openSettings(app)
  for (const name of only ? [only] : pageNames()) {
    // Afresh, so that no page is met as another one left the app, such as disconnected.
    quitApp()
    const calls = startServer(app, role, answers)
    const open = async (): Promise<void> => {
      cleanup()
      await openSettings(app)
      await openPage(name)
    }
    walked.set(name, await pressEverything(calls, open))
  }
  quitApp()
  return walked
}

const callsIn = (walk: Walk): ServerCall[] =>
  [...walk.values()].flat().flatMap(({ calls }) => calls)

export const controlsOf = (walk: Walk, page: string): string[] =>
  (walk.get(page) ?? []).map(({ control }) => control).toSorted()

export const madeCalls = (walk: Walk): Set<string> =>
  new Set(callsIn(walk).map(({ method }) => method))

const settingsIn = ({ method, params }: ServerCall): string[] =>
  method === 'settings.update' ? Object.keys(params ?? {}) : []

export const changedSettings = (walk: Walk): Set<string> =>
  new Set(callsIn(walk).flatMap(settingsIn))

/** What a member can press although the server refuses it: by page and control, with what was refused. */
export function refusedPresses(walk: Walk): string[] {
  const askedByPages = new Set(REFUSED_CALLS.askedByPages)
  const ownLook = new Set(SERVER_SETTINGS.ownLook)
  return [...walk].flatMap(([page, presses]) =>
    presses.flatMap(({ control, calls }) =>
      calls
        .filter((call) => isRefused(call) && !askedByPages.has(call.method))
        .map((call) => ({ call, settings: settingsIn(call) }))
        .filter(
          ({ settings }) => settings.length === 0 || !settings.every((key) => ownLook.has(key))
        )
        .map(({ call, settings }) => `${page}, ${control}: ${[call.method, ...settings].join(' ')}`)
    )
  )
}
