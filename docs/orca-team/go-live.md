# Going live with Orca Team

The order to switch the Mac mini from stock Orca to a team server. Each step can be checked before the
next, and each has its own rollback in the linked guide.

1. **Install the release** (`orca-team-v0.1.4` or later) with the deploy script, still as the current owner
   service: [release-and-rollback.md](release-and-rollback.md). Nothing changes for users yet:
   without `ORCA_TEAM_MODE` the server behaves like stock Orca, and pairings keep working.
2. **Move the server to the service user** `orca-agent`:
   [service-user.md](service-user.md). Check that `whoami` in an Orca terminal prints `orca-agent`.
   To run it in a Linux container instead, follow [docker.md](docker.md) for steps 2 to 5.
3. **Set up the shared AI providers** as `orca-agent`: [shared-providers.md](shared-providers.md).
4. **Turn on team mode** (`ORCA_TEAM_MODE=1`, `ORCA_TEAM_PUBLIC_ADDRESS`), restart, and create the
   owner on its setup page, or from the server's shell: [team-sign-in.md](team-sign-in.md).
5. **Invite admins and members** in Orca under **Settings › Team**, choose each member's projects there,
   and have each member connect their GitHub account under **Settings › Your account**
   ([steps](team-sign-in.md#each-persons-own-github-account)).
6. **Put Cloudflare Access in front** of team.example.com and hand the desktop service token to
   people who use the desktop app or CLI: [cloudflare-access.md](cloudflare-access.md).

## Checks after going live

- `https://team.example.com/` redirects to the sign-in page, which asks for the Cloudflare email
  code first.
- A member signs in from the browser and sees only their granted projects.
- A member doesn't see **Settings › Team**.
- A terminal a member opens runs as `orca-agent` (`whoami`), and `echo $GIT_AUTHOR_NAME` prints their
  name. In Docker it runs as `orca`, or with [separate accounts](separate-accounts.md) as an account such as
  `p20002`.
- With separate accounts on, each project's GitHub repository is
  [linked](separate-accounts.md#linking-a-projects-github-repository).
- Suspending a member cuts their open app off at once.

## Rolling back

Undo the steps in reverse: remove the Access application, turn off team mode, move back to the
owner's LaunchAgent, then run the deploy script with `--rollback`. Data written while in team mode
stays in `orca-team/team.db` and the `orca-agent` profile for when you switch back.
