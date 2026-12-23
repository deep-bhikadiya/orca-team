# Separate accounts for each person

By default every terminal and agent on the team server runs as the same Linux account. Orca hides the
projects a member doesn't have, but a program that member starts can still open them on disk.

With separate accounts on, each person's terminals, and the agents in them, run under an account of their
own. Each project has an account too, and its agent chats run under that one. A project's folder opens only
for its own account and for the people who have the project. The system refuses everyone else, so it doesn't
matter what somebody asks an agent to do.

This needs the [Docker setup](docker.md). It is off until you turn it on.

## What each person can open

|                               | Their own work | Projects they have | Other projects | Other people's home folders | The server's own data |
| ----------------------------- | -------------- | ------------------ | -------------- | --------------------------- | --------------------- |
| Member, in a terminal         | yes            | read and change    | no             | no                          | no                    |
| Owner or admin, in a terminal | yes            | every project      | –              | no                          | no                    |
| Agent chat, whoever writes    | –              | only the chat's    | no             | no                          | no                    |

This covers terminals, Claude, Codex and other agents, everything those start, and worktrees. Orca's own
file and Git actions in a project run under an account that belongs to that project, so a link, a Git
hook or a filter in one project can't reach another.

The folders around projects, such as `/home/orca/orca/projects`, can be passed through but not changed.
Only the owner and admins can list them, because the names in them show everyone's projects. Members can
list the folder that holds the worktrees of a project they have, as long as nothing else is in it. A
folder with more folders of projects inside it can't be listed by anyone. In the others, `ls` says "Permission
denied".

When someone loses a project, its folder closes to them and the server stops whatever they still have
running in it, usually within a few seconds. Their work in other projects goes on. If a program of
theirs keeps the server from finishing that, everything they have running is stopped. When someone is
suspended or removed, everything they have running is stopped.

## Agent chats

A chat belongs to its project, and its agent can reach that project and nothing else. That is the same
whoever started it and whoever writes in it, the owner included. For work across several projects, use an
agent in a terminal.

- **GitHub.** Git and GitHub act as the person who wrote the last message. The agent never sees anyone's
  sign-in, so there is no `$GH_TOKEN` in a chat. Approving something doesn't change who it acts as. After a
  message that no person wrote, such as one from another agent, it acts as nobody.
- **Settings.** Chats don't use your own Claude and Codex settings, memory, skills and MCP servers, your SSH
  keys, or logins such as `~/.npmrc`. What is in the project's folder counts, such as its `CLAUDE.md`,
  `AGENTS.md` and `.claude` folder. An agent in a terminal keeps all of yours.
- **One home folder for each project.** Its chats share it, so one chat can read what another left there.
  Orca puts a short note for the agents in it, about what they can reach here.
- **A chat outside a project** can't run: "This chat has no project folder of its own". Start it in a
  project, or use a terminal.
- **`orca` commands** that an agent in a chat runs stand for nobody.

**Forking** a chat works for everyone who has the project. The copy stays in the same project.

**Continuing a chat in a terminal** gives you a copy of the conversation in your own home folder. The chat
keeps its own, so neither sees what the other does next. The agent in the terminal runs as you, with your
own settings and projects. If you have an earlier copy and went on with it, that one stays too, with a name
that ends in `.jsonl.old`, or `.jsonl.old.2` and so on. To go on with it, give it back its old name.

**Opening a conversation from a terminal as a chat** moves it to the project, where everyone who has the
project can read it. You can do that with your own conversations only, and with a Codex conversation only in
the project it was held in. Your old copy of a Claude conversation gets another name, ending in
`.jsonl.moved`, so that `claude --resume` doesn't go on with it by mistake.

## What stays shared

- **The AI sign-ins.** Everyone's agents use the team's Claude and Codex accounts, including those added
  in Orca, so a program someone starts can read those sign-ins. Give project access only to people you
  trust with them. After you choose another account, new terminals and agents use it; open ones keep the
  one they started with.
- **What people already took.** Closing a project doesn't take back copies someone made of its files, or
  changes they made while they had it, including to its Git hooks. Look at those when somebody leaves on
  bad terms.
- **A shared project.** People who have the same project can change each other's files in it. A hook that
  one of them adds also runs when another one commits or pushes.
- **The network, processor time and memory** of the container. People can see that others' programs are
  running, but not look into them.

## What the container may do

Without separate accounts the container has no administrator rights at all. With them:

