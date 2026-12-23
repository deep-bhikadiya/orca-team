# Orca Team changelog

## v0.1.10

- New: the owner and admins can share an agent chat with a member, from its tab's menu. The agent keeps
  working with the access of the person who started the chat.
- In someone else's chat, members now see whose it is and that they can only read it, with a button that
  starts their own. A message they wrote there used to look sent, though the server had refused it.
- Fixed, with separate accounts on: chats from before accounts were turned on could not go on for anyone but
  the owner ("couldn't find this chat's saved conversation"). Each now goes on for the person who started it.
- Fixed, with separate accounts on: a worktree deleted and made again under the same name could stay closed to
  everyone's agents and terminals.
- Fixed, with separate accounts on: an agent started together with a new worktree could stop at once,
  because the folder wasn't open to it yet.

## v0.1.9

- New: **People** in a project's menu, for the owner and admins. It lists who can open the project, with a
  switch for each member.
- Cloning on the server now shows its progress, size and speed, and can be cancelled. The window no longer
  gives up after 10 minutes, so large repositories finish on a slow connection. When nothing arrives for 5
  minutes, a clone over HTTPS stops and says so.
- With separate accounts on, the owner and admins can list the folders around projects in a terminal, and
  members the folder with their project's worktrees. `ls` there used to say "Permission denied".
- Phones now count as the person whose computer they were paired with. The owner's and admins' phones work
  as before. Members' phones are refused and get no notifications, because the phone app isn't limited
  to a member's projects yet.
- Fixed, with separate accounts on: on a new server, or right after someone joined, their first terminal
  could fail to start.
- Fixed, with separate accounts on: after a restart, worktrees could stay closed when several projects had
  some.
- New: every new prompt in an agent chat shows who wrote it. Older prompts, and terminals, stay without
  names.

## v0.1.8

- Members now see where their projects go when they create, clone or add one. The folder picker opens
  there and shows only their own projects and folders no project uses.
- Fixed: a member could browse the whole server from the folder picker and add folders that are not for
  projects. The server now refuses both.
- Fixed, with separate accounts on: projects in the usual folder stayed closed to everyone's terminals when
  that folder was added as a project too, and a project's first worktree could not be made.
- The desktop app now says when you are suspended, signed out or disconnected from a team server, and how
  to get back in. It used to show an empty Orca or an old account page.
- Fixed: the sign-in page's steps for connecting the desktop app.

## v0.1.7

Not published on its own: its changes are in v0.1.8.

## v0.1.6

- **Please update:** a member could open and type in other people's terminals in a project they share.
  Sessions now belong to the person who started them; admins can share one from its tab menu.

- New: **Settings › Team** in the browser and the desktop app, for the owner and admins. Invite people
  with a link, change roles, suspend, remove, reset access, and choose each member's projects.
- New in Docker, off by default: [separate accounts](separate-accounts.md). Each person's terminals and
  agents run under their own account, so an agent can't open a project its owner doesn't have, whatever
  it is asked. Taking access away also stops what that person has running there.
- New: a first-run page to create the owner, **Settings › Your account** (name, password, devices and
  GitHub), **Log out** in the browser, the devices and sign-ins of the team, an activity log, and what
  each role may do.
- Tabs show who started a session. Members keep to their own projects and sessions in shared connections,
  coordinated agent work, browser pages and the sidebar, and can only write in chats they started. Only
  the owner and admins change the server's MCP servers and SSH hosts.
- Members see which settings only team admins can change, instead of errors.
- The owner and admins can add the team's Claude and Codex accounts from the browser, sign in to one
  again, choose the default and remove one. People's agents use them with separate accounts on, too.
- Orca says when your access changes: a page when you are suspended, removed or signed out, and a notice
  when you get or lose a project or role, or when your agents or terminals were stopped because of it.
- The desktop app can store, replace and remove the Cloudflare Access token for a server, and says when
  Cloudflare refuses it.
- View settings, such as the last open page, filters and grouping, are now each person's own. Members and
  admins start with fresh ones; the owner keeps the ones the server has.
- Fixed: creating a new project, and commits from Orca's own panel, for people on a Docker server.

## v0.1.5

- New: a member who creates, clones or adds a project gets access to it at once. Folders of projects
  they don't have are refused.
- Fixed: a hand-made call could reach a project the member wasn't given, by naming a workspace by its
  path or branch, or an agent chat by its id. Live tab and chat updates no longer include other
  projects either.

## v0.1.4

- New: `orca-team reset-owner-password` sets a new owner password from the server itself.
- Fix: a change to someone's projects, role or status now applies to their open windows at once.
  Before, windows already open kept receiving a project that was taken away until they reconnected.

## v0.1.3

- New: the team server can run in Docker, as an alternative to the `orca-agent` LaunchDaemon. The
  release has a Linux arm64 server and a bundle with the Dockerfile and Compose file. See
  [docker.md](docker.md).
- The container runs without administrator rights, listens on the host's loopback only, and can't reach
  the host or the local network.
- New `orca-team` command in the container: create the owner, invite people and list members.
- New page `/team/github`, where each member connects, checks and disconnects their own GitHub account.
- Sign-in limits count each visitor separately behind a proxy named in `ORCA_TEAM_TRUSTED_PROXIES`.
- The Linux server never updates itself to stock Orca.

## v0.1.2

- Fix: the app now contains orcad, Orca's Node server, so the team server can run as `orca-agent` from
  a LaunchDaemon with nobody logged in. v0.1.1 could not. The orcad package also carries the team
  database worker, which team mode needs there.
- The LaunchDaemon runs orcad, keeps port 6768 and listens on this Mac only.
- Each release build now starts the packaged server in team mode before it publishes.

## v0.1.1

- Fix: team mode now turns on when the packaged app serves (`orca serve` runs through Electron);
  in v0.1.0 it never did. Do not deploy v0.1.0.

## v0.1.0

First team release, on top of stock Orca (appId `com.stablyai.orca`, same data location).

- Fork build: unsigned Apple Silicon release from `orca-team-v*` tags; fork builds never update to
  stock Orca. Deploy and rollback script.
- Team mode (`ORCA_TEAM_MODE=1`): per-person accounts, owner setup from the server itself, invites
  with expiry and role, sign-in from the browser, desktop app and CLI, rate-limited sign-in.
- Roles: owner, admins and members. Members can't change settings, accounts, plugins, updates or
  other people's access. Suspend, remove and reset cut access at once.
- Admin tools over RPC: members, roles, invites, devices, sign-in sessions, team settings, audit log.
- Per-project access for members, including the live sidebar streams; private sessions with
  admin-granted view or control.
- Attribution: each person's terminals and agents commit as them; starts are audited.
- Each member's own GitHub account in their sessions, with no fallback to the server's login.
- Isolation: the server runs as the unprivileged `orca-agent` user and refuses to start from an admin
  account when configured.
- Shared Claude and OpenAI setup on the server: managed logins or server-level API keys.
- Cloudflare Access service tokens for the desktop app and CLI.

Known limits: session tab titles aren't narrowed per project yet, and every member's sessions share
one service account, so project and session boundaries are organizational, not OS-level.
