// Orca Team: passwords (scrypt, async so the thread never blocks) and opaque tokens stored as hashes.
import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keyLength: 64 } as const
const PASSWORD_PREFIX = 'scrypt'
export const TEAM_PASSWORD_MIN_LENGTH = 10

function scryptAsync(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, SCRYPT_PARAMS.keyLength, options, (error, key) =>
      error ? reject(error) : resolve(key)
    )
  })
}

/** `scrypt$N$r$p$salt$hash`, base64url parts. */
export async function hashTeamPassword(password: string): Promise<string> {
  if (password.length < TEAM_PASSWORD_MIN_LENGTH) {
    throw new Error(`Passwords need at least ${TEAM_PASSWORD_MIN_LENGTH} characters.`)
  }
  const salt = randomBytes(16)
  const { N, r, p } = SCRYPT_PARAMS
  const key = await scryptAsync(password, salt, { N, r, p, maxmem: 64 * 1024 * 1024 })
  return [PASSWORD_PREFIX, N, r, p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export async function verifyTeamPassword(
  password: string,
  stored: string | null
): Promise<boolean> {
  const parts = stored?.split('$') ?? []
  if (parts.length !== 6 || parts[0] !== PASSWORD_PREFIX) {
    // Spend comparable time so a missing account is not told apart from a wrong password.
    await scryptAsync(password, randomBytes(16), { ...SCRYPT_PARAMS, maxmem: 64 * 1024 * 1024 })
    return false
  }
  const [, n, r, p, salt, hash] = parts
  const expected = Buffer.from(hash, 'base64url')
  const key = await scryptAsync(password, Buffer.from(salt, 'base64url'), {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024
  })
  return key.length === expected.length && timingSafeEqual(key, expected)
}

export function createTeamToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashTeamToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}
