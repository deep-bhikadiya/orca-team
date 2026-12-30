# A program that Linux ends for lack of memory can't say so, and what started it often doesn't either: a Next.js
# dev server just goes back to the prompt. So the next prompt says it, in every terminal, because nothing here
# tells whose program it was.
if [ -n "${BASH_VERSION:-}" ]; then
  __orca_team_memory_note() {
    local status=$? key value now=
    while read -r key value; do
      [ "$key" != oom_kill ] || now=$value
    done 2>/dev/null </sys/fs/cgroup/memory.events
    if [ "${now:-0}" -gt "${__orca_team_ended:-${now:-0}}" ]; then
      echo 'Orca: the server ran out of memory, so a program here was ended. If yours stopped without an error, this is' \
        'probably why. Start it again, and stop what you no longer need.' >&2
    fi
    __orca_team_ended=$now
    return "$status"
  }
  __orca_team_memory_note
  PROMPT_COMMAND="__orca_team_memory_note${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
fi
