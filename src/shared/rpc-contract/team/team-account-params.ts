// Orca Team: parameters of the RPC methods a person uses on their own account.
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

// The sign-in API's limit: a longer password could never be entered there.
const password = (): z.ZodString => z.string().max(1024)

export const TeamChangePasswordParams = lazyZodSchema(() =>
  z.object({
    currentPassword: password().min(1),
    newPassword: password().regex(/\S/, 'The password cannot be blank.')
  })
)
