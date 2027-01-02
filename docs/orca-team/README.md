# Orca Team

Orca Team is a fork of [stablyai/orca](https://github.com/stablyai/orca) that turns a single-user
Remote Orca Server into a self-hosted, multi-user team server.

This folder holds the operator documentation. Code for team features lives in its own modules
(`src/main/team/`, `src/shared/team/`, and `team-*` folders in the app's `components`) so the fork stays mergeable with upstream.

The guides use example values: replace `team.example.com` with your server's address and `your-account`
with your macOS account name.

| Guide                                              | What it covers                                                                     |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [go-live.md](go-live.md)                           | The order to switch the Mac mini to a team server, with checks                     |
| [CHANGELOG.md](CHANGELOG.md)                       | What each Orca Team release adds                                                   |
| [desktop-apps.md](desktop-apps.md)                 | Installing the desktop app on macOS, Windows and Linux, and connecting it          |
| [team-sign-in.md](team-sign-in.md)                 | Team mode: owner setup, sign-in, roles, projects, sessions, GitHub                 |
| [release-and-rollback.md](release-and-rollback.md) | Building a release, installing it on the Mac mini, checking it, rolling back       |
| [scripts/deploy-macos.sh](scripts/deploy-macos.sh) | The install-with-fallback script the operator runs on the Mac mini                 |
| [service-user.md](service-user.md)                 | Running the server as the unprivileged `orca-agent` user, and rolling back         |
| [docker.md](docker.md)                             | Running the server in a Docker container instead: setup, switching over, backups   |
| [move.md](move.md)                                 | Docker only: moving the server to another computer, with everything in it          |
| [separate-accounts.md](separate-accounts.md)       | Docker only: an account for each person and each project, and GitHub in chats      |
| [agents-in-chats.md](agents-in-chats.md)           | Why AI agents don't run in terminals, which ones have a chat, what isn't blocked   |
| [bots.md](bots.md)                                 | Each person's own bots: who sees them, what they may do, when they stop            |
| [model-limits.md](model-limits.md)                 | Which AI models and effort levels members can use, and who decides                 |
| [previews.md](previews.md)                         | Docker only: showing a running app in a browser tab, and the web address it needs  |
| [shared-providers.md](shared-providers.md)         | One shared Claude and OpenAI setup for every member: login or API keys             |
| [cloudflare-access.md](cloudflare-access.md)       | Cloudflare Access in front of team.example.com, service tokens for desktop and CLI |
| [upstream-sync.md](upstream-sync.md)               | Merging stablyai/orca into the fork                                                |

Compatibility rules every release keeps:

- appId stays `com.stablyai.orca` and productName stays `Orca`, so the existing userData folder,
  settings and paired devices carry over.
- Packaged fork builds never self-update and never install stock Orca for a paired client: the
  update feed points at `deep-bhikadiya/orca-team` and `src/main/updater/fork-update-lock.ts`
  turns self-update off.
- Every release installs on top of the one before it, and the previous app is kept for rollback.
