# Team mode: accounts, sign-in and roles

Team mode gives every person their own account on the Orca server. Each device that signs in is
linked to that person, and what the device may do follows the person's role and status.

## Turning it on

Add these to the `EnvironmentVariables` of the server's LaunchDaemon
(`/Library/LaunchDaemons/com.sedani.orca-team.serve.plist`) and restart the service:

```xml
<key>ORCA_TEAM_MODE</key>
<string>1</string>
<key>ORCA_TEAM_PUBLIC_ADDRESS</key>
<string>https://code.sedani.digital</string>
```

`ORCA_TEAM_PUBLIC_ADDRESS` is the address put in sign-in links. Without `ORCA_TEAM_MODE=1` the
server behaves exactly as stock Orca.

## Creating the owner (once)

From a shell **on the Mac mini itself** (the request is refused if it comes through the tunnel):

```bash
curl -s -X POST http://127.0.0.1:6768/team/api/setup-owner -H 'content-type: application/json' -d '{"email":"owner@sedani.digital","displayName":"Owner","password":"choose-a-long-password"}'
```

Passwords need at least 10 characters. A second call answers `409`: there is only ever one owner.

## Signing in

`POST /team/api/sign-in` with `{"email", "password", "clientKind": "web" | "desktop" | "cli", "deviceName"}`
answers with a one-time pairing link valid for 10 minutes. Pairing with it links that device to the
person:

- Desktop app: Settings → Remote Orca Servers → add the server with the pairing link.
- CLI: `orca environment add --name team --pairing-code '<pairingUrl>'`.
- Browser: the sign-in page arrives with the browser sign-in issue; until then use the desktop app.

New members join through an invite (`POST /team/api/invites/redeem` with the invite token, email,
display name and password); the admin console that creates invites arrives with the admin issue.

Ten failed attempts from one address or for one email within 15 minutes are refused with `429` until
the window passes.

## What each role may do

| Role   | Projects, terminals, agents | Settings, accounts, skills, plugins, updates, SSH, server management |
| ------ | --------------------------- | -------------------------------------------------------------------- |
| owner  | yes                         | yes                                                                  |
| admin  | yes                         | yes                                                                  |
| member | yes                         | no                                                                   |

Suspended or removed people and revoked devices are refused on every call, including on
connections that are already open, as soon as the change is made through the team server.

Devices paired the old way (`orca pair`, or the desktop's Remote Orca Servers pairing on the server)
are not linked to anyone and keep full owner access. That is the bootstrap and recovery path, so
keep pairing links to yourself.

## Rolling back

Remove `ORCA_TEAM_MODE` from the LaunchDaemon and restart. Accounts stay in
`<userData>/orca-team/team.db` for when team mode is turned on again; devices linked to members then
behave like any other paired device, so revoke them first if those people should lose access.
