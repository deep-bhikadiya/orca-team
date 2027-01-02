# Separate accounts for each person

By default every terminal and agent on the team server runs as the same Linux account. Orca hides the
projects a member doesn't have, but a program that member starts can still open them on disk.

With separate accounts on, each person's terminals run under an account of their own. Each project has an
account too, and its agent chats run under that one. So do each person's [chats without a
project](#chats-without-a-project). Agents run [in chats only](agents-in-chats.md). A project's folder opens only
for its own account and for the people who have the project. The system refuses everyone else, so it doesn't
matter what somebody asks an agent to do.

This needs the [Docker setup](docker.md). It is off until you turn it on.

## What each person can open

|                               | Their own work | Projects they have | Other projects | Other people's home folders | The server's own data |
| ----------------------------- | -------------- | ------------------ | -------------- | --------------------------- | --------------------- |
| Member, in a terminal         | yes            | read and change    | no             | no                          | no                    |
| Owner or admin, in a terminal | yes            | every project      | –              | no                          | no                    |
| Agent chat, whoever writes    | –              | only the chat's    | no             | no                          | no                    |
| Bot                           | its own home   | no                 | no             | no                          | no                    |

This covers terminals, chats with Claude, Codex and other agents, everything those start, and worktrees. Orca's own
file and Git actions in a project run under an account that belongs to that project, so a link, a Git
hook or a filter in one project can't reach another.

The folders around projects, such as `/home/orca/orca/projects`, can be passed through but not changed.
Only the owner and admins can list them, because the names in them show everyone's projects. Members can
list the folder that holds the worktrees of a project they have, as long as nothing else is in it. A
folder with more folders of projects inside it can't be listed by anyone. In the others, `ls` says "Permission
denied".

### Who can see what

- **A project's chats:** everyone who has the project, which the owner and admins always do, and nobody else.
  All of them can read, write, answer, approve, change the model or permission mode, rewind, stop, rename and
  delete.
- **A chat without a project:** the person who started it, the owner and admins.
- **A terminal:** the person who started it, the owner and admins, and members an admin
  shared it with.
- **A file that someone imports into a project with the app:** everyone who has the project, even if it was private on
  that person's computer.
- **The files that chats leave in their home folder:** every chat of the same project.
- **A conversation with an agent in a terminal, from before agents moved to chats:** the person who had it. Once they
  open it as a chat, everyone who has the project.
- **Someone's GitHub sign-in:** programs in that person's own terminals. No chat, and nobody else.
- **The team's Claude and Codex sign-ins:** every chat, and no terminal. See [What stays shared](#what-stays-shared).

### When someone loses a project

- Its folder closes to them, and the server stops whatever they still have running in it, usually within a
  few seconds. Their work in other projects goes on. If a program of theirs keeps the server from finishing
  that, everything they have running is stopped.
- Their open chats of that project close, and they can't read or write in them any more.
- Everything the project's chats have running is stopped too, whoever asked for it: all of it runs under one
  account, so nobody can tell whose it was. A reply that was being written breaks off. The chats go on with
  the next message, and new ones wait until this is done.
- The chats' home folder is cleared, except for the conversations. So no setting, hook or tool that someone
  left there stays behind.
- Files in the project that are also reachable from outside it, by a second name on the disk, become files of
  their own.

The same happens in all of their projects when someone is suspended or removed, and everything they have
running is stopped. Taking a project off the server stops what its chats have running as well.

## Agent chats

A chat belongs to its project, and its agent can reach that project and nothing else. That is the same
whoever started it and whoever writes in it, the owner included. For work across several projects, use a chat
in each.

- **GitHub.** Git and GitHub act as the person who wrote the last message, and commits carry their name.
  Words typed with an answer or a decline count as a message; just approving something doesn't. After a
  message that no person wrote, such as one from another agent, it acts as nobody. Which repositories this
  goes for is [your choice](#linking-a-projects-github-repository).
- **One home folder for each project.** Its chats share it, so one chat can read what another left there.
  Orca puts a short note for the agents in it, about what they can reach here.
- **`.env` files.** Agents tend to make these private with `chmod 600`, which would keep out the people who have the
  project. Orca opens the ones that a chat made to everyone who has the project: when the agent stops, and when a
  terminal or chat starts in that folder. Other private files stay as they are.

### Linking a project's GitHub repository

In a project, people's GitHub accounts are used only for the repositories linked to it. Everything else on
GitHub can only be read there if it is public, and nothing can be pushed to it.

1. Connect your GitHub account under **Settings › Your account**, if you haven't
   ([steps](team-sign-in.md#each-persons-own-github-account)).
2. Open the project's menu in the sidebar and choose **GitHub repositories**. It lists the ones that the
   project's Git remotes and submodules name.
3. Choose **Link** next to the right one.

A project cloned in Orca is linked by itself, if the person who cloned it had connected an account that can
open the repository. One cloned in a terminal is not.

- **Who may link:** everyone who has the project can link its `origin` while nothing is linked yet. After
  that, linking another one or unlinking takes the owner, or an admin who may choose projects, because an
  agent could change what `origin` is.
- **Pushing:** if your account can't push to the repository, it is linked as **Read only**. Someone whose
  account can push chooses **Allow pushing** there.
- **Each person still needs their own access.** A link never lets anyone do more on GitHub than their own
  account can.
- **What `gh` can do in a chat:** issues, pull requests, reviews, releases, checks and workflow runs of linked
  repositories. Not settings, secrets, people's access, or other repositories.
- **Orca's own Git buttons** follow the links too, with the account of whoever clicked. Git in a terminal
  doesn't: it uses that person's account for everything it can open.

The activity log under **Settings › Team** shows who linked or unlinked a repository, what was pushed from the
project, what its chats changed on GitHub, and as whom.

If somebody else writes in a chat, or its last writer loses the project, while a push or upload is still
being sent, it stops. The agent can run it again, as whoever wrote last.

### What chats can't use

For work that needs one of these, run the command yourself in a terminal.

- Other projects, and people's home folders.
- Your own Claude and Codex settings, memory, skills and MCP servers. What is in the project's folder counts,
  such as its `CLAUDE.md`, `AGENTS.md` and `.claude` folder.
  The connectors of the Claude account that the server is signed in to are different: every chat gets
  them. Disconnect the ones you don't want to share in that account's settings on claude.ai.
- Your SSH keys, and logins such as `~/.npmrc`. A GitHub remote with an SSH address works all the same.
- `$GH_TOKEN`: the agent never sees anyone's sign-in. Scripts that need it fail. Cargo's own Git and tools
  like pre-commit only reach public repositories.
- Private repositories outside github.com.
- A dev server that runs in a terminal: a chat can open it, but not stop it or give a preview link to it. The other
  way round, everyone with the project can preview what a chat started, and end it if it was started with
  `orca-preview`.
- `orca` commands: an agent in a project's chat stands for nobody, so there they can only report on work that the chat
  was given, such as by a [bot](#bots). Only [`orca-preview`](previews.md#asking-an-agent-for-a-link) counts for whoever
  wrote last in the chat. A bot's own chats can use `orca` for the bot's person.

A chat in a folder that spans several projects can't run at all: "This chat has no folder of its own". Start
it in one of the projects.

### Chats without a project

Choose **Chat** on the start page, or **No project** on the phone. Everyone can, for a question or for work that
belongs to no project.

- **Where it runs:** in a new folder of its own, under `/home/orca/orca/no-project`. Its agent can't reach any
  project.
- **Who can open it:** the person who started it, the owner and admins.
- **What a person's chats share:** they run under one account and have one home folder. So one of them can read what
  another left there, and no chat of anyone else can.
- **GitHub:** no repository is linked to it, so its agent can only read public ones. For more, use a chat in a
  project.
- **Older ones:** those started while separate accounts were off, or before this worked, can still be read but
  can't go on. Start a new one.

### pnpm

Each project has a pnpm store of its own, in `.git/orca-pnpm-store`. Its chats, worktrees and terminals share
it, because pnpm refuses a `node_modules` folder that was made with another store.

Run pnpm for a project in a terminal that you opened in that project. A terminal keeps the store of the
project it started in, also after you go to another folder. If pnpm says that it wants to use another store,
or stops with `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`, reinstall there with `CI=true pnpm install`.

### Forking, and conversations from terminals

**Forking** a chat works for everyone who has the project. The copy stays in the same project.

**Opening a conversation from a terminal as a chat** is for the ones people had before agents moved to chats. It moves
the conversation to the project, where everyone who has the
project can read it. You can do that with your own conversations only, and with a Codex conversation only in
the project it was held in. Your old copy of a Claude conversation gets another name, ending in
`.jsonl.moved`.

## Bots

What bots may do on any team server is in [bots.md](bots.md). Here each bot has an account of its own, like a project,
and so does each group of bots. Its home is a folder in `/home/orca/orca/bots`. Only the bot's person, the owner and
admins can open that, and only the owner and admins can list whose bots there are.

- **Work in a project** goes to a worker that the bot starts there, which runs under the project's account. The
  bot itself can't open projects.
- **Skills from a project** reach the bot as copies that only it can read. They follow the project: a changed
  skill is there with the next message. Links that lead out of the project are left out.
- **Links out of the home don't work for Orca.** If a bot replaces its `MEMORY.md` or another of its files with a
  link to somewhere else, Orca leaves that alone and says so.
- **When an admin is added or demoted,** bots work on. A former admin can't open them any more, except their own. What
  an admin had somebody's bot set up before stays with the bot.
- **When the bot's person is suspended or removed,** what the bot has running is stopped. Its account's own home
  folder is cleared, except for the conversations. Its `SOUL.md`, memory and other files stay.
- **When a bot is deleted,** the same happens, and its files go too if you choose that.

Bots from before v0.1.18, or from before you turned separate accounts on, move to `/home/orca/orca/bots` at the first
start, with their files, tools and chats. Their old folders are kept in `/data/profile/bots-moved`, and you can delete
those once the bots work. If a bot can't be moved, it stays where it was and can't work. The log says why, and the next
start tries again. If you go back to v0.1.17 or older, bots don't find their memory and skills until you update again.

## Hiding the rest of the server

Separate accounts refuse what someone may not open, but a member can still walk up to `/`, list the system's
folders, and see the commands that others are running. Add `:compose.own-view.yaml` at the end of
`COMPOSE_FILE` to hide that too, and run `docker compose up -d`. It restarts the server.

Members' terminals and all chats then start in a view of their own, made by
[bubblewrap](https://github.com/containers/bubblewrap). It holds their projects, their home folder and the
system's programs, read-only. Other projects, `/data` and other people's programs aren't there at all. The
owner and admins still see everything in their terminals.

- **A project someone gets while a terminal is open** shows up in the next terminal they open. The same goes for
  the first worktree of a project. A project they lose is refused at once, also in a terminal that is open.
- **The AI sign-ins aren't there in terminals.** Chats can read them, because their agents need them.
- **The network is shared.** A member can open another project's dev server at `127.0.0.1` if they know its port.
  To show an app to somebody in the browser, use a [preview](previews.md).
- **What it changes in Docker:** five more system calls (`clone`, `unshare`, `mount`, `umount2`, `pivot_root`) and
  a `/proc` without Docker's masks. The server gets no more rights. The helper that changes account closes the
  calls again for everything outside a view, and nothing inside one can make another.
- Tested with Docker Desktop on a Mac. On Linux, AppArmor or a limit on user namespaces can block it. The server
  then says so and doesn't start.

## What stays shared

- **The AI sign-ins, in chats.** Every chat uses the team's Claude and Codex accounts, including those added
  in Orca, so a program that a chat starts can read those sign-ins. Terminals can't. Give project access only to
  people you trust with them. After you choose another account, new chats use it; open ones keep the one they
  started with.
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
3. In `.env`, add `:compose.accounts.yaml` to the end of `COMPOSE_FILE`. Only `compose.own-view.yaml` may come after it:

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
7. [Link each project's GitHub repository](#linking-a-projects-github-repository). Until then its chats and
   Orca's own Git buttons can only read public ones.

People keep their Orca accounts, projects, roles and passwords. Their terminals start with a new, empty
home folder, so tools and shell settings someone installed in the old shared home aren't there. Earlier
Claude and Codex chats go on with what they know: the next message moves the chat's conversation to its
project. Those without a project are the exception: [start a new one](#chats-without-a-project). Of agents that ran in a terminal, only the
owner's conversations move along. The shared AI sign-ins stay signed in.

Files people attached to a chat before this can't be opened by their agents afterwards. Attach them again.

Orca pushes and fetches as the person who asked, with the GitHub account they connected, in the repositories
linked to the project. An SSH key in the server's home folder no longer works for that.

## Updating from v0.1.10

**Once after the update,** [link each project's GitHub repository](#linking-a-projects-github-repository).
Until then its chats, and Orca's own Git buttons, can only read public repositories.

Chats ran under the account of whoever started them until v0.1.10. Now each runs under its project's. Nothing
has to be done for that. With the first message after the update, Orca moves the chat's conversation to the
project, and the agent goes on with everything it knew. If the server is restarted in the middle of a move,
the next message finishes it. If a move fails, the chat says so and nothing is lost; try again, or look in the
log.

The old copies stay in the home folder of the person who started the chat. Claude's end in `.jsonl.moved`
there. Orca doesn't use them again.

Very long outputs that Claude saved in files of their own before the update stay there too, and the chat can't
open them any more. Ask the agent to run the command again.

**In projects that use pnpm,** each folder and worktree with a `node_modules` from before the update needs one
reinstall, because [the project has its own pnpm store](#pnpm) now. Until then pnpm 10 and older stop with an
error in a chat, and ask first in a terminal. Run this in each, or ask a chat there to do it:

```bash
CI=true pnpm install
```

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

Projects that use pnpm need `CI=true pnpm install` once more in each folder and worktree, because v0.1.10 uses
the store in each person's home folder again.

You can update again later with the usual steps. The first message then moves each chat to its project once
more, with what was said in between.

## Turning it off

1. Remove `:compose.accounts.yaml` from `COMPOSE_FILE`, and `:compose.own-view.yaml` if you added it.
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
turn separate accounts on again later in the same way as the first time. Bots stay in `/home/orca/orca/bots`.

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
| "This chat has no folder of its own"                                 | It is in a folder that spans several projects or stays closed (see the log), or an [older one](#chats-without-a-project).     |
| "This bot's folder could not be moved to where its own account …"    | The log says why. Restart the server once that is fixed.                                                                      |
| "… is a link that leads out of its folder"                           | A program put a link in place of that file or folder. Remove the link.                                                        |
| "This chat's saved conversation could not be moved to its project"   | The log says which file. The conversation is still where it was, so try again once that is fixed.                             |
| "Part of this chat's saved conversation is missing in its project"   | A program in the project removed or replaced it. The chat may still go on in Orca.                                            |
| "This chat's folder leads out of its project"                        | Someone put a link in place of the chat's folder. Remove the link, or start the chat in another workspace.                    |
| "This conversation belongs to someone else"                          | Only the person who had it in a terminal can open it as a chat.                                                               |
| "… is not linked to this project"                                    | [Link the repository](#linking-a-projects-github-repository) in the project's menu.                                           |
| "… has not connected a GitHub account"                               | That person connects one under **Settings › Your account**, or someone who has one writes the next message.                   |
| "This used …'s GitHub account, which can't push to …"                | Give that account access on GitHub, or let someone whose account can push write the next message.                             |
| "Someone else wrote in this chat in the meantime"                    | Another person's message came while something was being sent to GitHub. Ask the agent to run it again.                        |
| "Permission denied" for one file in a project the person has         | Whoever made it private runs `chmod a+rw <file>`. A `.env` file from a chat opens with the next terminal there.               |
| "this account can't use the folder it was to start in"               | The person doesn't have that project, or its folder stays closed. Look for the folder in the log.                             |
| "people's own accounts don't work in this container"                 | `compose.accounts.yaml` must come last in `COMPOSE_FILE`, or right before `compose.own-view.yaml`.                            |
| "this computer's Docker doesn't allow a view of their own"           | Remove `:compose.own-view.yaml` from `COMPOSE_FILE`, see [Hiding the rest of the server](#hiding-the-rest-of-the-server).     |
| A log line says a folder "is not opened to people's own accounts"    | Move the project to a folder of its own under `/workspaces`.                                                                  |
| A log line says a folder "is owned by account …, so it stays closed" | Someone made that folder by hand. Add it again from Orca, or give it back to the server with the command below, then restart. |

```bash
docker compose run --rm --no-deps --user 0 --cap-add CHOWN --cap-add DAC_OVERRIDE --entrypoint chown orca -hR orca:orca /workspaces/example
```
