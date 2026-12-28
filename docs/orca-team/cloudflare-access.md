# Cloudflare Access in front of team.example.com

Cloudflare Access asks every browser visitor for an email one-time code and only lets approved
addresses through. The Orca desktop app and the `orca` CLI cannot answer that prompt, so they
present a Cloudflare Access **service token** instead. Orca's own pairing and sign-in still apply
behind Access: Access decides who may reach the server, Orca decides what they may do.

## How the desktop app and CLI send the token

**In the desktop app:** open Settings › Remote hosts, then the server's ⋯ menu › **Cloudflare
Access token…**, and enter the Client ID and Client Secret. The same place replaces or removes it.
When Cloudflare refuses a connection, also while you add the server, Orca says that the token is
missing or was refused and offers to enter it there. The secret is stored encrypted with the
computer's keychain and is never shown again. If the computer can't encrypt it, Orca doesn't save it.

**In a file:** the `orca` CLI reads only this file, and the desktop app uses it for servers that have no token of their
own in the app. On the client computer, put the service token in `~/.config/orca-team/edge-access.json`
(or point `ORCA_TEAM_EDGE_ACCESS_FILE` at another file):

```json
{
  "entries": [
    {
      "host": "team.example.com",
      "clientId": "<Client ID>.access",
      "clientSecret": "<Client Secret>"
    }
  ]
}
```

Restrict it to your account: `chmod 600 ~/.config/orca-team/edge-access.json`.

Every WebSocket connection to a remote Orca server (pairing, requests, subscriptions) then carries
`CF-Access-Client-Id` and `CF-Access-Client-Secret`, but only when the server's host name matches a
saved token or an entry exactly and the connection uses `wss://` or `https://`. The token is never sent to another
host or over plain `ws://`. Changes to the file are picked up within a few seconds, so no restart is needed.

## Operator setup (Cloudflare Zero Trust dashboard)

1. **Identity:** Settings → Authentication → add the **One-time PIN** login method.
2. **Service token:** Access → Service Auth → Service Tokens → Create. Name it `orca-desktop`, pick a
   duration (one year is a sensible default), and copy the Client ID and Client Secret; the secret is
   shown once. One shared token for the team's desktop apps is fine because Orca still requires each
   person's own pairing or sign-in; create one token per person if you want to revoke them one by one.
3. **Application:** Access → Applications → Add → Self-hosted. Domain `team.example.com`, path empty
   (the whole host). Session duration 24 hours.
4. **Policies on that application,** in this order:
   - `Desktop and CLI` — Action **Service Auth**, Include → Service Token → `orca-desktop`.
   - `Team members` — Action **Allow**, Include → Emails → the approved addresses (or an email list).
5. **WebSockets:** in the Cloudflare dashboard for the zone, Network → WebSockets must be on (it is by
   default). The tunnel config (`~/.config/orca-tunnel/cloudflared.yml`) needs no change.

### Callback paths

Orca's remote server does not currently receive OAuth callbacks on `team.example.com`: provider
sign-ins happen on the server itself, and Orca Cloud connectors call back to Orca Cloud. If a future
feature adds a callback path (for example `/oauth/callback`), add an application for exactly that path
with a **Bypass** policy, and make sure the path checks its own state or signature.

### Previews of running apps

[Previews](previews.md#with-a-cloudflare-tunnel) use a domain of their own. Leave Access off it if members should be able
to show an app to everyone.

## Checking it

- In a private browser window, `https://team.example.com/web-index.html` asks for an email code,
  and an address that is not on the list is refused.
- Without the token, a WebSocket attempt is refused by Cloudflare:
  `curl -i https://team.example.com/` returns a redirect to the Access login.
- With the token, `curl -i -H "CF-Access-Client-Id: <id>" -H "CF-Access-Client-Secret: <secret>" https://team.example.com/web-index.html`
  returns 200, and the desktop app connects and pairs with `orca pair --address https://team.example.com`.

## Rolling back

Delete the Access application (or switch its policies off). Clients with the token file keep working,
because the extra headers are ignored when Access is not in front of the host.
