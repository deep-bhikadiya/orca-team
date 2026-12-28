# Previews of running apps

A member who starts an app in a project, such as `npm run dev`, can open it in a browser tab and choose who else
sees it. Live reload works with Vite and most others ([exceptions](#live-reload)). Previews need the Docker server with [separate accounts](separate-accounts.md) on: the
account an app runs under tells the server whose app it is.

## Showing an app

1. Start the app in a terminal of the project, or let one of the project's chats start it.
2. Choose **Preview App** in the project's **…** menu or in the **Ports** panel. In the browser, opening a
   `localhost` link in a terminal or chat opens the same window. In the desktop app it does so for members, and so
   does opening a port in the **Ports** panel. For the owner and admins both forward the port, as before.
   In the phone app, press and hold a workspace.
3. Choose the app and **who can see it**, then **Open Preview**.

| Who can see it               | What visitors need                                                                |
| ---------------------------- | --------------------------------------------------------------------------------- |
| **People with this project** | They sign in to Orca. Someone who loses the project loses the preview at once     |
| **Everyone**                 | Only the link. They can use the app as the member can, so think of what it can do |

The window lists the project's previews with their links. The member who started one, the owner and admins can change
who sees it or stop it.

Good to know:

- Members can preview their own apps and those the project's chats started, not an app a teammate started. A
  teammate previews their own and sends the link.
- The app has to run in one of the project's folders. Debugger ports (9222, 9229 and 9230) are never listed.
- A link stays the same when the app or the server restarts, and shows "The app isn't running" in between. The
  server doesn't start the app again.
- A preview ends when it is stopped, or when the member who started it loses the project.
- The activity log says who started, changed and stopped a preview.
- Some dev servers answer only to names they know. Orca passes requests on as `localhost`, so they need no setting
  for this. An app that builds full links to `http://localhost:3000` in its pages has to use relative links instead.
- Signing in to the previewed app with Google, GitHub and the like works only if both that service and the app are
  told the preview's address. The app has a setting for it, often called something like `AUTH_URL`.

### Live reload

A page reloads itself through a connection to the dev server. Some dev servers tell the page to use their own port for
it, which can't be reached from outside. The app then shows, but changes appear only after a reload by hand.

- **Create React App:** start it with `WDS_SOCKET_PORT=0 npm start`.
- **webpack-dev-server:** set `devServer.client.webSocketURL` to `'auto://0.0.0.0:0/ws'`.
- **A second port only for live reload**, as some versions of Nuxt use: this can't work in a preview.

## The web address

Every preview has a host name of its own. That way a previewed app, which may hold mistakes or code from
elsewhere, can't read the visitor's sign-in to Orca or open another project's preview.

**On the server's own computer** nothing has to be set. When `ORCA_TEAM_PUBLIC_ADDRESS` is `http://127.0.0.1:…`, links
look like `http://preview-….localhost:6768`. They open only on that computer. Chrome, Edge and Firefox know such names;
Safari may not.

**For everybody else** the server needs a wildcard web address, and previews stay off until it has one:

```bash
# In .env, with your own domain. The * stands for the preview.
ORCA_TEAM_PREVIEW_ADDRESS=https://*.example.net
```

Links then look like `https://preview-….example.net`.

Then run `docker compose up -d --wait`. The server doesn't start with an address it can't use, and says why in its log.

Orca itself never opens at a name that fits this address, except at the one in `ORCA_TEAM_PUBLIC_ADDRESS`.

**A domain that nothing else runs on is best.** Sharing the one Orca runs on, such as `https://*.example.com` next to
`team.example.com`, works too:

- Orca's sign-in stays safe. It isn't kept in a cookie, and a previewed app can neither read it nor connect to Orca.
- Names with a DNS record of their own, such as `www.example.com`, keep leading where they did.
- Browsers send some cookies to all names under one domain. A previewed app gets those that another site there sets for
  the whole domain, and can get in the way of those sites with cookies of its own. **So don't share a domain with a site
  that keeps its sign-in in such a cookie:** whoever is signed in there would hand that sign-in to every preview they
  open. Its `Set-Cookie` header then has a `domain=` part.
- A password manager may offer the password for Orca on a previewed app's page. Type it only at Orca's own address.

### With a Cloudflare Tunnel

1. **Domain:** add the domain to Cloudflare. The free certificate covers `*.example.net`. It doesn't cover one level
   more, such as `*.previews.example.net`.
2. **DNS:** add a `CNAME` record named `*` that points to `<tunnel id>.cfargotunnel.com`, proxied. A domain has only
   one such record, so if there is one already, check what uses it before you change it. Names with a record of
   their own don't.
3. **Tunnel:** in its configuration, add the name before the last rule, then restart `cloudflared`:

   ```yaml
   ingress:
     - hostname: team.example.com
       service: http://127.0.0.1:6768
     - hostname: '*.example.net'
       service: http://127.0.0.1:6768
     - service: http_status:404
   ```

4. **Access:** don't put [Cloudflare Access](cloudflare-access.md) in front of the previews' domain if members should be
   able to choose **Everyone**, because Access would ask those visitors to sign in. Previews for **People with this
   project** are protected without it: they lead to Orca's own sign-in, which stays behind Access.

Another proxy works too. It has to pass on the `Host` header and WebSocket connections.

## Limits

- All previews together can hold 512 connections open, and one preview 256.
- A preview shows web apps. Databases and other services can't be previewed.
- Members of one team can still reach each other's apps from their own terminals, because
  [the network is shared](separate-accounts.md#hiding-the-rest-of-the-server).
