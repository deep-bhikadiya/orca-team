# Previews of running apps

A member who starts an app in a project, such as `npm run dev`, can open it in a browser tab and choose who else
sees it. An agent can do both when asked. Live reload works with Vite and most others ([exceptions](#live-reload)). Previews need the Docker server with [separate accounts](separate-accounts.md) on: the
account an app runs under tells the server whose app it is.

## Asking an agent for a link

Ask Claude or Codex, in a chat or a terminal of the project, for a preview or a link to what it made. It starts the
app if nothing runs yet, and answers with the link. Only people with the project can open it, unless you ask for a
link for everyone.

Agents use the command `orca-preview` for this. You can use it in a project's terminal too:

| Command                     | What it does                                                              |
| --------------------------- | ------------------------------------------------------------------------- |
| `orca-preview -- <command>` | Starts the app, such as `orca-preview -- npm run dev`, and gives its link |
| `orca-preview <port>`       | Gives a link to an app that runs already                                  |
| `orca-preview`              | Lists what runs in the project, and its links                             |
| `orca-preview stop <port>`  | Ends a preview, and the app if `orca-preview` started it                  |

With `--everyone` whoever has the link can open it, and with `--project` only people with the project again.

- An app started this way keeps running when the terminal closes or the chat ends. It ends with its preview, and when
  the server restarts. Then start it again: the link from before works again.
- Each member and each project's chats can keep eight such apps running.
- An agent in a chat can show only what the project's chats started. For an app in your own terminal, run
  `orca-preview <port>` there or choose **Preview App**.
- Codex in a terminal isn't told about the command if your own `~/.codex/config.toml` has `developer_instructions`.
  Mention the command there.
- Other agents, such as OpenCode, aren't told about the command, but can use it if you mention it. The same goes for
  a Codex chat that was started before the update to this version.

## Showing an app yourself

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

The window lists the project's previews with their links. The member who started the app, the owner and admins can
change who sees it or stop it. For an app that one of the project's chats started, everyone with the project can.

## What a link says

A link starts with the project and the first name of whoever started the preview, so you can tell whose it is wherever
it is pasted. Then come the project's code, which never changes, and the app's port:

```text
https://shop-mia-k3x7m2qd5h-3000.example.net     Mia's app in the project "shop", on port 3000
https://shop-mia-k3x7m2qd5h-5173.example.net     another app of hers there, on port 5173
https://shop-k3x7m2qd5h-3000.example.net         the first one, when Everyone can see it
```

- Whoever gets a link can read the names in it, customers too. So one for **Everyone** has only the project's name. If you
  choose **Everyone** later, copy the link again: the one from before still has the person in it.
- When an agent in a chat opens the preview, the name is that of the person it answered.
- Long names are shortened, and accents are left out. Names in other scripts, such as Cyrillic, can't be in a web
  address. If nothing is left of the project's name, the link starts with `preview`.

## Links keep working

A link works again whenever the same app runs on the same port, also after a restart of the app or the server.

Only the code and the port lead to a preview, never the names. When a name changes, because the project was renamed or
someone else shows an app on that port, older links lead to the current one. Links from v0.1.16, which have no names, do
too.

A link shows only the app it was opened for: the one that the same member, or the project's chats, run in the same
folder, and with the same command if `orca-preview` started it. When another app takes the port, such as a teammate's
or one in another worktree, the link says "The app isn't running" until someone opens a preview of that one. Who can
see it then starts again at **People with this project**, unless they choose otherwise. The same goes for a preview
that was stopped.

Apps that follow each other on one port share what the browser keeps for that link, as on `localhost:3000`: cookies,
saved sign-ins and offline copies of pages. When the names in the link change, that starts afresh. If the new app
shows something of the old one, clear the site's data in the browser, or use another port. Don't type a password for
something important into a previewed app.

Whoever has one link of a project can work out the links of its other ports. Those open only for people with the
project, except where you chose **Everyone**. Stop such a preview when it is no longer needed.

The port is part of the name, not `:3000` at the end, because Cloudflare and other proxies pass on only a few ports.
Links from before v0.1.16, which have a longer code and no port, keep working until their preview is stopped.

Good to know:

- Members can preview their own apps and those the project's chats started, not an app a teammate started. A
  teammate previews their own and sends the link.
- The app has to run in one of the project's folders. Debugger ports (9222, 9229 and 9230) are never listed.
- While the app isn't running, its link says so. The server doesn't start the app again.
- A preview ends when it is stopped, or when the member who started it loses the project.
- The activity log says who started, changed and stopped a preview.
- Some dev servers answer only to names they know. Orca passes requests on as `localhost`, so they need no setting
  for this. An app that builds full links to `http://localhost:3000` in its pages has to use relative links instead.
- Signing in to the previewed app with Google, GitHub and the like works only if both that service and the app are
  told the preview's address. The app has a setting for it, often called something like `AUTH_URL`. Give both the new
  address when the names in the link change: with the update to v0.1.17, when you switch to or from **Everyone**, when
  the project is renamed, or when someone else shows an app on the port. The same goes for other settings that hold the
  full address, such as `PUBLIC_URL` or a list of allowed origins.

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
look like `http://shop-mia-…-3000.localhost:6768`. They open only on that computer. Chrome, Edge and Firefox know such
names; Safari may not.

**For everybody else** the server needs a wildcard web address, and previews stay off until it has one:

```bash
# In .env, with your own domain. The * stands for the preview.
ORCA_TEAM_PREVIEW_ADDRESS=https://*.example.net
```

Links then look like `https://shop-mia-…-3000.example.net`. A name can have 63 characters between two dots, so keep a
fixed part beside the `*`, if you need one, under 20. Links have no names where they don't fit.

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
