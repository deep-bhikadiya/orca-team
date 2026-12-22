#!/bin/sh
# Blocks new connections from the container to the host and to private networks; the internet stays
# open. Replies to visitors still leave, because they belong to connections that came in.
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin

# Comma-separated IPv4 addresses or ranges to allow anyway, such as a Git server on the local network.
allow=""
if [ -n "${ORCA_TEAM_FIREWALL_ALLOW:-}" ]; then
  case "$ORCA_TEAM_FIREWALL_ALLOW" in
    *[!0-9./,]*) echo "orca-team: ORCA_TEAM_FIREWALL_ALLOW takes IPv4 addresses or ranges only." >&2; exit 1 ;;
  esac
  allow="ip daddr { $ORCA_TEAM_FIREWALL_ALLOW } accept"
fi

# Its own table: Docker keeps the rules for its DNS server in this network namespace too.
nft -f - <<RULES
table inet orca_team
delete table inet orca_team
table inet orca_team {
  chain output {
    type filter hook output priority filter; policy accept;
    oifname "lo" accept
    ct state established,related accept
    $allow
    # Private, shared, link-local (with cloud metadata), test and multicast ranges. Docker Desktop
    # and OrbStack put the host inside these.
    ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.168.0.0/16, 198.18.0.0/15, 224.0.0.0/3 } reject with icmpx admin-prohibited
    ip6 daddr { ::/128, ::ffff:0:0/96, 64:ff9b::/96, fc00::/7, fe80::/10, ff00::/8 } reject with icmpx admin-prohibited
  }
}
RULES
nft list table inet orca_team >/dev/null
