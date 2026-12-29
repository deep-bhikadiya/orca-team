# Moving the server to another computer

Move a team server that runs in [Docker](docker.md) to another computer, with everything in it. One command on
the old computer saves the server in one file. One command on the new computer sets it up from that file.

People keep their email address, password and role. While the server moves, nobody can use it: plan 30 minutes, and
more if the projects are large.

## What moves

| Moves along                                                             | Doesn't move                                                                                   |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| People, passwords, roles, project access, invites, the activity log     | Programs that are running: terminals, dev servers, agents in the middle of an answer           |
| Projects with all their files, uncommitted work, branches and worktrees | Anything in `/tmp` inside the container                                                        |
| Agent chats, terminal tabs with their earlier output, automations       | The Cloudflare Tunnel or other proxy on the old computer: [step 4](#4-move-the-address)        |
| Claude, Codex and GitHub sign-ins, API keys, MCP servers, settings      | Docker itself, and the old container's log                                                     |
| Paired desktop apps, phones and CLIs, and browsers that are signed in   |                                                                                                |
| This folder: `.env`, the Compose files and your own changes to them     | Volumes and folders that you added to the Compose files. `pack` names them: copy them yourself |

Tabs open again with their earlier output and a new shell. Chats that were working when the server stopped go on by
themselves, or wait for a message if the owner turned that off in the settings. Automations that were due in the
meantime can run right after the start.

## What you need

- **A computer with an ARM, Intel or AMD processor.** If the new one has another type than the old one, some programs
  have to be installed again afterwards: [Another type of processor](#another-type-of-processor).
- **Docker** on the new computer: [OrbStack](https://orbstack.dev) or
  [Docker Desktop](https://www.docker.com/products/docker-desktop/) on a Mac. See
  [Disk and memory](docker.md#disk-and-memory) for the space and the memory it needs. On Linux, your account must be
  allowed to use Docker: `sudo usermod -aG docker "$USER"`, then sign out and in again. There, also read about
  [AppArmor](separate-accounts.md#hiding-the-rest-of-the-server) first if `COMPOSE_FILE` in `.env` names
  `compose.own-view.yaml`.
- **Internet** on the new computer, because it builds the server's image again.
- **As many processor cores and as much memory** as `ORCA_TEAM_CPUS` and `ORCA_TEAM_MEMORY` in `.env` say, 4 cores and
  6 GB if they say nothing. On a smaller computer, lower them in the unpacked `.env` before you run `unpack`.
- **`move.sh` in the `orca-team-docker` folder** of the old computer. If it isn't there,
  [update the server](docker.md#upgrading) first.
- **Free disk space** on the old computer, as much as the server's data takes and 2 GB more. `move.sh` checks that.
  Another disk works too.

## 1. Save the server on the old computer

Ask people to finish what they are doing and to push important work. Then, in the `orca-team-docker` folder:

```bash
./move.sh pack
```

It asks before it stops the server, then writes a file such as `orca-team-move-2026-01-31-1830.tar.gz` next to the
folder, and shows how many people, projects and chats are in it. To save it on another disk, name the file:

```bash
./move.sh pack /Volumes/Backup/orca-team-move.tar.gz
```

The old server now stays off, also after a restart of that computer. Two copies of one team must never run at the
same time: they would answer the same chats, sign each other out of Claude and Codex, and drift apart. Nothing is
deleted, so you can always [go back](#going-back).

**The file holds every sign-in and all projects in readable form.** Whoever has it has the whole server. On this
computer's own disk, only your account can open it. On an external disk, everyone who can use that disk can open it.

## 2. Copy the file to the new computer

Use a connection that is encrypted, such as `scp`, or a disk that you keep. Don't send it by email or chat, or put
it in a shared cloud folder. In the same `orca-team-docker` folder, with the file name that `pack` printed after
`Packed:`:

```bash
scp ../orca-team-move-2026-01-31-1830.tar.gz you@new-computer:
```

## 3. Set it up on the new computer

Start Docker. Then unpack the server's folder from the file, and let it do the rest. This example has the file in
your home folder:

```bash
mkdir ~/orca-team-server && cd ~/orca-team-server
```

If that folder exists, a server was set up here before, or you did this step already. Unpacking into it would replace
its settings, so move it aside first: `mv ~/orca-team-server ~/orca-team-server.old`.

```bash
tar -xzf ~/orca-team-move-2026-01-31-1830.tar.gz orca-team-docker
```

**Keep the address if you can.** Then nobody has to do anything:

```bash
./orca-team-docker/move.sh unpack ~/orca-team-move-2026-01-31-1830.tar.gz
```

If the server gets a new address, run this instead:

```bash
./orca-team-docker/move.sh unpack ~/orca-team-move-2026-01-31-1830.tar.gz --address https://team2.example.com
```

Then everybody signs in again at the new address with the same password, desktop apps and CLIs
[connect again](team-sign-in.md), and open invites have to be made again. To change the address later, set
`ORCA_TEAM_PUBLIC_ADDRESS` in `.env` and run `docker compose up -d --wait` in the folder. `--port` changes the port on
the new computer, if 6768 is taken there.

It checks the file, builds the same version of the server, puts the data in place, compares it with what was saved,
and starts the server. If a step fails before the start, it takes away what it had set up and changes nothing else. A
computer that already has a team server's data is refused.

At the end it says how many people, projects and chats are there, and how many saved GitHub sign-ins can be opened.
Open `http://127.0.0.1:6768/` on the new computer. You should see the sign-in page. Signing in there leads to the
server's address, so it works after the next step.

## 4. Move the address

`team.example.com` still leads to the old computer. With a Cloudflare Tunnel:

1. **On the old computer,** stop `cloudflared` and keep it from starting again. If it runs on both, Cloudflare sends
   some visitors to the old computer.
2. **On the new computer,** install `cloudflared` and run the same tunnel there. For a tunnel that you manage in the
   Cloudflare dashboard, use the install command that it shows for that tunnel. For one with a configuration file,
   copy that file and the tunnel's credentials file, and correct the paths in it.
3. **Keep the DNS records and Cloudflare Access.** They belong to the tunnel and the name, not to the computer.

The address for [previews](previews.md) goes through the same tunnel, so it moves along.

## 5. Check it

- `https://team.example.com/` opens Orca, and your projects and chats are there.
- A chat answers a message. That shows the shared Claude or Codex sign-in works.
- A member who connected GitHub opens a new terminal in a project and runs `gh auth status`. It shows their account.
- `ORCA_TEAM_FIREWALL_ALLOW` in `.env`, if you use it, still names the right addresses in the new network.
- After a restart of the new computer the server comes back: [what it takes](docker.md#after-the-mac-restarts).

Apps that people had running have to be started again. Their preview links stay the same.

Then delete the file on both computers. When you are sure that you don't need the old server any more, its data can go
too. **This can't be undone.** In its `orca-team-docker` folder:

```bash
docker compose down -v
```

## Another type of processor

A move from ARM, such as Apple Silicon, to Intel or AMD takes all the data along, and so does the way back. The server
itself, Claude Code and Codex come with the new image. But programs that people or agents installed were made for the
old processor. They stop with `Exec format error` or `cannot execute binary file` until they are installed again:

- **`node_modules` with compiled parts:** delete the folder in the project, then run the project's install command, such
  as `npm install`. Worktrees have their own.
- **Python environments:** delete the folder, such as `.venv`, and make it again.
- **Tools in `~/.local/bin`:** each person installs their own again. Until then an old copy of `claude` or `codex` there
  hides the one of the image. Delete it: `rm ~/.local/bin/claude`.
- **Build folders** of compiled languages, such as `target` or `build`: delete them and build again.
- **Agents that were installed in the settings:** install them again there.

`unpack` reminds you of this at the end.

## Going back

The old server is as it was when you packed it. What happened on the new computer since then isn't in it. That
includes chats that went on by themselves there, and automations that ran: the old server can do that work again.

Stop the new server first, in its `orca-team-docker` folder:

```bash
docker compose stop
```

Then on the old computer, move the tunnel back and run:

```bash
./move.sh undo
```

If agents worked on the new computer, Claude or Codex can ask for a new sign-in here.

To take the work from the new computer along, move the server back the same way instead: `pack` there, and `unpack`
here after you removed the old data and moved its folder aside.

## When something is wrong

| What you see                                                           | What to do                                                                                                                                              |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `this server was packed on … to move to another computer`              | The old server was started again. Use the new one, or run `./move.sh undo` here                                                                         |
| `This computer already has a server's data`                            | A team server was set up here before, or the computer went off during `unpack`. If nobody needs that data, delete it for good: `docker compose down -v` |
| `Another move.sh is setting up a server here`                          | Wait for the other one. If the computer went off during an `unpack`, run the command in the message                                                     |
| `a part of what it had set up is still here`                           | Run the commands in the message, then the same `unpack` command again                                                                                   |
| `Docker does not answer`                                               | Start Docker. On Linux, your account also needs the [right to use it](#what-you-need)                                                                   |
| `The server here is running and was not packed`                        | `undo` is for the old computer. You are on another one, or the server was never packed                                                                  |
| `The file is damaged or not complete`                                  | Copy it again. Compare both copies with `shasum -a 256`                                                                                                 |
| `All data is in place, but the server didn't start`                    | The lines above it say why. After you fixed it, run `docker compose up -d --wait` in the folder, not `unpack`                                           |
| `This version of the server has nothing for this computer's processor` | Undo the move, [update the old server](docker.md#upgrading), then pack it again                                                                         |
| `Exec format error` in a terminal                                      | [Another type of processor](#another-type-of-processor)                                                                                                 |
| `Range of CPUs is from …`                                              | Lower `ORCA_TEAM_CPUS` in `.env`, then run the same `unpack` command again                                                                              |
| The container restarts over and over                                   | [docker.md](docker.md#when-something-is-wrong) has the two commands to run after you fixed the cause                                                    |
| `port is already allocated`                                            | Set another `ORCA_TEAM_PORT` in `.env`, and use it in the tunnel too                                                                                    |
| `Pool overlaps with other one on this address space`                   | See [docker.md](docker.md#when-something-is-wrong), then run the same `unpack` command again                                                            |
| `this computer's Docker doesn't allow a view of their own`             | [Hiding the rest of the server](separate-accounts.md#hiding-the-rest-of-the-server)                                                                     |
| `The key for saved sign-ins does not fit its machine ID`               | It was like this before the move. People connect their GitHub accounts again under **Settings › Your account**                                          |
