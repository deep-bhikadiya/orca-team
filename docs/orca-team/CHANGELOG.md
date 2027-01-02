# Orca Team changelog

## Unreleased

- Fixed: where the speeds for members are limited, a goal in a Codex chat that is set to Fast could run at the standard
  speed although whoever set the goal may use Fast. That could also happen to the owner and admins.

## v0.1.18

- New: everyone on the team can make their own bots, in the browser, the desktop app and the phone app. Each person sees
  only theirs. The owner and admins see all of them, and whose each one is. Before, every member could see and change
  everyone's bots in Settings, but only the owner and admins could chat with one: [bots.md](bots.md).
- A bot works in the projects that its person has, and its automations run for that person. It stops when they are
  suspended or removed. Connections that all bots share, such as Slack, GitHub and Linear, stay with the owner and admins.
- Bots made with v0.1.17 go to whoever made them. Older ones go to the owner, because the server didn't note who made them.
- New, with separate accounts on: bots work too, each under an account of its own. Bots that you have already move from
  `/data/profile/bots` to `/home/orca/orca/bots` at the first start: [separate-accounts.md](separate-accounts.md#bots).
- New, with separate accounts on: an agent in a project's chat that was given work by another one can report back.
- New: the owner and admins choose which AI models, effort levels and speeds, such as Fast and Ultrafast, members can use
  with each agent, under **Settings › Team** or under **Team** on the phone. Members are offered only those, and the
  server holds them to it, also in older apps, the `orca` command, automations, bots and agents. Until you set limits,
  everything is allowed as before. Chats, automations and bots that are on a model or level you block stop and ask
  for an allowed one; on a speed you block, they go on at the standard speed. More:
  [model-limits.md](model-limits.md).
- New on the phone: the same profile pictures as on a computer. Open a server in the Orca app, and a workspace in its
  list has the picture and name of whoever made it, and the pictures of others with an open terminal or chat in it. On
  your own there is only your picture. A tab that someone else started has their picture and name, and so do a
  teammate's terminal and the messages in a shared chat. The app's own first screen, with all your servers, has no
  pictures. If the app was open during the server's update, close it completely and open it again.
- AI agents such as Claude and Codex now run in chats only, for everyone. The menus no longer offer them for a terminal,
  on desktop, web and the phone, and the server refuses them there. Automations that opened a terminal open a chat,
  with separate accounts on under the project's account.
- Typing `claude`, `codex` or the command of another agent in a terminal ends it within a few seconds, also when it is
  your own copy with your own subscription. Everything else in terminals works as before. What this can't stop:
  [agents-in-chats.md](agents-in-chats.md#what-it-cant-stop).
- Terminals no longer get the team's API keys. With separate accounts on, they can't open the files with the keys and
  the team's Claude and Codex sign-ins either, and Git hooks and the check commands of automations don't get the keys.
- Agents that only work in a terminal, such as Aider and Amp, can't be used on a team server any more. In projects on
  an SSH host of the server, Orca can't start any agent, because chats run on the server itself.
- With separate accounts on, agents can't use your own Claude and Codex settings, memory, skills and MCP servers, and
  can't work across several projects. Only agents in terminals could:
  [what chats can't use](separate-accounts.md#what-chats-cant-use).
- To go on with a conversation from a terminal, choose **Resume in New Chat** in the history, or tap it in the phone's
  history. [It works for most agents](agents-in-chats.md#what-this-means).
- Fixed: with separate accounts on, a chat without a project now works, on the desktop and the phone, for everyone.
  Before, members were refused and the owner and admins got no answer. It runs in a private folder that only the person
  who started it, the owner and admins can open, and its agent can't reach any project
  ([more](separate-accounts.md#chats-without-a-project)). If you started one before, start a new one.
- Fixed: with a Mac app built by Swift 6.0, letting an agent control other apps on that Mac failed with "native macOS
  helper app connection closed".
- Fixed in the Mac apps: a Linux computer under **SSH Hosts**, such as a VPS, signed in and then failed with "This SSH
  host isn't supported by this version of Orca". Update the app and choose **Connect**, even while the host's settings
  still say so: [which computers work](desktop-apps.md#servers-over-ssh).
- Security: `ws`, the library behind Orca's live connections, is updated. Somebody who could reach such a connection
  could keep the program behind it so busy that it stopped answering (CVE-2026-162250 and CVE-2026-162251).
- Security: `parse5`, `js-yaml`, `tar` and `node-forge` are updated too. Certain characters in a web page or a message
  could crash `parse5`, which reads HTML. With the new version, a code block that starts with an empty line loses that
  line in chats and comments.

## v0.1.17

- New in the desktop app: sign in to your team server in the app itself. It asks for the server's address, your email
  and your password on its first start, and later under **Settings › Your account**, on the start page and in the menu on
  the Settings icon. You no longer need a code from the sign-in page, but a code still works. After you sign in, new
  projects open on the team server.
- New in the desktop app: paste an invite link into the same form to create your account.
- New in the desktop app: **Log out**, under **Settings › Your account** and in the menu on the Settings icon. It ends
  the sign-in on the server and takes the server off this computer. Your projects and running agents stay on the
  server, and your other devices stay signed in.
- When the desktop app is signed out by the server, **Sign in again** asks for your email and password right there, and
  keeps what you had open.
- New: a profile picture for everyone. Choose **Upload picture** under **Settings › Your account**, or under **Team** on
  the phone, where you can also change or remove it. Without one, people show with their initials.
- New: a workspace in the side bar shows the picture and name of whoever made it, where Orca knows it
  ([when it doesn't](team-sign-in.md#who-did-what)), and the pictures of others with an open terminal or chat in it. On
  your own there is only your picture. Hold the pointer over it to read who is who. In the list of threads, a chat or
  terminal that someone else started has their name.
- Pictures now stand beside people's names in tabs, shared chats, previews, the activity list and wherever you manage
  people and what they may open.
- New: a preview link says whose it is. It starts with the project and the first name of whoever started the preview,
  such as `https://shop-mia-k3x7m2qd5h-3000.example.net`. One for **Everyone** has only the project's name, because it
  goes to people outside the team. Links that were shared before keep working, and those from v0.1.16 lead to the new
  ones: [previews.md](previews.md#what-a-link-says). If you gave a previewed app its own address, such as in `AUTH_URL`
  or a list of allowed origins, or gave it to a sign-in service, put the new one there.
- **People**, **GitHub repositories** and **Preview App** are now in the menu of each workspace too, so you reach them
  when workspaces aren't grouped by project. A newly installed app lists threads at first: choose **Show › Workspaces**
  in the side bar's **Thread options** to see workspaces.
- Fixed: a shared chat told everyone "You allowed" or "You denied". It now names the person, such as "Olivia allowed".
- Fixed on the phone: a teammate's terminal says whose it is and whether you can type in it. One that isn't shared with
  you says so, instead of staying empty.
- Fixed: members were offered updates of agent tools that only the owner and admins may run, and a close button on
  terminals they may only watch. Lists of projects no longer show chats without a project.
- Members can work on pull requests of the repository that their project was forked from. Usage by project and session
  is for the owner and admins.
- Fixed, with separate accounts on: an agent that the server restarts by itself runs on under the account of the person
  whose terminal it is in.
- Fixed, with separate accounts on: a `.env` file that a chat's agent made private gave everyone else in the project
  "Permission denied", in terminals and in Orca's editor. These files now open to everyone who has the project, once
  the agent stops or a terminal starts there. Agents are also told to leave them open. A file that a person made
  private stays private: [separate-accounts.md](separate-accounts.md#when-something-is-wrong).
- Fixed: when the app asks for a star on GitHub, the star goes to this repository.
- Everything new in Orca itself up to 29 December 2026. Take a [backup](docker.md#backup) before you update: an older
  version may not be able to read the data afterwards.
- Signing in and logging out in the app also work with a server on v0.1.16. For the rest, update the server, and desktop
  apps too.

## v0.1.16

- New: desktop apps for Windows, Linux and Intel Macs, next to the one for Apple Silicon. How to install them:
  [desktop-apps.md](desktop-apps.md).
- New: members can use the Orca app on their phone. Choose **Signing in to the Orca app on your phone?** on the sign-in
  page and scan the code, or open the page on the phone. The phone sees only what its person may see on their
  computer, notifications included, and is listed under **Your devices**.
- New in the phone app: **Team** in the server's **⋯** menu, for your account and for managing people, projects,
  invites and roles. Press and hold a workspace for its previews and people, and share a terminal from its tab's
  **⋯** menu. The pages come with the server, so the app needs no update.
- The sign-in page has the download of the desktop app for your system and an **Open in Orca** button. New members can
  go straight from their invite to the app. The app says whose account a link is for before it signs you in.
- Fixed in the desktop app: after a restart of the server it connects again by itself, instead of saying that you are
  signed out. Someone who was removed is told so.
- Fixed in the desktop app: members are no longer offered port forwarding, which only the owner and admins may use. Their
  ports open as previews, and Orca's browser tabs work for them. **Log out**, which was about the app itself, is gone
  from its menu.
- The desktop app names the server in **Team**, **Your account** and its messages, and leads you back in through the
  sign-in page of that server.
- **Check for Updates** in the desktop app says when a newer Orca Team release is out and links to it. The app still
  doesn't update itself, and no longer offers builds of stock Orca.
- New, with separate accounts on: ask Claude or Codex for a preview or a link, in a chat or a terminal, and it starts
  the app if needed and answers with a link that works. Before, it gave a `localhost` address or a link to another
  site. Only people with the project can open the link, unless you ask for one for everyone. In a terminal you can use
  the same command, `orca-preview`: [previews.md](previews.md#asking-an-agent-for-a-link).
- Preview links no longer change. Each project has one code for good, with the app's port after it, such as
  `https://preview-k3x7m2qd5h-3000.example.net`, so several apps of a project can be open at once. A link shows only
  the app it was opened for, and a preview that was stopped opens again for people with the project only. Older links
  keep working until their preview is stopped. Update desktop apps too: older ones don't offer to open a preview of
  another app on a port that you previewed before.
- Everyone with the project can change or stop the preview of an app that one of its chats started.
- New: `./move.sh pack` saves a Docker server with everything in it in one file, and `./move.sh unpack` sets it up from
  that file on another computer: people, projects, chats, terminals, sign-ins and settings. The old server then stays
  off, so that two copies never run side by side: [move.md](move.md).
- New: the Docker server also runs on computers with an Intel or AMD processor. The same bundle works on both types.
- Fixed: a member's desktop app that passes the server's workspaces on to a paired phone could also receive the name,
  folder, branch and note of a workspace in a project the member doesn't have, when it changed. A project that is taken
  away from someone now also leaves that list at once.

## v0.1.15

- New, with separate accounts on: members can see an app that runs in their project in a browser tab, and choose who
  else can: **People with this project** or **Everyone**. Choose **Preview App** in the project's **…** menu or the
  **Ports** panel, or open a `localhost` link. For links that open on other computers, the server needs a web address
  for previews: [previews.md](previews.md).

## v0.1.14

- Fixed, with separate accounts on: automations no longer stop at the agent's question whether it may trust the
  project's folder. The first time someone uses Claude with **Full access**, Claude still asks that person once to
  accept it. Run `claude --dangerously-skip-permissions` in a terminal and answer, then the automation goes on.
- When a run of an automation waits at such a question, the tabs of its earlier runs that wait at one close, so they
  don't use up the server's memory.
- An automation with **New run** now says that each run makes a worktree and keeps it. To have finished ones deleted, turn on
  **Settings > Workspace Cleanup > Delete finished automation workspaces**. The three newest runs, and
  worktrees with uncommitted or unpushed work, stay.
- The server's address opens Orca when you are signed in to it in that browser, and the sign-in page only when you aren't.
- **Open GitHub** on the start page, and the GitHub links in the settings and the help menu, open this repository.
- Only the owner and admins can now sign the server in to Orca or Google, clean up workspaces and old chats of every
  project at once, and start work on another server that this one is paired with.
- Settings now show members which bot, session history and agent launch settings only team admins can change.
- Lists of skills, runs of automations and ports, the disk space report, the chats an update would stop and rewinding a
  chat keep to the member's own projects.
- A member can't delete a workspace or project while a teammate has a private terminal in it. The owner and admins can.
- A private terminal that starts again after an update of the server stays its person's, and shared as it was, whoever
  opens its tab first. Members can't close such a tab of a teammate either, nor delete a project group whose folder has
  a teammate's session in it. The server notes from now on which tab is whose, also before anything runs in it. A tab
  from before this update that has no running terminal belongs to the person who opens it next.
- An agent that worked for another one in a member's terminal comes back as that member's after a restart of the server.
  An agent only runs with the command and settings that a person chose for it while it runs as that person.
- Fixed: a chat or an agent that the Docker server went on with by itself right after a restart could start before the
  server knew its team, and then ran as nobody or not at all. It now waits for that.
- The activity log says who started a terminal for someone else, for example an admin who opened a member's saved tab.
- Only the owner and admins can approve set-up scripts that run without asking.
- Fixed, with separate accounts on: writing a commit message or a pull request text failed with some agents, because
  the agent couldn't open the file with its instructions.
- Fixed: the line that tells OpenCode who wrote a prompt no longer shows in the titles and the search of its sessions.

## v0.1.13

- Fixed: members can clone and create projects again when an owner or admin has opened a folder that holds
  everyone's projects, such as `/home/orca/orca/projects`, as a project. Before, Orca said the folder was inside
  another project.
- Cloning a repository whose folder name is taken now offers another name to members too, also when the
  project that has it isn't theirs.
- Fixed, with separate accounts on: creating a new Git project in the folder for projects could fail with
  "Failed to initialize git repository".
- Fixed, with separate accounts on: a person who deleted their own home or temporary folder couldn't open a
  terminal any more. Orca now sets both up again before a terminal or chat starts. It can't bring back the files that
  were in them.
- New: members can add MCP servers that have a web address to projects they have, and change, sign in to and
  remove the ones only their projects use. Servers that run a command stay with the owner and admins.
  [Who can do what](team-sign-in.md#mcp-servers).
- When Orca doesn't let someone change an MCP server, it now says why, instead of "Something went wrong".
- Fixed, with separate accounts on: once a project had an MCP server with a saved key or a sign-in, its chats
  no longer started. Claude in terminals and automations stopped with "MCP config file not found" as soon as a project
  had any MCP server. **Check connection** in the MCP servers' settings failed as well.
- Correction to v0.1.11: chats don't use the MCP servers of your own Claude settings, but they do get the
  connectors of the Claude account that the server is signed in to, as terminals do.

## v0.1.12

**Members' terminals can now hide everything that isn't theirs.** With separate accounts on, add
`:compose.own-view.yaml` at the end of `COMPOSE_FILE`. Members' terminals, and all chats, then show only the
person's or the chat's own projects, a home folder and the system's programs. Other projects and other people's
commands aren't there at all. It is off unless you add it.
[Hiding the rest of the server](separate-accounts.md#hiding-the-rest-of-the-server) says how it works, and what it
changes in Docker.

## v0.1.11

**Chats now belong to their project.** Everyone who has a project can read, write, answer, approve, stop,
rename and delete in all of its agent chats, whoever started them. There is no read-only chat any more, and
nothing to share. Terminals, and agents that run in a terminal, stay private to the person who started them,
with **Share with a Teammate…** as before.

- New, with separate accounts on: a chat's agent can only reach the chat's own project, whoever writes in it.
  That goes for the owner's chats too. For work across several projects, use an agent in a terminal.
- New: the agent is told who wrote each prompt.
- New, with separate accounts on: chats use GitHub without the agent ever seeing anyone's sign-in. Git and
  GitHub act as the person who wrote the last message. Words you type with an answer or a decline count as a
  message; just approving something doesn't. Without a connected GitHub account, or with one that may not
  push, the agent can't push either.
- **Please do this once after the update, with separate accounts on:** confirm each project's GitHub
  repository. Open the project's menu, choose **GitHub repositories**, then **Link**. Until then its chats
  and Orca's own Git buttons there can only read public repositories. Projects cloned in Orca from now on are
  linked by themselves. [How it works](separate-accounts.md#linking-a-projects-github-repository).
- **In projects that use pnpm, with separate accounts on:** each project now has a pnpm store of its own. Run
  `CI=true pnpm install` once in each folder and worktree that already has a `node_modules`. Until then pnpm can
  stop with an error in a chat. Going back to v0.1.10 needs the same once more.
  [Why](separate-accounts.md#pnpm).
- Closing a chat's tab no longer stops an agent that is working or waits for an answer. The agent of an idle
  chat ends, as before, and starts again with the next message. The tab still closes for everyone in the project. Orca says
  so, and offers to open the chat again; it also stays in Agent Session History. When the agent needs an
  answer later, the tab comes back for everyone, with a notification. To stop an agent, use the stop button in its chat.
- The activity log shows who approved what an agent asked for, and who deleted a chat. With separate accounts
  on, it also shows what was pushed from a project or changed on GitHub by its chats, and as whom.

What changes for chats, with separate accounts on:

- Chats no longer use your personal Claude and Codex settings, memory, skills and MCP servers, your SSH keys,
  `~/.npmrc` or other logins. Files in the project still count. Agents in a terminal keep all of it.
- Scripts that use `$GH_TOKEN`, cargo's own Git, tools like pre-commit, and private repositories outside
  github.com have no sign-in in a chat. Use a terminal for those.
- The chats of a project share one home folder, so one chat can read what another left there.
- A chat and a terminal can't stop each other's dev servers.
- Chats outside a project, or in a folder that spans several projects, can't run. Use a terminal there.
- Removing someone from a project cuts the chat turns and Git commands running in it. Chats go on with the
  next message. The settings and caches in the chats' home folder are cleared.
  [What happens then](separate-accounts.md#when-someone-loses-a-project).
- The first start of a chat takes longer, and the server needs more disk space.

Good to know:

- Everyone in a project can also change a chat's model and permission mode, and clear or rewind it.
- When you open a conversation from a terminal as a chat, everyone in the project can read it.
- After a restart, members can continue all chats of their projects, but no longer agents that worked in a
  terminal for another agent. Only the owner and admins can.
- Members can no longer add a folder inside an existing project as a project of its own.
- With separate accounts off, the agent runs as the server's one account, and a chat uses the GitHub account
  of the person who started it, also when somebody else writes.
- With separate accounts on, the first message after the update moves a chat's saved conversation to its
  project, and the chat goes on with everything it knew. Old copies stay in people's home folders; Claude's get
  names that end in `.jsonl.moved`.
- Going back to v0.1.10 with separate accounts on takes one more step before you start the older server, which
  gives the conversations back to people. Without it, chats go on from an old copy or are not found.
  [Separate accounts](separate-accounts.md#going-back-to-v0110) has the exact steps.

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
