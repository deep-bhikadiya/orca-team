#!/bin/sh
# Starts the team server as the unprivileged orca user, applying the firewall first when it is on.
set -eu
IMAGE_PATH=$PATH
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

refuse() {
  echo "orca-team: $1" >&2
  exit 78
}

if [ "${ORCA_TEAM_FIREWALL:-0}" = 1 ] && [ -z "${ORCA_TEAM_FIREWALL_APPLIED:-}" ]; then
  # Only root with NET_ADMIN can set the rules, so the container starts that way and gives it up here,
  # for good, before anything of the team's runs.
  [ "$(id -u)" = 0 ] || refuse "ORCA_TEAM_FIREWALL=1 needs compose.firewall.yaml, which lets the entrypoint set the rules."
  /usr/local/lib/orca-team/firewall.sh || refuse "the firewall rules could not be applied, so the server was not started."
  export ORCA_TEAM_FIREWALL_APPLIED=1 PATH="$IMAGE_PATH"
  exec setpriv --reuid=orca --regid=orca --init-groups --inh-caps=-all --ambient-caps=-all \
    --bounding-set=-all --no-new-privs "$0" "$@"
fi

[ "$(id -u)" != 0 ] || refuse "the server must not run as root."
unset ORCA_TEAM_FIREWALL_APPLIED
umask 077
export HOME=/home/orca NPM_CONFIG_PREFIX=/home/orca/.local

mkdir -p "$HOME/.orca" "$HOME/.local/bin" "$ORCA_USER_DATA_PATH"
if [ ! -s "$HOME/.orca/machine-id" ]; then
  tr -d - </proc/sys/kernel/random/uuid >"$HOME/.orca/machine-id"
fi

if [ "${1:-} ${2:-}" = "orca-ide serve" ]; then
  # Held until this container ends, so no second server can use the same data.
  exec 9>>/data/container.lock
  flock -n 9 || refuse "another container is already running a server on these volumes."
  # A container that was killed leaves this behind, and the next one can't tell that its owner is gone.
  rm -f "$ORCA_USER_DATA_PATH/orcad.lock"
fi

export PATH="$HOME/.local/bin:$IMAGE_PATH"
unset IMAGE_PATH
exec tini -- "$@"
