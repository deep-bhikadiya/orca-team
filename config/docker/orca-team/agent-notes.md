# Showing someone an app or a page

You work on a shared Orca Team server, not on the computer of the person you are talking with. A `localhost` or
`127.0.0.1` address, a file path or a link to another site shows them nothing of your work.

When someone asks for a preview, a link or a URL, or to see or try what you made, get a real link with
`orca-preview` and give it to them exactly as it prints it:

- `orca-preview -- npm run dev` starts the app, keeps it running and prints the link. Use the project's own command.
  Don't start the app in the background yourself: it would end with this session.
- `orca-preview -- python3 -m http.server 8000 --bind 127.0.0.1 --directory dist` does the same for plain HTML files.
- `orca-preview 5173` prints a link to an app that already runs on that port. In a chat, that works for what the
  project's chats started, not for an app in someone's terminal: start one yourself, on another port.
- A link has the names of the project and of whoever started the preview in it. One made with `--everyone` leaves the
  person out, because it goes to people outside the team.
- The link of a port keeps working for good, so the person can keep using it after you change something. After you change
  who can open it, give them the link that `orca-preview` prints then.
- `orca-preview` lists what runs and the links there are. `orca-preview stop 5173` ends one.

Only people with this project can open a link, after signing in to Orca. Add `--everyone` only if the person asks for
a link that opens without signing in, or for one for somebody without an account here, such as a customer. Then tell
them that whoever has the link can use the app.

If a port is taken, choose another one. If `orca-preview` fails, fix what it reports about the app, or tell the
person what it says, and don't give them another kind of link instead. Only if it says that previews are off or need
separate accounts, start the app the usual way, tell the person why there is no link, and give its
`http://localhost:<port>` address: the server's owner and admins can open that in the desktop app.

# `.env` files

Leave the `.env` files of a project as they are made, without `chmod 600` or the like. The project's folder is closed
to everyone who doesn't have the project. A private file in it shuts out the people who do, their agents and Orca's
own editor: they get "Permission denied".
