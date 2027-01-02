# Shared AI providers

The team uses one Claude setup and one OpenAI setup, configured once on the server. Members never
sign in to a provider themselves. Everything below runs as the service user `orca-agent` (see
[service-user.md](service-user.md)), so each agent session uses the server's setup automatically.

Check your plans' terms before sharing them. Personal plans (Claude Pro or Max, ChatGPT Plus or Pro)
are licensed to one person. Claude Team or Enterprise, ChatGPT Business, or API keys are meant for
shared use.

## Option A: shared login (managed accounts)

Orca's managed accounts keep each provider login in its own profile folder and renew tokens in one
place, so many sessions can use the same login at once without corrupting each other's auth files.
The owner and admins add them in Orca, in a browser or the desktop app, under **Settings › AI provider
accounts**: press **+** next to Claude or Codex, open the sign-in link and finish it there. The same page
signs in again, picks the default account and removes one. It says that the accounts are the server's, and
names the key from the settings file (option B) if there is one, never its value.

From a shell on the server, as the service user:

```bash
sudo -u orca-agent -H /Applications/Orca.app/Contents/Resources/bin/orca account add --agent claude
```

```bash
sudo -u orca-agent -H /Applications/Orca.app/Contents/Resources/bin/orca account add --agent codex
```

`orca account list` (with the same `sudo -u orca-agent -H` prefix) shows them. Pick each one as the
default account in the app's settings; every member's new sessions then use it.

## Option B: server-level API keys or a long-lived token

Put provider credentials in a file only the service user can read, and point `orca serve` at it:

```bash
sudo -u orca-agent -H sh -c 'umask 077 && mkdir -p ~/.config/orca-team && touch ~/.config/orca-team/providers.env && chmod 600 ~/.config/orca-team/providers.env'
```

Edit it as the service user (for example `sudo -u orca-agent -H nano ~/.config/orca-team/providers.env`):

```bash
# Anthropic API key, or a long-lived subscription token from `claude setup-token`
ANTHROPIC_API_KEY=sk-ant-...
# CLAUDE_CODE_OAUTH_TOKEN=...
OPENAI_API_KEY=sk-...
```

Then add this to the `EnvironmentVariables` of the LaunchDaemon
(`/Library/LaunchDaemons/com.example.orca-team.serve.plist`) and restart it:

```xml
<key>ORCA_TEAM_PROVIDER_ENV_FILE</key>
<string>/Users/orca-agent/.config/orca-team/providers.env</string>
```

`orca serve` reads the file at start and passes these variables to the chats it runs, not to terminals. Only
`ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL`, `CLAUDE_CODE_OAUTH_TOKEN`, `OPENAI_API_KEY`,
`OPENAI_BASE_URL` and `CODEX_API_KEY` are taken; other lines are ignored. It refuses to start if the
file can be read by other users or is owned by another account, so keys cannot leak through a
mistake in permissions.

## Using both

When a managed account (option A) is selected for a session, Orca removes the API key variables from
that session, so the login wins. Sessions on the "System default" account fall back to the keys from
option B. To use only API keys, leave no managed account selected.

## Checking it

- Start a Claude and a Codex chat as two different members at the same time; both answer.
- In an Orca terminal, `echo ${ANTHROPIC_API_KEY:+set}` prints an empty line, also when option B is on. The keys and
  logins are for [chats only](agents-in-chats.md).
