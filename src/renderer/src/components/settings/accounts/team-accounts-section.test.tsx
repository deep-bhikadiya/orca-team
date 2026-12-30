// @vitest-environment happy-dom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { startServer } from '../team/team-server.test-support'
import { canPress } from '../team/team-settings-walk.test-support'
import { openSettings, quitApp, settle } from '../team/team-settings.test-support'

const SHARED = 'These accounts belong to the team server. Everyone on the team uses them.'

const account = (): HTMLElement =>
  screen.getByRole('button', { name: 'Details · Codex · team@example.com · Team server · Active' })
const addAccount = (): HTMLElement | null =>
  screen.queryByRole('button', { name: 'Add Codex account' })

const appearances = (text: string): number => screen.queryAllByText(text).length

afterEach(quitApp)

it.each(['browser', 'desktop'] as const)(
  'an admin signs the team server in to Codex from a %s',
  async (app) => {
    const calls = startServer(app, 'admin')
    await openSettings(app, 'accounts')
    expect(appearances(SHARED)).toBe(1)
    expect(canPress(account())).toBe(true)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add Codex account' }))
    })
    await settle()
    expect(calls).toContainEqual({
      method: 'accounts.hostSignInStart',
      params: expect.objectContaining({ provider: 'codex' })
    })
  }
)

it.each(['browser', 'desktop'] as const)(
  "a member sees the team server's accounts in a %s and can't change them",
  async (app) => {
    startServer(app, 'member')
    await openSettings(app, 'accounts')
    expect(appearances(SHARED)).toBe(1)
    expect(appearances('Only team admins can change this.')).toBe(1)
    expect(canPress(account())).toBe(false)
    expect(addAccount()).toBeNull()
  }
)

it('a server without a team is not said to share its accounts', async () => {
  startServer('desktop', null)
  await openSettings('desktop', 'accounts')
  expect(appearances(SHARED)).toBe(0)
  expect(canPress(account())).toBe(true)
  expect(addAccount()).not.toBeNull()
})