- The container starts as root to prepare the folders, then gives that up before the server starts.
- One small program, `orca-as`, may change account. Only the server can run it, it can only become one of
  the people's or projects' accounts, and it gives up every right before it starts the person's program.
- The server itself keeps one right: ending people's programs.
- `no-new-privileges` is off for the container, because `orca-as` needs that. Programs people start have
  it on.

A serious mistake in `orca-as` could open everything inside the container. The firewall between the
container and your computer or network doesn't change.

## Turning it on

Each project needs a folder of its own under `/workspaces` or `/home/orca/orca`. A project somewhere
else, such as `/home/orca` itself, stays closed to everyone's terminals and agents until you move it. So
does a folder that holds everyone's projects, such as `/home/orca/orca/projects`, when it was added as a
project too; the projects in it open as usual. The server's log names those.

1. Ask people to finish what they are doing. Their terminals and agents stop during the restart.
2. [Back up](docker.md#backup) the three volumes.
3. In `.env`, add `:compose.accounts.yaml` to the end of `COMPOSE_FILE`. It must be the last one:

   ```
   COMPOSE_FILE=compose.yaml:compose.firewall.yaml:compose.accounts.yaml
   ```

4. Start the server again:

   ```bash
   docker compose up -d --wait
   ```

5. Check the log for folders that stay closed:

   ```bash
   docker compose logs orca | grep '\[team\]'
   ```

6. Open a terminal in a project and run `id -un`. It answers with an account such as `p20002`, not `orca`.

People keep their Orca accounts, projects, roles and passwords. Their terminals start with a new, empty
home folder, so tools and shell settings someone installed in the old shared home aren't there. Earlier
Claude and Codex chats go on with what they know: the next message moves the chat's conversation to its
project. Of agents that ran in a terminal, only the
owner's conversations move along. The shared AI sign-ins stay signed in.

Files people attached to a chat before this can't be opened by their agents afterwards. Attach them again.

Orca pushes and fetches as the person who asked, with the GitHub account they connected. An SSH key in
the server's home folder no longer works for that.

## Updating from v0.1.10

Chats ran under the account of whoever started them until v0.1.10. Now each runs under its project's. Nothing
has to be done for that. With the first message after the update, Orca moves the chat's conversation to the
project, and the agent goes on with everything it knew. If the server is restarted in the middle of a move,
the next message finishes it. If a move fails, the chat says so and nothing is lost; try again, or look in the
log.

The old copies stay in the home folder of the person who started the chat. Claude's end in `.jsonl.moved`
there. Orca doesn't use them again.

### Going back to v0.1.10

v0.1.10 looks for conversations in people's own home folders. Without the command in step 3 it goes on from
an old copy, or doesn't find newer chats at all.

1. Ask people to finish what they are doing, and stop the server:

   ```bash
   cd ~/orca-team-server/orca-team-docker && docker compose stop
   ```

2. Put the folder of the version before back, but don't start it yet:

   ```bash
   cd ~/orca-team-server && rm -rf orca-team-docker.newer && mv orca-team-docker orca-team-docker.newer && mv orca-team-docker.previous orca-team-docker && cd orca-team-docker
   ```

3. Give the conversations back, and remove the list of moved chats. Paste all of it at once:

   ```bash
   docker compose run --rm -T --no-deps --user 0 --cap-add CHOWN --cap-add DAC_OVERRIDE --entrypoint sh orca <<'EOF'
   moved=/home/orca/.orca/moved-chats
   # Runs as the person, so that nothing in their home can lead it elsewhere.
   export SAVE='umask 077
     mkdir -p -- "${1%/*}"
     rm -rf -- "$1.new"
     cat >"$1.new"
     [ ! -e "$1" ] || cmp -s -- "$1.new" "$1" || mv -- "$1" "$1.$(date +%s).old"
     mv -f -- "$1.new" "$1"'
   [ ! -d "$moved" ] || find "$moved" -type f -exec sh -c '
     for note do
       file=${note#"$0"/}
       person=${file%%/*}
       file=${file#*/}
       now=/home/orca/$file
       [ -f "$now" ] || continue
       if setpriv --reuid "$person" --regid "$person" --clear-groups \
         sh -euc "$SAVE" sh "/home/orca/people/$person/home/$file" <"$now"; then
         chown "$person:$person" "$now" && rm -- "$note"
       else
         echo "This one stays with the server: $now" >&2
       fi
     done' "$moved" {} +
   find /home/orca/.claude/projects /home/orca/.codex/sessions -xdev -type f -uid +29999 -exec chown orca:orca {} +
   find /home/orca/people -xdev -type f -uid -30000 \
     '(' -path '/home/orca/people/3*/home/.claude/projects/*' -o -path '/home/orca/people/3*/home/.codex/sessions/*' ')' -delete
   rm -f /data/profile/orca-team/chat-moves.json
   EOF
   ```

   Whoever had a conversation before the update gets all of it back, also what others wrote in the chat since,
   and also when they no longer have the project. The server keeps the newer ones and hands each to the person
   who started the chat, when the chat goes on.

4. Start it:

   ```bash
   docker compose up -d --wait
   ```

Each chat then goes on for the person who started it, with everything that was said, also one that was made
after the update or opened from a terminal conversation. There are two exceptions, both with Codex:

- A chat that was rewound after the update may go on from before the rewind.
- A chat that was forked after the update goes on only once its person has sent a message in the chat it was
  forked from. If somebody else started that one, it can't go on in v0.1.10. After updating again, send a
  message in that one first.

You can update again later with the usual steps. The first message then moves each chat to its project once
more, with what was said in between.

## Turning it off

1. Remove `:compose.accounts.yaml` from `COMPOSE_FILE`.
2. Ask people to finish what they are doing.
3. Projects now have files that belong to several accounts, which the server can't change with
   accounts off. Stop it, give everything in the projects back to it, and start it again:

   ```bash
   docker compose stop
   ```

   ```bash
   docker compose run --rm --no-deps --user 0 --cap-add CHOWN --cap-add FOWNER --cap-add DAC_OVERRIDE --entrypoint sh orca -c 'for d in /workspaces /home/orca/orca; do [ -d "$d" ] || continue; setfacl -R -P -b "$d" && chown -hR orca:orca "$d" && chmod -R u+rwX,go-rwx "$d"; done'
   ```

   ```bash
   docker compose up -d --wait
   ```

Work in the projects, conversations and the shared AI sign-ins stay. What people kept in their own home
folders stays on disk under `/home/orca/people`, but their terminals use the shared home again. You can
turn separate accounts on again later in the same way as the first time.

Everything under [What the shared service account means for trust](team-sign-in.md#what-the-shared-service-account-means-for-trust)
applies again while they are off.

## Backing up and restoring

Files now belong to several accounts, so a backup must keep owners and access lists.

The steps in [docker.md](docker.md#backup) do that: both `tar` commands have `--acls --numeric-owner`. A
backup made without `--acls` still has all files, but after restoring it, turn separate accounts off and
on again as above, so that the server sets the access lists anew.

## When something is wrong

| What you see                                                         | What to do                                                                                                                    |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| "the server does not know whose account to use"                      | The person is suspended, or their account isn't ready yet. Try again after a few seconds, then look at the log.               |
| "This project's folder is not open yet"                              | The server is still starting, or the folder stays closed. Try again after a moment, then look for the folder in the log.      |
| "This chat has no project folder of its own"                         | The chat is outside a project, in a folder that spans several, or in one that stays closed. The log names closed folders.     |
| "This chat's saved conversation could not be moved to its project"   | The log says which file. The conversation is still where it was, so try again once that is fixed.                             |
| "Part of this chat's saved conversation is missing in its project"   | A program in the project removed or replaced it. The chat may still go on in Orca, but not in a terminal.                     |
| "This chat's folder leads out of its project"                        | Someone put a link in place of the chat's folder. Remove the link, or start the chat in another workspace.                    |
| "This conversation belongs to someone else"                          | Only the person who had it in a terminal can open it as a chat.                                                               |
| "this account can't use the folder it was to start in"               | The person doesn't have that project, or its folder stays closed. Look for the folder in the log.                             |
| "people's own accounts don't work in this container"                 | `compose.accounts.yaml` must be the last file in `COMPOSE_FILE`.                                                              |
| A log line says a folder "is not opened to people's own accounts"    | Move the project to a folder of its own under `/workspaces`.                                                                  |
| A log line says a folder "is owned by account …, so it stays closed" | Someone made that folder by hand. Add it again from Orca, or give it back to the server with the command below, then restart. |

```bash
docker compose run --rm --no-deps --user 0 --cap-add CHOWN --cap-add DAC_OVERRIDE --entrypoint chown orca -hR orca:orca /workspaces/example
```
