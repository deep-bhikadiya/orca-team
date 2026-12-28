import { EventEmitter } from 'node:events'
import type { Socket } from 'node:net'
import { expect, it } from 'vitest'
import { UnauthenticatedSourceCap } from './ws-unauthenticated-source-cap'

const socketFrom = (remoteAddress: string): Socket =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The cap reads only the address and listens for 'close'.
  Object.assign(new EventEmitter(), { remoteAddress }) as unknown as Socket

it('a forgotten socket makes room for one more, and only once', () => {
  const cap = new UnauthenticatedSourceCap(2, undefined, () => {})
  const [preview, waiting] = [socketFrom('203.0.113.9'), socketFrom('203.0.113.9')]
  const next = (): boolean => cap.admit(socketFrom('203.0.113.9'))
  expect([cap.admit(preview), cap.admit(waiting), next()]).toEqual([true, true, false])

  cap.forget(preview)
  cap.forget(preview)
  expect([next(), next()]).toEqual([true, false])
  preview.emit('close')
  expect(next()).toBe(false)

  // Nor does a preview open a second way in to Orca itself.
  const both = socketFrom('203.0.113.8')
  const others = [socketFrom('203.0.113.8'), socketFrom('203.0.113.8')]
  expect(cap.admit(both)).toBe(true)
  cap.forget(both)
  expect(others.map((other) => cap.admit(other))).toEqual([true, true])
  expect(cap.recount(both)).toBe(false)
  others[0].emit('close')
  expect([cap.recount(both), cap.admit(socketFrom('203.0.113.8'))]).toEqual([true, false])
  both.emit('close')
  expect(cap.admit(socketFrom('203.0.113.8'))).toBe(true)

  // A proxy can use the same connection for someone who does sign in.
  cap.noteAuthenticated(preview)
  cap.noteAuthenticated(waiting)
  waiting.emit('close')
  expect(next()).toBe(true)
})
