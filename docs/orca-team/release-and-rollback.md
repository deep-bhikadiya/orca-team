# Release and rollback

## Building a release

Releases are built by `.github/workflows/orca-team-mac-build.yml` on standard GitHub-hosted runners, which are free for
public repos. Never use the larger ones, such as `*-xlarge`: they are always billed.

- **Tagged release:** push a tag such as `orca-team-v0.1.4` from `main` (plain `vX.Y.Z` tags are upstream releases mirrored by the upstream sync and do not build). The workflow builds the
  unsigned desktop apps, the Linux servers and the Docker bundle, checks them, and publishes them
  together as the latest GitHub Release.
- **Test build:** run the workflow by hand (Actions → "orca-team release build" → Run workflow, or
  `gh workflow run orca-team-mac-build.yml -f ref=main`). It builds and checks the same files and publishes nothing.
- **When GitHub has no Apple Silicon runner:** build the app on a Mac from the tag, zip it, copy
  `dist/orca-macos-arm64.dmg` to `dist/orca-team-macos-arm64.dmg`, and wait for the tag run's other jobs. Then publish
  everything with
  `config/scripts/orca-team/publish-release.sh <tag> dist/orca-team-macos-arm64.zip`.
  The app needs the server for Linux from that run. Before you build, delete `out/orcad-prebuilds` and get it with
  `gh run download <run> --pattern 'ssh-server-slot-*' --dir <new folder outside the checkout>`. Then build the template
  as the workflow's step "Build the orcad server template" does, with the same `ORCA_ORCAD_TEMPLATE_TARGETS`.
- **When only the Intel Mac job still waits for a runner:** wait. GitHub gives up after about 15 minutes, and the release
  then goes out without that app. The run is still marked as failed: look at its publish job, and don't run it again.
  To publish sooner, cancel the run, download its `orca-team-macos-arm64` files, and publish the same way. The apps for Intel Macs and Windows on ARM are extras: a release goes out without one that
  is missing.

Each release carries:

| Asset                                          | Use                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `orca-team-macos-arm64.zip`, `.dmg`            | The Mac app, also used by the deploy script; stable name so `releases/latest/download/...` always works |
| `orca-team-macos-x64.zip`, `.dmg`              | The app for Intel Macs, when it was built                                                               |
| `orca-team-windows-x64-setup.exe`              | The Windows installer                                                                                   |
| `orca-team-windows-arm64-setup.exe`            | The installer for Windows on ARM, when it was built                                                     |
| `orca-team-linux-x64`, `orca-team-linux-arm64` | The Linux app, each as `.AppImage`, `.deb` and `.rpm`                                                   |
| `orca-team-server-linux-arm64.tar.gz`          | The Linux server for ARM, with the web client                                                           |
| `orca-team-server-linux-x64.tar.gz`            | The same for Intel and AMD                                                                              |
| `orca-team-docker.tar.gz`                      | Dockerfile and Compose files that install exactly this release's server; see [docker.md](docker.md)     |
| `SHA256SUMS.txt`                               | Checksums for all of them                                                                               |

How people install the apps: [desktop-apps.md](desktop-apps.md).

## Deploying on the Mac mini

This is for the server that runs directly on macOS. For the Docker setup, see
[Upgrading](docker.md#upgrading) in docker.md.

Run on the Mac mini as the account that owns the server, from a Terminal on that machine:

```bash
curl -fsSL https://raw.githubusercontent.com/deep-bhikadiya/orca-team/main/docs/orca-team/scripts/deploy-macos.sh -o ~/orca-team-deploy.sh
```

```bash
bash ~/orca-team-deploy.sh
```

The script:

1. Downloads `releases/latest/download/orca-team-macos-arm64.zip` and `SHA256SUMS.txt`, and stops if
   the checksum does not match.
2. Unzips into a temporary folder and clears the quarantine attribute (the build is ad-hoc signed,
   not notarized).
3. Stops the `com.stablyai.orca.serve` launchd service.
4. Moves the current `/Applications/Orca.app` to `/Applications/Orca.previous.app` (replacing any
   older fallback) and moves the new build into place.
5. Starts the service again and waits up to 90 seconds for
   `http://127.0.0.1:6768/web-index.html` to answer with HTTP 200.
6. If the check fails, it puts the previous app back, restarts the service and exits non-zero.

Options (environment variables):

| Variable              | Default                                | Meaning                                                                                                      |
| --------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ORCA_TEAM_RELEASE`   | `latest`                               | A tag such as `orca-team-v0.1.2` to install a specific release                                               |
| `ORCA_APP_PATH`       | `/Applications/Orca.app`               | Where the app lives                                                                                          |
| `ORCA_SERVICE_LABEL`  | `com.stablyai.orca.serve`              | The launchd label of the Orca server (in the owner's GUI domain)                                             |
| `ORCA_SERVICE_TARGET` | unset                                  | A full launchd target such as `system/com.example.orca-team.serve`; overrides the label (run with `sudo -E`) |
| `ORCA_HEALTH_URL`     | `http://127.0.0.1:6768/web-index.html` | The page that must answer 200. Set your public address to check that too                                     |

**First deploy over stock Orca:** stay at the Mac's screen. The fork is signed differently from stock
Orca, so macOS may ask for permission to use the saved Keychain item, and the server waits for the
answer. If nobody answers within 90 seconds, the health check fails and the script rolls back. Choose
**Always Allow**, or run the script again at the screen.

User data is not touched: it stays in the same `~/Library/Application Support` folder because the
appId does not change, so paired devices keep working.

### Homebrew

The stock app was installed with the `stablyai/orca/orca` cask. After the fork is installed, do not
run `brew upgrade --cask orca` or `brew upgrade --greedy`: Homebrew would replace the fork with stock
Orca. If that happens, run the deploy script again.

## Rolling back

To go back to the app that was running before the last deploy:

```bash
bash ~/orca-team-deploy.sh --rollback
```

This swaps `/Applications/Orca.previous.app` back into place and restarts the service. To return to
stock Orca entirely, reinstall the cask with `brew reinstall --cask stablyai/orca/orca` and restart
the service; the data folder is shared, so pairings carry over.

A version before v0.1.14 doesn't note which person's terminal runs in which tab. If you go back to one and
update again later, a saved tab that changed hands in between can count as its earlier person's. An admin can
then open it and share it, or close it.

In v0.1.17 and older, members see and can change everyone's bots in Settings and can't chat with their own, agents run in
terminals, and limits on models, effort levels and speeds don't count. With separate accounts on, those versions don't
find the bots' memory and skills either. Updating again puts all of this right.

## Checking a release by hand

- `https://team.example.com/web-index.html` loads.
- A paired desktop client reconnects with `orca pair --address https://team.example.com`.
- The app's About window shows the fork version, and Check for Updates compares it with this repository's
  latest release. It only links to the page of a newer one: fork builds never update themselves or offer stock Orca.
