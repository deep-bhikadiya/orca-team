# Team mode: accounts, sign-in and roles

Team mode gives every person their own account on the Orca server. Each device that signs in is
linked to that person, and what the device may do follows the person's role and status.

## Turning it on

Add these to the `EnvironmentVariables` of the server's LaunchDaemon
(`/Library/LaunchDaemons/com.example.orca-team.serve.plist`) and restart the service:

```xml
<key>ORCA_TEAM_MODE</key>
<string>1</string>
<key>ORCA_TEAM_PUBLIC_ADDRESS</key>
<string>https://team.example.com</string>
```

`ORCA_TEAM_PUBLIC_ADDRESS` is the address put in sign-in links. Without `ORCA_TEAM_MODE=1` the
server behaves exactly as stock Orca.

## Creating the owner (once)

Until there is an owner, every page of a new server leads to its setup page,
`https://team.example.com/team/setup`. It asks for a one-time setup code that only the server shows,
so someone who finds the address first can't become the owner. The code is in the server's log:

```
[team] This server has no owner yet. Open https://team.example.com/team/setup and enter setup code …
```

Or ask for it on the server with `orca-team setup-code`
([installing the command](#resetting-the-owners-password) without Docker). Enter it with a name, an email
and a password of at least 10 characters, and Orca opens signed in as the owner. The code changes each
time the server starts and stops working once there is an owner. Wrong codes count toward the same limit
as sign-in.

To do it without a browser, run `orca-team setup-owner` or, from a shell **on the server itself** (without
the code, the request is refused if it comes through the tunnel):

```bash
curl -s -X POST http://127.0.0.1:6768/team/api/setup-owner -H 'content-type: application/json' -d '{"email":"owner@example.com","displayName":"Owner","password":"choose-a-long-password"}'
```

A second call answers `409`: there is only ever one owner.

## Resetting the owner's password

No admin can reset the owner, and no signed-in or paired device can either, so do it on the server
itself. In Docker, use the command in [docker.md](docker.md#resetting-the-owners-password). Without
Docker, install the same script from this repository once (it needs Node 22 or later), then run it as
the account the server runs as, with the server's own `ORCA_USER_DATA_PATH`:

```bash
sudo install -m 755 config/docker/orca-team/orca-team.mjs /usr/local/bin/orca-team
```

```bash
sudo -u orca-agent env ORCA_USER_DATA_PATH="/Users/orca-agent/Library/Application Support/Orca" orca-team reset-owner-password
```

It ends every sign-in of the owner and the devices linked to them, closes their open connections, and
adds an entry to the audit log. The owner's GitHub connection stays. Devices paired the old way
(`orca pair`) also stay, because they don't use the password. If someone else had access, check both:
GitHub at `/team/github`, and devices in Orca under **Settings › Team** (the old-style ones are listed as
**Paired without signing in**), or with `orca-team call team.devices.list`.

## Signing in

`POST /team/api/sign-in` with `{"email", "password", "clientKind": "web" | "desktop" | "cli" | "mobile", "deviceName"}`
answers with a one-time pairing link valid for 10 minutes. Pairing with it links that device to the
person:

- Desktop app: enter the server's address, your email and your password in the app:
  [desktop-apps.md](desktop-apps.md#connecting-to-your-team-server). The app uses up the link by itself.
- Desktop app with a code, and CLI: open `https://team.example.com/team/sign-in?for=app` in a browser (the
  sign-in page links to it), sign in, and choose **Open in Orca**. The app shows the server's address and
  connects only after you choose **Add server**. Then it names the account the link is for: choose
  **Sign in** only if it is yours. Anyone on the server can send you a link for their own account, and what
  you do there would then be theirs. If nothing opens, copy the one-time code, go to
  Settings → Remote hosts → Add server → Paste access link in the app and paste it. For a server on the
  same computer, also tick **I reach this address through an SSH tunnel** there. In a terminal run
  `orca environment add --name team --pairing-code "<code>"` (on Linux the command is `orca-ide`). The page
  also has the downloads of the app.
- Phone: the Orca app from the App Store or Google Play. On a computer open
  `https://team.example.com/team/sign-in?for=phone`, sign in, and scan the code with the app. On the phone itself,
  sign in at the same address and choose **Open the Orca app**. In the browser, **Settings › Mobile** shows a code
  too: a phone that uses that one is cut off when that browser logs out.
- Browser: open `https://team.example.com/` (it redirects to `/team/sign-in`), sign in, and Orca Web
  opens already connected as you.

New members open the invite link an admin sends them (`/team/join#invite=…`), choose a name and
password, and land in Orca Web signed in. In the desktop app they paste the link into the sign-in form instead. For the
CLI, they choose **Using the Orca desktop app or CLI?** on the invite page first and get a one-time code. Admins create the
link in Orca under **Settings › Team** (**Invite**), and manage people there afterwards.

Ten failed attempts from one address or for one email within 15 minutes are refused with `429` until
the window passes.

## Your account

**Settings › Your account** shows who you are signed in as and your role. **Change password** there
asks for the current one, and signs you out on your other browsers and devices. Wrong guesses count
toward the same limit as sign-in. If you forgot your password, ask an admin to reset your access; the
owner resets theirs [on the server](#resetting-the-owners-password).

**Upload picture** on the same page gives you a profile picture. Orca cuts it to a small square before it sends it, and
keeps it on your server only. The owner and admins see everyone's. Members with a project see those of the owner, the
admins and the people they share a project with. Your picture is deleted when you remove it, or when you are removed from the server.

In the browser, **Log out** is there and at the end of the menu on the Settings icon. It ends this
sign-in on the server, so the old connection is refused, and clears everything Orca keeps in this
browser, its display preferences included. Your other browsers and devices stay signed in.

In the desktop app, **Log out** is in the same two places. It ends this computer's sign-in on the server and takes the
server, with the tabs you had open there, off this computer. Your projects and running agents stay on the server. What
the app has on this computer and on other servers stays too. If the server doesn't answer, you can still log out here,
and end the sign-in later under **Your devices** in another browser or device.

**Your devices** on the same page lists the browsers and apps you are signed in on. Disconnecting one
ends its sign-in and cuts it off at once. Admins see everyone's under **Settings › Team** and can
disconnect them too, except the owner's: only the owner can end those, and devices paired the old way.

## Phones

A phone counts as its person, with the same projects, terminals and chats as on their computer, and gets notifications
only about sessions they can open. It is listed under **Your devices** and can be disconnected there. A phone that the
person paired with their own desktop app works too, and is managed in that app under **Settings › Mobile**.

What the app has for the team, once it is connected:

- The server's **⋯** menu has **Team**: your account (picture, password, GitHub, devices, **Log out**) and, for those who may
  manage them, people and their projects, invites, roles, everyone's devices, the models, effort levels and speeds
  that members can use, and the activity list.
- Press and hold a workspace for its project's previews, people and GitHub repositories.
- The list of workspaces shows [who made each one and who else has something open in it](#who-did-what), with the same
  pictures as on a computer.
- A tab that someone else started has their picture and name, in the list of tabs and in the title. In a shared chat,
  each message has the picture and name of whoever wrote it.
- The **⋯** menu of an open tab says who started it. The owner and admins can share a terminal there.

These pages come from your server, so they need no update of the app. The app's own first screen, with all your servers,
doesn't, so it shows no pictures. **Accounts** is there only for the owner and
admins. The pages are in English for now, as the team settings on a computer are.

A member's phone can't go through this server to another one. The phone app can't answer Cloudflare Access. If your
server is behind it, pair the phone with a desktop app that has the token, under **Settings › Mobile** there.

## When someone's access changes

Changes reach open windows at once, and Orca says what happened:

- **Suspended, removed or signed out** (a new password, a reset or a disconnected device): the browser
  shows a page with the reason and who to ask, in place of Orca. The desktop app shows a notice, and
  the reason in Settings → Remote hosts. The CLI gets it as the refusal of every call. A
  suspension ends their sign-ins too, so once it is lifted they sign in again; the desktop app says so
  within about a minute.
- **A project given or taken, or a new role**: a notice names it. Someone who was away sees it when they
  open Orca again, for up to a day and until the server restarts.

## What each role may do

| Role   | Projects, terminals, agents | Settings, accounts, skills, plugins, updates, SSH, server management |
| ------ | --------------------------- | -------------------------------------------------------------------- |
| owner  | yes                         | yes                                                                  |
| admin  | yes                         | yes                                                                  |
| member | yes                         | no                                                                   |

In Settings, a member sees the server's own settings turned off, with **Only team admins can change
this**. What only affects their own app, such as appearance and shortcuts, stays theirs. This follows
their role at once, also in open windows.

The owner chooses more in Orca under **Settings › Team** (**What each role may do**): whether admins may
invite, suspend, remove or reset people, change roles, choose projects, share terminals, disconnect
devices and read the activity log, and whether members may invite people or read that log. The server
checks each of these on every call, and a change reaches open windows at once. The owner can always do
everything, and only the owner can change this.

Suspended or removed people and revoked devices are refused on every call, including on
connections that are already open, as soon as the change is made through the team server.

Devices paired the old way (`orca pair`, or the desktop's Remote Orca Servers pairing on the server)
are not linked to anyone and keep full owner access. That is the bootstrap and recovery path, so
keep pairing links to yourself.

SSH hosts, and the server's Orca and Google accounts, are set up once for everyone on the server. Members use
what is there; only the owner and admins add, change or remove them. Only they can also clean up workspaces and old
chats of every project at once, and start work on another server that this one is paired with.

### AI models, effort levels and speeds

The owner and admins can choose which models, effort levels and speeds members use with each agent, under **Settings ›
Team** (**Models, effort and speed**). What that covers and what it doesn't: [model-limits.md](model-limits.md).

### MCP servers

- **The owner and admins** add any MCP server, for every project or for some.
- **Members** add MCP servers that have a web address to projects they have, under **Project Settings ›
  MCP servers**. They can also change, sign in to and remove servers that only their projects use. A
  server that is a command runs with the server's own rights, so the owner and admins add those.
- **Everyone with the project** uses its MCP servers through their agents, with the account that signed
  in or the key that was saved. Orca keeps the sign-in and the key; agents get only Orca's own address
  for the server.
- Members see only the MCP servers that their projects get.
- Orca can't sign in to a server that doesn't let apps register themselves. It says "This app isn't supported yet".
- `claude mcp login` can't be used: [agents don't run in terminals](agents-in-chats.md). Add the server in Orca.

### Bots

Everyone makes their own bots and sees only those. The owner and admins see everyone's, and connect them to Slack, GitHub
and other services: [bots.md](bots.md).

## Rolling back

Remove `ORCA_TEAM_MODE` from the LaunchDaemon and restart. Accounts stay in
`<userData>/orca-team/team.db` for when team mode is turned on again; devices linked to members then
behave like any other paired device, so revoke them first if those people should lose access.

## Who did what

Every terminal a person starts carries their identity: `GIT_AUTHOR_NAME`,
`GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` (their git name and email if set,
otherwise their display name and account email), plus `ORCA_TEAM_USER_ID`, `ORCA_TEAM_USER_EMAIL` and
`ORCA_TEAM_USER_NAME`. Commits made in those terminals are theirs, and each start is written to the
team audit log. With [separate accounts](separate-accounts.md#agent-chats) on, a chat has none of these
variables, and its commits carry the name of whoever wrote the last message. Terminals opened from the server itself, or from devices paired the old way, carry the
owner's identity.

In the side bar, and in the list on the phone, each workspace shows who made it, then who else has a terminal or chat
open in it. The server notes the maker when a workspace is made. For one from before v0.1.17 it goes by the device it
was made on, and names nobody if that device is gone. With separate accounts on, a workspace has no maker either when an agent made it, or the `orca`
command in a terminal or chat on the server. Without a maker there is no name, only the pictures of people with something
open in it.

**Settings › Team** has an **Activity** list for people who may read it: who signed in, invited or changed
someone, gave access to a project, started a session, approved something in a chat or deleted one, newest
first. With separate accounts on, it also shows what was pushed from a project or changed on GitHub by its chats. Filter it by person to see what
they did and what was done to them.

## Project access

Members see and work only in the projects an admin granted them or they
created; the owner and admins see every project. A project is a repo id (or `folder:<id>` for a folder workspace). Admins choose a
member's projects in Orca under **Settings › Team** (**Projects**), or everyone's access to one project
under **People** in that project's menu. A change reaches the member's open
windows at once.

Members can also create, clone or add a project. The screens for it name the folders where projects are
kept: the server's usual one (`~/orca/projects` unless the owner set another) and, in Docker,
`/workspaces`. A member's folder picker shows only those, without other people's projects, and any other
folder is refused. They get access to it at once, admins see it too, and
an admin can give other people access to it. Adding a folder that belongs to a project they don't have
(the project itself, a folder in or around it, or one of its worktrees) is refused. A project added on
an SSH host isn't given to the member automatically; an admin grants it.

For a member, Orca refuses any call that names a project they were not granted, and keeps the
project, worktree, terminal and agent lists to their projects, live updates included. Pages in Orca's
browser belong to the project they were opened in: a member reaches one by its page or workspace only in
their projects. The server draws a member's pages in the desktop app too. Loading them on the person's own
computer through the server's network is for the owner and admins.

Unless [separate accounts](separate-accounts.md) are on, every member's terminals run as the same service
account, so a member's shell can read other checkouts on disk. Treat project access as an organizational
boundary then, not an OS one.

## Session privacy

AI agents run [in chats only](agents-in-chats.md), so a terminal is a plain shell. It belongs to the person who started it, and stays theirs across server
restarts. Other members see the tab with that person's name, but can't read, type in or close it. A workspace or project that has another person's
session in it can't be deleted or put to sleep by a member either. The owner and admins can use every session.

An admin can share a session: right-click its tab, choose **Share with a Teammate…** and pick **Can
view** or **Can type** for each member. Members need the project first (Settings › Team). **No access**
takes it away again. The change reaches an open Orca at once, and the member's terminal says whose
session it is and whether they can type. Someone who only views can't change the terminal's size
either. Scripts can use `team.sessionAccess.grant`, `team.sessionAccess.revoke` and
`team.sessionAccess.list`.

The same goes for what a session leaves behind. A member's session history, notifications and transcripts
cover only sessions they can see: terminals that are theirs or shared with them, and chats in their
projects. A session whose terminal ended with the server is still its person's, and shared as it was. Only a
tab from before v0.1.14 that has no running terminal has no person. Whoever opens it next becomes its person;
until then only the owner and admins find its session in the history.

Work that agents hand to each other follows the sessions too: a member reaches a run, task or worker
through a session they can see, and changes it only with a session they can type in. Only the owner and
admins can act on all of it at once.

A chat with an agent is different: it belongs to its project. Everyone who has the project can read it,
write in it, answer the agent's questions, approve its commands, stop, rename and delete it, whoever
started it. Its tab still says who started it, and each prompt says who wrote it. Nobody else can use it,
and taking the project away from someone ends that at once. There is nothing to share: **Share with a
Teammate…** is for terminals only. The activity log names who approved something and who deleted a chat.

Two kinds of chat aren't shared like this: one [without a project](separate-accounts.md#chats-without-a-project), and
one with somebody's [bot](bots.md). Only that person, the owner and admins can open them.

A chat's tab is there for everyone in the project, so closing it closes it for all of them. The agent
keeps working. When it needs an answer after that, the tab comes back for everyone, with a notification for
those who have them on. Until then, open the chat
from Agent Session History. To stop the agent, use the stop button in the chat before you close it.
**Delete thread** in the Threads sidebar stops it too.

What a chat's agent can reach depends on [separate accounts](separate-accounts.md):

- **On:** the agent works only in the chat's own project, whoever writes. Git and GitHub act as the person
  who wrote the last message, and only in the repositories
  [linked to the project](separate-accounts.md#linking-a-projects-github-repository).
- **Off:** the agent runs as the server's one account, like every terminal, so nothing but Orca's own
  screens keeps it to its project. It uses the GitHub account of the person who **started** the chat, also
  when somebody else writes. Turn separate accounts on if people in a project shouldn't act with each
  other's GitHub account.

## Each person's own GitHub account

Members connect their own GitHub account so `git` and `gh` in their sessions act as them:

1. On GitHub, create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new).
   Limit it to the repositories you work on, and give it read and write access to Contents and Pull
   requests.
2. In Orca, open **Settings › Your account** and choose **Connect** under GitHub. Paste the token. The
   page then says which GitHub account is connected.
3. Open a new terminal. Terminals that were already open keep the old setting. With separate accounts on, chats use the
   new account at once.

The same place replaces the token or disconnects it. The token is never shown again. Until they
connect or close the notice, Orca tells a member or admin when it opens that GitHub is missing.

Without Orca open, `/team/github` on the team address does the same, for example
`https://team.example.com/team/github`; the sign-in page links to it. It asks for the team email and
password every time and does not sign the browser in, so nobody can connect an account for somebody
else. Failed attempts count toward the same limit as sign-in.

Orca checks the token with GitHub, seals it with the server's secret store before saving it, and
gives it only to that person's terminals (`GH_TOKEN`, plus a git credential helper for
github.com). Without separate accounts, the chats they start and their bots' chats get it too. With
[separate accounts](separate-accounts.md#agent-chats) on, a chat's agent never gets it: the server uses it for the
chat's Git and GitHub commands while that person wrote the last message.

A member who has not connected gets a clear "connect your GitHub account" error from git and `gh`,
never the server account's GitHub login. The owner keeps the server's own GitHub setup until they
connect a token. Removing or resetting a member forgets their token.

## What the shared service account means for trust

This is about a server without [separate accounts](separate-accounts.md), which need the Docker setup.

Every member's terminals run as the same macOS user as the server. Roles, project access and session
privacy control what Orca shows and does, but they are not a barrier against someone with a shell. A
member who sets out to can read the server's own files from a terminal: other sessions, saved GitHub
tokens and the key that seals them, the shared AI keys, and the team database, where they could make
themselves an admin. They can also run the owner commands, including the owner's password reset.

So invite only people you would trust with the whole team server, keep GitHub tokens fine-grained and
short-lived, and revoke a token on GitHub if you suspect misuse. The owner's macOS account and
Cloudflare credentials stay out of reach, because those belong to a different user.
