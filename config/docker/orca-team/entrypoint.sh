#!/bin/sh
# Starts the team server as the unprivileged orca user, applying the firewall first when it is on.
set -eu
IMAGE_PATH=$PATH
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

refuse() {
  echo "orca-team: $1" >&2
  exit 78
}

if [ "${ORCA_TEAM_FIREWALL:-0}${ORCA_TEAM_ACCOUNTS:-0}" != 00 ] && [ -z "${ORCA_TEAM_ROOT_DONE:-}" ]; then
  # Only root can do the setup below, so the container starts that way and gives it up here, for good,
  # before anything of the team's runs.
  if [ "${ORCA_TEAM_FIREWALL:-0}" = 1 ]; then
    [ "$(id -u)" = 0 ] || refuse "ORCA_TEAM_FIREWALL=1 needs compose.firewall.yaml, which lets the entrypoint set the rules."
    /usr/local/lib/orca-team/firewall.sh || refuse "the firewall rules could not be applied, so the server was not started."
  fi
  export ORCA_TEAM_ROOT_DONE=1
  if [ "${ORCA_TEAM_ACCOUNTS:-0}" = 1 ]; then
    [ "$(id -u)" = 0 ] || refuse "ORCA_TEAM_ACCOUNTS=1 needs compose.accounts.yaml, which lets the server start people's programs under their own accounts."
    export PATH="$IMAGE_PATH"
    # The server may stop people's programs, and nothing more. Changing account stays possible only
    # through orca-as, which is why no-new-privs is off here; orca-as turns it on for every program.
    exec /usr/bin/setpriv --reuid=orca --regid=orca --init-groups --inh-caps=-all,+kill \
      --ambient-caps=-all,+kill --bounding-set=-all,+setuid,+setgid,+kill "$0" "$@"
  fi
  export PATH="$IMAGE_PATH"
  exec /usr/bin/setpriv --reuid=orca --regid=orca --init-groups --inh-caps=-all --ambient-caps=-all \
    --bounding-set=-all --no-new-privs "$0" "$@"
fi

[ "$(id -u)" != 0 ] || refuse "the server must not run as root."
unset ORCA_TEAM_ROOT_DONE
umask 077
export HOME=/home/orca NPM_CONFIG_PREFIX=/home/orca/.local

mkdir -p "$HOME/.orca" "$HOME/.local/bin" "$ORCA_USER_DATA_PATH"
if [ ! -s "$HOME/.orca/machine-id" ]; then
  tr -d - </proc/sys/kernel/random/uuid >"$HOME/.orca/machine-id"
fi

if [ "${ORCA_TEAM_ACCOUNTS:-0}" = 1 ]; then
  # Never fall back to one shared account: check that a program really starts as someone else.
  # From a folder that everyone can use: orca-as starts nothing where the account can't be.
  [ "$(cd / && /usr/local/lib/orca-team/orca-as 20001 -- /usr/bin/id -u 2>/dev/null)" = 20001 ] ||
    refuse "people's own accounts don't work in this container, so the server was not started. Start it with compose.accounts.yaml."
fi
if [ "${ORCA_TEAM_OWN_VIEW:-0}" = 1 ]; then
  [ "${ORCA_TEAM_ACCOUNTS:-0}" = 1 ] || refuse "ORCA_TEAM_OWN_VIEW=1 needs compose.accounts.yaml as well."
  [ "$(cd / && /usr/local/lib/orca-team/orca-as 20001 -- /usr/bin/bwrap --unshare-user --unshare-pid \
    --disable-userns --ro-bind / / --proc /proc -- /usr/bin/id -u 2>/dev/null)" = 20001 ] ||
    refuse "this computer's Docker doesn't allow a view of their own for people's programs, so the server was not started. Start it with compose.own-view.yaml, or take that out of COMPOSE_FILE."
fi

if [ "${1:-} ${2:-}" = "orca-ide serve" ]; then
  # move.sh leaves this on the old computer, so that two copies of one team never run side by side.
  [ ! -e /data/moved-away ] || refuse "this server was packed on $(cat /data/moved-away) to move to another computer, so it stays off here. To go on with it here instead, run ./move.sh undo."
  # Held until this container ends, so no second server can use the same data.
  exec 9>>/data/container.lock
  flock -n 9 || refuse "another container is already running a server on these volumes."
  # A container that was killed leaves this behind, and the next one can't tell that its owner is gone.
  rm -f "$ORCA_USER_DATA_PATH/orcad.lock"
fi

export PATH="$HOME/.local/bin:$IMAGE_PATH"
unset IMAGE_PATH
exec tini -- "$@"
