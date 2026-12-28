#!/usr/bin/env bash
# Moves this team server, with everything in it, to another computer. Guide: docs/orca-team/move.md.
# Runs on the computer that has Docker, with the Bash 3.2 of macOS or any newer one.
set -euo pipefail
# macOS would add files of its own to the archive.
export COPYFILE_DISABLE=1

FROM="$PWD"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# What the packed file says about the server in it.
NOTE=.moved

usage() {
  cat <<'EOF'
Usage:
  ./move.sh pack [file] [--yes]        on the old computer: stop the server and save it in one file
  ./move.sh unpack <file> [--address <https://...>] [--port <number>]
                                       on the new computer: set the server up from that file
  ./move.sh undo                       on the old computer: go on with the server here after all
EOF
}

fail() {
  printf 'move: %s\n' "$*" >&2
  exit 1
}

full_path() {
  case "$1" in
    /*) printf '%s' "$1" ;;
    *) printf '%s/%s' "$FROM" "$1" ;;
  esac
}

setting() { sed -n "s/^$1=//p" "$2" | tail -1; }

change_setting() {
  (umask 077 && { grep -v "^$1=" .env || true; printf '%s=%s\n' "$1" "$2"; } >.env.new)
  mv .env.new .env
}

look_at_setup() {
  command -v docker >/dev/null || fail 'Docker is not installed on this computer.'
  docker info >/dev/null 2>&1 || fail 'Docker is not running. Start it, then try again.'
  [ -f .env ] || fail "There is no .env in $HERE, so this folder doesn't belong to a server yet."
  local config
  config="$(docker compose config)" || fail 'The settings in .env are not complete.'
  PROJECT="$(printf '%s\n' "$config" | sed -n 's/^name: //p')"
  IMAGE="$(docker compose config --images | head -1)"
  [ -n "$PROJECT" ] && [ -n "$IMAGE" ] || fail 'Docker Compose gave no name for this server.'
}

has_volume() { docker volume inspect "${PROJECT}_$1" >/dev/null 2>&1; }

# Runs a program of the image on the server's three volumes, with no network: <ro|rw> <user> <program> ...
on_volumes() {
  local mode="$1" user="$2" program="$3"
  shift 3
  docker run --rm -i --log-driver none --network none --user "$user" --workdir / --entrypoint "$program" \
    -v "${PROJECT}_home:/server/home:$mode" -v "${PROJECT}_data:/server/data:$mode" \
    -v "${PROJECT}_workspaces:/server/workspaces:$mode" "$IMAGE" "$@"
}

look_inside() { on_volumes rw orca node --no-warnings - /server <"$HERE/move-check.mjs"; }

show_contents() {
  echo "  People: $(setting people "$1")"
  echo "  Projects: $(setting projects "$1"), $(setting folders "$1") of them with their folder"
  echo "  Agent chats: $(setting chats "$1")"
  echo "  GitHub sign-ins that open: $(setting github "$1")"
  [ "$(setting key "$1")" = fits ] ||
    echo '  The key for saved sign-ins does not fit its machine ID, so people have to connect GitHub again.'
}

start_server() {
  docker compose up -d --wait && return
  # A busy computer can need longer than the health check allows, and the server goes on starting.
  local container state tries=0
  container="$(docker compose ps -aq orca)"
  while [ -n "$container" ] && [ $tries -lt 30 ]; do
    state="$(docker inspect --format '{{.State.Status}} {{.State.Health.Status}} {{.RestartCount}}' "$container")"
    case "$state" in
      'running healthy '*) return ;;
      'running '*' 0') [ $tries -gt 0 ] || echo 'The server needs longer to start. Waiting up to 5 minutes more.' ;;
      *) break ;;
    esac
    tries=$((tries + 1))
    sleep 10
  done
  docker compose logs --no-log-prefix --tail 15 >&2 || true
  return 1
}

pack() {
  local file='' yes=''
  while [ $# -gt 0 ]; do
    case "$1" in
      --yes) yes=1 ;;
      -*) usage >&2; exit 64 ;;
      *) [ -z "$file" ] || { usage >&2; exit 64; }; file="$(full_path "$1")" ;;
    esac
    shift
  done
  [ -n "$file" ] || file="$(dirname "$HERE")/orca-team-move-$(date +%Y-%m-%d-%H%M).tar.gz"
  case "$file" in "$HERE"/*) fail 'Save the file outside this folder, because the folder goes into it.' ;; esac
  [ ! -e "$file" ] || fail "$file is there already."
  [ -d "$(dirname "$file")" ] || fail "There is no folder $(dirname "$file")."

  look_at_setup
  for volume in home data workspaces; do
    has_volume "$volume" || fail "This computer has no volume ${PROJECT}_$volume, so there is no server to move."
  done

  local size free
  size="$(on_volumes ro 0 du -sk /server | awk '{print $1}')"
  free="$(df -Pk "$(dirname "$file")" | awk 'NR==2 {print $4}')"
  # Docker's own disk is often on the same one, and stops when that is full.
  [ "$free" -gt $((size + 2097152)) ] || fail "$(dirname "$file") has $((free / 1048576)) GB free, and this
needs up to $((size / 1048576 + 2)) GB. Name a file on another disk: ./move.sh pack /path/to/file.tar.gz"

  if [ -z "$yes" ]; then
    echo "This stops the server. Everyone's terminals and agents end, and it stays off here afterwards."
    printf 'Go on? Type yes: '
    local answer=''
    read -r answer || true
    [ "$answer" = yes ] || fail 'Nothing was changed.'
  fi

  docker compose stop
  [ -z "$(docker ps -q --filter "volume=${PROJECT}_data")" ] ||
    fail 'Another container still uses this data. Stop it first.'
  PART="$file.part"
  trap 'rm -f "$PART"; echo "The server is stopped, and all its data is still here. Start it with: ./move.sh undo" >&2' EXIT
  local note
  note="$(look_inside)"
  note="$note
version=$(setting ORCA_TEAM_VERSION .env)
processor=$(docker image inspect --format '{{.Architecture}}' "$IMAGE")
kilobytes=$size"

  echo "Packing $((size / 1048576 + 1)) GB or less. This can take a few minutes."
  # Through standard input and output, so that no folder of this computer is opened to a container, and
  # the file belongs to whoever runs this.
  (
    umask 077
    tar --no-xattrs --exclude "./$NOTE" -cf - . | on_volumes ro 0 bash -c '
      set -euo pipefail
      mkdir -p /pack/orca-team-docker && cd /pack
      tar -xpf - --no-same-owner -C orca-team-docker
      printf "%s\n" "$1" >"orca-team-docker/$2"
      # These say what ran on this computer. After a crash, another computer could take them for a server
      # that still runs, or that gave up starting, and would not start its own.
      tar --acls --numeric-owner --warning=no-file-ignored --anchored \
        --exclude=data/profile/.profile-state-access --exclude="data/profile/orcad.lock*" \
        --exclude="data/profile/serve-supervisor-brake.json*" --exclude=data/moved-away \
        -cf - orca-team-docker -C /server home data workspaces | gzip -1
    ' bash "$note" "$NOTE" >"$PART"
  ) || fail 'The file could not be written.'
  gzip -t "$PART" || fail 'The file is damaged.'
  mv "$PART" "$file"
  # The entrypoint looks for this, so that two copies of one team never run side by side.
  on_volumes rw orca sh -c 'date -u +%Y-%m-%d >/server/data/moved-away'
  trap - EXIT

  printf '%s\n' "$note" >"$HERE/$NOTE"
  echo
  echo "Packed: $file ($(du -h "$file" | awk '{print $1}'))"
  show_contents "$HERE/$NOTE"
  rm -f "$HERE/$NOTE"
  cat <<EOF

The file holds every sign-in and all projects in readable form. Copy it only over a safe connection, and
delete it when the move is done.

On the new computer, with Docker running and the file copied there:

  mkdir -p ~/orca-team-server && cd ~/orca-team-server
  tar -xzf /path/to/$(basename "$file") orca-team-docker
  ./orca-team-docker/move.sh unpack /path/to/$(basename "$file")

The server here is off now and stays off. Nothing was deleted. To go on with it instead: ./move.sh undo
EOF
}

unpack() {
  local file='' address='' port=''
  while [ $# -gt 0 ]; do
    case "$1" in
      --address) address="${2:-}"; shift ;;
      --port) port="${2:-}"; shift ;;
      -*) usage >&2; exit 64 ;;
      *) [ -z "$file" ] || { usage >&2; exit 64; }; file="$(full_path "$1")" ;;
    esac
    [ $# -gt 0 ] || { usage >&2; exit 64; }
    shift
  done
  [ -n "$file" ] || { usage >&2; exit 64; }
  [ -r "$file" ] || fail "There is no file $file."
  [ -f "$NOTE" ] || fail "Run the move.sh that is in the file: tar -xzf $file orca-team-docker"
  case "$address" in '' | http://* | https://*) ;; *) fail 'The address must start with https://' ;; esac
  case "$port" in *[!0-9]*) fail 'The port must be a number.' ;; esac

  look_at_setup
  local volume here there suffix='' name
  for volume in home data workspaces; do
    ! has_volume "$volume" || fail "This computer already has a server's data (volume ${PROJECT}_$volume). It was left alone."
  done
  here="$(docker info --format '{{.Architecture}}' | sed -e 's/aarch64/arm64/' -e 's/x86_64/amd64/')"
  there="$(setting processor "$NOTE")"
  case "$here" in
    arm64) ;;
    amd64) suffix=_X64 ;;
    *) fail "There is no server for this computer's processor ($here)." ;;
  esac
  # The .env of a server that was updated from an older release can lack the lines for x64.
  for name in ORCA_TEAM_SERVER_URL$suffix ORCA_TEAM_SERVER_SHA256$suffix; do
    [ -z "$(setting "$name" .env)" ] || continue
    [ "$(setting ORCA_TEAM_VERSION .env)" = "$(setting ORCA_TEAM_VERSION .env.example)" ] &&
      [ -n "$(setting "$name" .env.example)" ] ||
      fail "This version of the server has nothing for this computer's processor ($here). Update the old server first."
    change_setting "$name" "$(setting "$name" .env.example)"
  done

  echo 'Checking the file.'
  gzip -t "$file" || fail 'The file is damaged or not complete. Copy it again. Nothing was changed.'

  [ -z "$address" ] || change_setting ORCA_TEAM_PUBLIC_ADDRESS "$address"
  [ -z "$port" ] || change_setting ORCA_TEAM_PORT "$port"

  docker image inspect "$IMAGE" >/dev/null 2>&1 || docker compose build

  # From here on, a failure takes away only the volumes that this run made.
  trap 'docker compose down -v >/dev/null 2>&1; echo "The move stopped, and what it had set up here was removed. The file is unchanged." >&2' EXIT
  docker compose create --no-build
  local free
  free="$(on_volumes ro 0 df -Pk /server/data | awk 'NR==2 {print $4}')"
  [ "$free" -gt "$(setting kilobytes "$NOTE")" ] ||
    fail "Docker has $((free / 1048576)) GB free here, and the server needs $(($(setting kilobytes "$NOTE") / 1048576 + 1)) GB."
  echo 'Unpacking. This can take a few minutes.'
  on_volumes rw 0 tar --acls --numeric-owner -xpzf - -C /server home data workspaces <"$file"

  local now
  now="$(look_inside)"
  [ "$now" = "$(grep -E '^(people|projects|folders|chats|github|key)=' "$NOTE")" ] || {
    printf 'Packed:\n%s\nHere:\n%s\n' "$(cat "$NOTE")" "$now" >&2
    fail 'Something is missing here.'
  }
  trap - EXIT

  start_server || fail "All data is in place, but the server didn't start. Fix what the lines above say, then run
docker compose up -d --wait in $HERE"
  echo
  echo "The server runs on this computer now, with everything that was packed:"
  show_contents "$NOTE"
  [ "$here" = "$there" ] || cat <<EOF

This computer has another type of processor ($here, not $there). Programs that people installed themselves
have to be installed again, also node_modules with compiled parts and Python environments. How:
https://github.com/deep-bhikadiya/orca-team/blob/main/docs/orca-team/move.md#another-type-of-processor
EOF
  cat <<EOF

Next:
  1. Open http://127.0.0.1:$(setting ORCA_TEAM_PORT .env)/ here. You should see the sign-in page.
  2. Bring $(setting ORCA_TEAM_PUBLIC_ADDRESS .env) to this computer, for example by moving the tunnel.
  3. When everyone can work again, delete $file. It holds every sign-in.
EOF
}

undo() {
  look_at_setup
  has_volume data || fail 'There is no server here.'
  on_volumes rw orca rm -f /server/data/moved-away
  # If someone tried to start it, Docker still waits longer and longer between its own tries.
  docker compose stop
  start_server || fail "The server didn't start. The lines above say why."
  echo 'The server runs here again. Now make sure that no copy of it runs on another computer.'
}

cd "$HERE"
command="${1:-}"
[ $# -eq 0 ] || shift
case "$command" in
  pack) pack "$@" ;;
  unpack) unpack "$@" ;;
  undo) [ $# -eq 0 ] || { usage >&2; exit 64; }; undo ;;
  -h | --help) usage ;;
  *) usage >&2; exit 64 ;;
esac
