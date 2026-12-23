# Separate accounts for each person

By default every terminal and agent on the team server runs as the same Linux account. Orca hides the
projects a member doesn't have, but a program that member starts can still open them on disk.

With separate accounts on, each person's terminals and agents run under an account of their own, and a
project's folder opens only for the people who have that project. The system refuses everyone else, so
it doesn't matter what somebody asks their agent to do.

This needs the [Docker setup](docker.md). It is off until you turn it on.

## What each person can open

|                  | Their own work | Projects they have | Other projects | Other people's home folders | The server's own data |
| ---------------- | -------------- | ------------------ | -------------- | --------------------------- | --------------------- |
| Member           | yes            | read and change    | no             | no                          | no                    |
| Owner and admins | yes            | every project      | –              | no                          | no                    |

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
Claude and Codex chats go on for the person who started them. Of agents that ran in a terminal, only the
owner's conversations move along. The shared AI sign-ins stay signed in.

Files people attached to a chat before this can't be opened by their agents afterwards. Attach them again.

Orca pushes and fetches as the person who asked, with the GitHub account they connected. An SSH key in
the server's home folder no longer works for that.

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
| "this account can't use the folder it was to start in"               | The person doesn't have that project, or its folder stays closed. Look for the folder in the log.                             |
| "people's own accounts don't work in this container"                 | `compose.accounts.yaml` must be the last file in `COMPOSE_FILE`.                                                              |
| A log line says a folder "is not opened to people's own accounts"    | Move the project to a folder of its own under `/workspaces`.                                                                  |
| A log line says a folder "is owned by account …, so it stays closed" | Someone made that folder by hand. Add it again from Orca, or give it back to the server with the command below, then restart. |

```bash
docker compose run --rm --no-deps --user 0 --cap-add CHOWN --cap-add DAC_OVERRIDE --entrypoint chown orca -hR orca:orca /workspaces/example
```
