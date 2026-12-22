import { expect, it } from 'vitest'
import { getEnvironmentRuntimeContextKey, runtimeContextKeyOwner } from './provider-runtime-context'

it('reads the owner back from a context key', () => {
  expect(runtimeContextKeyOwner(getEnvironmentRuntimeContextKey('team#1'))).toEqual({
    kind: 'environment',
    environmentId: 'team#1'
  })
  expect(runtimeContextKeyOwner(getEnvironmentRuntimeContextKey(null))).toEqual({ kind: 'local' })
  expect(runtimeContextKeyOwner(null)).toEqual({ kind: 'local' })
})
