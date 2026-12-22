// Orca Team: the one-time code that proves whoever fills in the owner setup page can see this server's
// log or shell. It lives in memory only, so each start makes a new one.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { hashTeamToken } from './team-secrets'

// 32 characters without I, L, O and U, so a code read off a screen is typed right; 20 of them are 100 bits.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const GROUPS = 4
const GROUP_LENGTH = 5

export class TeamSetupCode {
  private code: string | null = createCode()

  /** Null once the team has an owner. */
  current(): string | null {
    return this.code
  }

  matches(entered: string): boolean {
    return (
      this.code !== null &&
      // Hashes have one length, which timingSafeEqual needs.
      timingSafeEqual(
        Buffer.from(hashTeamToken(normalize(entered))),
        Buffer.from(hashTeamToken(normalize(this.code)))
      )
    )
  }

  retire(): void {
    this.code = null
  }
}

function createCode(): string {
  const characters = [...randomBytes(GROUPS * GROUP_LENGTH)].map((byte) => ALPHABET[byte % 32])
  return Array.from({ length: GROUPS }, (_, group) =>
    characters.slice(group * GROUP_LENGTH, (group + 1) * GROUP_LENGTH).join('')
  ).join('-')
}

function normalize(code: string): string {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, '')
}
