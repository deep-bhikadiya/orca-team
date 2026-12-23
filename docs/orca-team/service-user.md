# Running Orca Team as a dedicated service user

Team members' agents and terminals must not run as the Mac owner's account. Orca runs every terminal
and agent as the macOS user that runs `orca serve`, so Orca Team runs the whole server as a dedicated,
unprivileged macOS user, `orca-agent`. Agents then cannot reach the owner's files, `~/.cloudflared`
credentials or other projects.

The Cloudflare tunnel keeps running as the owner and still points at `http://127.0.0.1:6768`, so the
public URL does not change.

To keep the team off the Mac altogether, run the server in a Linux container instead:
[docker.md](docker.md). It needs someone logged in to the Mac's desktop, which this setup does not.

## How the code enforces it

When `ORCA_TEAM_SERVICE_USER` is set, `orca serve` refuses to start (exit code 78) unless:

- it runs as exactly that user, and not as root;
- that user is not in a privileged group (`admin`, `wheel`, `sudo`, `root`);
- it cannot read any path listed in `ORCA_TEAM_PROTECTED_PATHS` (colon-separated).

The refusal is written to the service log. With the variable unset, Orca behaves as stock Orca.

## One-time setup (run as the owner, needs an admin password)

These steps move the server's data to the new user. Data location changes from the owner's
`~/Library/Application Support/Orca` to the same path under `/Users/orca-agent`; the copy keeps
settings and paired devices. The owner's copy is left in place for rollback.

1. **Create the user.** It is a standard (not admin) account, hidden from the login window:

   ```bash
   sudo sysadminctl -addUser orca-agent -fullName "Orca Team service" -password -
   ```

   ```bash
   sudo dscl . create /Users/orca-agent IsHidden 1
   ```

   Check it is not an admin: `dseditgroup -o checkmember -m orca-agent admin` must say "no".

2. **Close the owner's home to other users.** macOS puts every user in the `staff` group, and home
   folders are group-readable by default:

   ```bash
   chmod 700 /Users/your-account /Users/your-account/.cloudflared
   ```

3. **Stop the current service and copy the profile.** The label is the existing LaunchAgent:

   ```bash
   launchctl bootout gui/$(id -u)/com.stablyai.orca.serve
   ```

   ```bash
   sudo mkdir -p "/Users/orca-agent/Library/Application Support" && sudo ditto "$HOME/Library/Application Support/Orca" "/Users/orca-agent/Library/Application Support/Orca" && sudo chown -R orca-agent:staff "/Users/orca-agent/Library/Application Support/Orca"
   ```

   Keep the old plist for rollback: `mv ~/Library/LaunchAgents/com.stablyai.orca.serve.plist ~/Library/LaunchAgents/com.stablyai.orca.serve.plist.disabled`.

   Sign-ins and API keys saved inside Orca do not come along: the app sealed them with the owner's
   Keychain, which `orca-agent` cannot open. Add them again after the move. Settings and paired
   devices do carry over.

4. **Move projects into the service user's workspace.** Repositories under the owner's home are no
   longer reachable. Clone them again under `/Users/orca-agent/workspaces` (as `orca-agent`) and
   re-add them in Orca. Give `orca-agent` its own git identity and GitHub credentials
   (`sudo -u orca-agent -H gh auth login`); never copy the owner's.

5. **Install the LaunchDaemon.** In the plist, replace `your-account` in `ORCA_TEAM_PROTECTED_PATHS` first: with a wrong path, nothing is protected. If you installed the daemon earlier under another label, keep using that label in the commands below. Create its log folder with `sudo -u orca-agent mkdir -p /Users/orca-agent/Library/Logs/Orca`. Copy [launchd/com.example.orca-team.serve.plist](launchd/com.example.orca-team.serve.plist),
   check the `orca` path in `ProgramArguments` matches the installed app, then:

   ```bash
   sudo cp com.example.orca-team.serve.plist /Library/LaunchDaemons/ && sudo chown root:wheel /Library/LaunchDaemons/com.example.orca-team.serve.plist && sudo chmod 644 /Library/LaunchDaemons/com.example.orca-team.serve.plist
   ```

   ```bash
   sudo launchctl bootstrap system /Library/LaunchDaemons/com.example.orca-team.serve.plist
   ```

   A LaunchDaemon with `UserName` runs as `orca-agent` without anyone logging in as that user. Three
   settings in the plist make that work, so keep them:

   - `ORCA_SERVE_RUNTIME=orcad` runs Orca's Node server. The app's default server needs a desktop
     login and stops at startup without one. This needs `orca-team-v0.1.2` or later; v0.1.0 and
     v0.1.1 do not contain orcad.
   - `--port 6768` keeps the port the tunnel points at. If it is taken, the server says so instead of
     moving to another port.
   - `--bind 127.0.0.1` accepts only this Mac, so nobody on the local network can go around
     Cloudflare Access.

   The first start downloads the Node version orcad is pinned to from nodejs.org and checks its hash,
   so the Mac needs internet access then.

6. **Sign the shared AI providers in as `orca-agent`** (see [shared-providers.md](shared-providers.md)),
   for example `sudo -u orca-agent -H claude` and `sudo -u orca-agent -H codex login`.

## Checking it

- `sudo tail -f /Users/orca-agent/Library/Logs/Orca/orca-team-serve.log` shows the server starting,
  no "must run as the service account" refusal, and no line saying it uses the desktop app's server.
- `sudo lsof -nP -iTCP:6768 -sTCP:LISTEN` shows only `127.0.0.1:6768`.
- `https://team.example.com/web-index.html` loads and paired devices reconnect.
- In an Orca terminal, `whoami` prints `orca-agent` and `ls /Users/your-account` fails
  with "Permission denied".

## Deploying new releases

The service is now a system daemon, so run the deploy script with the new target:

```bash
ORCA_SERVICE_TARGET=system/com.example.orca-team.serve sudo -E bash ~/orca-team-deploy.sh
```

## Rolling back to the owner account

```bash
sudo launchctl bootout system/com.example.orca-team.serve
```

```bash
mv ~/Library/LaunchAgents/com.stablyai.orca.serve.plist.disabled ~/Library/LaunchAgents/com.stablyai.orca.serve.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.stablyai.orca.serve.plist
```

The owner's profile was never changed, so the old setup comes back as it was before the move.
Changes made while running as `orca-agent` (new pairings, settings) stay in that user's copy.
