// Orca Team: which peers may say who the real client is. By default that is this machine (a tunnel
// running beside the server). Behind Docker the tunnel arrives from the network's gateway instead, so
// the operator names it; naming one stops trusting loopback, where members' own terminals run.
import { BlockList, isIP } from 'node:net'
import { normalizeSourceAddress } from '../../runtime/rpc/transports/websocket/source-admission/network-source-class'

export const TEAM_TRUSTED_PROXIES_ENV = 'ORCA_TEAM_TRUSTED_PROXIES'

export type TrustedProxies = (address: string | undefined) => boolean

function addProxy(list: BlockList, entry: string): void {
  const [address = '', prefix, ...rest] = entry.split('/')
  const version = isIP(address)
  const type = version === 6 ? 'ipv6' : 'ipv4'
  const max = version === 6 ? 128 : 32
  const bits = prefix === undefined ? max : /^\d+$/.test(prefix) ? Number(prefix) : Number.NaN
  // A /0 would let every client choose its own address.
  if (version === 0 || rest.length > 0 || !(bits >= 1 && bits <= max)) {
    throw new Error(`${TEAM_TRUSTED_PROXIES_ENV} has an invalid address: "${entry}".`)
  }
  list.addSubnet(address, bits, type)
}

/** Comma-separated addresses or CIDR ranges; unset trusts loopback only. Throws on a bad entry. */
export function parseTrustedProxies(value: string | undefined): TrustedProxies {
  const entries = (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
  const list = new BlockList()
  if (entries.length === 0) {
    addProxy(list, '127.0.0.0/8')
    addProxy(list, '::1')
  }
  entries.forEach((entry) => addProxy(list, entry))
  return (raw) => {
    const address = normalizeSourceAddress(raw)
    return address !== null && list.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')
  }
}
