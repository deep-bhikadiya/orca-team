import { accessSync, constants, readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { delimiter } from 'node:path'

/** Name of the macOS/Linux account `orca serve` must run as; unset keeps stock behavior. */
export const TEAM_SERVICE_USER_ENV = 'ORCA_TEAM_SERVICE_USER'
/** Paths the service account must not be able to read (owner home, ~/.cloudflared, ...). */
export const TEAM_PROTECTED_PATHS_ENV = 'ORCA_TEAM_PROTECTED_PATHS'
/** sysexits EX_CONFIG: a service manager should not treat this as a crash worth retrying fast. */
export const SERVICE_ACCOUNT_REFUSAL_EXIT_CODE = 78

const PRIVILEGED_GROUPS = new Set(['admin', 'wheel', 'sudo', 'root', 'staff-admin'])

export type ServiceAccountFacts = {
  platform: NodeJS.Platform
  username: string
  uid: number
  groups: readonly string[]
  canRead: (path: string) => boolean
}

export function readServiceAccountFacts(): ServiceAccountFacts {
  const info = userInfo()
  return {
    platform: process.platform,
    username: info.username,
    uid: info.uid,
    groups: readGroupNames(),
    canRead: (path) => {
      try {
        accessSync(path, constants.R_OK)
        return true
      } catch {
        return false
      }
    }
  }
}

/** Group names for this process's gids from /etc/group (directory-service groups are reported as gid numbers). */
export function groupNamesFor(gids: readonly number[], etcGroup: string): string[] {
  const names = new Map<number, string>()
  for (const line of etcGroup.split('\n')) {
    const [name, , gid] = line.split(':')
    if (name && gid && !name.startsWith('#') && !names.has(Number(gid))) {
      names.set(Number(gid), name)
    }
  }
  return gids.map((gid) => names.get(gid) ?? `gid:${gid}`)
}

function readGroupNames(): string[] {
  if (process.platform === 'win32' || !process.getgroups) {
    return []
  }
  try {
    return groupNamesFor(process.getgroups(), readFileSync('/etc/group', 'utf8'))
  } catch {
    // Unknown groups must not pass the guard as "unprivileged".
    return ['<unknown>']
  }
}

export function parseProtectedPaths(value: string | undefined): string[] {
  return (value ?? '')
    .split(delimiter)
    .map((path) => path.trim())
    .filter((path) => path.length > 0)
}

/** Returns why this process may not serve the team, or null when isolation holds (or is not requested). */
export function checkServiceAccountIsolation(
  env: NodeJS.ProcessEnv,
  readFacts: () => ServiceAccountFacts = readServiceAccountFacts
): string | null {
  const required = env[TEAM_SERVICE_USER_ENV]?.trim()
  if (!required) {
    return null
  }
  const facts = readFacts()
  if (facts.platform === 'win32') {
    return `${TEAM_SERVICE_USER_ENV} is set, but service-account isolation is not supported on Windows.`
  }
  if (facts.username !== required) {
    return `Orca Team must run as the service account "${required}", but this process runs as "${facts.username}".`
  }
  if (facts.uid === 0) {
    return 'Orca Team must not run as root.'
  }
  const privileged = facts.groups.filter(
    (group) => PRIVILEGED_GROUPS.has(group) || group === '<unknown>' || group === 'gid:0'
  )
  if (privileged.length > 0) {
    return `The service account "${required}" must be unprivileged, but it belongs to: ${privileged.join(', ')}.`
  }
  const readable = parseProtectedPaths(env[TEAM_PROTECTED_PATHS_ENV]).filter(facts.canRead)
  if (readable.length > 0) {
    return `The service account "${required}" can read protected paths: ${readable.join(', ')}. Fix their permissions before serving.`
  }
  return null
}
