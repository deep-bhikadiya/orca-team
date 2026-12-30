# Running the team server in Docker

Run the Orca Team server in a Linux container, so members' terminals and agents can't see the Mac's
files, use its other services or take all of its memory. This is an alternative to
[service-user.md](service-user.md): choose one of the two.

By default the container does not separate members from each other. To do that, turn on
[separate accounts](separate-accounts.md) after the setup. See [Limits](#limits) before you choose it.

What you need: a Mac, and [OrbStack](https://orbstack.dev) or
[Docker Desktop](https://www.docker.com/products/docker-desktop/). Both need a paid licence for some
business use, so check their terms. The commands below are the same for both. The server runs on Apple Silicon and on
Intel and AMD processors, and Docker takes the right one by itself.

Members keep opening the same address. A Cloudflare Tunnel on the Mac keeps pointing at
`http://127.0.0.1:6768`, and [cloudflare-access.md](cloudflare-access.md) applies unchanged.

## What the container may do

| Setting                                                | Effect                                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Port on `127.0.0.1` only                               | The tunnel reaches it. The local network does not                               |
| Runs as `orca` (uid 10001), no `sudo`                  | Terminals and agents have no administrator rights, even in the container        |
| Read-only system, no capabilities, `no-new-privileges` | Only the volumes, `/tmp` and `/run` can be written, and nothing can gain rights |
| No Mac folders and no Docker socket                    | Nothing in the container can open the Mac's files or control Docker             |
| Firewall file (on by default)                          | No connections to the Mac or the local network. The internet stays open         |
| Memory, CPU and process limits                         | A runaway agent slows the team, not the whole Mac                               |

Data lives in three Docker volumes, which survive `docker compose down`, restarts and upgrades:

| Volume                 | In the container | Holds                                                                                                   |
| ---------------------- | ---------------- | ------------------------------------------------------------------------------------------------------- |
| `orca-team_home`       | `/home/orca`     | AI and GitHub sign-ins, installed tools, the sealing key and machine ID, and the worktrees Orca creates |
| `orca-team_data`       | `/data`          | The Orca profile: settings, projects, saved credentials (sealed) and the team database                  |
| `orca-team_workspaces` | `/workspaces`    | The team's repositories                                                                                 |

`docker compose down -v` and `docker volume prune -a` delete volumes. Don't run them on this Mac
without a [backup](#backup).

## First setup, on a spare port

The current server keeps running on port 6768 while you set this one up on 6769.

1. **Download the bundle** and check it:

   ```bash
   mkdir -p ~/orca-team-server && cd ~/orca-team-server
   ```

   ```bash
   curl -fLO https://github.com/deep-bhikadiya/orca-team/releases/latest/download/orca-team-docker.tar.gz -O https://github.com/deep-bhikadiya/orca-team/releases/latest/download/SHA256SUMS.txt
   ```

   ```bash
   grep ' orca-team-docker.tar.gz$' SHA256SUMS.txt | shasum -a 256 -c -
   ```

   It must print `orca-team-docker.tar.gz: OK`. Then unpack it:

   ```bash
   tar -xzf orca-team-docker.tar.gz && cd orca-team-docker && cp .env.example .env && chmod 600 .env
   ```

   Run every `docker compose` command below from this `orca-team-docker` folder.

2. **Edit `.env`** for the trial. Members don't use it yet, so the address is this Mac's own:

   ```bash
   ORCA_TEAM_PUBLIC_ADDRESS=http://127.0.0.1:6769
   ORCA_TEAM_PORT=6769
   ```

   The address must be the one you open in the browser: sign-in links are made from it. With your real
   address here, signing in on the trial would send you to the server that is still running.

   Check the limits too. They cover everybody's terminals and agents together.
   `ORCA_TEAM_MEMORY` must stay below Docker's own memory limit; see [Disk and memory](#disk-and-memory).

3. **Build and start it.** The build downloads the server for this release and stops if its checksum is
   wrong:

   ```bash
   docker compose build
   ```

   ```bash
   docker compose up -d --wait
   ```

   `--wait` returns when the server answers. If it fails, read `docker compose logs --tail 50`.

4. **Create the owner.** Open `http://127.0.0.1:6769/` in a browser on the Mac. A new server shows its
   setup page, which asks for a code that only the server can show:

   ```bash
   docker compose exec -u orca orca orca-team setup-code
   ```

   The code is also in `docker compose logs`, and changes each time the server starts. Or skip the page
   and create the owner with a command, which asks for the password without showing it:

   ```bash
   docker compose exec -u orca orca orca-team setup-owner
   ```

   The `curl` command in [team-sign-in.md](team-sign-in.md) is refused here, because a request from the
   Mac doesn't count as coming from the server itself.

   Always write `-u orca`. With the firewall on, `docker compose exec` without it opens a root shell.

5. **Sign in** at `http://127.0.0.1:6769/` in a browser on the Mac. From another computer, forward the port first with
   `ssh -L 6769:127.0.0.1:6769 you@your-mac` and open the same address there.

6. **Add the AI providers**, [below](#ai-sign-ins-and-api-keys).

7. **Add the projects.** Clone them under `/workspaces`, from an Orca terminal or from the Mac:

   ```bash
   docker compose exec -u orca orca gh auth login
   ```

   ```bash
   docker compose exec -u orca orca git clone https://github.com/example/project.git /workspaces/project
   ```

   Then add each one in Orca: **Add project** → **Browse folder**, type `/workspaces/project`, press
   Return, **Select folder**, **Add Git Project**. Open a terminal in it and run `whoami`. It prints
   `orca`. `gh auth login` here is the server's own account, used by the owner's
   sessions. Members use their own; see [team-sign-in.md](team-sign-in.md).

Leave invites until after the switch: an invite link contains the address set at the time.

### Nothing moves over from the Mac server

The volumes start empty, and the container has no access to the Mac's Orca profile. Don't copy that
profile in. Its projects point at Mac folders, and its saved credentials are sealed with a key that only
works on the Mac. Set these up again:

- the owner, members, roles, project access and session access
- projects and their checkouts; push unfinished work from the Mac first
- Claude, Codex and GitHub sign-ins, API keys, and each member's GitHub token
- Orca settings, and every paired desktop app, phone and CLI

## AI sign-ins and API keys

[shared-providers.md](shared-providers.md) explains the two ways to share providers and when a personal
plan may not be shared.

**Shared login.** The owner or an admin adds the accounts in Orca under **Settings › AI provider
accounts**, with **+** next to Claude or Codex: open the page it shows, sign in, and for Claude paste the
code back. The same page chooses the default, signs in again and removes an account. The container's
command line does the same; each command prints a link or a code to finish in your own browser:

```bash
docker compose exec -u orca orca orca-ide account add --agent claude
```

```bash
docker compose exec -u orca orca orca-ide account add --agent codex
```

List them, then choose the one new sessions use:

```bash
docker compose exec -u orca orca orca-ide account list
```

```bash
docker compose exec -u orca orca orca-ide account select --agent claude --account team@example.com
```

These sign-ins are in the volumes, so they survive restarts and upgrades.

**API keys.** Create the file inside the container, as `orca`, before you turn the setting on:

```bash
docker compose exec -u orca orca sh -c 'umask 077 && mkdir -p ~/.config/orca-team && touch ~/.config/orca-team/providers.env && chmod 600 ~/.config/orca-team/providers.env'
```

```bash
docker compose exec -u orca orca nano /home/orca/.config/orca-team/providers.env
```

Put one `NAME=value` on each line. [shared-providers.md](shared-providers.md) lists the names it takes.
Then set this in `.env` and run `docker compose up -d --wait`:

```bash
ORCA_TEAM_PROVIDER_ENV_FILE=/home/orca/.config/orca-team/providers.env
```

The server refuses to start if the file is missing, belongs to another user or can be read by others.
After a later change to the keys, run `docker compose restart && docker compose up -d --wait`, which also
tells you if the server refused to start. If it did, fix the file's permissions with the command below,
or empty the setting in `.env` and run `docker compose up -d --wait` again.

```bash
docker compose run --rm orca chmod 600 /home/orca/.config/orca-team/providers.env
```

Don't put keys in `.env` itself: Docker
shows those values to anyone who can run `docker inspect`.

### The sealing key

Orca seals the credentials it saves, including members' GitHub tokens, with a key in
`/home/orca/.orca/orcad-secret-store-<id>.json`. That key works only with the machine ID next to it in
`/home/orca/.orca/machine-id`. Both are in the `home` volume, and the sealed credentials are in `data`,
so always back up and restore the volumes together.

If the key or the machine ID is lost, those credentials can't be opened again. Members connect their
GitHub accounts again, and you add any other credential saved in Orca again. Accounts, passwords, roles,
projects and repositories are not sealed, so they are not affected. Claude and Codex sign-ins are also in
the `home` volume, so losing the whole volume means signing in to those again too.

The key protects a copy of `data` on its own. It does not protect a full backup, or stop someone with a
terminal in the container.

## The firewall

`compose.firewall.yaml` blocks new connections from the container to the Mac and to private networks.
`.env` turns it on:

```bash
COMPOSE_FILE=compose.yaml:compose.firewall.yaml
```

To turn it off, remove `:compose.firewall.yaml` and run `docker compose up -d --wait`. To allow one
private address, such as a Git server, set `ORCA_TEAM_FIREWALL_ALLOW=192.168.1.20`. It takes IPv4
addresses and ranges, separated by commas.

The container starts as root only to set the rules, and gives those rights up before the server starts.
If the rules can't be set, the server doesn't start. They are set again at every start.

**Check that it works.** Start a test page on the Mac, and leave it running:

```bash
python3 -m http.server 8899 --bind 127.0.0.1 --directory "$(mktemp -d)"
```

In a second Terminal window, check that the Mac itself can open it. This prints `200`:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8899/
```

From the container, the same page must fail, and the internet must work:

```bash
docker compose exec -u orca orca curl -sS -m 5 http://host.docker.internal:8899/
```

```bash
docker compose exec -u orca orca curl -sS -m 10 -o /dev/null -w '%{http_code}\n' https://github.com
```

A terminal can't remove the rules. This must fail with "Operation not permitted":

```bash
docker compose exec -u orca orca nft flush ruleset
```

Stop the test page with Control-C.

## Switching over

Do this when nobody is working: running terminals and agents on the Mac server stop. The tunnel doesn't
change, because the container takes over the same port.

1. **Stop the Mac server and keep it from starting at the next boot.** If it runs as the service user:

   ```bash
   sudo launchctl bootout system/com.example.orca-team.serve
   ```

   ```bash
   sudo launchctl disable system/com.example.orca-team.serve
   ```

   If it still runs as the owner's LaunchAgent:

   ```bash
   launchctl bootout gui/$(id -u)/com.stablyai.orca.serve
   ```

   ```bash
   launchctl disable gui/$(id -u)/com.stablyai.orca.serve
   ```

   Check that the port is free. This prints nothing:

   ```bash
   sudo lsof -nP -iTCP:6768 -sTCP:LISTEN
   ```

2. **Change `.env`** to the real address and port:

   ```bash
   ORCA_TEAM_PUBLIC_ADDRESS=https://team.example.com
   ORCA_TEAM_PORT=6768
   ```

3. **Restart the container with them:**

   ```bash
   docker compose up -d --wait
   ```

4. **Check it.** `https://team.example.com/` shows the sign-in page, and you can sign in and open a
   terminal. `lsof` from step 1 now shows port 6768 on `127.0.0.1` only, not on `*`.

5. **Invite people.** In Orca, open **Settings › Team**, choose **Invite**, and send the link it shows to
   one person. After they have joined, choose **Projects** next to their name and turn on the ones they
   should see; until then a member sees none.

   The same link from a terminal, for one person at a time (`--role admin` for an admin, `--hours` for
   longer than 72 hours):

   ```bash
   docker compose exec -u orca orca orca-team invite --email member@example.com
   ```

   Each member then connects their own GitHub account in Orca, under **Settings › Your account**.

6. **Pair desktop apps, phones and the CLI again.** Pairings with the Mac server don't work here. See
   [team-sign-in.md](team-sign-in.md) for the desktop app and the CLI.

Then go through the checks in [go-live.md](go-live.md). `whoami` prints `orca` instead of `orca-agent`.

### Rolling back to the Mac server

The Mac server's data was not touched, so it comes back as it was. Work done in the container stays in
its volumes, so push it from there first.

```bash
docker compose stop
```

For the service user:

```bash
sudo launchctl enable system/com.example.orca-team.serve && sudo launchctl bootstrap system /Library/LaunchDaemons/com.example.orca-team.serve.plist
```

For the owner's LaunchAgent:

```bash
launchctl enable gui/$(id -u)/com.stablyai.orca.serve && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.stablyai.orca.serve.plist
```

A container stopped this way stays stopped after a reboot, so it won't take the port back.

## Resetting the owner's password

If the owner's password is forgotten or may be known to someone else, set a new one from the Mac. The
command asks for it twice without showing it:

```bash
docker compose exec -u orca orca orca-team reset-owner-password
```

It signs the owner out everywhere, so sign in again afterwards.
[team-sign-in.md](team-sign-in.md#resetting-the-owners-password) lists what stays.

## Upgrading

Members' running terminals and agents stop during an upgrade. Take a [backup](#backup) first: a newer
server may change its data in a way the older one can't read.

1. Keep the current files, then download, check and unpack the new bundle over them. Your `.env` is not
   in the bundle, so it stays:

   ```bash
   cd ~/orca-team-server && rm -rf orca-team-docker.previous && cp -Rp orca-team-docker orca-team-docker.previous
   ```

   ```bash
   curl -fLO https://github.com/deep-bhikadiya/orca-team/releases/latest/download/orca-team-docker.tar.gz -O https://github.com/deep-bhikadiya/orca-team/releases/latest/download/SHA256SUMS.txt && grep ' orca-team-docker.tar.gz$' SHA256SUMS.txt | shasum -a 256 -c - && tar -xzf orca-team-docker.tar.gz && cd orca-team-docker
   ```

2. Copy the release lines from the new `.env.example` into your `.env`:

   ```bash
   (grep -vE '^ORCA_TEAM_(VERSION|SERVER_[A-Z0-9_]+)=' .env; grep -E '^ORCA_TEAM_(VERSION|SERVER_[A-Z0-9_]+)=' .env.example) > .env.new && mv .env.new .env && chmod 600 .env
   ```

3. Build while the old version keeps running, then switch:

   ```bash
   docker compose build && docker compose up -d --wait
   ```

The server never updates itself, and it refuses an update started from a paired app. Claude Code and
Codex come with the image, so they are upgraded with it.

After an update from v0.1.10 with separate accounts on,
[link each project's GitHub repository](separate-accounts.md#linking-a-projects-github-repository) once.

**Going back to the version before.** Its image is still on the Mac. This puts its folder back too, so
that later commands use the same version:

```bash
cd ~/orca-team-server && rm -rf orca-team-docker.newer && mv orca-team-docker orca-team-docker.newer && mv orca-team-docker.previous orca-team-docker && cd orca-team-docker && docker compose up -d --wait
```

With separate accounts on, going back from v0.1.11 to v0.1.10 needs
[one more command](separate-accounts.md#going-back-to-v0110) before the start, or chats forget what was said.

If the older server can't read the data, [restore](#restore) the backup you took before the upgrade.
When the new version has proved itself, `docker image ls orca-team-server` shows the old images, and
`docker image rm orca-team-server:<old version>` frees the space.

## Backup

The backup holds every sign-in, the sealing key and all repositories in readable form. Keep it as
carefully as the server itself. To move the server to another computer, use [move.md](move.md) instead.

Run all the steps in the same Terminal window, because the second one uses `IMAGE` from the first.

1. Note the image name, make a private folder, and stop the server so the databases are complete:

   ```bash
   IMAGE=$(docker compose config --images) && mkdir -p -m 700 ~/orca-team-backups && docker compose stop
   ```

2. Save the three volumes in one file. A line that says `socket ignored` is normal:

   ```bash
   docker run --rm --user 0 --network none --entrypoint tar -v orca-team_home:/from/home:ro -v orca-team_data:/from/data:ro -v orca-team_workspaces:/from/workspaces:ro -v ~/orca-team-backups:/backup "$IMAGE" --acls --numeric-owner -czf "/backup/orca-team-$(date +%Y-%m-%d-%H%M).tar.gz" -C /from home data workspaces
   ```

3. Start the server again:

   ```bash
   docker compose up -d --wait
   ```

Copy your `.env` and the backup to another disk or computer. If you encrypt it there, the key must not
be kept only on this Mac.

## Restore

This replaces everything in the three volumes. On a new Mac, first set up the bundle of the same version
with your saved `.env` and run `docker compose build`, then start at step 2. The backup file must be in
`~/orca-team-backups`. Run all the steps in the same Terminal window.

1. Remove the current volumes. This can't be undone, so take a backup of them first if they still hold
   anything:

   ```bash
   docker compose down && docker volume rm orca-team_home orca-team_data orca-team_workspaces
   ```

2. Create empty ones, then unpack the backup into them. Put its file name in place of `BACKUP_FILE`:

   ```bash
   docker compose create && IMAGE=$(docker compose config --images)
   ```

   ```bash
   docker run --rm --user 0 --network none --entrypoint tar -v orca-team_home:/to/home -v orca-team_data:/to/data -v orca-team_workspaces:/to/workspaces -v ~/orca-team-backups:/backup:ro "$IMAGE" --acls --numeric-owner -xpzf /backup/BACKUP_FILE -C /to
   ```

3. Start the server and sign in. Then run `gh auth status` in a new terminal as a member who connected GitHub. It
   shows their account only if the sealing key and the machine ID came back together. The settings show the account
   as connected even when they didn't:

   ```bash
   docker compose up -d --wait
   ```

Don't run a restored copy next to the original as a second live server. They share the same accounts and
credentials.

## After the Mac restarts

The container starts again by itself when Docker starts, unless you had stopped it with
`docker compose stop`. But Docker itself starts only when **someone logs in to the Mac's desktop**:

- **OrbStack:** turn on **Start at login** in its settings, or run
  `orb config set app.start_at_login true`. Its developer says that starting without a login
  [is not supported](https://github.com/orbstack/orbstack/issues/1767).
- **Docker Desktop:** turn on **Start Docker Desktop when you sign in to your computer** in Settings →
  General. It is off by default.

So after a power cut the team server stays down until that login, unlike the LaunchDaemon in
[service-user.md](service-user.md), which needs none. Your choices:

- Log in after each restart, at the Mac or with Screen Sharing.
- Turn on automatic login for the account that runs Docker. macOS allows this only with FileVault off,
  so anyone who takes the Mac can read its disk. Decide whether that is acceptable where the Mac stands.
- Stay with the LaunchDaemon, if the server must come back with nobody there. With FileVault on, the
  disk must still be unlocked first.

Use one macOS account for Docker, and don't log it out: that stops Docker. Locking the screen is fine.
Also stop the Mac from sleeping in System Settings → Energy, and turn on **Start up automatically after
a power failure**.

Test it once: restart the Mac, log in, wait two minutes and open the public address.

## Disk and memory

- The image takes about 2.2 GB. An upgrade needs room for two.
- The build downloads the server (about 100 MB), Claude Code, Codex and the Debian packages. Have 10 GB
  free for it; `docker builder prune` gives the build's leftovers back.
- The volumes take less than 10 MB after the first setup, before any repository.
- The server uses about 500 MB of memory when idle. Every Claude or Codex session adds to that, so watch
  `docker stats` in the first days and adjust the limit.

The three volumes grow with the team's repositories and installed packages, and have no size limit of
their own. See what is used with:

```bash
docker system df -v
```

```bash
docker stats --no-stream
```

`ORCA_TEAM_MEMORY` (6 GB by default) covers the server and all sessions together. When they need more,
Linux stops a process in the container, often an agent or a dev server. Docker's own memory limit must be
higher than this number: Docker Desktop's is half of the Mac's memory by default, and OrbStack's is at most
8 GB. Change either in its settings. Other containers and OrbStack machines share Docker's memory, so add up
their limits too: when all of it is used, Linux stops a process in any of them, which can be a database.

A program that was stopped this way can't say so. `npm run dev` with Next.js just goes back to the prompt. Terminals
therefore say at their next prompt that the server ran out of memory. How often it happened since the container
started is the number after `oom_kill` here:

```bash
docker compose exec orca grep oom_kill /sys/fs/cgroup/memory.events
```

What uses the memory now, largest first:

```bash
docker compose exec orca ps -eo user:12,pid,etime,rss,comm --sort=-rss
```

A Node.js program limits its own JavaScript memory to about 2 GB, or less in a small container. A Next.js dev server that
gets close to that starts again by itself and says so. If a large project needs more, start it with
`NODE_OPTIONS=--max-old-space-size=4096 npm run dev`, where the number is in MB.

`/tmp` is kept in memory and counts toward the limit. `ORCA_TEAM_TMP` sets its size. It is emptied at
every restart, as is everything outside the three volumes.

Logs are limited to five files of 10 MB.

## Limits

- **No isolation between members, unless [separate accounts](separate-accounts.md) are on.** Without them,
  all terminals run as the same `orca` user as the server. A member who
  tries can read other members' work and GitHub tokens, the shared AI sign-ins and the sealing key, or
  make themselves an admin. The container protects the Mac, not the members from each other. Only invite
  people you'd trust with the whole server, and read
  [What the shared service account means for trust](team-sign-in.md#what-the-shared-service-account-means-for-trust).
- **Linux tools only.** No Xcode, iOS Simulator, macOS builds or Mac apps. Projects that need them stay
  on a Mac.
- **No `sudo` and no `apt install`.** Members can install tools into their shared home, for example with
  `npm install -g`. Anything else has to be added to the `Dockerfile`.
- **No Docker inside the container.** Projects that start their own containers don't work here.
- **Codex's own sandbox can't start here**, because it needs rights the container doesn't have. The
  container is the boundary instead. When Codex isn't launched with full access, expect it to ask before
  commands that it would otherwise run in its sandbox.
- **Shared limits.** One heavy build can slow everyone, because the limits are for the whole container.
- **The firewall doesn't block the internet.** An agent can still send code to a public address.

## When something is wrong

| What you see                                            | What to do                                                                                                                                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no configuration file provided: not found`             | You are in another folder. Go to `orca-team-docker`                                                                                                                                                 |
| `copy .env.example to .env first` or `set it in .env`   | `.env` is missing or not complete                                                                                                                                                                   |
| `port is already allocated` or `address already in use` | The Mac server still runs, or `ORCA_TEAM_PORT` is taken                                                                                                                                             |
| `Pool overlaps with other one on this address space`    | Another Docker network uses 172.30.68.0/24. Set both `ORCA_TEAM_SUBNET` and `ORCA_TEAM_GATEWAY` in `.env`, for example `172.30.69.0/24` and `172.30.69.1`                                           |
| `the firewall rules could not be applied`               | The server stays off on purpose. Check `ORCA_TEAM_FIREWALL_ALLOW`: it takes IPv4 addresses and ranges only                                                                                          |
| `ORCA_TEAM_FIREWALL=1 needs compose.firewall.yaml`      | `COMPOSE_FILE` must name both files, with `compose.yaml` first                                                                                                                                      |
| Too many failed sign-ins for everyone at once           | The server sees all visitors as one address. Check that `ORCA_TEAM_GATEWAY` is the gateway shown by `docker network inspect orca-team_team`                                                         |
| `another container is already running a server`         | Two containers use the same volumes. Stop the other one                                                                                                                                             |
| A dev server or an agent stops without an error         | The server probably ran out of memory. See [Disk and memory](#disk-and-memory)                                                                                                                      |
| `Watchpack Error` with `EACCES: permission denied`      | Next.js looks for files in the folders above the project, which members can't list. It works without them                                                                                           |
| The container restarts over and over                    | Read `docker compose logs --tail 50`. After 6 failures in 15 minutes the server refuses to start again. Fix the cause, then run the two commands below. Ignore the log's advice to run `orca serve` |

```bash
docker compose stop && docker compose run --rm orca rm -f /data/profile/serve-supervisor-brake.json
```

```bash
docker compose up -d --wait
```
